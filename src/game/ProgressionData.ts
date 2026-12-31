/**
 * SCORCHLINE — Campaign Ladder, Economy, Upgrades, XP Rank & Achievements
 * Exact match to docs/PROGRESSION_ECONOMY.md and docs/ROUTE_ATLAS.md.
 * Regional split enforced: 21 USA (70%) / 6 Europe (20%) / 3 India (10%).
 */

import {
  ALL_VEHICLE_IDS,
  DIFFICULTY_PARAMS,
  POSITION_PAYOUT_MULTS,
  QUICK_RACE_PAYOUT_MULT,
  REPLAY_PAYOUT_MULT,
  SCORING_PARAMS,
  SILVER_BONUS_FRAC,
  STYLE_SCORE_PER_SCRAP,
  TAKEDOWN_SCRAP_BOUNTY,
  TIER_BASE_1ST_SCRAP,
  TIER_GOLD_BONUS_SCRAP,
  TIER_PICKUP_SCRAP,
  TIER_UNLOCK_FRACTION,
  TIME_TRIAL_MEDAL_SCRAP,
  UPGRADE_BASE_COSTS,
  UPGRADE_CATEGORIES,
  UPGRADE_COST_GROWTH,
  UPGRADE_DELTAS_PER_LEVEL,
  UPGRADE_MAX_LEVEL,
  MAX_RANK,
} from '../core/constants';
import { clamp, roundTo } from '../core/math';
import type {
  AchievementDef,
  CampaignEventDef,
  DifficultyId,
  MedalId,
  RaceMode,
  RaceResultBreakdown,
  RegionId,
  SaveData,
  UpgradeCategory,
  UpgradeLevels,
  VehicleId,
} from '../core/types';

export const ROUTE_TARGET_LAP_TIMES: Readonly<Record<string, number>> = {
  usa_mojave_bloodway: 69.9,
  usa_bonneville_rust: 73.4,
  usa_red_mesa_gorge: 82.9,
  usa_route66_boneyard: 70.5,
  usa_detroit_foundry: 84.9,
  usa_hoover_dam: 70.1,
  usa_texas_scrapway: 79.5,
  eu_ruhrbahn_zero: 85.4,
  eu_alpine_fracture: 104.6,
  in_thar_monsoon: 103.2,
};

export const ROUTE_REGION_MAP: Readonly<Record<string, RegionId>> = {
  usa_mojave_bloodway: 'USA',
  usa_bonneville_rust: 'USA',
  usa_red_mesa_gorge: 'USA',
  usa_route66_boneyard: 'USA',
  usa_detroit_foundry: 'USA',
  usa_hoover_dam: 'USA',
  usa_texas_scrapway: 'USA',
  eu_ruhrbahn_zero: 'Europe',
  eu_alpine_fracture: 'Europe',
  in_thar_monsoon: 'India',
};

export const VEHICLE_UNLOCK_PRICES: Readonly<Record<VehicleId, number>> = {
  interceptor_v8: 0,
  dune_ripper: 1200,
  twin_axle_muscle: 1800,
  euro_rally_scrapper: 2800,
  war_hauler: 3800,
  autobahn_interceptor: 5400,
  kala_bhairav: 6800,
  wasteland_behemoth: 9200,
};

export const VEHICLE_PINK_SLIP_EVENT: Readonly<Partial<Record<VehicleId, string>>> = {
  twin_axle_muscle: 'E06',
  kala_bhairav: 'E26',
};

/** Exact 30-event campaign ladder (21 USA / 6 Europe / 3 India; 17C / 7E / 6S). */
export const CAMPAIGN_EVENTS: readonly CampaignEventDef[] = [
  // Tier 1 — USA (6 events)
  {
    id: 'E01', order: 1, tier: 1, region: 'USA', routeId: 'usa_mojave_bloodway',
    variant: 'standard', variantLabel: 'Day', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[1], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[1],
    highlight: 'Opening brawl', isWarlord: false, musicSlot: 'track_07',
  },
  {
    id: 'E02', order: 2, tier: 1, region: 'USA', routeId: 'usa_bonneville_rust',
    variant: 'standard', variantLabel: 'Day', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[1], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[1],
    highlight: 'High-speed salt introduction', isWarlord: false, musicSlot: 'track_09',
  },
  {
    id: 'E03', order: 3, tier: 1, region: 'USA', routeId: 'usa_mojave_bloodway',
    variant: 'reverse', variantLabel: 'Reverse', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[1], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[1],
    highlight: 'Reverse canyon apexes', isWarlord: false, musicSlot: 'track_07',
  },
  {
    id: 'E04', order: 4, tier: 1, region: 'USA', routeId: 'usa_bonneville_rust',
    variant: 'reverse', variantLabel: 'Reverse', format: 'elimination', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[1], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[1],
    highlight: '1st knockout (45s grace, 35s interval)', isWarlord: false,
    eliminationGraceSec: 45, eliminationIntervalSec: 35, musicSlot: 'track_09',
  },
  {
    id: 'E05', order: 5, tier: 1, region: 'USA', routeId: 'usa_mojave_bloodway',
    variant: 'storm', variantLabel: 'Dusk Storm', format: 'elimination', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[1], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[1],
    highlight: 'Mini-Boss: Cinder Jack', isWarlord: false, isMiniBoss: true,
    bossName: 'Cinder Jack', bossVehicleId: 'twin_axle_muscle',
    eliminationGraceSec: 45, eliminationIntervalSec: 35, musicSlot: 'track_08',
  },
  {
    id: 'E06', order: 6, tier: 1, region: 'USA', routeId: 'usa_bonneville_rust',
    variant: 'storm', variantLabel: 'Sandstorm', format: 'showdown', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[1], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[1],
    highlight: 'Warlord #1: Salt-King Boone (twin_axle_muscle pink-slip)',
    isWarlord: true, bossName: 'Salt-King Boone', bossVehicleId: 'twin_axle_muscle',
    pinkSlipVehicleId: 'twin_axle_muscle', musicSlot: 'track_10',
  },

  // Tier 2 — USA (6 events)
  {
    id: 'E07', order: 7, tier: 2, region: 'USA', routeId: 'usa_red_mesa_gorge',
    variant: 'standard', variantLabel: 'Day', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[2], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[2],
    highlight: 'Truss jump bridge debut', isWarlord: false, musicSlot: 'track_11',
  },
  {
    id: 'E08', order: 8, tier: 2, region: 'USA', routeId: 'usa_route66_boneyard',
    variant: 'standard', variantLabel: 'Dusk', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[2], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[2],
    highlight: 'Flaming gates & scrap alley', isWarlord: false, musicSlot: 'track_12',
  },
  {
    id: 'E09', order: 9, tier: 2, region: 'USA', routeId: 'usa_red_mesa_gorge',
    variant: 'reverse', variantLabel: 'Reverse', format: 'elimination', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[2], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[2],
    highlight: 'Reverse rockslide cliff', isWarlord: false,
    eliminationGraceSec: 42, eliminationIntervalSec: 32, musicSlot: 'track_11',
  },
  {
    id: 'E10', order: 10, tier: 2, region: 'USA', routeId: 'usa_route66_boneyard',
    variant: 'reverse', variantLabel: 'Reverse', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[2], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[2],
    highlight: 'Tight motel chicane brawl', isWarlord: false, musicSlot: 'track_12',
  },
  {
    id: 'E11', order: 11, tier: 2, region: 'USA', routeId: 'usa_red_mesa_gorge',
    variant: 'storm', variantLabel: 'Dust Gale', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[2], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[2],
    highlight: 'Mini-Boss: Mesa Fang', isWarlord: false, isMiniBoss: true,
    bossName: 'Mesa Fang', bossVehicleId: 'dune_ripper', musicSlot: 'track_11',
  },
  {
    id: 'E12', order: 12, tier: 2, region: 'USA', routeId: 'usa_route66_boneyard',
    variant: 'storm', variantLabel: 'Midnight Flare', format: 'showdown', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[2], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[2],
    highlight: 'Warlord #2: Asphalt Preacher', isWarlord: true,
    bossName: 'Asphalt Preacher', bossVehicleId: 'war_hauler', musicSlot: 'track_13',
  },

  // Tier 3 — USA (9 events)
  {
    id: 'E13', order: 13, tier: 3, region: 'USA', routeId: 'usa_detroit_foundry',
    variant: 'standard', variantLabel: 'Ash Day', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: 'Viaduct steel grate speed', isWarlord: false, musicSlot: 'track_14',
  },
  {
    id: 'E14', order: 14, tier: 3, region: 'USA', routeId: 'usa_hoover_dam',
    variant: 'standard', variantLabel: 'High Noon', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: '14.9% spiral dam drop', isWarlord: false, musicSlot: 'track_15',
  },
  {
    id: 'E15', order: 15, tier: 3, region: 'USA', routeId: 'usa_texas_scrapway',
    variant: 'standard', variantLabel: 'Stormfront', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: 'Causeway jumps & crosswind', isWarlord: false, musicSlot: 'track_16',
  },
  {
    id: 'E16', order: 16, tier: 3, region: 'USA', routeId: 'usa_detroit_foundry',
    variant: 'reverse', variantLabel: 'Reverse', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: 'Reverse furnace loop', isWarlord: false, musicSlot: 'track_14',
  },
  {
    id: 'E17', order: 17, tier: 3, region: 'USA', routeId: 'usa_hoover_dam',
    variant: 'reverse', variantLabel: 'Reverse', format: 'elimination', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: 'Uphill hairpin knockout', isWarlord: false,
    eliminationGraceSec: 40, eliminationIntervalSec: 30, musicSlot: 'track_15',
  },
  {
    id: 'E18', order: 18, tier: 3, region: 'USA', routeId: 'usa_texas_scrapway',
    variant: 'reverse', variantLabel: 'Reverse', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: 'Low-tide shortcut duels', isWarlord: false, musicSlot: 'track_16',
  },
  {
    id: 'E19', order: 19, tier: 3, region: 'USA', routeId: 'usa_detroit_foundry',
    variant: 'storm', variantLabel: 'Ash Night', format: 'elimination', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: 'Mini-Boss: Iron Weld', isWarlord: false, isMiniBoss: true,
    bossName: 'Iron Weld', bossVehicleId: 'war_hauler',
    eliminationGraceSec: 40, eliminationIntervalSec: 30, musicSlot: 'track_14',
  },
  {
    id: 'E20', order: 20, tier: 3, region: 'USA', routeId: 'usa_hoover_dam',
    variant: 'storm', variantLabel: 'Blackout', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: 'Headlights-only canyon (Mini-Boss: Turbine)', isWarlord: false, isMiniBoss: true,
    bossName: 'Turbine', bossVehicleId: 'euro_rally_scrapper', musicSlot: 'track_15',
  },
  {
    id: 'E21', order: 21, tier: 3, region: 'USA', routeId: 'usa_texas_scrapway',
    variant: 'storm', variantLabel: 'Hurricane Wall', format: 'showdown', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[3], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[3],
    highlight: 'Warlord #3: Rig-Boss Harlan', isWarlord: true,
    bossName: 'Rig-Boss Harlan', bossVehicleId: 'wasteland_behemoth', musicSlot: 'track_17',
  },

  // Tier 4 — Europe (6 events)
  {
    id: 'E22', order: 22, tier: 4, region: 'Europe', routeId: 'eu_ruhrbahn_zero',
    variant: 'standard', variantLabel: 'Twilight', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[4], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[4],
    highlight: 'Autobahn cloverleaf speed', isWarlord: false, musicSlot: 'track_18',
  },
  {
    id: 'E23', order: 23, tier: 4, region: 'Europe', routeId: 'eu_alpine_fracture',
    variant: 'standard', variantLabel: 'Overcast', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[4], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[4],
    highlight: '101m mountain viaduct', isWarlord: false, musicSlot: 'track_21',
  },
  {
    id: 'E24', order: 24, tier: 4, region: 'Europe', routeId: 'eu_ruhrbahn_zero',
    variant: 'reverse', variantLabel: 'Reverse', format: 'elimination', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[4], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[4],
    highlight: 'High-speed knockouts', isWarlord: false,
    eliminationGraceSec: 40, eliminationIntervalSec: 30, musicSlot: 'track_19',
  },
  {
    id: 'E25', order: 25, tier: 4, region: 'Europe', routeId: 'eu_alpine_fracture',
    variant: 'reverse', variantLabel: 'Reverse', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[4], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[4],
    highlight: 'Downhill tunnel chaos', isWarlord: false, musicSlot: 'track_21',
  },
  {
    id: 'E26', order: 26, tier: 4, region: 'Europe', routeId: 'eu_ruhrbahn_zero',
    variant: 'storm', variantLabel: 'Midnight Storm', format: 'showdown', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[4], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[4],
    highlight: 'Warlord #4: Krieg-Voss (kala_bhairav pink-slip)', isWarlord: true,
    bossName: 'Krieg-Voss', bossVehicleId: 'autobahn_interceptor',
    pinkSlipVehicleId: 'kala_bhairav', musicSlot: 'track_20',
  },
  {
    id: 'E27', order: 27, tier: 4, region: 'Europe', routeId: 'eu_alpine_fracture',
    variant: 'storm', variantLabel: 'Whiteout Ash', format: 'showdown', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[4], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[4],
    highlight: 'Warlord #5: Valeria Cross', isWarlord: true,
    bossName: 'Valeria Cross', bossVehicleId: 'euro_rally_scrapper', musicSlot: 'track_22',
  },

  // Tier 5 — India Grand Fury Finale (3 events)
  {
    id: 'E28', order: 28, tier: 5, region: 'India', routeId: 'in_thar_monsoon',
    variant: 'standard', variantLabel: 'Golden Hour', format: 'circuit', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[5], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[5],
    highlight: 'Longest circuit (5,056 m)', isWarlord: false, musicSlot: 'track_23',
  },
  {
    id: 'E29', order: 29, tier: 5, region: 'India', routeId: 'in_thar_monsoon',
    variant: 'reverse', variantLabel: 'Reverse Dusk', format: 'elimination', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[5], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[5],
    highlight: 'Stepwell & rail overpass', isWarlord: false,
    eliminationGraceSec: 40, eliminationIntervalSec: 30, musicSlot: 'track_24',
  },
  {
    id: 'E30', order: 30, tier: 5, region: 'India', routeId: 'in_thar_monsoon',
    variant: 'storm', variantLabel: 'Ochre Gale', format: 'showdown', laps: 3,
    base1stScrap: TIER_BASE_1ST_SCRAP[5], goldBonusScrap: TIER_GOLD_BONUS_SCRAP[5],
    highlight: 'FINAL WARLORD #6: Raja Varma & The Kala-Rath', isWarlord: true,
    bossName: 'Raja Varma', bossVehicleId: 'kala_bhairav', musicSlot: 'track_25',
  },
];

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first_blood', name: 'First Blood', description: 'Score your first rival takedown.' },
  { id: 'burn_the_line', name: 'Burn the Line', description: 'Hit a perfect countdown Launch Boost.' },
  { id: 'sideways_century', name: 'Sideways Century', description: 'Bank a continuous Tier 3 Drift chain (>= 3.0 s).' },
  { id: 'hang_time', name: 'Hang Time', description: 'Stay airborne >= 2.0 s and land cleanly.' },
  { id: 'junkyard_baron', name: 'Junkyard Baron', description: 'Collect 50 Scrap Caches across any mode.' },
  { id: 'zero_mercy', name: 'Zero Mercy', description: 'Trigger 3 Takedowns in a single race.' },
  { id: 'salt_sovereign', name: 'Salt Sovereign', description: 'Defeat Warlord #1 Salt-King Boone (E06).' },
  { id: 'highway_exorcist', name: 'Highway Exorcist', description: 'Defeat Warlord #2 Asphalt Preacher (E12).' },
  { id: 'behemoth_breaker', name: 'Behemoth Breaker', description: 'Defeat Warlord #3 Rig-Boss Harlan (E21).' },
  { id: 'blitzkrieg', name: 'Blitzkrieg', description: 'Defeat Warlord #4 Krieg-Voss (E26).' },
  { id: 'summit_ghost', name: 'Summit Ghost', description: 'Defeat Warlord #5 Valeria Cross (E27).' },
  { id: 'monsoon_monarch', name: 'Monsoon Monarch', description: 'Win the Grand Fury Finale (E30).' },
  { id: 'fully_forged', name: 'Fully Forged', description: 'Max all 7 upgrade categories (L5) on any War Rig.' },
  { id: 'steel_collector', name: 'Steel Collector', description: 'Own all 8 playable War Rigs.' },
  { id: 'golden_road', name: 'Golden Road', description: 'Earn Gold medals on all 10 Time Trial routes.' },
  { id: 'fury_certified', name: 'Fury Certified', description: 'Win any race on Fury AI difficulty without wrecking.' },
];

export const RANK_TITLES: readonly { minRank: number; title: string }[] = [
  { minRank: 30, title: 'SCORCHLINE IMMORTAL' },
  { minRank: 28, title: 'Thunder Marshal' },
  { minRank: 25, title: 'Wasteland Legend' },
  { minRank: 20, title: 'Iron Sovereign' },
  { minRank: 18, title: 'Autobahn Ghost' },
  { minRank: 15, title: 'Road Executioner' },
  { minRank: 12, title: 'Dam Breaker' },
  { minRank: 10, title: 'Foundry Wrecking Crew' },
  { minRank: 8, title: 'Blower Bandit' },
  { minRank: 5, title: 'Chrome Raider' },
  { minRank: 3, title: 'Canyon Hound' },
  { minRank: 2, title: 'Dust Runner' },
  { minRank: 1, title: 'Scrap Novice' },
];

export function getCampaignEventById(eventId: string): CampaignEventDef | undefined {
  return CAMPAIGN_EVENTS.find((ev) => ev.id === eventId);
}

export function getEventsForTier(tier: 1 | 2 | 3 | 4 | 5): CampaignEventDef[] {
  return CAMPAIGN_EVENTS.filter((ev) => ev.tier === tier);
}

export function getRankTitle(rank: number): string {
  for (const entry of RANK_TITLES) {
    if (rank >= entry.minRank) return entry.title;
  }
  return 'Scrap Novice';
}

/** Exact Scrap cost for upgrading from L-1 -> L (L in 1..5). */
export function getUpgradeCost(category: UpgradeCategory, targetLevel: number): number {
  const lvl = Math.round(clamp(targetLevel, 1, UPGRADE_MAX_LEVEL));
  const base = UPGRADE_BASE_COSTS[category];
  return roundTo(base * Math.pow(UPGRADE_COST_GROWTH, lvl - 1), 25);
}

export function getCategoryTotalUpgradeCost(category: UpgradeCategory): number {
  let sum = 0;
  for (let lvl = 1; lvl <= UPGRADE_MAX_LEVEL; lvl++) {
    sum += getUpgradeCost(category, lvl);
  }
  return sum;
}

export function getFullMaxUpgradeCost(): number {
  let sum = 0;
  for (const cat of UPGRADE_CATEGORIES) {
    sum += getCategoryTotalUpgradeCost(cat);
  }
  return sum;
}

export interface UpgradeStatMultipliers {
  powerMult: number;
  topSpeedMult: number;
  turboBoostMult: number;
  turboSpoolRateMult: number;
  tireMuMult: number;
  offroadRetentionBonus: number;
  arbMult: number;
  landingAbsorbMult: number;
  nitroCapacityMult: number;
  nitroChargeMult: number;
  nitroHeatTolMult: number;
  hpMult: number;
  wallDamageMult: number;
  spikeDamageMult: number;
  recoilSelfDmgMult: number;
  shuntCooldownReductionSec: number;
}

export function computeUpgradeMultipliers(levels: UpgradeLevels): UpgradeStatMultipliers {
  const d = UPGRADE_DELTAS_PER_LEVEL;
  const eng = clamp(levels.engine, 0, UPGRADE_MAX_LEVEL);
  const trb = clamp(levels.turbo, 0, UPGRADE_MAX_LEVEL);
  const tir = clamp(levels.tires, 0, UPGRADE_MAX_LEVEL);
  const sus = clamp(levels.suspension, 0, UPGRADE_MAX_LEVEL);
  const nit = clamp(levels.nitro, 0, UPGRADE_MAX_LEVEL);
  const arm = clamp(levels.armor, 0, UPGRADE_MAX_LEVEL);
  const ram = clamp(levels.ramWeapons, 0, UPGRADE_MAX_LEVEL);

  return {
    powerMult: 1 + eng * d.enginePower,
    topSpeedMult: 1 + eng * d.engineTopSpeed,
    turboBoostMult: 1 + trb * d.turboBoost,
    turboSpoolRateMult: 1 + trb * d.turboSpoolRate,
    tireMuMult: 1 + tir * d.tireMu,
    offroadRetentionBonus: tir * d.offroadRetention,
    arbMult: 1 + sus * d.arbStability,
    landingAbsorbMult: 1 + sus * d.landingAbsorb,
    nitroCapacityMult: 1 + nit * d.nitroCapacity,
    nitroChargeMult: 1 + nit * d.nitroCharge,
    nitroHeatTolMult: 1 + nit * d.nitroHeatTol,
    hpMult: 1 + arm * d.armorHp,
    wallDamageMult: Math.max(0.5, 1 - arm * d.wallDamageReduction),
    spikeDamageMult: 1 + ram * d.ramSpikeDamage,
    recoilSelfDmgMult: Math.max(0.5, 1 - ram * d.recoilReduction),
    shuntCooldownReductionSec: ram * d.shuntCooldownSec,
  };
}

/** Rank 1..30 cumulative XP required formula from PROGRESSION_ECONOMY.md §5. */
export function getXpRequiredForRank(rank: number): number {
  const r = Math.round(clamp(rank, 1, MAX_RANK));
  if (r <= 1) return 0;
  return roundTo(350 * Math.pow(r - 1, 1.55), 10);
}

export function getRankFromXp(xp: number): number {
  const safeXp = Math.max(0, Number.isFinite(xp) ? xp : 0);
  let rank = 1;
  for (let r = 2; r <= MAX_RANK; r++) {
    if (safeXp >= getXpRequiredForRank(r)) rank = r;
    else break;
  }
  return rank;
}

export function getEffectiveVehiclePrice(vehicleId: VehicleId, rank: number): number {
  const base = VEHICLE_UNLOCK_PRICES[vehicleId];
  if (vehicleId === 'dune_ripper' && rank >= 3) {
    return Math.round(base * 0.8);
  }
  return base;
}

export function getTotalVehicleCashCost(includePinkSlips: boolean): number {
  let sum = 0;
  for (const id of ALL_VEHICLE_IDS) {
    if (includePinkSlips && VEHICLE_PINK_SLIP_EVENT[id]) continue;
    sum += VEHICLE_UNLOCK_PRICES[id];
  }
  return sum;
}

export function evaluateTimeMedal(routeId: string, laps: number, timeSec: number): MedalId {
  const targetLap = ROUTE_TARGET_LAP_TIMES[routeId] ?? 80;
  const par = targetLap * Math.max(1, laps);
  if (timeSec <= par * SCORING_PARAMS.goldTimeRatio) return 'gold';
  if (timeSec <= par * SCORING_PARAMS.silverTimeRatio) return 'silver';
  if (timeSec <= par * SCORING_PARAMS.bronzeTimeRatio) return 'bronze';
  return 'none';
}

export function getRouteMedalThresholds(
  routeId: string,
  laps = 3,
): { goldSec: number; silverSec: number; bronzeSec: number } {
  const par = (ROUTE_TARGET_LAP_TIMES[routeId] ?? 80) * Math.max(1, laps);
  return {
    goldSec: par * SCORING_PARAMS.goldTimeRatio,
    silverSec: par * SCORING_PARAMS.silverTimeRatio,
    bronzeSec: par * SCORING_PARAMS.bronzeTimeRatio,
  };
}

export function evaluateRaceMedal(
  mode: RaceMode,
  routeId: string,
  laps: number,
  position: number,
  finishTimeSec: number,
): { medal: MedalId; stars: number } {
  if (mode === 'time_trial') {
    const medal = evaluateTimeMedal(routeId, laps, finishTimeSec);
    return { medal, stars: medal === 'gold' ? 3 : medal === 'silver' ? 2 : medal === 'bronze' ? 1 : 0 };
  }
  if (position === 1) {
    // Campaign Circuit / Showdown 1st always grants Gold (3 stars) per PROGRESSION_ECONOMY.md §1/§3.2.
    return { medal: 'gold', stars: 3 };
  }
  if (position <= 3) return { medal: 'silver', stars: 2 };
  if (position <= 6) return { medal: 'bronze', stars: 1 };
  return { medal: 'none', stars: 0 };
}

export function isMedalHigher(next: MedalId, prev: MedalId): boolean {
  const order: Record<MedalId, number> = { none: 0, bronze: 1, silver: 2, gold: 3 };
  return order[next] > order[prev];
}

export function calculateUnlockedTier(save: SaveData): 1 | 2 | 3 | 4 | 5 {
  let highest: 1 | 2 | 3 | 4 | 5 = 1;
  for (let tier = 1; tier <= 4; tier++) {
    const events = getEventsForTier(tier as 1 | 2 | 3 | 4);
    const completed = events.filter((ev) => save.campaign.events[ev.id]?.completed).length;
    const warlordDefeated = events.some((ev) => ev.isWarlord && save.campaign.events[ev.id]?.completed);
    if (completed / Math.max(1, events.length) >= TIER_UNLOCK_FRACTION || warlordDefeated) {
      highest = (tier + 1) as 2 | 3 | 4 | 5;
    } else {
      break;
    }
  }
  return highest;
}

export interface RaceRewardInput {
  mode: RaceMode;
  eventId?: string;
  routeId: string;
  variant: 'standard' | 'reverse' | 'storm';
  tier: 1 | 2 | 3 | 4 | 5;
  laps: number;
  position: number;
  totalRacers: number;
  finishTimeSec: number;
  bestLapTimeSec: number | null;
  scrapPickupsCount: number;
  takedowns: number;
  styleScore: number;
  cleanSectors: number;
  difficulty: DifficultyId;
  wreckedInRace: boolean;
  hitLaunchBoost?: boolean;
  hitTier3Drift3s?: boolean;
  hitAirTime2s?: boolean;
  previousBestMedal?: MedalId;
  previousBestTimeSec?: number | null;
  isReplay?: boolean;
}

export function calculateRaceRewards(input: RaceRewardInput): RaceResultBreakdown {
  const diff = DIFFICULTY_PARAMS[input.difficulty];
  const { medal, stars } = evaluateRaceMedal(
    input.mode,
    input.routeId,
    input.laps,
    input.position,
    input.finishTimeSec,
  );
  const posIdx = Math.round(clamp(input.position - 1, 0, POSITION_PAYOUT_MULTS.length - 1));
  const posMult = POSITION_PAYOUT_MULTS[posIdx] ?? 0.2;
  const base1st = TIER_BASE_1ST_SCRAP[input.tier];
  const goldBonus = TIER_GOLD_BONUS_SCRAP[input.tier];
  const pickupUnit = TIER_PICKUP_SCRAP[input.tier];

  let positionScrap = 0;
  let medalBonusScrap = 0;
  if (input.mode === 'campaign') {
    const replayFactor = input.isReplay ? REPLAY_PAYOUT_MULT : 1.0;
    positionScrap = Math.round(base1st * posMult * replayFactor);
    if (!input.isReplay || isMedalHigher(medal, input.previousBestMedal ?? 'none')) {
      const prev = input.previousBestMedal ?? 'none';
      if (medal === 'gold' && prev !== 'gold') {
        medalBonusScrap = prev === 'silver' ? Math.round(goldBonus * (1 - SILVER_BONUS_FRAC)) : goldBonus;
      } else if (medal === 'silver' && (prev === 'none' || prev === 'bronze')) {
        medalBonusScrap = Math.round(goldBonus * SILVER_BONUS_FRAC);
      }
    }
  } else if (input.mode === 'quick_race') {
    positionScrap = Math.round(base1st * posMult * QUICK_RACE_PAYOUT_MULT);
  } else if (input.mode === 'time_trial') {
    const prev = input.previousBestMedal ?? 'none';
    if (isMedalHigher(medal, prev)) {
      medalBonusScrap = Math.max(0, TIME_TRIAL_MEDAL_SCRAP[medal] - TIME_TRIAL_MEDAL_SCRAP[prev]);
    }
  }

  const pickupScrap = Math.max(0, input.scrapPickupsCount) * pickupUnit;
  const takedownScrap = Math.max(0, input.takedowns) * TAKEDOWN_SCRAP_BOUNTY;
  const styleScrap = Math.floor(Math.max(0, input.styleScore) / STYLE_SCORE_PER_SCRAP);
  const rawTotalScrap = positionScrap + pickupScrap + takedownScrap + styleScrap + medalBonusScrap;
  const totalScrapEarned = Math.round(rawTotalScrap * diff.scrapMult);

  const baseXp =
    input.mode === 'free_roam'
      ? Math.round(input.takedowns * 120 + input.scrapPickupsCount * 20)
      : Math.round(
          (750 + input.tier * 250) * posMult +
            input.takedowns * 180 +
            (medal === 'gold' ? 450 : 0) +
            Math.max(0, input.cleanSectors) * 40,
        );
  const xpEarned = Math.round(baseXp * diff.xpMult);

  const isNewBestTime =
    input.previousBestTimeSec == null || input.finishTimeSec < input.previousBestTimeSec;

  return {
    mode: input.mode,
    eventId: input.eventId,
    routeId: input.routeId,
    variant: input.variant,
    position: input.position,
    totalRacers: input.totalRacers,
    finishTimeSec: input.finishTimeSec,
    bestLapTimeSec: input.bestLapTimeSec,
    medal,
    stars,
    positionScrap,
    pickupScrap,
    takedownScrap,
    styleScrap,
    medalBonusScrap,
    difficultyScrapMult: diff.scrapMult,
    totalScrapEarned,
    xpEarned,
    previousRank: 1,
    newRank: 1,
    takedowns: input.takedowns,
    styleScore: input.styleScore,
    isNewBestTime,
    unlockedVehicles: [],
    unlockedAchievements: [],
  };
}

/**
 * Applies race results atomically to `save` (wallet, XP, rank, campaign completion,
 * Warlord pink-slip unlocks, and achievement flags). Call ONCE per finished race!
 */
export function applyRaceRewardsToSave(save: SaveData, input: RaceRewardInput): RaceResultBreakdown {
  const existingEv = input.eventId ? save.campaign.events[input.eventId] : undefined;
  const existingTrial = input.mode === 'time_trial' ? save.timeTrials[input.routeId] : undefined;
  const prevRank = save.profile.rank;

  const breakdown = calculateRaceRewards({
    ...input,
    previousBestMedal:
      input.mode === 'time_trial' ? existingTrial?.medal : existingEv?.medal,
    previousBestTimeSec:
      input.mode === 'time_trial' ? existingTrial?.bestTimeSec : existingEv?.bestTimeSec,
    isReplay: Boolean(existingEv?.completed),
  });

  save.profile.scrap += breakdown.totalScrapEarned;
  save.profile.totalScrapEarned += breakdown.totalScrapEarned;
  save.profile.xp += breakdown.xpEarned;
  save.profile.rank = getRankFromXp(save.profile.xp);
  save.profile.takedownsTotal += Math.max(0, input.takedowns);
  save.profile.scrapPickupsTotal += Math.max(0, input.scrapPickupsCount);
  if (input.mode !== 'free_roam') {
    save.profile.racesCompleted += 1;
    if (input.position === 1 && input.mode !== 'time_trial') {
      save.profile.winsTotal += 1;
    }
  }

  breakdown.previousRank = prevRank;
  breakdown.newRank = save.profile.rank;

  const unlockedVehicles: VehicleId[] = [];
  if (input.mode === 'campaign' && input.eventId) {
    const evDef = getCampaignEventById(input.eventId);
    const completedNow = input.position <= 6;
    const prev = existingEv;
    const nextMedal =
      prev && !isMedalHigher(breakdown.medal, prev.medal) ? prev.medal : breakdown.medal;
    const nextStars = Math.max(prev?.stars ?? 0, breakdown.stars);
    save.campaign.events[input.eventId] = {
      completed: Boolean(prev?.completed || completedNow),
      bestPosition: Math.min(prev?.bestPosition ?? 8, input.position),
      bestTimeSec:
        prev?.bestTimeSec == null
          ? input.finishTimeSec
          : Math.min(prev.bestTimeSec, input.finishTimeSec),
      bestScore: Math.max(prev?.bestScore ?? 0, input.styleScore),
      medal: nextMedal,
      stars: nextStars,
      claimCount: (prev?.claimCount ?? 0) + 1,
    };

    if (evDef?.isWarlord && input.position === 1) {
      if (!save.campaign.defeatedWarlords.includes(evDef.id)) {
        save.campaign.defeatedWarlords.push(evDef.id);
      }
      if (
        evDef.pinkSlipVehicleId &&
        !save.garage.unlockedVehicleIds.includes(evDef.pinkSlipVehicleId)
      ) {
        save.garage.unlockedVehicleIds.push(evDef.pinkSlipVehicleId);
        unlockedVehicles.push(evDef.pinkSlipVehicleId);
      }
    }
    save.campaign.unlockedTier = Math.max(save.campaign.unlockedTier, calculateUnlockedTier(save));
  }
  breakdown.unlockedVehicles = unlockedVehicles;

  // Achievement checks
  const newlyUnlocked: string[] = [];
  const grant = (id: string): void => {
    if (!save.achievements.includes(id)) {
      save.achievements.push(id);
      newlyUnlocked.push(id);
    }
  };
  if (save.profile.takedownsTotal >= 1) grant('first_blood');
  if (input.hitLaunchBoost) grant('burn_the_line');
  if (input.hitTier3Drift3s) grant('sideways_century');
  if (input.hitAirTime2s) grant('hang_time');
  if (save.profile.scrapPickupsTotal >= 50) grant('junkyard_baron');
  if (input.takedowns >= 3) grant('zero_mercy');
  if (save.campaign.defeatedWarlords.includes('E06')) grant('salt_sovereign');
  if (save.campaign.defeatedWarlords.includes('E12')) grant('highway_exorcist');
  if (save.campaign.defeatedWarlords.includes('E21')) grant('behemoth_breaker');
  if (save.campaign.defeatedWarlords.includes('E26')) grant('blitzkrieg');
  if (save.campaign.defeatedWarlords.includes('E27')) grant('summit_ghost');
  if (save.campaign.defeatedWarlords.includes('E30')) grant('monsoon_monarch');
  if (save.garage.unlockedVehicleIds.length >= ALL_VEHICLE_IDS.length) grant('steel_collector');
  if (
    Object.values(save.garage.upgrades).some((u) =>
      UPGRADE_CATEGORIES.every((cat) => u[cat] >= UPGRADE_MAX_LEVEL),
    )
  ) {
    grant('fully_forged');
  }
  const allGoldTrials = Object.keys(ROUTE_TARGET_LAP_TIMES).every(
    (rid) => save.timeTrials[rid]?.medal === 'gold',
  );
  if (allGoldTrials) grant('golden_road');
  if (input.difficulty === 'fury' && input.position === 1 && !input.wreckedInRace) {
    grant('fury_certified');
  }

  breakdown.unlockedAchievements = newlyUnlocked;
  return breakdown;
}

export function purchaseVehicle(
  save: SaveData,
  vehicleId: VehicleId,
): { ok: true; spent: number } | { ok: false; error: string } {
  if (save.garage.unlockedVehicleIds.includes(vehicleId)) {
    return { ok: false, error: 'Already owned.' };
  }
  const price = getEffectiveVehiclePrice(vehicleId, save.profile.rank);
  if (save.profile.scrap < price) {
    return { ok: false, error: 'Insufficient Scrap.' };
  }
  save.profile.scrap -= price;
  save.garage.unlockedVehicleIds.push(vehicleId);
  save.garage.selectedVehicleId = vehicleId;
  if (
    save.garage.unlockedVehicleIds.length >= ALL_VEHICLE_IDS.length &&
    !save.achievements.includes('steel_collector')
  ) {
    save.achievements.push('steel_collector');
  }
  return { ok: true, spent: price };
}

export function purchaseUpgrade(
  save: SaveData,
  vehicleId: VehicleId,
  category: UpgradeCategory,
): { ok: true; newLevel: number; spent: number } | { ok: false; error: string } {
  if (!save.garage.unlockedVehicleIds.includes(vehicleId)) {
    return { ok: false, error: 'Vehicle locked.' };
  }
  const current = save.garage.upgrades[vehicleId][category];
  if (current >= UPGRADE_MAX_LEVEL) {
    return { ok: false, error: 'Already maxed.' };
  }
  const next = current + 1;
  const cost = getUpgradeCost(category, next);
  if (save.profile.scrap < cost) {
    return { ok: false, error: 'Insufficient Scrap.' };
  }
  save.profile.scrap -= cost;
  save.garage.upgrades[vehicleId][category] = next;
  if (
    UPGRADE_CATEGORIES.every((cat) => save.garage.upgrades[vehicleId][cat] >= UPGRADE_MAX_LEVEL) &&
    !save.achievements.includes('fully_forged')
  ) {
    save.achievements.push('fully_forged');
  }
  return { ok: true, newLevel: next, spent: cost };
}
