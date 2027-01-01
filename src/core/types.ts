/**
 * SCORCHLINE — Locked Shared TypeScript Contracts (Phase 2A)
 * Aligned with docs/MASTER_PLAN.md §3, docs/SPEC_SHEET.md,
 * docs/MATH_BIBLE.md, docs/ROUTE_ATLAS.md, and docs/PROGRESSION_ECONOMY.md.
 */

export type Vec3Tuple = readonly [number, number, number];
export type QuatTuple = [number, number, number, number]; // [x, y, z, w]

export type RegionId = 'USA' | 'Europe' | 'India';
export type VehicleClass = 'Interceptor' | 'Buggy' | 'Muscle' | 'Heavy Hauler';
export type VehicleId =
  | 'interceptor_v8'
  | 'autobahn_interceptor'
  | 'dune_ripper'
  | 'euro_rally_scrapper'
  | 'twin_axle_muscle'
  | 'kala_bhairav'
  | 'war_hauler'
  | 'wasteland_behemoth';

export type SurfaceId =
  | 'asphalt'
  | 'concrete'
  | 'cracked_asphalt'
  | 'steel_grate'
  | 'stone_cobble'
  | 'salt_flat'
  | 'red_dirt'
  | 'red_mud'
  | 'sand'
  | 'oil_slick';

export type GameStateId =
  | 'BOOT'
  | 'LOADING'
  | 'TITLE'
  | 'MAIN_MENU'
  | 'GARAGE'
  | 'WORLD_MAP'
  | 'EVENT_BRIEFING'
  | 'QUICK_RACE_SETUP'
  | 'TIME_TRIAL_SETUP'
  | 'SETTINGS'
  | 'CREDITS'
  | 'RACE_LOADING'
  | 'WARLORD_INTRO'
  | 'COUNTDOWN'
  | 'RACING'
  | 'PAUSED'
  | 'WRECKED_RESPAWN'
  | 'FINISH_SEQUENCE'
  | 'RESULTS';

export type DifficultyId = 'easy' | 'medium' | 'hard' | 'fury';
export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';
export type CameraMode = 'chase' | 'close' | 'hood' | 'cinematic';
export type EventFormat = 'circuit' | 'elimination' | 'showdown' | 'convoy';
export type RouteVariant = 'standard' | 'reverse' | 'storm';
export type ColorblindMode = 'standard' | 'deuteranopia' | 'protanopia' | 'tritanopia';
export type SpeedUnit = 'kmh' | 'mph';
export type SteeringAssistLevel = 'off' | 'low' | 'high';
export type TouchControlsMode = 'auto' | 'on' | 'off';
export type RaceMode = 'campaign' | 'quick_race' | 'time_trial' | 'free_roam';
export type MedalId = 'none' | 'bronze' | 'silver' | 'gold';
export type ActiveInputDevice = 'keyboard' | 'gamepad' | 'touch';

export type UpgradeCategory =
  | 'engine'
  | 'turbo'
  | 'tires'
  | 'suspension'
  | 'nitro'
  | 'armor'
  | 'ramWeapons';

export type WeatherType =
  | 'clear_haze'
  | 'salt_gusts'
  | 'clear_dust'
  | 'amber_dusk'
  | 'ash_embers'
  | 'storm_front'
  | 'twilight_ash_storm'
  | 'alpine_sleet_mist'
  | 'golden_dust'
  | 'ochre_monsoon_gale';

export type HazardType =
  | 'oil_slick'
  | 'barrel_gate'
  | 'mine_zone'
  | 'rockslide'
  | 'crosswind'
  | 'brazier';

export type PickupType = 'scrap' | 'repair' | 'nitro';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ControlPoint5 {
  x: number;
  y: number;
  z: number;
  bankDeg: number;
  widthM: number;
}

export interface SurfaceSegment {
  sStart: number;
  sEnd: number;
  surface: SurfaceId;
}

export interface RampDef {
  id: string;
  s: number;
  lateralOffset: number;
  lengthM: number;
  widthM: number;
  pitchDeg: number;
  heightM: number;
}

export interface BoostPadDef {
  id: string;
  s: number;
  lateralOffset: number;
  lengthM: number;
  widthM: number;
}

export interface PickupDef {
  id: string;
  type: PickupType;
  s: number;
  lateralOffset: number;
  radiusM: number;
  value?: number;
  cooldownSec?: number;
}

export interface HazardDef {
  id: string;
  type: HazardType;
  s: number;
  sEnd?: number;
  lateralOffset: number;
  widthM: number;
  lengthM: number;
  radiusM?: number;
  forceN?: number;
  damage?: number;
}

export interface LandmarkDef {
  id: string;
  kind: string;
  s: number;
  lateralOffset: number;
  side?: 'left' | 'right' | 'overhead';
  scale?: number;
  yawOffsetRad?: number;
  worldPos?: Vec3Tuple;
}

export interface ShortcutDef {
  id: string;
  sStart: number;
  sEnd: number;
  lateralOffset: number;
  widthM: number;
  timeSaveSec: number;
  surface: SurfaceId;
}

export interface RouteLightingPalette {
  sunDir: Vec3Tuple;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  skyTop: number;
  skyHorizon: number;
  skyBottom: number;
  fogColor: number;
  fogDensity: number;
  exposure: number;
  weather: WeatherType;
  ambientHeadlights?: boolean;
}

export interface RouteDef {
  id: string;
  name: string;
  region: RegionId;
  tier: 1 | 2 | 3 | 4 | 5;
  laps: number;
  targetLapTimeSec: number;
  shoulderWidthM: number;
  controlPoints: readonly ControlPoint5[];
  surfaces: readonly SurfaceSegment[];
  ramps: readonly RampDef[];
  boostPads: readonly BoostPadDef[];
  pickups: readonly PickupDef[];
  hazards: readonly HazardDef[];
  landmarks: readonly LandmarkDef[];
  shortcuts: readonly ShortcutDef[];
  lighting: RouteLightingPalette;
  stormLighting?: Partial<RouteLightingPalette>;
  musicSlots: readonly string[];
  description: string;
  crosswindMaxN?: number;
}

export interface TrackSample {
  s: number;
  pos: Vec3;
  tangent: Vec3; // T (forward, unit)
  right: Vec3;   // R' (banked right, +d, unit)
  up: Vec3;      // U' (banked up, unit)
  bankRad: number;
  widthM: number;
  curvatureXZ: number;
  radiusXZ: number;
  surface: SurfaceId;
}

export interface TrackProjection {
  s: number;
  lateralOffset: number;  // d (>0 right)
  verticalOffset: number; // h above surface
  grade: number;          // dy/dxz
  sample: TrackSample;
}

export interface TrackSurfaceInfo {
  height: number;
  normal: Vec3;
  surface: SurfaceId;
  bankRad: number;
  lateralOffset: number;
  roadHalfWidthM: number;
  barrierHalfWidthM: number;
  offRoadDistM: number;
  offRoadBlend: number; // 0 on road .. 1 past 1.2 m apron
  onRamp: RampDef | null;
  rampPitchRad: number;
  sample: TrackSample;
}

/**
 * Pure TypeScript track query contract implemented by src/world/spline.ts
 * and consumed by VehiclePhysics & AIDriver with zero Three.js dependency.
 */
export interface TrackQuery {
  readonly routeId: string;
  readonly variant: RouteVariant;
  readonly totalLength: number;
  readonly shoulderWidthM: number;
  readonly ramps: readonly RampDef[];
  readonly boostPads: readonly BoostPadDef[];
  readonly pickups: readonly PickupDef[];
  readonly hazards: readonly HazardDef[];
  readonly shortcuts: readonly ShortcutDef[];
  readonly crosswindMaxN: number;
  sampleAtS(s: number, out?: TrackSample): TrackSample;
  projectPointToTrack(pos: Vec3, hintS?: number, out?: TrackProjection): TrackProjection;
  getTrackSurfaceAt(pos: Vec3, hintS?: number, out?: TrackSurfaceInfo): TrackSurfaceInfo;
}

export interface SurfaceParams {
  id: SurfaceId;
  label: string;
  mu: number;
  rollingRes: number;
  sandDrag: number;
  dustMult: number;
  colorHex: number;
}

export interface VehiclePhysicsSpec {
  id: VehicleId;
  name: string;
  vehicleClass: VehicleClass;
  drive: 'RWD' | 'AWD' | 'FWD';
  frontTorqueSplit: number; // 0 for RWD, 0.40 for AWD
  massKg: number;
  lengthM: number;
  widthM: number;
  heightM: number;
  wheelbaseM: number;
  trackWidthM: number;
  wheelRadiusM: number;
  cgHeightM: number;
  restSuspensionM: number;
  springK: number;          // N/m per wheel
  damperC: number;          // N*s/m per wheel
  arbRatio: number;         // default 0.32
  powerKw: number;
  redlineRpm: number;
  finalDrive: number;
  gearRatios: number[];     // [G1..G6]
  dragCd: number;
  frontalAreaM2: number;
  downforceCl: number;
  tireMuPeak: number;
  governorTopSpeedMs: number;
  maxHp: number;
  spikeMult: number;
  offroadBonus: number;
  unlockCostScrap: number;
  unlockWarlordEventId?: string;
}

export interface UpgradedVehicleSpec extends VehiclePhysicsSpec {
  basePowerKw: number;
  turboBoostMult: number;      // base 0.28 scaled up to 0.364
  turboSpoolRateMult: number;  // 1.0 .. 1.25
  offroadRetentionBonus: number; // 0 .. 0.18
  landingAbsorbMult: number;   // 1.0 .. 1.15
  nitroCapacity: number;       // 100 .. 140
  nitroChargeMult: number;     // 1.0 .. 1.25
  nitroHeatTolMult: number;    // 1.0 .. 1.20
  wallDamageMult: number;      // 1.0 .. 0.80
  recoilSelfDmgMult: number;   // 1.0 .. 0.80
  shuntCooldownSec: number;    // 1.40 .. 1.05
}

export type DirtyTrickType = 'salt_blind' | 'oil_slick' | 'flare_mines' | 'smoke_ram';

export type WarlordId =
  | 'salt_king_boone'
  | 'slick_vance'
  | 'klara_ironjaw'
  | 'raja_bhairav';

export interface WarlordDef {
  id: WarlordId;
  name: string;
  title: string;
  threatLine: string;
  portraitPath: string;
  rigId: VehicleId;
  trickType: DirtyTrickType;
  region: RegionId;
}

export type ConvoyPartId = 'plow' | 'left_guard' | 'fuel_tank' | 'rear_door';

export interface ConvoyPartState {
  id: ConvoyPartId;
  label: string;
  hp: number;
  maxHp: number;
  detached: boolean;
  localOffset: Vec3Tuple;
}

export interface ConvoyState {
  active: boolean;
  bossVehicleId: string;
  parts: ConvoyPartState[];
  escortIds: string[];
  integrityFrac: number;
}

export interface HarpoonState {
  active: boolean;
  ownerId: string;
  targetId: string | null;
  targetPartId: ConvoyPartId | null;
  tension: number; // 0..1
  timerSec: number;
  maxRangeM: number;
  cooldownSec: number;
  lockedTargetId: string | null;
  lockedPartId: ConvoyPartId | null;
  lockedScreenX?: number;
  lockedScreenY?: number;
}

export type DebrisKind = 'door' | 'bumper' | 'wheel' | 'convoy_plate';

export interface DebrisSpawnEvent {
  id: string;
  kind: DebrisKind;
  pos: Vec3;
  vel: Vec3;
  colorHex: number;
  scale: number;
}

export interface VehicleControlInput {
  throttle: number;   // [0..1]
  brake: number;      // [0..1]
  steer: number;      // [-1..1] (-1 left, +1 right)
  handbrake: boolean;
  nitro: boolean;
  shuntLeft: boolean;
  shuntRight: boolean;
  harpoon: boolean;
  horn: boolean;
}

export interface InputState extends VehicleControlInput {
  lookBack: boolean;
  cycleCamera: boolean;
  resetCar: boolean;
  pause: boolean;
  muteToggle: boolean;
  skipIntro: boolean;
  activeDevice: ActiveInputDevice;
}

export interface TouchControlState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  nitro: boolean;
  shuntLeft: boolean;
  shuntRight: boolean;
  harpoon?: boolean;
}

export interface VehicleRuntimeState {
  id: string; // 'player' or 'ai_1'..'ai_7'
  specId: VehicleId;
  isPlayer: boolean;
  isBoss: boolean;
  pos: Vec3;
  vel: Vec3;
  quat: QuatTuple;
  angVel: Vec3;
  prevPos: Vec3;
  prevQuat: QuatTuple;
  steerAngle: number;
  rpm: number;
  gear: number; // -1 = R, 1..6
  turboSpool: number; // 0..1
  nitroFuel: number; // 0..nitroMax
  nitroMax: number;
  nitroHeat: number; // 0..1
  nitroOverheated: boolean;
  nitroActive: boolean;
  hp: number;
  maxHp: number;
  respawnShieldTimer: number;
  wreckTimer: number;
  shuntCooldown: number;
  wheelCompression: [number, number, number, number];
  wheelSpinRad: [number, number, number, number];
  wheelGrounded: [boolean, boolean, boolean, boolean];
  wheelSlip: [number, number, number, number];
  surfaceUnderWheel: [SurfaceId, SurfaceId, SurfaceId, SurfaceId];
  airborneTime: number;
  driftTime: number;
  driftTier: 0 | 1 | 2 | 3;
  draftAmount: number; // 0..1
  projection: TrackProjection;
  lap: number; // 1..N
  lapProgress: number; // monotonic s + (lap-1)*L
  raceFinished: boolean;
  finishTimeSec: number | null;
  takedowns: number;
  styleScore: number;
  comboMult: number;
  comboTimer: number;
  scrapPicked: number;
  wrongWay: boolean;
}

export type CombatEventType =
  | 'ram_hit'
  | 'wall_scrape'
  | 'takedown'
  | 'wreck'
  | 'respawn'
  | 'shunt'
  | 'mine_hit'
  | 'rockslide_hit'
  | 'landing_heavy'
  | 'pickup_scrap'
  | 'pickup_repair'
  | 'pickup_nitro'
  | 'boost_pad'
  | 'near_miss'
  | 'drift_bank'
  | 'airtime_bank'
  | 'clean_sector'
  | 'gear_shift'
  | 'launch_boost'
  | 'harpoon_fire'
  | 'harpoon_rip'
  | 'convoy_part_rip'
  | 'dirty_trick'
  | 'engine_cough'
  | 'debris_spawn';

export interface CombatEvent {
  type: CombatEventType;
  actorId: string;
  targetId?: string;
  pos: Vec3;
  normal?: Vec3;
  intensity: number; // 0..1+
  damage?: number;
  scoreAwarded?: number;
  scrapAwarded?: number;
  label?: string;
  partId?: ConvoyPartId;
  trickType?: DirtyTrickType;
  debris?: DebrisSpawnEvent;
}

export interface UpgradeLevels {
  engine: number;     // 0..5
  turbo: number;      // 0..5
  tires: number;      // 0..5
  suspension: number; // 0..5
  nitro: number;      // 0..5
  armor: number;      // 0..5
  ramWeapons: number; // 0..5
}

export interface GameSettings {
  masterVolume: number;       // 0..1
  musicVolume: number;        // 0..1
  sfxVolume: number;          // 0..1
  ambientVolume: number;      // 0..1
  muted: boolean;
  graphicsPreset: GraphicsPreset;
  cameraMode: CameraMode;
  speedUnit: SpeedUnit;
  hudScale: 0.8 | 1.0 | 1.2;
  difficulty: DifficultyId;
  reducedShake: boolean;
  colorblindMode: ColorblindMode;
  steeringAssist: SteeringAssistLevel;
  touchControls: TouchControlsMode;
  subtitles: boolean;
}

export interface EventProgress {
  completed: boolean;
  bestPosition: number; // 1..8
  bestTimeSec: number | null;
  bestScore: number;
  medal: MedalId;
  stars: number; // 0..3
  claimCount: number;
}

export interface TimeTrialRecord {
  routeId: string;
  bestTimeSec: number;
  medal: MedalId;
  vehicleId: VehicleId;
  ghostBase64: string;
  updatedAtIso: string;
}

export interface SaveData {
  schemaVersion: number;
  createdAtIso: string;
  updatedAtIso: string;
  profile: {
    callsign: string;
    scrap: number;
    totalScrapEarned: number;
    xp: number;
    rank: number; // 1..30
    takedownsTotal: number;
    winsTotal: number;
    racesCompleted: number;
    scrapPickupsTotal: number;
    playTimeSec: number;
  };
  garage: {
    selectedVehicleId: VehicleId;
    unlockedVehicleIds: VehicleId[];
    upgrades: Record<VehicleId, UpgradeLevels>;
    paintChoices: Record<VehicleId, string>;
  };
  campaign: {
    unlockedTier: number; // 1..5
    events: Record<string, EventProgress>;
    defeatedWarlords: string[];
  };
  timeTrials: Record<string, TimeTrialRecord>;
  achievements: string[];
  settings: GameSettings;
}

export interface CampaignEventDef {
  id: string; // 'E01'..'E30'
  order: number; // 1..30
  tier: 1 | 2 | 3 | 4 | 5;
  region: RegionId;
  routeId: string;
  variant: RouteVariant;
  variantLabel: string;
  format: EventFormat;
  laps: number;
  base1stScrap: number;
  goldBonusScrap: number;
  highlight: string;
  isWarlord: boolean;
  isMiniBoss?: boolean;
  bossName?: string;
  bossVehicleId?: VehicleId;
  pinkSlipVehicleId?: VehicleId;
  eliminationGraceSec?: number;
  eliminationIntervalSec?: number;
  musicSlot: string;
}

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
}

export interface DifficultyParams {
  id: DifficultyId;
  label: string;
  aiBasePace: number;
  rubberBandK: number;
  rubberBandMin: number;
  rubberBandMax: number;
  aiAggression: number;
  scrapMult: number;
  xpMult: number;
}

export interface GraphicsPresetConfig {
  id: GraphicsPreset;
  label: string;
  renderScale: number;
  maxDpr: number;
  shadowMapSize: number;
  shadowFrustumM: number;
  shadowsEnabled: boolean;
  particleCap: number;
  skidQuadCap: number;
  antialias: boolean;
  headlightSpotlights: boolean;
  bloomEnabled: boolean;
}

export interface ColorblindPalette {
  id: ColorblindMode;
  label: string;
  player: string;
  rival: string;
  boss: string;
  nitro: string;
  hazard: string;
  repair: string;
  scrap: string;
  damage: string;
}

export interface GhostSample {
  timeSec: number;
  x: number;
  y: number;
  z: number;
  yawRad: number;
}

export interface GhostData {
  routeId: string;
  vehicleId: VehicleId;
  sampleRateHz: number;
  totalTimeSec: number;
  samples: GhostSample[];
}

export interface RaceResultBreakdown {
  mode: RaceMode;
  eventId?: string;
  routeId: string;
  variant: RouteVariant;
  position: number;
  totalRacers: number;
  finishTimeSec: number;
  bestLapTimeSec: number | null;
  medal: MedalId;
  stars: number;
  positionScrap: number;
  pickupScrap: number;
  takedownScrap: number;
  styleScrap: number;
  medalBonusScrap: number;
  difficultyScrapMult: number;
  totalScrapEarned: number;
  xpEarned: number;
  previousRank: number;
  newRank: number;
  takedowns: number;
  styleScore: number;
  isNewBestTime: boolean;
  unlockedVehicles: VehicleId[];
  unlockedAchievements: string[];
}

export interface HudRivalMarker {
  id: string;
  name: string;
  pos: Vec3;
  isPlayer: boolean;
  isBoss: boolean;
  eliminated: boolean;
  hpFrac: number;
  racePos: number;
  gapSec: number;
}

export interface HudToast {
  id: string;
  text: string;
  tone: 'neutral' | 'ember' | 'good' | 'danger' | 'boss';
  ttlSec: number;
}

export interface HudSnapshot {
  speedMs: number;
  rpm: number;
  redlineRpm: number;
  gear: number;
  nitroFrac: number;
  nitroHeat: number;
  nitroOverheated: boolean;
  nitroActive: boolean;
  hpFrac: number;
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  raceTimeSec: number;
  bestLapSec: number | null;
  currentLapSec: number;
  takedowns: number;
  styleScore: number;
  comboMult: number;
  driftActive: boolean;
  driftTier: 0 | 1 | 2 | 3;
  wrongWay: boolean;
  countdownValue: number; // 3,2,1,0(GO),-1(off)
  eliminationTimerSec: number | null;
  eliminatedCount: number;
  damageFlash: number;    // 0..1
  damageAngleRad: number; // relative hit angle
  dustBlindFrac: number;  // 0..1
  shuntCooldownFrac: number; // 0 ready .. 1 cooling
  cameraMode: CameraMode;
  routeName: string;
  region: RegionId;
  activeEventLabel: string;
  markers: HudRivalMarker[];
  toasts: HudToast[];
  dirtyTrickActive?: DirtyTrickType | null;
  saltBlindAlpha?: number;
  sandstormFrac?: number;
  engineCoughing?: boolean;
  harpoon?: HarpoonState;
  convoy?: ConvoyState;
  warlordIntro?: WarlordDef | null;
}

export interface AudioManifestTrack {
  id: string; // e.g. 'track_01'..'track_25'
  title: string;
  artist: string;
  filename: string;
  category: 'menu' | 'race_usa' | 'race_europe' | 'race_india' | 'stinger';
  region?: RegionId;
  mood: string;
  bpmIfKnown?: number;
  durationSecIfKnown?: number;
  license: string;
  attribution: string;
  sourceUrl: string;
  loop: boolean;
  defaultVolume: number;
}

export interface CreditsEntry {
  kind: 'model' | 'texture' | 'music' | 'software';
  name: string;
  author: string;
  license: string;
  sourceUrl: string;
  attribution: string;
}

/** Phase 1 bootstrap diagnostic kept compatible with src/main.ts. */
export interface BootstrapStatus {
  readonly ok: boolean;
  readonly webgl2: boolean;
  readonly renderer: string;
  readonly title: string;
  readonly phase: 1;
  readonly error?: string;
}
