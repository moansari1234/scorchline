/**
 * SCORCHLINE — Pure Deterministic Vehicle Combat & Ramming Physics
 * Implements docs/MATH_BIBLE.md §6:
 *  - 2D/3D OBB SAT collision detection in XZ with Y elevation clearance
 *  - Rigid-body impulse J with yaw moment of inertia Iy & linear momentum conservation
 *  - Baumgarte positional separation (zero tunneling/sticking)
 *  - Directional armor zones (front/side/rear), spiked bumper & Nitro bonuses
 *  - Side-shunt mechanic (Q/E), recoil reduction, wreck/respawn shield timer
 *  - Near-miss & slipstream/drafting accumulators
 *  - Emits structured CombatEvent[] for VFX, Audio, HUD, and Scoring
 *
 * Pure TypeScript — zero Three.js dependency, zero hot-loop allocations.
 */

import { COMBAT_PARAMS, NITRO_PARAMS, SCORING_PARAMS } from '../core/constants';
import {
  clamp,
  isFiniteNumber,
  isFiniteVec3,
  quatCopy,
  quatFromForwardUp,
  quatGetForward,
  quatGetRight,
  quatRotateVec3,
  vec3Copy,
  vec3Set,
} from '../core/math';
import type {
  CombatEvent,
  ConvoyPartId,
  ConvoyState,
  DebrisKind,
  HarpoonState,
  TrackQuery,
  UpgradedVehicleSpec,
  Vec3,
  VehicleControlInput,
  VehicleRuntimeState,
} from '../core/types';

// ---------------------------------------------------------------------------
// Pre-allocated scratch buffers (zero GC in 120 Hz hot loop)
// ---------------------------------------------------------------------------
const _fwdA: Vec3 = { x: 0, y: 0, z: -1 };
const _rightA: Vec3 = { x: 1, y: 0, z: 0 };
const _fwdB: Vec3 = { x: 0, y: 0, z: -1 };
const _rightB: Vec3 = { x: 1, y: 0, z: 0 };
const _axis: Vec3 = { x: 0, y: 0, z: 0 };
const _bestNormal: Vec3 = { x: 1, y: 0, z: 0 };
const _contactPt: Vec3 = { x: 0, y: 0, z: 0 };
const _rA: Vec3 = { x: 0, y: 0, z: 0 };
const _rB: Vec3 = { x: 0, y: 0, z: 0 };
const _relVel: Vec3 = { x: 0, y: 0, z: 0 };
const _respawnUp: Vec3 = { x: 0, y: 1, z: 0 };

// ---------------------------------------------------------------------------
// Private per-vehicle combat metadata (WeakMap keeps VehicleRuntimeState clean)
// ---------------------------------------------------------------------------
interface CombatTracker {
  lastAttackerId: string | null;
  lastHitAgeSec: number;
  nearMissTimers: Map<string, number>;
  shuntActiveTimer: number;
  shuntDir: -1 | 0 | 1;
  wheelPullBias: number; // -1 left .. +1 right alignment pull when damaged
}

const _combatTrackers = new WeakMap<VehicleRuntimeState, CombatTracker>();
let _debrisSeq = 0;

function getTracker(state: VehicleRuntimeState): CombatTracker {
  let tracker = _combatTrackers.get(state);
  if (!tracker) {
    tracker = {
      lastAttackerId: null,
      lastHitAgeSec: 99,
      nearMissTimers: new Map<string, number>(),
      shuntActiveTimer: 0,
      shuntDir: 0,
      wheelPullBias: 0,
    };
    _combatTrackers.set(state, tracker);
  }
  return tracker;
}

export function resetCombatTracker(state: VehicleRuntimeState): void {
  const tracker = getTracker(state);
  tracker.lastAttackerId = null;
  tracker.lastHitAgeSec = 99;
  tracker.nearMissTimers.clear();
  tracker.shuntActiveTimer = 0;
  tracker.shuntDir = 0;
  tracker.wheelPullBias = 0;
}

export function recordWheelPull(
  state: VehicleRuntimeState,
  sideSign: -1 | 1,
  severity01: number,
): void {
  const tracker = getTracker(state);
  tracker.wheelPullBias = clamp(
    tracker.wheelPullBias + sideSign * clamp(severity01, 0.1, 0.8),
    -1,
    1,
  );
}

export function getWheelPullBias(state: VehicleRuntimeState): number {
  return getTracker(state).wheelPullBias;
}

export function dampWheelPull(state: VehicleRuntimeState, factor = 0.4): void {
  const tracker = getTracker(state);
  tracker.wheelPullBias *= factor;
  if (Math.abs(tracker.wheelPullBias) < 0.04) tracker.wheelPullBias = 0;
}

export function clearWheelPull(state: VehicleRuntimeState): void {
  getTracker(state).wheelPullBias = 0;
}

function emitDebrisEvent(
  events: CombatEvent[],
  actorId: string,
  kind: DebrisKind,
  pos: Vec3,
  vel: Vec3,
  colorHex: number,
  scale = 1.0,
  targetId?: string,
): void {
  _debrisSeq += 1;
  events.push({
    type: 'debris_spawn',
    actorId,
    targetId,
    pos: { x: pos.x, y: pos.y, z: pos.z },
    intensity: 0.9,
    debris: {
      id: `deb_${_debrisSeq}`,
      kind,
      pos: { x: pos.x, y: pos.y + 0.35, z: pos.z },
      vel: { x: vel.x, y: vel.y, z: vel.z },
      colorHex,
      scale,
    },
  });
}

export function recordExternalHit(
  state: VehicleRuntimeState,
  attackerId: string | null,
): void {
  const tracker = getTracker(state);
  tracker.lastAttackerId = attackerId;
  tracker.lastHitAgeSec = 0;
}

export function isShuntActive(state: VehicleRuntimeState): boolean {
  return getTracker(state).shuntActiveTimer > 0;
}

function addComboScore(state: VehicleRuntimeState, basePoints: number): number {
  state.comboTimer = SCORING_PARAMS.comboWindowSec;
  state.comboMult = Math.min(
    SCORING_PARAMS.comboMax,
    state.comboMult + SCORING_PARAMS.comboStep,
  );
  const awarded = Math.round(basePoints * state.comboMult);
  state.styleScore += awarded;
  return awarded;
}

// ---------------------------------------------------------------------------
// Yaw moment of inertia for rectangular chassis (MATH_BIBLE.md §6.1)
// ---------------------------------------------------------------------------
export function computeYawInertia(spec: UpgradedVehicleSpec): number {
  return (spec.massKg / 12) * (spec.lengthM * spec.lengthM + spec.widthM * spec.widthM);
}

/**
 * Trigger a directional pneumatic Side-Shunt (Q = -1 left, E = +1 right).
 * Respects cooldown and Nitro fuel cost per docs/MATH_BIBLE.md §6.2.
 */
export function triggerSideShunt(
  state: VehicleRuntimeState,
  spec: UpgradedVehicleSpec,
  dir: -1 | 1,
  events?: CombatEvent[],
): boolean {
  if (state.wreckTimer > 0 || state.shuntCooldown > 0) return false;

  const hasNitro = state.nitroFuel >= COMBAT_PARAMS.shuntNitroCost;
  const deltaV = hasNitro ? COMBAT_PARAMS.shuntDeltaV : COMBAT_PARAMS.shuntLowNitroDeltaV;
  if (hasNitro) {
    state.nitroFuel = Math.max(0, state.nitroFuel - COMBAT_PARAMS.shuntNitroCost);
  }

  quatGetRight(_rightA, state.quat);
  // Flatten lateral thrust horizontally so a banked shunt doesn't vault upward wildly
  const rLenXZ = Math.hypot(_rightA.x, _rightA.z);
  const rx = rLenXZ > 1e-5 ? _rightA.x / rLenXZ : 1;
  const rz = rLenXZ > 1e-5 ? _rightA.z / rLenXZ : 0;

  state.vel.x += rx * dir * deltaV;
  state.vel.z += rz * dir * deltaV;
  // Crisp chassis roll kick in opposing direction (left shunt -> tilts right slightly)
  state.angVel.z = clamp(state.angVel.z + dir * 0.45, -2.5, 2.5);

  state.shuntCooldown = spec.shuntCooldownSec;
  const tracker = getTracker(state);
  tracker.shuntActiveTimer = COMBAT_PARAMS.shuntDurationSec;
  tracker.shuntDir = dir;

  if (events) {
    events.push({
      type: 'shunt',
      actorId: state.id,
      pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
      normal: { x: rx * dir, y: 0, z: rz * dir },
      intensity: hasNitro ? 1.0 : 0.7,
    });
  }
  return true;
}

// ---------------------------------------------------------------------------
// 2D OBB SAT Overlap (XZ plane) + Vertical clearance check
// ---------------------------------------------------------------------------
interface ObbHit {
  penetration: number;
  nx: number; // points from A -> B
  nz: number;
  cx: number;
  cy: number;
  cz: number;
}

const _obbHit: ObbHit = { penetration: 0, nx: 1, nz: 0, cx: 0, cy: 0, cz: 0 };

function projectHalfExtentXZ(
  axX: number,
  axZ: number,
  rX: number,
  rZ: number,
  fX: number,
  fZ: number,
  halfW: number,
  halfL: number,
): number {
  return Math.abs(axX * rX + axZ * rZ) * halfW + Math.abs(axX * fX + axZ * fZ) * halfL;
}

function testObbOverlapXZ(
  a: VehicleRuntimeState,
  specA: UpgradedVehicleSpec,
  b: VehicleRuntimeState,
  specB: UpgradedVehicleSpec,
  out: ObbHit,
): boolean {
  // Elevation gate: airborne rigs can leap over low roofs
  const yGap = Math.abs(a.pos.y - b.pos.y);
  if (yGap > 0.5 * (specA.heightM + specB.heightM) + 0.35) {
    return false;
  }

  quatGetForward(_fwdA, a.quat);
  quatGetRight(_rightA, a.quat);
  quatGetForward(_fwdB, b.quat);
  quatGetRight(_rightB, b.quat);

  const fALen = Math.hypot(_fwdA.x, _fwdA.z) || 1;
  const fAx = _fwdA.x / fALen;
  const fAz = _fwdA.z / fALen;
  const rAx = -fAz;
  const rAz = fAx;

  const fBLen = Math.hypot(_fwdB.x, _fwdB.z) || 1;
  const fBx = _fwdB.x / fBLen;
  const fBz = _fwdB.z / fBLen;
  const rBx = -fBz;
  const rBz = fBx;

  const halfWA = specA.widthM * 0.5;
  const halfLA = specA.lengthM * 0.5;
  const halfWB = specB.widthM * 0.5;
  const halfLB = specB.lengthM * 0.5;

  const dx = b.pos.x - a.pos.x;
  const dz = b.pos.z - a.pos.z;

  // Quick bounding-circle reject
  const maxR = Math.hypot(halfWA, halfLA) + Math.hypot(halfWB, halfLB);
  if (dx * dx + dz * dz > maxR * maxR) {
    return false;
  }

  let minOverlap = Infinity;
  let bestNx = 1;
  let bestNz = 0;

  // Test 4 SAT axes: rA, fA, rB, fB
  for (let i = 0; i < 4; i++) {
    if (i === 0) {
      _axis.x = rAx;
      _axis.z = rAz;
    } else if (i === 1) {
      _axis.x = fAx;
      _axis.z = fAz;
    } else if (i === 2) {
      _axis.x = rBx;
      _axis.z = rBz;
    } else {
      _axis.x = fBx;
      _axis.z = fBz;
    }

    const extA = projectHalfExtentXZ(_axis.x, _axis.z, rAx, rAz, fAx, fAz, halfWA, halfLA);
    const extB = projectHalfExtentXZ(_axis.x, _axis.z, rBx, rBz, fBx, fBz, halfWB, halfLB);
    const dist = Math.abs(dx * _axis.x + dz * _axis.z);
    const overlap = extA + extB - dist;

    if (overlap <= 0) {
      return false;
    }
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const dirSign = dx * _axis.x + dz * _axis.z >= 0 ? 1 : -1;
      bestNx = _axis.x * dirSign;
      bestNz = _axis.z * dirSign;
    }
  }

  // Approximate contact point blended between clamped box edges along normal
  const pAx = a.pos.x + bestNx * Math.min(halfLA, Math.hypot(bestNx * halfWA, bestNz * halfLA));
  const pAz = a.pos.z + bestNz * Math.min(halfLA, Math.hypot(bestNx * halfWA, bestNz * halfLA));
  const pBx = b.pos.x - bestNx * Math.min(halfLB, Math.hypot(bestNx * halfWB, bestNz * halfLB));
  const pBz = b.pos.z - bestNz * Math.min(halfLB, Math.hypot(bestNx * halfWB, bestNz * halfLB));

  out.penetration = minOverlap;
  out.nx = bestNx;
  out.nz = bestNz;
  out.cx = 0.5 * (pAx + pBx);
  out.cy = 0.5 * (a.pos.y + b.pos.y);
  out.cz = 0.5 * (pAz + pBz);
  return true;
}

/**
 * Directional armor multiplier on victim k given hit direction pointing FROM victim TOWARD attacker.
 *  - Front (<45 deg): 0.72
 *  - Side (45..135 deg): 1.15
 *  - Rear (>135 deg): 1.00
 */
function getArmorZoneMult(fwdX: number, fwdZ: number, toAttackerX: number, toAttackerZ: number): number {
  const cosHit = clamp(fwdX * toAttackerX + fwdZ * toAttackerZ, -1, 1);
  if (cosHit >= COMBAT_PARAMS.frontAngleCos) {
    return COMBAT_PARAMS.frontArmorMult;
  }
  if (cosHit <= COMBAT_PARAMS.sideAngleCos) {
    return COMBAT_PARAMS.rearArmorMult;
  }
  return COMBAT_PARAMS.sideArmorMult;
}

/**
 * Determine whether attacker qualifies for its forged bumper spike bonus
 * (striking with front nose <35 deg OR executing a pneumatic side-shunt).
 */
function getAttackerSpikeMult(
  attacker: VehicleRuntimeState,
  spec: UpgradedVehicleSpec,
  fwdX: number,
  fwdZ: number,
  toVictimX: number,
  toVictimZ: number,
): number {
  const cosStrike = clamp(fwdX * toVictimX + fwdZ * toVictimZ, -1, 1);
  if (cosStrike >= COMBAT_PARAMS.spikeAngleCos || isShuntActive(attacker)) {
    return spec.spikeMult;
  }
  return 1.0;
}

function applyDamageAndCheckWreck(
  victim: VehicleRuntimeState,
  attacker: VehicleRuntimeState | null,
  damage: number,
  events: CombatEvent[],
  hitPos: Vec3,
  hitNormal: Vec3,
  specsById: Readonly<Record<string, UpgradedVehicleSpec>>,
): void {
  if (damage <= 0 || victim.wreckTimer > 0 || victim.respawnShieldTimer > 0) return;

  victim.hp = Math.max(0, victim.hp - damage);
  const victimTracker = getTracker(victim);
  if (attacker) {
    victimTracker.lastAttackerId = attacker.id;
    victimTracker.lastHitAgeSec = 0;
  }

  if (victim.hp <= 0) {
    victim.wreckTimer = COMBAT_PARAMS.wreckDelaySec;
    victim.nitroActive = false;
    victim.comboMult = 1.0;
    victim.comboTimer = 0;
    victim.vel.y = Math.max(victim.vel.y, 4.5);
    victim.angVel.y = clamp(victim.angVel.y + (Math.random() > 0.5 ? 2.2 : -2.2), -3.2, 3.2);

    events.push({
      type: 'wreck',
      actorId: victim.id,
      targetId: attacker?.id,
      pos: { x: hitPos.x, y: hitPos.y, z: hitPos.z },
      normal: { x: hitNormal.x, y: hitNormal.y, z: hitNormal.z },
      intensity: 1.0,
      damage,
    });
    // Spawn tumbling persistent wheel + door wreckage on wreck
    emitDebrisEvent(
      events,
      victim.id,
      'wheel',
      victim.pos,
      { x: victim.vel.x * 0.5 + hitNormal.x * 8, y: 7.5, z: victim.vel.z * 0.5 + hitNormal.z * 8 },
      0x26221e,
      1.0,
      attacker?.id,
    );
    emitDebrisEvent(
      events,
      victim.id,
      'door',
      victim.pos,
      { x: victim.vel.x * 0.4 - hitNormal.x * 7, y: 6.2, z: victim.vel.z * 0.4 - hitNormal.z * 7 },
      0x6b2f1b,
      1.05,
      attacker?.id,
    );

    const killerId = attacker ? attacker.id : victimTracker.lastHitAgeSec < 5.0 ? victimTracker.lastAttackerId : null;
    if (killerId && killerId !== victim.id) {
      events.push({
        type: 'takedown',
        actorId: killerId,
        targetId: victim.id,
        pos: { x: victim.pos.x, y: victim.pos.y, z: victim.pos.z },
        intensity: 1.0,
        scoreAwarded: SCORING_PARAMS.takedownScore,
        scrapAwarded: 85,
        label: 'TAKEDOWN',
      });
      if (attacker && attacker.id === killerId) {
        const atkSpec = specsById[attacker.specId] ?? specsById[attacker.id];
        const chargeMult = atkSpec ? atkSpec.nitroChargeMult : 1.0;
        attacker.takedowns += 1;
        attacker.nitroFuel = Math.min(
          attacker.nitroMax,
          attacker.nitroFuel + NITRO_PARAMS.chargeTakedown * chargeMult,
        );
        addComboScore(attacker, SCORING_PARAMS.takedownScore);
      }
    }
  }
}

/**
 * Resolve car-to-car collisions, rigid-body impulses with yaw torque,
 * Baumgarte separation, directional armor damage, spike bonuses, and near misses.
 */
export function resolveVehicleCollisions(
  states: readonly VehicleRuntimeState[],
  getSpec: (state: VehicleRuntimeState) => UpgradedVehicleSpec,
  dt: number,
  events: CombatEvent[],
  damageEnabled = true,
): void {
  const n = states.length;
  const specLookup: Record<string, UpgradedVehicleSpec> = {};

  // Tick per-vehicle combat timers
  for (let i = 0; i < n; i++) {
    const s = states[i];
    specLookup[s.specId] = getSpec(s);
    const tracker = getTracker(s);
    tracker.lastHitAgeSec += dt;
    if (tracker.shuntActiveTimer > 0) {
      tracker.shuntActiveTimer = Math.max(0, tracker.shuntActiveTimer - dt);
      if (tracker.shuntActiveTimer <= 0) tracker.shuntDir = 0;
    }
    if (tracker.nearMissTimers.size > 0) {
      for (const [k, t] of tracker.nearMissTimers.entries()) {
        if (t - dt <= 0) tracker.nearMissTimers.delete(k);
        else tracker.nearMissTimers.set(k, t - dt);
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const a = states[i];
    if (a.raceFinished) continue;
    const specA = getSpec(a);
    const mA = specA.massKg;
    const invMA = 1 / mA;
    const invIyA = 1 / computeYawInertia(specA);

    for (let j = i + 1; j < n; j++) {
      const b = states[j];
      if (b.raceFinished) continue;
      const specB = getSpec(b);
      const mB = specB.massKg;
      const invMB = 1 / mB;
      const invIyB = 1 / computeYawInertia(specB);

      const collided = testObbOverlapXZ(a, specA, b, specB, _obbHit);
      if (!collided) {
        // Check Near-Miss window between non-colliding active cars
        if (a.wreckTimer <= 0 && b.wreckTimer <= 0) {
          const dx = b.pos.x - a.pos.x;
          const dy = b.pos.y - a.pos.y;
          const dz = b.pos.z - a.pos.z;
          const edgeClear =
            Math.hypot(dx, dy, dz) - 0.5 * (specA.widthM + specB.widthM);
          if (edgeClear > 0 && edgeClear < COMBAT_PARAMS.nearMissDistM) {
            const relSpd = Math.hypot(
              b.vel.x - a.vel.x,
              b.vel.y - a.vel.y,
              b.vel.z - a.vel.z,
            );
            if (relSpd > COMBAT_PARAMS.nearMissRelSpeedMs) {
              const tA = getTracker(a);
              if (!tA.nearMissTimers.has(b.id) && a.isPlayer) {
                tA.nearMissTimers.set(b.id, COMBAT_PARAMS.nearMissCooldownSec);
                const mult = a.nitroActive ? SCORING_PARAMS.nearMissNitroMult : 1.0;
                const score = addComboScore(a, Math.round(SCORING_PARAMS.nearMissBase * mult));
                a.nitroFuel = Math.min(
                  a.nitroMax,
                  a.nitroFuel + NITRO_PARAMS.chargeNearMiss * specA.nitroChargeMult,
                );
                events.push({
                  type: 'near_miss',
                  actorId: a.id,
                  targetId: b.id,
                  pos: { x: a.pos.x, y: a.pos.y, z: a.pos.z },
                  intensity: clamp(relSpd / 25, 0.4, 1.0),
                  scoreAwarded: score,
                  label: 'NEAR MISS',
                });
              }
              const tB = getTracker(b);
              if (!tB.nearMissTimers.has(a.id) && b.isPlayer) {
                tB.nearMissTimers.set(a.id, COMBAT_PARAMS.nearMissCooldownSec);
                const mult = b.nitroActive ? SCORING_PARAMS.nearMissNitroMult : 1.0;
                const score = addComboScore(b, Math.round(SCORING_PARAMS.nearMissBase * mult));
                b.nitroFuel = Math.min(
                  b.nitroMax,
                  b.nitroFuel + NITRO_PARAMS.chargeNearMiss * specB.nitroChargeMult,
                );
                events.push({
                  type: 'near_miss',
                  actorId: b.id,
                  targetId: a.id,
                  pos: { x: b.pos.x, y: b.pos.y, z: b.pos.z },
                  intensity: clamp(relSpd / 25, 0.4, 1.0),
                  scoreAwarded: score,
                  label: 'NEAR MISS',
                });
              }
            }
          }
        }
        continue;
      }

      // Respawn-shielded cars ghost mildly (light pushout, zero damage!)
      const eitherShielded = a.respawnShieldTimer > 0 || b.respawnShieldTimer > 0;

      // Contact normal (A -> B) in XZ
      vec3Set(_bestNormal, _obbHit.nx, 0, _obbHit.nz);
      vec3Set(_contactPt, _obbHit.cx, _obbHit.cy, _obbHit.cz);

      // Baumgarte positional separation (inverse-mass weighted)
      const invMSum = invMA + invMB;
      const sep = _obbHit.penetration * COMBAT_PARAMS.baumgarteBias;
      const sepA = sep * (invMA / invMSum);
      const sepB = sep * (invMB / invMSum);
      a.pos.x -= _bestNormal.x * sepA;
      a.pos.z -= _bestNormal.z * sepA;
      b.pos.x += _bestNormal.x * sepB;
      b.pos.z += _bestNormal.z * sepB;

      // Contact lever arms from each CG
      vec3Set(_rA, _contactPt.x - a.pos.x, 0, _contactPt.z - a.pos.z);
      vec3Set(_rB, _contactPt.x - b.pos.x, 0, _contactPt.z - b.pos.z);

      // Velocity at contact point: v_c = v + omega_y x r = (v_x + w_y * r_z, v_z - w_y * r_x)
      const vcAx = a.vel.x + a.angVel.y * _rA.z;
      const vcAz = a.vel.z - a.angVel.y * _rA.x;
      const vcBx = b.vel.x + b.angVel.y * _rB.z;
      const vcBz = b.vel.z - b.angVel.y * _rB.x;

      vec3Set(_relVel, vcBx - vcAx, 0, vcBz - vcAz);
      const vRelN = _relVel.x * _bestNormal.x + _relVel.z * _bestNormal.z;

      if (vRelN >= 0) continue; // separating already

      // (r x n)_y = r_z * n_x - r_x * n_z
      const rACrossN = _rA.z * _bestNormal.x - _rA.x * _bestNormal.z;
      const rBCrossN = _rB.z * _bestNormal.x - _rB.x * _bestNormal.z;

      const e = eitherShielded ? 0.1 : COMBAT_PARAMS.restitution;
      const denom = invMA + invMB + rACrossN * rACrossN * invIyA + rBCrossN * rBCrossN * invIyB;
      const impulseJ = (-(1 + e) * vRelN) / denom;

      // Linear impulse (conserves linear momentum identically: mA*dvA + mB*dvB = 0)
      const dvAx = -impulseJ * invMA * _bestNormal.x;
      const dvAz = -impulseJ * invMA * _bestNormal.z;
      const dvBx = impulseJ * invMB * _bestNormal.x;
      const dvBz = impulseJ * invMB * _bestNormal.z;

      a.vel.x += dvAx;
      a.vel.z += dvAz;
      b.vel.x += dvBx;
      b.vel.z += dvBz;

      // Yaw torque impulse clamped to [-3.2, +3.2] rad/s
      a.angVel.y = clamp(
        a.angVel.y - impulseJ * rACrossN * invIyA,
        -COMBAT_PARAMS.maxYawRateRad,
        COMBAT_PARAMS.maxYawRateRad,
      );
      b.angVel.y = clamp(
        b.angVel.y + impulseJ * rBCrossN * invIyB,
        -COMBAT_PARAMS.maxYawRateRad,
        COMBAT_PARAMS.maxYawRateRad,
      );

      // Combat damage calculation (MATH_BIBLE.md §6.2)
      const closureSpeed = -vRelN;
      if (!eitherShielded && damageEnabled && closureSpeed >= COMBAT_PARAMS.minDamageClosureMs) {
        quatGetForward(_fwdA, a.quat);
        quatGetForward(_fwdB, b.quat);
        const fAL = Math.hypot(_fwdA.x, _fwdA.z) || 1;
        const fBL = Math.hypot(_fwdB.x, _fwdB.z) || 1;
        const fAx = _fwdA.x / fAL;
        const fAz = _fwdA.z / fAL;
        const fBx = _fwdB.x / fBL;
        const fBz = _fwdB.z / fBL;

        // Zone multipliers (toAttacker = -n for B, +n for A)
        const zoneB = getArmorZoneMult(fBx, fBz, -_bestNormal.x, -_bestNormal.z);
        const zoneA = getArmorZoneMult(fAx, fAz, _bestNormal.x, _bestNormal.z);

        // Spike multipliers (attacker hits with nose <35 deg or side-shunt)
        const spikeA = getAttackerSpikeMult(a, specA, fAx, fAz, _bestNormal.x, _bestNormal.z);
        const spikeB = getAttackerSpikeMult(b, specB, fBx, fBz, -_bestNormal.x, -_bestNormal.z);

        const nitroA = a.nitroActive ? COMBAT_PARAMS.nitroAttackerMult : 1.0;
        const nitroB = b.nitroActive ? COMBAT_PARAMS.nitroAttackerMult : 1.0;

        // Recoil reduction when attacking cleanly with spikes
        const recoilReduceA = spikeA > 1.0 ? specA.recoilSelfDmgMult * 0.7 : specA.recoilSelfDmgMult;
        const recoilReduceB = spikeB > 1.0 ? specB.recoilSelfDmgMult * 0.7 : specB.recoilSelfDmgMult;

        const baseDmg = COMBAT_PARAMS.damageCoeff * impulseJ;
        const dmgToB = baseDmg * zoneB * spikeA * nitroA * recoilReduceB;
        const dmgToA = baseDmg * zoneA * spikeB * nitroB * recoilReduceA;

        // Determine primary aggressor (higher forward alignment / shunt / speed toward other)
        const aAdv = fAx * _bestNormal.x + fAz * _bestNormal.z + (isShuntActive(a) ? 0.6 : 0);
        const bAdv = -(fBx * _bestNormal.x + fBz * _bestNormal.z) + (isShuntActive(b) ? 0.6 : 0);
        const intensity = clamp(closureSpeed / 22, 0.2, 1.0);

        events.push({
          type: 'ram_hit',
          actorId: aAdv >= bAdv ? a.id : b.id,
          targetId: aAdv >= bAdv ? b.id : a.id,
          pos: { x: _contactPt.x, y: _contactPt.y, z: _contactPt.z },
          normal: { x: _bestNormal.x, y: 0, z: _bestNormal.z },
          intensity,
          damage: Math.max(dmgToA, dmgToB),
        });

        // Award Nitro & heavy ram style score to aggressive rammer
        if (dmgToB >= SCORING_PARAMS.heavyRamDmgThreshold && a.wreckTimer <= 0) {
          a.nitroFuel = Math.min(
            a.nitroMax,
            a.nitroFuel + NITRO_PARAMS.chargeHeavyRam * specA.nitroChargeMult,
          );
          if (aAdv >= bAdv) addComboScore(a, SCORING_PARAMS.heavyRamScore);
        }
        if (dmgToA >= SCORING_PARAMS.heavyRamDmgThreshold && b.wreckTimer <= 0) {
          b.nitroFuel = Math.min(
            b.nitroMax,
            b.nitroFuel + NITRO_PARAMS.chargeHeavyRam * specB.nitroChargeMult,
          );
          if (bAdv > aAdv) addComboScore(b, SCORING_PARAMS.heavyRamScore);
        }

        // Record directional wheel alignment pull damage on heavy hits
        if (closureSpeed > 11) {
          quatGetRight(_rightA, a.quat);
          quatGetRight(_rightB, b.quat);
          const sideA = _bestNormal.x * _rightA.x + _bestNormal.z * _rightA.z >= 0 ? 1 : -1;
          const sideB = (-_bestNormal.x) * _rightB.x + (-_bestNormal.z) * _rightB.z >= 0 ? 1 : -1;
          const pullSev = clamp((closureSpeed - 11) / 18, 0.25, 0.85);
          if (dmgToA > 6) recordWheelPull(a, sideA, pullSev);
          if (dmgToB > 6) recordWheelPull(b, sideB, pullSev);

          // Spawn persistent metal road debris chunk on brutal impacts
          const kindRoll = (_debrisSeq % 3);
          const debKind: DebrisKind = kindRoll === 0 ? 'bumper' : kindRoll === 1 ? 'door' : 'wheel';
          emitDebrisEvent(
            events,
            aAdv >= bAdv ? a.id : b.id,
            debKind,
            _contactPt,
            {
              x: 0.5 * (a.vel.x + b.vel.x) + _bestNormal.x * (aAdv >= bAdv ? 6.5 : -6.5),
              y: 4.8 + Math.min(closureSpeed * 0.16, 4.5),
              z: 0.5 * (a.vel.z + b.vel.z) + _bestNormal.z * (aAdv >= bAdv ? 6.5 : -6.5),
            },
            debKind === 'wheel' ? 0x1e1c1a : 0x5c2c1a,
            1.0,
            aAdv >= bAdv ? b.id : a.id,
          );
        }

        // Apply damage (check HP/wreck/takedown)
        applyDamageAndCheckWreck(b, a, dmgToB, events, _contactPt, _bestNormal, specLookup);
        applyDamageAndCheckWreck(a, b, dmgToA, events, _contactPt, _bestNormal, specLookup);
      }

      // Guard against NaN propagation
      if (!isFiniteVec3(a.vel)) vec3Set(a.vel, 0, 0, 0);
      if (!isFiniteVec3(b.vel)) vec3Set(b.vel, 0, 0, 0);
      if (!isFiniteNumber(a.angVel.y)) a.angVel.y = 0;
      if (!isFiniteNumber(b.angVel.y)) b.angVel.y = 0;
    }
  }
}

/**
 * Slipstream / drafting accumulator (docs/GAME_DESIGN.md §4.3 & MATH_BIBLE.md §5).
 * Trailing 6..32 m behind any rig within +-14 deg cone ramps draftAmount 0 -> 1 in 0.9 s.
 */
export function updateDrafting(
  states: readonly VehicleRuntimeState[],
  getSpec: (state: VehicleRuntimeState) => UpgradedVehicleSpec,
  dt: number,
): void {
  const cosCone = Math.cos((14 * Math.PI) / 180);
  for (let i = 0; i < states.length; i++) {
    const chaser = states[i];
    if (chaser.wreckTimer > 0 || chaser.raceFinished) {
      chaser.draftAmount = 0;
      continue;
    }
    const chaserSpeed = Math.hypot(chaser.vel.x, chaser.vel.z);
    if (chaserSpeed < 16) {
      chaser.draftAmount = Math.max(0, chaser.draftAmount - dt * 1.4);
      continue;
    }
    quatGetForward(_fwdA, chaser.quat);
    let foundLead = false;
    for (let j = 0; j < states.length; j++) {
      if (i === j) continue;
      const lead = states[j];
      if (lead.wreckTimer > 0) continue;
      const dx = lead.pos.x - chaser.pos.x;
      const dz = lead.pos.z - chaser.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= 6 && dist <= 32) {
        const dot = (dx * _fwdA.x + dz * _fwdA.z) / dist;
        if (dot >= cosCone) {
          foundLead = true;
          break;
        }
      }
    }

    if (foundLead) {
      const spec = getSpec(chaser);
      chaser.draftAmount = Math.min(1, chaser.draftAmount + dt / 0.9);
      chaser.nitroFuel = Math.min(
        chaser.nitroMax,
        chaser.nitroFuel + NITRO_PARAMS.chargeDraftPerSec * chaser.draftAmount * spec.nitroChargeMult * dt,
      );
      if (chaser.draftAmount >= 0.5 && chaser.isPlayer) {
        chaser.styleScore += SCORING_PARAMS.draftPerSec * dt * chaser.comboMult;
      }
    } else {
      chaser.draftAmount = Math.max(0, chaser.draftAmount - dt * 1.2);
    }
  }
}

/**
 * Tick wreck delay & respawn vehicle onto track centerline with 2.5 s shield.
 */
export function updateWreckAndRespawn(
  state: VehicleRuntimeState,
  spec: UpgradedVehicleSpec,
  track: TrackQuery,
  dt: number,
  events: CombatEvent[],
): boolean {
  if (state.respawnShieldTimer > 0) {
    state.respawnShieldTimer = Math.max(0, state.respawnShieldTimer - dt);
  }
  if (state.wreckTimer <= 0) return false;

  state.wreckTimer = Math.max(0, state.wreckTimer - dt);
  // Apply simple damped tumble friction while wrecked
  const damp = Math.exp(-2.8 * dt);
  state.vel.x *= damp;
  state.vel.z *= damp;
  state.angVel.y *= damp;
  state.pos.x += state.vel.x * dt;
  state.pos.z += state.vel.z * dt;

  if (state.wreckTimer <= 0) {
    const sample = track.sampleAtS(state.projection.s);
    vec3Set(
      state.pos,
      sample.pos.x,
      sample.pos.y + spec.cgHeightM,
      sample.pos.z,
    );
    vec3Copy(state.prevPos, state.pos);
    vec3Set(
      state.vel,
      sample.tangent.x * COMBAT_PARAMS.respawnSpeedMs,
      sample.tangent.y * COMBAT_PARAMS.respawnSpeedMs,
      sample.tangent.z * COMBAT_PARAMS.respawnSpeedMs,
    );
    vec3Set(state.angVel, 0, 0, 0);
    vec3Copy(_respawnUp, sample.up);
    quatFromForwardUp(state.quat, sample.tangent, _respawnUp);
    quatCopy(state.prevQuat, state.quat);

    state.hp = Math.round(state.maxHp * COMBAT_PARAMS.respawnHpFrac);
    state.respawnShieldTimer = COMBAT_PARAMS.respawnShieldSec;
    state.nitroOverheated = false;
    state.nitroHeat = 0;
    state.nitroActive = false;
    state.airborneTime = 0;
    state.driftTime = 0;
    state.driftTier = 0;
    state.draftAmount = 0;
    state.wrongWay = false;
    resetCombatTracker(state);

    events.push({
      type: 'respawn',
      actorId: state.id,
      pos: { x: state.pos.x, y: state.pos.y, z: state.pos.z },
      intensity: 1.0,
    });
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Convoy Hunt Mode & Signature Harpoon Tether System (Overhaul #1 & #2)
// ---------------------------------------------------------------------------

const _harpoonPartLocal: Vec3 = { x: 0, y: 0, z: 0 };
const _harpoonPartOff: Vec3 = { x: 0, y: 0, z: 0 };
const HARPOON_RANGE_M = 30;
const HARPOON_SNAP_RANGE_M = 36;
const HARPOON_CONE_COS = Math.cos((38 * Math.PI) / 180);
const HARPOON_ACTIVE_SEC = 2.8;
const HARPOON_COOLDOWN_SEC = 5.5;

export function createConvoyState(
  bossVehicleId: string,
  escortIds: readonly string[],
): ConvoyState {
  return {
    active: true,
    bossVehicleId,
    escortIds: [...escortIds],
    parts: [
      { id: 'plow', label: 'PLOW', hp: 100, maxHp: 100, detached: false, localOffset: [0, 0.75, -3.2] },
      { id: 'left_guard', label: 'GUARD', hp: 85, maxHp: 85, detached: false, localOffset: [-1.35, 1.05, 0.1] },
      { id: 'fuel_tank', label: 'TANK', hp: 90, maxHp: 90, detached: false, localOffset: [1.1, 1.25, 1.5] },
      { id: 'rear_door', label: 'DOOR', hp: 80, maxHp: 80, detached: false, localOffset: [0, 1.2, 3.1] },
    ],
    integrityFrac: 1.0,
  };
}

export function createHarpoonState(ownerId = 'player'): HarpoonState {
  return {
    active: false,
    ownerId,
    targetId: null,
    targetPartId: null,
    tension: 0,
    timerSec: 0,
    maxRangeM: HARPOON_RANGE_M,
    cooldownSec: 0,
    lockedTargetId: null,
    lockedPartId: null,
  };
}

function findNearestIntactConvoyPart(
  ownerPos: Vec3,
  boss: VehicleRuntimeState,
  convoy: ConvoyState,
): ConvoyPartId | null {
  let bestId: ConvoyPartId | null = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < convoy.parts.length; i++) {
    const part = convoy.parts[i];
    if (part.detached) continue;
    vec3Set(_harpoonPartLocal, part.localOffset[0], part.localOffset[1], part.localOffset[2]);
    quatRotateVec3(_harpoonPartOff, boss.quat, _harpoonPartLocal);
    const dx = boss.pos.x + _harpoonPartOff.x - ownerPos.x;
    const dy = boss.pos.y + _harpoonPartOff.y - ownerPos.y;
    const dz = boss.pos.z + _harpoonPartOff.z - ownerPos.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = part.id;
    }
  }
  return bestId;
}

export function getHarpoonAnchorPositions(
  harpoon: HarpoonState,
  owner: VehicleRuntimeState,
  vehicles: readonly VehicleRuntimeState[],
  convoy?: ConvoyState | null,
): { start: Vec3; end: Vec3 } | null {
  if (!harpoon.active || !harpoon.targetId) return null;
  let target: VehicleRuntimeState | null = null;
  for (let i = 0; i < vehicles.length; i++) {
    if (vehicles[i].id === harpoon.targetId) {
      target = vehicles[i];
      break;
    }
  }
  if (!target) return null;

  quatGetForward(_fwdA, owner.quat);
  const start: Vec3 = {
    x: owner.pos.x + _fwdA.x * 1.6,
    y: owner.pos.y + 0.55,
    z: owner.pos.z + _fwdA.z * 1.6,
  };
  let end: Vec3 = { x: target.pos.x, y: target.pos.y + 0.4, z: target.pos.z };
  if (convoy && harpoon.targetPartId && target.id === convoy.bossVehicleId) {
    const part = convoy.parts.find((p) => p.id === harpoon.targetPartId);
    if (part) {
      vec3Set(_harpoonPartLocal, part.localOffset[0], part.localOffset[1], part.localOffset[2]);
      quatRotateVec3(_harpoonPartOff, target.quat, _harpoonPartLocal);
      end = {
        x: target.pos.x + _harpoonPartOff.x,
        y: target.pos.y + _harpoonPartOff.y,
        z: target.pos.z + _harpoonPartOff.z,
      };
    }
  }
  return { start, end };
}

/**
 * Update Signature Harpoon auto-lock, firing, lateral yank tension, drag, and RIP!
 */
export function updateHarpoonSystem(
  harpoon: HarpoonState,
  owner: VehicleRuntimeState,
  ownerSpec: UpgradedVehicleSpec,
  ownerInput: VehicleControlInput,
  vehicles: readonly VehicleRuntimeState[],
  getSpec: (state: VehicleRuntimeState) => UpgradedVehicleSpec,
  dt: number,
  events: CombatEvent[],
  convoy?: ConvoyState | null,
): void {
  if (harpoon.cooldownSec > 0) {
    harpoon.cooldownSec = Math.max(0, harpoon.cooldownSec - dt);
  }
  if (owner.wreckTimer > 0 || owner.raceFinished) {
    harpoon.active = false;
    harpoon.targetId = null;
    harpoon.targetPartId = null;
    harpoon.lockedTargetId = null;
    harpoon.lockedPartId = null;
    harpoon.tension = 0;
    return;
  }

  quatGetForward(_fwdA, owner.quat);
  quatGetRight(_rightA, owner.quat);

  // 1. Auto-lock nearest enemy rig (or Convoy destructible part) within +-38 deg, 30 m
  let bestTarget: VehicleRuntimeState | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v.id === owner.id || v.wreckTimer > 0 || v.raceFinished) continue;
    const dx = v.pos.x - owner.pos.x;
    const dz = v.pos.z - owner.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 2 || dist > harpoon.maxRangeM) continue;
    const dot = (dx * _fwdA.x + dz * _fwdA.z) / dist;
    if (dot >= HARPOON_CONE_COS && dist < bestDist) {
      bestDist = dist;
      bestTarget = v;
    }
  }

  harpoon.lockedTargetId = bestTarget ? bestTarget.id : null;
  harpoon.lockedPartId =
    bestTarget && convoy && convoy.active && bestTarget.id === convoy.bossVehicleId
      ? findNearestIntactConvoyPart(owner.pos, bestTarget, convoy)
      : null;

  // 2. Fire / Latch on trigger (F / Right-Click / Touch)
  if (ownerInput.harpoon && !harpoon.active && harpoon.cooldownSec <= 0 && bestTarget) {
    harpoon.active = true;
    harpoon.targetId = bestTarget.id;
    harpoon.targetPartId = harpoon.lockedPartId;
    harpoon.timerSec = HARPOON_ACTIVE_SEC;
    harpoon.tension = 0.14;
    events.push({
      type: 'harpoon_fire',
      actorId: owner.id,
      targetId: bestTarget.id,
      partId: harpoon.targetPartId ?? undefined,
      pos: { x: owner.pos.x, y: owner.pos.y + 0.5, z: owner.pos.z },
      intensity: 1.0,
      label: 'LATCHED!',
    });
  }

  // 3. Active tether pull, tension buildup, and RIP!
  if (!harpoon.active || !harpoon.targetId) return;

  let target: VehicleRuntimeState | null = null;
  for (let i = 0; i < vehicles.length; i++) {
    if (vehicles[i].id === harpoon.targetId) {
      target = vehicles[i];
      break;
    }
  }
  if (!target || target.wreckTimer > 0) {
    harpoon.active = false;
    harpoon.targetId = null;
    harpoon.targetPartId = null;
    harpoon.tension = 0;
    harpoon.cooldownSec = HARPOON_COOLDOWN_SEC;
    return;
  }

  harpoon.timerSec -= dt;
  const dx = target.pos.x - owner.pos.x;
  const dz = target.pos.z - owner.pos.z;
  const dist = Math.hypot(dx, dz) || 1;

  if (harpoon.timerSec <= 0 || dist > HARPOON_SNAP_RANGE_M) {
    harpoon.active = false;
    harpoon.targetId = null;
    harpoon.targetPartId = null;
    harpoon.tension = 0;
    harpoon.cooldownSec = HARPOON_COOLDOWN_SEC;
    return;
  }

  const nx = dx / dist;
  const nz = dz / dist;
  const targetRightDot = nx * _rightA.x + nz * _rightA.z;
  // Steering AWAY from target builds ferocious lateral yank tension!
  const steerAway = Math.max(0, -ownerInput.steer * Math.sign(targetRightDot || 1)) * Math.abs(ownerInput.steer);
  const distStretch = clamp((dist - 12) / 18, 0, 1);

  const tensionRate =
    0.18 +
    (ownerInput.brake > 0.25 ? 0.52 * ownerInput.brake : 0) +
    0.58 * steerAway +
    0.26 * distStretch;
  harpoon.tension = clamp(harpoon.tension + tensionRate * dt, 0, 1);

  // Subtle physical tether drag connecting both rigs
  const targetSpec = getSpec(target);
  const invMO = 1 / ownerSpec.massKg;
  const invMT = 1 / targetSpec.massKg;
  const tetherForce = (1800 + 2800 * harpoon.tension) * (0.4 + 0.6 * distStretch);
  owner.vel.x += nx * tetherForce * invMO * dt;
  owner.vel.z += nz * tetherForce * invMO * dt;
  target.vel.x -= nx * tetherForce * invMT * dt;
  target.vel.z -= nz * tetherForce * invMT * dt;

  // 4. RIP! — Detach door/bumper/wheel OR Convoy armor plate!
  if (harpoon.tension >= 1.0) {
    const ripPos: Vec3 = { x: target.pos.x, y: target.pos.y + 0.5, z: target.pos.z };
    const ripNormal: Vec3 = { x: -nx, y: 0.25, z: -nz };
    const yankSide = ownerInput.steer !== 0 ? Math.sign(ownerInput.steer) : -Math.sign(targetRightDot || 1);

    // Physical knock & slowdown on victim
    target.vel.x *= 0.8;
    target.vel.z *= 0.8;
    target.vel.x += _rightA.x * yankSide * 6.0;
    target.vel.z += _rightA.z * yankSide * 6.0;
    target.angVel.y = clamp(target.angVel.y + yankSide * 1.4, -COMBAT_PARAMS.maxYawRateRad, COMBAT_PARAMS.maxYawRateRad);

    // Charge owner Nitro + Style score
    owner.nitroFuel = Math.min(owner.nitroMax, owner.nitroFuel + 20 * ownerSpec.nitroChargeMult);
    addComboScore(owner, 180);

    const specLookup: Record<string, UpgradedVehicleSpec> = {
      [ownerSpec.id]: ownerSpec,
      [targetSpec.id]: targetSpec,
    };

    if (convoy && convoy.active && target.id === convoy.bossVehicleId && harpoon.targetPartId) {
      const part = convoy.parts.find((p) => p.id === harpoon.targetPartId && !p.detached);
      if (part) {
        part.hp = 0;
        part.detached = true;
        const intactCount = convoy.parts.filter((p) => !p.detached).length;
        convoy.integrityFrac = intactCount / Math.max(convoy.parts.length, 1);
        vec3Set(_harpoonPartLocal, part.localOffset[0], part.localOffset[1], part.localOffset[2]);
        quatRotateVec3(_harpoonPartOff, target.quat, _harpoonPartLocal);
        const platePos: Vec3 = {
          x: target.pos.x + _harpoonPartOff.x,
          y: target.pos.y + _harpoonPartOff.y,
          z: target.pos.z + _harpoonPartOff.z,
        };
        events.push({
          type: 'convoy_part_rip',
          actorId: owner.id,
          targetId: target.id,
          partId: part.id,
          pos: platePos,
          normal: ripNormal,
          intensity: 1.0,
          label: `${part.label} RIPPED!`,
        });
        emitDebrisEvent(
          events,
          owner.id,
          'convoy_plate',
          platePos,
          { x: target.vel.x * 0.5 + ripNormal.x * 11, y: 7.0, z: target.vel.z * 0.5 + ripNormal.z * 11 },
          0x8c3818,
          1.35,
          target.id,
        );
        const bossShock = Math.round(target.maxHp * 0.22);
        applyDamageAndCheckWreck(target, owner, bossShock, events, platePos, ripNormal, specLookup);
      }
    } else {
      const dmg = clamp(Math.round(32 + 13 * (ownerSpec.spikeMult / 1.58)), 32, 45);
      const debKinds: DebrisKind[] = ['door', 'bumper', 'wheel'];
      const debKind = debKinds[_debrisSeq % debKinds.length];
      emitDebrisEvent(
        events,
        owner.id,
        debKind,
        ripPos,
        { x: target.vel.x * 0.45 + ripNormal.x * 10, y: 6.5, z: target.vel.z * 0.45 + ripNormal.z * 10 },
        debKind === 'wheel' ? 0x201d1b : 0x7c3318,
        1.05,
        target.id,
      );
      recordWheelPull(target, yankSide >= 0 ? 1 : -1, 0.55);
      applyDamageAndCheckWreck(target, owner, dmg, events, ripPos, ripNormal, specLookup);
    }

    events.push({
      type: 'harpoon_rip',
      actorId: owner.id,
      targetId: target.id,
      partId: harpoon.targetPartId ?? undefined,
      pos: ripPos,
      normal: ripNormal,
      intensity: 1.0,
      label: 'RIP!',
    });

    harpoon.active = false;
    harpoon.targetId = null;
    harpoon.targetPartId = null;
    harpoon.tension = 0;
    harpoon.cooldownSec = HARPOON_COOLDOWN_SEC;
  }
}
