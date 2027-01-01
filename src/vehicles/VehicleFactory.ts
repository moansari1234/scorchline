/**
 * SCORCHLINE — 3D Articulated War Rig Factory & Garage Turntable Stage
 *
 * Crafts all 8 distinct, Mad-Max-inspired post-apocalyptic War Rigs with:
 *   - Strict RH Y-Up, -Z forward, +X right convention (docs/MATH_BIBLE.md §1)
 *   - Exact physical proportions matching VehiclePhysicsSpec / docs/MODELS_CATALOG.md
 *   - Baked Canvas PBR texture suite (rust/paint/rivets/chrome/tread/diamond-plate/
 *     corrugated iron/cracked glass/hazard stripes/Kala-Bhairav filigree/rally livery)
 *   - Optional async upgrades from verified CC0 Poly Haven 1K PBR JPGs & CC0 GLBs
 *     in public/assets/{textures,models}/ with graceful instant procedural fallback
 *   - 6×6 twin tandem rear axles on war_hauler & wasteland_behemoth (visual extras
 *     mirroring rear raycast wheels cleanly)
 *   - Articulated steering pivots, spinning wheels, static brake rotors + calipers,
 *     animated supercharger pulleys/butterfly flaps, diesel rain-flaps, fluttering
 *     pennants, rotating beacons, twin/quad nitro afterburner flame cones,
 *     undercarriage AO shadow, progressive damage states, and respawn shield blink
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ASSET_BASE_URL, COLORBLIND_PALETTES, DEFAULT_PAINT_CHOICES } from '../core/constants';
import { clamp, clamp01, damp, lerp } from '../core/math';
import type {
  ColorblindMode,
  ConvoyPartId,
  SurfaceId,
  UpgradeLevels,
  VehicleId,
  VehiclePhysicsSpec,
} from '../core/types';
import {
  createSSSClothMaterial,
  enhanceWithFresnelRim,
  type SSSClothMaterialHandle,
  updateSharedTime,
} from '../render/MaterialEnhancer';

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export interface LiverySwatch {
  readonly id: string;
  readonly name: string;
  readonly hex: string;
}

/** Exact 6 wasteland livery swatches from docs/MODELS_CATALOG.md §2.3. */
export const WASTELAND_LIVERY_SWATCHES: readonly LiverySwatch[] = [
  { id: 'rust_black', name: 'Rust Black', hex: '#1d1a18' },
  { id: 'sunbleach_ochre', name: 'Sunbleach Ochre', hex: '#b57a3c' },
  { id: 'oxide_crimson', name: 'Oxide Crimson', hex: '#7d291f' },
  { id: 'salt_bone', name: 'Salt Bone', hex: '#c8bfb0' },
  { id: 'autobahn_slate', name: 'Autobahn Slate', hex: '#3a444f' },
  { id: 'monsoon_copper', name: 'Monsoon Copper', hex: '#9e4c2a' },
] as const;

export interface VehicleDimensions {
  readonly lengthM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly wheelbaseM: number;
  readonly trackWidthM: number;
  readonly wheelRadiusM: number;
  readonly wheelWidthM: number;
  readonly cgHeightM: number;
  readonly restSuspensionM: number;
}

export interface WheelRig {
  readonly label: string;
  /** Matches index 0=FL, 1=FR, 2=RL, 3=RR in VehicleRuntimeState arrays. */
  readonly physicsIndex: 0 | 1 | 2 | 3;
  readonly isFront: boolean;
  readonly isLeft: boolean;
  readonly isVisualExtra: boolean;
  readonly radius: number;
  readonly restLocalPos: THREE.Vector3;
  readonly steerPivot: THREE.Group;
  readonly spinGroup: THREE.Group;
  readonly brakeGlowMat: THREE.MeshStandardMaterial;
}

export interface VehicleVisualUpdateParams {
  /** Front steering angle in radians (+ left, - right per RH +Y yaw). */
  steerAngle: number;
  /** 4 physics wheel spin angles in radians [FL, FR, RL, RR]. */
  wheelSpinRad: readonly [number, number, number, number];
  /** 4 physics wheel suspension compressions in meters [FL, FR, RL, RR]. */
  wheelCompression: readonly [number, number, number, number];
  /** Chassis rest-relative pitch/roll from weight transfer (radians). */
  bodyPitchRad?: number;
  bodyRollRad?: number;
  bodyHeaveM?: number;
  /** Engine telemetry for animations. */
  rpm?: number;
  redlineRpm?: number;
  throttle?: number;
  brake?: number;
  speedMs?: number;
  nitroActive?: boolean;
  nitroHeat?: number;
  /** 0..1 normalized HP ratio (triggers damage visuals). */
  hpRatio?: number;
  /** Respawn invulnerability shimmer. */
  shieldActive?: boolean;
  /** Optional wheel surface for tire dust tint cue. */
  surface?: SurfaceId;
  /** Total elapsed clock seconds for flickering/pulsing/pennants. */
  elapsedSec?: number;
}

export interface VehicleMeshHandle {
  readonly specId: VehicleId;
  readonly dims: VehicleDimensions;
  readonly root: THREE.Group;
  readonly chassis: THREE.Group;
  readonly wheels: WheelRig[];
  readonly blowerPulleys: THREE.Object3D[];
  readonly intakeFlaps: THREE.Object3D[];
  readonly exhaustFlaps: THREE.Object3D[];
  readonly beaconMeshes: THREE.Mesh[];
  readonly pennants: THREE.Object3D[];
  readonly nitroFlames: THREE.Group[];
  readonly nitroMaterials: THREE.MeshBasicMaterial[];
  readonly headlightMaterials: THREE.MeshStandardMaterial[];
  readonly taillightMaterials: THREE.MeshStandardMaterial[];
  readonly brakeLightMaterials: THREE.MeshStandardMaterial[];
  readonly undercarriageShadow: THREE.Mesh;
  /** Local-space anchors for VfxManager (exhaust pipes, 4 physics wheels, bumper, engine). */
  readonly exhaustAnchors: THREE.Vector3[];
  readonly wheelAnchors: THREE.Vector3[];
  readonly frontBumperAnchor: THREE.Vector3;
  readonly engineAnchor: THREE.Vector3;
  /** Optional turret/harpoon group (wasteland_behemoth). */
  readonly turretGroup: THREE.Object3D | null;
  /** Optional bumper group bent slightly when damaged. */
  readonly bumperGroup: THREE.Object3D | null;
  setPaint(hexOrLiveryId: string): void;
  setColorblindAccent(mode: ColorblindMode): void;
  setDamageLevel(hpRatio: number): void;
  setShieldActive(active: boolean, timeSec: number): void;
  setHeadlightsIntensity(intensity: number): void;
  /** Toggle physical wasteland bolt-on upgrade meshes on the rig. */
  setUpgradeVisuals(upgrades: Partial<UpgradeLevels>): void;
  /** Show/hide the 4 destructible armor chunks used in Hunt the Convoy mode. */
  setConvoyMode(active: boolean): void;
  /** Detach or restore one of the 4 Convoy boss armor chunks. */
  setConvoyPartDetached(partId: ConvoyPartId, detached: boolean): void;
  /** World-space anchor position for a Convoy destructible armor chunk. */
  getConvoyPartWorldAnchor(partId: ConvoyPartId, out?: THREE.Vector3): THREE.Vector3;
  /** World-space position right above the hood/blower engine bay for cough smoke & fire. */
  getHoodSmokeAnchor(out?: THREE.Vector3): THREE.Vector3;
  updateVisuals(dt: number, params: VehicleVisualUpdateParams): void;
  dispose(): void;
}

export interface GarageStageHandle {
  readonly group: THREE.Group;
  readonly turntable: THREE.Group;
  /** Fire electric blue-white welding arc flash + shower of bouncing orange welding sparks! */
  triggerWeldSparks(intensity?: number): void;
  update(dt: number, elapsedSec: number): void;
  setAccentColor(hex: string): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Default Spec Dimensions (exact match to docs/MODELS_CATALOG.md §2.2)
// ---------------------------------------------------------------------------

const DEFAULT_DIMS: Readonly<Record<VehicleId, VehicleDimensions>> = {
  interceptor_v8: {
    lengthM: 4.68,
    widthM: 1.96,
    heightM: 1.36,
    wheelbaseM: 2.74,
    trackWidthM: 1.62,
    wheelRadiusM: 0.36,
    wheelWidthM: 0.28,
    cgHeightM: 0.52,
    restSuspensionM: 0.34,
  },
  dune_ripper: {
    lengthM: 4.1,
    widthM: 2.12,
    heightM: 1.54,
    wheelbaseM: 2.65,
    trackWidthM: 1.78,
    wheelRadiusM: 0.42,
    wheelWidthM: 0.3,
    cgHeightM: 0.58,
    restSuspensionM: 0.44,
  },
  twin_axle_muscle: {
    lengthM: 4.92,
    widthM: 2.08,
    heightM: 1.44,
    wheelbaseM: 2.86,
    trackWidthM: 1.72,
    wheelRadiusM: 0.39,
    wheelWidthM: 0.33,
    cgHeightM: 0.52,
    restSuspensionM: 0.34,
  },
  euro_rally_scrapper: {
    lengthM: 4.22,
    widthM: 1.94,
    heightM: 1.46,
    wheelbaseM: 2.58,
    trackWidthM: 1.66,
    wheelRadiusM: 0.37,
    wheelWidthM: 0.26,
    cgHeightM: 0.58,
    restSuspensionM: 0.44,
  },
  war_hauler: {
    lengthM: 6.15,
    widthM: 2.48,
    heightM: 2.68,
    wheelbaseM: 3.65,
    trackWidthM: 2.08,
    wheelRadiusM: 0.52,
    wheelWidthM: 0.36,
    cgHeightM: 0.96,
    restSuspensionM: 0.42,
  },
  autobahn_interceptor: {
    lengthM: 4.76,
    widthM: 2.02,
    heightM: 1.28,
    wheelbaseM: 2.78,
    trackWidthM: 1.68,
    wheelRadiusM: 0.35,
    wheelWidthM: 0.3,
    cgHeightM: 0.52,
    restSuspensionM: 0.34,
  },
  kala_bhairav: {
    lengthM: 4.88,
    widthM: 2.14,
    heightM: 1.62,
    wheelbaseM: 2.84,
    trackWidthM: 1.76,
    wheelRadiusM: 0.41,
    wheelWidthM: 0.34,
    cgHeightM: 0.52,
    restSuspensionM: 0.38,
  },
  wasteland_behemoth: {
    lengthM: 6.85,
    widthM: 2.66,
    heightM: 3.05,
    wheelbaseM: 4.1,
    trackWidthM: 2.22,
    wheelRadiusM: 0.56,
    wheelWidthM: 0.4,
    cgHeightM: 0.96,
    restSuspensionM: 0.42,
  },
};

function resolveDims(specId: VehicleId, spec?: Partial<VehiclePhysicsSpec>): VehicleDimensions {
  const base = DEFAULT_DIMS[specId];
  return {
    lengthM: spec?.lengthM ?? base.lengthM,
    widthM: spec?.widthM ?? base.widthM,
    heightM: spec?.heightM ?? base.heightM,
    wheelbaseM: spec?.wheelbaseM ?? base.wheelbaseM,
    trackWidthM: spec?.trackWidthM ?? base.trackWidthM,
    wheelRadiusM: spec?.wheelRadiusM ?? base.wheelRadiusM,
    wheelWidthM: base.wheelWidthM,
    cgHeightM: spec?.cgHeightM ?? base.cgHeightM,
    restSuspensionM: spec?.restSuspensionM ?? base.restSuspensionM,
  };
}

function resolvePaintHex(paintOrId: string | undefined, specId: VehicleId): string {
  if (!paintOrId) return DEFAULT_PAINT_CHOICES[specId];
  const swatch = WASTELAND_LIVERY_SWATCHES.find((s) => s.id === paintOrId);
  if (swatch) return swatch.hex;
  if (/^#[0-9a-fA-F]{6}$/.test(paintOrId)) return paintOrId;
  return DEFAULT_PAINT_CHOICES[specId];
}

// ---------------------------------------------------------------------------
// Deterministic mini-RNG for baked Canvas textures
// ---------------------------------------------------------------------------

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Cached Procedural PBR Canvas Textures (zero-network, instant frame-0!)
// ---------------------------------------------------------------------------

interface VehicleTextureCache {
  paintMap: THREE.CanvasTexture;
  paintBump: THREE.CanvasTexture;
  paintRough: THREE.CanvasTexture;
  rustMap: THREE.CanvasTexture;
  rustBump: THREE.CanvasTexture;
  steelMap: THREE.CanvasTexture;
  steelBump: THREE.CanvasTexture;
  corrugatedMap: THREE.CanvasTexture;
  corrugatedBump: THREE.CanvasTexture;
  diamondBump: THREE.CanvasTexture;
  tireMap: THREE.CanvasTexture;
  tireBump: THREE.CanvasTexture;
  glassMap: THREE.CanvasTexture;
  hazardMap: THREE.CanvasTexture;
  kalaFiligreeMap: THREE.CanvasTexture;
  rallyStripeMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  glowHaloMap: THREE.CanvasTexture;
  fireTongueMap: THREE.CanvasTexture;
  grimeMap: THREE.CanvasTexture;
  grimeRoughMap: THREE.CanvasTexture;
  chainLinkMap: THREE.CanvasTexture;
  concretePitMap: THREE.CanvasTexture;
  concretePitBump: THREE.CanvasTexture;
}

let cachedTextures: VehicleTextureCache | null = null;
let assetUpgradeStarted = false;
const glbCache = new Map<string, THREE.Group>();
const glbInflight = new Map<string, Promise<THREE.Group | null>>();

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  return [c, ctx];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildFallbackWhiteTexture(isColor: boolean): THREE.CanvasTexture {
  const data = new Uint8Array([180, 180, 180, 255]);
  const tex = new THREE.DataTexture(data, 1, 1);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex as unknown as THREE.CanvasTexture;
}

function getVehicleTextures(): VehicleTextureCache {
  if (cachedTextures) return cachedTextures;

  // Guard for headless Node unit tests without DOM canvas
  const testCanvas = makeCanvas(4, 4);
  if (!testCanvas) {
    const c = buildFallbackWhiteTexture(true);
    const d = buildFallbackWhiteTexture(false);
    cachedTextures = {
      paintMap: c,
      paintBump: d,
      paintRough: d,
      rustMap: c,
      rustBump: d,
      steelMap: c,
      steelBump: d,
      corrugatedMap: c,
      corrugatedBump: d,
      diamondBump: d,
      tireMap: c,
      tireBump: d,
      glassMap: c,
      hazardMap: c,
      kalaFiligreeMap: c,
      rallyStripeMap: c,
      contactShadowMap: c,
      glowHaloMap: c,
      fireTongueMap: c,
      grimeMap: c,
      grimeRoughMap: d,
      chainLinkMap: c,
      concretePitMap: c,
      concretePitBump: d,
    };
    return cachedTextures;
  }

  // 1) Weathered riveted armor paint (white base so material.color tints cleanly!)
  const rng = makeRng(0x5c0c11);
  const [pCanvas, pCtx] = makeCanvas(512, 512)!;
  const [pbCanvas, pbCtx] = makeCanvas(512, 512)!;
  const [prCanvas, prCtx] = makeCanvas(512, 512)!;

  pCtx.fillStyle = '#e6e2dc';
  pCtx.fillRect(0, 0, 512, 512);
  pbCtx.fillStyle = '#808080';
  pbCtx.fillRect(0, 0, 512, 512);
  prCtx.fillStyle = '#999999';
  prCtx.fillRect(0, 0, 512, 512);

  // Subtle grime mottling & oxidation patches
  for (let i = 0; i < 650; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 6 + rng() * 32;
    const rust = rng() > 0.55;
    pCtx.fillStyle = rust ? `rgba(115, 62, 34, ${0.06 + rng() * 0.14})` : `rgba(38, 32, 26, ${0.05 + rng() * 0.12})`;
    pCtx.beginPath();
    pCtx.arc(x, y, r, 0, Math.PI * 2);
    pCtx.fill();

    prCtx.fillStyle = rust ? `rgba(225, 225, 225, 0.25)` : `rgba(165, 165, 165, 0.2)`;
    prCtx.beginPath();
    prCtx.arc(x, y, r, 0, Math.PI * 2);
    prCtx.fill();
  }

  // Desert dust splatter gradient along bottom edge
  const dustGrad = pCtx.createLinearGradient(0, 320, 0, 512);
  dustGrad.addColorStop(0, 'rgba(176, 128, 86, 0)');
  dustGrad.addColorStop(1, 'rgba(166, 114, 72, 0.36)');
  pCtx.fillStyle = dustGrad;
  pCtx.fillRect(0, 320, 512, 192);

  // Welded panel seams & raised rivets
  pCtx.strokeStyle = 'rgba(20, 14, 10, 0.55)';
  pCtx.lineWidth = 3;
  pbCtx.strokeStyle = '#303030';
  pbCtx.lineWidth = 4;
  for (const pos of [128, 256, 384]) {
    pCtx.beginPath();
    pCtx.moveTo(pos, 0);
    pCtx.lineTo(pos, 512);
    pCtx.stroke();
    pbCtx.beginPath();
    pbCtx.moveTo(pos, 0);
    pbCtx.lineTo(pos, 512);
    pbCtx.stroke();

    // Rivets flanking seams
    for (let y = 16; y < 512; y += 32) {
      for (const ox of [-9, 9]) {
        pCtx.fillStyle = 'rgba(65, 48, 36, 0.72)';
        pCtx.beginPath();
        pCtx.arc(pos + ox, y, 2.8, 0, Math.PI * 2);
        pCtx.fill();

        pbCtx.fillStyle = '#e8e8e8';
        pbCtx.beginPath();
        pbCtx.arc(pos + ox, y, 3.0, 0, Math.PI * 2);
        pbCtx.fill();
      }
    }
  }

  // Bare-metal scrapes & battle scratches
  for (let i = 0; i < 95; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const len = 10 + rng() * 58;
    const ang = (rng() - 0.5) * 0.45;
    pCtx.strokeStyle = rng() > 0.3 ? 'rgba(232, 232, 236, 0.48)' : 'rgba(82, 42, 22, 0.55)';
    pCtx.lineWidth = 0.8 + rng() * 1.4;
    pCtx.beginPath();
    pCtx.moveTo(x, y);
    pCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    pCtx.stroke();

    prCtx.strokeStyle = 'rgba(55, 55, 55, 0.6)';
    prCtx.lineWidth = 1.5;
    prCtx.beginPath();
    prCtx.moveTo(x, y);
    prCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    prCtx.stroke();
  }

  // 2) Heavy oxidized rust steel
  const [rCanvas, rCtx] = makeCanvas(512, 512)!;
  const [rbCanvas, rbCtx] = makeCanvas(512, 512)!;
  rCtx.fillStyle = '#4e2f20';
  rCtx.fillRect(0, 0, 512, 512);
  rbCtx.fillStyle = '#707070';
  rbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 1600; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const rad = 2 + rng() * 20;
    const pick = rng();
    rCtx.fillStyle =
      pick < 0.35
        ? `rgba(138, 66, 28, ${0.15 + rng() * 0.25})`
        : pick < 0.7
          ? `rgba(68, 42, 28, ${0.18 + rng() * 0.28})`
          : `rgba(182, 92, 34, ${0.08 + rng() * 0.16})`;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();

    const g = Math.floor(65 + rng() * 145);
    rbCtx.fillStyle = `rgba(${g},${g},${g},0.22)`;
    rbCtx.beginPath();
    rbCtx.arc(x, y, rad * 0.8, 0, Math.PI * 2);
    rbCtx.fill();
  }

  // 3) Brushed gunmetal steel
  const [sCanvas, sCtx] = makeCanvas(512, 512)!;
  const [sbCanvas, sbCtx] = makeCanvas(512, 512)!;
  sCtx.fillStyle = '#5e6266';
  sCtx.fillRect(0, 0, 512, 512);
  sbCtx.fillStyle = '#808080';
  sbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) {
    const y = rng() * 512;
    const a = 0.04 + rng() * 0.14;
    sCtx.strokeStyle = rng() > 0.5 ? `rgba(215,220,224,${a})` : `rgba(24,26,28,${a})`;
    sCtx.lineWidth = 1 + rng() * 1.5;
    sCtx.beginPath();
    sCtx.moveTo(0, y);
    sCtx.lineTo(512, y + (rng() - 0.5) * 4);
    sCtx.stroke();
    sbCtx.strokeStyle = rng() > 0.5 ? 'rgba(185,185,185,0.22)' : 'rgba(65,65,65,0.22)';
    sbCtx.beginPath();
    sbCtx.moveTo(0, y);
    sbCtx.lineTo(512, y);
    sbCtx.stroke();
  }

  // 4) Corrugated scrap iron
  const [cCanvas, cCtx] = makeCanvas(256, 256)!;
  const [cbCanvas, cbCtx] = makeCanvas(256, 256)!;
  for (let x = 0; x < 256; x++) {
    const wave = Math.sin((x / 256) * Math.PI * 16) * 0.5 + 0.5;
    const v = Math.floor(65 + wave * 95);
    cCtx.fillStyle = `rgb(${Math.floor(v * 0.92)}, ${Math.floor(v * 0.72)}, ${Math.floor(v * 0.58)})`;
    cCtx.fillRect(x, 0, 1, 256);
    cbCtx.fillStyle = `rgb(${Math.floor(wave * 240)}, ${Math.floor(wave * 240)}, ${Math.floor(wave * 240)})`;
    cbCtx.fillRect(x, 0, 1, 256);
  }
  for (let i = 0; i < 200; i++) {
    cCtx.fillStyle = `rgba(128, 58, 22, ${0.1 + rng() * 0.2})`;
    cCtx.fillRect(rng() * 256, rng() * 256, 6 + rng() * 18, 12 + rng() * 44);
  }

  // 5) Diamond tread plate bump
  const [dCanvas, dCtx] = makeCanvas(256, 256)!;
  dCtx.fillStyle = '#505050';
  dCtx.fillRect(0, 0, 256, 256);
  dCtx.fillStyle = '#e8e8e8';
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      dCtx.save();
      dCtx.translate(gx * 32 + 16, gy * 32 + 16);
      dCtx.rotate(((gx + gy) % 2 === 0 ? 1 : -1) * (Math.PI / 4));
      dCtx.fillRect(-10, -3.5, 20, 7);
      dCtx.restore();
    }
  }

  // 6) Deep knobby tire tread
  const [tCanvas, tCtx] = makeCanvas(512, 256)!;
  const [tbCanvas, tbCtx] = makeCanvas(512, 256)!;
  tCtx.fillStyle = '#171513';
  tCtx.fillRect(0, 0, 512, 256);
  tbCtx.fillStyle = '#242424';
  tbCtx.fillRect(0, 0, 512, 256);
  for (let col = 0; col < 16; col++) {
    const x = col * 32 + 2;
    const alt = col % 2 === 0 ? 0 : 12;
    tCtx.fillStyle = '#26211c';
    tbCtx.fillStyle = '#f0f0f0';
    // Chevron desert lugs
    tCtx.fillRect(x, 12 + alt * 0.4, 22, 66);
    tCtx.fillRect(x, 96 - alt * 0.25, 22, 64);
    tCtx.fillRect(x, 178 - alt * 0.4, 22, 66);
    tbCtx.fillRect(x, 12 + alt * 0.4, 22, 66);
    tbCtx.fillRect(x, 96 - alt * 0.25, 22, 64);
    tbCtx.fillRect(x, 178 - alt * 0.4, 22, 66);
    // Subtle ochre sand packed inside grooves
    tCtx.fillStyle = 'rgba(155, 108, 68, 0.28)';
    tCtx.fillRect(x + 22, 8, 8, 240);
  }

  // 7) Cracked dusty tinted windshield glass
  const [gCanvas, gCtx] = makeCanvas(256, 256)!;
  const gGrad = gCtx.createLinearGradient(0, 0, 0, 256);
  gGrad.addColorStop(0, '#2a343b');
  gGrad.addColorStop(0.5, '#191f24');
  gGrad.addColorStop(1, '#261f18');
  gCtx.fillStyle = gGrad;
  gCtx.fillRect(0, 0, 256, 256);
  // Subtle wiper clean arc
  gCtx.strokeStyle = 'rgba(162, 130, 96, 0.24)';
  gCtx.lineWidth = 28;
  gCtx.beginPath();
  gCtx.arc(128, 245, 155, Math.PI * 1.15, Math.PI * 1.85);
  gCtx.stroke();
  // Spiderweb impact cracks
  gCtx.strokeStyle = 'rgba(215, 225, 232, 0.45)';
  gCtx.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng() * 0.3;
    gCtx.beginPath();
    gCtx.moveTo(64, 92);
    gCtx.lineTo(64 + Math.cos(a) * (25 + rng() * 50), 92 + Math.sin(a) * (25 + rng() * 50));
    gCtx.stroke();
  }

  // 8) Industrial hazard warning stripes
  const [hCanvas, hCtx] = makeCanvas(256, 64)!;
  hCtx.fillStyle = '#d49a24';
  hCtx.fillRect(0, 0, 256, 64);
  hCtx.fillStyle = '#1d1915';
  for (let x = -64; x < 320; x += 48) {
    hCtx.beginPath();
    hCtx.moveTo(x, 64);
    hCtx.lineTo(x + 24, 64);
    hCtx.lineTo(x + 56, 0);
    hCtx.lineTo(x + 32, 0);
    hCtx.closePath();
    hCtx.fill();
  }
  for (let i = 0; i < 120; i++) {
    hCtx.fillStyle = `rgba(92, 52, 28, ${0.15 + rng() * 0.35})`;
    hCtx.fillRect(rng() * 256, rng() * 64, 3 + rng() * 12, 2 + rng() * 10);
  }

  // 9) Kala-Bhairav Indian desert truck-art inspired brass/vermilion/ochre filigree band
  const [kCanvas, kCtx] = makeCanvas(512, 128)!;
  kCtx.fillStyle = '#2c1710';
  kCtx.fillRect(0, 0, 512, 128);
  kCtx.fillStyle = '#b93616';
  kCtx.fillRect(0, 14, 512, 100);
  kCtx.fillStyle = '#e29e2a';
  kCtx.fillRect(0, 8, 512, 10);
  kCtx.fillRect(0, 110, 512, 10);
  for (let x = 0; x < 512; x += 64) {
    // Repeating brass diamond / chevron talisman motif
    kCtx.fillStyle = '#f2be42';
    kCtx.beginPath();
    kCtx.moveTo(x + 32, 24);
    kCtx.lineTo(x + 56, 64);
    kCtx.lineTo(x + 32, 104);
    kCtx.lineTo(x + 8, 64);
    kCtx.closePath();
    kCtx.fill();
    kCtx.fillStyle = '#1d1410';
    kCtx.beginPath();
    kCtx.moveTo(x + 32, 42);
    kCtx.lineTo(x + 44, 64);
    kCtx.lineTo(x + 32, 86);
    kCtx.lineTo(x + 20, 64);
    kCtx.closePath();
    kCtx.fill();
    kCtx.fillStyle = '#d94d1e';
    kCtx.beginPath();
    kCtx.arc(x + 32, 64, 6, 0, Math.PI * 2);
    kCtx.fill();
  }
  // Subtle desert dust weathering across filigree
  for (let i = 0; i < 180; i++) {
    kCtx.fillStyle = `rgba(92, 54, 30, ${0.12 + rng() * 0.22})`;
    kCtx.fillRect(rng() * 512, rng() * 128, 3 + rng() * 12, 2 + rng() * 12);
  }

  // 10) Weathered rally / autobahn racing stripe canvas
  const [rlCanvas, rlCtx] = makeCanvas(256, 512)!;
  rlCtx.fillStyle = '#e5e0d6';
  rlCtx.fillRect(0, 0, 256, 512);
  rlCtx.fillStyle = '#e26a1c';
  rlCtx.fillRect(72, 0, 44, 512);
  rlCtx.fillStyle = '#1e242a';
  rlCtx.fillRect(126, 0, 20, 512);
  rlCtx.fillStyle = '#e26a1c';
  rlCtx.fillRect(156, 0, 18, 512);
  for (let i = 0; i < 200; i++) {
    rlCtx.fillStyle = `rgba(85, 58, 36, ${0.08 + rng() * 0.18})`;
    rlCtx.fillRect(rng() * 256, rng() * 512, 2 + rng() * 16, 4 + rng() * 28);
  }

  // 11) Crisp dark undercarriage contact AO shadow + 4 wheel-contact footprints
  const [csCanvas, csCtx] = makeCanvas(256, 512)!;
  csCtx.clearRect(0, 0, 256, 512);
  csCtx.save();
  csCtx.translate(128, 256);
  csCtx.scale(0.96, 1.92);
  const csGrad = csCtx.createRadialGradient(0, 0, 28, 0, 0, 124);
  csGrad.addColorStop(0, 'rgba(2, 2, 2, 0.96)');
  csGrad.addColorStop(0.58, 'rgba(3, 2, 2, 0.82)');
  csGrad.addColorStop(0.84, 'rgba(5, 4, 3, 0.42)');
  csGrad.addColorStop(1, 'rgba(6, 4, 2, 0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(-130, -135, 260, 270);
  csCtx.restore();
  // Extra dark grounded contact blobs under all 4 wheel footprints
  for (const [wx, wy] of [
    [54, 124],
    [202, 124],
    [54, 388],
    [202, 388],
  ]) {
    const wg = csCtx.createRadialGradient(wx, wy, 4, wx, wy, 36);
    wg.addColorStop(0, 'rgba(0, 0, 0, 0.98)');
    wg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    csCtx.fillStyle = wg;
    csCtx.beginPath();
    csCtx.ellipse(wx, wy, 28, 46, 0, 0, Math.PI * 2);
    csCtx.fill();
  }

  // 11b) Soft radial additive bloom halo sprite texture (zero-cost fire/light glow on Low too!)
  const [hlCanvas, hlCtx] = makeCanvas(128, 128)!;
  const hlGrad = hlCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  hlGrad.addColorStop(0, 'rgba(255, 250, 235, 1.0)');
  hlGrad.addColorStop(0.24, 'rgba(255, 175, 78, 0.72)');
  hlGrad.addColorStop(0.55, 'rgba(255, 96, 20, 0.24)');
  hlGrad.addColorStop(1, 'rgba(255, 60, 0, 0.0)');
  hlCtx.fillStyle = hlGrad;
  hlCtx.fillRect(0, 0, 128, 128);

  // 11b-2) Organic turbulent flame tongue texture for roaring scrapyard barrel fire
  const [ftCanvas, ftCtx] = makeCanvas(128, 256)!;
  ftCtx.clearRect(0, 0, 128, 256);
  const fBase = ftCtx.createRadialGradient(64, 198, 6, 64, 182, 58);
  fBase.addColorStop(0, 'rgba(255, 224, 120, 0.96)');
  fBase.addColorStop(0.32, 'rgba(255, 118, 24, 0.88)');
  fBase.addColorStop(0.68, 'rgba(182, 42, 8, 0.54)');
  fBase.addColorStop(1, 'rgba(90, 14, 4, 0.0)');
  ftCtx.fillStyle = fBase;
  ftCtx.beginPath();
  ftCtx.ellipse(64, 178, 52, 74, 0, 0, Math.PI * 2);
  ftCtx.fill();
  // Wispy flickering upper licks tapering naturally upward
  for (let i = 0; i < 6; i++) {
    const cx = 42 + rng() * 44;
    const cy = 62 + rng() * 98;
    const rx = 14 + rng() * 20;
    const ry = 36 + rng() * 48;
    const lg = ftCtx.createRadialGradient(cx, cy + ry * 0.25, 2, cx, cy, ry);
    lg.addColorStop(0, 'rgba(255, 148, 38, 0.72)');
    lg.addColorStop(0.55, 'rgba(196, 48, 8, 0.42)');
    lg.addColorStop(1, 'rgba(80, 10, 2, 0.0)');
    ftCtx.fillStyle = lg;
    ftCtx.beginPath();
    ftCtx.ellipse(cx, cy, rx, ry, (rng() - 0.5) * 0.28, 0, Math.PI * 2);
    ftCtx.fill();
  }

  // 11c) Neutral charcoal/soot/dust-grey wear overlay (ZERO muddy orange-brown wash!)
  const [gmCanvas, gmCtx] = makeCanvas(512, 512)!;
  const [grCanvas, grCtx] = makeCanvas(512, 512)!;
  gmCtx.fillStyle = '#d8d8d6';
  gmCtx.fillRect(0, 0, 512, 512);
  grCtx.fillStyle = '#b4b4b4';
  grCtx.fillRect(0, 0, 512, 512);
  // Subtle neutral soot & dry dust mottling
  for (let i = 0; i < 650; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 4 + rng() * 28;
    const pick = rng();
    gmCtx.fillStyle =
      pick < 0.5
        ? `rgba(28, 30, 34, ${0.08 + rng() * 0.16})`
        : `rgba(110, 108, 104, ${0.08 + rng() * 0.14})`;
    gmCtx.beginPath();
    gmCtx.arc(x, y, r, 0, Math.PI * 2);
    gmCtx.fill();

    grCtx.fillStyle = pick < 0.55 ? 'rgba(205,205,205,0.28)' : 'rgba(90,90,90,0.28)';
    grCtx.beginPath();
    grCtx.arc(x, y, r, 0, Math.PI * 2);
    grCtx.fill();
  }
  // Vertical soot/oil drip runs
  for (let i = 0; i < 55; i++) {
    const x = rng() * 512;
    const y = rng() * 320;
    const len = 36 + rng() * 160;
    const g = gmCtx.createLinearGradient(x, y, x, y + len);
    g.addColorStop(0, 'rgba(18,20,22,0.42)');
    g.addColorStop(1, 'rgba(18,20,22,0)');
    gmCtx.fillStyle = g;
    gmCtx.fillRect(x, y, 2 + rng() * 5, len);
  }
  // Raw brushed steel battle scratches (shinier in roughnessMap!)
  for (let i = 0; i < 120; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const len = 12 + rng() * 68;
    const ang = (rng() - 0.5) * 0.6;
    gmCtx.strokeStyle = 'rgba(210,214,220,0.46)';
    gmCtx.lineWidth = 0.8 + rng() * 1.2;
    gmCtx.beginPath();
    gmCtx.moveTo(x, y);
    gmCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    gmCtx.stroke();
    grCtx.strokeStyle = 'rgba(52,52,52,0.72)';
    grCtx.lineWidth = 1.6;
    grCtx.beginPath();
    grCtx.moveTo(x, y);
    grCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    grCtx.stroke();
  }

  // 11d) Rusted diamond chain-link fence alpha canvas (Night Scrapyard perimeter!)
  const [clCanvas, clCtx] = makeCanvas(128, 128)!;
  clCtx.clearRect(0, 0, 128, 128);
  clCtx.strokeStyle = '#5e4534';
  clCtx.lineWidth = 4;
  for (let d = -128; d <= 256; d += 24) {
    clCtx.beginPath();
    clCtx.moveTo(d, 0);
    clCtx.lineTo(d + 128, 128);
    clCtx.stroke();
    clCtx.beginPath();
    clCtx.moveTo(d, 128);
    clCtx.lineTo(d + 128, 0);
    clCtx.stroke();
  }

  // 12) Garage concrete pit floor
  const [cpCanvas, cpCtx] = makeCanvas(512, 512)!;
  const [cpbCanvas, cpbCtx] = makeCanvas(512, 512)!;
  cpCtx.fillStyle = '#33302c';
  cpCtx.fillRect(0, 0, 512, 512);
  cpbCtx.fillStyle = '#808080';
  cpbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const rad = 3 + rng() * 24;
    const dark = rng() > 0.45;
    cpCtx.fillStyle = dark ? `rgba(18, 16, 14, ${0.08 + rng() * 0.14})` : `rgba(122, 102, 82, ${0.04 + rng() * 0.1})`;
    cpCtx.beginPath();
    cpCtx.arc(x, y, rad, 0, Math.PI * 2);
    cpCtx.fill();
    const b = dark ? 95 : 155;
    cpbCtx.fillStyle = `rgba(${b},${b},${b},0.16)`;
    cpbCtx.beginPath();
    cpbCtx.arc(x, y, rad, 0, Math.PI * 2);
    cpbCtx.fill();
  }
  // Oil stains
  for (let i = 0; i < 12; i++) {
    cpCtx.fillStyle = `rgba(12, 10, 8, ${0.22 + rng() * 0.25})`;
    cpCtx.beginPath();
    cpCtx.ellipse(rng() * 512, rng() * 512, 12 + rng() * 34, 8 + rng() * 24, rng() * Math.PI, 0, Math.PI * 2);
    cpCtx.fill();
  }
  // Expansion joints
  cpCtx.strokeStyle = 'rgba(12, 10, 9, 0.72)';
  cpCtx.lineWidth = 3;
  cpCtx.strokeRect(0, 0, 256, 256);
  cpCtx.strokeRect(256, 0, 256, 256);
  cpCtx.strokeRect(0, 256, 256, 256);
  cpCtx.strokeRect(256, 256, 256, 256);

  cachedTextures = {
    paintMap: finalizeTex(pCanvas, 1.4, 1.4, true),
    paintBump: finalizeTex(pbCanvas, 1.4, 1.4, false),
    paintRough: finalizeTex(prCanvas, 1.4, 1.4, false),
    rustMap: finalizeTex(rCanvas, 1.8, 1.8, true),
    rustBump: finalizeTex(rbCanvas, 1.8, 1.8, false),
    steelMap: finalizeTex(sCanvas, 2, 2, true),
    steelBump: finalizeTex(sbCanvas, 2, 2, false),
    corrugatedMap: finalizeTex(cCanvas, 2, 1, true),
    corrugatedBump: finalizeTex(cbCanvas, 2, 1, false),
    diamondBump: finalizeTex(dCanvas, 3, 3, false),
    tireMap: finalizeTex(tCanvas, 1, 1, true),
    tireBump: finalizeTex(tbCanvas, 1, 1, false),
    glassMap: finalizeTex(gCanvas, 1, 1, true),
    hazardMap: finalizeTex(hCanvas, 2, 1, true),
    kalaFiligreeMap: finalizeTex(kCanvas, 1, 1, true),
    rallyStripeMap: finalizeTex(rlCanvas, 1, 1, true),
    contactShadowMap: finalizeTex(csCanvas, 1, 1, true),
    glowHaloMap: finalizeTex(hlCanvas, 1, 1, true),
    fireTongueMap: finalizeTex(ftCanvas, 1, 1, true),
    grimeMap: finalizeTex(gmCanvas, 2.0, 2.0, true),
    grimeRoughMap: finalizeTex(grCanvas, 2.0, 2.0, false),
    chainLinkMap: finalizeTex(clCanvas, 6.0, 2.0, true),
    concretePitMap: finalizeTex(cpCanvas, 4, 4, true),
    concretePitBump: finalizeTex(cpbCanvas, 4, 4, false),
  };
  cachedTextures.contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  cachedTextures.contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;
  cachedTextures.glowHaloMap.wrapS = THREE.ClampToEdgeWrapping;
  cachedTextures.glowHaloMap.wrapT = THREE.ClampToEdgeWrapping;
  cachedTextures.fireTongueMap.wrapS = THREE.ClampToEdgeWrapping;
  cachedTextures.fireTongueMap.wrapT = THREE.ClampToEdgeWrapping;
  return cachedTextures;
}

/**
 * Optional async enrichment: swaps procedural rust/steel/corrugated/concrete maps
 * for the verified 1K CC0 Poly Haven JPG sets in `public/assets/textures/` if reachable.
 * Never throws; safely retains procedural maps offline or in tests.
 */
export function upgradeVehicleTexturesFromAssets(): Promise<void> {
  if (assetUpgradeStarted || typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve();
  }
  assetUpgradeStarted = true;
  const tex = getVehicleTextures();
  const loader = new THREE.TextureLoader();

  const trySwap = (url: string, target: THREE.Texture, isColor: boolean): Promise<void> =>
    new Promise((resolve) => {
      loader.load(
        url,
        (loaded) => {
          target.image = loaded.image;
          target.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          target.needsUpdate = true;
          loaded.dispose();
          resolve();
        },
        undefined,
        () => resolve(),
      );
    });

  return Promise.all([
    trySwap(`${ASSET_BASE_URL}/textures/rust_coarse/albedo.jpg`, tex.rustMap, true),
    trySwap(`${ASSET_BASE_URL}/textures/rust_coarse/normal.jpg`, tex.rustBump, false),
    trySwap(`${ASSET_BASE_URL}/textures/metal_plate_dark/albedo.jpg`, tex.steelMap, true),
    trySwap(`${ASSET_BASE_URL}/textures/metal_plate_dark/normal.jpg`, tex.steelBump, false),
    trySwap(`${ASSET_BASE_URL}/textures/corrugated_iron/albedo.jpg`, tex.corrugatedMap, true),
    trySwap(`${ASSET_BASE_URL}/textures/concrete_worn/albedo.jpg`, tex.concretePitMap, true),
    trySwap(`${ASSET_BASE_URL}/textures/concrete_worn/normal.jpg`, tex.concretePitBump, false),
  ]).then(() => undefined);
}

/** Manifest record written by headless Blender exporter (`public/assets/models/rigs/manifest.json`). */
export interface RigManifestEntry {
  readonly id: VehicleId;
  readonly filename: string;
  readonly bytes?: number;
  readonly tris?: number;
  readonly wheelNodes?: readonly string[];
  readonly bboxMin?: readonly [number, number, number];
  readonly bboxMax?: readonly [number, number, number];
  readonly wheelRadiusEstimate?: number;
  readonly wheelCenterY?: number;
  readonly forwardAxis?: string;
}

const RIG_BASE_URL = `${ASSET_BASE_URL}/models/rigs`;
const rigGlbCache = new Map<VehicleId, THREE.Group>();
const rigGlbInflight = new Map<VehicleId, Promise<THREE.Group | null>>();
let rigManifestCache: Readonly<Record<string, RigManifestEntry>> | null = null;
let rigManifestInflight: Promise<Readonly<Record<string, RigManifestEntry>> | null> | null = null;

function loadRigManifest(): Promise<Readonly<Record<string, RigManifestEntry>> | null> {
  if (rigManifestCache) return Promise.resolve(rigManifestCache);
  if (rigManifestInflight) return rigManifestInflight;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return Promise.resolve(null);

  rigManifestInflight = fetch(`${RIG_BASE_URL}/manifest.json`)
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data) return null;
      const list: RigManifestEntry[] = Array.isArray(data)
        ? data
        : Array.isArray((data as { rigs?: RigManifestEntry[] }).rigs)
          ? (data as { rigs: RigManifestEntry[] }).rigs
          : Array.isArray((data as { models?: RigManifestEntry[] }).models)
            ? (data as { models: RigManifestEntry[] }).models
            : [];
      const map: Record<string, RigManifestEntry> = {};
      for (const entry of list) {
        if (entry && typeof entry.id === 'string' && typeof entry.filename === 'string') {
          map[entry.id] = entry;
        }
      }
      rigManifestCache = map;
      return map;
    })
    .catch(() => null);
  return rigManifestInflight;
}

/**
 * Preload a sculpted Blender-rigged CC0 War Rig GLB (`public/assets/models/rigs/<id>.glb`).
 * Caches template scene globally so AI duplicates share geometries & textures with zero
 * duplicate downloads or shader recompiles. Resolves `null` safely offline/in Node tests.
 */
export function preloadRigGLB(specId: VehicleId): Promise<THREE.Group | null> {
  const cached = rigGlbCache.get(specId);
  if (cached) return Promise.resolve(cached);
  const pending = rigGlbInflight.get(specId);
  if (pending) return pending;
  if (typeof window === 'undefined') return Promise.resolve(null);

  const loader = new GLTFLoader();
  const promise = loadRigManifest().then(
    (manifest) =>
      new Promise<THREE.Group | null>((resolve) => {
        const filename = manifest?.[specId]?.filename ?? `${specId}.glb`;
        const url = filename.startsWith('./') || filename.startsWith('/') ? filename : `${RIG_BASE_URL}/${filename}`;
        loader.load(
          url,
          (gltf) => {
            // Strip detached floating rear nozzle cones (`noz_*`) baked into Blender kitbash chrome
            const entry = manifest?.[specId] as (RigManifestEntry & { nitroAnchors?: readonly [number, number, number][] }) | undefined;
            const anchors = entry?.nitroAnchors ?? [];
            gltf.scene.updateMatrixWorld(true);
            gltf.scene.traverse((child) => {
              const mesh = child as THREE.Mesh;
              if (!mesh.isMesh) return;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              const matName = ((mesh.material as THREE.Material | undefined)?.name || '').toLowerCase();
              const isKitChrome =
                anchors.length > 0 &&
                (matName.includes('chrome') || matName.includes('exhaust_glow')) &&
                (mesh.name.toLowerCase().includes('kitbash') || (mesh.parent?.name.toLowerCase().includes('kitbash') ?? false));
              if (!isKitChrome) return;
              const geom = mesh.geometry as THREE.BufferGeometry;
              const posAttr = geom.attributes.position as THREE.BufferAttribute | undefined;
              if (!posAttr) return;
              const idx = geom.getIndex();
              const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(posAttr.count / 3);
              if (triCount <= 0) return;
              const kept: number[] = [];
              const vA = new THREE.Vector3();
              const vB = new THREE.Vector3();
              const vC = new THREE.Vector3();
              for (let t = 0; t < triCount; t++) {
                const i0 = idx ? idx.getX(t * 3) : t * 3;
                const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
                const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
                vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mesh.matrixWorld);
                vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mesh.matrixWorld);
                vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mesh.matrixWorld);
                const cx = (vA.x + vB.x + vC.x) / 3;
                const cy = (vA.y + vB.y + vC.y) / 3;
                const cz = (vA.z + vB.z + vC.z) / 3;
                let drop = false;
                for (let k = 0; k < anchors.length; k++) {
                  const [ax, ay, az] = anchors[k];
                  if (Math.abs(cx - ax) < 0.24 && Math.abs(cy - ay) < 0.26 && cz > az - 0.34 && cz < az + 0.22) {
                    drop = true;
                    break;
                  }
                }
                if (!drop) kept.push(i0, i1, i2);
              }
              if (kept.length !== triCount * 3) {
                geom.setIndex(kept);
                geom.computeBoundingSphere();
              }
            });
            rigGlbCache.set(specId, gltf.scene);
            resolve(gltf.scene);
          },
          undefined,
          () => resolve(null),
        );
      }),
  );
  rigGlbInflight.set(specId, promise);
  return promise;
}

/** Preload all 8 sculpted Blender War Rig GLBs in parallel (never rejects). */
export function preloadAllRigGLBs(): Promise<void> {
  const ids: readonly VehicleId[] = [
    'interceptor_v8',
    'dune_ripper',
    'twin_axle_muscle',
    'euro_rally_scrapper',
    'war_hauler',
    'autobahn_interceptor',
    'kala_bhairav',
    'wasteland_behemoth',
  ];
  return Promise.all(ids.map((id) => preloadRigGLB(id))).then(() => undefined);
}

/** Optional CC0 GLB prop loader with caching (returns null cleanly if missing). */
export function loadOptionalAssetGLB(relPath: string): Promise<THREE.Group | null> {
  const fullUrl = `${ASSET_BASE_URL}/models/${relPath}`;
  const cached = glbCache.get(fullUrl);
  if (cached) return Promise.resolve(cached.clone(true));
  const pending = glbInflight.get(fullUrl);
  if (pending) return pending.then((g) => (g ? g.clone(true) : null));
  if (typeof window === 'undefined') return Promise.resolve(null);

  const loader = new GLTFLoader();
  const promise = new Promise<THREE.Group | null>((resolve) => {
    loader.load(
      fullUrl,
      (gltf) => {
        gltf.scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });
        glbCache.set(fullUrl, gltf.scene);
        resolve(gltf.scene);
      },
      undefined,
      () => resolve(null),
    );
  });
  glbInflight.set(fullUrl, promise);
  return promise.then((g) => (g ? g.clone(true) : null));
}

// ---------------------------------------------------------------------------
// Per-Rig Material Bundle (owned & disposed cleanly with the vehicle)
// ---------------------------------------------------------------------------

interface RigMaterials {
  paint: THREE.MeshPhysicalMaterial;
  paintTrim: THREE.MeshStandardMaterial;
  rust: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  corrugated: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  hazard: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  kalaTrim: THREE.MeshStandardMaterial;
  rallyStripe: THREE.MeshStandardMaterial;
  darkChassis: THREE.MeshStandardMaterial;
  coilOrange: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  taillight: THREE.MeshStandardMaterial;
  brakeLight: THREE.MeshStandardMaterial;
  beacon: THREE.MeshStandardMaterial;
  furnace: THREE.MeshStandardMaterial;
  pennant: THREE.ShaderMaterial;
  sssHandle: SSSClothMaterialHandle;
  owned: THREE.Material[];
}

function createRigMaterials(specId: VehicleId, paintHex: string): RigMaterials {
  const tex = getVehicleTextures();
  const isSleek = specId === 'autobahn_interceptor' || specId === 'euro_rally_scrapper';

  const paint = enhanceWithFresnelRim(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(paintHex),
      map: tex.paintMap,
      bumpMap: tex.paintBump,
      bumpScale: isSleek ? 0.016 : 0.032,
      roughnessMap: tex.paintRough,
      roughness: isSleek ? 0.44 : 0.82,
      metalness: isSleek ? 0.58 : 0.18,
      clearcoat: isSleek ? 0.52 : 0.08,
      clearcoatRoughness: isSleek ? 0.28 : 0.62,
      envMapIntensity: isSleek ? 1.15 : 0.72,
    }),
    isSleek ? 0.85 : 0.68,
    'veh_paint',
  );

  const paintTrim = enhanceWithFresnelRim(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(paintHex).multiplyScalar(0.68),
      map: tex.steelMap,
      bumpMap: tex.steelBump,
      bumpScale: 0.022,
      roughness: 0.62,
      metalness: 0.46,
      envMapIntensity: 0.85,
    }),
    0.72,
    'veh_std',
  );

  // Dull chalky oxidized wasteland rust (stark contrast against gleaming chrome!)
  const rust = enhanceWithFresnelRim(
    new THREE.MeshStandardMaterial({
      color: 0xb0704a,
      map: tex.rustMap,
      bumpMap: tex.rustBump,
      bumpScale: 0.052,
      roughness: 0.91,
      metalness: 0.12,
      envMapIntensity: 0.48,
    }),
    0.55,
    'veh_std',
  );

  const steel = enhanceWithFresnelRim(
    new THREE.MeshStandardMaterial({
      color: 0x767e85,
      map: tex.steelMap,
      bumpMap: tex.diamondBump,
      bumpScale: 0.026,
      roughness: 0.36,
      metalness: 0.86,
      envMapIntensity: 1.12,
    }),
    0.92,
    'veh_std',
  );

  // Mirror-like brushed chrome on superchargers, exhaust stacks, bullbar tips & spikes
  const chrome = enhanceWithFresnelRim(
    new THREE.MeshStandardMaterial({
      color: 0x9aa4ae,
      map: tex.steelMap,
      bumpMap: tex.steelBump,
      bumpScale: 0.014,
      roughness: 0.16,
      metalness: 0.96,
      envMapIntensity: 1.45,
    }),
    1.15,
    'veh_std',
  );

  const corrugated = enhanceWithFresnelRim(
    new THREE.MeshStandardMaterial({
      color: 0x9e7a60,
      map: tex.corrugatedMap,
      bumpMap: tex.corrugatedBump,
      bumpScale: 0.055,
      roughness: 0.86,
      metalness: 0.24,
      envMapIntensity: 0.6,
    }),
    0.6,
    'veh_std',
  );

  const tire = new THREE.MeshStandardMaterial({
    color: 0x221f1c,
    map: tex.tireMap,
    bumpMap: tex.tireBump,
    bumpScale: 0.054,
    roughness: 0.94,
    metalness: 0.04,
  });

  const rim = enhanceWithFresnelRim(
    new THREE.MeshStandardMaterial({
      color: specId === 'kala_bhairav' ? 0xc89538 : specId === 'autobahn_interceptor' ? 0xa4adb5 : 0x62676d,
      roughness: 0.26,
      metalness: 0.9,
      envMapIntensity: 1.25,
    }),
    0.95,
    'veh_std',
  );

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x1a2228,
    map: tex.glassMap,
    roughness: 0.14,
    metalness: 0.35,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
    emissive: new THREE.Color(0x090b0d),
    emissiveIntensity: 0.3,
  });

  const hazard = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.hazardMap,
    bumpMap: tex.paintBump,
    bumpScale: 0.016,
    roughness: 0.72,
    metalness: 0.18,
  });

  const brass = enhanceWithFresnelRim(
    new THREE.MeshStandardMaterial({
      color: 0xdca43e,
      bumpMap: tex.steelBump,
      bumpScale: 0.012,
      roughness: 0.24,
      metalness: 0.94,
      envMapIntensity: 1.35,
    }),
    1.1,
    'veh_std',
  );

  const kalaTrim = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.kalaFiligreeMap,
    bumpMap: tex.paintBump,
    bumpScale: 0.02,
    roughness: 0.48,
    metalness: 0.38,
  });

  const rallyStripe = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.rallyStripeMap,
    bumpMap: tex.paintBump,
    bumpScale: 0.014,
    roughness: 0.5,
    metalness: 0.28,
  });

  const darkChassis = new THREE.MeshStandardMaterial({
    color: 0x161412,
    roughness: 0.88,
    metalness: 0.35,
  });

  const coilOrange = new THREE.MeshStandardMaterial({
    color: 0xe85a18,
    roughness: 0.36,
    metalness: 0.28,
  });

  // HDR emissive lights (toneMapped: false triggers crisp selective half-res bloom!)
  const headlight = new THREE.MeshStandardMaterial({
    color: specId === 'autobahn_interceptor' ? 0xddeeff : 0xffe4ad,
    emissive: new THREE.Color(specId === 'autobahn_interceptor' ? 0xaad8ff : 0xffcb78),
    emissiveIntensity: 2.6,
    toneMapped: false,
    roughness: 0.15,
    metalness: 0.1,
  });

  const taillight = new THREE.MeshStandardMaterial({
    color: 0x5c0808,
    emissive: new THREE.Color(0xe61c10),
    emissiveIntensity: 2.1,
    toneMapped: false,
    roughness: 0.18,
    metalness: 0.12,
  });

  const brakeLight = new THREE.MeshStandardMaterial({
    color: 0x6e0a0a,
    emissive: new THREE.Color(0xff2008),
    emissiveIntensity: 1.0,
    toneMapped: false,
    roughness: 0.18,
    metalness: 0.12,
  });

  const beacon = new THREE.MeshStandardMaterial({
    color: 0xffa028,
    emissive: new THREE.Color(0xff7a12),
    emissiveIntensity: 2.8,
    toneMapped: false,
    roughness: 0.2,
    metalness: 0.1,
  });

  const furnace = new THREE.MeshStandardMaterial({
    color: 0x451208,
    emissive: new THREE.Color(0xff420a),
    emissiveIntensity: 3.4,
    toneMapped: false,
    roughness: 0.4,
    metalness: 0.2,
  });

  // Sun-backlit Subsurface Scattering cloth pennant (GPU vertex wind wave!)
  const flagHex =
    specId === 'kala_bhairav'
      ? 0xf08c18
      : specId === 'autobahn_interceptor'
        ? 0xe04f18
        : specId === 'euro_rally_scrapper'
          ? 0xd85c20
          : 0xcc2c18;
  const sssHandle = createSSSClothMaterial(flagHex);
  const pennant = sssHandle.material;

  return {
    paint,
    paintTrim,
    rust,
    steel,
    chrome,
    corrugated,
    tire,
    rim,
    glass,
    hazard,
    brass,
    kalaTrim,
    rallyStripe,
    darkChassis,
    coilOrange,
    headlight,
    taillight,
    brakeLight,
    beacon,
    furnace,
    pennant,
    sssHandle,
    owned: [
      paint,
      paintTrim,
      rust,
      steel,
      chrome,
      corrugated,
      tire,
      rim,
      glass,
      hazard,
      brass,
      kalaTrim,
      rallyStripe,
      darkChassis,
      coilOrange,
      headlight,
      taillight,
      brakeLight,
      beacon,
      furnace,
      pennant,
    ],
  };
}

// ---------------------------------------------------------------------------
// Geometry Helpers (track created geometries for guaranteed clean dispose!)
// ---------------------------------------------------------------------------

class GeomBuilder {
  public readonly geoms: THREE.BufferGeometry[] = [];
  public readonly extraMats: THREE.Material[] = [];

  track<T extends THREE.BufferGeometry>(g: T): T {
    this.geoms.push(g);
    return g;
  }

  trackMat<T extends THREE.Material>(m: T): T {
    this.extraMats.push(m);
    return m;
  }

  box(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    castShadow = true,
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    return m;
  }

  cyl(
    rTop: number,
    rBot: number,
    h: number,
    seg: number,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.track(new THREE.CylinderGeometry(rTop, rBot, h, seg)), mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  cone(
    r: number,
    h: number,
    seg: number,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.track(new THREE.ConeGeometry(r, h, seg)), mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  strut(
    a: THREE.Vector3,
    b: THREE.Vector3,
    radius: number,
    mat: THREE.Material,
    seg = 7,
  ): THREE.Mesh {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const m = new THREE.Mesh(this.track(new THREE.CylinderGeometry(radius, radius, Math.max(len, 0.01), seg)), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  extrudeSideProfile(
    pts: readonly [number, number][],
    width: number,
    mat: THREE.Material,
    bevel = 0.03,
  ): THREE.Mesh {
    // Profile defined in (z_forward_neg, y_up) rotated to extrude along X centered at 0
    const shape = new THREE.Shape();
    shape.moveTo(-pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(-pts[i][0], pts[i][1]);
    }
    shape.closePath();
    const geom = this.track(
      new THREE.ExtrudeGeometry(shape, {
        depth: width,
        bevelEnabled: bevel > 0,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelSegments: 2,
      }),
    );
    // Align extruded depth along X axis centered at 0, original shape X -> -Z
    geom.translate(0, 0, -width * 0.5);
    geom.rotateY(Math.PI * 0.5);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

// ---------------------------------------------------------------------------
// Reusable Articulated Sub-Assemblies
// ---------------------------------------------------------------------------

interface WheelOptions {
  radius: number;
  width: number;
  spokes: number;
  knobby: boolean;
  hubSpikes: boolean;
  turbine: boolean;
  isLeft: boolean;
  isFront: boolean;
  physicsIndex: 0 | 1 | 2 | 3;
  isVisualExtra?: boolean;
  label: string;
}

function buildWheelRig(gb: GeomBuilder, mats: RigMaterials, opts: WheelOptions): WheelRig {
  const { radius, width, isLeft } = opts;
  const steerPivot = new THREE.Group();
  steerPivot.name = `WheelPivot_${opts.label}`;

  const spinGroup = new THREE.Group();
  spinGroup.name = `WheelSpin_${opts.label}`;
  steerPivot.add(spinGroup);

  const sideSign = isLeft ? -1 : 1; // -X left, +X right

  // Main tire cylinder oriented along X axis
  const tireMesh = gb.cyl(radius, radius, width, opts.knobby ? 18 : 22, mats.tire, 0, 0, 0, 0, 0, Math.PI * 0.5);
  spinGroup.add(tireMesh);

  // Sidewall shoulder bevel rings
  for (const s of [-1, 1]) {
    const wall = new THREE.Mesh(
      gb.track(new THREE.TorusGeometry(radius * 0.78, Math.min(width * 0.22, radius * 0.14), 7, 18)),
      mats.tire,
    );
    wall.rotation.y = Math.PI * 0.5;
    wall.position.x = s * (width * 0.42);
    wall.castShadow = false;
    spinGroup.add(wall);
  }

  // Knobby off-road lugs protruding around circumference
  if (opts.knobby) {
    const lugCount = 14;
    const lugGeom = gb.track(new THREE.BoxGeometry(width * 0.92, radius * 0.1, radius * 0.13));
    for (let i = 0; i < lugCount; i++) {
      const a = (i / lugCount) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeom, mats.tire);
      lug.position.set(0, Math.cos(a) * (radius - 0.015), Math.sin(a) * (radius - 0.015));
      lug.rotation.x = -a;
      lug.castShadow = false;
      spinGroup.add(lug);
    }
  }

  // Deep-dish rim barrel
  const rimR = radius * 0.62;
  const barrel = gb.cyl(rimR, rimR, width * 0.88, 16, mats.darkChassis, 0, 0, 0, 0, 0, Math.PI * 0.5);
  spinGroup.add(barrel);

  // Beadlock outer lip ring
  const lip = new THREE.Mesh(
    gb.track(new THREE.TorusGeometry(rimR * 0.96, radius * 0.045, 7, 18)),
    mats.rim,
  );
  lip.rotation.y = Math.PI * 0.5;
  lip.position.x = sideSign * (width * 0.41);
  spinGroup.add(lip);

  // Rim spokes / turbine fins
  const spokeCount = opts.turbine ? 10 : opts.spokes;
  const spokeLen = rimR * 0.88;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const spoke = gb.box(
      width * 0.1,
      spokeLen * 0.92,
      opts.turbine ? radius * 0.12 : radius * 0.1,
      opts.turbine ? mats.chrome : mats.rim,
      sideSign * (width * 0.37),
      Math.cos(a) * rimR * 0.46,
      Math.sin(a) * rimR * 0.46,
      opts.turbine ? -a + 0.42 : -a,
      0,
      0,
      false,
    );
    spinGroup.add(spoke);
  }

  // Center hub cap + optional lethal wheel spikes
  const hub = gb.cyl(radius * 0.2, radius * 0.24, width * 0.22, 10, mats.steel, sideSign * (width * 0.42), 0, 0, 0, 0, Math.PI * 0.5);
  spinGroup.add(hub);

  if (opts.hubSpikes) {
    const spikeLen = width * 0.52;
    const centerSpike = gb.cone(
      radius * 0.095,
      spikeLen,
      7,
      mats.chrome,
      sideSign * (width * 0.52 + spikeLen * 0.45),
      0,
      0,
      0,
      0,
      sideSign < 0 ? Math.PI * 0.5 : -Math.PI * 0.5,
    );
    spinGroup.add(centerSpike);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const lug = gb.cone(
        radius * 0.04,
        spikeLen * 0.48,
        5,
        mats.rust,
        sideSign * (width * 0.52),
        Math.cos(a) * radius * 0.28,
        Math.sin(a) * radius * 0.28,
        0,
        0,
        sideSign < 0 ? Math.PI * 0.5 : -Math.PI * 0.5,
      );
      spinGroup.add(lug);
    }
  }

  // Static brake rotor disc + caliper inside steerPivot (steers, never spins!)
  const brakeGlowMat = gb.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4c4c50,
      emissive: new THREE.Color(0xff4a0a),
      emissiveIntensity: 0,
      roughness: 0.38,
      metalness: 0.85,
    }),
  );
  const rotor = gb.cyl(rimR * 0.72, rimR * 0.72, 0.045, 14, brakeGlowMat, sideSign * (width * 0.14), 0, 0, 0, 0, Math.PI * 0.5);
  rotor.castShadow = false;
  steerPivot.add(rotor);

  const caliper = gb.box(
    0.09,
    rimR * 0.42,
    rimR * 0.26,
    mats.coilOrange,
    sideSign * (width * 0.16),
    rimR * 0.34,
    -rimR * 0.38,
    0,
    0,
    0,
    false,
  );
  steerPivot.add(caliper);

  return {
    label: opts.label,
    physicsIndex: opts.physicsIndex,
    isFront: opts.isFront,
    isLeft,
    isVisualExtra: opts.isVisualExtra ?? false,
    radius,
    restLocalPos: new THREE.Vector3(),
    steerPivot,
    spinGroup,
    brakeGlowMat,
  };
}

function buildSuperchargerBlower(
  gb: GeomBuilder,
  mats: RigMaterials,
  scale: number,
  pulleys: THREE.Object3D[],
  flaps: THREE.Object3D[],
): THREE.Group {
  const g = new THREE.Group();
  // Ribbed dark intake manifold base
  g.add(gb.box(0.56 * scale, 0.14 * scale, 0.68 * scale, mats.darkChassis, 0, 0.07 * scale, 0));
  // Brushed steel/aluminum blower case with dark heat-sink ribs
  g.add(gb.box(0.46 * scale, 0.24 * scale, 0.56 * scale, mats.steel, 0, 0.24 * scale, 0.02 * scale));
  for (let i = -2; i <= 2; i++) {
    g.add(gb.box(0.51 * scale, 0.022 * scale, 0.46 * scale, mats.darkChassis, 0, (0.17 + i * 0.038) * scale, 0.02 * scale));
  }
  // Dual sculpted intake scoop housing (dark bezel + gunmetal cowl instead of flat white block!)
  g.add(gb.box(0.48 * scale, 0.14 * scale, 0.62 * scale, mats.chrome, 0, 0.4 * scale, -0.08 * scale));
  g.add(gb.box(0.42 * scale, 0.035 * scale, 0.56 * scale, mats.darkChassis, 0, 0.48 * scale, -0.07 * scale));
  g.add(gb.box(0.44 * scale, 0.115 * scale, 0.06 * scale, mats.darkChassis, 0, 0.4 * scale, -0.37 * scale));
  // Side intake header pipes
  for (const s of [-1, 1]) {
    g.add(gb.cyl(0.036 * scale, 0.036 * scale, 0.48 * scale, 8, mats.rust, s * 0.27 * scale, 0.18 * scale, 0.02 * scale, Math.PI * 0.5, 0, 0));
  }

  // Twin animated red/orange butterfly intake valves
  for (const ox of [-0.1, 0.1]) {
    const flapPivot = new THREE.Group();
    flapPivot.position.set(ox * scale, 0.4 * scale, -0.388 * scale);
    const flap = gb.cyl(0.068 * scale, 0.068 * scale, 0.018 * scale, 10, mats.coilOrange, 0, 0, 0, Math.PI * 0.5, 0, 0);
    flapPivot.add(flap);
    g.add(flapPivot);
    flaps.push(flapPivot);
  }

  // Front drive snout & spinning ribbed pulley
  g.add(gb.cyl(0.042 * scale, 0.052 * scale, 0.24 * scale, 8, mats.darkChassis, 0, 0.26 * scale, -0.34 * scale, Math.PI * 0.5, 0, 0));
  const pulley = new THREE.Group();
  pulley.position.set(0, 0.26 * scale, -0.45 * scale);
  pulley.add(gb.cyl(0.095 * scale, 0.095 * scale, 0.055 * scale, 12, mats.chrome, 0, 0, 0, Math.PI * 0.5, 0, 0));
  pulley.add(gb.box(0.15 * scale, 0.024 * scale, 0.068 * scale, mats.darkChassis, 0, 0, 0));
  pulley.add(gb.box(0.024 * scale, 0.15 * scale, 0.068 * scale, mats.darkChassis, 0, 0, 0));
  g.add(pulley);
  pulleys.push(pulley);

  // Drive belt down into engine bay
  g.add(gb.box(0.048 * scale, 0.28 * scale, 0.052 * scale, mats.tire, 0, 0.12 * scale, -0.45 * scale));
  return g;
}

function buildSpikedPlow(
  gb: GeomBuilder,
  mats: RigMaterials,
  width: number,
  height: number,
  depth: number,
  teethCount: number,
  vWedge: boolean,
  withHazard: boolean,
): THREE.Group {
  const g = new THREE.Group();
  if (vWedge) {
    for (const s of [-1, 1]) {
      const blade = gb.box(
        width * 0.56,
        height,
        depth * 0.24,
        mats.rust,
        s * width * 0.24,
        height * 0.42,
        -depth * 0.25,
        -0.42,
        -s * 0.34,
        0,
      );
      g.add(blade);
      if (withHazard) {
        g.add(
          gb.box(
            width * 0.54,
            height * 0.22,
            0.04,
            mats.hazard,
            s * width * 0.24,
            height * 0.14,
            -depth * 0.34,
            -0.42,
            -s * 0.34,
            0,
          ),
        );
      }
    }
  } else {
    g.add(gb.box(width, height, 0.12, mats.rust, 0, height * 0.45, -depth * 0.18, -0.35, 0, 0));
    if (withHazard) {
      g.add(gb.box(width * 0.96, height * 0.24, 0.04, mats.hazard, 0, height * 0.16, -depth * 0.29, -0.35, 0, 0));
    }
  }

  // Heavy top push bar & side gussets
  g.add(gb.box(width * 0.92, 0.08, 0.1, mats.steel, 0, height * 0.85, 0));
  for (const sx of [-0.36, 0.36]) {
    g.add(gb.box(0.08, height * 0.72, depth * 0.55, mats.steel, sx * width, height * 0.4, depth * 0.12));
  }

  // Forged ram spikes / rebar teeth
  for (let i = 0; i < teethCount; i++) {
    const t = teethCount === 1 ? 0 : i / (teethCount - 1) - 0.5;
    const x = t * width * 0.88;
    const zPush = vWedge ? -depth * (0.48 - Math.abs(t) * 0.38) : -depth * 0.38;
    const spikeLen = height * (0.62 + (1 - Math.abs(t)) * 0.28);
    g.add(
      gb.cone(
        0.048,
        spikeLen,
        6,
        i % 2 === 0 ? mats.chrome : mats.rust,
        x,
        height * (0.28 + (i % 2) * 0.36),
        zPush - spikeLen * 0.38,
        -Math.PI * 0.5 + 0.18,
        0,
        0,
      ),
    );
  }
  return g;
}

function buildExhaustStack(
  gb: GeomBuilder,
  mats: RigMaterials,
  height: number,
  radius: number,
  exhaustFlaps: THREE.Object3D[],
): THREE.Group {
  const g = new THREE.Group();
  g.add(gb.cyl(radius, radius * 1.05, height, 10, mats.chrome, 0, height * 0.5, 0));
  // Perforated heat shield sleeve
  g.add(gb.cyl(radius * 1.38, radius * 1.38, height * 0.56, 10, mats.rust, 0, height * 0.34, 0));
  // Clamps
  for (const ry of [0.16, 0.52, 0.62]) {
    g.add(gb.cyl(radius * 1.44, radius * 1.44, 0.04, 10, mats.steel, 0, height * ry, 0));
  }
  // Hinged rain flapper cap
  const flapPivot = new THREE.Group();
  flapPivot.position.set(0, height, radius * 0.9);
  const cap = gb.cyl(radius * 1.15, radius * 1.15, 0.022, 10, mats.steel, 0, 0.01, -radius * 0.9);
  flapPivot.add(cap);
  flapPivot.rotation.x = 0.25;
  g.add(flapPivot);
  exhaustFlaps.push(flapPivot);
  return g;
}

function buildNitroCone(
  gb: GeomBuilder,
  scale: number,
  nitroMaterials: THREE.MeshBasicMaterial[],
): THREE.Group {
  const g = new THREE.Group();
  const tex = getVehicleTextures();
  // HDR flame colors (toneMapped: false triggers crisp selective half-res bloom!)
  const outerMat = gb.trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 0.95, 0.18),
      transparent: true,
      opacity: 0,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const innerMat = gb.trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.4, 2.35, 3.0),
      transparent: true,
      opacity: 0,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  nitroMaterials.push(outerMat, innerMat);

  // Tight razor-sharp orange-blue afterburner cones (ZERO milky white fog smear!)
  const outer = new THREE.Mesh(gb.track(new THREE.ConeGeometry(0.11 * scale, 1.15 * scale, 10, 1, true)), outerMat);
  outer.rotation.x = Math.PI * 0.5;
  outer.position.z = 0.56 * scale;
  g.add(outer);

  const inner = new THREE.Mesh(gb.track(new THREE.ConeGeometry(0.055 * scale, 0.78 * scale, 8, 1, true)), innerMat);
  inner.rotation.x = Math.PI * 0.5;
  inner.position.z = 0.38 * scale;
  g.add(inner);

  const haloMat = gb.trackMat(
    new THREE.SpriteMaterial({
      map: tex.glowHaloMap,
      color: new THREE.Color(1.4, 0.68, 0.16),
      transparent: true,
      opacity: 0.28,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const halo = new THREE.Sprite(haloMat);
  halo.position.z = 0.14 * scale;
  halo.scale.setScalar(0.52 * scale);
  g.add(halo);

  g.visible = false;
  return g;
}

function buildFuelDrum(gb: GeomBuilder, mats: RigMaterials, r: number, len: number, horizontal: boolean): THREE.Group {
  const g = new THREE.Group();
  const rotZ = horizontal ? Math.PI * 0.5 : 0;
  g.add(gb.cyl(r, r, len, 12, mats.rust, 0, 0, 0, 0, 0, rotZ));
  for (const offset of [-0.36, 0, 0.36]) {
    const band = gb.cyl(r * 1.05, r * 1.05, len * 0.06, 12, mats.steel, horizontal ? offset * len : 0, horizontal ? 0 : offset * len, 0, 0, 0, rotZ);
    g.add(band);
  }
  return g;
}

function buildPennant(gb: GeomBuilder, mat: THREE.Material, len: number, h: number): THREE.Group {
  const pivot = new THREE.Group();
  // Subdivided pennant geometry (pinned at uv.x = 0, tapers toward tattered tail at uv.x = 1)
  const geom = gb.track(new THREE.PlaneGeometry(len, h, 10, 2));
  const pos = geom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) + len * 0.5) / Math.max(len, 1e-4);
    const taper = lerp(1.0, 0.22, u);
    const notch = u > 0.78 && Math.abs(pos.getY(i)) < h * 0.16 ? -len * 0.16 : 0;
    pos.setX(i, pos.getX(i) + len * 0.5 + notch);
    pos.setY(i, pos.getY(i) * taper);
  }
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, mat);
  // Trail toward +Z (backward)
  mesh.rotation.y = -Math.PI * 0.5;
  pivot.add(mesh);
  return pivot;
}

// ---------------------------------------------------------------------------
// 8 Unmistakable Mad-Max War Rig Builders
// ---------------------------------------------------------------------------

interface AssemblyContext {
  gb: GeomBuilder;
  mats: RigMaterials;
  dims: VehicleDimensions;
  chassis: THREE.Group;
  blowerPulleys: THREE.Object3D[];
  intakeFlaps: THREE.Object3D[];
  exhaustFlaps: THREE.Object3D[];
  beaconMeshes: THREE.Mesh[];
  pennants: THREE.Object3D[];
  exhaustAnchors: THREE.Vector3[];
  frontBumperAnchor: THREE.Vector3;
  engineAnchor: THREE.Vector3;
  bumperGroup: THREE.Group;
  turretGroup: THREE.Object3D | null;
}

function assembleInterceptorV8(ctx: AssemblyContext): void {
  const { gb, mats, dims, chassis, blowerPulleys, intakeFlaps, exhaustAnchors, bumperGroup } = ctx;
  const hw = dims.widthM * 0.5;
  const groundClear = dims.wheelRadiusM * 0.68;

  // Sculpted fastback coupe side profile (z from front -2.30 to rear +2.28)
  const profile: [number, number][] = [
    [-2.24, groundClear + 0.04],
    [-2.28, groundClear + 0.34],
    [-1.98, groundClear + 0.52],
    [-0.65, groundClear + 0.58],
    [-0.08, dims.heightM * 0.97],
    [0.92, dims.heightM * 0.95],
    [1.92, groundClear + 0.56],
    [2.26, groundClear + 0.52],
    [2.28, groundClear + 0.14],
    [-2.24, groundClear + 0.04],
  ];
  chassis.add(gb.extrudeSideProfile(profile, dims.widthM * 0.62, mats.paint, 0.02));

  // Raised flared wheel-arch brows (clean above tire top — zero wheel clipping!) & between-axle armor sills
  const tireTop = dims.wheelRadiusM * 2;
  for (const s of [-1, 1]) {
    chassis.add(gb.box(0.24, 0.1, 0.92, mats.paintTrim, s * (hw - 0.12), tireTop + 0.08, 1.37));
    chassis.add(gb.box(0.2, 0.09, 0.88, mats.paintTrim, s * (hw - 0.13), tireTop + 0.06, -1.37));
    // Armor door side panels & welded bars strictly between axles
    chassis.add(gb.box(0.1, 0.36, 1.66, mats.steel, s * (hw - 0.12), groundClear + 0.34, 0));
    // Dual side-exit zoomie exhaust pipes
    for (const zOff of [-0.42, 0.02]) {
      chassis.add(gb.cyl(0.042, 0.048, 0.82, 8, mats.chrome, s * (hw - 0.02), groundClear + 0.12, zOff, Math.PI * 0.5, s * 0.14, 0));
    }
    exhaustAnchors.push(new THREE.Vector3(s * (hw - 0.04), groundClear + 0.12, 0.42));
  }

  // Windshield armored mesh frame + visor + rear louvered armor slats
  chassis.add(gb.box(dims.widthM * 0.78, 0.38, 0.08, mats.glass, 0, groundClear + 0.76, -0.4, 0.58, 0, 0));
  for (let i = -3; i <= 3; i++) {
    chassis.add(gb.box(0.025, 0.36, 0.03, mats.steel, i * 0.2, groundClear + 0.76, -0.45, 0.58, 0, 0));
  }
  for (let i = 0; i < 6; i++) {
    chassis.add(
      gb.box(dims.widthM * 0.72, 0.032, 0.16, mats.darkChassis, 0, dims.heightM * 0.9 - i * 0.075, 1.0 + i * 0.16, 0.25, 0, 0),
    );
  }

  // Massive exposed chrome V8 supercharger blower!
  const blower = buildSuperchargerBlower(gb, mats, 1.05, blowerPulleys, intakeFlaps);
  blower.position.set(0, groundClear + 0.56, -1.36);
  chassis.add(blower);
  ctx.engineAnchor.set(0, groundClear + 0.65, -1.4);

  // Twin rear exposed fuel drums strapped in fastback trunk
  for (const s of [-0.36, 0.36]) {
    const drum = buildFuelDrum(gb, mats, 0.22, 0.72, false);
    drum.position.set(s, groundClear + 0.62, 1.62);
    drum.rotation.x = -0.18;
    chassis.add(drum);
  }
  // Ducktail lip spoiler
  chassis.add(gb.box(dims.widthM * 0.88, 0.18, 0.16, mats.rust, 0, groundClear + 0.64, 2.22, -0.35, 0, 0));

  // Roof twin hooded floodlights & roll-cage crossbar
  for (const s of [-0.32, 0.32]) {
    chassis.add(gb.cyl(0.095, 0.11, 0.16, 10, mats.darkChassis, s, dims.heightM + 0.04, 0.16, Math.PI * 0.5, 0, 0));
    chassis.add(gb.cyl(0.08, 0.08, 0.03, 10, mats.headlight, s, dims.heightM + 0.04, 0.07, Math.PI * 0.5, 0, 0));
  }

  // Front hooded twin round amber headlights & recessed multi-element ruby taillights
  chassis.add(gb.box(dims.widthM * 0.66, 0.28, 0.08, mats.darkChassis, 0, groundClear + 0.34, -2.26));
  // Rear dark iron taillight fascia bar & recessed twin-lens clusters
  chassis.add(gb.box(dims.widthM * 0.68, 0.24, 0.08, mats.darkChassis, 0, groundClear + 0.36, 2.26));
  chassis.add(gb.box(0.32, 0.1, 0.05, mats.steel, 0, groundClear + 0.33, 2.29));
  for (const s of [-1, 1]) {
    chassis.add(gb.cyl(0.11, 0.12, 0.1, 12, mats.chrome, s * 0.54, groundClear + 0.36, -2.28, Math.PI * 0.5, 0, 0));
    chassis.add(gb.cyl(0.092, 0.092, 0.03, 12, mats.headlight, s * 0.54, groundClear + 0.36, -2.32, Math.PI * 0.5, 0, 0));
    // Twin circular ruby lenses inside chrome bezel housing
    chassis.add(gb.box(0.38, 0.14, 0.04, mats.steel, s * 0.44, groundClear + 0.37, 2.29));
    for (const lo of [-0.09, 0.09]) {
      chassis.add(gb.cyl(0.052, 0.056, 0.04, 12, mats.taillight, s * 0.44 + lo, groundClear + 0.37, 2.31, Math.PI * 0.5, 0, 0));
      chassis.add(gb.cyl(0.028, 0.028, 0.045, 10, mats.brakeLight, s * 0.44 + lo, groundClear + 0.37, 2.315, Math.PI * 0.5, 0, 0));
    }
  }

  // Spiked steel push-bar bumper
  bumperGroup.position.set(0, groundClear + 0.02, -2.3);
  bumperGroup.add(buildSpikedPlow(gb, mats, dims.widthM * 0.96, 0.42, 0.5, 5, false, false));
  ctx.frontBumperAnchor.set(0, groundClear + 0.28, -2.55);

  // Rear twin nitro tips
  exhaustAnchors.push(
    new THREE.Vector3(-0.46, groundClear + 0.14, 2.26),
    new THREE.Vector3(0.46, groundClear + 0.14, 2.26),
  );
  chassis.add(gb.cyl(0.058, 0.064, 0.36, 10, mats.chrome, -0.46, groundClear + 0.14, 2.15, Math.PI * 0.5, 0, 0));
  chassis.add(gb.cyl(0.058, 0.064, 0.36, 10, mats.chrome, 0.46, groundClear + 0.14, 2.15, Math.PI * 0.5, 0, 0));
}

function assembleDuneRipper(ctx: AssemblyContext): void {
  const { gb, mats, dims, chassis, pennants, exhaustAnchors, bumperGroup } = ctx;
  const groundClear = dims.wheelRadiusM * 0.85;
  const hw = dims.widthM * 0.42;

  // Skid pan floor & pointed aluminum wedge nose
  chassis.add(gb.box(1.12, 0.08, 2.65, mats.steel, 0, groundClear + 0.02, 0.1));
  const nosePts: [number, number][] = [
    [-2.02, groundClear + 0.14],
    [-1.4, groundClear + 0.48],
    [-0.5, groundClear + 0.54],
    [-0.5, groundClear + 0.06],
    [-1.92, groundClear + 0.04],
  ];
  chassis.add(gb.extrudeSideProfile(nosePts, 0.94, mats.paint, 0.02));

  // Bucket seat + dashboard + steering wheel
  chassis.add(gb.box(0.52, 0.14, 0.56, mats.darkChassis, 0, groundClear + 0.18, 0.25));
  chassis.add(gb.box(0.52, 0.64, 0.12, mats.darkChassis, 0, groundClear + 0.5, 0.48, -0.22, 0, 0));
  chassis.add(gb.cyl(0.14, 0.14, 0.035, 10, mats.tire, 0, groundClear + 0.58, -0.28, 0.4, 0, 0));

  // Open tubular spaceframe roll-cage!
  const r = 0.038;
  const p = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const cagePairs: [THREE.Vector3, THREE.Vector3][] = [
    // Left & right main roof rails
    [p(-0.48, groundClear + 0.5, -0.82), p(-0.46, dims.heightM, -0.05)],
    [p(0.48, groundClear + 0.5, -0.82), p(0.46, dims.heightM, -0.05)],
    [p(-0.46, dims.heightM, -0.05), p(-0.48, dims.heightM - 0.04, 0.78)],
    [p(0.46, dims.heightM, -0.05), p(0.48, dims.heightM - 0.04, 0.78)],
    // Rear engine bay diagonal stays
    [p(-0.48, dims.heightM - 0.04, 0.78), p(-0.56, groundClear + 0.34, 1.88)],
    [p(0.48, dims.heightM - 0.04, 0.78), p(0.56, groundClear + 0.34, 1.88)],
    // Lower side rails
    [p(-0.58, groundClear + 0.1, -1.2), p(-0.58, groundClear + 0.14, 1.82)],
    [p(0.58, groundClear + 0.1, -1.2), p(0.58, groundClear + 0.14, 1.82)],
    // Crossbars & roof X
    [p(-0.46, dims.heightM, -0.05), p(0.46, dims.heightM, -0.05)],
    [p(-0.48, dims.heightM - 0.04, 0.78), p(0.48, dims.heightM - 0.04, 0.78)],
    [p(-0.46, dims.heightM, -0.05), p(0.48, dims.heightM - 0.04, 0.78)],
    [p(0.46, dims.heightM, -0.05), p(-0.48, dims.heightM - 0.04, 0.78)],
    [p(-0.56, groundClear + 0.34, 1.88), p(0.56, groundClear + 0.34, 1.88)],
  ];
  for (const [a, b] of cagePairs) {
    chassis.add(gb.strut(a, b, r, mats.paintTrim, 7));
  }

  // Exposed double-wishbone suspension arms & orange coilover springs!
  for (const zAx of [-dims.wheelbaseM * 0.5, dims.wheelbaseM * 0.5]) {
    for (const s of [-1, 1]) {
      chassis.add(gb.strut(p(s * 0.44, groundClear + 0.08, zAx - 0.22), p(s * (hw + 0.12), dims.wheelRadiusM, zAx), 0.026, mats.steel, 6));
      chassis.add(gb.strut(p(s * 0.44, groundClear + 0.08, zAx + 0.22), p(s * (hw + 0.12), dims.wheelRadiusM, zAx), 0.026, mats.steel, 6));
      chassis.add(gb.strut(p(s * 0.42, groundClear + 0.48, zAx), p(s * (hw + 0.04), dims.wheelRadiusM + 0.08, zAx), 0.045, mats.coilOrange, 8));
    }
  }

  // Rear exposed twin-turbo V6 block & dual exhaust horns
  chassis.add(gb.box(0.72, 0.48, 0.88, mats.steel, 0, groundClear + 0.36, 1.25));
  for (const s of [-0.26, 0.26]) {
    chassis.add(gb.cyl(0.06, 0.07, 0.62, 8, mats.chrome, s * 1.4, groundClear + 0.62, 1.72, Math.PI * 0.42, s * 0.25, 0));
    exhaustAnchors.push(new THREE.Vector3(s * 1.5, groundClear + 0.66, 2.0));
  }
  ctx.engineAnchor.set(0, groundClear + 0.6, 1.25);

  // Diagonal rear spare tire
  const spare = gb.cyl(0.36, 0.36, 0.22, 14, mats.tire, 0, groundClear + 0.84, 1.15, -0.58, 0, 0);
  chassis.add(spare);

  // High-mount 4-pod lightbar
  chassis.add(gb.box(0.92, 0.06, 0.08, mats.darkChassis, 0, dims.heightM + 0.05, -0.05));
  for (const ox of [-0.34, -0.11, 0.11, 0.34]) {
    chassis.add(gb.cyl(0.07, 0.07, 0.06, 8, mats.headlight, ox, dims.heightM + 0.1, -0.08, Math.PI * 0.5, 0, 0));
  }

  // Tall whip antenna with fluttering tattered red pennant
  chassis.add(gb.cyl(0.012, 0.02, 1.55, 6, mats.chrome, 0.5, groundClear + 1.12, 1.78));
  const pen = buildPennant(gb, mats.pennant, 0.68, 0.22);
  pen.position.set(0.5, groundClear + 1.82, 1.78);
  chassis.add(pen);
  pennants.push(pen);

  // Front nudge bar & twin lights
  for (const s of [-0.32, 0.32]) {
    chassis.add(gb.cyl(0.09, 0.09, 0.08, 10, mats.headlight, s, groundClear + 0.38, -1.68, Math.PI * 0.5, 0, 0));
    chassis.add(gb.box(0.18, 0.08, 0.04, mats.taillight, s * 1.4, groundClear + 0.44, 1.9));
  }
  bumperGroup.position.set(0, groundClear + 0.05, -1.96);
  bumperGroup.add(buildSpikedPlow(gb, mats, 1.24, 0.32, 0.42, 3, true, false));
  ctx.frontBumperAnchor.set(0, groundClear + 0.24, -2.2);
}

function assembleTwinAxleMuscle(ctx: AssemblyContext): void {
  const { gb, mats, dims, chassis, blowerPulleys, intakeFlaps, exhaustFlaps, exhaustAnchors, bumperGroup } = ctx;
  const hw = dims.widthM * 0.5;
  const gc = dims.wheelRadiusM * 0.7;

  // Brutalist chopped muscle body silhouette
  const profile: [number, number][] = [
    [-2.38, gc + 0.04],
    [-2.42, gc + 0.44],
    [-0.56, gc + 0.56],
    [-0.08, dims.heightM * 0.98],
    [0.88, dims.heightM * 0.96],
    [1.46, gc + 0.58],
    [2.42, gc + 0.56],
    [2.44, gc + 0.14],
    [-2.38, gc + 0.04],
  ];
  chassis.add(gb.extrudeSideProfile(profile, dims.widthM * 0.64, mats.paint, 0.03));

  // Raised bolted fender brows clear above twin rear axles + front tires
  const tireTop = dims.wheelRadiusM * 2;
  for (const s of [-1, 1]) {
    chassis.add(gb.box(0.28, 0.14, 1.88, mats.corrugated, s * (hw - 0.13), tireTop + 0.04, 1.05));
    chassis.add(gb.box(0.24, 0.12, 0.94, mats.steel, s * (hw - 0.14), tireTop + 0.03, -1.43));
    // Side-skirt armor studs between axles
    chassis.add(gb.box(0.12, 0.3, 1.24, mats.darkChassis, s * (hw - 0.18), gc + 0.22, -0.35));
    for (let z = -0.7; z <= 0.1; z += 0.28) {
      chassis.add(gb.cone(0.04, 0.14, 5, mats.chrome, s * (hw - 0.04), gc + 0.22, z, 0, 0, s < 0 ? Math.PI * 0.5 : -Math.PI * 0.5));
    }
    // Quad upright exhaust stacks flanking cab doors!
    for (const zo of [0.68, 0.92]) {
      const stack = buildExhaustStack(gb, mats, dims.heightM * 0.82, 0.055, exhaustFlaps);
      stack.position.set(s * (hw - 0.04), gc + 0.26, zo);
      chassis.add(stack);
    }
    exhaustAnchors.push(new THREE.Vector3(s * (hw - 0.04), dims.heightM + 0.06, 0.8));
    exhaustAnchors.push(new THREE.Vector3(s * 0.52, gc + 0.16, 2.42));
  }

  // Twin vertical chrome blower scoops!
  for (const sx of [-0.26, 0.26]) {
    const scoop = buildSuperchargerBlower(gb, mats, 0.88, blowerPulleys, intakeFlaps);
    scoop.position.set(sx, gc + 0.56, -1.45);
    chassis.add(scoop);
  }
  ctx.engineAnchor.set(0, gc + 0.66, -1.45);

  // Chopped gun-slit windshield & armor bars
  chassis.add(gb.box(dims.widthM * 0.78, 0.26, 0.08, mats.glass, 0, gc + 0.78, -0.35, 0.45, 0, 0));
  chassis.add(gb.box(dims.widthM * 0.82, 0.08, 0.16, mats.rust, 0, gc + 0.92, -0.36));

  // Headlights / taillights
  for (const s of [-0.62, 0.62]) {
    chassis.add(gb.box(0.32, 0.14, 0.06, mats.headlight, s, gc + 0.4, -2.42));
    chassis.add(gb.box(0.46, 0.12, 0.05, mats.taillight, s, gc + 0.42, 2.43));
  }

  // Brutal rebar wedge plow
  bumperGroup.position.set(0, gc, -2.44);
  bumperGroup.add(buildSpikedPlow(gb, mats, dims.widthM * 1.08, 0.54, 0.72, 7, true, true));
  ctx.frontBumperAnchor.set(0, gc + 0.28, -2.85);
}

function assembleEuroRallyScrapper(ctx: AssemblyContext): void {
  const { gb, mats, dims, chassis, exhaustAnchors, bumperGroup } = ctx;
  const hw = dims.widthM * 0.5;
  const gc = dims.wheelRadiusM * 0.8;

  // Compact boxy Group-B inspired rally hatchback silhouette
  const profile: [number, number][] = [
    [-2.06, gc + 0.06],
    [-2.08, gc + 0.4],
    [-1.08, gc + 0.52],
    [-0.58, dims.heightM * 0.98],
    [1.42, dims.heightM * 0.97],
    [2.05, gc + 0.52],
    [2.08, gc + 0.14],
    [-2.06, gc + 0.06],
  ];
  chassis.add(gb.extrudeSideProfile(profile, dims.widthM * 0.64, mats.paint, 0.03));

  // Bold weathered racing stripe band over hood & roof
  chassis.add(gb.box(0.68, 0.02, 1.02, mats.rallyStripe, 0, gc + 0.54, -1.52, 0.1, 0, 0));
  chassis.add(gb.box(0.68, 0.02, 1.88, mats.rallyStripe, 0, dims.heightM + 0.015, 0.42));

  // Raised wide box-fender brows (clear above tire top!) + jagged mudflaps behind tires
  const tireTop = dims.wheelRadiusM * 2;
  for (const s of [-1, 1]) {
    chassis.add(gb.box(0.24, 0.12, 0.88, mats.paintTrim, s * (hw - 0.11), tireTop + 0.03, -1.29));
    chassis.add(gb.box(0.26, 0.12, 0.9, mats.paintTrim, s * (hw - 0.11), tireTop + 0.03, 1.29));
    // Door protection bars strictly between axles
    chassis.add(gb.box(0.08, 0.1, 1.48, mats.steel, s * (hw - 0.08), gc + 0.3, 0));
    // Jagged rally mudflaps
    chassis.add(gb.box(0.28, 0.28, 0.03, mats.coilOrange, s * (dims.trackWidthM * 0.5), gc + 0.04, -0.82, 0.15, 0, 0));
    chassis.add(gb.box(0.28, 0.3, 0.03, mats.coilOrange, s * (dims.trackWidthM * 0.5), gc + 0.04, 1.72, 0.18, 0, 0));
  }

  // Windshield + rear tailgate rally spoiler
  chassis.add(gb.box(dims.widthM * 0.74, 0.38, 0.07, mats.glass, 0, gc + 0.78, -0.84, 0.54, 0, 0));
  chassis.add(gb.box(dims.widthM * 0.86, 0.08, 0.34, mats.darkChassis, 0, dims.heightM + 0.08, 1.64, -0.22, 0, 0));
  for (const s of [-0.52, 0.52]) {
    chassis.add(gb.box(0.05, 0.24, 0.22, mats.steel, s, dims.heightM - 0.02, 1.6));
  }

  // Roof expedition rack with spare tire & fuel jerry cans!
  chassis.add(gb.box(1.18, 0.06, 1.48, mats.darkChassis, 0, dims.heightM + 0.06, 0.32));
  chassis.add(gb.cyl(0.34, 0.34, 0.2, 14, mats.tire, -0.18, dims.heightM + 0.18, 0.52));
  chassis.add(gb.box(0.24, 0.22, 0.38, mats.coilOrange, 0.38, dims.heightM + 0.18, 0.24));
  chassis.add(gb.box(0.24, 0.22, 0.38, mats.rust, 0.38, dims.heightM + 0.18, 0.7));
  // Roof intake snorkel
  chassis.add(gb.box(0.28, 0.14, 0.34, mats.paintTrim, 0, dims.heightM + 0.08, -0.35));

  // Signature quad rally fog pods on hood!
  chassis.add(gb.box(1.06, 0.06, 0.12, mats.darkChassis, 0, gc + 0.44, -2.02));
  for (const ox of [-0.39, -0.14, 0.14, 0.39]) {
    chassis.add(gb.cyl(0.095, 0.105, 0.12, 12, mats.darkChassis, ox, gc + 0.54, -2.0, Math.PI * 0.5, 0, 0));
    chassis.add(gb.cyl(0.08, 0.08, 0.03, 12, mats.headlight, ox, gc + 0.54, -2.05, Math.PI * 0.5, 0, 0));
  }
  for (const s of [-0.58, 0.58]) {
    chassis.add(gb.box(0.32, 0.14, 0.06, mats.headlight, s, gc + 0.38, -2.06));
    chassis.add(gb.box(0.22, 0.34, 0.06, mats.taillight, s * 1.15, gc + 0.46, 2.04));
  }

  // Front bash skid plate & tow hooks
  bumperGroup.position.set(0, gc, -2.08);
  bumperGroup.add(buildSpikedPlow(gb, mats, 1.56, 0.34, 0.34, 3, false, true));
  ctx.frontBumperAnchor.set(0, gc + 0.2, -2.28);
  ctx.engineAnchor.set(0, gc + 0.56, -1.4);
  exhaustAnchors.push(new THREE.Vector3(-0.42, gc + 0.12, 2.06), new THREE.Vector3(0.42, gc + 0.12, 2.06));
}

function assembleWarHauler(ctx: AssemblyContext): void {
  const { gb, mats, dims, chassis, exhaustFlaps, beaconMeshes, exhaustAnchors, bumperGroup } = ctx;
  const hw = dims.widthM * 0.5;
  const gc = dims.wheelRadiusM * 0.92;

  // Heavy chassis frame rails
  chassis.add(gb.box(dims.widthM * 0.58, 0.32, dims.lengthM * 0.92, mats.darkChassis, 0, gc + 0.12, 0));

  // Long muscular truck nose
  chassis.add(gb.box(dims.widthM * 0.68, 0.96, 2.02, mats.paint, 0, gc + 0.72, -1.92));
  chassis.add(gb.box(dims.widthM * 0.58, 0.72, 0.12, mats.darkChassis, 0, gc + 0.72, -2.94));
  // Armored grill slats
  for (let i = -4; i <= 4; i++) {
    chassis.add(gb.box(0.06, 0.64, 0.08, mats.steel, i * 0.14, gc + 0.72, -2.98));
  }

  // Towering armored cab with corrugated window shutters
  chassis.add(gb.box(dims.widthM * 0.84, 1.38, 1.72, mats.paint, 0, gc + 1.24, -0.22));
  chassis.add(gb.box(dims.widthM * 0.72, 0.42, 0.08, mats.glass, 0, gc + 1.48, -1.08));
  chassis.add(gb.box(dims.widthM * 0.76, 0.16, 0.24, mats.corrugated, 0, gc + 1.66, -1.16, 0.24, 0, 0));
  for (let i = -2; i <= 2; i++) {
    chassis.add(gb.box(0.05, 0.42, 0.06, mats.rust, i * 0.34, gc + 1.48, -1.13));
  }

  // Dual vertical diesel exhaust stacks behind cab
  for (const s of [-1, 1]) {
    const stack = buildExhaustStack(gb, mats, dims.heightM * 0.92, 0.088, exhaustFlaps);
    stack.position.set(s * (hw - 0.18), gc + 0.32, 0.78);
    chassis.add(stack);
    exhaustAnchors.push(new THREE.Vector3(s * (hw - 0.18), dims.heightM + 0.12, 0.78));

    // Side armored fuel step tanks between axles & raised fender brows above tandem rear wheels
    chassis.add(gb.cyl(0.28, 0.28, 1.42, 10, mats.rust, s * (hw - 0.32), gc + 0.24, -0.1, Math.PI * 0.5, 0, 0));
    chassis.add(gb.box(0.32, 0.16, 2.58, mats.corrugated, s * (hw - 0.18), dims.wheelRadiusM * 2 + 0.12, 1.45));
  }

  // Massive pressurized rear tanker fuel drum bay!
  chassis.add(gb.box(dims.widthM * 0.92, 0.24, 2.48, mats.steel, 0, gc + 0.42, 1.72));
  const mainTank = buildFuelDrum(gb, mats, 0.82, 2.28, true);
  mainTank.rotation.y = Math.PI * 0.5;
  mainTank.position.set(0, gc + 1.24, 1.74);
  chassis.add(mainTank);
  // Hazard stripe saddle band around tank
  chassis.add(gb.cyl(0.84, 0.84, 0.34, 14, mats.hazard, 0, gc + 1.24, 1.74, Math.PI * 0.5, 0, 0));

  // Roof amber strobe beacon + twin air horns
  const beacon = new THREE.Mesh(gb.track(new THREE.CylinderGeometry(0.11, 0.14, 0.2, 10)), mats.beacon);
  beacon.position.set(0, dims.heightM + 0.04, -0.2);
  chassis.add(beacon);
  beaconMeshes.push(beacon);

  // Headlights & taillights
  for (const s of [-0.78, 0.78]) {
    chassis.add(gb.cyl(0.14, 0.15, 0.12, 10, mats.headlight, s, gc + 0.64, -2.96, Math.PI * 0.5, 0, 0));
    chassis.add(gb.box(0.42, 0.18, 0.08, mats.taillight, s, gc + 0.42, 2.98));
  }

  // Massive cowcatcher wedge ram plow
  bumperGroup.position.set(0, gc - 0.04, -2.96);
  bumperGroup.add(buildSpikedPlow(gb, mats, dims.widthM * 1.06, 0.86, 0.88, 7, true, true));
  ctx.frontBumperAnchor.set(0, gc + 0.34, -3.45);
  ctx.engineAnchor.set(0, gc + 0.95, -2.1);
}

function assembleAutobahnInterceptor(ctx: AssemblyContext): void {
  const { gb, mats, dims, chassis, exhaustAnchors, bumperGroup } = ctx;
  const hw = dims.widthM * 0.5;
  const gc = dims.wheelRadiusM * 0.62;

  // Razor-low European wedge grand-tourer silhouette
  const profile: [number, number][] = [
    [-2.34, gc + 0.02],
    [-2.38, gc + 0.24],
    [-1.4, gc + 0.48],
    [-0.4, dims.heightM * 0.98],
    [0.65, dims.heightM * 0.94],
    [1.82, gc + 0.58],
    [2.34, gc + 0.48],
    [2.36, gc + 0.08],
    [-2.34, gc + 0.02],
  ];
  chassis.add(gb.extrudeSideProfile(profile, dims.widthM * 0.62, mats.paint, 0.02));

  // Signature burnt-orange Autobahn racing stripe running nose to diffuser
  chassis.add(gb.box(0.42, 0.025, 1.56, mats.rallyStripe, 0, gc + 0.41, -1.55, 0.19, 0, 0));
  chassis.add(gb.box(0.42, 0.025, 1.15, mats.rallyStripe, 0, dims.heightM * 0.99, 0.12));

  // Shark-fin center stabilizer + raised wheel-arch brows + brutalist louvers on rear engine deck
  const tireTop = dims.wheelRadiusM * 2;
  chassis.add(gb.box(0.05, 0.3, 1.18, mats.steel, 0, dims.heightM * 0.88, 1.24, -0.25, 0, 0));
  for (let i = 0; i < 6; i++) {
    chassis.add(gb.box(1.12, 0.032, 0.15, mats.darkChassis, 0, dims.heightM * 0.84 - i * 0.055, 0.92 + i * 0.16, 0.2, 0, 0));
  }
  for (const s of [-1, 1]) {
    chassis.add(gb.box(0.24, 0.11, 0.86, mats.paintTrim, s * (hw - 0.11), tireTop + 0.03, 1.39));
    chassis.add(gb.box(0.2, 0.1, 0.84, mats.paintTrim, s * (hw - 0.12), tireTop + 0.02, -1.39));
    // Side intake aero blades strictly between axles
    chassis.add(gb.box(0.16, 0.28, 1.62, mats.darkChassis, s * (hw - 0.14), gc + 0.26, 0));
  }

  // Windshield visor
  chassis.add(gb.box(dims.widthM * 0.78, 0.34, 0.07, mats.glass, 0, gc + 0.68, -0.78, 0.78, 0, 0));

  // Massive bolted GT rear wing & split rear diffuser!
  chassis.add(gb.box(dims.widthM * 1.06, 0.065, 0.42, mats.darkChassis, 0, dims.heightM + 0.06, 2.02, -0.14, 0, 0));
  for (const s of [-1, 1]) {
    chassis.add(gb.box(0.05, 0.26, 0.46, mats.coilOrange, s * (hw * 1.04), dims.heightM + 0.08, 2.02));
    chassis.add(gb.box(0.05, 0.44, 0.24, mats.steel, s * 0.5, gc + 0.78, 1.98, 0.12, 0, 0));
  }
  for (let i = -3; i <= 3; i++) {
    chassis.add(gb.box(0.03, 0.24, 0.32, mats.darkChassis, i * 0.22, gc + 0.14, 2.24));
  }

  // Recessed razor-slit headlights & full-width taillight blade
  for (const s of [-0.62, 0.62]) {
    chassis.add(gb.box(0.46, 0.065, 0.06, mats.headlight, s, gc + 0.26, -2.36));
  }
  chassis.add(gb.box(dims.widthM * 0.86, 0.065, 0.06, mats.taillight, 0, gc + 0.42, 2.36));

  // Center-high quad titanium exhausts
  for (const ox of [-0.28, -0.1, 0.1, 0.28]) {
    chassis.add(gb.cyl(0.048, 0.052, 0.28, 10, mats.chrome, ox, gc + 0.32, 2.28, Math.PI * 0.5, 0, 0));
  }
  exhaustAnchors.push(new THREE.Vector3(-0.2, gc + 0.32, 2.4), new THREE.Vector3(0.2, gc + 0.32, 2.4));

  // Low tungsten splitter ram edge
  bumperGroup.position.set(0, gc - 0.02, -2.36);
  bumperGroup.add(gb.box(dims.widthM * 0.98, 0.08, 0.36, mats.steel, 0, 0.06, -0.08));
  bumperGroup.add(gb.box(dims.widthM * 0.86, 0.04, 0.18, mats.coilOrange, 0, 0.02, -0.22));
  ctx.frontBumperAnchor.set(0, gc + 0.16, -2.55);
  ctx.engineAnchor.set(0, gc + 0.52, 1.0);
}

function assembleKalaBhairav(ctx: AssemblyContext): void {
  const { gb, mats, dims, chassis, exhaustFlaps, beaconMeshes, pennants, exhaustAnchors, bumperGroup } = ctx;
  const hw = dims.widthM * 0.5;
  const gc = dims.wheelRadiusM * 0.82;

  // Commanding Indian desert/monsoon armored SUV-muscle silhouette
  const profile: [number, number][] = [
    [-2.34, gc + 0.06],
    [-2.38, gc + 0.58],
    [-0.96, gc + 0.7],
    [-0.36, dims.heightM * 0.98],
    [1.68, dims.heightM * 0.98],
    [2.32, gc + 0.72],
    [2.38, gc + 0.16],
    [-2.34, gc + 0.06],
  ];
  chassis.add(gb.extrudeSideProfile(profile, dims.widthM * 0.64, mats.paint, 0.035));

  // Unmistakable tri-tone vermilion / saffron-ochre / brass talisman filigree side & front bands!
  const tireTop = dims.wheelRadiusM * 2;
  for (const s of [-1, 1]) {
    chassis.add(gb.box(0.06, 0.28, 1.82, mats.kalaTrim, s * (hw - 0.34), gc + 0.44, 0));
    // Raised bolted wide fender brows clear above knobby tires (zero clipping!)
    chassis.add(gb.box(0.28, 0.14, 0.98, mats.paintTrim, s * (hw - 0.12), tireTop + 0.05, -1.42));
    chassis.add(gb.box(0.3, 0.14, 1.02, mats.paintTrim, s * (hw - 0.12), tireTop + 0.05, 1.42));
    // Brass corner rivet strips on brows + side armored running board between axles
    chassis.add(gb.box(0.08, 0.06, 1.0, mats.brass, s * (hw - 0.02), tireTop + 0.11, 1.42));
    chassis.add(gb.box(0.18, 0.12, 1.72, mats.darkChassis, s * (hw - 0.2), gc + 0.14, 0));
    // Arched monsoon desert snorkel intakes along A-pillars
    chassis.add(gb.cyl(0.055, 0.06, 0.92, 8, mats.brass, s * (hw - 0.18), gc + 1.02, -0.78, 0.25, 0, 0));
    chassis.add(gb.box(0.16, 0.14, 0.24, mats.darkChassis, s * (hw - 0.18), dims.heightM + 0.02, -0.62));
    // Stacked twin rear exhaust pipes with brass heat collars
    const stack = buildExhaustStack(gb, mats, dims.heightM * 0.72, 0.072, exhaustFlaps);
    stack.position.set(s * (hw - 0.2), gc + 0.42, 1.98);
    chassis.add(stack);
    exhaustAnchors.push(new THREE.Vector3(s * (hw - 0.2), dims.heightM + 0.08, 1.98));

    // Trailing festive-tattered monsoon mud pennants
    const pen = buildPennant(gb, mats.pennant, 0.75, 0.2);
    pen.position.set(s * (hw - 0.28), dims.heightM + 0.08, 1.65);
    chassis.add(pen);
    pennants.push(pen);
  }
  chassis.add(gb.box(dims.widthM * 0.68, 0.22, 0.06, mats.kalaTrim, 0, gc + 0.48, -2.4));

  // Roof tarp battle rack laden with chained drums & blazing amber roof beacons!
  chassis.add(gb.box(1.42, 0.1, 1.72, mats.darkChassis, 0, dims.heightM + 0.06, 0.62));
  const drum = buildFuelDrum(gb, mats, 0.28, 1.24, true);
  drum.position.set(0, dims.heightM + 0.34, 0.88);
  chassis.add(drum);
  chassis.add(gb.box(1.22, 0.22, 0.64, mats.coilOrange, 0, dims.heightM + 0.2, 0.14));
  for (const s of [-0.58, 0.58]) {
    const b = new THREE.Mesh(gb.track(new THREE.CylinderGeometry(0.09, 0.12, 0.18, 10)), mats.beacon);
    b.position.set(s, dims.heightM + 0.18, -0.2);
    chassis.add(b);
    beaconMeshes.push(b);
  }

  // Windshield armored visor & brass grill
  chassis.add(gb.box(dims.widthM * 0.72, 0.34, 0.08, mats.glass, 0, gc + 0.92, -0.68, 0.35, 0, 0));
  for (const s of [-0.66, 0.66]) {
    chassis.add(gb.cyl(0.13, 0.14, 0.12, 10, mats.brass, s, gc + 0.5, -2.38, Math.PI * 0.5, 0, 0));
    chassis.add(gb.cyl(0.11, 0.11, 0.03, 10, mats.headlight, s, gc + 0.5, -2.43, Math.PI * 0.5, 0, 0));
    chassis.add(gb.box(0.42, 0.18, 0.06, mats.taillight, s * 0.96, gc + 0.5, 2.38));
  }

  // Iconic swept twin bull-horn forged ram tusks!
  bumperGroup.position.set(0, gc + 0.04, -2.38);
  bumperGroup.add(buildSpikedPlow(gb, mats, dims.widthM * 1.0, 0.48, 0.52, 5, true, false));
  for (const s of [-1, 1]) {
    const hornBase = new THREE.Vector3(s * 0.76, 0.24, -0.28);
    const hornMid = new THREE.Vector3(s * 1.12, 0.42, -0.68);
    const hornTip = new THREE.Vector3(s * 0.88, 0.72, -1.04);
    bumperGroup.add(gb.strut(hornBase, hornMid, 0.085, mats.brass, 8));
    bumperGroup.add(gb.strut(hornMid, hornTip, 0.055, mats.chrome, 8));
  }
  ctx.frontBumperAnchor.set(0, gc + 0.35, -2.95);
  ctx.engineAnchor.set(0, gc + 0.74, -1.65);
}

function assembleWastelandBehemoth(ctx: AssemblyContext): void {
  const { gb, mats, dims, chassis, exhaustFlaps, beaconMeshes, exhaustAnchors, bumperGroup } = ctx;
  const hw = dims.widthM * 0.5;
  const gc = dims.wheelRadiusM * 0.95;

  // Colossal armored chassis spine
  chassis.add(gb.box(dims.widthM * 0.68, 0.42, dims.lengthM * 0.94, mats.darkChassis, 0, gc + 0.14, 0));

  // Long armored fortress hood + menacing molten furnace grill!
  chassis.add(gb.box(dims.widthM * 0.74, 1.18, 2.1, mats.paint, 0, gc + 0.88, -2.18));
  chassis.add(gb.box(dims.widthM * 0.62, 0.82, 0.1, mats.furnace, 0, gc + 0.84, -3.22));
  for (let i = -5; i <= 5; i++) {
    chassis.add(gb.box(0.06, 0.86, 0.1, mats.rust, i * 0.14, gc + 0.84, -3.26));
  }

  // Double-height armored Warlord fortress cab
  chassis.add(gb.box(dims.widthM * 0.88, 1.66, 2.15, mats.paint, 0, gc + 1.46, -0.35));
  chassis.add(gb.box(dims.widthM * 0.92, 0.14, 2.22, mats.steel, 0, gc + 2.24, -0.35));
  // Slit gun-port armored windshield visor
  chassis.add(gb.box(dims.widthM * 0.78, 0.24, 0.08, mats.glass, 0, gc + 1.72, -1.43));
  chassis.add(gb.box(dims.widthM * 0.82, 0.14, 0.34, mats.rust, 0, gc + 1.9, -1.52, 0.32, 0, 0));

  // Jagged dorsal spine armor plates sweeping across roof & rear deck!
  for (let i = 0; i < 6; i++) {
    chassis.add(
      gb.cone(
        0.2,
        0.48,
        4,
        i % 2 === 0 ? mats.rust : mats.steel,
        0,
        dims.heightM * 0.88 + (i < 2 ? 0.28 : 0.08 - i * 0.06),
        -0.95 + i * 0.72,
        -0.38,
        0,
        0,
      ),
    );
  }

  // Side flame-brazier iron cages + colossal quad smokestacks
  for (const s of [-1, 1]) {
    const stack = buildExhaustStack(gb, mats, dims.heightM * 0.95, 0.105, exhaustFlaps);
    stack.position.set(s * (hw - 0.18), gc + 0.42, 0.74);
    chassis.add(stack);
    exhaustAnchors.push(new THREE.Vector3(s * (hw - 0.18), dims.heightM + 0.18, 0.74));

    // Side flame-brazier cage glowing ember!
    chassis.add(gb.cyl(0.22, 0.18, 0.48, 8, mats.furnace, s * (hw - 0.12), gc + 1.38, -0.25));
    for (let bi = 0; bi < 4; bi++) {
      const ba = (bi / 4) * Math.PI * 2 + Math.PI * 0.25;
      chassis.add(
        gb.box(
          0.04,
          0.56,
          0.04,
          mats.darkChassis,
          s * (hw - 0.12) + Math.cos(ba) * 0.22,
          gc + 1.38,
          -0.25 + Math.sin(ba) * 0.22,
          0,
          0,
          0,
          false,
        ),
      );
    }
    chassis.add(gb.cyl(0.26, 0.26, 0.05, 8, mats.darkChassis, s * (hw - 0.12), gc + 1.66, -0.25));
    chassis.add(gb.box(0.38, 0.2, 2.86, mats.corrugated, s * (hw - 0.2), dims.wheelRadiusM * 2 + 0.14, 1.55));
  }

  // Rear armored deck + twin-turbine exhaust manifold + rotating harpoon turret!
  chassis.add(gb.box(dims.widthM * 0.72, 0.56, 2.75, mats.paintTrim, 0, dims.wheelRadiusM * 2 + 0.42, 1.98));
  for (const s of [-0.52, 0.52]) {
    chassis.add(gb.cyl(0.32, 0.36, 0.9, 12, mats.chrome, s, gc + 0.96, 3.05, Math.PI * 0.5, 0, 0));
    chassis.add(gb.cyl(0.24, 0.24, 0.12, 12, mats.furnace, s, gc + 0.96, 3.45, Math.PI * 0.5, 0, 0));
    exhaustAnchors.push(new THREE.Vector3(s, gc + 0.96, 3.48));
  }

  const turret = new THREE.Group();
  turret.position.set(0, gc + 1.15, 1.95);
  turret.add(gb.cyl(0.42, 0.48, 0.38, 10, mats.steel, 0, 0.19, 0));
  turret.add(gb.box(0.42, 0.32, 0.58, mats.rust, 0, 0.48, 0));
  turret.add(gb.cyl(0.055, 0.075, 1.48, 8, mats.chrome, 0, 0.52, -0.78, Math.PI * 0.5, 0, 0));
  chassis.add(turret);
  ctx.turretGroup = turret;

  // Warlord rotating crimson-amber beacon
  const beacon = new THREE.Mesh(gb.track(new THREE.CylinderGeometry(0.14, 0.18, 0.24, 10)), mats.beacon);
  beacon.position.set(0, dims.heightM + 0.02, -0.2);
  chassis.add(beacon);
  beaconMeshes.push(beacon);

  // Quad menacing headlights
  for (const ox of [-0.9, -0.58, 0.58, 0.9]) {
    chassis.add(gb.cyl(0.11, 0.12, 0.1, 10, mats.headlight, ox, gc + 0.72, -3.25, Math.PI * 0.5, 0, 0));
  }
  for (const s of [-0.88, 0.88]) {
    chassis.add(gb.box(0.48, 0.2, 0.08, mats.taillight, s, gc + 0.58, 3.38));
  }

  // Colossal hydraulic toothed bulldozer blade!
  bumperGroup.position.set(0, gc - 0.1, -3.25);
  bumperGroup.add(buildSpikedPlow(gb, mats, dims.widthM * 1.18, 1.08, 1.04, 9, false, true));
  ctx.frontBumperAnchor.set(0, gc + 0.44, -3.85);
  ctx.engineAnchor.set(0, gc + 1.0, -2.25);
}

// ---------------------------------------------------------------------------
// Primary Factory Function
// ---------------------------------------------------------------------------

export function createVehicleMesh(
  specId: VehicleId,
  options?: {
    spec?: Partial<VehiclePhysicsSpec>;
    paintHex?: string;
    colorblindMode?: ColorblindMode;
  },
): VehicleMeshHandle {
  const dims = resolveDims(specId, options?.spec);
  const paintHex = resolvePaintHex(options?.paintHex, specId);
  const mats = createRigMaterials(specId, paintHex);
  const gb = new GeomBuilder();
  const tex = getVehicleTextures();

  const root = new THREE.Group();
  root.name = `WarRig_${specId}`;

  const chassis = new THREE.Group();
  chassis.name = `Chassis_${specId}`;
  root.add(chassis);

  // Undercarriage rich dark contact AO shadow sitting flush just above road surface
  const shadowMat = gb.trackMat(
    new THREE.MeshBasicMaterial({
      map: tex.contactShadowMap,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const undercarriageShadow = new THREE.Mesh(
    gb.track(new THREE.PlaneGeometry(dims.widthM * 1.46, dims.lengthM * 1.28)),
    shadowMat,
  );
  undercarriageShadow.rotation.x = -Math.PI * 0.5;
  undercarriageShadow.position.y = 0.024;
  undercarriageShadow.renderOrder = 3;
  root.add(undercarriageShadow);

  const bumperGroup = new THREE.Group();
  bumperGroup.name = 'FrontBumper';
  chassis.add(bumperGroup);

  const ctx: AssemblyContext = {
    gb,
    mats,
    dims,
    chassis,
    blowerPulleys: [],
    intakeFlaps: [],
    exhaustFlaps: [],
    beaconMeshes: [],
    pennants: [],
    exhaustAnchors: [],
    frontBumperAnchor: new THREE.Vector3(0, dims.wheelRadiusM * 0.9, -dims.lengthM * 0.52),
    engineAnchor: new THREE.Vector3(0, dims.wheelRadiusM * 1.4, -dims.lengthM * 0.25),
    bumperGroup,
    turretGroup: null,
  };

  switch (specId) {
    case 'interceptor_v8':
      assembleInterceptorV8(ctx);
      break;
    case 'dune_ripper':
      assembleDuneRipper(ctx);
      break;
    case 'twin_axle_muscle':
      assembleTwinAxleMuscle(ctx);
      break;
    case 'euro_rally_scrapper':
      assembleEuroRallyScrapper(ctx);
      break;
    case 'war_hauler':
      assembleWarHauler(ctx);
      break;
    case 'autobahn_interceptor':
      assembleAutobahnInterceptor(ctx);
      break;
    case 'kala_bhairav':
      assembleKalaBhairav(ctx);
      break;
    case 'wasteland_behemoth':
      assembleWastelandBehemoth(ctx);
      break;
  }

  // Ensure ALL 8 War Rigs sport a tall, readable SSS wind-fluttering rear antenna pennant!
  if (ctx.pennants.length === 0) {
    const antX = dims.widthM * 0.3;
    const antZ = dims.lengthM * 0.42;
    const antBaseY = dims.heightM * 0.42;
    const antLen = specId === 'war_hauler' || specId === 'wasteland_behemoth' ? 1.45 : 1.18;
    chassis.add(gb.cyl(0.012, 0.022, antLen, 6, mats.chrome, antX, antBaseY + antLen * 0.5, antZ));
    const flag = buildPennant(gb, mats.pennant, 0.78, 0.28);
    flag.position.set(antX, antBaseY + antLen - 0.14, antZ);
    chassis.add(flag);
    ctx.pennants.push(flag);
  }

  // Twin/quad animated HDR nitro flame cones mounted at exhaust anchors facing +Z
  const nitroFlames: THREE.Group[] = [];
  const nitroMaterials: THREE.MeshBasicMaterial[] = [];
  const rearExhausts = ctx.exhaustAnchors.filter((v) => v.z > 0.6);
  const flameAnchors = rearExhausts.length > 0 ? rearExhausts : ctx.exhaustAnchors.slice(0, 2);
  const flameScale = specId === 'war_hauler' || specId === 'wasteland_behemoth' ? 1.38 : 1.0;

  for (const anchor of flameAnchors) {
    const flame = buildNitroCone(gb, flameScale, nitroMaterials);
    flame.position.copy(anchor);
    chassis.add(flame);
    nitroFlames.push(flame);
  }

  // Baked crevice AO: dark recessed wheel-well shadow cups inside chassis behind each tire
  const wellMat = gb.trackMat(new THREE.MeshBasicMaterial({ color: 0x050403 }));
  const halfTrack = dims.trackWidthM * 0.5;
  const halfWb = dims.wheelbaseM * 0.5;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const well = gb.cyl(
        dims.wheelRadiusM * 1.04,
        dims.wheelRadiusM * 1.04,
        0.14,
        12,
        wellMat,
        sx * (halfTrack - dims.wheelWidthM * 0.72),
        dims.wheelRadiusM + 0.04,
        sz * halfWb,
        0,
        0,
        Math.PI * 0.5,
      );
      well.castShadow = false;
      well.receiveShadow = false;
      chassis.add(well);
    }
  }
  const isKnobby =
    specId === 'dune_ripper' ||
    specId === 'kala_bhairav' ||
    specId === 'war_hauler' ||
    specId === 'wasteland_behemoth';
  const hasHubSpikes =
    specId === 'twin_axle_muscle' ||
    specId === 'war_hauler' ||
    specId === 'kala_bhairav' ||
    specId === 'wasteland_behemoth';
  const isTurbine = specId === 'autobahn_interceptor';
  const isSixWheeler =
    specId === 'twin_axle_muscle' ||
    specId === 'war_hauler' ||
    specId === 'wasteland_behemoth';

  const rearR = specId === 'dune_ripper' ? dims.wheelRadiusM * 1.12 : dims.wheelRadiusM;
  const rearW = specId === 'dune_ripper' ? dims.wheelWidthM * 1.24 : dims.wheelWidthM;
  const frontR = specId === 'dune_ripper' ? dims.wheelRadiusM * 0.88 : dims.wheelRadiusM;
  const frontW = specId === 'dune_ripper' ? dims.wheelWidthM * 0.84 : dims.wheelWidthM;
  const spokeCount = specId === 'euro_rally_scrapper' ? 6 : 5;

  const wheels: WheelRig[] = [];
  const primarySpecs: Array<{
    label: string;
    idx: 0 | 1 | 2 | 3;
    isFront: boolean;
    isLeft: boolean;
    x: number;
    z: number;
    r: number;
    w: number;
  }> = [
    { label: 'FL', idx: 0, isFront: true, isLeft: true, x: -halfTrack, z: -halfWb, r: frontR, w: frontW },
    { label: 'FR', idx: 1, isFront: true, isLeft: false, x: halfTrack, z: -halfWb, r: frontR, w: frontW },
    { label: 'RL', idx: 2, isFront: false, isLeft: true, x: -halfTrack, z: halfWb, r: rearR, w: rearW },
    { label: 'RR', idx: 3, isFront: false, isLeft: false, x: halfTrack, z: halfWb, r: rearR, w: rearW },
  ];

  const wheelAnchors: THREE.Vector3[] = [];
  for (const ws of primarySpecs) {
    const rig = buildWheelRig(gb, mats, {
      label: ws.label,
      physicsIndex: ws.idx,
      isFront: ws.isFront,
      isLeft: ws.isLeft,
      isVisualExtra: false,
      radius: ws.r,
      width: ws.w,
      spokes: spokeCount,
      knobby: isKnobby,
      hubSpikes: hasHubSpikes && !ws.isFront ? true : specId === 'wasteland_behemoth',
      turbine: isTurbine,
    });
    rig.restLocalPos.set(ws.x, ws.r, ws.z);
    rig.steerPivot.position.copy(rig.restLocalPos);
    root.add(rig.steerPivot);
    wheels.push(rig);
    wheelAnchors.push(new THREE.Vector3(ws.x, ws.r, ws.z));
  }

  if (isSixWheeler) {
    const midOffset = specId === 'twin_axle_muscle' ? -0.82 : -rearR * 2.28;
    for (const side of [
      { label: 'ML', idx: 2 as const, isLeft: true, x: -halfTrack },
      { label: 'MR', idx: 3 as const, isLeft: false, x: halfTrack },
    ]) {
      const rig = buildWheelRig(gb, mats, {
        label: side.label,
        physicsIndex: side.idx,
        isFront: false,
        isLeft: side.isLeft,
        isVisualExtra: true,
        radius: rearR,
        width: rearW,
        spokes: spokeCount,
        knobby: isKnobby,
        hubSpikes: hasHubSpikes,
        turbine: false,
      });
      rig.restLocalPos.set(side.x, rearR, halfWb + midOffset);
      rig.steerPivot.position.copy(rig.restLocalPos);
      root.add(rig.steerPivot);
      wheels.push(rig);
    }
  }

  // Runtime state caches for zero-alloc per-frame visual updates
  let disposed = false;
  let glbActive = false;
  let glbOwnedMats: THREE.Material[] = [];
  let glbBodyMats: Array<{ mat: THREE.MeshStandardMaterial; baseColor: THREE.Color; isPaintable: boolean }> = [];
  let glbEmissiveMats: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: number; kind: 'head' | 'tail' | 'beacon' | 'furnace' | 'exhaust' }> = [];
  let glbWheelRigs: WheelRig[] = [];
  let glbBlowerPulleys: THREE.Object3D[] = [];
  let glbPennants: THREE.Object3D[] = [];
  let glbTurret: THREE.Object3D | null = null;
  let glbBodyRoot: THREE.Group | null = null;
  let glbWheelsRoot: THREE.Group | null = null;

  // Cool-neutral steel/charcoal/olive tints (NO muddy terracotta clay wash!)
  const GRIME_TINT: Readonly<Record<VehicleId, number>> = {
    interceptor_v8: 0x9ea2a6,
    dune_ripper: 0xc2a282,
    twin_axle_muscle: 0xadb0b4,
    euro_rally_scrapper: 0x969ca2,
    war_hauler: 0x9c9f94,
    autobahn_interceptor: 0x3b424a, // sleek dark satin carbon-charcoal stealth intercept!
    kala_bhairav: 0xa2acb6,
    wasteland_behemoth: 0x9a8884,
  };
  const grimeTintColor = new THREE.Color(GRIME_TINT[specId]);

  // Physical bolt-on upgrade meshes mounted directly inside chassis!
  const upgradeRoot = new THREE.Group();
  upgradeRoot.name = 'UpgradeBoltOns';
  chassis.add(upgradeRoot);
  const armorBoltOns = new THREE.Group();
  const weaponsBoltOns = new THREE.Group();
  const nitroBoltOns = new THREE.Group();
  const engineBoltOns = new THREE.Group();
  armorBoltOns.visible = false;
  weaponsBoltOns.visible = false;
  nitroBoltOns.visible = false;
  engineBoltOns.visible = false;
  upgradeRoot.add(armorBoltOns, weaponsBoltOns, nitroBoltOns, engineBoltOns);

  const halfW = dims.widthM * 0.46;
  const halfL = dims.lengthM * 0.46;
  // Armor bolt-ons: welded side steel skirt plates + windshield rebar bars
  for (const s of [-1, 1]) {
    armorBoltOns.add(gb.box(0.08, 0.34, dims.wheelbaseM * 0.62, mats.rust, s * (halfW + 0.04), dims.wheelRadiusM + 0.24, 0));
  }
  for (let i = -2; i <= 2; i++) {
    armorBoltOns.add(gb.box(0.035, 0.36, 0.04, mats.steel, i * 0.24, dims.heightM * 0.72, -dims.wheelbaseM * 0.22, 0.48, 0, 0));
  }
  // Weapons bolt-ons: front serrated rebar ram spikes + side blade spurs
  weaponsBoltOns.add(buildSpikedPlow(gb, mats, dims.widthM * 0.94, 0.34, 0.36, 5, false, false));
  weaponsBoltOns.position.set(0, dims.wheelRadiusM * 0.65, -halfL - 0.14);
  for (const s of [-1, 1]) {
    weaponsBoltOns.add(gb.cone(0.055, 0.42, 5, mats.chrome, s * (halfW + 0.18), dims.wheelRadiusM * 0.4, halfL * 0.45, 0, 0, s < 0 ? Math.PI * 0.5 : -Math.PI * 0.5));
  }
  // Nitro bolt-ons: strapped rear twin rust-orange nitrous tanks + brass collars
  for (const sx of [-0.34, 0.34]) {
    const tank = buildFuelDrum(gb, mats, 0.16, 0.62, false);
    tank.position.set(sx, dims.heightM * 0.56, halfL - 0.22);
    tank.rotation.x = -0.22;
    nitroBoltOns.add(tank);
    nitroBoltOns.add(gb.cyl(0.17, 0.17, 0.06, 10, mats.coilOrange, sx, dims.heightM * 0.64, halfL - 0.18, -0.22, 0, 0));
  }
  // Engine bolt-ons: steel hood intake brace + flared twin exhaust extensions
  engineBoltOns.add(gb.box(0.68, 0.08, 0.56, mats.chrome, 0, dims.heightM * 0.58, -halfL * 0.48));
  for (const sx of [-0.38, 0.38]) {
    engineBoltOns.add(gb.cyl(0.075, 0.06, 0.44, 8, mats.chrome, sx, dims.wheelRadiusM * 0.72, halfL + 0.08, Math.PI * 0.5, 0, 0));
  }

  // 4 Destructible Convoy Boss Armor Chunks (only shown when setConvoyMode(true)!)
  const convoyGroup = new THREE.Group();
  convoyGroup.name = 'ConvoyArmorParts';
  convoyGroup.visible = false;
  chassis.add(convoyGroup);
  const convoyParts: Record<ConvoyPartId, THREE.Group> = {
    plow: new THREE.Group(),
    left_guard: new THREE.Group(),
    fuel_tank: new THREE.Group(),
    rear_door: new THREE.Group(),
  };
  convoyParts.plow.position.set(0, dims.wheelRadiusM * 0.72, -halfL - 0.28);
  convoyParts.plow.add(buildSpikedPlow(gb, mats, dims.widthM * 1.12, 0.72, 0.64, 7, true, true));

  convoyParts.left_guard.position.set(-halfW - 0.18, dims.wheelRadiusM + 0.48, 0.2);
  convoyParts.left_guard.add(gb.box(0.18, 0.66, dims.lengthM * 0.54, mats.hazard, 0, 0, 0));
  convoyParts.left_guard.add(gb.box(0.24, 0.14, dims.lengthM * 0.56, mats.rust, 0, 0.28, 0));

  convoyParts.fuel_tank.position.set(0, dims.heightM * 0.72, halfL * 0.38);
  convoyParts.fuel_tank.add(buildFuelDrum(gb, mats, 0.52, dims.widthM * 0.76, true));
  convoyParts.fuel_tank.add(gb.cyl(0.54, 0.54, 0.28, 12, mats.hazard, 0, 0, 0, 0, 0, Math.PI * 0.5));

  convoyParts.rear_door.position.set(0, dims.wheelRadiusM + 0.68, halfL + 0.16);
  convoyParts.rear_door.add(gb.box(dims.widthM * 0.76, 0.96, 0.16, mats.rust, 0, 0, 0));
  convoyParts.rear_door.add(gb.box(dims.widthM * 0.68, 0.22, 0.2, mats.hazard, 0, 0.1, 0));

  convoyGroup.add(convoyParts.plow, convoyParts.left_guard, convoyParts.fuel_tank, convoyParts.rear_door);

  // Keep references to procedural nodes so we hide them cleanly once GLB mounts
  const proceduralBodyChildren = [...chassis.children];
  const proceduralWheelPivots = wheels.map((w) => w.steerPivot);

  let basePaintColor = new THREE.Color(paintHex);
  const defaultSpecHex = new THREE.Color(DEFAULT_PAINT_CHOICES[specId]);
  let damageLevel = 0; // 0 = pristine .. 1 = wrecked
  let nitroFlameColor = new THREE.Color(0xff6b14);
  let headlightBaseIntensity = 2.2;
  let smoothPitch = 0;
  let smoothRoll = 0;
  let smoothHeave = 0;
  let blowerAngle = 0;
  const bumperBaseRotZ = bumperGroup.rotation.z;
  const bumperBaseRotX = bumperGroup.rotation.x;

  const setPaint = (hexOrLiveryId: string) => {
    const hex = resolvePaintHex(hexOrLiveryId, specId);
    basePaintColor.set(hex);
    const soot = lerp(1.0, 0.34, damageLevel);
    mats.paint.color.copy(basePaintColor).multiplyScalar(soot);
    mats.paintTrim.color.copy(basePaintColor).multiplyScalar(0.68 * soot);
    // Preserve sculpted GLB baked albedo when default swatch is active; subtly tint custom swatches!
    const isStock = Math.abs(basePaintColor.r - defaultSpecHex.r) + Math.abs(basePaintColor.g - defaultSpecHex.g) + Math.abs(basePaintColor.b - defaultSpecHex.b) < 0.04;
    for (let i = 0; i < glbBodyMats.length; i++) {
      const entry = glbBodyMats[i];
      if (entry.isPaintable && !isStock) {
        entry.mat.color.copy(entry.baseColor).lerp(basePaintColor, 0.58).multiplyScalar(soot);
      } else {
        entry.mat.color.copy(entry.baseColor).multiplyScalar(soot);
      }
    }
  };

  const setColorblindAccent = (mode: ColorblindMode) => {
    const pal = COLORBLIND_PALETTES[mode];
    nitroFlameColor.set(pal.nitro);
    mats.beacon.emissive.set(pal.boss);
  };

  const setDamageLevel = (hpRatio: number) => {
    damageLevel = 1 - clamp01(hpRatio);
    const soot = lerp(1.0, 0.34, damageLevel);
    mats.paint.color.copy(basePaintColor).multiplyScalar(soot);
    mats.paintTrim.color.copy(basePaintColor).multiplyScalar(0.68 * soot);
    mats.rust.color.setHex(0xb67a54).multiplyScalar(lerp(1.0, 0.58, damageLevel));
    const isStock = Math.abs(basePaintColor.r - defaultSpecHex.r) + Math.abs(basePaintColor.g - defaultSpecHex.g) + Math.abs(basePaintColor.b - defaultSpecHex.b) < 0.04;
    for (let i = 0; i < glbBodyMats.length; i++) {
      const entry = glbBodyMats[i];
      if (entry.isPaintable && !isStock) {
        entry.mat.color.copy(entry.baseColor).lerp(basePaintColor, 0.58).multiplyScalar(soot);
      } else {
        entry.mat.color.copy(entry.baseColor).multiplyScalar(soot);
      }
    }
    // Bent/drooped front bumper at heavy damage
    bumperGroup.rotation.z = bumperBaseRotZ + (damageLevel > 0.35 ? (damageLevel - 0.35) * 0.16 : 0);
    bumperGroup.rotation.x = bumperBaseRotX + (damageLevel > 0.5 ? (damageLevel - 0.5) * 0.14 : 0);
  };

  const setShieldActive = (active: boolean, timeSec: number) => {
    if (!active) {
      mats.paint.opacity = 1;
      mats.paint.transparent = false;
      mats.paint.emissive.setHex(0x000000);
      mats.paint.emissiveIntensity = 0;
      for (let i = 0; i < glbBodyMats.length; i++) {
        const m = glbBodyMats[i].mat;
        m.opacity = 1;
        m.transparent = false;
        if (!glbEmissiveMats.some((e) => e.mat === m)) {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
        }
      }
      return;
    }
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 24);
    mats.paint.transparent = true;
    mats.paint.opacity = lerp(0.52, 0.92, pulse);
    mats.paint.emissive.setHex(0x4be7ff);
    mats.paint.emissiveIntensity = lerp(0.25, 0.72, pulse);
    for (let i = 0; i < glbBodyMats.length; i++) {
      const m = glbBodyMats[i].mat;
      m.transparent = true;
      m.opacity = lerp(0.56, 0.94, pulse);
      if (!glbEmissiveMats.some((e) => e.mat === m)) {
        m.emissive.setHex(0x4be7ff);
        m.emissiveIntensity = lerp(0.22, 0.65, pulse);
      }
    }
  };

  const setHeadlightsIntensity = (intensity: number) => {
    headlightBaseIntensity = Math.max(0, intensity);
    mats.headlight.emissiveIntensity = headlightBaseIntensity;
    for (let i = 0; i < glbEmissiveMats.length; i++) {
      if (glbEmissiveMats[i].kind === 'head') {
        glbEmissiveMats[i].mat.emissiveIntensity = headlightBaseIntensity;
      }
    }
  };

  const attachGlbTemplate = (tpl: THREE.Group) => {
    if (disposed || glbActive) return;
    glbActive = true;

    // Hide procedural body & wheel geometry cleanly (keep shadow, nitroFlames & handle intact!)
    for (const c of proceduralBodyChildren) {
      c.visible = false;
    }
    for (const wp of proceduralWheelPivots) {
      wp.visible = false;
    }

    const clone = tpl.clone(true);
    const bodyGroup = new THREE.Group();
    bodyGroup.name = `GLBBody_${specId}`;
    const wheelsGroup = new THREE.Group();
    wheelsGroup.name = `GLBWheels_${specId}`;

    // Clone materials once per vehicle instance (geometries & textures stay 100% shared!)
    // Use DoubleSide ONLY on separated wheel_* meshes so open inner barrels never cull
    // when front wheels turn (e.g. dune_ripper rear 3/4 view) without wasting fill on body!
    const matCloneMap = new Map<string, THREE.MeshStandardMaterial>();
    clone.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const isWheelChild =
        mesh.name.toLowerCase().startsWith('wheel_') ||
        (mesh.parent?.name.toLowerCase().startsWith('wheel_') ?? false);
      const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = origMats.map((om) => {
        const mapKey = isWheelChild ? `${om.uuid}:ds` : om.uuid;
        const existing = matCloneMap.get(mapKey);
        if (existing) return existing;
        const std = om as THREE.MeshStandardMaterial;
        const m = std.clone ? (std.clone() as THREE.MeshStandardMaterial) : new THREE.MeshStandardMaterial();
        if (isWheelChild) {
          m.side = THREE.DoubleSide;
        }
        const nameL = (m.name || '').toLowerCase();
        const isGlass = nameL.includes('glass') || nameL.includes('window');
        const isHead = nameL.includes('headlight') || nameL.includes('head_lamp');
        const isTail = nameL.includes('taillight') || nameL.includes('brake');
        const isBeacon = nameL.includes('beacon');
        const isExhaustGlow = nameL.includes('exhaust_glow');
        const isFurnace = nameL.includes('furnace') || nameL.includes('ember');
        const isEmissive = isHead || isTail || isBeacon || isFurnace || isExhaustGlow;
        const isPaintable =
          nameL === 'mat_base_pbr' ||
          nameL === 'mat_paint' ||
          (nameL.startsWith('mat_paint') && !nameL.includes('secondary'));

        if (isEmissive) {
          if (isExhaustGlow) {
            // OFF/dark soot at idle so ZERO floating white exhaust cones appear on Title/Garage!
            m.toneMapped = true;
            m.color.setHex(0x14100d);
            m.emissive.setHex(0x110d0a);
            m.emissiveIntensity = 0;
            glbEmissiveMats.push({ mat: m, baseEmissive: 0, kind: 'exhaust' });
          } else {
            m.toneMapped = false;
            if (isHead) {
              m.emissive.setHex(specId === 'autobahn_interceptor' ? 0xdde8ff : 0xffcb78);
              m.emissiveIntensity = Math.max(2.4, m.emissiveIntensity || 0);
              glbEmissiveMats.push({ mat: m, baseEmissive: m.emissiveIntensity, kind: 'head' });
            } else if (isTail) {
              m.emissive.setHex(0xe61c10);
              m.emissiveIntensity = Math.max(2.0, m.emissiveIntensity || 0);
              glbEmissiveMats.push({ mat: m, baseEmissive: m.emissiveIntensity, kind: 'tail' });
            } else if (isBeacon) {
              m.emissive.setHex(0xff8c1a);
              m.emissiveIntensity = Math.max(2.4, m.emissiveIntensity || 0);
              glbEmissiveMats.push({ mat: m, baseEmissive: m.emissiveIntensity, kind: 'beacon' });
            } else if (isFurnace) {
              m.emissive.setHex(0xff420a);
              m.emissiveIntensity = Math.max(3.6, m.emissiveIntensity || 0);
              glbEmissiveMats.push({ mat: m, baseEmissive: m.emissiveIntensity, kind: 'furnace' });
            }
          }
        } else if (!isGlass && m.isMeshStandardMaterial) {
          // Dirty up ALL 8 rigs with wasteland grime/soot/oil roughness & dark tint!
          if (isWheelChild) {
            // Deep matte soot-black rubber (NOT brown clay!)
            m.transparent = false;
            m.alphaTest = 0;
            m.roughness = 0.88;
            m.metalness = 0.08;
            m.color.multiplyScalar(0.54);
          } else if (isPaintable) {
            m.color.multiply(grimeTintColor);
            if (specId === 'autobahn_interceptor') {
              m.roughness = 0.34;
              m.metalness = 0.68;
              m.envMapIntensity = 1.3;
            } else {
              // Preserve crisp metallic/painted panel contrast instead of flat matte clay!
              m.roughness = Math.max(m.roughness, 0.56);
              m.metalness = Math.max(m.metalness, 0.32);
              m.envMapIntensity = 0.98;
            }
          } else if (nameL.includes('chrome')) {
            // Crisp dark metallic gunmetal steel (reflects dusk sky cleanly, zero white glare!)
            m.color.setHex(0x88929c);
            m.roughness = 0.28;
            m.metalness = 0.9;
            m.envMapIntensity = 1.2;
          } else if (nameL.includes('rust') || nameL.includes('armor')) {
            m.color.multiplyScalar(0.76);
            m.roughness = Math.max(m.roughness, 0.86);
          }
          const rimMult = nameL.includes('gold') ? 0.72 : nameL.includes('chrome') ? 0.42 : nameL.includes('rubber') ? 0.14 : 0.44;
          enhanceWithFresnelRim(m, rimMult, 'glb_veh');
          glbBodyMats.push({ mat: m, baseColor: m.color.clone(), isPaintable });
        }

        glbOwnedMats.push(m);
        matCloneMap.set(mapKey, m);
        return m;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });

    // Discover articulated semantic nodes exported by Blender
    const wheelNodes: Array<{
      obj: THREE.Object3D;
      label: string;
      idx: 0 | 1 | 2 | 3;
      isFront: boolean;
      isLeft: boolean;
      extra: boolean;
    }> = [];
    const nitroNodes: THREE.Object3D[] = [];
    let flagAnchorObj: THREE.Object3D | null = null;
    const foundBlower: THREE.Object3D[] = [];
    let foundTurret: THREE.Object3D | null = null;

    clone.traverse((obj) => {
      const n = obj.name.toLowerCase();
      if (n === 'wheel_fl') wheelNodes.push({ obj, label: 'FL', idx: 0, isFront: true, isLeft: true, extra: false });
      else if (n === 'wheel_fr') wheelNodes.push({ obj, label: 'FR', idx: 1, isFront: true, isLeft: false, extra: false });
      else if (n === 'wheel_rl') wheelNodes.push({ obj, label: 'RL', idx: 2, isFront: false, isLeft: true, extra: false });
      else if (n === 'wheel_rr') wheelNodes.push({ obj, label: 'RR', idx: 3, isFront: false, isLeft: false, extra: false });
      else if (n === 'wheel_rl2' || n === 'wheel_ml') wheelNodes.push({ obj, label: 'ML', idx: 2, isFront: false, isLeft: true, extra: true });
      else if (n === 'wheel_rr2' || n === 'wheel_mr') wheelNodes.push({ obj, label: 'MR', idx: 3, isFront: false, isLeft: false, extra: true });
      else if (n.includes('blower_pulley')) foundBlower.push(obj);
      else if (n === 'flag_anchor') flagAnchorObj = obj;
      else if (n.startsWith('nitro_')) nitroNodes.push(obj);
      else if (n === 'turret') foundTurret = obj;
    });

    // Compute world positions relative to clone root before reparenting wheels
    clone.updateMatrixWorld(true);
    const invClone = clone.matrixWorld.clone().invert();
    const tmpPos = new THREE.Vector3();

    const dummyBrakeMat = gb.trackMat(new THREE.MeshStandardMaterial({ color: 0x3a3a3e }));
    glbOwnedMats.push(dummyBrakeMat);

    glbWheelRigs = [];
    for (const wn of wheelNodes) {
      tmpPos.setFromMatrixPosition(wn.obj.matrixWorld).applyMatrix4(invClone);
      const steerPivot = new THREE.Group();
      steerPivot.name = `GLBWheelPivot_${wn.label}`;
      steerPivot.position.copy(tmpPos);
      const spinGroup = new THREE.Group();
      spinGroup.name = `GLBWheelSpin_${wn.label}`;
      steerPivot.add(spinGroup);

      // Reparent wheel node cleanly at exact (0,0,0) axle origin inside spinGroup
      wn.obj.parent?.remove(wn.obj);
      wn.obj.position.set(0, 0, 0);
      spinGroup.add(wn.obj);
      wheelsGroup.add(steerPivot);

      glbWheelRigs.push({
        label: wn.label,
        physicsIndex: wn.idx,
        isFront: wn.isFront,
        isLeft: wn.isLeft,
        isVisualExtra: wn.extra,
        radius: dims.wheelRadiusM,
        restLocalPos: tmpPos.clone(),
        steerPivot,
        spinGroup,
        brakeGlowMat: dummyBrakeMat,
      });

      if (!wn.extra) {
        wheelAnchors[wn.idx].copy(tmpPos);
      }
    }

    // Re-anchor SSS waving pennant at Blender's `flag_anchor` (or sensible rear-roof spot!)
    const flag = buildPennant(gb, mats.pennant, 0.78, 0.28);
    if (flagAnchorObj) {
      tmpPos.setFromMatrixPosition((flagAnchorObj as THREE.Object3D).matrixWorld).applyMatrix4(invClone);
      flag.position.copy(tmpPos);
    } else {
      flag.position.set(dims.widthM * 0.28, dims.heightM + 0.35, dims.lengthM * 0.38);
    }
    bodyGroup.add(flag);
    glbPennants = [flag];
    glbBlowerPulleys = foundBlower;
    glbTurret = foundTurret;

    // Re-anchor HDR nitro flame cones tucked flush into real exhaust nozzles (NEVER floating behind!)
    if (nitroNodes.length > 0) {
      const exhaustPositions: THREE.Vector3[] = [];
      for (let i = 0; i < nitroNodes.length; i++) {
        tmpPos.setFromMatrixPosition(nitroNodes[i].matrixWorld).applyMatrix4(invClone);
        exhaustPositions.push(tmpPos.clone());
        if (i < nitroFlames.length) {
          nitroFlames[i].position.set(tmpPos.x, tmpPos.y, tmpPos.z - 0.16);
        }
      }
      ctx.exhaustAnchors.length = 0;
      for (const ep of exhaustPositions) ctx.exhaustAnchors.push(ep);
    }

    // Re-anchor undercarriage contact AO shadow to match actual Blender rig bbox footprint
    const entry = rigManifestCache?.[specId];
    if (entry?.bboxMin && entry?.bboxMax) {
      const spanX = entry.bboxMax[0] - entry.bboxMin[0];
      const spanZ = entry.bboxMax[2] - entry.bboxMin[2];
      const centerZ = (entry.bboxMax[2] + entry.bboxMin[2]) * 0.5;
      undercarriageShadow.scale.set(
        Math.max(0.8, (spanX * 1.38) / (dims.widthM * 1.46)),
        Math.max(0.8, (spanZ * 1.24) / (dims.lengthM * 1.28)),
        1,
      );
      undercarriageShadow.position.z = centerZ;
    }

    bodyGroup.add(clone);
    chassis.add(bodyGroup);
    root.add(wheelsGroup);
    glbBodyRoot = bodyGroup;
    glbWheelsRoot = wheelsGroup;

    // Apply current paint/damage/headlight state immediately
    setPaint(paintHex);
    setDamageLevel(1 - damageLevel);
    setHeadlightsIntensity(headlightBaseIntensity);
  };

  // Synchronous mount if already preloaded; otherwise async upgrade with zero flicker!
  const cachedRig = rigGlbCache.get(specId);
  if (cachedRig) {
    attachGlbTemplate(cachedRig);
  } else {
    void preloadRigGLB(specId).then((tpl) => {
      if (tpl && !disposed) attachGlbTemplate(tpl);
    });
  }

  if (options?.colorblindMode) {
    setColorblindAccent(options.colorblindMode);
  }

  const updateVisuals = (dt: number, params: VehicleVisualUpdateParams) => {
    const t = params.elapsedSec ?? 0;
    const speed = params.speedMs ?? 0;
    const throttle = params.throttle ?? 0;
    const brake = params.brake ?? 0;
    const rpmNorm = clamp01((params.rpm ?? 900) / Math.max(params.redlineRpm ?? 7200, 1000));

    // Wheel steering, spin, compression & brake rotor glow (works on GLB OR procedural!)
    const activeWheels = glbActive && glbWheelRigs.length > 0 ? glbWheelRigs : wheels;
    for (let i = 0; i < activeWheels.length; i++) {
      const w = activeWheels[i];
      const comp = clamp(params.wheelCompression[w.physicsIndex], -0.22, dims.restSuspensionM);
      w.steerPivot.position.set(w.restLocalPos.x, w.restLocalPos.y + comp, w.restLocalPos.z);
      if (w.isFront) {
        w.steerPivot.rotation.y = params.steerAngle;
      }
      w.spinGroup.rotation.x = -params.wheelSpinRad[w.physicsIndex];
      const heatGlow = brake > 0.2 && speed > 10 ? clamp01(brake * (speed / 50)) * 2.2 : 0;
      w.brakeGlowMat.emissiveIntensity = damp(w.brakeGlowMat.emissiveIntensity, heatGlow, 7, dt);
    }

    // Damped chassis weight-transfer pitch/roll/heave
    smoothPitch = damp(smoothPitch, clamp(params.bodyPitchRad ?? 0, -0.14, 0.14), 12, dt);
    smoothRoll = damp(smoothRoll, clamp(params.bodyRollRad ?? 0, -0.16, 0.16), 12, dt);
    smoothHeave = damp(smoothHeave, clamp(params.bodyHeaveM ?? 0, -0.22, 0.24), 12, dt);
    const engineVib = Math.sin(t * (38 + rpmNorm * 62)) * (0.004 + throttle * 0.006);
    chassis.rotation.x = smoothPitch;
    chassis.rotation.z = smoothRoll;
    chassis.position.y = smoothHeave + engineVib;

    // Supercharger pulleys & butterfly intake valves
    blowerAngle += (8 + rpmNorm * 36) * dt;
    const activePulleys = glbActive && glbBlowerPulleys.length > 0 ? glbBlowerPulleys : ctx.blowerPulleys;
    for (let i = 0; i < activePulleys.length; i++) {
      activePulleys[i].rotation.z = blowerAngle;
    }
    const flapTarget = lerp(0.05, 1.15, throttle);
    for (let i = 0; i < ctx.intakeFlaps.length; i++) {
      ctx.intakeFlaps[i].rotation.x = damp(ctx.intakeFlaps[i].rotation.x, flapTarget, 14, dt);
    }

    // Diesel exhaust rain flaps lift with throttle & idle puff
    const rainFlapAng = 0.16 + throttle * 1.05 + Math.sin(t * 22) * 0.05 * (1 - throttle);
    for (let i = 0; i < ctx.exhaustFlaps.length; i++) {
      ctx.exhaustFlaps[i].rotation.x = damp(ctx.exhaustFlaps[i].rotation.x, rainFlapAng, 12, dt);
    }

    // Headlight flicker when heavily damaged + brake light glow
    const flicker =
      damageLevel > 0.6 && Math.sin(t * 37) * Math.sin(t * 11) > 0.55 ? 0.25 : 1.0;
    mats.headlight.emissiveIntensity = headlightBaseIntensity * flicker;
    mats.brakeLight.emissiveIntensity = brake > 0.1 ? 3.2 : 0.7;
    mats.taillight.emissiveIntensity = brake > 0.1 ? 2.6 : 1.4;
    const nitroOn = Boolean(params.nitroActive);
    for (let i = 0; i < glbEmissiveMats.length; i++) {
      const em = glbEmissiveMats[i];
      if (em.kind === 'head') em.mat.emissiveIntensity = headlightBaseIntensity * flicker;
      else if (em.kind === 'tail') em.mat.emissiveIntensity = brake > 0.1 ? 3.2 : 1.6;
      else if (em.kind === 'beacon') em.mat.emissiveIntensity = 1.6 + 2.8 * (0.5 + 0.5 * Math.sin(t * 11 + i * 1.5));
      else if (em.kind === 'furnace') em.mat.emissiveIntensity = 2.6 + throttle * 1.8 + Math.sin(t * 16) * 0.4;
      else if (em.kind === 'exhaust') {
        // Strictly dark soot when idle — blazing HDR orange only while Nitro fires!
        em.mat.toneMapped = !nitroOn;
        em.mat.emissive.setHex(nitroOn ? 0xff6b14 : 0x110d0a);
        em.mat.emissiveIntensity = nitroOn ? 3.2 : 0;
      }
    }

    // Beacon pulse & GPU SSS wind cloth animation!
    updateSharedTime(t);
    mats.sssHandle.uWindSpeed.value = 3.5 + speed * 1.15;
    for (let i = 0; i < ctx.beaconMeshes.length; i++) {
      mats.beacon.emissiveIntensity = 1.6 + 2.8 * (0.5 + 0.5 * Math.sin(t * 11 + i * 1.5));
    }
    const activePennants = glbActive && glbPennants.length > 0 ? glbPennants : ctx.pennants;
    for (let i = 0; i < activePennants.length; i++) {
      activePennants[i].rotation.y = Math.sin(t * (4 + speed * 0.16) + i) * 0.08;
    }

    // Furnace ember glow & turret on Wasteland Behemoth
    if (specId === 'wasteland_behemoth') {
      mats.furnace.emissiveIntensity = 2.6 + throttle * 1.8 + Math.sin(t * 16) * 0.4;
      const activeTurret = glbTurret ?? ctx.turretGroup;
      if (activeTurret) {
        activeTurret.rotation.y = Math.sin(t * 0.8) * 0.48;
      }
    }

    // HDR Nitro afterburner flame cones — hidden at scale 0 when idle!
    for (let i = 0; i < nitroFlames.length; i++) {
      const f = nitroFlames[i];
      f.visible = nitroOn;
      if (nitroOn) {
        const flick = 0.82 + 0.36 * Math.abs(Math.sin(t * 48 + i * 2.1));
        f.scale.set(0.92 + 0.14 * flick, 0.92 + 0.14 * flick, flick * (1.05 + (params.nitroHeat ?? 0) * 0.25));
      } else {
        f.scale.setScalar(0.0001);
      }
    }
    for (let i = 0; i < nitroMaterials.length; i++) {
      const m = nitroMaterials[i];
      if (i % 2 === 0) {
        m.color.copy(nitroFlameColor).multiplyScalar(2.2);
        m.opacity = nitroOn ? 0.88 : 0;
      } else {
        m.opacity = nitroOn ? 0.96 : 0;
      }
    }

    if (params.hpRatio !== undefined) {
      setDamageLevel(params.hpRatio);
    }
    if (params.shieldActive !== undefined) {
      setShieldActive(params.shieldActive, t);
    }
  };

  const dispose = () => {
    disposed = true;
    if (glbBodyRoot) glbBodyRoot.parent?.remove(glbBodyRoot);
    if (glbWheelsRoot) glbWheelsRoot.parent?.remove(glbWheelsRoot);
    // Dispose cloned GLB materials only (shared geometries & textures stay alive in cache!)
    for (const m of glbOwnedMats) m.dispose();
    glbOwnedMats = [];
    for (const g of gb.geoms) g.dispose();
    for (const m of gb.extraMats) m.dispose();
    for (const m of mats.owned) m.dispose();
  };

  const setUpgradeVisuals = (upgrades: Partial<UpgradeLevels>) => {
    armorBoltOns.visible = (upgrades.armor ?? 0) >= 1;
    weaponsBoltOns.visible = (upgrades.ramWeapons ?? 0) >= 1;
    nitroBoltOns.visible = (upgrades.nitro ?? 0) >= 1;
    engineBoltOns.visible = (upgrades.engine ?? 0) >= 1;
  };

  const setConvoyMode = (active: boolean) => {
    convoyGroup.visible = active;
  };

  const setConvoyPartDetached = (partId: ConvoyPartId, detached: boolean) => {
    convoyParts[partId].visible = !detached;
  };

  const getConvoyPartWorldAnchor = (partId: ConvoyPartId, out = new THREE.Vector3()): THREE.Vector3 => {
    root.updateMatrixWorld(true);
    return convoyParts[partId].getWorldPosition(out);
  };

  const getHoodSmokeAnchor = (out = new THREE.Vector3()): THREE.Vector3 => {
    root.updateMatrixWorld(true);
    out.copy(ctx.engineAnchor);
    return chassis.localToWorld(out);
  };

  return {
    specId,
    dims,
    root,
    chassis,
    wheels,
    blowerPulleys: ctx.blowerPulleys,
    intakeFlaps: ctx.intakeFlaps,
    exhaustFlaps: ctx.exhaustFlaps,
    beaconMeshes: ctx.beaconMeshes,
    pennants: ctx.pennants,
    nitroFlames,
    nitroMaterials,
    headlightMaterials: [mats.headlight],
    taillightMaterials: [mats.taillight],
    brakeLightMaterials: [mats.brakeLight],
    undercarriageShadow,
    exhaustAnchors: ctx.exhaustAnchors,
    wheelAnchors,
    frontBumperAnchor: ctx.frontBumperAnchor,
    engineAnchor: ctx.engineAnchor,
    turretGroup: ctx.turretGroup,
    bumperGroup,
    setPaint,
    setColorblindAccent,
    setDamageLevel,
    setShieldActive,
    setHeadlightsIntensity,
    setUpgradeVisuals,
    setConvoyMode,
    setConvoyPartDetached,
    getConvoyPartWorldAnchor,
    getHoodSmokeAnchor,
    updateVisuals,
    dispose,
  };
}

// ---------------------------------------------------------------------------
// Moody NIGHT SCRAPYARD Stage (zero showroom blue, fire barrel, bare lamp, welds!)
// ---------------------------------------------------------------------------

export function createGarageStage(): GarageStageHandle {
  const tex = getVehicleTextures();
  const group = new THREE.Group();
  group.name = 'NightScrapyardStage';

  const ownedGeoms: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeoms.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  // Dark wet reflective concrete/asphalt hangar floor (shows subtle dusk sky sheen!)
  const yardMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x2a3036,
      map: tex.concretePitMap,
      bumpMap: tex.concretePitBump,
      bumpScale: 0.045,
      roughness: 0.42,
      metalness: 0.28,
      envMapIntensity: 1.05,
    }),
  );
  const rustMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x48382c,
      map: tex.rustMap,
      bumpMap: tex.rustBump,
      bumpScale: 0.05,
      roughness: 0.88,
      metalness: 0.34,
    }),
  );
  const corrMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x2b3136,
      map: tex.corrugatedMap,
      bumpMap: tex.corrugatedBump,
      bumpScale: 0.05,
      roughness: 0.76,
      metalness: 0.46,
    }),
  );
  const fenceMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x525860,
      map: tex.chainLinkMap,
      transparent: true,
      alphaTest: 0.25,
      roughness: 0.72,
      metalness: 0.68,
      side: THREE.DoubleSide,
    }),
  );
  const tireMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x181a1c,
      map: tex.tireMap,
      roughness: 0.92,
      metalness: 0.06,
    }),
  );
  // Cinematic dusk teal-to-amber sky dome (kills pitch-black void!)
  const duskSkyMat = trackM(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x162638) },
        uMid: { value: new THREE.Color(0x2d4054) },
        uHorizon: { value: new THREE.Color(0x7a4622) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
          col = mix(col, uTop, smoothstep(0.24, 0.85, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );

  // Gritty wet asphalt scrapyard slab + dusk gradient dome
  const yard = new THREE.Mesh(trackG(new THREE.CircleGeometry(34, 48)), yardMat);
  yard.rotation.x = -Math.PI * 0.5;
  yard.position.y = -0.01;
  yard.receiveShadow = true;
  group.add(yard);

  const skyDome = new THREE.Mesh(trackG(new THREE.SphereGeometry(32, 24, 14)), duskSkyMat);
  group.add(skyDome);

  // Subtle hangar steel overhead arch truss framing silhouette cleanly
  for (const az of [-3.2, 3.2]) {
    for (const sx of [-7.6, 7.6]) {
      const col = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.38, 7.8, 0.38)), corrMat);
      col.position.set(sx, 3.9, az);
      group.add(col);
    }
    const truss = new THREE.Mesh(trackG(new THREE.BoxGeometry(15.6, 0.34, 0.34)), corrMat);
    truss.position.set(0, 7.6, az);
    group.add(truss);
  }

  // Subtle turntable group retained at origin so car rotates smoothly if dragged/idled
  const turntable = new THREE.Group();
  turntable.name = 'ScrapyardPad';
  group.add(turntable);

  // Rusted chain-link perimeter fence + dark corrugated junkyard walls
  const segCount = 16;
  const fenceRad = 11.4;
  for (let i = 0; i < segCount; i++) {
    const a = (i / segCount) * Math.PI * 2;
    const isSolid = i % 3 !== 1;
    const panel = new THREE.Mesh(
      trackG(new THREE.BoxGeometry(4.6, isSolid ? 3.8 : 4.2, isSolid ? 0.2 : 0.04)),
      isSolid ? corrMat : fenceMat,
    );
    panel.position.set(Math.sin(a) * fenceRad, isSolid ? 1.85 : 2.05, -Math.cos(a) * fenceRad);
    panel.rotation.y = -a;
    panel.receiveShadow = true;
    group.add(panel);

    const post = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.1, 0.12, 4.6, 7)), rustMat);
    post.position.set(Math.sin(a) * (fenceRad - 0.14), 2.3, -Math.cos(a) * (fenceRad - 0.14));
    group.add(post);
  }

  // Stacked rusted scrap barrels & spare tires around the yard
  for (const [dx, dy, dz] of [
    [-5.8, 0.45, -4.4],
    [-5.0, 0.45, -4.7],
    [-5.4, 1.35, -4.55],
    [6.2, 0.45, -4.2],
    [6.9, 0.45, -3.4],
    [-6.6, 0.45, 3.2],
  ] as [number, number, number][]) {
    const d = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 10)), rustMat);
    d.position.set(dx, dy, dz);
    d.castShadow = true;
    d.receiveShadow = true;
    group.add(d);
  }
  for (const [tx, ty, tz] of [
    [-6.1, 0.2, 3.6],
    [-6.05, 0.56, 3.65],
    [5.8, 0.2, 4.1],
    [5.85, 0.56, 4.1],
  ] as [number, number, number][]) {
    const tr = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.42, 0.2, 8, 16)), tireMat);
    tr.rotation.x = Math.PI * 0.5;
    tr.position.set(tx, ty, tz);
    group.add(tr);
  }

  // Removed bright orange wreck_coupe/flatbed background clutter — keep dark industrial silhouettes only!
  // Compact restrained oil fire-barrel tucked cleanly back-right
  const fireBarrel = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.32, 0.3, 0.88, 12)), rustMat);
  fireBarrel.position.set(4.8, 0.44, -4.2);
  fireBarrel.castShadow = true;
  group.add(fireBarrel);

  const flameTongues: Array<{ sprite: THREE.Sprite; baseX: number; baseZ: number; baseY: number; sx: number; sy: number; phase: number; speed: number }> = [];
  for (let i = 0; i < 6; i++) {
    const core = i < 2;
    const tMat = trackM(
      new THREE.SpriteMaterial({
        map: tex.fireTongueMap,
        color: core ? new THREE.Color(1.22, 0.72, 0.24) : new THREE.Color(1.08, 0.36, 0.06),
        transparent: true,
        opacity: core ? 0.62 : 0.48,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const sp = new THREE.Sprite(tMat);
    const angle = (i / 6) * Math.PI * 2;
    const rad = core ? 0.04 : 0.11;
    const sx = core ? 0.42 : 0.56 + (i % 2) * 0.08;
    const sy = core ? 0.68 : 0.78 + (i % 2) * 0.18;
    const baseY = 0.92 + sy * 0.22;
    sp.position.set(4.8 + Math.cos(angle) * rad, baseY, -4.2 + Math.sin(angle) * rad);
    sp.scale.set(sx, sy, 1);
    group.add(sp);
    flameTongues.push({
      sprite: sp,
      baseX: 4.8 + Math.cos(angle) * rad,
      baseZ: -4.2 + Math.sin(angle) * rad,
      baseY,
      sx,
      sy,
      phase: i * 1.73,
      speed: 7.5 + (i % 3) * 2.2,
    });
  }
  const fireHaloMat = trackM(
    new THREE.SpriteMaterial({
      map: tex.glowHaloMap,
      color: new THREE.Color(1.0, 0.38, 0.06),
      transparent: true,
      opacity: 0.24,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const fireHalo = new THREE.Sprite(fireHaloMat);
  fireHalo.position.set(4.8, 1.15, -4.2);
  fireHalo.scale.setScalar(1.05);
  group.add(fireHalo);

  const fireLight = new THREE.PointLight(0xe87b2e, 18, 18, 1.45);
  fireLight.position.set(4.8, 1.6, -4.2);
  group.add(fireLight);

  // Hollywood Teal-and-Orange 3-Point Dusk Lighting!
  // 1) Cool dusk steel-blue key from top-left revealing curved steel panels & dark rubber tires
  const keySpot = new THREE.SpotLight(0x9ec4e8, 76, 26, Math.PI * 0.36, 0.58, 1.2);
  keySpot.position.set(-5.8, 7.2, 5.2);
  keySpot.target.position.set(0, 0.7, 0);
  keySpot.castShadow = true;
  keySpot.shadow.radius = 2.8;
  keySpot.shadow.mapSize.set(1024, 1024);
  keySpot.shadow.bias = -0.0005;
  group.add(keySpot, keySpot.target);

  // 2) Warm amber fire rim grazing right rear haunch, blower & spoiler
  const rimSpot = new THREE.SpotLight(0xe88636, 52, 24, Math.PI * 0.34, 0.6, 1.3);
  rimSpot.position.set(6.0, 4.4, -4.6);
  rimSpot.target.position.set(0, 0.7, 0);
  group.add(rimSpot, rimSpot.target);

  // 3) Subtle dusk steel skylight fill (keeps wheel arches & undercarriage readable without mud!)
  const moonFill = new THREE.HemisphereLight(0x6d8db0, 0x1c1816, 0.68);
  group.add(moonFill);

  // Single swaying bare steel work-lamp overhead (subtle warm accent)
  const lampPivot = new THREE.Group();
  lampPivot.position.set(0, 8.2, 0);
  const cord = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.02, 0.02, 2.2, 6)), corrMat);
  cord.position.y = -1.1;
  lampPivot.add(cord);
  const shade = new THREE.Mesh(trackG(new THREE.ConeGeometry(0.38, 0.24, 10, 1, true)), corrMat);
  shade.position.y = -2.22;
  lampPivot.add(shade);
  const bulbMat = trackM(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.15, 0.8), toneMapped: false }),
  );
  const bulb = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.11, 8, 8)), bulbMat);
  bulb.position.y = -2.3;
  lampPivot.add(bulb);
  group.add(lampPivot);

  // Restraint: fewer, finer rising orange embers (NOT snowing orange dots!)
  const emberCount = 34;
  const emberPos = new Float32Array(emberCount * 3);
  const emberSpd = new Float32Array(emberCount);
  const rng = makeRng(0x6a2a6e);
  for (let i = 0; i < emberCount; i++) {
    const nearFire = i < 22;
    const rad = nearFire ? rng() * 0.65 : rng() * 7.2;
    const a = rng() * Math.PI * 2;
    emberPos[i * 3] = (nearFire ? 4.8 : 0) + Math.cos(a) * rad;
    emberPos[i * 3 + 1] = nearFire ? 0.85 + rng() * 3.0 : 0.4 + rng() * 4.8;
    emberPos[i * 3 + 2] = (nearFire ? -4.2 : 0) + Math.sin(a) * rad;
    emberSpd[i] = 0.42 + rng() * 0.72;
  }
  const emberGeom = trackG(new THREE.BufferGeometry());
  emberGeom.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberMat = trackM(
    new THREE.PointsMaterial({
      color: new THREE.Color(1.4, 0.56, 0.14),
      map: tex.glowHaloMap,
      size: 0.12,
      transparent: true,
      opacity: 0.68,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const embers = new THREE.Points(emberGeom, emberMat);
  group.add(embers);

  // ELECTRIC BLUE-WHITE WELDING ARC FLASH & BOUNCING ORANGE SPARKS (`triggerWeldSparks()`)!
  const weldLight = new THREE.PointLight(0x9be2ff, 0, 22, 1.4);
  weldLight.position.set(1.2, 1.2, 1.4);
  group.add(weldLight);
  let weldTimer = 0;
  const maxWeldSparks = 48;
  const wPos = new Float32Array(maxWeldSparks * 3);
  const wVel = new Float32Array(maxWeldSparks * 3);
  const wLife = new Float32Array(maxWeldSparks);
  const wGeom = trackG(new THREE.BufferGeometry());
  wGeom.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
  const wMat = trackM(
    new THREE.PointsMaterial({
      color: new THREE.Color(2.6, 1.75, 0.65),
      map: tex.glowHaloMap,
      size: 0.24,
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const weldSparks = new THREE.Points(wGeom, wMat);
  group.add(weldSparks);

  const triggerWeldSparks = (intensity = 1.0) => {
    weldTimer = 0.42;
    weldLight.intensity = 95 * intensity;
    const ox = (Math.random() - 0.5) * 1.4;
    const oz = (Math.random() - 0.5) * 2.2;
    weldLight.position.set(ox, 1.15, oz);
    for (let i = 0; i < maxWeldSparks; i++) {
      wPos[i * 3] = ox;
      wPos[i * 3 + 1] = 1.1;
      wPos[i * 3 + 2] = oz;
      wVel[i * 3] = (Math.random() - 0.5) * 9.5;
      wVel[i * 3 + 1] = 2.5 + Math.random() * 6.5;
      wVel[i * 3 + 2] = (Math.random() - 0.5) * 9.5;
      wLife[i] = 0.35 + Math.random() * 0.45;
    }
    wGeom.attributes.position.needsUpdate = true;
  };

  const update = (dt: number, elapsedSec: number) => {
    updateSharedTime(elapsedSec);
    // Swaying bare overhead tungsten work-lamp
    lampPivot.rotation.z = Math.sin(elapsedSec * 0.85) * 0.045;
    lampPivot.rotation.x = Math.cos(elapsedSec * 0.62) * 0.025;

    // Flickering compact oil fire-barrel tongues
    const flick = 0.86 + 0.14 * Math.sin(elapsedSec * 19) + 0.06 * Math.sin(elapsedSec * 37);
    fireLight.intensity = 17 * flick;
    for (let i = 0; i < flameTongues.length; i++) {
      const ft = flameTongues[i];
      const w = Math.sin(elapsedSec * ft.speed + ft.phase);
      const w2 = Math.cos(elapsedSec * (ft.speed * 0.62) + ft.phase * 1.4);
      ft.sprite.position.set(ft.baseX + w * 0.032, ft.baseY + w2 * 0.05, ft.baseZ + w2 * 0.028);
      ft.sprite.scale.set(ft.sx * (0.92 + 0.1 * w2), ft.sy * (0.88 + 0.18 * Math.abs(w)), 1);
      (ft.sprite.material as THREE.SpriteMaterial).rotation = w * 0.14;
    }
    fireHalo.scale.setScalar(0.95 + flick * 0.16);

    // Rising subtle round embers
    const arr = emberGeom.attributes.position.array as Float32Array;
    for (let i = 0; i < emberCount; i++) {
      const nearFire = i < 22;
      arr[i * 3] += Math.sin(elapsedSec * 1.4 + i) * 0.18 * dt;
      arr[i * 3 + 1] += emberSpd[i] * dt * (nearFire ? 0.82 : 0.24);
      if (arr[i * 3 + 1] > (nearFire ? 3.9 : 5.0)) {
        arr[i * 3 + 1] = nearFire ? 0.9 : 0.4;
        if (nearFire) {
          arr[i * 3] = 4.8 + (Math.sin(i * 12.9898) * 0.35);
          arr[i * 3 + 2] = -4.2 + (Math.cos(i * 4.1414) * 0.35);
        }
      }
    }
    emberGeom.attributes.position.needsUpdate = true;

    // Update electric welding flash & bouncing orange sparks
    if (weldTimer > 0) {
      weldTimer = Math.max(0, weldTimer - dt);
      weldLight.intensity = weldTimer > 0 ? (65 + Math.sin(elapsedSec * 90) * 35) * (weldTimer / 0.42) : 0;
    } else {
      weldLight.intensity = 0;
    }
    let wDirty = false;
    const wArr = wGeom.attributes.position.array as Float32Array;
    for (let i = 0; i < maxWeldSparks; i++) {
      if (wLife[i] <= 0) {
        wArr[i * 3 + 1] = -999;
        continue;
      }
      wDirty = true;
      wLife[i] -= dt;
      wVel[i * 3 + 1] -= 15 * dt;
      wArr[i * 3] += wVel[i * 3] * dt;
      wArr[i * 3 + 1] += wVel[i * 3 + 1] * dt;
      wArr[i * 3 + 2] += wVel[i * 3 + 2] * dt;
      if (wArr[i * 3 + 1] < 0.04) {
        wArr[i * 3 + 1] = 0.04;
        wVel[i * 3 + 1] = Math.abs(wVel[i * 3 + 1]) * 0.45;
        wVel[i * 3] *= 0.7;
        wVel[i * 3 + 2] *= 0.7;
      }
    }
    if (wDirty) wGeom.attributes.position.needsUpdate = true;
  };

  const setAccentColor = (_hex: string) => {
    // Night scrapyard uses strictly fire-orange & tungsten — no neon ring!
  };

  const dispose = () => {
    for (const g of ownedGeoms) g.dispose();
    for (const m of ownedMats) m.dispose();
  };

  return { group, turntable, triggerWeldSparks, update, setAccentColor, dispose };
}
