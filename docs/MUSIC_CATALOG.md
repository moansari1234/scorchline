# SCORCHLINE — Music Catalog & Adaptive Audio Design Spec (`MUSIC_CATALOG.md`)

**Game:** **SCORCHLINE** (Original IP Post-Apocalyptic 3D Combat-Racing)  
**Verified Soundtrack Count:** **25 distinct full MP3 tracks** (`8` CC0 1.0 Public Domain + `17` CC BY 4.0)  
**Total Bundle Size:** **108.43 MB** (`113,692,718` bytes) · **Total Runtime:** **54:31** (`54.5 min`)  
**Format:** Universal MPEG Layer-III (`.mp3`) — plays natively in Chrome, Edge, Firefox, Safari macOS/iOS, and Tauri/Electron WebViews  
**Runtime Manifest:** [manifest.json](../public/assets/audio/music/manifest.json) (loaded dynamically via `./assets/audio/music/manifest.json`)  
**Full Attribution & Credits:** [CREDITS_AUDIO.md](./CREDITS_AUDIO.md)

> **Source Availability Note:** **FreePD.com** permanently closed (notice displayed on homepage: *"2008–2025 — permanently closed"*). Rather than scraping mirrors or using questionable aggregators, every track was curated directly and unauthenticated from primary creator/open-license sources:
> - **Incompetech.com** (Kevin MacLeod — official `pieces.json` catalog, **CC BY 4.0** — `17` tracks)
> - **OpenGameArt.org** (individual verified CC0 1.0 pages — `8` tracks)
>
> All 25 files are **100% unmodified creator MP3s**, verified on disk for valid MPEG Layer-III frame headers, exact byte sizes, sample rates, bitrates, and real playable durations (zero HTML error pages, zero watermarks, zero copyright claims).

---

## 1. Category & Region Breakdown

| Category / Region | Track Count | Slot Range | Paired Routes / Screens |
| --- | :---: | :---: | --- |
| **Menu / Garage / Map / UI** | **6** | `track_01`–`track_06` | Title/Main Menu, Garage, World Map, Victory Fanfare, Wreck/Defeat, Credits |
| **USA Wasteland Racing & Combat** | **11** | `track_07`–`track_17` | 7 USA routes (`usa_mojave_bloodway` → `usa_texas_scrapway`) & Storm/Warlord variants |
| **Europe Autobahn & Alpine Racing** | **5** | `track_18`–`track_22` | `eu_ruhrbahn_zero` & `eu_alpine_fracture` (+ Reverse / Warlord variants) |
| **India Thar Monsoon & Grand Finale** | **3** | `track_23`–`track_25` | `in_thar_monsoon` (Golden Hour, Reverse Dusk, Grand Fury Finale Showdown) |
| **TOTAL** | **25** | `track_01`–`track_25` | **100% coverage of `SPEC_SHEET.md` & `ROUTE_ATLAS.md`** |

---

## 2. Complete 25-Track Verified Soundtrack Table

| Slot | Title | Artist | Filename (`public/assets/audio/music/`) | Category (Region) | Screen / Route Pairing | License | Length | BPM | Size | Audio Spec | Loop | Vibe / Mood Notes |
| :---: | --- | --- | --- | --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| `track_01` | **Smoking Gun** | Kevin MacLeod | `01-menu-scorchline-anthem.mp3` | Menu | Main Menu / Title Screen | `CC BY 4.0` | 3:08 | 88 | 7.24 MB | 320 kbps / 48000 Hz | Yes | Gritty Western desert suspense, dark, brooding |
| `track_02` | **Lone Scavenger** | vitalezzz | `02-garage-lone-scavenger.mp3` | Menu | Garage / Vehicle Upgrade Bay | `CC0 1.0` | 3:12 | — | 7.35 MB | 320 kbps / 44100 Hz | Yes | Dusty solo guitar, post-apocalyptic calm, reflective |
| `track_03` | **Industrial Cinematic** | Kevin MacLeod | `03-map-industrial-cinematic.mp3` | Menu | World Map / Campaign Select / Event Briefing | `CC BY 4.0` | 4:04 | 110 | 7.46 MB | 256 kbps / 44100 Hz | Yes | Desertified wasteland, driving industrial suspense |
| `track_04` | **The Curtain Rises** | Kevin MacLeod | `04-ui-victory-fanfare.mp3` | UI Sting | Race Victory / Podium / Championship Win (one-shot) | `CC BY 4.0` | 0:28 | 112 | 0.86 MB | 256 kbps / 44100 Hz | No | Triumphant epic brass and timpani fanfare |
| `track_05` | **Mourning Song** | Kevin MacLeod | `05-ui-wreck-defeat.mp3` | UI Sting | Wrecked / Race Defeat / Elimination (one-shot) | `CC BY 4.0` | 1:32 | 57 | 3.62 MB | 320 kbps / 44100 Hz | No | Somber low strings, dark aftermath dirge |
| `track_06` | **Long Road Ahead** | Kevin MacLeod | `06-credits-long-road-ahead.mp3` | Menu | Credits / Campaign Epilogue | `CC BY 4.0` | 2:26 | 74 | 5.58 MB | 320 kbps / 44100 Hz | Yes | Reflective battle aftermath, somber rising to triumph |
| `track_07` | **Robo-Western** | Kevin MacLeod | `07-usa-robo-western.mp3` | Racing (USA) | Mojave Bloodway (Day / Reverse) | `CC BY 4.0` | 1:01 | 124 | 2.33 MB | 320 kbps / 48000 Hz | Yes | Morricone-inspired glitchy desert action guitar |
| `track_08` | **Burn The World Waltz** | Kevin MacLeod & Alexander Nakarada | `08-usa-burn-the-world.mp3` | Racing (USA) | Mojave Bloodway (Dusk Storm) | `CC BY 4.0` | 3:20 | 177 | 3.82 MB | 160 kbps / 44100 Hz | Yes | Aggressive heavy metal guitars, relentless speed |
| `track_09` | **Metalmania** | Kevin MacLeod | `09-usa-metalmania.mp3` | Racing (USA) | Bonneville Rust Flats (Day / Reverse) | `CC BY 4.0` | 3:10 | 150 | 5.81 MB | 256 kbps / 44100 Hz | Yes | High-octane heavy metal riffs, nitro sprint |
| `track_10` | **Noise Attack** | Kevin MacLeod | `10-usa-noise-attack.mp3` | Racing (USA) | Bonneville Rust Flats (Warlord #1 Storm) | `CC BY 4.0` | 2:35 | 65 | 5.92 MB | 320 kbps / 44100 Hz | Yes | Dark heavy desert rock, thunderous drums & organ |
| `track_11` | **Exhilarate** | Kevin MacLeod | `11-usa-exhilarate.mp3` | Racing (USA) | Red Mesa Gorge (All Variants) | `CC BY 4.0` | 2:26 | 170 | 5.55 MB | 320 kbps / 44100 Hz | Yes | Fast aggressive driving rock & synth edge |
| `track_12` | **Chipper** | Kevin MacLeod | `12-usa-chipper.mp3` | Racing (USA) | Route 66 Bone Yard (Dusk / Reverse) | `CC BY 4.0` | 1:25 | 116 | 3.13 MB | 299 kbps / 44100 Hz | Yes | Raw stripped-down distortion guitar rock |
| `track_13` | **Action Track** | LushoGames | `13-usa-action-track.mp3` | Racing (USA) | Route 66 Bone Yard (Midnight Flare Showdown) | `CC0 1.0` | 2:19 | — | 2.12 MB | 128 kbps / 44100 Hz | Yes | Live recorded guitar & bass action groove |
| `track_14` | **Megasong** | Emma_MA | `14-usa-megasong.mp3` | Racing (USA) | Detroit Foundry Run (All Variants) | `CC0 1.0` | 3:44 | — | 5.13 MB | 192 kbps / 44100 Hz | Yes | Instrumental heavy metal chase |
| `track_15` | **Mechanolith** | Kevin MacLeod | `15-usa-mechanolith.mp3` | Racing (USA) | Hoover Dustbowl Dam (All Variants) | `CC BY 4.0` | 0:55 | 141 | 2.11 MB | 320 kbps / 44100 Hz | Yes | Massive industrial-orchestral machine stomp |
| `track_16` | **Desert Loop (Lo-Fi Remaster)** | iamoneabe | `16-usa-desert-loop.mp3` | Racing (USA) | Texas Gulf Scrapway (Day / Reverse) | `CC0 1.0` | 1:04 | — | 2.44 MB | 320 kbps / 44100 Hz | Yes | Dusty lo-fi desert pursuit loop |
| `track_17` | **Burnt Spirit** | Kevin MacLeod | `17-usa-burnt-spirit.mp3` | Racing (USA) | Texas Gulf Scrapway (Warlord #3 Hurricane) | `CC BY 4.0` | 1:55 | 140 | 3.51 MB | 256 kbps / 44100 Hz | Yes | Industrial anvils, pounding brass, aggressive war drums |
| `track_18` | **Hardwar** | cinameng | `18-eu-hardwar.mp3` | Racing (Europe) | Ruhrbahn Zero (Twilight) | `CC0 1.0` | 0:18 | — | 0.69 MB | 320 kbps / 44100 Hz | Yes | Cold industrial techno loop |
| `track_19` | **Club Diver** | Kevin MacLeod | `19-eu-club-diver.mp3` | Racing (Europe) | Ruhrbahn Zero (Reverse) | `CC BY 4.0` | 2:26 | 140 | 5.56 MB | 320 kbps / 44100 Hz | Yes | Dark euro-industrial EBM, relentless highway drive |
| `track_20` | **Chase Pulse** | Kevin MacLeod | `20-eu-chase-pulse.mp3` | Racing (Europe) | Ruhrbahn Zero (Warlord #4 Midnight Storm) | `CC BY 4.0` | 1:57 | 135 | 4.57 MB | 320 kbps / 44100 Hz | Yes | Relentless low-register synth tension & storm pulse |
| `track_21` | **circuit veil** | cinameng | `21-eu-circuit-veil.mp3` | Racing (Europe) | Alpine Fracture (Overcast / Reverse) | `CC0 1.0` | 1:08 | — | 2.57 MB | 320 kbps / 44100 Hz | Yes | Dark electronic cyberpunk highway synth |
| `track_22` | **Chase!** | Wolfgang_ | `22-eu-chase-synth.mp3` | Racing (Europe) | Alpine Fracture (Warlord #5 Showdown) | `CC0 1.0` | 1:17 | — | 2.93 MB | 320 kbps / 44100 Hz | Yes | Fast electronic synth pursuit theme |
| `track_23` | **Electronic Indian tabla tune** | obscure music | `23-in-electronic-tabla.mp3` | Racing/Finale (India) | Thar Monsoon Corridor (Golden Hour) | `CC0 1.0` | 2:07 | — | 4.85 MB | 320 kbps / 44100 Hz | Yes | Driving electronic Indian tabla percussion fusion |
| `track_24` | **Vadodora** | Kevin MacLeod | `24-in-vadodora.mp3` | Racing/Finale (India) | Thar Monsoon Corridor (Reverse Dusk) | `CC BY 4.0` | 3:43 | 97 | 6.80 MB | 256 kbps / 44100 Hz | Yes | Intense sitar, tambura, bansuri, synth & Indian percussion |
| `track_25` | **Black Vortex** | Kevin MacLeod | `25-in-finale-black-vortex.mp3` | Racing/Finale (India) | Thar Monsoon Corridor (Grand Fury Finale Showdown) | `CC BY 4.0` | 2:50 | 163 | 6.48 MB | 320 kbps / 44100 Hz | Yes | Relentless 7/8 hybrid orchestral-synth boss climax |

### 2.1 Streaming & Web Bundle Architecture
- **Zero Initial JS Blocking:** `manifest.json` is fetched asynchronously after first user interaction or during `LOADING`; tracks use `<audio preload="none">` and **only 1 active stream** is buffered at a time (`SPEC_SHEET.md §2`).
- **Average Track Size:** `4.34 MB` (`0.69 MB`–`7.46 MB`). Even on mobile broadband, a single race track streams cleanly within ~0.5–1.5 s.
- **Cross-Browser Reliability:** Pure `.mp3` eliminates Safari/iOS Ogg Vorbis gaps.
- **Gapless-Feel Loop Note:** Tracks marked `Loop: Yes` should use `audio.loop = true` with optional `20–80 ms` tail crossfade only if a second `<audio>` deck is kept warm during transitions. One-shots (`track_04` Victory, `track_05` Defeat) play once (`loop = false`), then fade cleanly into `track_03` (World Map) or `track_02` (Garage) if the player lingers on the Results screen.

### 2.2 Fallback & Graceful Degradation Instructions
If any MP3 fails to load (offline subpath error, corporate firewall, missing file in partial build, or browser autoplay block):
1. **Autoplay Unlock:** Create/resume `AudioContext` and trigger pending music playback on the first `pointerdown`, `keydown`, or `gamepadconnected` event. Never throw an unhandled Promise rejection from `audio.play()`.
2. **Track Load Error Fallback:** On `error` event on the `<audio>` element, log a single non-fatal `console.warn('[AudioEngine] Missing track:', slot)`, retry once with the next track in the same `region`/`category` pool, and if **all** MP3s are unavailable (e.g., stripped dev build), fall back to a subtle Web Audio API procedural desert wind + low rhythmic sub-pulse drone (`ambient` bus) so the game stays atmospheric and 100% playable.
3. **Mute / Zero-Volume Fast Path:** When `Master === 0` or `Music === 0` (or `M` mute toggle is active), pause the streaming `<audio>` element to save CPU/battery and resume smoothly at the current timestamp when unmuted.
4. **Static Path Note:** Always resolve via relative `./assets/audio/music/<filename>` (compatible with `vite.config.ts` `base: './'` for itch.io, GitHub Pages, Vercel, Tauri, and Electron).

---

## 3. Adaptive Audio & Procedural SFX Design Spec (Web Audio API)

**Budget:** **0 MB extra download!** All combat, engine, tire, nitro, weather, and UI SFX are synthesized in real time via Web Audio API inside `src/audio/AudioEngine.ts` (well under `SPEC_SHEET.md`'s `≤ 8 MB` decoded SFX cap).

### 3.1 Bus Routing & Gain Topology
Matches `SPEC_SHEET.md §7` Settings sliders (`Master`, `Music`, `SFX`, `Ambient / Wind`):

```text
[Music <audio> MediaElementSource] ──► musicGain ──► duckGain ────────────────┐
[Engine + Exhaust + Turbo + Shift] ──► engineGain ─┐                          │
[Tires + Impact + Spike + Nitro]   ──► sfxBusGain ─┴► sfxMasterGain ──► comp ─┼► masterGain ─► destination
[UI Metallic Clicks / Alerts]      ──► uiGain (bypasses Pause duck!) ─────────┤
[Wind / Sandstorm / Rain Bed]      ──► ambientGain ──► ambientDuckGain ───────┘
```
- **DynamicsCompressorNode** (subtle safety glue limiter on SFX bus): `threshold = -10 dB`, `knee = 12 dB`, `ratio = 4`, `attack = 0.003 s`, `release = 0.14 s` — prevents distortion during multi-car pileups.
- **Volume Curve:** Use perceptual quadratic taper (`gain = sliderValue * sliderValue`) for natural ear loudness response across `0..1`.

### 3.2 Dynamic Ducking & State Transitions
| Trigger Event | Target Bus | Attenuation | Attack | Hold | Release |
| --- | --- | :---: | :---: | :---: | :---: |
| `PAUSED` state | `music` + `engine` + `ambient` | `-12 dB` (`0.25×`) | `80 ms` | Until resume | `220 ms` |
| **Takedown / Explosion** | `music` | `-6 dB` (`0.50×`) | `25 ms` | `450 ms` | `900 ms` |
| **Hard Collision (`J > 3500 N·s`)** | `music` | `-3.5 dB` (`0.67×`) | `15 ms` | `180 ms` | `500 ms` |
| **Wrecked Respawn (`1.6 s`)** | `music` + `engine` | Low-pass `450 Hz` + `-10 dB` | `60 ms` | `1.3 s` | `600 ms` |
| **Victory / Defeat Sting (`track_04`/`05`)** | `ambient` + `engine` | `-9 dB` | `100 ms` | Sting duration | `1.2 s` |
| **Route / Menu Track Switch** | `music` | Crossfade (`0 → 1`) | `600 ms` | — | `600 ms` |

### 3.3 Vehicle Powertrain Synthesis (Zero-Sample Procedural V8 / V6 / Diesel)
Drives directly from `MATH_BIBLE.md §4.3` telemetry (`rpm`, `rpmIdle=900`, `rpmRed=7200/6200`, `throttle`, `gearIndex`, `turboSpool ∈ [0,1]`, `nitroActive`, `isAirborne`, `vehicleClass`):

1. **Layered Engine Harmonics (Per Player Rig; Lightweight Single-Osc Fallback for Nearest 3 AI Rigs):**
   - **Fundamental Frequency:** `f0 = (rpm / 60) * cylinders / 2` (V8 = `4` firing pulses/rev → `60 Hz` idle at `900 RPM`, `480 Hz` at `7,200 RPM`; V6 Dune Ripper = `3` pulses/rev; Heavy Hauler / Behemoth diesel = `3` pulses/rev pitched `0.78×` lower + sub-octave growl).
   - **Oscillator Stack:**
     - `Osc A`: `sawtooth` at `f0` (crisp exhaust rasp)
     - `Osc B`: `triangle` at `f0 * 0.5` (deep cylinder thump / sub body)
     - `Osc C`: `sawtooth` at `f0 * 1.012` (detuned chorus grit for unruly wasteland cams)
     - **Idle Lope:** Subtle `3–5 Hz` amplitude modulation when `throttle < 0.08 && rpm < 1500` so the V8 *chugs* audibly in Garage & Start Grid!
   - **Waveshaper Grit:** Soft `tanh(k * x)` drive (`k = 1.6 + throttle * 2.2`) feeding a resonant **Biquad Low-Pass** (`cutoff = 280 + normRpm * 2400 + throttle * 900 Hz`, `Q = 1.4`).
   - **Gain Modulation:** `0.18 + 0.34 * throttle + 0.14 * normRpm` (drops smoothly by `0.35×` during airborne clutch free-rev or shift cut).
2. **Supercharger Whine (Interceptor V8, Muscle, Behemoth):**
   - `sine`/`triangle` oscillator at `f_sc = 620 + normRpm * 2600 + turboSpool * 650 Hz`, passed through narrow `bandpass` (`Q = 5.0`), subtle gain `0.02 + turboSpool * 0.09`.
3. **Turbo Blow-Off Valve (BOV Flutter on Upshift / Throttle Lift):**
   - Triggers when `turboSpool` drops from `> 0.55` to `< 0.30` or on gear upshift (`0.11 s` clutch cut from `MATH_BIBLE.md §4.3`).
   - White-noise burst shaped with fast `bandpass` sweep `3400 Hz → 900 Hz` over `220 ms`, modulated with `18 Hz` flutter AM (`stututu` turbo chop on Euro Rally Scrapper & Autobahn Interceptor!).
4. **Gear-Shift Exhaust Pop / Backfire:**
   - Triggers on every upshift (`gearIndex++`) and high-RPM overrun (`throttle == 0 && normRpm > 0.72`).
   - `45 ms` low-pass filtered noise crack (`180–650 Hz`) + pitched sine thump `140 Hz → 48 Hz` (`65 ms`).

### 3.4 Surface & Tire Friction SFX
Drives from `MATH_BIBLE.md §2.3` (`surfaceId`) and `§4.1` (`slipAngle`, `slipRatio`, `isGrounded`):
- **Continuous Looping Filtered Noise Buffer** (2-second seamless stereo white/pink noise generated once at init):
  - **Asphalt / Concrete / Cracked Asphalt:** High-pitched rubber squeal (`bandpass`, `center = 950 + speedFactor * 450 Hz`, `Q = 6.5`) activates smoothly when `|slipAngle| > 0.12 rad` or `|slipRatio| > 0.25` or `handbrake`.
  - **Gravel / Red Dirt / Sand / Salt Flat:** Broad dry hiss/crunch (`bandpass`, `center = 1600–2800 Hz`, `Q = 1.2`) plus subtle low rumble (`lowpass 220 Hz`) scaled by `speed * dustMult`.
  - **Red Mud (Thar Monsoon):** Wet squelch low-mid noise (`bandpass 380–720 Hz`, `Q = 2.0`).
  - **Steel Grate (Foundry / Bridges):** Metallic hollow hum (`bandpass 260 Hz`, `Q = 8.0` + `110 Hz` resonant drone).
  - **Oil Slick:** Damped glide whoosh (`lowpass 650 Hz`, removes squeal — conveys instant zero-grip loss!).
- **Hard Jump Landing Thud (`|v_y_hit| > 5.0 m/s`):** Suspension compression thump (`80 Hz → 32 Hz` sine + low-pass noise `240 ms`) scaled by impact velocity.

### 3.5 Combat, Collision, Nitro & Pickup SFX
| SFX Event | Trigger Condition | Synthesis Recipe |
| --- | --- | --- |
| **Metallic Collision Crunch** | `CombatEvent` or guardrail `\|v_n\| > 2.0 m/s` | Band-limited noise burst (`600–2200 Hz`, `140–260 ms`) + 3 inharmonic FM/metal clang oscillators (`312`, `479`, `841 Hz` rapid exponential decay) + sub thud (`95 → 28 Hz`). Volume scaled by `clamp(J / 12000, 0.15, 1.0)`. |
| **Spiked Bumper Shred** | Attacker has `spikeMult > 1.0` on ram hit | Layered above collision: harsh high-pass (`3200 Hz`) sawtooth scrape sweep (`900 → 2400 Hz`, `160 ms`) + crackle sparks. |
| **Guardrail Scrape Loop** | Continuous wall rub (`\|v_n\|` small, `offRoad` clamped) | Looping metallic shriek (`bandpass 2600 Hz`, `Q = 5.5`) amplitude-modulated by speed. |
| **Side-Shunt Whoosh + Hydraulic Clank** | `Q` / `E` shunt trigger | `90 ms` pneumatic hiss (`bandpass 1200 → 400 Hz`) + sharp metallic piston pop. |
| **Nitro Afterburner Roar** | `nitroActive == true` | Sustained wide roar: pink noise (`lowpass 900 Hz → 2400 Hz`) + detuned sawtooth jet sub (`65 Hz`), soft fade-out (`180 ms`) + overheat hiss warning beep if `overheated == true`. |
| **Nitro Pad Surge** | Crossing boost pad | Ascending synth sweep (`180 → 720 Hz`, `350 ms`) + turbine punch. |
| **Explosion / Takedown** | `hp <= 0` / Barrel detonation | Multi-stage boom: sub sine drop (`110 → 22 Hz`, `650 ms`) + heavy low-pass noise (`800 → 120 Hz`, `1.1 s`) + scattered metallic shrapnel ticks. |
| **Scrap Pickup** | Collecting scrap cache | Crisp twin-tone anvil/wrench chime (`880 Hz → 1320 Hz`, `110 ms`, triangle + shimmer). |
| **Repair Drum** | Collecting repair drum | Pneumatic hiss + warm rising chord triad (`330 / 440 / 660 Hz`, `240 ms`). |
| **Countdown 3-2-1-GO** | `COUNTDOWN` state | Industrial klaxon/anvil beats: 3× sharp `440 Hz` metallic pulse (`160 ms`), final `GO!` `880 Hz` dual brass-saw stab + sub punch (`400 ms`). |
| **War Horn (`H` key)** | Player horn / Warlord arrival | Iconic menacing twin-detuned low brass/diesel foghorn chord (`92 Hz` + `110 Hz` + `138 Hz` sawtooth through warm `600 Hz` low-pass, `800 ms`). |

### 3.6 Ambient / Weather Beds (Driven by `ambientGain`)
- **Desert Wind / Sandstorm:** Dual slow-LFO-swept pink-noise bandpass filters (`240–720 Hz`, LFO `0.08–0.19 Hz`) panning gently L↔R; intensity scales `2.5×` during storm gusts & `usa_bonneville_rust` / `usa_mojave_bloodway` dusk storm.
- **Autobahn Twilight Rain / Alpine Sleet:** High-shelf filtered pink noise (`2200–5500 Hz`) + distant thunder low rumble (`40–90 Hz` slow swell on storm flashes).
- **Thar Monsoon Gale:** Combined heavy wind roar + steady rain curtain + occasional distant thunder roll on lightning flash.
- **Garage Ambience:** Low industrial hum (`55 Hz` distant generator) + sparse subtle wind outside hangar.

### 3.7 UI Metallic Micro-SFX (Bypasses Pause Duck)
- **Button Hover:** Tiny dry relay tick (`1800 Hz` sine/noise, `18 ms`, `-18 dB`).
- **Button Confirm / Equip Upgrade:** Heavy bolted latch clunk (`190 Hz → 70 Hz` thud + `2200 Hz` metal click, `75 ms`) + subtle hydraulic hiss on Upgrade install.
- **Back / Cancel / Error:** Double muffled dull thud (`140 Hz → 95 Hz`, `90 ms`).
- **Unlock / Achievement / Medal Stamp:** Distorted steel gong chime (`220 / 330 / 495 Hz`, `550 ms`).

---

## 4. Verification Summary
All 25 MP3 files were validated directly on disk via MPEG Layer-III frame-header inspection (checking `ID3` / `0xFF 0xFB` sync bytes, frame-walking duration, bitrate, sample rate, channel layout, and non-zero size). No HTML error pages, broken streams, or duplicate files exist in `public/assets/audio/music/`.
