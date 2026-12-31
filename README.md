# SCORCHLINE

**Post-Apocalyptic 3D Combat Racing** built with **Vite + TypeScript + Three.js**.

An original-IP, publishable, offline-capable WebGL2 combat racer featuring 10 handcrafted routes across **USA (70%) · Europe (20%) · India (10%)**, 30 campaign events, 8 articulated playable War Rigs, 4-wheel raycast Pacejka physics, combat ramming & side-shunts, 25 properly credited CC0/CC-BY music tracks, procedural Web Audio V8 foley, and verified CC0 1K PBR assets.

---

## Features

- **10 Handcrafted Closed-Loop Routes / 30 Campaign Events (`70 / 20 / 10` Split)**
  - **USA (7 routes / 21 events):** *Mojave Bloodway*, *Bonneville Rust Flats*, *Red Mesa Gorge*, *Route 66 Bone Yard*, *Detroit Foundry Run*, *Hoover Dustbowl Dam*, *Texas Gulf Scrapway*
  - **Europe (2 routes / 6 events):** *Ruhrbahn Zero*, *Alpine Fracture*
  - **India (1 route / 3 events):** *Thar Monsoon Corridor* (Grand Fury Finale)
  - Variants: **Standard**, **Reverse**, and **Storm / Night / Warlord Showdown**
- **8 Playable Articulated War Rigs (4 Classes)**
  - *Interceptor V8 Coupe*, *Dune Ripper Buggy*, *Twin-Axle Muscle Rat*, *Euro Rally Scrapper*, *War Hauler Armored Truck*, *Autobahn Interceptor*, *Kala-Bhairav Monsoon Beast*, *Wasteland Behemoth Rig*
  - 6×6 twin rear axles, steering pivots, spinning knobby/turbine wheels, animated superchargers, exhaust flaps, glowing brakes, nitro afterburners, progressive damage, and 6 wasteland liveries
- **Real Physics & Combat (`FIXED_DT = 1/120 s`)**
  - Centripetal Catmull-Rom splines, twist-free Bishop frames, banked corners, 4-wheel raycast spring-damper suspension, anti-roll bars, Pacejka combined-slip tire model across 10 surface types, 6-speed gearbox & turbo spool, aero drag/downforce
  - Rigid-body OBB ramming impulses with yaw torque, directional armor zones, spike bumper bonus, pneumatic side-shunt (`Q`/`E`), drafting, nitro thermal/overheat cycle, jumps, wreck/respawn shield
- **Modes & Progression**
  - **30-Event Championship Campaign** (17 Circuits · 7 Eliminations · 6 Warlord Showdowns)
  - **Quick Race**, **Time Trial** (10 Hz base64 ghosts + developer Silver target ghost), **Free Roam**
  - **Scrap Economy**, **7 × 5 Garage Upgrades**, XP Rank `1–30`, 16 Achievements, versioned `localStorage` save (`scorchline_save_v1`) with JSON export/import & corruption recovery
- **Audio & Visuals**
  - **25 verified non-copyright MP3 music tracks** (`17 CC BY 4.0`, `8 CC0 1.0`) streamed with dual-deck crossfades, dynamic ducking, and radio skip
  - Real-time procedural Web Audio V8 engine harmonics, supercharger whine, BOV/shift pop, surface-specific skids, nitro roar, storm wind, and metallic combat SFX
  - WebGL2 **ACES Filmic** renderer, 5 CC0 1K HDRI skies, 12 seamless 1K PBR sets, 53 CC0 GLB props, `Low / Medium / High / Ultra` presets, colorblind-safe HUD/minimap palettes

---

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Throttle | `W` / `↑` | `RT` |
| Brake / Reverse | `S` / `↓` | `LT` |
| Steer | `A` / `D` or `←` / `→` | `LS` |
| Handbrake / Drift | `Space` | `B` |
| Nitro Afterburner | `Shift` / `N` | `A` / `X` |
| Side-Shunt Left / Right | `Q` / `E` | `LB` / `RB` |
| Look Back | `B` / `Tab` / `V` | `RS Click` |
| Cycle Camera (`Chase`/`Close`/`Hood`/`Cinematic`) | `C` | `Y` |
| Reset to Track | `R` | `View` |
| Pause | `Esc` / `P` | `Start` |
| Mute Toggle | `M` | — |
| War Horn | `H` | — |

Touch controls auto-appear on coarse-pointer/mobile devices (or toggle in **Settings**).

---

## Development, Testing & Build

```bash
npm install
npm run dev         # Local dev server (http://127.0.0.1:5173)
npm run typecheck   # Strict TypeScript check
npm run test        # Vitest math / spline / physics / save / economy suites
npm run build       # Production static bundle in dist/ (base: './')
npm run preview     # Preview built dist/ locally
```

*(On Windows PowerShell with script execution restricted, use `npm.cmd` and `npx.cmd`.)*

---

## Deployment

`vite.config.ts` sets `base: './'`, so `dist/` deploys cleanly without path edits to:
- **itch.io HTML5:** Zip the *contents* of `dist/` with `index.html` at zip root.
- **GitHub Pages / Vercel / Netlify / S3 / local static HTTP:** Publish `dist/`.

> **Optional audio optimization:** The 25 unmodified CC0/CC-BY MP3s in `public/assets/audio/music/` total `108.43 MB` (`preload="none"` streamed on demand, so initial page load stays tiny). For ultra-compact mirrors (e.g., strict itch.io upload limits), you may optionally transcode to 96 kbps mono/stereo VBR MP3 with `ffmpeg` while keeping all attributions in `CREDITS.md` and `manifest.json`.

---

## Credits & Licensing

All 3D models, PBR textures, HDRI skies, and music tracks are verified **CC0 1.0 Public Domain** or **CC BY 4.0** with full attributions in [CREDITS.md](./CREDITS.md) and the live in-game **Credits** screen.
