/**
 * SCORCHLINE — High-DPI Canvas 2D Top-Down Track Minimap (Junkyard Palette)
 *
 * Pure Canvas 2D renderer (zero Three.js dep). Pre-bakes road ribbon onto an
 * offscreen canvas per track so per-frame blits cost <0.05 ms.
 * Zero font sizes under 16px — crisp stencil minimalism in soot/rust/bone/fire.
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
  private widthCss = 172;
  private heightCss = 136;
  private dpr = 1;
  private lastPlayerPos: Vec3 | null = null;
  private lastPlayerHeading = -Math.PI / 2;
  private staticDirty = true;
  private cachedPaletteMode: ColorblindMode = 'standard';

  constructor(widthPx = 172, heightPx = 136) {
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

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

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

    let avgWidth = 18;
    for (const s of this.samples) avgWidth += s.widthM;
    avgWidth /= this.samples.length + 1;
    const roadPx = Math.max(6, Math.min(11, avgWidth * this.transform.scale * 1.45));

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Soot outline + oxidized rust rim + charcoal road
    tracePath();
    ctx.strokeStyle = 'rgba(10, 8, 7, 0.95)';
    ctx.lineWidth = roadPx + 5;
    ctx.stroke();

    tracePath();
    ctx.strokeStyle = 'rgba(140, 56, 24, 0.72)';
    ctx.lineWidth = roadPx + 2;
    ctx.stroke();

    tracePath();
    ctx.strokeStyle = '#332922';
    ctx.lineWidth = roadPx;
    ctx.stroke();

    // Start / Finish notch at s = 0
    const sf = this.track.sampleAtS(0);
    const sfx = this.toScreenX(sf.pos.x);
    const sfy = this.toScreenY(sf.pos.z);
    const pLen = Math.hypot(sf.right.x, sf.right.z) || 1;
    const nx = (sf.right.x / pLen) * (roadPx * 0.75);
    const ny = (sf.right.z / pLen) * (roadPx * 0.75);
    ctx.strokeStyle = '#ebe1cf';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(sfx - nx, sfy - ny);
    ctx.lineTo(sfx + nx, sfy + ny);
    ctx.stroke();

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
      ctx.strokeStyle = '#0a0807';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    for (const b of bosses) {
      const sx = this.toScreenX(b.pos.x);
      const sy = this.toScreenY(b.pos.z);
      const r = 6.6 * (1 + Math.sin(t * 7) * 0.14);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#0a0807';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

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
      ctx.strokeStyle = '#0a0807';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5.5, -5);
      ctx.lineTo(-2.6, 0);
      ctx.lineTo(-5.5, 5);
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
