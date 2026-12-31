/**
 * SCORCHLINE — Production Audio Engine (`src/audio/AudioEngine.ts`)
 *
 * Dual-deck HTMLAudioElement streaming music player (25-track manifest with
 * 1.2 s equal-power crossfades, category/region auto-advance, dynamic ducking,
 * and procedural industrial synth-rock fallback ONLY on manifest/MP3 load failure)
 * paired with a real-time Web Audio API procedural vehicle & world foley rig:
 *   - Layered cross-plane V8 engine synth (detuned saws + triangle + sub + lope + waveshaper)
 *   - Supercharger / turbo high-Q bandpass whine
 *   - Gear-shift exhaust pop & blow-off valve flutter hiss
 *   - Surface-specific tire skid screech / loose dirt & gravel spray / oil hiss
 *   - Nitro afterburner roar & overheat steam/alarm chirp
 *   - Speed-scaled wind & storm howl ambient bed
 *   - Cooldown-throttled one-shot combat, pickup, countdown, lap, takedown & UI SFX
 */

import { ASSET_BASE_URL, DEFAULT_SETTINGS, MENU_MUSIC_SLOTS } from '../core/constants';
import type { AudioManifestTrack, GameSettings, RegionId, SurfaceId } from '../core/types';

export type MusicMenuSlot =
  | 'title'
  | 'garage'
  | 'map'
  | 'victory'
  | 'defeat'
  | 'credits'
  | (string & {});

export type MusicStingerType = 'victory' | 'defeat' | 'countdown_go' | 'takedown' | 'lap';

export type AudioSettingsInput = GameSettings & {
  /** Optional dedicated engine bus gain [0..1]; defaults to `sfxVolume`. */
  engineVolume?: number;
};

export interface NowPlayingInfo {
  id: string;
  title: string;
  artist: string;
  category: AudioManifestTrack['category'];
  region?: RegionId;
  mood: string;
  license: string;
  attribution: string;
  sourceUrl: string;
  isFallback: boolean;
  paused: boolean;
}

interface MusicDeck {
  el: HTMLAudioElement;
  track: AudioManifestTrack | null;
  fadeGain: number;
  trackVolume: number;
  loadingFailed: boolean;
  onEnded: () => void;
  onError: () => void;
}

interface PendingMusicRequest {
  kind: 'menu' | 'race';
  arg: string;
}

interface FallbackStepState {
  timerId: number | null;
  step: number;
  bpm: number;
  rootHz: number;
  intensity: number;
  active: boolean;
  label: string;
  category: AudioManifestTrack['category'];
  region?: RegionId;
}

const MUSIC_MANIFEST_URL = `${ASSET_BASE_URL}/audio/music/manifest.json`;
const MUSIC_BASE_URL = `${ASSET_BASE_URL}/audio/music`;
const CROSSFADE_SEC = 1.2;
const FADE_TICK_MS = 33;
const IMPACT_COOLDOWN_MS = 60;
const PICKUP_COOLDOWN_MS = 45;
const SHIFT_COOLDOWN_MS = 120;
const OVERHEAT_CHIRP_COOLDOWN_MS = 720;
const HORN_COOLDOWN_MS = 350;
const MANIFEST_RETRY_COOLDOWN_MS = 5000;
const PAUSE_DUCK_FACTOR = 0.25; // ~ -12 dB

const LOOSE_SURFACES = new Set<SurfaceId>(['red_dirt', 'sand', 'red_mud', 'salt_flat']);
const HARD_SURFACES = new Set<SurfaceId>([
  'asphalt',
  'concrete',
  'cracked_asphalt',
  'steel_grate',
  'stone_cobble',
]);

function finiteNum(value: number, fallback: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clamp01(value: number, fallback = 0): number {
  return finiteNum(value, fallback, 0, 1);
}

function safeSetTarget(
  param: AudioParam | null,
  value: number,
  ctx: AudioContext | null,
  timeConstant = 0.03,
  min = -1e6,
  max = 1e6,
): void {
  if (!param || !ctx) return;
  const v = finiteNum(value, 0, min, max);
  const now = ctx.currentTime;
  const tc = finiteNum(timeConstant, 0.03, 0.001, 2.0);
  if (Number.isFinite(now)) {
    param.setTargetAtTime(v, now, tc);
  }
}

function createDistortionCurve(samples = 512, drive = 2.6): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    // Slight asymmetry yields warm even-order V8 exhaust grit
    const shaped = Math.tanh((x + 0.09 * x * x) * drive) / norm;
    curve[i] = finiteNum(shaped, 0, -1, 1);
  }
  return curve;
}

function createNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  mode: 'white' | 'pink',
  seed: number,
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1024, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let s = seed >>> 0;
  const nextRand = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 * 2 - 1;
  };

  if (mode === 'white') {
    for (let i = 0; i < length; i++) {
      data[i] = nextRand();
    }
    return buffer;
  }

  // Paul Kellet pink noise approximation (smooth wind/rumble/gravel texture)
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = nextRand();
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
    data[i] = finiteNum(sample, 0, -1, 1);
  }
  return buffer;
}

function resolveTrackUrl(filename: string): string {
  const trimmed = filename.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  const encodedParts = trimmed.split('/').map((part) => encodeURIComponent(part));
  return `${MUSIC_BASE_URL}/${encodedParts.join('/')}`;
}

function parseManifestPayload(raw: unknown): AudioManifestTrack[] {
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { tracks?: unknown }).tracks)
      ? (raw as { tracks: unknown[] }).tracks
      : [];

  const tracks: AudioManifestTrack[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Partial<AudioManifestTrack>;
    if (typeof t.id !== 'string' || typeof t.filename !== 'string' || t.filename.trim() === '') {
      continue;
    }
    const category =
      t.category === 'menu' ||
      t.category === 'race_usa' ||
      t.category === 'race_europe' ||
      t.category === 'race_india' ||
      t.category === 'stinger'
        ? t.category
        : 'race_usa';
    tracks.push({
      id: t.id,
      title: typeof t.title === 'string' && t.title.length > 0 ? t.title : t.id,
      artist: typeof t.artist === 'string' && t.artist.length > 0 ? t.artist : 'Unknown Artist',
      filename: t.filename,
      category,
      region:
        t.region === 'USA' || t.region === 'Europe' || t.region === 'India' ? t.region : undefined,
      mood: typeof t.mood === 'string' ? t.mood : 'industrial',
      bpmIfKnown: typeof t.bpmIfKnown === 'number' && Number.isFinite(t.bpmIfKnown) ? t.bpmIfKnown : undefined,
      durationSecIfKnown:
        typeof t.durationSecIfKnown === 'number' && Number.isFinite(t.durationSecIfKnown)
          ? t.durationSecIfKnown
          : undefined,
      license: typeof t.license === 'string' ? t.license : 'CC0 / CC-BY',
      attribution: typeof t.attribution === 'string' ? t.attribution : '',
      sourceUrl: typeof t.sourceUrl === 'string' ? t.sourceUrl : '',
      loop: Boolean(t.loop),
      defaultVolume:
        typeof t.defaultVolume === 'number' && Number.isFinite(t.defaultVolume)
          ? finiteNum(t.defaultVolume, 0.85, 0.05, 1.25)
          : 0.85,
    });
  }
  return tracks;
}

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function isAutoplayError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'NotAllowedError';
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'AbortError';
}

export class AudioEngine {
  private settings: AudioSettingsInput = { ...DEFAULT_SETTINGS };
  private disposed = false;
  private unlocked = false;
  private unlockListenersBound = false;
  private hardPaused = false;
  private softPaused = false;
  private stormIntensity = 0;

  // Web Audio graph
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineDuckGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private synthMusicGain: GainNode | null = null;
  private musicDuckGain: GainNode | null = null;

  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;

  // Continuous V8 engine nodes
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineOsc3: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineLfo: OscillatorNode | null = null;
  private engineLfoGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineBodyGain: GainNode | null = null;
  private engineSubGain: GainNode | null = null;

  // Supercharger / turbo whine
  private turboOsc: OscillatorNode | null = null;
  private turboHarmonic: OscillatorNode | null = null;
  private turboFilter: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;

  // Tire skid / gravel spray
  private skidSource: AudioBufferSourceNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;
  private skidGritFilter: BiquadFilterNode | null = null;
  private skidGritGain: GainNode | null = null;
  private skidGain: GainNode | null = null;

  // Nitro afterburner
  private nitroSource: AudioBufferSourceNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private nitroSubOsc: OscillatorNode | null = null;
  private nitroGain: GainNode | null = null;

  // Wind & sandstorm bed
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private stormSource: AudioBufferSourceNode | null = null;
  private stormFilter: BiquadFilterNode | null = null;
  private stormLfo: OscillatorNode | null = null;
  private stormGain: GainNode | null = null;

  // Streaming music player state
  private manifest: AudioManifestTrack[] = [];
  private manifestLoaded = false;
  private manifestFailed = false;
  private lastManifestAttemptMs = 0;
  private manifestPromise: Promise<AudioManifestTrack[]> | null = null;
  private tracksById = new Map<string, AudioManifestTrack>();

  private decks: [MusicDeck, MusicDeck] | null = null;
  private activeDeckIndex: 0 | 1 = 0;
  private activePlaylist: AudioManifestTrack[] = [];
  private activePlaylistIdx = -1;
  private activeMusicCategory: AudioManifestTrack['category'] = 'menu';
  private pendingMusic: PendingMusicRequest | null = null;
  private pendingAutoplayRetry = false;
  private currentTrackId: string | null = null;
  private currentNowPlaying: NowPlayingInfo | null = null;
  private nowPlayingListeners = new Set<(info: NowPlayingInfo | null) => void>();

  // Crossfade & dynamic ducking
  private fadeTimerId: number | null = null;
  private fadeElapsedSec = 0;
  private fadeDurationSec = CROSSFADE_SEC;
  private fadeFromIndex: 0 | 1 | null = null;
  private fadeToIndex: 0 | 1 | null = null;
  private lastTickMs = 0;

  private duckReasons = new Map<string, number>();
  private timedDuckTimers = new Map<string, number>();
  private currentDuckFactor = 1.0;
  private targetDuckFactor = 1.0;

  // Procedural music fallback (only on manifest/MP3 load failure)
  private fallback: FallbackStepState = {
    timerId: null,
    step: 0,
    bpm: 108,
    rootHz: 55,
    intensity: 0.35,
    active: false,
    label: 'Scorchline Industrial Pulse (Offline Fallback)',
    category: 'menu',
  };

  // Foley tracking & cooldowns
  private lastGear = 1;
  private lastShiftMs = 0;
  private lastImpactMs = 0;
  private lastPickupMs = 0;
  private lastBoostMs = 0;
  private lastOverheatChirpMs = 0;
  private lastHornMs = 0;
  private wasNitroOverheated = false;
  private warnLogged = new Set<string>();

  // Bound gesture handlers
  private readonly handleUserGesture = (): void => {
    void this.unlock();
  };

  constructor(initialSettings?: Partial<AudioSettingsInput>) {
    if (initialSettings) {
      this.applySettingsObject(initialSettings);
    }

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      this.createDecks();
      this.bindAutoUnlock();
      void this.loadManifest();
    }
  }

  // ---------------------------------------------------------------------------
  // Lifecycle & Autoplay Unlock
  // ---------------------------------------------------------------------------

  public isUnlocked(): boolean {
    return this.unlocked && (!this.ctx || this.ctx.state === 'running');
  }

  public async unlock(): Promise<boolean> {
    if (this.disposed || typeof window === 'undefined') return false;

    const AudioCtx = getAudioContextConstructor();
    if (!this.ctx && AudioCtx) {
      try {
        this.ctx = new AudioCtx();
        this.buildAudioGraph(this.ctx);
      } catch (err) {
        this.warnOnce('audio_ctx_init', 'AudioContext initialization failed', err);
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Browsers may reject if called outside gesture; keep listeners bound.
      }
    }

    const ctxReady = !this.ctx || this.ctx.state === 'running';
    if (ctxReady) {
      this.unlocked = true;
      this.unbindAutoUnlock();
      this.applyBusVolumes();
      this.updateDeckVolumes();

      if (this.pendingAutoplayRetry && this.decks) {
        const deck = this.decks[this.activeDeckIndex];
        if (deck.track && !this.hardPaused) {
          this.pendingAutoplayRetry = false;
          this.safePlayDeck(deck);
        }
      } else if (this.pendingMusic && !this.hardPaused) {
        const req = this.pendingMusic;
        this.pendingMusic = null;
        if (req.kind === 'menu') {
          this.playMenuMusic(req.arg);
        } else {
          this.playRaceMusic(req.arg);
        }
      } else if (this.fallback.active && !this.hardPaused) {
        this.startFallbackLoop();
      }
    }

    return ctxReady;
  }

  public loadManifest(url: string = MUSIC_MANIFEST_URL): Promise<AudioManifestTrack[]> {
    if (this.manifestLoaded && url === MUSIC_MANIFEST_URL) {
      return Promise.resolve(this.manifest);
    }
    if (this.manifestPromise) {
      return this.manifestPromise;
    }
    if (typeof fetch !== 'function') {
      this.manifestFailed = true;
      return Promise.resolve([]);
    }

    this.lastManifestAttemptMs = Date.now();
    this.manifestPromise = (async () => {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json: unknown = await res.json();
        const parsed = parseManifestPayload(json);
        if (parsed.length === 0) {
          throw new Error('Empty manifest');
        }
        if (this.disposed) return [];
        this.manifest = parsed;
        this.tracksById.clear();
        for (const t of parsed) {
          this.tracksById.set(t.id, t);
        }
        this.manifestLoaded = true;
        this.manifestFailed = false;

        // If a track was requested before manifest finished loading, launch it now
        if (this.pendingMusic && !this.disposed) {
          const req = this.pendingMusic;
          this.pendingMusic = null;
          if (req.kind === 'menu') {
            this.playMenuMusic(req.arg);
          } else {
            this.playRaceMusic(req.arg);
          }
        }
        return this.manifest;
      } catch (err) {
        this.manifestFailed = true;
        this.warnOnce(
          'manifest_load',
          `Music manifest unavailable at "${url}"; using procedural synth-rock fallback.`,
          err,
        );
        if (this.pendingMusic && !this.disposed) {
          const req = this.pendingMusic;
          this.pendingMusic = null;
          this.activateFallbackForRequest(req);
        }
        return [];
      } finally {
        this.manifestPromise = null;
      }
    })();

    return this.manifestPromise;
  }

  public getManifest(): readonly AudioManifestTrack[] {
    return this.manifest;
  }

  public setSettings(settings: Partial<AudioSettingsInput>): void {
    this.applySettingsObject(settings);
    this.applyBusVolumes();
    this.updateDeckVolumes();
  }

  public getSettings(): AudioSettingsInput {
    return { ...this.settings };
  }

  public toggleMute(): boolean {
    this.settings.muted = !this.settings.muted;
    this.applyBusVolumes();
    this.updateDeckVolumes();
    return this.settings.muted;
  }

  public setPaused(paused: boolean): void {
    this.softPaused = paused;
    this.setMusicDucking('pause', paused ? PAUSE_DUCK_FACTOR : null);
    if (this.ctx) {
      safeSetTarget(this.engineDuckGain?.gain ?? null, paused ? 0.08 : 1.0, this.ctx, 0.06, 0, 1);
    }
    this.updateDeckVolumes();
    this.emitNowPlaying();
  }

  public pauseAll(): void {
    this.hardPaused = true;
    this.stopFallbackTimerOnly();
    if (this.decks) {
      this.decks[0].el.pause();
      this.decks[1].el.pause();
    }
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {
        /* ignore suspend errors */
      });
    }
    this.emitNowPlaying();
  }

  public resumeAll(): void {
    if (this.disposed) return;
    this.hardPaused = false;
    if (this.ctx && this.ctx.state === 'suspended' && this.unlocked) {
      void this.ctx.resume().catch(() => {
        /* ignore resume errors */
      });
    }
    if (this.decks) {
      const active = this.decks[this.activeDeckIndex];
      if (active.track && !this.fallback.active) {
        this.safePlayDeck(active);
      }
      if (this.fadeFromIndex !== null) {
        const fading = this.decks[this.fadeFromIndex];
        if (fading.track && fading.fadeGain > 0.01) {
          this.safePlayDeck(fading);
        }
      }
    }
    if (this.fallback.active) {
      this.startFallbackLoop();
    }
    this.applyBusVolumes();
    this.updateDeckVolumes();
    this.emitNowPlaying();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unbindAutoUnlock();
    this.stopFallback();
    this.stopFadeLoop();

    if (typeof window !== 'undefined') {
      for (const timer of this.timedDuckTimers.values()) {
        window.clearTimeout(timer);
      }
    }
    this.timedDuckTimers.clear();
    this.duckReasons.clear();
    this.nowPlayingListeners.clear();

    if (this.decks) {
      for (const deck of this.decks) {
        deck.el.removeEventListener('ended', deck.onEnded);
        deck.el.removeEventListener('error', deck.onError);
        deck.el.pause();
        deck.el.removeAttribute('src');
        deck.el.load();
        deck.track = null;
      }
      this.decks = null;
    }

    const stopNode = (node: OscillatorNode | AudioBufferSourceNode | null): void => {
      if (!node) return;
      try {
        node.stop();
      } catch {
        /* already stopped */
      }
      try {
        node.disconnect();
      } catch {
        /* ignore */
      }
    };

    stopNode(this.engineOsc1);
    stopNode(this.engineOsc2);
    stopNode(this.engineOsc3);
    stopNode(this.engineSubOsc);
    stopNode(this.engineLfo);
    stopNode(this.turboOsc);
    stopNode(this.turboHarmonic);
    stopNode(this.skidSource);
    stopNode(this.nitroSource);
    stopNode(this.nitroSubOsc);
    stopNode(this.windSource);
    stopNode(this.stormSource);
    stopNode(this.stormLfo);

    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineOsc3 = null;
    this.engineSubOsc = null;
    this.engineLfo = null;
    this.turboOsc = null;
    this.turboHarmonic = null;
    this.skidSource = null;
    this.nitroSource = null;
    this.nitroSubOsc = null;
    this.windSource = null;
    this.stormSource = null;
    this.stormLfo = null;

    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      void ctx.close().catch(() => {
        /* ignore close errors */
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Music Player, Crossfade, Ducking & Radio Controls
  // ---------------------------------------------------------------------------

  public playMenuMusic(slot: MusicMenuSlot): void {
    if (this.disposed) return;

    const slotMap: Record<string, string> = {
      title: MENU_MUSIC_SLOTS.title,
      garage: MENU_MUSIC_SLOTS.garage,
      map: MENU_MUSIC_SLOTS.map,
      victory: MENU_MUSIC_SLOTS.victory,
      defeat: MENU_MUSIC_SLOTS.defeat,
      credits: MENU_MUSIC_SLOTS.credits,
    };
    const trackId = slotMap[slot] ?? slot;

    if (!this.manifestLoaded) {
      this.queuePendingMusic({ kind: 'menu', arg: slot });
      if (this.manifestFailed) {
        this.activateFallbackForRequest({ kind: 'menu', arg: slot });
      }
      return;
    }

    const track =
      this.tracksById.get(trackId) ??
      this.manifest.find((t) => t.category === 'menu') ??
      this.manifest[0];

    if (!track) {
      this.activateFallbackForRequest({ kind: 'menu', arg: slot });
      return;
    }

    const shouldLoop = slot !== 'victory' && slot !== 'defeat';
    this.activeMusicCategory = track.category;
    this.activePlaylist = this.getSkipPoolForTrack(track);
    this.activePlaylistIdx = Math.max(
      0,
      this.activePlaylist.findIndex((t) => t.id === track.id),
    );
    this.startTrackOnDeck(track, shouldLoop);
  }

  public playRaceMusic(trackIdOrRegion: string): void {
    if (this.disposed) return;

    if (!this.manifestLoaded) {
      this.queuePendingMusic({ kind: 'race', arg: trackIdOrRegion });
      if (this.manifestFailed) {
        this.activateFallbackForRequest({ kind: 'race', arg: trackIdOrRegion });
      }
      return;
    }

    const track = this.resolveRaceTrack(trackIdOrRegion);
    if (!track) {
      this.activateFallbackForRequest({ kind: 'race', arg: trackIdOrRegion });
      return;
    }

    this.activeMusicCategory = track.category;
    const categoryTracks = this.manifest.filter((t) => t.category === track.category);
    this.activePlaylist =
      categoryTracks.length > 0
        ? categoryTracks
        : this.manifest.filter((t) => t.category !== 'stinger');
    this.activePlaylistIdx = Math.max(
      0,
      this.activePlaylist.findIndex((t) => t.id === track.id),
    );

    const loopSingle = this.activePlaylist.length <= 1;
    this.startTrackOnDeck(track, loopSingle);
  }

  public nextTrack(): NowPlayingInfo | null {
    return this.stepTrack(1);
  }

  public prevTrack(): NowPlayingInfo | null {
    return this.stepTrack(-1);
  }

  public getNowPlaying(): NowPlayingInfo | null {
    if (!this.currentNowPlaying) return null;
    return { ...this.currentNowPlaying };
  }

  public onNowPlayingChange(cb: (info: NowPlayingInfo | null) => void): () => void {
    this.nowPlayingListeners.add(cb);
    return () => {
      this.nowPlayingListeners.delete(cb);
    };
  }

  public setMusicDucking(reason: string, factor: number | null): void {
    if (factor === null) {
      this.duckReasons.delete(reason);
    } else {
      this.duckReasons.set(reason, clamp01(factor, 1));
    }
    this.recomputeDuckTarget();
  }

  public duckMusic(factor: number, durationSec = 1.0): void {
    const key = 'transient_duck';
    const clampedFactor = clamp01(factor, 0.4);
    const ms = Math.max(80, Math.round(finiteNum(durationSec, 1.0, 0.08, 15) * 1000));
    this.setMusicDucking(key, clampedFactor);
    const prev = this.timedDuckTimers.get(key);
    if (prev !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(prev);
    }
    if (typeof window !== 'undefined') {
      const id = window.setTimeout(() => {
        this.timedDuckTimers.delete(key);
        this.setMusicDucking(key, null);
      }, ms);
      this.timedDuckTimers.set(key, id);
    }
  }

  public setStormIntensity(intensity: number): void {
    this.stormIntensity = clamp01(intensity, 0);
  }

  /** Enable/disable continuous engine & wind bed (e.g. quiet in menus vs live in garage/race). */
  public setVehicleAudioIdle(enabled: boolean): void {
    if (!enabled) {
      this.updateVehicleAudio(0, 7000, 0, 0, 0, false, false, 1, 0, 'asphalt', false, 0);
    }
  }

  public playStinger(type: MusicStingerType): void {
    if (this.disposed) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) return;

    const now = ctx.currentTime;
    switch (type) {
      case 'victory': {
        this.duckMusic(0.3, 2.2);
        this.playChordBurst([146.83, 220, 293.66, 369.99], now, 1.6, 'sawtooth', 0.22, 1600);
        this.playChordBurst([293.66, 440, 587.33], now + 0.22, 1.5, 'triangle', 0.16, 2600);
        this.playCrashBurst(now, 0.22, 1.4);
        this.playSubDrop(now, 92, 42, 0.9, 0.34);
        break;
      }
      case 'defeat': {
        this.duckMusic(0.28, 2.2);
        this.playChordBurst([110, 130.81, 164.81], now, 1.5, 'sawtooth', 0.2, 650);
        this.playSubDrop(now, 120, 34, 1.6, 0.38);
        this.playToneSweep(340, 82, now + 0.08, 1.25, 'sawtooth', 0.14, 700);
        break;
      }
      case 'countdown_go': {
        this.duckMusic(0.45, 0.9);
        this.playToneSweep(220, 440, now, 0.35, 'sawtooth', 0.22, 2400);
        this.playChordBurst([293.66, 440, 587.33], now, 0.55, 'sawtooth', 0.2, 2200);
        this.playNoiseBurst(now, 0.28, 900, 1.1, 'bandpass', 0.16);
        break;
      }
      case 'takedown': {
        this.duckMusic(0.36, 1.15);
        this.playSubDrop(now, 135, 32, 0.55, 0.45);
        this.playNoiseBurst(now, 0.32, 1100, 1.8, 'bandpass', 0.28);
        this.playChordBurst([220, 311.13, 440], now + 0.03, 0.48, 'sawtooth', 0.18, 2100);
        break;
      }
      case 'lap': {
        this.duckMusic(0.6, 0.55);
        this.playToneSweep(587.33, 587.33, now, 0.16, 'triangle', 0.18, 3200);
        this.playToneSweep(880, 880, now + 0.11, 0.34, 'triangle', 0.2, 3600);
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Real-Time Procedural Vehicle & World Foley
  // ---------------------------------------------------------------------------

  public updateVehicleAudio(
    rpm: number,
    redline: number,
    throttle: number,
    speedMs: number,
    turboSpool: number,
    nitroActive: boolean,
    nitroOverheated: boolean,
    gear: number,
    wheelSlipMax: number,
    surface: SurfaceId,
    airborne: boolean,
    masterScale = 1.0,
  ): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running') return;

    const safeRedline = finiteNum(redline, 7000, 1500, 16000);
    const safeRpm = finiteNum(rpm, 850, 0, safeRedline * 1.25);
    const rpmNorm = finiteNum(safeRpm / safeRedline, 0.12, 0, 1.25);
    const thr = clamp01(throttle, 0);
    const speed = finiteNum(Math.abs(speedMs), 0, 0, 140);
    const spool = clamp01(turboSpool, 0);
    const slip = clamp01(wheelSlipMax, 0);
    const scale = clamp01(masterScale, 1);
    const safeGear = Number.isFinite(gear) ? Math.round(gear) : 1;

    // 1. Layered cross-plane V8 engine synth
    const baseHz = 36 + rpmNorm * 148 + (nitroActive ? 14 : 0) + (airborne ? 6 * thr : 0);
    const clampedHz = finiteNum(baseHz, 44, 28, 320);

    safeSetTarget(this.engineOsc1?.frequency ?? null, clampedHz, ctx, 0.025, 24, 420);
    safeSetTarget(this.engineOsc2?.frequency ?? null, clampedHz * 1.008, ctx, 0.025, 24, 420);
    safeSetTarget(this.engineOsc3?.frequency ?? null, clampedHz * 0.5, ctx, 0.025, 16, 220);
    safeSetTarget(this.engineSubOsc?.frequency ?? null, clampedHz * 0.5, ctx, 0.025, 16, 220);

    // Choppy cam lope LFO softens as RPM rises
    const lopeRate = 10 + rpmNorm * 28;
    const lopeDepth = (1 - Math.min(1, rpmNorm * 1.35)) * 0.065 * scale;
    safeSetTarget(this.engineLfo?.frequency ?? null, lopeRate, ctx, 0.05, 4, 60);
    safeSetTarget(this.engineLfoGain?.gain ?? null, lopeDepth, ctx, 0.05, 0, 0.25);

    const filterCut = 175 + rpmNorm * 1450 + thr * 920 + (nitroActive ? 550 : 0);
    const filterQ = 1.6 + thr * 1.15 + rpmNorm * 0.55;
    safeSetTarget(this.engineFilter?.frequency ?? null, filterCut, ctx, 0.03, 90, 4800);
    safeSetTarget(this.engineFilter?.Q ?? null, filterQ, ctx, 0.04, 0.5, 6);

    const airAtten = airborne ? 0.78 : 1.0;
    const idlePresence = 0.085 + rpmNorm * 0.095 + thr * 0.14;
    safeSetTarget(
      this.engineBodyGain?.gain ?? null,
      idlePresence * airAtten * scale,
      ctx,
      0.035,
      0,
      0.55,
    );
    safeSetTarget(
      this.engineSubGain?.gain ?? null,
      (0.065 + thr * 0.09 + rpmNorm * 0.04) * airAtten * scale,
      ctx,
      0.04,
      0,
      0.35,
    );

    // 2. Supercharger / turbo high-Q whine
    const turboFreq = 860 + spool * 2650 + rpmNorm * 650;
    const turboLevel = Math.pow(spool, 1.3) * (0.045 + thr * 0.065) * scale;
    safeSetTarget(this.turboOsc?.frequency ?? null, turboFreq, ctx, 0.03, 400, 6000);
    safeSetTarget(this.turboHarmonic?.frequency ?? null, turboFreq * 1.5, ctx, 0.03, 600, 9000);
    safeSetTarget(this.turboFilter?.frequency ?? null, turboFreq, ctx, 0.03, 400, 6500);
    safeSetTarget(this.turboGain?.gain ?? null, turboLevel, ctx, 0.04, 0, 0.25);

    // 3. Gear shift exhaust pop & BOV hiss
    const nowMs = Date.now();
    if (
      scale > 0.05 &&
      safeGear !== this.lastGear &&
      this.lastGear !== 0 &&
      safeGear !== 0 &&
      speed > 2.5 &&
      nowMs - this.lastShiftMs >= SHIFT_COOLDOWN_MS
    ) {
      this.lastShiftMs = nowMs;
      const isUpshift = safeGear > this.lastGear && this.lastGear >= 1;
      this.triggerShiftPop(isUpshift, spool, scale);
    }
    this.lastGear = safeGear;

    // 4. Surface-specific tire skid screech vs. dirt/gravel/sand hiss
    const speedFrac = clamp01(speed / 55, 0);
    let skidFreq = 1350;
    let skidQ = 5.5;
    let skidLevel = 0;
    let gritLevel = 0;
    let gritFreq = 2600;

    if (!airborne && speed > 1.8 && scale > 0.01) {
      if (LOOSE_SURFACES.has(surface)) {
        const dustBias = surface === 'sand' ? 0.08 : surface === 'red_dirt' ? 0.065 : 0.05;
        skidFreq = surface === 'sand' ? 620 : surface === 'salt_flat' ? 1150 : 840;
        skidQ = surface === 'salt_flat' ? 1.8 : 1.05;
        skidLevel = (speedFrac * dustBias + slip * 0.22) * scale;
        gritFreq = 2100 + speedFrac * 1800;
        gritLevel = (speedFrac * 0.035 + slip * 0.1) * scale;
      } else if (surface === 'oil_slick') {
        skidFreq = 420;
        skidQ = 0.85;
        skidLevel = (speedFrac * 0.04 + slip * 0.12) * scale;
        gritLevel = 0;
      } else if (HARD_SURFACES.has(surface)) {
        const screech = Math.max(0, slip - 0.18) / 0.82;
        skidFreq = 1120 + screech * 760 + (surface === 'steel_grate' ? 220 : 0);
        skidQ = 5.2 + screech * 3.4;
        skidLevel = screech * (0.14 + speedFrac * 0.1) * scale;
        gritFreq = 3200;
        gritLevel = screech * 0.028 * scale;
      }
    }

    safeSetTarget(this.skidFilter?.frequency ?? null, skidFreq, ctx, 0.04, 180, 4800);
    safeSetTarget(this.skidFilter?.Q ?? null, skidQ, ctx, 0.04, 0.4, 12);
    safeSetTarget(this.skidGain?.gain ?? null, skidLevel, ctx, 0.035, 0, 0.35);
    safeSetTarget(this.skidGritFilter?.frequency ?? null, gritFreq, ctx, 0.04, 800, 7500);
    safeSetTarget(this.skidGritGain?.gain ?? null, gritLevel, ctx, 0.04, 0, 0.2);

    // 5. Nitro afterburner roar & overheat chirp
    const nitroOn = nitroActive && !nitroOverheated && scale > 0.01;
    safeSetTarget(
      this.nitroFilter?.frequency ?? null,
      nitroOn ? 460 + speedFrac * 340 : 220,
      ctx,
      0.04,
      100,
      2000,
    );
    safeSetTarget(
      this.nitroSubOsc?.frequency ?? null,
      nitroOn ? 62 + speedFrac * 26 : 52,
      ctx,
      0.04,
      36,
      160,
    );
    safeSetTarget(this.nitroGain?.gain ?? null, nitroOn ? 0.28 * scale : 0, ctx, 0.03, 0, 0.45);

    if (nitroOverheated && scale > 0.05) {
      if (!this.wasNitroOverheated || nowMs - this.lastOverheatChirpMs >= OVERHEAT_CHIRP_COOLDOWN_MS) {
        this.lastOverheatChirpMs = nowMs;
        this.triggerOverheatChirp(!this.wasNitroOverheated);
      }
    }
    this.wasNitroOverheated = nitroOverheated;

    // 6. Speed-scaled wind & dust-storm howl bed
    const windFreq = 180 + speedFrac * 740 + this.stormIntensity * 180;
    const windLevel = (0.025 + speedFrac * 0.16) * (0.35 + scale * 0.65);
    const stormLevel = this.stormIntensity * (0.14 + speedFrac * 0.08);
    safeSetTarget(this.windFilter?.frequency ?? null, windFreq, ctx, 0.08, 100, 2600);
    safeSetTarget(this.windGain?.gain ?? null, windLevel, ctx, 0.08, 0, 0.35);
    safeSetTarget(
      this.stormFilter?.frequency ?? null,
      340 + this.stormIntensity * 180 + speedFrac * 110,
      ctx,
      0.12,
      160,
      1200,
    );
    safeSetTarget(this.stormGain?.gain ?? null, stormLevel, ctx, 0.12, 0, 0.32);
  }

  // ---------------------------------------------------------------------------
  // One-Shot Combat, Pickup, Event & UI SFX
  // ---------------------------------------------------------------------------

  public playImpact(intensity: number, spiked = false): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;

    const nowMs = Date.now();
    if (nowMs - this.lastImpactMs < IMPACT_COOLDOWN_MS) return;
    this.lastImpactMs = nowMs;

    const amt = finiteNum(intensity, 0.6, 0.1, 1.5);
    const now = ctx.currentTime;

    // Deep chassis thud
    this.playSubDrop(now, 145 + amt * 45, 38, 0.18 + amt * 0.08, Math.min(0.55, 0.22 + amt * 0.25));
    // Crunch burst
    this.playNoiseBurst(
      now,
      0.12 + amt * 0.14,
      650 + amt * 520,
      1.1,
      'bandpass',
      Math.min(0.45, 0.16 + amt * 0.2),
    );
    // Metallic clang resonance
    this.playToneSweep(
      320 + amt * 180,
      190 + amt * 80,
      now,
      0.16,
      'square',
      Math.min(0.18, 0.06 + amt * 0.08),
      1800,
    );

    if (spiked) {
      // Razor-sharp armor spike tear/scrape
      this.playNoiseBurst(now, 0.22, 3400, 4.2, 'bandpass', Math.min(0.28, 0.12 + amt * 0.12));
      this.playToneSweep(1650, 720, now, 0.14, 'sawtooth', Math.min(0.14, 0.07 + amt * 0.05), 4200);
    }
  }

  public playShunt(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playNoiseBurst(now, 0.22, 1200, 2.2, 'bandpass', 0.28);
    this.playSubDrop(now, 180, 56, 0.18, 0.34);
    this.playToneSweep(280, 110, now, 0.16, 'sawtooth', 0.16, 1200);
  }

  public playWreckExplosion(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.duckMusic(0.32, 1.4);
    this.playSubDrop(now, 125, 24, 0.95, 0.6);
    this.playNoiseBurst(now, 1.1, 420, 0.7, 'lowpass', 0.55);
    this.playNoiseBurst(now + 0.04, 0.65, 1950, 1.4, 'bandpass', 0.28);
    this.playCrashBurst(now, 0.24, 0.95);
  }

  public playScrapPickup(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const nowMs = Date.now();
    if (nowMs - this.lastPickupMs < PICKUP_COOLDOWN_MS) return;
    this.lastPickupMs = nowMs;

    const now = ctx.currentTime;
    this.playToneSweep(880, 920, now, 0.075, 'triangle', 0.18, 4200);
    this.playToneSweep(1318.5, 1340, now + 0.06, 0.14, 'triangle', 0.2, 5200);
    this.playNoiseBurst(now, 0.045, 4200, 4.0, 'bandpass', 0.08);
  }

  public playRepairPickup(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const nowMs = Date.now();
    if (nowMs - this.lastPickupMs < PICKUP_COOLDOWN_MS) return;
    this.lastPickupMs = nowMs;

    const now = ctx.currentTime;
    this.playNoiseBurst(now, 0.16, 2600, 2.2, 'bandpass', 0.12);
    this.playToneSweep(523.25, 523.25, now, 0.11, 'sine', 0.18, 3000);
    this.playToneSweep(659.25, 659.25, now + 0.07, 0.13, 'sine', 0.18, 3400);
    this.playToneSweep(783.99, 783.99, now + 0.14, 0.24, 'triangle', 0.2, 3800);
  }

  public playBoostPad(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const nowMs = Date.now();
    if (nowMs - this.lastBoostMs < 80) return;
    this.lastBoostMs = nowMs;

    const now = ctx.currentTime;
    this.playToneSweep(180, 960, now, 0.38, 'sawtooth', 0.2, 2600);
    this.playNoiseBurst(now, 0.42, 1600, 1.8, 'bandpass', 0.26);
    this.playSubDrop(now, 140, 58, 0.32, 0.32);
  }

  public playCountdownBeep(isGo: boolean): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    if (isGo) {
      this.playStinger('countdown_go');
      return;
    }
    this.duckMusic(0.55, 0.45);
    this.playToneSweep(440, 434, now, 0.18, 'sawtooth', 0.2, 1800);
    this.playToneSweep(220, 217, now, 0.18, 'square', 0.12, 950);
  }

  public playLapChime(isFinal: boolean): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.duckMusic(0.58, isFinal ? 0.95 : 0.55);
    if (isFinal) {
      this.playToneSweep(587.33, 587.33, now, 0.18, 'triangle', 0.22, 3400);
      this.playToneSweep(880, 880, now + 0.12, 0.22, 'triangle', 0.22, 4000);
      this.playToneSweep(1174.66, 1174.66, now + 0.24, 0.48, 'sawtooth', 0.16, 2800);
    } else {
      this.playToneSweep(523.25, 523.25, now, 0.16, 'triangle', 0.19, 3200);
      this.playToneSweep(783.99, 783.99, now + 0.11, 0.34, 'triangle', 0.2, 3600);
    }
  }

  public playTakedown(): void {
    this.playStinger('takedown');
  }

  public playUiClick(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playToneSweep(720, 320, now, 0.04, 'triangle', 0.12, 2400);
    this.playNoiseBurst(now, 0.025, 2900, 3.0, 'bandpass', 0.08);
  }

  public playUiConfirm(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playToneSweep(380, 260, now, 0.06, 'square', 0.09, 1400);
    this.playToneSweep(560, 840, now + 0.03, 0.12, 'triangle', 0.14, 3000);
  }

  public playUpgradeClank(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    // Ratchet ticks + heavy pneumatic wrench bolt lock
    this.playNoiseBurst(now, 0.04, 3600, 4.5, 'bandpass', 0.14);
    this.playNoiseBurst(now + 0.065, 0.04, 4100, 4.5, 'bandpass', 0.14);
    this.playSubDrop(now + 0.12, 165, 58, 0.16, 0.3);
    this.playToneSweep(640, 220, now + 0.12, 0.14, 'square', 0.14, 2100);
    this.playToneSweep(980, 980, now + 0.13, 0.2, 'triangle', 0.09, 3200);
  }

  public playHorn(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const nowMs = Date.now();
    if (nowMs - this.lastHornMs < HORN_COOLDOWN_MS) return;
    this.lastHornMs = nowMs;

    const now = ctx.currentTime;
    // Gritty wasteland twin air-horn (minor third dissonance)
    this.playChordBurst([196, 233.08, 293.66], now, 0.42, 'sawtooth', 0.16, 1350);
  }

  // ---------------------------------------------------------------------------
  // Private: Audio Graph Construction
  // ---------------------------------------------------------------------------

  private buildAudioGraph(ctx: AudioContext): void {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.15;

    const masterGain = ctx.createGain();
    const sfxGain = ctx.createGain();
    const engineGain = ctx.createGain();
    const engineDuckGain = ctx.createGain();
    const ambientGain = ctx.createGain();
    const synthMusicGain = ctx.createGain();
    const musicDuckGain = ctx.createGain();

    engineDuckGain.gain.value = 1.0;
    musicDuckGain.gain.value = 1.0;

    sfxGain.connect(comp);
    engineGain.connect(engineDuckGain);
    engineDuckGain.connect(comp);
    ambientGain.connect(comp);
    synthMusicGain.connect(musicDuckGain);
    musicDuckGain.connect(comp);

    comp.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.masterGain = masterGain;
    this.sfxGain = sfxGain;
    this.engineGain = engineGain;
    this.engineDuckGain = engineDuckGain;
    this.ambientGain = ambientGain;
    this.synthMusicGain = synthMusicGain;
    this.musicDuckGain = musicDuckGain;

    this.whiteNoiseBuffer = createNoiseBuffer(ctx, 2.0, 'white', 0x5c012345);
    this.pinkNoiseBuffer = createNoiseBuffer(ctx, 2.5, 'pink', 0x91e10da5);

    this.buildEngineRig(ctx, engineGain);
    this.buildTurboRig(ctx, engineGain);
    this.buildSkidRig(ctx, sfxGain);
    this.buildNitroRig(ctx, sfxGain);
    this.buildWindRig(ctx, ambientGain);

    this.applyBusVolumes();
  }

  private buildEngineRig(ctx: AudioContext, destination: AudioNode): void {
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 42;

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.value = 42.35;

    const osc3 = ctx.createOscillator();
    osc3.type = 'triangle';
    osc3.frequency.value = 21;

    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.value = 21;

    const mixGain = ctx.createGain();
    mixGain.gain.value = 0.36;

    const shaper = ctx.createWaveShaper();
    shaper.curve = createDistortionCurve(512, 2.5);
    shaper.oversample = 'none';

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    filter.Q.value = 2.1;

    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.0;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.0;

    // Cam-lope amplitude modulation
    const lfo = ctx.createOscillator();
    lfo.type = 'triangle';
    lfo.frequency.value = 12;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0;

    osc1.connect(mixGain);
    osc2.connect(mixGain);
    osc3.connect(mixGain);
    mixGain.connect(shaper);
    shaper.connect(filter);
    filter.connect(bodyGain);
    bodyGain.connect(destination);

    lfo.connect(lfoGain);
    lfoGain.connect(bodyGain.gain);

    subOsc.connect(subGain);
    subGain.connect(destination);

    osc1.start();
    osc2.start();
    osc3.start();
    subOsc.start();
    lfo.start();

    this.engineOsc1 = osc1;
    this.engineOsc2 = osc2;
    this.engineOsc3 = osc3;
    this.engineSubOsc = subOsc;
    this.engineFilter = filter;
    this.engineBodyGain = bodyGain;
    this.engineSubGain = subGain;
    this.engineLfo = lfo;
    this.engineLfoGain = lfoGain;
  }

  private buildTurboRig(ctx: AudioContext, destination: AudioNode): void {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 1100;

    const harmonic = ctx.createOscillator();
    harmonic.type = 'sine';
    harmonic.frequency.value = 1650;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 6.5;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    osc.connect(filter);
    harmonic.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    osc.start();
    harmonic.start();

    this.turboOsc = osc;
    this.turboHarmonic = harmonic;
    this.turboFilter = filter;
    this.turboGain = gain;
  }

  private buildSkidRig(ctx: AudioContext, destination: AudioNode): void {
    if (!this.whiteNoiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1300;
    filter.Q.value = 5.0;

    const gritFilter = ctx.createBiquadFilter();
    gritFilter.type = 'highpass';
    gritFilter.frequency.value = 2600;

    const gritGain = ctx.createGain();
    gritGain.gain.value = 0;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    src.connect(gritFilter);
    gritFilter.connect(gritGain);
    gritGain.connect(destination);

    src.start();

    this.skidSource = src;
    this.skidFilter = filter;
    this.skidGritFilter = gritFilter;
    this.skidGritGain = gritGain;
    this.skidGain = gain;
  }

  private buildNitroRig(ctx: AudioContext, destination: AudioNode): void {
    if (!this.pinkNoiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 460;
    filter.Q.value = 1.6;

    const sub = ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.value = 64;

    const subFilter = ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.value = 180;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(gain);
    sub.connect(subFilter);
    subFilter.connect(gain);
    gain.connect(destination);

    src.start();
    sub.start();

    this.nitroSource = src;
    this.nitroFilter = filter;
    this.nitroSubOsc = sub;
    this.nitroGain = gain;
  }

  private buildWindRig(ctx: AudioContext, destination: AudioNode): void {
    if (!this.pinkNoiseBuffer) return;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.pinkNoiseBuffer;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 1.4;

    const windGain = ctx.createGain();
    windGain.gain.value = 0;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(destination);

    // Eerie dust-storm howl layer
    const stormSrc = ctx.createBufferSource();
    stormSrc.buffer = this.pinkNoiseBuffer;
    stormSrc.loop = true;

    const stormFilter = ctx.createBiquadFilter();
    stormFilter.type = 'bandpass';
    stormFilter.frequency.value = 390;
    stormFilter.Q.value = 5.2;

    const stormLfo = ctx.createOscillator();
    stormLfo.type = 'sine';
    stormLfo.frequency.value = 0.23;
    const stormLfoGain = ctx.createGain();
    stormLfoGain.gain.value = 110;
    stormLfo.connect(stormLfoGain);
    stormLfoGain.connect(stormFilter.frequency);

    const stormGain = ctx.createGain();
    stormGain.gain.value = 0;

    stormSrc.connect(stormFilter);
    stormFilter.connect(stormGain);
    stormGain.connect(destination);

    windSrc.start();
    stormSrc.start();
    stormLfo.start();

    this.windSource = windSrc;
    this.windFilter = windFilter;
    this.windGain = windGain;
    this.stormSource = stormSrc;
    this.stormFilter = stormFilter;
    this.stormLfo = stormLfo;
    this.stormGain = stormGain;
  }

  // ---------------------------------------------------------------------------
  // Private: One-Shot Synth Helpers
  // ---------------------------------------------------------------------------

  private triggerShiftPop(isUpshift: boolean, turboSpool: number, scale: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.engineGain) return;
    const now = ctx.currentTime;
    const popGain = (isUpshift ? 0.22 : 0.14) * scale;

    // Exhaust crack / backfire pop
    this.playNoiseBurst(now, isUpshift ? 0.08 : 0.12, isUpshift ? 540 : 380, 1.3, 'bandpass', popGain, this.engineGain);
    this.playSubDrop(now, isUpshift ? 115 : 88, 42, 0.09, popGain * 0.9, this.engineGain);

    // Blow-off valve flutter hiss on upshift under boost
    if (isUpshift && turboSpool > 0.22) {
      const bovAmp = Math.min(0.14, turboSpool * 0.12) * scale;
      this.playNoiseBurst(now + 0.015, 0.11, 2850, 3.2, 'bandpass', bovAmp, this.engineGain);
      this.playNoiseBurst(now + 0.095, 0.09, 2400, 3.4, 'bandpass', bovAmp * 0.65, this.engineGain);
    }
  }

  private triggerOverheatChirp(isInitial: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    if (isInitial) {
      this.playNoiseBurst(now, 0.36, 3600, 1.8, 'bandpass', 0.2);
    }
    this.playToneSweep(1240, 920, now, 0.09, 'square', 0.09, 3000);
    this.playToneSweep(980, 740, now + 0.11, 0.09, 'square', 0.075, 2800);
  }

  private playSubDrop(
    startTime: number,
    startHz: number,
    endHz: number,
    durationSec: number,
    peakGain: number,
    target: AudioNode | null = this.sfxGain,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !target) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = finiteNum(startHz, 110, 20, 400);
    const f1 = finiteNum(endHz, 36, 16, 200);
    const dur = finiteNum(durationSec, 0.2, 0.02, 4);
    const amp = finiteNum(peakGain, 0.2, 0.001, 0.9);

    osc.frequency.setValueAtTime(f0, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(16, f1), startTime + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(amp, startTime + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    osc.connect(g);
    g.connect(target);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  private playToneSweep(
    startHz: number,
    endHz: number,
    startTime: number,
    durationSec: number,
    type: OscillatorType,
    peakGain: number,
    filterCutHz: number,
    target: AudioNode | null = this.sfxGain,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !target) return;
    const dur = finiteNum(durationSec, 0.15, 0.015, 4);
    const f0 = finiteNum(startHz, 440, 24, 12000);
    const f1 = finiteNum(endHz, f0, 24, 12000);
    const amp = finiteNum(peakGain, 0.15, 0.001, 0.7);
    const cut = finiteNum(filterCutHz, 3000, 120, 14000);

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, startTime);
    if (Math.abs(f1 - f0) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(f1, startTime + dur);
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cut, startTime);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(amp, startTime + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(target);
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      g.disconnect();
    };
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  private playNoiseBurst(
    startTime: number,
    durationSec: number,
    freqHz: number,
    q: number,
    filterType: BiquadFilterType,
    peakGain: number,
    target: AudioNode | null = this.sfxGain,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !target || !this.whiteNoiseBuffer) return;
    const dur = finiteNum(durationSec, 0.15, 0.015, 3);
    const amp = finiteNum(peakGain, 0.18, 0.001, 0.85);
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(finiteNum(freqHz, 1200, 80, 12000), startTime);
    filter.Q.setValueAtTime(finiteNum(q, 1.5, 0.2, 16), startTime);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(amp, startTime + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(target);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      g.disconnect();
    };
    src.start(startTime, Math.random() * 0.6, dur + 0.03);
  }

  private playCrashBurst(startTime: number, peakGain: number, durationSec: number): void {
    this.playNoiseBurst(startTime, durationSec, 4800, 0.7, 'highpass', peakGain);
  }

  private playChordBurst(
    freqs: readonly number[],
    startTime: number,
    durationSec: number,
    type: OscillatorType,
    totalGain: number,
    filterCutHz: number,
  ): void {
    const perNote = totalGain / Math.max(1, freqs.length);
    for (const f of freqs) {
      this.playToneSweep(f, f, startTime, durationSec, type, perNote, filterCutHz);
    }
  }

  // ---------------------------------------------------------------------------
  // Private: Streaming Decks, Playlist Resolution & Crossfade
  // ---------------------------------------------------------------------------

  private createDecks(): void {
    const makeDeck = (index: 0 | 1): MusicDeck => {
      const el = document.createElement('audio');
      el.preload = 'none';
      el.crossOrigin = 'anonymous';
      el.volume = 0;

      const deck: MusicDeck = {
        el,
        track: null,
        fadeGain: 0,
        trackVolume: 0.85,
        loadingFailed: false,
        onEnded: () => {
          if (this.disposed || this.activeDeckIndex !== index) return;
          if (!el.loop) {
            this.handleTrackEnded();
          }
        },
        onError: () => {
          if (this.disposed || !deck.track) return;
          // Ignore empty src reset errors during dispose/unload
          if (!el.getAttribute('src')) return;
          deck.loadingFailed = true;
          this.warnOnce(
            `track_err_${deck.track.id}`,
            `Failed to load track "${deck.track.title}" (${deck.track.filename}); falling back to synth pulse.`,
          );
          if (this.activeDeckIndex === index) {
            this.activateFallbackForTrack(deck.track);
          }
        },
      };

      el.addEventListener('ended', deck.onEnded);
      el.addEventListener('error', deck.onError);
      return deck;
    };

    this.decks = [makeDeck(0), makeDeck(1)];
  }

  private queuePendingMusic(req: PendingMusicRequest): void {
    this.pendingMusic = req;
    if (
      !this.manifestLoaded &&
      !this.manifestPromise &&
      Date.now() - this.lastManifestAttemptMs > MANIFEST_RETRY_COOLDOWN_MS
    ) {
      void this.loadManifest();
    }
  }

  private resolveRaceTrack(trackIdOrRegion: string): AudioManifestTrack | null {
    const key = trackIdOrRegion.trim();
    const lower = key.toLowerCase();

    const byId = this.tracksById.get(key);
    if (byId) return byId;

    const byFilename = this.manifest.find((t) => t.filename.toLowerCase() === lower);
    if (byFilename) return byFilename;

    const byTitle = this.manifest.find((t) => t.title.toLowerCase() === lower);
    if (byTitle) return byTitle;

    if (lower === 'usa' || lower === 'race_usa') {
      return this.manifest.find((t) => t.category === 'race_usa') ?? null;
    }
    if (lower === 'europe' || lower === 'race_europe') {
      return this.manifest.find((t) => t.category === 'race_europe') ?? null;
    }
    if (lower === 'india' || lower === 'race_india') {
      return this.manifest.find((t) => t.category === 'race_india') ?? null;
    }

    return (
      this.manifest.find((t) => t.category.startsWith('race_')) ??
      this.manifest.find((t) => t.category !== 'stinger') ??
      this.manifest[0] ??
      null
    );
  }

  private getSkipPoolForTrack(track: AudioManifestTrack): AudioManifestTrack[] {
    const sameCat = this.manifest.filter(
      (t) =>
        t.category === track.category &&
        t.id !== MENU_MUSIC_SLOTS.victory &&
        t.id !== MENU_MUSIC_SLOTS.defeat,
    );
    if (sameCat.length > 1) return sameCat;
    const allPlayable = this.manifest.filter(
      (t) =>
        t.category !== 'stinger' &&
        t.id !== MENU_MUSIC_SLOTS.victory &&
        t.id !== MENU_MUSIC_SLOTS.defeat,
    );
    return allPlayable.length > 0 ? allPlayable : this.manifest;
  }

  private startTrackOnDeck(track: AudioManifestTrack, loop: boolean): void {
    if (this.disposed || !this.decks) return;

    // Avoid jarring restart if identical track is already active and healthy
    const currentDeck = this.decks[this.activeDeckIndex];
    if (
      this.currentTrackId === track.id &&
      currentDeck.track?.id === track.id &&
      !currentDeck.loadingFailed &&
      !this.fallback.active
    ) {
      currentDeck.el.loop = loop;
      if (!this.hardPaused && currentDeck.el.paused) {
        this.safePlayDeck(currentDeck);
      }
      return;
    }

    this.stopFallback();

    const prevIndex = this.activeDeckIndex;
    const nextIndex: 0 | 1 = prevIndex === 0 ? 1 : 0;
    const nextDeck = this.decks[nextIndex];
    const prevDeck = this.decks[prevIndex];

    const hadActiveAudio =
      prevDeck.track !== null && !prevDeck.loadingFailed && prevDeck.fadeGain > 0.02;

    nextDeck.el.pause();
    nextDeck.track = track;
    nextDeck.trackVolume = finiteNum(track.defaultVolume, 0.85, 0.05, 1.25);
    nextDeck.loadingFailed = false;
    nextDeck.el.loop = loop;
    nextDeck.el.src = resolveTrackUrl(track.filename);
    nextDeck.el.currentTime = 0;
    nextDeck.fadeGain = hadActiveAudio ? 0 : 1;

    this.activeDeckIndex = nextIndex;
    this.currentTrackId = track.id;
    this.currentNowPlaying = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      category: track.category,
      region: track.region,
      mood: track.mood,
      license: track.license,
      attribution: track.attribution,
      sourceUrl: track.sourceUrl,
      isFallback: false,
      paused: this.hardPaused,
    };

    if (hadActiveAudio) {
      this.fadeFromIndex = prevIndex;
      this.fadeToIndex = nextIndex;
      this.fadeElapsedSec = 0;
      this.fadeDurationSec = CROSSFADE_SEC;
      this.ensureFadeLoop();
    } else {
      prevDeck.fadeGain = 0;
      prevDeck.el.volume = 0;
      prevDeck.el.pause();
      this.fadeFromIndex = null;
      this.fadeToIndex = null;
    }

    this.updateDeckVolumes();
    if (!this.hardPaused) {
      this.safePlayDeck(nextDeck);
    }
    this.emitNowPlaying();
  }

  private safePlayDeck(deck: MusicDeck): void {
    const playRes = deck.el.play();
    if (playRes && typeof playRes.then === 'function') {
      playRes.catch((err: unknown) => {
        if (this.disposed || this.hardPaused) return;
        if (isAutoplayError(err)) {
          this.pendingAutoplayRetry = true;
          return;
        }
        if (isAbortError(err)) return;
        deck.loadingFailed = true;
        if (deck.track) {
          this.warnOnce(
            `play_err_${deck.track.id}`,
            `Unable to play "${deck.track.title}"; using procedural synth-rock fallback.`,
            err,
          );
          if (this.decks && this.decks[this.activeDeckIndex] === deck) {
            this.activateFallbackForTrack(deck.track);
          }
        }
      });
    }
  }

  private handleTrackEnded(): void {
    if (this.activePlaylist.length <= 1) return;
    this.stepTrack(1);
  }

  private stepTrack(delta: 1 | -1): NowPlayingInfo | null {
    if (!this.manifestLoaded || this.manifest.length === 0) {
      return this.getNowPlaying();
    }

    if (this.activePlaylist.length <= 1) {
      const current = this.currentTrackId ? this.tracksById.get(this.currentTrackId) : undefined;
      this.activePlaylist = current
        ? this.getSkipPoolForTrack(current)
        : this.manifest.filter((t) => t.category !== 'stinger');
      this.activePlaylistIdx = current
        ? Math.max(0, this.activePlaylist.findIndex((t) => t.id === current.id))
        : 0;
    }

    if (this.activePlaylist.length === 0) return this.getNowPlaying();

    const len = this.activePlaylist.length;
    this.activePlaylistIdx = ((this.activePlaylistIdx + delta) % len + len) % len;
    const nextTrack = this.activePlaylist[this.activePlaylistIdx];
    const shouldLoop = this.activePlaylist.length <= 1 || this.activeMusicCategory === 'menu';
    this.startTrackOnDeck(nextTrack, shouldLoop);
    return this.getNowPlaying();
  }

  private recomputeDuckTarget(): void {
    let minFactor = 1.0;
    for (const val of this.duckReasons.values()) {
      if (val < minFactor) minFactor = val;
    }
    this.targetDuckFactor = clamp01(minFactor, 1);
    if (this.ctx) {
      safeSetTarget(this.musicDuckGain?.gain ?? null, this.targetDuckFactor, this.ctx, 0.08, 0, 1);
    }
    this.ensureFadeLoop();
  }

  private ensureFadeLoop(): void {
    if (this.fadeTimerId !== null || typeof window === 'undefined' || this.disposed) return;
    this.lastTickMs = Date.now();
    this.fadeTimerId = window.setInterval(() => this.tickAudioFades(), FADE_TICK_MS);
  }

  private stopFadeLoop(): void {
    if (this.fadeTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.fadeTimerId);
      this.fadeTimerId = null;
    }
  }

  private tickAudioFades(): void {
    if (this.disposed) {
      this.stopFadeLoop();
      return;
    }

    const nowMs = Date.now();
    const dt = finiteNum((nowMs - this.lastTickMs) / 1000, 0.033, 0, 0.25);
    this.lastTickMs = nowMs;

    let activeWork = false;

    // Smoothly ramp dynamic music duck factor
    const duckDiff = this.targetDuckFactor - this.currentDuckFactor;
    if (Math.abs(duckDiff) > 0.004) {
      const rate = duckDiff < 0 ? 11.0 : 3.2; // fast duck down, smooth recovery
      this.currentDuckFactor += duckDiff * Math.min(1, dt * rate);
      activeWork = true;
    } else {
      this.currentDuckFactor = this.targetDuckFactor;
    }

    // Equal-power dual-deck crossfade: cos(theta) out, sin(theta) in
    if (this.decks && this.fadeFromIndex !== null && this.fadeToIndex !== null) {
      this.fadeElapsedSec += dt;
      const t = clamp01(this.fadeElapsedSec / Math.max(0.05, this.fadeDurationSec), 1);
      const theta = t * (Math.PI * 0.5);
      const outDeck = this.decks[this.fadeFromIndex];
      const inDeck = this.decks[this.fadeToIndex];

      outDeck.fadeGain = Math.cos(theta);
      inDeck.fadeGain = Math.sin(theta);

      if (t >= 1) {
        outDeck.fadeGain = 0;
        outDeck.el.volume = 0;
        outDeck.el.pause();
        inDeck.fadeGain = 1;
        this.fadeFromIndex = null;
        this.fadeToIndex = null;
      } else {
        activeWork = true;
      }
    }

    this.updateDeckVolumes();

    if (!activeWork) {
      this.stopFadeLoop();
    }
  }

  private updateDeckVolumes(): void {
    if (!this.decks) return;
    const muteMult = this.settings.muted ? 0 : 1;
    const baseBus = this.settings.masterVolume * this.settings.musicVolume * muteMult;
    for (const deck of this.decks) {
      const vol = baseBus * deck.trackVolume * deck.fadeGain * this.currentDuckFactor;
      deck.el.volume = finiteNum(vol, 0, 0, 1);
    }
  }

  private applyBusVolumes(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const muteMult = this.settings.muted ? 0 : 1;
    const engineVol =
      typeof this.settings.engineVolume === 'number'
        ? this.settings.engineVolume
        : this.settings.sfxVolume;

    safeSetTarget(
      this.masterGain?.gain ?? null,
      this.settings.masterVolume * muteMult,
      ctx,
      0.02,
      0,
      1,
    );
    safeSetTarget(this.sfxGain?.gain ?? null, this.settings.sfxVolume, ctx, 0.025, 0, 1);
    safeSetTarget(this.engineGain?.gain ?? null, engineVol, ctx, 0.025, 0, 1);
    safeSetTarget(this.ambientGain?.gain ?? null, this.settings.ambientVolume, ctx, 0.04, 0, 1);
    safeSetTarget(this.synthMusicGain?.gain ?? null, this.settings.musicVolume, ctx, 0.03, 0, 1);
  }

  private applySettingsObject(partial: Partial<AudioSettingsInput>): void {
    if (partial.masterVolume !== undefined) {
      this.settings.masterVolume = clamp01(partial.masterVolume, DEFAULT_SETTINGS.masterVolume);
    }
    if (partial.musicVolume !== undefined) {
      this.settings.musicVolume = clamp01(partial.musicVolume, DEFAULT_SETTINGS.musicVolume);
    }
    if (partial.sfxVolume !== undefined) {
      this.settings.sfxVolume = clamp01(partial.sfxVolume, DEFAULT_SETTINGS.sfxVolume);
    }
    if (partial.ambientVolume !== undefined) {
      this.settings.ambientVolume = clamp01(partial.ambientVolume, DEFAULT_SETTINGS.ambientVolume);
    }
    if (partial.engineVolume !== undefined) {
      this.settings.engineVolume = clamp01(partial.engineVolume, this.settings.sfxVolume);
    }
    if (partial.muted !== undefined) {
      this.settings.muted = Boolean(partial.muted);
    }
    if (partial.graphicsPreset !== undefined) this.settings.graphicsPreset = partial.graphicsPreset;
    if (partial.cameraMode !== undefined) this.settings.cameraMode = partial.cameraMode;
    if (partial.speedUnit !== undefined) this.settings.speedUnit = partial.speedUnit;
    if (partial.hudScale !== undefined) this.settings.hudScale = partial.hudScale;
    if (partial.difficulty !== undefined) this.settings.difficulty = partial.difficulty;
    if (partial.reducedShake !== undefined) this.settings.reducedShake = partial.reducedShake;
    if (partial.colorblindMode !== undefined) this.settings.colorblindMode = partial.colorblindMode;
    if (partial.steeringAssist !== undefined) this.settings.steeringAssist = partial.steeringAssist;
    if (partial.touchControls !== undefined) this.settings.touchControls = partial.touchControls;
    if (partial.subtitles !== undefined) this.settings.subtitles = partial.subtitles;
  }

  // ---------------------------------------------------------------------------
  // Private: Procedural Industrial Synth-Rock Fallback (Load Error Only)
  // ---------------------------------------------------------------------------

  private activateFallbackForRequest(req: PendingMusicRequest): void {
    const isRace = req.kind === 'race';
    const lower = req.arg.toLowerCase();
    const isEurope = lower.includes('europe') || lower.includes('eu');
    const isIndia = lower.includes('india') || lower.includes('thar');

    this.fallback.bpm = isRace ? (isEurope ? 136 : isIndia ? 128 : 132) : 96;
    this.fallback.rootHz = isEurope ? 55 : isIndia ? 61.74 : 49; // A1, B1, G1
    this.fallback.intensity = isRace ? 0.55 : 0.3;
    this.fallback.category = isRace
      ? isEurope
        ? 'race_europe'
        : isIndia
          ? 'race_india'
          : 'race_usa'
      : 'menu';
    this.fallback.region = isRace ? (isEurope ? 'Europe' : isIndia ? 'India' : 'USA') : undefined;
    this.fallback.label = isRace
      ? 'Wasteland Pulse (Procedural Fallback)'
      : 'Scorchline Drone (Procedural Fallback)';
    this.enableFallbackState();
  }

  private activateFallbackForTrack(track: AudioManifestTrack): void {
    const isRace = track.category.startsWith('race_');
    this.fallback.bpm =
      track.bpmIfKnown && track.bpmIfKnown > 60 && track.bpmIfKnown < 200
        ? track.bpmIfKnown
        : isRace
          ? 132
          : 96;
    this.fallback.rootHz =
      track.region === 'Europe' ? 55 : track.region === 'India' ? 61.74 : 49;
    this.fallback.intensity = isRace ? 0.52 : 0.28;
    this.fallback.category = track.category;
    this.fallback.region = track.region;
    this.fallback.label = `${track.title} (Synth Fallback)`;
    this.enableFallbackState();
  }

  private enableFallbackState(): void {
    this.fallback.active = true;
    this.currentNowPlaying = {
      id: 'procedural_fallback',
      title: this.fallback.label,
      artist: 'SCORCHLINE Web Audio Synth',
      category: this.fallback.category,
      region: this.fallback.region,
      mood: 'industrial-pulse',
      license: 'Procedural (built-in)',
      attribution: 'Generated locally via Web Audio API',
      sourceUrl: '',
      isFallback: true,
      paused: this.hardPaused,
    };
    if (!this.hardPaused && this.ctx && this.ctx.state === 'running') {
      this.startFallbackLoop();
    }
    this.emitNowPlaying();
  }

  private startFallbackLoop(): void {
    if (this.fallback.timerId !== null || typeof window === 'undefined' || this.disposed) return;
    if (!this.ctx || !this.synthMusicGain) return;

    const eighthMs = Math.max(120, Math.round((60 / this.fallback.bpm / 2) * 1000));
    this.triggerFallbackStep();
    this.fallback.timerId = window.setInterval(() => {
      if (this.disposed || this.hardPaused || !this.fallback.active) {
        this.stopFallbackTimerOnly();
        return;
      }
      this.triggerFallbackStep();
    }, eighthMs);
  }

  private triggerFallbackStep(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.synthMusicGain) return;

    const step = this.fallback.step % 16;
    this.fallback.step = (this.fallback.step + 1) % 16;
    const now = ctx.currentTime;
    const intensity = this.fallback.intensity;
    const root = this.fallback.rootHz;

    // Industrial kick on 0, 4, 8, 12 (+ syncopated 14 in race mode)
    if (step % 4 === 0 || (intensity > 0.4 && step === 14)) {
      this.playSubDrop(now, 108, 38, 0.19, 0.24 * intensity, this.synthMusicGain);
    }

    // Driving 8th-note bass pulse (minor riff)
    const bassMults = [1, 1, 1, 1.189, 1, 1, 1.335, 1, 1, 1, 1.189, 1.498, 1, 1, 0.891, 1];
    const noteHz = root * bassMults[step];
    const accent = step % 4 === 0 ? 1.0 : 0.65;
    this.playToneSweep(
      noteHz,
      noteHz * 0.995,
      now,
      0.16,
      'sawtooth',
      0.14 * intensity * accent,
      360 + intensity * 380,
      this.synthMusicGain,
    );

    // Subtle metallic industrial hat tick on off-beats
    if (step % 2 === 1 && intensity > 0.35) {
      this.playNoiseBurst(
        now,
        0.04,
        5200,
        2.5,
        'highpass',
        0.055 * intensity,
        this.synthMusicGain,
      );
    }
  }

  private stopFallbackTimerOnly(): void {
    if (this.fallback.timerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.fallback.timerId);
      this.fallback.timerId = null;
    }
  }

  private stopFallback(): void {
    this.fallback.active = false;
    this.stopFallbackTimerOnly();
  }

  // ---------------------------------------------------------------------------
  // Private: Events & Utilities
  // ---------------------------------------------------------------------------

  private bindAutoUnlock(): void {
    if (this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = true;
    window.addEventListener('pointerdown', this.handleUserGesture, { passive: true });
    window.addEventListener('keydown', this.handleUserGesture, { passive: true });
    window.addEventListener('touchstart', this.handleUserGesture, { passive: true });
  }

  private unbindAutoUnlock(): void {
    if (!this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = false;
    window.removeEventListener('pointerdown', this.handleUserGesture);
    window.removeEventListener('keydown', this.handleUserGesture);
    window.removeEventListener('touchstart', this.handleUserGesture);
  }

  private emitNowPlaying(): void {
    if (this.currentNowPlaying) {
      this.currentNowPlaying.paused = this.hardPaused || this.softPaused;
    }
    const snapshot = this.getNowPlaying();
    for (const cb of this.nowPlayingListeners) {
      cb(snapshot);
    }
  }

  private warnOnce(key: string, message: string, err?: unknown): void {
    if (this.warnLogged.has(key)) return;
    this.warnLogged.add(key);
    if (err !== undefined) {
      console.warn(`[AudioEngine] ${message}`, err);
    } else {
      console.warn(`[AudioEngine] ${message}`);
    }
  }
}
