# SCORCHLINE — Game Design Document (`GAME_DESIGN.md`)

**Tagline:** *Burn the Line. Break the Convoy.*
**Setting:** Scorched near-future collapsed highway networks across **USA (70%)**, **Europe (20%)**, and **India (10%)** — sun-bleached steel, rusted concrete, oil smoke, crimson dust storms, and deafening supercharged engines.
**Tone:** Sun-baked visceral intensity — gritty tactile scrapyard machines, cinematic horizon scale, readable high-contrast silhouettes, punchy arcade-sim combat physics. Zero cartoon fluff, zero muddy illegible darkness.

---

## 1. Design Pillars

1. **Weight Meets Ferocity (Tactile Physics)**: Every War Rig feels heavy, sprung, and alive — nose dives under braking, squats on V8 launch, rolls onto outer tires through banked canyon sweepers, throws gravel and spark trails, and carries momentum into bone-rattling rams.
2. **Speed Feeds Combat, Combat Feeds Speed**: Drifting, drafting, near-misses, smashing hazards, and shunting rivals **charge Nitro**. Burning Nitro multiplies **ramming damage** and pushes rivals off-line into canyon walls or mines.
3. **Readable Wasteland Spectacle**: Even in dust storms or dusk, the racing line reads instantaneously via high-contrast tire-worn road ribbons, rusted guardrails, glowing red-amber apex flares, billowing dust beacons, and distant skyline landmarks.
4. **Global Road-War Identity (70 / 20 / 10)**: Grounded in 7 iconic American wasteland arteries, 2 shattered European megastructure highways, and 1 dramatic Rajasthan monsoon finale corridor — visually distinct lighting, architecture, props, and soundtrack per region.
5. **Fair, Zero-Grind Mastery**: Instant fun on lap 1 with forgiving recovery (`2.5 s` respawn shield, counter-steer drift assist, smart rubber-banding ceiling); deep skill ceiling via manual drift chains, clean apexes, spike-angle shunts, launch boosts, and Gold-medal Time Trial ghosts.

---

## 2. Core Gameplay Loop

```
[Select Event / Track & War Rig]
          │
          ▼
[Countdown Launch Boost → Pack Battle]
          │
          ▼
  ┌─► Drift / Draft / Jump / Near-Miss / Scrap Pickup ─► Charge Nitro ─┐
  │                                                                     │
  └── Ram / Side-Shunt / Spike Takedown ◄── Burn Nitro & Boost Speed ───┘
          │
          ▼
[Finish (or Eliminate Warlord) → Position + Medal + Combat/Style Score]
          │
          ▼
[Earn Scrap + XP → Unlock New War Rigs / Upgrade 7 Systems / Rank Up]
          │
          ▼
[Advance Tier (USA T1–3 → Europe T4 → India T5 Grand Fury Finale)]
```

---

## 3. Game Modes

| Mode | Grid Size | Format | Progression Impact |
| --- | --- | --- | --- |
| **Championship Campaign** | 8 rigs (player + 7 AI) | 30 handcrafted events across 5 Tiers (**21 USA / 6 EU / 3 IN**) mixing **Circuit Races (17)**, **Elimination Knockouts (7)**, and **Warlord Showdowns (6)**. | Unlocks tiers, Warlord pink-slip rigs, Scrap, XP, Medals, Achievements. |
| **Quick Race** | 2–8 rigs (custom) | Pick any unlocked route, variant (Day / Reverse / Storm), laps (1 / 3 / 5), AI difficulty. | Awards scaled Scrap (60% rate) & XP; zero grind gate. |
| **Time Trial** | Solo + Ghost | 3 flying laps against Bronze/Silver/Gold target times & personal best/developer target ghost car. | Awards first-time medal Scrap bonuses + leaderboard PB & ghost storage. |
| **Warlord Elimination / Showdown** | 1v1 Boss + 2 Escorts (Showdown) / 8-rig Knockout | In **Elimination**, last-place rig explodes every `35 s` (after 1st grace window `45 s`). In **Warlord Showdown**, defeat the armored boss rig by either finishing ahead OR wrecking it twice before the finish line. | Awards Warlord badge, boss payout, & unlocks 2 bonus rigs free. |
| **Free Roam / Test Track** *(Optional post-MVP hook)* | Solo | Open loop with endless fuel/nitro refill, jump pads, and damage toggle for tuning rigs & camera testing. | Zero Scrap/XP; pure sandbox testing. |

---

## 4. Combat-Racing Mechanics

### 4.1 Ramming & Side-Shunt
- **Standard Ram**: Any contact with closing normal velocity `v_close >= 4.0 m/s` triggers metallic crunch SFX, spark burst, directional hitstop (on high-speed impacts `>= 14 m/s`), impulse exchange, and HP damage scaled by mass ratio, impact angle, armor zone, and active Nitro.
- **Side-Shunt (`Q` / `E` or `LB` / `RB`)**: Instant lateral pneumatic thruster/steering impulse (`Δv_lat = 5.2 m/s`, `1.4 s` cooldown, costs `6%` Nitro if available or `0%` with weaker `3.8 m/s` shunt when empty). Visually kicks chassis roll and bursts exhaust side-vents. Ideal for slamming rivals into canyon walls, flaming barrels, or off bridge edges!
- **Armored Spike Bonus**: Front/side forged spike bumpers deal **+15% to +58% bonus damage** (per rig + `Ram & Weapons` upgrades) and reflect **30% reduced recoil damage** back to the attacker on clean frontal/30° contacts.
- **Takedown**: Reducing a rival's HP to `0` triggers a **180 ms dramatic slow-mo pulse (`0.40×` time scale)**, fireball explosion, flying tire/panel debris, `+35%` instant Nitro refill, `+250` style score, `+85` instant Scrap burst, and camera rumble.

### 4.2 Nitro Afterburner
- Fuel tank capacity: `100` units (expandable via `Nitro` upgrades).
- **Charge Sources** (details in `MATH_BIBLE.md §5`): Drifting (`+14/s`), Slipstream/Drafting (`+10/s`), Near-Miss (`+10` instant), Jump Airtime (`+8/s`), Scrap Canister pickup (`+22` instant), Rival Ram (`+8`), Takedown (`+35` instant).
- **Activation**: Hold `Shift` when fuel `>= 10` units. Releases twin amber-blue afterburner flames, boosts engine torque `+45%`, temporarily unlocks top-speed governor (`+18%`–`+22%`), ramps camera FOV `+14°`, and increases ram damage output `+30%`.
- **Heat Curve**: Sustained burn past `3.2 s` builds overheat (`> 100%` locks Nitro for `1.8 s` vent cooldown with radiator steam hiss), rewarding rhythmic corner-exit bursts over mindless holding.

### 4.3 Slipstream / Drafting
- Trailing within `6 m – 32 m` behind another rig inside a `±14°` cone builds draft charge (`0 → 1.0` in `0.9 s`).
- While drafting: aerodynamic drag drops up to **`32%`**, wind-rush audio rises, faint white vortex ribbons connect the lead bumper to your hood, and Nitro charges steadily — rewarding slingshot overtakes!

### 4.4 Drift Boost Charge
- Initiating slip angle `>= 12°` (via handbrake tap, brake-turn entry, or power oversteer on dirt/asphalt) at `v >= 16 m/s` starts a Drift Chain.
- Chain tier glow on rear tires: **Tier 1 (Amber, `0.8 s`)** → **Tier 2 (Orange-Red, `1.8 s`)** → **Tier 3 (White-Gold, `3.0 s`)**.
- Releasing the drift cleanly without hitting a hard barrier discharges a micro-surge boost (`+12% / +20% / +30%` thrust for `0.6–1.1 s`) + adds cumulative drift points to the combo bank.

### 4.5 Pickups & Track Hazards

| Element | Visual Signifier | Gameplay Effect |
| --- | --- | --- |
| **Scrap Cache** | Spinning yellow-gold chevron halo over salvage crate / gear pile | `+35`–`+120` Scrap (scales by Tier) + `+22` Nitro + metallic chime. Respawns per lap. |
| **Repair Barrel** | Emerald/teal bolted drum with bold white wrench cross | Restores `+35%` max HP, extinguishes engine fire, cools Nitro heat `-40%`. |
| **Nitro Pad** | Embedded glowing cyan-amber chevron grill on asphalt | Instant `+30` Nitro + `0.9 s` free turbo surge. |
| **Flaming Barrel Gate** | Dual oil barrels with pulsing orange fire plume | Visual choke/apex marker; clipping a barrel launches fiery sparks, `-6%` HP, `-8%` speed, flying barrel physics. |
| **Oil Slick** | Dark glossy rainbow puddle on road surface | Drops tire grip `μ` to `0.38` for `1.2 s` while wheels touch + sprays dark sheen; counter-steer or Nitro straight through! |
| **Mine Zone** | Flashing crimson ground beacons flanking rusted disc mines | `0.45 s` proximity chirp → blast impulse (`Δv_y = 6 m/s`), `-22%` HP, camera shake. AI avoids when possible; prime side-shunt trap! |
| **Dust Storm / Ochre Gale** | Dense rolling wall of volumetric sand streaks + wind howl | Reduces fog sightline to `55–95 m`, applies lateral crosswind gust force (`up to 1,400 N`) forcing steering trim, enhances atmospheric headlight glow. |
| **Rockslide / Debris Fall** | Falling dust plume warning + bouncing boulders on marked cliff zones | Telegraph dust `1.5 s` ahead; colliding deals `-14%` HP & deflects chassis. |
| **Jump Ramp** | Steel truss / busted highway slab with yellow hazard stripes | Launches War Rig airborne (`15°–22°` ramp pitch) for airtime score, shortcut clearance, and dramatic crunch landings. |

---

## 5. Playable Vehicle Roster (8 War Rigs × 4 Classes)

Exact 3D part dimensions, LOD budgets, and materials align 1:1 with `docs/MODELS_CATALOG.md`. All physics figures match `docs/MATH_BIBLE.md §4` and `docs/PROGRESSION_ECONOMY.md §2`.

| # | War Rig Name | ID | Class | Drive | Mass (kg) | Power (kW) | Top Speed (km/h) | HP | Spike Mult | Unlock | Handling Feel |
| :-: | --- | --- | --- | :-: | :-: | :-: | :-: | :-: | :-: | --- | --- |
| 1 | **Interceptor V8 Coupe** | `interceptor_v8` | Interceptor | RWD | 1,420 | 315 | 281 (334 N) | 125 | 1.15× | **Starter (Free)** | Classic snappy nose, playful rear drift, balanced ramming. Iconic blown V8 coupe silhouette with rusted matte-black steel, side pipes, louvers, twin amber headlights. |
| 2 | **Dune Ripper Buggy** | `dune_ripper` | Buggy | AWD | 980 | 215 | 239 (272 N) | 100 | 1.12× | **1,200 Scrap** (Tier 1) | Featherweight jump master; razor dirt grip, effortless airtime, fragile in heavy broadsides. Tubular open roll-cage, exposed suspension, desert spare wheel rack. |
| 3 | **Twin-Axle Muscle Rat** | `twin_axle_muscle` | Muscle | RWD | 1,680 | 370 | 274 (324 N) | 155 | 1.32× | **1,800 Scrap** (or Win Warlord #1) | Brute acceleration & heavy tail-out drifts; cow-catcher plow shreds mid-weight rivals. Exposed dual-barrel intake, riveted armor plates, quad exhaust stacks. |
| 4 | **Euro Rally Scrapper** | `euro_rally_scrapper` | Buggy | AWD | 1,120 | 255 | 263 (302 N) | 110 | 1.14× | **2,800 Scrap** (Tier 2) | Surgical hairpin precision & rapid off-road recovery; shines at Hoover Dam & Alpine Fracture. Rally pod lights, wide box fenders, roof spare & mudflaps. |
| 5 | **War Hauler Armored Truck** | `war_hauler` | Heavy Hauler | AWD | 2,650 | 440 | 222 (252 N) | 250 | 1.48× | **3,800 Scrap** (Tier 2) | Relentless freight train; flattens road hazards & ragdolls buggies on contact. Six-wheel aesthetic twin-rear bed (4-raycast physics mapped cleanly), welded ramming wedge, twin roof fuel drums. |
| 6 | **Autobahn Interceptor** | `autobahn_interceptor` | Interceptor | AWD | 1,480 | 375 | 302 (370 N) | 120 | 1.10× | **5,400 Scrap** (Tier 3) | Highest top speed in game; planted high-speed downforce built for Bonneville & Ruhrbahn Zero. Low-slung Euro grand-tourer silhouette, shark-fin louver, twin-turbo rear deck. |
| 7 | **Kala-Bhairav Monsoon Beast** | `kala_bhairav` | Muscle | AWD | 1,740 | 415 | 288 (341 N) | 165 | 1.38× | **6,800 Scrap** (or Win Warlord #4) | Aggressive all-weather brawler with high wet/mud grip & spiked bull-horn ram. Heavy Indian brass/copper rivet trim, painted bumper talisman stripes, arched dust snorkels, rear war-drums aesthetic. |
| 8 | **Wasteland Behemoth Rig** | `wasteland_behemoth` | Heavy Hauler | AWD | 3,200 | 520 | 220 (250 N) | 290 | 1.58× | **9,200 Scrap** (Tier 4/5) | Apex road juggernaut; massive bulldozer plow, twin smoky vertical stacks, armored cab cage, harpoon rack mount. Unmatched HP & takedown dominance. |

*(“N” = Nitro top speed approximation under full burn; stock values shown before 7×5 garage upgrades.)*

### 5.1 Normalized 0–100 Stat Bars (Garage UI Reference)
Computed deterministically from actual physics parameters so Garage bars never lie:
- **Speed**: mapped from `dragVmax` (`200 → 315 km/h` → `30 → 98`)
- **Acceleration**: mapped from `0–100 km/h` (`4.2 s → 2.4 s` → `35 → 98`)
- **Handling**: mapped from `mu × agilityFactor` (`dune_ripper`/`euro_rally_scrapper` peak ~92)
- **Armor**: mapped from `maxHP` (`90 → 300` → `32 → 98`)
- **Ram Power**: mapped from `mass × spikeMult / 1000` (`1.0 → 5.1` → `28 → 99`)
- **Off-Road**: mapped from `suspensionTravel × gravelGripMult`

---

## 6. Camera Feel & Juice

### 6.1 Four Camera Modes (`C` key)
| Mode | Offset (Local) | Look-Ahead | Base FOV | Notes |
| --- | --- | --- | :-: | --- |
| **Chase (Default)** | `(0, +2.7, +6.6)` | `10 m` ahead of car nose | `62°` | Spring-damped yaw lag (`10 Hz`) lets drift angle swing visibly in frame! |
| **Close Chase** | `(0, +2.1, +4.9)` | `12 m` ahead | `66°` | Intimate visceral combat feel for tight hairpins & rams |
| **Hood / Bonnet** | `(0, +1.35, -0.55)` | `30 m` ahead | `70°` | Exposes blower scoop / hood spikes + intense sense of speed |
| **Cinematic** | Dynamic orbital / side-track | Tracks velocity | `55°` | Auto-sweeps on jumps, takedowns & post-finish victory laps |

### 6.2 Juice Checklist
- **Hitstop**: `35 ms` freeze on heavy ram (`v_close >= 18 m/s`), `65 ms` freeze + `180 ms` slow-mo (`0.40×`) on Takedown (capped `25%` / suppressed flash under Reduced Shake).
- **Micro-Shake**: Perlin-like damped trauma shake (`trauma ∈ [0,1]`, decays `1.8/s`, amplitude `trauma² * 0.35 m`, roll `trauma² * 2.2°`) triggered by landings, off-road washboard, explosions, rams, and Nitro roar.
- **FOV Kick**: Spring-smoothed `+14°` on Nitro, `+5°` on Launch Boost, `-4°` on hard braking dive.
- **Engine Pitch & Audio Coupling**: Continuous Web Audio pitch tracking RPM (`650 → 7,400 RPM`) + supercharger whine above `3,800 RPM` + exhaust crackle on throttle lift + heavy bass sub-thump on jump impact.
- **Dust Blinding**: Entering opponent wake plume `< 12 m` behind or storm gust applies warm translucent dust vignette + muffled high-frequency wind hiss.
- **Look-Back Snap**: Holding `B`/`Tab` snaps camera instantly to rear view (`0, +2.5, -6.5` looking `+Z`) for defensive shunting.

---

## 7. HUD & UX Flow

Visual language: **Industrial Stencil Brutalism** — scorched matte iron panels (`rgba(16, 11, 8, 0.78)`), thin riveted amber/rust borders (`#c85a1c`, `#f0a330`), condensed bold sans display font stack (`'Bahnschrift Condensed', 'Arial Narrow', 'Impact', sans-serif`), razor-sharp numeric tabular counters (`tabular-nums`), zero soft SaaS pills.

### 7.1 Menu Screens
1. **Title Screen**: Full-bleed live 3D rotating War Rig diorama on sun-bleached desert pedestal, bold **SCORCHLINE** distressed steel logo, subtle `PRESS ANY KEY` / `ENTER THE WASTELAND` prompt, bottom audio-mute icon.
2. **Main Menu**: Left-aligned clean stencil stack (`CAMPAIGN`, `QUICK RACE`, `TIME TRIAL`, `GARAGE`, `SETTINGS`, `CREDITS`), right side keeps the live 3D rig spinning in full view; top-right compact profile strip (Callsign, Rank, Scrap counter).
3. **World Map / Championship Ladder**: Stylized flat-vector topographic wasteland map highlighting **USA (7 routes / 21 events)**, **Europe (2 / 6)**, **India (1 / 3)** with region tabs, Tier progression bar, medal pips (`★ ★ ★`), Warlord skull icons, and event briefing drawer (Laps, Weather, Hazards, Recommended Rig Power, Gold/Silver/Bronze payout, Music track preview badge).
4. **Garage**: Live 3D turntable camera (`drag` to orbit, hover zoom), 8-rig selector carousel (locked rigs show padlock + Scrap cost / Warlord unlock hint), 6 normalized stat bars with live delta previews (`+8` green arrow when hovering an upgrade), **7 upgrade category tiles** (`Engine`, `Turbo`, `Tires`, `Suspension`, `Nitro`, `Armor`, `Ram & Weapons`) each showing `L0–L5` chevron pips, 6 wasteland livery paint swatches (Rust Black, Sunbleach Ochre, Oxide Crimson, Salt Bone, Autobahn Slate, Monsoon Copper).
5. **In-Race HUD** (compact edge-hugging, ≥ 78% clear central viewport!):
   - **Top-Left**: Position (`1/8` oversized), Lap (`2/3`), Timer / Split delta (`-0.42s` green or `+1.15s` amber).
   - **Top-Right**: Track Minimap (SVG spline ribbon, player arrow, rivals, Warlord skull icon, hazard/pickup dots, colorblind-safe shapes) + Compact Event Score / Active Combo badge (`DRIFT ×3 · 1,420`).
   - **Bottom-Left**: Armor / Hull Integrity bar (turns flashing crimson + wrench cue `< 30%`, displays `SHIELD` cyan shimmer on respawn), Side-Shunt L/R readiness pips.
   - **Bottom-Right**: Curved/Angled Tachometer + Digital Speedometer (`248 KM/H`), Gear badge (`G5`), horizontal **NITRO** bar with overheat tick glow & draft pulse.
   - **Center-Top (transient)**: Takedown / Near-Miss / Draft / Drift Banked / Wrong Way warning (`↺ TURN AROUND`), Elimination countdown (`ELIM IN 8.4s`), Boss HP bar (Showdowns only).
6. **Pause Menu**: Overlay with live dimmed backdrop (`RESUME`, `RESTART`, `CAMERA MODE`, `SETTINGS`, `QUIT TO MENU`).
7. **Results Screen**: Animated medal stamp (`GOLD / SILVER / BRONZE`), finishing table (8 rigs, times, takedowns), itemized Scrap & XP payout rollup, **Level-Up / Unlock banner** if triggered, `NEXT EVENT` / `RETRY` / `GARAGE`.
8. **Credits Screen**: Scrollable clean attribution table rendered directly from `docs/CREDITS_MODELS.md` & `docs/CREDITS_AUDIO.md` data (every CC-BY creator, title, license, source URL).

---

## 8. Controls Cheat Sheet

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Accelerate | `W` / `↑` | `RT` | Gas Pedal (BR) |
| Brake / Reverse | `S` / `↓` | `LT` | Brake Pad (BR) |
| Steer Left / Right | `A` / `D` or `←` / `→` | `LS X` | Left / Right Arrows (BL) |
| Handbrake / Drift | `Space` | `B` | Drift Icon |
| Nitro Afterburner | `Shift` / `N` | `A` / `X` | Nitro Pill |
| Side-Shunt Left / Right | `Q` / `E` | `LB` / `RB` | Shunt Arrows |
| Look Back | `B` / `Tab` (hold) | `RS Click` | — |
| Cycle Camera | `C` | `Y` | Cam Icon |
| Quick Reset to Track | `R` | `View` | Reset Icon |
| Pause / Resume | `Esc` / `P` | `Start` | Pause Icon (TR) |
| Toggle Mute | `M` | — | Audio Icon |
| War Horn (taunt) | `H` | `D-Pad Down` | — |
