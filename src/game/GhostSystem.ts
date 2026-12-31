/**
 * SCORCHLINE — Delta-Encoded 10 Hz Time-Trial Ghost System
 * Compact base64 binary serialization (~4-8 KB per 3-minute ghost)
 * matching docs/SPEC_SHEET.md §6.1 & docs/PROGRESSION_ECONOMY.md §7.
 */

import { angleDiff, clamp, lerp, quatGetYaw } from '../core/math';
import type {
  GhostData,
  GhostSample,
  QuatTuple,
  TrackQuery,
  VehicleId,
  Vec3,
} from '../core/types';

export const GHOST_SAMPLE_RATE_HZ = 10;
const GHOST_INTERVAL_SEC = 1 / GHOST_SAMPLE_RATE_HZ;
const MAGIC_0 = 0x53; // 'S'
const MAGIC_1 = 0x4c; // 'L'
const FORMAT_VERSION = 1;
const POS_SCALE = 10; // 0.1 m quantization
const YAW_SCALE = 100; // 0.01 rad quantization
const HEADER_BYTES = 24; // 4 byte magic/ver/hz + 4 byte count + 4x int32 origin [x0,y0,z0,yaw0]
const FRAME_BYTES = 8; // 4x int16 delta [dx, dy, dz, dyaw]

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array | null {
  if (!base64 || typeof base64 !== 'string') return null;
  try {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export class GhostRecorder {
  private readonly routeId: string;
  private readonly vehicleId: VehicleId;
  private readonly samples: GhostSample[] = [];
  private nextSampleTime = 0;

  constructor(routeId: string, vehicleId: VehicleId) {
    this.routeId = routeId;
    this.vehicleId = vehicleId;
  }

  reset(): void {
    this.samples.length = 0;
    this.nextSampleTime = 0;
  }

  record(timeSec: number, pos: Vec3, quat: QuatTuple): void {
    if (timeSec + 1e-6 < this.nextSampleTime) return;
    this.samples.push({
      timeSec,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      yawRad: quatGetYaw(quat),
    });
    this.nextSampleTime = timeSec + GHOST_INTERVAL_SEC;
  }

  finish(totalTimeSec: number): GhostData {
    return {
      routeId: this.routeId,
      vehicleId: this.vehicleId,
      sampleRateHz: GHOST_SAMPLE_RATE_HZ,
      totalTimeSec,
      samples: this.samples.slice(),
    };
  }
}

export function encodeGhostToBase64(ghost: GhostData): string {
  const count = ghost.samples.length;
  if (count === 0) return '';

  const buffer = new ArrayBuffer(HEADER_BYTES + Math.max(0, count - 1) * FRAME_BYTES);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  view.setUint8(0, MAGIC_0);
  view.setUint8(1, MAGIC_1);
  view.setUint8(2, FORMAT_VERSION);
  view.setUint8(3, Math.round(clamp(ghost.sampleRateHz, 1, 60)));
  view.setUint32(4, count, true);

  const first = ghost.samples[0]!;
  let prevX = Math.round(first.x * POS_SCALE);
  let prevY = Math.round(first.y * POS_SCALE);
  let prevZ = Math.round(first.z * POS_SCALE);
  let prevYaw = Math.round(first.yawRad * YAW_SCALE);

  view.setInt32(8, prevX, true);
  view.setInt32(12, prevY, true);
  view.setInt32(16, prevZ, true);
  view.setInt32(20, prevYaw, true);

  for (let i = 1; i < count; i++) {
    const s = ghost.samples[i]!;
    const qx = Math.round(s.x * POS_SCALE);
    const qy = Math.round(s.y * POS_SCALE);
    const qz = Math.round(s.z * POS_SCALE);
    const qYaw = Math.round(s.yawRad * YAW_SCALE);

    const dx = Math.round(clamp(qx - prevX, -32767, 32767));
    const dy = Math.round(clamp(qy - prevY, -32767, 32767));
    const dz = Math.round(clamp(qz - prevZ, -32767, 32767));
    const rawDeltaYaw = angleDiff(prevYaw / YAW_SCALE, qYaw / YAW_SCALE) * YAW_SCALE;
    const dYaw = Math.round(clamp(rawDeltaYaw, -32767, 32767));

    const off = HEADER_BYTES + (i - 1) * FRAME_BYTES;
    view.setInt16(off, dx, true);
    view.setInt16(off + 2, dy, true);
    view.setInt16(off + 4, dz, true);
    view.setInt16(off + 6, dYaw, true);

    prevX += dx;
    prevY += dy;
    prevZ += dz;
    prevYaw += dYaw;
  }

  return bytesToBase64(bytes);
}

export function decodeGhostFromBase64(
  base64: string,
  routeId: string,
  vehicleId: VehicleId,
): GhostData | null {
  const bytes = base64ToBytes(base64);
  if (!bytes || bytes.length < HEADER_BYTES) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    view.getUint8(0) !== MAGIC_0 ||
    view.getUint8(1) !== MAGIC_1 ||
    view.getUint8(2) !== FORMAT_VERSION
  ) {
    return null;
  }

  const hz = view.getUint8(3);
  const count = view.getUint32(4, true);
  if (hz < 1 || hz > 60 || count === 0) return null;
  const expectedLen = HEADER_BYTES + Math.max(0, count - 1) * FRAME_BYTES;
  if (bytes.length < expectedLen) return null;

  const dt = 1 / hz;
  let qx = view.getInt32(8, true);
  let qy = view.getInt32(12, true);
  let qz = view.getInt32(16, true);
  let qYaw = view.getInt32(20, true);

  const samples: GhostSample[] = [
    {
      timeSec: 0,
      x: qx / POS_SCALE,
      y: qy / POS_SCALE,
      z: qz / POS_SCALE,
      yawRad: qYaw / YAW_SCALE,
    },
  ];

  for (let i = 1; i < count; i++) {
    const off = HEADER_BYTES + (i - 1) * FRAME_BYTES;
    qx += view.getInt16(off, true);
    qy += view.getInt16(off + 2, true);
    qz += view.getInt16(off + 4, true);
    qYaw += view.getInt16(off + 6, true);
    samples.push({
      timeSec: i * dt,
      x: qx / POS_SCALE,
      y: qy / POS_SCALE,
      z: qz / POS_SCALE,
      yawRad: qYaw / YAW_SCALE,
    });
  }

  return {
    routeId,
    vehicleId,
    sampleRateHz: hz,
    totalTimeSec: (count - 1) * dt,
    samples,
  };
}

export function sampleGhostAtTime(
  ghost: GhostData,
  timeSec: number,
  out?: { x: number; y: number; z: number; yawRad: number },
): { x: number; y: number; z: number; yawRad: number } {
  const result = out ?? { x: 0, y: 0, z: 0, yawRad: 0 };
  const samples = ghost.samples;
  if (samples.length === 0) return result;
  if (timeSec <= 0 || samples.length === 1) {
    const s0 = samples[0]!;
    result.x = s0.x;
    result.y = s0.y;
    result.z = s0.z;
    result.yawRad = s0.yawRad;
    return result;
  }
  const fIdx = timeSec * ghost.sampleRateHz;
  const idx = Math.floor(fIdx);
  if (idx >= samples.length - 1) {
    const last = samples[samples.length - 1]!;
    result.x = last.x;
    result.y = last.y;
    result.z = last.z;
    result.yawRad = last.yawRad;
    return result;
  }
  const a = samples[idx]!;
  const b = samples[idx + 1]!;
  const t = clamp(fIdx - idx, 0, 1);
  result.x = lerp(a.x, b.x, t);
  result.y = lerp(a.y, b.y, t);
  result.z = lerp(a.z, b.z, t);
  result.yawRad = a.yawRad + angleDiff(a.yawRad, b.yawRad) * t;
  return result;
}

/**
 * Generates a deterministic Developer Target Ghost riding the spline centerline
 * at Silver pace (`1.08 * laps * targetLapTime`) when no Personal Best exists yet.
 */
export function createSyntheticTargetGhost(
  track: TrackQuery,
  vehicleId: VehicleId,
  laps: number,
  totalTimeSec: number,
): GhostData {
  const samples: GhostSample[] = [];
  const totalDist = track.totalLength * Math.max(1, laps);
  const count = Math.max(2, Math.floor(totalTimeSec * GHOST_SAMPLE_RATE_HZ));
  for (let i = 0; i <= count; i++) {
    const timeSec = i * GHOST_INTERVAL_SEC;
    const frac = clamp(timeSec / Math.max(0.001, totalTimeSec), 0, 1);
    const s = frac * totalDist;
    const sample = track.sampleAtS(s);
    samples.push({
      timeSec,
      x: sample.pos.x,
      y: sample.pos.y,
      z: sample.pos.z,
      yawRad: Math.atan2(-sample.tangent.x, -sample.tangent.z),
    });
  }
  return {
    routeId: track.routeId,
    vehicleId,
    sampleRateHz: GHOST_SAMPLE_RATE_HZ,
    totalTimeSec,
    samples,
  };
}
