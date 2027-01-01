/**
 * SCORCHLINE — Autonomous Combat-Racing AI Driver
 * Implements docs/MATH_BIBLE.md §8:
 *  - Banking-aware curvature braking speed look-ahead (10..140 m)
 *  - Pure pursuit lookahead steering
 *  - 5-lane potential-field overtaking, wreck/hazard avoidance, ramp/pad/pickup seeking
 *  - Utility-based ram / side-shunt / nitro decisions (boss & Elimination heightened aggression)
 *  - Bounded fair tanh rubber-banding scaled by DifficultyId
 *  - Stuck recovery (reverse + steer if speed < 2 m/s for 2.5 s)
 *
 * Pure TypeScript — zero Three.js dependency, zero hot-loop GC allocations.
 */

import { DIFFICULTY_PARAMS, GRAVITY } from '../core/constants';
import {
  clamp,
  isFiniteNumber,
  mulberry32,
  quatGetForward,
  quatGetRight,
  vec3Create,
  vec3Dot,
  vec3Set,
} from '../core/math';
import type {
  CombatEvent,
  DifficultyId,
  DirtyTrickType,
  EventFormat,
  TrackQuery,
  TrackSample,
  UpgradedVehicleSpec,
  Vec3,
  VehicleControlInput,
  VehicleRuntimeState,
} from '../core/types';

// ---------------------------------------------------------------------------
// Pre-allocated scratch structs
// ---------------------------------------------------------------------------
const _fwd: Vec3 = vec3Create(0, 0, -1);
const _right: Vec3 = vec3Create(1, 0, 0);
const _targetWorld: Vec3 = vec3Create();
const _toTarget: Vec3 = vec3Create();
const _sampleAhead: TrackSample = {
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

const _lanes: number[] = [-0.36, -0.18, 0, 0.18, 0.36];

export interface AIDriverState {
  preferredLaneFrac: number; // -0.32 .. +0.32
  aggressionBias: number;    // 0.8 .. 1.35
  skillNoise: number;        // 0.94 .. 1.05
  combatEvalTimer: number;
  laneEvalTimer: number;
  cachedTargetOffset: number;
  stuckTimer: number;
  recoverTimer: number;
  recoverSteerDir: number;
  trickCooldownSec: number;
  rng: () => number;
}

export interface AIControlOptions {
  eventFormat?: EventFormat;
  isFinalLap?: boolean;
  totalLaps?: number;
  isConvoyBoss?: boolean;
  isConvoyEscort?: boolean;
  convoyBossState?: VehicleRuntimeState | null;
  warlordTrickType?: DirtyTrickType;
  events?: CombatEvent[];
}

export function createAIDriverState(
  seed: number,
  preferredLaneFrac?: number,
  isBoss = false,
): AIDriverState {
  const rng = mulberry32(seed >>> 0);
  return {
    preferredLaneFrac:
      preferredLaneFrac ?? (rng() * 0.6 - 0.3),
    aggressionBias: isBoss ? 1.35 : 0.82 + rng() * 0.42,
    skillNoise: isBoss ? 1.04 : 0.95 + rng() * 0.08,
    combatEvalTimer: rng() * 0.1,
    laneEvalTimer: rng() * 0.12,
    cachedTargetOffset: 0,
    stuckTimer: 0,
    recoverTimer: 0,
    recoverSteerDir: rng() > 0.5 ? 1 : -1,
    trickCooldownSec: 5.5 + rng() * 2.5,
    rng,
  };
}

/** Shortest signed arc-length delta (targetS - fromS) wrapped to (-L/2, L/2]. */
function signedLoopDelta(fromS: number, targetS: number, totalLength: number): number {
  let d = targetS - fromS;
  const half = totalLength * 0.5;
  while (d > half) d -= totalLength;
  while (d < -half) d += totalLength;
  return d;
}

/**
 * Banking-aware cornering speed limit (docs/MATH_BIBLE.md §8.1).
 * Positive bankRad leans UP outward to help right-hand turns; here we use |bankRad|
 * when curvature opposes banking sign favorably (conservative safety check!).
 */
export function computeCornerSpeedLimit(
  radiusXZ: number,
  bankRad: number,
  curvatureXZ: number,
  muAi: number,
): number {
  const r = Math.max(radiusXZ, 12);
  // Curvature sign > 0 = turning right (matches positive bankRad convention)
  const bankHelp = curvatureXZ * bankRad >= 0 ? Math.abs(bankRad) : -Math.abs(bankRad) * 0.5;
  const sinPhi = Math.sin(clamp(bankHelp, -0.35, 0.35));
  const cosPhi = Math.cos(clamp(bankHelp, -0.35, 0.35));
  const num = GRAVITY * r * (sinPhi + muAi * cosPhi);
  const den = Math.max(cosPhi - muAi * sinPhi, 0.2);
  return Math.sqrt(Math.max(num / den, 64));
}

/** Bounded fair tanh rubber-banding power multiplier (MATH_BIBLE.md §8.3). */
export function computeRubberBandMult(
  aiProgress: number,
  playerProgress: number,
  difficulty: DifficultyId,
): number {
  const dp = DIFFICULTY_PARAMS[difficulty];
  const deltaS = aiProgress - playerProgress;
  const raw = 1.0 - dp.rubberBandK * Math.tanh(deltaS / 140);
  return clamp(raw * dp.aiBasePace, dp.rubberBandMin, dp.rubberBandMax);
}

/**
 * Evaluate optimal control input for an AI racer or Warlord boss.
 */
export function computeAIControl(
  state: VehicleRuntimeState,
  spec: UpgradedVehicleSpec,
  track: TrackQuery,
  rivals: readonly VehicleRuntimeState[],
  difficulty: DifficultyId,
  playerProgress: number,
  dt: number,
  ai: AIDriverState,
  options: AIControlOptions = {},
): VehicleControlInput {
  const out: VehicleControlInput = {
    throttle: 1,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    shuntLeft: false,
    shuntRight: false,
    harpoon: false,
    horn: false,
  };

  if (state.wreckTimer > 0) {
    out.throttle = 0;
    return out;
  }

  const L = track.totalLength;
  const proj = state.projection;
  const speed = Math.hypot(state.vel.x, state.vel.z);
  const dp = DIFFICULTY_PARAMS[difficulty];
  const modeAggBoost =
    options.eventFormat === 'showdown' || options.eventFormat === 'convoy'
      ? 1.25
      : options.eventFormat === 'elimination'
        ? 1.15
        : 1.0;
  const aggression = clamp(
    dp.aiAggression * ai.aggressionBias * modeAggBoost,
    0.2,
    1.0,
  );

  // -------------------------------------------------------------------------
  // 1. Stuck Recovery (reverse + counter-steer if speed < 2 m/s for 2.5 s)
  // -------------------------------------------------------------------------
  if (ai.recoverTimer > 0) {
    ai.recoverTimer = Math.max(0, ai.recoverTimer - dt);
    out.throttle = 0;
    out.brake = 1;
    out.steer = ai.recoverSteerDir;
    return out;
  }
  if (speed < 2.0) {
    ai.stuckTimer += dt;
    if (ai.stuckTimer >= 2.5) {
      ai.stuckTimer = 0;
      ai.recoverTimer = 1.2;
      // Steer away from nearest guardrail while reversing
      ai.recoverSteerDir = proj.lateralOffset >= 0 ? -1 : 1;
      out.throttle = 0;
      out.brake = 1;
      out.steer = ai.recoverSteerDir;
      return out;
    }
  } else {
    ai.stuckTimer = Math.max(0, ai.stuckTimer - dt * 1.5);
  }

  // -------------------------------------------------------------------------
  // 2. 5-Lane Potential-Field Overtaking, Avoidance & Pickup Seeking
  // -------------------------------------------------------------------------
  const roadW = proj.sample.widthM;
  const prefOffset = ai.preferredLaneFrac * roadW;
  ai.laneEvalTimer -= dt;
  if (ai.laneEvalTimer <= 0) {
    ai.laneEvalTimer = 0.1;
    let bestCost = Infinity;
    let bestLane = prefOffset;
    const hpRatio = state.hp / Math.max(state.maxHp, 1);

    for (let li = 0; li < _lanes.length; li++) {
      const dCand = _lanes[li] * roadW;
      let cost = 0.25 * Math.abs(dCand - prefOffset);

      // Avoid rivals ahead / wrecks strongly
      for (let j = 0; j < rivals.length; j++) {
        const rv = rivals[j];
        if (rv.id === state.id) continue;
        const ds = signedLoopDelta(proj.s, rv.projection.s, L);
        if (ds < -4 || ds > 55) continue;
        const dd = dCand - rv.projection.lateralOffset;
        const wObs = rv.wreckTimer > 0 ? 1200 : rv.isPlayer && aggression > 0.72 && hpRatio > 0.55 ? 120 : 520;
        cost += wObs / (ds * ds + 3 * dd * dd + 4);
      }

      // Avoid track hazards (oil, mines, barrel gates, rockslides)
      for (let h = 0; h < track.hazards.length; h++) {
        const hz = track.hazards[h];
        if (hz.type === 'crosswind') continue;
        const ds = signedLoopDelta(proj.s, hz.s, L);
        if (ds < -2 || ds > 85) continue;
        const dd = dCand - hz.lateralOffset;
        if (hz.type === 'barrel_gate') {
          // Gate edges hold barrels -> mild reward for center!
          cost += Math.abs(dd) > hz.widthM * 0.3 ? 16 : -2;
          continue;
        }
        const wHaz = hz.type === 'mine_zone' ? 1400 : hz.type === 'oil_slick' ? 420 : 650;
        cost += wHaz / (ds * ds + 3 * dd * dd + 4);
      }

      // Mild attraction to boost pads & repair/scrap pickups
      for (let p = 0; p < track.boostPads.length; p++) {
        const pad = track.boostPads[p];
        const ds = signedLoopDelta(proj.s, pad.s, L);
        if (ds < 0 || ds > 90) continue;
        const dd = dCand - pad.lateralOffset;
        cost -= 300 / (ds * ds + 3 * dd * dd + 8);
      }
      for (let p = 0; p < track.pickups.length; p++) {
        const pk = track.pickups[p];
        const ds = signedLoopDelta(proj.s, pk.s, L);
        if (ds < 0 || ds > 75) continue;
        const dd = dCand - pk.lateralOffset;
        const attr =
          pk.type === 'repair'
            ? hpRatio < 0.65
              ? 650
              : 60
            : pk.type === 'nitro'
              ? state.nitroFuel < 55
                ? 360
                : 90
              : 140;
        cost -= attr / (ds * ds + 3 * dd * dd + 10);
      }

      // Mild attraction to jump ramps for spectacle on fast straights
      for (let r = 0; r < track.ramps.length; r++) {
        const rm = track.ramps[r];
        const ds = signedLoopDelta(proj.s, rm.s, L);
        if (ds < 0 || ds > 85) continue;
        const dd = dCand - rm.lateralOffset;
        cost -= 180 / (ds * ds + 3 * dd * dd + 10);
      }

      if (cost < bestCost) {
        bestCost = cost;
        bestLane = dCand;
      }
    }
    ai.cachedTargetOffset = bestLane;
  }

  // Convoy Boss holds a commanding steady centerline; Escorts weave beside boss to block player
  if (options.isConvoyBoss) {
    ai.cachedTargetOffset = clamp(ai.cachedTargetOffset * 0.35, -2.5, 2.5);
  } else if (options.isConvoyEscort && options.convoyBossState) {
    const boss = options.convoyBossState;
    const side = ai.preferredLaneFrac >= 0 ? 1 : -1;
    const weave = Math.sin((proj.s * 0.02) + side) * 2.0;
    let escortOffset = clamp(boss.projection.lateralOffset + side * 5.8 + weave, -roadW * 0.38, roadW * 0.38);
    // Actively squeeze player if nearby the convoy!
    for (let j = 0; j < rivals.length; j++) {
      const rv = rivals[j];
      if (!rv.isPlayer || rv.wreckTimer > 0) continue;
      const dsBoss = signedLoopDelta(boss.projection.s, rv.projection.s, L);
      if (Math.abs(dsBoss) <= 22) {
        escortOffset = clamp(rv.projection.lateralOffset, -roadW * 0.38, roadW * 0.38);
      }
      break;
    }
    ai.cachedTargetOffset = escortOffset;
  }

  // -------------------------------------------------------------------------
  // 3. Pure Pursuit Lookahead Steering (MATH_BIBLE.md §8.1)
  // Normalize against current speed-sensitive max steer angle so AI tracks
  // fast banked sweepers without understeering into outer guardrails.
  // -------------------------------------------------------------------------
  const lookAhead = clamp(12 + 0.45 * speed, 12, 42);
  track.sampleAtS(proj.s + lookAhead, _sampleAhead);
  vec3Set(
    _targetWorld,
    _sampleAhead.pos.x + _sampleAhead.right.x * ai.cachedTargetOffset,
    _sampleAhead.pos.y + _sampleAhead.right.y * ai.cachedTargetOffset,
    _sampleAhead.pos.z + _sampleAhead.right.z * ai.cachedTargetOffset,
  );
  vec3Set(
    _toTarget,
    _targetWorld.x - state.pos.x,
    0,
    _targetWorld.z - state.pos.z,
  );

  quatGetForward(_fwd, state.quat);
  quatGetRight(_right, state.quat);
  const eForward = vec3Dot(_toTarget, _fwd);
  const eRight = vec3Dot(_toTarget, _right);
  // Heading error (+ = target to RIGHT so steer RIGHT = +1)
  const eta = Math.atan2(eRight, Math.max(eForward, 0.5));
  const steerRad = Math.atan2(2 * spec.wheelbaseM * Math.sin(eta), lookAhead);
  const maxSteerAtSpeed = ((33 * Math.PI) / 180) / (1 + Math.pow(speed / 28, 1.35));
  const steerNorm = clamp((steerRad * 1.9) / Math.max(maxSteerAtSpeed, 0.08), -1, 1);
  out.steer = isFiniteNumber(steerNorm) ? steerNorm : 0;

  // -------------------------------------------------------------------------
  // 4. Curvature & Banking-Aware Braking Speed Scan (14..224 m ahead)
  // -------------------------------------------------------------------------
  const muAi = spec.tireMuPeak * 0.85 * ai.skillNoise;
  let minTargetSpeed = spec.governorTopSpeedMs * 1.15;
  let minRadiusAhead = 1e5;
  for (let dAhead = 14; dAhead <= 224; dAhead += 14) {
    track.sampleAtS(proj.s + dAhead, _sampleAhead);
    if (_sampleAhead.radiusXZ < minRadiusAhead) {
      minRadiusAhead = _sampleAhead.radiusXZ;
    }
    const vCorner = computeCornerSpeedLimit(
      _sampleAhead.radiusXZ,
      _sampleAhead.bankRad,
      _sampleAhead.curvatureXZ,
      muAi,
    );
    // Allow braking distance margin from dAhead back to current position
    const brakingAllow = Math.sqrt(
      vCorner * vCorner + 2 * 0.72 * GRAVITY * Math.max(0, dAhead - 10),
    );
    if (brakingAllow < minTargetSpeed) {
      minTargetSpeed = brakingAllow;
    }
  }

  // Apply bounded fair rubber-banding pace multiplier
  const rbMult = computeRubberBandMult(state.lapProgress, playerProgress, difficulty);
  const targetSpeed = minTargetSpeed * rbMult;

  if (speed > targetSpeed + 2.5) {
    out.throttle = 0;
    out.brake = clamp((speed - targetSpeed) / 10, 0.25, 1.0);
    // Avoid high-speed handbrake spinouts (only use gentle trail drift below 30 m/s)
    if (speed < 30 && speed > targetSpeed + 10 && Math.abs(out.steer) > 0.75) {
      out.handbrake = true;
    }
  } else if (speed > targetSpeed - 1.5) {
    out.throttle = clamp(0.45 * rbMult, 0.2, 0.95);
    out.brake = 0;
  } else {
    out.throttle = clamp(0.85 + 0.15 * rbMult, 0.65, 1.0);
    out.brake = 0;
  }

  // Wrong-way recovery: always turn AWAY from nearest guardrail toward track center & forward tangent
  if (state.wrongWay) {
    const tangentDotRight = vec3Dot(proj.sample.tangent, _right);
    const centerDirInCarRight =
      -Math.sign(proj.lateralOffset || 1) * vec3Dot(proj.sample.right, _right);
    const steerDir =
      Math.abs(proj.lateralOffset) > roadW * 0.3
        ? Math.sign(centerDirInCarRight || 1)
        : Math.abs(tangentDotRight) > 0.12
          ? Math.sign(tangentDotRight)
          : Math.sign(centerDirInCarRight || 1);
    out.throttle = speed > 10 ? 0.15 : 0.5;
    out.brake = speed > 14 ? 0.5 : 0;
    out.steer = steerDir;
  }

  // -------------------------------------------------------------------------
  // 5. Utility-Based Ram, Side-Shunt & Nitro Decisions (10 Hz)
  // -------------------------------------------------------------------------
  ai.combatEvalTimer -= dt;
  if (ai.combatEvalTimer <= 0 && state.shuntCooldown <= 0) {
    ai.combatEvalTimer = 0.1;
    let bestShuntScore = 0;
    let bestShuntDir: -1 | 0 | 1 = 0;
    const wallDistLeft = roadW * 0.5 + proj.lateralOffset;
    const wallDistRight = roadW * 0.5 - proj.lateralOffset;

    for (let j = 0; j < rivals.length; j++) {
      const rv = rivals[j];
      if (rv.id === state.id || rv.wreckTimer > 0 || rv.respawnShieldTimer > 0) continue;
      const dx = rv.pos.x - state.pos.x;
      const dz = rv.pos.z - state.pos.z;
      const lonDist = dx * _fwd.x + dz * _fwd.z;
      const latDist = dx * _right.x + dz * _right.z;

      if (Math.abs(lonDist) <= 5.0 && Math.abs(latDist) <= 6.5 && Math.abs(latDist) >= 1.2) {
        const dir: -1 | 1 = latDist >= 0 ? 1 : -1;
        const wallPenalty =
          (dir < 0 ? wallDistLeft : wallDistRight) < 3.0 ? 0.35 : 0;
        const targetHpFrac = rv.hp / Math.max(rv.maxHp, 1);
        const weightRatio = clamp(spec.massKg / 1450, 0.7, 1.8);
        const score =
          aggression *
            weightRatio *
            (targetHpFrac < 0.6 ? 1.5 : 1.0) *
            (rv.isPlayer ? 1.15 : 0.9) -
          wallPenalty;
        if (score > bestShuntScore) {
          bestShuntScore = score;
          bestShuntDir = dir;
        }
      }
    }

    if (bestShuntScore > 0.72 && bestShuntDir !== 0) {
      if (bestShuntDir < 0) out.shuntLeft = true;
      else out.shuntRight = true;
    }
  }

  // Nitro straightaway / gap-closing / final-lap sprint logic
  const isTrailing = state.lapProgress < playerProgress - 25;
  const straightEnough = minRadiusAhead > 140;
  if (
    straightEnough &&
    !state.nitroOverheated &&
    state.nitroFuel >= 35 &&
    out.brake < 0.1 &&
    (isTrailing || options.isFinalLap || state.isBoss)
  ) {
    out.nitro = true;
  }

  // -------------------------------------------------------------------------
  // 6. Warlord Dirty Tricks (Overhaul #4)
  // -------------------------------------------------------------------------
  if (ai.trickCooldownSec > 0) {
    ai.trickCooldownSec = Math.max(0, ai.trickCooldownSec - dt);
  }
  if (state.isBoss && options.warlordTrickType && options.events && ai.trickCooldownSec <= 0) {
    const trick = options.warlordTrickType;
    let player: VehicleRuntimeState | null = null;
    for (let j = 0; j < rivals.length; j++) {
      if (rivals[j].isPlayer) {
        player = rivals[j];
        break;
      }
    }
    if (player && player.wreckTimer <= 0 && player.respawnShieldTimer <= 0) {
      const dsPlayer = signedLoopDelta(proj.s, player.projection.s, L); // negative = player behind boss
      const latDiff = Math.abs(player.projection.lateralOffset - proj.lateralOffset);
      let triggered = false;
      let label = '';

      if (trick === 'salt_blind' && dsPlayer >= -35 && dsPlayer <= -3 && latDiff <= 8) {
        triggered = true;
        label = 'SALT BLIND!';
      } else if (trick === 'oil_slick' && dsPlayer >= -45 && dsPlayer <= -4) {
        triggered = true;
        label = 'OIL DUMP!';
      } else if (trick === 'flare_mines' && dsPlayer >= -50 && dsPlayer <= -5) {
        triggered = true;
        label = 'MINE DROP!';
      } else if (trick === 'smoke_ram' && dsPlayer >= -12 && dsPlayer <= 25 && latDiff <= 10) {
        triggered = true;
        label = 'SMOKE RAM!';
        out.nitro = !state.nitroOverheated && state.nitroFuel >= 10;
        const dirSide = player.projection.lateralOffset >= proj.lateralOffset ? 1 : -1;
        if (dirSide < 0) out.shuntLeft = true;
        else out.shuntRight = true;
      }

      if (triggered) {
        ai.trickCooldownSec = 10.5 + ai.rng() * 3.5;
        options.events.push({
          type: 'dirty_trick',
          actorId: state.id,
          targetId: player.id,
          pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
          intensity: 1.0,
          trickType: trick,
          label,
        });
      }
    }
  }

  // Convoy Boss drives steadily so player can hunt & grapple it fairly
  if (options.isConvoyBoss) {
    out.throttle = Math.min(out.throttle, 0.88);
  }

  return out;
}
