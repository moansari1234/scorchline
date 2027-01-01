/**
 * SCORCHLINE — Master Game Controller & Application State Machine
 *
 * Orchestrates RenderEngine, CameraRig, VfxManager, VehicleFactory, WorldBuilder,
 * VehiclePhysics, CombatPhysics, AIDriver, AudioEngine, InputManager, SaveManager,
 * ProgressionData, GhostSystem, and UIManager with a strict 120 Hz fixed timestep
 * accumulator and zero-leak disposal across route/vehicle switches.
 */

import * as THREE from 'three';
import { createAIDriverState, computeAIControl, computeRubberBandMult, type AIDriverState } from '../ai/AIDriver';
import { AudioEngine, type MusicMenuSlot } from '../audio/AudioEngine';
import {
  ALL_VEHICLE_IDS,
  COMBAT_PARAMS,
  DEFAULT_PAINT_CHOICES,
  FIXED_DT,
  MAX_FRAME_DT,
  MAX_SUBSTEPS,
  MS_TO_KMH,
  SCORING_PARAMS,
  TIER_PICKUP_SCRAP,
  ZERO_UPGRADES,
} from '../core/constants';
import { InputManager } from '../core/InputManager';
import {
  clamp,
  clamp01,
  lerp,
  quatCreate,
  quatFromYawPitchRoll,
  quatGetForward,
  quatGetRight,
  quatGetUp,
  quatSlerp,
  vec3Create,
  vec3Dist,
  vec3Lerp,
  vec3Set,
} from '../core/math';
import {
  exportSaveJson,
  importSaveJson,
  loadSave,
  persistSave,
  resetSave,
} from '../core/SaveManager';
import type {
  CombatEvent,
  ConvoyState,
  DifficultyId,
  DirtyTrickType,
  GameSettings,
  GameStateId,
  GhostData,
  GraphicsPreset,
  HarpoonState,
  HudRivalMarker,
  HudToast,
  RouteVariant,
  SaveData,
  SurfaceId,
  UpgradeCategory,
  UpgradedVehicleSpec,
  UpgradeLevels,
  VehicleControlInput,
  VehicleId,
  VehicleRuntimeState,
  Vec3,
  WarlordDef,
} from '../core/types';
import {
  createConvoyState,
  createHarpoonState,
  getHarpoonAnchorPositions,
  resolveVehicleCollisions,
  triggerSideShunt,
  updateDrafting,
  updateHarpoonSystem,
  updateWreckAndRespawn,
} from '../physics/CombatPhysics';
import {
  applyLaunchBoost,
  createLaunchTracker,
  createTrackDynamicState,
  createVehicleState,
  evaluateLaunchBoostFromTracker,
  isVehicleEngineCoughing,
  resetVehicleToTrack,
  stepVehicle,
  tickTrackDynamicState,
  updateLaunchTracker,
  type LaunchBoostTracker,
  type TrackDynamicState,
} from '../physics/VehiclePhysics';
import { CameraRig } from '../render/CameraRig';
import { updateSharedAtmosphere, updateSharedTime } from '../render/MaterialEnhancer';
import { RenderEngine, type HdriKey } from '../render/RenderEngine';
import { VfxManager, type WheelVfxSample } from '../render/VfxManager';
import { UIManager, type RaceLaunchConfig } from '../ui/UIManager';
import {
  createGarageStage,
  createVehicleMesh,
  preloadAllRigGLBs,
  preloadRigGLB,
  upgradeVehicleTexturesFromAssets,
  type GarageStageHandle,
  type VehicleMeshHandle,
} from '../vehicles/VehicleFactory';
import {
  getUpgradedVehicleSpec,
  VEHICLE_SPECS_LIST,
} from '../vehicles/vehicleSpecs';
import {
  getLightingForVariant,
  getMusicSlotForVariant,
  getRouteDefinition,
} from '../world/routes';
import { buildWorld, type BuiltWorldHandle } from '../world/WorldBuilder';
import {
  createSyntheticTargetGhost,
  decodeGhostFromBase64,
  encodeGhostToBase64,
  GhostRecorder,
  sampleGhostAtTime,
} from './GhostSystem';
import {
  applyRaceRewardsToSave,
  evaluateTimeMedal,
  getCampaignEventById,
  isMedalHigher,
  purchaseUpgrade,
  purchaseVehicle,
  ROUTE_TARGET_LAP_TIMES,
  type RaceRewardInput,
} from './ProgressionData';
import { getWarlordForRoute } from './Warlords';

interface RacerEntity {
  id: string;
  name: string;
  specId: VehicleId;
  spec: UpgradedVehicleSpec;
  state: VehicleRuntimeState;
  mesh: VehicleMeshHandle;
  ai: AIDriverState | null;
  isBoss: boolean;
  eliminated: boolean;
  prevWheelWorld: [Vec3, Vec3, Vec3, Vec3];
  prevGear: number;
  lastLapStartSec: number;
  bestLapSec: number | null;
  lastCompletedLap: number;
  wreckedOnce: boolean;
  cleanSectors: number;
  sectorWallDamage: number;
  lastSectorIdx: number;
}

interface ScorchlinePerfStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  renderScale: number;
  preset: GraphicsPreset;
  planarReflectionsActive: boolean;
}

interface ScorchlineQaHandle {
  getState(): GameStateId;
  getRouteId(): string | null;
  getVariant(): RouteVariant | null;
  getFps(): number;
  getPerfStats(): ScorchlinePerfStats;
  getPlayerSpeedKmh(): number;
  getPlayerPos(): Vec3 | null;
  getPlayerHp(): number;
  getLap(): number;
  getPosition(): number;
  getRacersCount(): number;
  getSelectedVehicle(): VehicleId;
  getScrap(): number;
  getMusicTrack(): { title: string; artist: string } | null;
  getErrors(): string[];
}

declare global {
  interface Window {
    __SCORCHLINE__?: ScorchlineQaHandle;
  }
}

const RIVAL_NAMES: readonly string[] = [
  'ASH VIPER',
  'RUST HOUND',
  'IRON CROW',
  'OXIDE JAW',
  'DUST JACKAL',
  'SLAG BARON',
  'RED AXLE',
];

const ZERO_INPUT: VehicleControlInput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  nitro: false,
  shuntLeft: false,
  shuntRight: false,
  harpoon: false,
  horn: false,
};

function selectHdriForRoute(routeId: string, variant: RouteVariant): HdriKey {
  if (variant === 'storm') {
    if (routeId === 'in_thar_monsoon') return 'monsoon_dusk_1k';
    return 'storm_overcast_1k';
  }
  switch (routeId) {
    case 'usa_bonneville_rust':
    case 'usa_hoover_dam':
      return 'desert_clear_1k';
    case 'usa_detroit_foundry':
    case 'usa_route66_boneyard':
      return 'industrial_sunset_1k';
    case 'eu_ruhrbahn_zero':
    case 'eu_alpine_fracture':
      return 'storm_overcast_1k';
    case 'in_thar_monsoon':
      return 'monsoon_dusk_1k';
    default:
      return 'wasteland_clouds_1k';
  }
}

function makeTierUpgrades(tier: number, isBoss: boolean): UpgradeLevels {
  const base = Math.max(0, Math.min(4, tier - 1 + (isBoss ? 1 : 0)));
  return {
    engine: base,
    turbo: base,
    tires: base,
    suspension: base,
    nitro: Math.max(0, base - 1),
    armor: isBoss ? Math.min(5, base + 1) : base,
    ramWeapons: isBoss ? Math.min(5, base + 1) : Math.max(0, base - 1),
  };
}

export class GameController {
  private readonly appContainer: HTMLElement;
  private readonly uiRoot: HTMLElement;
  private readonly renderEngine: RenderEngine;
  private readonly cameraRig: CameraRig;
  private readonly vfx: VfxManager;
  private readonly audio: AudioEngine;
  private readonly input: InputManager;
  private readonly ui: UIManager;

  private save: SaveData;
  private state: GameStateId = 'BOOT';
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private accumulator = 0;
  private disposed = false;

  // Performance metrics & Dynamic Resolution Scaling (DRS)
  private fpsEma = 0;
  private currentFps = 60;
  private lastRawFrameMs = 16.67;
  private renderFrameCount = 0;
  private readonly drsSteps = [1.0, 0.85, 0.72, 0.62] as const;
  private drsIndex = 0;
  private drsCooldownSec = 2.0;
  private readonly drsSamplesMs: number[] = [];
  private readonly runtimeErrors: string[] = [];

  // Active route lighting cache for atmosphere sync
  private readonly _sunDirThree = new THREE.Vector3(0.62, 0.54, -0.57).normalize();
  private activeFogColorHex = 0xc88a55;
  private activeSunColorHex = 0xffd8a8;
  private activeRimColorHex = 0xffcc88;
  private activeRimStrength = 0.52;

  // Garage / Menu 3D Stage
  private garageStage: GarageStageHandle | null = null;
  private garageVehicle: VehicleMeshHandle | null = null;
  private garageVehicleId: VehicleId | null = null;
  private previewVehicleId: VehicleId | null = null;
  private isDraggingGarage = false;
  private lastDragX = 0;
  private lastDragY = 0;

  // Active Race Session
  private activeRaceConfig: RaceLaunchConfig | null = null;
  private world: BuiltWorldHandle | null = null;
  private dynamicState: TrackDynamicState | null = null;
  private racers: RacerEntity[] = [];
  private playerRacer: RacerEntity | null = null;
  private combatEvents: CombatEvent[] = [];
  private toasts: HudToast[] = [];
  private raceClockSec = 0;
  private countdownTimerSec = 0;
  private lastCountdownInt = 4;
  private launchTracker: LaunchBoostTracker = createLaunchTracker();
  private warlordIntroDef: WarlordDef | null = null;
  private warlordIntroTimerSec = 0;
  private readonly warlordIntroDurationSec = 3.2;
  private activeWarlordDef: WarlordDef | null = null;
  private convoyState: ConvoyState | null = null;
  private harpoonState: HarpoonState = createHarpoonState('player');
  private saltBlindAlpha = 0;
  private sandstormFrac = 0;
  private sandstormToastFired = false;
  private dirtyTrickActive: DirtyTrickType | null = null;
  private dirtyTrickTimerSec = 0;
  private finishDelayTimerSec = 0;
  private eliminationTimerSec: number | null = null;
  private eliminatedCount = 0;
  private rewardsGrantedForRace = false;
  private hitLaunchBoost = false;
  private hitTier3Drift3s = false;
  private hitAirTime2s = false;
  private baseFogDensity = 0.00145;
  private stormIntensity = 0;
  private pickupVisCache = new Map<string, boolean>();
  private lastUiSyncMs = 0;
  private lastSavePlaytimeFlushSec = 0;

  // Time Trial Ghost
  private ghostRecorder: GhostRecorder | null = null;
  private playbackGhost: GhostData | null = null;
  private ghostMesh: VehicleMeshHandle | null = null;

  // Scratch vectors (zero GC in hot loop)
  private readonly _pos = vec3Create();
  private readonly _fwd = vec3Create(0, 0, -1);
  private readonly _right = vec3Create(1, 0, 0);
  private readonly _up = vec3Create(0, 1, 0);
  private readonly _quat = quatCreate();
  private readonly _back = vec3Create(0, 0, 1);
  private readonly _camPosThree = new THREE.Vector3();
  private readonly _shadowPosThree = new THREE.Vector3();
  private readonly _wheelWorldTmp = new THREE.Vector3();
  private readonly _anchorWorldTmp = new THREE.Vector3();
  private readonly _projTmp = new THREE.Vector3();
  private readonly _ghostSample = { x: 0, y: 0, z: 0, yawRad: 0 };
  private readonly _wheelVfx: WheelVfxSample = {
    pos: vec3Create(),
    normal: vec3Create(0, 1, 0),
    forward: vec3Create(0, 0, -1),
    right: vec3Create(1, 0, 0),
    grounded: false,
    slip: 0,
    surface: 'cracked_asphalt',
    skidWidthM: 0.3,
  };

  // Bound DOM listeners
  private readonly onPointerDownCanvas = (e: PointerEvent): void => {
    void this.audio.unlock();
    if (!this.isMenuShowcaseState()) return;
    this.isDraggingGarage = true;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  };
  private readonly onPointerMoveWin = (e: PointerEvent): void => {
    if (!this.isDraggingGarage) return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.cameraRig.orbitGarage(-dx * 0.0085, dy * 0.005);
  };
  private readonly onPointerUpWin = (): void => {
    this.isDraggingGarage = false;
  };
  private readonly onWheelCanvas = (e: WheelEvent): void => {
    if (!this.isMenuShowcaseState()) return;
    this.cameraRig.zoomGarage(e.deltaY * 0.004);
  };
  private readonly onVisibilityChange = (): void => {
    if (document.hidden && this.state === 'RACING') {
      this.enterPause();
    } else if (document.hidden) {
      this.audio.pauseAll();
    } else if (this.state !== 'PAUSED') {
      this.audio.resumeAll();
      this.lastFrameMs = performance.now();
    }
  };
  private readonly onWindowError = (ev: ErrorEvent): void => {
    this.runtimeErrors.push(ev.message || 'Unknown error');
  };
  private readonly onUnhandledRejection = (ev: PromiseRejectionEvent): void => {
    this.runtimeErrors.push(String(ev.reason));
  };

  constructor(appContainer: HTMLElement, uiRoot: HTMLElement) {
    this.appContainer = appContainer;
    this.uiRoot = uiRoot;
    this.save = loadSave();

    this.renderEngine = new RenderEngine({
      container: this.appContainer,
      preset: this.save.settings.graphicsPreset,
      onContextLost: () => {
        if (this.state === 'RACING') this.enterPause();
      },
      onContextRestored: () => {
        this.lastFrameMs = performance.now();
      },
      onPresetAutoDowngraded: (nextPreset: GraphicsPreset) => {
        this.applySettingsPatch({ graphicsPreset: nextPreset });
        this.pushToast(`GRAPHICS AUTO-SET: ${nextPreset.toUpperCase()}`, 'neutral', 3.0);
      },
    });

    this.cameraRig = new CameraRig(this.renderEngine.camera);
    this.cameraRig.setMode(this.save.settings.cameraMode);
    this.cameraRig.setReducedShake(this.save.settings.reducedShake);

    this.vfx = new VfxManager(this.save.settings.graphicsPreset);
    this.renderEngine.scene.add(this.vfx.group);

    this.audio = new AudioEngine(this.save.settings);
    this.input = new InputManager({
      autoAttach: true,
      onUserGesture: () => {
        void this.audio.unlock();
      },
    });

    this.ui = new UIManager(this.uiRoot, {
      onEnterWasteland: () => {
        void this.audio.unlock();
        this.audio.playUiConfirm();
        this.transitionTo('MAIN_MENU');
      },
      onNavigate: (nextState) => {
        void this.audio.unlock();
        this.audio.playUiClick();
        this.transitionTo(nextState);
      },
      onSelectVehicle: (vid) => {
        this.audio.playUiClick();
        this.previewVehicleId = vid;
        if (this.save.garage.unlockedVehicleIds.includes(vid)) {
          this.save.garage.selectedVehicleId = vid;
          persistSave(this.save);
          this.ui.setSaveData(this.save, vid);
        } else {
          this.ui.setPreviewVehicle(vid);
        }
        this.showGarageVehicle(vid);
      },
      onBuyVehicle: (vid) => {
        const res = purchaseVehicle(this.save, vid);
        if (res.ok) {
          this.audio.playWeldSparks();
          this.previewVehicleId = vid;
          persistSave(this.save);
          this.ui.setSaveData(this.save, vid);
          this.showGarageVehicle(vid);
          this.garageStage?.triggerWeldSparks(1.1);
        } else {
          this.audio.playUiClick();
        }
      },
      onBuyUpgrade: (vid, cat: UpgradeCategory) => {
        const res = purchaseUpgrade(this.save, vid, cat);
        if (res.ok) {
          this.audio.playWeldSparks();
          persistSave(this.save);
          this.ui.setSaveData(this.save);
          this.showGarageVehicle(vid, true);
          this.garageStage?.triggerWeldSparks(1.25);
        }
      },
      onHuntConvoy: () => {
        void this.audio.unlock();
        this.audio.playUiConfirm();
        this.startRace({
          mode: 'campaign',
          routeId: 'usa_mojave_bloodway',
          variant: 'standard',
          laps: 2,
          difficulty: this.save.settings.difficulty,
          aiCount: 3,
          ghostEnabled: false,
          isConvoy: true,
        });
      },
      onSkipWarlordIntro: () => {
        if (this.state === 'WARLORD_INTRO') {
          this.finishWarlordIntro();
        }
      },
      onSelectPaint: (vid, hex) => {
        this.audio.playUiClick();
        this.save.garage.paintChoices[vid] = hex;
        persistSave(this.save);
        this.ui.setSaveData(this.save);
        if (this.garageVehicle && this.garageVehicleId === vid) {
          this.garageVehicle.setPaint(hex);
          this.garageStage?.setAccentColor(hex);
        }
      },
      onSelectCampaignEvent: (eventId) => {
        this.audio.playUiClick();
        this.ui.setBriefingEvent(eventId);
        this.transitionTo('EVENT_BRIEFING');
      },
      onStartRace: (config) => {
        void this.audio.unlock();
        this.audio.playUiConfirm();
        this.startRace(config);
      },
      onPauseAction: (action) => {
        this.audio.playUiClick();
        if (action === 'resume') this.resumeRace();
        else if (action === 'restart' && this.activeRaceConfig) this.startRace(this.activeRaceConfig);
        else if (action === 'camera') {
          const mode = this.cameraRig.cycleMode();
          this.applySettingsPatch({ cameraMode: mode });
        } else if (action === 'settings') {
          this.transitionTo('SETTINGS');
        } else if (action === 'quit') {
          this.teardownRace();
          this.transitionTo('MAIN_MENU');
        }
      },
      onResultsAction: (action) => {
        this.audio.playUiConfirm();
        if (action === 'next_event' && this.activeRaceConfig?.eventId) {
          const cur = getCampaignEventById(this.activeRaceConfig.eventId);
          if (cur) {
            const nextId = `E${String(cur.order + 1).padStart(2, '0')}`;
            const nextEv = getCampaignEventById(nextId);
            if (nextEv && nextEv.tier <= this.save.campaign.unlockedTier) {
              this.teardownRace();
              this.ui.setBriefingEvent(nextEv.id);
              this.transitionTo('EVENT_BRIEFING');
              return;
            }
          }
          this.teardownRace();
          this.transitionTo('WORLD_MAP');
        } else if (action === 'retry' && this.activeRaceConfig) {
          this.startRace(this.activeRaceConfig);
        } else if (action === 'garage') {
          this.teardownRace();
          this.transitionTo('GARAGE');
        } else if (action === 'world_map') {
          this.teardownRace();
          this.transitionTo('WORLD_MAP');
        } else {
          this.teardownRace();
          this.transitionTo('MAIN_MENU');
        }
      },
      onSettingsChange: (patch) => {
        this.applySettingsPatch(patch);
      },
      onToggleMute: () => {
        const muted = this.audio.toggleMute();
        this.save.settings.muted = muted;
        persistSave(this.save);
        this.ui.setSaveData(this.save);
      },
      onSkipTrack: () => {
        const info = this.audio.nextTrack();
        if (info) this.ui.setNowPlaying(info);
      },
      onTouchInput: (touchState) => {
        this.input.setTouchState(touchState);
      },
      onExportSave: () => exportSaveJson(this.save),
      onImportSave: (json) => {
        const res = importSaveJson(json);
        if (res.ok) {
          this.save = res.save;
          persistSave(this.save);
          this.applySettingsPatch(this.save.settings);
          this.ui.setSaveData(this.save);
          this.showGarageVehicle(this.save.garage.selectedVehicleId, true);
          return { ok: true };
        }
        return { ok: false, error: res.error };
      },
      onResetSave: () => {
        this.save = resetSave();
        this.applySettingsPatch(this.save.settings);
        this.ui.setSaveData(this.save);
        this.showGarageVehicle(this.save.garage.selectedVehicleId, true);
      },
      onUiSound: (kind) => {
        if (kind === 'confirm') this.audio.playUiConfirm();
        else if (kind === 'upgrade') this.audio.playUpgradeClank();
        else this.audio.playUiClick();
      },
    });

    this.ui.setVehicleSpecs(VEHICLE_SPECS_LIST);
    this.ui.setSaveData(this.save);
    this.audio.onNowPlayingChange((info) => this.ui.setNowPlaying(info));

    // Attach DOM listeners
    const canvas = this.renderEngine.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDownCanvas);
    canvas.addEventListener('wheel', this.onWheelCanvas, { passive: true });
    window.addEventListener('pointermove', this.onPointerMoveWin);
    window.addEventListener('pointerup', this.onPointerUpWin);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('error', this.onWindowError);
    window.addEventListener('unhandledrejection', this.onUnhandledRejection);

    // Expose read-only QA & telemetry handle
    window.__SCORCHLINE__ = {
      getState: () => this.state,
      getRouteId: () => this.activeRaceConfig?.routeId ?? null,
      getVariant: () => this.activeRaceConfig?.variant ?? null,
      getFps: () => this.currentFps,
      getPerfStats: (): ScorchlinePerfStats => {
        const rs = this.renderEngine.getRendererStats();
        return {
          fps: this.currentFps,
          frameMs: Math.round(this.lastRawFrameMs * 100) / 100,
          drawCalls: rs.drawCalls,
          triangles: rs.triangles,
          geometries: rs.geometries,
          textures: rs.textures,
          programs: rs.programs,
          renderScale: rs.renderScale,
          preset: this.save.settings.graphicsPreset,
          planarReflectionsActive: Boolean(this.world?.waterSystem?.hasActiveReflection()),
        };
      },
      getPlayerSpeedKmh: () => (this.playerRacer ? Math.hypot(this.playerRacer.state.vel.x, this.playerRacer.state.vel.z) * MS_TO_KMH : 0),
      getPlayerPos: () => (this.playerRacer ? { ...this.playerRacer.state.pos } : null),
      getPlayerHp: () => (this.playerRacer ? this.playerRacer.state.hp : 0),
      getLap: () => (this.playerRacer ? this.playerRacer.state.lap : 0),
      getPosition: () => (this.playerRacer ? this.computeRacerPosition(this.playerRacer) : 0),
      getRacersCount: () => this.racers.length,
      getSelectedVehicle: () => this.save.garage.selectedVehicleId,
      getScrap: () => this.save.profile.scrap,
      getMusicTrack: () => {
        const np = this.audio.getNowPlaying();
        return np ? { title: np.title, artist: np.artist } : null;
      },
      getErrors: () => this.runtimeErrors.slice(),
    };

    // Hide static HTML boot screen cleanly & kick off async boot
    const htmlBoot = document.getElementById('boot-screen');
    if (htmlBoot) htmlBoot.classList.add('is-hidden');

    void this.boot();
  }

  private async boot(): Promise<void> {
    this.setState('LOADING');
    this.ui.setLoadingProgress(0.2, 'CALIBRATING WASTELAND ENGINE...');
    void upgradeVehicleTexturesFromAssets();
    void this.audio.loadManifest();

    this.ensureGarageStage();
    this.ui.setLoadingProgress(0.55, 'LOADING SCULPTED WAR RIG...');
    const heroId = this.save.garage.selectedVehicleId;
    await Promise.race([
      preloadRigGLB(heroId).catch(() => null),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3500)),
    ]);
    if (this.disposed) return;

    this.ui.setLoadingProgress(0.85, 'ROLLING OUT WAR RIG...');
    this.showGarageVehicle(heroId, true);
    this.ui.setLoadingProgress(1.0, 'READY');

    this.transitionTo('TITLE');
    this.lastFrameMs = performance.now();
    this.rafId = window.requestAnimationFrame(this.loop);

    // Non-blocking background preload of the remaining 7 rigged War Rig GLBs
    void preloadAllRigGLBs();
  }

  private isMenuShowcaseState(): boolean {
    return (
      this.state === 'TITLE' ||
      this.state === 'MAIN_MENU' ||
      this.state === 'GARAGE' ||
      this.state === 'WORLD_MAP' ||
      this.state === 'EVENT_BRIEFING' ||
      this.state === 'QUICK_RACE_SETUP' ||
      this.state === 'TIME_TRIAL_SETUP' ||
      this.state === 'SETTINGS' ||
      this.state === 'CREDITS'
    );
  }

  private setState(next: GameStateId): void {
    this.state = next;
    this.ui.setState(next);
  }

  private transitionTo(next: GameStateId): void {
    const enteringShowcase =
      next === 'TITLE' ||
      next === 'MAIN_MENU' ||
      next === 'GARAGE' ||
      next === 'WORLD_MAP' ||
      next === 'EVENT_BRIEFING' ||
      next === 'QUICK_RACE_SETUP' ||
      next === 'TIME_TRIAL_SETUP' ||
      next === 'SETTINGS' ||
      next === 'CREDITS';

    if (enteringShowcase) {
      if (this.world && next !== 'SETTINGS') {
        this.teardownRace();
      }
      if (!this.world) {
        this.ensureGarageStage();
        this.renderEngine.sunLight.visible = true;
        this.renderEngine.hemiLight.visible = true;
        this.renderEngine.setGarageEnvironment();
        this._sunDirThree.set(0.55, 0.48, 0.68).normalize();
        updateSharedAtmosphere(
          { x: this._sunDirThree.x, y: this._sunDirThree.y, z: this._sunDirThree.z },
          0x8c3818,
          0.22,
          0x090705,
          0.022,
          0xff9d4a,
        );
        this.renderEngine.requestShadowUpdate();
        this.cameraRig.setGarageMode(true, next !== 'GARAGE');
        if (next === 'GARAGE') {
          this.previewVehicleId = this.save.garage.selectedVehicleId;
          this.ui.setPreviewVehicle(this.previewVehicleId);
          this.showGarageVehicle(this.previewVehicleId);
        } else {
          this.previewVehicleId = null;
          this.showGarageVehicle(this.save.garage.selectedVehicleId);
        }
        this.audio.setPaused(false);
        this.audio.setVehicleAudioIdle(next === 'TITLE' || next === 'GARAGE');
        this.audio.setStormIntensity(0);
        const menuSlot: MusicMenuSlot =
          next === 'GARAGE'
            ? 'garage'
            : next === 'WORLD_MAP' || next === 'EVENT_BRIEFING'
              ? 'map'
              : next === 'CREDITS'
                ? 'credits'
                : 'title';
        this.audio.playMenuMusic(menuSlot);
      }
    }

    this.setState(next);
  }

  private ensureGarageStage(): void {
    if (this.garageStage) {
      this.garageStage.group.visible = true;
      return;
    }
    this.garageStage = createGarageStage();
    this.renderEngine.scene.add(this.garageStage.group);
    this.renderEngine.setGarageEnvironment();
  }

  private showGarageVehicle(vehicleId: VehicleId, forceRebuild = false): void {
    if (!this.garageStage) return;
    if (!forceRebuild && this.garageVehicle && this.garageVehicleId === vehicleId) return;
    if (this.garageVehicle) {
      this.garageStage.turntable.remove(this.garageVehicle.root);
      this.garageVehicle.dispose();
      this.garageVehicle = null;
    }
    const spec = getUpgradedVehicleSpec(vehicleId, this.save.garage.upgrades[vehicleId] ?? ZERO_UPGRADES);
    const paint = this.save.garage.paintChoices[vehicleId] ?? DEFAULT_PAINT_CHOICES[vehicleId];
    const handle = createVehicleMesh(vehicleId, {
      spec,
      paintHex: paint,
      colorblindMode: this.save.settings.colorblindMode,
    });
    handle.root.position.set(0, 0.14, 0);
    handle.setUpgradeVisuals(this.save.garage.upgrades[vehicleId] ?? ZERO_UPGRADES);
    handle.setHeadlightsIntensity(1.35);
    this.garageStage.turntable.add(handle.root);
    this.garageStage.setAccentColor(paint);
    this.garageVehicle = handle;
    this.garageVehicleId = vehicleId;
    this.renderEngine.requestShadowUpdate();
  }

  private applySettingsPatch(patch: Partial<GameSettings>): void {
    this.save.settings = { ...this.save.settings, ...patch };
    persistSave(this.save);
    this.audio.setSettings(this.save.settings);
    this.cameraRig.setMode(this.save.settings.cameraMode);
    this.cameraRig.setReducedShake(this.save.settings.reducedShake);
    if (patch.graphicsPreset) {
      this.renderEngine.applyPreset(patch.graphicsPreset);
      this.drsIndex = 0;
      this.drsSamplesMs.length = 0;
      this.drsCooldownSec = 2.0;
      this.renderEngine.setDynamicRenderScale(1.0);
      this.vfx.setPreset(patch.graphicsPreset);
      this.world?.setGraphicsPreset(patch.graphicsPreset);
    }
    if (patch.colorblindMode) {
      this.garageVehicle?.setColorblindAccent(patch.colorblindMode);
      for (const r of this.racers) r.mesh.setColorblindAccent(patch.colorblindMode);
    }
    this.ui.setSaveData(this.save);
  }

  private teardownRace(): void {
    for (const r of this.racers) {
      this.renderEngine.scene.remove(r.mesh.root);
      r.mesh.dispose();
    }
    this.racers = [];
    this.playerRacer = null;

    if (this.ghostMesh) {
      this.renderEngine.scene.remove(this.ghostMesh.root);
      this.ghostMesh.dispose();
      this.ghostMesh = null;
    }
    this.ghostRecorder = null;
    this.playbackGhost = null;

    if (this.world) {
      this.world.dispose();
      this.world = null;
    }
    this.dynamicState = null;
    this.pickupVisCache.clear();
    this.combatEvents.length = 0;
    this.toasts.length = 0;
    this.convoyState = null;
    this.harpoonState = createHarpoonState('player');
    this.warlordIntroDef = null;
    this.activeWarlordDef = null;
    this.saltBlindAlpha = 0;
    this.sandstormFrac = 0;
    this.sandstormToastFired = false;
    this.dirtyTrickActive = null;
    this.dirtyTrickTimerSec = 0;
    this.vfx.updateHarpoonCable(false, this._pos, this._pos, 0);
    this.audio.setHarpoonTension(0);
    this.vfx.clearAll();
    this.ui.setMinimapTrack(null);
    this.renderEngine.sunLight.visible = true;
    this.renderEngine.hemiLight.visible = true;
    this.audio.setPaused(false);
    this.audio.setStormIntensity(0);
    this.input.clearBuffers();
  }

  private startRace(config: RaceLaunchConfig): void {
    this.teardownRace();
    this.activeRaceConfig = { ...config };
    this.setState('RACE_LOADING');
    this.ui.setLoadingProgress(0.15, 'CONSTRUCTING ROUTE SPLINE...');

    if (this.garageStage) {
      this.garageStage.group.visible = false;
    }

    // Defer heavy world construction by 1 frame so loading screen renders cleanly.
    window.requestAnimationFrame(() => {
      if (this.disposed) return;
      this.buildAndLaunchRace(config);
    });
  }

  private buildAndLaunchRace(config: RaceLaunchConfig): void {
    const route = getRouteDefinition(config.routeId);
    const lighting = getLightingForVariant(route, config.variant);
    const eventDef = config.eventId ? getCampaignEventById(config.eventId) : undefined;
    const laps = eventDef ? eventDef.laps : Math.max(1, config.laps);

    this.ui.setLoadingProgress(0.45, `BUILDING ${route.name.toUpperCase()}...`);
    const world = buildWorld(
      this.renderEngine.scene,
      route,
      config.variant,
      this.save.settings.graphicsPreset,
    );
    this.world = world;

    // Prevent double lighting / redundant shadow map pass: RenderEngine owns active scene lights!
    world.skyWeather.sunLight.visible = false;
    world.skyWeather.sunLight.castShadow = false;
    world.skyWeather.hemiLight.visible = false;
    this.renderEngine.sunLight.visible = true;
    this.renderEngine.hemiLight.visible = true;
    const hdriKey = selectHdriForRoute(route.id, config.variant);
    this.renderEngine.applyRouteLighting(lighting, hdriKey);
    this.baseFogDensity = lighting.fogDensity;
    this._sunDirThree.set(lighting.sunDir[0], lighting.sunDir[1], lighting.sunDir[2]).normalize();
    this.activeFogColorHex = lighting.fogColor;
    this.activeSunColorHex = lighting.sunColor;
    this.activeRimColorHex =
      route.region === 'Europe'
        ? 0x99b8e6
        : route.region === 'India'
          ? 0xffb37d
          : config.variant === 'storm'
            ? 0xe89b52
            : 0xffd29a;
    this.activeRimStrength = config.variant === 'storm' ? 0.62 : 0.5;
    updateSharedAtmosphere(
      { x: this._sunDirThree.x, y: this._sunDirThree.y, z: this._sunDirThree.z },
      this.activeRimColorHex,
      this.activeRimStrength,
      this.activeFogColorHex,
      this.baseFogDensity,
      this.activeSunColorHex,
    );
    world.syncAtmosphere(
      this._sunDirThree,
      this.activeFogColorHex,
      this.baseFogDensity,
      this.activeSunColorHex,
    );
    this.drsCooldownSec = 2.5;
    this.drsSamplesMs.length = 0;

    const stormActive =
      config.variant === 'storm' ||
      lighting.weather.includes('storm') ||
      lighting.weather.includes('gale');
    this.stormIntensity = stormActive ? (route.id === 'in_thar_monsoon' ? 1.0 : 0.72) : 0.08;
    this.audio.setStormIntensity(this.stormIntensity);
    this.audio.setVehicleAudioIdle(false);
    this.audio.setPaused(false);

    const musicSlot = eventDef?.musicSlot ?? getMusicSlotForVariant(route, config.variant);
    this.audio.playRaceMusic(musicSlot);

    this.ui.setLoadingProgress(0.75, 'SPAWNING WAR RIGS...');
    const spline = world.spline;
    this.dynamicState = createTrackDynamicState(TIER_PICKUP_SCRAP[route.tier]);
    for (const p of spline.pickups) {
      this.pickupVisCache.set(p.id, true);
    }

    // Spawn player
    const playerId = this.save.garage.selectedVehicleId;
    const playerSpec = getUpgradedVehicleSpec(
      playerId,
      this.save.garage.upgrades[playerId] ?? ZERO_UPGRADES,
    );
    const totalGrid = config.isConvoy
      ? 4
      : config.mode === 'time_trial' || config.mode === 'free_roam'
        ? 1
        : Math.max(2, Math.min(8, config.aiCount + 1));
    const playerGridIdx = totalGrid - 1;
    const startOffsetForSlot = (idx: number): { s: number; d: number } => {
      if (config.isConvoy) {
        if (idx === 0) return { s: 46, d: 0 };
        if (idx === 1) return { s: 34, d: -5.4 };
        if (idx === 2) return { s: 34, d: 5.4 };
        return { s: 12, d: 0 };
      }
      const row = Math.floor(idx / 2);
      const col = idx % 2 === 0 ? -1 : 1;
      const s = totalGrid === 1 ? 0 : spline.totalLength - 8 - row * 10;
      const d = totalGrid === 1 ? 0 : col * 3.8;
      return { s, d };
    };

    const pSlot = startOffsetForSlot(playerGridIdx);
    const playerPaint = this.save.garage.paintChoices[playerId] ?? DEFAULT_PAINT_CHOICES[playerId];
    const playerUpgrades = this.save.garage.upgrades[playerId] ?? ZERO_UPGRADES;
    const playerState = createVehicleState('player', playerSpec, spline, pSlot.s, pSlot.d, true, false);
    const playerMesh = createVehicleMesh(playerId, {
      spec: playerSpec,
      paintHex: playerPaint,
      colorblindMode: this.save.settings.colorblindMode,
    });
    playerMesh.setUpgradeVisuals(playerUpgrades);
    const darkLighting = Boolean(lighting.ambientHeadlights || config.variant === 'storm');
    playerMesh.setHeadlightsIntensity(darkLighting ? 2.1 : 0.75);
    this.renderEngine.scene.add(playerMesh.root);

    this.activeWarlordDef = getWarlordForRoute(route.id);

    this.playerRacer = {
      id: 'player',
      name: this.save.profile.callsign,
      specId: playerId,
      spec: playerSpec,
      state: playerState,
      mesh: playerMesh,
      ai: null,
      isBoss: false,
      eliminated: false,
      prevWheelWorld: [vec3Create(), vec3Create(), vec3Create(), vec3Create()],
      prevGear: 1,
      lastLapStartSec: 0,
      bestLapSec: null,
      lastCompletedLap: 0,
      wreckedOnce: false,
      cleanSectors: 0,
      sectorWallDamage: 0,
      lastSectorIdx: 0,
    };
    this.racers = [this.playerRacer];

    // Spawn AI rivals (or Convoy Boss + 2 Guard escorts!)
    const escortIds: string[] = [];
    if (totalGrid > 1) {
      let rivalCounter = 0;
      for (let slotIdx = 0; slotIdx < totalGrid; slotIdx++) {
        if (slotIdx === playerGridIdx) continue;
        const isConvoyBoss = Boolean(config.isConvoy && slotIdx === 0);
        const isBoss =
          isConvoyBoss ||
          Boolean((eventDef?.isWarlord || eventDef?.isMiniBoss) && slotIdx === 0);
        const specId: VehicleId = isConvoyBoss
          ? 'wasteland_behemoth'
          : isBoss && eventDef?.bossVehicleId
            ? eventDef.bossVehicleId
            : config.isConvoy
              ? (slotIdx === 1 ? 'twin_axle_muscle' : 'dune_ripper')
              : ALL_VEHICLE_IDS[(rivalCounter + route.tier) % ALL_VEHICLE_IDS.length]!;
        const aiUpgrades = makeTierUpgrades(route.tier, isBoss);
        const spec = getUpgradedVehicleSpec(specId, aiUpgrades);
        const slot = startOffsetForSlot(slotIdx);
        const rId = `ai_${rivalCounter + 1}`;
        if (config.isConvoy && !isConvoyBoss) escortIds.push(rId);
        const rState = createVehicleState(rId, spec, spline, slot.s, slot.d, false, isBoss);
        const rPaint = isBoss ? '#5c1810' : DEFAULT_PAINT_CHOICES[specId];
        const rMesh = createVehicleMesh(specId, {
          spec,
          paintHex: rPaint,
          colorblindMode: this.save.settings.colorblindMode,
        });
        rMesh.setUpgradeVisuals(aiUpgrades);
        if (isConvoyBoss) rMesh.setConvoyMode(true);
        rMesh.setHeadlightsIntensity(darkLighting ? 1.8 : 0.65);
        this.renderEngine.scene.add(rMesh.root);

        this.racers.push({
          id: rId,
          name: isConvoyBoss
            ? `${this.activeWarlordDef.name} CONVOY`
            : isBoss && eventDef?.bossName
              ? eventDef.bossName.toUpperCase()
              : isBoss
                ? this.activeWarlordDef.name
                : RIVAL_NAMES[rivalCounter % RIVAL_NAMES.length]!,
          specId,
          spec,
          state: rState,
          mesh: rMesh,
          ai: createAIDriverState(1337 + slotIdx * 97 + route.tier * 31, slotIdx === 1 ? -0.25 : 0.25, isBoss),
          isBoss,
          eliminated: false,
          prevWheelWorld: [vec3Create(), vec3Create(), vec3Create(), vec3Create()],
          prevGear: 1,
          lastLapStartSec: 0,
          bestLapSec: null,
          lastCompletedLap: 0,
          wreckedOnce: false,
          cleanSectors: 0,
          sectorWallDamage: 0,
          lastSectorIdx: 0,
        });
        rivalCounter++;
      }
    }

    if (config.isConvoy) {
      const bossRacer = this.racers.find((r) => r.isBoss);
      if (bossRacer) {
        this.convoyState = createConvoyState(bossRacer.id, escortIds);
      }
    }

    // Time trial ghost setup
    if (config.mode === 'time_trial') {
      this.ghostRecorder = new GhostRecorder(route.id, playerId);
      if (config.ghostEnabled) {
        const rec = this.save.timeTrials[route.id];
        if (rec?.ghostBase64) {
          this.playbackGhost = decodeGhostFromBase64(rec.ghostBase64, route.id, rec.vehicleId);
        }
        if (!this.playbackGhost) {
          const silverTarget =
            (ROUTE_TARGET_LAP_TIMES[route.id] ?? 80) * laps * SCORING_PARAMS.silverTimeRatio;
          this.playbackGhost = createSyntheticTargetGhost(spline, playerId, laps, silverTarget);
        }
        this.ghostMesh = createVehicleMesh(this.playbackGhost.vehicleId, {
          colorblindMode: this.save.settings.colorblindMode,
        });
        this.ghostMesh.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              m.transparent = true;
              m.opacity = 0.34;
              m.depthWrite = false;
            }
          }
        });
        this.renderEngine.scene.add(this.ghostMesh.root);
      }
    }

    // Minimap track binding
    this.ui.setMinimapTrack({
      totalLength: spline.totalLength,
      sampleAtS: (s) => spline.sampleAtS(s),
      ramps: spline.ramps.map((r) => ({ s: r.s, lateralOffset: r.lateralOffset, widthM: r.widthM })),
      boostPads: spline.boostPads.map((b) => ({ s: b.s, lateralOffset: b.lateralOffset, widthM: b.widthM })),
      pickups: spline.pickups.map((p) => ({
        id: p.id,
        type: p.type === 'repair' ? 'repair' : 'scrap',
        s: p.s,
        lateralOffset: p.lateralOffset,
      })),
      hazards: spline.hazards.map((h) => ({
        type: h.type,
        s: h.s,
        lateralOffset: h.lateralOffset,
        radiusM: h.radiusM,
      })),
    });

    // Reset race counters
    this.raceClockSec = 0;
    this.countdownTimerSec = config.mode === 'free_roam' ? 0 : 2.6;
    this.lastCountdownInt = 4;
    this.launchTracker = createLaunchTracker();
    this.finishDelayTimerSec = 0;
    this.eliminationTimerSec =
      eventDef?.format === 'elimination' ? (eventDef.eliminationGraceSec ?? 45) : null;
    this.eliminatedCount = 0;
    this.rewardsGrantedForRace = false;
    this.hitLaunchBoost = false;
    this.hitTier3Drift3s = false;
    this.hitAirTime2s = false;
    this.saltBlindAlpha = 0;
    this.sandstormFrac = 0;
    this.sandstormToastFired = false;
    this.dirtyTrickActive = null;
    this.dirtyTrickTimerSec = 0;
    this.harpoonState = createHarpoonState('player');
    this.accumulator = 0;
    this.cameraRig.setGarageMode(false);
    this.cameraRig.setMode(this.save.settings.cameraMode);
    this.cameraRig.resetSnap();
    this.syncVisualMeshes(1, 0.016);
    this.ui.setLoadingProgress(1.0, 'ENGINES HOT');

    if (config.mode === 'free_roam') {
      this.setState('RACING');
      this.pushToast('FREE ROAM', 'neutral', 2.5);
    } else if (config.isConvoy || eventDef?.isWarlord) {
      this.warlordIntroDef = this.activeWarlordDef;
      this.warlordIntroTimerSec = this.warlordIntroDurationSec;
      this.ui.setWarlordIntro(this.warlordIntroDef);
      this.audio.playWarDrums();
      this.setState('WARLORD_INTRO');
    } else {
      this.setState('COUNTDOWN');
      this.audio.setMusicDucking('countdown', 0.45);
    }
  }

  private finishWarlordIntro(): void {
    this.warlordIntroTimerSec = 0;
    this.warlordIntroDef = null;
    this.ui.setWarlordIntro(null);
    this.cameraRig.resetSnap();
    this.input.clearBuffers();
    this.setState('COUNTDOWN');
    this.audio.setMusicDucking('countdown', 0.45);
  }

  private enterPause(): void {
    if (this.state !== 'RACING' && this.state !== 'COUNTDOWN' && this.state !== 'WRECKED_RESPAWN') return;
    this.audio.setPaused(true);
    this.setState('PAUSED');
  }

  private resumeRace(): void {
    if (this.state !== 'PAUSED' && this.state !== 'SETTINGS') return;
    if (!this.world) return;
    this.audio.setPaused(false);
    this.lastFrameMs = performance.now();
    this.setState(this.countdownTimerSec > 0 ? 'COUNTDOWN' : 'RACING');
  }

  private pushToast(text: string, tone: HudToast['tone'], ttlSec = 2.6): void {
    this.toasts.unshift({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      tone,
      ttlSec,
    });
    if (this.toasts.length > 4) this.toasts.length = 4;
  }

  private computeRacerPosition(target: RacerEntity): number {
    let rank = 1;
    const tProg = target.state.lapProgress;
    for (const r of this.racers) {
      if (r === target || r.eliminated) continue;
      if (r.state.lapProgress > tProg) rank++;
    }
    return rank;
  }

  private getDifficulty(): DifficultyId {
    return this.activeRaceConfig?.difficulty ?? this.save.settings.difficulty;
  }

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.loop);

    const unclampedDt = Math.max(0.0001, (nowMs - this.lastFrameMs) / 1000);
    const rawDt = clamp(unclampedDt, 0, MAX_FRAME_DT);
    this.lastFrameMs = nowMs;
    this.elapsedSec += rawDt;

    // Unclamped EMA FPS tracking + Dynamic Resolution Scaling (DRS)
    if (unclampedDt < 10) {
      const safeDt = Math.max(1 / 240, unclampedDt);
      this.lastRawFrameMs = safeDt * 1000;
      const instFps = 1 / safeDt;
      this.fpsEma = this.fpsEma === 0 ? instFps : this.fpsEma * 0.82 + instFps * 0.18;
      this.currentFps = Math.max(1, Math.round(this.fpsEma));
      this.updateDynamicResolution(unclampedDt, this.lastRawFrameMs);
    }
    updateSharedTime(this.elapsedSec);

    // Track playtime & periodic flush
    this.save.profile.playTimeSec += rawDt;
    if (this.elapsedSec - this.lastSavePlaytimeFlushSec >= 30) {
      this.lastSavePlaytimeFlushSec = this.elapsedSec;
      persistSave(this.save);
    }

    // Global input polling
    const inputSnap = this.input.poll(rawDt);
    if (this.input.consumeAction('muteToggle')) {
      const muted = this.audio.toggleMute();
      this.save.settings.muted = muted;
      persistSave(this.save);
      this.ui.setSaveData(this.save);
    }

    if (this.isMenuShowcaseState() && !this.world) {
      this.stepMenuShowcase(rawDt);
      this.renderCurrentFrame(rawDt * 1000);
      return;
    }

    if (!this.world || !this.playerRacer) {
      this.renderCurrentFrame(rawDt * 1000);
      return;
    }

    // Race input edge actions
    if (this.input.consumeAction('pause')) {
      if (this.state === 'PAUSED') this.resumeRace();
      else if (this.state === 'RACING' || this.state === 'COUNTDOWN') this.enterPause();
    }
    if (this.input.consumeAction('cycleCamera')) {
      const mode = this.cameraRig.cycleMode();
      this.save.settings.cameraMode = mode;
      persistSave(this.save);
      this.pushToast(`CAM: ${mode.toUpperCase()}`, 'neutral', 1.5);
    }
    if (this.input.consumeAction('resetCar') && this.state === 'RACING') {
      resetVehicleToTrack(
        this.playerRacer.state,
        this.playerRacer.spec,
        this.world.spline,
        this.playerRacer.state.projection.s,
        0,
        COMBAT_PARAMS.respawnSpeedMs,
      );
      this.playerRacer.state.respawnShieldTimer = 1.5;
      this.cameraRig.resetSnap();
    }

    if (this.state === 'PAUSED' || this.state === 'RESULTS' || this.state === 'SETTINGS') {
      this.renderCurrentFrame(rawDt * 1000);
      return;
    }

    // Warlord entrance cinematic slam (skippable via Space / Enter / A)
    if (this.state === 'WARLORD_INTRO') {
      this.warlordIntroTimerSec -= rawDt;
      const boss = this.racers.find((r) => r.isBoss);
      if (boss) {
        quatGetForward(this._fwd, boss.state.quat);
        const prog = clamp01(1 - this.warlordIntroTimerSec / this.warlordIntroDurationSec);
        this.cameraRig.setWarlordIntroFocus(boss.state.pos, this._fwd, prog, rawDt);
      }
      this._camPosThree.copy(this.renderEngine.camera.position);
      this.world.update(rawDt, this._camPosThree);
      if (this.input.consumeAction('skipIntro') || this.warlordIntroTimerSec <= 0) {
        this.finishWarlordIntro();
      }
      this.renderCurrentFrame(rawDt * 1000);
      return;
    }

    // Hitstop & takedown slow-motion cue
    const cue = this.cameraRig.consumeTimeCue(rawDt);
    const simScale = this.state === 'FINISH_SEQUENCE' ? 0.55 : cue.timeScale;

    if (!cue.hitstopFrozen) {
      if (this.state === 'COUNTDOWN') {
        this.stepCountdown(rawDt, inputSnap);
      } else if (this.state === 'RACING' || this.state === 'WRECKED_RESPAWN') {
        this.raceClockSec += rawDt * simScale;
        this.stepElimination(rawDt * simScale);
        this.saltBlindAlpha = Math.max(0, this.saltBlindAlpha - rawDt * 0.42);
        if (this.dirtyTrickTimerSec > 0) {
          this.dirtyTrickTimerSec -= rawDt;
          if (this.dirtyTrickTimerSec <= 0) this.dirtyTrickActive = null;
        }
        const totalLapsNow = this.activeRaceConfig?.eventId
          ? (getCampaignEventById(this.activeRaceConfig.eventId)?.laps ?? 3)
          : (this.activeRaceConfig?.laps ?? 3);
        if (totalLapsNow >= 2 && this.playerRacer.state.lap >= totalLapsNow) {
          this.sandstormFrac = Math.min(1, this.sandstormFrac + rawDt / 12.0);
          if (!this.sandstormToastFired) {
            this.sandstormToastFired = true;
            this.pushToast('LAST LAP · SANDSTORM', 'ember', 3.0);
          }
          this.world.setSandstormProgress(this.sandstormFrac);
          this.audio.setStormIntensity(Math.max(this.stormIntensity, this.sandstormFrac));
        }
      } else if (this.state === 'FINISH_SEQUENCE') {
        this.finishDelayTimerSec -= rawDt;
        if (this.finishDelayTimerSec <= 0) {
          this.finalizeRaceResults();
          this.renderCurrentFrame(rawDt * 1000);
          return;
        }
      }

      // Fixed 120 Hz physics accumulator
      this.accumulator += rawDt * simScale;
      let steps = 0;
      const shuntL = this.input.consumeAction('shuntLeft');
      const shuntR = this.input.consumeAction('shuntRight');
      const fireHarpoon = this.input.consumeAction('harpoon');
      while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
        this.fixedStep(
          FIXED_DT,
          inputSnap,
          steps === 0 ? shuntL : false,
          steps === 0 ? shuntR : false,
          steps === 0 ? fireHarpoon : false,
        );
        this.accumulator -= FIXED_DT;
        steps++;
      }
      if (steps >= MAX_SUBSTEPS) this.accumulator = 0;
    }

    const alpha = clamp01(this.accumulator / FIXED_DT);
    this.processCombatEvents();
    this.syncVisualMeshes(alpha, rawDt);
    this.syncPickupsVisibility();
    this.updateCameraAndEnvironment(rawDt, inputSnap.lookBack);
    this.updateAudio(inputSnap);

    // Ghost recording & playback
    if (this.state === 'RACING' && this.ghostRecorder && this.playerRacer) {
      this.ghostRecorder.record(this.raceClockSec, this.playerRacer.state.pos, this.playerRacer.state.quat);
    }
    this.updateGhostPlayback();

    // Toast aging
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const t = this.toasts[i]!;
      t.ttlSec -= rawDt;
      if (t.ttlSec <= 0) this.toasts.splice(i, 1);
    }

    // Check player wreck state label
    if (this.playerRacer.state.wreckTimer > 0 && this.state === 'RACING') {
      this.setState('WRECKED_RESPAWN');
    } else if (this.playerRacer.state.wreckTimer <= 0 && this.state === 'WRECKED_RESPAWN') {
      this.setState('RACING');
    }

    // Throttled HUD sync (~60 Hz max)
    if (nowMs - this.lastUiSyncMs >= 16) {
      this.lastUiSyncMs = nowMs;
      this.pushHudSnapshot();
    }

    this.renderCurrentFrame(rawDt * 1000);
  };

  private updateDynamicResolution(unclampedDt: number, frameMs: number): void {
    this.drsCooldownSec = Math.max(0, this.drsCooldownSec - unclampedDt);
    if (frameMs > 1500) return;
    this.drsSamplesMs.push(frameMs);
    if (this.drsSamplesMs.length > 45) this.drsSamplesMs.shift();
    if (this.drsSamplesMs.length < 30 || this.drsCooldownSec > 0) return;

    const sorted = this.drsSamplesMs.slice().sort((a, b) => a - b);
    const medianMs = sorted[Math.floor(sorted.length * 0.5)] ?? 16.67;
    const medianFps = 1000 / Math.max(1, medianMs);
    if (medianFps < 48 && this.drsIndex < this.drsSteps.length - 1) {
      this.drsIndex++;
      this.drsCooldownSec = 1.6;
      this.drsSamplesMs.length = 0;
      this.renderEngine.setDynamicRenderScale(this.drsSteps[this.drsIndex]!);
    } else if (medianFps > 58 && this.drsIndex > 0) {
      this.drsIndex--;
      this.drsCooldownSec = 2.0;
      this.drsSamplesMs.length = 0;
      this.renderEngine.setDynamicRenderScale(this.drsSteps[this.drsIndex]!);
    }
  }

  private renderCurrentFrame(frameDeltaMs: number): void {
    this.renderFrameCount++;
    const water = this.world?.waterSystem ?? null;
    this.renderEngine.renderFrame(
      this.renderEngine.scene,
      this.renderEngine.camera,
      frameDeltaMs,
      water
        ? () => {
            water.updateReflection(
              this.renderEngine.renderer,
              this.renderEngine.scene,
              this.renderEngine.camera,
              this.renderFrameCount,
              this.save.settings.graphicsPreset,
            );
          }
        : undefined,
    );
  }

  private stepMenuShowcase(dt: number): void {
    if (this.garageStage) {
      this.garageStage.update(dt, this.elapsedSec);
    }
    if (this.garageVehicle) {
      const rev = this.state === 'GARAGE' ? 1400 + Math.sin(this.elapsedSec * 1.4) * 350 : 1050;
      this.garageVehicle.updateVisuals(dt, {
        steerAngle: this.state === 'GARAGE' ? Math.sin(this.elapsedSec * 0.4) * 0.14 : 0,
        wheelSpinRad: [0, 0, 0, 0],
        wheelCompression: [0.06, 0.06, 0.06, 0.06],
        rpm: rev,
        redlineRpm: 7200,
        throttle: 0.15,
        hpRatio: 1.0,
        elapsedSec: this.elapsedSec,
      });
    }
    this.cameraRig.updateGarage(
      dt,
      0,
      0.85,
      0,
      this.state === 'GARAGE' ? 0.08 : 0.22,
    );
  }

  private stepCountdown(dt: number, input: VehicleControlInput): void {
    this.countdownTimerSec -= dt;
    const val =
      this.countdownTimerSec > 1.8
        ? 3
        : this.countdownTimerSec > 1.0
          ? 2
          : this.countdownTimerSec > 0.2
            ? 1
            : 0;
    if (val !== this.lastCountdownInt && val >= 0) {
      this.lastCountdownInt = val;
      this.audio.playCountdownBeep(val === 0);
      if (val === 0) {
        this.audio.playStinger('countdown_go');
      }
    }
    if (this.countdownTimerSec > 0) {
      updateLaunchTracker(this.launchTracker, input.throttle, this.countdownTimerSec);
    }
    if (this.countdownTimerSec <= 0) {
      this.countdownTimerSec = 0;
      this.setState('RACING');
      this.audio.setMusicDucking('countdown', null);
      if (
        this.playerRacer &&
        evaluateLaunchBoostFromTracker(this.launchTracker, input.throttle, 0.75)
      ) {
        applyLaunchBoost(this.playerRacer.state, this.playerRacer.spec, this.combatEvents);
        this.hitLaunchBoost = true;
        this.pushToast('LAUNCH BOOST!', 'ember', 2.0);
      }
    }
  }

  private stepElimination(dt: number): void {
    if (this.eliminationTimerSec === null || !this.activeRaceConfig) return;
    const eventDef = this.activeRaceConfig.eventId
      ? getCampaignEventById(this.activeRaceConfig.eventId)
      : undefined;
    if (!eventDef || eventDef.format !== 'elimination') return;

    this.eliminationTimerSec -= dt;
    if (this.eliminationTimerSec <= 0) {
      const alive = this.racers.filter((r) => !r.eliminated);
      if (alive.length > 1) {
        alive.sort((a, b) => a.state.lapProgress - b.state.lapProgress);
        const last = alive[0]!;
        last.eliminated = true;
        last.mesh.root.visible = false;
        this.eliminatedCount++;
        this.audio.playWreckExplosion();
        this.vfx.emitExplosion(last.state.pos, 1.15);
        this.pushToast(`${last.name} ELIMINATED`, last.state.isPlayer ? 'danger' : 'ember', 2.8);
        if (last.state.isPlayer) {
          this.enterFinishSequence(false);
          return;
        }
      }
      this.eliminationTimerSec = eventDef.eliminationIntervalSec ?? 32;
      if (this.racers.filter((r) => !r.eliminated).length <= 1) {
        this.enterFinishSequence(true);
      }
    }
  }

  private fixedStep(
    dt: number,
    playerInput: VehicleControlInput,
    shuntLeft: boolean,
    shuntRight: boolean,
    fireHarpoon: boolean,
  ): void {
    if (!this.world || !this.dynamicState || !this.activeRaceConfig || !this.playerRacer) return;
    const spline = this.world.spline;
    const eventDef = this.activeRaceConfig.eventId
      ? getCampaignEventById(this.activeRaceConfig.eventId)
      : undefined;
    const totalLaps = eventDef ? eventDef.laps : Math.max(1, this.activeRaceConfig.laps);
    const frozen = this.state === 'COUNTDOWN';
    const damageEnabled = this.activeRaceConfig.mode !== 'free_roam' && this.activeRaceConfig.mode !== 'time_trial';
    const diff = this.getDifficulty();
    const convoyBoss = this.convoyState
      ? (this.racers.find((x) => x.id === this.convoyState!.bossVehicleId)?.state ?? null)
      : null;

    tickTrackDynamicState(this.dynamicState, dt);

    const activeStates: VehicleRuntimeState[] = [];
    for (const r of this.racers) {
      if (r.eliminated) continue;
      if (this.state === 'RACING' && !r.state.isPlayer && r.state.wreckTimer > 0) {
        updateWreckAndRespawn(r.state, r.spec, spline, dt, this.combatEvents);
      }
      if (r.state.isPlayer) {
        updateWreckAndRespawn(r.state, r.spec, spline, dt, this.combatEvents);
      }

      if (!frozen && r.state.wreckTimer <= 0) {
        if (r.state.isPlayer) {
          if (shuntLeft) triggerSideShunt(r.state, r.spec, -1, this.combatEvents);
          if (shuntRight) triggerSideShunt(r.state, r.spec, 1, this.combatEvents);
        }
      }

      let ctrl: VehicleControlInput = ZERO_INPUT;
      let paceMult = 1.0;
      if (r.state.isPlayer) {
        ctrl = this.state === 'FINISH_SEQUENCE' ? ZERO_INPUT : playerInput;
      } else if (r.ai && !frozen && r.state.wreckTimer <= 0) {
        const isCBoss = Boolean(this.convoyState && r.id === this.convoyState.bossVehicleId);
        const isCEscort = Boolean(this.convoyState && this.convoyState.escortIds.includes(r.id));
        ctrl = computeAIControl(
          r.state,
          r.spec,
          spline,
          this.racers.map((x) => x.state),
          diff,
          this.playerRacer.state.lapProgress,
          dt,
          r.ai,
          {
            eventFormat: this.activeRaceConfig.isConvoy ? 'convoy' : (eventDef?.format ?? 'circuit'),
            isFinalLap: r.state.lap >= totalLaps,
            totalLaps,
            isConvoyBoss: isCBoss,
            isConvoyEscort: isCEscort,
            convoyBossState: convoyBoss,
            warlordTrickType: r.isBoss ? this.activeWarlordDef?.trickType : undefined,
            events: this.combatEvents,
          },
        );
        if (ctrl.shuntLeft) triggerSideShunt(r.state, r.spec, -1, this.combatEvents);
        if (ctrl.shuntRight) triggerSideShunt(r.state, r.spec, 1, this.combatEvents);
        paceMult = computeRubberBandMult(
          r.state.lapProgress,
          this.playerRacer.state.lapProgress,
          diff,
        );
      }

      stepVehicle(r.state, r.spec, ctrl, spline, dt, {
        steeringAssist: this.save.settings.steeringAssist,
        dynamicState: this.dynamicState,
        events: this.combatEvents,
        damageEnabled,
        totalLaps,
        paceMultiplier: paceMult,
        frozen,
      });

      // Track lap & sector completion for player
      if (r.state.lap - 1 > r.lastCompletedLap && !r.state.raceFinished) {
        r.lastCompletedLap = r.state.lap - 1;
        if (r.state.isPlayer) {
          const lapDur = this.raceClockSec - r.lastLapStartSec;
          r.lastLapStartSec = this.raceClockSec;
          if (r.bestLapSec === null || lapDur < r.bestLapSec) r.bestLapSec = lapDur;
          const isFinal = r.state.lap === totalLaps;
          this.audio.playLapChime(isFinal);
          this.audio.playStinger('lap');
          this.pushToast(isFinal ? 'FINAL LAP!' : `LAP ${r.state.lap}/${totalLaps}`, 'ember', 2.4);
        }
      }
      if (r.state.isPlayer) {
        const sectorIdx = Math.floor((r.state.projection.s / Math.max(1, spline.totalLength)) * 3) % 3;
        if (sectorIdx !== r.lastSectorIdx) {
          if (r.sectorWallDamage <= SCORING_PARAMS.cleanSectorWallDmgLimit && this.raceClockSec > 5) {
            r.cleanSectors++;
            r.state.styleScore += SCORING_PARAMS.cleanSectorScore;
            this.pushToast(`CLEAN SECTOR +${SCORING_PARAMS.cleanSectorScore}`, 'good', 1.6);
          }
          r.sectorWallDamage = 0;
          r.lastSectorIdx = sectorIdx;
        }
        if (r.state.driftTier === 3 && r.state.driftTime >= 3.0) {
          this.hitTier3Drift3s = true;
        }
        if (r.state.airborneTime >= 2.0) {
          this.hitAirTime2s = true;
        }
      }

      if (r.state.wreckTimer > 0) r.wreckedOnce = true;

      if (
        r.state.isPlayer &&
        r.state.raceFinished &&
        this.state === 'RACING' &&
        this.activeRaceConfig.mode !== 'free_roam'
      ) {
        if (r.bestLapSec === null || this.raceClockSec - r.lastLapStartSec > 5) {
          const finalLapDur = this.raceClockSec - r.lastLapStartSec;
          if (finalLapDur > 5 && (r.bestLapSec === null || finalLapDur < r.bestLapSec)) {
            r.bestLapSec = finalLapDur;
          }
        }
        this.enterFinishSequence(true);
      }

      activeStates.push(r.state);
    }

    if (!frozen && activeStates.length > 1) {
      resolveVehicleCollisions(
        activeStates,
        (s) => this.racers.find((r) => r.state === s)!.spec,
        dt,
        this.combatEvents,
        damageEnabled,
      );
      updateDrafting(
        activeStates,
        (s) => this.racers.find((r) => r.state === s)!.spec,
        dt,
      );
      const harpoonInput: VehicleControlInput = {
        ...playerInput,
        harpoon: fireHarpoon,
      };
      updateHarpoonSystem(
        this.harpoonState,
        this.playerRacer.state,
        this.playerRacer.spec,
        harpoonInput,
        activeStates,
        (s) => this.racers.find((r) => r.state === s)!.spec,
        dt,
        this.combatEvents,
        this.convoyState,
      );
    }
  }

  private enterFinishSequence(completed: boolean): void {
    if (this.state === 'FINISH_SEQUENCE' || this.state === 'RESULTS') return;
    this.setState('FINISH_SEQUENCE');
    this.finishDelayTimerSec = 1.6;
    const pos = this.playerRacer ? this.computeRacerPosition(this.playerRacer) : 8;
    const won = completed && pos === 1;
    this.audio.setMusicDucking('finish', 0.45);
    this.audio.playStinger(won ? 'victory' : 'defeat');
    this.pushToast(won ? 'SCORCHLINE VICTORY!' : 'FINISH', won ? 'good' : 'neutral', 2.2);
  }

  private finalizeRaceResults(): void {
    if (!this.activeRaceConfig || !this.playerRacer || this.rewardsGrantedForRace) return;
    this.rewardsGrantedForRace = true;

    const cfg = this.activeRaceConfig;
    const route = getRouteDefinition(cfg.routeId);
    const eventDef = cfg.eventId ? getCampaignEventById(cfg.eventId) : undefined;
    const laps = eventDef ? eventDef.laps : Math.max(1, cfg.laps);
    const pos = this.computeRacerPosition(this.playerRacer);
    const finishTime = Math.max(1, this.playerRacer.state.finishTimeSec ?? this.raceClockSec);

    const input: RaceRewardInput = {
      mode: cfg.mode,
      eventId: cfg.eventId,
      routeId: cfg.routeId,
      variant: cfg.variant,
      tier: route.tier,
      laps,
      position: pos,
      totalRacers: this.racers.length,
      finishTimeSec: finishTime,
      bestLapTimeSec: this.playerRacer.bestLapSec,
      scrapPickupsCount: this.playerRacer.state.scrapPicked,
      takedowns: this.playerRacer.state.takedowns,
      styleScore: this.playerRacer.state.styleScore,
      cleanSectors: this.playerRacer.cleanSectors,
      difficulty: this.getDifficulty(),
      wreckedInRace: this.playerRacer.wreckedOnce,
      hitLaunchBoost: this.hitLaunchBoost,
      hitTier3Drift3s: this.hitTier3Drift3s,
      hitAirTime2s: this.hitAirTime2s,
    };

    const results = applyRaceRewardsToSave(this.save, input);

    // Save Time Trial Personal Best & Ghost
    if (cfg.mode === 'time_trial') {
      const prev = this.save.timeTrials[cfg.routeId];
      const medal = evaluateTimeMedal(cfg.routeId, laps, finishTime);
      if (!prev || finishTime < prev.bestTimeSec) {
        const ghostData = this.ghostRecorder?.finish(finishTime);
        const b64 = ghostData ? encodeGhostToBase64(ghostData) : '';
        this.save.timeTrials[cfg.routeId] = {
          routeId: cfg.routeId,
          bestTimeSec: finishTime,
          medal: prev && !isMedalHigher(medal, prev.medal) ? prev.medal : medal,
          vehicleId: this.playerRacer.specId,
          ghostBase64: b64,
          updatedAtIso: new Date().toISOString(),
        };
      }
    }

    persistSave(this.save);
    this.ui.setSaveData(this.save);
    this.ui.setRaceResults(results);
    this.audio.setMusicDucking('finish', null);
    this.audio.playMenuMusic(pos <= 3 ? 'victory' : 'defeat');
    this.setState('RESULTS');
  }

  private processCombatEvents(): void {
    if (this.combatEvents.length === 0) return;
    const player = this.playerRacer;

    for (let i = 0; i < this.combatEvents.length; i++) {
      const ev = this.combatEvents[i]!;
      const isPlayerActor = ev.actorId === 'player';
      const isPlayerTarget = ev.targetId === 'player';

      switch (ev.type) {
        case 'ram_hit': {
          this.vfx.emitSparks(ev.pos, ev.normal ?? { x: 0, y: 1, z: 0 }, clamp01(ev.intensity), Math.round(ev.intensity * 6));
          this.vfx.triggerFlashLight(ev.pos, 0xffaa44, 5.0 * ev.intensity, 0.14);
          if (isPlayerActor || isPlayerTarget) {
            this.cameraRig.addTrauma(clamp(0.18 + ev.intensity * 0.4, 0, 0.85));
            this.audio.playImpact(clamp01(ev.intensity), isPlayerActor);
            this.input.triggerRumble(ev.intensity * 0.7, ev.intensity * 0.4, 140);
            if (isPlayerTarget && player) {
              this.vfx.triggerDamageFlash(clamp01(ev.intensity), this.relativeAngleTo(player, ev.pos));
            }
          }
          break;
        }
        case 'wall_scrape': {
          this.vfx.emitSparks(ev.pos, ev.normal ?? { x: 0, y: 1, z: 0 }, clamp01(ev.intensity * 0.7), 1);
          if (isPlayerActor && player) {
            player.sectorWallDamage += ev.damage ?? 0;
            this.cameraRig.addTrauma(clamp(ev.intensity * 0.2, 0, 0.4));
            if (ev.intensity > 0.35) this.audio.playImpact(ev.intensity * 0.65, false);
          }
          break;
        }
        case 'takedown': {
          this.vfx.emitExplosion(ev.pos, 1.3);
          this.vfx.triggerFlashLight(ev.pos, 0xff6b1a, 14, 0.3);
          this.audio.playTakedown();
          this.audio.playStinger('takedown');
          this.audio.duckMusic(0.5, 1.1);
          this.cameraRig.triggerTakedown();
          this.input.triggerRumble(1.0, 0.8, 320);
          if (isPlayerActor) {
            this.pushToast('TAKEDOWN! +250', 'ember', 2.6);
          }
          break;
        }
        case 'wreck': {
          this.vfx.emitExplosion(ev.pos, 1.1);
          if (isPlayerActor) {
            this.audio.playWreckExplosion();
            this.cameraRig.addTrauma(0.9);
            this.pushToast('WRECKED!', 'danger', 1.8);
          }
          break;
        }
        case 'shunt': {
          if (isPlayerActor) {
            this.audio.playShunt();
            this.cameraRig.addTrauma(0.22);
          }
          break;
        }
        case 'pickup_scrap': {
          if (isPlayerActor) {
            this.audio.playScrapPickup();
            this.pushToast(`+${ev.scrapAwarded ?? 35} SCRAP`, 'good', 1.4);
          }
          break;
        }
        case 'pickup_repair': {
          if (isPlayerActor) {
            this.audio.playRepairPickup();
            this.pushToast('HULL REPAIRED', 'good', 1.5);
          }
          break;
        }
        case 'pickup_nitro':
        case 'boost_pad': {
          if (isPlayerActor) {
            this.audio.playBoostPad();
            this.cameraRig.addTrauma(0.18);
          }
          break;
        }
        case 'mine_hit':
        case 'rockslide_hit': {
          this.vfx.emitExplosion(ev.pos, 0.9);
          if (isPlayerActor && player) {
            this.audio.playWreckExplosion();
            this.cameraRig.addTrauma(0.75);
            this.vfx.triggerDamageFlash(0.85, 0);
            this.pushToast(ev.type === 'mine_hit' ? 'MINE HIT!' : 'ROCKSLIDE!', 'danger', 1.8);
          }
          break;
        }
        case 'landing_heavy': {
          this.vfx.emitSparks(ev.pos, { x: 0, y: 1, z: 0 }, clamp01(ev.intensity), 2);
          if (isPlayerActor) {
            this.cameraRig.addTrauma(clamp(ev.intensity * 0.45, 0, 0.65));
            this.audio.playImpact(ev.intensity * 0.5, false);
          }
          break;
        }
        case 'near_miss': {
          if (isPlayerActor) {
            this.pushToast(`NEAR MISS +${ev.scoreAwarded ?? 120}`, 'good', 1.3);
          }
          break;
        }
        case 'drift_bank': {
          if (isPlayerActor && (ev.scoreAwarded ?? 0) >= 60) {
            this.pushToast(`DRIFT +${ev.scoreAwarded}`, 'ember', 1.3);
          }
          break;
        }
        case 'airtime_bank': {
          if (isPlayerActor && (ev.scoreAwarded ?? 0) >= 40) {
            this.pushToast(`AIRTIME +${ev.scoreAwarded}`, 'good', 1.4);
          }
          break;
        }
        case 'harpoon_fire': {
          this.audio.playHarpoonFire();
          this.cameraRig.addTrauma(0.16);
          break;
        }
        case 'harpoon_rip': {
          this.audio.playHarpoonRip();
          this.vfx.emitExplosion(ev.pos, 0.9);
          this.vfx.emitSparks(ev.pos, { x: 0, y: 1, z: 0 }, 1.0, 6);
          this.cameraRig.addTrauma(0.55);
          this.input.triggerRumble(0.95, 0.7, 260);
          this.pushToast('RIP!', 'ember', 1.8);
          break;
        }
        case 'convoy_part_rip': {
          if (this.convoyState && ev.partId) {
            const boss = this.racers.find((r) => r.id === this.convoyState!.bossVehicleId);
            boss?.mesh.setConvoyPartDetached(ev.partId, true);
            this.pushToast(`${ev.partId.replace(/_/g, ' ').toUpperCase()} TORN OFF!`, 'ember', 2.4);
            if (this.convoyState.parts.every((p) => p.detached) && this.state === 'RACING') {
              this.enterFinishSequence(true);
            }
          }
          break;
        }
        case 'debris_spawn': {
          if (ev.debris && this.world) {
            this.world.spawnDebris(ev.debris);
          }
          break;
        }
        case 'dirty_trick': {
          if (ev.trickType) {
            this.dirtyTrickActive = ev.trickType;
            this.dirtyTrickTimerSec = 2.6;
            if (ev.trickType === 'salt_blind') {
              this.saltBlindAlpha = 1.0;
              this.pushToast('SALT BLIND!', 'danger', 2.0);
            } else if (ev.trickType === 'oil_slick') {
              this.pushToast('OIL DROP!', 'danger', 1.8);
            } else if (ev.trickType === 'flare_mines') {
              this.vfx.emitExplosion(ev.pos, 0.85);
              this.pushToast('FLARES!', 'danger', 1.8);
            } else if (ev.trickType === 'smoke_ram') {
              this.vfx.emitDamageSmoke(ev.pos, 0.15);
              this.pushToast('RAM INCOMING!', 'danger', 1.8);
            }
          }
          break;
        }
        case 'engine_cough': {
          if (isPlayerActor) {
            this.cameraRig.addTrauma(0.12);
          }
          break;
        }
        default:
          break;
      }
    }
    this.combatEvents.length = 0;
  }

  private relativeAngleTo(player: RacerEntity, targetPos: Vec3): number {
    quatGetForward(this._fwd, player.state.quat);
    quatGetRight(this._right, player.state.quat);
    const dx = targetPos.x - player.state.pos.x;
    const dz = targetPos.z - player.state.pos.z;
    const fwdDot = dx * this._fwd.x + dz * this._fwd.z;
    const rightDot = dx * this._right.x + dz * this._right.z;
    return Math.atan2(rightDot, fwdDot);
  }

  private syncVisualMeshes(alpha: number, dt: number): void {
    const isDark =
      this.activeRaceConfig?.variant === 'storm' ||
      Boolean(this.world && getLightingForVariant(this.world.route, this.activeRaceConfig!.variant).ambientHeadlights);

    for (const r of this.racers) {
      if (r.eliminated) continue;
      const st = r.state;
      vec3Lerp(this._pos, st.prevPos, st.pos, alpha);
      quatSlerp(this._quat, st.prevQuat, st.quat, alpha);

      r.mesh.root.position.set(this._pos.x, this._pos.y - r.spec.cgHeightM, this._pos.z);
      r.mesh.root.quaternion.set(this._quat[0], this._quat[1], this._quat[2], this._quat[3]);

      const speedMs = Math.hypot(st.vel.x, st.vel.z);
      const hpRatio = clamp01(st.hp / Math.max(1, st.maxHp));
      r.mesh.setDamageLevel(hpRatio);
      r.mesh.setShieldActive(st.respawnShieldTimer > 0, this.elapsedSec);
      r.mesh.updateVisuals(dt, {
        steerAngle: st.steerAngle,
        wheelSpinRad: st.wheelSpinRad,
        wheelCompression: st.wheelCompression,
        rpm: st.rpm,
        redlineRpm: r.spec.redlineRpm,
        throttle: speedMs > 1 ? 0.8 : 0.2,
        brake: this.input.peek().brake * (r.state.isPlayer ? 1 : 0),
        speedMs,
        nitroActive: st.nitroActive,
        nitroHeat: st.nitroHeat,
        hpRatio,
        shieldActive: st.respawnShieldTimer > 0,
        surface: st.surfaceUnderWheel[0],
        elapsedSec: this.elapsedSec,
      });

      // VFX emission
      if (st.wreckTimer <= 0) {
        quatGetForward(this._fwd, this._quat);
        quatGetRight(this._right, this._quat);
        quatGetUp(this._up, this._quat);
        vec3Set(this._back, -this._fwd.x, -this._fwd.y, -this._fwd.z);

        // Tire dust + skid marks
        for (let w = 0; w < 4; w++) {
          const anchor = r.mesh.wheelAnchors[w];
          if (!anchor) continue;
          this._wheelWorldTmp.copy(anchor).applyQuaternion(r.mesh.root.quaternion).add(r.mesh.root.position);
          const grounded = st.wheelGrounded[w] ?? false;
          const slip = st.wheelSlip[w] ?? 0;
          const surf: SurfaceId = st.surfaceUnderWheel[w] ?? 'cracked_asphalt';

          if (grounded && (speedMs > 8 || slip > 0.28)) {
            this._wheelVfx.pos.x = this._wheelWorldTmp.x;
            this._wheelVfx.pos.y = this._wheelWorldTmp.y - r.spec.wheelRadiusM * 0.8;
            this._wheelVfx.pos.z = this._wheelWorldTmp.z;
            vec3Set(this._wheelVfx.normal, st.projection.sample.up.x, st.projection.sample.up.y, st.projection.sample.up.z);
            this._wheelVfx.forward = this._fwd;
            this._wheelVfx.right = this._right;
            this._wheelVfx.grounded = true;
            this._wheelVfx.slip = slip;
            this._wheelVfx.surface = surf;

            if (w >= 2 || slip > 0.35) {
              this.vfx.emitWheelDust(this._wheelVfx, speedMs, slip > 0.45 ? 2 : 1);
            }
            if (slip > 0.35 || st.driftTier > 0) {
              const prevW = r.prevWheelWorld[w]!;
              const ddx = this._wheelVfx.pos.x - prevW.x;
              const ddy = this._wheelVfx.pos.y - prevW.y;
              const ddz = this._wheelVfx.pos.z - prevW.z;
              if (ddx * ddx + ddy * ddy + ddz * ddz < 25) {
                this.vfx.stampSkidSegment(this._wheelVfx, prevW, clamp01(slip));
              }
            }
          }
          vec3Set(
            r.prevWheelWorld[w]!,
            this._wheelWorldTmp.x,
            this._wheelWorldTmp.y - r.spec.wheelRadiusM * 0.8,
            this._wheelWorldTmp.z,
          );
        }

        // Nitro flames & backfire shift pops
        if (st.nitroActive || st.gear !== r.prevGear) {
          for (const ex of r.mesh.exhaustAnchors) {
            this._anchorWorldTmp.copy(ex).applyQuaternion(r.mesh.root.quaternion).add(r.mesh.root.position);
            const exPos = { x: this._anchorWorldTmp.x, y: this._anchorWorldTmp.y, z: this._anchorWorldTmp.z };
            if (st.nitroActive) this.vfx.emitNitroFlame(exPos, this._back, 1.0);
            if (st.gear > r.prevGear && speedMs > 8) this.vfx.emitBackfirePop(exPos, this._back);
          }
        }
        r.prevGear = st.gear;

        // Progressive engine damage smoke/fire (< 65% ARMOR!)
        if (hpRatio < 0.65) {
          r.mesh.getHoodSmokeAnchor(this._anchorWorldTmp);
          this.vfx.emitDamageSmoke(
            { x: this._anchorWorldTmp.x, y: this._anchorWorldTmp.y, z: this._anchorWorldTmp.z },
            hpRatio,
          );
        }

        if (r.state.isPlayer && isDark) {
          this.renderEngine.updatePlayerHeadlights(this._pos, this._fwd, this._right);
        }
      }
    }

    // Update taut Harpoon chain tether cable in 3D space
    if (this.playerRacer && this.harpoonState.active) {
      const anchors = getHarpoonAnchorPositions(
        this.harpoonState,
        this.playerRacer.state,
        this.racers.map((r) => r.state),
        this.convoyState,
      );
      if (anchors) {
        this.vfx.updateHarpoonCable(true, anchors.start, anchors.end, this.harpoonState.tension);
      } else {
        this.vfx.updateHarpoonCable(false, this._pos, this._pos, 0);
      }
    } else {
      this.vfx.updateHarpoonCable(false, this._pos, this._pos, 0);
    }
  }

  private syncPickupsVisibility(): void {
    if (!this.world || !this.dynamicState) return;
    for (const p of this.world.spline.pickups) {
      const visible = !this.dynamicState.pickupCooldowns.has(p.id);
      if (this.pickupVisCache.get(p.id) !== visible) {
        this.pickupVisCache.set(p.id, visible);
        this.world.setPickupVisible(p.id, visible);
      }
    }
  }

  private updateCameraAndEnvironment(dt: number, lookBack: boolean): void {
    if (!this.playerRacer || !this.world) return;
    const st = this.playerRacer.state;
    const speedMs = Math.hypot(st.vel.x, st.vel.z);

    this.cameraRig.updateRace(
      dt,
      {
        pos: st.pos,
        vel: st.vel,
        quat: st.quat,
        speedMs,
        nitroActive: st.nitroActive,
        braking: this.input.peek().brake > 0.35,
        airborneTime: st.airborneTime,
        track: this.world.spline,
        hintS: st.projection.s,
      },
      lookBack,
    );

    // Shadow follow & dynamic fog/dust blind
    quatGetForward(this._fwd, st.quat);
    this.renderEngine.updateShadowFollow(st.pos, this._fwd);

    const stormPulse = this.stormIntensity > 0.35 ? 1.0 + 0.35 * Math.sin(this.elapsedSec * 0.45) : 1.0;
    this.renderEngine.setStormFogScale(this.baseFogDensity, stormPulse);
    if (this.stormIntensity > 0.35) {
      const fogNow = this.baseFogDensity * stormPulse;
      updateSharedAtmosphere(
        { x: this._sunDirThree.x, y: this._sunDirThree.y, z: this._sunDirThree.z },
        this.activeRimColorHex,
        this.activeRimStrength,
        this.activeFogColorHex,
        fogNow,
        this.activeSunColorHex,
      );
      this.world.syncAtmosphere(
        this._sunDirThree,
        this.activeFogColorHex,
        fogNow,
        this.activeSunColorHex,
      );
    }
    const rivalWake = this.racers.some(
      (r) => !r.state.isPlayer && !r.eliminated && vec3Dist(r.state.pos, st.pos) < 16 && r.state.lapProgress > st.lapProgress,
    );
    this.vfx.setDustBlindTarget(
      clamp01((this.stormIntensity > 0.5 ? 0.38 : 0) + (rivalWake ? 0.22 : 0)),
    );
    this.vfx.update(dt, speedMs, st.nitroActive);

    this._camPosThree.copy(this.renderEngine.camera.position);
    this._shadowPosThree.set(st.pos.x, st.pos.y, st.pos.z);
    this.world.update(dt, this._camPosThree, this._shadowPosThree);
  }

  private updateAudio(input: VehicleControlInput): void {
    if (!this.playerRacer) return;
    const st = this.playerRacer.state;
    const speedMs = Math.hypot(st.vel.x, st.vel.z);
    const maxSlip = Math.max(
      st.wheelSlip[0],
      st.wheelSlip[1],
      st.wheelSlip[2],
      st.wheelSlip[3],
    );
    const grounded =
      st.wheelGrounded[0] || st.wheelGrounded[1] || st.wheelGrounded[2] || st.wheelGrounded[3];
    this.audio.updateVehicleAudio(
      st.rpm,
      this.playerRacer.spec.redlineRpm,
      input.throttle,
      speedMs,
      st.turboSpool,
      st.nitroActive,
      st.nitroOverheated,
      st.gear,
      maxSlip,
      st.surfaceUnderWheel[2] ?? 'cracked_asphalt',
      !grounded,
      this.state === 'PAUSED' ? 0.1 : 1.0,
      isVehicleEngineCoughing(st),
    );
    this.audio.setHarpoonTension(this.harpoonState.active ? this.harpoonState.tension : 0);
    if (input.horn) {
      this.audio.playHorn();
    }
  }

  private updateGhostPlayback(): void {
    if (!this.ghostMesh || !this.playbackGhost) return;
    const sample = sampleGhostAtTime(this.playbackGhost, this.raceClockSec, this._ghostSample);
    this.ghostMesh.root.position.set(sample.x, sample.y, sample.z);
    quatFromYawPitchRoll(this._quat, sample.yawRad, 0, 0);
    this.ghostMesh.root.quaternion.set(this._quat[0], this._quat[1], this._quat[2], this._quat[3]);
    this.ghostMesh.root.visible = this.raceClockSec <= this.playbackGhost.totalTimeSec + 1;
  }

  private pushHudSnapshot(): void {
    if (!this.playerRacer || !this.world || !this.activeRaceConfig) return;
    const st = this.playerRacer.state;
    const pos = this.computeRacerPosition(this.playerRacer);
    const boss = this.racers.find((r) => r.isBoss && !r.eliminated);
    const eventDef = this.activeRaceConfig.eventId
      ? getCampaignEventById(this.activeRaceConfig.eventId)
      : undefined;
    const totalLaps = eventDef ? eventDef.laps : Math.max(1, this.activeRaceConfig.laps);
    const fx = this.vfx.getScreenFxState();
    const speedMs = Math.hypot(st.vel.x, st.vel.z);

    const markers: HudRivalMarker[] = this.racers.map((r) => ({
      id: r.id,
      name: r.name,
      pos: r.state.pos,
      isPlayer: r.state.isPlayer,
      isBoss: r.isBoss,
      eliminated: r.eliminated,
      hpFrac: clamp01(r.state.hp / Math.max(1, r.state.maxHp)),
      racePos: this.computeRacerPosition(r),
      gapSec:
        Math.abs(r.state.lapProgress - st.lapProgress) /
        Math.max(15, speedMs),
    }));

    const countdownVal =
      this.state !== 'COUNTDOWN'
        ? -1
        : this.countdownTimerSec > 1.8
          ? 3
          : this.countdownTimerSec > 1.0
            ? 2
            : this.countdownTimerSec > 0.2
              ? 1
              : 0;

    // Screen-space projection for Harpoon lock reticle
    const harpoonHud: HarpoonState = { ...this.harpoonState };
    if (!harpoonHud.active && harpoonHud.lockedTargetId) {
      const targetRacer = this.racers.find((r) => r.id === harpoonHud.lockedTargetId);
      if (targetRacer) {
        if (this.convoyState && harpoonHud.lockedPartId) {
          targetRacer.mesh.getConvoyPartWorldAnchor(harpoonHud.lockedPartId, this._projTmp);
        } else {
          this._projTmp.copy(targetRacer.mesh.root.position);
          this._projTmp.y += 1.2;
        }
        this._projTmp.project(this.renderEngine.camera);
        if (this._projTmp.z < 1) {
          harpoonHud.lockedScreenX = (this._projTmp.x * 0.5 + 0.5) * window.innerWidth;
          harpoonHud.lockedScreenY = (-this._projTmp.y * 0.5 + 0.5) * window.innerHeight;
        }
      }
    }

    this.ui.renderHud({
      speedMs,
      rpm: st.rpm,
      redlineRpm: this.playerRacer.spec.redlineRpm,
      gear: st.gear,
      nitroFrac: clamp01(st.nitroFuel / Math.max(1, st.nitroMax)),
      nitroHeat: st.nitroHeat,
      nitroOverheated: st.nitroOverheated,
      nitroActive: st.nitroActive,
      hpFrac: clamp01(st.hp / Math.max(1, st.maxHp)),
      position: pos,
      totalRacers: this.racers.length,
      lap: Math.min(totalLaps, st.lap),
      totalLaps,
      raceTimeSec: this.raceClockSec,
      bestLapSec: this.playerRacer.bestLapSec,
      currentLapSec: Math.max(0, this.raceClockSec - this.playerRacer.lastLapStartSec),
      takedowns: st.takedowns,
      styleScore: st.styleScore,
      comboMult: st.comboMult,
      driftActive: st.driftTier > 0,
      driftTier: st.driftTier,
      wrongWay: st.wrongWay,
      countdownValue: countdownVal,
      eliminationTimerSec: this.eliminationTimerSec,
      eliminatedCount: this.eliminatedCount,
      damageFlash: fx.damageFlashAlpha,
      damageAngleRad: fx.damageFlashAngleRad,
      dustBlindFrac: Math.max(fx.dustBlindFactor, this.sandstormFrac * 0.55),
      shuntCooldownFrac: clamp01(st.shuntCooldown / Math.max(0.2, this.playerRacer.spec.shuntCooldownSec)),
      cameraMode: this.cameraRig.getMode(),
      routeName: this.world.route.name,
      region: this.world.route.region,
      activeEventLabel: this.activeRaceConfig.isConvoy
        ? 'HUNT CONVOY'
        : eventDef
          ? `${eventDef.id} · ${eventDef.variantLabel}`
          : `${this.activeRaceConfig.mode.toUpperCase()} · ${this.activeRaceConfig.variant.toUpperCase()}`,
      markers,
      toasts: this.toasts,
      draftFrac: st.draftAmount,
      scrapPicked: st.scrapPicked,
      bossHpFrac: boss ? clamp01(boss.state.hp / Math.max(1, boss.state.maxHp)) : null,
      bossName: boss?.name,
      shieldActive: st.respawnShieldTimer > 0,
      speedLinesIntensity: fx.speedLinesIntensity,
      nowPlaying: this.audio.getNowPlaying(),
      dirtyTrickActive: this.dirtyTrickActive,
      saltBlindAlpha: this.saltBlindAlpha,
      sandstormFrac: this.sandstormFrac,
      engineCoughing: isVehicleEngineCoughing(st),
      harpoon: harpoonHud,
      convoy: this.convoyState ?? undefined,
      warlordIntro: this.warlordIntroDef,
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);

    const canvas = this.renderEngine.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDownCanvas);
    canvas.removeEventListener('wheel', this.onWheelCanvas);
    window.removeEventListener('pointermove', this.onPointerMoveWin);
    window.removeEventListener('pointerup', this.onPointerUpWin);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('error', this.onWindowError);
    window.removeEventListener('unhandledrejection', this.onUnhandledRejection);

    persistSave(this.save);
    this.teardownRace();
    if (this.garageVehicle) {
      this.garageVehicle.dispose();
      this.garageVehicle = null;
    }
    if (this.garageStage) {
      this.renderEngine.scene.remove(this.garageStage.group);
      this.garageStage.dispose();
      this.garageStage = null;
    }
    this.vfx.dispose();
    this.input.dispose();
    this.audio.dispose();
    this.ui.dispose();
    this.renderEngine.dispose();
    delete window.__SCORCHLINE__;
  }
}

export { lerp };
