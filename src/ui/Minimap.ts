/**
 * SCORCHLINE — High-DPI Canvas 2D Top-Down Track Minimap
 *
 * Pure Canvas 2D renderer (zero Three.js dep). Pre-bakes the banked road
 * ribbon, start/finish line, ramps, boost pads, and hazard markers onto an
 * offscreen canvas per track so per-frame updates only composite the cached
 * track plus dynamic markers (player arrow, rivals, boss skull diamond).
 *
 * Coordinate convention: RH Y-up, -Z forward, +X right -> screen X = +worldX,
 * screen Y = +worldZ (-Z points UP / North).
 */

import { COLORBLIND_PALETTES } from '../core/constants';
import type { ColorblindMode, HudRivalMarker, TrackSample, Vec3 } from '../core/types';

export interface MinimapRamp {
  readonly s: number;
  readonly lateralOffset: number;
}

export interface MinimapPickup {
  readonly type: 'scrap' | 'repair' | 'nitro';
  readonly s: number;
  readonly lateralOffset: number;
}

export interface MinimapBoostPad {
  readonly s: number;
  readonly lateralOffset: number;
}

export interface MinimapHazard {
  readonly type: string;
  readonly s: number;
  readonly lateralOffset: number;
}

/** Structural subset of TrackRuntime (src/world/spline.ts) for zero coupling. */
export interface MinimapTrackData {
  readonly routeId?: string;
  readonly totalLength: number;
  readonly ramps?: readonly MinimapRamp[];
  readonly pickups?: readonly MinimapPickup[];
  readonly boostPads?: readonly MinimapBoostPad[];
  readonly hazards?: readonly MinimapHazard[];
  sampleAtS(s: number): TrackSample;
  getRawSamples?(): readonly TrackSample[];
  getBounds?(): {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
}

export interface MinimapRenderOptions {
  readonly markers: readonly HudRivalMarker[];
  readonly colorblindMode: ColorblindMode;
  readonly playerHeadingRad?: number;
  readonly timeSec?: number;
}

interface MapTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly staticCanvas: HTMLCanvasElement;
  private readonly staticCtx: CanvasRenderingContext2D;

  private track: MinimapTrackData | null = null;
  private samples: TrackSample[] = [];
  private transform: MapTransform = {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    minX: -100,
    maxX: 100,
    minZ: -100,
    maxZ: 100,
  };
  private widthCss = 188;
  private heightCss = 148;
  private dpr = 1;
  private lastPlayerPos: Vec3 | null = null;
  private lastPlayerHeading = -Math.PI / 2; // North (-Z) on screen
  private staticDirty = true;
  private cachedPaletteMode: ColorblindMode = 'standard';

  constructor(widthPx = 188, heightPx = 148) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'minimap-canvas';
    this.canvas.setAttribute('aria-label', 'Track minimap');

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable for Minimap.');
    this.ctx = ctx;

    this.staticCanvas = document.createElement('canvas');
    const sCtx = this.staticCanvas.getContext('2d');
    if (!sCtx) throw new Error('Offscreen Canvas 2D unavailable for Minimap.');
    this.staticCtx = sCtx;

    this.resize(widthPx, heightPx);
  }

  resize(widthPx: number, heightPx: number): void {
    const w = Math.max(96, Math.round(widthPx));
    const h = Math.max(84, Math.round(heightPx));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.widthCss && h === this.heightCss && dpr === this.dpr && !this.staticDirty) {
      return;
    }
    this.widthCss = w;
    this.heightCss = h;
    this.dpr = dpr;

    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;

    this.staticCanvas.width = this.canvas.width;
    this.staticCanvas.height = this.canvas.height;

    this.computeTransform();
    this.staticDirty = true;
  }

  setTrack(track: MinimapTrackData | null): void {
    this.track = track;
    this.lastPlayerPos = null;
    this.samples = [];

    if (!track) {
      this.staticDirty = true;
      return;
    }

    if (typeof track.getRawSamples === 'function') {
      const raw = track.getRawSamples();
      // Downsample evenly up to ~260 points for silky crisp edges & tiny bake cost.
      const step = Math.max(1, Math.floor(raw.length / 260));
      for (let i = 0; i < raw.length; i += step) {
        this.samples.push(raw[i]);
      }
    } else {
      const count = 200;
      for (let i = 0; i < count; i++) {
        this.samples.push(track.sampleAtS((i / count) * track.totalLength));
      }
    }

    this.computeTransform();
    this.staticDirty = true;
  }

  private computeTransform(): void {
    if (this.samples.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    if (this.track && typeof this.track.getBounds === 'function') {
      const b = this.track.getBounds();
      minX = b.minX;
      maxX = b.maxX;
      minZ = b.minZ;
      maxZ = b.maxZ;
    } else {
      for (const s of this.samples) {
        if (s.pos.x < minX) minX = s.pos.x;
        if (s.pos.x > maxX) maxX = s.pos.x;
        if (s.pos.z < minZ) minZ = s.pos.z;
        if (s.pos.z > maxZ) maxZ = s.pos.z;
      }
    }

    const spanX = Math.max(20, maxX - minX);
    const spanZ = Math.max(20, maxZ - minZ);
    const pad = 16;
    const availW = Math.max(40, this.widthCss - pad * 2);
    const availH = Math.max(40, this.heightCss - pad * 2);
    const scale = Math.min(availW / spanX, availH / spanZ);

    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    this.transform = {
      scale,
      offsetX: this.widthCss * 0.5 - cx * scale,
      offsetY: this.heightCss * 0.5 - cz * scale,
      minX,
      maxX,
      minZ,
      maxZ,
    };
  }

  private toScreenX(wx: number): number {
    return wx * this.transform.scale + this.transform.offsetX;
  }

  private toScreenY(wz: number): number {
    return wz * this.transform.scale + this.transform.offsetY;
  }

  private bakeStatic(colorblindMode: ColorblindMode): void {
    const ctx = this.staticCtx;
    const dpr = this.dpr;
    const w = this.widthCss;
    const h = this.heightCss;
    const palette = COLORBLIND_PALETTES[colorblindMode];

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle tactical radar grid
    ctx.strokeStyle = 'rgba(239, 229, 209, 0.06)';
    ctx.lineWidth = 1;
    const grid = 24;
    ctx.beginPath();
    for (let x = grid; x < w; x += grid) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = grid; y < h; y += grid) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    // North indicator
    ctx.fillStyle = 'rgba(239, 229, 209, 0.45)';
    ctx.font = '700 9px "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('N', w - 7, 12);

    if (!this.track || this.samples.length < 3) {
      ctx.restore();
      this.staticDirty = false;
      this.cachedPaletteMode = colorblindMode;
      return;
    }

    const tracePath = (): void => {
      ctx.beginPath();
      for (let i = 0; i < this.samples.length; i++) {
        const sx = this.toScreenX(this.samples[i].pos.x);
        const sy = this.toScreenY(this.samples[i].pos.z);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
    };

    // Average width in screen pixels, clamped for crisp legibility
    let avgWidth = 18;
    for (const s of this.samples) avgWidth += s.widthM;
    avgWidth /= this.samples.length + 1;
    const roadPx = Math.max(5.5, Math.min(12, avgWidth * this.transform.scale * 1.45));

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Outer shoulder shadow outline
    tracePath();
    ctx.strokeStyle = 'rgba(13, 9, 7, 0.92)';
    ctx.lineWidth = roadPx + 5;
    ctx.stroke();

    // Banked road rim hairline
    tracePath();
    ctx.strokeStyle = 'rgba(217, 83, 30, 0.52)';
    ctx.lineWidth = roadPx + 2.2;
    ctx.stroke();

    // Main asphalt ribbon with subtle elevation shading for route readability
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of this.samples) {
      if (s.pos.y < minY) minY = s.pos.y;
      if (s.pos.y > maxY) maxY = s.pos.y;
    }
    const spanY = Math.max(8, maxY - minY);
    tracePath();
    ctx.strokeStyle = '#3a322b';
    ctx.lineWidth = roadPx;
    ctx.stroke();
    if (maxY - minY > 12) {
      ctx.save();
      ctx.lineWidth = Math.max(2, roadPx * 0.55);
      for (let i = 0; i < this.samples.length; i++) {
        const a = this.samples[i];
        const b = this.samples[(i + 1) % this.samples.length];
        const elevFrac = (a.pos.y - minY) / spanY;
        const r = Math.round(58 + elevFrac * 70);
        const g = Math.round(50 + elevFrac * 34);
        const bl = Math.round(43 + elevFrac * 10);
        ctx.strokeStyle = `rgb(${r},${g},${bl})`;
        ctx.beginPath();
        ctx.moveTo(this.toScreenX(a.pos.x), this.toScreenY(a.pos.z));
        ctx.lineTo(this.toScreenX(b.pos.x), this.toScreenY(b.pos.z));
        ctx.stroke();
      }
      ctx.restore();
    }

    // Subtle centerline dashed stencil
    ctx.save();
    tracePath();
    ctx.strokeStyle = 'rgba(239, 229, 209, 0.34)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.restore();

    // Boost pads
    if (this.track.boostPads) {
      ctx.fillStyle = '#38bdf8';
      for (const pad of this.track.boostPads) {
        const sm = this.track.sampleAtS(pad.s);
        const wx = sm.pos.x + sm.right.x * pad.lateralOffset;
        const wz = sm.pos.z + sm.right.z * pad.lateralOffset;
        const sx = this.toScreenX(wx);
        const sy = this.toScreenY(wz);
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Ramps (amber chevron bars)
    if (this.track.ramps) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.6;
      for (const ramp of this.track.ramps) {
        const sm = this.track.sampleAtS(ramp.s);
        const wx = sm.pos.x + sm.right.x * ramp.lateralOffset;
        const wz = sm.pos.z + sm.right.z * ramp.lateralOffset;
        const sx = this.toScreenX(wx);
        const sy = this.toScreenY(wz);
        const ang = Math.atan2(sm.tangent.z, sm.tangent.x);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(-2, -3);
        ctx.lineTo(2, 0);
        ctx.lineTo(-2, 3);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Hazards (muted dots)
    if (this.track.hazards) {
      ctx.fillStyle = palette.hazard;
      ctx.globalAlpha = 0.65;
      for (const hz of this.track.hazards) {
        const sm = this.track.sampleAtS(hz.s);
        const wx = sm.pos.x + sm.right.x * hz.lateralOffset;
        const wz = sm.pos.z + sm.right.z * hz.lateralOffset;
        ctx.beginPath();
        ctx.arc(this.toScreenX(wx), this.toScreenY(wz), 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Pickups (scrap gold squares, repair emerald crosses)
    if (this.track.pickups) {
      for (const pk of this.track.pickups) {
        const sm = this.track.sampleAtS(pk.s);
        const wx = sm.pos.x + sm.right.x * pk.lateralOffset;
        const wz = sm.pos.z + sm.right.z * pk.lateralOffset;
        const sx = this.toScreenX(wx);
        const sy = this.toScreenY(wz);
        if (pk.type === 'repair') {
          ctx.strokeStyle = palette.repair;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sx - 2.5, sy);
          ctx.lineTo(sx + 2.5, sy);
          ctx.moveTo(sx, sy - 2.5);
          ctx.lineTo(sx, sy + 2.5);
          ctx.stroke();
        } else {
          ctx.fillStyle = pk.type === 'nitro' ? palette.nitro : palette.scrap;
          ctx.fillRect(sx - 1.8, sy - 1.8, 3.6, 3.6);
        }
      }
    }

    // Start / Finish checkered gate at s = 0
    const sf = this.track.sampleAtS(0);
    const sfx = this.toScreenX(sf.pos.x);
    const sfy = this.toScreenY(sf.pos.z);
    const perpX = sf.right.x;
    const perpY = sf.right.z;
    const pLen = Math.hypot(perpX, perpY) || 1;
    const nx = (perpX / pLen) * (roadPx * 0.68);
    const ny = (perpY / pLen) * (roadPx * 0.68);
    ctx.strokeStyle = '#0d0907';
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(sfx - nx, sfy - ny);
    ctx.lineTo(sfx + nx, sfy + ny);
    ctx.stroke();
    ctx.strokeStyle = '#efe5d1';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([2.5, 2.5]);
    ctx.beginPath();
    ctx.moveTo(sfx - nx, sfy - ny);
    ctx.lineTo(sfx + nx, sfy + ny);
    ctx.stroke();
    ctx.setLineDash([]);

    // Track length badge (distinguishes 3.0 km Hoover vs 5.1 km Thar scale)
    const kmLabel = `${(this.track.totalLength / 1000).toFixed(1)} KM`;
    ctx.fillStyle = 'rgba(239, 229, 209, 0.52)';
    ctx.font = '700 8.5px "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(kmLabel, w - 7, h - 6);

    ctx.restore();
    this.staticDirty = false;
    this.cachedPaletteMode = colorblindMode;
  }

  render(opts: MinimapRenderOptions): void {
    if (this.staticDirty || this.cachedPaletteMode !== opts.colorblindMode) {
      this.bakeStatic(opts.colorblindMode);
    }

    const ctx = this.ctx;
    const dpr = this.dpr;
    const palette = COLORBLIND_PALETTES[opts.colorblindMode];
    const t = opts.timeSec ?? performance.now() * 0.001;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.staticCanvas, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Draw non-player rivals first, then boss, then player on top
    let playerMarker: HudRivalMarker | null = null;
    const bosses: HudRivalMarker[] = [];

    for (const m of opts.markers) {
      if (m.eliminated) continue;
      if (m.isPlayer) {
        playerMarker = m;
        continue;
      }
      if (m.isBoss) {
        bosses.push(m);
        continue;
      }
      const sx = this.toScreenX(m.pos.x);
      const sy = this.toScreenY(m.pos.z);
      ctx.fillStyle = palette.rival;
      ctx.strokeStyle = '#0d0907';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Warlord Boss: pulsing diamond + mini skull cross
    for (const b of bosses) {
      const sx = this.toScreenX(b.pos.x);
      const sy = this.toScreenY(b.pos.z);
      const pulse = 1 + Math.sin(t * 7) * 0.14;
      const r = 6.2 * pulse;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.fillStyle = palette.boss;
      ctx.strokeStyle = '#0d0907';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Tiny dark skull glyph inside diamond
      ctx.fillStyle = '#0d0907';
      ctx.beginPath();
      ctx.arc(0, -0.6, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-1.2, 1.0, 2.4, 1.5);
      ctx.restore();
    }

    // Player heading arrow
    if (playerMarker) {
      if (typeof opts.playerHeadingRad === 'number' && Number.isFinite(opts.playerHeadingRad)) {
        this.lastPlayerHeading = opts.playerHeadingRad;
      } else if (this.lastPlayerPos) {
        const dx = playerMarker.pos.x - this.lastPlayerPos.x;
        const dz = playerMarker.pos.z - this.lastPlayerPos.z;
        if (dx * dx + dz * dz > 0.04) {
          this.lastPlayerHeading = Math.atan2(dz, dx);
        }
      }
      this.lastPlayerPos = {
        x: playerMarker.pos.x,
        y: playerMarker.pos.y,
        z: playerMarker.pos.z,
      };

      const sx = this.toScreenX(playerMarker.pos.x);
      const sy = this.toScreenY(playerMarker.pos.z);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(this.lastPlayerHeading);
      ctx.fillStyle = palette.player;
      ctx.strokeStyle = '#0d0907';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(7.5, 0);
      ctx.lineTo(-5.2, -4.8);
      ctx.lineTo(-2.6, 0);
      ctx.lineTo(-5.2, 4.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  dispose(): void {
    this.track = null;
    this.samples = [];
    this.canvas.width = 0;
    this.canvas.height = 0;
    this.staticCanvas.width = 0;
    this.staticCanvas.height = 0;
    this.canvas.remove();
  }
}
