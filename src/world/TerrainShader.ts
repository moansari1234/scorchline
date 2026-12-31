/**
 * SCORCHLINE — Procedural Terrain, Road Atmosphere & Subsurface Pennant Shaders.
 *
 * Implements Techniques #1 (Procedural Noise), #2 (Analytic Normal Perturbation),
 * #4 (Crevice AO integration), #6 (Subsurface-Scattering Pennant Cloth), and
 * #10 (Analytic Height-Based Volumetric Fog + Mie Forward Sun Scattering) with
 * strictly cached `customProgramCacheKey` values so WebGL compiles each variant ONCE.
 *
 * Zero raymarching, zero SSAO, zero extra screen passes.
 */

import * as THREE from 'three';
import type { BiomeKind } from './routes';

export interface AtmosphereUniformState {
  readonly uSunDir: { value: THREE.Vector3 };
  readonly uSunColor: { value: THREE.Color };
  readonly uFogColor: { value: THREE.Color };
  readonly uFogDensity: { value: number };
  readonly uFogBaseY: { value: number };
  readonly uFogHeightFalloff: { value: number };
  readonly uTime: { value: number };
  readonly uWetness: { value: number };
}

export function createAtmosphereUniforms(
  sunDir: THREE.Vector3,
  sunColor: number | THREE.Color,
  fogColor: number | THREE.Color,
  fogDensity: number,
  fogBaseY = 0,
  wetness = 0,
): AtmosphereUniformState {
  return {
    uSunDir: { value: sunDir.clone().normalize() },
    uSunColor: { value: new THREE.Color(sunColor) },
    uFogColor: { value: new THREE.Color(fogColor) },
    uFogDensity: { value: fogDensity },
    uFogBaseY: { value: fogBaseY },
    uFogHeightFalloff: { value: 0.012 },
    uTime: { value: 0 },
    uWetness: { value: wetness },
  };
}

/**
 * 0 = desert/canyon ripples + rock strata
 * 1 = salt flat hex-like alkali crust cracks
 * 2 = industrial concrete/ash mottling
 * 3 = alpine granite slate striations + high frost dust
 * 4 = monsoon red-clay wind ripples & damp streaks
 */
export function getBiomeShaderMode(biome: BiomeKind): number {
  switch (biome) {
    case 'salt_flat':
      return 1;
    case 'detroit_foundry':
    case 'ruhrbahn':
      return 2;
    case 'alpine':
      return 3;
    case 'thar_monsoon':
    case 'texas_gulf':
      return 4;
    case 'mojave_canyon':
    case 'red_mesa':
    case 'route66_boneyard':
    case 'hoover_dam':
    default:
      return 0;
  }
}

const NOISE_GLSL_CHUNK = /* glsl */ `
float slHash2(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.123);
  return fract(p.x * p.y);
}

float slNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = slHash2(i);
  float b = slHash2(i + vec2(1.0, 0.0));
  float c = slHash2(i + vec2(0.0, 1.0));
  float d = slHash2(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float slFbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * slNoise2(p);
    p = rot * p * 2.07;
    a *= 0.5;
  }
  return v;
}

float slTerrainHeightDetail(vec2 xz, float worldY, float slopeUp, int mode, float fade) {
  float h = 0.0;
  if (mode == 0) {
    // Wind-rippled desert sand + horizontal canyon rock strata on cliff walls
    float ripple = sin(dot(xz, vec2(0.42, 0.24)) + slNoise2(xz * 0.08) * 3.8) * 0.5 + 0.5;
    float f = slFbm3(xz * 0.032);
    float strata = sin(worldY * 0.85 + slNoise2(xz * 0.04) * 2.6) * 0.5 + 0.5;
    h = mix(strata * 0.85, ripple * 0.45 + f * 0.55, clamp(slopeUp * 1.4 - 0.15, 0.0, 1.0));
  } else if (mode == 1) {
    // Salt flat hexagonal/cellular alkali crust ridges
    vec2 g = xz * 0.18;
    float nA = abs(slNoise2(g) - 0.5);
    float nB = abs(slNoise2(g * 2.13 + 7.1) - 0.5);
    float ridge = smoothstep(0.06, 0.0, nA) + 0.45 * smoothstep(0.05, 0.0, nB);
    h = 0.5 + ridge * 0.45;
  } else if (mode == 2) {
    // Industrial ash/concrete grit + scorched streaks
    h = slFbm3(xz * 0.055);
  } else if (mode == 3) {
    // Alpine jagged granite bands
    float bands = sin(worldY * 0.65 + xz.x * 0.025 + slFbm3(xz * 0.025) * 3.5) * 0.5 + 0.5;
    h = mix(bands, slFbm3(xz * 0.06), slopeUp * 0.55);
  } else {
    // Monsoon red-clay wind ripples & damp runoff channels
    float ripple = sin(dot(xz, vec2(0.36, -0.28)) + slNoise2(xz * 0.07) * 3.4) * 0.5 + 0.5;
    float clay = slFbm3(xz * 0.038);
    h = ripple * 0.4 + clay * 0.6;
  }
  return (h - 0.5) * fade;
}
`;

const VOLUMETRIC_FOG_CHUNK = /* glsl */ `
float slDist = length(vSlWorldPos - cameraPosition);
vec3 slViewDir = normalize(vSlWorldPos - cameraPosition);
float slHeightFactor = exp(-max(0.0, vSlWorldPos.y - uFogBaseY) * uFogHeightFalloff);
float slAvgHeight = 0.5 * (exp(-max(0.0, cameraPosition.y - uFogBaseY) * uFogHeightFalloff) + slHeightFactor);
float slFogAmt = 1.0 - exp(-uFogDensity * uFogDensity * slDist * slDist * (0.48 + 0.92 * slAvgHeight));
slFogAmt = clamp(slFogAmt, 0.0, 1.0);
float slMie = pow(max(dot(slViewDir, normalize(uSunDir)), 0.0), 6.0);
vec3 slVolColor = mix(uFogColor, uSunColor * 1.15, slMie * 0.52);
gl_FragColor.rgb = mix(gl_FragColor.rgb, slVolColor, slFogAmt);
`;

/**
 * Creates a biome-tuned MeshStandardMaterial enhanced with GPU procedural noise,
 * analytic slope-derivative normal perturbation, distance fade, and height-based
 * volumetric Mie sun-scattering fog.
 */
export function createTerrainMaterial(
  biome: BiomeKind,
  fallbackMap: THREE.Texture,
  roughness: number,
  sharedAtmo: AtmosphereUniformState,
): THREE.MeshStandardMaterial {
  const mode = getBiomeShaderMode(biome);
  const mat = new THREE.MeshStandardMaterial({
    map: fallbackMap,
    vertexColors: true,
    roughness,
    metalness: 0.02,
    aoMapIntensity: 0.72,
    fog: false, // replaced by analytic volumetric height fog + Mie scatter!
  });

  mat.userData.slAtmo = sharedAtmo;
  mat.customProgramCacheKey = () => `scorchline-terrain-v1-m${mode}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = sharedAtmo.uSunDir;
    shader.uniforms.uSunColor = sharedAtmo.uSunColor;
    shader.uniforms.uFogColor = sharedAtmo.uFogColor;
    shader.uniforms.uFogDensity = sharedAtmo.uFogDensity;
    shader.uniforms.uFogBaseY = sharedAtmo.uFogBaseY;
    shader.uniforms.uFogHeightFalloff = sharedAtmo.uFogHeightFalloff;
    shader.uniforms.uBiomeMode = { value: mode };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSlWorldPos;
varying vec3 vSlWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 slWp = modelMatrix * vec4(transformed, 1.0);
vSlWorldPos = slWp.xyz;
vSlWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogBaseY;
uniform float uFogHeightFalloff;
uniform int uBiomeMode;
varying vec3 vSlWorldPos;
varying vec3 vSlWorldNorm;
${NOISE_GLSL_CHUNK}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float slCamDist = length(vSlWorldPos - cameraPosition);
float slHiFade = 1.0 - smoothstep(85.0, 360.0, slCamDist);
float slSlopeUp = clamp(vSlWorldNorm.y, 0.0, 1.0);
float slDet = slTerrainHeightDetail(vSlWorldPos.xz, vSlWorldPos.y, slSlopeUp, uBiomeMode, 0.35 + 0.65 * slHiFade);
// Macro color variation & canyon rock strata contrast
float slMacro = slFbm3(vSlWorldPos.xz * 0.0055);
diffuseColor.rgb *= (0.86 + 0.28 * slMacro) * (1.0 + slDet * 0.36);
if (uBiomeMode == 0 && slSlopeUp < 0.78) {
  // Warm sedimentary strata bands on steep canyon cliffs
  float str = sin(vSlWorldPos.y * 0.55 + slMacro * 3.0) * 0.5 + 0.5;
  diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.72, 0.56, 0.48), diffuseColor.rgb * vec3(1.16, 0.92, 0.74), str);
} else if (uBiomeMode == 3 && vSlWorldPos.y > 42.0 && slSlopeUp > 0.65) {
  // High alpine frost dusting
  float frost = smoothstep(42.0, 74.0, vSlWorldPos.y) * smoothstep(0.65, 0.9, slSlopeUp);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.83, 0.88), frost * 0.62);
} else if (uBiomeMode == 4 && slSlopeUp > 0.82) {
  // Damp darkened monsoon clay hollows
  float damp = smoothstep(0.56, 0.78, slMacro);
  diffuseColor.rgb *= mix(1.0, 0.72, damp);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (slHiFade > 0.02) {
  float slE = 0.65;
  float slHc = slTerrainHeightDetail(vSlWorldPos.xz, vSlWorldPos.y, slSlopeUp, uBiomeMode, slHiFade);
  float slHx = slTerrainHeightDetail(vSlWorldPos.xz + vec2(slE, 0.0), vSlWorldPos.y, slSlopeUp, uBiomeMode, slHiFade);
  float slHz = slTerrainHeightDetail(vSlWorldPos.xz + vec2(0.0, slE), vSlWorldPos.y, slSlopeUp, uBiomeMode, slHiFade);
  vec3 slPert = vec3(-(slHx - slHc) * 0.72, 0.0, -(slHz - slHc) * 0.72);
  vec3 slViewPert = normalize(mat3(viewMatrix) * slPert);
  normal = normalize(normal + slViewPert * (0.28 * slHiFade));
}`,
      )
      .replace(
        '#include <fog_fragment>',
        VOLUMETRIC_FOG_CHUNK,
      );
  };

  return mat;
}

/**
 * Enhances road, shoulder, guardrail & landmark MeshStandardMaterials with the
 * shared analytic volumetric height fog + Mie forward sun scattering (+ optional
 * storm wetness sheen on road tarmac).
 */
export function applyRoadAtmosphereShader(
  mat: THREE.MeshStandardMaterial,
  sharedAtmo: AtmosphereUniformState,
  variantKey: 'road' | 'prop' = 'prop',
): void {
  mat.fog = false;
  mat.userData.slAtmo = sharedAtmo;
  mat.customProgramCacheKey = () => `scorchline-atmo-v1-${variantKey}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = sharedAtmo.uSunDir;
    shader.uniforms.uSunColor = sharedAtmo.uSunColor;
    shader.uniforms.uFogColor = sharedAtmo.uFogColor;
    shader.uniforms.uFogDensity = sharedAtmo.uFogDensity;
    shader.uniforms.uFogBaseY = sharedAtmo.uFogBaseY;
    shader.uniforms.uFogHeightFalloff = sharedAtmo.uFogHeightFalloff;
    shader.uniforms.uWetness = sharedAtmo.uWetness;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSlWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vSlWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogBaseY;
uniform float uFogHeightFalloff;
uniform float uWetness;
varying vec3 vSlWorldPos;`,
      );

    if (variantKey === 'road') {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
if (uWetness > 0.01) {
  float slPuddle = smoothstep(0.45, 0.72, sin(vSlWorldPos.x * 0.14) * cos(vSlWorldPos.z * 0.11) * 0.5 + 0.5);
  roughnessFactor = mix(roughnessFactor, 0.18, slPuddle * uWetness * 0.78);
}`,
      );
    }

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      VOLUMETRIC_FOG_CHUNK,
    );
  };
}

/**
 * Lightweight GPU-wind tattered route pennant material with warm sun-backlit
 * Subsurface Scattering (Technique #6). Zero CPU per-frame vertex loops!
 */
export function createPennantMaterial(
  colorHex: number,
  sharedAtmo: AtmosphereUniformState,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uSunDir: sharedAtmo.uSunDir,
      uSunColor: sharedAtmo.uSunColor,
      uFogColor: sharedAtmo.uFogColor,
      uFogDensity: sharedAtmo.uFogDensity,
      uFogBaseY: sharedAtmo.uFogBaseY,
      uFogHeightFalloff: sharedAtmo.uFogHeightFalloff,
      uTime: sharedAtmo.uTime,
    },
    vertexShader: /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vSlWorldPos;
void main() {
  vUv = uv;
  vec3 pos = position;
  float edge = clamp(uv.x, 0.0, 1.0);
  // Taper pennant toward tattered tip
  pos.y *= mix(1.0, 0.28, edge);
  float wave = sin(uTime * 6.5 - edge * 7.2 + position.z * 0.15) * 0.36 * edge * edge;
  float flutter = cos(uTime * 13.0 - edge * 11.5) * 0.09 * edge;
  pos.z += wave + flutter;
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vSlWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogBaseY;
uniform float uFogHeightFalloff;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vSlWorldPos;
void main() {
  vec3 N = normalize(vNormalW);
  if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vSlWorldPos);
  // Wrap diffuse + crisp sun-backlit Subsurface Scattering glow through fabric
  float wrapDiff = max((dot(N, L) + 0.55) / 1.55, 0.18);
  float sss = pow(clamp(dot(-L, V), 0.0, 1.0), 2.8) * 1.35 + pow(clamp(dot(L, V), 0.0, 1.0), 2.0) * 0.18;
  float fabricWeave = 0.88 + 0.12 * sin(vUv.y * 46.0) * sin(vUv.x * 28.0);
  vec3 col = uColor * fabricWeave * (wrapDiff * 0.92 + 0.14) + uColor * uSunColor * sss * (0.45 + 0.55 * vUv.x);
  // Height-based volumetric fog
  float dist = length(vSlWorldPos - cameraPosition);
  float hAvg = 0.5 * (exp(-max(0.0, cameraPosition.y - uFogBaseY) * uFogHeightFalloff) + exp(-max(0.0, vSlWorldPos.y - uFogBaseY) * uFogHeightFalloff));
  float fogAmt = clamp(1.0 - exp(-uFogDensity * uFogDensity * dist * dist * (0.48 + 0.92 * hAvg)), 0.0, 1.0);
  col = mix(col, uFogColor, fogAmt);
  gl_FragColor = vec4(col, 1.0);
}`,
  });
}
