/**
 * SCORCHLINE — All 8 Playable War Rig Specifications & Upgrade Scaling
 * Numbers match docs/MATH_BIBLE.md (§3.1, §4.3, §4.4),
 * docs/GAME_DESIGN.md (§5), docs/MODELS_CATALOG.md (§2.2),
 * and docs/PROGRESSION_ECONOMY.md (§2, §4) verbatim.
 *
 * Pure TypeScript — zero Three.js dependency.
 */

import {
  ALL_VEHICLE_IDS,
  COMBAT_PARAMS,
  DEFAULT_PAINT_CHOICES,
  NITRO_PARAMS,
  UPGRADE_DELTAS_PER_LEVEL,
  UPGRADE_MAX_LEVEL,
  ZERO_UPGRADES,
} from '../core/constants';
import { clamp, invLerp, lerp } from '../core/math';
import type {
  UpgradedVehicleSpec,
  UpgradeLevels,
  VehicleId,
  VehiclePhysicsSpec,
} from '../core/types';

export interface VehicleVisualMeta {
  readonly id: VehicleId;
  readonly shortName: string;
  readonly tagline: string;
  readonly accentHex: string;
  readonly secondaryHex: string;
  readonly paintHex: string;
  readonly exhaustCount: number;
  readonly isSixBySixVisual: boolean;
  readonly unlockedByDefault: boolean;
  readonly unlockHint: string;
}

export interface GarageStatBars {
  readonly speed: number;        // 0..100
  readonly acceleration: number; // 0..100
  readonly handling: number;     // 0..100
  readonly armor: number;        // 0..100
  readonly ramPower: number;     // 0..100
  readonly offroad: number;      // 0..100
}

export const VEHICLE_SPECS: Readonly<Record<VehicleId, VehiclePhysicsSpec>> = {
  interceptor_v8: {
    id: 'interceptor_v8',
    name: 'Interceptor V8 Coupe',
    vehicleClass: 'Interceptor',
    drive: 'RWD',
    frontTorqueSplit: 0.0,
    massKg: 1420,
    lengthM: 4.68,
    widthM: 1.96,
    heightM: 1.36,
    wheelbaseM: 2.74,
    trackWidthM: 1.62,
    wheelRadiusM: 0.36,
    cgHeightM: 0.52,
    restSuspensionM: 0.34,
    springK: 42000,
    damperC: 5600,
    arbRatio: 0.32,
    powerKw: 315,
    redlineRpm: 7200,
    finalDrive: 3.42,
    gearRatios: [3.1, 2.05, 1.48, 1.14, 0.92, 0.76],
    dragCd: 0.36,
    frontalAreaM2: 2.08,
    downforceCl: 0.45,
    tireMuPeak: 1.22,
    governorTopSpeedMs: 78.0, // 280.8 km/h
    maxHp: 125,
    spikeMult: 1.15,
    offroadBonus: 0.0,
    unlockCostScrap: 0,
  },

  dune_ripper: {
    id: 'dune_ripper',
    name: 'Dune Ripper Buggy',
    vehicleClass: 'Buggy',
    drive: 'AWD',
    frontTorqueSplit: 0.4,
    massKg: 980,
    lengthM: 4.1,
    widthM: 2.12,
    heightM: 1.54,
    wheelbaseM: 2.65,
    trackWidthM: 1.78,
    wheelRadiusM: 0.42,
    cgHeightM: 0.58,
    restSuspensionM: 0.44,
    springK: 26000,
    damperC: 3450,
    arbRatio: 0.3,
    powerKw: 215,
    redlineRpm: 7200,
    finalDrive: 3.9,
    gearRatios: [3.25, 2.18, 1.56, 1.18, 0.95, 0.78],
    dragCd: 0.48,
    frontalAreaM2: 1.98,
    downforceCl: 0.3,
    tireMuPeak: 1.18,
    governorTopSpeedMs: 66.5, // 239.4 km/h
    maxHp: 100,
    spikeMult: 1.12,
    offroadBonus: 0.12,
    unlockCostScrap: 1200,
  },

  twin_axle_muscle: {
    id: 'twin_axle_muscle',
    name: 'Twin-Axle Muscle Rat',
    vehicleClass: 'Muscle',
    drive: 'RWD',
    frontTorqueSplit: 0.0,
    massKg: 1680,
    lengthM: 4.92,
    widthM: 2.08,
    heightM: 1.44,
    wheelbaseM: 2.86,
    trackWidthM: 1.72,
    wheelRadiusM: 0.39,
    cgHeightM: 0.52,
    restSuspensionM: 0.34,
    springK: 46000,
    damperC: 6300,
    arbRatio: 0.32,
    powerKw: 370,
    redlineRpm: 7000,
    finalDrive: 3.45,
    gearRatios: [3.08, 2.02, 1.46, 1.12, 0.9, 0.74],
    dragCd: 0.42,
    frontalAreaM2: 2.28,
    downforceCl: 0.42,
    tireMuPeak: 1.16,
    governorTopSpeedMs: 76.0, // 273.6 km/h
    maxHp: 155,
    spikeMult: 1.32,
    offroadBonus: 0.0,
    unlockCostScrap: 1800,
    unlockWarlordEventId: 'E06',
  },

  euro_rally_scrapper: {
    id: 'euro_rally_scrapper',
    name: 'Euro Rally Scrapper',
    vehicleClass: 'Buggy',
    drive: 'AWD',
    frontTorqueSplit: 0.4,
    massKg: 1120,
    lengthM: 4.22,
    widthM: 1.94,
    heightM: 1.46,
    wheelbaseM: 2.58,
    trackWidthM: 1.66,
    wheelRadiusM: 0.37,
    cgHeightM: 0.58,
    restSuspensionM: 0.44,
    springK: 31000,
    damperC: 4050,
    arbRatio: 0.32,
    powerKw: 255,
    redlineRpm: 7400,
    finalDrive: 3.78,
    gearRatios: [3.2, 2.14, 1.54, 1.18, 0.94, 0.77],
    dragCd: 0.4,
    frontalAreaM2: 2.05,
    downforceCl: 0.48,
    tireMuPeak: 1.29,
    governorTopSpeedMs: 73.0, // 262.8 km/h
    maxHp: 110,
    spikeMult: 1.14,
    offroadBonus: 0.12,
    unlockCostScrap: 2800,
  },

  war_hauler: {
    id: 'war_hauler',
    name: 'War Hauler Armored Truck',
    vehicleClass: 'Heavy Hauler',
    drive: 'AWD',
    frontTorqueSplit: 0.4,
    massKg: 2650,
    lengthM: 6.15,
    widthM: 2.48,
    heightM: 2.68,
    wheelbaseM: 3.65,
    trackWidthM: 2.08,
    wheelRadiusM: 0.52,
    cgHeightM: 0.96,
    restSuspensionM: 0.42,
    springK: 72000,
    damperC: 10200,
    arbRatio: 0.35,
    powerKw: 440,
    redlineRpm: 6200,
    finalDrive: 4.05,
    gearRatios: [3.45, 2.28, 1.62, 1.22, 0.96, 0.78],
    dragCd: 0.62,
    frontalAreaM2: 3.9,
    downforceCl: 0.35,
    tireMuPeak: 1.07,
    governorTopSpeedMs: 61.56, // 221.6 km/h
    maxHp: 250,
    spikeMult: 1.48,
    offroadBonus: 0.06,
    unlockCostScrap: 3800,
  },

  autobahn_interceptor: {
    id: 'autobahn_interceptor',
    name: 'Autobahn Interceptor',
    vehicleClass: 'Interceptor',
    drive: 'AWD',
    frontTorqueSplit: 0.4,
    massKg: 1480,
    lengthM: 4.76,
    widthM: 2.02,
    heightM: 1.28,
    wheelbaseM: 2.78,
    trackWidthM: 1.68,
    wheelRadiusM: 0.35,
    cgHeightM: 0.52,
    restSuspensionM: 0.34,
    springK: 46000,
    damperC: 6000,
    arbRatio: 0.34,
    powerKw: 375,
    redlineRpm: 7600,
    finalDrive: 3.28,
    gearRatios: [3.02, 2.0, 1.44, 1.1, 0.88, 0.72],
    dragCd: 0.32,
    frontalAreaM2: 2.04,
    downforceCl: 0.62,
    tireMuPeak: 1.27,
    governorTopSpeedMs: 84.0, // 302.4 km/h
    maxHp: 120,
    spikeMult: 1.1,
    offroadBonus: 0.0,
    unlockCostScrap: 5400,
  },

  kala_bhairav: {
    id: 'kala_bhairav',
    name: 'Kala-Bhairav Monsoon Beast',
    vehicleClass: 'Muscle',
    drive: 'AWD',
    frontTorqueSplit: 0.4,
    massKg: 1740,
    lengthM: 4.88,
    widthM: 2.14,
    heightM: 1.62,
    wheelbaseM: 2.84,
    trackWidthM: 1.76,
    wheelRadiusM: 0.41,
    cgHeightM: 0.52,
    restSuspensionM: 0.38,
    springK: 49000,
    damperC: 6650,
    arbRatio: 0.32,
    powerKw: 415,
    redlineRpm: 7200,
    finalDrive: 3.55,
    gearRatios: [3.15, 2.08, 1.48, 1.14, 0.91, 0.74],
    dragCd: 0.4,
    frontalAreaM2: 2.32,
    downforceCl: 0.46,
    tireMuPeak: 1.21,
    governorTopSpeedMs: 80.0, // 288.0 km/h
    maxHp: 165,
    spikeMult: 1.38,
    offroadBonus: 0.12,
    unlockCostScrap: 6800,
    unlockWarlordEventId: 'E26',
  },

  wasteland_behemoth: {
    id: 'wasteland_behemoth',
    name: 'Wasteland Behemoth Rig',
    vehicleClass: 'Heavy Hauler',
    drive: 'AWD',
    frontTorqueSplit: 0.4,
    massKg: 3200,
    lengthM: 6.85,
    widthM: 2.66,
    heightM: 3.05,
    wheelbaseM: 4.1,
    trackWidthM: 2.22,
    wheelRadiusM: 0.56,
    cgHeightM: 0.96,
    restSuspensionM: 0.42,
    springK: 86000,
    damperC: 12200,
    arbRatio: 0.36,
    powerKw: 520,
    redlineRpm: 6200,
    finalDrive: 4.2,
    gearRatios: [3.5, 2.32, 1.65, 1.24, 0.98, 0.79],
    dragCd: 0.68,
    frontalAreaM2: 4.3,
    downforceCl: 0.38,
    tireMuPeak: 1.05,
    governorTopSpeedMs: 61.06, // 219.8 km/h
    maxHp: 290,
    spikeMult: 1.58,
    offroadBonus: 0.08,
    unlockCostScrap: 9200,
  },
};

export const VEHICLE_VISUAL_META: Readonly<Record<VehicleId, VehicleVisualMeta>> = {
  interceptor_v8: {
    id: 'interceptor_v8',
    shortName: 'INTERCEPTOR V8',
    tagline: 'Supercharged desert coupe. Snappy turn-in, balanced ram.',
    accentHex: '#f08c2b',
    secondaryHex: '#6c665f',
    paintHex: DEFAULT_PAINT_CHOICES.interceptor_v8,
    exhaustCount: 2,
    isSixBySixVisual: false,
    unlockedByDefault: true,
    unlockHint: 'Starter Rig',
  },
  dune_ripper: {
    id: 'dune_ripper',
    shortName: 'DUNE RIPPER',
    tagline: 'Featherweight jump rail. Effortless dirt grip & air control.',
    accentHex: '#e6a83a',
    secondaryHex: '#3e3a36',
    paintHex: DEFAULT_PAINT_CHOICES.dune_ripper,
    exhaustCount: 2,
    isSixBySixVisual: false,
    unlockedByDefault: false,
    unlockHint: '1,200 Scrap (Tier 1)',
  },
  twin_axle_muscle: {
    id: 'twin_axle_muscle',
    shortName: 'MUSCLE RAT',
    tagline: 'Brute rear-drive brawler with rebar cow-catcher plow.',
    accentHex: '#d94d26',
    secondaryHex: '#4f443d',
    paintHex: DEFAULT_PAINT_CHOICES.twin_axle_muscle,
    exhaustCount: 4,
    isSixBySixVisual: false,
    unlockedByDefault: false,
    unlockHint: '1,800 Scrap or Beat Warlord #1 (E06)',
  },
  euro_rally_scrapper: {
    id: 'euro_rally_scrapper',
    shortName: 'RALLY SCRAPPER',
    tagline: 'Surgical hairpin precision and fierce off-road recovery.',
    accentHex: '#e86f1c',
    secondaryHex: '#d8cfc0',
    paintHex: DEFAULT_PAINT_CHOICES.euro_rally_scrapper,
    exhaustCount: 2,
    isSixBySixVisual: false,
    unlockedByDefault: false,
    unlockHint: '2,800 Scrap (Tier 2)',
  },
  war_hauler: {
    id: 'war_hauler',
    shortName: 'WAR HAULER',
    tagline: '6x6 armored tanker that flattens hazards and buggies.',
    accentHex: '#c87228',
    secondaryHex: '#2f2c28',
    paintHex: DEFAULT_PAINT_CHOICES.war_hauler,
    exhaustCount: 2,
    isSixBySixVisual: true,
    unlockedByDefault: false,
    unlockHint: '3,800 Scrap (Tier 2)',
  },
  autobahn_interceptor: {
    id: 'autobahn_interceptor',
    shortName: 'AUTOBAHN GT',
    tagline: 'Top-speed grand tourer glued down by aero downforce.',
    accentHex: '#e86a24',
    secondaryHex: '#87939e',
    paintHex: DEFAULT_PAINT_CHOICES.autobahn_interceptor,
    exhaustCount: 4,
    isSixBySixVisual: false,
    unlockedByDefault: false,
    unlockHint: '5,400 Scrap (Tier 3)',
  },
  kala_bhairav: {
    id: 'kala_bhairav',
    shortName: 'KALA-BHAIRAV',
    tagline: 'Brass-riveted monsoon beast with bull-horn spiked plow.',
    accentHex: '#d99e36',
    secondaryHex: '#d64522',
    paintHex: DEFAULT_PAINT_CHOICES.kala_bhairav,
    exhaustCount: 2,
    isSixBySixVisual: false,
    unlockedByDefault: false,
    unlockHint: '6,800 Scrap or Beat Warlord #4 (E26)',
  },
  wasteland_behemoth: {
    id: 'wasteland_behemoth',
    shortName: 'BEHEMOTH RIG',
    tagline: 'Apex armored juggernaut with toothed dozer blade.',
    accentHex: '#ff6420',
    secondaryHex: '#272320',
    paintHex: DEFAULT_PAINT_CHOICES.wasteland_behemoth,
    exhaustCount: 4,
    isSixBySixVisual: true,
    unlockedByDefault: false,
    unlockHint: '9,200 Scrap (Tier 4/5)',
  },
};

export const VEHICLE_SPECS_LIST: readonly VehiclePhysicsSpec[] = ALL_VEHICLE_IDS.map(
  (id) => VEHICLE_SPECS[id],
);

export function getVehicleSpec(specId: VehicleId): VehiclePhysicsSpec {
  return VEHICLE_SPECS[specId] ?? VEHICLE_SPECS.interceptor_v8;
}

function clampLvl(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return clamp(Math.floor(value), 0, UPGRADE_MAX_LEVEL);
}

/**
 * Apply the 7x5 garage upgrade deltas cleanly to any base War Rig spec.
 * Base values match docs/PROGRESSION_ECONOMY.md §4 verbatim.
 */
export function getUpgradedVehicleSpec(
  specId: VehicleId,
  upgrades: Partial<UpgradeLevels> = ZERO_UPGRADES,
): UpgradedVehicleSpec {
  const base = getVehicleSpec(specId);
  const lvlEngine = clampLvl(upgrades.engine);
  const lvlTurbo = clampLvl(upgrades.turbo);
  const lvlTires = clampLvl(upgrades.tires);
  const lvlSusp = clampLvl(upgrades.suspension);
  const lvlNitro = clampLvl(upgrades.nitro);
  const lvlArmor = clampLvl(upgrades.armor);
  const lvlRam = clampLvl(upgrades.ramWeapons);

  const d = UPGRADE_DELTAS_PER_LEVEL;
  const baseTurboBoost = 0.28;

  return {
    ...base,
    gearRatios: [...base.gearRatios],
    basePowerKw: base.powerKw,
    powerKw: base.powerKw * (1 + lvlEngine * d.enginePower),
    governorTopSpeedMs: base.governorTopSpeedMs * (1 + lvlEngine * d.engineTopSpeed),
    turboBoostMult: baseTurboBoost * (1 + lvlTurbo * d.turboBoost),
    turboSpoolRateMult: 1 + lvlTurbo * d.turboSpoolRate,
    tireMuPeak: base.tireMuPeak * (1 + lvlTires * d.tireMu),
    offroadRetentionBonus: lvlTires * d.offroadRetention,
    arbRatio: base.arbRatio * (1 + lvlSusp * d.arbStability),
    landingAbsorbMult: 1 + lvlSusp * d.landingAbsorb,
    nitroCapacity: NITRO_PARAMS.baseMax * (1 + lvlNitro * d.nitroCapacity),
    nitroChargeMult: 1 + lvlNitro * d.nitroCharge,
    nitroHeatTolMult: 1 + lvlNitro * d.nitroHeatTol,
    maxHp: Math.round(base.maxHp * (1 + lvlArmor * d.armorHp)),
    wallDamageMult: 1 - lvlArmor * d.wallDamageReduction,
    spikeMult: base.spikeMult * (1 + lvlRam * d.ramSpikeDamage),
    recoilSelfDmgMult: 1 - lvlRam * d.recoilReduction,
    shuntCooldownSec: Math.max(0.5, COMBAT_PARAMS.shuntCooldownSec - lvlRam * d.shuntCooldownSec),
  };
}

/**
 * Compute deterministic 0..100 Garage UI stat bars from actual physics specs
 * (docs/GAME_DESIGN.md §5.1).
 */
export function computeGarageStats(spec: VehiclePhysicsSpec | UpgradedVehicleSpec): GarageStatBars {
  const govKmh = spec.governorTopSpeedMs * 3.6;
  const offroadBonusExtra = 'offroadRetentionBonus' in spec ? spec.offroadRetentionBonus : 0;
  const pwKwPerTonne = (spec.powerKw * (1 + ('turboBoostMult' in spec ? spec.turboBoostMult - 0.28 : 0))) / (spec.massKg / 1000);
  const ramForce = (spec.massKg * spec.spikeMult) / 1000;
  const gripAgility = spec.tireMuPeak * (1.28 - clamp((spec.massKg - 980) / 3600, 0, 0.32));
  const offroadScore = spec.restSuspensionM * (1 + spec.offroadBonus + offroadBonusExtra);

  return {
    speed: Math.round(lerp(30, 98, invLerp(200, 325, govKmh))),
    acceleration: Math.round(lerp(35, 98, invLerp(150, 320, pwKwPerTonne))),
    handling: Math.round(lerp(32, 96, invLerp(0.95, 1.62, gripAgility))),
    armor: Math.round(lerp(32, 98, invLerp(90, 410, spec.maxHp))),
    ramPower: Math.round(lerp(28, 99, invLerp(1.0, 6.4, ramForce))),
    offroad: Math.round(lerp(34, 96, invLerp(0.32, 0.56, offroadScore))),
  };
}
