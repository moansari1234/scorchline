/**
 * SCORCHLINE — Pure Deterministic Math & Zero-Alloc Vector/Quat Utilities
 * Right-Handed Y-Up, -Z Forward convention (Three.js / glTF 2.0 native).
 */

import type { QuatTuple, Vec3 } from './types';

export const TAU = Math.PI * 2;
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

/** Deterministic Mulberry32 PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic FNV-1a 32-bit string hash. */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Stable route+variant PRNG seed matching docs/MATH_BIBLE.md §10.2. */
export function routeSeed(routeId: string, variantIndex: number): number {
  return (fnv1a32(routeId) ^ Math.imul(variantIndex | 0, 0x9e3779b9)) >>> 0;
}

export function clamp(x: number, min: number, max: number): number {
  return x < min ? min : x > max ? max : x;
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function invLerp(a: number, b: number, x: number): number {
  const d = b - a;
  if (Math.abs(d) < 1e-12) return 0;
  return clamp01((x - a) / d);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = invLerp(edge0, edge1, x);
  return t * t * (3 - 2 * t);
}

/** Frame-rate independent exponential smoothing. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/** Wrap angle in radians into (-PI, PI]. */
export function wrapAngle(rad: number): number {
  let a = (rad + Math.PI) % TAU;
  if (a <= 0) a += TAU;
  return a - Math.PI;
}

/** Shortest signed angular delta from a to b in (-PI, PI]. */
export function angleDiff(a: number, b: number): number {
  return wrapAngle(b - a);
}

export function sign(x: number): number {
  return x > 0 ? 1 : x < 0 ? -1 : 0;
}

export function degToRad(deg: number): number {
  return deg * DEG2RAD;
}

export function radToDeg(rad: number): number {
  return rad * RAD2DEG;
}

export function roundTo(x: number, step: number): number {
  if (step <= 0) return Math.round(x);
  return Math.round(x / step) * step;
}

export function wrapModulo(x: number, length: number): number {
  if (length <= 0) return 0;
  return ((x % length) + length) % length;
}

export function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

export function isFiniteVec3(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

// ---------------------------------------------------------------------------
// Zero-alloc Vec3 helpers (all mutate `out` and return `out`)
// ---------------------------------------------------------------------------

export function vec3Create(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function vec3Set(out: Vec3, x: number, y: number, z: number): Vec3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function vec3Copy(out: Vec3, a: Vec3): Vec3 {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

export function vec3Add(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  out.x = a.x + b.x;
  out.y = a.y + b.y;
  out.z = a.z + b.z;
  return out;
}

export function vec3Sub(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  out.x = a.x - b.x;
  out.y = a.y - b.y;
  out.z = a.z - b.z;
  return out;
}

export function vec3Scale(out: Vec3, a: Vec3, s: number): Vec3 {
  out.x = a.x * s;
  out.y = a.y * s;
  out.z = a.z * s;
  return out;
}

export function vec3AddScaled(out: Vec3, a: Vec3, b: Vec3, s: number): Vec3 {
  out.x = a.x + b.x * s;
  out.y = a.y + b.y * s;
  out.z = a.z + b.z * s;
  return out;
}

export function vec3Dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vec3Cross(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  const ax = a.x;
  const ay = a.y;
  const az = a.z;
  const bx = b.x;
  const by = b.y;
  const bz = b.z;
  out.x = ay * bz - az * by;
  out.y = az * bx - ax * bz;
  out.z = ax * by - ay * bx;
  return out;
}

export function vec3LengthSq(a: Vec3): number {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

export function vec3Length(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

export function vec3DistSq(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function vec3Dist(a: Vec3, b: Vec3): number {
  return Math.sqrt(vec3DistSq(a, b));
}

export function vec3Normalize(out: Vec3, a: Vec3, fallbackY = 1): Vec3 {
  const len = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  if (len > 1e-8) {
    const inv = 1 / len;
    out.x = a.x * inv;
    out.y = a.y * inv;
    out.z = a.z * inv;
  } else {
    out.x = 0;
    out.y = fallbackY;
    out.z = fallbackY === 0 ? -1 : 0;
  }
  return out;
}

export function vec3Lerp(out: Vec3, a: Vec3, b: Vec3, t: number): Vec3 {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
}

/** Rodrigues rotation of vector `v` around unit axis `axis` by `angleRad`. */
export function vec3RotateAxisAngle(out: Vec3, v: Vec3, axis: Vec3, angleRad: number): Vec3 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const kx = axis.x;
  const ky = axis.y;
  const kz = axis.z;
  const vx = v.x;
  const vy = v.y;
  const vz = v.z;
  const dot = kx * vx + ky * vy + kz * vz;
  const cx = ky * vz - kz * vy;
  const cy = kz * vx - kx * vz;
  const cz = kx * vy - ky * vx;
  const oneMinusC = 1 - c;
  out.x = vx * c + cx * s + kx * dot * oneMinusC;
  out.y = vy * c + cy * s + ky * dot * oneMinusC;
  out.z = vz * c + cz * s + kz * dot * oneMinusC;
  return out;
}

// ---------------------------------------------------------------------------
// Zero-alloc Quaternion helpers ([x, y, z, w], RH Y-up, -Z forward)
// ---------------------------------------------------------------------------

export function quatCreate(): QuatTuple {
  return [0, 0, 0, 1];
}

export function quatIdentity(out: QuatTuple): QuatTuple {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[3] = 1;
  return out;
}

export function quatCopy(out: QuatTuple, q: QuatTuple): QuatTuple {
  out[0] = q[0];
  out[1] = q[1];
  out[2] = q[2];
  out[3] = q[3];
  return out;
}

export function quatNormalize(out: QuatTuple, q: QuatTuple): QuatTuple {
  const len = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
  if (len > 1e-8) {
    const inv = 1 / len;
    out[0] = q[0] * inv;
    out[1] = q[1] * inv;
    out[2] = q[2] * inv;
    out[3] = q[3] * inv;
  } else {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 1;
  }
  return out;
}

export function quatMultiply(out: QuatTuple, a: QuatTuple, b: QuatTuple): QuatTuple {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const aw = a[3];
  const bx = b[0];
  const by = b[1];
  const bz = b[2];
  const bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

export function quatFromAxisAngle(out: QuatTuple, axis: Vec3, angleRad: number): QuatTuple {
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  const len = Math.sqrt(axis.x * axis.x + axis.y * axis.y + axis.z * axis.z);
  if (len < 1e-8) {
    return quatIdentity(out);
  }
  const inv = s / len;
  out[0] = axis.x * inv;
  out[1] = axis.y * inv;
  out[2] = axis.z * inv;
  out[3] = Math.cos(half);
  return out;
}

export function quatFromYawPitchRoll(out: QuatTuple, yawRad: number, pitchRad = 0, rollRad = 0): QuatTuple {
  // Y (yaw) * X (pitch) * Z (roll) intrinsic order
  const cy = Math.cos(yawRad * 0.5);
  const sy = Math.sin(yawRad * 0.5);
  const cx = Math.cos(pitchRad * 0.5);
  const sx = Math.sin(pitchRad * 0.5);
  const cz = Math.cos(rollRad * 0.5);
  const sz = Math.sin(rollRad * 0.5);
  out[0] = cy * sx * cz + sy * cx * sz;
  out[1] = sy * cx * cz - cy * sx * sz;
  out[2] = cy * cx * sz - sy * sx * cz;
  out[3] = cy * cx * cz + sy * sx * sz;
  return quatNormalize(out, out);
}

/**
 * Build quaternion from orthonormal forward (-Z) and up (+Y) unit vectors.
 */
export function quatFromForwardUp(out: QuatTuple, forward: Vec3, up: Vec3): QuatTuple {
  // Right = normalize(forward x up), Back (+Z) = -forward
  const fx = forward.x;
  const fy = forward.y;
  const fz = forward.z;
  let rx = fy * up.z - fz * up.y;
  let ry = fz * up.x - fx * up.z;
  let rz = fx * up.y - fy * up.x;
  const rLen = Math.sqrt(rx * rx + ry * ry + rz * rz);
  if (rLen > 1e-8) {
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;
  } else {
    rx = 1;
    ry = 0;
    rz = 0;
  }
  const bx = -fx;
  const by = -fy;
  const bz = -fz;
  // Re-orthogonalize U = B x R
  const ux = by * rz - bz * ry;
  const uy = bz * rx - bx * rz;
  const uz = bx * ry - by * rx;

  // Rotation matrix columns: [R, U, B]
  const trace = rx + uy + bz;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    out[3] = 0.25 / s;
    out[0] = (uz - by) * s;
    out[1] = (bx - rz) * s;
    out[2] = (ry - ux) * s;
  } else if (rx > uy && rx > bz) {
    const s = 2.0 * Math.sqrt(1.0 + rx - uy - bz);
    out[3] = (uz - by) / s;
    out[0] = 0.25 * s;
    out[1] = (ux + ry) / s;
    out[2] = (bx + rz) / s;
  } else if (uy > bz) {
    const s = 2.0 * Math.sqrt(1.0 + uy - rx - bz);
    out[3] = (bx - rz) / s;
    out[0] = (ux + ry) / s;
    out[1] = 0.25 * s;
    out[2] = (by + uz) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + bz - rx - uy);
    out[3] = (ry - ux) / s;
    out[0] = (bx + rz) / s;
    out[1] = (by + uz) / s;
    out[2] = 0.25 * s;
  }
  return quatNormalize(out, out);
}

export function quatSlerp(out: QuatTuple, a: QuatTuple, b: QuatTuple, t: number): QuatTuple {
  const tt = clamp01(t);
  let bx = b[0];
  let by = b[1];
  let bz = b[2];
  let bw = b[3];
  let cosHalf = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cosHalf < 0) {
    cosHalf = -cosHalf;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (cosHalf >= 0.9995) {
    out[0] = a[0] + (bx - a[0]) * tt;
    out[1] = a[1] + (by - a[1]) * tt;
    out[2] = a[2] + (bz - a[2]) * tt;
    out[3] = a[3] + (bw - a[3]) * tt;
    return quatNormalize(out, out);
  }
  const halfAngle = Math.acos(clamp(cosHalf, -1, 1));
  const sinHalf = Math.sqrt(1 - cosHalf * cosHalf);
  const wa = Math.sin((1 - tt) * halfAngle) / sinHalf;
  const wb = Math.sin(tt * halfAngle) / sinHalf;
  out[0] = a[0] * wa + bx * wb;
  out[1] = a[1] * wa + by * wb;
  out[2] = a[2] * wa + bz * wb;
  out[3] = a[3] * wa + bw * wb;
  return out;
}

export function quatRotateVec3(out: Vec3, q: QuatTuple, v: Vec3): Vec3 {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  const vx = v.x;
  const vy = v.y;
  const vz = v.z;
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out.x = vx + qw * tx + (qy * tz - qz * ty);
  out.y = vy + qw * ty + (qz * tx - qx * tz);
  out.z = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

/** Local forward axis (-Z) transformed into world space. */
export function quatGetForward(out: Vec3, q: QuatTuple): Vec3 {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  out.x = -(2 * (qx * qz + qw * qy));
  out.y = -(2 * (qy * qz - qw * qx));
  out.z = -(1 - 2 * (qx * qx + qy * qy));
  return out;
}

/** Local right axis (+X) transformed into world space. */
export function quatGetRight(out: Vec3, q: QuatTuple): Vec3 {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  out.x = 1 - 2 * (qy * qy + qz * qz);
  out.y = 2 * (qx * qy + qw * qz);
  out.z = 2 * (qx * qz - qw * qy);
  return out;
}

/** Local up axis (+Y) transformed into world space. */
export function quatGetUp(out: Vec3, q: QuatTuple): Vec3 {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  out.x = 2 * (qx * qy - qw * qz);
  out.y = 1 - 2 * (qx * qx + qz * qz);
  out.z = 2 * (qy * qz + qw * qx);
  return out;
}

/** Extract heading yaw around +Y where 0 faces -Z and +yaw turns LEFT (CCW). */
export function quatGetYaw(q: QuatTuple): number {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  const fx = -(2 * (qx * qz + qw * qy));
  const fz = -(1 - 2 * (qx * qx + qy * qy));
  return Math.atan2(-fx, -fz);
}
