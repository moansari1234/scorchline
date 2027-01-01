/**
 * SCORCHLINE — Junkyard Dashboard UI Controller (Soul Overhaul)
 *
 * Pure TypeScript DOM/SVG controller (zero Three.js dependency).
 * IRON RULES:
 *   - Every font size >= 16px (1rem) — zero tiny labels anywhere.
 *   - Palette: Soot Black (#0a0807), Bone White (#ebe1cf), Oxidized Rust
 *     (#8c3818 / #5c2614), Fire Orange (#f97316) ONLY for fire & danger.
 *   - Zero dev notes / spec-sheet clutter ("USA 70%", "7×5", "HP", "V1.0",
 *     persistent racing song toast). Use "ARMOR" everywhere.
 *   - One screen, one job, one big button.
 */

import {
  ALL_VEHICLE_IDS,
  ASSET_BASE_URL,
  COLORBLIND_PALETTES,
  DEFAULT_PAINT_CHOICES,
  DIFFICULTY_PARAMS,
  GRAPHICS_PRESETS,
  KMH_TO_MPH,
  MS_TO_KMH,
  UPGRADE_MAX_LEVEL,
} from '../core/constants';
import { clamp } from '../core/math';
import type {
  AudioManifestTrack,
  CameraMode,
  CampaignEventDef,
  ColorblindMode,
  CreditsEntry,
  DifficultyId,
  GameSettings,
  GameStateId,
  GraphicsPreset,
  HudSnapshot,
  RaceMode,
  RaceResultBreakdown,
  RouteVariant,
  SaveData,
  SpeedUnit,
  SteeringAssistLevel,
  TouchControlsMode,
  TouchControlState,
  UpgradeCategory,
  VehicleId,
  VehiclePhysicsSpec,
  WarlordDef,
} from '../core/types';
import {
  ACHIEVEMENTS,
  CAMPAIGN_EVENTS,
  VEHICLE_PINK_SLIP_EVENT,
  getCampaignEventById,
  getEffectiveVehiclePrice,
  getRankTitle,
  getRouteMedalThresholds,
  getUpgradeCost,
  getXpRequiredForRank,
} from '../game/ProgressionData';
import { getWarlordForRoute } from '../game/Warlords';
import { ROUTES, type RouteDefinition } from '../world/routes';
import { Minimap, type MinimapTrackData } from './Minimap';
import { formatCreditsText, loadAllCredits, STATIC_CREDITS } from './creditsData';

// ---------------------------------------------------------------------------
// Public Interfaces
// ---------------------------------------------------------------------------

export interface RaceLaunchConfig {
  mode: RaceMode;
  eventId?: string;
  routeId: string;
  variant: RouteVariant;
  laps: number;
  difficulty: DifficultyId;
  aiCount: number;
  ghostEnabled: boolean;
  isConvoy?: boolean;
}

export interface UICallbacks {
  onEnterWasteland: () => void;
  onNavigate: (state: GameStateId) => void;
  onSelectVehicle: (vehicleId: VehicleId) => void;
  onBuyVehicle: (vehicleId: VehicleId) => void;
  onBuyUpgrade: (vehicleId: VehicleId, category: UpgradeCategory) => void;
  onSelectPaint: (vehicleId: VehicleId, hex: string) => void;
  onSelectCampaignEvent: (eventId: string) => void;
  onStartRace: (config: RaceLaunchConfig) => void;
  onPauseAction: (action: 'resume' | 'restart' | 'camera' | 'settings' | 'quit') => void;
  onResultsAction: (action: 'next_event' | 'retry' | 'garage' | 'world_map' | 'menu') => void;
  onSettingsChange: (patch: Partial<GameSettings>) => void;
  onToggleMute: () => void;
  onSkipTrack: () => void;
  onTouchInput: (state: TouchControlState) => void;
  onExportSave: () => string;
  onImportSave: (json: string) => { ok: boolean; error?: string };
  onResetSave: () => void;
  onUiSound?: (kind: 'click' | 'confirm' | 'upgrade' | 'error') => void;
  onHuntConvoy?: () => void;
  onSkipWarlordIntro?: () => void;
}

export interface NowPlayingInfo {
  title: string;
  artist: string;
  category?: string;
}

/** Compatible directly with `HudSnapshot` + optional extra live fields. */
export interface HudRenderInput extends HudSnapshot {
  draftFrac?: number;
  scrapPicked?: number;
  bossHpFrac?: number | null;
  bossName?: string;
  shieldActive?: boolean;
  speedLinesIntensity?: number;
  nowPlaying?: NowPlayingInfo | null;
}

interface VehicleUiMeta {
  id: VehicleId;
  name: string;
  shortName: string;
  vehicleClass: string;
  drive: 'RWD' | 'AWD' | 'FWD';
  massKg: number;
  powerKw: number;
  topSpeedMs: number;
  maxHp: number;
  spikeMult: number;
  offroadBonus: number;
  tireMuPeak: number;
  restSuspensionM: number;
}

// ---------------------------------------------------------------------------
// Reference Data
// ---------------------------------------------------------------------------

const LIVERY_SWATCHES: readonly { id: string; name: string; hex: string }[] = [
  { id: 'rust_black', name: 'Soot Black', hex: '#14110f' },
  { id: 'oxide_crimson', name: 'Rust Red', hex: '#6e2416' },
  { id: 'sunbleach_ochre', name: 'Dust Ochre', hex: '#9e6b36' },
  { id: 'salt_bone', name: 'Salt Bone', hex: '#c2b59e' },
  { id: 'autobahn_slate', name: 'Scrap Iron', hex: '#343b40' },
  { id: 'monsoon_copper', name: 'Burn Copper', hex: '#8c3818' },
];

const GARAGE_PRIMARY_UPGRADES: readonly { cat: UpgradeCategory; label: string }[] = [
  { cat: 'armor', label: 'ARMOR' },
  { cat: 'ramWeapons', label: 'SPIKES' },
  { cat: 'engine', label: 'ENGINE' },
  { cat: 'nitro', label: 'NITRO' },
];

const GARAGE_EXTRA_UPGRADES: readonly { cat: UpgradeCategory; label: string }[] = [
  { cat: 'tires', label: 'TIRES' },
  { cat: 'suspension', label: 'SUSP' },
  { cat: 'turbo', label: 'BLOWER' },
];

interface WorldMapPinData {
  readonly x: number;
  readonly y: number;
  readonly lon: number;
  readonly lat: number;
  readonly region: 'USA' | 'Europe' | 'India';
}

interface WorldMapAsset {
  readonly viewBox: string;
  readonly landPaths: {
    readonly other: readonly string[];
    readonly usa: readonly string[];
    readonly europe: readonly string[];
    readonly india: readonly string[];
  };
  readonly graticule: readonly string[];
  readonly pins: Readonly<Record<string, WorldMapPinData>>;
}

// Staggered outward label offsets inside cropped Robinson viewBox="70 60 720 265"
const ROUTE_LABEL_LAYOUT: Readonly<
  Record<string, { fx: number; fy: number; lx: number; ly: number; anchor: 'start' | 'middle' | 'end'; short: string }>
> = {
  usa_bonneville_rust: { fx: 218.1, fy: 159.5, lx: 184, ly: 132, anchor: 'end', short: 'BONNEVILLE' },
  usa_mojave_bloodway: { fx: 206.0, fy: 177.1, lx: 162, ly: 177, anchor: 'end', short: 'MOJAVE' },
  usa_hoover_dam: { fx: 209.4, fy: 174.1, lx: 174, ly: 212, anchor: 'end', short: 'HOOVER' },
  usa_red_mesa_gorge: { fx: 222.3, fy: 171.0, lx: 248, ly: 132, anchor: 'middle', short: 'RED MESA' },
  usa_route66_boneyard: { fx: 228.8, fy: 176.8, lx: 274, ly: 179, anchor: 'start', short: 'ROUTE 66' },
  usa_texas_scrapway: { fx: 246.0, fy: 199.1, lx: 276, ly: 218, anchor: 'start', short: 'TEXAS' },
  usa_detroit_foundry: { fx: 296.1, fy: 154.9, lx: 326, ly: 147, anchor: 'start', short: 'DETROIT' },
  eu_ruhrbahn_zero: { fx: 516.2, fy: 127.8, lx: 486, ly: 112, anchor: 'end', short: 'RUHRBAHN' },
  eu_alpine_fracture: { fx: 521.3, fy: 142.0, lx: 548, ly: 169, anchor: 'start', short: 'ALPINE' },
  in_thar_monsoon: { fx: 685.3, fy: 201.9, lx: 660, ly: 206, anchor: 'end', short: 'THAR' },
};

let cachedWorldMap: WorldMapAsset | null = null;
let fontsLoaded = false;

function loadBundledFontsOnce(): void {
  if (fontsLoaded || typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  fontsLoaded = true;
  const specs: ReadonlyArray<{ family: string; file: string; weight: string }> = [
    { family: 'Bebas Neue', file: 'bebas-neue-400.woff2', weight: '400' },
    { family: 'Barlow Condensed', file: 'barlow-condensed-500.woff2', weight: '500' },
    { family: 'Barlow Condensed', file: 'barlow-condensed-600.woff2', weight: '600' },
    { family: 'Barlow Condensed', file: 'barlow-condensed-700.woff2', weight: '700' },
  ];
  for (const s of specs) {
    const face = new FontFace(s.family, `url("${ASSET_BASE_URL}/fonts/${s.file}") format("woff2")`, {
      weight: s.weight,
      style: 'normal',
      display: 'swap',
    });
    face
      .load()
      .then((loaded) => {
        document.fonts.add(loaded);
      })
      .catch(() => {});
  }
}

const FALLBACK_VEHICLE_META: Record<VehicleId, VehicleUiMeta> = {
  interceptor_v8: {
    id: 'interceptor_v8',
    name: 'Interceptor V8',
    shortName: 'INTERCEPTOR',
    vehicleClass: 'Interceptor',
    drive: 'RWD',
    massKg: 1420,
    powerKw: 315,
    topSpeedMs: 78.1,
    maxHp: 125,
    spikeMult: 1.15,
    offroadBonus: 0.06,
    tireMuPeak: 1.05,
    restSuspensionM: 0.34,
  },
  dune_ripper: {
    id: 'dune_ripper',
    name: 'Dune Ripper',
    shortName: 'DUNE RIPPER',
    vehicleClass: 'Buggy',
    drive: 'AWD',
    massKg: 980,
    powerKw: 215,
    topSpeedMs: 66.4,
    maxHp: 100,
    spikeMult: 1.12,
    offroadBonus: 0.18,
    tireMuPeak: 1.12,
    restSuspensionM: 0.44,
  },
  twin_axle_muscle: {
    id: 'twin_axle_muscle',
    name: 'Twin-Axle Rat',
    shortName: 'TWIN-AXLE',
    vehicleClass: 'Muscle',
    drive: 'RWD',
    massKg: 1680,
    powerKw: 370,
    topSpeedMs: 76.1,
    maxHp: 155,
    spikeMult: 1.32,
    offroadBonus: 0.05,
    tireMuPeak: 1.02,
    restSuspensionM: 0.34,
  },
  euro_rally_scrapper: {
    id: 'euro_rally_scrapper',
    name: 'Euro Scrapper',
    shortName: 'SCRAPPER',
    vehicleClass: 'Buggy',
    drive: 'AWD',
    massKg: 1120,
    powerKw: 255,
    topSpeedMs: 73.1,
    maxHp: 110,
    spikeMult: 1.14,
    offroadBonus: 0.16,
    tireMuPeak: 1.16,
    restSuspensionM: 0.44,
  },
  war_hauler: {
    id: 'war_hauler',
    name: 'War Hauler',
    shortName: 'WAR HAULER',
    vehicleClass: 'Heavy',
    drive: 'AWD',
    massKg: 2650,
    powerKw: 440,
    topSpeedMs: 61.7,
    maxHp: 250,
    spikeMult: 1.48,
    offroadBonus: 0.1,
    tireMuPeak: 0.94,
    restSuspensionM: 0.42,
  },
  autobahn_interceptor: {
    id: 'autobahn_interceptor',
    name: 'Autobahn Killer',
    shortName: 'AUTOBAHN',
    vehicleClass: 'Interceptor',
    drive: 'AWD',
    massKg: 1480,
    powerKw: 375,
    topSpeedMs: 83.9,
    maxHp: 120,
    spikeMult: 1.1,
    offroadBonus: 0.02,
    tireMuPeak: 1.14,
    restSuspensionM: 0.34,
  },
  kala_bhairav: {
    id: 'kala_bhairav',
    name: 'Kala-Bhairav',
    shortName: 'BHAIRAV',
    vehicleClass: 'Muscle',
    drive: 'AWD',
    massKg: 1740,
    powerKw: 415,
    topSpeedMs: 80.0,
    maxHp: 165,
    spikeMult: 1.38,
    offroadBonus: 0.15,
    tireMuPeak: 1.1,
    restSuspensionM: 0.38,
  },
  wasteland_behemoth: {
    id: 'wasteland_behemoth',
    name: 'Behemoth Rig',
    shortName: 'BEHEMOTH',
    vehicleClass: 'Heavy',
    drive: 'AWD',
    massKg: 3200,
    powerKw: 520,
    topSpeedMs: 61.1,
    maxHp: 290,
    spikeMult: 1.58,
    offroadBonus: 0.12,
    tireMuPeak: 0.92,
    restSuspensionM: 0.42,
  },
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTime(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return '--:--.--';
  const totalMs = Math.round(sec * 1000);
  const mins = Math.floor(totalMs / 60000);
  const remS = Math.floor((totalMs % 60000) / 1000);
  const cs = Math.floor((totalMs % 1000) / 10);
  return `${mins}:${String(remS).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function medalStars(medal: string): string {
  if (medal === 'gold') return '★★★';
  if (medal === 'silver') return '★★☆';
  if (medal === 'bronze') return '★☆☆';
  return '☆☆☆';
}

// ---------------------------------------------------------------------------
// UIManager
// ---------------------------------------------------------------------------

export class UIManager {
  private readonly mount: HTMLElement;
  private readonly root: HTMLDivElement;
  private readonly callbacks: UICallbacks;
  private readonly minimap: Minimap;

  private state: GameStateId = 'BOOT';
  private previousSettingsReturn: GameStateId = 'MAIN_MENU';
  private save: SaveData | null = null;
  private previewVehicleId: VehicleId | null = null;
  private vehicleMeta: Record<VehicleId, VehicleUiMeta> = { ...FALLBACK_VEHICLE_META };

  private selectedRouteId: string = ROUTES[0].id;
  private selectedEventId = 'E01';
  private briefingEventId: string | null = null;
  private garageShowMore = false;
  private creditsFilter: 'all' | CreditsEntry['kind'] = 'all';
  private creditsSearch = '';
  private creditsEntries: CreditsEntry[] = [...STATIC_CREDITS];
  private resetConfirmArmed = false;
  private saveIoMessage = '';
  private lastResults: RaceResultBreakdown | null = null;
  private warlordIntroDef: WarlordDef | null = null;
  private lastCountdownShown: number | null = null;
  private lastScreenBeforePause: GameStateId = 'RACING';
  private sandstormPopShown = false;
  private sandstormPopUntilMs = 0;

  private quickSetup: RaceLaunchConfig = {
    mode: 'quick_race',
    routeId: ROUTES[0].id,
    variant: 'standard',
    laps: 3,
    difficulty: 'medium',
    aiCount: 8,
    ghostEnabled: false,
  };
  private trialSetup: RaceLaunchConfig = {
    mode: 'time_trial',
    routeId: ROUTES[0].id,
    variant: 'standard',
    laps: 3,
    difficulty: 'medium',
    aiCount: 1,
    ghostEnabled: true,
  };

  private readonly isCoarsePointer =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
  private readonly touchPointers = new Map<number, string>();
  private readonly touchActionsHeld = new Set<string>();
  private touchOverlay!: HTMLDivElement;

  private readonly screens = new Map<string, HTMLDivElement>();
  private topBar!: HTMLDivElement;
  private profileScrap!: HTMLSpanElement;
  private topMuteBtn!: HTMLButtonElement;

  private loadingFill!: HTMLDivElement;
  private loadingLabel!: HTMLDivElement;
  private loadingPct!: HTMLDivElement;

  private fxSpeedlines!: HTMLDivElement;
  private fxLowHp!: HTMLDivElement;
  private fxDustBlind!: HTMLDivElement;
  private fxSandstorm!: HTMLDivElement;
  private fxSaltBlind!: HTMLDivElement;
  private fxDamageArc!: HTMLDivElement;

  private countdownEl!: HTMLDivElement;
  private countdownNum!: HTMLDivElement;
  private countdownHint!: HTMLDivElement;

  // Minimalist in-place HUD refs
  private hudRoot!: HTMLDivElement;
  private hudPos!: HTMLSpanElement;
  private hudTotal!: HTMLSpanElement;
  private hudLap!: HTMLSpanElement;
  private hudConvoyWrap!: HTMLDivElement;
  private hudConvoyParts!: HTMLDivElement;
  private hudBossWrap!: HTMLDivElement;
  private hudBossName!: HTMLSpanElement;
  private hudBossFill!: HTMLDivElement;
  private hudElimPill!: HTMLDivElement;
  private hudWrongWay!: HTMLDivElement;
  private hudAlertPop!: HTMLDivElement;
  private hudToasts!: HTMLDivElement;
  private hudReticle!: HTMLDivElement;
  private hudReticleTag!: HTMLDivElement;
  private hudTensionWrap!: HTMLDivElement;
  private hudTensionFill!: HTMLDivElement;
  private hudSpeedVal!: HTMLSpanElement;
  private hudNitroFill!: HTMLDivElement;
  private hudMuteBtn!: HTMLButtonElement;
  private lastToastSig = '';
  private lastConvoySig = '';

  private readonly cleanupFns: Array<() => void> = [];
  private readonly keydownHandler: (e: KeyboardEvent) => void;
  private readonly resizeHandler: () => void;

  constructor(mountEl: HTMLElement, callbacks: UICallbacks) {
    this.mount = mountEl;
    this.callbacks = callbacks;
    this.minimap = new Minimap(172, 136);

    this.root = document.createElement('div');
    this.root.className = 'sl-root';
    this.mount.innerHTML = '';
    this.mount.appendChild(this.root);

    this.buildFxLayer();
    this.buildTopBar();
    this.buildLoadingScreen();
    this.buildTitleScreen();
    this.buildDynamicScreens();
    this.buildCountdownOverlay();
    this.buildTouchOverlay();
    this.buildHud();

    this.keydownHandler = (e: KeyboardEvent) => this.handleGlobalKey(e);
    this.resizeHandler = () => this.handleResize();
    window.addEventListener('keydown', this.keydownHandler);
    window.addEventListener('resize', this.resizeHandler);
    this.cleanupFns.push(() => {
      window.removeEventListener('keydown', this.keydownHandler);
      window.removeEventListener('resize', this.resizeHandler);
    });

    this.setState('BOOT');
    loadBundledFontsOnce();
    void this.ensureWorldMapLoaded();
  }

  private async ensureWorldMapLoaded(): Promise<void> {
    if (cachedWorldMap) return;
    try {
      const res = await fetch(`${ASSET_BASE_URL}/data/world_map.json`, { cache: 'force-cache' });
      if (!res.ok) return;
      const data = (await res.json()) as WorldMapAsset;
      if (data && data.landPaths && data.pins) {
        cachedWorldMap = data;
        if (this.state === 'WORLD_MAP') this.renderWorldMap();
      }
    } catch {
      // Keeps fallback blank graticule without crashing offline tests.
    }
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  setSaveData(save: SaveData, previewVehicleId?: VehicleId): void {
    this.save = save;
    if (previewVehicleId !== undefined) {
      this.previewVehicleId = previewVehicleId;
    } else if (this.state !== 'GARAGE' || this.previewVehicleId === null) {
      this.previewVehicleId = save.garage.selectedVehicleId;
    }
    this.quickSetup.difficulty = save.settings.difficulty;
    this.trialSetup.difficulty = save.settings.difficulty;
    this.applySettingsVisuals(save.settings);
    this.refreshProfileStrip();
    this.updateTouchVisibility();

    if (this.state === 'GARAGE') this.renderGarage();
    else if (this.state === 'WORLD_MAP') this.renderWorldMap();
    else if (this.state === 'EVENT_BRIEFING') this.renderEventBriefing();
    else if (this.state === 'SETTINGS') this.renderSettings();
    else if (this.state === 'MAIN_MENU') this.renderMainMenu();
  }

  setPreviewVehicle(vehicleId: VehicleId): void {
    this.previewVehicleId = vehicleId;
    if (this.state === 'GARAGE') this.renderGarage();
  }

  setVehicleSpecs(specs: readonly VehiclePhysicsSpec[]): void {
    for (const s of specs) {
      const existing = this.vehicleMeta[s.id];
      this.vehicleMeta[s.id] = {
        id: s.id,
        name: s.name,
        shortName: existing?.shortName ?? s.name.split(' ')[0].toUpperCase(),
        vehicleClass: s.vehicleClass,
        drive: s.drive,
        massKg: s.massKg,
        powerKw: s.powerKw,
        topSpeedMs: s.governorTopSpeedMs,
        maxHp: s.maxHp,
        spikeMult: s.spikeMult,
        offroadBonus: s.offroadBonus,
        tireMuPeak: s.tireMuPeak,
        restSuspensionM: s.restSuspensionM,
      };
    }
    if (this.state === 'GARAGE') this.renderGarage();
  }

  setMinimapTrack(track: MinimapTrackData | null): void {
    this.minimap.setTrack(track);
  }

  setLoadingProgress(progress01: number, label = 'LOADING...'): void {
    const pct = Math.round(clamp(progress01, 0, 1) * 100);
    this.loadingFill.style.width = `${pct}%`;
    this.loadingPct.textContent = `${pct}%`;
    this.loadingLabel.textContent = label;
  }

  /** Kept for compatibility — NO persistent song toast is displayed while racing. */
  setNowPlaying(_track: AudioManifestTrack | NowPlayingInfo | null): void {
    // Intentionally silent in the minimalist junkyard HUD. All 25 tracks live in CREDITS.
  }

  setBriefingEvent(eventId: string): void {
    this.briefingEventId = eventId;
    this.selectedEventId = eventId;
    const ev = getCampaignEventById(eventId);
    if (ev) this.selectedRouteId = ev.routeId;
    if (this.state === 'EVENT_BRIEFING') this.renderEventBriefing();
  }

  setWarlordIntro(warlord: WarlordDef | null): void {
    this.warlordIntroDef = warlord;
    if (this.state === 'WARLORD_INTRO') this.renderWarlordIntro();
  }

  setRaceResults(results: RaceResultBreakdown): void {
    this.lastResults = results;
    if (this.state === 'RESULTS') this.renderResults();
  }

  setState(next: GameStateId): void {
    if (next === 'SETTINGS' && this.state !== 'SETTINGS') {
      this.previousSettingsReturn = this.state === 'PAUSED' ? 'PAUSED' : 'MAIN_MENU';
    }
    if (next === 'PAUSED' && this.state !== 'PAUSED') {
      this.lastScreenBeforePause = this.state;
    }
    if (next === 'COUNTDOWN' || next === 'RACE_LOADING') {
      this.sandstormPopShown = false;
      this.sandstormPopUntilMs = 0;
    }
    this.state = next;
    this.clearTouchControls();

    for (const [key, el] of this.screens.entries()) {
      el.classList.toggle('is-active', key === this.mapStateToScreenKey(next));
    }

    const inRaceUi =
      next === 'COUNTDOWN' ||
      next === 'RACING' ||
      next === 'WRECKED_RESPAWN' ||
      next === 'FINISH_SEQUENCE' ||
      next === 'PAUSED';
    this.hudRoot.classList.toggle('is-active', inRaceUi);
    this.countdownEl.classList.toggle('is-active', next === 'COUNTDOWN');

    const showTopBar =
      next === 'MAIN_MENU' ||
      next === 'GARAGE' ||
      next === 'WORLD_MAP' ||
      next === 'EVENT_BRIEFING' ||
      next === 'QUICK_RACE_SETUP' ||
      next === 'TIME_TRIAL_SETUP' ||
      next === 'SETTINGS' ||
      next === 'CREDITS';
    this.topBar.style.display = showTopBar ? 'flex' : 'none';

    if (!inRaceUi) {
      this.fxSpeedlines.style.opacity = '0';
      this.fxLowHp.style.opacity = '0';
      this.fxLowHp.classList.remove('is-critical');
      this.fxDustBlind.style.opacity = '0';
      this.fxSandstorm.style.opacity = '0';
      this.fxSaltBlind.style.opacity = '0';
      this.fxDamageArc.style.opacity = '0';
      this.hudReticle.classList.remove('is-visible');
      this.hudTensionWrap.classList.remove('is-active');
    }

    this.refreshProfileStrip();
    this.updateTouchVisibility();

    switch (next) {
      case 'MAIN_MENU':
        this.renderMainMenu();
        break;
      case 'WORLD_MAP':
        this.renderWorldMap();
        break;
      case 'EVENT_BRIEFING':
        this.renderEventBriefing();
        break;
      case 'QUICK_RACE_SETUP':
        this.renderCustomSetup('QUICK_RACE_SETUP', false);
        break;
      case 'TIME_TRIAL_SETUP':
        this.renderCustomSetup('TIME_TRIAL_SETUP', true);
        break;
      case 'GARAGE':
        this.previewVehicleId = this.save?.garage.selectedVehicleId ?? null;
        this.renderGarage();
        break;
      case 'WARLORD_INTRO':
        this.renderWarlordIntro();
        break;
      case 'PAUSED':
        this.renderPause();
        break;
      case 'RESULTS':
        this.renderResults();
        break;
      case 'SETTINGS':
        this.resetConfirmArmed = false;
        this.renderSettings();
        break;
      case 'CREDITS':
        this.renderCredits();
        void this.ensureAudioCreditsLoaded();
        break;
      default:
        break;
    }
  }

  renderHud(snapshot: HudRenderInput): void {
    const settings = this.save?.settings;
    const unit: SpeedUnit = settings?.speedUnit ?? 'kmh';
    const cbMode: ColorblindMode = settings?.colorblindMode ?? 'standard';
    const palette = COLORBLIND_PALETTES[cbMode];

    if (snapshot.warlordIntro) {
      this.warlordIntroDef = snapshot.warlordIntro;
    }

    // Top-Left: HUGE 1/8 + LAP 1/3
    this.hudPos.textContent = String(Math.max(1, snapshot.position));
    this.hudTotal.textContent = `/${Math.max(1, snapshot.totalRacers)}`;
    this.hudLap.textContent = `LAP ${clamp(snapshot.lap, 1, Math.max(1, snapshot.totalLaps))}/${snapshot.totalLaps}`;

    // Bottom-Right: HUGE speed + Nitro fire bar
    const kmh = Math.max(0, snapshot.speedMs * MS_TO_KMH);
    const displaySpeed = unit === 'mph' ? kmh * KMH_TO_MPH : kmh;
    this.hudSpeedVal.textContent = String(Math.round(displaySpeed));
    this.hudNitroFill.style.width = `${Math.round(clamp(snapshot.nitroFrac, 0, 1) * 100)}%`;
    this.hudNitroFill.classList.toggle('is-overheat', snapshot.nitroOverheated);

    // Convoy 4-part destructible bar
    const convoy = snapshot.convoy;
    if (convoy && convoy.active && convoy.parts.length > 0) {
      this.hudConvoyWrap.style.display = 'flex';
      const sig = convoy.parts
        .map((p) => `${p.id}:${p.detached ? 1 : 0}:${p.hp < p.maxHp * 0.6 ? 1 : 0}`)
        .join('|');
      if (sig !== this.lastConvoySig) {
        this.lastConvoySig = sig;
        this.hudConvoyParts.innerHTML = convoy.parts
          .map((p) => {
            const cls = p.detached ? 'is-detached' : p.hp < p.maxHp * 0.6 ? 'is-damaged' : '';
            return `<span class="hud-convoy-part ${cls}">${escapeHtml(p.label.toUpperCase())}</span>`;
          })
          .join('');
      }
    } else {
      this.hudConvoyWrap.style.display = 'none';
    }

    // Boss bar (non-convoy showdown)
    const bossMarker = snapshot.markers.find((m) => m.isBoss && !m.eliminated);
    const bossFrac =
      snapshot.bossHpFrac !== undefined ? snapshot.bossHpFrac : bossMarker ? bossMarker.hpFrac : null;
    if (!convoy?.active && bossFrac != null && bossFrac >= 0) {
      this.hudBossWrap.style.display = 'block';
      this.hudBossName.textContent = snapshot.bossName || bossMarker?.name || 'WARLORD';
      this.hudBossFill.style.width = `${Math.round(clamp(bossFrac, 0, 1) * 100)}%`;
    } else {
      this.hudBossWrap.style.display = 'none';
    }

    // Elimination timer
    if (snapshot.eliminationTimerSec != null && snapshot.eliminationTimerSec >= 0) {
      this.hudElimPill.style.display = 'block';
      this.hudElimPill.textContent = `OUT IN ${snapshot.eliminationTimerSec.toFixed(0)}S`;
    } else {
      this.hudElimPill.style.display = 'none';
    }

    // Wrong Way
    this.hudWrongWay.style.display = snapshot.wrongWay ? 'block' : 'none';

    // Last-Lap Sandstorm fiery pop
    const sandstorm = clamp(snapshot.sandstormFrac ?? 0, 0, 1);
    if (sandstorm > 0.08 && !this.sandstormPopShown) {
      this.sandstormPopShown = true;
      this.sandstormPopUntilMs = performance.now() + 3400;
    }
    const showStormPop = performance.now() < this.sandstormPopUntilMs;
    this.hudAlertPop.style.display = showStormPop ? 'block' : 'none';
    if (showStormPop) this.hudAlertPop.textContent = 'LAST LAP · SANDSTORM';

    // Harpoon reticle & taut tension bar
    const hp = snapshot.harpoon;
    if (hp && hp.active) {
      this.hudReticle.classList.remove('is-visible');
      this.hudTensionWrap.classList.add('is-active');
      this.hudTensionFill.style.width = `${Math.round(clamp(hp.tension, 0, 1) * 100)}%`;
    } else if (hp && hp.lockedTargetId && hp.cooldownSec <= 0.01) {
      this.hudTensionWrap.classList.remove('is-active');
      const sx = clamp(hp.lockedScreenX ?? 0.5, 0.12, 0.88) * window.innerWidth;
      const sy = clamp(hp.lockedScreenY ?? 0.48, 0.16, 0.78) * window.innerHeight;
      this.hudReticle.style.left = `${sx.toFixed(0)}px`;
      this.hudReticle.style.top = `${sy.toFixed(0)}px`;
      this.hudReticleTag.textContent = hp.lockedPartId
        ? `HARPOON [F] · ${hp.lockedPartId.replace(/_/g, ' ').toUpperCase()}`
        : 'HARPOON [F]';
      this.hudReticle.classList.add('is-visible');
    } else {
      this.hudReticle.classList.remove('is-visible');
      this.hudTensionWrap.classList.remove('is-active');
    }

    // Countdown pop
    if (snapshot.countdownValue >= 0) {
      this.countdownEl.classList.add('is-active');
      if (this.lastCountdownShown !== snapshot.countdownValue) {
        this.lastCountdownShown = snapshot.countdownValue;
        this.countdownNum.textContent = snapshot.countdownValue === 0 ? 'BURN!' : String(snapshot.countdownValue);
        this.countdownNum.classList.toggle('is-go', snapshot.countdownValue === 0);
        this.countdownNum.style.animation = 'none';
        void this.countdownNum.offsetWidth;
        this.countdownNum.style.animation = '';
      }
      this.countdownHint.style.display = snapshot.countdownValue > 0 ? 'block' : 'none';
    } else {
      this.lastCountdownShown = null;
      if (this.state !== 'COUNTDOWN') this.countdownEl.classList.remove('is-active');
    }

    // Brief fiery action toasts
    const toastSig = snapshot.toasts.map((t) => `${t.id}:${t.text}`).join('|');
    if (toastSig !== this.lastToastSig) {
      this.lastToastSig = toastSig;
      this.hudToasts.innerHTML = snapshot.toasts
        .slice(0, 3)
        .map((t) => `<div class="hud-toast tone-${escapeHtml(t.tone)}">${escapeHtml(t.text)}</div>`)
        .join('');
    }

    // Screen-edge FX
    const speedIntensity =
      snapshot.speedLinesIntensity ??
      clamp((kmh - 190) / 95 + (snapshot.nitroActive ? 0.56 : 0), 0, 1);
    this.fxSpeedlines.style.opacity = `${(speedIntensity * 0.78).toFixed(3)}`;

    const lowCritical = snapshot.hpFrac < 0.3 && this.state === 'RACING';
    this.fxLowHp.classList.toggle('is-critical', lowCritical);
    this.fxLowHp.style.opacity = lowCritical ? '' : `${clamp((0.5 - snapshot.hpFrac) * 0.85, 0, 0.35)}`;

    this.fxDustBlind.style.opacity = `${clamp(snapshot.dustBlindFrac, 0, 0.82).toFixed(3)}`;
    this.fxSandstorm.style.opacity = `${clamp(sandstorm * 0.72, 0, 0.72).toFixed(3)}`;
    this.fxSaltBlind.style.opacity = `${clamp(snapshot.saltBlindAlpha ?? 0, 0, 0.92).toFixed(3)}`;

    const dmg = clamp(snapshot.damageFlash, 0, 1);
    this.fxDamageArc.style.opacity = `${dmg.toFixed(3)}`;
    if (dmg > 0.02) {
      const deg = (snapshot.damageAngleRad * 180) / Math.PI;
      this.fxDamageArc.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`;
      this.fxDamageArc.style.filter = `drop-shadow(0 0 10px ${palette.damage})`;
    }

    this.hudMuteBtn.textContent = settings?.muted ? 'MUTE' : 'SFX';
    this.minimap.render({ markers: snapshot.markers, colorblindMode: cbMode });
  }

  dispose(): void {
    this.clearTouchControls();
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns.length = 0;
    this.minimap.dispose();
    this.root.remove();
  }

  // -------------------------------------------------------------------------
  // Static Shell Builders
  // -------------------------------------------------------------------------

  private buildFxLayer(): void {
    const fx = document.createElement('div');
    fx.className = 'fx-layer';
    this.fxDustBlind = document.createElement('div');
    this.fxDustBlind.className = 'fx-dust-blind';
    this.fxSandstorm = document.createElement('div');
    this.fxSandstorm.className = 'fx-sandstorm';
    this.fxSpeedlines = document.createElement('div');
    this.fxSpeedlines.className = 'fx-speedlines';
    this.fxLowHp = document.createElement('div');
    this.fxLowHp.className = 'fx-low-hp';
    this.fxSaltBlind = document.createElement('div');
    this.fxSaltBlind.className = 'fx-salt-blind';
    this.fxDamageArc = document.createElement('div');
    this.fxDamageArc.className = 'fx-damage-arc';
    fx.append(
      this.fxDustBlind,
      this.fxSandstorm,
      this.fxSpeedlines,
      this.fxLowHp,
      this.fxDamageArc,
      this.fxSaltBlind,
    );
    this.root.appendChild(fx);
  }

  private buildTopBar(): void {
    this.topBar = document.createElement('div');
    this.topBar.className = 'sl-topbar';
    this.topBar.style.display = 'none';

    this.profileScrap = document.createElement('span');
    this.profileScrap.className = 'sl-scrap-pill tabular';
    this.profileScrap.textContent = '0 SCRAP';

    this.topMuteBtn = document.createElement('button');
    this.topMuteBtn.type = 'button';
    this.topMuteBtn.className = 'sl-btn sl-btn-sm sl-btn-ghost';
    this.topMuteBtn.textContent = 'AUDIO';
    this.topMuteBtn.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onToggleMute();
    });

    this.topBar.append(this.profileScrap, this.topMuteBtn);
    this.root.appendChild(this.topBar);
  }

  private buildLoadingScreen(): void {
    const el = this.createScreen('LOADING', 'sl-screen sl-loading');
    el.innerHTML = `
      <div class="sl-panel sl-load-card">
        <div class="sl-screen-title" data-role="label">LOADING...</div>
        <div class="sl-load-bar"><div class="sl-load-bar-fill" data-role="fill"></div></div>
        <div class="tabular" style="color:var(--fire);font-size:1.25rem;" data-role="pct">0%</div>
      </div>
    `;
    this.loadingLabel = el.querySelector('[data-role="label"]') as HTMLDivElement;
    this.loadingFill = el.querySelector('[data-role="fill"]') as HTMLDivElement;
    this.loadingPct = el.querySelector('[data-role="pct"]') as HTMLDivElement;
  }

  private buildTitleScreen(): void {
    const el = this.createScreen('TITLE', 'sl-screen sl-title');
    el.innerHTML = `
      <h1 class="sl-title-word">SCORCH<span class="accent">LINE</span></h1>
      <div class="sl-title-cta">
        <button type="button" class="sl-btn sl-btn-primary sl-btn-lg" data-action="enter">PLAY</button>
      </div>
    `;
    el.querySelector('[data-action="enter"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onEnterWasteland();
    });
  }

  private buildDynamicScreens(): void {
    this.createScreen('MAIN_MENU', 'sl-screen sl-menu');
    this.createScreen('WORLD_MAP', 'sl-screen sl-worldmap');
    this.createScreen('EVENT_BRIEFING', 'sl-screen sl-center-modal');
    this.createScreen('QUICK_RACE_SETUP', 'sl-screen sl-center-modal');
    this.createScreen('TIME_TRIAL_SETUP', 'sl-screen sl-center-modal');
    this.createScreen('GARAGE', 'sl-screen sl-garage');
    this.createScreen('WARLORD_INTRO', 'sl-screen sl-warlord-intro');
    this.createScreen('PAUSED', 'sl-screen sl-center-modal');
    this.createScreen('RESULTS', 'sl-screen sl-center-modal');
    this.createScreen('SETTINGS', 'sl-screen sl-center-modal');
    this.createScreen('CREDITS', 'sl-screen sl-center-modal');
  }

  private buildCountdownOverlay(): void {
    this.countdownEl = document.createElement('div');
    this.countdownEl.className = 'sl-countdown';
    this.countdownNum = document.createElement('div');
    this.countdownNum.className = 'sl-countdown-num';
    this.countdownNum.textContent = '3';
    this.countdownHint = document.createElement('div');
    this.countdownHint.className = 'sl-launch-hint';
    this.countdownHint.textContent = 'HIT GAS ON GO!';
    this.countdownEl.append(this.countdownNum, this.countdownHint);
    this.root.appendChild(this.countdownEl);
  }

  private buildTouchOverlay(): void {
    this.touchOverlay = document.createElement('div');
    this.touchOverlay.className = 'touch-overlay';
    this.touchOverlay.innerHTML = `
      <div class="touch-cluster-l">
        <button type="button" class="touch-btn" data-touch="steerLeft" aria-label="Steer Left">◄</button>
        <button type="button" class="touch-btn" data-touch="steerRight" aria-label="Steer Right">►</button>
        <button type="button" class="touch-btn" data-touch="harpoon" aria-label="Harpoon">HOOK</button>
      </div>
      <div class="touch-cluster-r">
        <button type="button" class="touch-btn" data-touch="shuntLeft" aria-label="Shunt Left">Q</button>
        <button type="button" class="touch-btn" data-touch="drift" aria-label="Drift">DRIFT</button>
        <button type="button" class="touch-btn nitro" data-touch="nitro" aria-label="Nitro">NITRO</button>
        <button type="button" class="touch-btn" data-touch="brake" aria-label="Brake">BRK</button>
        <button type="button" class="touch-btn gas" style="grid-column:span 2;" data-touch="gas" aria-label="Gas">GAS</button>
      </div>
    `;
    const onDown = (e: PointerEvent): void => {
      const btn = (e.target as HTMLElement | null)?.closest('[data-touch]') as HTMLElement | null;
      if (!btn) return;
      e.preventDefault();
      const action = btn.dataset.touch ?? '';
      if (!action) return;
      this.touchPointers.set(e.pointerId, action);
      btn.setPointerCapture?.(e.pointerId);
      btn.classList.add('is-pressed');
      this.syncTouchState();
    };
    const onUp = (e: PointerEvent): void => {
      if (!this.touchPointers.has(e.pointerId)) return;
      this.touchPointers.delete(e.pointerId);
      this.syncTouchState();
    };
    this.touchOverlay.addEventListener('pointerdown', onDown);
    this.touchOverlay.addEventListener('pointerup', onUp);
    this.touchOverlay.addEventListener('pointercancel', onUp);
    this.cleanupFns.push(() => {
      this.touchOverlay.removeEventListener('pointerdown', onDown);
      this.touchOverlay.removeEventListener('pointerup', onUp);
      this.touchOverlay.removeEventListener('pointercancel', onUp);
    });
    this.root.appendChild(this.touchOverlay);
  }

  private buildHud(): void {
    this.hudRoot = document.createElement('div');
    this.hudRoot.className = 'sl-hud';

    // Top-Left: HUGE 1/8 + LAP 1/3
    const tl = document.createElement('div');
    tl.className = 'hud-tl';
    tl.innerHTML = `
      <div><span class="hud-pos-big tabular" data-h="pos">1</span><span class="hud-pos-denom tabular" data-h="total">/8</span></div>
      <span class="hud-lap-val" data-h="lap">LAP 1/3</span>
    `;
    this.hudPos = tl.querySelector('[data-h="pos"]') as HTMLSpanElement;
    this.hudTotal = tl.querySelector('[data-h="total"]') as HTMLSpanElement;
    this.hudLap = tl.querySelector('[data-h="lap"]') as HTMLSpanElement;

    // Top-Right: Minimap + Pause & Audio icons
    const tr = document.createElement('div');
    tr.className = 'hud-tr';
    const trControls = document.createElement('div');
    trControls.className = 'hud-tr-controls';
    this.hudMuteBtn = document.createElement('button');
    this.hudMuteBtn.type = 'button';
    this.hudMuteBtn.className = 'sl-btn sl-btn-sm sl-btn-ghost';
    this.hudMuteBtn.textContent = 'SFX';
    this.hudMuteBtn.addEventListener('click', () => this.callbacks.onToggleMute());
    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'sl-btn sl-btn-sm';
    pauseBtn.textContent = 'II';
    pauseBtn.setAttribute('aria-label', 'Pause');
    pauseBtn.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('PAUSED');
    });
    trControls.append(this.hudMuteBtn, pauseBtn);
    const mapBox = document.createElement('div');
    mapBox.className = 'hud-minimap-box';
    mapBox.appendChild(this.minimap.canvas);
    tr.append(trControls, mapBox);

    // Center-Top: Convoy / Boss / Elimination / Wrong Way / Sandstorm
    const ct = document.createElement('div');
    ct.className = 'hud-ct';
    ct.innerHTML = `
      <div class="hud-convoy-bar" data-h="convoyWrap" style="display:none;">
        <div class="hud-convoy-title">CONVOY</div>
        <div class="hud-convoy-parts" data-h="convoyParts"></div>
      </div>
      <div class="hud-boss-bar" data-h="bossWrap" style="display:none;">
        <div class="hud-boss-head"><span data-h="bossName">WARLORD</span><span>BOSS</span></div>
        <div class="hud-boss-track"><div class="hud-boss-fill" data-h="bossFill" style="width:100%;"></div></div>
      </div>
      <div class="hud-elim-pill" data-h="elim" style="display:none;">OUT IN 30S</div>
      <div class="hud-wrongway" data-h="wrong" style="display:none;">◄ WRONG WAY ►</div>
      <div class="hud-alert-pop" data-h="alert" style="display:none;">LAST LAP · SANDSTORM</div>
    `;
    this.hudConvoyWrap = ct.querySelector('[data-h="convoyWrap"]') as HTMLDivElement;
    this.hudConvoyParts = ct.querySelector('[data-h="convoyParts"]') as HTMLDivElement;
    this.hudBossWrap = ct.querySelector('[data-h="bossWrap"]') as HTMLDivElement;
    this.hudBossName = ct.querySelector('[data-h="bossName"]') as HTMLSpanElement;
    this.hudBossFill = ct.querySelector('[data-h="bossFill"]') as HTMLDivElement;
    this.hudElimPill = ct.querySelector('[data-h="elim"]') as HTMLDivElement;
    this.hudWrongWay = ct.querySelector('[data-h="wrong"]') as HTMLDivElement;
    this.hudAlertPop = ct.querySelector('[data-h="alert"]') as HTMLDivElement;

    this.hudToasts = document.createElement('div');
    this.hudToasts.className = 'hud-toasts';

    // Harpoon lock reticle + taut tension bar
    this.hudReticle = document.createElement('div');
    this.hudReticle.className = 'hud-harpoon-reticle';
    this.hudReticle.innerHTML = `<div class="hud-reticle-ring"></div><div class="hud-reticle-tag" data-h="retTag">HARPOON [F]</div>`;
    this.hudReticleTag = this.hudReticle.querySelector('[data-h="retTag"]') as HTMLDivElement;

    this.hudTensionWrap = document.createElement('div');
    this.hudTensionWrap.className = 'hud-tension-wrap';
    this.hudTensionWrap.innerHTML = `
      <div class="hud-tension-label">RIP!</div>
      <div class="hud-bar-track"><div class="hud-tension-fill" data-h="tFill" style="width:0%;"></div></div>
    `;
    this.hudTensionFill = this.hudTensionWrap.querySelector('[data-h="tFill"]') as HTMLDivElement;

    // Bottom-Right: HUGE speed + Nitro fire bar
    const br = document.createElement('div');
    br.className = 'hud-br';
    br.innerHTML = `
      <span class="hud-speed-val" data-h="speed">0</span>
      <div class="hud-bar-track" style="margin-top:8px;"><div class="hud-nitro-fill" data-h="nitroFill" style="width:100%;"></div></div>
    `;
    this.hudSpeedVal = br.querySelector('[data-h="speed"]') as HTMLSpanElement;
    this.hudNitroFill = br.querySelector('[data-h="nitroFill"]') as HTMLDivElement;

    this.hudRoot.append(tl, tr, ct, this.hudToasts, this.hudReticle, this.hudTensionWrap, br);
    this.root.appendChild(this.hudRoot);
  }

  // -------------------------------------------------------------------------
  // Dynamic Screen Renderers
  // -------------------------------------------------------------------------

  private renderMainMenu(): void {
    const el = this.screens.get('MAIN_MENU');
    if (!el) return;
    el.innerHTML = `
      <div class="sl-menu-stack">
        <button type="button" class="sl-btn sl-btn-primary sl-menu-big" data-act="convoy">HUNT CONVOY</button>
        <button type="button" class="sl-btn sl-menu-big" data-nav="WORLD_MAP">CAMPAIGN</button>
        <button type="button" class="sl-btn sl-menu-big" data-nav="GARAGE">GARAGE</button>
      </div>
      <div class="sl-menu-footer">
        <button type="button" class="sl-btn sl-btn-quiet" data-nav="SETTINGS">SETTINGS</button>
        <button type="button" class="sl-btn sl-btn-quiet" data-nav="CREDITS">CREDITS</button>
      </div>
    `;
    el.querySelector('[data-act="convoy"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('confirm');
      if (this.callbacks.onHuntConvoy) {
        this.callbacks.onHuntConvoy();
      } else {
        this.callbacks.onStartRace({
          mode: 'campaign',
          routeId: 'usa_mojave_bloodway',
          variant: 'standard',
          laps: 3,
          difficulty: this.save?.settings.difficulty ?? 'medium',
          aiCount: 3,
          ghostEnabled: false,
          isConvoy: true,
        });
      }
    });
    el.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.callbacks.onNavigate(btn.dataset.nav as GameStateId);
      });
    });
  }

  private renderWorldMap(): void {
    const el = this.screens.get('WORLD_MAP');
    if (!el) return;
    const unlockedTier = this.save?.campaign.unlockedTier ?? 1;
    const eventsProgress = this.save?.campaign.events ?? {};

    const route = ROUTES.find((r) => r.id === this.selectedRouteId) ?? ROUTES[0];
    const routeEvents = CAMPAIGN_EVENTS.filter((ev) => ev.routeId === route.id);
    let activeEv: CampaignEventDef =
      routeEvents.find((ev) => ev.id === this.selectedEventId) ?? routeEvents[0] ?? CAMPAIGN_EVENTS[0];
    this.selectedEventId = activeEv.id;

    const warlord = getWarlordForRoute(route.id);
    const prog = eventsProgress[activeEv.id];
    const locked = activeEv.tier > unlockedTier;

    const pinsSvg = ROUTES.map((r) => {
      const lay = ROUTE_LABEL_LAYOUT[r.id];
      if (!lay) return '';
      const projected = cachedWorldMap?.pins[r.id];
      const px = projected ? projected.x : lay.fx;
      const py = projected ? projected.y : lay.fy;
      const isSelected = r.id === route.id;
      const isUnlocked = r.tier <= unlockedTier;
      const color = isSelected ? '#f97316' : isUnlocked ? '#f2ece1' : '#b8aa96';
      return `
        <g class="map-pin" data-route="${escapeHtml(r.id)}" opacity="${isSelected || isUnlocked ? '1' : '0.86'}">
          <line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${lay.lx}" y2="${lay.ly - 5}" stroke="${color}" stroke-width="0.9" opacity="0.65"></line>
          <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isSelected ? 7.5 : 4.5}" fill="#0b0d10" stroke="${color}" stroke-width="${isSelected ? 2.4 : 1.8}"></circle>
          <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isSelected ? 3 : 1.9}" fill="${color}"></circle>
          <text x="${lay.lx}" y="${lay.ly}" text-anchor="${lay.anchor}" fill="${color}" stroke="#0b0d10" stroke-width="3.4" paint-order="stroke" font-size="16" font-family="Bebas Neue, Barlow Condensed, sans-serif" letter-spacing="1.2">${escapeHtml(lay.short)}</text>
        </g>
      `;
    }).join('');

    const mapData = cachedWorldMap;
    const graticuleSvg = mapData
      ? mapData.graticule.map((d) => `<path class="grat" d="${d}"></path>`).join('')
      : '';
    const landOtherSvg = mapData
      ? mapData.landPaths.other.map((d) => `<path class="map-land" d="${d}"></path>`).join('')
      : '';
    const landUsaSvg = mapData
      ? mapData.landPaths.usa.map((d) => `<path class="map-land is-active-region" d="${d}"></path>`).join('')
      : '';
    const landEuSvg = mapData
      ? mapData.landPaths.europe.map((d) => `<path class="map-land is-active-region" d="${d}"></path>`).join('')
      : '';
    const landInSvg = mapData
      ? mapData.landPaths.india.map((d) => `<path class="map-land is-active-region" d="${d}"></path>`).join('')
      : '';

    const detPt = mapData?.pins['usa_detroit_foundry'] ?? { x: 296.1, y: 154.9 };
    const ruhPt = mapData?.pins['eu_ruhrbahn_zero'] ?? { x: 516.2, y: 127.8 };
    const alpPt = mapData?.pins['eu_alpine_fracture'] ?? { x: 521.3, y: 142.0 };
    const tharPt = mapData?.pins['in_thar_monsoon'] ?? { x: 685.3, y: 201.9 };

    const eventTabsHtml = routeEvents
      .map((ev, idx) => {
        const active = ev.id === activeEv.id;
        return `<button type="button" class="sl-tab ${active ? 'is-active' : ''}" data-ev="${escapeHtml(ev.id)}">${idx + 1}</button>`;
      })
      .join('');

    el.innerHTML = `
      <div class="sl-panel sl-worldmap-shell">
        <div class="sl-screen-header">
          <h2 class="sl-screen-title">CAMPAIGN</h2>
          <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-act="back">BACK</button>
        </div>
        <div class="sl-map-canvas-wrap">
          <svg class="sl-world-svg" viewBox="70 60 720 265" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Natural Earth Tactical World Atlas">
            <rect x="70" y="60" width="720" height="265" fill="#0b0d10"></rect>
            ${graticuleSvg}
            ${landOtherSvg}
            ${landUsaSvg}
            ${landEuSvg}
            ${landInSvg}
            <!-- Great-circle convoy arcs -->
            <path d="M${detPt.x.toFixed(1)},${detPt.y.toFixed(1)} Q406,72 ${ruhPt.x.toFixed(1)},${ruhPt.y.toFixed(1)}" fill="none" stroke="rgba(212,77,26,0.72)" stroke-width="1.35" stroke-dasharray="5 5"></path>
            <path d="M${alpPt.x.toFixed(1)},${alpPt.y.toFixed(1)} Q604,136 ${tharPt.x.toFixed(1)},${tharPt.y.toFixed(1)}" fill="none" stroke="rgba(212,77,26,0.72)" stroke-width="1.35" stroke-dasharray="5 5"></path>
            <!-- Subtle tactical compass rose -->
            <g transform="translate(112,286)" opacity="0.52">
              <circle cx="0" cy="0" r="18" fill="none" stroke="#f2ece1" stroke-width="0.8"></circle>
              <line x1="0" y1="-22" x2="0" y2="22" stroke="#f2ece1" stroke-width="0.8"></line>
              <line x1="-22" y1="0" x2="22" y2="0" stroke="#f2ece1" stroke-width="0.8"></line>
              <polygon points="0,-20 -3,-8 3,-8" fill="#cf4a1b"></polygon>
            </g>
            ${pinsSvg}
          </svg>
        </div>
        <aside class="sl-route-poster">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <h3 class="sl-screen-title" style="font-size:1.75rem;">${escapeHtml(route.name)}</h3>
              <span class="sl-chip ${prog?.medal === 'gold' ? 'sl-chip-fire' : ''}">${escapeHtml(medalStars(prog?.medal ?? 'none'))}</span>
            </div>
            <div style="margin-top:10px;" class="sl-poster-portrait">
              <img src="${escapeHtml(warlord.portraitPath)}" alt="${escapeHtml(warlord.name)}" onerror="this.style.display='none'" />
            </div>
            <div class="sl-poster-caption">
              <div class="sl-poster-warlord">${escapeHtml(warlord.name)}</div>
              <div class="sl-poster-threat">"${escapeHtml(warlord.threatLine)}"</div>
            </div>
            <div class="sl-event-tabs" style="margin-top:10px;">${eventTabsHtml}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" class="sl-btn sl-btn-primary sl-btn-lg" style="width:100%;" data-act="ride" ${locked ? 'disabled' : ''}>
              ${locked ? 'LOCKED' : 'RIDE'}
            </button>
          </div>
        </aside>
      </div>
    `;

    el.querySelector('[data-act="back"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('MAIN_MENU');
    });
    el.querySelectorAll<SVGGElement>('[data-route]').forEach((pin) => {
      pin.addEventListener('click', () => {
        const rid = pin.dataset.route ?? '';
        this.selectedRouteId = rid;
        const firstEv = CAMPAIGN_EVENTS.find((ev) => ev.routeId === rid);
        if (firstEv) this.selectedEventId = firstEv.id;
        this.callbacks.onUiSound?.('click');
        this.renderWorldMap();
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-ev]').forEach((b) => {
      b.addEventListener('click', () => {
        this.selectedEventId = b.dataset.ev ?? this.selectedEventId;
        this.callbacks.onUiSound?.('click');
        this.renderWorldMap();
      });
    });
    el.querySelector('[data-act="ride"]')?.addEventListener('click', () => {
      if (locked) return;
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onStartRace({
        mode: 'campaign',
        eventId: activeEv.id,
        routeId: activeEv.routeId,
        variant: activeEv.variant,
        laps: activeEv.laps,
        difficulty: this.save?.settings.difficulty ?? 'medium',
        aiCount: activeEv.isWarlord ? 3 : 8,
        ghostEnabled: false,
      });
    });
  }

  private renderWarlordIntro(): void {
    const el = this.screens.get('WARLORD_INTRO');
    if (!el) return;
    const wl = this.warlordIntroDef ?? getWarlordForRoute(this.selectedRouteId);
    el.innerHTML = `
      <div class="sl-warlord-card">
        <img class="sl-warlord-portrait-lg" src="${escapeHtml(wl.portraitPath)}" alt="${escapeHtml(wl.name)}" onerror="this.style.display='none'" />
        <div>
          <h2 class="sl-warlord-name-lg">${escapeHtml(wl.name)}</h2>
          <p class="sl-warlord-threat-lg">"${escapeHtml(wl.threatLine)}"</p>
          <button type="button" class="sl-btn sl-btn-primary" data-act="skip">[SPACE] SKIP</button>
        </div>
      </div>
    `;
    const skip = (): void => {
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onSkipWarlordIntro?.();
    };
    el.querySelector('[data-act="skip"]')?.addEventListener('click', skip);
    el.onclick = (e: MouseEvent) => {
      if (e.target === el) skip();
    };
  }

  private renderEventBriefing(): void {
    const el = this.screens.get('EVENT_BRIEFING');
    if (!el) return;
    const ev = getCampaignEventById(this.briefingEventId ?? this.selectedEventId) ?? CAMPAIGN_EVENTS[0];
    const route: RouteDefinition | undefined = ROUTES.find((r) => r.id === ev.routeId);
    const wl = getWarlordForRoute(ev.routeId);
    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-modal-card">
        <div class="sl-hazard-strip"></div>
        <div class="sl-screen-header">
          <h2 class="sl-screen-title">${escapeHtml(route?.name ?? ev.routeId)}</h2>
          <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-act="back">BACK</button>
        </div>
        <div class="sl-modal-body">
          <div class="sl-poster-portrait" style="height:220px;">
            <img src="${escapeHtml(wl.portraitPath)}" alt="${escapeHtml(wl.name)}" onerror="this.style.display='none'" />
          </div>
          <div class="sl-poster-caption">
            <div class="sl-poster-warlord">${escapeHtml(wl.name)}</div>
            <div class="sl-poster-threat">"${escapeHtml(wl.threatLine)}"</div>
          </div>
        </div>
        <div class="sl-modal-footer">
          <button type="button" class="sl-btn" data-act="garage">GARAGE</button>
          <button type="button" class="sl-btn sl-btn-primary sl-btn-lg" data-act="deploy">RIDE</button>
        </div>
      </div>
    `;
    el.querySelector('[data-act="back"]')?.addEventListener('click', () => this.callbacks.onNavigate('WORLD_MAP'));
    el.querySelector('[data-act="garage"]')?.addEventListener('click', () => this.callbacks.onNavigate('GARAGE'));
    el.querySelector('[data-act="deploy"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onStartRace({
        mode: 'campaign',
        eventId: ev.id,
        routeId: ev.routeId,
        variant: ev.variant,
        laps: ev.laps,
        difficulty: this.save?.settings.difficulty ?? 'medium',
        aiCount: ev.isWarlord ? 3 : 8,
        ghostEnabled: false,
      });
    });
  }

  private renderCustomSetup(screenKey: 'QUICK_RACE_SETUP' | 'TIME_TRIAL_SETUP', isTrial: boolean): void {
    const el = this.screens.get(screenKey);
    if (!el) return;
    const cfg = isTrial ? this.trialSetup : this.quickSetup;
    const route = ROUTES.find((r) => r.id === cfg.routeId) ?? ROUTES[0];
    const th = getRouteMedalThresholds(route.id, cfg.laps);

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-modal-card">
        <div class="sl-screen-header">
          <h2 class="sl-screen-title">${isTrial ? 'TIME TRIAL' : 'QUICK RACE'}</h2>
          <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-act="back">BACK</button>
        </div>
        <div class="sl-modal-body">
          <div class="sl-form-row">
            <label class="sl-form-label" for="sl-route-sel">ROUTE</label>
            <select id="sl-route-sel" class="sl-select">
              ${ROUTES.map((r) => `<option value="${escapeHtml(r.id)}" ${r.id === cfg.routeId ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}
            </select>
          </div>
          <div class="sl-grid-2">
            <div class="sl-form-row">
              <label class="sl-form-label" for="sl-var-sel">CONDITIONS</label>
              <select id="sl-var-sel" class="sl-select">
                <option value="standard" ${cfg.variant === 'standard' ? 'selected' : ''}>DAY</option>
                <option value="reverse" ${cfg.variant === 'reverse' ? 'selected' : ''}>REVERSE</option>
                <option value="storm" ${cfg.variant === 'storm' ? 'selected' : ''}>STORM</option>
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label" for="sl-laps-sel">LAPS</label>
              <select id="sl-laps-sel" class="sl-select">
                ${[1, 3, 5].map((l) => `<option value="${l}" ${cfg.laps === l ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
          </div>
          ${isTrial ? `<div class="sl-kv-box"><div class="sl-kv-label">GOLD</div><div class="sl-kv-value tabular">${formatTime(th.goldSec)}</div></div>` : ''}
        </div>
        <div class="sl-modal-footer">
          <button type="button" class="sl-btn sl-btn-ghost" data-act="back">BACK</button>
          <button type="button" class="sl-btn sl-btn-primary sl-btn-lg" data-act="launch">RIDE</button>
        </div>
      </div>
    `;
    el.querySelector('#sl-route-sel')?.addEventListener('change', (e) => {
      cfg.routeId = (e.target as HTMLSelectElement).value;
      this.renderCustomSetup(screenKey, isTrial);
    });
    el.querySelector('#sl-var-sel')?.addEventListener('change', (e) => {
      cfg.variant = (e.target as HTMLSelectElement).value as RouteVariant;
    });
    el.querySelector('#sl-laps-sel')?.addEventListener('change', (e) => {
      cfg.laps = Number((e.target as HTMLSelectElement).value);
      this.renderCustomSetup(screenKey, isTrial);
    });
    el.querySelectorAll('[data-act="back"]').forEach((b) =>
      b.addEventListener('click', () => this.callbacks.onNavigate('MAIN_MENU')),
    );
    el.querySelector('[data-act="launch"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onStartRace({ ...cfg });
    });
  }

  private renderGarage(): void {
    const el = this.screens.get('GARAGE');
    if (!el || !this.save) return;

    const save = this.save;
    const selId = this.previewVehicleId ?? save.garage.selectedVehicleId;
    const meta = this.vehicleMeta[selId];
    const owned = save.garage.unlockedVehicleIds.includes(selId);
    const isEquipped = owned && selId === save.garage.selectedVehicleId;
    const levels = save.garage.upgrades[selId];
    const paintHex = save.garage.paintChoices[selId] ?? DEFAULT_PAINT_CHOICES[selId];
    const price = getEffectiveVehiclePrice(selId, save.profile.rank);
    const pinkSlipEvent = VEHICLE_PINK_SLIP_EVENT[selId];
    const canBuyRig = !owned && save.profile.scrap >= price;

    const visibleUpgrades = this.garageShowMore
      ? [...GARAGE_PRIMARY_UPGRADES, ...GARAGE_EXTRA_UPGRADES]
      : GARAGE_PRIMARY_UPGRADES;

    const upgradesHtml = visibleUpgrades
      .map(({ cat, label }) => {
        const lvl = levels[cat];
        const maxed = lvl >= UPGRADE_MAX_LEVEL;
        const cost = maxed ? 0 : getUpgradeCost(cat, lvl + 1);
        const canBuy = owned && !maxed && save.profile.scrap >= cost;
        const pips = Array.from({ length: UPGRADE_MAX_LEVEL }, (_, i) =>
          `<span class="sl-pip ${i < lvl ? 'is-filled' : ''}"></span>`,
        ).join('');
        return `
          <div class="sl-upgrade-row">
            <div>
              <div class="sl-upgrade-name">${escapeHtml(label)}</div>
              <div class="sl-pips">${pips}</div>
            </div>
            <button type="button" class="sl-btn sl-btn-sm ${canBuy ? 'sl-btn-primary' : ''}" data-buy-up="${cat}" ${canBuy ? '' : 'disabled'}>
              ${maxed ? 'MAX' : `${cost}`}
            </button>
          </div>
        `;
      })
      .join('');

    const swatchesHtml = LIVERY_SWATCHES.map((sw) => {
      const active = sw.hex.toLowerCase() === paintHex.toLowerCase();
      return `<button type="button" class="sl-swatch ${active ? 'is-active' : ''}" data-paint="${sw.hex}" style="background:${sw.hex};" title="${escapeHtml(sw.name)}" aria-label="${escapeHtml(sw.name)}"></button>`;
    }).join('');

    const rigTabsHtml = ALL_VEHICLE_IDS.map((vid) => {
      const vm = this.vehicleMeta[vid];
      const isOwned = save.garage.unlockedVehicleIds.includes(vid);
      const isSel = vid === selId;
      return `
        <button type="button" class="sl-rig-tab ${isSel ? 'is-selected' : ''}" data-rig="${vid}">
          <div class="name">${escapeHtml(vm.shortName)}</div>
          <div class="sub">${isOwned ? 'OWNED' : `${getEffectiveVehiclePrice(vid, save.profile.rank)} SCR`}</div>
        </button>
      `;
    }).join('');

    el.innerHTML = `
      <div class="sl-garage-main">
        <aside class="sl-panel sl-garage-side sl-scroll">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="sl-screen-title" style="font-size:1.35rem;">PAINT</span>
            <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-act="back">BACK</button>
          </div>
          <div class="sl-swatch-row">${swatchesHtml}</div>
          ${isEquipped ? `
            <button type="button" class="sl-btn sl-btn-sm" disabled>EQUIPPED</button>
          ` : owned ? `
            <button type="button" class="sl-btn sl-btn-primary" data-act="equip-rig">EQUIP</button>
          ` : `
            <button type="button" class="sl-btn sl-btn-primary" data-act="buy-rig" ${canBuyRig ? '' : 'disabled'}>BUY · ${price}</button>
            ${pinkSlipEvent ? `<div class="sl-chip sl-chip-fire" style="justify-content:center;">WIN ${escapeHtml(pinkSlipEvent)}</div>` : ''}
          `}
        </aside>

        <div class="sl-garage-center">
          <div class="sl-garage-rig-badge">
            <div class="rig-name">${escapeHtml(meta.name)}</div>
            <div class="rig-meta tabular">${meta.powerKw} KW · ${meta.maxHp} ARMOR</div>
          </div>
        </div>

        <aside class="sl-panel sl-garage-side sl-scroll">
          ${upgradesHtml}
          <button type="button" class="sl-btn sl-btn-quiet" data-act="more">${this.garageShowMore ? 'LESS' : 'MORE'}</button>
        </aside>
      </div>
      <div class="sl-garage-strip sl-scroll">${rigTabsHtml}</div>
    `;

    el.querySelector('[data-act="back"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('MAIN_MENU');
    });
    el.querySelector('[data-act="equip-rig"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onSelectVehicle(selId);
    });
    el.querySelector('[data-act="buy-rig"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('upgrade');
      this.callbacks.onBuyVehicle(selId);
    });
    el.querySelector('[data-act="more"]')?.addEventListener('click', () => {
      this.garageShowMore = !this.garageShowMore;
      this.callbacks.onUiSound?.('click');
      this.renderGarage();
    });
    el.querySelectorAll<HTMLButtonElement>('[data-paint]').forEach((b) => {
      b.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.callbacks.onSelectPaint(selId, b.dataset.paint ?? paintHex);
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-rig]').forEach((b) => {
      b.addEventListener('click', () => {
        const vid = b.dataset.rig as VehicleId;
        this.callbacks.onUiSound?.('click');
        this.previewVehicleId = vid;
        this.renderGarage();
        this.callbacks.onSelectVehicle(vid);
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-buy-up]').forEach((b) => {
      b.addEventListener('click', () => {
        this.callbacks.onUiSound?.('upgrade');
        this.callbacks.onBuyUpgrade(selId, b.dataset.buyUp as UpgradeCategory);
      });
    });
  }

  private renderPause(): void {
    const el = this.screens.get('PAUSED');
    if (!el) return;
    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-pause-card">
        <h2 class="sl-screen-title" style="text-align:center;">PAUSED</h2>
        <button type="button" class="sl-btn sl-btn-primary" data-p="resume">RESUME</button>
        <button type="button" class="sl-btn" data-p="restart">RESTART</button>
        <button type="button" class="sl-btn" data-p="camera">CAMERA</button>
        <button type="button" class="sl-btn" data-p="settings">SETTINGS</button>
        <button type="button" class="sl-btn sl-btn-danger" data-p="quit">QUIT</button>
      </div>
    `;
    el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => {
      b.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.callbacks.onPauseAction(b.dataset.p as 'resume' | 'restart' | 'camera' | 'settings' | 'quit');
      });
    });
  }

  private renderResults(): void {
    const el = this.screens.get('RESULTS');
    if (!el) return;
    const r = this.lastResults;
    if (!r) {
      el.innerHTML = `
        <div class="sl-panel sl-panel-heavy sl-pause-card">
          <h2 class="sl-screen-title">DONE</h2>
          <button type="button" class="sl-btn sl-btn-primary" data-res="menu">MENU</button>
        </div>
      `;
      el.querySelector('[data-res="menu"]')?.addEventListener('click', () => this.callbacks.onResultsAction('menu'));
      return;
    }

    const medalClass =
      r.medal === 'gold' ? 'is-gold' : r.medal === 'silver' ? 'is-silver' : r.medal === 'bronze' ? 'is-bronze' : '';
    const xpNow = this.save?.profile.xp ?? 0;
    const xpCurBase = getXpRequiredForRank(r.newRank);
    const xpNext = getXpRequiredForRank(Math.min(30, r.newRank + 1));
    const xpPct = xpNext > xpCurBase ? clamp(((xpNow - xpCurBase) / (xpNext - xpCurBase)) * 100, 0, 100) : 100;
    const hasNextEvent = r.mode === 'campaign' && r.eventId && Number(r.eventId.slice(1)) < 30;

    const unlockBadges = [
      ...r.unlockedVehicles.map(
        (v) => `<span class="sl-chip sl-chip-fire">${escapeHtml(this.vehicleMeta[v]?.name ?? v)}</span>`,
      ),
      ...r.unlockedAchievements.map((aid) => {
        const ach = ACHIEVEMENTS.find((a) => a.id === aid);
        return `<span class="sl-chip">${escapeHtml(ach?.name ?? aid)}</span>`;
      }),
    ].join('');

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-modal-card">
        <div class="sl-hazard-strip"></div>
        <div class="sl-screen-header">
          <h2 class="sl-screen-title">P${r.position} / ${r.totalRacers}</h2>
          <div class="sl-medal-stamp ${medalClass}">${escapeHtml(r.medal === 'none' ? 'DONE' : r.medal.toUpperCase())}</div>
        </div>
        <div class="sl-modal-body sl-scroll">
          <div class="sl-grid-3">
            <div class="sl-kv-box"><div class="sl-kv-label">TIME</div><div class="sl-kv-value tabular">${formatTime(r.finishTimeSec)}</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">SCRAP</div><div class="sl-kv-value tabular" style="color:var(--fire);">+${r.totalScrapEarned}</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">KILLS</div><div class="sl-kv-value tabular">${r.takedowns}</div></div>
          </div>
          <div class="sl-kv-box">
            <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:1rem;margin-bottom:6px;">
              <span>RANK ${r.newRank} · ${escapeHtml(getRankTitle(r.newRank).toUpperCase())}</span>
              <span style="color:var(--fire);">+${r.xpEarned} XP</span>
            </div>
            <div class="hud-bar-track"><div class="hud-nitro-fill" style="width:${xpPct.toFixed(1)}%;"></div></div>
          </div>
          ${unlockBadges ? `<div style="display:flex;flex-wrap:wrap;gap:8px;">${unlockBadges}</div>` : ''}
        </div>
        <div class="sl-modal-footer">
          <div style="display:flex;gap:8px;">
            <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-res="menu">MENU</button>
            <button type="button" class="sl-btn sl-btn-sm" data-res="garage">GARAGE</button>
            <button type="button" class="sl-btn sl-btn-sm" data-res="retry">RETRY</button>
          </div>
          <button type="button" class="sl-btn sl-btn-primary" data-res="${hasNextEvent ? 'next_event' : 'retry'}">${hasNextEvent ? 'NEXT' : 'AGAIN'}</button>
        </div>
      </div>
    `;
    el.querySelectorAll<HTMLButtonElement>('[data-res]').forEach((b) => {
      b.addEventListener('click', () => {
        this.callbacks.onUiSound?.('confirm');
        this.callbacks.onResultsAction(
          b.dataset.res as 'next_event' | 'retry' | 'garage' | 'world_map' | 'menu',
        );
      });
    });
  }

  private renderSettings(): void {
    const el = this.screens.get('SETTINGS');
    if (!el || !this.save) return;
    const s = this.save.settings;

    const sliderRow = (key: 'masterVolume' | 'musicVolume' | 'sfxVolume' | 'ambientVolume', label: string) => `
      <div class="sl-slider-row">
        <label class="sl-form-label" style="margin:0;">${label}</label>
        <input class="sl-range" type="range" min="0" max="100" step="1" data-vol="${key}" value="${Math.round(s[key] * 100)}" />
        <span class="tabular" style="font-size:1rem;text-align:right;" data-vol-val="${key}">${Math.round(s[key] * 100)}%</span>
      </div>
    `;

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-modal-card">
        <div class="sl-screen-header">
          <h2 class="sl-screen-title">SETTINGS</h2>
          <button type="button" class="sl-btn sl-btn-sm ${s.muted ? 'sl-btn-danger' : ''}" data-s="mute">${s.muted ? 'MUTED' : 'AUDIO'}</button>
        </div>
        <div class="sl-modal-body sl-scroll">
          <div class="sl-kv-box" style="display:flex;flex-direction:column;gap:10px;">
            ${sliderRow('masterVolume', 'MASTER')}
            ${sliderRow('musicVolume', 'MUSIC')}
            ${sliderRow('sfxVolume', 'ENGINE')}
            ${sliderRow('ambientVolume', 'STORM')}
          </div>
          <div class="sl-grid-2">
            <div class="sl-form-row">
              <label class="sl-form-label">GRAPHICS</label>
              <select class="sl-select" data-sel="graphicsPreset">
                ${(Object.keys(GRAPHICS_PRESETS) as GraphicsPreset[]).map((p) => `<option value="${p}" ${s.graphicsPreset === p ? 'selected' : ''}>${GRAPHICS_PRESETS[p].label.toUpperCase()}</option>`).join('')}
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">DIFFICULTY</label>
              <select class="sl-select" data-sel="difficulty">
                ${(Object.keys(DIFFICULTY_PARAMS) as DifficultyId[]).map((d) => `<option value="${d}" ${s.difficulty === d ? 'selected' : ''}>${DIFFICULTY_PARAMS[d].label.toUpperCase()}</option>`).join('')}
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">CAMERA</label>
              <select class="sl-select" data-sel="cameraMode">
                ${(['chase', 'close', 'hood', 'cinematic'] as CameraMode[]).map((c) => `<option value="${c}" ${s.cameraMode === c ? 'selected' : ''}>${c.toUpperCase()}</option>`).join('')}
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">COLORBLIND</label>
              <select class="sl-select" data-sel="colorblindMode">
                ${(Object.keys(COLORBLIND_PALETTES) as ColorblindMode[]).map((cb) => `<option value="${cb}" ${s.colorblindMode === cb ? 'selected' : ''}>${COLORBLIND_PALETTES[cb].label.toUpperCase()}</option>`).join('')}
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">UNITS</label>
              <select class="sl-select" data-sel="speedUnit">
                <option value="kmh" ${s.speedUnit === 'kmh' ? 'selected' : ''}>KM/H</option>
                <option value="mph" ${s.speedUnit === 'mph' ? 'selected' : ''}>MPH</option>
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">TOUCH</label>
              <select class="sl-select" data-sel="touchControls">
                ${(['auto', 'on', 'off'] as TouchControlsMode[]).map((m) => `<option value="${m}" ${s.touchControls === m ? 'selected' : ''}>${m.toUpperCase()}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="sl-grid-2">
            <button type="button" class="sl-btn sl-btn-sm ${s.reducedShake ? 'sl-btn-primary' : ''}" data-tog="reducedShake">SHAKE: ${s.reducedShake ? 'LOW' : 'FULL'}</button>
            <select class="sl-select" data-sel="steeringAssist" aria-label="Drift Assist">
              ${(['off', 'low', 'high'] as SteeringAssistLevel[]).map((a) => `<option value="${a}" ${s.steeringAssist === a ? 'selected' : ''}>ASSIST: ${a.toUpperCase()}</option>`).join('')}
            </select>
          </div>
          <div class="sl-kv-box" style="display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="sl-btn sl-btn-sm" data-s="export">EXPORT</button>
              <button type="button" class="sl-btn sl-btn-sm" data-s="import">IMPORT</button>
              <button type="button" class="sl-btn sl-btn-sm sl-btn-danger" data-s="reset">${this.resetConfirmArmed ? 'CONFIRM?' : 'RESET'}</button>
            </div>
            <textarea class="sl-input tabular" rows="2" placeholder="Save JSON..." data-s="ioBox"></textarea>
            ${this.saveIoMessage ? `<div style="font-size:1rem;color:var(--fire-hot);">${escapeHtml(this.saveIoMessage)}</div>` : ''}
          </div>
        </div>
        <div class="sl-modal-footer">
          <button type="button" class="sl-btn sl-btn-primary" style="margin-left:auto;" data-s="close">DONE</button>
        </div>
      </div>
    `;

    el.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.vol as 'masterVolume' | 'musicVolume' | 'sfxVolume' | 'ambientVolume';
        const val = Number(inp.value) / 100;
        const lbl = el.querySelector(`[data-vol-val="${key}"]`);
        if (lbl) lbl.textContent = `${Math.round(val * 100)}%`;
        this.callbacks.onSettingsChange({ [key]: val });
      });
    });
    el.querySelectorAll<HTMLSelectElement>('[data-sel]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const key = sel.dataset.sel as keyof GameSettings;
        this.callbacks.onUiSound?.('click');
        this.callbacks.onSettingsChange({ [key]: sel.value } as Partial<GameSettings>);
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-tog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.tog as 'reducedShake';
        this.callbacks.onUiSound?.('click');
        this.callbacks.onSettingsChange({ [key]: !s[key] });
      });
    });
    el.querySelector('[data-s="mute"]')?.addEventListener('click', () => this.callbacks.onToggleMute());
    el.querySelector('[data-s="export"]')?.addEventListener('click', () => {
      const json = this.callbacks.onExportSave();
      void navigator.clipboard?.writeText(json).catch(() => {});
      this.saveIoMessage = 'Exported.';
      this.renderSettings();
      const box = el.querySelector('[data-s="ioBox"]') as HTMLTextAreaElement | null;
      if (box) box.value = json;
    });
    el.querySelector('[data-s="import"]')?.addEventListener('click', () => {
      const box = el.querySelector('[data-s="ioBox"]') as HTMLTextAreaElement;
      const res = this.callbacks.onImportSave(box.value.trim());
      this.saveIoMessage = res.ok ? 'Imported.' : (res.error ?? 'Invalid JSON');
      this.renderSettings();
    });
    el.querySelector('[data-s="reset"]')?.addEventListener('click', () => {
      if (!this.resetConfirmArmed) {
        this.resetConfirmArmed = true;
        this.saveIoMessage = 'Click again to wipe save.';
        this.renderSettings();
        return;
      }
      this.resetConfirmArmed = false;
      this.saveIoMessage = 'Wiped.';
      this.callbacks.onResetSave();
      this.renderSettings();
    });
    el.querySelector('[data-s="close"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate(this.previousSettingsReturn);
    });
  }

  private async ensureAudioCreditsLoaded(): Promise<void> {
    const res = await loadAllCredits();
    this.creditsEntries = res.entries;
    if (this.state === 'CREDITS') this.renderCredits();
  }

  private renderCredits(): void {
    const el = this.screens.get('CREDITS');
    if (!el) return;
    const q = this.creditsSearch.trim().toLowerCase();
    const visible = this.creditsEntries.filter((entry) => {
      if (this.creditsFilter !== 'all' && entry.kind !== this.creditsFilter) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.author.toLowerCase().includes(q) ||
        entry.license.toLowerCase().includes(q) ||
        entry.attribution.toLowerCase().includes(q)
      );
    });

    const rowsHtml = visible
      .map(
        (c) => `
          <tr>
            <td><span class="sl-chip">${escapeHtml(c.kind.toUpperCase())}</span></td>
            <td><strong>${escapeHtml(c.name)}</strong><div style="font-size:1rem;color:var(--bone-muted);margin-top:2px;">${escapeHtml(c.attribution)}</div></td>
            <td>${escapeHtml(c.author)}</td>
            <td class="sl-credits-license">${escapeHtml(c.license)}</td>
            <td class="sl-credits-link">${c.sourceUrl ? `<a href="${escapeHtml(c.sourceUrl)}" target="_blank" rel="noopener noreferrer">LINK ↗</a>` : '—'}</td>
          </tr>
        `,
      )
      .join('');

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-credits-card">
        <div class="sl-screen-header">
          <h2 class="sl-screen-title">CREDITS</h2>
          <div style="display:flex;gap:8px;">
            <button type="button" class="sl-btn sl-btn-sm" data-c="copy">COPY</button>
            <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-c="back">BACK</button>
          </div>
        </div>
        <div class="sl-credits-toolbar">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${(['all', 'music', 'model', 'texture', 'software'] as const)
              .map((k) => `<button type="button" class="sl-tab ${this.creditsFilter === k ? 'is-active' : ''}" data-cf="${k}">${k.toUpperCase()}</button>`)
              .join('')}
          </div>
          <input type="search" class="sl-input" data-c="search" placeholder="Search..." value="${escapeHtml(this.creditsSearch)}" style="width:min(280px,100%);" />
        </div>
        <div class="sl-scroll" style="flex:1;padding:0 16px 14px;">
          <table class="sl-table">
            <thead>
              <tr><th>TYPE</th><th>ASSET</th><th>AUTHOR</th><th>LICENSE</th><th>SRC</th></tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="5">No matches.</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelector('[data-c="back"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('MAIN_MENU');
    });
    el.querySelector('[data-c="copy"]')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(formatCreditsText(this.creditsEntries)).catch(() => {});
      this.callbacks.onUiSound?.('confirm');
    });
    el.querySelectorAll<HTMLButtonElement>('[data-cf]').forEach((b) => {
      b.addEventListener('click', () => {
        this.creditsFilter = b.dataset.cf as 'all' | CreditsEntry['kind'];
        this.callbacks.onUiSound?.('click');
        this.renderCredits();
      });
    });
    const searchInp = el.querySelector('[data-c="search"]') as HTMLInputElement | null;
    searchInp?.addEventListener('input', () => {
      this.creditsSearch = searchInp.value;
      const pos = searchInp.selectionStart ?? this.creditsSearch.length;
      this.renderCredits();
      const restored = el.querySelector('[data-c="search"]') as HTMLInputElement | null;
      if (restored) {
        restored.focus();
        restored.setSelectionRange(pos, pos);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Helpers & Input Wiring
  // -------------------------------------------------------------------------

  private createScreen(key: string, className: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = className;
    el.dataset.screen = key;
    this.screens.set(key, el);
    this.root.appendChild(el);
    return el;
  }

  private mapStateToScreenKey(state: GameStateId): string {
    if (state === 'BOOT' || state === 'LOADING' || state === 'RACE_LOADING') return 'LOADING';
    return state;
  }

  private refreshProfileStrip(): void {
    const p = this.save?.profile;
    if (!p) return;
    this.profileScrap.textContent = `${p.scrap.toLocaleString()} SCRAP`;
    if (this.topMuteBtn && this.save) {
      this.topMuteBtn.textContent = this.save.settings.muted ? 'MUTED' : 'AUDIO';
    }
  }

  private applySettingsVisuals(settings: GameSettings): void {
    const pal = COLORBLIND_PALETTES[settings.colorblindMode];
    const rs = document.documentElement.style;
    rs.setProperty('--hud-scale', String(settings.hudScale));
    rs.setProperty('--cb-player', pal.player);
    rs.setProperty('--cb-rival', pal.rival);
    rs.setProperty('--cb-boss', pal.boss);
    rs.setProperty('--cb-nitro', pal.nitro);
    rs.setProperty('--cb-hazard', pal.hazard);
    rs.setProperty('--cb-repair', pal.repair);
    rs.setProperty('--cb-scrap', pal.scrap);
    rs.setProperty('--cb-damage', pal.damage);
  }

  private updateTouchVisibility(): void {
    const mode = this.save?.settings.touchControls ?? 'auto';
    const wantTouch = mode === 'on' || (mode === 'auto' && this.isCoarsePointer);
    const activeRace = this.state === 'RACING' || this.state === 'COUNTDOWN';
    this.touchOverlay.classList.toggle('is-visible', wantTouch && activeRace);
  }

  private syncTouchState(): void {
    this.touchActionsHeld.clear();
    for (const act of this.touchPointers.values()) this.touchActionsHeld.add(act);

    this.touchOverlay.querySelectorAll<HTMLButtonElement>('[data-touch]').forEach((btn) => {
      btn.classList.toggle('is-pressed', this.touchActionsHeld.has(btn.dataset.touch ?? ''));
    });

    const steer =
      (this.touchActionsHeld.has('steerRight') ? 1 : 0) -
      (this.touchActionsHeld.has('steerLeft') ? 1 : 0);

    this.callbacks.onTouchInput({
      throttle: this.touchActionsHeld.has('gas') ? 1 : 0,
      brake: this.touchActionsHeld.has('brake') ? 1 : 0,
      steer,
      handbrake: this.touchActionsHeld.has('drift'),
      nitro: this.touchActionsHeld.has('nitro'),
      shuntLeft: this.touchActionsHeld.has('shuntLeft'),
      shuntRight: this.touchActionsHeld.has('shuntRight'),
      harpoon: this.touchActionsHeld.has('harpoon'),
    });
  }

  private clearTouchControls(): void {
    if (this.touchPointers.size === 0 && this.touchActionsHeld.size === 0) return;
    this.touchPointers.clear();
    this.touchActionsHeld.clear();
    this.touchOverlay.querySelectorAll('.is-pressed').forEach((n) => n.classList.remove('is-pressed'));
    this.callbacks.onTouchInput({
      throttle: 0,
      brake: 0,
      steer: 0,
      handbrake: false,
      nitro: false,
      shuntLeft: false,
      shuntRight: false,
      harpoon: false,
    });
  }

  private handleGlobalKey(e: KeyboardEvent): void {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    ) {
      return;
    }
    if (this.state === 'TITLE' && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onEnterWasteland();
      return;
    }
    if (this.state === 'WARLORD_INTRO' && (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape')) {
      e.preventDefault();
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onSkipWarlordIntro?.();
      return;
    }
    if (e.code === 'Escape') {
      if (
        this.state === 'GARAGE' ||
        this.state === 'WORLD_MAP' ||
        this.state === 'QUICK_RACE_SETUP' ||
        this.state === 'TIME_TRIAL_SETUP' ||
        this.state === 'CREDITS'
      ) {
        this.callbacks.onUiSound?.('click');
        this.callbacks.onNavigate('MAIN_MENU');
      } else if (this.state === 'EVENT_BRIEFING') {
        this.callbacks.onUiSound?.('click');
        this.callbacks.onNavigate('WORLD_MAP');
      } else if (this.state === 'SETTINGS') {
        this.callbacks.onUiSound?.('click');
        this.callbacks.onNavigate(this.previousSettingsReturn);
      } else if (this.state === 'PAUSED' && this.lastScreenBeforePause === 'RACING') {
        this.callbacks.onPauseAction('resume');
      }
    }
  }

  private handleResize(): void {
    const compact = window.innerWidth <= 900;
    this.minimap.resize(compact ? 140 : 172, compact ? 112 : 136);
  }
}
