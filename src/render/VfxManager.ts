/**
 * SCORCHLINE — Zero-Allocation Pooled VFX & Tire-Skid Decal System
 *
 * Manages:
 *   - GPU Points dust plumes tinted dynamically by SurfaceId (red_dirt, sand, salt_flat,
 *     red_mud, cracked_asphalt, asphalt, concrete, steel_grate, stone_cobble, oil_slick)
 *   - Tire skid / drift mark ribbon ring buffer (256..2048 quads per GraphicsPreset)
 *     laid flush onto banked road surface normals (depthWrite: false, polygonOffset)
 *   - Additive flame/nitro jets & exhaust shift backfire pops
 *   - Velocity-stretched metallic ramming spark quads (InstancedMesh — thick crisp
 *     streaks on ANGLE/DirectX where gl.lineWidth > 1 is unsupported!)
 *   - Tumbling ballistic rust/armor debris shards (InstancedMesh with ground bounce)
 *   - Dark engine smoke & fire plumes scaled automatically to vehicle HP (<50%, <25%, wreck)
 *   - Wreck explosion fireball flash + shockwave burst
 *   - Max 3 pooled dynamic PointLights (zero shader recompiles!)
 *   - Screen-space speed-lines, nitro warp, dust-blind, and directional damage-flash state
 */

import * as THREE from 'three';
import { GRAPHICS_PRESETS, SURFACE_PARAMS } from '../core/constants';
import { clamp, clamp01, damp, lerp } from '../core/math';
import type { GraphicsPreset, SurfaceId, Vec3 } from '../core/types';

export interface ScreenFxState {
  /** 0..1 intensity of radial speed lines overlay (> 210 km/h + nitro ramp). */
  speedLinesIntensity: number;
  /** 0..1 nitro warp bloom/vignette factor. */
  nitroWarpFactor: number;
  /** 0..1 ochre dust-blinding haze factor (sandstorms & rival wake). */
  dustBlindFactor: number;
  /** 0..1 directional crimson impact flash alpha. */
  damageFlashAlpha: number;
  /** Relative screen angle of latest impact hit (radians, 0 = ahead). */
  damageFlashAngleRad: number;
}

export interface WheelVfxSample {
  pos: Vec3;
  normal: Vec3;
  forward: Vec3;
  right: Vec3;
  grounded: boolean;
  slip: number; // 0..1+
  surface: SurfaceId;
  skidWidthM?: number;
}

// ---------------------------------------------------------------------------
// Soft Radial Cloud Particle Texture (Canvas procedural, 0 KB network!)
// ---------------------------------------------------------------------------

function createSoftParticleTexture(): THREE.CanvasTexture | THREE.DataTexture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const t = new THREE.DataTexture(data, 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.32, 'rgba(255, 245, 230, 0.72)');
    g.addColorStop(0.68, 'rgba(255, 230, 200, 0.24)');
    g.addColorStop(1, 'rgba(255, 220, 180, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Custom Shader for Soft Billboards with Per-Particle Color, Size & Alpha
// ---------------------------------------------------------------------------

const PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPos.z, 1.0);
    gl_PointSize = clamp(aSize * (340.0 / dist), 1.0, 128.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    if (vAlpha <= 0.01) discard;
    vec4 tex = texture2D(uMap, gl_PointCoord);
    float alpha = tex.a * vAlpha;
    if (alpha <= 0.01) discard;
    gl_FragColor = vec4(vColor * tex.rgb, alpha);
  }
`;

// ---------------------------------------------------------------------------
// Internal Typed-Array Particle Pool (strictly zero-alloc per frame!)
// ---------------------------------------------------------------------------

interface ParticlePool {
  readonly max: number;
  cursor: number;
  pos: Float32Array;
  vel: Float32Array;
  col: Float32Array;
  size: Float32Array;
  sizeGrow: Float32Array;
  alpha: Float32Array;
  baseAlpha: Float32Array;
  age: Float32Array;
  life: Float32Array;
  drag: Float32Array;
  gravity: Float32Array;
  geom: THREE.BufferGeometry;
  points: THREE.Points;
}

function createParticlePool(
  max: number,
  map: THREE.Texture,
  additive: boolean,
): ParticlePool {
  const pos = new Float32Array(max * 3);
  const vel = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  const size = new Float32Array(max);
  const sizeGrow = new Float32Array(max);
  const alpha = new Float32Array(max);
  const baseAlpha = new Float32Array(max);
  const age = new Float32Array(max);
  const life = new Float32Array(max);
  const drag = new Float32Array(max);
  const gravity = new Float32Array(max);

  // Park unused particles safely off-origin with zero alpha
  for (let i = 0; i < max; i++) {
    age[i] = 1;
    life[i] = 0;
    alpha[i] = 0;
    pos[i * 3 + 1] = -9999;
  }

  const geom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(col, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(size, 1);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(alpha, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  geom.setAttribute('position', posAttr);
  geom.setAttribute('aColor', colAttr);
  geom.setAttribute('aSize', sizeAttr);
  geom.setAttribute('aAlpha', alphaAttr);

  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map } },
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    toneMapped: !additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  points.renderOrder = additive ? 8 : 5;

  return {
    max,
    cursor: 0,
    pos,
    vel,
    col,
    size,
    sizeGrow,
    alpha,
    baseAlpha,
    age,
    life,
    drag,
    gravity,
    geom,
    points,
  };
}

// ---------------------------------------------------------------------------
// Surface dust palette mapping
// ---------------------------------------------------------------------------

function tintDustRGB(surface: SurfaceId, out: [number, number, number]): void {
  switch (surface) {
    case 'red_dirt':
      out[0] = 0.72; out[1] = 0.36; out[2] = 0.2;
      break;
    case 'sand':
      out[0] = 0.84; out[1] = 0.67; out[2] = 0.44;
      break;
    case 'salt_flat':
      out[0] = 0.9; out[1] = 0.87; out[2] = 0.82;
      break;
    case 'red_mud':
      out[0] = 0.5; out[1] = 0.22; out[2] = 0.14;
      break;
    case 'cracked_asphalt':
      out[0] = 0.56; out[1] = 0.48; out[2] = 0.4;
      break;
    case 'concrete':
      out[0] = 0.68; out[1] = 0.64; out[2] = 0.58;
      break;
    case 'stone_cobble':
      out[0] = 0.62; out[1] = 0.54; out[2] = 0.44;
      break;
    default:
      out[0] = 0.45; out[1] = 0.42; out[2] = 0.38;
      break;
  }
}

function tintSkidRGB(surface: SurfaceId, out: [number, number, number]): void {
  switch (surface) {
    case 'salt_flat':
      out[0] = 0.55; out[1] = 0.52; out[2] = 0.48;
      break;
    case 'red_dirt':
    case 'red_mud':
      out[0] = 0.28; out[1] = 0.12; out[2] = 0.08;
      break;
    case 'sand':
      out[0] = 0.48; out[1] = 0.35; out[2] = 0.21;
      break;
    default:
      out[0] = 0.06; out[1] = 0.055; out[2] = 0.05;
      break;
  }
}

// ---------------------------------------------------------------------------
// VfxManager
// ---------------------------------------------------------------------------

export class VfxManager {
  public readonly group = new THREE.Group();
  private readonly particleTex: THREE.Texture;

  // Smoke & dust pool (alpha blended) + Fire/Nitro additive pool
  private readonly smokePool: ParticlePool;
  private readonly firePool: ParticlePool;
  private activeCap: number;

  // Velocity-stretched metallic spark quads (InstancedMesh)
  private readonly maxSparks = 220;
  private sparkCursor = 0;
  private readonly sparkPos = new Float32Array(220 * 3);
  private readonly sparkVel = new Float32Array(220 * 3);
  private readonly sparkAge = new Float32Array(220);
  private readonly sparkLife = new Float32Array(220);
  private readonly sparkMesh: THREE.InstancedMesh;

  // Tumbling rust/armor debris chunks (InstancedMesh)
  private readonly maxDebris = 96;
  private debrisCursor = 0;
  private readonly debrisPos = new Float32Array(96 * 3);
  private readonly debrisVel = new Float32Array(96 * 3);
  private readonly debrisRot = new Float32Array(96 * 3);
  private readonly debrisAngVel = new Float32Array(96 * 3);
  private readonly debrisScale = new Float32Array(96);
  private readonly debrisFloorY = new Float32Array(96);
  private readonly debrisAge = new Float32Array(96);
  private readonly debrisLife = new Float32Array(96);
  private readonly debrisMesh: THREE.InstancedMesh;

  // Tire skid mark ribbon ring buffer (2048 max quads scaled logically by preset)
  private readonly maxSkidQuads = 2048;
  private skidActiveCap = 1024;
  private skidCursor = 0;
  private readonly skidPos: Float32Array;
  private readonly skidCol: Float32Array;
  private readonly skidGeom: THREE.BufferGeometry;
  private readonly skidMesh: THREE.Mesh;

  // Strictly 3 pooled dynamic PointLights (zero shader recompiles!)
  private readonly flashLights: THREE.PointLight[] = [];
  private readonly flashTimers = new Float32Array(3);
  private readonly flashBaseIntensities = new Float32Array(3);
  private flashCursor = 0;

  // Screen-space FX state exported cleanly to UIManager/CSS
  private readonly screenFx: ScreenFxState = {
    speedLinesIntensity: 0,
    nitroWarpFactor: 0,
    dustBlindFactor: 0,
    damageFlashAlpha: 0,
    damageFlashAngleRad: 0,
  };
  private rawDustBlindTarget = 0;

  // Fast pseudo-random LCG for zero-alloc particle jitter
  private rngState = 0x5c0c11f7;

  // Pre-allocated scratch math objects
  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _vel = new THREE.Vector3();
  private readonly _scale = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler();
  private readonly _upAxis = new THREE.Vector3(0, 1, 0);
  private readonly _rgb: [number, number, number] = [0.7, 0.5, 0.3];

  constructor(preset: GraphicsPreset = 'high') {
    this.group.name = 'VfxManager';
    const cfg = GRAPHICS_PRESETS[preset];
    this.activeCap = cfg.particleCap;
    this.skidActiveCap = cfg.skidQuadCap;

    this.particleTex = createSoftParticleTexture();
    // Allocate max Ultra capacities up-front so preset changes never stall or recompile
    this.smokePool = createParticlePool(1800, this.particleTex, false);
    this.firePool = createParticlePool(800, this.particleTex, true);
    this.group.add(this.smokePool.points, this.firePool.points);

    // Sparks InstancedMesh (HDR elongated additive planes stretched along velocity)
    const sparkGeom = new THREE.PlaneGeometry(0.06, 0.65);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.2, 1.45, 0.55),
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeom, sparkMat, this.maxSparks);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parkAllInstances(this.sparkMesh, this.maxSparks);
    this.sparkAge.fill(1);
    this.group.add(this.sparkMesh);

    // Tumbling rust armor debris shards
    const debrisGeom = new THREE.BoxGeometry(0.26, 0.08, 0.34);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0x6b3f26,
      roughness: 0.78,
      metalness: 0.68,
    });
    this.debrisMesh = new THREE.InstancedMesh(debrisGeom, debrisMat, this.maxDebris);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = false;
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parkAllInstances(this.debrisMesh, this.maxDebris);
    this.debrisAge.fill(1);
    this.group.add(this.debrisMesh);

    // Tire skid / drift ribbon ring buffer (4 vertices, 2 triangles per quad)
    this.skidPos = new Float32Array(this.maxSkidQuads * 4 * 3);
    this.skidCol = new Float32Array(this.maxSkidQuads * 4 * 4);
    const skidIdx = new Uint32Array(this.maxSkidQuads * 6);
    for (let i = 0; i < this.maxSkidQuads; i++) {
      const vi = i * 4;
      const ii = i * 6;
      skidIdx[ii] = vi;
      skidIdx[ii + 1] = vi + 1;
      skidIdx[ii + 2] = vi + 2;
      skidIdx[ii + 3] = vi;
      skidIdx[ii + 4] = vi + 2;
      skidIdx[ii + 5] = vi + 3;
      this.skidPos[vi * 3 + 1] = -9999;
      this.skidPos[(vi + 1) * 3 + 1] = -9999;
      this.skidPos[(vi + 2) * 3 + 1] = -9999;
      this.skidPos[(vi + 3) * 3 + 1] = -9999;
    }
    this.skidGeom = new THREE.BufferGeometry();
    const sPosAttr = new THREE.BufferAttribute(this.skidPos, 3);
    sPosAttr.setUsage(THREE.DynamicDrawUsage);
    const sColAttr = new THREE.BufferAttribute(this.skidCol, 4);
    sColAttr.setUsage(THREE.DynamicDrawUsage);
    this.skidGeom.setAttribute('position', sPosAttr);
    this.skidGeom.setAttribute('color', sColAttr);
    this.skidGeom.setIndex(new THREE.BufferAttribute(skidIdx, 1));

    const skidMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    this.skidMesh = new THREE.Mesh(this.skidGeom, skidMat);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 2;
    this.group.add(this.skidMesh);

    // 3 pooled dynamic flash PointLights
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xff8c28, 0, 22, 1.6);
      l.position.set(0, -9999, 0);
      this.flashLights.push(l);
      this.group.add(l);
    }
  }

  private rand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private randRange(min: number, max: number): number {
    return min + (max - min) * this.rand();
  }

  private parkAllInstances(mesh: THREE.InstancedMesh, count: number): void {
    this._mat.makeScale(0, 0, 0);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, this._mat);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  public setPreset(preset: GraphicsPreset): void {
    const cfg = GRAPHICS_PRESETS[preset];
    this.activeCap = cfg.particleCap;
    this.skidActiveCap = cfg.skidQuadCap;
  }

  public clearAll(): void {
    for (let i = 0; i < this.maxSkidQuads * 4; i++) {
      this.skidPos[i * 3 + 1] = -9999;
      this.skidCol[i * 4 + 3] = 0;
    }
    this.skidGeom.attributes.position.needsUpdate = true;
    this.skidGeom.attributes.color.needsUpdate = true;
    this.skidCursor = 0;

    this.smokePool.age.fill(1);
    this.smokePool.life.fill(0);
    this.smokePool.alpha.fill(0);
    this.firePool.age.fill(1);
    this.firePool.life.fill(0);
    this.firePool.alpha.fill(0);
    this.sparkAge.fill(1);
    this.sparkLife.fill(0);
    this.debrisAge.fill(1);
    this.debrisLife.fill(0);
    this.parkAllInstances(this.sparkMesh, this.maxSparks);
    this.parkAllInstances(this.debrisMesh, this.maxDebris);
    this.screenFx.damageFlashAlpha = 0;
    this.screenFx.dustBlindFactor = 0;
    this.screenFx.nitroWarpFactor = 0;
    this.screenFx.speedLinesIntensity = 0;
  }

  private spawnInPool(
    pool: ParticlePool,
    capOverride: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    size: number,
    sizeGrow: number,
    baseAlpha: number,
    life: number,
    drag: number,
    gravity: number,
  ): void {
    const limit = Math.min(pool.max, capOverride);
    const i = pool.cursor % limit;
    pool.cursor = (i + 1) % limit;

    const i3 = i * 3;
    pool.pos[i3] = x;
    pool.pos[i3 + 1] = y;
    pool.pos[i3 + 2] = z;
    pool.vel[i3] = vx;
    pool.vel[i3 + 1] = vy;
    pool.vel[i3 + 2] = vz;
    pool.col[i3] = r;
    pool.col[i3 + 1] = g;
    pool.col[i3 + 2] = b;
    pool.size[i] = size;
    pool.sizeGrow[i] = sizeGrow;
    pool.baseAlpha[i] = baseAlpha;
    pool.alpha[i] = baseAlpha;
    pool.age[i] = 0;
    pool.life[i] = life;
    pool.drag[i] = drag;
    pool.gravity[i] = gravity;
  }

  /** Emit a terrain-tinted dust plume puff behind a grounded wheel. */
  public emitWheelDust(wheel: WheelVfxSample, speedMs: number, count = 1): void {
    if (!wheel.grounded) return;
    const dustMult = SURFACE_PARAMS[wheel.surface].dustMult;
    if (dustMult <= 0.01) return;
    if (speedMs < 6 && wheel.slip < 0.25) return;

    tintDustRGB(wheel.surface, this._rgb);
    const smokeCap = Math.floor(this.activeCap * 0.72);
    const strength = clamp01((speedMs - 5) / 40 + wheel.slip * 0.85) * clamp(dustMult * 0.45, 0.2, 1.35);

    for (let k = 0; k < count; k++) {
      this.spawnInPool(
        this.smokePool,
        smokeCap,
        wheel.pos.x + this.randRange(-0.22, 0.22),
        wheel.pos.y + 0.14,
        wheel.pos.z + this.randRange(-0.22, 0.22),
        -wheel.forward.x * this.randRange(1.5, 4.5) + this.randRange(-1.4, 1.4),
        this.randRange(0.9, 2.8) * Math.min(strength, 1.1),
        -wheel.forward.z * this.randRange(1.5, 4.5) + this.randRange(-1.4, 1.4),
        this._rgb[0] * this.randRange(0.9, 1.1),
        this._rgb[1] * this.randRange(0.9, 1.1),
        this._rgb[2] * this.randRange(0.9, 1.1),
        this.randRange(0.85, 1.65) * (0.7 + strength * 0.6),
        this.randRange(2.4, 4.2),
        clamp(0.28 + strength * 0.24, 0.15, 0.52),
        this.randRange(0.65, 1.35),
        1.6,
        -0.4,
      );
    }
  }

  /** Stamp a single flush tire skid / drift mark segment along banked road normal. */
  public stampSkidSegment(wheel: WheelVfxSample, prevPos: Vec3, intensity = 0.6): void {
    if (!wheel.grounded || intensity <= 0.08) return;
    const dx = wheel.pos.x - prevPos.x;
    const dz = wheel.pos.z - prevPos.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < 0.06 || distSq > 16) return;

    const halfW = (wheel.skidWidthM ?? 0.3) * 0.5;
    const lift = 0.035;
    const rx = wheel.right.x * halfW;
    const ry = wheel.right.y * halfW;
    const rz = wheel.right.z * halfW;
    const nx = wheel.normal.x * lift;
    const ny = wheel.normal.y * lift;
    const nz = wheel.normal.z * lift;

    const qi = this.skidCursor % this.skidActiveCap;
    this.skidCursor = (qi + 1) % this.skidActiveCap;
    const vBase = qi * 4 * 3;
    const cBase = qi * 4 * 4;

    // Quad vertices: prev-left, prev-right, curr-right, curr-left
    this.skidPos[vBase] = prevPos.x - rx + nx;
    this.skidPos[vBase + 1] = prevPos.y - ry + ny;
    this.skidPos[vBase + 2] = prevPos.z - rz + nz;

    this.skidPos[vBase + 3] = prevPos.x + rx + nx;
    this.skidPos[vBase + 4] = prevPos.y + ry + ny;
    this.skidPos[vBase + 5] = prevPos.z + rz + nz;

    this.skidPos[vBase + 6] = wheel.pos.x + rx + nx;
    this.skidPos[vBase + 7] = wheel.pos.y + ry + ny;
    this.skidPos[vBase + 8] = wheel.pos.z + rz + nz;

    this.skidPos[vBase + 9] = wheel.pos.x - rx + nx;
    this.skidPos[vBase + 10] = wheel.pos.y - ry + ny;
    this.skidPos[vBase + 11] = wheel.pos.z - rz + nz;

    tintSkidRGB(wheel.surface, this._rgb);
    const alpha = clamp(intensity * 0.62, 0.12, 0.66);
    for (let k = 0; k < 4; k++) {
      this.skidCol[cBase + k * 4] = this._rgb[0];
      this.skidCol[cBase + k * 4 + 1] = this._rgb[1];
      this.skidCol[cBase + k * 4 + 2] = this._rgb[2];
      this.skidCol[cBase + k * 4 + 3] = alpha;
    }
    this.skidGeom.attributes.position.needsUpdate = true;
    this.skidGeom.attributes.color.needsUpdate = true;
  }

  /** Emit additive blue-gold/amber Nitro flame jet particles from an exhaust world pos. */
  public emitNitroFlame(pos: Vec3, carBackward: Vec3, intensity = 1): void {
    const fireCap = Math.floor(this.activeCap * 0.42);
    const hot = this.rand() > 0.48;
    this.spawnInPool(
      this.firePool,
      fireCap,
      pos.x + this.randRange(-0.08, 0.08),
      pos.y + this.randRange(-0.06, 0.06),
      pos.z + this.randRange(-0.08, 0.08),
      carBackward.x * this.randRange(12, 24) + this.randRange(-1.2, 1.2),
      carBackward.y * this.randRange(12, 24) + this.randRange(-0.8, 1.0),
      carBackward.z * this.randRange(12, 24) + this.randRange(-1.2, 1.2),
      hot ? 0.55 : 1.0,
      hot ? 0.88 : 0.45,
      hot ? 1.0 : 0.1,
      this.randRange(0.42, 0.82) * intensity,
      -0.8,
      0.85,
      this.randRange(0.08, 0.18),
      3.5,
      0,
    );
  }

  /** Crisp orange-white exhaust backfire pop on gear upshifts/downshifts! */
  public emitBackfirePop(pos: Vec3, carBackward: Vec3): void {
    const fireCap = Math.floor(this.activeCap * 0.42);
    for (let i = 0; i < 4; i++) {
      this.spawnInPool(
        this.firePool,
        fireCap,
        pos.x,
        pos.y,
        pos.z,
        carBackward.x * this.randRange(8, 16) + this.randRange(-2, 2),
        carBackward.y * 2 + this.randRange(-1, 1.5),
        carBackward.z * this.randRange(8, 16) + this.randRange(-2, 2),
        1.0,
        this.randRange(0.55, 0.9),
        0.18,
        this.randRange(0.55, 0.95),
        1.2,
        0.95,
        this.randRange(0.08, 0.16),
        4.0,
        0,
      );
    }
    this.triggerFlashLight(pos, 0xff8a22, 14, 0.12);
  }

  /** Metallic ramming spark shower + optional flying rust debris chunks. */
  public emitSparks(pos: Vec3, normal: Vec3, intensity = 1, debrisCount = 0): void {
    const sparkBudget = Math.max(40, Math.floor((this.activeCap / 1200) * this.maxSparks));
    const count = Math.min(22, Math.max(4, Math.round(intensity * 14)));
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor % Math.min(this.maxSparks, sparkBudget);
      this.sparkCursor = (idx + 1) % Math.min(this.maxSparks, sparkBudget);
      const i3 = idx * 3;
      this.sparkPos[i3] = pos.x + this.randRange(-0.18, 0.18);
      this.sparkPos[i3 + 1] = pos.y + this.randRange(0.05, 0.25);
      this.sparkPos[i3 + 2] = pos.z + this.randRange(-0.18, 0.18);
      this.sparkVel[i3] = normal.x * this.randRange(4, 15) + this.randRange(-9, 9);
      this.sparkVel[i3 + 1] = Math.abs(normal.y) * 5 + this.randRange(2, 11);
      this.sparkVel[i3 + 2] = normal.z * this.randRange(4, 15) + this.randRange(-9, 9);
      this.sparkAge[idx] = 0;
      this.sparkLife[idx] = this.randRange(0.18, 0.44);
    }

    if (debrisCount > 0) {
      this.emitDebris(pos, normal, debrisCount);
    }
    if (intensity > 0.45) {
      this.triggerFlashLight(pos, 0xffc668, 22 * Math.min(intensity, 1.5), 0.14);
    }
  }

  /** Ballistic tumbling rust armor debris shards. */
  public emitDebris(pos: Vec3, normal: Vec3, count = 6): void {
    for (let i = 0; i < count; i++) {
      const idx = this.debrisCursor % this.maxDebris;
      this.debrisCursor = (idx + 1) % this.maxDebris;
      const i3 = idx * 3;
      this.debrisPos[i3] = pos.x + this.randRange(-0.35, 0.35);
      this.debrisPos[i3 + 1] = pos.y + this.randRange(0.2, 0.9);
      this.debrisPos[i3 + 2] = pos.z + this.randRange(-0.35, 0.35);
      this.debrisVel[i3] = normal.x * this.randRange(3, 12) + this.randRange(-7, 7);
      this.debrisVel[i3 + 1] = this.randRange(4.5, 11.5);
      this.debrisVel[i3 + 2] = normal.z * this.randRange(3, 12) + this.randRange(-7, 7);
      this.debrisRot[i3] = this.randRange(0, Math.PI * 2);
      this.debrisRot[i3 + 1] = this.randRange(0, Math.PI * 2);
      this.debrisRot[i3 + 2] = this.randRange(0, Math.PI * 2);
      this.debrisAngVel[i3] = this.randRange(-9, 9);
      this.debrisAngVel[i3 + 1] = this.randRange(-9, 9);
      this.debrisAngVel[i3 + 2] = this.randRange(-9, 9);
      this.debrisScale[idx] = this.randRange(0.6, 1.65);
      this.debrisFloorY[idx] = pos.y - 0.15;
      this.debrisAge[idx] = 0;
      this.debrisLife[idx] = this.randRange(1.2, 2.3);
    }
  }

  /** Dark engine smoke + flickering fire tongues scaled cleanly to vehicle HP ratio. */
  public emitDamageSmoke(pos: Vec3, hpRatio: number): void {
    if (hpRatio > 0.5) return;
    const smokeCap = Math.floor(this.activeCap * 0.72);
    const fireCap = Math.floor(this.activeCap * 0.42);
    const severity = clamp01((0.5 - hpRatio) / 0.5);
    const shade = lerp(0.32, 0.08, severity);

    this.spawnInPool(
      this.smokePool,
      smokeCap,
      pos.x + this.randRange(-0.24, 0.24),
      pos.y + 0.15,
      pos.z + this.randRange(-0.24, 0.24),
      this.randRange(-1.2, 1.2),
      this.randRange(2.4, 5.2),
      this.randRange(-1.2, 1.2),
      shade,
      shade * 0.92,
      shade * 0.85,
      this.randRange(0.65, 1.15) * (0.8 + severity * 0.7),
      this.randRange(2.5, 4.0),
      0.38 + severity * 0.28,
      this.randRange(0.7, 1.4),
      0.9,
      -0.8,
    );

    if (hpRatio < 0.25 && this.rand() < 0.65) {
      this.spawnInPool(
        this.firePool,
        fireCap,
        pos.x + this.randRange(-0.22, 0.22),
        pos.y + 0.18,
        pos.z + this.randRange(-0.22, 0.22),
        this.randRange(-0.8, 0.8),
        this.randRange(2.8, 5.5),
        this.randRange(-0.8, 0.8),
        1.0,
        this.randRange(0.28, 0.68),
        0.05,
        this.randRange(0.55, 1.05),
        1.1,
        0.88,
        this.randRange(0.22, 0.42),
        1.5,
        -1.2,
      );
    }
  }

  /** Dramatic wrecked vehicle / mine explosion fireball + billowing plume + flying shards. */
  public emitExplosion(pos: Vec3, scale = 1.0): void {
    const smokeCap = Math.floor(this.activeCap * 0.72);
    const fireCap = Math.floor(this.activeCap * 0.42);
    const nFire = Math.round(28 * scale);
    const nSmoke = Math.round(22 * scale);

    for (let i = 0; i < nFire; i++) {
      const a = this.rand() * Math.PI * 2;
      const spd = this.randRange(3, 14) * scale;
      this.spawnInPool(
        this.firePool,
        fireCap,
        pos.x + this.randRange(-0.5, 0.5),
        pos.y + 0.4 + this.randRange(0, 0.8),
        pos.z + this.randRange(-0.5, 0.5),
        Math.cos(a) * spd,
        this.randRange(2, 13) * scale,
        Math.sin(a) * spd,
        1.0,
        this.randRange(0.32, 0.82),
        this.randRange(0.05, 0.22),
        this.randRange(1.4, 3.0) * scale,
        3.2 * scale,
        0.95,
        this.randRange(0.38, 0.72),
        2.4,
        -1.4,
      );
    }

    for (let i = 0; i < nSmoke; i++) {
      const a = this.rand() * Math.PI * 2;
      const spd = this.randRange(1.5, 7) * scale;
      this.spawnInPool(
        this.smokePool,
        smokeCap,
        pos.x + this.randRange(-0.6, 0.6),
        pos.y + 0.8 + this.randRange(0, 1.0),
        pos.z + this.randRange(-0.6, 0.6),
        Math.cos(a) * spd,
        this.randRange(3, 9) * scale,
        Math.sin(a) * spd,
        0.14,
        0.11,
        0.09,
        this.randRange(2.0, 3.8) * scale,
        4.2 * scale,
        0.72,
        this.randRange(1.2, 2.4),
        1.2,
        -1.6,
      );
    }

    this.emitSparks(pos, { x: 0, y: 1, z: 0 }, 1.6 * scale, Math.round(14 * scale));
    this.triggerFlashLight(pos, 0xff6e18, 65 * scale, 0.42);
  }

  /** Trigger a pooled dynamic PointLight flash without shader recompilation. */
  public triggerFlashLight(pos: Vec3, colorHex: number, intensity: number, durationSec: number): void {
    const idx = this.flashCursor % this.flashLights.length;
    this.flashCursor = (idx + 1) % this.flashLights.length;
    const l = this.flashLights[idx];
    l.color.setHex(colorHex);
    l.position.set(pos.x, pos.y + 0.9, pos.z);
    l.intensity = intensity;
    this.flashBaseIntensities[idx] = intensity;
    this.flashTimers[idx] = durationSec;
  }

  /** Trigger directional crimson edge impact flash for the HUD overlay. */
  public triggerDamageFlash(intensity: number, relativeAngleRad: number): void {
    this.screenFx.damageFlashAlpha = clamp01(Math.max(this.screenFx.damageFlashAlpha, intensity));
    this.screenFx.damageFlashAngleRad = relativeAngleRad;
  }

  public setDustBlindTarget(amount01: number): void {
    this.rawDustBlindTarget = clamp01(amount01);
  }

  public getScreenFxState(): Readonly<ScreenFxState> {
    return this.screenFx;
  }

  private stepPool(pool: ParticlePool, dt: number): void {
    let anyDirty = false;
    for (let i = 0; i < pool.max; i++) {
      const life = pool.life[i];
      if (life <= 0) continue;
      anyDirty = true;
      const age = pool.age[i] + dt;
      if (age >= life) {
        pool.life[i] = 0;
        pool.alpha[i] = 0;
        pool.pos[i * 3 + 1] = -9999;
        continue;
      }
      pool.age[i] = age;
      const t = age / life;
      const i3 = i * 3;
      const dampFactor = Math.max(0, 1 - pool.drag[i] * dt);
      pool.vel[i3] *= dampFactor;
      pool.vel[i3 + 1] = (pool.vel[i3 + 1] - pool.gravity[i] * dt) * dampFactor;
      pool.vel[i3 + 2] *= dampFactor;

      pool.pos[i3] += pool.vel[i3] * dt;
      pool.pos[i3 + 1] += pool.vel[i3 + 1] * dt;
      pool.pos[i3 + 2] += pool.vel[i3 + 2] * dt;

      pool.size[i] = Math.max(0.08, pool.size[i] + pool.sizeGrow[i] * dt);
      pool.alpha[i] = pool.baseAlpha[i] * (1 - t * t);
    }

    if (anyDirty) {
      pool.geom.attributes.position.needsUpdate = true;
      pool.geom.attributes.aColor.needsUpdate = true;
      pool.geom.attributes.aSize.needsUpdate = true;
      pool.geom.attributes.aAlpha.needsUpdate = true;
    }
  }

  /** Advance all particle pools, sparks, debris, pooled lights, and screen FX state. */
  public update(dt: number, playerSpeedMs = 0, playerNitroActive = false): Readonly<ScreenFxState> {
    this.stepPool(this.smokePool, dt);
    this.stepPool(this.firePool, dt);

    // Update velocity-stretched metallic sparks
    let sparkDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const life = this.sparkLife[i];
      if (life <= 0) continue;
      sparkDirty = true;
      const age = this.sparkAge[i] + dt;
      if (age >= life) {
        this.sparkLife[i] = 0;
        this._mat.makeScale(0, 0, 0);
        this.sparkMesh.setMatrixAt(i, this._mat);
        continue;
      }
      this.sparkAge[i] = age;
      const i3 = i * 3;
      this.sparkVel[i3 + 1] -= 18 * dt;
      this.sparkPos[i3] += this.sparkVel[i3] * dt;
      this.sparkPos[i3 + 1] += this.sparkVel[i3 + 1] * dt;
      this.sparkPos[i3 + 2] += this.sparkVel[i3 + 2] * dt;

      this._pos.set(this.sparkPos[i3], this.sparkPos[i3 + 1], this.sparkPos[i3 + 2]);
      this._vel.set(this.sparkVel[i3], this.sparkVel[i3 + 1], this.sparkVel[i3 + 2]);
      const spd = Math.max(this._vel.length(), 0.2);
      this._vel.divideScalar(spd);
      this._quat.setFromUnitVectors(this._upAxis, this._vel);
      const shrink = 1 - age / life;
      this._scale.set(shrink, Math.min(2.4, 0.35 + spd * 0.08) * shrink, 1);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.sparkMesh.setMatrixAt(i, this._mat);
    }
    if (sparkDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;

    // Update ballistic rust armor debris chunks with ground bounce
    let debrisDirty = false;
    for (let i = 0; i < this.maxDebris; i++) {
      const life = this.debrisLife[i];
      if (life <= 0) continue;
      debrisDirty = true;
      const age = this.debrisAge[i] + dt;
      if (age >= life) {
        this.debrisLife[i] = 0;
        this._mat.makeScale(0, 0, 0);
        this.debrisMesh.setMatrixAt(i, this._mat);
        continue;
      }
      this.debrisAge[i] = age;
      const i3 = i * 3;
      this.debrisVel[i3 + 1] -= 20 * dt;
      this.debrisPos[i3] += this.debrisVel[i3] * dt;
      this.debrisPos[i3 + 1] += this.debrisVel[i3 + 1] * dt;
      this.debrisPos[i3 + 2] += this.debrisVel[i3 + 2] * dt;

      if (this.debrisPos[i3 + 1] < this.debrisFloorY[i]) {
        this.debrisPos[i3 + 1] = this.debrisFloorY[i];
        this.debrisVel[i3 + 1] = Math.abs(this.debrisVel[i3 + 1]) * 0.38;
        this.debrisVel[i3] *= 0.65;
        this.debrisVel[i3 + 2] *= 0.65;
      }

      this.debrisRot[i3] += this.debrisAngVel[i3] * dt;
      this.debrisRot[i3 + 1] += this.debrisAngVel[i3 + 1] * dt;
      this.debrisRot[i3 + 2] += this.debrisAngVel[i3 + 2] * dt;

      const fadeScale = this.debrisScale[i] * clamp01((life - age) * 2.5);
      this._pos.set(this.debrisPos[i3], this.debrisPos[i3 + 1], this.debrisPos[i3 + 2]);
      this._euler.set(this.debrisRot[i3], this.debrisRot[i3 + 1], this.debrisRot[i3 + 2]);
      this._quat.setFromEuler(this._euler);
      this._scale.setScalar(fadeScale);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.debrisMesh.setMatrixAt(i, this._mat);
    }
    if (debrisDirty) this.debrisMesh.instanceMatrix.needsUpdate = true;

    // Fade pooled dynamic PointLights
    for (let i = 0; i < this.flashLights.length; i++) {
      if (this.flashTimers[i] > 0) {
        this.flashTimers[i] = Math.max(0, this.flashTimers[i] - dt);
        this.flashLights[i].intensity = this.flashTimers[i] > 0 ? this.flashLights[i].intensity * Math.max(0, 1 - 6.5 * dt) : 0;
        if (this.flashTimers[i] === 0) {
          this.flashLights[i].position.y = -9999;
        }
      }
    }

    // Screen-space speed lines (>210 km/h = 58.3 m/s), nitro warp, dust haze, damage flash decay
    const kmh = playerSpeedMs * 3.6;
    const speedTarget = clamp01((kmh - 205) / 115) * 0.72 + (playerNitroActive ? 0.38 : 0);
    this.screenFx.speedLinesIntensity = damp(this.screenFx.speedLinesIntensity, clamp01(speedTarget), 7.5, dt);
    this.screenFx.nitroWarpFactor = damp(this.screenFx.nitroWarpFactor, playerNitroActive ? 1 : 0, 8.0, dt);
    this.screenFx.dustBlindFactor = damp(this.screenFx.dustBlindFactor, this.rawDustBlindTarget, 5.0, dt);
    this.screenFx.damageFlashAlpha = Math.max(0, this.screenFx.damageFlashAlpha - 2.6 * dt);

    return this.screenFx;
  }

  public dispose(): void {
    this.smokePool.geom.dispose();
    (this.smokePool.points.material as THREE.Material).dispose();
    this.firePool.geom.dispose();
    (this.firePool.points.material as THREE.Material).dispose();
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
    this.skidGeom.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.particleTex.dispose();
  }
}
