/**
 * SCORCHLINE — All 10 Handcrafted Flagship Routes (Exact 70/20/10 Split).
 *
 * Transcribed verbatim from docs/ROUTE_ATLAS.md and aligned with locked
 * src/core/types.ts contracts:
 * - USA (7 routes — 70%)
 * - Europe (2 routes — 20%)
 * - India (1 route — 10%)
 * Each route ships 3 variants: 'standard', 'reverse', 'storm'.
 */

import type {
  BoostPadDef,
  ControlPoint5,
  HazardDef,
  LandmarkDef,
  PickupDef,
  RampDef,
  RegionId,
  RouteDef,
  RouteLightingPalette,
  RouteVariant,
  ShortcutDef,
  SurfaceSegment,
  WeatherType,
} from '../core/types';
import { DEG2RAD } from '../core/math';
import { TrackSpline, type ObstacleColliderSpec, wrapS } from './spline';

export type WeatherKind = WeatherType;

export type BiomeKind =
  | 'mojave_canyon'
  | 'salt_flat'
  | 'red_mesa'
  | 'route66_boneyard'
  | 'detroit_foundry'
  | 'hoover_dam'
  | 'texas_gulf'
  | 'ruhrbahn'
  | 'alpine'
  | 'thar_monsoon';

export type LandmarkKind =
  | 'interstate_gantry'
  | 'billboard_twin'
  | 'red_rock_arch'
  | 'burned_tanker'
  | 'wind_turbine'
  | 'rocket_car_wreck'
  | 'timing_tower'
  | 'twin_mesa'
  | 'truss_bridge_span'
  | 'mining_trestle'
  | 'motel_sign'
  | 'diner_canopy'
  | 'school_bus_gate'
  | 'car_graveyard'
  | 'flare_stack'
  | 'assembly_crane'
  | 'viaduct_pillars'
  | 'blast_furnace'
  | 'dam_monolith'
  | 'intake_towers'
  | 'cliff_tunnel'
  | 'beached_boat'
  | 'oil_derrick'
  | 'tanker_bow'
  | 'highway_stilts'
  | 'cooling_tower'
  | 'autobahn_gantry'
  | 'pipe_bridge'
  | 'stone_viaduct'
  | 'alpine_tunnel'
  | 'spillway_wall'
  | 'palace_gateway'
  | 'stepwell_arches'
  | 'railway_overpass'
  | 'chai_fuel_shack';

export interface RouteTerrainPalette {
  readonly base: number;
  readonly accent: number;
  readonly cliff: number;
  readonly roughness: number;
  readonly textureSet: string;
  readonly rockiness: number;
  readonly mesaHeight: number;
}

export interface RouteDefinition extends RouteDef {
  readonly biome: BiomeKind;
  readonly hdriId: string;
  readonly guardrailStyle: 'steel' | 'concrete' | 'cliff_wall' | 'open_posts' | 'sandstone';
  readonly gold3LapSec: number;
  readonly silver3LapSec: number;
  readonly bronze3LapSec: number;
  readonly stormMusicSlot: string;
  readonly terrainPalette: RouteTerrainPalette;
  readonly crosswindMaxN: number;
}

function cp(rows: readonly (readonly [number, number, number, number, number])[]): ControlPoint5[] {
  return rows.map(([x, y, z, bankDeg, widthM]) => ({ x, y, z, bankDeg, widthM }));
}

function ramp(id: string, s: number, lateralOffset: number, widthM: number, lengthM: number, pitchDeg: number): RampDef {
  return {
    id,
    s,
    lateralOffset,
    widthM,
    lengthM,
    pitchDeg,
    heightM: Number((lengthM * Math.tan(pitchDeg * DEG2RAD)).toFixed(3)),
  };
}

function pad(id: string, s: number, lateralOffset: number, widthM = 5, lengthM = 14): BoostPadDef {
  return { id, s, lateralOffset, widthM, lengthM };
}

function scrap(id: string, s: number, lateralOffset: number, value: number): PickupDef {
  return { id, type: 'scrap', s, lateralOffset, radiusM: 2.6, value, cooldownSec: 12 };
}

function repair(id: string, s: number, lateralOffset: number, value = 45): PickupDef {
  return { id, type: 'repair', s, lateralOffset, radiusM: 2.8, value, cooldownSec: 18 };
}

function oil(id: string, s: number, lateralOffset: number, widthM = 8, lengthM = 14): HazardDef {
  return { id, type: 'oil_slick', s, lateralOffset, widthM, lengthM, radiusM: widthM * 0.5, damage: 0 };
}

function gate(id: string, s: number, damage = 18): HazardDef {
  return { id, type: 'barrel_gate', s, lateralOffset: 0, widthM: 12, lengthM: 4, radiusM: 2.2, damage };
}

function mines(id: string, s: number, lateralOffset: number, widthM = 8, lengthM = 18, damage = 28): HazardDef {
  return { id, type: 'mine_zone', s, lateralOffset, widthM, lengthM, radiusM: widthM * 0.5, damage };
}

function rockslide(id: string, s: number, sEnd: number, lateralOffset: number, damage = 24): HazardDef {
  return {
    id,
    type: 'rockslide',
    s,
    sEnd,
    lateralOffset,
    widthM: 8,
    lengthM: sEnd - s,
    radiusM: 4,
    damage,
  };
}

function lm(id: string, kind: LandmarkKind, s: number, lateralOffset: number, scale = 1): LandmarkDef {
  return {
    id,
    kind,
    s,
    lateralOffset,
    scale,
    side: Math.abs(lateralOffset) < 2 ? 'overhead' : lateralOffset > 0 ? 'right' : 'left',
  };
}

function reverseControlPoints(points: readonly ControlPoint5[]): ControlPoint5[] {
  const n = points.length;
  const out: ControlPoint5[] = [];
  for (let i = 0; i < n; i++) {
    const src = points[i === 0 ? 0 : n - i];
    // Negating bankDeg preserves exact physical slope when T flips to -T.
    out.push({ x: src.x, y: src.y, z: src.z, bankDeg: -src.bankDeg, widthM: src.widthM });
  }
  return out;
}

// ---------------------------------------------------------------------------
// ALL 10 FLAGSHIP ROUTES (Exact 7 USA / 2 Europe / 1 India)
// ---------------------------------------------------------------------------

export const ROUTES: readonly RouteDefinition[] = [
  // 1. USA — Mojave Bloodway
  {
    id: 'usa_mojave_bloodway',
    name: 'Mojave Bloodway',
    region: 'USA',
    tier: 1,
    biome: 'mojave_canyon',
    hdriId: 'wasteland_clouds_1k',
    guardrailStyle: 'steel',
    description:
      'Sun-scorched cracked I-15 highway carving through crimson sandstone canyons and rusted billboard switchbacks.',
    laps: 3,
    targetLapTimeSec: 69.9,
    gold3LapSec: 201,
    silver3LapSec: 226,
    bronze3LapSec: 260,
    shoulderWidthM: 3.5,
    crosswindMaxN: 0,
    musicSlots: ['track_07', 'track_08'],
    stormMusicSlot: 'track_08',
    lighting: {
      sunDir: [0.62, 0.54, -0.57],
      sunColor: 0xffd8a8,
      sunIntensity: 2.9,
      hemiSky: 0x7ba3c7,
      hemiGround: 0x5c2f18,
      hemiIntensity: 0.9,
      skyTop: 0x1f3c5c,
      skyHorizon: 0xd98b43,
      skyBottom: 0x5c3018,
      fogColor: 0xc48b52,
      fogDensity: 0.00095,
      exposure: 1.08,
      weather: 'clear_haze',
    },
    stormLighting: {
      sunDir: [-0.72, 0.22, -0.66],
      sunColor: 0xff9645,
      sunIntensity: 2.35,
      skyTop: 0x3a221c,
      skyHorizon: 0xc96f3a,
      fogColor: 0xaa5b2e,
      fogDensity: 0.00265,
      exposure: 1.15,
      weather: 'clear_dust',
    },
    controlPoints: cp([
      [0, 0, 0, 0, 22], [0, 0, -240, 0, 22], [30, 6, -480, 6, 20], [180, 18, -680, 10, 20],
      [400, 32, -720, 8, 18], [610, 28, -560, 12, 18], [700, 16, -320, 6, 18], [620, 6, -60, 8, 19],
      [740, 14, 180, -8, 18], [640, 26, 420, 10, 17], [420, 36, 520, 6, 17], [220, 22, 410, -10, 18],
      [140, 10, 250, 8, 19], [20, 2, 160, 4, 21],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1100, surface: 'cracked_asphalt' },
      { sStart: 1100, sEnd: 1900, surface: 'red_dirt' },
      { sStart: 1900, sEnd: 2750, surface: 'cracked_asphalt' },
      { sStart: 2750, sEnd: 3500, surface: 'asphalt' },
    ],
    ramps: [ramp('moj_r1', 960, 0, 8, 12, 16), ramp('moj_r2', 2680, 1.5, 8, 12, 15)],
    boostPads: [pad('moj_b1', 210, 0), pad('moj_b2', 1480, -2), pad('moj_b3', 2900, 0)],
    pickups: [
      scrap('moj_s1', 450, 4, 35),
      scrap('moj_s2', 1180, -3, 40),
      scrap('moj_s3', 2040, 3, 40),
      scrap('moj_s4', 2780, -4, 45),
      repair('moj_p1', 1020, -4.5, 40),
      repair('moj_p2', 2440, 4, 40),
    ],
    hazards: [gate('moj_h1', 760, 18), oil('moj_h2', 2180, -1.5, 8, 14), gate('moj_h3', 2510, 18)],
    shortcuts: [
      { id: 'moj_sc1', sStart: 1720, sEnd: 1940, lateralOffset: -9, widthM: 6, timeSaveSec: 1.9, surface: 'red_dirt' },
    ],
    landmarks: [
      lm('moj_l1', 'interstate_gantry', 165, 0, 1),
      lm('moj_l2', 'billboard_twin', 620, 16, 1),
      lm('moj_l3', 'red_rock_arch', 1420, 0, 1.2),
      lm('moj_l4', 'burned_tanker', 2380, 11, 1),
    ],
    terrainPalette: {
      base: 0xa8643a,
      accent: 0xc98552,
      cliff: 0x6e341c,
      roughness: 0.94,
      textureSet: 'canyon_rock',
      rockiness: 0.85,
      mesaHeight: 46,
    },
  },

  // 2. USA — Bonneville Rust Flats
  {
    id: 'usa_bonneville_rust',
    name: 'Bonneville Rust Flats',
    region: 'USA',
    tier: 1,
    biome: 'salt_flat',
    hdriId: 'desert_clear_1k',
    guardrailStyle: 'open_posts',
    description:
      'Blinding high-speed salt flat expanse dotted with rusted land-speed jet-car hulls, towering dead wind turbines, and sudden salt-dust crosswinds.',
    laps: 3,
    targetLapTimeSec: 73.4,
    gold3LapSec: 211,
    silver3LapSec: 238,
    bronze3LapSec: 273,
    shoulderWidthM: 12.0,
    crosswindMaxN: 900,
    musicSlots: ['track_09', 'track_10'],
    stormMusicSlot: 'track_10',
    lighting: {
      sunDir: [0.45, 0.72, -0.53],
      sunColor: 0xfff1dc,
      sunIntensity: 3.1,
      hemiSky: 0x8bb2d9,
      hemiGround: 0x8c7b66,
      hemiIntensity: 1.05,
      skyTop: 0x244a75,
      skyHorizon: 0xdfd3bc,
      skyBottom: 0xafa088,
      fogColor: 0xcfc2ab,
      fogDensity: 0.0008,
      exposure: 1.04,
      weather: 'salt_gusts',
    },
    stormLighting: {
      sunColor: 0xffd49c,
      sunIntensity: 2.2,
      skyTop: 0x4c4237,
      skyHorizon: 0xcca97b,
      fogColor: 0xc29c6a,
      fogDensity: 0.00285,
      exposure: 1.12,
      weather: 'salt_gusts',
    },
    controlPoints: cp([
      [0, 0, 0, 0, 28], [0, 0, -320, 0, 28], [40, 0, -640, 8, 28], [260, 2, -880, 14, 26],
      [580, 2, -860, 14, 26], [800, 0, -600, 8, 26], [820, 0, -260, 0, 24], [680, 0, 20, -6, 22],
      [800, 0, 300, 10, 24], [660, 2, 580, 14, 26], [360, 2, 680, 12, 26], [100, 0, 500, 8, 26],
      [10, 0, 250, 0, 28],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1600, surface: 'salt_flat' },
      { sStart: 1600, sEnd: 2450, surface: 'cracked_asphalt' },
      { sStart: 2450, sEnd: 4400, surface: 'salt_flat' },
    ],
    ramps: [ramp('bon_r1', 1850, 0, 10, 14, 15), ramp('bon_r2', 3450, -2, 10, 14, 16)],
    boostPads: [
      pad('bon_b1', 320, 0, 6, 16),
      pad('bon_b2', 1280, 3, 6, 16),
      pad('bon_b3', 2240, -2, 6, 16),
      pad('bon_b4', 3360, 2, 6, 16),
    ],
    pickups: [
      scrap('bon_s1', 650, -5, 35),
      scrap('bon_s2', 1520, 6, 40),
      scrap('bon_s3', 2680, -5, 45),
      scrap('bon_s4', 3680, 5, 45),
      repair('bon_p1', 1120, 6, 40),
      repair('bon_p2', 3020, -6, 40),
    ],
    hazards: [mines('bon_h1', 2550, 10, 10, 24, 28)],
    shortcuts: [],
    landmarks: [
      lm('bon_l1', 'timing_tower', 0, -22, 1),
      lm('bon_l2', 'wind_turbine', 900, 38, 1.3),
      lm('bon_l3', 'rocket_car_wreck', 1380, -19, 1),
      lm('bon_l4', 'wind_turbine', 2100, -42, 1.2),
      lm('bon_l5', 'wind_turbine', 3200, 40, 1.4),
    ],
    terrainPalette: {
      base: 0xdfd5c3,
      accent: 0xefe7d8,
      cliff: 0x9e8f7a,
      roughness: 0.78,
      textureSet: 'salt_cracked_earth',
      rockiness: 0.14,
      mesaHeight: 16,
    },
  },

  // 3. USA — Red Mesa Gorge
  {
    id: 'usa_red_mesa_gorge',
    name: 'Red Mesa Gorge',
    region: 'USA',
    tier: 2,
    biome: 'red_mesa',
    hdriId: 'wasteland_clouds_1k',
    guardrailStyle: 'cliff_wall',
    description:
      'Monument-Valley cathedral sandstone spires, sweeping cliffside switchbacks, and a terrifying rickety steel-truss canyon jump bridge.',
    laps: 3,
    targetLapTimeSec: 82.9,
    gold3LapSec: 239,
    silver3LapSec: 269,
    bronze3LapSec: 308,
    shoulderWidthM: 3.5,
    crosswindMaxN: 300,
    musicSlots: ['track_11'],
    stormMusicSlot: 'track_11',
    lighting: {
      sunDir: [0.78, 0.34, -0.52],
      sunColor: 0xff9f5a,
      sunIntensity: 3.0,
      hemiSky: 0x6f8eb3,
      hemiGround: 0x4f2114,
      hemiIntensity: 0.88,
      skyTop: 0x1e3252,
      skyHorizon: 0xd97338,
      skyBottom: 0x542212,
      fogColor: 0xb85f34,
      fogDensity: 0.00105,
      exposure: 1.1,
      weather: 'clear_dust',
    },
    stormLighting: {
      sunIntensity: 2.2,
      fogColor: 0x9e4722,
      fogDensity: 0.0028,
      skyTop: 0x261829,
      skyHorizon: 0xc95c26,
      exposure: 1.15,
      weather: 'clear_dust',
    },
    controlPoints: cp([
      [0, 12, 0, 0, 20], [0, 14, -220, 0, 20], [-80, 26, -460, -8, 18], [-30, 48, -700, 10, 17],
      [200, 54, -840, 12, 17], [440, 36, -780, 8, 16], [600, 18, -560, 0, 16], [660, 18, -320, 0, 16],
      [540, 4, -80, -10, 18], [640, -6, 180, 8, 18], [520, -10, 440, 12, 17], [260, 0, 540, 8, 17],
      [60, 18, 380, 6, 18], [0, 14, 180, 0, 20],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1450, surface: 'red_dirt' },
      { sStart: 1450, sEnd: 1850, surface: 'steel_grate' },
      { sStart: 1850, sEnd: 3050, surface: 'red_dirt' },
      { sStart: 3050, sEnd: 3900, surface: 'cracked_asphalt' },
    ],
    ramps: [ramp('rmg_r1', 1620, 0, 8, 12, 19), ramp('rmg_r2', 2980, 1, 8, 12, 16)],
    boostPads: [pad('rmg_b1', 380, 0), pad('rmg_b2', 1520, 0), pad('rmg_b3', 2740, -2)],
    pickups: [
      scrap('rmg_s1', 520, -3.5, 45),
      scrap('rmg_s2', 1340, 3.5, 45),
      scrap('rmg_s3', 2140, -3, 50),
      scrap('rmg_s4', 3180, 3.5, 50),
      repair('rmg_p1', 1090, 3.5, 45),
      repair('rmg_p2', 2620, -3.5, 45),
    ],
    hazards: [rockslide('rmg_h1', 820, 980, 2, 24), oil('rmg_h2', 1180, -1.5, 7, 12)],
    shortcuts: [
      { id: 'rmg_sc1', sStart: 2200, sEnd: 2480, lateralOffset: 8, widthM: 6, timeSaveSec: 2.2, surface: 'red_dirt' },
    ],
    landmarks: [
      lm('rmg_l1', 'twin_mesa', 650, -90, 1.5),
      lm('rmg_l2', 'truss_bridge_span', 1650, 0, 1),
      lm('rmg_l3', 'twin_mesa', 2100, 105, 1.4),
      lm('rmg_l4', 'mining_trestle', 2550, -20, 1),
    ],
    terrainPalette: {
      base: 0x9c4324,
      accent: 0xc76434,
      cliff: 0x5e2112,
      roughness: 0.96,
      textureSet: 'canyon_rock',
      rockiness: 1.0,
      mesaHeight: 68,
    },
  },

  // 4. USA — Route 66 Bone Yard
  {
    id: 'usa_route66_boneyard',
    name: 'Route 66 Bone Yard',
    region: 'USA',
    tier: 2,
    biome: 'route66_boneyard',
    hdriId: 'industrial_sunset_1k',
    guardrailStyle: 'steel',
    description:
      'Sun-bleached ghost town highway lined with abandoned neon-dead motels, rusted Cadillac ribs, school-bus chicanes, and roaring flaming barrel gates.',
    laps: 3,
    targetLapTimeSec: 70.5,
    gold3LapSec: 203,
    silver3LapSec: 228,
    bronze3LapSec: 262,
    shoulderWidthM: 4.5,
    crosswindMaxN: 0,
    musicSlots: ['track_12', 'track_13'],
    stormMusicSlot: 'track_13',
    lighting: {
      sunDir: [-0.75, 0.25, -0.61],
      sunColor: 0xffb466,
      sunIntensity: 2.7,
      hemiSky: 0x5a6e91,
      hemiGround: 0x3f2414,
      hemiIntensity: 0.85,
      skyTop: 0x1a2845,
      skyHorizon: 0xd46b35,
      skyBottom: 0x381d12,
      fogColor: 0x9e542e,
      fogDensity: 0.00115,
      exposure: 1.14,
      weather: 'amber_dusk',
    },
    stormLighting: {
      sunDir: [-0.8, 0.08, -0.59],
      sunColor: 0xff7d3b,
      sunIntensity: 1.35,
      hemiSky: 0x2f294a,
      hemiGround: 0x241712,
      hemiIntensity: 0.65,
      skyTop: 0x0d0b1a,
      skyHorizon: 0x592d29,
      skyBottom: 0x160d0b,
      fogColor: 0x2d1c1d,
      fogDensity: 0.00245,
      exposure: 1.24,
      weather: 'amber_dusk',
      ambientHeadlights: true,
    },
    controlPoints: cp([
      [0, 0, 0, 0, 22], [0, 0, -260, 0, 22], [80, 0, -500, 6, 20], [320, 8, -620, 8, 19],
      [540, 2, -520, -6, 18], [620, 0, -280, 4, 19], [480, 0, -120, -8, 18], [580, 4, 140, 8, 18],
      [720, 10, 360, 10, 18], [540, 6, 560, 12, 19], [260, 2, 520, 8, 20], [80, 0, 340, 4, 21],
      [10, 0, 160, 0, 22],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1500, surface: 'cracked_asphalt' },
      { sStart: 1500, sEnd: 2050, surface: 'sand' },
      { sStart: 2050, sEnd: 3600, surface: 'cracked_asphalt' },
    ],
    ramps: [ramp('r66_r1', 640, -1.5, 8, 12, 16), ramp('r66_r2', 2420, 1.5, 8, 12, 17)],
    boostPads: [pad('r66_b1', 300, 0), pad('r66_b2', 1680, -2), pad('r66_b3', 2820, 0)],
    pickups: [
      scrap('r66_s1', 440, 4, 45),
      scrap('r66_s2', 980, -4, 45),
      scrap('r66_s3', 1580, 4.5, 50),
      scrap('r66_s4', 2150, -4, 50),
      scrap('r66_s5', 2740, 4, 55),
      repair('r66_p1', 1120, 4.5, 45),
      repair('r66_p2', 2560, -4.5, 45),
    ],
    hazards: [
      gate('r66_h1', 160, 18),
      oil('r66_h2', 1540, 0, 8, 14),
      gate('r66_h3', 1820, 18),
      mines('r66_h4', 2280, -3.5, 8, 18, 28),
      gate('r66_h5', 2940, 18),
    ],
    shortcuts: [
      { id: 'r66_sc1', sStart: 1160, sEnd: 1380, lateralOffset: 9, widthM: 5.5, timeSaveSec: 1.8, surface: 'sand' },
    ],
    landmarks: [
      lm('r66_l1', 'motel_sign', 360, -18, 1),
      lm('r66_l2', 'diner_canopy', 1240, 20, 1),
      lm('r66_l3', 'school_bus_gate', 1820, 0, 1),
      lm('r66_l4', 'car_graveyard', 2550, -22, 1),
    ],
    terrainPalette: {
      base: 0x9c7853,
      accent: 0xbfa074,
      cliff: 0x66482f,
      roughness: 0.94,
      textureSet: 'desert_sand',
      rockiness: 0.45,
      mesaHeight: 28,
    },
  },

  // 5. USA — Detroit Foundry Run
  {
    id: 'usa_detroit_foundry',
    name: 'Detroit Foundry Run',
    region: 'USA',
    tier: 3,
    biome: 'detroit_foundry',
    hdriId: 'industrial_sunset_1k',
    guardrailStyle: 'concrete',
    description:
      'Collapsed Rustbelt auto-plant viaducts, elevated I-94 broken ramps, roaring refinery fire stacks, and glowing molten slag trenches.',
    laps: 3,
    targetLapTimeSec: 84.9,
    gold3LapSec: 245,
    silver3LapSec: 275,
    bronze3LapSec: 316,
    shoulderWidthM: 3.5,
    crosswindMaxN: 0,
    musicSlots: ['track_14'],
    stormMusicSlot: 'track_14',
    lighting: {
      sunDir: [0.35, 0.42, -0.84],
      sunColor: 0xff914d,
      sunIntensity: 2.5,
      hemiSky: 0x566c80,
      hemiGround: 0x38241b,
      hemiIntensity: 0.86,
      skyTop: 0x1d2c36,
      skyHorizon: 0xc26e36,
      skyBottom: 0x291e1a,
      fogColor: 0x70513f,
      fogDensity: 0.00125,
      exposure: 1.16,
      weather: 'ash_embers',
    },
    stormLighting: {
      sunColor: 0xff6e30,
      sunIntensity: 1.65,
      skyTop: 0x100f14,
      skyHorizon: 0x703421,
      fogColor: 0x3a2926,
      fogDensity: 0.00265,
      exposure: 1.24,
      weather: 'ash_embers',
      ambientHeadlights: true,
    },
    controlPoints: cp([
      [0, 8, 0, 0, 22], [0, 10, -280, 0, 22], [-120, 16, -540, -10, 20], [-80, 22, -820, 10, 19],
      [180, 24, -960, 12, 19], [460, 18, -860, 8, 18], [560, 4, -600, 0, 18], [420, 0, -340, -8, 17],
      [560, 2, -80, 10, 18], [740, 12, 180, 8, 18], [640, 18, 440, 12, 19], [380, 14, 560, 8, 20],
      [140, 8, 420, 6, 20], [10, 8, 200, 0, 22],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1600, surface: 'concrete' },
      { sStart: 1600, sEnd: 2550, surface: 'steel_grate' },
      { sStart: 2550, sEnd: 4300, surface: 'cracked_asphalt' },
    ],
    ramps: [ramp('det_r1', 1380, 0, 8, 12, 18), ramp('det_r2', 3160, -1.5, 8, 12, 16)],
    boostPads: [
      pad('det_b1', 280, 0),
      pad('det_b2', 1240, 0),
      pad('det_b3', 2220, -2),
      pad('det_b4', 3480, 2),
    ],
    pickups: [
      scrap('det_s1', 560, 4, 50),
      scrap('det_s2', 1720, -4, 55),
      scrap('det_s3', 2740, 3.5, 55),
      scrap('det_s4', 3640, -4, 60),
      repair('det_p1', 1490, -4.5, 45),
      repair('det_p2', 2980, 4, 45),
    ],
    hazards: [
      oil('det_h1', 1950, 1.5, 8, 14),
      gate('det_h2', 2150, 20),
      mines('det_h3', 2680, 3.5, 8, 18, 28),
      oil('det_h4', 3360, -1.5, 8, 14),
    ],
    shortcuts: [
      { id: 'det_sc1', sStart: 2300, sEnd: 2560, lateralOffset: -9, widthM: 6, timeSaveSec: 2.0, surface: 'concrete' },
    ],
    landmarks: [
      lm('det_l1', 'flare_stack', 380, -28, 1.2),
      lm('det_l2', 'assembly_crane', 850, 24, 1),
      lm('det_l3', 'flare_stack', 1620, 30, 1.3),
      lm('det_l4', 'viaduct_pillars', 2100, -18, 1),
      lm('det_l5', 'blast_furnace', 3020, 32, 1.1),
      lm('det_l6', 'flare_stack', 3420, -26, 1.1),
    ],
    terrainPalette: {
      base: 0x4b433f,
      accent: 0x63534a,
      cliff: 0x332c29,
      roughness: 0.92,
      textureSet: 'concrete_worn',
      rockiness: 0.35,
      mesaHeight: 22,
    },
  },

  // 6. USA — Hoover Dustbowl Dam
  {
    id: 'usa_hoover_dam',
    name: 'Hoover Dustbowl Dam',
    region: 'USA',
    tier: 3,
    biome: 'hoover_dam',
    hdriId: 'desert_clear_1k',
    guardrailStyle: 'concrete',
    description:
      'Dramatic curved concrete dam crest high above a bone-dry cracked reservoir canyon, diving down a tight cliffside spiral descent.',
    laps: 3,
    targetLapTimeSec: 70.1,
    gold3LapSec: 202,
    silver3LapSec: 227,
    bronze3LapSec: 261,
    shoulderWidthM: 3.0,
    crosswindMaxN: 0,
    musicSlots: ['track_15'],
    stormMusicSlot: 'track_15',
    lighting: {
      sunDir: [0.55, 0.78, -0.3],
      sunColor: 0xffe6c4,
      sunIntensity: 3.2,
      hemiSky: 0x7ea1c4,
      hemiGround: 0x614e3a,
      hemiIntensity: 0.98,
      skyTop: 0x1f4166,
      skyHorizon: 0xcfb997,
      skyBottom: 0x6e5b46,
      fogColor: 0xb8a58c,
      fogDensity: 0.0009,
      exposure: 1.02,
      weather: 'clear_haze',
    },
    stormLighting: {
      sunColor: 0xa8b8d0,
      sunIntensity: 1.25,
      hemiSky: 0x2f3848,
      hemiGround: 0x1f1c18,
      skyTop: 0x0d111a,
      skyHorizon: 0x3c4352,
      fogColor: 0x282d38,
      fogDensity: 0.00235,
      exposure: 1.22,
      weather: 'clear_dust',
      ambientHeadlights: true,
    },
    controlPoints: cp([
      [0, 42, 0, 0, 19], [20, 42, -240, 0, 19], [140, 42, -460, 6, 18], [360, 42, -520, 6, 18],
      [560, 40, -400, 8, 18], [660, 24, -180, 10, 17], [600, 4, 80, 12, 17], [420, -16, 280, -8, 18],
      [280, -24, 500, 10, 18], [40, -22, 540, 12, 19], [-160, -8, 380, 8, 18], [-180, 14, 160, 10, 18],
      [-60, 32, 100, 6, 19],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1020, surface: 'concrete' },
      { sStart: 1020, sEnd: 1600, surface: 'stone_cobble' },
      { sStart: 1600, sEnd: 2550, surface: 'red_dirt' },
      { sStart: 2550, sEnd: 3300, surface: 'concrete' },
    ],
    ramps: [ramp('hoo_r1', 1540, 0, 8, 12, 17)],
    boostPads: [pad('hoo_b1', 240, 0), pad('hoo_b2', 1760, 0), pad('hoo_b3', 2660, 0)],
    pickups: [
      scrap('hoo_s1', 460, -3.5, 50),
      scrap('hoo_s2', 1080, 3, 50),
      scrap('hoo_s3', 1960, -3.5, 55),
      scrap('hoo_s4', 2520, 3.5, 55),
      repair('hoo_p1', 940, 3.5, 45),
      repair('hoo_p2', 2220, -3.5, 45),
    ],
    hazards: [rockslide('hoo_h1', 1320, 1420, 2, 24), oil('hoo_h2', 2280, -1.5, 7.5, 12)],
    shortcuts: [],
    landmarks: [
      lm('hoo_l1', 'dam_monolith', 620, 26, 1),
      lm('hoo_l2', 'intake_towers', 540, -22, 1),
      lm('hoo_l3', 'cliff_tunnel', 1235, 0, 1),
      lm('hoo_l4', 'beached_boat', 2050, 22, 1),
    ],
    terrainPalette: {
      base: 0x8c765d,
      accent: 0xaba08e,
      cliff: 0x544638,
      roughness: 0.93,
      textureSet: 'concrete_worn',
      rockiness: 0.78,
      mesaHeight: 54,
    },
  },

  // 7. USA — Texas Gulf Scrapway
  {
    id: 'usa_texas_scrapway',
    name: 'Texas Gulf Scrapway',
    region: 'USA',
    tier: 3,
    biome: 'texas_gulf',
    hdriId: 'wasteland_clouds_1k',
    guardrailStyle: 'steel',
    description:
      'Hurricane-bleached coastal causeway slicing across salt marshes, sunken oil rigs, twisted highway stilts, and roaring squall gusts.',
    laps: 3,
    targetLapTimeSec: 79.5,
    gold3LapSec: 229,
    silver3LapSec: 258,
    bronze3LapSec: 296,
    shoulderWidthM: 5.0,
    crosswindMaxN: 1100,
    musicSlots: ['track_16', 'track_17'],
    stormMusicSlot: 'track_17',
    lighting: {
      sunDir: [0.42, 0.36, -0.83],
      sunColor: 0xffd296,
      sunIntensity: 2.6,
      hemiSky: 0x628096,
      hemiGround: 0x423a2c,
      hemiIntensity: 0.92,
      skyTop: 0x1b3038,
      skyHorizon: 0xc49452,
      skyBottom: 0x453d2e,
      fogColor: 0x8f7d5e,
      fogDensity: 0.00115,
      exposure: 1.08,
      weather: 'storm_front',
    },
    stormLighting: {
      sunColor: 0xe8b67d,
      sunIntensity: 1.7,
      skyTop: 0x1e282b,
      skyHorizon: 0x786c52,
      fogColor: 0x665d47,
      fogDensity: 0.0029,
      exposure: 1.18,
      weather: 'storm_front',
      ambientHeadlights: true,
    },
    controlPoints: cp([
      [0, 4, 0, 0, 22], [0, 6, -300, 0, 22], [60, 10, -600, 6, 20], [280, 12, -840, 10, 20],
      [580, 4, -820, 8, 20], [800, 2, -580, 6, 20], [840, 10, -260, 0, 19], [720, 2, 40, -8, 18],
      [820, 4, 340, 10, 19], [620, 12, 580, 12, 20], [320, 10, 640, 8, 20], [80, 4, 480, 6, 21],
      [0, 4, 240, 0, 22],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1450, surface: 'cracked_asphalt' },
      { sStart: 1450, sEnd: 2150, surface: 'concrete' },
      { sStart: 2150, sEnd: 2900, surface: 'sand' },
      { sStart: 2900, sEnd: 4300, surface: 'cracked_asphalt' },
    ],
    ramps: [ramp('tex_r1', 1820, 0, 8, 12, 18), ramp('tex_r2', 3220, 1.5, 8, 12, 15)],
    boostPads: [
      pad('tex_b1', 340, 0),
      pad('tex_b2', 1620, 0),
      pad('tex_b3', 2660, -2),
      pad('tex_b4', 3560, 2),
    ],
    pickups: [
      scrap('tex_s1', 580, -4, 55),
      scrap('tex_s2', 1520, 4, 55),
      scrap('tex_s3', 2420, -4, 60),
      scrap('tex_s4', 3440, 4, 60),
      repair('tex_p1', 1240, 4, 45),
      repair('tex_p2', 2980, -4, 45),
    ],
    hazards: [mines('tex_h1', 1480, 4, 8, 18, 28), oil('tex_h2', 3040, -1.5, 8, 14)],
    shortcuts: [
      { id: 'tex_sc1', sStart: 2250, sEnd: 2540, lateralOffset: -9, widthM: 6, timeSaveSec: 2.1, surface: 'red_mud' },
    ],
    landmarks: [
      lm('tex_l1', 'oil_derrick', 850, 34, 1.2),
      lm('tex_l2', 'oil_derrick', 1750, -36, 1.3),
      lm('tex_l3', 'highway_stilts', 1950, 18, 1),
      lm('tex_l4', 'tanker_bow', 2520, 30, 1.2),
    ],
    terrainPalette: {
      base: 0x7a7059,
      accent: 0x9c9072,
      cliff: 0x474237,
      roughness: 0.88,
      textureSet: 'gravel_stones',
      rockiness: 0.25,
      mesaHeight: 14,
    },
  },

  // 8. Europe — Ruhrbahn Zero
  {
    id: 'eu_ruhrbahn_zero',
    name: 'Ruhrbahn Zero',
    region: 'Europe',
    tier: 4,
    biome: 'ruhrbahn',
    hdriId: 'storm_overcast_1k',
    guardrailStyle: 'steel',
    description:
      'Shattered German Autobahn tearing through massive rusted steelworks, collapsed cooling towers, banked cloverleaf sweeping arcs, and crackling twilight storm.',
    laps: 3,
    targetLapTimeSec: 85.4,
    gold3LapSec: 246,
    silver3LapSec: 277,
    bronze3LapSec: 318,
    shoulderWidthM: 4.0,
    crosswindMaxN: 900,
    musicSlots: ['track_18', 'track_19', 'track_20'],
    stormMusicSlot: 'track_20',
    lighting: {
      sunDir: [-0.6, 0.22, -0.77],
      sunColor: 0xa6c4e8,
      sunIntensity: 2.1,
      hemiSky: 0x506987,
      hemiGround: 0x242228,
      hemiIntensity: 0.85,
      skyTop: 0x17202c,
      skyHorizon: 0x506072,
      skyBottom: 0x1d2026,
      fogColor: 0x3d4857,
      fogDensity: 0.00115,
      exposure: 1.2,
      weather: 'twilight_ash_storm',
    },
    stormLighting: {
      sunColor: 0x8fb4e8,
      sunIntensity: 1.5,
      hemiSky: 0x374868,
      hemiGround: 0x1a1920,
      skyTop: 0x0b0e1c,
      skyHorizon: 0x42425e,
      fogColor: 0x2c2f42,
      fogDensity: 0.00255,
      exposure: 1.28,
      weather: 'twilight_ash_storm',
      ambientHeadlights: true,
    },
    controlPoints: cp([
      [0, 0, 0, 0, 26], [0, 0, -340, 0, 26], [40, 4, -680, 6, 24], [260, 10, -960, 12, 24],
      [580, 16, -1040, 14, 22], [880, 18, -860, 12, 22], [980, 8, -540, 8, 22], [860, 0, -220, -6, 20],
      [980, 2, 120, 10, 22], [880, 8, 460, 14, 22], [600, 12, 680, 12, 24], [260, 6, 660, 8, 24],
      [40, 2, 420, 4, 25], [0, 0, 200, 0, 26],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 2200, surface: 'asphalt' },
      { sStart: 2200, sEnd: 2900, surface: 'concrete' },
      { sStart: 2900, sEnd: 5000, surface: 'cracked_asphalt' },
    ],
    ramps: [ramp('ruh_r1', 2040, 0, 9, 14, 15), ramp('ruh_r2', 3860, 1.5, 9, 14, 16)],
    boostPads: [
      pad('ruh_b1', 300, 0, 5.5, 16),
      pad('ruh_b2', 1120, 2, 5.5, 16),
      pad('ruh_b3', 2340, -2, 5.5, 16),
      pad('ruh_b4', 3260, 0, 5.5, 16),
      pad('ruh_b5', 4180, 0, 5.5, 16),
    ],
    pickups: [
      scrap('ruh_s1', 760, -4.5, 65),
      scrap('ruh_s2', 1840, 4.5, 65),
      scrap('ruh_s3', 2960, -4, 70),
      scrap('ruh_s4', 4020, 4.5, 70),
      repair('ruh_p1', 1620, -5, 50),
      repair('ruh_p2', 3540, 5, 50),
    ],
    hazards: [
      oil('ruh_h1', 1440, 2, 9, 16),
      mines('ruh_h2', 2680, -4.5, 8.5, 18, 30),
      oil('ruh_h3', 3420, -2, 9, 16),
    ],
    shortcuts: [],
    landmarks: [
      lm('ruh_l1', 'autobahn_gantry', 185, 0, 1),
      lm('ruh_l2', 'cooling_tower', 1150, 44, 1.2),
      lm('ruh_l3', 'autobahn_gantry', 1780, 0, 1),
      lm('ruh_l4', 'pipe_bridge', 2550, 0, 1),
      lm('ruh_l5', 'autobahn_gantry', 3150, 0, 1),
      lm('ruh_l6', 'cooling_tower', 3450, -46, 1.3),
    ],
    terrainPalette: {
      base: 0x3f424a,
      accent: 0x545761,
      cliff: 0x282b33,
      roughness: 0.9,
      textureSet: 'concrete_worn',
      rockiness: 0.3,
      mesaHeight: 24,
    },
  },

  // 9. Europe — Alpine Fracture
  {
    id: 'eu_alpine_fracture',
    name: 'Alpine Fracture',
    region: 'Europe',
    tier: 4,
    biome: 'alpine',
    hdriId: 'storm_overcast_1k',
    guardrailStyle: 'cliff_wall',
    description:
      'Shattered Swiss-Italian mountain pass with majestic ruined stone viaduct arches, half-collapsed concrete snow tunnel, bone-dry dam spillway, and slate-grey overcast chill.',
    laps: 3,
    targetLapTimeSec: 104.6,
    gold3LapSec: 301,
    silver3LapSec: 339,
    bronze3LapSec: 389,
    shoulderWidthM: 3.0,
    crosswindMaxN: 450,
    musicSlots: ['track_21', 'track_22'],
    stormMusicSlot: 'track_22',
    lighting: {
      sunDir: [0.3, 0.58, -0.75],
      sunColor: 0xd5dee8,
      sunIntensity: 2.2,
      hemiSky: 0x6a83a1,
      hemiGround: 0x383c42,
      hemiIntensity: 0.98,
      skyTop: 0x17202c,
      skyHorizon: 0x687a8c,
      skyBottom: 0x3f464f,
      fogColor: 0x5e6e7d,
      fogDensity: 0.00115,
      exposure: 1.14,
      weather: 'alpine_sleet_mist',
    },
    stormLighting: {
      sunColor: 0xe2ebf5,
      sunIntensity: 1.75,
      skyTop: 0x606d7d,
      skyHorizon: 0xc5cfd9,
      fogColor: 0xb5c0cc,
      fogDensity: 0.00305,
      exposure: 1.18,
      weather: 'alpine_sleet_mist',
    },
    controlPoints: cp([
      [0, 30, 0, 0, 20], [0, 34, -260, 0, 20], [-100, 48, -540, -8, 18], [-60, 70, -840, 10, 17],
      [180, 88, -1060, 12, 17], [480, 96, -1020, 14, 17], [760, 84, -800, 10, 16], [880, 62, -500, 6, 17],
      [740, 34, -220, -10, 17], [860, 12, 80, 10, 17], [740, -4, 380, 12, 18], [460, 0, 580, 10, 18],
      [180, 12, 520, 8, 18], [20, 22, 300, 4, 19], [0, 28, 140, 0, 20],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1500, surface: 'asphalt' },
      { sStart: 1500, sEnd: 2100, surface: 'stone_cobble' },
      { sStart: 2100, sEnd: 2550, surface: 'concrete' },
      { sStart: 2550, sEnd: 3450, surface: 'cracked_asphalt' },
      { sStart: 3450, sEnd: 4800, surface: 'asphalt' },
    ],
    ramps: [ramp('alp_r1', 2680, 0, 8, 12, 17), ramp('alp_r2', 3680, -1.5, 8, 12, 16)],
    boostPads: [pad('alp_b1', 340, 0), pad('alp_b2', 1620, 0), pad('alp_b3', 2880, 0), pad('alp_b4', 3920, 0)],
    pickups: [
      scrap('alp_s1', 680, -3.5, 65),
      scrap('alp_s2', 1860, 3.5, 65),
      scrap('alp_s3', 2940, -3.5, 70),
      scrap('alp_s4', 3820, 3.5, 70),
      repair('alp_p1', 1420, 3.5, 50),
      repair('alp_p2', 3320, -3.5, 50),
    ],
    hazards: [
      rockslide('alp_h1', 900, 1000, 2, 26),
      oil('alp_h2', 1720, -1.5, 8, 14),
      rockslide('alp_h3', 2700, 2800, -2, 26),
      oil('alp_h4', 3250, 1.5, 8, 14),
    ],
    shortcuts: [
      { id: 'alp_sc1', sStart: 2060, sEnd: 2380, lateralOffset: 8, widthM: 5, timeSaveSec: 2.3, surface: 'stone_cobble' },
    ],
    landmarks: [
      lm('alp_l1', 'stone_viaduct', 1740, 0, 1),
      lm('alp_l2', 'alpine_tunnel', 2290, 0, 1),
      lm('alp_l3', 'spillway_wall', 3150, 30, 1.2),
    ],
    terrainPalette: {
      base: 0x5c636b,
      accent: 0x98a3ad,
      cliff: 0x3a4047,
      roughness: 0.91,
      textureSet: 'gravel_stones',
      rockiness: 0.95,
      mesaHeight: 82,
    },
  },

  // 10. India — Thar Monsoon Corridor (Grand Fury Finale!)
  {
    id: 'in_thar_monsoon',
    name: 'Thar Monsoon Corridor',
    region: 'India',
    tier: 5,
    biome: 'thar_monsoon',
    hdriId: 'monsoon_dusk_1k',
    guardrailStyle: 'sandstone',
    description:
      'Dramatic Rajasthan desert ruins fused with red-clay monsoon highway, carved sandstone stepwell arches, rusted steel railway overpass, dust-pink golden hour breaking into an ochre gale, and a crumbling palace gateway.',
    laps: 3,
    targetLapTimeSec: 103.2,
    gold3LapSec: 297,
    silver3LapSec: 334,
    bronze3LapSec: 384,
    shoulderWidthM: 4.5,
    crosswindMaxN: 450,
    musicSlots: ['track_23', 'track_24', 'track_25'],
    stormMusicSlot: 'track_25',
    lighting: {
      sunDir: [0.76, 0.3, -0.58],
      sunColor: 0xffb082,
      sunIntensity: 3.0,
      hemiSky: 0x6e5f8f,
      hemiGround: 0x592b18,
      hemiIntensity: 0.94,
      skyTop: 0x221933,
      skyHorizon: 0xcc5e2e,
      skyBottom: 0x5c2b17,
      fogColor: 0xb8663b,
      fogDensity: 0.00105,
      exposure: 1.08,
      weather: 'golden_dust',
    },
    stormLighting: {
      sunColor: 0xff9638,
      sunIntensity: 2.4,
      hemiSky: 0xc77a3f,
      hemiGround: 0x542a16,
      skyTop: 0x5e341d,
      skyHorizon: 0xcf7d36,
      skyBottom: 0x4f2814,
      fogColor: 0xb86c32,
      fogDensity: 0.0029,
      exposure: 1.18,
      weather: 'ochre_monsoon_gale',
    },
    controlPoints: cp([
      [0, 0, 0, 0, 24], [0, 2, -320, 0, 24], [-80, 8, -640, -8, 22], [60, 18, -940, 10, 20],
      [320, 26, -1120, 12, 20], [660, 24, -1100, 12, 20], [940, 12, -880, 8, 20], [1060, 2, -540, 6, 19],
      [920, -6, -200, -10, 19], [1040, 4, 160, 10, 20], [900, 14, 520, 12, 20], [620, 10, 740, 10, 21],
      [300, 4, 720, 8, 22], [60, 0, 500, 6, 23], [0, 0, 240, 0, 24],
    ]),
    surfaces: [
      { sStart: 0, sEnd: 1300, surface: 'cracked_asphalt' },
      { sStart: 1300, sEnd: 2150, surface: 'stone_cobble' },
      { sStart: 2150, sEnd: 3050, surface: 'red_mud' },
      { sStart: 3050, sEnd: 3550, surface: 'steel_grate' },
      { sStart: 3550, sEnd: 5400, surface: 'cracked_asphalt' },
    ],
    ramps: [
      ramp('tha_r1', 1620, 0, 9, 13, 17),
      ramp('tha_r2', 2880, -1.5, 9, 13, 16),
      ramp('tha_r3', 4320, 0, 10, 14, 18),
    ],
    boostPads: [
      pad('tha_b1', 320, 0, 5.5, 16),
      pad('tha_b2', 1480, 0, 5.5, 16),
      pad('tha_b3', 2480, 2, 5.5, 16),
      pad('tha_b4', 3420, 0, 5.5, 16),
      pad('tha_b5', 4620, 0, 5.5, 16),
    ],
    pickups: [
      scrap('tha_s1', 640, -4.5, 75),
      scrap('tha_s2', 1720, 4.5, 75),
      scrap('tha_s3', 2680, -4, 80),
      scrap('tha_s4', 3680, 4, 80),
      scrap('tha_s5', 4520, -4.5, 85),
      repair('tha_p1', 1360, -4.5, 50),
      repair('tha_p2', 2980, 4.5, 50),
      repair('tha_p3', 4160, -4.5, 50),
    ],
    hazards: [
      gate('tha_h1', 1080, 20),
      oil('tha_h2', 2640, 0, 9, 16),
      mines('tha_h3', 3360, 4.5, 9, 20, 30),
      gate('tha_h4', 3920, 20),
    ],
    shortcuts: [
      { id: 'tha_sc1', sStart: 2060, sEnd: 2340, lateralOffset: -9, widthM: 6, timeSaveSec: 2.4, surface: 'stone_cobble' },
    ],
    landmarks: [
      lm('tha_l1', 'palace_gateway', 175, 0, 1.15),
      lm('tha_l2', 'palace_gateway', 1420, 0, 1.05),
      lm('tha_l3', 'stepwell_arches', 2115, 24, 1.1),
      lm('tha_l4', 'railway_overpass', 3180, 0, 1),
      lm('tha_l5', 'chai_fuel_shack', 4120, -20, 1),
    ],
    terrainPalette: {
      base: 0xba7242,
      accent: 0xd9985f,
      cliff: 0x753720,
      roughness: 0.94,
      textureSet: 'sandstone_ruins',
      rockiness: 0.55,
      mesaHeight: 38,
    },
  },
];

export const ROUTE_BY_ID: Readonly<Record<string, RouteDefinition>> = Object.freeze(
  Object.fromEntries(ROUTES.map((r) => [r.id, r])),
);

export function getRouteDefinition(routeId: string): RouteDefinition {
  const def = ROUTE_BY_ID[routeId];
  if (!def) throw new Error(`Unknown routeId "${routeId}".`);
  return def;
}

export function getRoutesByRegion(region: RegionId): RouteDefinition[] {
  return ROUTES.filter((r) => r.region === region);
}

export function getLightingForVariant(
  route: RouteDefinition,
  variant: RouteVariant,
): RouteLightingPalette {
  if (variant === 'storm' && route.stormLighting) {
    return { ...route.lighting, ...route.stormLighting };
  }
  return route.lighting;
}

export function getMusicSlotForVariant(route: RouteDefinition, variant: RouteVariant): string {
  if (variant === 'storm') return route.stormMusicSlot;
  if (variant === 'reverse' && route.musicSlots.length > 1) return route.musicSlots[1];
  return route.musicSlots[0];
}

export function getLandmarksForVariant(
  route: RouteDefinition,
  variant: RouteVariant,
  totalLength: number,
): LandmarkDef[] {
  if (variant !== 'reverse') return route.landmarks.map((l) => ({ ...l }));
  return route.landmarks.map((l) => ({
    ...l,
    s: wrapS(totalLength - l.s, totalLength),
    lateralOffset: -l.lateralOffset,
    side: l.side === 'left' ? 'right' : l.side === 'right' ? 'left' : l.side,
    yawOffsetRad: (l.yawOffsetRad ?? 0) + Math.PI,
  }));
}

/**
 * Build a playable TrackSpline for any route and variant ('standard' | 'reverse' | 'storm').
 */
export function buildRouteSpline(
  routeOrId: RouteDefinition | string,
  variant: RouteVariant = 'standard',
): TrackSpline {
  const route = typeof routeOrId === 'string' ? getRouteDefinition(routeOrId) : routeOrId;
  const isReverse = variant === 'reverse';
  const controlPoints = isReverse
    ? reverseControlPoints(route.controlPoints)
    : route.controlPoints;

  const baseLength = new TrackSpline({
    routeId: route.id,
    variant,
    controlPoints,
    surfaces: route.surfaces,
    shoulderWidthM: route.shoulderWidthM,
  }).totalLength;

  const mapS = (s: number): number => (isReverse ? wrapS(baseLength - s, baseLength) : s);

  const surfaces: SurfaceSegment[] = isReverse
    ? route.surfaces
        .map((seg) => ({
          sStart: Math.max(0, baseLength - Math.min(seg.sEnd, baseLength)),
          sEnd: Math.min(baseLength, baseLength - Math.max(seg.sStart, 0)),
          surface: seg.surface,
        }))
        .filter((seg) => seg.sEnd > seg.sStart)
        .sort((a, b) => a.sStart - b.sStart)
    : route.surfaces.map((seg) => ({
        sStart: seg.sStart,
        sEnd: seg.sEnd > baseLength ? baseLength + 100 : seg.sEnd,
        surface: seg.surface,
      }));

  const ramps: RampDef[] = route.ramps.map((r) => ({
    ...r,
    s: mapS(r.s),
    lateralOffset: isReverse ? -r.lateralOffset : r.lateralOffset,
  }));
  const boostPads: BoostPadDef[] = route.boostPads.map((b) => ({
    ...b,
    s: mapS(b.s),
    lateralOffset: isReverse ? -b.lateralOffset : b.lateralOffset,
  }));
  const pickups: PickupDef[] = route.pickups.map((p) => ({
    ...p,
    s: mapS(p.s),
    lateralOffset: isReverse ? -p.lateralOffset : p.lateralOffset,
  }));
  const hazards: HazardDef[] = route.hazards.map((h) => ({
    ...h,
    s: mapS(h.s),
    sEnd: h.sEnd !== undefined ? mapS(h.sEnd) : undefined,
    lateralOffset: isReverse ? -h.lateralOffset : h.lateralOffset,
  }));
  const shortcuts: ShortcutDef[] = route.shortcuts.map((sc) => ({
    ...sc,
    sStart: isReverse ? mapS(sc.sEnd) : sc.sStart,
    sEnd: isReverse ? mapS(sc.sStart) : sc.sEnd,
    lateralOffset: isReverse ? -sc.lateralOffset : sc.lateralOffset,
  }));

  const crosswindMaxN =
    variant === 'storm'
      ? Math.max(route.crosswindMaxN, route.region === 'India' ? 1400 : 1000)
      : route.crosswindMaxN;

  const baseSpline = new TrackSpline({
    routeId: route.id,
    variant,
    controlPoints,
    surfaces,
    shoulderWidthM: route.shoulderWidthM,
    ramps,
    boostPads,
    pickups,
    hazards,
    shortcuts,
    crosswindMaxN,
  });

  const obstacleColliders: ObstacleColliderSpec[] = [];
  for (const hz of hazards) {
    if (hz.type === 'barrel_gate') {
      const sample = baseSpline.sampleAtS(hz.s);
      const halfSpan = Math.min(sample.widthM * 0.36, 6.2);
      for (const side of [-1, 1] as const) {
        obstacleColliders.push({
          id: `${hz.id}_post_${side > 0 ? 'r' : 'l'}`,
          kind: 'gate_post',
          pos: baseSpline.splineToWorld(hz.s, side * halfSpan, 0),
          radiusM: 1.0,
          heightM: 3.5,
        });
      }
    }
  }

  return new TrackSpline({
    routeId: route.id,
    variant,
    controlPoints,
    surfaces,
    shoulderWidthM: route.shoulderWidthM,
    ramps,
    boostPads,
    pickups,
    hazards,
    shortcuts,
    obstacleColliders,
    crosswindMaxN,
  });
}
