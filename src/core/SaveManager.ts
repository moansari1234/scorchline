/**
 * SCORCHLINE — Versioned Save Persistence & Corruption Recovery
 * Persists player profile, garage, campaign progress, time-trial ghosts,
 * achievements, and accessibility settings to localStorage (`scorchline_save_v1`).
 */

import {
  ALL_VEHICLE_IDS,
  DEFAULT_PAINT_CHOICES,
  DEFAULT_SETTINGS,
  MAX_RANK,
  SAVE_CORRUPT_BACKUP_KEY,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
  STARTER_VEHICLE_ID,
  UPGRADE_CATEGORIES,
  UPGRADE_MAX_LEVEL,
  ZERO_UPGRADES,
} from './constants';
import { clamp, clamp01, isFiniteNumber, roundTo } from './math';
import type {
  CameraMode,
  ColorblindMode,
  DifficultyId,
  EventProgress,
  GameSettings,
  GraphicsPreset,
  MedalId,
  SaveData,
  SpeedUnit,
  SteeringAssistLevel,
  TimeTrialRecord,
  TouchControlsMode,
  UpgradeLevels,
  VehicleId,
} from './types';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const VALID_VEHICLE_SET = new Set<string>(ALL_VEHICLE_IDS);
const VALID_GRAPHICS = new Set<GraphicsPreset>(['low', 'medium', 'high', 'ultra']);
const VALID_CAMERAS = new Set<CameraMode>(['chase', 'close', 'hood', 'cinematic']);
const VALID_SPEED_UNITS = new Set<SpeedUnit>(['kmh', 'mph']);
const VALID_DIFFICULTIES = new Set<DifficultyId>(['easy', 'medium', 'hard', 'fury']);
const VALID_COLORBLIND = new Set<ColorblindMode>([
  'standard',
  'deuteranopia',
  'protanopia',
  'tritanopia',
]);
const VALID_STEER_ASSIST = new Set<SteeringAssistLevel>(['off', 'low', 'high']);
const VALID_TOUCH = new Set<TouchControlsMode>(['auto', 'on', 'off']);
const VALID_MEDALS = new Set<MedalId>(['none', 'bronze', 'silver', 'gold']);
const MAX_STORED_GHOSTS = 10;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function rankFromXpLocal(xp: number): number {
  const safeXp = Math.max(0, isFiniteNumber(xp) ? xp : 0);
  let rank = 1;
  for (let r = 2; r <= MAX_RANK; r++) {
    const req = roundTo(350 * Math.pow(r - 1, 1.55), 10);
    if (safeXp >= req) {
      rank = r;
    } else {
      break;
    }
  }
  return rank;
}

function cloneUpgrades(): Record<VehicleId, UpgradeLevels> {
  const out = {} as Record<VehicleId, UpgradeLevels>;
  for (const id of ALL_VEHICLE_IDS) {
    out[id] = { ...ZERO_UPGRADES };
  }
  return out;
}

function clonePaints(): Record<VehicleId, string> {
  return { ...DEFAULT_PAINT_CHOICES };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function safeNonNegInt(v: unknown, fallback = 0): number {
  if (!isFiniteNumber(v)) return fallback;
  return Math.max(0, Math.floor(v));
}

function safeNonNegFloat(v: unknown, fallback = 0): number {
  if (!isFiniteNumber(v)) return fallback;
  return Math.max(0, v);
}

function safeString(v: unknown, fallback: string, maxLen = 64): string {
  if (typeof v !== 'string') return fallback;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : fallback;
}

function safeHexColor(v: unknown, fallback: string): string {
  if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) return v;
  return fallback;
}

export function createDefaultSave(nowIso = new Date().toISOString()): SaveData {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    profile: {
      callsign: 'DRIFTER-01',
      scrap: 0,
      totalScrapEarned: 0,
      xp: 0,
      rank: 1,
      takedownsTotal: 0,
      winsTotal: 0,
      racesCompleted: 0,
      scrapPickupsTotal: 0,
      playTimeSec: 0,
    },
    garage: {
      selectedVehicleId: STARTER_VEHICLE_ID,
      unlockedVehicleIds: [STARTER_VEHICLE_ID],
      upgrades: cloneUpgrades(),
      paintChoices: clonePaints(),
    },
    campaign: {
      unlockedTier: 1,
      events: {},
      defeatedWarlords: [],
    },
    timeTrials: {},
    achievements: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

function normalizeSettings(raw: unknown): GameSettings {
  const s = isObject(raw) ? raw : {};
  const hudScale = s.hudScale === 0.8 || s.hudScale === 1.0 || s.hudScale === 1.2 ? s.hudScale : 1.0;
  return {
    masterVolume: isFiniteNumber(s.masterVolume) ? clamp01(s.masterVolume) : DEFAULT_SETTINGS.masterVolume,
    musicVolume: isFiniteNumber(s.musicVolume) ? clamp01(s.musicVolume) : DEFAULT_SETTINGS.musicVolume,
    sfxVolume: isFiniteNumber(s.sfxVolume) ? clamp01(s.sfxVolume) : DEFAULT_SETTINGS.sfxVolume,
    ambientVolume: isFiniteNumber(s.ambientVolume)
      ? clamp01(s.ambientVolume)
      : DEFAULT_SETTINGS.ambientVolume,
    muted: typeof s.muted === 'boolean' ? s.muted : DEFAULT_SETTINGS.muted,
    graphicsPreset: VALID_GRAPHICS.has(s.graphicsPreset as GraphicsPreset)
      ? (s.graphicsPreset as GraphicsPreset)
      : DEFAULT_SETTINGS.graphicsPreset,
    cameraMode: VALID_CAMERAS.has(s.cameraMode as CameraMode)
      ? (s.cameraMode as CameraMode)
      : DEFAULT_SETTINGS.cameraMode,
    speedUnit: VALID_SPEED_UNITS.has(s.speedUnit as SpeedUnit)
      ? (s.speedUnit as SpeedUnit)
      : DEFAULT_SETTINGS.speedUnit,
    hudScale,
    difficulty: VALID_DIFFICULTIES.has(s.difficulty as DifficultyId)
      ? (s.difficulty as DifficultyId)
      : DEFAULT_SETTINGS.difficulty,
    reducedShake: typeof s.reducedShake === 'boolean' ? s.reducedShake : DEFAULT_SETTINGS.reducedShake,
    colorblindMode: VALID_COLORBLIND.has(s.colorblindMode as ColorblindMode)
      ? (s.colorblindMode as ColorblindMode)
      : DEFAULT_SETTINGS.colorblindMode,
    steeringAssist: VALID_STEER_ASSIST.has(s.steeringAssist as SteeringAssistLevel)
      ? (s.steeringAssist as SteeringAssistLevel)
      : DEFAULT_SETTINGS.steeringAssist,
    touchControls: VALID_TOUCH.has(s.touchControls as TouchControlsMode)
      ? (s.touchControls as TouchControlsMode)
      : DEFAULT_SETTINGS.touchControls,
    subtitles: typeof s.subtitles === 'boolean' ? s.subtitles : DEFAULT_SETTINGS.subtitles,
  };
}

function normalizeEventProgress(raw: unknown): EventProgress | null {
  if (!isObject(raw)) return null;
  const bestPos = isFiniteNumber(raw.bestPosition) ? Math.round(clamp(raw.bestPosition, 1, 8)) : 8;
  const bestTime = isFiniteNumber(raw.bestTimeSec) && raw.bestTimeSec > 0 ? raw.bestTimeSec : null;
  const medal = VALID_MEDALS.has(raw.medal as MedalId) ? (raw.medal as MedalId) : 'none';
  const stars = isFiniteNumber(raw.stars) ? Math.round(clamp(raw.stars, 0, 3)) : 0;
  return {
    completed: Boolean(raw.completed),
    bestPosition: bestPos,
    bestTimeSec: bestTime,
    bestScore: safeNonNegInt(raw.bestScore, 0),
    medal,
    stars,
    claimCount: safeNonNegInt(raw.claimCount, raw.completed ? 1 : 0),
  };
}

function normalizeTimeTrial(routeId: string, raw: unknown): TimeTrialRecord | null {
  if (!isObject(raw)) return null;
  if (!isFiniteNumber(raw.bestTimeSec) || raw.bestTimeSec <= 0) return null;
  const vehicleId = VALID_VEHICLE_SET.has(String(raw.vehicleId))
    ? (raw.vehicleId as VehicleId)
    : STARTER_VEHICLE_ID;
  const medal = VALID_MEDALS.has(raw.medal as MedalId) ? (raw.medal as MedalId) : 'none';
  return {
    routeId,
    bestTimeSec: raw.bestTimeSec,
    medal,
    vehicleId,
    ghostBase64: typeof raw.ghostBase64 === 'string' ? raw.ghostBase64.slice(0, 64000) : '',
    updatedAtIso: safeString(raw.updatedAtIso, new Date().toISOString(), 40),
  };
}

/** Step-by-step schema migration pipeline for older saves. */
export function migrateSave(raw: Record<string, unknown>): Record<string, unknown> {
  const version = isFiniteNumber(raw.schemaVersion) ? Math.floor(raw.schemaVersion) : 0;
  const migrated: Record<string, unknown> = { ...raw };
  if (version < 1) {
    // v0 -> v1: normalize legacy flat fields if any existed.
    if (!isObject(migrated.profile)) {
      migrated.profile = {
        callsign: migrated.callsign ?? 'DRIFTER-01',
        scrap: migrated.scrap ?? 0,
        xp: migrated.xp ?? 0,
      };
    }
    migrated.schemaVersion = 1;
  }
  return migrated;
}

export function validateAndNormalizeSave(raw: unknown): SaveData {
  const nowIso = new Date().toISOString();
  const base = createDefaultSave(nowIso);
  if (!isObject(raw)) return base;

  const data = migrateSave(raw);
  const profileRaw = isObject(data.profile) ? data.profile : {};
  const xp = safeNonNegInt(profileRaw.xp, 0);
  const scrap = safeNonNegInt(profileRaw.scrap, 0);

  base.createdAtIso = safeString(data.createdAtIso, nowIso, 40);
  base.updatedAtIso = safeString(data.updatedAtIso, nowIso, 40);
  base.profile = {
    callsign: safeString(profileRaw.callsign, 'DRIFTER-01', 24),
    scrap,
    totalScrapEarned: Math.max(scrap, safeNonNegInt(profileRaw.totalScrapEarned, scrap)),
    xp,
    rank: rankFromXpLocal(xp),
    takedownsTotal: safeNonNegInt(profileRaw.takedownsTotal, 0),
    winsTotal: safeNonNegInt(profileRaw.winsTotal, 0),
    racesCompleted: safeNonNegInt(profileRaw.racesCompleted, 0),
    scrapPickupsTotal: safeNonNegInt(profileRaw.scrapPickupsTotal, 0),
    playTimeSec: safeNonNegFloat(profileRaw.playTimeSec, 0),
  };

  // Garage
  const garageRaw = isObject(data.garage) ? data.garage : {};
  const unlockedSet = new Set<VehicleId>([STARTER_VEHICLE_ID]);
  if (Array.isArray(garageRaw.unlockedVehicleIds)) {
    for (const id of garageRaw.unlockedVehicleIds) {
      if (typeof id === 'string' && VALID_VEHICLE_SET.has(id)) {
        unlockedSet.add(id as VehicleId);
      }
    }
  }
  const unlockedList = Array.from(unlockedSet);
  const selectedRaw = typeof garageRaw.selectedVehicleId === 'string' ? garageRaw.selectedVehicleId : '';
  const selectedVehicleId: VehicleId = unlockedSet.has(selectedRaw as VehicleId)
    ? (selectedRaw as VehicleId)
    : STARTER_VEHICLE_ID;

  const upgrades = cloneUpgrades();
  if (isObject(garageRaw.upgrades)) {
    for (const vid of ALL_VEHICLE_IDS) {
      const entry = garageRaw.upgrades[vid];
      if (!isObject(entry)) continue;
      for (const cat of UPGRADE_CATEGORIES) {
        const val = entry[cat];
        upgrades[vid][cat] = isFiniteNumber(val)
          ? Math.round(clamp(val, 0, UPGRADE_MAX_LEVEL))
          : 0;
      }
    }
  }

  const paintChoices = clonePaints();
  if (isObject(garageRaw.paintChoices)) {
    for (const vid of ALL_VEHICLE_IDS) {
      paintChoices[vid] = safeHexColor(garageRaw.paintChoices[vid], DEFAULT_PAINT_CHOICES[vid]);
    }
  }

  base.garage = {
    selectedVehicleId,
    unlockedVehicleIds: unlockedList,
    upgrades,
    paintChoices,
  };

  // Campaign
  const campaignRaw = isObject(data.campaign) ? data.campaign : {};
  const events: Record<string, EventProgress> = {};
  if (isObject(campaignRaw.events)) {
    for (const [eventId, rawEv] of Object.entries(campaignRaw.events)) {
      const norm = normalizeEventProgress(rawEv);
      if (norm) events[eventId] = norm;
    }
  }
  const defeatedWarlords = Array.isArray(campaignRaw.defeatedWarlords)
    ? Array.from(
        new Set(campaignRaw.defeatedWarlords.filter((w): w is string => typeof w === 'string' && w.length > 0)),
      )
    : [];
  base.campaign = {
    unlockedTier: isFiniteNumber(campaignRaw.unlockedTier)
      ? Math.round(clamp(campaignRaw.unlockedTier, 1, 5))
      : 1,
    events,
    defeatedWarlords,
  };

  // Time trials (capped to top 10 routes per SPEC_SHEET.md §6.1)
  const trials: Record<string, TimeTrialRecord> = {};
  if (isObject(data.timeTrials)) {
    const entries = Object.entries(data.timeTrials).slice(0, MAX_STORED_GHOSTS);
    for (const [routeId, rawTrial] of entries) {
      const norm = normalizeTimeTrial(routeId, rawTrial);
      if (norm) trials[routeId] = norm;
    }
  }
  base.timeTrials = trials;

  base.achievements = Array.isArray(data.achievements)
    ? Array.from(new Set(data.achievements.filter((a): a is string => typeof a === 'string' && a.length > 0)))
    : [];

  base.settings = normalizeSettings(data.settings);
  base.schemaVersion = SAVE_SCHEMA_VERSION;
  return base;
}

export function loadSave(storage?: StorageLike | null): SaveData {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return createDefaultSave();

  let rawText: string | null = null;
  try {
    rawText = store.getItem(SAVE_STORAGE_KEY);
  } catch {
    return createDefaultSave();
  }
  if (!rawText) return createDefaultSave();

  try {
    const parsed: unknown = JSON.parse(rawText);
    return validateAndNormalizeSave(parsed);
  } catch {
    // Preserve corrupted JSON verbatim for user recovery before falling back.
    try {
      store.setItem(SAVE_CORRUPT_BACKUP_KEY, rawText);
    } catch {
      // Ignore secondary storage errors.
    }
    return createDefaultSave();
  }
}

export function persistSave(save: SaveData, storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return false;

  save.schemaVersion = SAVE_SCHEMA_VERSION;
  save.updatedAtIso = new Date().toISOString();
  save.profile.rank = rankFromXpLocal(save.profile.xp);

  try {
    store.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
    return true;
  } catch {
    // QuotaExceededError recovery: trim ghost blobs and retry once.
    try {
      const slim: SaveData = {
        ...save,
        timeTrials: Object.fromEntries(
          Object.entries(save.timeTrials).map(([k, v]) => [k, { ...v, ghostBase64: '' }]),
        ),
      };
      store.setItem(SAVE_STORAGE_KEY, JSON.stringify(slim));
      return true;
    } catch {
      return false;
    }
  }
}

export function resetSave(storage?: StorageLike | null): SaveData {
  const fresh = createDefaultSave();
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (store) {
    try {
      store.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // Ignore removal errors.
    }
  }
  persistSave(fresh, store);
  return fresh;
}

export function exportSaveJson(save: SaveData): string {
  return JSON.stringify(validateAndNormalizeSave(save), null, 2);
}

export function importSaveJson(
  json: string,
): { ok: true; save: SaveData } | { ok: false; error: string } {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!isObject(parsed)) {
      return { ok: false, error: 'Save JSON must be an object.' };
    }
    return { ok: true, save: validateAndNormalizeSave(parsed) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON format.',
    };
  }
}
