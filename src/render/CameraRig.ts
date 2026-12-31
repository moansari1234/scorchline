/**
 * SCORCHLINE — Dynamic Combat-Racing Camera Rig
 *
 * Implements:
 *   - 4 race camera modes (`chase`, `close`, `hood`, `cinematic`) + interactive `garage` orbit
 *   - Velocity-lagging spring-damped yaw follow so drift angles swing visibly in frame
 *   - Dynamic FOV kick (62° base → up to 84°+ under Nitro, clamped horizontal FOV <= 105°)
 *   - Trauma-based smooth micro-shake (honors `reducedShake` setting at 25% intensity!)
 *   - Hitstop / takedown slow-mo cue + mini-orbit burst
 *   - Track boundary & terrain elevation pullback so camera never clips behind walls/ground
 *   - Instant crisp look-back (`B` / `Tab`) snapping behind nose looking +Z
 */

import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/math';
import type { CameraMode, TrackQuery, Vec3 } from '../core/types';

export interface CameraTargetState {
  pos: Vec3;
  vel: Vec3;
  quat: readonly [number, number, number, number];
  speedMs: number;
  nitroActive: boolean;
  braking?: boolean;
  airborneTime?: number;
  launchBoostActive?: boolean;
  track?: TrackQuery;
  hintS?: number;
}

export interface CameraRigConfig {
  mode: CameraMode;
  reducedShake: boolean;
  lookBack: boolean;
}

export interface TakedownCue {
  active: boolean;
  timeScale: number;
  hitstopFrozen: boolean;
}

const MODE_PRESETS: Readonly<
  Record<
    CameraMode,
    {
      offsetX: number;
      offsetY: number;
      offsetZ: number;
      lookAheadM: number;
      lookHeightM: number;
      baseFov: number;
      yawStiffness: number;
      posStiffness: number;
    }
  >
> = {
  chase: {
    offsetX: 0,
    offsetY: 2.7,
    offsetZ: 6.6,
    lookAheadM: 10.5,
    lookHeightM: 1.05,
    baseFov: 62,
    yawStiffness: 9.5,
    posStiffness: 14,
  },
  close: {
    offsetX: 0,
    offsetY: 2.1,
    offsetZ: 4.9,
    lookAheadM: 12.0,
    lookHeightM: 0.9,
    baseFov: 66,
    yawStiffness: 12.0,
    posStiffness: 17,
  },
  hood: {
    offsetX: 0,
    offsetY: 1.32,
    offsetZ: -0.52,
    lookAheadM: 28.0,
    lookHeightM: 0.85,
    baseFov: 70,
    yawStiffness: 28.0,
    posStiffness: 35,
  },
  cinematic: {
    offsetX: 2.8,
    offsetY: 3.1,
    offsetZ: 7.4,
    lookAheadM: 8.5,
    lookHeightM: 1.0,
    baseFov: 56,
    yawStiffness: 5.5,
    posStiffness: 8.5,
  },
};

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = 'chase';
  private garageActive = false;
  private reducedShake = false;

  // Smoothed chase state (zero-alloc scratch objects reused every frame)
  private currentPos = new THREE.Vector3(0, 4, 9);
  private currentLook = new THREE.Vector3(0, 1, 0);
  private smoothedFwd = new THREE.Vector3(0, 0, -1);
  private currentFov = 62;
  private initialized = false;
  private elapsedSec = 0;

  // Trauma shake (SPEC_SHEET & GAME_DESIGN §6.2)
  private trauma = 0;

  // Hitstop & takedown mini-orbit / slow-mo pulse
  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private slowMoScale = 1.0;
  private takedownOrbitTimer = 0;

  // Garage interactive turntable orbit state
  private garageYaw = 0.55;
  private garagePitch = 0.24;
  private garageDistance = 7.4;
  private garageTargetYaw = 0.55;
  private garageTargetPitch = 0.24;
  private garageTargetDist = 7.4;
  private garageAutoSpin = true;

  // Pre-allocated scratch vectors/quats for zero-GC hot loop
  private readonly _quat = new THREE.Quaternion();
  private readonly _targetPos = new THREE.Vector3();
  private readonly _targetLook = new THREE.Vector3();
  private readonly _carFwd = new THREE.Vector3();
  private readonly _carUp = new THREE.Vector3();
  private readonly _carRight = new THREE.Vector3();
  private readonly _velDir = new THREE.Vector3();
  private readonly _chaseDir = new THREE.Vector3();
  private readonly _camToDesired = new THREE.Vector3();
  private readonly _probeVec: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.currentFov = camera.fov;
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
    this.garageActive = false;
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public cycleMode(): CameraMode {
    const order: readonly CameraMode[] = ['chase', 'close', 'hood', 'cinematic'];
    const idx = order.indexOf(this.mode);
    this.mode = order[(idx + 1) % order.length];
    return this.mode;
  }

  public setReducedShake(enabled: boolean): void {
    this.reducedShake = enabled;
  }

  public setGarageMode(active: boolean, autoSpin = true): void {
    this.garageActive = active;
    this.garageAutoSpin = autoSpin;
    if (active) {
      this.garageTargetDist = 7.2;
      this.garageTargetPitch = 0.24;
    } else {
      this.initialized = false;
    }
  }

  public orbitGarage(deltaYawRad: number, deltaPitchRad: number): void {
    this.garageTargetYaw -= deltaYawRad;
    this.garageTargetPitch = clamp(this.garageTargetPitch + deltaPitchRad, 0.08, 0.72);
    this.garageAutoSpin = false;
  }

  public zoomGarage(deltaDist: number): void {
    this.garageTargetDist = clamp(this.garageTargetDist + deltaDist, 4.4, 11.2);
  }

  public resetSnap(): void {
    this.initialized = false;
  }

  /** Add impulse camera shake trauma (`amount` in 0..1). */
  public addTrauma(amount: number): void {
    const scale = this.reducedShake ? 0.25 : 1.0;
    this.trauma = clamp(this.trauma + amount * scale, 0, 1);
  }

  /** Trigger dramatic impact hitstop (`35 ms` heavy ram, `65 ms` takedown). */
  public triggerHitstop(durationSec: number): void {
    const mult = this.reducedShake ? 0.25 : 1.0;
    this.hitstopTimer = Math.max(this.hitstopTimer, durationSec * mult);
  }

  /** Trigger full takedown slow-mo pulse + mini orbit sweep (`180 ms` @ `0.40×`). */
  public triggerTakedown(): void {
    this.triggerHitstop(0.065);
    this.slowMoTimer = this.reducedShake ? 0.1 : 0.26;
    this.slowMoScale = this.reducedShake ? 0.72 : 0.4;
    this.takedownOrbitTimer = this.reducedShake ? 0.0 : 0.9;
    this.addTrauma(0.68);
  }

  /** Advance hitstop / slow-mo timers and return active simulation timeScale. */
  public consumeTimeCue(rawDt: number): TakedownCue {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      return { active: true, timeScale: 0, hitstopFrozen: true };
    }
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
      const t = clamp(this.slowMoTimer / 0.26, 0, 1);
      return { active: true, timeScale: lerp(1.0, this.slowMoScale, t), hitstopFrozen: false };
    }
    return { active: false, timeScale: 1.0, hitstopFrozen: false };
  }

  /** Clamp vertical FOV so horizontal FOV never exceeds 105° on ultrawide displays. */
  private applyFovSafe(targetVerticalFovDeg: number, dt: number): void {
    const aspect = Math.max(this.camera.aspect || 16 / 9, 0.5);
    const maxHorizRad = (105 * Math.PI) / 180;
    const maxVertDeg = (2 * Math.atan(Math.tan(maxHorizRad * 0.5) / aspect) * 180) / Math.PI;
    const clampedTarget = clamp(targetVerticalFovDeg, 45, Math.min(92, maxVertDeg));
    this.currentFov = damp(this.currentFov, clampedTarget, 7.5, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Interactive Garage / Title screen orbit update around origin (or target pos). */
  public updateGarage(dt: number, targetX = 0, targetY = 0.85, targetZ = 0, autoYawSpeed = 0.26): void {
    this.elapsedSec += dt;
    if (this.garageAutoSpin) {
      this.garageTargetYaw += autoYawSpeed * dt;
    }
    this.garageYaw = damp(this.garageYaw, this.garageTargetYaw, 8, dt);
    this.garagePitch = damp(this.garagePitch, this.garageTargetPitch, 8, dt);
    this.garageDistance = damp(this.garageDistance, this.garageTargetDist, 8, dt);

    const cosP = Math.cos(this.garagePitch);
    const sinP = Math.sin(this.garagePitch);
    const cx = targetX + Math.sin(this.garageYaw) * cosP * this.garageDistance;
    const cy = Math.max(0.45, targetY + sinP * this.garageDistance + 0.35);
    const cz = targetZ + Math.cos(this.garageYaw) * cosP * this.garageDistance;

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(targetX, targetY, targetZ);
    this.applyFovSafe(46, dt);
  }

  /** Main race camera update (call once per visual frame after interpolation). */
  public updateRace(dt: number, target: CameraTargetState, lookBack: boolean): void {
    if (this.garageActive) {
      this.updateGarage(dt, target.pos.x, target.pos.y + 0.85, target.pos.z);
      return;
    }

    this.elapsedSec += dt;
    if (this.takedownOrbitTimer > 0) {
      this.takedownOrbitTimer = Math.max(0, this.takedownOrbitTimer - dt);
    }

    const preset = MODE_PRESETS[this.mode];
    this._quat.set(target.quat[0], target.quat[1], target.quat[2], target.quat[3]);

    // Extract car basis (RH Y-up, -Z forward, +X right)
    this._carFwd.set(0, 0, -1).applyQuaternion(this._quat).normalize();
    this._carUp.set(0, 1, 0).applyQuaternion(this._quat).normalize();
    this._carRight.set(1, 0, 0).applyQuaternion(this._quat).normalize();

    // Velocity-blend forward vector so drift angles swing visually across frame!
    const speedHoriz = Math.hypot(target.vel.x, target.vel.z);
    if (speedHoriz > 6.5 && this.mode !== 'hood') {
      this._velDir.set(target.vel.x / speedHoriz, target.vel.y / Math.max(target.speedMs, 1), target.vel.z / speedHoriz);
      this._chaseDir.copy(this._carFwd).lerp(this._velDir, 0.36).normalize();
    } else {
      this._chaseDir.copy(this._carFwd);
    }

    if (!this.initialized) {
      this.smoothedFwd.copy(this._chaseDir);
      this.initialized = true;
    } else if (this.mode === 'hood' || lookBack) {
      this.smoothedFwd.copy(this._carFwd);
    } else {
      const k = 1 - Math.exp(-preset.yawStiffness * dt);
      this.smoothedFwd.lerp(this._chaseDir, k).normalize();
    }

    const dirSign = lookBack && this.mode !== 'hood' ? -1 : 1;

    if (this.mode === 'hood') {
      // Locked solidly to hood/bonnet with zero rubber-banding lag
      this._targetPos
        .set(target.pos.x, target.pos.y, target.pos.z)
        .addScaledVector(this._carUp, preset.offsetY)
        .addScaledVector(this._carFwd, preset.offsetZ);
      this._targetLook
        .set(target.pos.x, target.pos.y, target.pos.z)
        .addScaledVector(this._carUp, preset.lookHeightM)
        .addScaledVector(this._carFwd, preset.lookAheadM * dirSign);
      this.currentPos.copy(this._targetPos);
      this.currentLook.copy(this._targetLook);
    } else {
      let sideOffset = preset.offsetX;
      let backDist = preset.offsetZ;
      let height = preset.offsetY;

      if (this.mode === 'cinematic') {
        const sweep = Math.sin(this.elapsedSec * 0.42);
        sideOffset = sweep * 3.8;
        height = 2.6 + Math.cos(this.elapsedSec * 0.31) * 0.65;
        backDist = 7.1 + (target.airborneTime && target.airborneTime > 0.15 ? 2.2 : 0);
      }

      if (this.takedownOrbitTimer > 0 && !lookBack) {
        const orbitAng = (1 - this.takedownOrbitTimer / 0.9) * 0.85;
        sideOffset += Math.sin(orbitAng) * 3.4;
        backDist += 1.4;
        height += 0.7;
      }

      // Dynamic pull-back slightly with speed & nitro
      const speedPull = clamp(target.speedMs / 95, 0, 1) * 0.75 + (target.nitroActive ? 0.45 : 0);
      backDist += speedPull * (this.mode === 'close' ? 0.65 : 1.0);

      this._targetPos
        .set(target.pos.x, target.pos.y + height, target.pos.z)
        .addScaledVector(this.smoothedFwd, -backDist * dirSign)
        .addScaledVector(this._carRight, sideOffset * dirSign);

      this._targetLook
        .set(target.pos.x, target.pos.y + preset.lookHeightM, target.pos.z)
        .addScaledVector(this.smoothedFwd, preset.lookAheadM * dirSign);

      // Collision pullback: prevent camera from clipping behind track barrier walls or beneath roadbed!
      if (target.track) {
        this._probeVec.x = this._targetPos.x;
        this._probeVec.y = this._targetPos.y;
        this._probeVec.z = this._targetPos.z;
        const surf = target.track.getTrackSurfaceAt(this._probeVec, target.hintS);
        const minCamY = surf.height + 1.15;
        if (this._targetPos.y < minCamY) {
          this._targetPos.y = minCamY;
        }
        const safeWallHalf = surf.barrierHalfWidthM - 0.85;
        if (Math.abs(surf.lateralOffset) > safeWallHalf && safeWallHalf > 2) {
          // Pull smoothly toward car center along camera ray so wall doesn't occlude car
          const excess = Math.abs(surf.lateralOffset) - safeWallHalf;
          const pullFrac = clamp(excess / 4.5, 0, 0.52);
          this._camToDesired.set(
            this._targetPos.x - target.pos.x,
            this._targetPos.y - (target.pos.y + 1.2),
            this._targetPos.z - target.pos.z,
          );
          this._targetPos.x = target.pos.x + this._camToDesired.x * (1 - pullFrac);
          this._targetPos.z = target.pos.z + this._camToDesired.z * (1 - pullFrac);
          this._targetPos.y += pullFrac * 1.15;
        }
      } else if (this._targetPos.y < target.pos.y + 0.9) {
        this._targetPos.y = target.pos.y + 0.9;
      }

      if (lookBack) {
        this.currentPos.copy(this._targetPos);
        this.currentLook.copy(this._targetLook);
      } else {
        const pk = 1 - Math.exp(-preset.posStiffness * dt);
        this.currentPos.lerp(this._targetPos, pk);
        this.currentLook.lerp(this._targetLook, 1 - Math.exp(-16 * dt));
      }
    }

    // Apply trauma-based micro-shake (squared curve feels snappy & physical!)
    this.trauma = Math.max(0, this.trauma - 1.8 * dt);
    const shakeSq = this.trauma * this.trauma;
    const t = this.elapsedSec * 37;
    const shakePosX = (Math.sin(t * 1.13) + Math.sin(t * 2.41) * 0.5) * shakeSq * 0.24;
    const shakePosY = (Math.cos(t * 1.57) + Math.sin(t * 3.07) * 0.5) * shakeSq * 0.2;
    const shakeRoll = Math.sin(t * 1.91) * shakeSq * 0.038;

    this.camera.position.set(
      this.currentPos.x + shakePosX,
      this.currentPos.y + shakePosY,
      this.currentPos.z,
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.currentLook);
    if (Math.abs(shakeRoll) > 1e-4) {
      this.camera.rotation.z += shakeRoll;
    }

    // Dynamic FOV kick: 62° → ~84° with speed, nitro & launch boost, -4° dive on heavy brake!
    const speedFrac = clamp(target.speedMs / 82, 0, 1.1);
    const fovTarget =
      preset.baseFov +
      speedFrac * 10 +
      (target.nitroActive ? 12 : 0) +
      (target.launchBoostActive ? 5 : 0) -
      (target.braking && target.speedMs > 12 ? 3.5 : 0);
    this.applyFovSafe(fovTarget, dt);
  }
}
