import { describe, expect, it } from 'vitest';
import {
  ALL_VEHICLE_IDS,
  COMBAT_PARAMS,
  DIFFICULTY_PARAMS,
  FIXED_DT,
  GRAVITY,
  MAX_VEHICLE_SPEED_MS,
  NITRO_PARAMS,
  ZERO_UPGRADES,
} from '../src/core/constants';
import { degToRad, vec3Set, wrapModulo } from '../src/core/math';
import type {
  CombatEvent,
  RampDef,
  SurfaceId,
  TrackProjection,
  TrackQuery,
  TrackSample,
  TrackSurfaceInfo,
  UpgradeLevels,
  Vec3,
  VehicleControlInput,
} from '../src/core/types';
import {
  computeAIControl,
  computeCornerSpeedLimit,
  computeRubberBandMult,
  createAIDriverState,
} from '../src/ai/AIDriver';
import {
  createConvoyState,
  createHarpoonState,
  getWheelPullBias,
  resolveVehicleCollisions,
  triggerSideShunt,
  updateDrafting,
  updateHarpoonSystem,
  updateWreckAndRespawn,
} from '../src/physics/CombatPhysics';
import {
  createLaunchTracker,
  createTrackDynamicState,
  createVehicleState,
  evaluateLaunchBoost,
  evaluateLaunchBoostFromTracker,
  getStaticEquilibriumSag,
  isVehicleEngineCoughing,
  pacejkaMu,
  stepVehicle,
  tickTrackDynamicState,
  updateLaunchTracker,
} from '../src/physics/VehiclePhysics';
import {
  computeGarageStats,
  getUpgradedVehicleSpec,
  VEHICLE_SPECS,
} from '../src/vehicles/vehicleSpecs';

const IDLE_INPUT: VehicleControlInput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  nitro: false,
  shuntLeft: false,
  shuntRight: false,
  harpoon: false,
  horn: false,
};

const FULL_THROTTLE: VehicleControlInput = { ...IDLE_INPUT, throttle: 1 };
const FULL_BRAKE: VehicleControlInput = { ...IDLE_INPUT, brake: 1 };

/**
 * Pure straight endless-loop synthetic TrackQuery for isolated physics testing.
 * Road runs along -Z with optional jump ramp, pickups, hazards, and banking.
 */
function makeStraightTrack(opts: {
  length?: number;
  widthM?: number;
  shoulderWidthM?: number;
  surface?: SurfaceId;
  bankRad?: number;
  ramps?: RampDef[];
} = {}): TrackQuery {
  const length = opts.length ?? 4000;
  const widthM = opts.widthM ?? 24;
  const shoulderWidthM = opts.shoulderWidthM ?? 3.5;
  const surface = opts.surface ?? 'asphalt';
  const bankRad = opts.bankRad ?? 0;
  const ramps = opts.ramps ?? [];

  const right = { x: Math.cos(bankRad), y: -Math.sin(bankRad), z: 0 };
  const up = { x: Math.sin(bankRad), y: Math.cos(bankRad), z: 0 };
  const tangent = { x: 0, y: 0, z: -1 };

  const sampleAtS = (s: number, out?: TrackSample): TrackSample => {
    const sw = wrapModulo(s, length);
    const target: TrackSample = out ?? {
      s: 0,
      pos: { x: 0, y: 0, z: 0 },
      tangent: { x: 0, y: 0, z: -1 },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
      bankRad: 0,
      widthM,
      curvatureXZ: 0,
      radiusXZ: 1e5,
      surface,
    };
    target.s = sw;
    vec3Set(target.pos, 0, 0, -sw);
    vec3Set(target.tangent, tangent.x, tangent.y, tangent.z);
    vec3Set(target.right, right.x, right.y, right.z);
    vec3Set(target.up, up.x, up.y, up.z);
    target.bankRad = bankRad;
    target.widthM = widthM;
    target.curvatureXZ = 0;
    target.radiusXZ = 1e5;
    target.surface = surface;
    return target;
  };

  const projectPointToTrack = (
    pos: Vec3,
    _hintS?: number,
    out?: TrackProjection,
  ): TrackProjection => {
    const rawS = -pos.z;
    const s = wrapModulo(rawS, length);
    const target: TrackProjection = out ?? {
      s: 0,
      lateralOffset: 0,
      verticalOffset: 0,
      grade: 0,
      sample: sampleAtS(s),
    };
    sampleAtS(s, target.sample);
    target.s = s;
    const dx = pos.x - target.sample.pos.x;
    const dy = pos.y - target.sample.pos.y;
    target.lateralOffset = dx * right.x + dy * right.y;
    target.verticalOffset = dx * up.x + dy * up.y;
    target.grade = 0;
    return target;
  };

  const getTrackSurfaceAt = (
    pos: Vec3,
    hintS?: number,
    out?: TrackSurfaceInfo,
  ): TrackSurfaceInfo => {
    const target: TrackSurfaceInfo = out ?? {
      height: 0,
      normal: { x: 0, y: 1, z: 0 },
      surface,
      bankRad,
      lateralOffset: 0,
      roadHalfWidthM: widthM * 0.5,
      barrierHalfWidthM: widthM * 0.5 + shoulderWidthM,
      offRoadDistM: 0,
      offRoadBlend: 0,
      onRamp: null,
      rampPitchRad: 0,
      sample: sampleAtS(0),
    };
    const proj = projectPointToTrack(pos, hintS);
    target.sample = proj.sample;
    target.surface = surface;
    target.bankRad = bankRad;
    target.lateralOffset = proj.lateralOffset;
    target.roadHalfWidthM = widthM * 0.5;
    target.barrierHalfWidthM = widthM * 0.5 + shoulderWidthM;
    const offRoadDist = Math.max(0, Math.abs(proj.lateralOffset) - widthM * 0.5);
    target.offRoadDistM = offRoadDist;
    target.offRoadBlend = Math.min(1, offRoadDist / 1.2);
    // Banked height relative to centerline
    let height = proj.lateralOffset * Math.tan(-bankRad);
    let onRamp: RampDef | null = null;
    let rampPitchRad = 0;
    vec3Set(target.normal, up.x, up.y, up.z);

    for (const r of ramps) {
      const ds = proj.s - (r.s - r.lengthM * 0.5);
      if (ds >= 0 && ds <= r.lengthM && Math.abs(proj.lateralOffset - r.lateralOffset) <= r.widthM * 0.5) {
        onRamp = r;
        rampPitchRad = degToRad(r.pitchDeg);
        height += ds * Math.tan(rampPitchRad);
        vec3Set(target.normal, 0, Math.cos(rampPitchRad), Math.sin(rampPitchRad));
        break;
      }
    }

    target.height = height;
    target.onRamp = onRamp;
    target.rampPitchRad = rampPitchRad;
    return target;
  };

  return {
    routeId: 'test_straight',
    variant: 'standard',
    totalLength: length,
    shoulderWidthM,
    ramps,
    boostPads: [],
    pickups: [],
    hazards: [],
    shortcuts: [],
    crosswindMaxN: 0,
    sampleAtS,
    projectPointToTrack,
    getTrackSurfaceAt,
  };
}

/** Smooth circular banked loop TrackQuery for AI multi-lap stress test. */
function makeBankedOvalTrack(radiusM = 200, widthM = 22, bankDeg = 10): TrackQuery {
  const length = 2 * Math.PI * radiusM;
  const bankRad = degToRad(bankDeg);
  const cosB = Math.cos(bankRad);
  const sinB = Math.sin(bankRad);
  const curvature = 1 / radiusM; // right-hand circle clockwise in XZ

  const sampleAtS = (s: number, out?: TrackSample): TrackSample => {
    const sw = wrapModulo(s, length);
    const theta = sw / radiusM; // 0 at (0,0,0), heading -Z turning +X (right)
    const cx = radiusM * (1 - Math.cos(theta));
    const cz = -radiusM * Math.sin(theta);
    const tx = Math.sin(theta);
    const tz = -Math.cos(theta);
    // Unbanked right = T x (0,1,0) = (-tz, 0, tx) = (cos(theta), 0, sin(theta))
    const rx = Math.cos(theta);
    const rz = Math.sin(theta);
    // Banked right turn: U' = U cos + R sin, R' = R cos - U sin
    const target: TrackSample = out ?? {
      s: 0,
      pos: { x: 0, y: 0, z: 0 },
      tangent: { x: 0, y: 0, z: -1 },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
      bankRad,
      widthM,
      curvatureXZ: curvature,
      radiusXZ: radiusM,
      surface: 'asphalt',
    };
    target.s = sw;
    vec3Set(target.pos, cx, 0, cz);
    vec3Set(target.tangent, tx, 0, tz);
    vec3Set(target.right, rx * cosB, -sinB, rz * cosB);
    vec3Set(target.up, rx * sinB, cosB, rz * sinB);
    target.bankRad = bankRad;
    target.widthM = widthM;
    target.curvatureXZ = curvature;
    target.radiusXZ = radiusM;
    target.surface = 'asphalt';
    return target;
  };

  const projectPointToTrack = (
    pos: Vec3,
    _hintS?: number,
    out?: TrackProjection,
  ): TrackProjection => {
    // Center of circle is at (radiusM, 0, 0)
    const dx = pos.x - radiusM;
    const dz = pos.z;
    let theta = Math.atan2(-dz, -dx);
    if (theta < 0) theta += 2 * Math.PI;
    const s = theta * radiusM;
    const target: TrackProjection = out ?? {
      s: 0,
      lateralOffset: 0,
      verticalOffset: 0,
      grade: 0,
      sample: sampleAtS(s),
    };
    sampleAtS(s, target.sample);
    target.s = s;
    const px = pos.x - target.sample.pos.x;
    const py = pos.y - target.sample.pos.y;
    const pz = pos.z - target.sample.pos.z;
    target.lateralOffset = px * target.sample.right.x + py * target.sample.right.y + pz * target.sample.right.z;
    target.verticalOffset = px * target.sample.up.x + py * target.sample.up.y + pz * target.sample.up.z;
    target.grade = 0;
    return target;
  };

  const getTrackSurfaceAt = (
    pos: Vec3,
    hintS?: number,
    out?: TrackSurfaceInfo,
  ): TrackSurfaceInfo => {
    const proj = projectPointToTrack(pos, hintS);
    const target: TrackSurfaceInfo = out ?? {
      height: 0,
      normal: { x: 0, y: 1, z: 0 },
      surface: 'asphalt',
      bankRad,
      lateralOffset: 0,
      roadHalfWidthM: widthM * 0.5,
      barrierHalfWidthM: widthM * 0.5 + 3.5,
      offRoadDistM: 0,
      offRoadBlend: 0,
      onRamp: null,
      rampPitchRad: 0,
      sample: proj.sample,
    };
    target.sample = proj.sample;
    target.bankRad = bankRad;
    target.surface = 'asphalt';
    target.lateralOffset = proj.lateralOffset;
    target.roadHalfWidthM = widthM * 0.5;
    target.barrierHalfWidthM = widthM * 0.5 + 3.5;
    const offRoadDist = Math.max(0, Math.abs(proj.lateralOffset) - widthM * 0.5);
    target.offRoadDistM = offRoadDist;
    target.offRoadBlend = Math.min(1, offRoadDist / 1.2);
    // Surface height on banked curve: centerline y=0, outer edge (d<0) lifts UP
    target.height = -proj.lateralOffset * Math.sin(bankRad);
    vec3Set(target.normal, proj.sample.up.x, proj.sample.up.y, proj.sample.up.z);
    target.onRamp = null;
    target.rampPitchRad = 0;
    return target;
  };

  return {
    routeId: 'test_banked_oval',
    variant: 'standard',
    totalLength: length,
    shoulderWidthM: 3.5,
    ramps: [],
    boostPads: [],
    pickups: [],
    hazards: [],
    shortcuts: [],
    crosswindMaxN: 0,
    sampleAtS,
    projectPointToTrack,
    getTrackSurfaceAt,
  };
}

describe('VehicleSpecs — Roster & 7x5 Upgrade Scaling', () => {
  it('defines all 8 War Rigs in the golden damping ratio band [0.68, 0.74]', () => {
    expect(ALL_VEHICLE_IDS.length).toBe(8);
    for (const id of ALL_VEHICLE_IDS) {
      const s = VEHICLE_SPECS[id];
      const mw = s.massKg * 0.25;
      const wn = Math.sqrt(s.springK / mw);
      const zeta = s.damperC / (2 * Math.sqrt(s.springK * mw));
      const sagCm = ((mw * GRAVITY) / s.springK) * 100;

      expect(zeta).toBeGreaterThanOrEqual(0.675);
      expect(zeta).toBeLessThanOrEqual(0.745);
      expect(wn).toBeGreaterThanOrEqual(10.2);
      expect(wn).toBeLessThanOrEqual(11.3);
      expect(sagCm).toBeGreaterThanOrEqual(7.8);
      expect(sagCm).toBeLessThanOrEqual(9.3);

      const bars = computeGarageStats(s);
      for (const v of Object.values(bars)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });

  it('scales every single upgrade category monotonically from L0 to L5', () => {
    const categories: (keyof UpgradeLevels)[] = [
      'engine',
      'turbo',
      'tires',
      'suspension',
      'nitro',
      'armor',
      'ramWeapons',
    ];
    for (const id of ALL_VEHICLE_IDS) {
      const prev = getUpgradedVehicleSpec(id, ZERO_UPGRADES);
      for (let lvl = 1; lvl <= 5; lvl++) {
        const u: UpgradeLevels = {
          engine: lvl,
          turbo: lvl,
          tires: lvl,
          suspension: lvl,
          nitro: lvl,
          armor: lvl,
          ramWeapons: lvl,
        };
        const curr = getUpgradedVehicleSpec(id, u);
        expect(curr.powerKw).toBeGreaterThan(prev.powerKw);
        expect(curr.governorTopSpeedMs).toBeGreaterThan(prev.governorTopSpeedMs);
        expect(curr.turboBoostMult).toBeGreaterThan(prev.turboBoostMult);
        expect(curr.turboSpoolRateMult).toBeGreaterThan(prev.turboSpoolRateMult);
        expect(curr.tireMuPeak).toBeGreaterThan(prev.tireMuPeak);
        expect(curr.offroadRetentionBonus).toBeGreaterThan(prev.offroadRetentionBonus);
        expect(curr.arbRatio).toBeGreaterThan(prev.arbRatio);
        expect(curr.landingAbsorbMult).toBeGreaterThan(prev.landingAbsorbMult);
        expect(curr.nitroCapacity).toBeGreaterThan(prev.nitroCapacity);
        expect(curr.nitroChargeMult).toBeGreaterThan(prev.nitroChargeMult);
        expect(curr.nitroHeatTolMult).toBeGreaterThan(prev.nitroHeatTolMult);
        expect(curr.maxHp).toBeGreaterThan(prev.maxHp);
        expect(curr.wallDamageMult).toBeLessThan(prev.wallDamageMult);
        expect(curr.spikeMult).toBeGreaterThan(prev.spikeMult);
        expect(curr.recoilSelfDmgMult).toBeLessThan(prev.recoilSelfDmgMult);
        expect(curr.shuntCooldownSec).toBeLessThan(prev.shuntCooldownSec);
        expect(categories.length).toBe(7);
      }

      const maxed = getUpgradedVehicleSpec(id, {
        engine: 5,
        turbo: 5,
        tires: 5,
        suspension: 5,
        nitro: 5,
        armor: 5,
        ramWeapons: 5,
      });
      expect(maxed.powerKw / prev.powerKw).toBeCloseTo(1.25, 4);
      expect(maxed.nitroCapacity).toBeCloseTo(140, 4);
      expect(maxed.wallDamageMult).toBeCloseTo(0.8, 4);
      expect(maxed.shuntCooldownSec).toBeCloseTo(1.05, 4);
    }
  });
});

describe('VehiclePhysics — Suspension, Pacejka, Powertrain, Nitro & Barriers', () => {
  it('settles cleanly to static equilibrium sag & damps drop impacts without floor clipping', () => {
    const track = makeStraightTrack();
    const spec = getUpgradedVehicleSpec('interceptor_v8');
    const state = createVehicleState('player', spec, track, 50, 0, true);
    const eqSag = getStaticEquilibriumSag(spec);

    // Hold still for 1 second -> stays rock steady at static equilibrium
    for (let i = 0; i < 120; i++) {
      stepVehicle(state, spec, IDLE_INPUT, track, FIXED_DT);
    }
    expect(state.pos.y).toBeCloseTo(spec.cgHeightM, 2);
    expect(state.wheelCompression[0]).toBeCloseTo(eqSag, 2);

    // Drop test from +0.6 m above equilibrium
    state.pos.y = spec.cgHeightM + 0.6;
    state.vel.y = 0;
    let minCgY = Infinity;
    for (let i = 0; i < 240; i++) {
      stepVehicle(state, spec, IDLE_INPUT, track, FIXED_DT);
      if (state.pos.y < minCgY) minCgY = state.pos.y;
    }
    const hardFloor = spec.cgHeightM - (spec.restSuspensionM - eqSag) - 1e-4;
    expect(minCgY).toBeGreaterThanOrEqual(hardFloor);
    expect(state.pos.y).toBeCloseTo(spec.cgHeightM, 2);
    expect(Math.abs(state.vel.y)).toBeLessThan(0.15);
  });

  it('reproduces Pacejka Magic Formula worked table and peaks near 12 deg', () => {
    // MATH_BIBLE.md §4.2: Interceptor V8 B=8.5, C=1.65, D=1.22, E=0.65
    const mu0 = pacejkaMu(0, 8.5, 1.65, 1.22, 0.65);
    const mu4 = pacejkaMu(degToRad(4), 8.5, 1.65, 1.22, 0.65);
    const mu12 = pacejkaMu(degToRad(12), 8.5, 1.65, 1.22, 0.65);
    const mu20 = pacejkaMu(degToRad(20), 8.5, 1.65, 1.22, 0.65);

    expect(mu0).toBeCloseTo(0, 4);
    expect(mu4).toBeCloseTo(0.906, 2);
    expect(mu12).toBeCloseTo(1.218, 2);
    expect(mu20).toBeLessThanOrEqual(1.22);
    expect(mu12).toBeGreaterThan(mu4);
    expect(mu12).toBeGreaterThan(mu20);
  });

  it('accelerates smoothly to aero/governor equilibrium and hits realistic 0-100 km/h', () => {
    const track = makeStraightTrack({ length: 8000 });
    const spec = getUpgradedVehicleSpec('interceptor_v8');
    const state = createVehicleState('player', spec, track, 100, 0, true);
    const events: CombatEvent[] = [];

    let t100 = -1;
    let maxSpeed = 0;
    for (let step = 1; step <= 120 * 22; step++) {
      stepVehicle(state, spec, FULL_THROTTLE, track, FIXED_DT, { events });
      const spd = Math.hypot(state.vel.x, state.vel.z);
      if (t100 < 0 && spd >= 100 / 3.6) t100 = step * FIXED_DT;
      if (spd > maxSpeed) maxSpeed = spd;
      expect(spd).toBeLessThanOrEqual(MAX_VEHICLE_SPEED_MS + 1e-3);
    }

    expect(t100).toBeGreaterThan(2.0);
    expect(t100).toBeLessThan(4.5);
    // Governor is 78 m/s (280.8 km/h)
    expect(maxSpeed).toBeGreaterThan(72);
    expect(maxSpeed).toBeLessThan(81);
    expect(state.gear).toBeGreaterThanOrEqual(5);
  });

  it('brakes from 100 km/h to standstill in realistic distance with zero reverse jitter', () => {
    const track = makeStraightTrack({ length: 4000 });
    const spec = getUpgradedVehicleSpec('interceptor_v8');
    const state = createVehicleState('player', spec, track, 100, 0, true);
    state.vel.z = -100 / 3.6; // 27.78 m/s along -Z
    const startZ = state.pos.z;

    let stopDist = -1;
    for (let step = 1; step <= 120 * 5; step++) {
      stepVehicle(state, spec, FULL_BRAKE, track, FIXED_DT);
      const vFwd = -state.vel.z;
      if (stopDist < 0 && vFwd <= 0.3) {
        stopDist = startZ - state.pos.z;
      }
      // Once stopped under brake for 0.1s, shouldn't fly backward wild before reverse
      if (step === 120 * 3) {
        expect(state.gear).toBe(-1); // reverse engages cleanly when held past standstill!
      }
    }
    expect(stopDist).toBeGreaterThan(20);
    expect(stopDist).toBeLessThan(46);
  });

  it('boosts top speed on Nitro, triggers overheat past ~3.2 s, and unlocks after cooling', () => {
    const track = makeStraightTrack({ length: 8000 });
    const spec = getUpgradedVehicleSpec('interceptor_v8');
    const state = createVehicleState('player', spec, track, 100, 0, true);
    state.nitroFuel = 100;
    state.vel.z = -74;
    state.gear = 5;

    let sawOverheat = false;
    let peakSpeed = 0;
    const nitroInput: VehicleControlInput = { ...FULL_THROTTLE, nitro: true };
    for (let step = 1; step <= 120 * 4.5; step++) {
      stepVehicle(state, spec, nitroInput, track, FIXED_DT);
      const spd = Math.hypot(state.vel.x, state.vel.z);
      if (spd > peakSpeed) peakSpeed = spd;
      if (state.nitroOverheated) {
        sawOverheat = true;
        break;
      }
    }
    expect(peakSpeed).toBeGreaterThan(80); // exceeds stock 78 m/s governor!
    expect(sawOverheat).toBe(true);
    expect(state.nitroActive).toBe(false);

    // Release nitro -> cools below 0.25 and unlocks overheat
    for (let step = 1; step <= 120 * 2.0; step++) {
      stepVehicle(state, spec, FULL_THROTTLE, track, FIXED_DT);
    }
    expect(state.nitroOverheated).toBe(false);
    expect(state.nitroHeat).toBeLessThanOrEqual(NITRO_PARAMS.overheatResetHeat + 0.01);
  });

  it('reflects off guardrails without sticking or tunneling past shoulder boundary', () => {
    const track = makeStraightTrack({ widthM: 20, shoulderWidthM: 3.5 });
    const spec = getUpgradedVehicleSpec('interceptor_v8');
    const state = createVehicleState('player', spec, track, 200, 9.0, true);
    state.vel.x = 22; // slam straight into right guardrail!
    state.vel.z = -35;
    const events: CombatEvent[] = [];

    const maxCenterOffset = 10 + 3.5 - spec.widthM * 0.42;
    for (let i = 0; i < 60; i++) {
      stepVehicle(state, spec, FULL_THROTTLE, track, FIXED_DT, { events });
      expect(Math.abs(state.projection.lateralOffset)).toBeLessThanOrEqual(maxCenterOffset + 0.25);
    }
    expect(state.vel.x).toBeLessThan(0); // reflected inward!
    expect(events.some((e) => e.type === 'wall_scrape')).toBe(true);
    expect(state.hp).toBeLessThan(spec.maxHp);
  });

  it('launches airborne off jump ramp and lands cleanly without NaN or clipping', () => {
    const ramp: RampDef = {
      id: 'test_ramp',
      s: 300,
      lateralOffset: 0,
      lengthM: 20,
      widthM: 12,
      pitchDeg: 16,
      heightM: 5.7,
    };
    const track = makeStraightTrack({ length: 4000, ramps: [ramp] });
    const spec = getUpgradedVehicleSpec('dune_ripper');
    const state = createVehicleState('player', spec, track, 270, 0, true);
    state.vel.z = -50;
    state.gear = 4;
    const events: CombatEvent[] = [];

    let maxAirY = 0;
    let maxAirTime = 0;
    for (let i = 0; i < 120 * 4.5; i++) {
      stepVehicle(state, spec, FULL_THROTTLE, track, FIXED_DT, { events });
      if (state.pos.y > maxAirY) maxAirY = state.pos.y;
      if (state.airborneTime > maxAirTime) maxAirTime = state.airborneTime;
      expect(Number.isFinite(state.pos.y)).toBe(true);
    }

    expect(maxAirY).toBeGreaterThan(6);
    expect(maxAirTime).toBeGreaterThan(0.5);
    expect(events.some((e) => e.type === 'airtime_bank')).toBe(true);
  });
});

describe('CombatPhysics — Momentum Conservation, Spike Bonus, Shunt & Takedown', () => {
  it('conserves linear momentum identically on Muscle -> Interceptor collision and matches MATH_BIBLE §6.1', () => {
    const track = makeStraightTrack();
    const specMuscle = getUpgradedVehicleSpec('twin_axle_muscle'); // 1680 kg
    const specInt = getUpgradedVehicleSpec('interceptor_v8');       // 1420 kg
    const a = createVehicleState('muscle', specMuscle, track, 200, 0, true);
    const b = createVehicleState('inter', specInt, track, 204.5, 0, false); // nose-to-nose contact overlap

    // Head-on closure of 18 m/s (a moving -Z at 18, b stationary)
    a.vel.z = -18;
    b.vel.z = 0;

    const pBeforeZ = specMuscle.massKg * a.vel.z + specInt.massKg * b.vel.z;
    const events: CombatEvent[] = [];
    resolveVehicleCollisions(
      [a, b],
      (s) => (s.id === 'muscle' ? specMuscle : specInt),
      FIXED_DT,
      events,
    );
    const pAfterZ = specMuscle.massKg * a.vel.z + specInt.massKg * b.vel.z;

    expect(pAfterZ).toBeCloseTo(pBeforeZ, 3);
    // MATH_BIBLE.md §6.1 worked example: dv1 ~ -10.31 (+Z), dv2 ~ +12.19 (-Z)
    expect(a.vel.z - -18).toBeCloseTo(10.31, 1);
    expect(b.vel.z).toBeCloseTo(-12.19, 1);
    expect(events.some((e) => e.type === 'ram_hit')).toBe(true);
  });

  it('awards front spike bonus damage into side armor zone and triggers takedown + respawn shield', () => {
    const track = makeStraightTrack();
    const specMuscle = getUpgradedVehicleSpec('twin_axle_muscle');
    const specBuggy = getUpgradedVehicleSpec('dune_ripper'); // 100 HP
    const attacker = createVehicleState('atk', specMuscle, track, 200, 0, true);
    const victim = createVehicleState('vic', specBuggy, track, 203.2, 0, false);
    // Rotate victim 90 deg so attacker hits victim's SIDE armor (1.15x) with front spike (1.32x)!
    victim.quat = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
    attacker.vel.z = -28;
    attacker.nitroActive = true; // 1.30x nitro bonus!
    victim.hp = 60;

    const events: CombatEvent[] = [];
    resolveVehicleCollisions(
      [attacker, victim],
      (s) => (s.id === 'atk' ? specMuscle : specBuggy),
      FIXED_DT,
      events,
    );

    expect(victim.hp).toBe(0);
    expect(victim.wreckTimer).toBeCloseTo(COMBAT_PARAMS.wreckDelaySec, 3);
    expect(events.some((e) => e.type === 'takedown' && e.actorId === 'atk')).toBe(true);
    expect(attacker.takedowns).toBe(1);

    // Advance wreck timer to respawn -> restores 65% HP and 2.5s shield
    let stillWrecked = true;
    for (let i = 0; i < 120 * 2.0; i++) {
      stillWrecked = updateWreckAndRespawn(victim, specBuggy, track, FIXED_DT, events);
      if (!stillWrecked) break;
    }
    expect(stillWrecked).toBe(false);
    expect(victim.hp).toBe(Math.round(specBuggy.maxHp * COMBAT_PARAMS.respawnHpFrac));
    expect(victim.respawnShieldTimer).toBeCloseTo(COMBAT_PARAMS.respawnShieldSec, 2);
  });

  it('executes side-shunt impulse with cooldown and builds drafting nitro charge', () => {
    const track = makeStraightTrack();
    const spec = getUpgradedVehicleSpec('interceptor_v8');
    const chaser = createVehicleState('chaser', spec, track, 100, 0, true);
    const lead = createVehicleState('lead', spec, track, 118, 0, false);

    const events: CombatEvent[] = [];
    const ok1 = triggerSideShunt(chaser, spec, 1, events);
    const ok2 = triggerSideShunt(chaser, spec, -1, events);
    expect(ok1).toBe(true);
    expect(ok2).toBe(false); // cooling down!
    expect(chaser.vel.x).toBeGreaterThan(4.0);
    expect(chaser.shuntCooldown).toBeCloseTo(spec.shuntCooldownSec, 3);

    // Drafting test: trailing 18m behind lead at 30 m/s
    chaser.vel.x = 0;
    chaser.vel.z = -30;
    const fuelBefore = chaser.nitroFuel;
    for (let i = 0; i < 120 * 1.2; i++) {
      updateDrafting([chaser, lead], () => spec, FIXED_DT);
    }
    expect(chaser.draftAmount).toBeGreaterThan(0.8);
    expect(chaser.nitroFuel).toBeGreaterThan(fuelBefore);
  });
});

describe('AIDriver — Curvature Braking, Rubber-Banding, Stuck Recovery & Lap Stability', () => {
  it('matches MATH_BIBLE.md §8.1 cornering speed table and banking advantage', () => {
    const vFlat44 = computeCornerSpeedLimit(44, 0, 1 / 44, 1.22);
    const vBank44 = computeCornerSpeedLimit(44, degToRad(12), 1 / 44, 1.22);
    expect(vFlat44).toBeCloseTo(22.95, 1);
    expect(vBank44).toBeCloseTo(28.89, 1);
    expect(vBank44).toBeGreaterThan(vFlat44);
  });

  it('bounds fair tanh rubber-banding strictly inside difficulty clamps', () => {
    for (const diff of ['easy', 'medium', 'hard', 'fury'] as const) {
      const dp = DIFFICULTY_PARAMS[diff];
      const farAhead = computeRubberBandMult(1000, 0, diff);
      const farBehind = computeRubberBandMult(0, 1000, diff);
      expect(farAhead).toBeGreaterThanOrEqual(dp.rubberBandMin);
      expect(farAhead).toBeLessThanOrEqual(dp.rubberBandMax);
      expect(farBehind).toBeGreaterThanOrEqual(dp.rubberBandMin);
      expect(farBehind).toBeLessThanOrEqual(dp.rubberBandMax);
      expect(farBehind).toBeGreaterThanOrEqual(farAhead);
    }
  });

  it('triggers stuck recovery (reverse + steer) after 2.5 s stalled', () => {
    const track = makeStraightTrack();
    const spec = getUpgradedVehicleSpec('interceptor_v8');
    const state = createVehicleState('ai_1', spec, track, 100, 0, false);
    const ai = createAIDriverState(42, 0);

    let sawReverse = false;
    for (let i = 0; i < 120 * 3.0; i++) {
      const ctrl = computeAIControl(state, spec, track, [state], 'medium', 100, FIXED_DT, ai);
      if (ctrl.brake > 0.5 && ctrl.throttle === 0 && Math.abs(ctrl.steer) > 0.5) {
        sawReverse = true;
        break;
      }
    }
    expect(sawReverse).toBe(true);
  });

  it('drives a full banked oval lap autonomously staying on road with zero NaN/Infinity', () => {
    const track = makeBankedOvalTrack(180, 22, 10);
    const spec = getUpgradedVehicleSpec('autobahn_interceptor');
    const state = createVehicleState('ai_1', spec, track, 20, 0, false);
    const ai = createAIDriverState(1337, 0);
    const dyn = createTrackDynamicState();

    let maxAbsLat = 0;
    let avgSpeed = 0;
    const totalSteps = 120 * 42;
    for (let step = 0; step < totalSteps; step++) {
      tickTrackDynamicState(dyn, FIXED_DT);
      const ctrl = computeAIControl(state, spec, track, [state], 'hard', 20, FIXED_DT, ai);
      stepVehicle(state, spec, ctrl, track, FIXED_DT, { dynamicState: dyn });
      const spd = Math.hypot(state.vel.x, state.vel.z);
      avgSpeed += spd;
      const absD = Math.abs(state.projection.lateralOffset);
      if (absD > maxAbsLat) maxAbsLat = absD;
      expect(Number.isFinite(state.pos.x)).toBe(true);
      expect(Number.isFinite(state.pos.y)).toBe(true);
      expect(Number.isFinite(state.pos.z)).toBe(true);
      expect(Number.isFinite(state.rpm)).toBe(true);
    }

    avgSpeed /= totalSteps;
    expect(avgSpeed).toBeGreaterThan(22);
    expect(maxAbsLat).toBeLessThan(11.5); // stays cleanly on road ribbon!
    expect(state.lapProgress).toBeGreaterThan(track.totalLength * 0.8);
  });
});

describe('Soul & Junkyard Overhaul — Launch Boost, Harpoon Rip, Crash Damage & Warlords', () => {
  it('awards keyboard W (throttle=1.0) launch boost inside final 0.75 s window and analog [0.65,0.95]', () => {
    expect(evaluateLaunchBoost(1.0, 0.45)).toBe(true);
    expect(evaluateLaunchBoost(1.0, 0.75)).toBe(true);
    expect(evaluateLaunchBoost(1.0, 1.4)).toBe(false);
    expect(evaluateLaunchBoost(0.8, 2.2)).toBe(true);
    expect(evaluateLaunchBoost(0.3, 0.2)).toBe(false);

    const tracker = createLaunchTracker();
    updateLaunchTracker(tracker, 0, 1.5);
    updateLaunchTracker(tracker, 1.0, 0.55); // pressed W 0.55 s before GO!
    updateLaunchTracker(tracker, 1.0, 0.05); // still holding W at GO!
    expect(evaluateLaunchBoostFromTracker(tracker, 1.0)).toBe(true);
  });

  it('auto-locks, latches, builds lateral yank tension, and RIPs rival & Convoy armor parts', () => {
    const track = makeStraightTrack();
    const specPlayer = getUpgradedVehicleSpec('interceptor_v8');
    const specBoss = getUpgradedVehicleSpec('wasteland_behemoth');
    const player = createVehicleState('player', specPlayer, track, 100, 0, true);
    const boss = createVehicleState('convoy_boss', specBoss, track, 118, 0, false, true);
    player.vel.z = -35;
    boss.vel.z = -35;

    const convoy = createConvoyState('convoy_boss', []);
    const harpoon = createHarpoonState('player');
    const events: CombatEvent[] = [];

    // Trigger latch on forward target within 30 m
    updateHarpoonSystem(
      harpoon,
      player,
      specPlayer,
      { ...FULL_THROTTLE, harpoon: true },
      [player, boss],
      (s) => (s.id === 'player' ? specPlayer : specBoss),
      FIXED_DT,
      events,
      convoy,
    );
    expect(harpoon.active).toBe(true);
    expect(harpoon.targetId).toBe('convoy_boss');
    expect(harpoon.targetPartId).not.toBeNull();
    expect(events.some((e) => e.type === 'harpoon_fire')).toBe(true);

    // Hold brake + steer left hard to yank tension -> RIP!
    let ripped = false;
    for (let i = 0; i < 120 * 2.5; i++) {
      updateHarpoonSystem(
        harpoon,
        player,
        specPlayer,
        { ...IDLE_INPUT, brake: 1, steer: -1 },
        [player, boss],
        (s) => (s.id === 'player' ? specPlayer : specBoss),
        FIXED_DT,
        events,
        convoy,
      );
      if (events.some((e) => e.type === 'harpoon_rip')) {
        ripped = true;
        break;
      }
    }
    expect(ripped).toBe(true);
    expect(harpoon.active).toBe(false);
    expect(harpoon.cooldownSec).toBeGreaterThan(4.5);
    expect(convoy.integrityFrac).toBe(0.75);
    expect(events.some((e) => e.type === 'convoy_part_rip')).toBe(true);
    expect(events.some((e) => e.type === 'debris_spawn' && e.debris?.kind === 'convoy_plate')).toBe(true);
  });

  it('emits road debris and wheel pull on heavy crash, and misfires engine cough below 55% ARMOR', () => {
    const track = makeStraightTrack({ length: 4000 });
    const specA = getUpgradedVehicleSpec('twin_axle_muscle');
    const specB = getUpgradedVehicleSpec('interceptor_v8');
    const a = createVehicleState('player', specA, track, 100, 0, true);
    const b = createVehicleState('ai_1', specB, track, 104.2, 0.4, false);
    a.vel.z = -24;
    b.vel.z = -6;

    const events: CombatEvent[] = [];
    resolveVehicleCollisions([a, b], (s) => (s.id === 'player' ? specA : specB), FIXED_DT, events);
    expect(events.some((e) => e.type === 'debris_spawn')).toBe(true);
    expect(Math.abs(getWheelPullBias(a)) + Math.abs(getWheelPullBias(b))).toBeGreaterThan(0);

    // Drop player ARMOR below 55% and drive -> triggers engine_cough misfire event!
    b.hp = Math.round(specB.maxHp * 0.3);
    b.vel.z = -25;
    let sawCough = false;
    let sawFlag = false;
    for (let i = 0; i < 120 * 4.5; i++) {
      stepVehicle(b, specB, FULL_THROTTLE, track, FIXED_DT, { events });
      if (isVehicleEngineCoughing(b)) sawFlag = true;
      if (events.some((e) => e.type === 'engine_cough' && e.actorId === 'ai_1')) {
        sawCough = true;
        break;
      }
    }
    expect(sawCough).toBe(true);
    expect(sawFlag).toBe(true);
  });

  it('triggers Warlord dirty_trick events when player closes into ambush range', () => {
    const track = makeStraightTrack({ length: 4000 });
    const specBoss = getUpgradedVehicleSpec('twin_axle_muscle');
    const specPlayer = getUpgradedVehicleSpec('interceptor_v8');
    const boss = createVehicleState('boss', specBoss, track, 200, 0, false, true);
    const player = createVehicleState('player', specPlayer, track, 180, 0, true); // 20m behind Boone!
    const ai = createAIDriverState(7, 0, true);
    ai.trickCooldownSec = 0;

    const events: CombatEvent[] = [];
    computeAIControl(boss, specBoss, track, [boss, player], 'medium', player.lapProgress, FIXED_DT, ai, {
      eventFormat: 'showdown',
      warlordTrickType: 'salt_blind',
      events,
    });
    expect(events.some((e) => e.type === 'dirty_trick' && e.trickType === 'salt_blind')).toBe(true);
    expect(ai.trickCooldownSec).toBeGreaterThan(9);
  });
});
