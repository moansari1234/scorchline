/**
 * SCORCHLINE — Pure Deterministic 4-Wheel Vehicle Dynamics Engine
 * Implements docs/MATH_BIBLE.md (§2.4, §3, §4, §5, §7, §9):
 *  - 4-wheel raycast spring-damper suspension w/ asymmetric bump/rebound,
 *    progressive bump stops, anti-roll bars, and weight transfer
 *  - Ackermann steering, speed-sensitive falloff, counter-steer drift assist
 *  - Simplified Pacejka Magic Formula w/ combined slip circle clamp
 *  - 6-speed gearbox w/ auto-shift hysteresis, RPM torque curve, turbo spool,
 *    RWD/AWD/FWD split, aero drag & downforce
 *  - Nitro fuel/thrust/heat/overheat/cooling cycle
 *  - Off-road drag/grip decay, guardrail reflection impulse (never sticks/tunnels),
 *    jump ramp launch kinematics, airborne stabilization, 110 m/s hard cap
 *  - Lap/sector/wrong-way progression, drift score/tier, airtime, pickups & hazards
 *
 * Pure TypeScript — zero Three.js dependency, zero hot-loop GC allocations.
 */

import {
  AIR_DENSITY,
  COMBAT_PARAMS,
  GRAVITY,
  MAX_VEHICLE_SPEED_MS,
  NITRO_PARAMS,
  SCORING_PARAMS,
  SURFACE_PARAMS,
} from '../core/constants';
import {
  clamp,
  clamp01,
  degToRad,
  isFiniteNumber,
  isFiniteVec3,
  lerp,
  quatCopy,
  quatCreate,
  quatFromForwardUp,
  quatGetForward,
  quatGetRight,
  quatGetUp,
  quatNormalize,
  quatRotateVec3,
  smoothstep,
  vec3AddScaled,
  vec3Copy,
  vec3Create,
  vec3Cross,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Set,
} from '../core/math';
import type {
  CombatEvent,
  SteeringAssistLevel,
  TrackProjection,
  TrackQuery,
  TrackSample,
  TrackSurfaceInfo,
  UpgradedVehicleSpec,
  Vec3,
  VehicleControlInput,
  VehicleRuntimeState,
} from '../core/types';
import { getUpgradedVehicleSpec } from '../vehicles/vehicleSpecs';
import {
  clearWheelPull,
  dampWheelPull,
  getWheelPullBias,
  recordWheelPull,
  triggerSideShunt,
} from './CombatPhysics';

const TAU = Math.PI * 2;
const WHEEL_FL = 0;
const WHEEL_FR = 1;
const WHEEL_RL = 2;
const WHEEL_RR = 3;

const STEER_MAX_RAD = degToRad(33); // 0.576 rad
const STEER_FALLOFF_SPEED = 28; // m/s
const IDLE_RPM = 900;
const DRIVETRAIN_EFF = 0.85;
const HANDBRAKE_TORQUE_NM = 2600;
const MAX_BRAKE_DECEL_G = 1.35; // per axle scaled through Pacejka slip circle

// ---------------------------------------------------------------------------
// Pre-allocated scratch structs (zero GC in 120 Hz hot loop)
// ---------------------------------------------------------------------------
const _fwd: Vec3 = vec3Create(0, 0, -1);
const _right: Vec3 = vec3Create(1, 0, 0);
const _up: Vec3 = vec3Create(0, 1, 0);
const _worldUp: Vec3 = vec3Create(0, 1, 0);
const _wHp: Vec3 = vec3Create();
const _wLocal: Vec3 = vec3Create();
const _wWorldOff: Vec3 = vec3Create();
const _wVel: Vec3 = vec3Create();
const _wFwd: Vec3 = vec3Create();
const _wRight: Vec3 = vec3Create();
const _avgNormal: Vec3 = vec3Create(0, 1, 0);
const _angVelWorld: Vec3 = vec3Create();
const _tmpVec: Vec3 = vec3Create();
const _tmpVec2: Vec3 = vec3Create();
const _forceSum: Vec3 = vec3Create();
const _torqueSum: Vec3 = vec3Create();
const _projScratch: TrackProjection = {
  s: 0,
  lateralOffset: 0,
  verticalOffset: 0,
  grade: 0,
  sample: {
    s: 0,
    pos: vec3Create(),
    tangent: vec3Create(0, 0, -1),
    right: vec3Create(1, 0, 0),
    up: vec3Create(0, 1, 0),
    bankRad: 0,
    widthM: 20,
    curvatureXZ: 0,
    radiusXZ: 1e5,
    surface: 'asphalt',
  },
};
const _sampleScratch: TrackSample = {
  s: 0,
  pos: vec3Create(),
  tangent: vec3Create(0, 0, -1),
  right: vec3Create(1, 0, 0),
  up: vec3Create(0, 1, 0),
  bankRad: 0,
  widthM: 20,
  curvatureXZ: 0,
  radiusXZ: 1e5,
  surface: 'asphalt',
};
const _surfScratch: TrackSurfaceInfo[] = [
  makeEmptySurf(),
  makeEmptySurf(),
  makeEmptySurf(),
  makeEmptySurf(),
];

function makeEmptySurf(): TrackSurfaceInfo {
  return {
    height: 0,
    normal: vec3Create(0, 1, 0),
    surface: 'asphalt',
    bankRad: 0,
    lateralOffset: 0,
    roadHalfWidthM: 10,
    barrierHalfWidthM: 13.5,
    offRoadDistM: 0,
    offRoadBlend: 0,
    onRamp: null,
    rampPitchRad: 0,
    sample: {
      s: 0,
      pos: vec3Create(),
      tangent: vec3Create(0, 0, -1),
      right: vec3Create(1, 0, 0),
      up: vec3Create(0, 1, 0),
      bankRad: 0,
      widthM: 20,
      curvatureXZ: 0,
      radiusXZ: 1e5,
      surface: 'asphalt',
    },
  };
}

// ---------------------------------------------------------------------------
// Per-vehicle private state (WeakMap keeps VehicleRuntimeState clean)
// ---------------------------------------------------------------------------
interface VehicleInternal {
  prevCompression: [number, number, number, number];
  wasGrounded: [boolean, boolean, boolean, boolean];
  compVelFiltered: [number, number, number, number];
  shiftCooldown: number;
  clutchCutTimer: number;
  oilTimer: number;
  surgeTimer: number;
  surgeMult: number;
  freeNitroTimer: number;
  driftSpeedSum: number;
  driftSpeedCount: number;
  driftBrokenByWall: boolean;
  wasOnRamp: boolean;
  lastRampPitchRad: number;
  lastRampSpeedMs: number;
  lastS: number;
  sectorMask: number; // bits 0,1,2 for sectors 0,1,2
  currentSector: number;
  sectorDamage: number;
  wrongWayTimer: number;
  wallCooldown: number;
  hazardCooldowns: Map<string, number>;
  lastAirborneSpeedY: number;
  reverseHoldTimer: number;
  coughTimer: number;
  coughActiveTimer: number;
  coughSeq: number;
}

const _internals = new WeakMap<VehicleRuntimeState, VehicleInternal>();

function getInternal(state: VehicleRuntimeState): VehicleInternal {
  let inner = _internals.get(state);
  if (!inner) {
    inner = {
      prevCompression: [
        state.wheelCompression[0],
        state.wheelCompression[1],
        state.wheelCompression[2],
        state.wheelCompression[3],
      ],
      wasGrounded: [
        state.wheelGrounded[0],
        state.wheelGrounded[1],
        state.wheelGrounded[2],
        state.wheelGrounded[3],
      ],
      compVelFiltered: [0, 0, 0, 0],
      shiftCooldown: 0,
      clutchCutTimer: 0,
      oilTimer: 0,
      surgeTimer: 0,
      surgeMult: 0,
      freeNitroTimer: 0,
      driftSpeedSum: 0,
      driftSpeedCount: 0,
      driftBrokenByWall: false,
      wasOnRamp: false,
      lastRampPitchRad: 0,
      lastRampSpeedMs: 0,
      lastS: state.projection.s,
      sectorMask: 1,
      currentSector: 0,
      sectorDamage: 0,
      wrongWayTimer: 0,
      wallCooldown: 0,
      hazardCooldowns: new Map<string, number>(),
      lastAirborneSpeedY: 0,
      reverseHoldTimer: 0,
      coughTimer: 2.2,
      coughActiveTimer: 0,
      coughSeq: 0,
    };
    _internals.set(state, inner);
  }
  return inner;
}

export interface TrackDynamicState {
  pickupCooldowns: Map<string, number>;
  mineCooldowns: Map<string, number>;
  elapsedTimeSec: number;
  tierPickupScrap: number;
}

export function createTrackDynamicState(tierPickupScrap = 35): TrackDynamicState {
  return {
    pickupCooldowns: new Map<string, number>(),
    mineCooldowns: new Map<string, number>(),
    elapsedTimeSec: 0,
    tierPickupScrap,
  };
}

export function tickTrackDynamicState(dyn: TrackDynamicState, dt: number): void {
  dyn.elapsedTimeSec += dt;
  if (dyn.pickupCooldowns.size > 0) {
    for (const [k, t] of dyn.pickupCooldowns.entries()) {
      if (t - dt <= 0) dyn.pickupCooldowns.delete(k);
      else dyn.pickupCooldowns.set(k, t - dt);
    }
  }
  if (dyn.mineCooldowns.size > 0) {
    for (const [k, t] of dyn.mineCooldowns.entries()) {
      if (t - dt <= 0) dyn.mineCooldowns.delete(k);
      else dyn.mineCooldowns.set(k, t - dt);
    }
  }
}

export interface StepVehicleOptions {
  steeringAssist?: SteeringAssistLevel;
  dynamicState?: TrackDynamicState;
  events?: CombatEvent[];
  damageEnabled?: boolean;
  totalLaps?: number;
  /** AI pace/power multiplier (strictly bounded rubber-banding). Default 1.0. */
  paceMultiplier?: number;
  /** Disable forward throttle during countdown while still allowing engine revs. */
  frozen?: boolean;
}

// ---------------------------------------------------------------------------
// Exported Pure Physics Helpers (used directly by unit tests!)
// ---------------------------------------------------------------------------

/** Simplified Pacejka Magic Formula (docs/MATH_BIBLE.md §4.2). */
export function pacejkaMu(
  slip: number,
  B: number,
  C: number,
  D: number,
  E: number,
): number {
  const bx = B * slip;
  return D * Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/** Supercharged V8 torque curve normalized in [0.45, 1.00] (MATH_BIBLE.md §4.3). */
export function engineTorqueCurve(u: number): number {
  const uu = clamp01(u);
  return clamp(0.62 + 0.58 * uu - 0.34 * uu * uu - 0.08 * uu * uu * uu, 0.45, 1.0);
}

/** Steering assist gain mapping. */
function assistGain(level: SteeringAssistLevel): number {
  if (level === 'high') return 0.65;
  if (level === 'low') return 0.35;
  return 0.0;
}

/** Static per-wheel equilibrium compression x_eq = (m/4 * g) / k. */
export function getStaticEquilibriumSag(spec: UpgradedVehicleSpec): number {
  return (spec.massKg * 0.25 * GRAVITY) / spec.springK;
}

function makeBlankProjection(): TrackProjection {
  return {
    s: 0,
    lateralOffset: 0,
    verticalOffset: 0,
    grade: 0,
    sample: {
      s: 0,
      pos: vec3Create(),
      tangent: vec3Create(0, 0, -1),
      right: vec3Create(1, 0, 0),
      up: vec3Create(0, 1, 0),
      bankRad: 0,
      widthM: 20,
      curvatureXZ: 0,
      radiusXZ: 1e5,
      surface: 'asphalt',
    },
  };
}

/** Circular shortest signed distance along loop spline (b - a in (-L/2, L/2]). */
function loopDeltaS(a: number, b: number, totalLength: number): number {
  let d = b - a;
  const half = totalLength * 0.5;
  while (d > half) d -= totalLength;
  while (d < -half) d += totalLength;
  return d;
}

function awardStyle(state: VehicleRuntimeState, basePts: number): number {
  state.comboTimer = SCORING_PARAMS.comboWindowSec;
  state.comboMult = Math.min(
    SCORING_PARAMS.comboMax,
    state.comboMult + SCORING_PARAMS.comboStep,
  );
  const pts = Math.round(basePts * state.comboMult);
  state.styleScore += pts;
  return pts;
}

// ---------------------------------------------------------------------------
// Lifecycle: Create & Reset
// ---------------------------------------------------------------------------

export function createVehicleState(
  id: string,
  spec: UpgradedVehicleSpec,
  track: TrackQuery,
  startS: number,
  lateralOffset = 0,
  isPlayer = false,
  isBoss = false,
): VehicleRuntimeState {
  const sample = track.sampleAtS(startS, _sampleScratch);
  const eqSag = getStaticEquilibriumSag(spec);
  const startPos: Vec3 = {
    x: sample.pos.x + sample.right.x * lateralOffset,
    y: sample.pos.y + sample.right.y * lateralOffset + spec.cgHeightM,
    z: sample.pos.z + sample.right.z * lateralOffset,
  };
  const quat = quatCreate();
  quatFromForwardUp(quat, sample.tangent, sample.up);
  const proj = makeBlankProjection();
  track.projectPointToTrack(startPos, startS, proj);

  const behindStart = startS > track.totalLength * 0.75;
  const state: VehicleRuntimeState = {
    id,
    specId: spec.id,
    isPlayer,
    isBoss,
    pos: startPos,
    vel: vec3Create(0, 0, 0),
    quat,
    angVel: vec3Create(0, 0, 0),
    prevPos: { ...startPos },
    prevQuat: [quat[0], quat[1], quat[2], quat[3]],
    steerAngle: 0,
    rpm: IDLE_RPM,
    gear: 1,
    turboSpool: 0,
    nitroFuel: spec.nitroCapacity * 0.5, // start race half-charged for instant fun!
    nitroMax: spec.nitroCapacity,
    nitroHeat: 0,
    nitroOverheated: false,
    nitroActive: false,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    respawnShieldTimer: 0,
    wreckTimer: 0,
    shuntCooldown: 0,
    wheelCompression: [eqSag, eqSag, eqSag, eqSag],
    wheelSpinRad: [0, 0, 0, 0],
    wheelGrounded: [true, true, true, true],
    wheelSlip: [0, 0, 0, 0],
    surfaceUnderWheel: [sample.surface, sample.surface, sample.surface, sample.surface],
    airborneTime: 0,
    driftTime: 0,
    driftTier: 0,
    draftAmount: 0,
    projection: proj,
    lap: 1,
    lapProgress: behindStart ? proj.s - track.totalLength : proj.s,
    raceFinished: false,
    finishTimeSec: null,
    takedowns: 0,
    styleScore: 0,
    comboMult: 1.0,
    comboTimer: 0,
    scrapPicked: 0,
    wrongWay: false,
  };

  // Seed private internal cache
  getInternal(state);
  return state;
}

export function resetVehicleToTrack(
  state: VehicleRuntimeState,
  spec: UpgradedVehicleSpec,
  track: TrackQuery,
  targetS?: number,
  lateralOffset = 0,
  speedMs: number = COMBAT_PARAMS.respawnSpeedMs,
): void {
  const s = targetS ?? state.projection.s;
  const sample = track.sampleAtS(s, _sampleScratch);
  const eqSag = getStaticEquilibriumSag(spec);

  vec3Set(
    state.pos,
    sample.pos.x + sample.right.x * lateralOffset,
    sample.pos.y + sample.right.y * lateralOffset + spec.cgHeightM,
    sample.pos.z + sample.right.z * lateralOffset,
  );
  vec3Copy(state.prevPos, state.pos);
  vec3Set(
    state.vel,
    sample.tangent.x * speedMs,
    sample.tangent.y * speedMs,
    sample.tangent.z * speedMs,
  );
  vec3Set(state.angVel, 0, 0, 0);
  quatFromForwardUp(state.quat, sample.tangent, sample.up);
  quatCopy(state.prevQuat, state.quat);

  state.steerAngle = 0;
  state.rpm = IDLE_RPM + (speedMs > 2 ? 1200 : 0);
  state.gear = 1;
  state.nitroActive = false;
  state.nitroOverheated = false;
  state.nitroHeat = 0;
  state.wheelCompression[0] = eqSag;
  state.wheelCompression[1] = eqSag;
  state.wheelCompression[2] = eqSag;
  state.wheelCompression[3] = eqSag;
  state.wheelGrounded[0] = true;
  state.wheelGrounded[1] = true;
  state.wheelGrounded[2] = true;
  state.wheelGrounded[3] = true;
  state.wheelSlip[0] = 0;
  state.wheelSlip[1] = 0;
  state.wheelSlip[2] = 0;
  state.wheelSlip[3] = 0;
  state.airborneTime = 0;
  state.driftTime = 0;
  state.driftTier = 0;
  state.draftAmount = 0;
  state.wrongWay = false;
  state.respawnShieldTimer = COMBAT_PARAMS.respawnShieldSec;
  track.projectPointToTrack(state.pos, s, state.projection);

  const inner = getInternal(state);
  inner.prevCompression[0] = eqSag;
  inner.prevCompression[1] = eqSag;
  inner.prevCompression[2] = eqSag;
  inner.prevCompression[3] = eqSag;
  inner.wasGrounded[0] = true;
  inner.wasGrounded[1] = true;
  inner.wasGrounded[2] = true;
  inner.wasGrounded[3] = true;
  inner.compVelFiltered[0] = 0;
  inner.compVelFiltered[1] = 0;
  inner.compVelFiltered[2] = 0;
  inner.compVelFiltered[3] = 0;
  inner.oilTimer = 0;
  inner.surgeTimer = 0;
  inner.freeNitroTimer = 0;
  inner.wasOnRamp = false;
  inner.wrongWayTimer = 0;
  inner.driftSpeedSum = 0;
  inner.driftSpeedCount = 0;
  inner.driftBrokenByWall = false;
  inner.lastS = state.projection.s;
  inner.coughTimer = 2.2;
  inner.coughActiveTimer = 0;
  clearWheelPull(state);
}

export interface LaunchBoostTracker {
  throttleWasHigh: boolean;
  pressedAtTimeToGoSec: number | null;
}

export function createLaunchTracker(): LaunchBoostTracker {
  return { throttleWasHigh: false, pressedAtTimeToGoSec: null };
}

/**
 * Track when the player engages throttle (>= 0.65) during countdown.
 * Call every frame while in COUNTDOWN before GO!
 */
export function updateLaunchTracker(
  tracker: LaunchBoostTracker,
  throttle: number,
  timeToGoSec: number,
): void {
  const high = throttle >= 0.65;
  if (high && !tracker.throttleWasHigh) {
    tracker.pressedAtTimeToGoSec = Math.max(0, timeToGoSec);
  } else if (!high) {
    tracker.pressedAtTimeToGoSec = null;
  }
  tracker.throttleWasHigh = high;
}

/**
 * Evaluate whether launch boost triggers on GO!
 * Fixes keyboard W (throttle = 1.0): succeeds if pressed within the final 0.75 s
 * before GO! OR if holding analog mid-band [0.65, 0.95] at GO!
 */
export function evaluateLaunchBoost(
  throttle: number,
  pressedAtTimeToGoSec: number | null,
  windowSec = 0.75,
): boolean {
  if (!Number.isFinite(throttle) || throttle < 0.65) return false;
  if (throttle <= 0.95) return true;
  return (
    pressedAtTimeToGoSec !== null &&
    pressedAtTimeToGoSec >= 0 &&
    pressedAtTimeToGoSec <= windowSec
  );
}

export function evaluateLaunchBoostFromTracker(
  tracker: LaunchBoostTracker,
  throttle: number,
  windowSec = 0.75,
): boolean {
  return evaluateLaunchBoost(throttle, tracker.pressedAtTimeToGoSec, windowSec);
}

/** Returns true while vehicle engine is actively misfiring/coughing from low ARMOR. */
export function isVehicleEngineCoughing(state: VehicleRuntimeState): boolean {
  return getInternal(state).coughActiveTimer > 0;
}

/** Apply countdown Launch Boost surge when player hits throttle window on GO! */
export function applyLaunchBoost(
  state: VehicleRuntimeState,
  spec: UpgradedVehicleSpec,
  events?: CombatEvent[],
): void {
  const inner = getInternal(state);
  inner.surgeTimer = 1.0;
  inner.surgeMult = 0.35;
  state.nitroFuel = Math.min(state.nitroMax, state.nitroFuel + 15 * spec.nitroChargeMult);
  if (events) {
    events.push({
      type: 'launch_boost',
      actorId: state.id,
      pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
      intensity: 1.0,
      label: 'LAUNCH BOOST',
    });
  }
}

// ---------------------------------------------------------------------------
// Main Fixed-Timestep Vehicle Step (120 Hz)
// ---------------------------------------------------------------------------

export function stepVehicle(
  state: VehicleRuntimeState,
  spec: UpgradedVehicleSpec,
  input: VehicleControlInput,
  track: TrackQuery,
  dt: number,
  options: StepVehicleOptions = {},
): void {
  if (dt <= 0 || state.wreckTimer > 0) return;

  const inner = getInternal(state);
  const events = options.events;
  const damageEnabled = options.damageEnabled ?? true;
  const paceMult = clamp(options.paceMultiplier ?? 1.0, 0.5, 1.3);
  const assist = assistGain(options.steeringAssist ?? 'low');

  // Snapshot previous transform for render interpolation
  vec3Copy(state.prevPos, state.pos);
  quatCopy(state.prevQuat, state.quat);

  // Tick cooldowns & timers
  if (state.shuntCooldown > 0) state.shuntCooldown = Math.max(0, state.shuntCooldown - dt);
  if (state.respawnShieldTimer > 0) state.respawnShieldTimer = Math.max(0, state.respawnShieldTimer - dt);
  if (inner.shiftCooldown > 0) inner.shiftCooldown = Math.max(0, inner.shiftCooldown - dt);
  if (inner.clutchCutTimer > 0) inner.clutchCutTimer = Math.max(0, inner.clutchCutTimer - dt);
  if (inner.oilTimer > 0) inner.oilTimer = Math.max(0, inner.oilTimer - dt);
  if (inner.surgeTimer > 0) inner.surgeTimer = Math.max(0, inner.surgeTimer - dt);
  if (inner.freeNitroTimer > 0) inner.freeNitroTimer = Math.max(0, inner.freeNitroTimer - dt);
  if (inner.wallCooldown > 0) inner.wallCooldown = Math.max(0, inner.wallCooldown - dt);
  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - dt);
    if (state.comboTimer <= 0) state.comboMult = 1.0;
  }
  if (inner.hazardCooldowns.size > 0) {
    for (const [k, t] of inner.hazardCooldowns.entries()) {
      if (t - dt <= 0) inner.hazardCooldowns.delete(k);
      else inner.hazardCooldowns.set(k, t - dt);
    }
  }

  // Handle frozen countdown (allow revving RPM + wheel spin plume visual)
  if (options.frozen) {
    const revTarget = IDLE_RPM + clamp01(input.throttle) * (spec.redlineRpm - IDLE_RPM) * 0.92;
    state.rpm = lerp(state.rpm, revTarget, clamp01(dt * 8));
    state.turboSpool = clamp01(state.turboSpool + (input.throttle > 0.25 ? 2.4 : -3.2) * dt);
    return;
  }

  const m = spec.massKg;
  const invM = 1 / m;
  const halfLwb = spec.wheelbaseM * 0.5;
  const halfTw = spec.trackWidthM * 0.5;
  const rw = spec.wheelRadiusM;
  const lRest = spec.restSuspensionM;
  const eqSag = getStaticEquilibriumSag(spec);
  const yHpLocal = rw - spec.cgHeightM + (lRest - eqSag);

  // Local chassis axes in world space
  quatGetForward(_fwd, state.quat);
  quatGetRight(_right, state.quat);
  quatGetUp(_up, state.quat);

  const vLong = vec3Dot(state.vel, _fwd);
  const vLat = vec3Dot(state.vel, _right);
  const speed = vec3Length(state.vel);
  const speedHoriz = Math.hypot(state.vel.x, state.vel.z);

  // Handle side-shunt triggers
  if (input.shuntLeft && !input.shuntRight) {
    triggerSideShunt(state, spec, -1, events);
  } else if (input.shuntRight && !input.shuntLeft) {
    triggerSideShunt(state, spec, 1, events);
  }

  // -------------------------------------------------------------------------
  // 1. Steering: Speed-sensitive falloff + counter-steer assist + damaged pull + Ackermann
  // -------------------------------------------------------------------------
  const hpRatio = state.hp / Math.max(state.maxHp, 1);
  const wheelPull =
    hpRatio < 0.65
      ? getWheelPullBias(state) * clamp(speedHoriz / 25, 0, 1) * 0.16
      : 0;
  const steerCmd = clamp(input.steer + wheelPull, -1, 1);
  const maxSteerRad =
    STEER_MAX_RAD / (1 + Math.pow(speedHoriz / STEER_FALLOFF_SPEED, 1.35));
  const chassisSlip = Math.atan2(vLat, Math.max(Math.abs(vLong), 4.0));
  // Positive steerAngle = turning LEFT (+yaw around +Y)
  const targetSteerAngle = clamp(
    -steerCmd * maxSteerRad - assist * clamp(chassisSlip, -0.55, 0.55),
    -maxSteerRad,
    maxSteerRad,
  );
  state.steerAngle = lerp(state.steerAngle, targetSteerAngle, clamp01(dt * 12));

  let deltaFL = state.steerAngle;
  let deltaFR = state.steerAngle;
  if (Math.abs(state.steerAngle) > 1e-4) {
    const rAck = spec.wheelbaseM / Math.tan(Math.abs(state.steerAngle));
    const innerAng = Math.atan2(spec.wheelbaseM, Math.max(0.35, rAck - halfTw));
    const outerAng = Math.atan2(spec.wheelbaseM, rAck + halfTw);
    if (state.steerAngle > 0) {
      // Left turn -> FL is inner
      deltaFL = innerAng;
      deltaFR = outerAng;
    } else {
      // Right turn -> FR is inner
      deltaFL = -outerAng;
      deltaFR = -innerAng;
    }
  }

  // -------------------------------------------------------------------------
  // 2. 4-Wheel Raycast Suspension + Anti-Roll Bars + Ramp Detection
  // -------------------------------------------------------------------------
  vec3Set(_forceSum, 0, -m * GRAVITY, 0);
  vec3Set(_torqueSum, 0, 0, 0);
  vec3Set(_avgNormal, 0, 0, 0);

  const suspForces: [number, number, number, number] = [0, 0, 0, 0];
  let groundedCount = 0;
  let maxRequiredCgY = -Infinity;
  let onAnyRamp = false;
  let rampPitchRad = 0;

  const hintS = state.projection.s;
  const maxSuspForce = 4.2 * (m * 0.25) * GRAVITY;
  const cBump = 0.9 * spec.damperC;
  const cRebound = 1.25 * spec.damperC;

  // Compute chassis world angular velocity for contact velocity queries
  quatRotateVec3(_angVelWorld, state.quat, state.angVel);

  for (let i = 0; i < 4; i++) {
    const isRight = i === WHEEL_FR || i === WHEEL_RR;
    const isFront = i === WHEEL_FL || i === WHEEL_FR;
    const wxLocal = isRight ? halfTw : -halfTw;
    const wzLocal = isFront ? -halfLwb : halfLwb;

    vec3Set(_wLocal, wxLocal, yHpLocal, wzLocal);
    quatRotateVec3(_wWorldOff, state.quat, _wLocal);
    vec3Set(
      _wHp,
      state.pos.x + _wWorldOff.x,
      state.pos.y + _wWorldOff.y,
      state.pos.z + _wWorldOff.z,
    );

    const surf = track.getTrackSurfaceAt(_wHp, hintS, _surfScratch[i]);
    if (surf.onRamp) {
      onAnyRamp = true;
      rampPitchRad = Math.max(rampPitchRad, surf.rampPitchRad);
    }

    // Track floor clamp height (exact bump-stop bottoming prevents clipping)
    const minCgAtWheel = surf.height + (spec.cgHeightM - (lRest - eqSag));
    if (minCgAtWheel > maxRequiredCgY) maxRequiredCgY = minCgAtWheel;

    // Perpendicular ray distance from hardpoint down to ground plane
    const rayDist = (_wHp.y - surf.height) * Math.max(0.55, surf.normal.y);
    const maxReach = lRest + rw;
    const hit = rayDist <= maxReach;

    state.surfaceUnderWheel[i] = inner.oilTimer > 0 ? 'oil_slick' : surf.surface;

    if (hit) {
      const comp = clamp(maxReach - rayDist, 0, lRest);
      let vRel = 0;
      if (inner.wasGrounded[i]) {
        const rawVRel = (comp - inner.prevCompression[i]) / dt;
        vRel = lerp(inner.compVelFiltered[i], rawVRel, 0.6);
      } else {
        // Seed impact velocity from wheel world velocity on touchdown (prevents 1-frame spike)
        vec3Cross(_tmpVec, _angVelWorld, _wWorldOff);
        vec3Set(_wVel, state.vel.x + _tmpVec.x, state.vel.y + _tmpVec.y, state.vel.z + _tmpVec.z);
        vRel = -vec3Dot(_wVel, surf.normal);
      }
      inner.compVelFiltered[i] = vRel;
      inner.prevCompression[i] = comp;
      inner.wasGrounded[i] = true;
      state.wheelCompression[i] = comp;
      state.wheelGrounded[i] = true;

      const dampC = vRel >= 0 ? cBump : cRebound;
      let fSusp = spec.springK * comp + dampC * vRel;
      if (comp > 0.85 * lRest) {
        fSusp += 4.5 * spec.springK * (comp - 0.85 * lRest) * (comp / lRest);
      }
      suspForces[i] = clamp(fSusp, 0, maxSuspForce);

      groundedCount++;
      vec3AddScaled(_avgNormal, _avgNormal, surf.normal, 1);
    } else {
      inner.prevCompression[i] = 0;
      inner.compVelFiltered[i] = 0;
      inner.wasGrounded[i] = false;
      state.wheelCompression[i] = 0;
      state.wheelGrounded[i] = false;
      suspForces[i] = 0;
    }
  }

  // Anti-roll bars per axle (MATH_BIBLE.md §3.2 — only when both axle wheels grounded)
  const kArb = spec.arbRatio * spec.springK;
  if (state.wheelGrounded[WHEEL_FL] && state.wheelGrounded[WHEEL_FR]) {
    const fArb = kArb * (state.wheelCompression[WHEEL_FL] - state.wheelCompression[WHEEL_FR]);
    suspForces[WHEEL_FL] = clamp(suspForces[WHEEL_FL] + fArb, 0, maxSuspForce);
    suspForces[WHEEL_FR] = clamp(suspForces[WHEEL_FR] - fArb, 0, maxSuspForce);
  }
  if (state.wheelGrounded[WHEEL_RL] && state.wheelGrounded[WHEEL_RR]) {
    const fArb = kArb * (state.wheelCompression[WHEEL_RL] - state.wheelCompression[WHEEL_RR]);
    suspForces[WHEEL_RL] = clamp(suspForces[WHEEL_RL] + fArb, 0, maxSuspForce);
    suspForces[WHEEL_RR] = clamp(suspForces[WHEEL_RR] - fArb, 0, maxSuspForce);
  }

  if (groundedCount > 0) {
    vec3Normalize(_avgNormal, _avgNormal, 1);
  } else {
    vec3Copy(_avgNormal, _worldUp);
  }

  // Apply upward suspension forces along averaged road normal + controlled pitch/roll torques
  for (let i = 0; i < 4; i++) {
    const f = suspForces[i];
    if (f <= 0) continue;
    const n = _surfScratch[i].normal;
    vec3AddScaled(_forceSum, _forceSum, n, f);

    const isRight = i === WHEEL_FR || i === WHEEL_RR;
    const isFront = i === WHEEL_FL || i === WHEEL_FR;
    const rx = isRight ? halfTw : -halfTw;
    const rz = isFront ? -halfLwb : halfLwb;
    // r x (0, f, 0) = (-rz*f, 0, rx*f) in local pitch/roll axes
    _torqueSum.x += -rz * f * 0.48;
    _torqueSum.z += rx * f * 0.48;
  }

  // -------------------------------------------------------------------------
  // 3. Aero Drag, Downforce & Slipstream Drag Reduction
  // -------------------------------------------------------------------------
  const draftDragFactor = 1 - 0.32 * clamp01(state.draftAmount);
  const fDragCoeff = 0.5 * AIR_DENSITY * spec.dragCd * spec.frontalAreaM2 * draftDragFactor;
  const fDragMag = fDragCoeff * speed * speed;
  if (speed > 1e-4) {
    const invS = -fDragMag / speed;
    _forceSum.x += state.vel.x * invS;
    _forceSum.y += state.vel.y * invS;
    _forceSum.z += state.vel.z * invS;
  }
  const fDown = 0.5 * AIR_DENSITY * spec.downforceCl * spec.frontalAreaM2 * vLong * vLong;

  // Weight transfer estimates for wheel normal load Fz
  const axEst = clamp(
    ((input.throttle - input.brake) * spec.powerKw * 1000) /
      Math.max(m * Math.max(speed, 12), 1),
    -18,
    18,
  );
  const ayEst = clamp(vLong * state.angVel.y, -20, 20);
  const dfzLong = (m * axEst * spec.cgHeightM) / spec.wheelbaseM;
  const dfzLat = (m * ayEst * spec.cgHeightM) / spec.trackWidthM;

  // -------------------------------------------------------------------------
  // 4. Nitro / Boost & Thermal Curve (MATH_BIBLE.md §5)
  // -------------------------------------------------------------------------
  const wantsNitro = input.nitro || inner.freeNitroTimer > 0;
  const canStartNitro =
    !state.nitroOverheated &&
    (inner.freeNitroTimer > 0 ||
      state.nitroFuel >= NITRO_PARAMS.minActivateFuel ||
      (state.nitroActive && state.nitroFuel > 0));

  state.nitroActive = wantsNitro && canStartNitro;

  if (state.nitroActive) {
    if (inner.freeNitroTimer <= 0) {
      state.nitroFuel = Math.max(0, state.nitroFuel - NITRO_PARAMS.drainPerSec * dt);
      state.nitroHeat = clamp01(
        state.nitroHeat + (NITRO_PARAMS.heatRisePerSec / spec.nitroHeatTolMult) * dt,
      );
      if (state.nitroHeat >= 1.0) {
        state.nitroOverheated = true;
        state.nitroActive = false;
      }
    }
    const fNitro = NITRO_PARAMS.thrustAccelG * m * GRAVITY;
    vec3AddScaled(_forceSum, _forceSum, _fwd, fNitro);
  } else {
    const coolRate = state.nitroOverheated
      ? NITRO_PARAMS.heatCoolOverheatPerSec
      : NITRO_PARAMS.heatCoolIdlePerSec;
    state.nitroHeat = clamp01(state.nitroHeat - coolRate * dt);
    if (state.nitroOverheated && state.nitroHeat <= NITRO_PARAMS.overheatResetHeat) {
      state.nitroOverheated = false;
    }
  }

  // Drift micro-surge / launch boost thrust
  if (inner.surgeTimer > 0) {
    vec3AddScaled(_forceSum, _forceSum, _fwd, inner.surgeMult * m * GRAVITY);
  }

  // -------------------------------------------------------------------------
  // 5. Powertrain: Turbo Spool, 6-Speed Gearbox, RPM Torque & Governor
  // -------------------------------------------------------------------------
  const throttleCmd = clamp01(input.throttle);
  const brakeCmd = clamp01(input.brake);

  // Reverse gear state transition (brake held near standstill)
  if (state.gear === -1) {
    if (throttleCmd > 0.1 && vLong > -0.8) {
      state.gear = 1;
      inner.reverseHoldTimer = 0;
    }
  } else if (brakeCmd > 0.25 && throttleCmd < 0.1 && vLong < 0.8) {
    inner.reverseHoldTimer += dt;
    if (inner.reverseHoldTimer > 0.18) {
      state.gear = -1;
    }
  } else {
    inner.reverseHoldTimer = 0;
  }

  // Turbo / Supercharger spool
  const activeDriveThrottle = state.gear === -1 ? brakeCmd : throttleCmd;
  if (activeDriveThrottle > 0.25) {
    state.turboSpool = clamp01(
      state.turboSpool +
        (2.8 * spec.turboSpoolRateMult * activeDriveThrottle - 0.4 * state.turboSpool) * dt,
    );
  } else {
    state.turboSpool = clamp01(state.turboSpool - 3.6 * state.turboSpool * dt);
  }

  // Gear ratio & RPM calculation
  const gearRatio =
    state.gear === -1
      ? -3.4
      : spec.gearRatios[clamp(state.gear - 1, 0, spec.gearRatios.length - 1)];
  const totalRatio = Math.abs(gearRatio * spec.finalDrive);
  const wheelRpm = (Math.abs(vLong) / rw) * (60 / TAU);
  const clutchMinRpm =
    IDLE_RPM + activeDriveThrottle * 0.36 * (spec.redlineRpm - IDLE_RPM);
  const targetRpm = clamp(
    Math.max(wheelRpm * totalRatio, clutchMinRpm),
    IDLE_RPM,
    spec.redlineRpm * 1.03,
  );
  state.rpm = lerp(state.rpm, targetRpm, clamp01(dt * 18));

  // Auto-shift hysteresis (MATH_BIBLE.md §4.3)
  if (state.gear > 0 && inner.shiftCooldown <= 0 && groundedCount > 0) {
    if (state.rpm >= 0.92 * spec.redlineRpm && state.gear < spec.gearRatios.length && vLong > 6) {
      state.gear += 1;
      inner.shiftCooldown = 0.22;
      inner.clutchCutTimer = 0.11;
      if (events) {
        events.push({
          type: 'gear_shift',
          actorId: state.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          intensity: 0.7,
        });
      }
    } else if (state.rpm <= 0.56 * spec.redlineRpm && state.gear > 1 && activeDriveThrottle > 0.05) {
      state.gear -= 1;
      inner.shiftCooldown = 0.22;
      inner.clutchCutTimer = 0.08;
    }
  }

  // Engine cough misfires when ARMOR < 55% (brief 0.15s torque sputter every 2-4s)
  if (inner.coughActiveTimer > 0) {
    inner.coughActiveTimer = Math.max(0, inner.coughActiveTimer - dt);
  }
  if (hpRatio < 0.55 && groundedCount > 0 && throttleCmd > 0.15 && speedHoriz > 6) {
    inner.coughTimer -= dt;
    if (inner.coughTimer <= 0) {
      inner.coughActiveTimer = 0.15;
      inner.coughSeq += 1;
      const severity = clamp01((0.55 - hpRatio) / 0.45);
      // Deterministic interval in [1.9, 3.9] s shrinking as damage worsens
      const jitter = 0.5 + 0.5 * Math.sin(inner.coughSeq * 2.17 + state.projection.s * 0.05);
      inner.coughTimer = lerp(3.9, 1.9, severity * 0.65 + jitter * 0.35);
      events?.push({
        type: 'engine_cough',
        actorId: state.id,
        pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
        intensity: clamp(0.45 + 0.55 * severity, 0.4, 1.0),
      });
    }
  }
  const coughMult = inner.coughActiveTimer > 0 ? 0.35 : 1.0;

  // Torque curve & peak torque (calibrated so rated powerKw delivers at upper mid-range
  // matching MATH_BIBLE.md §4.4 0-100 km/h & drag/governor acceleration curves)
  const rpmPeakPower = 0.72 * spec.redlineRpm;
  const peakTorqueNm = (spec.powerKw * 1000 * 60) / (TAU * rpmPeakPower);
  const uRpm = (state.rpm - IDLE_RPM) / Math.max(spec.redlineRpm - IDLE_RPM, 1);
  const clutchMult = inner.clutchCutTimer > 0 ? 0.25 : 1.0;

  // Governor ceiling (boosted smoothly under Nitro)
  const nitroGovMult = state.nitroActive
    ? lerp(NITRO_PARAMS.topSpeedMultBase, NITRO_PARAMS.topSpeedMultMax, state.turboSpool)
    : 1.0;
  const effectiveGov =
    state.gear === -1 ? 12.5 : spec.governorTopSpeedMs * nitroGovMult * paceMult;
  const govFade =
    1 - smoothstep(effectiveGov * 0.95, effectiveGov * 1.02, Math.abs(vLong));

  let engineForce = 0;
  if (state.gear === -1) {
    const revT = peakTorqueNm * engineTorqueCurve(uRpm) * 0.65 * brakeCmd * govFade * coughMult;
    engineForce = -(revT * totalRatio * DRIVETRAIN_EFF) / rw;
  } else if (throttleCmd > 0.02) {
    const tEng =
      peakTorqueNm *
      engineTorqueCurve(uRpm) *
      (1 + spec.turboBoostMult * state.turboSpool) *
      throttleCmd *
      clutchMult *
      coughMult *
      govFade *
      paceMult;
    engineForce = (tEng * totalRatio * DRIVETRAIN_EFF) / rw;
  } else if (vLong > 1.0) {
    // Engine braking on coast
    engineForce = -(0.18 * peakTorqueNm * Math.abs(gearRatio)) / rw;
  }

  // -------------------------------------------------------------------------
  // 6. Per-Wheel Pacejka Magic Formula + Combined Slip Circle Clamp
  // -------------------------------------------------------------------------
  const frontSplit = spec.frontTorqueSplit;
  const rearSplit = 1 - frontSplit;
  const isBraking = state.gear > 0 && brakeCmd > 0.02 && vLong > 0.3;

  for (let i = 0; i < 4; i++) {
    if (!state.wheelGrounded[i]) {
      state.wheelSlip[i] = 0;
      state.wheelSpinRad[i] += (vLong / rw) * dt;
      continue;
    }

    const isFront = i === WHEEL_FL || i === WHEEL_FR;
    const isRight = i === WHEEL_FR || i === WHEEL_RR;
    const steer = isFront ? (isRight ? deltaFR : deltaFL) : 0;
    const surf = _surfScratch[i];
    const surfId = inner.oilTimer > 0 ? 'oil_slick' : surf.surface;
    const surfP = SURFACE_PARAMS[surfId];

    // Effective grip with off-road blend & Buggy/Tires upgrade retention
    const baseMu =
      surf.offRoadBlend > 0
        ? lerp(1.0, surfP.mu, surf.offRoadBlend)
        : surfP.mu;
    const offroadMitigation =
      baseMu < 1.0 ? spec.offroadBonus + spec.offroadRetentionBonus : 0;
    const effSurfMu =
      surfId === 'oil_slick'
        ? surfP.mu
        : clamp(baseMu + (1.0 - baseMu) * clamp(offroadMitigation, 0, 0.75), 0.35, 1.05);
    const muPeak = spec.tireMuPeak * effSurfMu;

    // Normal load Fz including aero downforce & weight transfer
    const aeroShare = isFront ? 0.21 * fDown : 0.29 * fDown;
    const wtLong = isFront ? -0.5 * dfzLong : 0.5 * dfzLong;
    const wtLat = isRight
      ? 0.5 * dfzLat * (isFront ? 0.55 : 0.45)
      : -0.5 * dfzLat * (isFront ? 0.55 : 0.45);
    const fz = Math.max(0, suspForces[i] + aeroShare + wtLong + wtLat);

    // Wheel local forward/right axes (rotated by steer angle around chassis up)
    const cosD = Math.cos(steer);
    const sinD = Math.sin(steer);
    vec3Set(
      _wFwd,
      _fwd.x * cosD - _right.x * sinD,
      _fwd.y * cosD - _right.y * sinD,
      _fwd.z * cosD - _right.z * sinD,
    );
    vec3Set(
      _wRight,
      _right.x * cosD + _fwd.x * sinD,
      _right.y * cosD + _fwd.y * sinD,
      _right.z * cosD + _fwd.z * sinD,
    );
    // Project wheel axes into ground plane tangent to road normal
    const fDotN = vec3Dot(_wFwd, surf.normal);
    vec3AddScaled(_wFwd, _wFwd, surf.normal, -fDotN);
    vec3Normalize(_wFwd, _wFwd, 0);
    const rDotN = vec3Dot(_wRight, surf.normal);
    vec3AddScaled(_wRight, _wRight, surf.normal, -rDotN);
    vec3Normalize(_wRight, _wRight, 0);

    // Contact patch velocity v_wheel = v_cm + omega_world x r_wheel
    const wxLocal = isRight ? halfTw : -halfTw;
    const wzLocal = isFront ? -halfLwb : halfLwb;
    vec3Set(_wLocal, wxLocal, -spec.cgHeightM, wzLocal);
    quatRotateVec3(_wWorldOff, state.quat, _wLocal);
    vec3Cross(_tmpVec, _angVelWorld, _wWorldOff);
    vec3Set(_wVel, state.vel.x + _tmpVec.x, state.vel.y + _tmpVec.y, state.vel.z + _tmpVec.z);

    const vx = vec3Dot(_wVel, _wFwd);
    const vy = vec3Dot(_wVel, _wRight);

    // Drive / brake / handbrake target longitudinal force
    const driveShare = isFront ? frontSplit * 0.5 : rearSplit * 0.5;
    let fxCmd = engineForce * driveShare;
    if (isBraking) {
      const brakeShare = isFront ? 0.6 : 0.4;
      const brakeMax = MAX_BRAKE_DECEL_G * m * GRAVITY * brakeShare * 0.5;
      fxCmd -= brakeCmd * brakeMax * Math.sign(vx || 1);
    }
    if (input.handbrake && !isFront) {
      const hbForce = (HANDBRAKE_TORQUE_NM / rw) * Math.sign(vx || 1);
      fxCmd -= Math.abs(vx) > 0.2 ? hbForce : 0;
    }

    // Rolling resistance + sand/dirt drag
    const rollRes = (surfP.rollingRes + surfP.sandDrag * 0.28) * fz;
    if (Math.abs(vx) > 0.15) {
      fxCmd -= Math.sign(vx) * rollRes;
    }

    // Lateral slip angle & Pacejka curve (handbrake drops rear lateral D to 0.48)
    const alpha = -Math.atan2(vy, Math.max(Math.abs(vx), 0.8));
    const latD = input.handbrake && !isFront ? muPeak * 0.48 : muPeak;
    const muY = pacejkaMu(alpha, 8.5, 1.65, latD, 0.65);
    let fy = muY * fz;
    let fx = fxCmd;

    // Combined slip circle clamp (MATH_BIBLE.md §4.2)
    const fMax = muPeak * fz;
    const fRaw = Math.hypot(fx, fy);
    if (fRaw > fMax && fRaw > 1e-6) {
      const scale = fMax / fRaw;
      fx *= scale;
      fy *= scale;
    }

    // Extra soft damping when almost stopped with brake/handbrake (no jitter!)
    if (Math.abs(vx) < 0.4 && activeDriveThrottle < 0.05 && (isBraking || input.handbrake)) {
      fx = -vx * m * 2.0;
      fy = -vy * m * 2.0;
    }

    // Accumulate world force & yaw torque
    vec3AddScaled(_forceSum, _forceSum, _wFwd, fx);
    vec3AddScaled(_forceSum, _forceSum, _wRight, fy);

    // Local yaw torque: tau_y = rz * f_local_x - rx * f_local_z
    const fLocalX = fx * (-sinD) + fy * cosD;
    const fLocalZ = -(fx * cosD + fy * sinD);
    _torqueSum.y += wzLocal * fLocalX - wxLocal * fLocalZ;

    // Wheel visual spin & normalized slip metric for VFX
    const kappa = clamp((fxCmd / Math.max(fMax, 1)) * 0.35, -1, 1);
    const spinOmega =
      input.handbrake && !isFront
        ? 0
        : (vx / rw) * (1 + (Math.abs(fxCmd) > fMax * 0.9 ? 0.35 * Math.sign(fxCmd || 1) : 0));
    state.wheelSpinRad[i] += spinOmega * dt;
    state.wheelSlip[i] = clamp(
      Math.hypot(Math.abs(alpha) / 0.24, input.handbrake && !isFront ? 0.95 : Math.abs(kappa)),
      0,
      1,
    );
  }

  // Crosswind gust lateral force (Bonneville / Texas / Thar storms)
  if (track.crosswindMaxN > 0) {
    track.projectPointToTrack(state.pos, hintS, _projScratch);
    const tGust = 0.5 + 0.5 * Math.sin(track.totalLength * 0.01 + _projScratch.s * 0.012);
    const fWind = track.crosswindMaxN * (0.25 + 0.75 * tGust) * (options.dynamicState ? Math.sin(options.dynamicState.elapsedTimeSec * 0.7) : 0.6);
    _forceSum.x += _projScratch.sample.right.x * fWind;
    _forceSum.z += _projScratch.sample.right.z * fWind;
  }

  // -------------------------------------------------------------------------
  // 7. Integrate Linear Velocity, Position & Attitude Orientation
  // -------------------------------------------------------------------------
  const ix = (m / 12) * (spec.heightM * spec.heightM + spec.lengthM * spec.lengthM) * 1.45;
  const iy = (m / 12) * (spec.lengthM * spec.lengthM + spec.widthM * spec.widthM);
  const iz = (m / 12) * (spec.widthM * spec.widthM + spec.heightM * spec.heightM) * 1.45;

  state.vel.x += _forceSum.x * invM * dt;
  state.vel.y += _forceSum.y * invM * dt;
  state.vel.z += _forceSum.z * invM * dt;

  // Hard stop at near-standstill when coasting/braking to prevent creep
  if (
    groundedCount > 0 &&
    activeDriveThrottle < 0.05 &&
    (brakeCmd > 0.1 || input.handbrake) &&
    speedHoriz < 0.35
  ) {
    state.vel.x *= Math.exp(-16 * dt);
    state.vel.z *= Math.exp(-16 * dt);
  }

  // Clamp velocity magnitude to hard cap (110 m/s = 396 km/h)
  const newSpeed = vec3Length(state.vel);
  if (newSpeed > MAX_VEHICLE_SPEED_MS) {
    const s = MAX_VEHICLE_SPEED_MS / newSpeed;
    state.vel.x *= s;
    state.vel.y *= s;
    state.vel.z *= s;
  }

  // Angular velocity integration + stability damping
  if (groundedCount > 0) {
    // Gentle road-normal alignment torque keeps car planted on banks & hills
    vec3Cross(_tmpVec, _up, _avgNormal);
    // Transform world alignment vector into local pitch/roll frame
    const alignPitch = vec3Dot(_tmpVec, _right);
    const alignRoll = -vec3Dot(_tmpVec, _fwd);
    _torqueSum.x += alignPitch * ix * 18;
    _torqueSum.z += alignRoll * iz * 18;

    state.angVel.x += (_torqueSum.x / ix) * dt;
    state.angVel.y += (_torqueSum.y / iy) * dt;
    state.angVel.z += (_torqueSum.z / iz) * dt;

    state.angVel.x *= Math.exp(-6.5 * dt);
    state.angVel.y *= Math.exp(-3.2 * dt);
    state.angVel.z *= Math.exp(-6.8 * dt);
  } else {
    // Airborne pitch/roll stabilization toward velocity vector (MATH_BIBLE.md §7)
    const velHoriz = Math.hypot(state.vel.x, state.vel.z);
    const velPitch = velHoriz > 3 ? Math.atan2(state.vel.y, velHoriz) : 0;
    const curPitch = Math.asin(clamp(_fwd.y, -0.95, 0.95));
    const curRoll = Math.asin(clamp(_right.y, -0.95, 0.95));

    const kAtt = 3.2;
    const cAtt = 4.6;
    state.angVel.x += (-kAtt * (curPitch - velPitch) - cAtt * state.angVel.x) * dt;
    state.angVel.z += (-kAtt * curRoll - cAtt * state.angVel.z) * dt;
    state.angVel.y *= Math.exp(-1.2 * dt);
  }

  state.angVel.x = clamp(state.angVel.x, -3.5, 3.5);
  state.angVel.y = clamp(state.angVel.y, -COMBAT_PARAMS.maxYawRateRad, COMBAT_PARAMS.maxYawRateRad);
  state.angVel.z = clamp(state.angVel.z, -3.5, 3.5);

  // Advance position
  state.pos.x += state.vel.x * dt;
  state.pos.y += state.vel.y * dt;
  state.pos.z += state.vel.z * dt;

  // Floor clamp prevents clipping under high-drop impacts (MATH_BIBLE.md §7)
  if (maxRequiredCgY > -Infinity && state.pos.y < maxRequiredCgY) {
    state.pos.y = maxRequiredCgY;
    if (state.vel.y < 0) state.vel.y = 0;
  }

  // Advance quaternion via dq = 0.5 * (w_world, 0) * q
  quatRotateVec3(_angVelWorld, state.quat, state.angVel);
  const wx = _angVelWorld.x;
  const wy = _angVelWorld.y;
  const wz = _angVelWorld.z;
  const qx = state.quat[0];
  const qy = state.quat[1];
  const qz = state.quat[2];
  const qw = state.quat[3];
  const halfDt = 0.5 * dt;
  state.quat[0] = qx + (wy * qz - wz * qy + wx * qw) * halfDt;
  state.quat[1] = qy + (wz * qx - wx * qz + wy * qw) * halfDt;
  state.quat[2] = qz + (wx * qy - wy * qx + wz * qw) * halfDt;
  state.quat[3] = qw + (-wx * qx - wy * qy - wz * qz) * halfDt;
  quatNormalize(state.quat, state.quat);

  // -------------------------------------------------------------------------
  // 8. Jump Ramp Lip Launch, Airtime Tracking & Landing Impact
  // -------------------------------------------------------------------------
  if (onAnyRamp) {
    inner.wasOnRamp = true;
    inner.lastRampPitchRad = Math.max(inner.lastRampPitchRad, rampPitchRad);
    inner.lastRampSpeedMs = Math.max(inner.lastRampSpeedMs, Math.max(0, vLong));
  } else if (inner.wasOnRamp) {
    // Exited ramp lip -> enforce ballistic vertical velocity component!
    const launchVy = inner.lastRampSpeedMs * Math.tan(inner.lastRampPitchRad) * 0.92;
    if (launchVy > state.vel.y) {
      state.vel.y = Math.min(launchVy, 32);
    }
    inner.wasOnRamp = false;
    inner.lastRampPitchRad = 0;
    inner.lastRampSpeedMs = 0;
  }

  if (groundedCount === 0) {
    state.airborneTime += dt;
    inner.lastAirborneSpeedY = state.vel.y;
    state.nitroFuel = Math.min(
      state.nitroMax,
      state.nitroFuel + NITRO_PARAMS.chargeAirPerSec * spec.nitroChargeMult * dt,
    );
  } else if (state.airborneTime > 0) {
    const impactVy = Math.abs(inner.lastAirborneSpeedY);
    if (state.airborneTime >= 0.35 && events) {
      const longMult =
        state.airborneTime > SCORING_PARAMS.airtimeLongThresholdSec
          ? SCORING_PARAMS.airtimeLongMult
          : 1.0;
      const pts = awardStyle(
        state,
        Math.round(SCORING_PARAMS.airtimeRate * state.airborneTime * longMult),
      );
      events.push({
        type: 'airtime_bank',
        actorId: state.id,
        pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
        intensity: clamp(state.airborneTime / 2.0, 0.3, 1.0),
        scoreAwarded: pts,
        label: `AIRTIME ${state.airborneTime.toFixed(1)}S`,
      });
    }
    if (impactVy > 5.0 && events) {
      events.push({
        type: 'landing_heavy',
        actorId: state.id,
        pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
        intensity: clamp((impactVy - 5.0) / 14.0, 0.1, 1.0),
      });
    }
    if (damageEnabled && impactVy > 16.0 && state.respawnShieldTimer <= 0) {
      const dmg = (1.4 * (impactVy - 16.0)) / spec.landingAbsorbMult;
      state.hp = Math.max(0, state.hp - dmg);
      if (state.hp <= 0) {
        state.wreckTimer = COMBAT_PARAMS.wreckDelaySec;
        events?.push({
          type: 'wreck',
          actorId: state.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          intensity: 1.0,
          damage: dmg,
        });
      }
    }
    state.airborneTime = 0;
    inner.lastAirborneSpeedY = 0;
  }

  // -------------------------------------------------------------------------
  // 9. Track Projection, Guardrail Reflection Impulse & Progress
  // -------------------------------------------------------------------------
  track.projectPointToTrack(state.pos, hintS, state.projection);
  const proj = state.projection;
  const maxCenterOffset = Math.max(
    proj.sample.widthM * 0.5,
    proj.sample.widthM * 0.5 + track.shoulderWidthM - spec.widthM * 0.42,
  );
  const absD = Math.abs(proj.lateralOffset);

  if (absD > maxCenterOffset) {
    // Damp extreme wall-bounce skyward pop on banked outer walls (guardrails deflect inward, not skyward)
    if (!onAnyRamp && state.vel.y > 3.5) {
      state.vel.y *= 0.6;
    }
    const signD = proj.lateralOffset >= 0 ? 1 : -1;
    // Inward guardrail normal
    vec3Set(
      _tmpVec,
      -signD * proj.sample.right.x,
      -signD * proj.sample.right.y,
      -signD * proj.sample.right.z,
    );
    const pen = absD - maxCenterOffset;
    vec3AddScaled(state.pos, state.pos, _tmpVec, pen);

    const vN = vec3Dot(state.vel, _tmpVec);
    if (vN < 0) {
      vec3AddScaled(
        state.vel,
        state.vel,
        _tmpVec,
        -(1 + COMBAT_PARAMS.railRestitution) * vN,
      );
      // Tangential scrape friction
      const postVN = vec3Dot(state.vel, _tmpVec);
      vec3Set(
        _tmpVec2,
        state.vel.x - _tmpVec.x * postVN,
        state.vel.y - _tmpVec.y * postVN,
        state.vel.z - _tmpVec.z * postVN,
      );
      const scrapeKeep = Math.max(0, 1 - COMBAT_PARAMS.railScrapeMu * dt);
      state.vel.x = _tmpVec2.x * scrapeKeep + _tmpVec.x * postVN;
      state.vel.y = _tmpVec2.y * scrapeKeep + _tmpVec.y * postVN;
      state.vel.z = _tmpVec2.z * scrapeKeep + _tmpVec.z * postVN;

      // Mild yaw deflection away from wall
      state.angVel.y = clamp(
        state.angVel.y + signD * Math.min(Math.abs(vN) * 0.08, 0.9),
        -COMBAT_PARAMS.maxYawRateRad,
        COMBAT_PARAMS.maxYawRateRad,
      );

      const impactSpd = Math.abs(vN);
      if (impactSpd > COMBAT_PARAMS.railDamageSpeedMs && damageEnabled && state.respawnShieldTimer <= 0) {
        const wallDmg =
          COMBAT_PARAMS.railDamageCoeff *
          Math.pow(impactSpd - COMBAT_PARAMS.railDamageSpeedMs, COMBAT_PARAMS.railDamageExp) *
          spec.wallDamageMult;
        state.hp = Math.max(0, state.hp - wallDmg);
        inner.sectorDamage += wallDmg;
        if (wallDmg > 4) {
          inner.driftBrokenByWall = true;
          recordWheelPull(state, signD > 0 ? 1 : -1, clamp01(wallDmg / 28));
        }
        if (state.hp <= 0) {
          state.wreckTimer = COMBAT_PARAMS.wreckDelaySec;
          events?.push({
            type: 'wreck',
            actorId: state.id,
            pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
            intensity: 1.0,
            damage: wallDmg,
          });
        }
      }
      if (impactSpd > COMBAT_PARAMS.railSparkSpeedMs && inner.wallCooldown <= 0 && events) {
        inner.wallCooldown = 0.08;
        events.push({
          type: 'wall_scrape',
          actorId: state.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          normal: { x: _tmpVec.x, y: _tmpVec.y, z: _tmpVec.z },
          intensity: clamp(impactSpd / 16, 0.2, 1.0),
        });
      }
    }
    track.projectPointToTrack(state.pos, proj.s, proj);
  }

  // -------------------------------------------------------------------------
  // 10. Drift Charge, Tier (1/2/3) & Release Boost Surge
  // -------------------------------------------------------------------------
  const absBeta = Math.abs(chassisSlip);
  const isDrifting =
    groundedCount >= 2 && absBeta >= degToRad(12) && speedHoriz >= 16 && !inner.driftBrokenByWall;
  if (isDrifting) {
    state.driftTime += dt;
    inner.driftSpeedSum += speedHoriz;
    inner.driftSpeedCount += 1;
    state.nitroFuel = Math.min(
      state.nitroMax,
      state.nitroFuel + NITRO_PARAMS.chargeDriftPerSec * spec.nitroChargeMult * dt,
    );
    state.driftTier =
      state.driftTime >= 3.0 ? 3 : state.driftTime >= 1.8 ? 2 : state.driftTime >= 0.8 ? 1 : 0;
  } else {
    if (state.driftTime >= 0.45 && !inner.driftBrokenByWall && inner.driftSpeedCount > 0) {
      const avgSpd = inner.driftSpeedSum / inner.driftSpeedCount;
      const tier = state.driftTier;
      const tierMult = SCORING_PARAMS.driftTierMults[tier];
      const basePts = Math.round(
        SCORING_PARAMS.driftBaseRate * state.driftTime * (avgSpd / 30) * tierMult,
      );
      const pts = awardStyle(state, basePts);
      if (tier >= 1) {
        inner.surgeMult = tier === 3 ? 0.3 : tier === 2 ? 0.2 : 0.12;
        inner.surgeTimer = tier === 3 ? 1.1 : tier === 2 ? 0.85 : 0.6;
      }
      events?.push({
        type: 'drift_bank',
        actorId: state.id,
        pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
        intensity: tier === 3 ? 1.0 : tier === 2 ? 0.7 : 0.45,
        scoreAwarded: pts,
        label: tier > 0 ? `DRIFT T${tier}` : 'DRIFT',
      });
    }
    state.driftTime = 0;
    state.driftTier = 0;
    inner.driftSpeedSum = 0;
    inner.driftSpeedCount = 0;
    if (groundedCount >= 2 && absBeta < degToRad(8)) inner.driftBrokenByWall = false;
  }

  // -------------------------------------------------------------------------
  // 11. Boost Pads, Pickups & Track Hazards
  // -------------------------------------------------------------------------
  const L = track.totalLength;
  const dyn = options.dynamicState;

  for (let p = 0; p < track.boostPads.length; p++) {
    const pad = track.boostPads[p];
    const ds = Math.abs(loopDeltaS(proj.s, pad.s, L));
    const dd = Math.abs(proj.lateralOffset - pad.lateralOffset);
    if (ds <= pad.lengthM * 0.5 + 1.0 && dd <= pad.widthM * 0.5 + 0.8) {
      const cdKey = `pad:${pad.id}`;
      if (!inner.hazardCooldowns.has(cdKey)) {
        inner.hazardCooldowns.set(cdKey, 1.5);
        state.nitroFuel = Math.min(
          state.nitroMax,
          state.nitroFuel + NITRO_PARAMS.chargeNitroPad * spec.nitroChargeMult,
        );
        inner.freeNitroTimer = Math.max(inner.freeNitroTimer, NITRO_PARAMS.nitroPadFreeSurgeSec);
        events?.push({
          type: 'boost_pad',
          actorId: state.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          intensity: 1.0,
          label: 'BOOST PAD',
        });
      }
    }
  }

  for (let p = 0; p < track.pickups.length; p++) {
    const pk = track.pickups[p];
    if (dyn && dyn.pickupCooldowns.has(pk.id)) continue;
    const ds = Math.abs(loopDeltaS(proj.s, pk.s, L));
    const dd = Math.abs(proj.lateralOffset - pk.lateralOffset);
    const reach = pk.radiusM + spec.widthM * 0.5;
    if (ds <= reach && dd <= reach) {
      if (dyn) dyn.pickupCooldowns.set(pk.id, pk.cooldownSec ?? 12);
      if (pk.type === 'scrap') {
        const scrapAmt = pk.value ?? dyn?.tierPickupScrap ?? 35;
        state.scrapPicked += scrapAmt;
        state.nitroFuel = Math.min(
          state.nitroMax,
          state.nitroFuel + NITRO_PARAMS.chargeScrap * spec.nitroChargeMult,
        );
        events?.push({
          type: 'pickup_scrap',
          actorId: state.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          intensity: 0.7,
          scrapAwarded: scrapAmt,
          label: `+${scrapAmt} SCRAP`,
        });
      } else if (pk.type === 'repair') {
        state.hp = Math.min(state.maxHp, state.hp + state.maxHp * 0.35);
        state.nitroHeat = Math.max(0, state.nitroHeat - 0.4);
        state.nitroOverheated = false;
        dampWheelPull(state, 0.4);
        events?.push({
          type: 'pickup_repair',
          actorId: state.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          intensity: 0.8,
          label: '+35% ARMOR',
        });
      } else if (pk.type === 'nitro') {
        state.nitroFuel = Math.min(
          state.nitroMax,
          state.nitroFuel + NITRO_PARAMS.chargeNitroPad * spec.nitroChargeMult,
        );
        events?.push({
          type: 'pickup_nitro',
          actorId: state.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          intensity: 0.8,
          label: '+NITRO',
        });
      }
    }
  }

  for (let h = 0; h < track.hazards.length; h++) {
    const hz = track.hazards[h];
    if (hz.type === 'crosswind') continue;
    const ds = Math.abs(loopDeltaS(proj.s, hz.s, L));
    const dd = Math.abs(proj.lateralOffset - hz.lateralOffset);
    const halfLen = (hz.lengthM || 4) * 0.5 + 1.0;
    const halfW = (hz.widthM || 4) * 0.5 + spec.widthM * 0.4;

    if (hz.type === 'oil_slick') {
      if (ds <= halfLen && dd <= halfW && groundedCount > 0) {
        inner.oilTimer = 1.2;
      }
      continue;
    }

    if (hz.type === 'mine_zone') {
      if (dyn && dyn.mineCooldowns.has(hz.id)) continue;
      const rad = hz.radiusM ?? halfW;
      if (ds <= rad && dd <= rad && !inner.hazardCooldowns.has(hz.id)) {
        if (dyn) dyn.mineCooldowns.set(hz.id, 10);
        inner.hazardCooldowns.set(hz.id, 2.0);
        if (state.respawnShieldTimer <= 0) {
          state.vel.y = Math.max(state.vel.y, 6.0);
          const dmg = hz.damage ?? state.maxHp * 0.22;
          if (damageEnabled) {
            state.hp = Math.max(0, state.hp - dmg);
            if (state.hp <= 0) state.wreckTimer = COMBAT_PARAMS.wreckDelaySec;
          }
          events?.push({
            type: 'mine_hit',
            actorId: state.id,
            pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
            intensity: 1.0,
            damage: dmg,
            label: 'MINE BLAST',
          });
        }
      }
      continue;
    }

    if (hz.type === 'barrel_gate') {
      // Barrels flank the gate edges — clean center line passes safely!
      const innerClear = Math.max(2.0, halfW * 0.55);
      if (ds <= 1.6 && dd >= innerClear && dd <= halfW + 1.2 && !inner.hazardCooldowns.has(hz.id)) {
        inner.hazardCooldowns.set(hz.id, 1.5);
        state.vel.x *= 0.92;
        state.vel.z *= 0.92;
        const dmg = hz.damage ?? state.maxHp * 0.06;
        if (damageEnabled && state.respawnShieldTimer <= 0) {
          state.hp = Math.max(0, state.hp - dmg);
        }
        events?.push({
          type: 'ram_hit',
          actorId: state.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          intensity: 0.55,
          damage: dmg,
        });
      }
      continue;
    }

    if (hz.type === 'rockslide') {
      const sEnd = hz.sEnd ?? hz.s + hz.lengthM;
      const inRange =
        proj.s >= hz.s && proj.s <= sEnd && dd <= halfW && !inner.hazardCooldowns.has(hz.id);
      if (inRange) {
        // Periodic boulder window
        const wave = dyn ? Math.sin(dyn.elapsedTimeSec * 2.4 + h) : 0.8;
        if (wave > 0.72) {
          inner.hazardCooldowns.set(hz.id, 2.2);
          const dmg = hz.damage ?? state.maxHp * 0.14;
          if (damageEnabled && state.respawnShieldTimer <= 0) {
            state.hp = Math.max(0, state.hp - dmg);
            if (state.hp <= 0) state.wreckTimer = COMBAT_PARAMS.wreckDelaySec;
          }
          events?.push({
            type: 'rockslide_hit',
            actorId: state.id,
            pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
            intensity: 0.85,
            damage: dmg,
            label: 'ROCKSLIDE',
          });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 12. Lap Progression, Sectors & Wrong-Way Detection
  // -------------------------------------------------------------------------
  const prevS = inner.lastS;
  const currS = proj.s;
  const sector = Math.min(2, Math.floor((currS / L) * 3));
  inner.sectorMask |= 1 << sector;

  if (sector !== inner.currentSector) {
    if (inner.sectorDamage <= SCORING_PARAMS.cleanSectorWallDmgLimit && state.isPlayer && speedHoriz > 12) {
      const pts = awardStyle(state, SCORING_PARAMS.cleanSectorScore);
      events?.push({
        type: 'clean_sector',
        actorId: state.id,
        pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
        intensity: 0.6,
        scoreAwarded: pts,
        label: 'CLEAN SECTOR',
      });
    }
    inner.currentSector = sector;
    inner.sectorDamage = 0;
  }

  // Valid forward lap crossing: wrapped L -> 0 AND cleared all 3 sectors
  if (prevS > 0.75 * L && currS < 0.25 * L) {
    if ((inner.sectorMask & 0b111) === 0b111) {
      state.lap += 1;
      inner.sectorMask = 1;
      if (options.totalLaps && state.lap > options.totalLaps && !state.raceFinished) {
        state.raceFinished = true;
      }
    }
  }

  inner.lastS = currS;
  const startGridOffset =
    state.lap === 1 && currS > 0.75 * L && (inner.sectorMask & 0b010) === 0;
  state.lapProgress = startGridOffset
    ? currS - L
    : (state.lap - 1) * L + currS;

  // Wrong-way detection
  quatGetForward(_fwd, state.quat);
  const fwdAlign = vec3Dot(_fwd, proj.sample.tangent);
  if (fwdAlign < -0.35 && speedHoriz > 4.0) {
    inner.wrongWayTimer += dt;
    state.wrongWay = inner.wrongWayTimer > 0.6;
  } else {
    inner.wrongWayTimer = 0;
    state.wrongWay = false;
  }

  // Final NaN/Infinity guard
  if (!isFiniteVec3(state.pos) || !isFiniteVec3(state.vel) || !isFiniteNumber(state.rpm)) {
    resetVehicleToTrack(state, spec, track, hintS, 0, 8);
  }
}

/** Convenience helper to build upgraded spec when callers pass base VehicleId + levels. */
export function buildDefaultUpgradedSpec(specId: VehicleRuntimeState['specId']): UpgradedVehicleSpec {
  return getUpgradedVehicleSpec(specId);
}
