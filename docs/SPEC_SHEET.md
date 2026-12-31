# SCORCHLINE — Technical & Product Specification (`SPEC_SHEET.md`)

**Title:** **SCORCHLINE** (Original IP — zero trademark conflict)
**Genre:** Post-Apocalyptic 3D Combat-Racing
**Version:** 1.0.0-spec
**Status:** Locked architectural baseline for Phase 2 implementation
**Companion Docs:** [GAME_DESIGN.md](./GAME_DESIGN.md) · [MATH_BIBLE.md](./MATH_BIBLE.md) · [ROUTE_ATLAS.md](./ROUTE_ATLAS.md) · [PROGRESSION_ECONOMY.md](./PROGRESSION_ECONOMY.md) · [MASTER_PLAN.md](./MASTER_PLAN.md)

---

## 1. Target Platform & Distribution

| Attribute | Specification |
| --- | --- |
| Primary Runtime | Modern Web Browsers with **WebGL2** (Chrome 110+, Edge 110+, Firefox 115+, Safari 16.4+) |
| Desktop Packaging | Self-contained static bundle (`base: './'`) compatible with Tauri 2 / Electron wrapper, itch.io, GitHub Pages, Vercel, Netlify, or offline local HTTP server |
| Core Stack | **Vite 6+** · **TypeScript 5+ (`strict: true`)** · **Three.js** (`WebGLRenderer`, ACES Filmic) · **Vitest** (unit tests) · Pure CSS + semantic DOM/SVG HUD |
| Network Requirement | **100% Offline-Ready after initial load** — zero mandatory cloud APIs, zero external CDN fonts or tracking beacons |
| Aspect Ratios | Responsive 16:9 baseline (1280×720 to 3840×2160), ultrawide 21:9 clamp (max horizontal FOV cap 105°), mobile/tablet landscape & touch-ready fallback (9:16 portrait shows rotate-to-landscape advisory + playable degraded layout) |
| Frame Pacing | Variable display refresh (`requestAnimationFrame`), **decoupled fixed physics step** `FIXED_DT = 1 / 120 s` (120 Hz), clamped delta `dt <= 0.05 s`, visual transform interpolation factor `α ∈ [0, 1]` |

---

## 2. Performance Budgets (60 FPS Target @ 1080p)

Baseline hardware target: integrated GPU / midrange laptop (e.g., Intel Iris Xe / Ryzen 780M / GTX 1650 class) at **High** preset = **60 FPS (≤ 16.67 ms/frame)**; **Low** preset holds **60 FPS** on older integrated/mobile GPUs.

| Metric | Low | Medium | High (Default) | Ultra |
| --- | --- | --- | --- | --- |
| Render Scale (DPR cap) | 0.75× (max 1.0) | 1.0× (max 1.25) | 1.0× (max 1.5) | 1.0× (max 2.0) |
| CPU Frame Budget | ≤ 5.0 ms | ≤ 6.0 ms | ≤ 7.0 ms | ≤ 8.5 ms |
| Physics Budget (incl. AI) | ≤ 1.5 ms | ≤ 1.5 ms | ≤ 1.8 ms | ≤ 2.0 ms |
| GPU Frame Budget | ≤ 10.0 ms | ≤ 10.5 ms | ≤ 11.5 ms | ≤ 14.0 ms |
| Draw Calls / Frame | ≤ 90 | ≤ 160 | ≤ 240 | ≤ 360 |
| Visible Triangles | ≤ 120k | ≤ 260k | ≤ 450k | ≤ 750k |
| Shadow Map | Disabled (blob shadow) | 1024×1024 PCF | 2048×2048 PCFSoft | 4096×4096 PCFSoft |
| Shadow Frustum Follow | N/A | 90 m × 90 m | 130 m × 130 m | 180 m × 180 m |
| Particle Pool Cap (active) | 250 | 600 | 1200 | 2200 |
| Skid / Tire Mark Ring Buffer | 256 quads | 512 quads | 1024 quads | 2048 quads |
| Texture VRAM Budget | ≤ 48 MB | ≤ 96 MB | ≤ 160 MB | ≤ 256 MB |
| Initial JS/CSS/WASM Load | ≤ 1.2 MB gzipped (Three.js split chunk) | same | same | same |
| 3D Models + Textures Total | ≤ 35 MB on disk (`public/assets/models` + `textures`) | same | same | same |
| Audio Streaming Budget | 1 active `<audio>` stream + ≤ 8 MB decoded SFX buffer (Web Audio procedural SFX = 0 MB download) | same | same | same |

### 2.1 Optimization Guardrails
- **Zero per-frame allocations** inside `physics.step()` and `render.update()` hot loops (pre-allocated scratch `Vector3`, `Quaternion`, `Matrix4`, typed-array particle buffers).
- **InstancedMesh batching** for repeated roadside props (barriers, rocks, cacti/palms, lamp poles, tire stacks, drums, debris, kilometer stones).
- **Frustum culling & distance LOD** (`LOD0` ≤ 55 m, `LOD1` 55–180 m, `culled` > 450 m / fog-hidden beyond `fogFar`).
- **Asset fallback resilience**: if any optional `.glb` or texture fails to load, the engine logs a warning and falls back to its procedural PBR/Three.js twin immediately so the game never crashes or renders pink missing textures.

---

## 3. Rendering Pipeline & Post-Feel FX

All world rendering uses **Three.js `WebGLRenderer`** configured with:
```ts
antialias: preset !== 'low'
powerPreference: 'high-performance'
outputColorSpace: THREE.SRGBColorSpace
toneMapping: THREE.ACESFilmicToneMapping
toneMappingExposure: routeLighting.exposure // typically 1.00 - 1.22
```

### 3.1 Pass Order & Atmosphere
1. **Sky Dome** (`BackSide` sphere radius `1800 m`, depthWrite `false`, follows camera XZ): custom GLSL 3-stop atmospheric gradient shader (`skyBottom`, `skyHorizon`, `skyTop`), procedural sun disc + Mie scattering halo aligned with `sunDir`, subtle drifting cirrus/ash cloud band noise driven by `elapsedTime` and `weatherState`.
2. **Exponential Atmospheric Fog / Dust Haze**: `THREE.FogExp2(fogColor, fogDensity)` dynamically scaled during Dust Storms / Ochre Gales (`1.0×` clear → `2.2×` storm gust).
3. **Lighting Rig**:
   - Primary `DirectionalLight` (sun/moon, shadow caster aligned ahead of player velocity vector `playerPos + forward * 35 m` with texel-snapped shadow camera frustum to prevent shadow shimmer).
   - `HemisphereLight(skyColor, groundBounceColor, intensity)`.
   - Player vehicle headlights (2× `SpotLight` only in Night/Storm/Tunnel events or High/Ultra; emissive cones + road projection decals on Low/Med).
   - Muzzle/nitro/flame/explosion dynamic `PointLight` pool (max 3 pooled dynamic lights — zero shader recompilation!).
4. **World & Entities**: Track ribbon + shoulders + banking aprons + instanced scenery + hazard volumes + scrap/repair pickups + War Rigs (articulated chassis, spinning wheels, suspension compression, steering pivot, brake disc glow, damaged smoke/spark emission, scrap armor visuals).
5. **Ground Decals**: Tire skid marks ring-buffer ribbon mesh (`depthWrite: false`, `polygonOffset: true`) tinted dark rubber on asphalt, ochre rut on dirt/mud, faint grey on salt flat; oil slick puddles with animated iridescent roughness.
6. **Particle System (GPU-friendly instanced billboards / `Points` with custom vertex/fragment shaders)**:
   - **Dust Plumes**: terrain-tinted soft radial alpha puffs spawned at grounded rear tire contact patches when `|v| > 6 m/s` or slip ratio/angle exceeds threshold (density multiplied 2.5× off-road).
   - **Exhaust & Nitro Flames**: velocity-aligned additive orange→amber→white-blue twin tailpipe cones + supercharger intake heat shimmer.
   - **Spark Bursts**: elongated velocity-stretched additive streaks on metal-on-metal collision, barrier scraping, wreck grinding, and hard jump bottom-outs.
   - **Debris & Wreck Smoke**: ballistic tumbling scrap shards + thick black rising smoke columns below 40% HP; persistent fire plume below 20% HP.
   - **Ambient Weather**: horizontal blowing sand streaks (Desert/Storm), ash embers (Ruhrbahn/Detroit), slate sleet/rain mist streaks (Alpine/Thar Monsoon).
7. **Screen-Space Camera Juice (Zero heavy multi-pass bloom penalty on Low/Med)**:
   - **Nitro FOV Warp**: smooth exponential spring from base FOV (`62°` Chase) to `+14°` (`76°`) on Nitro discharge, capped safely at `92°` vertical / `105°` horizontal.
   - **Radial Speed Lines Overlay**: lightweight full-screen CSS/SVG radial streak vignette fading in smoothly above `v > 210 km/h` and ramping sharply during Nitro.
   - **Edge Vignette / Dust Blinding / Damage Flash**: directional red edge arc pointing toward impact normal on ram hits; warm ochre dust haze pulse on sandstorm gusts; crisp hitstop micro-freeze (`35–65 ms`) on takedowns.
   - **Optional Lightweight Bloom / Chromatic Micro-Pulse** (Ultra preset only, guarded behind frame-time auto-downgrade if 90-frame rolling average > 20 ms).

---

## 4. Top-Level Application State Machine

Strict finite state machine managed by `src/game/GameController.ts`:

```mermaid
stateDiagram-v2
    [*] --> BOOT
    BOOT --> LOADING
    LOADING --> TITLE
    TITLE --> MAIN_MENU
    MAIN_MENU --> GARAGE
    MAIN_MENU --> WORLD_MAP
    MAIN_MENU --> QUICK_RACE_SETUP
    MAIN_MENU --> TIME_TRIAL_SETUP
    MAIN_MENU --> SETTINGS
    MAIN_MENU --> CREDITS
    GARAGE --> MAIN_MENU
    WORLD_MAP --> EVENT_BRIEFING
    EVENT_BRIEFING --> RACE_LOADING
    QUICK_RACE_SETUP --> RACE_LOADING
    TIME_TRIAL_SETUP --> RACE_LOADING
    RACE_LOADING --> COUNTDOWN
    COUNTDOWN --> RACING
    RACING --> PAUSED
    PAUSED --> RACING
    PAUSED --> RACE_LOADING: Restart
    PAUSED --> MAIN_MENU: Quit
    RACING --> FINISH_SEQUENCE
    RACING --> WRECKED_RESPAWN
    WRECKED_RESPAWN --> RACING
    FINISH_SEQUENCE --> RESULTS
    RESULTS --> EVENT_BRIEFING: Next Event
    RESULTS --> RACE_LOADING: Retry
    RESULTS --> GARAGE
    RESULTS --> WORLD_MAP
```

### 4.1 State Invariants
- `BOOT`: mount WebGL2 canvas, verify context support, load `SaveData` (with migration), initialize `AudioEngine` (unlocked on first user gesture).
- `TITLE`: live rotating camera around player's active War Rig on a sunlit Mojave canyon pedestal with engine idle loop & drifting dust. Press any key / click / A-button transitions to `MAIN_MENU`.
- `RACE_LOADING`: build track spline LUT, road mesh, instanced props, pooled particles, AI grid; swap music track cleanly via crossfade.
- `COUNTDOWN`: 3-2-1-GO (2.6 s total) — engines rev freely, starting grid wheelspin plumes allowed; launch boost window (`throttle ∈ [0.65, 0.90]` during "1→GO") awards a crisp `+12%` launch surge.
- `WRECKED_RESPAWN`: `1.6 s` slow-mo tumble/explosion beat → respawn centered on last passed spline checkpoint with `v = 12 m/s`, `HP = 65%` (or full in Free Roam), **`2.5 s` invulnerability blink** (no collision damage, translucent ghost tint).
- `PAUSED`: physics accumulator frozen, audio ducked `-12 dB`, simulation timers paused.
- `RESULTS`: auto-save progression, award Scrap/XP/medals, unlock rigs/events, display ghost delta & breakdown; never double-grant rewards on repeated render.

---

## 5. Input Abstraction Layer (`src/core/InputManager.ts`)

Unified normalized snapshot (`InputState`) polled **once per frame**, consumed safely by physics steps:

```ts
interface InputState {
  throttle: number;    // [0..1]
  brake: number;       // [0..1]
  steer: number;       // [-1..1] (-1 = left, +1 = right)
  handbrake: boolean;
  nitro: boolean;
  shuntLeft: boolean;  // edge-triggered buffered 150ms
  shuntRight: boolean; // edge-triggered buffered 150ms
  lookBack: boolean;
  cycleCamera: boolean;// edge-triggered
  resetCar: boolean;   // edge-triggered
  pause: boolean;      // edge-triggered
  horn: boolean;       // cosmetic war-horn / rival taunt
  activeDevice: 'keyboard' | 'gamepad' | 'touch';
}
```

### 5.1 Bindings
- **Keyboard** (both WASD & Arrow keys supported out of the box):
  - Throttle: `W` / `ArrowUp`
  - Brake / Reverse: `S` / `ArrowDown`
  - Steer: `A`/`D` or `ArrowLeft`/`ArrowRight` (smoothed rise `6.5/s`, return `9.5/s`, speed-sensitive curve in physics)
  - Handbrake / Drift: `Space`
  - Nitro Afterburner: `ShiftLeft` / `ShiftRight` / `N`
  - Side-Shunt Left / Right: `Q` / `E` (or double-tap steer assist option disabled by default)
  - Look Back: `B` / `Tab` (hold)
  - Cycle Camera: `C`
  - Quick Respawn on Track: `R`
  - Pause: `Escape` / `P`
  - War Horn: `H`
  - Mute Audio Toggle: `M`
- **Gamepad API** (standard mapping, deadzone radial `0.12`, trigger deadzone `0.05`, rumble haptics via `vibrationActuator.playEffect` when available):
  - `RT` throttle, `LT` brake, `LS-X` steer, `A`/`X` nitro, `B` handbrake, `LB`/`RB` side-shunt L/R, `Y` camera, `View` reset, `Start` pause, `RS click` look back.
- **Touch Controls** (auto-enabled on coarse pointer / touch devices or toggleable in Settings):
  - Left thumb: floating steer buttons (or tilt toggle off by default).
  - Right thumb: Throttle, Brake, large Nitro pill, compact Shunt L/R + Drift icons.
- **Input Buffering**: Shunt/Reset/Camera press buffers for `150 ms` so actions never drop between visual frame and fixed physics step.

---

## 6. Save Schema & Versioning (`localStorage`)

Storage key: `scorchline_save_v1` (with pure JSON export/import string in Settings for backup).

```ts
export const SAVE_SCHEMA_VERSION = 1;

export interface SaveData {
  schemaVersion: number;
  createdAtIso: string;
  updatedAtIso: string;
  profile: {
    callsign: string;          // default "DRIFTER-01"
    scrap: number;             // current wallet (>= 0, integer)
    totalScrapEarned: number;
    xp: number;                // cumulative XP (>= 0)
    rank: number;              // 1..30 derived from XP curve
    takedownsTotal: number;
    winsTotal: number;
    racesCompleted: number;
    playTimeSec: number;
  };
  garage: {
    selectedVehicleId: VehicleId;
    unlockedVehicleIds: VehicleId[];
    upgrades: Record<VehicleId, UpgradeLevels>; // 7 keys, each 0..5 (0=stock, 1..5=paid)
    paintChoices: Record<VehicleId, string>;    // hex or livery ID
  };
  campaign: {
    unlockedTier: number;      // 1..5
    events: Record<string, EventProgress>; // keyed by eventId (30 campaign events)
    defeatedWarlords: string[];
  };
  timeTrials: Record<string, TimeTrialRecord>; // keyed by routeId (best time + compressed ghost)
  achievements: string[];
  settings: GameSettings;
}

export interface EventProgress {
  completed: boolean;
  bestPosition: number;        // 1..8
  bestTimeSec: number | null;
  bestScore: number;
  medal: 'none' | 'bronze' | 'silver' | 'gold';
  stars: number;               // 0..3
  claimCount: number;          // guards first-clear bonus
}

export interface UpgradeLevels {
  engine: number;      // 0..5
  turbo: number;       // 0..5
  tires: number;       // 0..5
  suspension: number;  // 0..5
  nitro: number;       // 0..5
  armor: number;       // 0..5
  ramWeapons: number;  // 0..5
}
```

### 6.1 Migration & Corruption Guard
- `loadSave()` validates schema shape strictly (finite numbers, non-negative wallet, valid `vehicleId` strings clamped to unlocked list).
- Unknown older `schemaVersion` passes through `migrateSave(raw)` step-by-step (`v0 -> v1`, etc.).
- Corrupt JSON triggers fallback to fresh default profile AND preserves raw string under `scorchline_save_corrupt_backup` so user data isn't silently destroyed.
- **Ghost Serialization**: sampled at `10 Hz` (position XYZ quantized `0.1 m` + yaw quantized `0.01 rad` as compact `Int16Array` → base64 string, ~4–6 KB per 3-minute ghost, well under `localStorage` 5 MB quota). Cap stored ghosts to top 10 routes (`~60 KB` max).

---

## 7. Accessibility & Settings (`GameSettings`)

| Setting | Options / Range | Default | Notes |
| --- | --- | --- | --- |
| Master Volume | `0% – 100%` | `80%` | Persists immediately |
| Music Volume | `0% – 100%` | `65%` | Streams from `public/assets/audio/music/manifest.json` |
| SFX Volume | `0% – 100%` | `85%` | Engine, impacts, tires, nitro, UI |
| Ambient / Wind | `0% – 100%` | `55%` | Dust storms, atmosphere bed |
| Graphics Preset | `Low` · `Medium` · `High` · `Ultra` | `High` | Auto-selects `Medium` on mobile/integrated heuristic on first launch |
| Camera Mode | `Chase` · `Close` · `Hood` · `Cinematic` | `Chase` | Cycle live with `C` |
| Speed Unit | `KM/H` · `MPH` | `KM/H` | Pure display conversion (`0.621371`) |
| HUD Scale | `80%` · `100%` · `120%` | `100%` | Scales DOM CSS root variable `--hud-scale` |
| AI Difficulty | `Easy` · `Medium` · `Hard` · `Fury` | `Medium` | Independent multiplier table in `MATH_BIBLE.md §8` |
| Reduced Camera Shake | `Off` · `On` (25% intensity) | `Off` | Also halves hitstop flash & eliminates strobe |
| Colorblind Indicators | `Standard` · `Deuteranopia` · `Protanopia` · `Tritanopia` | `Standard` | Swaps minimap markers, hazard glows, nitro bar, position colors to high-contrast safe palettes + distinct icon shapes (triangle/diamond/square) |
| Steering Assist | `Off` · `Low` · `High` | `Low` | Modulates counter-steer drift stabilization |
| Touch Controls | `Auto` · `Always On` · `Off` | `Auto` | Responsive mobile support |
| Subtitles / Callouts | `On` · `Off` | `On` | Text cues for Warlord warnings, hazard alerts, lap events |
| Reset Progress | Double-confirm modal | — | Exports backup hint before wipe |

---

## 8. Offline, Licensing & Publish Checklist

- [ ] `npm.cmd run typecheck` exits `0` with strict TS enabled.
- [ ] `npm.cmd test` passes 100% of math/spline/physics/economy unit tests.
- [ ] `npm.cmd run build` generates self-contained `dist/` using `base: './'`.
- [ ] Preview build served from `dist/` loads cleanly with **zero console errors**, **zero 404s**, and **zero uncaught promise rejections**.
- [ ] All external 3D models & PBR textures in `public/assets/` verified as CC0 / Public Domain / CC-BY with valid headers and recorded in `docs/CREDITS_MODELS.md`.
- [ ] All music tracks in `public/assets/audio/music/` verified non-copyright (CC0 / CC-BY) with valid MP3/OGG headers and recorded in `docs/CREDITS_AUDIO.md` + `manifest.json`.
- [ ] Combined credits surfaced clearly in-game (**Credits** screen) and root `CREDITS.md` (mandatory for CC-BY compliance).
- [ ] Title **SCORCHLINE** and all vehicle/route/boss names audited free of film/game trademarks.
- [ ] Tested at 1280×720 and 1920×1080 across **Title → Menu → Garage → Race → Pause → Results** with captured screenshots verified visually.
- [ ] Keyboard, Gamepad polling path, and touch overlay verified non-blocking.
- [ ] `localStorage` save/reload persistence verified across refresh.
- [ ] `dist/` zip works offline when hosted via any static server (itch.io HTML5 checklist compliant: `index.html` at root, relative paths only, audio resumes after user click).
