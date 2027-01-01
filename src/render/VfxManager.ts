/**
 * SCORCHLINE — Zero-Allocation Graphic-Novel Stylized VFX System
 *
 * Borderlands × Art of Rally crisp comic particles (zero milky blurred fog!):
 *   - Angular cel-shaded cream/ochre/charcoal dust & smoke puffs (InstancedMesh Icosahedron)
 *   - Sharp jagged white / sun-amber / vermilion 3-tone comic nitro jet blades (InstancedMesh)
 *   - Tire skid / drift mark ribbon ring buffer flush onto banked road surface normals
 *   - Crisp yellow-orange spark streaks & tumbling cel-shaded rust debris chunks
 *   - Dark engine smoke & sharp comic fire puffs scaled to vehicle HP (<65%, <35%, <22%)
 *   - Wreck explosion comic burst + harpoon chain tether
 *   - Max 3 pooled dynamic PointLights (zero shader recompiles)
 */

import * as THREE from 'three';
import { GRAPHICS_PRESETS, SURFACE_PARAMS } from '../core/constants';
import { clamp, clamp01, damp, lerp } from '../core/math';
import type { GraphicsPreset, SurfaceId, Vec3 } from '../core/types';
import { makeToonMat } from './ToonMaterials';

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
  slip: number;
  surface: SurfaceId;
  skidWidthM?: number;
}

// ---------------------------------------------------------------------------
// Instanced Graphic-Novel Particle Pool (zero allocations per frame!)
// ---------------------------------------------------------------------------

interface ComicPool {
  readonly max: number;
  cursor: number;
  pos: Float32Array;
  vel: Float32Array;
  rot: Float32Array;
  angVel: Float32Array;
  scale: Float32Array;
  scaleEnd: Float32Array;
  stretchZ: Float32Array;
  age: Float32Array;
  life: Float32Array;
  drag: Float32Array;
  gravity: Float32Array;
  orientVel: boolean;
  mesh: THREE.InstancedMesh;
}

function createComicPool(
  max: number,
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
  orientVel: boolean,
): ComicPool {
  const pos = new Float32Array(max * 3);
  const vel = new Float32Array(max * 3);
  const rot = new Float32Array(max * 3);
  const angVel = new Float32Array(max * 3);
  const scale = new Float32Array(max);
  const scaleEnd = new Float32Array(max);
  const stretchZ = new Float32Array(max);
  const age = new Float32Array(max);
  const life = new Float32Array(max);
  const drag = new Float32Array(max);
  const gravity = new Float32Array(max);
  age.fill(1);
  stretchZ.fill(1);

  const mesh = new THREE.InstancedMesh(geom, mat, max);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const white = new THREE.Color(0xffffff);
  for (let i = 0; i < max; i++) {
    mesh.setMatrixAt(i, zero);
    mesh.setColorAt(i, white);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  return {
    max,
    cursor: 0,
    pos,
    vel,
    rot,
    angVel,
    scale,
    scaleEnd,
    stretchZ,
    age,
    life,
    drag,
    gravity,
    orientVel,
    mesh,
  };
}

// ---------------------------------------------------------------------------
// High-contrast graphic comic dust & skid tint palettes
// ---------------------------------------------------------------------------

function tintDustRGB(surface: SurfaceId, out: [number, number, number]): void {
  switch (surface) {
    case 'red_dirt':
      out[0] = 0.9; out[1] = 0.52; out[2] = 0.28;
      break;
    case 'sand':
      out[0] = 0.96; out[1] = 0.84; out[2] = 0.58;
      break;
    case 'salt_flat':
      out[0] = 0.96; out[1] = 0.93; out[2] = 0.85;
      break;
    case 'red_mud':
      out[0] = 0.64; out[1] = 0.28; out[2] = 0.16;
      break;
    case 'cracked_asphalt':
      out[0] = 0.82; out[1] = 0.68; out[2] = 0.48;
      break;
    case 'concrete':
      out[0] = 0.88; out[1] = 0.83; out[2] = 0.74;
      break;
    case 'stone_cobble':
      out[0] = 0.8; out[1] = 0.68; out[2] = 0.5;
      break;
    default:
      out[0] = 0.76; out[1] = 0.66; out[2] = 0.52;
      break;
  }
}

function tintSkidRGB(surface: SurfaceId, out: [number, number, number]): void {
  switch (surface) {
    case 'salt_flat':
      out[0] = 0.58; out[1] = 0.52; out[2] = 0.44;
      break;
    case 'red_dirt':
    case 'red_mud':
      out[0] = 0.34; out[1] = 0.12; out[2] = 0.08;
      break;
    case 'sand':
      out[0] = 0.56; out[1] = 0.36; out[2] = 0.18;
      break;
    default:
      out[0] = 0.08; out[1] = 0.06; out[2] = 0.07;
      break;
  }
}

// ---------------------------------------------------------------------------
// VfxManager
// ---------------------------------------------------------------------------

export class VfxManager {
  public readonly group = new THREE.Group();

  // Angular cel-shaded dust & smoke puffs (Icosahedron)
  private readonly dustPool: ComicPool;
  // Crisp jagged 3-tone comic flame / nitro jet blades (stretched Octahedron)
  private readonly flamePool: ComicPool;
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

  // Tire skid mark ribbon ring buffer
  private readonly maxSkidQuads = 2048;
  private skidActiveCap = 1024;
  private skidCursor = 0;
  private readonly skidPos: Float32Array;
  private readonly skidCol: Float32Array;
  private readonly skidGeom: THREE.BufferGeometry;
  private readonly skidMesh: THREE.Mesh;

  // Strictly 3 pooled dynamic PointLights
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

  private rngState = 0x5c0c11f7;

  // Pre-allocated scratch math objects
  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _vel = new THREE.Vector3();
  private readonly _scale = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler();
  private readonly _upAxis = new THREE.Vector3(0, 1, 0);
  private readonly _fwdAxis = new THREE.Vector3(0, 0, 1);
  private readonly _col = new THREE.Color();
  private readonly _rgb: [number, number, number] = [0.9, 0.72, 0.45];

  // Harpoon taut segmented chain tether + barbed tip
  private readonly maxChainLinks = 32;
  private readonly harpoonChain: THREE.InstancedMesh;
  private readonly harpoonChainMat: THREE.MeshToonMaterial;
  private readonly harpoonTip: THREE.Mesh;
  private readonly harpoonTipMat: THREE.MeshToonMaterial;
  private readonly _harpoonStart = new THREE.Vector3();
  private readonly _harpoonEnd = new THREE.Vector3();
  private readonly _harpoonDir = new THREE.Vector3();
  private readonly _harpoonRight = new THREE.Vector3();
  private readonly _chainRollQuat = new THREE.Quaternion();

  constructor(preset: GraphicsPreset = 'high') {
    this.group.name = 'VfxManager';
    const cfg = GRAPHICS_PRESETS[preset];
    this.activeCap = cfg.particleCap;
    this.skidActiveCap = cfg.skidQuadCap;

    // 1) Angular cel-shaded dust / smoke puff spheres (zero milky soft billboards!)
    const dustGeom = new THREE.IcosahedronGeometry(0.45, 0);
    const dustMat = makeToonMat(0xffffff);
    this.dustPool = createComicPool(320, dustGeom, dustMat, false);
    this.group.add(this.dustPool.mesh);

    // 2) Sharp jagged 3-tone comic nitro/fire blades (white / sun-amber / vermilion!)
    const flameGeom = new THREE.OctahedronGeometry(0.24, 0);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.flamePool = createComicPool(220, flameGeom, flameMat, true);
    this.group.add(this.flamePool.mesh);

    // 3) Crisp comic yellow-orange spark streaks
    const sparkGeom = new THREE.PlaneGeometry(0.08, 0.72);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffd24a,
      side: THREE.DoubleSide,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeom, sparkMat, this.maxSparks);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parkAllInstances(this.sparkMesh, this.maxSparks);
    this.sparkAge.fill(1);
    this.group.add(this.sparkMesh);

    // 4) Tumbling cel-shaded rust debris shards
    const debrisGeom = new THREE.BoxGeometry(0.28, 0.1, 0.36);
    const debrisMat = makeToonMat(0xb84a28);
    this.debrisMesh = new THREE.InstancedMesh(debrisGeom, debrisMat, this.maxDebris);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = false;
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parkAllInstances(this.debrisMesh, this.maxDebris);
    this.debrisAge.fill(1);
    this.group.add(this.debrisMesh);

    // 5) Tire skid / drift ribbon ring buffer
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
      const l = new THREE.PointLight(0xffa624, 0, 22, 1.5);
      l.position.set(0, -9999, 0);
      this.flashLights.push(l);
      this.group.add(l);
    }

    // Harpoon taut segmented steel chain + barbed tip
    const linkGeom = new THREE.TorusGeometry(0.11, 0.036, 6, 10);
    this.harpoonChainMat = makeToonMat(0x2e2a30, { emissive: 0xe84820, emissiveIntensity: 0 });
    this.harpoonChain = new THREE.InstancedMesh(linkGeom, this.harpoonChainMat, this.maxChainLinks);
    this.harpoonChain.frustumCulled = false;
    this.harpoonChain.visible = false;
    this.group.add(this.harpoonChain);

    const tipGeom = new THREE.ConeGeometry(0.18, 0.65, 6);
    tipGeom.rotateX(Math.PI * 0.5);
    this.harpoonTipMat = makeToonMat(0x524c56, { emissive: 0xf5b027, emissiveIntensity: 0 });
    this.harpoonTip = new THREE.Mesh(tipGeom, this.harpoonTipMat);
    this.harpoonTip.visible = false;
    this.group.add(this.harpoonTip);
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

    this.dustPool.age.fill(1);
    this.dustPool.life.fill(0);
    this.flamePool.age.fill(1);
    this.flamePool.life.fill(0);
    this.sparkAge.fill(1);
    this.sparkLife.fill(0);
    this.debrisAge.fill(1);
    this.debrisLife.fill(0);
    this.parkAllInstances(this.dustPool.mesh, this.dustPool.max);
    this.parkAllInstances(this.flamePool.mesh, this.flamePool.max);
    this.parkAllInstances(this.sparkMesh, this.maxSparks);
    this.parkAllInstances(this.debrisMesh, this.maxDebris);
    this.screenFx.damageFlashAlpha = 0;
    this.screenFx.dustBlindFactor = 0;
    this.screenFx.nitroWarpFactor = 0;
    this.screenFx.speedLinesIntensity = 0;
  }

  private spawnInComicPool(
    pool: ComicPool,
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
    scaleStart: number,
    scaleEnd: number,
    stretchZ: number,
    life: number,
    drag: number,
    gravity: number,
  ): void {
    const limit = Math.max(16, Math.min(pool.max, capOverride));
    const i = pool.cursor % limit;
    pool.cursor = (i + 1) % limit;

    const i3 = i * 3;
    pool.pos[i3] = x;
    pool.pos[i3 + 1] = y;
    pool.pos[i3 + 2] = z;
    pool.vel[i3] = vx;
    pool.vel[i3 + 1] = vy;
    pool.vel[i3 + 2] = vz;
    pool.rot[i3] = this.randRange(0, Math.PI * 2);
    pool.rot[i3 + 1] = this.randRange(0, Math.PI * 2);
    pool.rot[i3 + 2] = this.randRange(0, Math.PI * 2);
    pool.angVel[i3] = this.randRange(-3.2, 3.2);
    pool.angVel[i3 + 1] = this.randRange(-3.2, 3.2);
    pool.angVel[i3 + 2] = this.randRange(-3.2, 3.2);
    pool.scale[i] = scaleStart;
    pool.scaleEnd[i] = scaleEnd;
    pool.stretchZ[i] = stretchZ;
    pool.age[i] = 0;
    pool.life[i] = life;
    pool.drag[i] = drag;
    pool.gravity[i] = gravity;

    this._col.setRGB(r, g, b);
    pool.mesh.setColorAt(i, this._col);
    if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
  }

  /** Emit crisp angular cel-shaded cream/ochre dust puffs behind grounded wheels! */
  public emitWheelDust(wheel: WheelVfxSample, speedMs: number, count = 1): void {
    if (!wheel.grounded) return;
    const dustMult = SURFACE_PARAMS[wheel.surface].dustMult;
    if (dustMult <= 0.01) return;
    if (speedMs < 7 && wheel.slip < 0.28) return;

    tintDustRGB(wheel.surface, this._rgb);
    const dustCap = Math.min(this.dustPool.max, Math.floor(this.activeCap * 0.26));
    const strength = clamp01((speedMs - 6) / 38 + wheel.slip * 0.85) * clamp(dustMult * 0.45, 0.2, 1.2);

    for (let k = 0; k < count; k++) {
      const bright = this.rand() > 0.42 ? 1.05 : 0.86;
      this.spawnInComicPool(
        this.dustPool,
        dustCap,
        wheel.pos.x + this.randRange(-0.22, 0.22),
        wheel.pos.y + 0.16,
        wheel.pos.z + this.randRange(-0.22, 0.22),
        -wheel.forward.x * this.randRange(1.2, 4.0) + this.randRange(-1.2, 1.2),
        this.randRange(0.9, 2.5) * Math.min(strength, 1.1),
        -wheel.forward.z * this.randRange(1.2, 4.0) + this.randRange(-1.2, 1.2),
        clamp01(this._rgb[0] * bright),
        clamp01(this._rgb[1] * bright),
        clamp01(this._rgb[2] * bright),
        this.randRange(0.28, 0.56) * (0.75 + strength * 0.55),
        this.randRange(0.9, 1.45) * (0.7 + strength * 0.45),
        1.0,
        this.randRange(0.45, 0.82),
        2.2,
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
    const alpha = clamp(intensity * 0.72, 0.2, 0.8);
    for (let k = 0; k < 4; k++) {
      this.skidCol[cBase + k * 4] = this._rgb[0];
      this.skidCol[cBase + k * 4 + 1] = this._rgb[1];
      this.skidCol[cBase + k * 4 + 2] = this._rgb[2];
      this.skidCol[cBase + k * 4 + 3] = alpha;
    }
    this.skidGeom.attributes.position.needsUpdate = true;
    this.skidGeom.attributes.color.needsUpdate = true;
  }

  /** Sharp jagged 3-tone comic nitro jet blades (white #fff6c8 / amber #f5b027 / vermilion #e84820)! */
  public emitNitroFlame(pos: Vec3, carBackward: Vec3, intensity = 1): void {
    const flameCap = Math.min(this.flamePool.max, Math.floor(this.activeCap * 0.22));
    const pick = this.rand();
    // Strict crisp 3-tone comic palette!
    const r = pick < 0.34 ? 1.0 : pick < 0.68 ? 0.96 : 0.91;
    const g = pick < 0.34 ? 0.96 : pick < 0.68 ? 0.69 : 0.28;
    const b = pick < 0.34 ? 0.78 : pick < 0.68 ? 0.15 : 0.13;

    this.spawnInComicPool(
      this.flamePool,
      flameCap,
      pos.x + this.randRange(-0.04, 0.04),
      pos.y + this.randRange(-0.03, 0.03),
      pos.z + this.randRange(-0.04, 0.04),
      carBackward.x * this.randRange(18, 30) + this.randRange(-1.1, 1.1),
      carBackward.y * this.randRange(18, 30) + this.randRange(-0.6, 0.6),
      carBackward.z * this.randRange(18, 30) + this.randRange(-1.1, 1.1),
      r,
      g,
      b,
      this.randRange(0.45, 0.78) * intensity,
      0.08,
      2.8,
      this.randRange(0.06, 0.11),
      3.5,
      0,
    );
  }

  /** Crisp orange-yellow comic exhaust backfire pop on gear shifts! */
  public emitBackfirePop(pos: Vec3, carBackward: Vec3): void {
    const flameCap = Math.min(this.flamePool.max, Math.floor(this.activeCap * 0.22));
    for (let i = 0; i < 4; i++) {
      const white = i === 0;
      this.spawnInComicPool(
        this.flamePool,
        flameCap,
        pos.x,
        pos.y,
        pos.z,
        carBackward.x * this.randRange(10, 18) + this.randRange(-2, 2),
        carBackward.y * 2 + this.randRange(-1, 1.5),
        carBackward.z * this.randRange(10, 18) + this.randRange(-2, 2),
        white ? 1.0 : 0.96,
        white ? 0.96 : i % 2 === 0 ? 0.69 : 0.28,
        white ? 0.78 : 0.14,
        this.randRange(0.55, 0.9),
        0.1,
        2.2,
        this.randRange(0.09, 0.15),
        3.5,
        0,
      );
    }
    this.triggerFlashLight(pos, 0xf5b027, 14, 0.1);
  }

  /** Metallic ramming spark shower + optional tumbling rust debris chunks. */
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
      this.sparkLife[idx] = this.randRange(0.18, 0.42);
    }

    if (debrisCount > 0) {
      this.emitDebris(pos, normal, debrisCount);
    }
    if (intensity > 0.45) {
      this.triggerFlashLight(pos, 0xffd24a, 20 * Math.min(intensity, 1.4), 0.12);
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
      this.debrisLife[idx] = this.randRange(1.1, 2.1);
    }
  }

  /** Crisp cel-shaded charcoal smoke + sharp comic fire blades scaled to vehicle HP. */
  public emitDamageSmoke(pos: Vec3, hpRatio: number): void {
    if (hpRatio > 0.65) return;
    const dustCap = Math.min(this.dustPool.max, Math.floor(this.activeCap * 0.26));
    const flameCap = Math.min(this.flamePool.max, Math.floor(this.activeCap * 0.22));
    const severity = clamp01((0.65 - hpRatio) / 0.65);
    const shade = lerp(0.32, 0.08, severity);

    this.spawnInComicPool(
      this.dustPool,
      dustCap,
      pos.x + this.randRange(-0.26, 0.26),
      pos.y + 0.2,
      pos.z + this.randRange(-0.26, 0.26),
      this.randRange(-1.4, 1.4),
      this.randRange(2.4, 5.5),
      this.randRange(-1.4, 1.4),
      shade,
      shade * 0.92,
      shade * 0.98,
      this.randRange(0.35, 0.65) * (0.85 + severity * 0.6),
      this.randRange(1.0, 1.6) * (0.85 + severity * 0.55),
      1.0,
      this.randRange(0.55, 1.15),
      1.2,
      -0.8,
    );

    if (hpRatio < 0.35 && this.rand() < 0.42) {
      this.emitSparks(pos, { x: 0, y: 1, z: 0 }, 0.35, 0);
    }

    if (hpRatio < 0.22 && this.rand() < 0.78) {
      const yellow = this.rand() > 0.45;
      this.spawnInComicPool(
        this.flamePool,
        flameCap,
        pos.x + this.randRange(-0.22, 0.22),
        pos.y + 0.2,
        pos.z + this.randRange(-0.22, 0.22),
        this.randRange(-0.9, 0.9),
        this.randRange(3.2, 6.2),
        this.randRange(-0.9, 0.9),
        yellow ? 0.98 : 0.91,
        yellow ? 0.72 : 0.28,
        yellow ? 0.16 : 0.12,
        this.randRange(0.55, 0.95),
        0.1,
        1.9,
        this.randRange(0.22, 0.4),
        1.5,
        -1.0,
      );
    }
  }

  /** Taut segmented steel Harpoon chain tether & glowing barbed tip. */
  public updateHarpoonCable(
    active: boolean,
    startPos: Vec3,
    endPos: Vec3,
    tension01: number,
  ): void {
    this.harpoonChain.visible = active;
    this.harpoonTip.visible = active;
    if (!active) return;

    const ten = clamp01(tension01);
    this._harpoonStart.set(startPos.x, startPos.y, startPos.z);
    this._harpoonEnd.set(endPos.x, endPos.y, endPos.z);
    this._harpoonDir.subVectors(this._harpoonEnd, this._harpoonStart);
    const dist = Math.max(0.2, this._harpoonDir.length());
    this._harpoonDir.divideScalar(dist);

    this._quat.setFromUnitVectors(this._fwdAxis, this._harpoonDir);
    this.harpoonTip.position.copy(this._harpoonEnd);
    this.harpoonTip.quaternion.copy(this._quat);

    const heat = ten * ten;
    this.harpoonChainMat.emissive.setHex(ten > 0.72 ? 0xfff0a0 : 0xe84820);
    this.harpoonChainMat.emissiveIntensity = heat * 1.4;
    this.harpoonTipMat.emissive.copy(this.harpoonChainMat.emissive);
    this.harpoonTipMat.emissiveIntensity = 0.25 + heat * 1.6;

    const count = Math.min(this.maxChainLinks, Math.max(6, Math.round(dist * 1.4)));
    this._harpoonRight.set(0, 1, 0).cross(this._harpoonDir);
    if (this._harpoonRight.lengthSq() < 1e-4) this._harpoonRight.set(1, 0, 0);
    this._harpoonRight.normalize();
    const sagMax = (1 - ten) * Math.min(0.65, dist * 0.045);

    for (let i = 0; i < this.maxChainLinks; i++) {
      if (i >= count) {
        this._mat.makeScale(0, 0, 0);
        this.harpoonChain.setMatrixAt(i, this._mat);
        continue;
      }
      const u = (i + 0.5) / count;
      this._pos.lerpVectors(this._harpoonStart, this._harpoonEnd, u);
      this._pos.y -= Math.sin(u * Math.PI) * sagMax;
      if (ten > 0.65) {
        this._pos.addScaledVector(this._harpoonRight, Math.sin(i * 2.7 + dist * 13.0) * (ten - 0.65) * 0.14);
      }
      this._chainRollQuat.setFromAxisAngle(this._harpoonDir, (i % 2) * Math.PI * 0.5);
      this._chainRollQuat.multiply(this._quat);
      this._scale.set(1.0, 1.0, Math.min(1.8, (dist / count) * 2.1));
      this._mat.compose(this._pos, this._chainRollQuat, this._scale);
      this.harpoonChain.setMatrixAt(i, this._mat);
    }
    this.harpoonChain.instanceMatrix.needsUpdate = true;
  }

  /** Dramatic comic explosion burst (angular charcoal smoke + jagged 3-tone fire blades!). */
  public emitExplosion(pos: Vec3, scale = 1.0): void {
    const dustCap = Math.min(this.dustPool.max, Math.floor(this.activeCap * 0.26));
    const flameCap = Math.min(this.flamePool.max, Math.floor(this.activeCap * 0.22));
    const nFire = Math.round(22 * scale);
    const nSmoke = Math.round(16 * scale);

    for (let i = 0; i < nFire; i++) {
      const a = this.rand() * Math.PI * 2;
      const spd = this.randRange(4, 14) * scale;
      const tier = i % 3;
      this.spawnInComicPool(
        this.flamePool,
        flameCap,
        pos.x + this.randRange(-0.5, 0.5),
        pos.y + 0.4 + this.randRange(0, 0.8),
        pos.z + this.randRange(-0.5, 0.5),
        Math.cos(a) * spd,
        this.randRange(3, 13) * scale,
        Math.sin(a) * spd,
        tier === 0 ? 1.0 : tier === 1 ? 0.96 : 0.91,
        tier === 0 ? 0.95 : tier === 1 ? 0.69 : 0.28,
        tier === 0 ? 0.72 : 0.14,
        this.randRange(1.2, 2.4) * scale,
        0.15,
        2.0,
        this.randRange(0.32, 0.62),
        2.4,
        -1.2,
      );
    }

    for (let i = 0; i < nSmoke; i++) {
      const a = this.rand() * Math.PI * 2;
      const spd = this.randRange(1.5, 7) * scale;
      this.spawnInComicPool(
        this.dustPool,
        dustCap,
        pos.x + this.randRange(-0.6, 0.6),
        pos.y + 0.8 + this.randRange(0, 1.0),
        pos.z + this.randRange(-0.6, 0.6),
        Math.cos(a) * spd,
        this.randRange(3, 9) * scale,
        Math.sin(a) * spd,
        0.14,
        0.12,
        0.16,
        this.randRange(0.85, 1.65) * scale,
        this.randRange(2.0, 3.2) * scale,
        1.0,
        this.randRange(1.0, 1.9),
        1.4,
        -1.4,
      );
    }

    this.emitSparks(pos, { x: 0, y: 1, z: 0 }, 1.6 * scale, Math.round(14 * scale));
    this.triggerFlashLight(pos, 0xf5b027, 50 * scale, 0.35);
  }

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

  private stepComicPool(pool: ComicPool, dt: number): void {
    let anyDirty = false;
    for (let i = 0; i < pool.max; i++) {
      const life = pool.life[i];
      if (life <= 0) continue;
      anyDirty = true;
      const age = pool.age[i] + dt;
      if (age >= life) {
        pool.life[i] = 0;
        this._mat.makeScale(0, 0, 0);
        pool.mesh.setMatrixAt(i, this._mat);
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

      this._pos.set(pool.pos[i3], pool.pos[i3 + 1], pool.pos[i3 + 2]);
      if (pool.orientVel) {
        this._vel.set(pool.vel[i3], pool.vel[i3 + 1], pool.vel[i3 + 2]);
        if (this._vel.lengthSq() > 0.01) {
          this._vel.normalize();
          this._quat.setFromUnitVectors(this._fwdAxis, this._vel);
        } else {
          this._quat.identity();
        }
      } else {
        pool.rot[i3] += pool.angVel[i3] * dt;
        pool.rot[i3 + 1] += pool.angVel[i3 + 1] * dt;
        pool.rot[i3 + 2] += pool.angVel[i3 + 2] * dt;
        this._euler.set(pool.rot[i3], pool.rot[i3 + 1], pool.rot[i3 + 2]);
        this._quat.setFromEuler(this._euler);
      }

      // Snappy pop-in / crisp comic shrink-out curve
      const sBase = lerp(pool.scale[i], pool.scaleEnd[i], t);
      const shrinkTail = pool.orientVel ? 1.0 : t < 0.72 ? 1.0 : clamp01((1.0 - t) / 0.28);
      const s = Math.max(0.01, sBase * shrinkTail);
      this._scale.set(s, s, s * pool.stretchZ[i]);
      this._mat.compose(this._pos, this._quat, this._scale);
      pool.mesh.setMatrixAt(i, this._mat);
    }
    if (anyDirty) pool.mesh.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number, playerSpeedMs = 0, playerNitroActive = false): Readonly<ScreenFxState> {
    this.stepComicPool(this.dustPool, dt);
    this.stepComicPool(this.flamePool, dt);

    // Update velocity-stretched sparks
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

    // Update debris chunks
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

    const kmh = playerSpeedMs * 3.6;
    const speedTarget = clamp01((kmh - 205) / 115) * 0.72 + (playerNitroActive ? 0.38 : 0);
    this.screenFx.speedLinesIntensity = damp(this.screenFx.speedLinesIntensity, clamp01(speedTarget), 7.5, dt);
    this.screenFx.nitroWarpFactor = damp(this.screenFx.nitroWarpFactor, playerNitroActive ? 1 : 0, 8.0, dt);
    this.screenFx.dustBlindFactor = damp(this.screenFx.dustBlindFactor, this.rawDustBlindTarget, 5.0, dt);
    this.screenFx.damageFlashAlpha = Math.max(0, this.screenFx.damageFlashAlpha - 2.6 * dt);

    return this.screenFx;
  }

  public dispose(): void {
    this.dustPool.mesh.geometry.dispose();
    (this.dustPool.mesh.material as THREE.Material).dispose();
    this.flamePool.mesh.geometry.dispose();
    (this.flamePool.mesh.material as THREE.Material).dispose();
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
    this.skidGeom.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.harpoonChain.geometry.dispose();
    this.harpoonChainMat.dispose();
    this.harpoonTip.geometry.dispose();
    this.harpoonTipMat.dispose();
  }
}
