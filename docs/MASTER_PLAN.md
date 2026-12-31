# SCORCHLINE — Master Execution Plan & Architecture Contracts (`MASTER_PLAN.md`)

**Mission:** Ship a genuinely publishable, zero-error, visually memorable, 60 FPS Web/Desktop 3D combat-racing game (**SCORCHLINE**) built on **Vite + TypeScript + Three.js** with **exact 70/20/10 regional split (7 USA / 2 Europe / 1 India routes; 21/6/3 events)**, **8 distinct playable War Rigs**, **25 properly credited non-copyright music tracks**, and verified CC0/CC-BY 3D/PBR assets.

---

## 1. Phased Execution Roadmap

### Phase 1 — Foundations, Specs & Assets *(Parallel — Active)*
- **`@spec-architect`** (Done): `SPEC_SHEET.md`, `GAME_DESIGN.md`, `MATH_BIBLE.md`, `ROUTE_ATLAS.md`, `PROGRESSION_ECONOMY.md`, `MASTER_PLAN.md`.
- **`@asset-scout`**: Source & verify CC0/CC-BY GLBs + 1K PBR texture sets into `public/assets/models/` & `public/assets/textures/`; deliver `MODELS_CATALOG.md` + `CREDITS_MODELS.md`.
- **`@audio-curator`**: Source & verify up to 25 CC0/CC-BY music tracks into `public/assets/audio/music/` + `manifest.json`; deliver `MUSIC_CATALOG.md` + `CREDITS_AUDIO.md`.
- **`@engine-lead`**: Initialize Vite + TS + Three.js + Vitest scaffold (`base: './'`), verify `typecheck` & `build`, probe local headless browser/Playwright/ffmpeg capabilities.

### Phase 2 — Core Engine, Gameplay & Content *(Parallel by Owned Directories)*
1. **Shared Contracts (`src/core/`)** — Lock `types.ts`, `constants.ts`, `math.ts` (Mulberry32, FNV-1a, lerp/clamp/smoothstep), `InputManager.ts`, `SaveManager.ts`. *(Must land first / Gate 2A before dependent modules compile against it!)*
2. **Track & World Builder (`src/world/`)** — Parametric Catmull-Rom spline + arc-length LUT + twist-free Bishop frame + banking + projection solver (`spline.ts`); all **10 handcrafted route data definitions** (`routes.ts` verbatim from `ROUTE_ATLAS.md`); procedural terrain + road ribbon + guardrails + regional props/landmarks + instanced meshes + sky dome shader + weather (`WorldBuilder.ts`).
3. **Physics & Combat (`src/physics/`)** — 4-wheel raycast suspension, ARB, Pacejka combined-slip tire model, torque/gear/turbo/diff powertrain, aero drag/downforce, nitro heat/cooling, OBB combat ramming impulses with yaw torque, side-shunt, directional armor, jump launch kinematics (`VehiclePhysics.ts`, `CombatPhysics.ts`).
4. **AI Controller (`src/ai/`)** — Pure pursuit, banking-aware curvature braking speed, 5-lane potential-field overtaking/hazard avoidance, utility ram/shunt/nitro decisions, bounded tanh rubber-banding (`AIDriver.ts`).
5. **War Rigs & Rendering (`src/vehicles/`, `src/render/`)** — Detailed articulated 3D War Rig builders for all **8 playable rigs** (`VehicleFactory.ts` merging verified GLBs where suitable + procedural armored shells, blowers, spikes, roll cages, wheels, rotors, headlights, brake lights, smoke/damage states); camera rig with 4 modes + trauma shake + hitstop + FOV kick (`CameraRig.ts`); pooled particle system (dust, flames, sparks, smoke, weather streaks) + tire skid mark ring buffer (`VfxManager.ts`); WebGL2 renderer setup (`RenderEngine.ts`).
6. **Audio Engine (`src/audio/`)** — Streaming music player reading `manifest.json` with crossfades & dynamic ducking; Web Audio procedural layered V8 harmonics, supercharger whine, BOV hiss, exhaust shift pop, filtered skid noise, metallic impact crunch, spike shred, nitro roar, wind bed, UI clicks (`AudioEngine.ts`).
7. **Progression & Economy (`src/game/`)** — 30-event ladder, 8-rig stats/upgrades, Scrap/XP math, Time Trial ghost record/playback, state machine (`GameController.ts`, `ProgressionData.ts`, `GhostSystem.ts`).
8. **HUD & Menus (`src/ui/`)** — Industrial Stencil Brutalism UI: Title diorama, Main Menu, World Map / Campaign, Garage 3D turntable with live upgrade deltas, In-Race HUD + SVG Minimap + Colorblind palette, Pause, Results, Settings, Credits (bound directly to actual `CREDITS_MODELS`/`CREDITS_AUDIO` data!), Touch overlay (`UIManager.ts`, `src/styles/main.css`).
9. **Automated Unit Tests (`tests/`)** — Vitest suites covering spline arc-length/Bishop/projection/zero-self-intersection on ALL 10 routes, Pacejka/drag/suspension/ramming conservation checks, economy zero-grind checks, and SaveManager migration/corruption resilience.

### Phase 3 — Integration, Verification, Polish & Publish
- Full `tsc`, `vitest`, and `vite build` clean pass.
- Serve `dist/` locally and run headless browser QA (Playwright/Chromium/Edge) capturing **real WebGL screenshots** of:
  1. Title screen (live War Rig diorama)
  2. Main Menu
  3. Garage (rig switching + upgrade preview)
  4. World Map (70/20/10 route overview)
  5. Race Start & Active Gameplay — **Mojave Bloodway (USA)**
  6. Active Gameplay — **Ruhrbahn Zero (Europe)**
  7. Active Gameplay — **Thar Monsoon Corridor (India)**
  8. Active Combat / Nitro / Drift juice frame
  9. Pause & Results screen
  10. Mobile/Touch narrow viewport sanity check
- Verify **0 console errors, 0 404s, stable frame time**, fix any visual/lighting/clipping/HUD bugs caught in screenshots!
- Write root `README.md` (controls, features, build/deploy instructions) and `CREDITS.md` (full verified CC0/CC-BY attributions).
- Run final production `npm.cmd run build` — verify `dist/` ready for itch.io / GitHub Pages / Vercel / desktop wrapper.

---

## 2. Locked Directory Layout & Module Ownership

```text
MadMax-Rage/
├── index.html
├── package.json / tsconfig.json / vite.config.ts / vitest.config.ts
├── README.md / CREDITS.md
├── docs/
│   ├── SPEC_SHEET.md · GAME_DESIGN.md · MATH_BIBLE.md
│   ├── ROUTE_ATLAS.md · PROGRESSION_ECONOMY.md · MASTER_PLAN.md
│   ├── MODELS_CATALOG.md · CREDITS_MODELS.md
│   └── MUSIC_CATALOG.md · CREDITS_AUDIO.md
├── public/assets/
│   ├── models/        (verified CC0/CC-BY .glb)
│   ├── textures/      (verified 1K PBR sets)
│   └── audio/music/   (verified tracks + manifest.json)
├── src/
│   ├── main.ts
│   ├── core/          (types.ts, constants.ts, math.ts, InputManager.ts, SaveManager.ts)
│   ├── world/         (spline.ts, routes.ts, WorldBuilder.ts, SkyWeather.ts)
│   ├── physics/       (VehiclePhysics.ts, CombatPhysics.ts)
│   ├── vehicles/      (vehicleSpecs.ts, VehicleFactory.ts)
│   ├── ai/            (AIDriver.ts)
│   ├── render/        (RenderEngine.ts, CameraRig.ts, VfxManager.ts)
│   ├── audio/         (AudioEngine.ts)
│   ├── game/          (ProgressionData.ts, GhostSystem.ts, GameController.ts)
│   ├── ui/            (UIManager.ts, Minimap.ts, creditsData.ts)
│   └── styles/main.css
└── tests/             (spline.test.ts, physics.test.ts, economy.test.ts, save.test.ts)
```

---

## 3. Core TypeScript Contract Expectations (`src/core/types.ts`)

All Phase 2 modules must program against these shared contracts (field names exact):

```ts
export type RegionId = 'USA' | 'Europe' | 'India';
export type VehicleClass = 'Interceptor' | 'Buggy' | 'Muscle' | 'Heavy Hauler';
export type VehicleId =
  | 'interceptor_v8' | 'autobahn_interceptor'
  | 'dune_ripper' | 'euro_rally_scrapper'
  | 'twin_axle_muscle' | 'kala_bhairav'
  | 'war_hauler' | 'wasteland_behemoth';

export type SurfaceId =
  | 'asphalt' | 'concrete' | 'cracked_asphalt' | 'steel_grate'
  | 'stone_cobble' | 'salt_flat' | 'red_dirt' | 'red_mud' | 'sand' | 'oil_slick';

export type GameStateId =
  | 'BOOT' | 'LOADING' | 'TITLE' | 'MAIN_MENU' | 'GARAGE' | 'WORLD_MAP'
  | 'EVENT_BRIEFING' | 'QUICK_RACE_SETUP' | 'TIME_TRIAL_SETUP' | 'SETTINGS'
  | 'CREDITS' | 'RACE_LOADING' | 'COUNTDOWN' | 'RACING' | 'PAUSED'
  | 'WRECKED_RESPAWN' | 'FINISH_SEQUENCE' | 'RESULTS';

export type DifficultyId = 'easy' | 'medium' | 'hard' | 'fury';
export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';
export type CameraMode = 'chase' | 'close' | 'hood' | 'cinematic';
export type EventFormat = 'circuit' | 'elimination' | 'showdown';
export type RouteVariant = 'standard' | 'reverse' | 'storm';
export type ColorblindMode = 'standard' | 'deuteranopia' | 'protanopia' | 'tritanopia';

export interface Vec3 { x: number; y: number; z: number; }
export interface ControlPoint5 { x: number; y: number; z: number; bankDeg: number; widthM: number; }

export interface TrackSample {
  s: number;
  pos: Vec3;
  tangent: Vec3;   // T (forward)
  right: Vec3;     // R' (banked right, +d)
  up: Vec3;        // U' (banked up)
  bankRad: number;
  widthM: number;
  curvatureXZ: number;
  radiusXZ: number;
  surface: SurfaceId;
}

export interface TrackProjection {
  s: number;
  lateralOffset: number;     // d (>0 right)
  verticalOffset: number;    // h above surface
  grade: number;             // dy/dxz
  sample: TrackSample;
}

export interface VehiclePhysicsSpec {
  id: VehicleId;
  name: string;
  vehicleClass: VehicleClass;
  drive: 'RWD' | 'AWD' | 'FWD';
  frontTorqueSplit: number;  // 0 for RWD, 0.40 for AWD
  massKg: number;
  lengthM: number;
  widthM: number;
  heightM: number;
  wheelbaseM: number;
  trackWidthM: number;
  wheelRadiusM: number;
  cgHeightM: number;
  restSuspensionM: number;
  springK: number;           // N/m per wheel
  damperC: number;           // N*s/m per wheel
  arbRatio: number;          // default 0.32
  powerKw: number;
  redlineRpm: number;
  finalDrive: number;
  gearRatios: number[];      // [G1..G6]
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

export interface VehicleRuntimeState {
  id: string;                // 'player' or 'ai_1'..'ai_7'
  specId: VehicleId;
  isPlayer: boolean;
  isBoss: boolean;
  pos: Vec3;
  vel: Vec3;
  quat: [number, number, number, number]; // x,y,z,w
  angVel: Vec3;
  prevPos: Vec3;
  prevQuat: [number, number, number, number];
  steerAngle: number;
  rpm: number;
  gear: number;              // -1=R, 1..6
  turboSpool: number;        // 0..1
  nitroFuel: number;         // 0..maxNitro
  nitroMax: number;
  nitroHeat: number;         // 0..1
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
  draftAmount: number;       // 0..1
  projection: TrackProjection;
  lap: number;               // 1..N
  lapProgress: number;       // monotonic s + (lap-1)*L
  raceFinished: boolean;
  finishTimeSec: number | null;
  takedowns: number;
  styleScore: number;
  comboMult: number;
  comboTimer: number;
  scrapPicked: number;
  wrongWay: boolean;
}

export interface AudioManifestTrack {
  id: string;                // e.g. 'track_01'..'track_25'
  title: string;
  artist: string;
  filename: string;
  category: 'menu' | 'race_usa' | 'race_europe' | 'race_india' | 'stinger';
  region?: RegionId;
  mood: string;
  license: string;
  attribution: string;
  sourceUrl: string;
  loop: boolean;
  defaultVolume: number;
}
```

---

## 4. Acceptance Gates

| Gate | Requirement | Pass Criterion |
| :-: | --- | --- |
| **G1** | Phase 1 Complete | All 6 design docs aligned; verified assets & audio cataloged with real licenses; `vite build` passes on clean scaffold. |
| **G2** | Math & Logic Green | `vitest run` 100% green: all 10 routes have 0 self-intersections, exact 7/2/1 & 21/6/3 counts, smooth Bishop frames, bounded ram impulses, balanced economy. |
| **G3** | First Playable Loop | Player can boot → menu → race Mojave Bloodway against 7 AI → finish → earn Scrap → save persists on reload. |
| **G4** | Full Content | All **10 routes (30 events)**, **8 distinct War Rigs**, **7×5 upgrades**, **3 modes**, **4 cameras**, **25-track music playback**, **procedural SFX**. |
| **G5** | Visual & QA Sign-Off | Real headless WebGL screenshots across USA/EU/IN/Garage/HUD inspected visually; **0 console errors, 0 404s, 60 FPS budget met**. |
| **G6** | Publish Ready | `dist/` self-contained (`base: './'`), `README.md` + `CREDITS.md` complete, in-game Credits populated, CC-BY attribution exact. |

---

## 5. Risk Register & Mitigations

| Risk | Severity | Mitigation |
| --- | :-: | --- |
| **Missing / broken external GLBs or audio URLs** | High | Mandatory magic-byte inspection on download + procedural Three.js vehicle/prop fallbacks + procedural Web Audio synth fallback if an MP3 ever fails offline. |
| **Inverted banking / twisted Frenet normals on hills** | High | Parallel-transport Bishop frame with closed-loop holonomy correction + explicit cross-product sign unit test (`T × U' = R'`). |
| **Cars tunneling / sticking on high-speed ram or barrier** | High | `FIXED_DT = 1/120` substepping + Baumgarte positional separation + guardrail reflection clamp + velocity cap `110 m/s`. |
| **Audio autoplay blocked in browsers** | Medium | Unlock `AudioContext` + `<audio>` playback strictly inside first pointer/key gesture with graceful silent state until unlocked. |
| **WebGL performance drop on integrated GPUs** | Medium | `InstancedMesh` batching, zero per-frame hot-loop allocations, texel-snapped shadow map, automatic `Low/Med/High/Ultra` presets + optional FPS auto-downgrade guard. |
| **Software WebGL quirks during headless screenshot QA** | Medium | Support SwiftShader fallback flag cleanly; test with Chromium/Edge GPU or SwiftShader; verify render context creation without throwing. |
| **CC-BY license non-compliance** | Critical | Store exact source URL + creator + CC-BY wording in `manifest.json`, `CREDITS.md`, `CREDITS_AUDIO.md`, `CREDITS_MODELS.md`, AND render live in-game Credits screen. |
| **Trademark / IP conflict** | Critical | Original title **SCORCHLINE**; all rig names, boss names, route names, and copy 100% original (zero film/studio character or vehicle trademarks). |
