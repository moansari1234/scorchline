/**
 * SCORCHLINE — Pure TypeScript Parametric Track Spline & Bishop Frame Solver.
 *
 * Implements docs/MATH_BIBLE.md §2 and the locked `TrackQuery` contract in
 * src/core/types.ts with ZERO Three.js dependency:
 * - Closed-loop centripetal Catmull-Rom spline (alpha = 0.5, SUB = 24)
 * - Arc-length lookup table (LUT) with O(log M) binary-search sampling
 * - Twist-free parallel-transport Bishop frame (T, U, R) with holonomy fix
 * - Right-handed Y-up, -Z forward convention; T x U' = R'; positive bankDeg
 *   banks RIGHT turns (left edge UP, right edge DOWN, U' leans toward +R)
 * - Two-stage O(1) amortized projection solver with local window + full fallback
 * - Optional `out` parameters for zero-allocation hot loops
 * - Self-intersection checker & obstacle collider specs
 */

import type {
  BoostPadDef,
  ControlPoint5,
  HazardDef,
  PickupDef,
  RampDef,
  RouteVariant,
  ShortcutDef,
  SurfaceId,
  SurfaceSegment,
  TrackProjection,
  TrackQuery,
  TrackSample,
  TrackSurfaceInfo,
  Vec3,
} from '../core/types';
import {
  DEG2RAD,
  RAD2DEG,
  clamp,
  lerp,
  wrapModulo,
} from '../core/math';

export type {
  BoostPadDef,
  ControlPoint5,
  HazardDef,
  PickupDef,
  RampDef,
  RouteVariant,
  ShortcutDef,
  SurfaceId,
  SurfaceSegment,
  TrackProjection,
  TrackQuery,
  TrackSample,
  TrackSurfaceInfo,
  Vec3,
};

export const SPLINE_ALPHA = 0.5;
export const DEFAULT_SUBDIVISIONS = 24;
const EPS = 1e-4;
const LOCAL_SEARCH_WINDOW_M = 120;
const LOCAL_FALLBACK_DIST_M = 45;
const OFFROAD_APRON_M = 1.2;

export interface CheckpointSpec {
  readonly index: number;
  readonly s: number;
  readonly widthM: number;
  readonly isStartFinish: boolean;
}

export interface ObstacleColliderSpec {
  readonly id: string;
  readonly kind: 'pillar' | 'wreck' | 'boulder' | 'gate_post';
  readonly pos: Vec3;
  readonly radiusM: number;
  readonly heightM: number;
}

export interface TrackBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

export interface TrackSplineStats {
  readonly totalLength: number;
  readonly sampleCount: number;
  readonly minY: number;
  readonly maxY: number;
  readonly elevationDelta: number;
  readonly minRadiusXZ: number;
  readonly maxAbsGrade: number;
  readonly maxAbsBankDeg: number;
  readonly rawHolonomyErrorRad: number;
  readonly correctedHolonomyErrorRad: number;
  readonly closurePosErrorM: number;
  readonly closureTangentError: number;
  readonly bounds: TrackBounds;
}

export interface SelfIntersection {
  readonly segA: number;
  readonly segB: number;
  readonly sA: number;
  readonly sB: number;
  readonly x: number;
  readonly z: number;
}

export interface SelfIntersectionReport {
  readonly intersections: SelfIntersection[];
  readonly minNonAdjacentClearanceM: number;
}

/**
 * Full TrackRuntime interface extending the locked `TrackQuery` contract with
 * world-building and minimap metadata.
 */
export interface TrackRuntime extends TrackQuery {
  readonly closed: boolean;
  readonly sampleCount: number;
  readonly checkpoints: readonly CheckpointSpec[];
  readonly obstacleColliders: readonly ObstacleColliderSpec[];
  getSurfaceAtS(s: number): SurfaceId;
  getBounds(): TrackBounds;
  getStats(): TrackSplineStats;
  getRawSamples(): readonly TrackSample[];
  splineToWorld(s: number, lateralOffset?: number, upOffset?: number): Vec3;
}

export interface TrackBuildOptions {
  readonly routeId: string;
  readonly variant?: RouteVariant;
  readonly controlPoints: readonly ControlPoint5[];
  readonly surfaces: readonly SurfaceSegment[];
  readonly shoulderWidthM?: number;
  readonly subdivisions?: number;
  readonly ramps?: readonly RampDef[];
  readonly boostPads?: readonly BoostPadDef[];
  readonly pickups?: readonly PickupDef[];
  readonly hazards?: readonly HazardDef[];
  readonly shortcuts?: readonly ShortcutDef[];
  readonly checkpoints?: readonly CheckpointSpec[];
  readonly obstacleColliders?: readonly ObstacleColliderSpec[];
  readonly crosswindMaxN?: number;
}

interface Vec5 {
  x: number;
  y: number;
  z: number;
  bankDeg: number;
  widthM: number;
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function len3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function normalize3(v: Vec3, fallback: Vec3 = { x: 0, y: 1, z: 0 }): Vec3 {
  const l = len3(v);
  if (l < 1e-8) return { x: fallback.x, y: fallback.y, z: fallback.z };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function rotateAroundAxis(v: Vec3, axisUnit: Vec3, angleRad: number): Vec3 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const kdv = dot3(axisUnit, v);
  const kcv = cross3(axisUnit, v);
  return {
    x: v.x * c + kcv.x * s + axisUnit.x * kdv * (1 - c),
    y: v.y * c + kcv.y * s + axisUnit.y * kdv * (1 - c),
    z: v.z * c + kcv.z * s + axisUnit.z * kdv * (1 - c),
  };
}

function lerpVec5(a: Vec5, b: Vec5, ta: number, tb: number, t: number): Vec5 {
  const denom = tb - ta;
  const wA = denom > 1e-9 ? (tb - t) / denom : 0.5;
  const wB = denom > 1e-9 ? (t - ta) / denom : 0.5;
  return {
    x: wA * a.x + wB * b.x,
    y: wA * a.y + wB * b.y,
    z: wA * a.z + wB * b.z,
    bankDeg: wA * a.bankDeg + wB * b.bankDeg,
    widthM: wA * a.widthM + wB * b.widthM,
  };
}

function dist3(a: Vec5, b: Vec5): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function wrapS(s: number, totalLength: number): number {
  return wrapModulo(s, totalLength);
}

export function signedDeltaS(fromS: number, toS: number, totalLength: number): number {
  const a = wrapS(fromS, totalLength);
  const b = wrapS(toS, totalLength);
  let d = b - a;
  if (d > totalLength * 0.5) d -= totalLength;
  if (d < -totalLength * 0.5) d += totalLength;
  return d;
}

function evalCatmullRomSegment(
  p0: Vec5,
  p1: Vec5,
  p2: Vec5,
  p3: Vec5,
  u: number,
  alpha: number = SPLINE_ALPHA,
): Vec5 {
  const t0 = 0;
  const t1 = t0 + Math.max(EPS, Math.pow(dist3(p0, p1), alpha));
  const t2 = t1 + Math.max(EPS, Math.pow(dist3(p1, p2), alpha));
  const t3 = t2 + Math.max(EPS, Math.pow(dist3(p2, p3), alpha));
  const t = t1 + u * (t2 - t1);

  const a1 = lerpVec5(p0, p1, t0, t1, t);
  const a2 = lerpVec5(p1, p2, t1, t2, t);
  const a3 = lerpVec5(p2, p3, t2, t3, t);

  const b1 = lerpVec5(a1, a2, t0, t2, t);
  const b2 = lerpVec5(a2, a3, t1, t3, t);

  return lerpVec5(b1, b2, t1, t2, t);
}

/**
 * Signed curvature in XZ plane via 3-point Menger formula.
 * Positive kappa = RIGHT turn (matches positive bankDeg convention).
 */
function mengerCurvatureXZ(a: Vec3, b: Vec3, c: Vec3): number {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const bcx = c.x - b.x;
  const bcz = c.z - b.z;
  const cax = a.x - c.x;
  const caz = a.z - c.z;
  const lab = Math.hypot(abx, abz);
  const lbc = Math.hypot(bcx, bcz);
  const lca = Math.hypot(cax, caz);
  const denom = lab * lbc * lca;
  if (denom < 1e-6) return 0;
  const twiceArea = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  return (2 * twiceArea) / denom;
}

function lookupSurface(
  s: number,
  segments: readonly SurfaceSegment[],
): SurfaceId {
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (s >= seg.sStart && s < seg.sEnd) return seg.surface;
  }
  return segments.length > 0 ? segments[segments.length - 1].surface : 'cracked_asphalt';
}

function createEmptySample(): TrackSample {
  return {
    s: 0,
    pos: { x: 0, y: 0, z: 0 },
    tangent: { x: 0, y: 0, z: -1 },
    right: { x: 1, y: 0, z: 0 },
    up: { x: 0, y: 1, z: 0 },
    bankRad: 0,
    widthM: 20,
    curvatureXZ: 0,
    radiusXZ: 1e5,
    surface: 'cracked_asphalt',
  };
}

function createEmptyProjection(): TrackProjection {
  return {
    s: 0,
    lateralOffset: 0,
    verticalOffset: 0,
    grade: 0,
    sample: createEmptySample(),
  };
}

function createEmptySurfaceInfo(): TrackSurfaceInfo {
  return {
    height: 0,
    normal: { x: 0, y: 1, z: 0 },
    surface: 'cracked_asphalt',
    bankRad: 0,
    lateralOffset: 0,
    roadHalfWidthM: 10,
    barrierHalfWidthM: 13.5,
    offRoadDistM: 0,
    offRoadBlend: 0,
    onRamp: null,
    rampPitchRad: 0,
    sample: createEmptySample(),
  };
}

export class TrackSpline implements TrackRuntime {
  public readonly routeId: string;
  public readonly variant: RouteVariant;
  public readonly totalLength: number;
  public readonly shoulderWidthM: number;
  public readonly closed = true;
  public readonly sampleCount: number;
  public readonly ramps: readonly RampDef[];
  public readonly boostPads: readonly BoostPadDef[];
  public readonly pickups: readonly PickupDef[];
  public readonly hazards: readonly HazardDef[];
  public readonly shortcuts: readonly ShortcutDef[];
  public readonly checkpoints: readonly CheckpointSpec[];
  public readonly obstacleColliders: readonly ObstacleColliderSpec[];
  public readonly crosswindMaxN: number;

  private readonly samples: TrackSample[]; // length = M + 1 (last sample closes seam at s = L)
  private readonly arcLengths: Float64Array;
  private readonly surfaceSegments: readonly SurfaceSegment[];
  private readonly bounds: TrackBounds;
  private readonly avgStepM: number;
  private readonly stats: TrackSplineStats;

  constructor(options: TrackBuildOptions) {
    const pts = options.controlPoints;
    if (pts.length < 4) {
      throw new Error(`TrackSpline "${options.routeId}" requires at least 4 control points.`);
    }

    const sub = options.subdivisions ?? DEFAULT_SUBDIVISIONS;
    const n = pts.length;
    const m = n * sub;

    this.routeId = options.routeId;
    this.variant = options.variant ?? 'standard';
    this.shoulderWidthM = options.shoulderWidthM ?? 3.5;
    this.surfaceSegments = options.surfaces;
    this.sampleCount = m;

    // 1. Sample dense closed-loop centripetal Catmull-Rom points (0 .. m-1)
    const rawPts: Vec5[] = new Array(m);
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      for (let j = 0; j < sub; j++) {
        rawPts[i * sub + j] = evalCatmullRomSegment(p0, p1, p2, p3, j / sub, SPLINE_ALPHA);
      }
    }

    // 2. Build monotonic cumulative arc-length LUT (0 .. m, index m closes to 0)
    const sArr = new Float64Array(m + 1);
    sArr[0] = 0;
    for (let k = 1; k <= m; k++) {
      sArr[k] = sArr[k - 1] + dist3(rawPts[k - 1], rawPts[k % m]);
    }
    this.arcLengths = sArr;
    this.totalLength = sArr[m];
    this.avgStepM = this.totalLength / m;

    // 3. Periodic central-difference tangents (guaranteed C1 seam closure)
    const tangents: Vec3[] = new Array(m + 1);
    for (let k = 0; k < m; k++) {
      const prev = rawPts[(k - 1 + m) % m];
      const next = rawPts[(k + 1) % m];
      tangents[k] = normalize3(
        { x: next.x - prev.x, y: next.y - prev.y, z: next.z - prev.z },
        { x: 0, y: 0, z: -1 },
      );
    }
    tangents[m] = { ...tangents[0] };

    // 4. Twist-free parallel-transport Bishop frame
    const ups: Vec3[] = new Array(m + 1);
    const rights: Vec3[] = new Array(m + 1);
    const t0 = tangents[0];
    const worldUp: Vec3 = Math.abs(t0.y) > 0.99 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
    const r0 = normalize3(cross3(t0, worldUp), { x: 1, y: 0, z: 0 });
    const u0 = normalize3(cross3(r0, t0), { x: 0, y: 1, z: 0 });
    ups[0] = u0;
    rights[0] = r0;

    for (let k = 1; k <= m; k++) {
      const tPrev = tangents[k - 1];
      const tCurr = tangents[k];
      const axisRaw = cross3(tPrev, tCurr);
      const axisLen = len3(axisRaw);
      let uCurr = ups[k - 1];
      if (axisLen > 1e-6) {
        const axisUnit = { x: axisRaw.x / axisLen, y: axisRaw.y / axisLen, z: axisRaw.z / axisLen };
        const angle = Math.acos(clamp(dot3(tPrev, tCurr), -1, 1));
        uCurr = rotateAroundAxis(uCurr, axisUnit, angle);
      }
      const proj = dot3(uCurr, tCurr);
      uCurr = normalize3(
        { x: uCurr.x - proj * tCurr.x, y: uCurr.y - proj * tCurr.y, z: uCurr.z - proj * tCurr.z },
        ups[k - 1],
      );
      ups[k] = uCurr;
      rights[k] = normalize3(cross3(tCurr, uCurr), rights[k - 1]);
    }

    // 5. Measure & linearly remove closed-loop holonomy twist around T
    const rawHolonomyErrorRad = Math.atan2(dot3(ups[m], r0), dot3(ups[m], u0));
    const L = this.totalLength;
    for (let k = 0; k <= m; k++) {
      const corrAngle = -rawHolonomyErrorRad * (sArr[k] / L);
      const c = Math.cos(corrAngle);
      const s = Math.sin(corrAngle);
      const u = ups[k];
      const r = rights[k];
      const uCorr = normalize3({
        x: u.x * c + r.x * s,
        y: u.y * c + r.y * s,
        z: u.z * c + r.z * s,
      });
      ups[k] = uCorr;
      rights[k] = normalize3(cross3(tangents[k], uCorr));
    }
    const correctedHolonomyErrorRad = Math.abs(Math.atan2(dot3(ups[m], r0), dot3(ups[m], u0)));

    // 6. Apply banking phi(s), compute Menger curvature, bounds, and assemble LUT
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minRadiusXZ = Infinity;
    let maxAbsGrade = 0;
    let maxAbsBankDeg = 0;

    const curvStep = Math.max(1, Math.round(sub / 10));
    const samples: TrackSample[] = new Array(m + 1);

    for (let k = 0; k <= m; k++) {
      const km = k % m;
      const p = rawPts[km];
      const bankRad = p.bankDeg * DEG2RAD;
      const cb = Math.cos(bankRad);
      const sb = Math.sin(bankRad);
      const t = tangents[k];
      const u = ups[k];
      const r = rights[k];

      // Positive phi banks RIGHT turns: U' leans toward +R, left edge UP, right edge DOWN
      const upBanked = normalize3({
        x: u.x * cb + r.x * sb,
        y: u.y * cb + r.y * sb,
        z: u.z * cb + r.z * sb,
      });
      const rightBanked = normalize3({
        x: r.x * cb - u.x * sb,
        y: r.y * cb - u.y * sb,
        z: r.z * cb - u.z * sb,
      });

      const pa = rawPts[(km - curvStep + m) % m];
      const pc = rawPts[(km + curvStep) % m];
      const curvatureXZ = mengerCurvatureXZ(pa, p, pc);
      const radiusXZ = 1 / Math.max(Math.abs(curvatureXZ), 1e-5);
      const s = sArr[k];
      const surface = lookupSurface(km === 0 && k === m ? 0 : s, this.surfaceSegments);

      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;

      if (radiusXZ < minRadiusXZ) minRadiusXZ = radiusXZ;
      const grade = Math.abs(t.y / Math.max(Math.hypot(t.x, t.z), 1e-4));
      if (grade > maxAbsGrade) maxAbsGrade = grade;
      if (Math.abs(p.bankDeg) > maxAbsBankDeg) maxAbsBankDeg = Math.abs(p.bankDeg);

      samples[k] = {
        s,
        pos: { x: p.x, y: p.y, z: p.z },
        tangent: t,
        right: rightBanked,
        up: upBanked,
        bankRad,
        widthM: p.widthM,
        curvatureXZ,
        radiusXZ,
        surface,
      };
    }

    this.samples = samples;
    this.bounds = {
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      sizeX: maxX - minX,
      sizeY: maxY - minY,
      sizeZ: maxZ - minZ,
    };

    const s0 = samples[0];
    const sEnd = samples[m];
    this.stats = {
      totalLength: L,
      sampleCount: m,
      minY,
      maxY,
      elevationDelta: maxY - minY,
      minRadiusXZ,
      maxAbsGrade,
      maxAbsBankDeg,
      rawHolonomyErrorRad,
      correctedHolonomyErrorRad,
      closurePosErrorM: Math.hypot(sEnd.pos.x - s0.pos.x, sEnd.pos.y - s0.pos.y, sEnd.pos.z - s0.pos.z),
      closureTangentError: Math.hypot(
        sEnd.tangent.x - s0.tangent.x,
        sEnd.tangent.y - s0.tangent.y,
        sEnd.tangent.z - s0.tangent.z,
      ),
      bounds: this.bounds,
    };

    this.ramps = options.ramps ?? [];
    this.boostPads = options.boostPads ?? [];
    this.pickups = options.pickups ?? [];
    this.hazards = options.hazards ?? [];
    this.shortcuts = options.shortcuts ?? [];
    this.obstacleColliders = options.obstacleColliders ?? [];
    this.crosswindMaxN = options.crosswindMaxN ?? 0;

    if (options.checkpoints && options.checkpoints.length > 0) {
      this.checkpoints = options.checkpoints;
    } else {
      const cpCount = 6;
      const cps: CheckpointSpec[] = [];
      for (let i = 0; i < cpCount; i++) {
        const s = (i / cpCount) * L;
        cps.push({
          index: i,
          s,
          widthM: this.sampleAtS(s).widthM,
          isStartFinish: i === 0,
        });
      }
      this.checkpoints = cps;
    }
  }

  public getBounds(): TrackBounds {
    return this.bounds;
  }

  public getStats(): TrackSplineStats {
    return this.stats;
  }

  public getRawSamples(): readonly TrackSample[] {
    return this.samples;
  }

  public getSurfaceAtS(s: number): SurfaceId {
    return lookupSurface(wrapS(s, this.totalLength), this.surfaceSegments);
  }

  /**
   * Binary-search LUT sample at arc length s (wraps smoothly on closed loops).
   * Pass `out` to avoid allocating in physics hot loops.
   */
  public sampleAtS(s: number, out?: TrackSample): TrackSample {
    const dest = out ?? createEmptySample();
    const L = this.totalLength;
    const sw = wrapS(s, L);
    const arr = this.arcLengths;
    const m = this.sampleCount;

    let lo = 0;
    let hi = m;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] <= sw) lo = mid;
      else hi = mid;
    }

    const sA = arr[lo];
    const sB = arr[hi];
    const segLen = sB - sA;
    const t = segLen > 1e-8 ? clamp((sw - sA) / segLen, 0, 1) : 0;

    const a = this.samples[lo];
    const b = this.samples[hi];

    dest.pos.x = lerp(a.pos.x, b.pos.x, t);
    dest.pos.y = lerp(a.pos.y, b.pos.y, t);
    dest.pos.z = lerp(a.pos.z, b.pos.z, t);

    let tx = lerp(a.tangent.x, b.tangent.x, t);
    let ty = lerp(a.tangent.y, b.tangent.y, t);
    let tz = lerp(a.tangent.z, b.tangent.z, t);
    const tl = Math.hypot(tx, ty, tz);
    if (tl > 1e-8) {
      tx /= tl;
      ty /= tl;
      tz /= tl;
    } else {
      tx = a.tangent.x;
      ty = a.tangent.y;
      tz = a.tangent.z;
    }
    dest.tangent.x = tx;
    dest.tangent.y = ty;
    dest.tangent.z = tz;

    let ux = lerp(a.up.x, b.up.x, t);
    let uy = lerp(a.up.y, b.up.y, t);
    let uz = lerp(a.up.z, b.up.z, t);
    const dotTU = ux * tx + uy * ty + uz * tz;
    ux -= dotTU * tx;
    uy -= dotTU * ty;
    uz -= dotTU * tz;
    const ul = Math.hypot(ux, uy, uz);
    if (ul > 1e-8) {
      ux /= ul;
      uy /= ul;
      uz /= ul;
    } else {
      ux = a.up.x;
      uy = a.up.y;
      uz = a.up.z;
    }
    dest.up.x = ux;
    dest.up.y = uy;
    dest.up.z = uz;

    // Right = T x U'
    let rx = ty * uz - tz * uy;
    let ry = tz * ux - tx * uz;
    let rz = tx * uy - ty * ux;
    const rl = Math.hypot(rx, ry, rz);
    if (rl > 1e-8) {
      rx /= rl;
      ry /= rl;
      rz /= rl;
    } else {
      rx = a.right.x;
      ry = a.right.y;
      rz = a.right.z;
    }
    dest.right.x = rx;
    dest.right.y = ry;
    dest.right.z = rz;

    const curv = lerp(a.curvatureXZ, b.curvatureXZ, t);
    dest.s = sw;
    dest.bankRad = lerp(a.bankRad, b.bankRad, t);
    dest.widthM = lerp(a.widthM, b.widthM, t);
    dest.curvatureXZ = curv;
    dest.radiusXZ = 1 / Math.max(Math.abs(curv), 1e-5);
    dest.surface = lookupSurface(sw, this.surfaceSegments);
    return dest;
  }

  /**
   * Two-stage projection solver: local window around hintS (+/-120 m) with
   * full LUT fallback if far (>45 m) or hintS omitted, followed by 2 Gauss-Newton
   * continuous arc-length refinements.
   */
  public projectPointToTrack(pos: Vec3, hintS?: number, out?: TrackProjection): TrackProjection {
    const dest = out ?? createEmptyProjection();
    const m = this.sampleCount;
    const L = this.totalLength;
    const samples = this.samples;

    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintS !== undefined && Number.isFinite(hintS)) {
      const centerIdx = this.findNearestIndexByS(wrapS(hintS, L));
      const windowHalf = Math.min(Math.floor(m / 2), Math.ceil(LOCAL_SEARCH_WINDOW_M / this.avgStepM) + 2);
      for (let off = -windowHalf; off <= windowHalf; off++) {
        const idx = (centerIdx + off + m) % m;
        const p = samples[idx].pos;
        const dx = pos.x - p.x;
        const dy = pos.y - p.y;
        const dz = pos.z - p.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
    }

    if (bestDistSq > LOCAL_FALLBACK_DIST_M * LOCAL_FALLBACK_DIST_M) {
      bestDistSq = Infinity;
      for (let i = 0; i < m; i++) {
        const p = samples[i].pos;
        const dx = pos.x - p.x;
        const dy = pos.y - p.y;
        const dz = pos.z - p.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const prevIdx = (bestIdx - 1 + m) % m;
    const nextIdx = (bestIdx + 1) % m;
    const sPrevStep =
      bestIdx === 0 ? L - this.arcLengths[m - 1] : this.arcLengths[bestIdx] - this.arcLengths[prevIdx];
    const sNextStep = this.arcLengths[nextIdx === 0 ? m : nextIdx] - this.arcLengths[bestIdx];

    let sCurr = this.arcLengths[bestIdx];
    const sample = dest.sample;
    this.sampleAtS(sCurr, sample);
    for (let iter = 0; iter < 2; iter++) {
      const dx = pos.x - sample.pos.x;
      const dy = pos.y - sample.pos.y;
      const dz = pos.z - sample.pos.z;
      const ds = dx * sample.tangent.x + dy * sample.tangent.y + dz * sample.tangent.z;
      const step =
        iter === 0
          ? clamp(ds, -sPrevStep, sNextStep)
          : clamp(ds, -sPrevStep * 0.5, sNextStep * 0.5);
      sCurr = wrapS(sCurr + step, L);
      this.sampleAtS(sCurr, sample);
    }

    const relX = pos.x - sample.pos.x;
    const relY = pos.y - sample.pos.y;
    const relZ = pos.z - sample.pos.z;
    dest.s = sCurr;
    dest.lateralOffset = relX * sample.right.x + relY * sample.right.y + relZ * sample.right.z;
    dest.verticalOffset = relX * sample.up.x + relY * sample.up.y + relZ * sample.up.z;
    dest.grade = sample.tangent.y / Math.max(Math.hypot(sample.tangent.x, sample.tangent.z), 1e-4);
    return dest;
  }

  /**
   * High-level surface query matching `TrackQuery.getTrackSurfaceAt` with
   * exact banked height, ramp elevation/pitch, oil slick override, and
   * smooth 1.2 m off-road apron blend.
   */
  public getTrackSurfaceAt(pos: Vec3, hintS?: number, out?: TrackSurfaceInfo): TrackSurfaceInfo {
    const dest = out ?? createEmptySurfaceInfo();
    const tmpProj: TrackProjection = {
      s: 0,
      lateralOffset: 0,
      verticalOffset: 0,
      grade: 0,
      sample: dest.sample,
    };
    this.projectPointToTrack(pos, hintS, tmpProj);
    const { sample, lateralOffset, s } = tmpProj;

    const roadHalfWidthM = sample.widthM * 0.5;
    const barrierHalfWidthM = roadHalfWidthM + this.shoulderWidthM;
    const offRoadDistM = Math.max(0, Math.abs(lateralOffset) - roadHalfWidthM);
    const offRoadBlend = clamp(offRoadDistM / OFFROAD_APRON_M, 0, 1);

    let height = sample.pos.y + lateralOffset * sample.right.y;
    let nx = sample.up.x;
    let ny = sample.up.y;
    let nz = sample.up.z;
    let onRamp: RampDef | null = null;
    let rampPitchRad = 0;

    for (let i = 0; i < this.ramps.length; i++) {
      const ramp = this.ramps[i];
      const ds = signedDeltaS(ramp.s, s, this.totalLength);
      if (ds >= -ramp.lengthM * 0.5 && ds <= ramp.lengthM * 0.5) {
        if (Math.abs(lateralOffset - ramp.lateralOffset) <= ramp.widthM * 0.5) {
          const u = (ds + ramp.lengthM * 0.5) / ramp.lengthM;
          rampPitchRad = ramp.pitchDeg * DEG2RAD;
          height += u * ramp.heightM;
          onRamp = ramp;
          const cp = Math.cos(rampPitchRad);
          const sp = Math.sin(rampPitchRad);
          nx = sample.up.x * cp - sample.tangent.x * sp;
          ny = sample.up.y * cp - sample.tangent.y * sp;
          nz = sample.up.z * cp - sample.tangent.z * sp;
          const nl = Math.hypot(nx, ny, nz);
          if (nl > 1e-8) {
            nx /= nl;
            ny /= nl;
            nz /= nl;
          }
          break;
        }
      }
    }

    let surface = sample.surface;
    for (let i = 0; i < this.hazards.length; i++) {
      const hz = this.hazards[i];
      if (hz.type !== 'oil_slick') continue;
      const ds = signedDeltaS(hz.s, s, this.totalLength);
      if (
        Math.abs(ds) <= hz.lengthM * 0.5 &&
        Math.abs(lateralOffset - hz.lateralOffset) <= hz.widthM * 0.5
      ) {
        surface = 'oil_slick';
        break;
      }
    }

    dest.height = height;
    dest.normal.x = nx;
    dest.normal.y = ny;
    dest.normal.z = nz;
    dest.surface = surface;
    dest.bankRad = sample.bankRad;
    dest.lateralOffset = lateralOffset;
    dest.roadHalfWidthM = roadHalfWidthM;
    dest.barrierHalfWidthM = barrierHalfWidthM;
    dest.offRoadDistM = offRoadDistM;
    dest.offRoadBlend = offRoadBlend;
    dest.onRamp = onRamp;
    dest.rampPitchRad = rampPitchRad;
    return dest;
  }

  public splineToWorld(s: number, lateralOffset = 0, upOffset = 0): Vec3 {
    const sample = this.sampleAtS(s);
    return {
      x: sample.pos.x + sample.right.x * lateralOffset + sample.up.x * upOffset,
      y: sample.pos.y + sample.right.y * lateralOffset + sample.up.y * upOffset,
      z: sample.pos.z + sample.right.z * lateralOffset + sample.up.z * upOffset,
    };
  }

  private findNearestIndexByS(sw: number): number {
    const arr = this.arcLengths;
    let lo = 0;
    let hi = this.sampleCount;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] <= sw) lo = mid;
      else hi = mid;
    }
    return lo;
  }
}

// ---------------------------------------------------------------------------
// Self-Intersection Verification Utility
// ---------------------------------------------------------------------------

function segmentIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): { hit: boolean; x: number; z: number } {
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-9) return { hit: false, x: 0, z: 0 };
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sZ - qpz * sX) / denom;
  const u = (qpx * rZ - qpz * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return { hit: true, x: ax + t * rX, z: az + t * rZ };
  }
  return { hit: false, x: 0, z: 0 };
}

function pointToSegmentDistSq2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-9) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1);
  const cx = ax + t * vx;
  const cz = az + t * vz;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

export function checkSelfIntersections(spline: TrackSpline): SelfIntersectionReport {
  const samples = spline.getRawSamples();
  const m = spline.sampleCount;
  const L = spline.totalLength;
  const intersections: SelfIntersection[] = [];
  let minClearanceSq = Infinity;

  for (let i = 0; i < m; i++) {
    const a = samples[i].pos;
    const b = samples[i + 1].pos;
    const sA = samples[i].s;
    for (let j = i + 2; j < m; j++) {
      if (i === 0 && j === m - 1) continue;
      const c = samples[j].pos;
      const d = samples[j + 1].pos;
      const sB = samples[j].s;

      const hit = segmentIntersect2D(a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z);
      if (hit.hit) {
        intersections.push({ segA: i, segB: j, sA, sB, x: hit.x, z: hit.z });
      }

      if (Math.abs(signedDeltaS(sA, sB, L)) > 120) {
        const dSq = pointToSegmentDistSq2D(a.x, a.z, c.x, c.z, d.x, d.z);
        if (dSq < minClearanceSq) minClearanceSq = dSq;
      }
    }
  }

  return {
    intersections,
    minNonAdjacentClearanceM: Math.sqrt(minClearanceSq),
  };
}

export function radToDegLocal(rad: number): number {
  return rad * RAD2DEG;
}
