/**
 * SCORCHLINE — Stylized 3-Band Cel-Shaded Terrain, Ink Outline & SSS Pennant Shaders.
 * Borderlands x Art of Rally sun-scorched graphic-novel aesthetic:
 * - Crisp 3-band stepped toon shading (bright ochre #e88c4a, terracotta #c95d32,
 *   cool violet-indigo shadow band #423059 — ZERO muddy grey-brown!)
 * - Inverted-hull #140f12 ink outline helper for mesas, boulders, arches & gantries
 * - Fast lightweight fog + GPU-wind SSS pennant cloth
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

export const INK_OUTLINE_HEX = 0x140f12;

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
    uFogHeightFalloff: { value: 0.01 },
    uTime: { value: 0 },
    uWetness: { value: wetness },
  };
}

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
    default:
      return 0;
  }
}

/**
 * Adds a crisp inverted-hull ink outline child mesh around any static landmark/mesa.
 */
export function addWorldInkOutline(
  mesh: THREE.Mesh,
  thickness = 1.035,
  colorHex = INK_OUTLINE_HEX,
  ownedMaterials?: THREE.Material[],
): THREE.Mesh {
  const outlineMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    side: THREE.BackSide,
  });
  ownedMaterials?.push(outlineMat);
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return outline;
}

/**
 * Crisp 3-band stepped toon terrain shader with stylized strata bands & violet shadows.
 */
export function createTerrainMaterial(
  biome: BiomeKind,
  _fallbackMap: THREE.Texture,
  _roughness: number,
  sharedAtmo: AtmosphereUniformState,
): THREE.MeshStandardMaterial {
  const mode = getBiomeShaderMode(biome);
  const litHex =
    mode === 1 ? 0xf5ecd8 : mode === 2 ? 0x7b7e8a : mode === 3 ? 0xc2d0de : mode === 4 ? 0xf09254 : 0xe88c4a;
  const midHex =
    mode === 1 ? 0xd9ccb2 : mode === 2 ? 0x525563 : mode === 3 ? 0x7c8fa3 : mode === 4 ? 0xc95736 : 0xc95d32;
  const shadeHex =
    mode === 1 ? 0x625a7a : mode === 2 ? 0x2a243b : mode === 3 ? 0x3b355c : mode === 4 ? 0x452b54 : 0x423059;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.98,
    metalness: 0.0,
    fog: false,
  });
  mat.userData.slAtmo = sharedAtmo;
  mat.customProgramCacheKey = () => `scorchline-toon-terrain-v2-m${mode}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = sharedAtmo.uSunDir;
    shader.uniforms.uFogColor = sharedAtmo.uFogColor;
    shader.uniforms.uFogDensity = sharedAtmo.uFogDensity;
    shader.uniforms.uLitCol = { value: new THREE.Color(litHex) };
    shader.uniforms.uMidCol = { value: new THREE.Color(midHex) };
    shader.uniforms.uShadeCol = { value: new THREE.Color(shadeHex) };
    shader.uniforms.uMode = { value: mode };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSlWp;
varying vec3 vSlWn;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vSlWp = (modelMatrix * vec4(transformed, 1.0)).xyz;
vSlWn = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uLitCol;
uniform vec3 uMidCol;
uniform vec3 uShadeCol;
uniform int uMode;
varying vec3 vSlWp;
varying vec3 vSlWn;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 slN = normalize(vSlWn);
float slNdl = dot(slN, normalize(uSunDir));
// 3-band stepped cel shading!
vec3 slCol = slNdl > 0.42 ? uLitCol : (slNdl > 0.05 ? uMidCol : uShadeCol);
// Stylized stepped contour rock strata bands on canyon cliffs
if (uMode == 0 || uMode == 4) {
  float slope = 1.0 - clamp(slN.y, 0.0, 1.0);
  if (slope > 0.16) {
    float band = step(0.5, fract(vSlWp.y * 0.18 + sin(vSlWp.x * 0.025) * 0.25));
    slCol = mix(slCol * 0.86, slCol * 1.12, band * slope);
  }
} else if (uMode == 1) {
  float ring = step(0.92, abs(sin(vSlWp.x * 0.22 + vSlWp.z * 0.18)));
  slCol = mix(slCol, slCol * 0.82, ring);
}
// Stylized desert ink contour line on sharp elevation rims
float slDist = length(vSlWp - cameraPosition);
float slRim = smoothstep(0.62, 0.56, slN.y) * smoothstep(260.0, 70.0, slDist) * 0.35;
slCol = mix(slCol, vec3(0.08, 0.06, 0.07), slRim);
// Clean atmospheric peach fog
float slFog = clamp(1.0 - exp(-uFogDensity * uFogDensity * slDist * slDist), 0.0, 1.0);
gl_FragColor = vec4(mix(slCol, uFogColor, slFog), 1.0);
#include <dithering_fragment>`,
      );
  };
  return mat;
}

/**
 * Lightweight 2-step cel-shaded atmosphere helper for road, shoulders & props.
 */
export function applyRoadAtmosphereShader(
  mat: THREE.MeshStandardMaterial,
  sharedAtmo: AtmosphereUniformState,
  variantKey: 'road' | 'prop' = 'prop',
): void {
  mat.fog = false;
  mat.userData.slAtmo = sharedAtmo;
  mat.customProgramCacheKey = () => `scorchline-toon-atmo-v2-${variantKey}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFogColor = sharedAtmo.uFogColor;
    shader.uniforms.uFogDensity = sharedAtmo.uFogDensity;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSlWp;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vSlWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vSlWp;`,
      )
      .replace(
        '#include <fog_fragment>',
        `float slDist = length(vSlWp - cameraPosition);
float slFog = clamp(1.0 - exp(-uFogDensity * uFogDensity * slDist * slDist), 0.0, 1.0);
gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, slFog);`,
      );
  };
}

/**
 * Stylized GPU-wind tattered route pennant material with warm sun-backlit SSS.
 */
export function createPennantMaterial(
  colorHex: number,
  sharedAtmo: AtmosphereUniformState,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uSunDir: sharedAtmo.uSunDir,
      uTime: sharedAtmo.uTime,
    },
    vertexShader: /* glsl */ `
uniform float uTime;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 pos = position;
  float edge = clamp(uv.x, 0.0, 1.0);
  pos.y *= mix(1.0, 0.28, edge);
  pos.z += sin(uTime * 7.0 - edge * 6.5) * 0.34 * edge * edge;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  // Crisp 2-band comic flag shading + bone trim edge
  float stripe = step(0.84, abs(vUv.y - 0.5) * 2.0);
  float band = step(0.35, fract(vUv.x * 2.5));
  vec3 col = mix(uColor * (0.88 + band * 0.18), vec3(0.96, 0.92, 0.84), stripe * 0.65);
  gl_FragColor = vec4(col, 1.0);
}`,
  });
}
