/**
 * SCORCHLINE — Planar Reflection & Dual-Layer Water Caustics System.
 *
 * Implements Techniques #7 (Planar Mirror Reflection) & #8 (Water Caustics):
 * - Single shared half-res (`0.5×` High/Ultra) or quarter-res (`0.35×` Medium)
 *   `WebGLRenderTarget` planar mirror reflecting vehicles, cliffs, arches, and
 *   the sky dome across the closest frustum-visible water pool.
 * - Completely skipped when water is offscreen OR on Low preset (clean Fresnel
 *   sky/env fallback). Throttled to every 2nd frame on Medium!
 * - Recessed sandy/rocky basin floor + instanced submerged boulders painted with
 *   animated dual-layer interference/Voronoi water caustics shimmering visibly
 *   beneath translucent depth-tinted water!
 * - Strictly positioned OUTSIDE the drivable roadbed & shoulders.
 */

import * as THREE from 'three';
import type { GraphicsPreset } from '../core/types';
import { mulberry32 } from '../core/math';
import type { TrackSpline } from './spline';
import type { AtmosphereUniformState } from './TerrainShader';
import type { RouteDefinition } from './routes';

export interface WaterPoolSpec {
  readonly id: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly waterY: number;
  readonly widthM: number;
  readonly lengthM: number;
  readonly yawRad: number;
  readonly depthM: number;
  readonly shallowColor: number;
  readonly deepColor: number;
}

export interface WaterSystemHandle {
  readonly group: THREE.Group;
  readonly pools: readonly WaterPoolSpec[];
  readonly hasActiveReflection: () => boolean;
  update(timeSec: number): void;
  updateReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    frameCount: number,
    preset: GraphicsPreset,
  ): boolean;
  dispose(): void;
}

const CAUSTIC_FLOOR_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CAUSTIC_FLOOR_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uShallowColor;
uniform vec3 uSunColor;
uniform float uDepth;
varying vec3 vWorldPos;
varying vec2 vUv;

float slCausticLayer(vec2 p, float t) {
  vec2 a = p * 0.48 + vec2(t * 0.35, -t * 0.24);
  vec2 b = p * 0.72 + vec2(-t * 0.28, t * 0.32);
  float w1 = sin(a.x * 2.1 + sin(a.y * 1.9 + t * 0.8)) * cos(a.y * 2.0 - sin(a.x * 1.7));
  float w2 = sin(b.x * 2.4 - cos(b.y * 2.1 - t * 0.9)) * cos(b.y * 2.2 + sin(b.x * 1.8));
  float c = 1.0 - abs(w1 + w2) * 0.55;
  return pow(clamp(c, 0.0, 1.0), 4.0);
}

void main() {
  // Subtle sandy basin edge falloff
  vec2 edge = abs(vUv - 0.5) * 2.0;
  float r = length(edge);
  float cA = slCausticLayer(vWorldPos.xz, uTime);
  float cB = slCausticLayer(vWorldPos.xz * 1.45 + vec2(4.2, -3.1), -uTime * 1.15);
  float caustic = clamp((cA + cB) * 0.72, 0.0, 1.4) * (1.0 - smoothstep(0.68, 1.05, r));
  vec3 bed = mix(uShallowColor * 0.62, uShallowColor * 0.34, smoothstep(0.0, 0.9, r));
  vec3 col = bed + uSunColor * caustic * (0.58 + 0.14 * clamp(uDepth, 0.5, 2.5));
  gl_FragColor = vec4(col, 1.0);
}
`;

const WATER_VERT = /* glsl */ `
uniform mat4 uTextureMatrix;
varying vec4 vReflUv;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vReflUv = uTextureMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAG = /* glsl */ `
uniform sampler2D uReflectMap;
uniform float uUsePlanar;
uniform float uTime;
uniform vec3 uShallowColor;
uniform vec3 uDeepColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyTop;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogBaseY;
uniform float uFogHeightFalloff;

varying vec4 vReflUv;
varying vec3 vWorldPos;
varying vec2 vUv;

void main() {
  vec2 p = vWorldPos.xz;
  // Soft oval shoreline mask so water nests seamlessly inside carved terrain basin
  vec2 e = (vUv - 0.5) * 2.0;
  float rad = length(e);
  float alphaEdge = 1.0 - smoothstep(0.76, 1.0, rad);
  if (alphaEdge < 0.02) discard;

  // Dual-layer animated wave ripple normal
  float nx1 = cos(p.x * 0.52 + uTime * 1.45) * 0.032 + sin(p.y * 0.78 - uTime * 1.1) * 0.02;
  float nz1 = sin(p.y * 0.58 + uTime * 1.32) * 0.032 - cos(p.x * 0.85 + uTime * 0.95) * 0.02;
  float nx2 = cos((p.x + p.y) * 1.15 - uTime * 1.9) * 0.014;
  float nz2 = sin((p.x - p.y) * 1.08 + uTime * 1.75) * 0.014;
  vec3 N = normalize(vec3(nx1 + nx2, 1.0, nz1 + nz2));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);

  // Fresnel Schlick approximation
  float ndv = max(dot(N, V), 0.001);
  float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.2);

  // Procedural sky reflection fallback (Low preset / edge safety)
  vec3 R = reflect(-V, N);
  vec3 envRefl = mix(uSkyHorizon, uSkyTop, pow(clamp(R.y, 0.0, 1.0), 0.6));

  vec3 reflColor = envRefl;
  if (uUsePlanar > 0.5) {
    vec2 projUv = vReflUv.xy / max(vReflUv.w, 0.0001);
    projUv += N.xz * 0.14;
    projUv = clamp(projUv, vec2(0.002), vec2(0.998));
    reflColor = mix(envRefl, texture2D(uReflectMap, projUv).rgb, 0.88);
  }

  // Sun specular sparkle across ripples
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 140.0) * 1.8 + pow(max(dot(N, H), 0.0), 22.0) * 0.2;

  // Translucent Beer-Lambert tint so shimmering caustic floor & submerged rocks show through!
  float depthMix = smoothstep(0.92, 0.22, rad);
  vec3 waterTint = mix(uShallowColor, uDeepColor, depthMix * 0.72);
  vec3 foam = vec3(0.88, 0.84, 0.76) * smoothstep(0.68, 0.84, rad) * (0.4 + 0.6 * abs(sin(p.x * 1.3 + uTime * 1.8)));

  vec3 col = mix(waterTint, reflColor, clamp(fresnel * 1.18 + 0.16, 0.0, 0.96));
  col += uSunColor * spec;
  col += foam * 0.28;

  // Height-based volumetric fog
  float dist = length(vWorldPos - cameraPosition);
  float hAvg = 0.5 * (exp(-max(0.0, cameraPosition.y - uFogBaseY) * uFogHeightFalloff) + exp(-max(0.0, vWorldPos.y - uFogBaseY) * uFogHeightFalloff));
  float fogAmt = clamp(1.0 - exp(-uFogDensity * uFogDensity * dist * dist * (0.48 + 0.92 * hAvg)), 0.0, 1.0);
  col = mix(col, uFogColor, fogAmt);

  // Higher alpha at grazing angles (mirror!) and clearer looking steeply down into caustics
  float baseAlpha = mix(0.46, 0.92, clamp(fresnel * 1.2 + depthMix * 0.22, 0.0, 1.0));
  gl_FragColor = vec4(col, baseAlpha * alphaEdge);
}
`;

interface PoolRuntime {
  spec: WaterPoolSpec;
  surfaceMesh: THREE.Mesh;
  floorMesh: THREE.Mesh;
  waterMat: THREE.ShaderMaterial;
  floorMat: THREE.ShaderMaterial;
  worldBox: THREE.Box3;
}

/**
 * Generates curated, road-safe water pools flanking key hero straights & landmarks
 * on the 6 routes that naturally feature oasis / reservoir / storm / stepwell water.
 */
export function buildPoolsForRoute(route: RouteDefinition, spline: TrackSpline): WaterPoolSpec[] {
  const mkPool = (
    id: string,
    s: number,
    side: -1 | 1,
    extraClearM: number,
    widthM: number,
    lengthM: number,
    depthM: number,
    shallowColor: number,
    deepColor: number,
  ): WaterPoolSpec => {
    const smp = spline.sampleAtS(s);
    const latDist = smp.widthM * 0.5 + spline.shoulderWidthM + widthM * 0.5 + extraClearM;
    const cx = smp.pos.x + smp.right.x * side * latDist;
    const cz = smp.pos.z + smp.right.z * side * latDist;
    const yawRad = Math.atan2(-smp.tangent.x, -smp.tangent.z);
    return {
      id,
      centerX: cx,
      centerZ: cz,
      waterY: smp.pos.y - 1.15,
      widthM,
      lengthM,
      yawRad,
      depthM,
      shallowColor,
      deepColor,
    };
  };

  switch (route.id) {
    case 'usa_mojave_bloodway':
      return [
        mkPool('moj_oasis_1', 95, 1, 9, 34, 72, 1.4, 0x3a8c82, 0x16424a),
        mkPool('moj_oasis_2', 1480, -1, 10, 38, 66, 1.5, 0x3d8a7e, 0x183d44),
      ];
    case 'usa_hoover_dam':
      return [
        mkPool('hoo_res_1', 120, 1, 10, 44, 88, 2.0, 0x2f8799, 0x10364c),
        mkPool('hoo_res_2', 590, -1, 12, 46, 82, 2.1, 0x318494, 0x12384c),
      ];
    case 'usa_texas_scrapway':
      return [
        mkPool('tex_marsh_1', 95, 1, 9, 44, 92, 1.2, 0x527a6e, 0x1f3c3d),
        mkPool('tex_marsh_2', 1880, -1, 10, 48, 86, 1.3, 0x4e7569, 0x1c3738),
      ];
    case 'eu_ruhrbahn_zero':
      return [
        mkPool('ruh_basin_1', 95, 1, 9, 38, 84, 1.4, 0x456070, 0x172533),
        mkPool('ruh_basin_2', 1150, -1, 12, 42, 76, 1.5, 0x486475, 0x182633),
      ];
    case 'eu_alpine_fracture':
      return [
        mkPool('alp_tarn_1', 105, 1, 9, 34, 68, 1.8, 0x4f93a8, 0x1b465c),
      ];
    case 'in_thar_monsoon':
      return [
        // Twin monsoon stepwell pools flanking the Rajasthan palace gateway approach!
        mkPool('tha_pool_r', 120, 1, 8, 34, 78, 1.5, 0x8f6b47, 0x2f3b3a),
        mkPool('tha_pool_l', 120, -1, 8, 34, 78, 1.5, 0x8f6b47, 0x2f3b3a),
      ];
    default:
      return [];
  }
}

export function createWaterSystem(
  route: RouteDefinition,
  spline: TrackSpline,
  parent: THREE.Group,
  sharedAtmo: AtmosphereUniformState,
  skyHorizonHex: number,
  skyTopHex: number,
  seed: number,
): WaterSystemHandle | null {
  const pools = buildPoolsForRoute(route, spline);
  if (pools.length === 0) return null;

  const group = new THREE.Group();
  group.name = `WaterSystem_${route.id}`;
  parent.add(group);

  const ownedGeo: THREE.BufferGeometry[] = [];
  const ownedMat: THREE.Material[] = [];

  // Single shared planar mirror RenderTarget (resized dynamically on preset change)
  let rtWidth = 384;
  let rtHeight = 216;
  const reflectionRT = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
  });

  const texMatrix = new THREE.Matrix4();
  const mirrorCamera = new THREE.PerspectiveCamera();
  const frustum = new THREE.Frustum();
  const projScreenMat = new THREE.Matrix4();
  const tmpPlane = new THREE.Plane();
  const tmpNormal = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const tmpCamPos = new THREE.Vector3();
  const tmpClipPlane = new THREE.Vector4();
  const tmpQ = new THREE.Vector4();

  const runtimes: PoolRuntime[] = [];
  const rng = mulberry32(seed + 555);
  const subRockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const subRockMat = new THREE.MeshStandardMaterial({
    color: 0x4d4236,
    roughness: 0.72,
    metalness: 0.08,
  });
  ownedGeo.push(subRockGeo);
  ownedMat.push(subRockMat);
  const dummy = new THREE.Object3D();

  for (const spec of pools) {
    // 1. Submerged sandy/rocky floor with animated dual-layer caustics
    const floorGeo = new THREE.PlaneGeometry(spec.widthM * 1.04, spec.lengthM * 1.04, 1, 1);
    floorGeo.rotateX(-Math.PI / 2);
    ownedGeo.push(floorGeo);

    const floorMat = new THREE.ShaderMaterial({
      vertexShader: CAUSTIC_FLOOR_VERT,
      fragmentShader: CAUSTIC_FLOOR_FRAG,
      uniforms: {
        uTime: sharedAtmo.uTime,
        uShallowColor: { value: new THREE.Color(spec.shallowColor) },
        uSunColor: sharedAtmo.uSunColor,
        uDepth: { value: spec.depthM },
      },
    });
    ownedMat.push(floorMat);

    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.name = `WaterFloor_${spec.id}`;
    floorMesh.position.set(spec.centerX, spec.waterY - spec.depthM, spec.centerZ);
    floorMesh.rotation.y = spec.yawRad;
    floorMesh.castShadow = false;
    floorMesh.receiveShadow = false;
    group.add(floorMesh);

    // 2. Submerged riverbed boulders visible right beneath translucent water
    const rockCount = 12;
    const rocks = new THREE.InstancedMesh(subRockGeo, subRockMat, rockCount);
    rocks.name = `WaterRocks_${spec.id}`;
    rocks.castShadow = false;
    rocks.receiveShadow = false;
    const cosY = Math.cos(spec.yawRad);
    const sinY = Math.sin(spec.yawRad);
    for (let i = 0; i < rockCount; i++) {
      const lx = (rng() - 0.5) * spec.widthM * 0.62;
      const lz = (rng() - 0.5) * spec.lengthM * 0.68;
      const wx = spec.centerX + lx * cosY + lz * sinY;
      const wz = spec.centerZ - lx * sinY + lz * cosY;
      const sc = 1.0 + rng() * 2.2;
      dummy.position.set(wx, spec.waterY - spec.depthM + sc * 0.28, wz);
      dummy.rotation.set(rng() * 0.8, rng() * Math.PI * 2, rng() * 0.8);
      dummy.scale.set(sc * 1.1, sc * 0.52, sc * 0.95);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    group.add(rocks);

    // 3. Water mirror surface mesh (Fresnel + planar reflection + ripple normals)
    const waterGeo = new THREE.PlaneGeometry(spec.widthM, spec.lengthM, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    ownedGeo.push(waterGeo);

    const waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uReflectMap: { value: reflectionRT.texture },
        uTextureMatrix: { value: texMatrix.clone() },
        uUsePlanar: { value: 0 },
        uTime: sharedAtmo.uTime,
        uShallowColor: { value: new THREE.Color(spec.shallowColor) },
        uDeepColor: { value: new THREE.Color(spec.deepColor) },
        uSkyHorizon: { value: new THREE.Color(skyHorizonHex) },
        uSkyTop: { value: new THREE.Color(skyTopHex) },
        uSunDir: sharedAtmo.uSunDir,
        uSunColor: sharedAtmo.uSunColor,
        uFogColor: sharedAtmo.uFogColor,
        uFogDensity: sharedAtmo.uFogDensity,
        uFogBaseY: sharedAtmo.uFogBaseY,
        uFogHeightFalloff: sharedAtmo.uFogHeightFalloff,
      },
    });
    ownedMat.push(waterMat);

    const surfaceMesh = new THREE.Mesh(waterGeo, waterMat);
    surfaceMesh.name = `WaterSurface_${spec.id}`;
    surfaceMesh.position.set(spec.centerX, spec.waterY, spec.centerZ);
    surfaceMesh.rotation.y = spec.yawRad;
    surfaceMesh.renderOrder = 4;
    surfaceMesh.castShadow = false;
    surfaceMesh.receiveShadow = false;
    surfaceMesh.updateMatrixWorld(true);
    group.add(surfaceMesh);

    const worldBox = new THREE.Box3().setFromObject(surfaceMesh);
    worldBox.expandByScalar(4);

    runtimes.push({ spec, surfaceMesh, floorMesh, waterMat, floorMat, worldBox });
  }

  let planarActive = false;

  const ensureRtSize = (renderer: THREE.WebGLRenderer, preset: GraphicsPreset): void => {
    const scale = preset === 'medium' ? 0.35 : 0.5;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const targetW = Math.max(128, Math.min(640, Math.round(size.x * scale)));
    const targetH = Math.max(72, Math.min(360, Math.round(size.y * scale)));
    if (Math.abs(targetW - rtWidth) > 24 || Math.abs(targetH - rtHeight) > 24) {
      rtWidth = targetW;
      rtHeight = targetH;
      reflectionRT.setSize(rtWidth, rtHeight);
    }
  };

  const update = (timeSec: number): void => {
    sharedAtmo.uTime.value = timeSec;
  };

  const updateReflection = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    frameCount: number,
    preset: GraphicsPreset,
  ): boolean => {
    if (preset === 'low') {
      planarActive = false;
      for (let i = 0; i < runtimes.length; i++) {
        runtimes[i].waterMat.uniforms.uUsePlanar.value = 0;
      }
      return false;
    }

    // Frustum cull: find closest visible pool
    projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreenMat);

    let bestPool: PoolRuntime | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < runtimes.length; i++) {
      const rt = runtimes[i];
      if (!frustum.intersectsBox(rt.worldBox)) continue;
      const dx = rt.spec.centerX - camera.position.x;
      const dz = rt.spec.centerZ - camera.position.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < 620 * 620 && dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPool = rt;
      }
    }

    if (!bestPool) {
      planarActive = false;
      return false;
    }

    // Throttle Medium preset to every 2nd frame while keeping previous valid reflection RT
    if (preset === 'medium' && frameCount % 2 === 1 && planarActive) {
      return true;
    }

    ensureRtSize(renderer, preset);

    const mesh = bestPool.surfaceMesh;
    const planeY = bestPool.spec.waterY;
    if (camera.position.y <= planeY + 0.15) {
      planarActive = false;
      return false;
    }

    // Reflect main camera across horizontal water plane y = planeY
    tmpCamPos.copy(camera.position);
    tmpCamPos.y = 2 * planeY - tmpCamPos.y;
    camera.getWorldDirection(tmpLook);
    tmpTarget.copy(camera.position).addScaledVector(tmpLook, 25);
    tmpTarget.y = 2 * planeY - tmpTarget.y;

    mirrorCamera.fov = camera.fov;
    mirrorCamera.aspect = camera.aspect;
    mirrorCamera.near = camera.near;
    mirrorCamera.far = camera.far;
    mirrorCamera.position.copy(tmpCamPos);
    // Keep reflected up upright (avoids winding flip); oblique clip handles water plane
    mirrorCamera.up.set(0, 1, 0);
    mirrorCamera.lookAt(tmpTarget);
    mirrorCamera.updateMatrixWorld();
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);

    // Oblique near-plane clipping so underwater geometry never leaks into mirror
    tmpNormal.set(0, 1, 0);
    tmpPlane.setFromNormalAndCoplanarPoint(tmpNormal, mesh.position);
    tmpPlane.applyMatrix4(mirrorCamera.matrixWorldInverse);
    tmpClipPlane.set(tmpPlane.normal.x, tmpPlane.normal.y, tmpPlane.normal.z, tmpPlane.constant);
    const pm = mirrorCamera.projectionMatrix.elements;
    tmpQ.x = (Math.sign(tmpClipPlane.x) + pm[8]) / pm[0];
    tmpQ.y = (Math.sign(tmpClipPlane.y) + pm[9]) / pm[5];
    tmpQ.z = -1.0;
    tmpQ.w = (1.0 + pm[10]) / pm[14];
    const dot = tmpClipPlane.dot(tmpQ);
    if (Math.abs(dot) > 1e-4) {
      tmpClipPlane.multiplyScalar(2.0 / dot);
      pm[2] = tmpClipPlane.x;
      pm[6] = tmpClipPlane.y;
      pm[10] = tmpClipPlane.z + 1.0 - 0.002;
      pm[14] = tmpClipPlane.w;
    }

    // Update projective texture matrix for all pools sharing this water plane
    texMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    texMatrix.multiply(mirrorCamera.projectionMatrix);
    texMatrix.multiply(mirrorCamera.matrixWorldInverse);

    for (let i = 0; i < runtimes.length; i++) {
      const rt = runtimes[i];
      const uMat = rt.waterMat.uniforms.uTextureMatrix.value as THREE.Matrix4;
      uMat.copy(texMatrix).multiply(rt.surfaceMesh.matrixWorld);
      rt.waterMat.uniforms.uUsePlanar.value = Math.abs(rt.spec.waterY - planeY) < 6 ? 1 : 0;
    }

    // Render scene into mirror RT with water surface hidden
    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevGroupVis = group.visible;
    group.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(reflectionRT);
    renderer.clear();
    renderer.render(scene, mirrorCamera);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    group.visible = prevGroupVis;

    planarActive = true;
    return true;
  };

  const dispose = (): void => {
    parent.remove(group);
    reflectionRT.dispose();
    for (const g of ownedGeo) g.dispose();
    for (const m of ownedMat) m.dispose();
  };

  return {
    group,
    pools,
    hasActiveReflection: () => planarActive,
    update,
    updateReflection,
    dispose,
  };
}
