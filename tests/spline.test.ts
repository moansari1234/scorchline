/**
 * SCORCHLINE — Spline, Bishop Frame, Banking & 10-Route Verification Suite.
 * Covers all 10 routes (exact 7 USA / 2 Europe / 1 India split) plus variants.
 */

import { describe, expect, it } from 'vitest';
import {
  checkSelfIntersections,
  TrackSpline,
  wrapS,
} from '../src/world/spline';
import {
  buildRouteSpline,
  getRoutesByRegion,
  ROUTES,
} from '../src/world/routes';

function dot(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function len(v: { x: number; y: number; z: number }): number {
  return Math.hypot(v.x, v.y, v.z);
}

describe('Route Atlas Regional Split & Metadata', () => {
  it('enforces exact 7 USA / 2 Europe / 1 India (70/20/10) across 10 routes', () => {
    expect(ROUTES.length).toBe(10);
    expect(getRoutesByRegion('USA').length).toBe(7);
    expect(getRoutesByRegion('Europe').length).toBe(2);
    expect(getRoutesByRegion('India').length).toBe(1);
    const uniqueIds = new Set(ROUTES.map((r) => r.id));
    expect(uniqueIds.size).toBe(10);
  });
});

describe('All 10 Handcrafted Routes — Geometry, Continuity & Bishop Frames', () => {
  for (const route of ROUTES) {
    it(`${route.id} (${route.region}): valid length, 0 self-intersections, C1 closure, holonomy < 1e-4, grade <= 16%`, () => {
      const spline = buildRouteSpline(route, 'standard');
      const stats = spline.getStats();
      const report = checkSelfIntersections(spline);

      // Length bounds from ROUTE_ATLAS.md (3,000 - 5,200 m)
      expect(stats.totalLength).toBeGreaterThanOrEqual(3000);
      expect(stats.totalLength).toBeLessThanOrEqual(5200);

      // Zero self-intersections
      expect(report.intersections).toEqual([]);
      expect(report.minNonAdjacentClearanceM).toBeGreaterThan(25);

      // Closed-loop C1 continuity & holonomy twist closure
      expect(stats.closurePosErrorM).toBeLessThan(1e-6);
      expect(stats.closureTangentError).toBeLessThan(1e-6);
      expect(stats.correctedHolonomyErrorRad).toBeLessThan(1e-4);

      // Grade bounds (<= 16%, Hoover Dam peaks ~14.9%)
      expect(stats.maxAbsGrade).toBeLessThanOrEqual(0.16);

      // Verify right-handed orthonormal Bishop frame across every raw sample
      const raw = spline.getRawSamples();
      for (let i = 0; i < raw.length; i++) {
        const s = raw[i];
        expect(Math.abs(len(s.tangent) - 1)).toBeLessThan(1e-5);
        expect(Math.abs(len(s.up) - 1)).toBeLessThan(1e-5);
        expect(Math.abs(len(s.right) - 1)).toBeLessThan(1e-5);
        expect(Math.abs(dot(s.tangent, s.up))).toBeLessThan(1e-5);
        expect(Math.abs(dot(s.tangent, s.right))).toBeLessThan(1e-5);
        expect(Math.abs(dot(s.up, s.right))).toBeLessThan(1e-5);

        // T x U' === R'
        const txu = cross(s.tangent, s.up);
        expect(Math.abs(txu.x - s.right.x)).toBeLessThan(1e-4);
        expect(Math.abs(txu.y - s.right.y)).toBeLessThan(1e-4);
        expect(Math.abs(txu.z - s.right.z)).toBeLessThan(1e-4);
      }

      // Projection accuracy (with hint and without hint) across 40 test probes
      for (let p = 0; p < 40; p++) {
        const sTest = (p / 40) * spline.totalLength;
        const sample = spline.sampleAtS(sTest);
        const lateral = ((p % 5) - 2) * 3.2;
        const height = (p % 3) * 1.1;
        const worldPos = {
          x: sample.pos.x + sample.right.x * lateral + sample.up.x * height,
          y: sample.pos.y + sample.right.y * lateral + sample.up.y * height,
          z: sample.pos.z + sample.right.z * lateral + sample.up.z * height,
        };

        const projNoHint = spline.projectPointToTrack(worldPos);
        const projHint = spline.projectPointToTrack(worldPos, wrapS(sTest - 18, spline.totalLength));
        for (const proj of [projNoHint, projHint]) {
          let ds = Math.abs(proj.s - sTest);
          if (ds > spline.totalLength * 0.5) ds = spline.totalLength - ds;
          expect(ds).toBeLessThan(0.5);
          expect(Math.abs(proj.lateralOffset - lateral)).toBeLessThan(0.5);
          expect(Math.abs(proj.verticalOffset - height)).toBeLessThan(0.5);
        }
      }
    });
  }
});

describe('Banking Sign Convention & Variants & Determinism', () => {
  it('positive bankDeg banks RIGHT turns (left edge UP, right edge DOWN, U leans +R)', () => {
    const testSpline = new TrackSpline({
      routeId: 'bank_test',
      controlPoints: [
        { x: 0, y: 0, z: 0, bankDeg: 15, widthM: 20 },
        { x: 0, y: 0, z: -200, bankDeg: 15, widthM: 20 },
        { x: 200, y: 0, z: -200, bankDeg: 15, widthM: 20 },
        { x: 200, y: 0, z: 0, bankDeg: 15, widthM: 20 },
      ],
      surfaces: [{ sStart: 0, sEnd: 2000, surface: 'asphalt' }],
    });

    const s0 = testSpline.sampleAtS(0);
    // Heading is roughly -Z, right is roughly +X
    expect(s0.bankRad).toBeCloseTo((15 * Math.PI) / 180, 4);
    // Moving toward +R (right side) must descend (-Y)
    expect(s0.right.y).toBeLessThan(-0.2);
    // Moving toward -R (left side) must lift (+Y)
    expect(-s0.right.y).toBeGreaterThan(0.2);
    // U' must lean toward +R (horizontal component > 0)
    expect(s0.up.x * s0.right.x + s0.up.z * s0.right.z).toBeGreaterThan(0);
    // Cross-product T x U' === R'
    const txu = cross(s0.tangent, s0.up);
    expect(txu.x).toBeCloseTo(s0.right.x, 4);
    expect(txu.y).toBeCloseTo(s0.right.y, 4);
    expect(txu.z).toBeCloseTo(s0.right.z, 4);
  });

  it('builds deterministic splines and valid reverse & storm variants', () => {
    const a = buildRouteSpline('usa_mojave_bloodway', 'standard');
    const b = buildRouteSpline('usa_mojave_bloodway', 'standard');
    expect(a.totalLength).toBe(b.totalLength);
    expect(a.sampleAtS(1234).pos).toEqual(b.sampleAtS(1234).pos);

    const rev = buildRouteSpline('usa_mojave_bloodway', 'reverse');
    expect(Math.abs(rev.totalLength - a.totalLength)).toBeLessThan(1.0);
    // Reverse tangent at P0 points opposite to forward tangent
    expect(dot(rev.sampleAtS(0).tangent, a.sampleAtS(0).tangent)).toBeLessThan(-0.98);
    expect(checkSelfIntersections(rev).intersections).toEqual([]);

    const storm = buildRouteSpline('in_thar_monsoon', 'storm');
    expect(storm.crosswindMaxN).toBeGreaterThanOrEqual(1400);
  });

  it('getTrackSurfaceAt reports ramps, oil slicks, and off-road apron blend accurately', () => {
    const mojave = buildRouteSpline('usa_mojave_bloodway', 'standard');
    const ramp = mojave.ramps[0];
    const rampMidPos = mojave.splineToWorld(ramp.s, ramp.lateralOffset, 0);
    const surf = mojave.getTrackSurfaceAt(rampMidPos);
    expect(surf.onRamp).not.toBeNull();
    expect(surf.rampPitchRad).toBeGreaterThan(0.2);

    const oil = mojave.hazards.find((h) => h.type === 'oil_slick')!;
    const oilPos = mojave.splineToWorld(oil.s, oil.lateralOffset, 0);
    expect(mojave.getTrackSurfaceAt(oilPos).surface).toBe('oil_slick');

    const offRoadPos = mojave.splineToWorld(200, mojave.sampleAtS(200).widthM * 0.5 + 2.0, 0);
    const offSurf = mojave.getTrackSurfaceAt(offRoadPos);
    expect(offSurf.offRoadDistM).toBeCloseTo(2.0, 1);
    expect(offSurf.offRoadBlend).toBe(1);
  });
});
