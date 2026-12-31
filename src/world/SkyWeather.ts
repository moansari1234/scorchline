/**
 * SCORCHLINE — Atmospheric Sky Dome Shader, Lighting Rig & Dynamic Weather System.
 *
 * - Custom GLSL sky dome with Rayleigh/dust haze gradient, Mie sun glow,
 *   animated cloud wisps, storm darkening, and lightning flash hook.
 * - Optional CC0 1K HDRI environment reflection loader (`HDRLoader` — Three 0.188)
 *   for gleaming chrome superchargers & painted armor with zero console errors
 *   if offline.
 * - Dynamic wrapping weather particle field tuned per biome & storm variant
 *   (Mojave dust swirls, salt gusts, furnace embers, Ruhrbahn ash/rain storm,
 *   Alpine sleet mist, Thar monsoon ochre gale streaks + sheet lightning).
 * - Full `dispose()` freeing all GPU buffers, shaders, and textures.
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
import { mulberry32, clamp } from '../core/math';

export interface SkyWeatherHandle {
  readonly group: THREE.Group;
  readonly skyMesh: THREE.Mesh;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly weatherPoints: THREE.Points | null;
  update(dt: number, cameraPos: THREE.Vector3, shadowTargetPos?: THREE.Vector3): void;
  setGraphicsPreset(preset: GraphicsPreset): void;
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
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTopColor;
uniform vec3 uHorizonColor;
uniform vec3 uBottomColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTime;
uniform float uStorm;
uniform float uFlash;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vWorldDir);
  float h = clamp(d.y, -1.0, 1.0);

  // Three-stop horizon gradient with atmospheric dust band
  vec3 sky = h >= 0.0
    ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.58))
    : mix(uHorizonColor, uBottomColor, pow(clamp(-h, 0.0, 1.0), 0.45));

  // Warm dust haze bandhugging the horizon
  float band = exp(-abs(h - 0.03) * 8.5);
  sky = mix(sky, uHorizonColor * (1.12 - 0.25 * uStorm), band * 0.45);

  // Cloud / dust wisps in upper hemisphere
  if (h > -0.05) {
    vec2 uv = d.xz / (max(h, 0.08) + 0.14);
    uv *= 1.35;
    uv.x += uTime * (0.012 + uStorm * 0.045);
    uv.y += uTime * (0.005 + uStorm * 0.018);
    float c = fbm(uv);
    float density = smoothstep(0.42 - uStorm * 0.18, 0.82, c) * smoothstep(-0.02, 0.18, h);
    vec3 cloudTint = mix(uHorizonColor * 1.08, uTopColor * 0.52, 0.35 + uStorm * 0.45);
    sky = mix(sky, cloudTint, density * (0.28 + uStorm * 0.48));
  }

  // Sun disc + Mie scattering glow (muted during thick storm)
  float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
  float glowWide = pow(sunAmt, 6.0) * (0.34 - uStorm * 0.18);
  float glowTight = pow(sunAmt, 64.0) * (0.55 - uStorm * 0.32);
  float disc = smoothstep(0.9965, 0.9990, sunAmt) * (1.0 - uStorm * 0.72);
  sky += uSunColor * (glowWide + glowTight + disc * 1.65);

  // Storm darkening & distant sheet lightning flash
  sky *= mix(1.0, 0.72, uStorm);
  sky += vec3(0.72, 0.80, 1.0) * uFlash * (0.35 + smoothstep(0.0, 0.65, h) * 0.55);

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
  gl_PointSize = clamp(aSize * uPointScale / max(-mv.z, 1.5), 1.5, 22.0);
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
    // Elongated angled rain / dust streak
    vec2 r = vec2(c.x * 0.82 - c.y * 0.57, c.x * 0.57 + c.y * 0.82);
    float d = abs(r.x) * 7.5 + abs(r.y) * 1.85;
    float a = (1.0 - smoothstep(0.18, 0.95, d)) * vAlpha;
    if (a < 0.02) discard;
    gl_FragColor = vec4(uColor, a);
  } else {
    float r = length(c) * 2.0;
    float a = (1.0 - smoothstep(0.1, 1.0, r)) * vAlpha;
    if (a < 0.02) discard;
    gl_FragColor = vec4(uColor, a);
  }
}
`;

interface WeatherStyle {
  readonly color: number;
  readonly opacity: number;
  readonly driftX: number;
  readonly driftY: number;
  readonly driftZ: number;
  readonly sizeMin: number;
  readonly sizeMax: number;
  readonly streak: boolean;
  readonly lightning: boolean;
  readonly stormFactor: number;
  readonly countMult: number;
}

function getWeatherStyle(weather: WeatherType, variant: RouteVariant): WeatherStyle {
  const stormBoost = variant === 'storm' ? 0.42 : 0;
  switch (weather) {
    case 'salt_gusts':
      return {
        color: 0xefe7d6,
        opacity: 0.45,
        driftX: 28,
        driftY: -1.5,
        driftZ: 10,
        sizeMin: 1.8,
        sizeMax: 4.5,
        streak: true,
        lightning: false,
        stormFactor: clamp(0.15 + stormBoost, 0, 1),
        countMult: variant === 'storm' ? 1.1 : 0.65,
      };
    case 'ash_embers':
      return {
        color: 0xff8a3b,
        opacity: 0.72,
        driftX: 7,
        driftY: 3.2,
        driftZ: 5,
        sizeMin: 2.0,
        sizeMax: 5.5,
        streak: false,
        lightning: false,
        stormFactor: clamp(0.42 + stormBoost, 0, 1),
        countMult: 0.9,
      };
    case 'storm_front':
      return {
        color: 0xd0be99,
        opacity: 0.52,
        driftX: 24,
        driftY: -22,
        driftZ: 8,
        sizeMin: 4.0,
        sizeMax: 8.5,
        streak: true,
        lightning: true,
        stormFactor: clamp(0.55 + stormBoost, 0, 1),
        countMult: 1.0,
      };
    case 'twilight_ash_storm':
      return {
        color: 0xb7c6de,
        opacity: 0.56,
        driftX: 16,
        driftY: -28,
        driftZ: 9,
        sizeMin: 4.2,
        sizeMax: 9.0,
        streak: true,
        lightning: true,
        stormFactor: clamp(0.68 + stormBoost * 0.6, 0, 1),
        countMult: 1.15,
      };
    case 'alpine_sleet_mist':
      return {
        color: 0xdce6f0,
        opacity: 0.55,
        driftX: 11,
        driftY: -12,
        driftZ: 6,
        sizeMin: 2.6,
        sizeMax: 6.0,
        streak: false,
        lightning: false,
        stormFactor: clamp(0.48 + stormBoost * 0.6, 0, 1),
        countMult: 0.95,
      };
    case 'ochre_monsoon_gale':
      return {
        color: 0xebb067,
        opacity: 0.64,
        driftX: 34,
        driftY: -14,
        driftZ: 14,
        sizeMin: 4.5,
        sizeMax: 10.0,
        streak: true,
        lightning: true,
        stormFactor: 0.88,
        countMult: 1.25,
      };
    case 'golden_dust':
      return {
        color: 0xf4b686,
        opacity: 0.44,
        driftX: 10,
        driftY: 0.4,
        driftZ: 4,
        sizeMin: 2.2,
        sizeMax: 5.5,
        streak: false,
        lightning: false,
        stormFactor: clamp(0.18 + stormBoost, 0, 1),
        countMult: 0.72,
      };
    case 'amber_dusk':
      return {
        color: 0xffa66b,
        opacity: 0.38,
        driftX: 8,
        driftY: 0.6,
        driftZ: 3,
        sizeMin: 2.0,
        sizeMax: 5.0,
        streak: false,
        lightning: false,
        stormFactor: clamp(0.24 + stormBoost, 0, 1),
        countMult: 0.65,
      };
    case 'clear_dust':
      return {
        color: 0xdca06b,
        opacity: 0.44,
        driftX: 15,
        driftY: -0.6,
        driftZ: 6,
        sizeMin: 2.4,
        sizeMax: 5.8,
        streak: false,
        lightning: false,
        stormFactor: clamp(0.22 + stormBoost, 0, 1),
        countMult: 0.8,
      };
    case 'clear_haze':
    default:
      return {
        color: 0xe6be91,
        opacity: 0.3,
        driftX: 6,
        driftY: 0.3,
        driftZ: 2.5,
        sizeMin: 1.8,
        sizeMax: 4.5,
        streak: false,
        lightning: false,
        stormFactor: clamp(0.08 + stormBoost, 0, 1),
        countMult: 0.45,
      };
  }
}

const BOX_X = 160;
const BOX_Y = 64;
const BOX_Z = 160;

/**
 * Load an optional CC0 1K equirectangular HDRI from `public/assets/textures/hdri/`
 * into `scene.environment` using PMREMGenerator. Silently returns null offline.
 */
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
    return {
      envRT,
      dispose: () => envRT.dispose(),
    };
  } catch {
    return null;
  }
}

/**
 * Creates the full route atmospheric rig: custom GLSL sky dome, sun + hemi lights,
 * exponential fog, and dynamic wrapping weather particle sheet.
 */
export function createSkyWeather(
  scene: THREE.Scene,
  palette: RouteLightingPalette,
  variant: RouteVariant = 'standard',
  preset: GraphicsPreset = 'high',
  seed = 1337,
): SkyWeatherHandle {
  const group = new THREE.Group();
  group.name = 'SkyWeatherRig';
  scene.add(group);

  const weatherStyle = getWeatherStyle(palette.weather, variant);
  const sunVec = new THREE.Vector3(palette.sunDir[0], palette.sunDir[1], palette.sunDir[2]).normalize();

  // Fog
  scene.background = new THREE.Color(palette.fogColor);
  scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);

  // Sky Dome (radius 2800 stays comfortably inside RenderEngine far=5000)
  const skyGeo = new THREE.SphereGeometry(2800, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(palette.skyTop) },
      uHorizonColor: { value: new THREE.Color(palette.skyHorizon) },
      uBottomColor: { value: new THREE.Color(palette.skyBottom) },
      uSunDir: { value: sunVec.clone() },
      uSunColor: { value: new THREE.Color(palette.sunColor) },
      uTime: { value: 0 },
      uStorm: { value: weatherStyle.stormFactor },
      uFlash: { value: 0 },
    },
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'SkyDome';
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -1000;
  group.add(skyMesh);

  // Hemisphere bounce light
  const hemiLight = new THREE.HemisphereLight(
    palette.hemiSky,
    palette.hemiGround,
    palette.hemiIntensity,
  );
  group.add(hemiLight);

  // Directional Sun light w/ texel-snapped shadow frustum
  const presetCfg = GRAPHICS_PRESETS[preset];
  const sunLight = new THREE.DirectionalLight(palette.sunColor, palette.sunIntensity);
  sunLight.name = 'SunLight';
  sunLight.position.copy(sunVec).multiplyScalar(220);
  sunLight.castShadow = presetCfg.shadowsEnabled;
  sunLight.shadow.mapSize.set(presetCfg.shadowMapSize, presetCfg.shadowMapSize);
  const frustum = presetCfg.shadowFrustumM;
  sunLight.shadow.camera.left = -frustum;
  sunLight.shadow.camera.right = frustum;
  sunLight.shadow.camera.top = frustum;
  sunLight.shadow.camera.bottom = -frustum;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 520;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  group.add(sunLight);
  group.add(sunLight.target);

  // Dynamic Weather Particles (allocated once, zero GC in update loop)
  const rng = mulberry32(seed);
  const maxParticles = Math.max(120, Math.round(GRAPHICS_PRESETS.ultra.particleCap * 0.72));
  const offsets = new Float32Array(maxParticles * 3); // relative positions inside [0..BOX)
  const positions = new Float32Array(maxParticles * 3);
  const sizes = new Float32Array(maxParticles);
  const alphas = new Float32Array(maxParticles);
  const speeds = new Float32Array(maxParticles);

  for (let i = 0; i < maxParticles; i++) {
    offsets[i * 3] = rng() * BOX_X;
    offsets[i * 3 + 1] = rng() * BOX_Y;
    offsets[i * 3 + 2] = rng() * BOX_Z;
    sizes[i] = weatherStyle.sizeMin + rng() * (weatherStyle.sizeMax - weatherStyle.sizeMin);
    alphas[i] = weatherStyle.opacity * (0.45 + rng() * 0.55);
    speeds[i] = 0.7 + rng() * 0.65;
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
    blending: weatherStyle.color === 0xff8a3b ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uColor: { value: new THREE.Color(weatherStyle.color) },
      uPointScale: { value: 165 },
      uStreakMode: { value: weatherStyle.streak ? 1.0 : 0.0 },
    },
  });

  const weatherPoints = new THREE.Points(weatherGeo, weatherMat);
  weatherPoints.name = 'WeatherParticles';
  weatherPoints.frustumCulled = false;
  group.add(weatherPoints);

  let activePreset = preset;
  let activeCount = Math.min(
    maxParticles,
    Math.max(80, Math.round(GRAPHICS_PRESETS[preset].particleCap * weatherStyle.countMult)),
  );
  weatherGeo.setDrawRange(0, activeCount);

  let elapsed = 0;
  let flash = 0;
  let nextLightningIn = 3.5 + rng() * 7.5;
  const baseSunIntensity = palette.sunIntensity;
  const baseHemiIntensity = palette.hemiIntensity;

  const setGraphicsPreset = (next: GraphicsPreset): void => {
    activePreset = next;
    const cfg = GRAPHICS_PRESETS[next];
    sunLight.castShadow = cfg.shadowsEnabled;
    if (sunLight.shadow.mapSize.x !== cfg.shadowMapSize) {
      sunLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }
    const f = cfg.shadowFrustumM;
    sunLight.shadow.camera.left = -f;
    sunLight.shadow.camera.right = f;
    sunLight.shadow.camera.top = f;
    sunLight.shadow.camera.bottom = -f;
    sunLight.shadow.camera.updateProjectionMatrix();

    activeCount = Math.min(
      maxParticles,
      Math.max(60, Math.round(cfg.particleCap * weatherStyle.countMult * 0.72)),
    );
    weatherGeo.setDrawRange(0, activeCount);
  };

  setGraphicsPreset(activePreset);

  const update = (dt: number, cameraPos: THREE.Vector3, shadowTargetPos?: THREE.Vector3): void => {
    elapsed += dt;
    skyMat.uniforms.uTime.value = elapsed;

    // Keep sky dome centered on camera XZ
    skyMesh.position.set(cameraPos.x, cameraPos.y * 0.15, cameraPos.z);

    // Storm sheet lightning cadence
    if (weatherStyle.lightning) {
      nextLightningIn -= dt;
      if (nextLightningIn <= 0) {
        flash = 0.85 + Math.random() * 0.45;
        nextLightningIn = 4.2 + Math.random() * 8.5;
      }
      flash = Math.max(0, flash - dt * 3.8);
      skyMat.uniforms.uFlash.value = flash;
      sunLight.intensity = baseSunIntensity + flash * 1.9;
      hemiLight.intensity = baseHemiIntensity + flash * 0.6;
    }

    // Texel-snapped directional shadow following the player car (eliminates shimmering!)
    if (shadowTargetPos && sunLight.castShadow) {
      const cfg = GRAPHICS_PRESETS[activePreset];
      const worldUnitsPerTexel = (cfg.shadowFrustumM * 2) / cfg.shadowMapSize;
      const sx = Math.round(shadowTargetPos.x / worldUnitsPerTexel) * worldUnitsPerTexel;
      const sy = Math.round(shadowTargetPos.y / worldUnitsPerTexel) * worldUnitsPerTexel;
      const sz = Math.round(shadowTargetPos.z / worldUnitsPerTexel) * worldUnitsPerTexel;
      sunLight.target.position.set(sx, sy, sz);
      sunLight.position.set(sx + sunVec.x * 220, sy + sunVec.y * 220, sz + sunVec.z * 220);
      sunLight.target.updateMatrixWorld();
    }

    // Update wrapping particle box around camera (zero allocations)
    const posAttr = weatherGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const halfX = BOX_X * 0.5;
    const halfY = BOX_Y * 0.5;
    const halfZ = BOX_Z * 0.5;
    const cx = cameraPos.x;
    const cy = cameraPos.y + 8;
    const cz = cameraPos.z;
    const dxBase = weatherStyle.driftX * dt;
    const dyBase = weatherStyle.driftY * dt;
    const dzBase = weatherStyle.driftZ * dt;

    for (let i = 0; i < activeCount; i++) {
      const i3 = i * 3;
      const sp = speeds[i];
      let ox = offsets[i3] + dxBase * sp + Math.sin(elapsed * 0.7 + i * 0.37) * 0.08;
      let oy = offsets[i3 + 1] + dyBase * sp;
      let oz = offsets[i3 + 2] + dzBase * sp + Math.cos(elapsed * 0.55 + i * 0.29) * 0.06;

      // Wrap strictly within [0, BOX)
      ox = ((ox % BOX_X) + BOX_X) % BOX_X;
      oy = ((oy % BOX_Y) + BOX_Y) % BOX_Y;
      oz = ((oz % BOX_Z) + BOX_Z) % BOX_Z;

      offsets[i3] = ox;
      offsets[i3 + 1] = oy;
      offsets[i3 + 2] = oz;

      arr[i3] = cx + ox - halfX;
      arr[i3 + 1] = cy + oy - halfY;
      arr[i3 + 2] = cz + oz - halfZ;
    }
    posAttr.needsUpdate = true;
  };

  const dispose = (): void => {
    scene.remove(group);
    skyGeo.dispose();
    skyMat.dispose();
    weatherGeo.dispose();
    weatherMat.dispose();
    sunLight.shadow.map?.dispose();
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
    skyMat.uniforms.uHorizonColor.value.set(fogColor).lerp(skyMat.uniforms.uSunColor.value, 0.22);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.set(fogColor);
      scene.fog.density = fogDensity;
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.set(fogColor);
    }
    sunLight.color.set(sunColor);
  };

  return {
    group,
    skyMesh,
    sunLight,
    hemiLight,
    weatherPoints,
    update,
    setGraphicsPreset,
    syncAtmosphere,
    dispose,
  };
}
