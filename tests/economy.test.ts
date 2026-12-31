import { describe, expect, it } from 'vitest';
import {
  EVENT_REGIONAL_SPLIT,
  UPGRADE_CATEGORIES,
} from '../src/core/constants';
import { createDefaultSave } from '../src/core/SaveManager';
import {
  ACHIEVEMENTS,
  applyRaceRewardsToSave,
  CAMPAIGN_EVENTS,
  computeUpgradeMultipliers,
  evaluateTimeMedal,
  getCategoryTotalUpgradeCost,
  getFullMaxUpgradeCost,
  getRankFromXp,
  getTotalVehicleCashCost,
  getUpgradeCost,
  getXpRequiredForRank,
  purchaseUpgrade,
  purchaseVehicle,
} from '../src/game/ProgressionData';

describe('Campaign ladder & regional distribution (exact 70/20/10)', () => {
  it('enforces exact 21 USA / 6 Europe / 3 India events across 30 campaign events', () => {
    expect(CAMPAIGN_EVENTS.length).toBe(30);
    const usa = CAMPAIGN_EVENTS.filter((e) => e.region === 'USA').length;
    const eu = CAMPAIGN_EVENTS.filter((e) => e.region === 'Europe').length;
    const india = CAMPAIGN_EVENTS.filter((e) => e.region === 'India').length;
    expect(usa).toBe(EVENT_REGIONAL_SPLIT.USA);
    expect(eu).toBe(EVENT_REGIONAL_SPLIT.Europe);
    expect(india).toBe(EVENT_REGIONAL_SPLIT.India);
    expect(usa / 30).toBeCloseTo(0.7, 5);
    expect(eu / 30).toBeCloseTo(0.2, 5);
    expect(india / 30).toBeCloseTo(0.1, 5);
  });

  it('has exact format split: 17 circuits, 7 eliminations, 6 Warlord showdowns', () => {
    expect(CAMPAIGN_EVENTS.filter((e) => e.format === 'circuit').length).toBe(17);
    expect(CAMPAIGN_EVENTS.filter((e) => e.format === 'elimination').length).toBe(7);
    expect(CAMPAIGN_EVENTS.filter((e) => e.format === 'showdown').length).toBe(6);
    expect(CAMPAIGN_EVENTS[29]?.id).toBe('E30');
    expect(CAMPAIGN_EVENTS[29]?.region).toBe('India');
    expect(CAMPAIGN_EVENTS[29]?.routeId).toBe('in_thar_monsoon');
  });

  it('defines 16 unique achievements', () => {
    expect(ACHIEVEMENTS.length).toBe(16);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(16);
  });
});

describe('Upgrade costs, vehicle unlock prices & XP rank curve', () => {
  it('matches PROGRESSION_ECONOMY.md §4 upgrade cost table exactly (13,925 total)', () => {
    expect(getUpgradeCost('engine', 1)).toBe(150);
    expect(getUpgradeCost('engine', 5)).toBe(900);
    expect(getCategoryTotalUpgradeCost('engine')).toBe(2225);
    expect(getCategoryTotalUpgradeCost('turbo')).toBe(2075);
    expect(getCategoryTotalUpgradeCost('tires')).toBe(1850);
    expect(getCategoryTotalUpgradeCost('suspension')).toBe(1625);
    expect(getCategoryTotalUpgradeCost('nitro')).toBe(1850);
    expect(getCategoryTotalUpgradeCost('armor')).toBe(2075);
    expect(getCategoryTotalUpgradeCost('ramWeapons')).toBe(2225);
    expect(getFullMaxUpgradeCost()).toBe(13925);
  });

  it('computes L5 upgrade deltas monotonically', () => {
    const maxed = computeUpgradeMultipliers({
      engine: 5,
      turbo: 5,
      tires: 5,
      suspension: 5,
      nitro: 5,
      armor: 5,
      ramWeapons: 5,
    });
    expect(maxed.powerMult).toBeCloseTo(1.25, 5);
    expect(maxed.topSpeedMult).toBeCloseTo(1.1, 5);
    expect(maxed.turboBoostMult).toBeCloseTo(1.3, 5);
    expect(maxed.tireMuMult).toBeCloseTo(1.15, 5);
    expect(maxed.nitroCapacityMult).toBeCloseTo(1.4, 5);
    expect(maxed.hpMult).toBeCloseTo(1.4, 5);
    expect(maxed.wallDamageMult).toBeCloseTo(0.8, 5);
    expect(maxed.spikeDamageMult).toBeCloseTo(1.28, 5);
    expect(maxed.shuntCooldownReductionSec).toBeCloseTo(0.35, 5);
  });

  it('matches vehicle unlock totals (31,000 cash / 22,400 with pink-slips)', () => {
    expect(getTotalVehicleCashCost(false)).toBe(31000);
    expect(getTotalVehicleCashCost(true)).toBe(22400);
  });

  it('matches XP rank curve landmarks (Rank 1=0, Rank 2=350, Rank 30=64,680)', () => {
    expect(getXpRequiredForRank(1)).toBe(0);
    expect(getXpRequiredForRank(2)).toBe(350);
    expect(getXpRequiredForRank(3)).toBe(1020);
    expect(getXpRequiredForRank(5)).toBe(3000);
    expect(getXpRequiredForRank(30)).toBe(64680);
    expect(getRankFromXp(64680)).toBe(30);
    expect(getRankFromXp(3000)).toBe(5);
    expect(getRankFromXp(0)).toBe(1);
  });
});

describe('Economy balance & zero-grind audit', () => {
  it('verifies skilled Gold completion pays enough to buy all rigs + max multiple rigs', () => {
    const save = createDefaultSave();
    for (const ev of CAMPAIGN_EVENTS) {
      applyRaceRewardsToSave(save, {
        mode: 'campaign',
        eventId: ev.id,
        routeId: ev.routeId,
        variant: ev.variant,
        tier: ev.tier,
        laps: ev.laps,
        position: 1,
        totalRacers: 8,
        finishTimeSec: 180,
        bestLapTimeSec: 59,
        scrapPickupsCount: 2,
        takedowns: 2,
        styleScore: 1500,
        cleanSectors: 3,
        difficulty: 'medium',
        wreckedInRace: false,
      });
    }
    expect(save.profile.totalScrapEarned).toBeGreaterThanOrEqual(48000);
    expect(save.campaign.unlockedTier).toBe(5);
    // Both Warlord pink-slips awarded free!
    expect(save.garage.unlockedVehicleIds).toContain('twin_axle_muscle');
    expect(save.garage.unlockedVehicleIds).toContain('kala_bhairav');
    expect(save.achievements).toContain('monsoon_monarch');
    expect(save.profile.rank).toBeGreaterThanOrEqual(24);
  });

  it('prevents double-claiming first-clear Gold bonus on replay', () => {
    const save = createDefaultSave();
    const first = applyRaceRewardsToSave(save, {
      mode: 'campaign',
      eventId: 'E01',
      routeId: 'usa_mojave_bloodway',
      variant: 'standard',
      tier: 1,
      laps: 3,
      position: 1,
      totalRacers: 8,
      finishTimeSec: 195,
      bestLapTimeSec: 64,
      scrapPickupsCount: 0,
      takedowns: 0,
      styleScore: 0,
      cleanSectors: 0,
      difficulty: 'medium',
      wreckedInRace: false,
    });
    const replay = applyRaceRewardsToSave(save, {
      mode: 'campaign',
      eventId: 'E01',
      routeId: 'usa_mojave_bloodway',
      variant: 'standard',
      tier: 1,
      laps: 3,
      position: 1,
      totalRacers: 8,
      finishTimeSec: 190,
      bestLapTimeSec: 62,
      scrapPickupsCount: 0,
      takedowns: 0,
      styleScore: 0,
      cleanSectors: 0,
      difficulty: 'medium',
      wreckedInRace: false,
    });
    expect(first.medalBonusScrap).toBe(150);
    expect(replay.medalBonusScrap).toBe(0);
    expect(replay.positionScrap).toBe(Math.round(450 * 0.75));
  });

  it('handles garage purchase & upgrade checks cleanly', () => {
    const save = createDefaultSave();
    expect(purchaseVehicle(save, 'dune_ripper').ok).toBe(false);
    save.profile.scrap = 20000;
    expect(purchaseVehicle(save, 'dune_ripper').ok).toBe(true);
    for (const cat of UPGRADE_CATEGORIES) {
      for (let lvl = 1; lvl <= 5; lvl++) {
        expect(purchaseUpgrade(save, 'dune_ripper', cat).ok).toBe(true);
      }
    }
    expect(save.achievements).toContain('fully_forged');
    expect(evaluateTimeMedal('usa_mojave_bloodway', 3, 200)).toBe('gold');
    expect(evaluateTimeMedal('usa_mojave_bloodway', 3, 225)).toBe('silver');
    expect(evaluateTimeMedal('usa_mojave_bloodway', 3, 255)).toBe('bronze');
    expect(evaluateTimeMedal('usa_mojave_bloodway', 3, 300)).toBe('none');
  });
});
