/**
 * SCORCHLINE — Dynamic Combat-Racing Camera Rig (Soul & Junkyard Overhaul)
 *
 * Implements:
 *   - 4 race camera modes (`chase`, `close`, `hood`, `cinematic`) + interactive `garage` orbit
 *   - Lower, meaner, road-hugging chase framing (height ~1.75m, dist ~5.6m)
 *   - Aggressive FOV kick (66° base → 94° under Nitro, clamped horizontal FOV <= 105°)
 *   - Stronger road-rush & trauma-based micro-shake (honors `reducedShake` at 25%)
 *   - Hitstop / takedown slow-mo pulse + mini-orbit burst
 *   - Low-angle sweeping Warlord Entrance cutscene helper (`updateWarlordIntro`)
 *   - Track boundary & terrain elevation pullback + crisp look-back (`B` / `Tab`)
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
  // Lower, closer, meaner Fury-Road chase framing!
  chase: {
    offsetX: 0,
    offsetY: 1.78,
    offsetZ: 5.55,
    lookAheadM: 12.0,
    lookHeightM: 0.92,
    baseFov: 66,
    yawStiffness: 10.5,
    posStiffness: 15.5,
  },
  close: {
    offsetX: 0,
    offsetY: 1.48,
    offsetZ: 4.35,
    lookAheadM: 14.0,
    lookHeightM: 0.85,
    baseFov: 70,
    yawStiffness: 13.0,
    posStiffness: 18.0,
  },
  hood: {
    offsetX: 0,
    offsetY: 1.24,
    offsetZ: -0.46,
    lookAheadM: 30.0,
    lookHeightM: 0.82,
    baseFov: 74,
    yawStiffness: 28.0,
    posStiffness: 35.0,
  },
  cinematic: {
    offsetX: 2.6,
    offsetY: 2.2,
    offsetZ: 6.4,
    lookAheadM: 9.5,
    lookHeightM: 0.9,
    baseFov: 58,
    yawStiffness: 5.8,
    posStiffness: 9.0,
  },
};

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = 'chase';
  private garageActive = false;
  private reducedShake = false;

  private currentPos = new THREE.Vector3(0, 3, 8);
  private currentLook = new THREE.Vector3(0, 0.9, 0);
  private smoothedFwd = new THREE.Vector3(0, 0, -1);
  private currentFov = 66;
  private initialized = false;
  private elapsedSec = 0;

  private trauma = 0;
  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private slowMoScale = 1.0;
  private takedownOrbitTimer = 0;

  // Interactive dusk scrapyard heroic 3/4 stance orbit state
  private garageYaw = 0.72;
  private garagePitch = 0.14;
  private garageDistance = 6.35;
  private garageTargetYaw = 0.72;
  private garageTargetPitch = 0.14;
  private garageTargetDist = 6.35;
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
      this.garageTargetDist = 6.3;
      this.garageTargetPitch = 0.14;
    } else {
      this.initialized = false;
    }
  }

  public orbitGarage(deltaYawRad: number, deltaPitchRad: number): void {
    this.garageTargetYaw -= deltaYawRad;
    this.garageTargetPitch = clamp(this.garageTargetPitch + deltaPitchRad, 0.06, 0.68);
    this.garageAutoSpin = false;
  }

  public zoomGarage(deltaDist: number): void {
    this.garageTargetDist = clamp(this.garageTargetDist + deltaDist, 4.0, 10.6);
  }

  public resetSnap(): void {
    this.initialized = false;
  }

  public addTrauma(amount: number): void {
    const scale = this.reducedShake ? 0.25 : 1.0;
    this.trauma = clamp(this.trauma + amount * scale, 0, 1);
  }

  public triggerHitstop(durationSec: number): void {
    const mult = this.reducedShake ? 0.25 : 1.0;
    this.hitstopTimer = Math.max(this.hitstopTimer, durationSec * mult);
  }

  public triggerTakedown(): void {
    this.triggerHitstop(0.065);
    this.slowMoTimer = this.reducedShake ? 0.1 : 0.28;
    this.slowMoScale = this.reducedShake ? 0.72 : 0.36;
    this.takedownOrbitTimer = this.reducedShake ? 0.0 : 0.95;
    this.addTrauma(0.75);
  }

  public consumeTimeCue(rawDt: number): TakedownCue {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      return { active: true, timeScale: 0, hitstopFrozen: true };
    }
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
      const t = clamp(this.slowMoTimer / 0.28, 0, 1);
      return { active: true, timeScale: lerp(1.0, this.slowMoScale, t), hitstopFrozen: false };
    }
    return { active: false, timeScale: 1.0, hitstopFrozen: false };
  }

  /** Clamp vertical FOV so horizontal FOV never exceeds 105° on ultrawide displays. */
  private applyFovSafe(targetVerticalFovDeg: number, dt: number): void {
    const aspect = Math.max(this.camera.aspect || 16 / 9, 0.5);
    const maxHorizRad = (105 * Math.PI) / 180;
    const maxVertDeg = (2 * Math.atan(Math.tan(maxHorizRad * 0.5) / aspect) * 180) / Math.PI;
    const clampedTarget = clamp(targetVerticalFovDeg, 42, Math.min(94, maxVertDeg));
    this.currentFov = damp(this.currentFov, clampedTarget, 7.5, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Dramatic low-angle Warlord Entrance cutscene camera swinging across
   * the boss War Rig's front bumper, grille, and tusks!
   */
  public setWarlordIntroFocus(targetPos: Vec3, targetFwd: Vec3, progress01: number, dt = 0.016): void {
    const p = clamp(progress01, 0, 1);
    const ease = p * p * (3 - 2 * p);
    const fx = targetFwd.x;
    const fz = targetFwd.z;
    const fLen = Math.hypot(fx, fz) || 1;
    const nx = fx / fLen;
    const nz = fz / fLen;
    const rx = -nz;
    const rz = nx;

    const sideSwing = lerp(-3.6, 3.2, ease);
    const fwdDist = lerp(6.8, 5.2, ease);
    const height = lerp(0.95, 1.85, ease);

    this.camera.position.set(
      targetPos.x + nx * fwdDist + rx * sideSwing,
      targetPos.y + height,
      targetPos.z + nz * fwdDist + rz * sideSwing,
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(targetPos.x, targetPos.y + 1.05, targetPos.z);
    this.applyFovSafe(lerp(48, 56, ease), dt);
  }

  /** Interactive Night Scrapyard orbit update around origin (or target pos). */
  public updateGarage(dt: number, targetX = 0, targetY = 0.85, targetZ = 0, autoYawSpeed = 0.2): void {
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
    const cy = Math.max(0.45, targetY + sinP * this.garageDistance + 0.25);
    const cz = targetZ + Math.cos(this.garageYaw) * cosP * this.garageDistance;

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(targetX, targetY, targetZ);
    this.applyFovSafe(44, dt);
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

    this._carFwd.set(0, 0, -1).applyQuaternion(this._quat).normalize();
    this._carUp.set(0, 1, 0).applyQuaternion(this._quat).normalize();
    this._carRight.set(1, 0, 0).applyQuaternion(this._quat).normalize();

    const speedHoriz = Math.hypot(target.vel.x, target.vel.z);
    if (speedHoriz > 6.5 && this.mode !== 'hood') {
      this._velDir.set(target.vel.x / speedHoriz, target.vel.y / Math.max(target.speedMs, 1), target.vel.z / speedHoriz);
      this._chaseDir.copy(this._carFwd).lerp(this._velDir, 0.34).normalize();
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
        sideOffset = sweep * 3.4;
        height = 2.0 + Math.cos(this.elapsedSec * 0.31) * 0.5;
        backDist = 6.2 + (target.airborneTime && target.airborneTime > 0.15 ? 2.0 : 0);
      }

      if (this.takedownOrbitTimer > 0 && !lookBack) {
        const orbitAng = (1 - this.takedownOrbitTimer / 0.95) * 0.85;
        sideOffset += Math.sin(orbitAng) * 3.2;
        backDist += 1.2;
        height += 0.55;
      }

      const speedPull = clamp(target.speedMs / 90, 0, 1) * 0.65 + (target.nitroActive ? 0.38 : 0);
      backDist += speedPull * (this.mode === 'close' ? 0.55 : 0.9);

      this._targetPos
        .set(target.pos.x, target.pos.y + height, target.pos.z)
        .addScaledVector(this.smoothedFwd, -backDist * dirSign)
        .addScaledVector(this._carRight, sideOffset * dirSign);

      this._targetLook
        .set(target.pos.x, target.pos.y + preset.lookHeightM, target.pos.z)
        .addScaledVector(this.smoothedFwd, preset.lookAheadM * dirSign);

      if (target.track) {
        this._probeVec.x = this._targetPos.x;
        this._probeVec.y = this._targetPos.y;
        this._probeVec.z = this._targetPos.z;
        const surf = target.track.getTrackSurfaceAt(this._probeVec, target.hintS);
        const minCamY = surf.height + 1.05;
        if (this._targetPos.y < minCamY) {
          this._targetPos.y = minCamY;
        }
        const safeWallHalf = surf.barrierHalfWidthM - 0.85;
        if (Math.abs(surf.lateralOffset) > safeWallHalf && safeWallHalf > 2) {
          const excess = Math.abs(surf.lateralOffset) - safeWallHalf;
          const pullFrac = clamp(excess / 4.5, 0, 0.52);
          this._camToDesired.set(
            this._targetPos.x - target.pos.x,
            this._targetPos.y - (target.pos.y + 1.2),
            this._targetPos.z - target.pos.z,
          );
          this._targetPos.x = target.pos.x + this._camToDesired.x * (1 - pullFrac);
          this._targetPos.z = target.pos.z + this._camToDesired.z * (1 - pullFrac);
          this._targetPos.y += pullFrac * 1.1;
        }
      } else if (this._targetPos.y < target.pos.y + 0.85) {
        this._targetPos.y = target.pos.y + 0.85;
      }

      if (lookBack) {
        this.currentPos.copy(this._targetPos);
        this.currentLook.copy(this._targetLook);
      } else {
        const pk = 1 - Math.exp(-preset.posStiffness * dt);
        this.currentPos.lerp(this._targetPos, pk);
        this.currentLook.lerp(this._targetLook, 1 - Math.exp(-17 * dt));
      }
    }

    // Stronger road-rush & trauma micro-shake (honors reducedShake!)
    this.trauma = Math.max(0, this.trauma - 1.7 * dt);
    const roadRush = this.reducedShake ? 0 : clamp((target.speedMs - 18) / 68, 0, 1) * 0.055 + (target.nitroActive ? 0.065 : 0);
    const shakeSq = this.trauma * this.trauma + roadRush * roadRush * 6.0;
    const t = this.elapsedSec * 41;
    const shakePosX = (Math.sin(t * 1.13) + Math.sin(t * 2.41) * 0.5) * shakeSq * 0.28;
    const shakePosY = (Math.cos(t * 1.57) + Math.sin(t * 3.07) * 0.5) * shakeSq * 0.24;
    const shakeRoll = Math.sin(t * 1.91) * shakeSq * 0.044;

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

    // Aggressive FOV kick: 66° → 94° under speed & nitro!
    const speedFrac = clamp(target.speedMs / 76, 0, 1.15);
    const fovTarget =
      preset.baseFov +
      speedFrac * 14 +
      (target.nitroActive ? 16 : 0) +
      (target.launchBoostActive ? 6 : 0) -
      (target.braking && target.speedMs > 12 ? 3.5 : 0);
    this.applyFovSafe(fovTarget, dt);
  }
}
