/**
 * SCORCHLINE — Shared Stylized Cel-Shaded (Toon) Material & Ink Outline Utilities
 *
 * Borderlands × Art of Rally × Auto Modellista cohesive graphic-novel look:
 *   - Shared 3-band nearest-filtered `DataTexture` gradientMap ([92, 168, 255])
 *   - Crisp 2-band sky-blue/white comic chrome gradientMap
 *   - `makeToonMat(colorHex, opts?)` creating crisp stepped MeshToonMaterial
 *   - `addInkOutline(mesh, thickness, colorHex)` adding uniform normal-extruded
 *     inverted-hull `BackSide` ink outlines (cached per thickness+color, zero textures!)
 */

import * as THREE from 'three';

export const INK_COLOR_HEX = 0x140f12;

let sharedGradient3: THREE.DataTexture | null = null;
let sharedGradientChrome: THREE.DataTexture | null = null;
const outlineMatCache = new Map<string, THREE.ShaderMaterial>();

function buildSteppedGradient(levels: readonly number[]): THREE.DataTexture {
  const n = levels.length;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = levels[i];
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Shared 3-band nearest-filtered toon ramp (`[92, 168, 255]`). Do NOT dispose per-mesh. */
export function getToonGradientMap(): THREE.DataTexture {
  if (!sharedGradient3) {
    sharedGradient3 = buildSteppedGradient([92, 168, 255]);
  }
  return sharedGradient3;
}

/** Crisp 4-band chrome ramp for comic metallic reflections. Do NOT dispose per-mesh. */
export function getChromeGradientMap(): THREE.DataTexture {
  if (!sharedGradientChrome) {
    sharedGradientChrome = buildSteppedGradient([84, 148, 212, 255]);
  }
  return sharedGradientChrome;
}

export interface ToonMatOptions {
  map?: THREE.Texture;
  gradientMap?: THREE.DataTexture;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  polygonOffset?: boolean;
  polygonOffsetFactor?: number;
  polygonOffsetUnits?: number;
  vertexColors?: boolean;
}

/** Create a crisp 3-band stepped MeshToonMaterial with zero blurry plastic specular. */
export function makeToonMat(
  colorHex: THREE.ColorRepresentation,
  opts?: ToonMatOptions,
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color: colorHex,
    gradientMap: opts?.gradientMap ?? getToonGradientMap(),
    map: opts?.map,
    emissive: opts?.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts?.emissiveIntensity ?? 1.0,
    side: opts?.side ?? THREE.FrontSide,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1.0,
    depthWrite: opts?.depthWrite ?? true,
    polygonOffset: opts?.polygonOffset ?? false,
    polygonOffsetFactor: opts?.polygonOffsetFactor ?? 0,
    polygonOffsetUnits: opts?.polygonOffsetUnits ?? 0,
    vertexColors: opts?.vertexColors ?? false,
  });
}

/**
 * Shared normal-extruded inverted-hull ink outline material (`BackSide`, unlit,
 * zero texture fetches). Extrusion in object space keeps sharp comic lines
 * uniform across elongated boxes, cylinders, tires, and spoilers!
 */
export function getInkOutlineMaterial(
  thickness = 0.032,
  colorHex = INK_COLOR_HEX,
): THREE.ShaderMaterial {
  const key = `${colorHex.toString(16)}_${thickness.toFixed(4)}`;
  const cached = outlineMatCache.get(key);
  if (cached) return cached;

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    fog: true,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uThickness: { value: thickness },
      ...THREE.UniformsLib.fog,
    },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      uniform float uThickness;
      void main() {
        vec3 n = length(normal) > 0.0001 ? normalize(normal) : normalize(position);
        vec3 extruded = position + n * uThickness;
        vec4 mvPosition = modelViewMatrix * vec4(extruded, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
        #include <fog_fragment>
      }
    `,
  });
  outlineMatCache.set(key, mat);
  return mat;
}

/**
 * Attach a crisp inverted-hull comic ink outline child shell sharing the mesh's
 * geometry (zero extra geometry memory, zero shadow cost!).
 */
export function addInkOutline(
  mesh: THREE.Mesh,
  thickness = 0.032,
  colorHex = INK_COLOR_HEX,
): THREE.Mesh | null {
  if (mesh.userData.__hasInkOutline) return null;
  if (!mesh.geometry || !mesh.geometry.attributes.position) return null;
  if (!mesh.geometry.attributes.normal) {
    mesh.geometry.computeVertexNormals();
  }
  const outlineMat = getInkOutlineMaterial(thickness, colorHex);
  const shell = new THREE.Mesh(mesh.geometry, outlineMat);
  shell.name = `${mesh.name || 'Mesh'}_InkOutline`;
  shell.castShadow = false;
  shell.receiveShadow = false;
  shell.renderOrder = mesh.renderOrder;
  shell.userData.__isInkOutline = true;
  mesh.userData.__hasInkOutline = true;
  mesh.add(shell);
  return shell;
}
