import { describe, expect, it } from 'vitest';
import {
  ASSET_BASE_URL,
  FIXED_DT,
  GAME_TITLE,
  GRAVITY,
  MAX_FRAME_DT,
  SAVE_SCHEMA_VERSION,
} from '../src/core/constants';

describe('Phase 1 scaffold smoke checks', () => {
  it('exposes valid core baseline constants', () => {
    expect(GAME_TITLE).toBe('SCORCHLINE');
    expect(FIXED_DT).toBeGreaterThan(0);
    expect(MAX_FRAME_DT).toBeGreaterThan(FIXED_DT);
    expect(GRAVITY).toBeCloseTo(9.81, 2);
    expect(SAVE_SCHEMA_VERSION).toBeGreaterThanOrEqual(1);
    expect(ASSET_BASE_URL).toBe('./assets');
  });
});
