/**
 * SCORCHLINE — Shared Zero-Extra-Pass Material & Atmosphere Shader Enhancer
 *
 * Implements GPU techniques with minimal draw-call & compile overhead:
 *   - #9 Fresnel Rim Light (`onBeforeCompile` on MeshStandard/PhysicalMaterial)
 *     using strictly cached `customProgramCacheKey` so ALL 8 War Rigs share
 *     ONE compiled WebGL2 program variant!
 *   - #6 Subsurface Scattering Cloth Shader (rear-antenna tattered pennants
 *     with pure GPU vertex wind wave + golden sun-backlight glow, works on Low!)
 *   - Shared mutable global uniform hub (`uSunDir`, `uRimColor`, `uRimStrength`,
 *     `uFogColor`, `uFogDensity`, `uSunColor`, `uTime`) — zero GC, zero recompile!
 */

import * as THREE from 'three';
import type { Vec3 } from '../core/types';

export interface SharedAtmosphereUniforms {
  uSunDir: { value: THREE.Vector3 };
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uSunColor: { value: THREE.Color };
  uTime: { value: number };
}

/** Singleton uniform records bound by reference into all enhanced materials. */
export const SHARED_ATMO: SharedAtmosphereUniforms = {
  uSunDir: { value: new THREE.Vector3(0.55, 0.58, -0.6).normalize() },
  uRimColor: { value: new THREE.Color(0xffb468) },
  uRimStrength: { value: 0.72 },
  uFogColor: { value: new THREE.Color(0x8e5c39) },
  uFogDensity: { value: 0.0014 },
  uSunColor: { value: new THREE.Color(0xffcc88) },
  uTime: { value: 0 },
};

type VecLike = Vec3 | THREE.Vector3 | readonly [number, number, number];

function copyVecLike(dst: THREE.Vector3, src: VecLike): void {
  if (Array.isArray(src)) {
    dst.set(src[0], src[1], src[2]);
  } else {
    const v = src as { x: number; y: number; z: number };
    dst.set(v.x, v.y, v.z);
  }
  if (dst.lengthSq() > 1e-6) dst.normalize();
  else dst.set(0.55, 0.58, -0.6).normalize();
}

/** Mutate shared GPU atmosphere uniforms in-place (zero GC, zero recompiles!). */
export function updateSharedAtmosphere(
  sunDir: VecLike,
  rimColorHex: number,
  rimStrength: number,
  fogColorHex: number,
  fogDensity: number,
  sunColorHex?: number,
): void {
  copyVecLike(SHARED_ATMO.uSunDir.value, sunDir);
  SHARED_ATMO.uRimColor.value.setHex(rimColorHex);
  SHARED_ATMO.uRimStrength.value = rimStrength;
  SHARED_ATMO.uFogColor.value.setHex(fogColorHex);
  SHARED_ATMO.uFogDensity.value = fogDensity;
  if (sunColorHex !== undefined) {
    SHARED_ATMO.uSunColor.value.setHex(sunColorHex);
  }
}

/** Update shared GPU shader clock (used by cloth SSS wind animation). */
export function updateSharedTime(elapsedSec: number): void {
  SHARED_ATMO.uTime.value = elapsedSec;
}

/**
 * Inject zero-extra-pass Fresnel Rim Highlight (+ subtle sky/sunward edge mask)
 * directly into any `MeshStandardMaterial` or `MeshPhysicalMaterial`.
 * Strictly caches `customProgramCacheKey` so shaders compile ONCE across rigs.
 */
export function enhanceWithFresnelRim<T extends THREE.MeshStandardMaterial>(
  material: T,
  strengthMult = 1.0,
  keySuffix = 'veh',
): T {
  const localStrength = { value: strengthMult };
  const prevCacheKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : '';
    return `${base}|sl_fresnel_${keySuffix}`;
  };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSlSunDir = SHARED_ATMO.uSunDir;
    shader.uniforms.uSlRimColor = SHARED_ATMO.uRimColor;
    shader.uniforms.uSlRimStrength = SHARED_ATMO.uRimStrength;
    shader.uniforms.uSlRimMult = localStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSlWorldNorm;
varying vec3 vSlWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vSlWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
vSlWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uSlSunDir;
uniform vec3 uSlRimColor;
uniform float uSlRimStrength;
uniform float uSlRimMult;
varying vec3 vSlWorldNorm;
varying vec3 vSlWorldPos;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  vec3 slV = normalize(vViewPosition);
  vec3 slN = normalize(normal);
  float slFres = pow(1.0 - clamp(abs(dot(slN, slV)), 0.0, 1.0), 3.0);
  float slUpMask = smoothstep(-0.35, 0.85, vSlWorldNorm.y);
  float slSunMask = 0.45 + 0.55 * max(dot(normalize(vSlWorldNorm), normalize(uSlSunDir)), 0.0);
  outgoingLight += uSlRimColor * (slFres * (0.35 + 0.65 * slUpMask) * slSunMask * uSlRimStrength * uSlRimMult);
}
#include <opaque_fragment>`,
      );
  };
  material.needsUpdate = true;
  return material;
}

const SSS_CLOTH_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uWindSpeed;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;

  void main() {
    vUv = uv;
    vec3 p = position;
    // Pin at antenna mast (uv.x == 0), whip strongly toward tattered tail (uv.x == 1)
    float flex = uv.x * uv.x;
    float wave1 = sin(uv.x * 8.5 - uTime * (7.0 + uWindSpeed * 0.25));
    float wave2 = cos(uv.x * 14.0 - uTime * (11.5 + uWindSpeed * 0.4) + uv.y * 2.2) * 0.35;
    float amp = (0.045 + min(uWindSpeed * 0.0022, 0.095)) * flex;
    p.z += (wave1 + wave2) * amp;
    p.y += sin(uv.x * 6.0 - uTime * 5.2) * amp * 0.35;

    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vWorldNorm = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SSS_CLOTH_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uSssColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;

  void main() {
    // Weathered cloth weave + torn diagonal dust bands
    float weave = 0.9 + 0.1 * sin(vUv.x * 70.0) * sin(vUv.y * 40.0);
    float edgeTatter = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
    float tailWear = 1.0 - smoothstep(0.75, 1.0, vUv.x) * 0.25;

    vec3 n = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
    vec3 l = normalize(uSunDir);
    vec3 v = normalize(cameraPosition - vWorldPos);

    // Wrap diffuse so fabric stays lushly readable on shadow side
    float ndl = clamp((dot(n, l) + 0.45) / 1.45, 0.0, 1.0);
    // Vivid Subsurface Scattering backlight through thin tattered pennant cloth!
    float sss = pow(clamp(dot(-l, v), 0.0, 1.0), 2.5);
    float transThickness = 0.45 + 0.55 * vUv.x;

    vec3 albedo = uBaseColor * weave * tailWear;
    vec3 col = albedo * (0.28 + 0.92 * ndl * uSunColor)
             + uSssColor * uSunColor * sss * transThickness * 1.45;

    // Slight Fresnel edge lift
    float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 3.0);
    col += uSssColor * fres * 0.22;

    // Analytic exponential fog matching RenderEngine / SkyWeather
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    float alpha = (0.86 + 0.14 * edgeTatter);
    gl_FragColor = vec4(col, alpha);
  }
`;

export interface SSSClothMaterialHandle {
  material: THREE.ShaderMaterial;
  uWindSpeed: { value: number };
  setColor(hex: number): void;
}

/**
 * Create a lightweight GPU wind + Sun-Backlit Subsurface Scattering cloth material
 * for vehicle antenna pennants (works cleanly on ALL presets including Low!).
 */
export function createSSSClothMaterial(baseColorHex: number): SSSClothMaterialHandle {
  const uBaseColor = { value: new THREE.Color(baseColorHex) };
  const uSssColor = { value: new THREE.Color(baseColorHex).offsetHSL(0.03, 0.25, 0.24) };
  const uWindSpeed = { value: 4.0 };

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED_ATMO.uTime,
      uWindSpeed,
      uBaseColor,
      uSssColor,
      uSunDir: SHARED_ATMO.uSunDir,
      uSunColor: SHARED_ATMO.uSunColor,
      uFogColor: SHARED_ATMO.uFogColor,
      uFogDensity: SHARED_ATMO.uFogDensity,
    },
    vertexShader: SSS_CLOTH_VERT,
    fragmentShader: SSS_CLOTH_FRAG,
    side: THREE.DoubleSide,
    transparent: false,
  });

  return {
    material,
    uWindSpeed,
    setColor(hex: number) {
      uBaseColor.value.setHex(hex);
      uSssColor.value.setHex(hex).offsetHSL(0.03, 0.25, 0.24);
    },
  };
}
