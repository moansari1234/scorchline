/**
 * SCORCHLINE — 3D World & Track Geometry Builder.
 *
 * Builds the complete playable, high-FPS Three.js scene for ANY of the 10
 * handcrafted routes + variants ('standard' | 'reverse' | 'storm'):
 * - Continuous banked road ribbon grouped by surface zone (crisp 1K CC0 PBR
 *   textures loaded asynchronously with instant procedural CanvasTexture fallback)
 * - Anti-z-fight painted centerline, edge rumble stripes & skid wear overlay
 * - Banked corrugated steel guardrails, Jersey barriers, cliff walls & sandstone parapets
 * - Seamless displaced biome terrain heightfield (guaranteed zero road clipping!)
 * - Iconic handcrafted regional landmarks across USA (70%), Europe (20%), India (10%)
 * - Instanced wasteland props + non-blocking CC0 GLB enrichment from manifest
 * - Animated race props (jump ramps, boost pads, scrap/repair pickups, hazards)
 * - Full `dispose()` freeing every GPU geometry, material, and texture.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  GraphicsPreset,
  LandmarkDef,
  RouteVariant,
  SurfaceId,
} from '../core/types';
import { ASSET_BASE_URL, SURFACE_PARAMS } from '../core/constants';
import { clamp, mulberry32, routeSeed, smoothstep } from '../core/math';
import {
  buildRouteSpline,
  getLandmarksForVariant,
  getLightingForVariant,
  getRouteDefinition,
  type LandmarkKind,
  type RouteDefinition,
} from './routes';
import type { TrackSpline } from './spline';
import {
  createSkyWeather,
  loadOptionalHdriEnvironment,
  type SkyWeatherHandle,
} from './SkyWeather';
import {
  addWorldInkOutline,
  applyRoadAtmosphereShader,
  createAtmosphereUniforms,
  createPennantMaterial,
  createTerrainMaterial,
  type AtmosphereUniformState,
} from './TerrainShader';
import {
  createWaterSystem,
  type WaterPoolSpec,
  type WaterSystemHandle,
} from './WaterSystem';

export type DebrisKind = 'door' | 'bumper' | 'wheel' | 'convoy_plate';

export interface DebrisSpawnInput {
  readonly id?: string;
  readonly kind: DebrisKind;
  readonly pos: { x: number; y: number; z: number };
  readonly vel: { x: number; y: number; z: number };
  readonly colorHex?: number;
  readonly scale?: number;
}

export interface BuiltWorldHandle {
  readonly route: RouteDefinition;
  readonly variant: RouteVariant;
  readonly spline: TrackSpline;
  readonly root: THREE.Group;
  readonly skyWeather: SkyWeatherHandle;
  readonly waterSystem: WaterSystemHandle | null;
  setGraphicsPreset(preset: GraphicsPreset): void;
  setPickupVisible(pickupId: string, visible: boolean): void;
  setSandstormProgress(progress01: number): void;
  spawnDebris(ev: DebrisSpawnInput): void;
  updateDebris(dt: number): void;
  clearDebris(): void;
  syncAtmosphere(
    sunDir: THREE.Vector3,
    fogColor: number | THREE.Color,
    fogDensity: number,
    sunColor: number | THREE.Color,
  ): void;
  update(dt: number, cameraPos: THREE.Vector3, shadowTargetPos?: THREE.Vector3): void;
  enableOptionalHdri(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

function anisotropyCapForPreset(preset: GraphicsPreset): number {
  if (preset === 'low') return 1;
  if (preset === 'medium') return 2;
  return 4;
}

interface TextureSet {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  metalnessMap?: THREE.Texture;
}

interface AnimatedFlame {
  mesh: THREE.Mesh;
  baseScaleY: number;
  phase: number;
}

interface AnimatedPickup {
  id: string;
  group: THREE.Group;
  baseY: number;
  phase: number;
}

const SURFACE_TO_PBR: Record<SurfaceId, string> = {
  asphalt: 'asphalt_worn',
  cracked_asphalt: 'asphalt_cracked',
  concrete: 'concrete_worn',
  steel_grate: 'metal_plate_dark',
  stone_cobble: 'sandstone_ruins',
  salt_flat: 'salt_cracked_earth',
  red_dirt: 'canyon_rock',
  red_mud: 'red_monsoon_mud',
  sand: 'desert_sand',
  oil_slick: 'asphalt_worn',
};

const SURFACE_UV_REPEAT_V: Record<SurfaceId, number> = {
  asphalt: 18,
  cracked_asphalt: 16,
  concrete: 14,
  steel_grate: 10,
  stone_cobble: 10,
  salt_flat: 22,
  red_dirt: 18,
  red_mud: 16,
  sand: 20,
  oil_slick: 12,
};

// ---------------------------------------------------------------------------
// Deterministic 2D value noise for terrain heightfield
// ---------------------------------------------------------------------------

function hash2(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += noise2D(x * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return val / norm;
}

// ---------------------------------------------------------------------------
// Procedural Canvas PBR Fallback Generators (crisp immediately on frame 0!)
// ---------------------------------------------------------------------------

function makeCanvas(w = 256, h = 256): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function makeFallbackTexture(
  kind: 'road' | 'marking' | 'terrain' | 'chevron' | 'sign_usa' | 'sign_eu' | 'checker',
  colorHex: number,
  seed: number,
  label = '',
): THREE.CanvasTexture {
  const rng = mulberry32(seed);
  if (kind === 'marking') {
    // Broken, sun-bleached, tar-patched, SAND-DRIFTED wasteland road (ZERO yellow highway dashes or F1 kerbs!)
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.clearRect(0, 0, 256, 256);
    const edgeR = (colorHex >> 16) & 255;
    const edgeG = (colorHex >> 8) & 255;
    const edgeB = colorHex & 255;

    // Dark oil-stained wheel tracks weaving down the broken road
    ctx.fillStyle = 'rgba(10, 8, 7, 0.36)';
    for (let y = 0; y < 256; y += 8) {
      const wobble = Math.sin(y * 0.049) * 5;
      ctx.fillRect(52 + wobble, y, 28, 9);
      ctx.fillRect(174 - wobble, y, 28, 9);
    }
    // Mismatched dark soot-tar repair slabs & potholes
    for (let p = 0; p < 12; p++) {
      ctx.fillStyle = `rgba(12, 9, 8, ${(0.28 + rng() * 0.3).toFixed(2)})`;
      const px = 38 + rng() * 145;
      const py = rng() * 230;
      ctx.fillRect(px, py, 16 + rng() * 38, 10 + rng() * 26);
    }
    // Deep jagged asphalt fissures
    ctx.strokeStyle = 'rgba(8, 6, 5, 0.72)';
    for (let c = 0; c < 18; c++) {
      ctx.lineWidth = 1.2 + rng() * 2.2;
      ctx.beginPath();
      let cx = 18 + rng() * 220;
      let cy = rng() * 256;
      ctx.moveTo(cx, cy);
      for (let st = 0; st < 7; st++) {
        cx += (rng() - 0.5) * 34;
        cy += (rng() - 0.5) * 28;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    // Ultra-faint ghostly dead bone stripe scraps (barely visible!)
    ctx.fillStyle = 'rgba(210, 198, 174, 0.14)';
    for (let y = 0; y < 256; y += 64) {
      if (rng() > 0.45) ctx.fillRect(125, y + rng() * 14, 5, 10 + rng() * 18);
    }
    // Irregular encroaching desert sand / mud / dust tongues sweeping gently across edges
    for (const side of [0, 1]) {
      for (let y = 0; y < 256; y += 4) {
        const reach = 12 + Math.pow(Math.sin(y * 0.049 + side * 2.4) * 0.5 + 0.5, 1.8) * 34 + rng() * 12;
        const grad = side === 0
          ? ctx.createLinearGradient(0, y, reach, y)
          : ctx.createLinearGradient(256, y, 256 - reach, y);
        grad.addColorStop(0, `rgba(${edgeR},${edgeG},${edgeB},0.78)`);
        grad.addColorStop(0.55, `rgba(${edgeR},${edgeG},${edgeB},0.34)`);
        grad.addColorStop(1, `rgba(${edgeR},${edgeG},${edgeB},0.0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(side === 0 ? 0 : 256 - reach, y, reach, 5);
      }
    }
    // Grit scatter blowing right across the middle
    for (let i = 0; i < 950; i++) {
      ctx.fillStyle = rng() > 0.35
        ? `rgba(${edgeR},${edgeG},${edgeB},${(rng() * 0.32).toFixed(2)})`
        : `rgba(14,10,8,${(rng() * 0.32).toFixed(2)})`;
      ctx.fillRect(rng() * 256, rng() * 256, 2 + rng() * 6, 1 + rng() * 4);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  if (kind === 'chevron') {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = '#181410';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = hexToCss(colorHex);
    ctx.lineWidth = 24;
    for (let y = -64; y <= 320; y += 64) {
      ctx.beginPath();
      ctx.moveTo(20, y + 48);
      ctx.lineTo(128, y);
      ctx.lineTo(236, y + 48);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  if (kind === 'checker') {
    const { canvas, ctx } = makeCanvas(512, 128);
    const sz = 32;
    for (let y = 0; y < 128; y += sz) {
      for (let x = 0; x < 512; x += sz) {
        const white = ((x / sz) + (y / sz)) % 2 === 0;
        ctx.fillStyle = white ? '#d8c9ad' : '#1b1612';
        ctx.fillRect(x, y, sz, sz);
      }
    }
    ctx.fillStyle = 'rgba(196, 86, 28, 0.45)';
    ctx.fillRect(0, 0, 512, 10);
    ctx.fillRect(0, 118, 512, 10);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  if (kind === 'sign_usa' || kind === 'sign_eu') {
    const { canvas, ctx } = makeCanvas(512, 160);
    ctx.fillStyle = kind === 'sign_usa' ? '#2c1e16' : '#18375c';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#d9cbb3';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 492, 140);
    ctx.fillStyle = kind === 'sign_usa' ? '#ff9d3b' : '#eef2f7';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label || (kind === 'sign_usa' ? 'STARLIGHT MOTEL' : 'RUHRBAHN A40'), 256, 80);
    // Rust streaks
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = `rgba(92, 42, 18, ${(rng() * 0.4).toFixed(2)})`;
      ctx.fillRect(rng() * 512, rng() * 160, 4 + rng() * 14, 6 + rng() * 26);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // Procedural gritty road / terrain fallback
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = hexToCss(colorHex);
  ctx.fillRect(0, 0, 256, 256);
  const count = kind === 'road' ? 2400 : 1800;
  for (let i = 0; i < count; i++) {
    const bright = rng() > 0.5;
    ctx.fillStyle = bright
      ? `rgba(255, 240, 215, ${(rng() * 0.09).toFixed(3)})`
      : `rgba(18, 12, 8, ${(rng() * 0.16).toFixed(3)})`;
    const s = 1 + rng() * (kind === 'road' ? 3.5 : 8);
    ctx.fillRect(rng() * 256, rng() * 256, s, s);
  }
  if (kind === 'road') {
    ctx.strokeStyle = 'rgba(18, 14, 11, 0.42)';
    ctx.lineWidth = 1.6;
    for (let c = 0; c < 14; c++) {
      ctx.beginPath();
      let x = rng() * 256;
      let y = rng() * 256;
      ctx.moveTo(x, y);
      for (let st = 0; st < 6; st++) {
        x += (rng() - 0.5) * 38;
        y += (rng() - 0.5) * 38;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------------------
// Async PBR loader upgrading fallback materials seamlessly in-place
// ---------------------------------------------------------------------------

function loadPbrSetAsync(
  loader: THREE.TextureLoader,
  setId: string,
  repeatX: number,
  repeatY: number,
  onReady: (set: TextureSet) => void,
  ownedTextures: THREE.Texture[],
  isDisposed: () => boolean,
): void {
  if (typeof Image === 'undefined') return;
  const base = `${ASSET_BASE_URL}/textures/${setId}`;
  const configure = (tex: THREE.Texture, isColor: boolean): THREE.Texture => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    ownedTextures.push(tex);
    return tex;
  };

  let albedo: THREE.Texture | null = null;
  let normal: THREE.Texture | undefined;
  let arm: THREE.Texture | undefined;
  let settled = 0;
  const checkDone = (): void => {
    settled++;
    if (settled < 3 || isDisposed() || !albedo) return;
    onReady({
      map: albedo,
      normalMap: normal,
      roughnessMap: arm,
      metalnessMap: arm,
    });
  };

  loader.load(
    `${base}/albedo.jpg`,
    (t) => {
      if (isDisposed()) {
        t.dispose();
        return;
      }
      albedo = configure(t, true);
      checkDone();
    },
    undefined,
    () => checkDone(),
  );
  loader.load(
    `${base}/normal.jpg`,
    (t) => {
      if (isDisposed()) {
        t.dispose();
        return;
      }
      normal = configure(t, false);
      checkDone();
    },
    undefined,
    () => checkDone(),
  );
  loader.load(
    `${base}/arm.jpg`,
    (t) => {
      if (isDisposed()) {
        t.dispose();
        return;
      }
      arm = configure(t, false);
      checkDone();
    },
    undefined,
    () => checkDone(),
  );
}

// ---------------------------------------------------------------------------
// Fast 2D Track Distance Helper for Terrain Skirt Blending
// ---------------------------------------------------------------------------

interface PolyPoint2D {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  bankDrop: number;
}

function buildFastPoly(spline: TrackSpline): PolyPoint2D[] {
  const step = 12;
  const count = Math.max(16, Math.floor(spline.totalLength / step));
  const pts: PolyPoint2D[] = [];
  for (let i = 0; i < count; i++) {
    const smp = spline.sampleAtS((i / count) * spline.totalLength);
    const halfWidth = smp.widthM * 0.5;
    const bankDrop = Math.abs(Math.sin(smp.bankRad)) * (halfWidth + spline.shoulderWidthM);
    pts.push({ x: smp.pos.x, y: smp.pos.y, z: smp.pos.z, halfWidth, bankDrop });
  }
  return pts;
}

function nearestRoadInfo(
  x: number,
  z: number,
  poly: PolyPoint2D[],
): { dist: number; roadY: number; halfWidth: number; bankDrop: number } {
  let bestDistSq = Infinity;
  let bestIdx = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  const best = poly[bestIdx];
  return {
    dist: Math.sqrt(bestDistSq),
    roadY: best.y,
    halfWidth: best.halfWidth,
    bankDrop: best.bankDrop,
  };
}

// ---------------------------------------------------------------------------
// Road Ribbon, Markings, Shoulder Verge & Guardrails
// ---------------------------------------------------------------------------

function buildRoadRibbonBySurface(
  spline: TrackSpline,
  route: RouteDefinition,
  group: THREE.Group,
  loader: THREE.TextureLoader,
  sharedAtmo: AtmosphereUniformState,
  anisotropy: number,
  ownedTextures: THREE.Texture[],
  ownedMaterials: THREE.Material[],
  ownedGeometries: THREE.BufferGeometry[],
  isDisposed: () => boolean,
): void {
  const stepM = 4.0;
  const totalLen = spline.totalLength;
  const segCount = Math.ceil(totalLen / stepM);
  const actualStep = totalLen / segCount;

  // Group quad strips by surface type so each biome zone gets authentic 1K PBR
  const buckets = new Map<
    SurfaceId,
    { pos: number[]; norm: number[]; uv: number[]; idx: number[]; vertOffset: number }
  >();

  const getBucket = (surface: SurfaceId) => {
    let b = buckets.get(surface);
    if (!b) {
      b = { pos: [], norm: [], uv: [], idx: [], vertOffset: 0 };
      buckets.set(surface, b);
    }
    return b;
  };

  for (let i = 0; i < segCount; i++) {
    const s0 = i * actualStep;
    const s1 = (i + 1) * actualStep;
    const a = spline.sampleAtS(s0);
    const b = spline.sampleAtS(s1);
    const bucket = getBucket(a.surface);
    const hw0 = a.widthM * 0.5;
    const hw1 = b.widthM * 0.5;
    const vScale = SURFACE_UV_REPEAT_V[a.surface] ?? 16;
    const v0 = s0 / vScale;
    const v1 = s1 / vScale;

    const base = bucket.vertOffset;
    // Left A, Right A, Left B, Right B
    bucket.pos.push(
      a.pos.x - a.right.x * hw0, a.pos.y - a.right.y * hw0, a.pos.z - a.right.z * hw0,
      a.pos.x + a.right.x * hw0, a.pos.y + a.right.y * hw0, a.pos.z + a.right.z * hw0,
      b.pos.x - b.right.x * hw1, b.pos.y - b.right.y * hw1, b.pos.z - b.right.z * hw1,
      b.pos.x + b.right.x * hw1, b.pos.y + b.right.y * hw1, b.pos.z + b.right.z * hw1,
    );
    bucket.norm.push(
      a.up.x, a.up.y, a.up.z,
      a.up.x, a.up.y, a.up.z,
      b.up.x, b.up.y, b.up.z,
      b.up.x, b.up.y, b.up.z,
    );
    bucket.uv.push(0, v0, hw0 * 0.14, v0, 0, v1, hw1 * 0.14, v1);
    bucket.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    bucket.vertOffset += 4;
  }

  for (const [surface, b] of buckets) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setAttribute('uv1', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setIndex(b.idx);
    geo.computeBoundingSphere();
    ownedGeometries.push(geo);

    const params = SURFACE_PARAMS[surface];
    const fallback = makeFallbackTexture('road', params.colorHex, 1001 + surface.length * 17);
    fallback.repeat.set(1, 1);
    fallback.anisotropy = anisotropy;
    ownedTextures.push(fallback);

    const roadTint =
      surface === 'asphalt' || surface === 'cracked_asphalt'
        ? 0x3a3840
        : surface === 'concrete'
          ? 0x6f727d
          : surface === 'stone_cobble'
            ? 0x996e4c
            : surface === 'red_dirt'
              ? 0xb85830
              : surface === 'red_mud'
                ? 0x8f4128
                : surface === 'salt_flat'
                  ? 0xe8dcc4
                  : surface === 'sand'
                    ? 0xd69656
                    : 0x4b4c57;

    const mat = new THREE.MeshStandardMaterial({
      map: fallback,
      roughness: surface === 'steel_grate' ? 0.54 : surface === 'salt_flat' ? 0.78 : 0.92,
      metalness: surface === 'steel_grate' ? 0.72 : 0.0,
      color: roadTint,
      aoMapIntensity: 0.75,
    });
    applyRoadAtmosphereShader(mat, sharedAtmo, 'road');
    ownedMaterials.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `Road_${surface}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);

    const pbrId = SURFACE_TO_PBR[surface];
    loadPbrSetAsync(
      loader,
      pbrId,
      1,
      1,
      (set) => {
        set.map.anisotropy = anisotropy;
        mat.map = set.map;
        if (set.normalMap) {
          set.normalMap.anisotropy = anisotropy;
          mat.normalMap = set.normalMap;
          mat.normalScale.set(1.38, 1.38);
        }
        if (set.roughnessMap) {
          set.roughnessMap.anisotropy = anisotropy;
          mat.roughnessMap = set.roughnessMap;
          mat.aoMap = set.roughnessMap; // ARM packs AO in R channel!
          mat.roughness = surface === 'steel_grate' ? 0.8 : 0.98;
        }
        if (set.metalnessMap && surface === 'steel_grate') {
          mat.metalnessMap = set.metalnessMap;
          mat.metalness = 0.82;
        }
        mat.needsUpdate = true;
      },
      ownedTextures,
      isDisposed,
    );
  }

  // Painted worn lane markings + skid wear overlay ribbon
  const markPos: number[] = [];
  const markNorm: number[] = [];
  const markUv: number[] = [];
  const markIdx: number[] = [];
  for (let i = 0; i <= segCount; i++) {
    const s = i === segCount ? 0 : i * actualStep;
    const smp = spline.sampleAtS(s);
    const hw = smp.widthM * 0.495;
    const lift = 0.025;
    markPos.push(
      smp.pos.x - smp.right.x * hw + smp.up.x * lift,
      smp.pos.y - smp.right.y * hw + smp.up.y * lift,
      smp.pos.z - smp.right.z * hw + smp.up.z * lift,
      smp.pos.x + smp.right.x * hw + smp.up.x * lift,
      smp.pos.y + smp.right.y * hw + smp.up.y * lift,
      smp.pos.z + smp.right.z * hw + smp.up.z * lift,
    );
    markNorm.push(smp.up.x, smp.up.y, smp.up.z, smp.up.x, smp.up.y, smp.up.z);
    const v = (i * actualStep) / 28;
    markUv.push(0, v, 1, v);
    if (i < segCount) {
      const k = i * 2;
      markIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const markGeo = new THREE.BufferGeometry();
  markGeo.setAttribute('position', new THREE.Float32BufferAttribute(markPos, 3));
  markGeo.setAttribute('normal', new THREE.Float32BufferAttribute(markNorm, 3));
  markGeo.setAttribute('uv', new THREE.Float32BufferAttribute(markUv, 2));
  markGeo.setIndex(markIdx);
  ownedGeometries.push(markGeo);

  const markTex = makeFallbackTexture('marking', route.terrainPalette.accent, 4242);
  markTex.anisotropy = anisotropy;
  ownedTextures.push(markTex);
  const markMat = new THREE.MeshStandardMaterial({
    map: markTex,
    transparent: true,
    opacity: 0.72,
    roughness: 0.96,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  ownedMaterials.push(markMat);
  const markMesh = new THREE.Mesh(markGeo, markMat);
  markMesh.name = 'RoadMarkings';
  markMesh.receiveShadow = true;
  group.add(markMesh);
}

function buildShoulderVergeAndRails(
  spline: TrackSpline,
  route: RouteDefinition,
  group: THREE.Group,
  loader: THREE.TextureLoader,
  sharedAtmo: AtmosphereUniformState,
  anisotropy: number,
  seed: number,
  flames: AnimatedFlame[],
  ownedTextures: THREE.Texture[],
  ownedMaterials: THREE.Material[],
  ownedGeometries: THREE.BufferGeometry[],
  isDisposed: () => boolean,
): void {
  const segCount = Math.ceil(spline.totalLength / 6.0);
  const step = spline.totalLength / segCount;
  const shoulderW = spline.shoulderWidthM;
  const apronDropW = 5.5;

  const shPos: number[] = [];
  const shNorm: number[] = [];
  const shUv: number[] = [];
  const shIdx: number[] = [];

  for (const side of [-1, 1] as const) {
    const baseVertex = shPos.length / 3;
    for (let i = 0; i <= segCount; i++) {
      const s = i === segCount ? 0 : i * step;
      const smp = spline.sampleAtS(s);
      const inner = smp.widthM * 0.5 - 0.1;
      const outer = smp.widthM * 0.5 + shoulderW;
      const far = outer + apronDropW;
      const v = (i * step) / 14;

      const pts = [
        { d: side * inner, h: -0.02 },
        { d: side * outer, h: -0.18 },
        { d: side * far, h: -2.6 },
      ];
      for (let p = 0; p < 3; p++) {
        shPos.push(
          smp.pos.x + smp.right.x * pts[p].d + smp.up.x * pts[p].h,
          smp.pos.y + smp.right.y * pts[p].d + smp.up.y * pts[p].h,
          smp.pos.z + smp.right.z * pts[p].d + smp.up.z * pts[p].h,
        );
        shNorm.push(smp.up.x, smp.up.y, smp.up.z);
        shUv.push(p * 0.85, v);
      }
      if (i < segCount) {
        const k = baseVertex + i * 3;
        if (side > 0) {
          shIdx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3);
          shIdx.push(k + 1, k + 2, k + 4, k + 2, k + 5, k + 4);
        } else {
          shIdx.push(k, k + 3, k + 1, k + 1, k + 3, k + 4);
          shIdx.push(k + 1, k + 4, k + 2, k + 2, k + 4, k + 5);
        }
      }
    }
  }

  const shGeo = new THREE.BufferGeometry();
  shGeo.setAttribute('position', new THREE.Float32BufferAttribute(shPos, 3));
  shGeo.setAttribute('normal', new THREE.Float32BufferAttribute(shNorm, 3));
  shGeo.setAttribute('uv', new THREE.Float32BufferAttribute(shUv, 2));
  shGeo.setIndex(shIdx);
  shGeo.computeVertexNormals();
  ownedGeometries.push(shGeo);

  const shFallback = makeFallbackTexture('terrain', route.terrainPalette.accent, 8888);
  shFallback.anisotropy = anisotropy;
  ownedTextures.push(shFallback);
  const shMat = new THREE.MeshStandardMaterial({
    map: shFallback,
    color: new THREE.Color(route.terrainPalette.accent).multiplyScalar(0.8),
    roughness: 0.96,
    metalness: 0.0,
  });
  applyRoadAtmosphereShader(shMat, sharedAtmo, 'prop');
  ownedMaterials.push(shMat);
  const shMesh = new THREE.Mesh(shGeo, shMat);
  shMesh.name = 'RoadShoulders';
  shMesh.receiveShadow = true;
  group.add(shMesh);

  loadPbrSetAsync(
    loader,
    route.biome === 'salt_flat' ? 'salt_cracked_earth' : 'gravel_stones',
    1,
    1,
    (set) => {
      shMat.map = set.map;
      if (set.normalMap) {
        shMat.normalMap = set.normalMap;
        shMat.normalScale.set(0.8, 0.8);
      }
      if (set.roughnessMap) {
        shMat.roughnessMap = set.roughnessMap;
        shMat.roughness = 1.0;
      }
      shMat.needsUpdate = true;
    },
    ownedTextures,
    isDisposed,
  );

  // Guardrails / Concrete Jersey Barriers / Cliff Walls / Sandstone Parapets
  const railHeight =
    route.guardrailStyle === 'cliff_wall'
      ? 1.6
      : route.guardrailStyle === 'concrete'
        ? 1.15
        : route.guardrailStyle === 'sandstone'
          ? 1.25
          : 0.95;
  const railThick = route.guardrailStyle === 'steel' ? 0.25 : 0.65;
  const railBaseY = route.guardrailStyle === 'steel' ? 0.36 : -0.35;

  const railColor =
    route.guardrailStyle === 'sandstone'
      ? 0xb87645
      : route.guardrailStyle === 'concrete'
        ? 0x8b847a
        : route.guardrailStyle === 'cliff_wall'
          ? 0x6f5542
          : 0x7b563c;

  if (route.guardrailStyle !== 'open_posts') {
    const rPos: number[] = [];
    const rUv: number[] = [];
    const rIdx: number[] = [];
    for (const side of [-1, 1] as const) {
      const baseV = rPos.length / 3;
      for (let i = 0; i <= segCount; i++) {
        const s = i === segCount ? 0 : i * step;
        const smp = spline.sampleAtS(s);
        const dIn = side * (smp.widthM * 0.5 + shoulderW);
        const dOut = side * (smp.widthM * 0.5 + shoulderW + railThick);
        const v = (i * step) / 8;

        // 4 verts: inner bottom, inner top, outer top, outer bottom
        const verts = [
          { d: dIn, h: railBaseY },
          { d: dIn, h: railHeight },
          { d: dOut, h: railHeight },
          { d: dOut, h: railBaseY },
        ];
        for (let k = 0; k < 4; k++) {
          rPos.push(
            smp.pos.x + smp.right.x * verts[k].d + smp.up.x * verts[k].h,
            smp.pos.y + smp.right.y * verts[k].d + smp.up.y * verts[k].h,
            smp.pos.z + smp.right.z * verts[k].d + smp.up.z * verts[k].h,
          );
          rUv.push(k * 0.35, v);
        }
        if (i < segCount) {
          // Break guardrail ribbon deterministically with missing rusted sections (~18% gaps)!
          const sectionHash = Math.sin((i * 12.9898 + (side + 2) * 78.233 + seed * 0.01)) * 43758.5453;
          const keep = (sectionHash - Math.floor(sectionHash)) > (route.guardrailStyle === 'steel' ? 0.2 : 0.1);
          if (keep) {
            const b = baseV + i * 4;
            const n = b + 4;
            for (let f = 0; f < 3; f++) {
              if (side > 0) {
                rIdx.push(b + f, n + f, b + f + 1, b + f + 1, n + f, n + f + 1);
              } else {
                rIdx.push(b + f, b + f + 1, n + f, b + f + 1, n + f + 1, n + f);
              }
            }
          }
        }
      }
    }

    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
    rGeo.setIndex(rIdx);
    rGeo.computeVertexNormals();
    ownedGeometries.push(rGeo);

    const railMat = new THREE.MeshStandardMaterial({
      color: railColor,
      roughness: route.guardrailStyle === 'steel' ? 0.62 : 0.9,
      metalness: route.guardrailStyle === 'steel' ? 0.65 : 0.08,
    });
    applyRoadAtmosphereShader(railMat, sharedAtmo, 'prop');
    ownedMaterials.push(railMat);
    const railMesh = new THREE.Mesh(rGeo, railMat);
    railMesh.name = 'Guardrails';
    // Disable rail shadow casting — eliminates coarse pixelated square blocks on left asphalt!
    railMesh.castShadow = false;
    railMesh.receiveShadow = true;
    group.add(railMesh);

    const railSet =
      route.guardrailStyle === 'steel'
        ? 'rust_coarse'
        : route.guardrailStyle === 'sandstone'
          ? 'sandstone_ruins'
          : 'concrete_worn';
    loadPbrSetAsync(
      loader,
      railSet,
      1,
      1,
      (set) => {
        railMat.map = set.map;
        if (set.normalMap) railMat.normalMap = set.normalMap;
        if (set.roughnessMap) {
          railMat.roughnessMap = set.roughnessMap;
          railMat.roughness = 1.0;
        }
        railMat.needsUpdate = true;
      },
      ownedTextures,
      isDisposed,
    );
  }

  // Instanced guardrail posts / Bonneville reflector pylons
  const postSpacing = route.guardrailStyle === 'open_posts' ? 24 : 12;
  const postCountPerSide = Math.floor(spline.totalLength / postSpacing);
  const postGeo = new THREE.BoxGeometry(0.28, route.guardrailStyle === 'open_posts' ? 2.4 : 1.4, 0.28);
  ownedGeometries.push(postGeo);
  const postMat = new THREE.MeshStandardMaterial({
    color: route.guardrailStyle === 'open_posts' ? 0xff7f2a : 0x3b2c24,
    roughness: 0.72,
    metalness: 0.45,
    emissive: route.guardrailStyle === 'open_posts' ? 0x5c2408 : 0x000000,
    emissiveIntensity: route.guardrailStyle === 'open_posts' ? 0.6 : 0,
  });
  ownedMaterials.push(postMat);
  const posts = new THREE.InstancedMesh(postGeo, postMat, postCountPerSide * 2);
  posts.name = 'GuardrailPosts';
  posts.castShadow = false;
  const dummy = new THREE.Object3D();
  const postRng = mulberry32(seed + 313);
  let pi = 0;
  for (let i = 0; i < postCountPerSide; i++) {
    const smp = spline.sampleAtS(i * postSpacing);
    for (const side of [-1, 1] as const) {
      const d = side * (smp.widthM * 0.5 + shoulderW + 0.14);
      dummy.position.set(
        smp.pos.x + smp.right.x * d,
        smp.pos.y + smp.right.y * d + (route.guardrailStyle === 'open_posts' ? 0.85 : 0.45),
        smp.pos.z + smp.right.z * d,
      );
      dummy.lookAt(
        dummy.position.x + smp.tangent.x,
        dummy.position.y + smp.tangent.y,
        dummy.position.z + smp.tangent.z,
      );
      // Bent / leaning rusted wasteland guardrail posts
      if (route.guardrailStyle !== 'open_posts' && postRng() > 0.65) {
        dummy.rotateZ((postRng() - 0.5) * 0.36);
        dummy.rotateX((postRng() - 0.5) * 0.22);
      }
      dummy.updateMatrix();
      posts.setMatrixAt(pi++, dummy.matrix);
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  group.add(posts);

  // Burning orange barrel flares marking sharp curves & storm guidance (#5)
  const flarePositions: { x: number; y: number; z: number; phase: number }[] = [];
  const flareStep = 140;
  for (let s = 80; s < spline.totalLength; s += flareStep) {
    const smp = spline.sampleAtS(s);
    const isTurn = smp.radiusXZ < 175;
    if (!isTurn && s % 280 > 135) continue;
    const outerSide = smp.curvatureXZ >= 0 ? -1 : 1;
    const d = outerSide * (smp.widthM * 0.5 + shoulderW - 0.6);
    flarePositions.push({
      x: smp.pos.x + smp.right.x * d,
      y: smp.pos.y + smp.right.y * d,
      z: smp.pos.z + smp.right.z * d,
      phase: s * 0.07,
    });
  }
  if (flarePositions.length > 0) {
    const flDrumGeo = new THREE.CylinderGeometry(0.42, 0.46, 1.12, 8);
    const flDrumMat = new THREE.MeshStandardMaterial({ color: 0x2b1810, roughness: 0.85, metalness: 0.4 });
    const flFlameGeo = new THREE.ConeGeometry(0.46, 1.85, 7);
    const flFlameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 0.92, 0.14), // HDR bloom cuts straight through sandstorm!
      toneMapped: false,
      transparent: true,
      opacity: 0.94,
    });
    ownedGeometries.push(flDrumGeo, flFlameGeo);
    ownedMaterials.push(flDrumMat, flFlameMat);

    const drumInst = new THREE.InstancedMesh(flDrumGeo, flDrumMat, flarePositions.length);
    drumInst.name = 'RoadsideFlareBarrels';
    drumInst.castShadow = false;
    for (let i = 0; i < flarePositions.length; i++) {
      const fp = flarePositions[i];
      dummy.position.set(fp.x, fp.y + 0.52, fp.z);
      dummy.rotation.set(0, fp.phase, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      drumInst.setMatrixAt(i, dummy.matrix);

      const flame = new THREE.Mesh(flFlameGeo, flFlameMat);
      flame.position.set(fp.x, fp.y + 1.85, fp.z);
      group.add(flame);
      flames.push({ mesh: flame, baseScaleY: 1.0, phase: fp.phase });
    }
    drumInst.instanceMatrix.needsUpdate = true;
    group.add(drumInst);
  }
}

// ---------------------------------------------------------------------------
// Displaced Surrounding Terrain Heightfield (Zero Road Clipping Guarantee!)
// ---------------------------------------------------------------------------

function buildTerrain(
  spline: TrackSpline,
  route: RouteDefinition,
  poly: PolyPoint2D[],
  pools: readonly WaterPoolSpec[],
  sharedAtmo: AtmosphereUniformState,
  anisotropy: number,
  group: THREE.Group,
  loader: THREE.TextureLoader,
  ownedTextures: THREE.Texture[],
  ownedMaterials: THREE.Material[],
  ownedGeometries: THREE.BufferGeometry[],
  isDisposed: () => boolean,
  seed: number,
): THREE.Mesh {
  const bounds = spline.getBounds();
  const margin = 520;
  const minX = bounds.minX - margin;
  const maxX = bounds.maxX + margin;
  const minZ = bounds.minZ - margin;
  const maxZ = bounds.maxZ + margin;
  const sizeX = maxX - minX;
  const sizeZ = maxZ - minZ;
  // Efficiency upgrade: 72x72 CPU mesh (-57% tris), crisp micro-detail runs on GPU!
  const segsX = 72;
  const segsZ = 72;

  const geo = new THREE.PlaneGeometry(sizeX, sizeZ, segsX, segsZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate((minX + maxX) * 0.5, 0, (minZ + maxZ) * 0.5);

  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color(route.terrainPalette.base);
  const cAccent = new THREE.Color(route.terrainPalette.accent);
  const cCliff = new THREE.Color(route.terrainPalette.cliff);
  const tmpColor = new THREE.Color();

  const mesaH = route.terrainPalette.mesaHeight;
  const rockiness = route.terrainPalette.rockiness;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const near = nearestRoadInfo(x, z, poly);
    const clearDist = near.halfWidth + spline.shoulderWidthM + 4.5;

    // Multi-octave biome terrain shaping
    const n1 = fbm2D(x * 0.0028, z * 0.0028, seed, 4);
    const n2 = fbm2D(x * 0.011, z * 0.011, seed + 511, 3);
    let naturalY = near.roadY - 3.0;

    if (route.biome === 'salt_flat') {
      naturalY = (n1 - 0.5) * 4.5 + Math.pow(Math.max(0, n1 - 0.62) / 0.38, 2.0) * mesaH;
    } else if (route.biome === 'alpine') {
      const ridge = Math.pow(Math.abs(n1 - 0.5) * 2.0, 1.35);
      naturalY = near.roadY - 12 + ridge * mesaH + (n2 - 0.5) * 26;
    } else if (route.biome === 'mojave_canyon' || route.biome === 'red_mesa' || route.biome === 'hoover_dam') {
      // Flat-topped terraced mesas!
      const raw = n1 * 1.15;
      const terraced = Math.floor(raw * 3.5) / 3.5 + smoothstep(0.15, 0.4, (raw * 3.5) % 1) / 3.5;
      naturalY = near.roadY - 8 + terraced * mesaH + (n2 - 0.5) * 9 * rockiness;
    } else if (route.biome === 'thar_monsoon') {
      // Wind-swept dunes + sandstone ridges
      const dune = Math.sin(x * 0.014 + n1 * 4.2) * 5.5;
      naturalY = near.roadY - 4 + dune + Math.pow(Math.max(0, n1 - 0.45), 1.4) * mesaH;
    } else {
      naturalY = near.roadY - 4 + (n1 - 0.4) * mesaH * 0.75 + (n2 - 0.5) * 7;
    }

    // Smooth blend to strictly below lowest banked road edge (ZERO clipping!)
    const depressionY = near.roadY - (2.65 + near.bankDrop);
    let finalY: number;
    if (near.dist <= clearDist) {
      finalY = depressionY;
    } else {
      const t = smoothstep(clearDist, clearDist + 56, near.dist);
      finalY = depressionY + (naturalY - depressionY) * t;
    }
    // Keep outer rim rising dramatically on canyon/mountain tracks for scenic framing
    const edgeDist = Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
    if (edgeDist < 220 && route.biome !== 'salt_flat') {
      finalY += smoothstep(220, 0, edgeDist) * (18 + mesaH * 0.8);
    }

    // Carve recessed basins beneath any nearby oasis/reservoir/stepwell water pool
    let poolAo = 1.0;
    for (let pi = 0; pi < pools.length; pi++) {
      const pool = pools[pi];
      const dxp = x - pool.centerX;
      const dzp = z - pool.centerZ;
      const c = Math.cos(-pool.yawRad);
      const s = Math.sin(-pool.yawRad);
      const lx = dxp * c - dzp * s;
      const lz = dxp * s + dzp * c;
      const rx = lx / (pool.widthM * 0.56);
      const rz = lz / (pool.lengthM * 0.56);
      const rNorm = Math.hypot(rx, rz);
      if (rNorm < 1.38) {
        const basinFloorY = pool.waterY - pool.depthM - 0.85;
        const blend = 1.0 - smoothstep(0.72, 1.38, rNorm);
        finalY = finalY + (basinFloorY - finalY) * blend;
        poolAo = Math.min(poolAo, 0.58 + 0.42 * smoothstep(0.4, 1.25, rNorm));
      }
    }

    pos.setY(i, finalY);

    // Rich biome vertex tinting + baked seam/crevice Ambient Occlusion (#4)
    const heightMix = clamp((finalY - (near.roadY - 6)) / Math.max(mesaH * 0.8, 12), 0, 1);
    const roadSeamAo = 0.52 + 0.48 * smoothstep(clearDist - 2, clearDist + 24, near.dist);
    const creviceAo = (0.76 + 0.24 * n2) * roadSeamAo * poolAo;
    tmpColor.copy(cBase).lerp(cAccent, n2 * 0.65);
    if (heightMix > 0.35) tmpColor.lerp(cCliff, smoothstep(0.35, 0.9, heightMix) * 0.82);
    tmpColor.multiplyScalar(creviceAo);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv1', geo.getAttribute('uv').clone());
  geo.computeVertexNormals();
  ownedGeometries.push(geo);

  const fallback = makeFallbackTexture('terrain', 0xffffff, seed + 123);
  fallback.repeat.set(42, 42);
  fallback.anisotropy = anisotropy;
  ownedTextures.push(fallback);

  const mat = createTerrainMaterial(
    route.biome,
    fallback,
    route.terrainPalette.roughness,
    sharedAtmo,
  );
  ownedMaterials.push(mat);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'BiomeTerrain';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  group.add(mesh);

  loadPbrSetAsync(
    loader,
    route.terrainPalette.textureSet,
    42,
    42,
    (set) => {
      set.map.anisotropy = anisotropy;
      mat.map = set.map;
      if (set.normalMap) {
        set.normalMap.anisotropy = anisotropy;
        mat.normalMap = set.normalMap;
        mat.normalScale.set(1.05, 1.05);
      }
      if (set.roughnessMap) {
        set.roughnessMap.anisotropy = anisotropy;
        mat.roughnessMap = set.roughnessMap;
        mat.aoMap = set.roughnessMap;
        mat.roughness = 1.0;
      }
      mat.needsUpdate = true;
    },
    ownedTextures,
    isDisposed,
  );

  return mesh;
}

// ---------------------------------------------------------------------------
// Landmark Builders (USA / Europe / India iconic silhouettes)
// ---------------------------------------------------------------------------

function setBasisAtSpline(
  obj: THREE.Object3D,
  spline: TrackSpline,
  s: number,
  lateralOffset = 0,
  upOffset = 0,
): void {
  const smp = spline.sampleAtS(s);
  obj.position.set(
    smp.pos.x + smp.right.x * lateralOffset + smp.up.x * upOffset,
    smp.pos.y + smp.right.y * lateralOffset + smp.up.y * upOffset,
    smp.pos.z + smp.right.z * lateralOffset + smp.up.z * upOffset,
  );
  // Right-handed Y-up, -Z forward basis: +X = right, +Y = up, +Z = -tangent
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(smp.right.x, smp.right.y, smp.right.z),
    new THREE.Vector3(smp.up.x, smp.up.y, smp.up.z),
    new THREE.Vector3(-smp.tangent.x, -smp.tangent.y, -smp.tangent.z),
  );
  obj.quaternion.setFromRotationMatrix(m);
}

function placeAtSpline(
  obj: THREE.Object3D,
  spline: TrackSpline,
  s: number,
  lateralOffset: number,
  yOffset = 0,
  yawOffsetRad = 0,
): void {
  const smp = spline.sampleAtS(s);
  obj.position.set(
    smp.pos.x + smp.right.x * lateralOffset,
    smp.pos.y + smp.right.y * lateralOffset + yOffset,
    smp.pos.z + smp.right.z * lateralOffset,
  );
  // Orient -Z along forward tangent T on horizontal plane
  obj.rotation.set(0, Math.atan2(-smp.tangent.x, -smp.tangent.z) + yawOffsetRad, 0);
}

function buildLandmarkMesh(
  lm: LandmarkDef,
  spline: TrackSpline,
  route: RouteDefinition,
  rustMat: THREE.MeshStandardMaterial,
  darkSteelMat: THREE.MeshStandardMaterial,
  concreteMat: THREE.MeshStandardMaterial,
  sandstoneMat: THREE.MeshStandardMaterial,
  flames: AnimatedFlame[],
  spinners: THREE.Object3D[],
  ownedTextures: THREE.Texture[],
  ownedMaterials: THREE.Material[],
  ownedGeometries: THREE.BufferGeometry[],
): THREE.Group {
  const g = new THREE.Group();
  g.name = `Landmark_${lm.kind}_${lm.id}`;
  const kind = lm.kind as LandmarkKind;
  const smp = spline.sampleAtS(lm.s);
  const roadW = smp.widthM;
  const span = roadW + spline.shoulderWidthM * 2 + 2.5;
  const sc = lm.scale ?? 1;

  const box = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    ownedGeometries.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    addWorldInkOutline(m, 1.03, 0x140f12, ownedMaterials);
    g.add(m);
    return m;
  };
  const cyl = (rt: number, rb: number, h: number, seg: number, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const geo = new THREE.CylinderGeometry(rt, rb, h, seg);
    ownedGeometries.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    addWorldInkOutline(m, 1.03, 0x140f12, ownedMaterials);
    g.add(m);
    return m;
  };
  const addFlame = (x: number, y: number, z: number, radius: number, height: number) => {
    const geo = new THREE.ConeGeometry(radius, height, 8);
    ownedGeometries.push(geo);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff7b1c, transparent: true, opacity: 0.92 });
    ownedMaterials.push(mat);
    const fm = new THREE.Mesh(geo, mat);
    fm.position.set(x, y + height * 0.4, z);
    g.add(fm);
    flames.push({ mesh: fm, baseScaleY: 1, phase: lm.s * 0.13 + x });
  };

  switch (kind) {
    case 'interstate_gantry':
    case 'autobahn_gantry': {
      box(1.1, 10.5, 1.1, rustMat, -span * 0.5, 5.2, 0);
      box(1.1, 10.5, 1.1, rustMat, span * 0.5, 5.2, 0);
      box(span + 1.8, 1.2, 1.4, kind === 'autobahn_gantry' ? darkSteelMat : rustMat, 0, 9.6, 0);
      const tex = makeFallbackTexture(
        kind === 'autobahn_gantry' ? 'sign_eu' : 'sign_usa',
        0xffffff,
        Math.round(lm.s) + 17,
        kind === 'autobahn_gantry' ? 'RUHRBAHN A40' : 'INTERSTATE 15',
      );
      ownedTextures.push(tex);
      const sm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65, metalness: 0.35 });
      ownedMaterials.push(sm);
      box(Math.min(18, span * 0.72), 4.0, 0.45, sm, 0, 9.8, 0.9);
      break;
    }

    case 'billboard_twin':
    case 'motel_sign': {
      cyl(0.55, 0.7, 13, 8, rustMat, -3.5, 6.5, 0);
      cyl(0.55, 0.7, 13, 8, rustMat, 3.5, 6.5, 0);
      const tex = makeFallbackTexture(
        'sign_usa',
        0xffffff,
        Math.round(lm.s) + 33,
        kind === 'motel_sign' ? 'STARLIGHT MOTEL' : 'LAST FUEL 99 MI',
      );
      ownedTextures.push(tex);
      const sm = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.75,
        emissive: kind === 'motel_sign' ? 0x6b280e : 0x000000,
        emissiveIntensity: kind === 'motel_sign' ? 0.8 : 0,
      });
      ownedMaterials.push(sm);
      box(14.5, 4.8, 0.55, sm, 0, 12.2, 0);
      break;
    }

    case 'red_rock_arch': {
      box(9, 24, 10, sandstoneMat, -span * 0.55, 11, 0);
      box(9, 24, 10, sandstoneMat, span * 0.55, 11, 0);
      box(span + 16, 6.5, 9.5, sandstoneMat, 0, 21.5, 0);
      break;
    }

    case 'twin_mesa': {
      cyl(28, 42, 48, 7, sandstoneMat, -28, 22, 0);
      cyl(22, 34, 62, 7, sandstoneMat, 26, 28, 12);
      break;
    }

    case 'wind_turbine': {
      cyl(0.95, 2.1, 46, 10, concreteMat, 0, 23, 0);
      box(3.2, 2.6, 5.2, rustMat, 0, 46.5, 0.8);
      const hub = new THREE.Group();
      hub.position.set(0, 46.5, 3.6);
      hub.rotation.z = lm.s * 0.01;
      for (let b = 0; b < 3; b++) {
        const bg = new THREE.BoxGeometry(1.1, 20, 0.3);
        ownedGeometries.push(bg);
        const bm = new THREE.Mesh(bg, concreteMat);
        bm.position.set(
          Math.cos((b * Math.PI * 2) / 3) * 10,
          Math.sin((b * Math.PI * 2) / 3) * 10,
          0,
        );
        bm.rotation.z = (b * Math.PI * 2) / 3 + Math.PI * 0.5;
        bm.castShadow = true;
        hub.add(bm);
      }
      g.add(hub);
      spinners.push(hub);
      break;
    }

    case 'flare_stack': {
      cyl(0.7, 1.5, 34, 10, rustMat, 0, 17, 0);
      cyl(1.4, 1.0, 2.2, 10, darkSteelMat, 0, 34.5, 0);
      addFlame(0, 35.5, 0, 2.8, 9.5);
      const glow = new THREE.PointLight(0xff7d29, 35, 90, 1.6);
      glow.position.set(0, 38, 0);
      g.add(glow);
      break;
    }

    case 'cooling_tower': {
      // Hollow hyperbolic silhouette built via LatheGeometry
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const r = 18 - 7.5 * Math.sin(t * Math.PI * 0.78) + t * 2.2;
        pts.push(new THREE.Vector2(r, t * 52));
      }
      const lgeo = new THREE.LatheGeometry(pts, 18);
      ownedGeometries.push(lgeo);
      const lmat = concreteMat.clone();
      lmat.side = THREE.DoubleSide;
      ownedMaterials.push(lmat);
      const tower = new THREE.Mesh(lgeo, lmat);
      tower.castShadow = true;
      tower.receiveShadow = true;
      g.add(tower);
      break;
    }

    case 'palace_gateway': {
      // Unforgettable Rajasthan Torana / sandstone fort gateway (seamless seated cupolas!)
      const h = 15.5;
      const topY = h + 1.1; // Lintel top surface = 15.5 - 1.2 + 2.3 = 16.6
      box(5.6, h, 5.6, sandstoneMat, -span * 0.52, h * 0.5, 0);
      box(5.6, h, 5.6, sandstoneMat, span * 0.52, h * 0.5, 0);
      // Stepped base plinths framing the pillars
      box(6.4, 1.8, 6.4, sandstoneMat, -span * 0.52, 0.9, 0);
      box(6.4, 1.8, 6.4, sandstoneMat, span * 0.52, 0.9, 0);
      // Massive lintel beam & overhanging cornice chhajja
      box(span + 7.5, 4.6, 5.2, sandstoneMat, 0, h - 1.2, 0);
      box(span + 9.2, 0.7, 6.8, sandstoneMat, 0, topY - 0.1, 0);
      // Inner arch spandrel brackets softening the portal corners
      const brL = box(3.6, 3.6, 4.8, sandstoneMat, -span * 0.52 + 3.6, h - 4.4, 0);
      brL.rotation.z = Math.PI * 0.25;
      const brR = box(3.6, 3.6, 4.8, sandstoneMat, span * 0.52 - 3.6, h - 4.4, 0);
      brR.rotation.z = -Math.PI * 0.25;
      // Ornamental vermilion & brass trim bands
      const trimMat = new THREE.MeshStandardMaterial({ color: 0xa82e1b, roughness: 0.72, metalness: 0.08 });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xd49c3a, roughness: 0.38, metalness: 0.75 });
      ownedMaterials.push(trimMat, goldMat);
      box(span + 7.8, 0.85, 5.6, trimMat, 0, h - 2.9, 0);
      box(span + 8.4, 0.45, 5.9, goldMat, 0, h + 0.55, 0);
      // Ornamental chhatri drums & seamlessly seated cupolas (zero gap!) + spires
      for (const x of [-span * 0.52, 0, span * 0.52]) {
        const isCenter = x === 0;
        const drumH = isCenter ? 3.2 : 2.3;
        const drumR = isCenter ? 2.85 : 2.25;
        const domeR = isCenter ? 3.1 : 2.45;
        // Drum sits flush into cornice topY - 0.2
        const drumCenterY = topY - 0.2 + drumH * 0.5;
        const drumTopY = topY - 0.2 + drumH;
        cyl(drumR, drumR * 1.08, drumH, 10, sandstoneMat, x, drumCenterY, 0);
        // Overhanging chhatri collar ring covering drum-dome seam
        cyl(domeR * 1.12, domeR * 1.16, 0.45, 12, trimMat, x, drumTopY, 0);
        // Dome hemisphere overlaps collar cleanly by 0.25 m
        const capGeo = new THREE.SphereGeometry(domeR, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
        ownedGeometries.push(capGeo);
        const cap = new THREE.Mesh(capGeo, sandstoneMat);
        cap.position.set(x, drumTopY - 0.05, 0);
        cap.castShadow = true;
        cap.receiveShadow = true;
        g.add(cap);
        // Lotus spire finial crowning the cupola
        cyl(0.08, 0.48, isCenter ? 2.1 : 1.5, 8, goldMat, x, drumTopY + domeR + (isCenter ? 0.8 : 0.55), 0);
      }
      addFlame(-span * 0.4, 1.8, 3.3, 0.7, 2.2);
      addFlame(span * 0.4, 1.8, 3.3, 0.7, 2.2);
      break;
    }

    case 'stepwell_arches': {
      for (let tier = 0; tier < 3; tier++) {
        for (let a = -2; a <= 2; a++) {
          box(1.5, 4.5, 2.6, sandstoneMat, a * 5.2, 2.2 + tier * 4.5, tier * 3.8);
          box(5.4, 1.1, 2.8, sandstoneMat, a * 5.2, 4.6 + tier * 4.5, tier * 3.8);
        }
      }
      break;
    }

    case 'railway_overpass':
    case 'truss_bridge_span':
    case 'pipe_bridge': {
      box(1.6, 13, 1.6, rustMat, -span * 0.55, 6.5, 0);
      box(1.6, 13, 1.6, rustMat, span * 0.55, 6.5, 0);
      box(span + 6, 1.8, 4.2, darkSteelMat, 0, 12.2, 0);
      for (let x = -span * 0.45; x <= span * 0.45; x += 4.5) {
        const bar = box(0.45, 3.2, 0.45, rustMat, x, 13.8, 1.7);
        bar.rotation.z = 0.5;
        const bar2 = box(0.45, 3.2, 0.45, rustMat, x, 13.8, -1.7);
        bar2.rotation.z = -0.5;
      }
      break;
    }

    case 'stone_viaduct': {
      for (let i = -3; i <= 3; i++) {
        box(3.2, 26, 4.2, concreteMat, i * 11, -13, 0);
      }
      break;
    }

    case 'alpine_tunnel':
    case 'cliff_tunnel': {
      box(3.5, 10.5, 24, concreteMat, -span * 0.5, 5.2, 0);
      box(3.5, 10.5, 24, concreteMat, span * 0.5, 5.2, 0);
      box(span + 5.5, 2.6, 18, concreteMat, 0, 10.2, -3);
      break;
    }

    case 'dam_monolith':
    case 'spillway_wall': {
      const wall = box(140, 68, 16, concreteMat, 0, -28, 0);
      wall.rotation.x = 0.22;
      break;
    }

    case 'intake_towers': {
      cyl(4.2, 5.2, 28, 10, concreteMat, -7, 10, 0);
      cyl(4.2, 5.2, 28, 10, concreteMat, 7, 10, 0);
      box(16, 2.2, 4, darkSteelMat, 0, 22, 0);
      break;
    }

    case 'oil_derrick': {
      cyl(0.6, 2.8, 28, 4, rustMat, 0, 14, 0);
      box(10, 1.4, 1.8, darkSteelMat, 2.5, 22, 0);
      g.rotation.z = 0.14;
      break;
    }

    case 'school_bus_gate': {
      const busMat = new THREE.MeshStandardMaterial({ color: 0xb87b1a, roughness: 0.78, metalness: 0.35 });
      ownedMaterials.push(busMat);
      box(3.2, 3.0, 11.5, busMat, -span * 0.42, 1.5, 0);
      box(3.2, 3.0, 11.5, busMat, span * 0.42, 1.5, 0);
      addFlame(-span * 0.28, 0, 0, 0.85, 2.4);
      addFlame(span * 0.28, 0, 0, 0.85, 2.4);
      break;
    }

    case 'burned_tanker':
    case 'rocket_car_wreck':
    case 'tanker_bow':
    case 'beached_boat': {
      cyl(2.2, 2.2, 14, 10, rustMat, 0, 2.2, 0).rotation.x = Math.PI * 0.5;
      box(3.6, 2.4, 4.2, darkSteelMat, 0, 2.0, -7.2);
      g.rotation.z = 0.18;
      break;
    }

    case 'chai_fuel_shack':
    case 'diner_canopy': {
      box(11, 0.6, 7, rustMat, 0, 5.2, 0);
      box(0.5, 5.2, 0.5, darkSteelMat, -4.5, 2.6, -2.5);
      box(0.5, 5.2, 0.5, darkSteelMat, 4.5, 2.6, -2.5);
      box(0.5, 5.2, 0.5, darkSteelMat, -4.5, 2.6, 2.5);
      box(0.5, 5.2, 0.5, darkSteelMat, 4.5, 2.6, 2.5);
      box(7, 3.4, 4.5, sandstoneMat, 0, 1.7, 0);
      break;
    }

    case 'timing_tower': {
      box(4.8, 14, 4.8, rustMat, 0, 7, 0);
      box(6.4, 3.6, 6.4, darkSteelMat, 0, 15.2, 0);
      break;
    }

    case 'assembly_crane':
    case 'blast_furnace':
    case 'viaduct_pillars':
    case 'highway_stilts':
    case 'car_graveyard':
    case 'mining_trestle':
    default: {
      box(3.8, 16, 3.8, route.region === 'India' ? sandstoneMat : rustMat, -3, 8, 0);
      box(3.8, 11, 3.8, darkSteelMat, 3, 5.5, 2);
      box(12, 1.6, 2.2, rustMat, 0, 14, 0);
      break;
    }
  }

  g.scale.setScalar(sc);
  placeAtSpline(g, spline, lm.s, lm.lateralOffset, 0, lm.yawOffsetRad ?? 0);
  return g;
}

// ---------------------------------------------------------------------------
// Start / Finish Gantry + Interactive Race Elements
// ---------------------------------------------------------------------------

function buildStartFinishGantry(
  spline: TrackSpline,
  group: THREE.Group,
  rustMat: THREE.MeshStandardMaterial,
  darkSteelMat: THREE.MeshStandardMaterial,
  flames: AnimatedFlame[],
  ownedTextures: THREE.Texture[],
  ownedMaterials: THREE.Material[],
  ownedGeometries: THREE.BufferGeometry[],
): void {
  const smp = spline.sampleAtS(0);
  const span = smp.widthM + spline.shoulderWidthM * 2 + 1.8;
  const g = new THREE.Group();
  g.name = 'StartFinishGantry';

  const pillarGeo = new THREE.BoxGeometry(1.4, 10.5, 1.4);
  ownedGeometries.push(pillarGeo);
  const pL = new THREE.Mesh(pillarGeo, rustMat);
  pL.position.set(-span * 0.5, 5.25, 0);
  pL.castShadow = true;
  addWorldInkOutline(pL, 1.05, 0x140f12, ownedMaterials);
  const pR = pL.clone();
  pR.position.x = span * 0.5;
  g.add(pL, pR);

  const beamGeo = new THREE.BoxGeometry(span + 2.4, 1.2, 1.6);
  ownedGeometries.push(beamGeo);
  const beam = new THREE.Mesh(beamGeo, darkSteelMat);
  beam.position.set(0, 9.8, 0);
  beam.castShadow = true;
  addWorldInkOutline(beam, 1.03, 0x140f12, ownedMaterials);
  g.add(beam);

  const bannerTex = makeFallbackTexture('checker', 0xffffff, 9001);
  ownedTextures.push(bannerTex);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.72,
    emissive: 0x261004,
    emissiveIntensity: 0.3,
  });
  ownedMaterials.push(bannerMat);
  // Hang checkered banner cleanly BELOW the steel beam (beam bottom = 9.2, banner top = 8.95)
  const bannerGeo = new THREE.BoxGeometry(smp.widthM, 2.0, 0.32);
  ownedGeometries.push(bannerGeo);
  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 7.95, 0);
  g.add(banner);

  // Twin vertical hanger struts linking banner to overhead steel beam
  const strutGeo = new THREE.BoxGeometry(0.35, 0.6, 0.35);
  ownedGeometries.push(strutGeo);
  for (const sx of [-0.36, 0.36]) {
    const strut = new THREE.Mesh(strutGeo, darkSteelMat);
    strut.position.set(sx * smp.widthM, 9.05, 0);
    g.add(strut);
  }

  // Dedicated SCORCHLINE fascia planes offset +/-0.98 m (0.18 m proud of beam faces +/-0.8 m -> zero z-fight!)
  const fasciaTex = makeFallbackTexture('sign_usa', 0xffffff, 9002, 'SCORCHLINE');
  ownedTextures.push(fasciaTex);
  const fasciaMat = new THREE.MeshStandardMaterial({
    map: fasciaTex,
    roughness: 0.58,
    metalness: 0.25,
    emissive: 0x4d1e06,
    emissiveIntensity: 0.65,
  });
  ownedMaterials.push(fasciaMat);
  const fasciaGeo = new THREE.PlaneGeometry(Math.min(13.5, smp.widthM * 0.66), 2.1);
  ownedGeometries.push(fasciaGeo);
  const fasciaFront = new THREE.Mesh(fasciaGeo, fasciaMat);
  fasciaFront.position.set(0, 10.0, 0.98);
  const fasciaBack = new THREE.Mesh(fasciaGeo, fasciaMat);
  fasciaBack.position.set(0, 10.0, -0.98);
  fasciaBack.rotation.y = Math.PI;
  g.add(fasciaFront, fasciaBack);

  // Glowing twin beacon braziers at start pillars
  const flameGeo = new THREE.ConeGeometry(0.9, 2.6, 8);
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a24 });
  ownedGeometries.push(flameGeo);
  ownedMaterials.push(flameMat);
  for (const sx of [-1, 1]) {
    const fm = new THREE.Mesh(flameGeo, flameMat);
    fm.position.set(sx * span * 0.5, 11.4, 0);
    g.add(fm);
    flames.push({ mesh: fm, baseScaleY: 1, phase: sx });
  }

  // Painted checkered start stripe flush on the road
  const lineGeo = new THREE.PlaneGeometry(smp.widthM, 3.2);
  lineGeo.rotateX(-Math.PI / 2);
  ownedGeometries.push(lineGeo);
  const lineMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  ownedMaterials.push(lineMat);
  const lineMesh = new THREE.Mesh(lineGeo, lineMat);
  lineMesh.position.set(0, 0.05, 0);
  lineMesh.receiveShadow = true;
  g.add(lineMesh);

  g.position.set(smp.pos.x, smp.pos.y, smp.pos.z);
  g.rotation.set(0, Math.atan2(-smp.tangent.x, -smp.tangent.z), smp.bankRad * -1);
  group.add(g);
}

function buildInteractiveElements(
  spline: TrackSpline,
  group: THREE.Group,
  darkSteelMat: THREE.MeshStandardMaterial,
  rustMat: THREE.MeshStandardMaterial,
  pickupsOut: AnimatedPickup[],
  flamesOut: AnimatedFlame[],
  scrollingTexOut: THREE.Texture[],
  ownedTextures: THREE.Texture[],
  ownedMaterials: THREE.Material[],
  ownedGeometries: THREE.BufferGeometry[],
): void {
  // 1. Jump Ramps w/ glowing amber scrolling chevrons
  const rampChevTex = makeFallbackTexture('chevron', 0xff9d3b, 303);
  ownedTextures.push(rampChevTex);
  scrollingTexOut.push(rampChevTex);
  const rampTopMat = new THREE.MeshStandardMaterial({
    map: rampChevTex,
    emissive: 0xff7b1c,
    emissiveMap: rampChevTex,
    emissiveIntensity: 0.85,
    roughness: 0.48,
    metalness: 0.55,
  });
  ownedMaterials.push(rampTopMat);

  for (const r of spline.ramps) {
    const g = new THREE.Group();
    g.name = `Ramp_${r.id}`;
    const hw = r.widthM * 0.5;
    const hl = r.lengthM * 0.5;
    const h = r.heightM;
    // Right wedge aligned along -Z forward (entry at +hl, lip at -hl!)
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(r.lengthM, 0);
    shape.lineTo(r.lengthM, h);
    shape.closePath();
    const wedgeGeo = new THREE.ExtrudeGeometry(shape, { depth: r.widthM, bevelEnabled: false });
    // Map X -> -Z so entry sits at +hl and lip rises toward -hl
    wedgeGeo.translate(-hl, 0, -hw);
    wedgeGeo.rotateY(Math.PI * 0.5);
    ownedGeometries.push(wedgeGeo);
    const wedge = new THREE.Mesh(wedgeGeo, darkSteelMat);
    wedge.castShadow = true;
    wedge.receiveShadow = true;
    g.add(wedge);

    const slopeLen = Math.hypot(r.lengthM, h);
    const deckGeo = new THREE.PlaneGeometry(r.widthM * 0.92, slopeLen);
    deckGeo.rotateX(-Math.PI * 0.5 + Math.atan2(h, r.lengthM));
    ownedGeometries.push(deckGeo);
    const deck = new THREE.Mesh(deckGeo, rampTopMat);
    deck.position.set(0, h * 0.5 + 0.08, 0);
    g.add(deck);

    // Align ramp flush with full 3D banked & pitched spline basis
    setBasisAtSpline(g, spline, r.s, r.lateralOffset, 0);
    group.add(g);
  }

  // 2. Boost / Nitro Pads w/ scrolling glowing cyan-gold chevrons
  const boostTex = makeFallbackTexture('chevron', 0x3ad8ff, 404);
  ownedTextures.push(boostTex);
  scrollingTexOut.push(boostTex);
  const boostMat = new THREE.MeshStandardMaterial({
    map: boostTex,
    emissive: 0x30c8ff,
    emissiveMap: boostTex,
    emissiveIntensity: 1.25,
    roughness: 0.35,
    metalness: 0.25,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  ownedMaterials.push(boostMat);

  for (const b of spline.boostPads) {
    const geo = new THREE.PlaneGeometry(b.widthM, b.lengthM);
    geo.rotateX(-Math.PI / 2);
    ownedGeometries.push(geo);
    const mesh = new THREE.Mesh(geo, boostMat);
    mesh.name = `BoostPad_${b.id}`;
    setBasisAtSpline(mesh, spline, b.s, b.lateralOffset, 0.07);
    group.add(mesh);
  }

  // 3. Scrap & Repair Pickups (animated spinning crates / green beacons!)
  const scrapGeo = new THREE.BoxGeometry(1.45, 1.05, 1.45);
  const scrapMat = new THREE.MeshStandardMaterial({
    color: 0xf7c948,
    emissive: 0xb87a08,
    emissiveIntensity: 0.85,
    roughness: 0.32,
    metalness: 0.82,
  });
  const repairGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.45, 12);
  const repairMat = new THREE.MeshStandardMaterial({
    color: 0x39d98a,
    emissive: 0x109658,
    emissiveIntensity: 0.9,
    roughness: 0.35,
    metalness: 0.45,
  });
  const ringGeo = new THREE.RingGeometry(1.1, 1.45, 18);
  ringGeo.rotateX(-Math.PI / 2);
  const scrapRingMat = new THREE.MeshBasicMaterial({
    color: 0xf7c948,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  });
  const repairRingMat = new THREE.MeshBasicMaterial({
    color: 0x39d98a,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  });
  ownedGeometries.push(scrapGeo, repairGeo, ringGeo);
  ownedMaterials.push(scrapMat, repairMat, scrapRingMat, repairRingMat);

  spline.pickups.forEach((p, idx) => {
    const pg = new THREE.Group();
    pg.name = `Pickup_${p.id}`;
    const smp = spline.sampleAtS(p.s);
    const baseX = smp.pos.x + smp.right.x * p.lateralOffset;
    const baseY = smp.pos.y + smp.right.y * p.lateralOffset;
    const baseZ = smp.pos.z + smp.right.z * p.lateralOffset;
    pg.position.set(baseX, baseY + 1.15, baseZ);

    const mesh = new THREE.Mesh(
      p.type === 'scrap' ? scrapGeo : repairGeo,
      p.type === 'scrap' ? scrapMat : repairMat,
    );
    mesh.castShadow = true;
    pg.add(mesh);

    const ring = new THREE.Mesh(
      ringGeo,
      p.type === 'scrap' ? scrapRingMat : repairRingMat,
    );
    ring.position.y = -1.05;
    pg.add(ring);

    group.add(pg);
    pickupsOut.push({ id: p.id, group: pg, baseY: baseY + 1.15, phase: idx * 1.1 });
  });

  // 4. Hazards (barrel gates, oil slicks, mine zones, rockslide markers)
  const oilMat = new THREE.MeshStandardMaterial({
    color: 0x111015,
    roughness: 0.08,
    metalness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
  });
  const barrelGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.25, 10);
  const redBarrelMat = new THREE.MeshStandardMaterial({ color: 0xb82e18, roughness: 0.58, metalness: 0.45 });
  const mineGeo = new THREE.CylinderGeometry(0.42, 0.55, 0.25, 8);
  const mineMat = new THREE.MeshStandardMaterial({
    color: 0x2c2624,
    emissive: 0xff2211,
    emissiveIntensity: 1.4,
    roughness: 0.5,
  });
  const flameGeo = new THREE.ConeGeometry(0.55, 1.8, 7);
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff7b1c });
  ownedGeometries.push(barrelGeo, mineGeo, flameGeo);
  ownedMaterials.push(oilMat, redBarrelMat, mineMat, flameMat);

  for (const hz of spline.hazards) {
    const smp = spline.sampleAtS(hz.s);
    if (hz.type === 'oil_slick') {
      const geo = new THREE.CircleGeometry(hz.widthM * 0.5, 14);
      geo.rotateX(-Math.PI / 2);
      geo.scale(1, 1, hz.lengthM / Math.max(hz.widthM, 1));
      ownedGeometries.push(geo);
      const m = new THREE.Mesh(geo, oilMat);
      setBasisAtSpline(m, spline, hz.s, hz.lateralOffset, 0.06);
      group.add(m);
    } else if (hz.type === 'barrel_gate') {
      const halfSpan = Math.min(smp.widthM * 0.36, 6.2);
      for (const side of [-1, 1]) {
        const bx = smp.pos.x + smp.right.x * side * halfSpan;
        const by = smp.pos.y + smp.right.y * side * halfSpan;
        const bz = smp.pos.z + smp.right.z * side * halfSpan;
        const bar = new THREE.Mesh(barrelGeo, redBarrelMat);
        bar.position.set(bx, by + 0.62, bz);
        bar.castShadow = true;
        group.add(bar);
        const fm = new THREE.Mesh(flameGeo, flameMat);
        fm.position.set(bx, by + 2.0, bz);
        group.add(fm);
        flamesOut.push({ mesh: fm, baseScaleY: 1, phase: hz.s + side });
      }
      // Subtle rusted side posts marking hazard gate
      const postGeo = new THREE.BoxGeometry(0.4, 3.2, 0.4);
      ownedGeometries.push(postGeo);
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(postGeo, rustMat);
        p.position.set(
          smp.pos.x + smp.right.x * side * (halfSpan + 0.8),
          smp.pos.y + smp.right.y * side * (halfSpan + 0.8) + 1.6,
          smp.pos.z + smp.right.z * side * (halfSpan + 0.8),
        );
        group.add(p);
      }
    } else if (hz.type === 'mine_zone') {
      const rng = mulberry32(Math.round(hz.s * 13));
      for (let m = 0; m < 6; m++) {
        const d = hz.lateralOffset + (rng() - 0.5) * hz.widthM * 0.85;
        const sOff = (rng() - 0.5) * hz.lengthM * 0.85;
        const ms = spline.sampleAtS(hz.s + sOff);
        const mine = new THREE.Mesh(mineGeo, mineMat);
        mine.position.set(
          ms.pos.x + ms.right.x * d,
          ms.pos.y + ms.right.y * d + 0.14,
          ms.pos.z + ms.right.z * d,
        );
        group.add(mine);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Instanced Wasteland Scatter (rocks, drums, tire stacks, roadside braziers)
// ---------------------------------------------------------------------------

function buildInstancedScatter(
  spline: TrackSpline,
  route: RouteDefinition,
  group: THREE.Group,
  seed: number,
  sharedAtmo: AtmosphereUniformState,
  ownedMaterials: THREE.Material[],
  ownedGeometries: THREE.BufferGeometry[],
): void {
  const rng = mulberry32(seed + 777);
  const rockCount = route.biome === 'salt_flat' ? 60 : 180;
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  ownedGeometries.push(rockGeo);
  // Vibrant terracotta boulders framing the canyon sides
  const rockMat = new THREE.MeshStandardMaterial({
    color: route.region === 'Europe' ? 0x616e85 : 0xc95d32,
    roughness: 0.96,
    metalness: 0.0,
  });
  applyRoadAtmosphereShader(rockMat, sharedAtmo, 'prop');
  ownedMaterials.push(rockMat);

  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rocks.name = 'ScatterRocks';
  rocks.castShadow = false;
  rocks.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < rockCount; i++) {
    const s = rng() * spline.totalLength;
    const smp = spline.sampleAtS(s);
    const side = rng() > 0.5 ? 1 : -1;
    const dist = smp.widthM * 0.5 + spline.shoulderWidthM + 4 + Math.pow(rng(), 0.7) * 85;
    const sc = 0.8 + rng() * (route.biome === 'salt_flat' ? 2.4 : 4.8);
    dummy.position.set(
      smp.pos.x + smp.right.x * side * dist,
      smp.pos.y - 1.2 + sc * 0.25,
      smp.pos.z + smp.right.z * side * dist,
    );
    dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    dummy.scale.set(sc * (0.8 + rng() * 0.7), sc * (0.45 + rng() * 0.65), sc * (0.8 + rng() * 0.7));
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
  }
  rocks.instanceMatrix.needsUpdate = true;
  group.add(rocks);

  // Roadside rusted drums & marker pillars framing curves!
  const drumCount = Math.min(90, Math.floor(spline.totalLength / 48));
  const drumGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.18, 8);
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x7a4224, roughness: 0.78, metalness: 0.55 });
  applyRoadAtmosphereShader(drumMat, sharedAtmo, 'prop');
  ownedGeometries.push(drumGeo);
  ownedMaterials.push(drumMat);
  const drums = new THREE.InstancedMesh(drumGeo, drumMat, drumCount);
  drums.name = 'ScatterDrums';
  for (let i = 0; i < drumCount; i++) {
    const s = ((i + rng() * 0.6) / drumCount) * spline.totalLength;
    const smp = spline.sampleAtS(s);
    const side = rng() > 0.5 ? 1 : -1;
    const d = smp.widthM * 0.5 + spline.shoulderWidthM + 1.8 + rng() * 3.8;
    dummy.position.set(
      smp.pos.x + smp.right.x * side * d,
      smp.pos.y + smp.right.y * d + 0.55,
      smp.pos.z + smp.right.z * side * d,
    );
    dummy.rotation.set((rng() - 0.5) * 0.25, rng() * Math.PI * 2, (rng() - 0.5) * 0.25);
    dummy.scale.setScalar(1.0 + rng() * 0.15);
    dummy.updateMatrix();
    drums.setMatrixAt(i, dummy.matrix);
  }
  drums.instanceMatrix.needsUpdate = true;
  group.add(drums);
}

// ---------------------------------------------------------------------------
// Non-blocking CC0 GLB Prop Enrichment (uses verified manifest models!)
// ---------------------------------------------------------------------------

function loadOptionalGlbProps(
  spline: TrackSpline,
  route: RouteDefinition,
  group: THREE.Group,
  seed: number,
  isDisposed: () => boolean,
  ownedResources: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[]; textures: THREE.Texture[] },
): void {
  if (typeof fetch === 'undefined') return;
  const loader = new GLTFLoader();
  const rng = mulberry32(seed + 4096);

  // Pick biome-appropriate CC0 GLB props (respecting poly caps from MODELS_CATALOG)
  const propList: { path: string; count: number; scale: number; minOff: number; maxOff: number }[] =
    route.region === 'India'
      ? [
          { path: 'nature/palm_tree_01.glb', count: 24, scale: 1.8, minOff: 5, maxOff: 42 },
          { path: 'nature/palm_tree_02.glb', count: 20, scale: 1.6, minOff: 6, maxOff: 46 },
          { path: 'props/barrel_brazier.glb', count: 8, scale: 1.35, minOff: 1.5, maxOff: 4 },
          { path: 'props/brass_diya.glb', count: 2, scale: 2.2, minOff: 2.0, maxOff: 3.5 }, // Hero-only max 2-4!
          { path: 'structures/fuel_shack_h.glb', count: 4, scale: 2.8, minOff: 12, maxOff: 28 },
        ]
      : route.region === 'Europe'
        ? [
            { path: 'nature/alpine_rock_snow.glb', count: 22, scale: 3.2, minOff: 6, maxOff: 48 },
            { path: 'props/streetlight_bent.glb', count: 16, scale: 2.2, minOff: 1.8, maxOff: 3.5 },
            { path: 'structures/chimney_large.glb', count: 5, scale: 3.5, minOff: 24, maxOff: 60 },
            { path: 'structures/factory_ruin_a.glb', count: 4, scale: 2.6, minOff: 20, maxOff: 52 },
            { path: 'vehicles/wreck_coupe.glb', count: 6, scale: 1.0, minOff: 4, maxOff: 12 },
          ]
        : [
            { path: 'nature/cactus_tall.glb', count: route.biome === 'detroit_foundry' ? 0 : 22, scale: 2.2, minOff: 5, maxOff: 42 },
            { path: 'nature/dead_tree_01.glb', count: 14, scale: 1.8, minOff: 6, maxOff: 44 },
            { path: 'props/old_tyre.glb', count: 12, scale: 1.3, minOff: 1.5, maxOff: 4.5 },
            { path: 'vehicles/wreck_hauler.glb', count: 4, scale: 1.15, minOff: 6, maxOff: 16 },
            { path: 'structures/oil_silo_tank.glb', count: route.biome === 'detroit_foundry' || route.biome === 'texas_gulf' ? 6 : 2, scale: 2.8, minOff: 20, maxOff: 52 },
            { path: 'vehicles/covered_car_wreck.glb', count: 2, scale: 1.0, minOff: 5, maxOff: 14 }, // Hero-only max 2-4!
          ];

  for (const item of propList) {
    if (item.count <= 0) continue;
    const url = `${ASSET_BASE_URL}/models/${item.path}`;
    loader.load(
      url,
      (gltf) => {
        if (isDisposed()) return;
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const yMin = box.min.y;
        model.position.y -= yMin;

        // Track GLB resources for clean dispose (scatter props stay castShadow=false for speed!)
        model.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            node.castShadow = false;
            node.receiveShadow = true;
            if (node.geometry) ownedResources.geometries.push(node.geometry);
            const mats = Array.isArray(node.material) ? node.material : [node.material];
            for (const m of mats) {
              ownedResources.materials.push(m);
              if ('map' in m && m.map instanceof THREE.Texture) ownedResources.textures.push(m.map);
            }
          }
        });

        for (let i = 0; i < item.count; i++) {
          const clone = model.clone(true);
          const s = ((i + rng() * 0.7) / item.count) * spline.totalLength;
          const smp = spline.sampleAtS(s);
          const side = rng() > 0.5 ? 1 : -1;
          const dist = smp.widthM * 0.5 + spline.shoulderWidthM + item.minOff + rng() * (item.maxOff - item.minOff);
          clone.position.set(
            smp.pos.x + smp.right.x * side * dist,
            smp.pos.y - yMin * item.scale * 0.1 - 0.15,
            smp.pos.z + smp.right.z * side * dist,
          );
          clone.rotation.y = rng() * Math.PI * 2;
          clone.scale.setScalar(item.scale * (0.85 + rng() * 0.35));
          group.add(clone);
        }
      },
      undefined,
      () => {
        // Silently ignore offline / missing GLBs (procedural fallbacks already built!)
      },
    );
  }
}

// ---------------------------------------------------------------------------
// Main WorldBuilder Factory
// ---------------------------------------------------------------------------

export function buildWorld(
  scene: THREE.Scene,
  routeOrId: RouteDefinition | string,
  variant: RouteVariant = 'standard',
  graphicsPreset: GraphicsPreset = 'high',
): BuiltWorldHandle {
  const route = typeof routeOrId === 'string' ? getRouteDefinition(routeOrId) : routeOrId;
  const spline = buildRouteSpline(route, variant);
  const lighting = getLightingForVariant(route, variant);
  const variantIdx = variant === 'standard' ? 0 : variant === 'reverse' ? 1 : 2;
  const seed = routeSeed(route.id, variantIdx);

  const root = new THREE.Group();
  root.name = `World_${route.id}_${variant}`;
  scene.add(root);

  let disposed = false;
  const isDisposed = () => disposed;
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const flames: AnimatedFlame[] = [];
  const spinners: THREE.Object3D[] = [];
  const pickups: AnimatedPickup[] = [];
  const scrollingTextures: THREE.Texture[] = [];
  let hdriCleanup: (() => void) | null = null;

  const texLoader = new THREE.TextureLoader();

  // Sky, Lighting, Fog & Weather
  const skyWeather = createSkyWeather(scene, lighting, variant, graphicsPreset, seed);
  const initialAniso = anisotropyCapForPreset(graphicsPreset);
  const isStormWet =
    variant === 'storm' &&
    (route.region === 'Europe' || route.region === 'India' || route.biome === 'texas_gulf');
  const sharedAtmo = createAtmosphereUniforms(
    new THREE.Vector3(lighting.sunDir[0], lighting.sunDir[1], lighting.sunDir[2]),
    0xfff2b8,
    variant === 'storm' ? 0xb88664 : 0xeab06e,
    variant === 'storm' ? 0.0018 : 0.0012,
    spline.getBounds().minY,
    isStormWet ? 0.85 : 0.0,
  );

  // Shared Landmark & Gantry stylized terracotta/rust/steel materials
  const isDesert =
    route.region === 'USA' || route.region === 'India';
  const rustMat = new THREE.MeshStandardMaterial({ color: 0xa84726, roughness: 0.85, metalness: 0.12 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x353540, roughness: 0.72, metalness: 0.18 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8f94a1, roughness: 0.92, metalness: 0.0 });
  const sandstoneMat = new THREE.MeshStandardMaterial({
    color: route.region === 'India' ? 0xd96e3b : isDesert ? 0xc95d32 : 0x7c8fa3,
    roughness: 0.96,
    metalness: 0.0,
  });
  applyRoadAtmosphereShader(rustMat, sharedAtmo, 'prop');
  applyRoadAtmosphereShader(darkSteelMat, sharedAtmo, 'prop');
  applyRoadAtmosphereShader(concreteMat, sharedAtmo, 'prop');
  applyRoadAtmosphereShader(sandstoneMat, sharedAtmo, 'prop');
  ownedMaterials.push(rustMat, darkSteelMat, concreteMat, sandstoneMat);

  const attachSharedPbr = (mat: THREE.MeshStandardMaterial, setId: string) => {
    loadPbrSetAsync(
      texLoader,
      setId,
      1,
      1,
      (set) => {
        set.map.anisotropy = initialAniso;
        mat.map = set.map;
        if (set.normalMap) {
          set.normalMap.anisotropy = initialAniso;
          mat.normalMap = set.normalMap;
        }
        if (set.roughnessMap) {
          set.roughnessMap.anisotropy = initialAniso;
          mat.roughnessMap = set.roughnessMap;
          mat.roughness = 1.0;
        }
        mat.needsUpdate = true;
      },
      ownedTextures,
      isDisposed,
    );
  };
  attachSharedPbr(rustMat, 'rust_coarse');
  attachSharedPbr(darkSteelMat, 'metal_plate_dark');
  attachSharedPbr(concreteMat, 'concrete_worn');
  attachSharedPbr(sandstoneMat, route.region === 'India' ? 'sandstone_ruins' : 'canyon_rock');

  // 1. Road Ribbon + Broken Markings + Shoulders + Broken Guardrails & Flare Barrels
  buildRoadRibbonBySurface(
    spline,
    route,
    root,
    texLoader,
    sharedAtmo,
    initialAniso,
    ownedTextures,
    ownedMaterials,
    ownedGeometries,
    isDisposed,
  );
  buildShoulderVergeAndRails(spline, route, root, texLoader, sharedAtmo, initialAniso, seed, flames, ownedTextures, ownedMaterials, ownedGeometries, isDisposed);

  // 2. Water Basins (Planar Mirror Reflections #7 + Dual-Layer Caustics #8!)
  const waterSystem = createWaterSystem(
    route,
    spline,
    root,
    sharedAtmo,
    lighting.skyHorizon,
    lighting.skyTop,
    seed,
  );

  // 3. Seamless Displaced Terrain Heightfield (carved around road & water pools + Procedural Noise #1!)
  const poly = buildFastPoly(spline);
  buildTerrain(
    spline,
    route,
    poly,
    waterSystem?.pools ?? [],
    sharedAtmo,
    initialAniso,
    root,
    texLoader,
    ownedTextures,
    ownedMaterials,
    ownedGeometries,
    isDisposed,
    seed,
  );

  // 4. Start/Finish Gantry + Sun-Backlit SSS Pennant Flags (#6) + Landmarks + Interactive Props
  buildStartFinishGantry(spline, root, rustMat, darkSteelMat, flames, ownedTextures, ownedMaterials, ownedGeometries);

  const pennantGeo = new THREE.PlaneGeometry(5.6, 1.5, 10, 2);
  pennantGeo.translate(2.8, 0, 0);
  ownedGeometries.push(pennantGeo);
  const pennantColor =
    route.region === 'India' ? 0xf26b21 : route.region === 'Europe' ? 0x3b82c4 : 0xd94e1f;
  const pennantMat = createPennantMaterial(pennantColor, sharedAtmo);
  ownedMaterials.push(pennantMat);
  const startSmp = spline.sampleAtS(0);
  const startSpan = startSmp.widthM + spline.shoulderWidthM * 2 + 1.8;
  for (const side of [-1, 1] as const) {
    const flag = new THREE.Mesh(pennantGeo, pennantMat);
    flag.name = `GantryPennant_${side > 0 ? 'R' : 'L'}`;
    flag.position.set(
      startSmp.pos.x + startSmp.right.x * side * (startSpan * 0.5),
      startSmp.pos.y + 10.6,
      startSmp.pos.z + startSmp.right.z * side * (startSpan * 0.5),
    );
    flag.rotation.y = Math.atan2(-startSmp.tangent.x, -startSmp.tangent.z) + (side > 0 ? 0.25 : -0.25);
    root.add(flag);
  }

  const landmarks = getLandmarksForVariant(route, variant, spline.totalLength);
  for (const lm of landmarks) {
    root.add(
      buildLandmarkMesh(
        lm,
        spline,
        route,
        rustMat,
        darkSteelMat,
        concreteMat,
        sandstoneMat,
        flames,
        spinners,
        ownedTextures,
        ownedMaterials,
        ownedGeometries,
      ),
    );
  }

  buildInteractiveElements(
    spline,
    root,
    darkSteelMat,
    rustMat,
    pickups,
    flames,
    scrollingTextures,
    ownedTextures,
    ownedMaterials,
    ownedGeometries,
  );

  // 4. Instanced Wasteland Scatter + Async CC0 GLB Props
  buildInstancedScatter(spline, route, root, seed, sharedAtmo, ownedMaterials, ownedGeometries);
  loadOptionalGlbProps(spline, route, root, seed, isDisposed, {
    geometries: ownedGeometries,
    materials: ownedMaterials,
    textures: ownedTextures,
  });

  const pickupMap = new Map<string, AnimatedPickup>();
  for (const p of pickups) pickupMap.set(p.id, p);

  // 5. Persistent Detached Road Debris Pool (48 slots — stays on road for next lap! #3)
  const MAX_DEBRIS = 48;
  const debrisGroup = new THREE.Group();
  debrisGroup.name = 'PersistentRoadDebris';
  root.add(debrisGroup);
  const debDoorGeo = new THREE.BoxGeometry(1.15, 0.72, 0.14);
  const debBumperGeo = new THREE.BoxGeometry(1.85, 0.32, 0.36);
  const debWheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 10);
  debWheelGeo.rotateZ(Math.PI * 0.5);
  const debPlateGeo = new THREE.BoxGeometry(1.65, 0.92, 0.22);
  ownedGeometries.push(debDoorGeo, debBumperGeo, debWheelGeo, debPlateGeo);

  interface DebrisSlot {
    mesh: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
    active: boolean;
    settled: boolean;
    vx: number;
    vy: number;
    vz: number;
    avx: number;
    avy: number;
    avz: number;
    radius: number;
    hintS: number;
  }
  const debrisSlots: DebrisSlot[] = [];
  for (let i = 0; i < MAX_DEBRIS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x5c3420,
      roughness: 0.88,
      metalness: 0.38,
    });
    ownedMaterials.push(mat);
    const mesh = new THREE.Mesh(debPlateGeo, mat);
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    debrisGroup.add(mesh);
    debrisSlots.push({
      mesh,
      mat,
      active: false,
      settled: false,
      vx: 0,
      vy: 0,
      vz: 0,
      avx: 0,
      avy: 0,
      avz: 0,
      radius: 0.35,
      hintS: 0,
    });
  }
  let debrisCursor = 0;
  const debrisRng = mulberry32(seed + 9091);

  const spawnDebris = (ev: DebrisSpawnInput): void => {
    const slot = debrisSlots[debrisCursor];
    debrisCursor = (debrisCursor + 1) % MAX_DEBRIS;
    slot.mesh.geometry =
      ev.kind === 'door'
        ? debDoorGeo
        : ev.kind === 'bumper'
          ? debBumperGeo
          : ev.kind === 'wheel'
            ? debWheelGeo
            : debPlateGeo;
    slot.mat.color.setHex(ev.colorHex ?? (ev.kind === 'wheel' ? 0x1a1715 : 0x6e3a20));
    const sc = ev.scale ?? 1.0;
    slot.mesh.scale.setScalar(sc);
    slot.mesh.position.set(ev.pos.x, ev.pos.y, ev.pos.z);
    slot.mesh.rotation.set(debrisRng() * Math.PI, debrisRng() * Math.PI, debrisRng() * Math.PI);
    slot.mesh.visible = true;
    slot.active = true;
    slot.settled = false;
    slot.vx = ev.vel.x;
    slot.vy = Math.max(ev.vel.y, 4.2);
    slot.vz = ev.vel.z;
    slot.avx = (debrisRng() - 0.5) * 9.5;
    slot.avy = (debrisRng() - 0.5) * 9.5;
    slot.avz = (debrisRng() - 0.5) * 9.5;
    slot.radius = (ev.kind === 'wheel' ? 0.42 : 0.24) * sc;
    slot.hintS = spline.projectPointToTrack(ev.pos).s;
  };

  const updateDebris = (dt: number): void => {
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const slot = debrisSlots[i];
      if (!slot.active || slot.settled) continue;
      slot.vy -= 9.81 * dt;
      slot.vx *= 1 - 0.35 * dt;
      slot.vz *= 1 - 0.35 * dt;
      slot.mesh.position.x += slot.vx * dt;
      slot.mesh.position.y += slot.vy * dt;
      slot.mesh.position.z += slot.vz * dt;
      slot.mesh.rotation.x += slot.avx * dt;
      slot.mesh.rotation.y += slot.avy * dt;
      slot.mesh.rotation.z += slot.avz * dt;

      const surf = spline.getTrackSurfaceAt(slot.mesh.position, slot.hintS);
      slot.hintS = surf.sample.s;
      const floorY = surf.height + slot.radius;
      if (slot.mesh.position.y <= floorY) {
        slot.mesh.position.y = floorY;
        if (Math.abs(slot.vy) > 1.8) {
          slot.vy = Math.abs(slot.vy) * 0.34;
          slot.vx *= 0.62;
          slot.vz *= 0.62;
          slot.avx *= 0.55;
          slot.avy *= 0.55;
          slot.avz *= 0.55;
        } else {
          slot.vy = 0;
          slot.vx = 0;
          slot.vz = 0;
          slot.settled = true; // rests crooked on the asphalt for next lap!
        }
      }
    }
  };

  const clearDebris = (): void => {
    for (let i = 0; i < MAX_DEBRIS; i++) {
      debrisSlots[i].active = false;
      debrisSlots[i].settled = false;
      debrisSlots[i].mesh.visible = false;
    }
    debrisCursor = 0;
  };

  const baseFogColor = new THREE.Color(lighting.fogColor);
  const baseSunColor = new THREE.Color(lighting.sunColor);
  const stormFogColor = new THREE.Color(0x592b11);
  const stormSunColor = new THREE.Color(0xd96828);

  const setSandstormProgress = (progress01: number): void => {
    const p = clamp(progress01, 0, 1);
    skyWeather.setSandstormProgress(p);
    sharedAtmo.uFogColor.value.copy(baseFogColor).lerp(stormFogColor, p);
    sharedAtmo.uSunColor.value.copy(baseSunColor).lerp(stormSunColor, p * 0.85);
    const stormDens = Math.max(lighting.fogDensity * 5.8, 0.025);
    sharedAtmo.uFogDensity.value = lighting.fogDensity + (stormDens - lighting.fogDensity) * p * p;
  };

  let elapsed = 0;

  const update = (dt: number, cameraPos: THREE.Vector3, shadowTargetPos?: THREE.Vector3): void => {
    if (disposed) return;
    elapsed += dt;
    sharedAtmo.uTime.value = elapsed;
    waterSystem?.update(elapsed);
    skyWeather.update(dt, cameraPos, shadowTargetPos);
    updateDebris(dt);

    // Animate scrolling boost/ramp chevron strips
    for (let i = 0; i < scrollingTextures.length; i++) {
      scrollingTextures[i].offset.y = (elapsed * -1.8) % 1;
    }
    // Animate flickering flames
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i];
      const flicker = 0.85 + Math.sin(elapsed * 13 + f.phase) * 0.22 + Math.cos(elapsed * 21 + f.phase * 1.7) * 0.14;
      f.mesh.scale.set(0.92 + flicker * 0.12, f.baseScaleY * flicker, 0.92 + flicker * 0.12);
    }
    // Animate spinning wind turbines
    for (let i = 0; i < spinners.length; i++) {
      spinners[i].rotation.z -= dt * 0.65;
    }
    // Animate floating scrap/repair pickups
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (!p.group.visible) continue;
      p.group.rotation.y += dt * 1.9;
      p.group.position.y = p.baseY + Math.sin(elapsed * 3.0 + p.phase) * 0.24;
    }
  };

  const setPickupVisible = (pickupId: string, visible: boolean): void => {
    const entry = pickupMap.get(pickupId);
    if (entry) entry.group.visible = visible;
  };

  const enableOptionalHdri = (renderer: THREE.WebGLRenderer): void => {
    void loadOptionalHdriEnvironment(renderer, route.hdriId).then((res) => {
      if (!res) return;
      if (disposed) {
        res.dispose();
        return;
      }
      hdriCleanup?.();
      scene.environment = res.envRT.texture;
      hdriCleanup = () => {
        if (scene.environment === res.envRT.texture) scene.environment = null;
        res.dispose();
      };
    });
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    hdriCleanup?.();
    hdriCleanup = null;
    waterSystem?.dispose();
    skyWeather.dispose();
    scene.remove(root);
    const seenGeo = new Set<THREE.BufferGeometry>();
    for (const g of ownedGeometries) {
      if (!seenGeo.has(g)) {
        seenGeo.add(g);
        g.dispose();
      }
    }
    const seenMat = new Set<THREE.Material>();
    for (const m of ownedMaterials) {
      if (!seenMat.has(m)) {
        seenMat.add(m);
        m.dispose();
      }
    }
    const seenTex = new Set<THREE.Texture>();
    for (const t of ownedTextures) {
      if (!seenTex.has(t)) {
        seenTex.add(t);
        t.dispose();
      }
    }
  };

  const setGraphicsPreset = (p: GraphicsPreset): void => {
    skyWeather.setGraphicsPreset(p);
    const maxAniso = anisotropyCapForPreset(p);
    for (let i = 0; i < ownedTextures.length; i++) {
      ownedTextures[i].anisotropy = maxAniso;
    }
  };

  const syncAtmosphere = (
    sunDir: THREE.Vector3,
    fogColor: number | THREE.Color,
    fogDensity: number,
    sunColor: number | THREE.Color,
  ): void => {
    sharedAtmo.uSunDir.value.copy(sunDir).normalize();
    sharedAtmo.uFogColor.value.set(fogColor);
    sharedAtmo.uFogDensity.value = fogDensity;
    sharedAtmo.uSunColor.value.set(sunColor);
    skyWeather.syncAtmosphere(sunDir, fogColor, fogDensity, sunColor);
  };

  return {
    route,
    variant,
    spline,
    root,
    skyWeather,
    waterSystem,
    setGraphicsPreset,
    setPickupVisible,
    setSandstormProgress,
    spawnDebris,
    updateDebris,
    clearDebris,
    syncAtmosphere,
    update,
    enableOptionalHdri,
    dispose,
  };
}
