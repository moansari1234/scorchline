/**
 * SCORCHLINE — Pure TypeScript DOM/SVG UI Controller (zero Three.js dependency).
 *
 * Drives all game screens, live Garage turntable dock, interactive World Map SVG
 * (USA 70% / Europe 20% / India 10%), Campaign Event Briefing, Quick Race / Time Trial
 * Setup, high-FPS in-place Racing HUD + Minimap, Pause, Results breakdown, Settings,
 * live CC-BY/CC0 Credits table, Radio Now-Playing toast, and multi-touch overlay.
 */

import {
  ALL_VEHICLE_IDS,
  COLORBLIND_PALETTES,
  DEFAULT_PAINT_CHOICES,
  DIFFICULTY_PARAMS,
  GRAPHICS_PRESETS,
  KMH_TO_MPH,
  MS_TO_KMH,
  UPGRADE_CATEGORIES,
  UPGRADE_LABELS,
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
  RegionId,
  RouteVariant,
  SaveData,
  SpeedUnit,
  SteeringAssistLevel,
  TouchControlsMode,
  TouchControlState,
  UpgradeCategory,
  VehicleId,
  VehiclePhysicsSpec,
} from '../core/types';
import {
  ACHIEVEMENTS,
  CAMPAIGN_EVENTS,
  ROUTE_TARGET_LAP_TIMES,
  VEHICLE_PINK_SLIP_EVENT,
  computeUpgradeMultipliers,
  getCampaignEventById,
  getEffectiveVehiclePrice,
  getRankTitle,
  getRouteMedalThresholds,
  getUpgradeCost,
  getXpRequiredForRank,
} from '../game/ProgressionData';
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
}

export interface NowPlayingInfo {
  title: string;
  artist: string;
  category?: string;
}

/** Compatible directly with `HudSnapshot`, with optional extended live fields. */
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
  blurb: string;
}

// ---------------------------------------------------------------------------
// Static Reference Data (aligned with GAME_DESIGN.md §5 & ROUTE_ATLAS.md)
// ---------------------------------------------------------------------------

const LIVERY_SWATCHES: readonly { id: string; name: string; hex: string }[] = [
  { id: 'rust_black', name: 'Rust Black', hex: '#1d1a18' },
  { id: 'sunbleach_ochre', name: 'Sunbleach Ochre', hex: '#b57a3c' },
  { id: 'oxide_crimson', name: 'Oxide Crimson', hex: '#7d291f' },
  { id: 'salt_bone', name: 'Salt Bone', hex: '#c8bfb0' },
  { id: 'autobahn_slate', name: 'Autobahn Slate', hex: '#3a444f' },
  { id: 'monsoon_copper', name: 'Monsoon Copper', hex: '#9e4c2a' },
];

const ROUTE_LENGTH_M: Readonly<Record<string, number>> = {
  usa_mojave_bloodway: 3285,
  usa_bonneville_rust: 4109,
  usa_red_mesa_gorge: 3566,
  usa_route66_boneyard: 3245,
  usa_detroit_foundry: 3992,
  usa_hoover_dam: 3014,
  usa_texas_scrapway: 3974,
  eu_ruhrbahn_zero: 4614,
  eu_alpine_fracture: 4394,
  in_thar_monsoon: 5056,
};

const ROUTE_MAP_COORDS: Readonly<
  Record<
    string,
    { x: number; y: number; lx: number; ly: number; anchor: 'start' | 'middle' | 'end'; short: string }
  >
> = {
  usa_bonneville_rust: { x: 146, y: 128, lx: 136, ly: 108, anchor: 'end', short: 'BONNEVILLE' },
  usa_mojave_bloodway: { x: 124, y: 156, lx: 106, ly: 159, anchor: 'end', short: 'MOJAVE' },
  usa_hoover_dam: { x: 146, y: 174, lx: 128, ly: 196, anchor: 'end', short: 'HOOVER' },
  usa_red_mesa_gorge: { x: 180, y: 146, lx: 184, ly: 128, anchor: 'middle', short: 'RED MESA' },
  usa_route66_boneyard: { x: 206, y: 164, lx: 224, ly: 167, anchor: 'start', short: 'ROUTE 66' },
  usa_texas_scrapway: { x: 198, y: 190, lx: 214, ly: 204, anchor: 'start', short: 'TEXAS' },
  usa_detroit_foundry: { x: 244, y: 126, lx: 262, ly: 118, anchor: 'start', short: 'DETROIT' },
  eu_ruhrbahn_zero: { x: 468, y: 116, lx: 444, ly: 74, anchor: 'end', short: 'RUHRBAHN' },
  eu_alpine_fracture: { x: 486, y: 140, lx: 504, ly: 154, anchor: 'start', short: 'ALPINE' },
  in_thar_monsoon: { x: 638, y: 196, lx: 620, ly: 192, anchor: 'end', short: 'THAR' },
};

const FALLBACK_VEHICLE_META: Record<VehicleId, VehicleUiMeta> = {
  interceptor_v8: {
    id: 'interceptor_v8',
    name: 'Interceptor V8 Coupe',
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
    blurb: 'Snappy desert coupe with blown V8 punch and balanced drift feel.',
  },
  dune_ripper: {
    id: 'dune_ripper',
    name: 'Dune Ripper Buggy',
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
    blurb: 'Featherweight jump master built for loose dirt and tight switchbacks.',
  },
  twin_axle_muscle: {
    id: 'twin_axle_muscle',
    name: 'Twin-Axle Muscle Rat',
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
    blurb: 'Brute torque & rebar plow built to shred mid-weight rivals.',
  },
  euro_rally_scrapper: {
    id: 'euro_rally_scrapper',
    name: 'Euro Rally Scrapper',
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
    blurb: 'Surgical hairpin precision and rapid off-road recovery.',
  },
  war_hauler: {
    id: 'war_hauler',
    name: 'War Hauler Armored Truck',
    vehicleClass: 'Heavy Hauler',
    drive: 'AWD',
    massKg: 2650,
    powerKw: 440,
    topSpeedMs: 61.7,
    maxHp: 250,
    spikeMult: 1.48,
    offroadBonus: 0.1,
    tireMuPeak: 0.94,
    restSuspensionM: 0.42,
    blurb: 'Freight-train bruiser that flattens hazards and punts light rigs.',
  },
  autobahn_interceptor: {
    id: 'autobahn_interceptor',
    name: 'Autobahn Interceptor',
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
    blurb: 'Highest top speed on tarmac — planted downforce for Ruhrbahn runs.',
  },
  kala_bhairav: {
    id: 'kala_bhairav',
    name: 'Kala-Bhairav Monsoon Beast',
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
    blurb: 'All-weather monsoon brawler with brass-filigree tusk ram.',
  },
  wasteland_behemoth: {
    id: 'wasteland_behemoth',
    name: 'Wasteland Behemoth Rig',
    vehicleClass: 'Heavy Hauler',
    drive: 'AWD',
    massKg: 3200,
    powerKw: 520,
    topSpeedMs: 61.1,
    maxHp: 290,
    spikeMult: 1.58,
    offroadBonus: 0.12,
    tireMuPeak: 0.92,
    restSuspensionM: 0.42,
    blurb: 'Apex road juggernaut with bulldozer blade and fortress armor.',
  },
};

const LOADING_TAGLINES: readonly string[] = [
  'Check your blower belt. Trust nobody past mile 12.',
  'Drafting charges Nitro. Shunting clears the lane.',
  'USA 70% · Europe 20% · India 10% — one unbroken scorchline.',
  'Hold throttle in the amber zone on 1→GO for a Launch Boost.',
  'Defeat Warlord #1 (E06) & Warlord #4 (E26) to win free pink-slip rigs.',
];

// ---------------------------------------------------------------------------
// Utility Formatters
// ---------------------------------------------------------------------------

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

function formatWeatherLabel(w: string): string {
  return w.replace(/_/g, ' ').toUpperCase();
}

function regionChipClass(region: RegionId): string {
  if (region === 'Europe') return 'sl-chip-eu';
  if (region === 'India') return 'sl-chip-in';
  return 'sl-chip-usa';
}

function medalStars(medal: string): string {
  if (medal === 'gold') return '★★★';
  if (medal === 'silver') return '★★☆';
  if (medal === 'bronze') return '★☆☆';
  return '☆☆☆';
}

interface StatBars {
  speed: number;
  accel: number;
  handling: number;
  armor: number;
  ram: number;
  offroad: number;
}

function computeStatBars(
  meta: VehicleUiMeta,
  upgrades: Record<UpgradeCategory, number>,
): StatBars {
  const m = computeUpgradeMultipliers(upgrades);
  const topKmh = meta.topSpeedMs * m.topSpeedMult * MS_TO_KMH;
  const powerPerTon = (meta.powerKw * m.powerMult * (1 + 0.08 * (m.turboBoostMult - 1))) / (meta.massKg / 1000);
  const effHp = meta.maxHp * m.hpMult;
  const effRam = (meta.massKg * meta.spikeMult * m.spikeDamageMult) / 1000;
  const effMu = meta.tireMuPeak * m.tireMuMult;
  const effOffroad = meta.restSuspensionM * 100 + (meta.offroadBonus + m.offroadRetentionBonus) * 140;

  return {
    speed: clamp(((topKmh - 190) / 160) * 100, 20, 100),
    accel: clamp(((powerPerTon - 140) / 195) * 100, 22, 100),
    handling: clamp(((effMu * m.arbMult - 0.85) / 0.65) * 100, 25, 100),
    armor: clamp(((effHp - 80) / 340) * 100, 20, 100),
    ram: clamp(((effRam - 0.9) / 5.4) * 100, 20, 100),
    offroad: clamp(((effOffroad - 25) / 75) * 100, 20, 100),
  };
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

  // Local UI navigation filters
  private mapRegionFilter: 'ALL' | RegionId = 'ALL';
  private mapTierFilter: 0 | 1 | 2 | 3 | 4 | 5 = 0;
  private selectedEventId = 'E01';
  private briefingEventId: string | null = null;
  private garageHoverUpgrade: UpgradeCategory | null = null;
  private creditsFilter: 'all' | CreditsEntry['kind'] = 'all';
  private creditsSearch = '';
  private creditsEntries: CreditsEntry[] = [...STATIC_CREDITS];
  private creditsAudioLoaded = false;
  private creditsAudioCount = 0;
  private resetConfirmArmed = false;
  private saveIoMessage = '';
  private lastResults: RaceResultBreakdown | null = null;
  private nowPlaying: NowPlayingInfo | null = null;
  private lastCountdownShown: number | null = null;
  private lastScreenBeforePause: GameStateId = 'RACING';

  // Setup drafts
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

  // Multi-touch state
  private readonly isCoarsePointer =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
  private readonly touchPointers = new Map<number, string>();
  private readonly touchActionsHeld = new Set<string>();
  private touchOverlay!: HTMLDivElement;

  // Screen DOM containers
  private readonly screens = new Map<string, HTMLDivElement>();
  private topBar!: HTMLDivElement;
  private profileCallsign!: HTMLSpanElement;
  private profileRank!: HTMLSpanElement;
  private profileRankShort!: HTMLSpanElement;
  private profileScrap!: HTMLSpanElement;
  private topMuteBtn!: HTMLButtonElement;
  private radioToast!: HTMLDivElement;
  private radioTitleEl!: HTMLElement;
  private radioArtistEl!: HTMLElement;

  // Loading elements
  private loadingFill!: HTMLDivElement;
  private loadingLabel!: HTMLDivElement;
  private loadingPct!: HTMLDivElement;
  private loadingTagline!: HTMLDivElement;

  // FX layer elements
  private fxSpeedlines!: HTMLDivElement;
  private fxLowHp!: HTMLDivElement;
  private fxDustBlind!: HTMLDivElement;
  private fxDamageArc!: HTMLDivElement;

  // Countdown elements
  private countdownEl!: HTMLDivElement;
  private countdownNum!: HTMLDivElement;
  private countdownHint!: HTMLDivElement;

  // In-place HUD refs (zero innerHTML thrash at 60 FPS)
  private hudRoot!: HTMLDivElement;
  private hudPos!: HTMLSpanElement;
  private hudTotal!: HTMLSpanElement;
  private hudLap!: HTMLSpanElement;
  private hudRaceTime!: HTMLSpanElement;
  private hudBestLap!: HTMLSpanElement;
  private hudScore!: HTMLSpanElement;
  private hudCombo!: HTMLSpanElement;
  private hudScrapPicked!: HTMLSpanElement;
  private hudBossWrap!: HTMLDivElement;
  private hudBossName!: HTMLSpanElement;
  private hudBossFill!: HTMLDivElement;
  private hudElimPill!: HTMLDivElement;
  private hudWrongWay!: HTMLDivElement;
  private hudDriftBadge!: HTMLDivElement;
  private hudToasts!: HTMLDivElement;
  private hudHpLabel!: HTMLSpanElement;
  private hudHpFill!: HTMLDivElement;
  private hudDraftWrap!: HTMLDivElement;
  private hudDraftFill!: HTMLDivElement;
  private hudShuntL!: HTMLDivElement;
  private hudShuntR!: HTMLDivElement;
  private hudSpeedVal!: HTMLSpanElement;
  private hudSpeedUnit!: HTMLSpanElement;
  private hudGear!: HTMLDivElement;
  private hudRpmRects: SVGRectElement[] = [];
  private hudNitroVal!: HTMLSpanElement;
  private hudNitroFill!: HTMLDivElement;
  private hudHeatFill!: HTMLDivElement;
  private hudCamBtn!: HTMLButtonElement;
  private hudEventTag!: HTMLDivElement;
  private lastToastSig = '';

  // Cleanup registry
  private readonly cleanupFns: Array<() => void> = [];
  private readonly keydownHandler: (e: KeyboardEvent) => void;
  private readonly resizeHandler: () => void;

  constructor(mountEl: HTMLElement, callbacks: UICallbacks) {
    this.mount = mountEl;
    this.callbacks = callbacks;
    this.minimap = new Minimap(188, 148);

    this.root = document.createElement('div');
    this.root.className = 'sl-root';
    this.mount.innerHTML = '';
    this.mount.appendChild(this.root);

    this.buildFxLayer();
    this.buildTopBar();
    this.buildLoadingScreen();
    this.buildTitleScreen();
    this.buildMainMenuScreen();
    this.buildDynamicScreens();
    this.buildCountdownOverlay();
    this.buildTouchOverlay();
    this.buildHud();
    this.buildRadioToast();

    this.keydownHandler = (e: KeyboardEvent) => this.handleGlobalKey(e);
    this.resizeHandler = () => this.handleResize();
    window.addEventListener('keydown', this.keydownHandler);
    window.addEventListener('resize', this.resizeHandler);
    this.cleanupFns.push(() => {
      window.removeEventListener('keydown', this.keydownHandler);
      window.removeEventListener('resize', this.resizeHandler);
    });

    this.setState('BOOT');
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

    // Re-render current interactive screen if visible
    if (this.state === 'GARAGE') this.renderGarage();
    else if (this.state === 'WORLD_MAP') this.renderWorldMap();
    else if (this.state === 'EVENT_BRIEFING') this.renderEventBriefing();
    else if (this.state === 'SETTINGS') this.renderSettings();
    else if (this.state === 'MAIN_MENU') this.renderMainMenu();
  }

  setPreviewVehicle(vehicleId: VehicleId): void {
    this.previewVehicleId = vehicleId;
    this.garageHoverUpgrade = null;
    if (this.state === 'GARAGE') this.renderGarage();
  }

  setVehicleSpecs(specs: readonly VehiclePhysicsSpec[]): void {
    for (const s of specs) {
      const existing = this.vehicleMeta[s.id];
      this.vehicleMeta[s.id] = {
        id: s.id,
        name: s.name,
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
        blurb: existing?.blurb ?? '',
      };
    }
    if (this.state === 'GARAGE') this.renderGarage();
  }

  setMinimapTrack(track: MinimapTrackData | null): void {
    this.minimap.setTrack(track);
  }

  setLoadingProgress(progress01: number, label = 'PREPARING WASTELAND...'): void {
    const pct = Math.round(clamp(progress01, 0, 1) * 100);
    this.loadingFill.style.width = `${pct}%`;
    this.loadingPct.textContent = `${pct}%`;
    this.loadingLabel.textContent = label;
  }

  setNowPlaying(track: AudioManifestTrack | NowPlayingInfo | null): void {
    if (!track) {
      this.nowPlaying = null;
      this.radioToast.classList.remove('is-shown');
      return;
    }
    this.nowPlaying = {
      title: track.title,
      artist: track.artist,
      category: track.category,
    };
    this.radioTitleEl.textContent = track.title;
    this.radioArtistEl.textContent = track.artist;
    this.updateRadioToastPosition();
  }

  private updateRadioToastPosition(): void {
    const inRace = this.state === 'RACING' || this.state === 'COUNTDOWN';
    const inMenu =
      this.state === 'MAIN_MENU' ||
      this.state === 'GARAGE' ||
      this.state === 'WORLD_MAP' ||
      this.state === 'EVENT_BRIEFING' ||
      this.state === 'QUICK_RACE_SETUP' ||
      this.state === 'TIME_TRIAL_SETUP' ||
      this.state === 'CREDITS' ||
      this.state === 'SETTINGS';
    const show = Boolean(this.nowPlaying) && (inRace || inMenu);
    this.radioToast.classList.toggle('is-top', inMenu);
    this.radioToast.classList.toggle('is-shown', show);
  }

  setBriefingEvent(eventId: string): void {
    this.briefingEventId = eventId;
    this.selectedEventId = eventId;
    if (this.state === 'EVENT_BRIEFING') this.renderEventBriefing();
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
    this.state = next;
    this.clearTouchControls();

    // Hide all modal/menu screens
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
      this.fxDamageArc.style.opacity = '0';
    }

    this.updateRadioToastPosition();

    this.refreshProfileStrip();
    this.updateTouchVisibility();

    // Lazily populate dynamic screens on entry
    switch (next) {
      case 'LOADING':
      case 'RACE_LOADING': {
        const tag = LOADING_TAGLINES[Math.floor(Math.random() * LOADING_TAGLINES.length)];
        this.loadingTagline.textContent = tag;
        break;
      }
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
        this.renderQuickRaceSetup();
        break;
      case 'TIME_TRIAL_SETUP':
        this.renderTimeTrialSetup();
        break;
      case 'GARAGE':
        this.garageHoverUpgrade = null;
        this.previewVehicleId = this.save?.garage.selectedVehicleId ?? null;
        this.renderGarage();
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

    if (snapshot.nowPlaying !== undefined) {
      this.setNowPlaying(snapshot.nowPlaying);
    }

    // Position / Lap / Time
    this.hudPos.textContent = String(Math.max(1, snapshot.position));
    this.hudTotal.textContent = `/${Math.max(1, snapshot.totalRacers)}`;
    this.hudLap.textContent = `${clamp(snapshot.lap, 1, Math.max(1, snapshot.totalLaps))}/${snapshot.totalLaps}`;
    this.hudRaceTime.textContent = formatTime(snapshot.raceTimeSec);
    this.hudBestLap.textContent = `BEST ${formatTime(snapshot.bestLapSec)}`;
    this.hudEventTag.textContent = `${snapshot.routeName} · ${snapshot.region.toUpperCase()}`;

    // Score & Combo & Scrap
    this.hudScore.textContent = Math.round(snapshot.styleScore).toLocaleString();
    this.hudCombo.textContent = `×${snapshot.comboMult.toFixed(2)}`;
    this.hudCombo.style.display = snapshot.comboMult > 1.01 ? 'inline-block' : 'none';
    if (typeof snapshot.scrapPicked === 'number') {
      this.hudScrapPicked.textContent = `${Math.round(snapshot.scrapPicked)}`;
    }

    // Speed & Gear
    const kmh = Math.max(0, snapshot.speedMs * MS_TO_KMH);
    const displaySpeed = unit === 'mph' ? kmh * KMH_TO_MPH : kmh;
    this.hudSpeedVal.textContent = String(Math.round(displaySpeed));
    this.hudSpeedUnit.textContent = unit === 'mph' ? 'MPH' : 'KM/H';
    this.hudGear.textContent = snapshot.gear < 0 ? 'R' : snapshot.gear === 0 ? 'N' : `G${snapshot.gear}`;

    // Segmented RPM tachometer (16 bars)
    const rpmFrac = clamp(snapshot.rpm / Math.max(1000, snapshot.redlineRpm), 0, 1.05);
    const litCount = Math.round(rpmFrac * this.hudRpmRects.length);
    for (let i = 0; i < this.hudRpmRects.length; i++) {
      const rect = this.hudRpmRects[i];
      const lit = i < litCount;
      if (!lit) {
        rect.setAttribute('fill', 'rgba(239,229,209,0.12)');
      } else if (i >= 13) {
        rect.setAttribute('fill', '#ef4444');
      } else if (i >= 10) {
        rect.setAttribute('fill', '#f59e0b');
      } else {
        rect.setAttribute('fill', '#efe5d1');
      }
    }

    // Nitro & Heat
    const nitroPct = Math.round(clamp(snapshot.nitroFrac, 0, 1) * 100);
    this.hudNitroFill.style.width = `${nitroPct}%`;
    this.hudNitroVal.textContent = snapshot.nitroOverheated
      ? 'OVERHEAT'
      : snapshot.nitroActive
        ? 'BURN!'
        : `${nitroPct}%`;
    this.hudHeatFill.style.width = `${Math.round(clamp(snapshot.nitroHeat, 0, 1) * 100)}%`;
    this.hudHeatFill.classList.toggle('is-overheat', snapshot.nitroOverheated);

    // HP Armor
    const hpPct = Math.round(clamp(snapshot.hpFrac, 0, 1) * 100);
    this.hudHpFill.style.width = `${hpPct}%`;
    this.hudHpFill.classList.toggle('is-shield', Boolean(snapshot.shieldActive));
    this.hudHpFill.classList.toggle('is-warn', !snapshot.shieldActive && hpPct > 30 && hpPct <= 60);
    this.hudHpFill.classList.toggle('is-low', !snapshot.shieldActive && hpPct <= 30);
    this.hudHpLabel.textContent = snapshot.shieldActive ? 'SHIELDED' : `HULL ${hpPct}%`;

    // Draft bar
    const draft = clamp(snapshot.draftFrac ?? 0, 0, 1);
    this.hudDraftWrap.style.display = draft > 0.04 ? 'block' : 'none';
    this.hudDraftFill.style.width = `${Math.round(draft * 100)}%`;

    // Shunt cooldown pips
    const shuntCooling = snapshot.shuntCooldownFrac > 0.02;
    this.hudShuntL.classList.toggle('is-cooling', shuntCooling);
    this.hudShuntR.classList.toggle('is-cooling', shuntCooling);

    // Boss HP Bar
    const bossMarker = snapshot.markers.find((m) => m.isBoss && !m.eliminated);
    const bossFrac =
      snapshot.bossHpFrac !== undefined ? snapshot.bossHpFrac : bossMarker ? bossMarker.hpFrac : null;
    if (bossFrac != null && bossFrac >= 0) {
      this.hudBossWrap.style.display = 'block';
      this.hudBossName.textContent = snapshot.bossName || bossMarker?.name || 'WARLORD BOSS';
      this.hudBossFill.style.width = `${Math.round(clamp(bossFrac, 0, 1) * 100)}%`;
    } else {
      this.hudBossWrap.style.display = 'none';
    }

    // Elimination timer
    if (snapshot.eliminationTimerSec != null && snapshot.eliminationTimerSec >= 0) {
      this.hudElimPill.style.display = 'block';
      this.hudElimPill.textContent = `ELIM IN ${snapshot.eliminationTimerSec.toFixed(1)}S · OUT ${snapshot.eliminatedCount}`;
    } else {
      this.hudElimPill.style.display = 'none';
    }

    // Wrong way
    this.hudWrongWay.style.display = snapshot.wrongWay ? 'block' : 'none';

    // Drift tier badge
    if (snapshot.driftActive && snapshot.driftTier > 0) {
      this.hudDriftBadge.style.display = 'block';
      this.hudDriftBadge.className = `hud-drift-badge tier-${snapshot.driftTier}`;
      this.hudDriftBadge.textContent = `DRIFT TIER ${snapshot.driftTier}`;
    } else {
      this.hudDriftBadge.style.display = 'none';
    }

    // Camera mode button
    this.hudCamBtn.textContent = snapshot.cameraMode.toUpperCase();

    // Countdown pop
    if (snapshot.countdownValue >= 0) {
      this.countdownEl.classList.add('is-active');
      if (this.lastCountdownShown !== snapshot.countdownValue) {
        this.lastCountdownShown = snapshot.countdownValue;
        this.countdownNum.textContent = snapshot.countdownValue === 0 ? 'BURN!' : String(snapshot.countdownValue);
        this.countdownNum.classList.toggle('is-go', snapshot.countdownValue === 0);
        // Restart pop animation cleanly
        this.countdownNum.style.animation = 'none';
        void this.countdownNum.offsetWidth;
        this.countdownNum.style.animation = '';
      }
      this.countdownHint.style.display = snapshot.countdownValue > 0 ? 'block' : 'none';
    } else {
      this.lastCountdownShown = null;
      if (this.state !== 'COUNTDOWN') this.countdownEl.classList.remove('is-active');
    }

    // Action / Killfeed toasts (only update DOM when signature changes)
    const toastSig = snapshot.toasts.map((t) => `${t.id}:${t.text}`).join('|');
    if (toastSig !== this.lastToastSig) {
      this.lastToastSig = toastSig;
      this.hudToasts.innerHTML = snapshot.toasts
        .slice(0, 4)
        .map(
          (t) =>
            `<div class="hud-toast tone-${escapeHtml(t.tone)}">${escapeHtml(t.text)}</div>`,
        )
        .join('');
    }

    // Screen-edge FX
    const speedIntensity =
      snapshot.speedLinesIntensity ??
      clamp((kmh - 205) / 90 + (snapshot.nitroActive ? 0.52 : 0), 0, 1);
    this.fxSpeedlines.style.opacity = `${(speedIntensity * 0.78).toFixed(3)}`;

    const lowHpCritical = snapshot.hpFrac < 0.3 && this.state === 'RACING';
    this.fxLowHp.classList.toggle('is-critical', lowHpCritical);
    this.fxLowHp.style.opacity = lowHpCritical ? '' : `${clamp((0.5 - snapshot.hpFrac) * 0.8, 0, 0.32)}`;

    this.fxDustBlind.style.opacity = `${clamp(snapshot.dustBlindFrac, 0, 0.82).toFixed(3)}`;

    const dmg = clamp(snapshot.damageFlash, 0, 1);
    this.fxDamageArc.style.opacity = `${dmg.toFixed(3)}`;
    if (dmg > 0.02) {
      const deg = (snapshot.damageAngleRad * 180) / Math.PI;
      this.fxDamageArc.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`;
      this.fxDamageArc.style.filter = `drop-shadow(0 0 10px ${palette.damage})`;
    }

    // Minimap blit
    this.minimap.render({
      markers: snapshot.markers,
      colorblindMode: cbMode,
    });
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

    this.fxSpeedlines = document.createElement('div');
    this.fxSpeedlines.className = 'fx-speedlines';

    this.fxLowHp = document.createElement('div');
    this.fxLowHp.className = 'fx-low-hp';

    this.fxDustBlind = document.createElement('div');
    this.fxDustBlind.className = 'fx-dust-blind';

    this.fxDamageArc = document.createElement('div');
    this.fxDamageArc.className = 'fx-damage-arc';

    fx.append(this.fxDustBlind, this.fxSpeedlines, this.fxLowHp, this.fxDamageArc);
    this.root.appendChild(fx);
  }

  private buildTopBar(): void {
    this.topBar = document.createElement('div');
    this.topBar.className = 'sl-topbar';
    this.topBar.style.display = 'none';

    const left = document.createElement('div');
    left.className = 'sl-profile-strip';
    this.profileCallsign = document.createElement('span');
    this.profileCallsign.className = 'sl-profile-name';
    this.profileCallsign.textContent = 'DRIFTER-01';
    this.profileRank = document.createElement('span');
    this.profileRank.className = 'sl-profile-rank sl-profile-rank-full';
    this.profileRank.textContent = 'RANK 1 · SCRAP NOVICE';
    this.profileRankShort = document.createElement('span');
    this.profileRankShort.className = 'sl-profile-rank-short';
    this.profileRankShort.textContent = 'R1';
    this.profileScrap = document.createElement('span');
    this.profileScrap.className = 'sl-scrap-pill tabular';
    this.profileScrap.textContent = '0 SCRAP';
    left.append(this.profileCallsign, this.profileRank, this.profileRankShort, this.profileScrap);

    const right = document.createElement('div');
    right.style.display = 'flex';
    right.style.gap = '6px';
    right.style.pointerEvents = 'auto';

    this.topMuteBtn = document.createElement('button');
    this.topMuteBtn.type = 'button';
    this.topMuteBtn.className = 'sl-btn sl-btn-sm sl-btn-ghost';
    this.topMuteBtn.textContent = 'AUDIO ON';
    this.topMuteBtn.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onToggleMute();
    });
    right.appendChild(this.topMuteBtn);

    this.topBar.append(left, right);
    this.root.appendChild(this.topBar);
  }

  private buildLoadingScreen(): void {
    const el = this.createScreen('LOADING', 'sl-screen sl-loading');
    el.innerHTML = `
      <div class="sl-panel sl-load-card">
        <div class="sl-logo-kicker">SCORCHLINE ENGINE</div>
        <div class="sl-screen-title" style="margin-top:6px;" data-role="label">PREPARING WASTELAND...</div>
        <div class="sl-load-bar"><div class="sl-load-bar-fill" data-role="fill"></div></div>
        <div class="tabular" style="color:var(--accent-amber);font-size:0.85rem;" data-role="pct">0%</div>
        <div class="sl-load-tagline" data-role="tagline">${escapeHtml(LOADING_TAGLINES[0])}</div>
      </div>
    `;
    this.loadingLabel = el.querySelector('[data-role="label"]') as HTMLDivElement;
    this.loadingFill = el.querySelector('[data-role="fill"]') as HTMLDivElement;
    this.loadingPct = el.querySelector('[data-role="pct"]') as HTMLDivElement;
    this.loadingTagline = el.querySelector('[data-role="tagline"]') as HTMLDivElement;
  }

  private buildTitleScreen(): void {
    const el = this.createScreen('TITLE', 'sl-screen sl-title');
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;width:100%;align-items:center;">
        <span class="sl-chip sl-chip-usa">V1.0 · USA 70% · EU 20% · IN 10%</span>
        <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-action="mute">AUDIO</button>
      </div>
      <div class="sl-title-hero">
        <div class="sl-logo-emblem">
          <span class="sl-logo-kicker">POST-APOCALYPTIC COMBAT RACING</span>
          <h1 class="sl-logo-word">SCORCH<span class="accent">LINE</span></h1>
          <p class="sl-logo-tagline">Burn the line. Break the convoy.</p>
        </div>
        <button type="button" class="sl-btn sl-btn-primary sl-btn-lg" data-action="enter">
          ENTER THE WASTELAND
        </button>
      </div>
      <div class="sl-title-footer">
        <span>CLICK OR PRESS ENTER / SPACE TO IGNITE ENGINE &amp; UNLOCK AUDIO</span>
        <span>·</span>
        <span>WASD / ARROWS / GAMEPAD / TOUCH</span>
      </div>
    `;
    el.querySelector('[data-action="enter"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onEnterWasteland();
    });
    el.querySelector('[data-action="mute"]')?.addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });
  }

  private buildMainMenuScreen(): void {
    this.createScreen('MAIN_MENU', 'sl-screen sl-menu');
  }

  private buildDynamicScreens(): void {
    this.createScreen('WORLD_MAP', 'sl-screen sl-worldmap');
    this.createScreen('EVENT_BRIEFING', 'sl-screen sl-center-modal');
    this.createScreen('QUICK_RACE_SETUP', 'sl-screen sl-center-modal');
    this.createScreen('TIME_TRIAL_SETUP', 'sl-screen sl-center-modal');
    this.createScreen('GARAGE', 'sl-screen sl-garage');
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
    this.countdownHint.textContent = 'HOLD 65–90% THROTTLE AT GO FOR LAUNCH BOOST';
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
        <button type="button" class="touch-btn" data-touch="shuntLeft" aria-label="Shunt Left">Q</button>
      </div>
      <div class="touch-cluster-r">
        <button type="button" class="touch-btn" data-touch="shuntRight" aria-label="Shunt Right">E</button>
        <button type="button" class="touch-btn" data-touch="drift" aria-label="Drift">DRIFT</button>
        <button type="button" class="touch-btn nitro" data-touch="nitro" aria-label="Nitro">NITRO</button>
        <button type="button" class="touch-btn brake" data-touch="brake" aria-label="Brake">BRK</button>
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

    // Top-Left
    const tl = document.createElement('div');
    tl.className = 'hud-tl';
    tl.innerHTML = `
      <div class="hud-pos-card">
        <div>
          <span class="hud-pos-big tabular" data-h="pos">1</span><span class="hud-pos-denom tabular" data-h="total">/8</span>
        </div>
        <div class="hud-lap-block">
          <span class="hud-label">LAP</span>
          <span class="hud-lap-val tabular" data-h="lap">1/3</span>
        </div>
      </div>
      <div class="hud-timer-row">
        <span class="tabular" data-h="time">0:00.00</span>
        <span class="tabular" style="color:var(--accent-amber);" data-h="best">BEST --:--.--</span>
      </div>
      <div class="hud-label" style="padding-left:2px;color:rgba(239,229,209,0.62);" data-h="eventTag"></div>
    `;
    this.hudPos = tl.querySelector('[data-h="pos"]') as HTMLSpanElement;
    this.hudTotal = tl.querySelector('[data-h="total"]') as HTMLSpanElement;
    this.hudLap = tl.querySelector('[data-h="lap"]') as HTMLSpanElement;
    this.hudRaceTime = tl.querySelector('[data-h="time"]') as HTMLSpanElement;
    this.hudBestLap = tl.querySelector('[data-h="best"]') as HTMLSpanElement;
    this.hudEventTag = tl.querySelector('[data-h="eventTag"]') as HTMLDivElement;

    // Top-Right
    const tr = document.createElement('div');
    tr.className = 'hud-tr';
    const trControls = document.createElement('div');
    trControls.className = 'hud-tr-controls';
    this.hudCamBtn = document.createElement('button');
    this.hudCamBtn.type = 'button';
    this.hudCamBtn.className = 'sl-btn sl-btn-sm sl-btn-ghost';
    this.hudCamBtn.textContent = 'CHASE';
    this.hudCamBtn.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onPauseAction('camera');
    });
    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'sl-btn sl-btn-sm';
    pauseBtn.textContent = 'II';
    pauseBtn.setAttribute('aria-label', 'Pause');
    pauseBtn.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('PAUSED');
    });
    trControls.append(this.hudCamBtn, pauseBtn);

    const mapBox = document.createElement('div');
    mapBox.className = 'hud-minimap-box';
    mapBox.appendChild(this.minimap.canvas);

    const scoreStrip = document.createElement('div');
    scoreStrip.className = 'hud-score-strip';
    scoreStrip.innerHTML = `
      <span style="color:var(--accent-gold);">★ <strong class="tabular" data-h="scrap">0</strong></span>
      <span class="tabular" data-h="score">0</span>
      <span class="hud-combo-badge tabular" data-h="combo" style="display:none;">×1.00</span>
    `;
    this.hudScrapPicked = scoreStrip.querySelector('[data-h="scrap"]') as HTMLSpanElement;
    this.hudScore = scoreStrip.querySelector('[data-h="score"]') as HTMLSpanElement;
    this.hudCombo = scoreStrip.querySelector('[data-h="combo"]') as HTMLSpanElement;

    tr.append(trControls, mapBox, scoreStrip);

    // Center-Top
    const ct = document.createElement('div');
    ct.className = 'hud-ct';
    ct.innerHTML = `
      <div class="hud-boss-bar" data-h="bossWrap" style="display:none;">
        <div class="hud-boss-head"><span data-h="bossName">WARLORD</span><span>BOSS</span></div>
        <div class="hud-boss-track"><div class="hud-boss-fill" data-h="bossFill" style="width:100%;"></div></div>
      </div>
      <div class="hud-elim-pill tabular" data-h="elim" style="display:none;">ELIM IN 30.0S</div>
      <div class="hud-wrongway" data-h="wrong" style="display:none;">◄ WRONG WAY ►</div>
      <div class="hud-drift-badge tier-1" data-h="drift" style="display:none;">DRIFT TIER 1</div>
    `;
    this.hudBossWrap = ct.querySelector('[data-h="bossWrap"]') as HTMLDivElement;
    this.hudBossName = ct.querySelector('[data-h="bossName"]') as HTMLSpanElement;
    this.hudBossFill = ct.querySelector('[data-h="bossFill"]') as HTMLDivElement;
    this.hudElimPill = ct.querySelector('[data-h="elim"]') as HTMLDivElement;
    this.hudWrongWay = ct.querySelector('[data-h="wrong"]') as HTMLDivElement;
    this.hudDriftBadge = ct.querySelector('[data-h="drift"]') as HTMLDivElement;

    // Toasts
    this.hudToasts = document.createElement('div');
    this.hudToasts.className = 'hud-toasts';

    // Bottom-Left
    const bl = document.createElement('div');
    bl.className = 'hud-bl';
    bl.innerHTML = `
      <div class="hud-bar-card" data-h="draftWrap" style="display:none;">
        <div class="hud-bar-head"><span>SLIPSTREAM</span><span>+NITRO</span></div>
        <div class="hud-bar-track"><div class="hud-draft-fill" data-h="draftFill" style="width:0%;"></div></div>
      </div>
      <div class="hud-bar-card">
        <div class="hud-bar-head"><span data-h="hpLabel">HULL 100%</span><span>ARMOR</span></div>
        <div class="hud-bar-track"><div class="hud-hp-fill" data-h="hpFill" style="width:100%;"></div></div>
      </div>
      <div class="hud-shunt-row">
        <div class="hud-shunt-pip" data-h="shuntL"><span>Q</span><span>◄ SHUNT</span></div>
        <div class="hud-shunt-pip" data-h="shuntR"><span>SHUNT ►</span><span>E</span></div>
      </div>
    `;
    this.hudDraftWrap = bl.querySelector('[data-h="draftWrap"]') as HTMLDivElement;
    this.hudDraftFill = bl.querySelector('[data-h="draftFill"]') as HTMLDivElement;
    this.hudHpLabel = bl.querySelector('[data-h="hpLabel"]') as HTMLSpanElement;
    this.hudHpFill = bl.querySelector('[data-h="hpFill"]') as HTMLDivElement;
    this.hudShuntL = bl.querySelector('[data-h="shuntL"]') as HTMLDivElement;
    this.hudShuntR = bl.querySelector('[data-h="shuntR"]') as HTMLDivElement;

    // Bottom-Right Tachometer / Speed / Nitro
    const br = document.createElement('div');
    br.className = 'hud-br';
    const rpmRectsMarkup = Array.from({ length: 16 }, (_, i) => {
      const x = i * 13.5;
      const h = 10 + (i / 15) * 11;
      return `<rect x="${x}" y="${22 - h}" width="10" height="${h}" fill="rgba(239,229,209,0.12)"></rect>`;
    }).join('');
    br.innerHTML = `
      <div class="hud-tach-wrap">
        <div class="hud-speed-block">
          <span class="hud-speed-val" data-h="speed">0</span>
          <span class="hud-speed-unit" data-h="unit">KM/H</span>
        </div>
        <div class="hud-gear-badge" data-h="gear">G1</div>
      </div>
      <svg class="hud-rpm-svg" viewBox="0 0 214 22" preserveAspectRatio="none" aria-hidden="true">${rpmRectsMarkup}</svg>
      <div class="hud-nitro-wrap">
        <div class="hud-bar-head"><span>NITRO [SHIFT]</span><span class="tabular" data-h="nitroVal">100%</span></div>
        <div class="hud-bar-track"><div class="hud-nitro-fill" data-h="nitroFill" style="width:100%;"></div></div>
        <div class="hud-heat-track"><div class="hud-heat-fill" data-h="heatFill" style="width:0%;"></div></div>
      </div>
    `;
    this.hudSpeedVal = br.querySelector('[data-h="speed"]') as HTMLSpanElement;
    this.hudSpeedUnit = br.querySelector('[data-h="unit"]') as HTMLSpanElement;
    this.hudGear = br.querySelector('[data-h="gear"]') as HTMLDivElement;
    this.hudRpmRects = Array.from(br.querySelectorAll('.hud-rpm-svg rect'));
    this.hudNitroVal = br.querySelector('[data-h="nitroVal"]') as HTMLSpanElement;
    this.hudNitroFill = br.querySelector('[data-h="nitroFill"]') as HTMLDivElement;
    this.hudHeatFill = br.querySelector('[data-h="heatFill"]') as HTMLDivElement;

    this.hudRoot.append(tl, tr, ct, this.hudToasts, bl, br);
    this.root.appendChild(this.hudRoot);
  }

  private buildRadioToast(): void {
    this.radioToast = document.createElement('div');
    this.radioToast.className = 'sl-radio-toast';
    this.radioToast.innerHTML = `
      <span style="color:var(--accent-amber);flex-shrink:0;">♫</span>
      <span class="sl-radio-label"><strong data-r="title">—</strong> · <span data-r="artist">—</span></span>
      <button type="button" class="sl-radio-skip" title="Next track">»</button>
    `;
    this.radioTitleEl = this.radioToast.querySelector('[data-r="title"]') as HTMLElement;
    this.radioArtistEl = this.radioToast.querySelector('[data-r="artist"]') as HTMLElement;
    this.radioToast.querySelector('.sl-radio-skip')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onSkipTrack();
    });
    this.root.appendChild(this.radioToast);
  }

  // -------------------------------------------------------------------------
  // Dynamic Screen Renderers
  // -------------------------------------------------------------------------

  private renderMainMenu(): void {
    const el = this.screens.get('MAIN_MENU');
    if (!el) return;
    const completedCount = this.save
      ? Object.values(this.save.campaign.events).filter((e) => e.completed).length
      : 0;
    const unlockedRigs = this.save?.garage.unlockedVehicleIds.length ?? 1;

    el.innerHTML = `
      <div class="sl-panel sl-menu-dock">
        <div style="margin-bottom:4px;">
          <div class="sl-logo-kicker">ROAD WAR COMMAND</div>
          <div class="sl-screen-title" style="font-size:1.85rem;">SCORCH<span style="color:var(--accent-rust);">LINE</span></div>
        </div>
        <button type="button" class="sl-btn sl-btn-primary sl-menu-btn" data-nav="WORLD_MAP">
          <span>CAMPAIGN</span><span class="sl-btn-meta">${completedCount}/30 EVENTS</span>
        </button>
        <button type="button" class="sl-btn sl-menu-btn" data-nav="QUICK_RACE_SETUP">
          <span>QUICK RACE</span><span class="sl-btn-meta">10 ROUTES</span>
        </button>
        <button type="button" class="sl-btn sl-menu-btn" data-nav="TIME_TRIAL_SETUP">
          <span>TIME TRIAL</span><span class="sl-btn-meta">GHOSTS</span>
        </button>
        <button type="button" class="sl-btn sl-menu-btn" data-nav="GARAGE">
          <span>GARAGE</span><span class="sl-btn-meta">${unlockedRigs}/8 RIGS</span>
        </button>
        <button type="button" class="sl-btn sl-menu-btn" data-nav="WORLD_MAP">
          <span>WORLD MAP</span><span class="sl-btn-meta">70 / 20 / 10</span>
        </button>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px;">
          <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-nav="SETTINGS">SETTINGS</button>
          <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-nav="CREDITS">CREDITS</button>
        </div>
      </div>
    `;
    el.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.nav as GameStateId;
        this.callbacks.onUiSound?.('click');
        this.callbacks.onNavigate(target);
      });
    });
  }

  private renderWorldMap(): void {
    const el = this.screens.get('WORLD_MAP');
    if (!el) return;
    const unlockedTier = this.save?.campaign.unlockedTier ?? 1;
    const eventsProgress = this.save?.campaign.events ?? {};

    const filtered = CAMPAIGN_EVENTS.filter((ev) => {
      if (this.mapRegionFilter !== 'ALL' && ev.region !== this.mapRegionFilter) return false;
      if (this.mapTierFilter !== 0 && ev.tier !== this.mapTierFilter) return false;
      return true;
    });

    const mapPinsSvg = ROUTES.map((r) => {
      const pt = ROUTE_MAP_COORDS[r.id];
      if (!pt) return '';
      const activeRegion = this.mapRegionFilter === 'ALL' || this.mapRegionFilter === r.region;
      const color = r.region === 'India' ? '#f59e0b' : r.region === 'Europe' ? '#38bdf8' : '#d9531e';
      const routeEvents = CAMPAIGN_EVENTS.filter((ev) => ev.routeId === r.id);
      const hasBoss = routeEvents.some((ev) => ev.isWarlord);
      const isUnlocked = r.tier <= unlockedTier;
      return `
        <g class="map-pin" data-route="${escapeHtml(r.id)}" opacity="${activeRegion ? (isUnlocked ? '1' : '0.52') : '0.2'}">
          <line x1="${pt.x}" y1="${pt.y}" x2="${pt.lx}" y2="${pt.ly - 2}" stroke="${color}" stroke-width="0.9" opacity="0.65"></line>
          <circle cx="${pt.x}" cy="${pt.y}" r="${hasBoss ? 7.8 : 5.6}" fill="rgba(13,9,7,0.88)" stroke="${color}" stroke-width="2"></circle>
          <circle cx="${pt.x}" cy="${pt.y}" r="2.4" fill="${color}"></circle>
          <text x="${pt.lx}" y="${pt.ly}" text-anchor="${pt.anchor}" fill="#efe5d1" stroke="#0d0907" stroke-width="2.6" paint-order="stroke" font-size="8.2" font-family="Cascadia Mono, Consolas, monospace" font-weight="700">${escapeHtml(pt.short)}</text>
        </g>
      `;
    }).join('');

    const cardsHtml = filtered
      .map((ev) => {
        const route = ROUTES.find((r) => r.id === ev.routeId);
        const lenM = ROUTE_LENGTH_M[ev.routeId] ?? 3500;
        const prog = eventsProgress[ev.id];
        const locked = ev.tier > unlockedTier;
        const isSel = ev.id === this.selectedEventId;
        const badge = ev.isWarlord
          ? `<span class="sl-chip sl-chip-boss">☠ ${escapeHtml(ev.bossName ?? 'WARLORD')}</span>`
          : ev.isMiniBoss
            ? `<span class="sl-chip" style="border-color:var(--accent-amber);">★ ${escapeHtml(ev.bossName ?? 'MINI-BOSS')}</span>`
            : `<span class="sl-chip">${escapeHtml(ev.format)}</span>`;
        const pinkSlip = ev.pinkSlipVehicleId
          ? `<span class="sl-chip sl-chip-gold">PINK-SLIP</span>`
          : '';
        return `
          <button type="button" class="sl-event-card ${isSel ? 'is-selected' : ''} ${ev.isWarlord ? 'is-warlord' : ''}" data-event="${escapeHtml(ev.id)}" ${locked ? 'disabled' : ''}>
            <div class="sl-event-code">${escapeHtml(ev.id)}<div style="font-size:0.56rem;color:var(--text-muted);">T${ev.tier}</div></div>
            <div style="min-width:0;">
              <div class="sl-event-name">${escapeHtml(route?.name ?? ev.routeId)} — ${escapeHtml(ev.variantLabel)}</div>
              <div class="sl-event-meta">
                <span class="sl-chip ${regionChipClass(ev.region)}">${escapeHtml(ev.region)}</span>
                ${badge}${pinkSlip}
                <span>${(lenM / 1000).toFixed(2)} KM · ${ev.laps}L</span>
                <span>${escapeHtml(formatWeatherLabel(route?.lighting.weather ?? 'clear'))}</span>
              </div>
            </div>
            <div class="sl-event-right">
              <div style="color:var(--accent-gold);">${ev.base1stScrap + ev.goldBonusScrap} SCR</div>
              <div style="color:${prog?.medal === 'gold' ? 'var(--accent-gold)' : 'var(--text-muted)'};letter-spacing:1px;">${locked ? 'LOCKED' : medalStars(prog?.medal ?? 'none')}</div>
              <div style="color:var(--text-dim);font-size:0.62rem;">${prog?.bestTimeSec ? formatTime(prog.bestTimeSec) : 'NEW'}</div>
            </div>
          </button>
        `;
      })
      .join('');

    el.innerHTML = `
      <div class="sl-panel sl-worldmap-shell">
        <div class="sl-screen-header">
          <div>
            <div class="sl-screen-sub">GLOBAL ROAD WAR LADDER · UNLOCKED TIER ${unlockedTier}/5</div>
            <h2 class="sl-screen-title">WORLD MAP &amp; CAMPAIGN</h2>
          </div>
          <button type="button" class="sl-btn sl-btn-sm" data-action="back">BACK</button>
        </div>
        <div class="sl-map-filters">
          <div class="sl-tab-group">
            ${(['ALL', 'USA', 'Europe', 'India'] as const)
              .map((reg) => {
                const label =
                  reg === 'ALL' ? 'ALL (30)' : reg === 'USA' ? 'USA 70% (21)' : reg === 'Europe' ? 'EU 20% (6)' : 'IN 10% (3)';
                return `<button type="button" class="sl-tab ${this.mapRegionFilter === reg ? 'is-active' : ''}" data-reg="${reg}">${label}</button>`;
              })
              .join('')}
          </div>
          <div class="sl-tab-group">
            ${([0, 1, 2, 3, 4, 5] as const)
              .map((t) => {
                const lbl = t === 0 ? 'ALL TIERS' : `T${t}${t > unlockedTier ? ' 🔒' : ''}`;
                return `<button type="button" class="sl-tab ${this.mapTierFilter === t ? 'is-active' : ''}" data-tier="${t}">${lbl}</button>`;
              })
              .join('')}
          </div>
        </div>
        <div class="sl-map-canvas-wrap">
          <svg class="sl-world-svg" viewBox="0 0 820 330" role="img" aria-label="Wasteland world route map">
            <rect width="820" height="330" fill="#120d0a"></rect>
            <g stroke="rgba(239,229,209,0.05)" stroke-width="1">
              <line x1="0" y1="82" x2="820" y2="82"></line>
              <line x1="0" y1="165" x2="820" y2="165"></line>
              <line x1="0" y1="248" x2="820" y2="248"></line>
              <line x1="205" y1="0" x2="205" y2="330"></line>
              <line x1="410" y1="0" x2="410" y2="330"></line>
              <line x1="615" y1="0" x2="615" y2="330"></line>
            </g>
            <!-- Stylized recognizable continent silhouettes -->
            <path class="map-land" d="M66,76 L112,56 L178,44 L232,54 L268,78 L286,98 L266,118 L288,128 L278,158 L256,174 L254,200 L238,200 L234,186 L210,192 L198,214 L182,216 L160,204 L132,188 L112,164 L96,138 L92,110 L76,94 Z" opacity="0.62"></path>
            <path class="map-land ${this.mapRegionFilter === 'ALL' || this.mapRegionFilter === 'USA' ? 'is-active-region' : ''}"
              d="M106,104 L268,104 L274,126 L256,158 L244,184 L216,184 L202,202 L184,196 L154,184 L122,172 L106,144 Z"></path>
            <path class="map-land" d="M230,224 L274,234 L308,266 L292,310 L264,322 L248,296 L236,262 Z" opacity="0.48"></path>
            <path class="map-land" d="M462,48 L484,42 L506,56 L496,82 L472,86 L456,74 Z" opacity="0.58"></path>
            <path class="map-land" d="M418,86 L432,82 L436,104 L420,108 Z" opacity="0.58"></path>
            <path class="map-land ${this.mapRegionFilter === 'ALL' || this.mapRegionFilter === 'Europe' ? 'is-active-region' : ''}"
              d="M408,136 L422,126 L442,120 L452,102 L478,92 L512,92 L538,108 L544,132 L528,150 L504,154 L490,170 L480,164 L468,148 L440,154 L416,154 Z"></path>
            <path class="map-land" d="M416,166 L468,164 L506,182 L538,206 L532,244 L504,292 L474,302 L456,266 L438,236 L408,214 L404,186 Z" opacity="0.44"></path>
            <path class="map-land" d="M534,88 L596,60 L692,58 L764,86 L778,128 L752,162 L724,186 L710,208 L688,184 L658,176 L630,180 L592,168 L556,166 L542,134 Z" opacity="0.46"></path>
            <path class="map-land ${this.mapRegionFilter === 'ALL' || this.mapRegionFilter === 'India' ? 'is-active-region' : ''}"
              d="M630,176 L662,174 L682,190 L674,218 L654,258 L636,222 L622,198 Z"></path>
            <path class="map-land" d="M706,252 L758,248 L784,276 L768,308 L718,302 L696,280 Z" opacity="0.42"></path>
            <!-- Convoy arcs USA -> Europe -> India -->
            <path d="M244,126 Q356,58 468,116" fill="none" stroke="rgba(245,158,11,0.48)" stroke-width="1.6" stroke-dasharray="5 5"></path>
            <path d="M486,140 Q568,144 638,196" fill="none" stroke="rgba(245,158,11,0.48)" stroke-width="1.6" stroke-dasharray="5 5"></path>
            ${mapPinsSvg}
          </svg>
          <div class="sl-map-legend">
            <span><strong style="color:#d9531e;">●</strong> USA · 7 Routes / 21 Events (70%)</span>
            <span><strong style="color:#38bdf8;">●</strong> Europe · 2 Routes / 6 Events (20%)</span>
            <span><strong style="color:#f59e0b;">●</strong> India · 1 Route / 3 Events (10%)</span>
          </div>
        </div>
        <div class="sl-events-list sl-scroll">
          ${cardsHtml || '<div class="sl-kv-box">No events match current filter.</div>'}
        </div>
      </div>
    `;

    el.querySelector('[data-action="back"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('MAIN_MENU');
    });
    el.querySelectorAll<HTMLButtonElement>('[data-reg]').forEach((b) => {
      b.addEventListener('click', () => {
        this.mapRegionFilter = b.dataset.reg as 'ALL' | RegionId;
        this.callbacks.onUiSound?.('click');
        this.renderWorldMap();
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-tier]').forEach((b) => {
      b.addEventListener('click', () => {
        this.mapTierFilter = Number(b.dataset.tier) as 0 | 1 | 2 | 3 | 4 | 5;
        this.callbacks.onUiSound?.('click');
        this.renderWorldMap();
      });
    });
    el.querySelectorAll<SVGGElement>('[data-route]').forEach((pin) => {
      pin.addEventListener('click', () => {
        const rid = pin.dataset.route ?? '';
        const route = ROUTES.find((r) => r.id === rid);
        if (!route) return;
        this.mapRegionFilter = route.region;
        this.mapTierFilter = 0;
        const firstEv = CAMPAIGN_EVENTS.find((ev) => ev.routeId === rid);
        if (firstEv) this.selectedEventId = firstEv.id;
        this.callbacks.onUiSound?.('click');
        this.renderWorldMap();
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-event]').forEach((card) => {
      card.addEventListener('click', () => {
        const evId = card.dataset.event ?? '';
        this.selectedEventId = evId;
        this.briefingEventId = evId;
        this.callbacks.onUiSound?.('confirm');
        this.callbacks.onSelectCampaignEvent(evId);
      });
    });
  }

  private renderEventBriefing(): void {
    const el = this.screens.get('EVENT_BRIEFING');
    if (!el) return;
    const ev: CampaignEventDef | undefined = getCampaignEventById(
      this.briefingEventId ?? this.selectedEventId,
    );
    if (!ev) {
      this.callbacks.onNavigate('WORLD_MAP');
      return;
    }
    const route: RouteDefinition | undefined = ROUTES.find((r) => r.id === ev.routeId);
    const lenM = ROUTE_LENGTH_M[ev.routeId] ?? 3500;
    const thresholds = getRouteMedalThresholds(ev.routeId, ev.laps);
    const prog = this.save?.campaign.events[ev.id];
    const diff = this.save?.settings.difficulty ?? 'medium';
    const selVeh = this.save?.garage.selectedVehicleId ?? 'interceptor_v8';
    const meta = this.vehicleMeta[selVeh];
    const weather =
      ev.variant === 'storm'
        ? (route?.stormLighting?.weather ?? route?.lighting.weather ?? 'storm')
        : (route?.lighting.weather ?? 'clear');

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-modal-card">
        <div class="sl-hazard-strip"></div>
        <div class="sl-screen-header">
          <div>
            <div class="sl-screen-sub">EVENT ${escapeHtml(ev.id)} · TIER ${ev.tier} · ${escapeHtml(ev.region.toUpperCase())}</div>
            <h2 class="sl-screen-title">${escapeHtml(route?.name ?? ev.routeId)} — ${escapeHtml(ev.variantLabel)}</h2>
          </div>
          <span class="sl-chip ${ev.isWarlord ? 'sl-chip-boss' : regionChipClass(ev.region)}">${escapeHtml(ev.isWarlord ? 'WARLORD SHOWDOWN' : ev.format.toUpperCase())}</span>
        </div>
        <div class="sl-modal-body sl-scroll">
          <div style="font-size:0.86rem;color:var(--text-muted);">${escapeHtml(route?.description ?? ev.highlight)}</div>
          ${ev.isWarlord || ev.isMiniBoss ? `
            <div class="sl-kv-box" style="border-color:rgba(239,68,68,0.65);background:rgba(127,29,29,0.28);">
              <div class="sl-kv-label" style="color:#fca5a5;">${ev.isWarlord ? '☠ WARLORD TARGET' : '★ MINI-BOSS WARNING'}</div>
              <div class="sl-kv-value" style="color:#fee2e2;">${escapeHtml(ev.bossName ?? 'Rival Commander')}</div>
              ${ev.pinkSlipVehicleId ? `<div style="font-family:var(--font-mono);font-size:0.74rem;color:var(--accent-gold);margin-top:3px;">VICTORY REWARD: FREE PINK-SLIP — ${escapeHtml(this.vehicleMeta[ev.pinkSlipVehicleId].name)}</div>` : ''}
            </div>
          ` : ''}
          <div class="sl-grid-3">
            <div class="sl-kv-box"><div class="sl-kv-label">Distance / Laps</div><div class="sl-kv-value tabular">${(lenM / 1000).toFixed(2)} KM · ${ev.laps}L</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">Weather</div><div class="sl-kv-value">${escapeHtml(formatWeatherLabel(weather))}</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">Active Rig</div><div class="sl-kv-value">${escapeHtml(meta.name)}</div></div>
          </div>
          <div class="sl-grid-3">
            <div class="sl-kv-box" style="border-color:var(--accent-gold);"><div class="sl-kv-label">Gold (1st)</div><div class="sl-kv-value tabular" style="color:var(--accent-gold);">${ev.base1stScrap + ev.goldBonusScrap} SCR · ${formatTime(thresholds.goldSec)}</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">Silver (Top 3)</div><div class="sl-kv-value tabular">${Math.round(ev.base1stScrap * 0.78 + ev.goldBonusScrap * 0.45)} SCR</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">Best Record</div><div class="sl-kv-value tabular">${prog?.bestTimeSec ? formatTime(prog.bestTimeSec) : 'UNRUN'} ${medalStars(prog?.medal ?? 'none')}</div></div>
          </div>
        </div>
        <div class="sl-modal-footer">
          <div style="display:flex;gap:8px;">
            <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-act="back">BACK</button>
            <button type="button" class="sl-btn sl-btn-sm" data-act="garage">SWAP RIG</button>
          </div>
          <button type="button" class="sl-btn sl-btn-primary sl-btn-lg" data-act="deploy">DEPLOY RIG</button>
        </div>
      </div>
    `;
    el.querySelector('[data-act="back"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('WORLD_MAP');
    });
    el.querySelector('[data-act="garage"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('GARAGE');
    });
    el.querySelector('[data-act="deploy"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onStartRace({
        mode: 'campaign',
        eventId: ev.id,
        routeId: ev.routeId,
        variant: ev.variant,
        laps: ev.laps,
        difficulty: diff,
        aiCount: ev.isWarlord ? 3 : 8,
        ghostEnabled: false,
      });
    });
  }

  private renderQuickRaceSetup(): void {
    this.renderCustomSetup('QUICK_RACE_SETUP', false);
  }

  private renderTimeTrialSetup(): void {
    this.renderCustomSetup('TIME_TRIAL_SETUP', true);
  }

  private renderCustomSetup(screenKey: 'QUICK_RACE_SETUP' | 'TIME_TRIAL_SETUP', isTrial: boolean): void {
    const el = this.screens.get(screenKey);
    if (!el) return;
    const cfg = isTrial ? this.trialSetup : this.quickSetup;
    const route = ROUTES.find((r) => r.id === cfg.routeId) ?? ROUTES[0];
    const lenM = ROUTE_LENGTH_M[route.id] ?? 3500;
    const th = getRouteMedalThresholds(route.id, cfg.laps);
    const rec = this.save?.timeTrials[route.id];

    const routeOpts = ROUTES.map((r) => {
      const sel = r.id === cfg.routeId ? 'selected' : '';
      return `<option value="${escapeHtml(r.id)}" ${sel}>[${r.region}] T${r.tier} — ${escapeHtml(r.name)} (${((ROUTE_LENGTH_M[r.id] ?? 3500) / 1000).toFixed(2)} km)</option>`;
    }).join('');

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-modal-card">
        <div class="sl-screen-header">
          <div>
            <div class="sl-screen-sub">${isTrial ? 'SOLO CHRONO & GHOST RUN' : 'CUSTOM WASTELAND SKIRMISH · 60% SCRAP'}</div>
            <h2 class="sl-screen-title">${isTrial ? 'TIME TRIAL SETUP' : 'QUICK RACE SETUP'}</h2>
          </div>
          <span class="sl-chip ${regionChipClass(route.region)}">${escapeHtml(route.region)} · TIER ${route.tier}</span>
        </div>
        <div class="sl-modal-body sl-scroll">
          <div class="sl-form-row">
            <label class="sl-form-label" for="sl-route-sel">Route (10 Available · 7 USA / 2 EU / 1 IN)</label>
            <select id="sl-route-sel" class="sl-select">${routeOpts}</select>
          </div>
          <div class="sl-grid-3">
            <div class="sl-form-row">
              <label class="sl-form-label" for="sl-var-sel">Variant</label>
              <select id="sl-var-sel" class="sl-select">
                <option value="standard" ${cfg.variant === 'standard' ? 'selected' : ''}>Standard</option>
                <option value="reverse" ${cfg.variant === 'reverse' ? 'selected' : ''}>Reverse</option>
                <option value="storm" ${cfg.variant === 'storm' ? 'selected' : ''}>Storm / Night</option>
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label" for="sl-laps-sel">Laps</label>
              <select id="sl-laps-sel" class="sl-select">
                ${[1, 3, 5].map((l) => `<option value="${l}" ${cfg.laps === l ? 'selected' : ''}>${l} ${l === 1 ? 'Lap' : 'Laps'}</option>`).join('')}
              </select>
            </div>
            ${isTrial ? `
              <div class="sl-form-row">
                <label class="sl-form-label" for="sl-ghost-sel">Ghost Pace Car</label>
                <select id="sl-ghost-sel" class="sl-select">
                  <option value="on" ${cfg.ghostEnabled ? 'selected' : ''}>Enabled (PB / Silver)</option>
                  <option value="off" ${!cfg.ghostEnabled ? 'selected' : ''}>Disabled</option>
                </select>
              </div>
            ` : `
              <div class="sl-form-row">
                <label class="sl-form-label" for="sl-diff-sel">Difficulty</label>
                <select id="sl-diff-sel" class="sl-select">
                  ${(Object.keys(DIFFICULTY_PARAMS) as DifficultyId[])
                    .map((d) => `<option value="${d}" ${cfg.difficulty === d ? 'selected' : ''}>${DIFFICULTY_PARAMS[d].label} (${Math.round(DIFFICULTY_PARAMS[d].scrapMult * 100)}%)</option>`)
                    .join('')}
                </select>
              </div>
            `}
          </div>
          ${!isTrial ? `
            <div class="sl-form-row">
              <label class="sl-form-label" for="sl-ai-sel">Total Grid Size (Player + AI Rivals): <span class="tabular">${cfg.aiCount}</span></label>
              <input id="sl-ai-sel" class="sl-range" type="range" min="2" max="8" step="1" value="${cfg.aiCount}" />
            </div>
          ` : ''}
          <div class="sl-grid-3">
            <div class="sl-kv-box"><div class="sl-kv-label">Route Length</div><div class="sl-kv-value tabular">${(lenM / 1000).toFixed(2)} KM</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">Target Lap</div><div class="sl-kv-value tabular">${formatTime(ROUTE_TARGET_LAP_TIMES[route.id] ?? route.targetLapTimeSec)}</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">${isTrial ? 'Your Best Trial' : 'Weather'}</div><div class="sl-kv-value tabular">${isTrial ? (rec ? formatTime(rec.bestTimeSec) : 'UNSET') : escapeHtml(formatWeatherLabel(cfg.variant === 'storm' ? (route.stormLighting?.weather ?? route.lighting.weather) : route.lighting.weather))}</div></div>
          </div>
          ${isTrial ? `
            <div class="sl-grid-3">
              <div class="sl-kv-box" style="border-color:var(--accent-gold);"><div class="sl-kv-label">Gold (550 SCR)</div><div class="sl-kv-value tabular" style="color:var(--accent-gold);">${formatTime(th.goldSec)}</div></div>
              <div class="sl-kv-box"><div class="sl-kv-label">Silver (300 SCR)</div><div class="sl-kv-value tabular">${formatTime(th.silverSec)}</div></div>
              <div class="sl-kv-box"><div class="sl-kv-label">Bronze (150 SCR)</div><div class="sl-kv-value tabular">${formatTime(th.bronzeSec)}</div></div>
            </div>
          ` : ''}
        </div>
        <div class="sl-modal-footer">
          <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-act="back">BACK</button>
          <button type="button" class="sl-btn sl-btn-primary sl-btn-lg" data-act="launch">${isTrial ? 'START TRIAL' : 'LAUNCH RACE'}</button>
        </div>
      </div>
    `;

    el.querySelector('#sl-route-sel')?.addEventListener('change', (e) => {
      cfg.routeId = (e.target as HTMLSelectElement).value;
      this.callbacks.onUiSound?.('click');
      this.renderCustomSetup(screenKey, isTrial);
    });
    el.querySelector('#sl-var-sel')?.addEventListener('change', (e) => {
      cfg.variant = (e.target as HTMLSelectElement).value as RouteVariant;
      this.callbacks.onUiSound?.('click');
      this.renderCustomSetup(screenKey, isTrial);
    });
    el.querySelector('#sl-laps-sel')?.addEventListener('change', (e) => {
      cfg.laps = Number((e.target as HTMLSelectElement).value);
      this.callbacks.onUiSound?.('click');
      this.renderCustomSetup(screenKey, isTrial);
    });
    el.querySelector('#sl-diff-sel')?.addEventListener('change', (e) => {
      cfg.difficulty = (e.target as HTMLSelectElement).value as DifficultyId;
    });
    el.querySelector('#sl-ghost-sel')?.addEventListener('change', (e) => {
      cfg.ghostEnabled = (e.target as HTMLSelectElement).value === 'on';
    });
    el.querySelector('#sl-ai-sel')?.addEventListener('input', (e) => {
      cfg.aiCount = Number((e.target as HTMLInputElement).value);
      const lbl = el.querySelector('label[for="sl-ai-sel"] span');
      if (lbl) lbl.textContent = String(cfg.aiCount);
    });
    el.querySelector('[data-act="back"]')?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onNavigate('MAIN_MENU');
    });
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
    const currentBars = computeStatBars(meta, levels);

    let previewBars: StatBars | null = null;
    if (this.garageHoverUpgrade && owned && levels[this.garageHoverUpgrade] < UPGRADE_MAX_LEVEL) {
      const nextLevels = { ...levels, [this.garageHoverUpgrade]: levels[this.garageHoverUpgrade] + 1 };
      previewBars = computeStatBars(meta, nextLevels);
    }

    const paintHex = save.garage.paintChoices[selId] ?? DEFAULT_PAINT_CHOICES[selId];
    const price = getEffectiveVehiclePrice(selId, save.profile.rank);
    const pinkSlipEvent = VEHICLE_PINK_SLIP_EVENT[selId];

    const statDefs: Array<{ key: keyof StatBars; label: string }> = [
      { key: 'speed', label: 'Speed' },
      { key: 'accel', label: 'Accel' },
      { key: 'handling', label: 'Handling' },
      { key: 'armor', label: 'Armor' },
      { key: 'ram', label: 'Ram Power' },
      { key: 'offroad', label: 'Off-Road' },
    ];

    const statsHtml = statDefs
      .map((sd) => {
        const cur = currentBars[sd.key];
        const nxt = previewBars ? previewBars[sd.key] : cur;
        const delta = Math.round(nxt - cur);
        return `
          <div class="sl-stat-row">
            <div class="sl-stat-head">
              <span>${sd.label}</span>
              <span class="tabular">${Math.round(cur)}${delta > 0 ? ` <span class="sl-stat-delta">+${delta}</span>` : ''}</span>
            </div>
            <div class="sl-stat-bar">
              <div class="sl-stat-fill" style="width:${cur.toFixed(1)}%;"></div>
              ${delta > 0 ? `<div class="sl-stat-preview" style="left:${cur.toFixed(1)}%;width:${(nxt - cur).toFixed(1)}%;"></div>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    const swatchesHtml = LIVERY_SWATCHES.map((sw) => {
      const active = sw.hex.toLowerCase() === paintHex.toLowerCase();
      return `<button type="button" class="sl-swatch ${active ? 'is-active' : ''}" data-paint="${sw.hex}" style="background:${sw.hex};" title="${escapeHtml(sw.name)}" aria-label="${escapeHtml(sw.name)}"></button>`;
    }).join('');

    const upgradesHtml = UPGRADE_CATEGORIES.map((cat) => {
      const lvl = levels[cat];
      const maxed = lvl >= UPGRADE_MAX_LEVEL;
      const cost = maxed ? 0 : getUpgradeCost(cat, lvl + 1);
      const canBuy = owned && !maxed && save.profile.scrap >= cost;
      const pips = Array.from({ length: UPGRADE_MAX_LEVEL }, (_, i) =>
        `<span class="sl-pip ${i < lvl ? 'is-filled' : ''}"></span>`,
      ).join('');
      return `
        <div class="sl-upgrade-row" data-up-hover="${cat}">
          <div>
            <div class="sl-upgrade-name">${escapeHtml(UPGRADE_LABELS[cat])} <span class="tabular" style="color:var(--accent-amber);font-size:0.72rem;">L${lvl}/${UPGRADE_MAX_LEVEL}</span></div>
            <div class="sl-pips">${pips}</div>
          </div>
          <button type="button" class="sl-btn sl-btn-sm ${canBuy ? 'sl-btn-primary' : ''}" data-buy-up="${cat}" ${canBuy ? '' : 'disabled'}>
            ${maxed ? 'MAX' : `${cost} SCR`}
          </button>
        </div>
      `;
    }).join('');

    const rigStripHtml = ALL_VEHICLE_IDS.map((vid) => {
      const vm = this.vehicleMeta[vid];
      const isOwned = save.garage.unlockedVehicleIds.includes(vid);
      const isSel = vid === selId;
      const vPrice = getEffectiveVehiclePrice(vid, save.profile.rank);
      const ps = VEHICLE_PINK_SLIP_EVENT[vid];
      return `
        <button type="button" class="sl-rig-card ${isSel ? 'is-selected' : ''}" data-rig="${vid}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
            <span class="sl-chip" style="font-size:0.56rem;padding:2px 5px;">${escapeHtml(vm.vehicleClass)}</span>
            ${isOwned ? '<span style="color:var(--accent-emerald);font-size:0.65rem;font-family:var(--font-mono);">OWNED</span>' : '<span style="color:var(--accent-gold);font-size:0.65rem;font-family:var(--font-mono);">LOCKED</span>'}
          </div>
          <div class="name">${escapeHtml(vm.name)}</div>
          <div class="sub">${isOwned ? `${vm.drive} · ${vm.massKg} kg` : `${vPrice} SCR${ps ? ` · FREE ${ps}` : ''}`}</div>
        </button>
      `;
    }).join('');

    const canBuyRig = !owned && save.profile.scrap >= price;

    el.innerHTML = `
      <div class="sl-garage-main">
        <!-- Left compact stats & paint dock -->
        <aside class="sl-panel sl-garage-side sl-scroll">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="sl-screen-sub">SPECS &amp; LIVERY</span>
            <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-act="back">BACK</button>
          </div>
          <div style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(meta.blurb)}</div>
          <div class="sl-stat-list">${statsHtml}</div>
          <div>
            <div class="sl-form-label" style="margin-bottom:6px;">Wasteland Paint</div>
            <div class="sl-swatch-row">${swatchesHtml}</div>
          </div>
          ${isEquipped ? `
            <button type="button" class="sl-btn sl-btn-sm" disabled style="border-color:var(--accent-emerald);color:var(--accent-emerald);opacity:1;">✓ EQUIPPED</button>
          ` : owned ? `
            <button type="button" class="sl-btn sl-btn-primary" data-act="equip-rig">EQUIP RIG</button>
          ` : `
            <div style="display:grid;grid-template-columns:1fr auto;gap:6px;">
              <button type="button" class="sl-btn sl-btn-primary" data-act="buy-rig" ${canBuyRig ? '' : 'disabled'}>
                BUY · ${price} SCRAP
              </button>
              <button type="button" class="sl-btn sl-btn-sm" disabled>LOCKED</button>
            </div>
            ${pinkSlipEvent ? `<div class="sl-chip sl-chip-gold" style="justify-content:center;">OR FREE PINK-SLIP: WIN ${escapeHtml(pinkSlipEvent)}</div>` : ''}
          `}
        </aside>

        <!-- Center open turntable gap -->
        <div class="sl-garage-center-gap">
          <div class="sl-garage-rig-badge">
            <div class="rig-name">${escapeHtml(meta.name)}</div>
            <div class="rig-class">${escapeHtml(meta.vehicleClass)} · ${meta.drive} · ${meta.powerKw} KW · ${meta.maxHp} HP</div>
          </div>
        </div>

        <!-- Right compact upgrades dock -->
        <aside class="sl-panel sl-garage-side sl-scroll">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="sl-screen-sub">FORGE UPGRADES (7×5)</span>
            <span class="tabular" style="font-size:0.72rem;color:var(--accent-gold);">${save.profile.scrap} SCR</span>
          </div>
          <div class="sl-upgrade-list">${upgradesHtml}</div>
        </aside>
      </div>
      <div class="sl-garage-strip sl-scroll">${rigStripHtml}</div>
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
        this.garageHoverUpgrade = null;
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
    el.querySelectorAll<HTMLDivElement>('[data-up-hover]').forEach((row) => {
      row.addEventListener('mouseenter', () => {
        const cat = row.dataset.upHover as UpgradeCategory;
        if (this.garageHoverUpgrade !== cat) {
          this.garageHoverUpgrade = cat;
          this.updateGarageStatsPreview();
        }
      });
      row.addEventListener('mouseleave', () => {
        if (this.garageHoverUpgrade) {
          this.garageHoverUpgrade = null;
          this.updateGarageStatsPreview();
        }
      });
    });
  }

  private updateGarageStatsPreview(): void {
    const el = this.screens.get('GARAGE');
    if (!el || !this.save) return;
    const list = el.querySelector('.sl-stat-list');
    if (!list) return;
    const selId = this.previewVehicleId ?? this.save.garage.selectedVehicleId;
    const meta = this.vehicleMeta[selId];
    const owned = this.save.garage.unlockedVehicleIds.includes(selId);
    const levels = this.save.garage.upgrades[selId];
    const currentBars = computeStatBars(meta, levels);
    let previewBars: StatBars | null = null;
    if (this.garageHoverUpgrade && owned && levels[this.garageHoverUpgrade] < UPGRADE_MAX_LEVEL) {
      previewBars = computeStatBars(meta, {
        ...levels,
        [this.garageHoverUpgrade]: levels[this.garageHoverUpgrade] + 1,
      });
    }
    const statDefs: Array<{ key: keyof StatBars; label: string }> = [
      { key: 'speed', label: 'Speed' },
      { key: 'accel', label: 'Accel' },
      { key: 'handling', label: 'Handling' },
      { key: 'armor', label: 'Armor' },
      { key: 'ram', label: 'Ram Power' },
      { key: 'offroad', label: 'Off-Road' },
    ];
    list.innerHTML = statDefs
      .map((sd) => {
        const cur = currentBars[sd.key];
        const nxt = previewBars ? previewBars[sd.key] : cur;
        const delta = Math.round(nxt - cur);
        return `
          <div class="sl-stat-row">
            <div class="sl-stat-head">
              <span>${sd.label}</span>
              <span class="tabular">${Math.round(cur)}${delta > 0 ? ` <span class="sl-stat-delta">+${delta}</span>` : ''}</span>
            </div>
            <div class="sl-stat-bar">
              <div class="sl-stat-fill" style="width:${cur.toFixed(1)}%;"></div>
              ${delta > 0 ? `<div class="sl-stat-preview" style="left:${cur.toFixed(1)}%;width:${(nxt - cur).toFixed(1)}%;"></div>` : ''}
            </div>
          </div>
        `;
      })
      .join('');
  }

  private renderPause(): void {
    const el = this.screens.get('PAUSED');
    if (!el) return;
    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-pause-card">
        <div class="sl-screen-sub" style="text-align:center;">ENGINE HALTED</div>
        <h2 class="sl-screen-title" style="text-align:center;margin-bottom:6px;">PAUSED</h2>
        <button type="button" class="sl-btn sl-btn-primary" data-p="resume">RESUME</button>
        <button type="button" class="sl-btn" data-p="restart">RESTART RACE</button>
        <button type="button" class="sl-btn" data-p="camera">CYCLE CAMERA</button>
        <button type="button" class="sl-btn" data-p="settings">SETTINGS</button>
        <button type="button" class="sl-btn sl-btn-danger" data-p="quit">QUIT TO MENU</button>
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
          <h2 class="sl-screen-title">RACE COMPLETE</h2>
          <button type="button" class="sl-btn sl-btn-primary" data-res="menu">MAIN MENU</button>
        </div>
      `;
      el.querySelector('[data-res="menu"]')?.addEventListener('click', () => this.callbacks.onResultsAction('menu'));
      return;
    }

    const route = ROUTES.find((rt) => rt.id === r.routeId);
    const medalClass =
      r.medal === 'gold' ? 'is-gold' : r.medal === 'silver' ? 'is-silver' : r.medal === 'bronze' ? 'is-bronze' : '';
    const xpNow = this.save?.profile.xp ?? 0;
    const xpCurBase = getXpRequiredForRank(r.newRank);
    const xpNext = getXpRequiredForRank(Math.min(30, r.newRank + 1));
    const xpPct = xpNext > xpCurBase ? clamp(((xpNow - xpCurBase) / (xpNext - xpCurBase)) * 100, 0, 100) : 100;

    const unlockBadges = [
      ...r.unlockedVehicles.map(
        (v) => `<span class="sl-chip sl-chip-gold">RIG UNLOCKED: ${escapeHtml(this.vehicleMeta[v]?.name ?? v)}</span>`,
      ),
      ...r.unlockedAchievements.map((aid) => {
        const ach = ACHIEVEMENTS.find((a) => a.id === aid);
        return `<span class="sl-chip sl-chip-emerald">BADGE: ${escapeHtml(ach?.name ?? aid)}</span>`;
      }),
    ].join('');

    const hasNextEvent = r.mode === 'campaign' && r.eventId && Number(r.eventId.slice(1)) < 30;

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-modal-card">
        <div class="sl-hazard-strip"></div>
        <div class="sl-screen-header">
          <div>
            <div class="sl-screen-sub">${escapeHtml(route?.name ?? r.routeId)} · ${escapeHtml(r.variant.toUpperCase())} ${r.isNewBestTime ? '· NEW BEST!' : ''}</div>
            <h2 class="sl-screen-title">FINISH — P${r.position} / ${r.totalRacers}</h2>
          </div>
          <div class="sl-medal-stamp ${medalClass}">${escapeHtml(r.medal === 'none' ? 'CLEAR' : r.medal.toUpperCase())}</div>
        </div>
        <div class="sl-modal-body sl-scroll">
          <div class="sl-grid-3">
            <div class="sl-kv-box"><div class="sl-kv-label">Total Time</div><div class="sl-kv-value tabular">${formatTime(r.finishTimeSec)}</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">Best Lap</div><div class="sl-kv-value tabular">${formatTime(r.bestLapTimeSec)}</div></div>
            <div class="sl-kv-box"><div class="sl-kv-label">Takedowns / Style</div><div class="sl-kv-value tabular">${r.takedowns} · ${r.styleScore.toLocaleString()}</div></div>
          </div>

          <table class="sl-table">
            <thead><tr><th>Scrap Breakdown</th><th class="num">Amount</th></tr></thead>
            <tbody>
              <tr><td>Position Payout (P${r.position})</td><td class="num">+${r.positionScrap}</td></tr>
              <tr><td>Scrap Caches Picked</td><td class="num">+${r.pickupScrap}</td></tr>
              <tr><td>Takedown Bounties (${r.takedowns})</td><td class="num">+${r.takedownScrap}</td></tr>
              <tr><td>Drift &amp; Style Bonus</td><td class="num">+${r.styleScrap}</td></tr>
              <tr><td>First-Time Medal Bonus</td><td class="num">+${r.medalBonusScrap}</td></tr>
              <tr><td>Difficulty Multiplier</td><td class="num">×${r.difficultyScrapMult.toFixed(2)}</td></tr>
              <tr class="total"><td>TOTAL SCRAP EARNED</td><td class="num">+${r.totalScrapEarned} SCR</td></tr>
            </tbody>
          </table>

          <div class="sl-kv-box">
            <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:0.72rem;margin-bottom:5px;">
              <span>RANK ${r.newRank} · ${escapeHtml(getRankTitle(r.newRank))}${r.newRank > r.previousRank ? ' (RANK UP!)' : ''}</span>
              <span style="color:var(--accent-amber);">+${r.xpEarned} XP</span>
            </div>
            <div class="sl-stat-bar"><div class="sl-stat-fill" style="width:${xpPct.toFixed(1)}%;"></div></div>
          </div>

          ${unlockBadges ? `<div style="display:flex;flex-wrap:wrap;gap:6px;">${unlockBadges}</div>` : ''}
        </div>
        <div class="sl-modal-footer">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-res="menu">MENU</button>
            <button type="button" class="sl-btn sl-btn-sm" data-res="world_map">MAP</button>
            <button type="button" class="sl-btn sl-btn-sm" data-res="garage">GARAGE</button>
            <button type="button" class="sl-btn sl-btn-sm" data-res="retry">RETRY</button>
          </div>
          ${hasNextEvent ? `<button type="button" class="sl-btn sl-btn-primary" data-res="next_event">NEXT EVENT</button>` : `<button type="button" class="sl-btn sl-btn-primary" data-res="retry">RACE AGAIN</button>`}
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
    const pal = COLORBLIND_PALETTES[s.colorblindMode];

    const sliderRow = (key: 'masterVolume' | 'musicVolume' | 'sfxVolume' | 'ambientVolume', label: string) => `
      <div class="sl-slider-row">
        <label class="sl-form-label" style="margin:0;">${label}</label>
        <input class="sl-range" type="range" min="0" max="100" step="1" data-vol="${key}" value="${Math.round(s[key] * 100)}" />
        <span class="tabular" style="font-size:0.78rem;text-align:right;" data-vol-val="${key}">${Math.round(s[key] * 100)}%</span>
      </div>
    `;

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-modal-card">
        <div class="sl-screen-header">
          <div>
            <div class="sl-screen-sub">AUDIO · GRAPHICS · ACCESSIBILITY · SAVE DATA</div>
            <h2 class="sl-screen-title">SETTINGS</h2>
          </div>
          <button type="button" class="sl-btn sl-btn-sm ${s.muted ? 'sl-btn-danger' : ''}" data-s="mute">${s.muted ? 'MUTED' : 'AUDIO ON'}</button>
        </div>
        <div class="sl-modal-body sl-scroll">
          <div class="sl-kv-box" style="display:flex;flex-direction:column;gap:9px;">
            ${sliderRow('masterVolume', 'Master')}
            ${sliderRow('musicVolume', 'Music')}
            ${sliderRow('sfxVolume', 'SFX / Engine')}
            ${sliderRow('ambientVolume', 'Ambient / Wind')}
          </div>

          <div class="sl-grid-3">
            <div class="sl-form-row">
              <label class="sl-form-label">Graphics Preset</label>
              <select class="sl-select" data-sel="graphicsPreset">
                ${(Object.keys(GRAPHICS_PRESETS) as GraphicsPreset[]).map((p) => `<option value="${p}" ${s.graphicsPreset === p ? 'selected' : ''}>${GRAPHICS_PRESETS[p].label}</option>`).join('')}
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">Camera Mode</label>
              <select class="sl-select" data-sel="cameraMode">
                ${(['chase', 'close', 'hood', 'cinematic'] as CameraMode[]).map((c) => `<option value="${c}" ${s.cameraMode === c ? 'selected' : ''}>${c.toUpperCase()}</option>`).join('')}
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">Difficulty</label>
              <select class="sl-select" data-sel="difficulty">
                ${(Object.keys(DIFFICULTY_PARAMS) as DifficultyId[]).map((d) => `<option value="${d}" ${s.difficulty === d ? 'selected' : ''}>${DIFFICULTY_PARAMS[d].label}</option>`).join('')}
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">Colorblind Mode</label>
              <select class="sl-select" data-sel="colorblindMode">
                ${(Object.keys(COLORBLIND_PALETTES) as ColorblindMode[]).map((cb) => `<option value="${cb}" ${s.colorblindMode === cb ? 'selected' : ''}>${COLORBLIND_PALETTES[cb].label}</option>`).join('')}
              </select>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">Speed Unit / HUD</label>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
                <select class="sl-select" data-sel="speedUnit">
                  <option value="kmh" ${s.speedUnit === 'kmh' ? 'selected' : ''}>KM/H</option>
                  <option value="mph" ${s.speedUnit === 'mph' ? 'selected' : ''}>MPH</option>
                </select>
                <select class="sl-select" data-sel="hudScale">
                  <option value="0.8" ${s.hudScale === 0.8 ? 'selected' : ''}>80%</option>
                  <option value="1" ${s.hudScale === 1 ? 'selected' : ''}>100%</option>
                  <option value="1.2" ${s.hudScale === 1.2 ? 'selected' : ''}>120%</option>
                </select>
              </div>
            </div>
            <div class="sl-form-row">
              <label class="sl-form-label">Touch Controls</label>
              <select class="sl-select" data-sel="touchControls">
                ${(['auto', 'on', 'off'] as TouchControlsMode[]).map((m) => `<option value="${m}" ${s.touchControls === m ? 'selected' : ''}>${m.toUpperCase()}</option>`).join('')}
              </select>
            </div>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <span class="sl-form-label" style="margin-right:4px;">Palette Preview:</span>
            <span class="sl-chip" style="border-color:${pal.player};color:${pal.player};">PLAYER</span>
            <span class="sl-chip" style="border-color:${pal.rival};color:${pal.rival};">RIVAL</span>
            <span class="sl-chip" style="border-color:${pal.boss};color:${pal.boss};">BOSS</span>
            <span class="sl-chip" style="border-color:${pal.repair};color:${pal.repair};">REPAIR</span>
            <span class="sl-chip" style="border-color:${pal.hazard};color:${pal.hazard};">HAZARD</span>
          </div>

          <div class="sl-grid-3">
            <button type="button" class="sl-btn sl-btn-sm ${s.reducedShake ? 'sl-btn-primary' : ''}" data-tog="reducedShake">SHAKE: ${s.reducedShake ? 'REDUCED' : 'FULL'}</button>
            <button type="button" class="sl-btn sl-btn-sm ${s.subtitles ? 'sl-btn-primary' : ''}" data-tog="subtitles">CALLOUTS: ${s.subtitles ? 'ON' : 'OFF'}</button>
            <select class="sl-select" data-sel="steeringAssist" aria-label="Steering Assist">
              ${(['off', 'low', 'high'] as SteeringAssistLevel[]).map((a) => `<option value="${a}" ${s.steeringAssist === a ? 'selected' : ''}>DRIFT ASSIST: ${a.toUpperCase()}</option>`).join('')}
            </select>
          </div>

          <div class="sl-kv-box" style="display:flex;flex-direction:column;gap:8px;">
            <div class="sl-form-label">Save Backup (Export / Import / Reset)</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="sl-btn sl-btn-sm" data-s="export">EXPORT JSON</button>
              <button type="button" class="sl-btn sl-btn-sm" data-s="import">IMPORT JSON</button>
              <button type="button" class="sl-btn sl-btn-sm sl-btn-danger" data-s="reset">${this.resetConfirmArmed ? 'CONFIRM WIPE?' : 'RESET SAVE'}</button>
            </div>
            <textarea class="sl-input tabular" rows="2" placeholder="Paste save JSON here to import, or click Export..." data-s="ioBox" style="font-size:0.7rem;"></textarea>
            ${this.saveIoMessage ? `<div style="font-family:var(--font-mono);font-size:0.7rem;color:var(--accent-amber);">${escapeHtml(this.saveIoMessage)}</div>` : ''}
          </div>
        </div>
        <div class="sl-modal-footer">
          <span style="font-family:var(--font-mono);font-size:0.68rem;color:var(--text-muted);">SAVES AUTOMATICALLY TO LOCAL STORAGE</span>
          <button type="button" class="sl-btn sl-btn-primary" data-s="close">DONE</button>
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
        const value = key === 'hudScale' ? Number(sel.value) : sel.value;
        this.callbacks.onUiSound?.('click');
        this.callbacks.onSettingsChange({ [key]: value } as Partial<GameSettings>);
      });
    });

    el.querySelectorAll<HTMLButtonElement>('[data-tog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.tog as 'reducedShake' | 'subtitles';
        this.callbacks.onUiSound?.('click');
        this.callbacks.onSettingsChange({ [key]: !s[key] });
      });
    });

    el.querySelector('[data-s="mute"]')?.addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });
    el.querySelector('[data-s="export"]')?.addEventListener('click', () => {
      const box = el.querySelector('[data-s="ioBox"]') as HTMLTextAreaElement;
      const json = this.callbacks.onExportSave();
      box.value = json;
      box.select();
      void navigator.clipboard?.writeText(json).catch(() => {});
      this.saveIoMessage = 'Save JSON exported into box (and copied if clipboard permitted).';
      this.renderSettings();
      const refreshedBox = el.querySelector('[data-s="ioBox"]') as HTMLTextAreaElement | null;
      if (refreshedBox) refreshedBox.value = json;
    });
    el.querySelector('[data-s="import"]')?.addEventListener('click', () => {
      const box = el.querySelector('[data-s="ioBox"]') as HTMLTextAreaElement;
      const res = this.callbacks.onImportSave(box.value.trim());
      this.saveIoMessage = res.ok ? 'Save imported successfully.' : `Import failed: ${res.error ?? 'invalid JSON'}`;
      this.renderSettings();
    });
    el.querySelector('[data-s="reset"]')?.addEventListener('click', () => {
      if (!this.resetConfirmArmed) {
        this.resetConfirmArmed = true;
        this.saveIoMessage = 'Click CONFIRM WIPE again to reset all progress permanently.';
        this.renderSettings();
        return;
      }
      this.resetConfirmArmed = false;
      this.saveIoMessage = 'Save data wiped.';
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
    this.creditsAudioLoaded = res.audioLoaded;
    this.creditsAudioCount = res.audioCount;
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
            <td><strong>${escapeHtml(c.name)}</strong><div style="font-size:0.65rem;color:var(--text-muted);margin-top:2px;">${escapeHtml(c.attribution)}</div></td>
            <td>${escapeHtml(c.author)}</td>
            <td class="sl-credits-license">${escapeHtml(c.license)}</td>
            <td class="sl-credits-link">${c.sourceUrl ? `<a href="${escapeHtml(c.sourceUrl)}" target="_blank" rel="noopener noreferrer">SOURCE ↗</a>` : '—'}</td>
          </tr>
        `,
      )
      .join('');

    const audioStatus = this.creditsAudioLoaded
      ? `${this.creditsAudioCount} live tracks loaded from manifest.json`
      : 'Audio manifest loading / unavailable (check ./assets/audio/music/manifest.json)';

    el.innerHTML = `
      <div class="sl-panel sl-panel-heavy sl-credits-card">
        <div class="sl-screen-header">
          <div>
            <div class="sl-screen-sub">CC-BY 4.0 &amp; CC0 1.0 ATTRIBUTION REGISTRY · ${escapeHtml(audioStatus)}</div>
            <h2 class="sl-screen-title">CREDITS (${visible.length} / ${this.creditsEntries.length})</h2>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="sl-btn sl-btn-sm" data-c="copy">COPY TEXT</button>
            <button type="button" class="sl-btn sl-btn-sm sl-btn-ghost" data-c="back">BACK</button>
          </div>
        </div>
        <div class="sl-credits-toolbar">
          <div class="sl-tab-group">
            ${(['all', 'music', 'model', 'texture', 'software'] as const)
              .map((k) => `<button type="button" class="sl-tab ${this.creditsFilter === k ? 'is-active' : ''}" data-cf="${k}">${k.toUpperCase()}</button>`)
              .join('')}
          </div>
          <input type="search" class="sl-input" data-c="search" placeholder="Filter creator, title, license..." value="${escapeHtml(this.creditsSearch)}" style="width:min(340px,100%);" />
        </div>
        <div class="sl-scroll" style="flex:1;padding:0 16px 14px;">
          <table class="sl-table">
            <thead>
              <tr><th>Type</th><th>Asset / Attribution</th><th>Creator</th><th>License</th><th>Link</th></tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="5">No matching attributions.</td></tr>'}</tbody>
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
    this.profileCallsign.textContent = p.callsign;
    this.profileRank.textContent = `RANK ${p.rank} · ${getRankTitle(p.rank).toUpperCase()}`;
    this.profileRankShort.textContent = `R${p.rank}`;
    this.profileScrap.textContent = `${p.scrap.toLocaleString()} SCRAP`;
    if (this.topMuteBtn && this.save) {
      this.topMuteBtn.textContent = this.save.settings.muted ? 'MUTED' : 'AUDIO ON';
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
    });
  }

  private handleGlobalKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
      return;
    }
    if (this.state === 'TITLE' && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      this.callbacks.onUiSound?.('confirm');
      this.callbacks.onEnterWasteland();
      return;
    }
    if (e.code === 'Escape') {
      if (this.state === 'GARAGE' || this.state === 'WORLD_MAP' || this.state === 'QUICK_RACE_SETUP' || this.state === 'TIME_TRIAL_SETUP' || this.state === 'CREDITS') {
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
    this.minimap.resize(compact ? 156 : 188, compact ? 124 : 148);
  }
}
