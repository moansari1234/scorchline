/**
 * SCORCHLINE — Stylized Graphic-Novel Sky Dome & Dynamic Weather System.
 * Borderlands x Art of Rally palette: vibrant cobalt cerulean zenith ->
 * crisp sky blue -> warm apricot-gold horizon, oversized cream-yellow sun disc,
 * and flat-bottom stylized cel-shaded cumulus cloud bands.
 */

import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type {
  GraphicsPreset,
  RouteLightingPalette,
  RouteVariant,
  WeatherType,
} from '../core/types';
import { ASSET_BASE_URL, GRAPHICS_PRESETS } from '../core/constants';
import { clamp, mulberry32 } from '../core/math';

export interface SkyWeatherHandle {
  readonly group: THREE.Group;
  readonly skyMesh: THREE.Mesh;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly weatherPoints: THREE.Points | null;
  update(dt: number, cameraPos: THREE.Vector3, shadowTargetPos?: THREE.Vector3): void;
  setGraphicsPreset(preset: GraphicsPreset): void;
  setSandstormProgress(progress01: number): void;
  syncAtmosphere(
    sunDir: THREE.Vector3,
    fogColor: number | THREE.Color,
    fogDensity: number,
    sunColor: number | THREE.Color,
  ): void;
  dispose(): void;
}

const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTopColor;
uniform vec3 uMidColor;
uniform vec3 uHorizonColor;
uniform vec3 uBottomColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTime;
uniform float uStorm;
uniform float uFlash;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.3);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec3 d = normalize(vWorldDir);
  float h = d.y;

  // Crisp 3-stop graphic-novel sky: cobalt -> sky blue -> warm apricot-gold
  vec3 sky;
  if (h >= 0.0) {
    float t1 = smoothstep(0.0, 0.24, h);
    float t2 = smoothstep(0.20, 0.68, h);
    sky = mix(uHorizonColor, uMidColor, t1);
    sky = mix(sky, uTopColor, t2);
  } else {
    sky = mix(uHorizonColor, uBottomColor, smoothstep(0.0, 0.35, -h));
  }

  // Stylized flat-bottom cel-shaded cumulus cloud bands
  if (h > 0.04) {
    vec2 uv = d.xz / (h + 0.16);
    float drift = uTime * (0.015 + uStorm * 0.055);
    float c1 = noise2(vec2(uv.x * 1.15 + drift, uv.y * 0.72));
    float c2 = noise2(vec2(uv.x * 2.4 - drift * 0.6, uv.y * 1.55 + 3.1));
    float cloudShape = c1 * 0.72 + c2 * 0.28;
    float bandMask = smoothstep(0.06, 0.11, h) * smoothstep(0.55, 0.26, h);
    float cloudBody = smoothstep(0.54 - uStorm * 0.16, 0.58 - uStorm * 0.16, cloudShape) * bandMask;
    float cloudShadow = smoothstep(0.06, 0.14, h) * (1.0 - smoothstep(0.14, 0.22, h));
    vec3 cLit = mix(vec3(0.99, 0.94, 0.84), vec3(0.62, 0.52, 0.48), uStorm);
    vec3 cShade = mix(vec3(0.84, 0.66, 0.56), vec3(0.32, 0.26, 0.36), uStorm);
    sky = mix(sky, mix(cLit, cShade, cloudShadow * 0.75), cloudBody * 0.88);
  }

  // Stylized oversized cream-yellow sun disc with crisp graphic ring
  float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
  float halo = smoothstep(0.965, 0.985, sunAmt) * (1.0 - uStorm * 0.75);
  float disc = smoothstep(0.9925, 0.9945, sunAmt) * (1.0 - uStorm * 0.68);
  sky = mix(sky, uSunColor * 1.05, halo * 0.32);
  sky = mix(sky, vec3(1.0, 0.95, 0.72), disc);

  // Sheet lightning boost during sandstorm/overcast
  sky += vec3(0.82, 0.88, 1.0) * uFlash * 0.65;
  gl_FragColor = vec4(sky, 1.0);
}
`;

const WEATHER_VERT = /* glsl */ `
uniform float uPointScale;
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uPointScale / max(-mv.z, 2.0), 1.5, 14.0);
  gl_Position = projectionMatrix * mv;
}
`;

const WEATHER_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uStreakMode;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  if (uStreakMode > 0.5) {
    vec2 r = vec2(c.x * 0.82 - c.y * 0.57, c.x * 0.57 + c.y * 0.82);
    float d = abs(r.x) * 8.0 + abs(r.y) * 1.9;
    float a = (1.0 - smoothstep(0.2, 0.9, d)) * vAlpha;
    if (a < 0.04) discard;
    gl_FragColor = vec4(uColor, a);
  } else {
    float a = step(length(c), 0.44) * vAlpha;
    if (a < 0.04) discard;
    gl_FragColor = vec4(uColor, a);
  }
}
`;

function isStormWeather(w: WeatherType, variant: RouteVariant): boolean {
  return (
    variant === 'storm' ||
    w === 'storm_front' ||
    w === 'twilight_ash_storm' ||
    w === 'ochre_monsoon_gale' ||
    w === 'alpine_sleet_mist'
  );
}

const BOX_X = 140;
const BOX_Y = 56;
const BOX_Z = 140;

export async function loadOptionalHdriEnvironment(
  renderer: THREE.WebGLRenderer,
  hdriId: string,
): Promise<{ envRT: THREE.WebGLRenderTarget; dispose: () => void } | null> {
  if (typeof fetch === 'undefined') return null;
  const url = `${ASSET_BASE_URL}/textures/hdri/${hdriId}.hdr`;
  try {
    const loader = new HDRLoader();
    const hdrTex = await loader.loadAsync(url);
    hdrTex.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(hdrTex);
    hdrTex.dispose();
    pmrem.dispose();
    return { envRT, dispose: () => envRT.dispose() };
  } catch {
    return null;
  }
}

export function createSkyWeather(
  scene: THREE.Scene,
  palette: RouteLightingPalette,
  variant: RouteVariant = 'standard',
  preset: GraphicsPreset = 'medium',
  seed = 1337,
): SkyWeatherHandle {
  const group = new THREE.Group();
  group.name = 'SkyWeatherRig';
  scene.add(group);

  const stormy = isStormWeather(palette.weather, variant);
  const sunVec = new THREE.Vector3(palette.sunDir[0], palette.sunDir[1], palette.sunDir[2]).normalize();

  // Vibrant sunlit comic sky colors (overriding muddy brown palettes)
  const baseTop = stormy ? new THREE.Color(0x1f314a) : new THREE.Color(0x2665a6);
  const baseMid = stormy ? new THREE.Color(0x476480) : new THREE.Color(0x5b9ed1);
  const baseHorizon = stormy ? new THREE.Color(0xc48b62) : new THREE.Color(0xf4b96b);
  const baseBottom = new THREE.Color(0xc4753d);
  const baseFog = stormy ? new THREE.Color(0xb88664) : new THREE.Color(0xeab06e);
  const baseFogDensity = stormy ? 0.0018 : 0.0012;
  const baseSun = new THREE.Color(0xfff2b8);

  scene.background = baseFog.clone();
  scene.fog = new THREE.FogExp2(baseFog.getHex(), baseFogDensity);

  const skyGeo = new THREE.SphereGeometry(2800, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: baseTop.clone() },
      uMidColor: { value: baseMid.clone() },
      uHorizonColor: { value: baseHorizon.clone() },
      uBottomColor: { value: baseBottom.clone() },
      uSunDir: { value: sunVec.clone() },
      uSunColor: { value: baseSun.clone() },
      uTime: { value: 0 },
      uStorm: { value: stormy ? 0.45 : 0.0 },
      uFlash: { value: 0 },
    },
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'SkyDome';
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -1000;
  group.add(skyMesh);

  const hemiLight = new THREE.HemisphereLight(0x8ec5f0, 0x5c3658, palette.hemiIntensity * 0.95);
  group.add(hemiLight);

  const cfg = GRAPHICS_PRESETS[preset];
  const sunLight = new THREE.DirectionalLight(0xfff0cc, Math.max(palette.sunIntensity, 2.4));
  sunLight.name = 'SunLight';
  sunLight.position.copy(sunVec).multiplyScalar(220);
  sunLight.castShadow = cfg.shadowsEnabled;
  sunLight.shadow.mapSize.set(Math.max(512, cfg.shadowMapSize), Math.max(512, cfg.shadowMapSize));
  const f = cfg.shadowFrustumM;
  sunLight.shadow.camera.left = -f;
  sunLight.shadow.camera.right = f;
  sunLight.shadow.camera.top = f;
  sunLight.shadow.camera.bottom = -f;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 520;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  group.add(sunLight);
  group.add(sunLight.target);

  // Crisp graphic dust/rain weather streaks
  const rng = mulberry32(seed);
  const maxParticles = 420;
  const offsets = new Float32Array(maxParticles * 3);
  const positions = new Float32Array(maxParticles * 3);
  const sizes = new Float32Array(maxParticles);
  const alphas = new Float32Array(maxParticles);
  const speeds = new Float32Array(maxParticles);

  for (let i = 0; i < maxParticles; i++) {
    offsets[i * 3] = rng() * BOX_X;
    offsets[i * 3 + 1] = rng() * BOX_Y;
    offsets[i * 3 + 2] = rng() * BOX_Z;
    sizes[i] = stormy ? 3.5 + rng() * 4.5 : 2.0 + rng() * 2.5;
    alphas[i] = (stormy ? 0.52 : 0.28) * (0.5 + rng() * 0.5);
    speeds[i] = 0.75 + rng() * 0.6;
  }

  const weatherGeo = new THREE.BufferGeometry();
  weatherGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  weatherGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  weatherGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

  const weatherMat = new THREE.ShaderMaterial({
    vertexShader: WEATHER_VERT,
    fragmentShader: WEATHER_FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: new THREE.Color(stormy ? 0xd9e8f5 : 0xf7cf92) },
      uPointScale: { value: 135 },
      uStreakMode: { value: stormy ? 1.0 : 0.0 },
    },
  });
  const weatherPoints = new THREE.Points(weatherGeo, weatherMat);
  weatherPoints.name = 'WeatherParticles';
  weatherPoints.frustumCulled = false;
  group.add(weatherPoints);

  // Last-Lap Sandstorm Wall Curtain
  const stormWallGeo = new THREE.CylinderGeometry(42, 42, 34, 16, 1, true);
  const stormWallMat = new THREE.MeshBasicMaterial({
    color: 0x7c3e1b,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const stormWall = new THREE.Mesh(stormWallGeo, stormWallMat);
  stormWall.name = 'SandstormWall';
  stormWall.visible = false;
  stormWall.frustumCulled = false;
  stormWall.renderOrder = 2;
  group.add(stormWall);

  let activePreset = preset;
  let activeCount = preset === 'low' ? 120 : preset === 'medium' ? 240 : maxParticles;
  weatherGeo.setDrawRange(0, activeCount);

  let elapsed = 0;
  let flash = 0;
  let sandstormProgress = 0;
  let nextLightningIn = 4.0 + rng() * 6.0;
  const baseSunIntensity = sunLight.intensity;
  const baseHemiIntensity = hemiLight.intensity;
  const stormTop = new THREE.Color(0x301b16);
  const stormMid = new THREE.Color(0x6b3a1e);
  const stormHorizon = new THREE.Color(0xb8662e);
  const stormFog = new THREE.Color(0x7d3f1a);
  const tmpCol = new THREE.Color();

  const setGraphicsPreset = (next: GraphicsPreset): void => {
    activePreset = next;
    const c = GRAPHICS_PRESETS[next];
    sunLight.castShadow = c.shadowsEnabled;
    activeCount = next === 'low' ? 120 : next === 'medium' ? 240 : maxParticles;
    weatherGeo.setDrawRange(0, activeCount);
  };

  const setSandstormProgress = (progress01: number): void => {
    const p = clamp(progress01, 0, 1);
    sandstormProgress = p;
    skyMat.uniforms.uStorm.value = clamp((stormy ? 0.45 : 0) + p, 0, 1);
    skyMat.uniforms.uTopColor.value.copy(baseTop).lerp(stormTop, p);
    skyMat.uniforms.uMidColor.value.copy(baseMid).lerp(stormMid, p);
    skyMat.uniforms.uHorizonColor.value.copy(baseHorizon).lerp(stormHorizon, p);
    weatherMat.uniforms.uStreakMode.value = p > 0.2 || stormy ? 1.0 : 0.0;
    stormWall.visible = p > 0.05;
    stormWallMat.opacity = p * 0.56;

    if (scene.fog instanceof THREE.FogExp2) {
      tmpCol.copy(baseFog).lerp(stormFog, p);
      scene.fog.color.copy(tmpCol);
      scene.fog.density = baseFogDensity + (0.025 - baseFogDensity) * p * p;
      if (scene.background instanceof THREE.Color) scene.background.copy(tmpCol);
    }
    sunLight.intensity = baseSunIntensity * (1 - p * 0.62);
    hemiLight.intensity = baseHemiIntensity * (1 - p * 0.58);
  };

  const syncAtmosphere = (
    nextSunDir: THREE.Vector3,
    fogColor: number | THREE.Color,
    fogDensity: number,
    sunColor: number | THREE.Color,
  ): void => {
    sunVec.copy(nextSunDir).normalize();
    skyMat.uniforms.uSunDir.value.copy(sunVec);
    skyMat.uniforms.uSunColor.value.set(sunColor);
    if (scene.fog instanceof THREE.FogExp2 && sandstormProgress < 0.02) {
      scene.fog.color.set(fogColor);
      scene.fog.density = Math.min(fogDensity, 0.0022);
    }
    sunLight.color.set(sunColor);
  };

  const update = (dt: number, cameraPos: THREE.Vector3, shadowTargetPos?: THREE.Vector3): void => {
    elapsed += dt;
    skyMat.uniforms.uTime.value = elapsed;
    skyMesh.position.set(cameraPos.x, cameraPos.y * 0.15, cameraPos.z);
    if (stormWall.visible) {
      stormWall.position.set(cameraPos.x, cameraPos.y + 5, cameraPos.z);
    }

    if (stormy || sandstormProgress > 0.6) {
      nextLightningIn -= dt;
      if (nextLightningIn <= 0) {
        flash = 0.7;
        nextLightningIn = 3.5 + Math.random() * 5.0;
      }
      flash = Math.max(0, flash - dt * 4.0);
      skyMat.uniforms.uFlash.value = flash;
    }

    if (shadowTargetPos && sunLight.castShadow) {
      const c = GRAPHICS_PRESETS[activePreset];
      const texel = (c.shadowFrustumM * 2) / Math.max(1, c.shadowMapSize);
      const sx = Math.round(shadowTargetPos.x / texel) * texel;
      const sy = Math.round(shadowTargetPos.y / texel) * texel;
      const sz = Math.round(shadowTargetPos.z / texel) * texel;
      sunLight.target.position.set(sx, sy, sz);
      sunLight.position.set(sx + sunVec.x * 220, sy + sunVec.y * 220, sz + sunVec.z * 220);
      sunLight.target.updateMatrixWorld();
    }

    const posAttr = weatherGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const dx = (stormy ? 20 : 7) * (1 + sandstormProgress * 2.5) * dt;
    const dy = (stormy ? -18 : -0.8) * dt;
    const dz = (stormy ? 10 : 3) * (1 + sandstormProgress * 2.0) * dt;

    for (let i = 0; i < activeCount; i++) {
      const i3 = i * 3;
      const sp = speeds[i];
      let ox = (offsets[i3] + dx * sp) % BOX_X;
      let oy = (offsets[i3 + 1] + dy * sp) % BOX_Y;
      let oz = (offsets[i3 + 2] + dz * sp) % BOX_Z;
      if (ox < 0) ox += BOX_X;
      if (oy < 0) oy += BOX_Y;
      if (oz < 0) oz += BOX_Z;
      offsets[i3] = ox;
      offsets[i3 + 1] = oy;
      offsets[i3 + 2] = oz;
      arr[i3] = cameraPos.x + ox - BOX_X * 0.5;
      arr[i3 + 1] = cameraPos.y + 8 + oy - BOX_Y * 0.5;
      arr[i3 + 2] = cameraPos.z + oz - BOX_Z * 0.5;
    }
    posAttr.needsUpdate = true;
  };

  const dispose = (): void => {
    scene.remove(group);
    skyGeo.dispose();
    skyMat.dispose();
    weatherGeo.dispose();
    weatherMat.dispose();
    stormWallGeo.dispose();
    stormWallMat.dispose();
    sunLight.shadow.map?.dispose();
  };

  return {
    group,
    skyMesh,
    sunLight,
    hemiLight,
    weatherPoints,
    update,
    setGraphicsPreset,
    setSandstormProgress,
    syncAtmosphere,
    dispose,
  };
}
