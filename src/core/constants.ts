/**
 * SCORCHLINE — Locked Core Constants (Phase 2A)
 * Every constant mirrors docs/SPEC_SHEET.md, docs/MATH_BIBLE.md,
 * docs/ROUTE_ATLAS.md, and docs/PROGRESSION_ECONOMY.md verbatim.
 */

import type {
  ColorblindMode,
  ColorblindPalette,
  DifficultyId,
  DifficultyParams,
  GameSettings,
  GraphicsPreset,
  GraphicsPresetConfig,
  MedalId,
  SurfaceId,
  SurfaceParams,
  UpgradeCategory,
  UpgradeLevels,
  VehicleId,
} from './types';

export const GAME_TITLE = 'SCORCHLINE';
export const GAME_SUBTITLE = 'Post-Apocalyptic Combat Racing';

/** Fixed simulation step in seconds (120 Hz). */
export const FIXED_DT = 1 / 120;

/** Clamp incoming frame delta to prevent spiral of death after tab switches. */
export const MAX_FRAME_DT = 0.05;

/** Hard cap on physics substeps per visual frame. */
export const MAX_SUBSTEPS = 8;

/** Standard gravitational acceleration (m/s^2). */
export const GRAVITY = 9.81;

/** Sea-level air density (kg/m^3). */
export const AIR_DENSITY = 1.225;

/** Absolute velocity safety cap (m/s = 396 km/h). */
export const MAX_VEHICLE_SPEED_MS = 110;

/** Action input buffer window (milliseconds). */
export const INPUT_BUFFER_MS = 150;

/** Unit conversion helpers. */
export const MS_TO_KMH = 3.6;
export const KMH_TO_MPH = 0.621371;

/** LocalStorage persistence keys & schema version. */
export const SAVE_STORAGE_KEY = 'scorchline_save_v1';
export const SAVE_CORRUPT_BACKUP_KEY = 'scorchline_save_corrupt_backup';
export const SAVE_SCHEMA_VERSION = 1;

/** Relative asset root compatible with Vite `base: './'` static hosting. */
export const ASSET_BASE_URL = './assets';

/** Exact regional distribution enforced across routes and campaign events. */
export const ROUTE_REGIONAL_SPLIT = { USA: 7, Europe: 2, India: 1 } as const;
export const EVENT_REGIONAL_SPLIT = { USA: 21, Europe: 6, India: 3 } as const;

export const ALL_VEHICLE_IDS: readonly VehicleId[] = [
  'interceptor_v8',
  'dune_ripper',
  'twin_axle_muscle',
  'euro_rally_scrapper',
  'war_hauler',
  'autobahn_interceptor',
  'kala_bhairav',
  'wasteland_behemoth',
] as const;

export const STARTER_VEHICLE_ID: VehicleId = 'interceptor_v8';

/** Exact surface table from docs/MATH_BIBLE.md §2.4. */
export const SURFACE_PARAMS: Readonly<Record<SurfaceId, SurfaceParams>> = {
  asphalt: {
    id: 'asphalt',
    label: 'Asphalt',
    mu: 1.0,
    rollingRes: 0.018,
    sandDrag: 0.0,
    dustMult: 0.25,
    colorHex: 0x3b3835,
  },
  concrete: {
    id: 'concrete',
    label: 'Concrete',
    mu: 0.98,
    rollingRes: 0.019,
    sandDrag: 0.0,
    dustMult: 0.3,
    colorHex: 0x6f6a63,
  },
  cracked_asphalt: {
    id: 'cracked_asphalt',
    label: 'Cracked Asphalt',
    mu: 0.94,
    rollingRes: 0.024,
    sandDrag: 0.0,
    dustMult: 0.6,
    colorHex: 0x453e38,
  },
  steel_grate: {
    id: 'steel_grate',
    label: 'Steel Grate',
    mu: 0.9,
    rollingRes: 0.022,
    sandDrag: 0.0,
    dustMult: 0.15,
    colorHex: 0x524c48,
  },
  stone_cobble: {
    id: 'stone_cobble',
    label: 'Stone Cobble',
    mu: 0.86,
    rollingRes: 0.028,
    sandDrag: 0.0,
    dustMult: 0.5,
    colorHex: 0x7b6a58,
  },
  salt_flat: {
    id: 'salt_flat',
    label: 'Salt Flat',
    mu: 0.84,
    rollingRes: 0.022,
    sandDrag: 0.02,
    dustMult: 1.4,
    colorHex: 0xd9d2c5,
  },
  red_dirt: {
    id: 'red_dirt',
    label: 'Red Dirt',
    mu: 0.78,
    rollingRes: 0.042,
    sandDrag: 0.08,
    dustMult: 2.5,
    colorHex: 0x9b5432,
  },
  red_mud: {
    id: 'red_mud',
    label: 'Red Mud',
    mu: 0.68,
    rollingRes: 0.058,
    sandDrag: 0.14,
    dustMult: 1.9,
    colorHex: 0x723724,
  },
  sand: {
    id: 'sand',
    label: 'Sand',
    mu: 0.64,
    rollingRes: 0.072,
    sandDrag: 0.18,
    dustMult: 3.0,
    colorHex: 0xc89e68,
  },
  oil_slick: {
    id: 'oil_slick',
    label: 'Oil Slick',
    mu: 0.38,
    rollingRes: 0.016,
    sandDrag: 0.0,
    dustMult: 0.0,
    colorHex: 0x16141a,
  },
};

/** Exact AI difficulty & payout multiplier table from MATH_BIBLE.md §8.3 & PROGRESSION_ECONOMY.md §7. */
export const DIFFICULTY_PARAMS: Readonly<Record<DifficultyId, DifficultyParams>> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    aiBasePace: 0.84,
    rubberBandK: 0.1,
    rubberBandMin: 0.76,
    rubberBandMax: 0.96,
    aiAggression: 0.35,
    scrapMult: 0.9,
    xpMult: 0.9,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    aiBasePace: 0.93,
    rubberBandK: 0.1,
    rubberBandMin: 0.84,
    rubberBandMax: 1.03,
    aiAggression: 0.58,
    scrapMult: 1.0,
    xpMult: 1.0,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    aiBasePace: 1.0,
    rubberBandK: 0.08,
    rubberBandMin: 0.92,
    rubberBandMax: 1.08,
    aiAggression: 0.78,
    scrapMult: 1.15,
    xpMult: 1.15,
  },
  fury: {
    id: 'fury',
    label: 'Fury',
    aiBasePace: 1.06,
    rubberBandK: 0.05,
    rubberBandMin: 0.98,
    rubberBandMax: 1.12,
    aiAggression: 0.95,
    scrapMult: 1.3,
    xpMult: 1.3,
  },
};

/** Graphics presets tuned for smooth 60 FPS + all 12 techniques (default: 'medium'). */
export const GRAPHICS_PRESETS: Readonly<Record<GraphicsPreset, GraphicsPresetConfig>> = {
  low: {
    id: 'low',
    label: 'Low',
    renderScale: 1.0,
    maxDpr: 1.0,
    shadowMapSize: 0,
    shadowFrustumM: 0,
    shadowsEnabled: false,
    particleCap: 250,
    skidQuadCap: 256,
    antialias: true,
    headlightSpotlights: false,
    bloomEnabled: false,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    renderScale: 1.0,
    maxDpr: 1.15,
    shadowMapSize: 1024,
    shadowFrustumM: 104,
    shadowsEnabled: true,
    particleCap: 600,
    skidQuadCap: 512,
    antialias: true,
    headlightSpotlights: false,
    bloomEnabled: true,
  },
  high: {
    id: 'high',
    label: 'High',
    renderScale: 1.0,
    maxDpr: 1.35,
    shadowMapSize: 2048,
    shadowFrustumM: 136,
    shadowsEnabled: true,
    particleCap: 1000,
    skidQuadCap: 1024,
    antialias: true,
    headlightSpotlights: true,
    bloomEnabled: true,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    renderScale: 1.0,
    maxDpr: 1.75,
    shadowMapSize: 2048,
    shadowFrustumM: 160,
    shadowsEnabled: true,
    particleCap: 1600,
    skidQuadCap: 2048,
    antialias: true,
    headlightSpotlights: true,
    bloomEnabled: true,
  },
};

/** Extended efficiency knobs paired with GRAPHICS_PRESETS (avoids altering types.ts). */
export const GRAPHICS_EXTRA_TUNING: Readonly<
  Record<
    GraphicsPreset,
    {
      anisotropy: number;
      bloomScale: number;
      particleScale: number;
      waterReflectScale: number;
      waterReflectInterval: number; // 0 = disabled, 1 = every frame, 2 = every 2nd frame
    }
  >
> = {
  low: { anisotropy: 1, bloomScale: 0, particleScale: 0.35, waterReflectScale: 0, waterReflectInterval: 0 },
  medium: { anisotropy: 2, bloomScale: 0.35, particleScale: 0.65, waterReflectScale: 0.35, waterReflectInterval: 2 },
  high: { anisotropy: 4, bloomScale: 0.5, particleScale: 0.85, waterReflectScale: 0.5, waterReflectInterval: 1 },
  ultra: { anisotropy: 4, bloomScale: 0.5, particleScale: 1.0, waterReflectScale: 0.5, waterReflectInterval: 1 },
};

/** High-contrast colorblind-safe HUD/minimap palettes (SPEC_SHEET.md §7). */
export const COLORBLIND_PALETTES: Readonly<Record<ColorblindMode, ColorblindPalette>> = {
  standard: {
    id: 'standard',
    label: 'Standard',
    player: '#f3e5d0',
    rival: '#e23d28',
    boss: '#ff9d3b',
    nitro: '#ff6b1a',
    hazard: '#ff3b30',
    repair: '#39d98a',
    scrap: '#f7c948',
    damage: '#e23d28',
  },
  deuteranopia: {
    id: 'deuteranopia',
    label: 'Deuteranopia',
    player: '#ffffff',
    rival: '#0072b2',
    boss: '#f0e442',
    nitro: '#e69f00',
    hazard: '#d55e00',
    repair: '#56b4e9',
    scrap: '#f0e442',
    damage: '#d55e00',
  },
  protanopia: {
    id: 'protanopia',
    label: 'Protanopia',
    player: '#ffffff',
    rival: '#0072b2',
    boss: '#f0e442',
    nitro: '#e69f00',
    hazard: '#cc79a7',
    repair: '#56b4e9',
    scrap: '#f0e442',
    damage: '#e69f00',
  },
  tritanopia: {
    id: 'tritanopia',
    label: 'Tritanopia',
    player: '#ffffff',
    rival: '#d55e00',
    boss: '#ff99cc',
    nitro: '#ff5555',
    hazard: '#e23d28',
    repair: '#00bfb3',
    scrap: '#ffccd5',
    damage: '#e23d28',
  },
};

export const UPGRADE_CATEGORIES: readonly UpgradeCategory[] = [
  'engine',
  'turbo',
  'tires',
  'suspension',
  'nitro',
  'armor',
  'ramWeapons',
] as const;

export const UPGRADE_LABELS: Readonly<Record<UpgradeCategory, string>> = {
  engine: 'Engine',
  turbo: 'Turbo / Blower',
  tires: 'Tires',
  suspension: 'Suspension',
  nitro: 'Nitro',
  armor: 'Armor',
  ramWeapons: 'Ram & Weapons',
};

export const UPGRADE_BASE_COSTS: Readonly<Record<UpgradeCategory, number>> = {
  engine: 150,
  turbo: 140,
  tires: 125,
  suspension: 110,
  nitro: 125,
  armor: 140,
  ramWeapons: 150,
};

export const UPGRADE_COST_GROWTH = 1.56;
export const UPGRADE_MAX_LEVEL = 5;

/** Exact per-level linear deltas from PROGRESSION_ECONOMY.md §4 (L5 = 5× perLevel). */
export const UPGRADE_DELTAS_PER_LEVEL = {
  enginePower: 0.05,         // +25% @ L5
  engineTopSpeed: 0.02,      // +10% @ L5
  turboBoost: 0.06,          // +30% @ L5
  turboSpoolRate: 0.05,      // +25% @ L5
  tireMu: 0.03,              // +15% @ L5
  offroadRetention: 0.036,   // +18% @ L5
  arbStability: 0.04,        // +20% @ L5
  landingAbsorb: 0.03,       // +15% @ L5
  nitroCapacity: 0.08,       // +40% (100 -> 140) @ L5
  nitroCharge: 0.05,         // +25% @ L5
  nitroHeatTol: 0.04,        // +20% @ L5
  armorHp: 0.08,             // +40% @ L5
  wallDamageReduction: 0.04, // -20% @ L5
  ramSpikeDamage: 0.056,     // +28% @ L5
  recoilReduction: 0.04,     // -20% @ L5
  shuntCooldownSec: 0.07,    // -0.35 s @ L5
} as const;

export const ZERO_UPGRADES: Readonly<UpgradeLevels> = {
  engine: 0,
  turbo: 0,
  tires: 0,
  suspension: 0,
  nitro: 0,
  armor: 0,
  ramWeapons: 0,
};

/** Scrap economy constants (docs/PROGRESSION_ECONOMY.md §3). */
export const TIER_BASE_1ST_SCRAP: Readonly<Record<1 | 2 | 3 | 4 | 5, number>> = {
  1: 450,
  2: 725,
  3: 1050,
  4: 1450,
  5: 2200,
};

export const TIER_GOLD_BONUS_SCRAP: Readonly<Record<1 | 2 | 3 | 4 | 5, number>> = {
  1: 150,
  2: 250,
  3: 400,
  4: 600,
  5: 1000,
};

export const TIER_PICKUP_SCRAP: Readonly<Record<1 | 2 | 3 | 4 | 5, number>> = {
  1: 35,
  2: 50,
  3: 65,
  4: 85,
  5: 110,
};

export const POSITION_PAYOUT_MULTS: readonly number[] = [
  1.0, 0.78, 0.62, 0.48, 0.38, 0.3, 0.24, 0.2,
];

export const POSITION_FINISH_BONUS_SCORE: readonly number[] = [
  1200, 900, 680, 480, 340, 240, 160, 100,
];

export const TIME_TRIAL_MEDAL_SCRAP: Readonly<Record<MedalId, number>> = {
  none: 0,
  bronze: 150,
  silver: 300,
  gold: 550,
};

export const TAKEDOWN_SCRAP_BOUNTY = 85;
export const STYLE_SCORE_PER_SCRAP = 25;
export const REPLAY_PAYOUT_MULT = 0.75;
export const QUICK_RACE_PAYOUT_MULT = 0.6;
export const SILVER_BONUS_FRAC = 0.45;
export const MAX_RANK = 30;
export const TIER_UNLOCK_FRACTION = 0.7;

/** Nitro / boost parameters (docs/MATH_BIBLE.md §5). */
export const NITRO_PARAMS = {
  baseMax: 100,
  minActivateFuel: 10,
  drainPerSec: 28,
  thrustAccelG: 0.45,
  topSpeedMultBase: 1.18,
  topSpeedMultMax: 1.22,
  heatRisePerSec: 0.3125,
  heatCoolIdlePerSec: 0.45,
  heatCoolOverheatPerSec: 0.55,
  overheatResetHeat: 0.25,
  chargeDriftPerSec: 14,
  chargeDraftPerSec: 10,
  chargeAirPerSec: 8,
  chargeNearMiss: 10,
  chargeHeavyRam: 8,
  chargeScrap: 22,
  chargeNitroPad: 30,
  nitroPadFreeSurgeSec: 0.9,
  chargeTakedown: 35,
} as const;

/** Combat & barrier collision constants (docs/MATH_BIBLE.md §2.4, §6). */
export const COMBAT_PARAMS = {
  restitution: 0.25,
  maxYawRateRad: 3.2,
  baumgarteBias: 0.8,
  frontArmorMult: 0.72,
  sideArmorMult: 1.15,
  rearArmorMult: 1.0,
  frontAngleCos: Math.cos((45 * Math.PI) / 180),
  sideAngleCos: Math.cos((135 * Math.PI) / 180),
  spikeAngleCos: Math.cos((35 * Math.PI) / 180),
  nitroAttackerMult: 1.3,
  shuntDeltaV: 5.2,
  shuntLowNitroDeltaV: 3.8,
  shuntNitroCost: 6,
  shuntCooldownSec: 1.4,
  shuntDurationSec: 0.18,
  minDamageClosureMs: 4.0,
  damageCoeff: 0.0021,
  wreckDelaySec: 1.6,
  respawnHpFrac: 0.65,
  respawnSpeedMs: 12,
  respawnShieldSec: 2.5,
  railRestitution: 0.28,
  railScrapeMu: 0.45,
  railSparkSpeedMs: 2.0,
  railDamageSpeedMs: 7.5,
  railDamageCoeff: 0.65,
  railDamageExp: 1.35,
  nearMissDistM: 3.4,
  nearMissRelSpeedMs: 8.0,
  nearMissCooldownSec: 2.0,
} as const;

/** Default accessibility & audio settings. */
export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.8,
  musicVolume: 0.65,
  sfxVolume: 0.85,
  ambientVolume: 0.55,
  muted: false,
  graphicsPreset: 'medium',
  cameraMode: 'chase',
  speedUnit: 'kmh',
  hudScale: 1.0,
  difficulty: 'medium',
  reducedShake: false,
  colorblindMode: 'standard',
  steeringAssist: 'low',
  touchControls: 'auto',
  subtitles: true,
};

/** Default wasteland paint swatch per rig. */
export const DEFAULT_PAINT_CHOICES: Readonly<Record<VehicleId, string>> = {
  interceptor_v8: '#23201e',
  dune_ripper: '#c8843c',
  twin_axle_muscle: '#7a2c1c',
  euro_rally_scrapper: '#38556e',
  war_hauler: '#4a4337',
  autobahn_interceptor: '#2d3740',
  kala_bhairav: '#9b3818',
  wasteland_behemoth: '#3b332b',
};

/** Scoring parameters from docs/MATH_BIBLE.md §9. */
export const SCORING_PARAMS = {
  driftBaseRate: 65,
  driftTierMults: [1.0, 1.0, 1.5, 2.2] as const,
  airtimeRate: 90,
  airtimeLongThresholdSec: 1.2,
  airtimeLongMult: 1.5,
  nearMissBase: 120,
  nearMissNitroMult: 1.5,
  draftPerSec: 40,
  heavyRamScore: 60,
  heavyRamDmgThreshold: 12,
  takedownScore: 250,
  cleanSectorScore: 150,
  cleanSectorWallDmgLimit: 4,
  comboStep: 0.25,
  comboMax: 5.0,
  comboWindowSec: 4.5,
  goldTimeRatio: 0.96,
  silverTimeRatio: 1.08,
  bronzeTimeRatio: 1.24,
} as const;

/** Menu/UI music track slot IDs (racing slots bound per route). */
export const MENU_MUSIC_SLOTS = {
  title: 'track_01',
  garage: 'track_02',
  map: 'track_03',
  victory: 'track_04',
  defeat: 'track_05',
  credits: 'track_06',
} as const;

/** Baseline wasteland palette hex values kept for Phase 1 bootstrap compatibility. */
export const BOOT_PALETTE = {
  background: 0x0d0907,
  fog: 0x20130a,
  sun: 0xffaa62,
  hemiSky: 0xd99b66,
  hemiGround: 0x26160e,
  beaconPrimary: 0xc2541c,
  beaconAccent: 0xff9d3b,
} as const;
