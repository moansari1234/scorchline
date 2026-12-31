import { describe, expect, it } from 'vitest';
import {
  SAVE_CORRUPT_BACKUP_KEY,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
  STARTER_VEHICLE_ID,
} from '../src/core/constants';
import {
  createDefaultSave,
  exportSaveJson,
  importSaveJson,
  loadSave,
  persistSave,
  resetSave,
  validateAndNormalizeSave,
  type StorageLike,
} from '../src/core/SaveManager';
import {
  decodeGhostFromBase64,
  encodeGhostToBase64,
  GhostRecorder,
  sampleGhostAtTime,
} from '../src/game/GhostSystem';
import { quatFromYawPitchRoll } from '../src/core/math';

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  public quotaLimit: number | null = null;

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.quotaLimit !== null && value.length > this.quotaLimit) {
      throw new Error('QuotaExceededError');
    }
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('SaveManager persistence, migration & corruption recovery', () => {
  it('round-trips a default save cleanly through storage', () => {
    const store = new MemoryStorage();
    const save = createDefaultSave('2026-01-01T00:00:00.000Z');
    save.profile.scrap = 1450;
    save.profile.xp = 3000;
    save.garage.unlockedVehicleIds.push('dune_ripper');
    save.garage.selectedVehicleId = 'dune_ripper';
    save.garage.upgrades.dune_ripper.engine = 3;

    expect(persistSave(save, store)).toBe(true);
    const loaded = loadSave(store);
    expect(loaded.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(loaded.profile.scrap).toBe(1450);
    expect(loaded.profile.rank).toBe(5);
    expect(loaded.garage.selectedVehicleId).toBe('dune_ripper');
    expect(loaded.garage.upgrades.dune_ripper.engine).toBe(3);
  });

  it('recovers gracefully from corrupt JSON and preserves raw backup', () => {
    const store = new MemoryStorage();
    store.setItem(SAVE_STORAGE_KEY, '{broken json!!!');
    const loaded = loadSave(store);
    expect(loaded.garage.selectedVehicleId).toBe(STARTER_VEHICLE_ID);
    expect(loaded.profile.scrap).toBe(0);
    expect(store.getItem(SAVE_CORRUPT_BACKUP_KEY)).toBe('{broken json!!!');
  });

  it('migrates legacy v0 flat save and clamps invalid numeric fields', () => {
    const migrated = validateAndNormalizeSave({
      schemaVersion: 0,
      callsign: 'DUST-KING',
      scrap: 900,
      xp: 1020,
      garage: {
        selectedVehicleId: 'fake_rig',
        unlockedVehicleIds: ['fake_rig', 'war_hauler'],
        upgrades: {
          war_hauler: { engine: 99, armor: -5 },
        },
      },
      settings: {
        masterVolume: 4.5,
        hudScale: 99,
        graphicsPreset: 'potato',
      },
    });
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.profile.callsign).toBe('DUST-KING');
    expect(migrated.profile.scrap).toBe(900);
    expect(migrated.profile.rank).toBe(3);
    expect(migrated.garage.selectedVehicleId).toBe(STARTER_VEHICLE_ID);
    expect(migrated.garage.unlockedVehicleIds).toContain(STARTER_VEHICLE_ID);
    expect(migrated.garage.unlockedVehicleIds).toContain('war_hauler');
    expect(migrated.garage.upgrades.war_hauler.engine).toBe(5);
    expect(migrated.garage.upgrades.war_hauler.armor).toBe(0);
    expect(migrated.settings.masterVolume).toBe(1);
    expect(migrated.settings.hudScale).toBe(1.0);
    expect(migrated.settings.graphicsPreset).toBe('medium');
  });

  it('recovers from quota error by stripping ghost blobs and retrying', () => {
    const store = new MemoryStorage();
    const save = createDefaultSave();
    save.timeTrials.usa_mojave_bloodway = {
      routeId: 'usa_mojave_bloodway',
      bestTimeSec: 200,
      medal: 'gold',
      vehicleId: 'interceptor_v8',
      ghostBase64: 'A'.repeat(12000),
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    };
    store.quotaLimit = 6000;
    expect(persistSave(save, store)).toBe(true);
    const loaded = loadSave(store);
    expect(loaded.timeTrials.usa_mojave_bloodway?.ghostBase64).toBe('');
    expect(loaded.timeTrials.usa_mojave_bloodway?.medal).toBe('gold');
  });

  it('exports/imports JSON and resets cleanly', () => {
    const store = new MemoryStorage();
    const save = createDefaultSave();
    save.profile.scrap = 500;
    const json = exportSaveJson(save);
    const parsed = importSaveJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.save.profile.scrap).toBe(500);
    expect(importSaveJson('not json').ok).toBe(false);

    persistSave(save, store);
    const fresh = resetSave(store);
    expect(fresh.profile.scrap).toBe(0);
    expect(loadSave(store).profile.scrap).toBe(0);
  });
});

describe('GhostSystem 10 Hz delta-encoded serialization', () => {
  it('encodes, decodes, and interpolates positions and wrapped yaw accurately', () => {
    const recorder = new GhostRecorder('usa_mojave_bloodway', 'interceptor_v8');
    const q = quatFromYawPitchRoll([0, 0, 0, 1], 0);
    for (let i = 0; i <= 50; i++) {
      const t = i * 0.1;
      quatFromYawPitchRoll(q, t * 0.65);
      recorder.record(t, { x: Math.sin(t) * 40, y: t * 0.8, z: -t * 25 }, q);
    }
    const ghost = recorder.finish(5.0);
    const b64 = encodeGhostToBase64(ghost);
    expect(b64.length).toBeGreaterThan(20);

    const decoded = decodeGhostFromBase64(b64, ghost.routeId, ghost.vehicleId);
    expect(decoded).not.toBeNull();
    expect(decoded!.samples.length).toBe(ghost.samples.length);

    const mid = sampleGhostAtTime(decoded!, 2.55);
    expect(mid.x).toBeCloseTo(Math.sin(2.55) * 40, 0);
    expect(mid.z).toBeCloseTo(-2.55 * 25, 0);
    expect(decodeGhostFromBase64('corrupt!!!', 'r', 'interceptor_v8')).toBeNull();
  });
});
