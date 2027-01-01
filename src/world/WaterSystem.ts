/**
 * SCORCHLINE — Stylized Cel-Shaded Turquoise Oasis & Basin Water System.
 * Fast graphic-novel look matching Borderlands x Art of Rally:
 * - Zero heavy planar mirror WebGLRenderTarget pass (`updateReflection` returns
 *   false so FPS stays locked at 60!)
 * - Crisp turquoise water (#1fa4b5) with animated white comic ripple rings,
 *   caustic contour loops, and solid cream shoreline foam edge.
 */

import * as THREE from 'three';
import type { GraphicsPreset } from '../core/types';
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

const CEL_WATER_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CEL_WATER_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uWaterColor;
uniform vec3 uDeepColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vec2 e = (vUv - 0.5) * 2.0;
  float r = length(e);
  if (r > 0.98) discard;

  // Stepped turquoise cel-water bands + crisp cream shoreline foam edge
  float foam = step(0.84, r + sin(vWorldPos.x * 0.35 + uTime * 2.2) * 0.03);
  float ink = step(0.95, r);
  float ripple = sin(vWorldPos.x * 0.55 + uTime * 1.9) * cos(vWorldPos.z * 0.48 - uTime * 1.6);
  float caustic = step(0.68, abs(ripple));
  float deep = step(r, 0.56);

  vec3 col = mix(uWaterColor, uDeepColor, deep * 0.55);
  col = mix(col, vec3(0.86, 0.97, 0.98), caustic * 0.45);
  col = mix(col, vec3(0.96, 0.93, 0.85), foam);
  col = mix(col, vec3(0.08, 0.06, 0.07), ink);

  float dist = length(vWorldPos - cameraPosition);
  float fogAmt = clamp(1.0 - exp(-uFogDensity * uFogDensity * dist * dist), 0.0, 1.0);
  col = mix(col, uFogColor, fogAmt);
  gl_FragColor = vec4(col, 1.0);
}
`;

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
    return {
      id,
      centerX: smp.pos.x + smp.right.x * side * latDist,
      centerZ: smp.pos.z + smp.right.z * side * latDist,
      waterY: smp.pos.y - 1.15,
      widthM,
      lengthM,
      yawRad: Math.atan2(-smp.tangent.x, -smp.tangent.z),
      depthM,
      shallowColor,
      deepColor,
    };
  };

  switch (route.id) {
    case 'usa_mojave_bloodway':
      return [
        mkPool('moj_oasis_1', 95, 1, 9, 34, 72, 1.2, 0x1fa4b5, 0x117087),
        mkPool('moj_oasis_2', 1480, -1, 10, 38, 66, 1.2, 0x1fa4b5, 0x117087),
      ];
    case 'usa_hoover_dam':
      return [
        mkPool('hoo_res_1', 120, 1, 10, 44, 88, 1.6, 0x1fa4b5, 0x10647d),
        mkPool('hoo_res_2', 590, -1, 12, 46, 82, 1.6, 0x1fa4b5, 0x10647d),
      ];
    case 'usa_texas_scrapway':
      return [
        mkPool('tex_marsh_1', 95, 1, 9, 44, 92, 1.0, 0x269ea0, 0x146572),
      ];
    case 'eu_ruhrbahn_zero':
      return [
        mkPool('ruh_basin_1', 95, 1, 9, 38, 84, 1.1, 0x2a8fb0, 0x144f75),
      ];
    case 'eu_alpine_fracture':
      return [
        mkPool('alp_tarn_1', 105, 1, 9, 34, 68, 1.3, 0x2ea8c4, 0x15658a),
      ];
    case 'in_thar_monsoon':
      return [
        mkPool('tha_pool_r', 120, 1, 8, 34, 78, 1.2, 0x2299a8, 0x145d75),
        mkPool('tha_pool_l', 120, -1, 8, 34, 78, 1.2, 0x2299a8, 0x145d75),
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
  _skyHorizonHex: number,
  _skyTopHex: number,
  _seed: number,
): WaterSystemHandle | null {
  const pools = buildPoolsForRoute(route, spline);
  if (pools.length === 0) return null;

  const group = new THREE.Group();
  group.name = `WaterSystem_${route.id}`;
  parent.add(group);

  const ownedGeo: THREE.BufferGeometry[] = [];
  const ownedMat: THREE.Material[] = [];

  for (const spec of pools) {
    const geo = new THREE.PlaneGeometry(spec.widthM, spec.lengthM, 1, 1);
    geo.rotateX(-Math.PI / 2);
    ownedGeo.push(geo);

    const mat = new THREE.ShaderMaterial({
      vertexShader: CEL_WATER_VERT,
      fragmentShader: CEL_WATER_FRAG,
      uniforms: {
        uTime: sharedAtmo.uTime,
        uWaterColor: { value: new THREE.Color(spec.shallowColor) },
        uDeepColor: { value: new THREE.Color(spec.deepColor) },
        uFogColor: sharedAtmo.uFogColor,
        uFogDensity: sharedAtmo.uFogDensity,
      },
    });
    ownedMat.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `WaterSurface_${spec.id}`;
    mesh.position.set(spec.centerX, spec.waterY, spec.centerZ);
    mesh.rotation.y = spec.yawRad;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  }

  return {
    group,
    pools,
    hasActiveReflection: () => false,
    update: (timeSec: number) => {
      sharedAtmo.uTime.value = timeSec;
    },
    updateReflection: () => false,
    dispose: () => {
      parent.remove(group);
      for (const g of ownedGeo) g.dispose();
      for (const m of ownedMat) m.dispose();
    },
  };
}
