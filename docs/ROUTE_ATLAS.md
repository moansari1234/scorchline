# SCORCHLINE — Route Atlas & Regional Blueprint (`ROUTE_ATLAS.md`)

**Exact Regional Split (Enforced Everywhere — Routes AND Events):**
- **USA:** **7 routes (70.0%)** · **21 campaign events (70.0%)**
- **Europe:** **2 routes (20.0%)** · **6 campaign events (20.0%)**
- **India:** **1 route (10.0%)** · **3 campaign events (10.0%)**
- **Total:** **10 handcrafted closed-loop routes** · **30 campaign events** (each route ships with **3 variants**: Standard Day/Base, Reverse, and Storm/Night/Showdown).

**Coordinate Convention:** Right-handed Y-up, **`-Z` forward** at Start/Finish `P0` (`x, y, z, bankDeg, widthM`). Every control-point array below was verified via centripetal Catmull-Rom (`α = 0.5`, `SUB = 24`) for **zero self-intersections**, realistic grades (`≤ 14.9%`), and accurate lap times!

**Music Track Binding:** Racing track slots `track_07`–`track_25` correspond to the 19 racing slots in `public/assets/audio/music/manifest.json` (11 USA: `track_07..17`, 5 Europe: `track_18..22`, 3 India: `track_23..25`). Exact filenames & CC0/CC-BY titles bind dynamically from `manifest.json`!

---

## Summary Table (All 10 Flagship Routes)

| # | Route ID | Name | Region | Tier | Length (m) | Laps | Target Lap | 3L Gold / Silver / Bronze | Elev Δ (m) | Min R (m) | Max Grade | Max Bank | Music Slot(s) |
| :-: | --- | --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | --- |
| 1 | `usa_mojave_bloodway` | Mojave Bloodway | USA | 1 | `3,285` | 3 | `69.9 s` | `201 / 226 / 260 s` | `37` | `73` | `7.4%` | `12°` | `track_07`, `track_08` |
| 2 | `usa_bonneville_rust` | Bonneville Rust Flats | USA | 1 | `4,109` | 3 | `73.4 s` | `211 / 238 / 273 s` | `2` | `113` | `0.7%` | `14°` | `track_09`, `track_10` |
| 3 | `usa_red_mesa_gorge` | Red Mesa Gorge | USA | 2 | `3,566` | 3 | `82.9 s` | `239 / 269 / 308 s` | `65` | `102` | `9.8%` | `12°` | `track_11` |
| 4 | `usa_route66_boneyard` | Route 66 Bone Yard | USA | 2 | `3,245` | 3 | `70.5 s` | `203 / 228 / 262 s` | `11` | `66` | `3.7%` | `12°` | `track_12`, `track_13` |
| 5 | `usa_detroit_foundry` | Detroit Foundry Run | USA | 3 | `3,992` | 3 | `84.9 s` | `245 / 275 / 316 s` | `24` | `100` | `5.4%` | `12°` | `track_14` |
| 6 | `usa_hoover_dam` | Hoover Dustbowl Dam | USA | 3 | `3,014` | 3 | `70.1 s` | `202 / 227 / 261 s` | `68` | `44` | `14.9%` | `12°` | `track_15` |
| 7 | `usa_texas_scrapway` | Texas Gulf Scrapway | USA | 3 | `3,974` | 3 | `79.5 s` | `229 / 258 / 296 s` | `11` | `107` | `3.4%` | `12°` | `track_16`, `track_17` |
| 8 | `eu_ruhrbahn_zero` | Ruhrbahn Zero | Europe | 4 | `4,614` | 3 | `85.4 s` | `246 / 277 / 318 s` | `19` | `162` | `3.4%` | `14°` | `track_18`, `track_19`, `track_20` |
| 9 | `eu_alpine_fracture` | Alpine Fracture | Europe | 4 | `4,394` | 3 | `104.6 s` | `301 / 339 / 389 s` | `101` | `115` | `9.0%` | `14°` | `track_21`, `track_22` |
| 10 | `in_thar_monsoon` | Thar Monsoon Corridor | India | 5 | `5,056` | 3 | `103.2 s` | `297 / 334 / 384 s` | `32` | `164` | `3.7%` | `12°` | `track_23`, `track_24`, `track_25` |

---

## USA Routes (7 Routes — 70%)

### 1. `usa_mojave_bloodway` — Mojave Bloodway *(Tier 1 · USA)*
- **Biome & Vibe:** Sun-scorched cracked I-15 highway carving through crimson sandstone canyons and rusted billboard switchbacks.
- **Geometry:** `3,285 m` · `3 laps` · Box `744 × 1,246 m` · Min `R = 73 m` · Elevation `-1 m → +36 m` (`Δ37 m`) · Width `17–22 m`.
- **Control Points `[x, y, z, bankDeg, widthM]`:**
  ```ts
  [
    [0,0,0,0,22], [0,0,-240,0,22], [30,6,-480,6,20], [180,18,-680,10,20],
    [400,32,-720,8,18], [610,28,-560,12,18], [700,16,-320,6,18], [620,6,-60,8,19],
    [740,14,180,-8,18], [640,26,420,10,17], [420,36,520,6,17], [220,22,410,-10,18],
    [140,10,250,8,19], [20,2,160,4,21]
  ]
  ```
- **Surfaces:** `0–1100 m` `cracked_asphalt` · `1100–1900 m` `red_dirt` · `1900–2750 m` `cracked_asphalt` · `2750–3285 m` `asphalt` (patched I-15).
- **Signature Landmarks:** Collapsed interstate gantry arch (`s=0`), twin rusted billboard skeletons (`s=620`), red-rock arch overpass (`s=1420`), burned tanker truck chicane (`s=2380`).
- **Gameplay Elements:** 2 Jump Ramps (`s=960` `16°`, `s=2680` `15°`) · 1 Canyon Shortcut (`s=1720–1940`, gravel wash, saves `1.9 s`) · 3 Nitro Pads (`s=210, 1480, 2900`) · 4 Scrap Caches (`s=450, 1180, 2040, 2780`) · 2 Repair Barrels (`s=1020, 2440`) · Hazards: Flaming barrel gates (`s=760, 2510`), 1 Oil slick (`s=2180`).
- **Lighting Palette (Standard Day):** Sun dir `[0.62, 0.54, -0.57]`, Sun `#ffd8a8` (`2.9`), Hemi sky `#d89b6e` / ground `#5e331c` (`0.95`), Sky top `#5b4c46`, horizon `#e5a163`, bottom `#6f4124`, Fog `#c88a55` density `0.00145`, Exposure `1.08`, Weather `clear_haze`.
- **Campaign Variants (3 events):** `E01` Day Circuit · `E03` Reverse Circuit · `E05` Dusk Sandstorm Elimination *(Mini-Boss: "Cinder Jack" in Twin-Axle Muscle Rat)*.
- **Music:** `track_07` (Day/Rev), `track_08` (Dusk Storm).

---

### 2. `usa_bonneville_rust` — Bonneville Rust Flats *(Tier 1 · USA)*
- **Biome & Vibe:** Blinding high-speed salt flat expanse dotted with rusted land-speed jet-car hulls, towering dead wind turbines, and sudden salt-dust crosswinds.
- **Geometry:** `4,109 m` · `3 laps` · Box `837 × 1,584 m` · Min `R = 113 m` · Elevation `0 m → +2 m` (`Δ2 m`) · Width `22–28 m` · Shoulder `12 m` wide open flat!
- **Control Points:**
  ```ts
  [
    [0,0,0,0,28], [0,0,-320,0,28], [40,0,-640,8,28], [260,2,-880,14,26],
    [580,2,-860,14,26], [800,0,-600,8,26], [820,0,-260,0,24], [680,0,20,-6,22],
    [800,0,300,10,24], [660,2,580,14,26], [360,2,680,12,26], [100,0,500,8,26],
    [10,0,250,0,28]
  ]
  ```
- **Surfaces:** `0–1600 m` `salt_flat` · `1600–2450 m` `cracked_asphalt` (timing strip) · `2450–4109 m` `salt_flat`.
- **Signature Landmarks:** 3 towering tilted wind turbines (`s=900, 2100, 3200`), sunken supersonic rocket car carcass (`s=1380`), rusted timing tower (`s=0`).
- **Gameplay Elements:** 2 High-Speed Jump Ramps (`s=1850` `15°`, `s=3450` `16°`) · 4 Nitro Pads (`s=320, 1280, 2240, 3360`) · 4 Scrap Caches · 2 Repair Barrels · Hazards: Crosswind dust gusts (lateral `900 N`), Mine strip flanking outer shortcut (`s=2550`).
- **Lighting Palette (Standard Glare Day):** Sun `[0.45, 0.72, -0.53]`, Sun `#fff1dc` (`3.1`), Hemi sky `#d9e1e8` / ground `#9c8c78` (`1.15`), Sky top `#5e82a3`, horizon `#efe5cf`, bottom `#c7b9a1`, Fog `#e2d7c2` density `0.00105`, Exposure `1.04`, Weather `salt_gusts`.
- **Campaign Variants:** `E02` Day Circuit · `E04` Reverse Elimination · `E06` **Warlord #1 Showdown** — *"Salt-King Boone"* driving **Twin-Axle Muscle Rat** (Heavy sandstorm, wins pink-slip unlock!).
- **Music:** `track_09` (Day/Rev), `track_10` (Warlord #1 Storm).

---

### 3. `usa_red_mesa_gorge` — Red Mesa Gorge *(Tier 2 · USA)*
- **Biome & Vibe:** Monument-Valley cathedral sandstone spires, sweeping cliffside switchbacks, and a terrifying rickety steel-truss canyon jump bridge.
- **Geometry:** `3,566 m` · `3 laps` · Box `742 × 1,384 m` · Min `R = 102 m` · Elevation `-10 m → +55 m` (`Δ65 m`) · Width `16–20 m`.
- **Control Points:**
  ```ts
  [
    [0,12,0,0,20], [0,14,-220,0,20], [-80,26,-460,-8,18], [-30,48,-700,10,17],
    [200,54,-840,12,17], [440,36,-780,8,16], [600,18,-560,0,16], [660,18,-320,0,16],
    [540,4,-80,-10,18], [640,-6,180,8,18], [520,-10,440,12,17], [260,0,540,8,17],
    [60,18,380,6,18], [0,14,180,0,20]
  ]
  ```
- **Surfaces:** `0–1450 m` `red_dirt` · `1450–1850 m` `steel_grate` (truss bridge!) · `1850–3050 m` `red_dirt` · `3050–3566 m` `cracked_asphalt`.
- **Signature Landmarks:** Giant flat-top twin mesas (`[-280, -600]`, `[900, -420]`), steel-truss bridge span over dry abyss (`s=1450–1850`), weathered wooden mining trestle (`s=2550`).
- **Gameplay Elements:** Signature Gap Jump Ramp (`s=1620` `19°` mid-bridge launch!) + 1 Cliff Step Ramp (`s=2980` `16°`) · 1 Low-road Gorge Shortcut (`s=2200–2480`, saves `2.2 s`) · 3 Nitro Pads · 4 Scrap Caches · 2 Repair Barrels · Hazards: Falling rockslide telegraph zone (`s=820–980`), narrow cliff rails, oil patch (`s=1180`).
- **Lighting Palette (Fiery Afternoon):** Sun `[0.78, 0.34, -0.52]`, Sun `#ff9f5a` (`3.0`), Hemi sky `#d66d4a` / ground `#4f2114` (`0.90`), Sky top `#3c2d42`, horizon `#eb7a3d`, bottom `#592616`, Fog `#bf5f38` density `0.00160`, Exposure `1.10`, Weather `clear_dust`.
- **Campaign Variants:** `E07` Day Circuit · `E09` Reverse Elimination · `E11` Dust Gale Circuit *(Mini-Boss: "Mesa Fang" in Dune Ripper Buggy)*.
- **Music:** `track_11`.

---

### 4. `usa_route66_boneyard` — Route 66 Bone Yard *(Tier 2 · USA)*
- **Biome & Vibe:** Sun-bleached ghost town highway lined with abandoned neon-dead motels, rusted Cadillac ribs, school-bus chicanes, and roaring flaming barrel gates.
- **Geometry:** `3,245 m` · `3 laps` · Box `727 × 1,191 m` · Min `R = 66 m` · Elevation `-1 m → +10 m` (`Δ11 m`) · Width `18–22 m`.
- **Control Points:**
  ```ts
  [
    [0,0,0,0,22], [0,0,-260,0,22], [80,0,-500,6,20], [320,8,-620,8,19],
    [540,2,-520,-6,18], [620,0,-280,4,19], [480,0,-120,-8,18], [580,4,140,8,18],
    [720,10,360,10,18], [540,6,560,12,19], [260,2,520,8,20], [80,0,340,4,21],
    [10,0,160,0,22]
  ]
  ```
- **Surfaces:** `0–1500 m` `cracked_asphalt` · `1500–2050 m` `sand` (blown-over motel lot) · `2050–3245 m` `cracked_asphalt`.
- **Signature Landmarks:** Broken "STARLIGHT MOTEL" rooftop sign (`s=360`), derelict diner + fuel canopy (`s=1240`), double school-bus gate (`s=1820`), car graveyard stacks (`s=2550`).
- **Gameplay Elements:** 2 Ramps (`s=640` `16°`, `s=2420` `17°`) · 1 Motel Alley Shortcut (`s=1160–1380`, tight smashable crates, saves `1.8 s`) · 3 Nitro Pads · 5 Scrap Caches (salvage-rich route!) · 2 Repair Barrels · Hazards: Flaming barrel gates (`s=160, 1820, 2940`), Oil slick (`s=1540`), Mine pocket (`s=2280`).
- **Lighting Palette (Amber Dusk):** Sun `[-0.75, 0.25, -0.61]`, Sun `#ffb466` (`2.7`), Hemi sky `#8f5460` / ground `#3f2618` (`0.85`), Sky top `#262138`, horizon `#d66d3c`, bottom `#3a2117`, Fog `#8f4f32` density `0.00175`, Exposure `1.14`, Weather `amber_dusk`.
- **Campaign Variants:** `E08` Dusk Circuit · `E10` Reverse Circuit · `E12` **Warlord #2 Showdown** — *"Asphalt Preacher"* driving **War Hauler Armored Truck** (Midnight flares + headlights!).
- **Music:** `track_12` (Dusk/Rev), `track_13` (Midnight Flare Showdown).

---

### 5. `usa_detroit_foundry` — Detroit Foundry Run *(Tier 3 · USA)*
- **Biome & Vibe:** Collapsed Rustbelt auto-plant viaducts, elevated I-94 broken ramps, roaring refinery fire stacks, glowing molten slag trenches.
- **Geometry:** `3,992 m` · `3 laps` · Box `868 × 1,521 m` · Min `R = 100 m` · Elevation `0 m → +24 m` (`Δ24 m`) · Width `17–22 m`.
- **Control Points:**
  ```ts
  [
    [0,8,0,0,22], [0,10,-280,0,22], [-120,16,-540,-10,20], [-80,22,-820,10,19],
    [180,24,-960,12,19], [460,18,-860,8,18], [560,4,-600,0,18], [420,0,-340,-8,17],
    [560,2,-80,10,18], [740,12,180,8,18], [640,18,440,12,19], [380,14,560,8,20],
    [140,8,420,6,20], [10,8,200,0,22]
  ]
  ```
- **Surfaces:** `0–1600 m` `concrete` (elevated viaduct) · `1600–2550 m` `steel_grate` (foundry yard) · `2550–3992 m` `cracked_asphalt`.
- **Signature Landmarks:** 3 belching oil-refinery flare stacks (flickering orange emissive plumes!), skeletal assembly-line crane (`s=850`), collapsed I-94 concrete slab pillars (`s=2100`), iron foundry blast furnace (`s=3020`).
- **Gameplay Elements:** 2 Elevated Viaduct Jump Ramps (`s=1380` `18°`, `s=3160` `16°`) · 1 Loading Bay Shortcut (`s=2300–2560`, saves `2.0 s`) · 4 Nitro Pads · 4 Scrap Caches · 2 Repair Barrels · Hazards: Double oil slicks (`s=1950, 3360`), Mine zone (`s=2680`), Flaming barrel chicanes.
- **Lighting Palette (Industrial Ash / Furnace Sky):** Sun `[0.35, 0.42, -0.84]`, Sun `#ff914d` (`2.5`), Hemi sky `#6d6870` / ground `#3b2820` (`0.85`), Sky top `#242329`, horizon `#9c563a`, bottom `#2b211f`, Fog `#5c463e` density `0.00185`, Exposure `1.16`, Weather `ash_embers`.
- **Campaign Variants:** `E13` Ash Day Circuit · `E16` Reverse Circuit · `E19` Night Foundry Elimination *(Mini-Boss: "Iron Weld" in War Hauler)*.
- **Music:** `track_14`.

---

### 6. `usa_hoover_dam` — Hoover Dustbowl Dam *(Tier 3 · USA)*
- **Biome & Vibe:** Dramatic curved concrete dam crest high above a bone-dry cracked reservoir canyon, diving down a tight cliffside spiral descent (`14.9%` grade!).
- **Geometry:** `3,014 m` · `3 laps` · Box `855 × 1,070 m` · Min `R = 44 m` (tightest hairpin in game!) · Elevation `-24 m → +43 m` (`Δ68 m`) · Width `17–19 m`.
- **Control Points:**
  ```ts
  [
    [0,42,0,0,19], [20,42,-240,0,19], [140,42,-460,6,18], [360,42,-520,6,18],
    [560,40,-400,8,18], [660,24,-180,10,17], [600,4,80,12,17], [420,-16,280,-8,18],
    [280,-24,500,10,18], [40,-22,540,12,19], [-160,-8,380,8,18], [-180,14,160,10,18],
    [-60,32,100,6,19]
  ]
  ```
- **Surfaces:** `0–1020 m` `concrete` (dam crest) · `1020–1600 m` `stone_cobble` (cliff tunnel portal & ramp) · `1600–2550 m` `red_dirt` (dried lakebed) · `2550–3014 m` `concrete`.
- **Signature Landmarks:** Colossal curved concrete dam monolith face (`s=350–900`), twin intake towers (`s=540`), arched cliff tunnel (`s=1150–1320`), beached rusted patrol boat on dry reservoir floor (`s=2050`).
- **Gameplay Elements:** 1 Spillway Jump (`s=1540` `17°`) · 3 Nitro Pads · 4 Scrap Caches · 2 Repair Barrels · Hazards: Falling cliff rockslide (`s=1380`), Oil slick on hairpin exit (`s=2280`), narrow concrete parapets.
- **Lighting Palette (Harsh High-Noon Haze):** Sun `[0.55, 0.78, -0.30]`, Sun `#ffe6c4` (`3.2`), Hemi sky `#b5b8ba` / ground `#6e5a44` (`1.05`), Sky top `#4a647a`, horizon `#d6c8b0`, bottom `#7d6a53`, Fog `#c0b29b` density `0.00140`, Exposure `1.02`, Weather `clear_haze`.
- **Campaign Variants:** `E14` High-Noon Circuit · `E17` Reverse Elimination · `E20` Blackout Circuit *(Mini-Boss: "Turbine" in Euro Rally Scrapper)*.
- **Music:** `track_15`.

---

### 7. `usa_texas_scrapway` — Texas Gulf Scrapway *(Tier 3 · USA)*
- **Biome & Vibe:** Hurricane-bleached coastal causeway slicing across salt marshes, sunken oil rigs, twisted highway stilts, and roaring squall gusts.
- **Geometry:** `3,974 m` · `3 laps` · Box `851 × 1,505 m` · Min `R = 107 m` · Elevation `+2 m → +12 m` (`Δ11 m`) · Width `18–22 m`.
- **Control Points:**
  ```ts
  [
    [0,4,0,0,22], [0,6,-300,0,22], [60,10,-600,6,20], [280,12,-840,10,20],
    [580,4,-820,8,20], [800,2,-580,6,20], [840,10,-260,0,19], [720,2,40,-8,18],
    [820,4,340,10,19], [620,12,580,12,20], [320,10,640,8,20], [80,4,480,6,21],
    [0,4,240,0,22]
  ]
  ```
- **Surfaces:** `0–1450 m` `cracked_asphalt` · `1450–2150 m` `concrete` (causeway) · `2150–2900 m` `sand` (bleached barrier spit) · `2900–3974 m` `cracked_asphalt`.
- **Signature Landmarks:** Tilted offshore oil derricks jutting out of grey mudflats (`s=850, 1750`), rusted tanker bow silhouette (`s=2520`), snapped concrete highway stilts (`s=1950`).
- **Gameplay Elements:** 2 Causeway Gap Jumps (`s=1820` `18°`, `s=3220` `15°`) · 1 Low-Tide Mud Shortcut (`s=2250–2540`, saves `2.1 s`) · 4 Nitro Pads · 4 Scrap Caches · 2 Repair Barrels · Hazards: Hurricane crosswind gusts (`1,100 N`), Mine strip (`s=1480`), Oil slick (`s=3040`).
- **Lighting Palette (Humid Ochre Stormfront):** Sun `[0.42, 0.36, -0.83]`, Sun `#ffd296` (`2.6`), Hemi sky `#8d8b7d` / ground `#4a4435` (`0.95`), Sky top `#3b4345`, horizon `#b89c74`, bottom `#4d4637`, Fog `#9a8766` density `0.00175`, Exposure `1.08`, Weather `storm_front`.
- **Campaign Variants:** `E15` Stormfront Circuit · `E18` Reverse Circuit · `E21` **Warlord #3 Showdown** — *"Rig-Boss Harlan"* driving **Wasteland Behemoth Rig** (Hurricane Wall!).
- **Music:** `track_16` (Day/Rev), `track_17` (Warlord #3 Hurricane).

---

## Europe Routes (2 Routes — 20%)

### 8. `eu_ruhrbahn_zero` — Ruhrbahn Zero *(Tier 4 · Europe)*
- **Biome & Vibe:** Shattered German Autobahn tearing through massive rusted steelworks, collapsed cooling towers, banked cloverleaf sweeping arcs, and crackling twilight storm.
- **Geometry:** `4,614 m` · `3 laps` · Box `983 × 1,743 m` · Min `R = 162 m` (ultra-fast sweepers!) · Elevation `0 m → +18 m` (`Δ19 m`) · Width `20–26 m` · Bank `14°`.
- **Control Points:**
  ```ts
  [
    [0,0,0,0,26], [0,0,-340,0,26], [40,4,-680,6,24], [260,10,-960,12,24],
    [580,16,-1040,14,22], [880,18,-860,12,22], [980,8,-540,8,22], [860,0,-220,-6,20],
    [980,2,120,10,22], [880,8,460,14,22], [600,12,680,12,24], [260,6,660,8,24],
    [40,2,420,4,25], [0,0,200,0,26]
  ]
  ```
- **Surfaces:** `0–2200 m` `asphalt` (high-speed Autobahn) · `2200–2900 m` `concrete` (cloverleaf deck) · `2900–4614 m` `cracked_asphalt`.
- **Signature Landmarks:** 2 massive hollowed concrete cooling towers (`s=1150, 3450`), blue-white Autobahn overhead steel gantries (`s=0, 1780, 3150`), rusted steelworks pipe bridge (`s=2550`), dark storm anvil horizon.
- **Gameplay Elements:** 2 High-Speed Overpass Ramps (`s=2040` `15°`, `s=3860` `16°`) · 5 Nitro Pads (speed sanctuary!) · 4 Scrap Caches · 2 Repair Barrels · Hazards: Mine zone inside inner lane (`s=2680`), Oil slicks (`s=1440, 3420`), Ash storm gusts (`900 N`).
- **Lighting Palette (Twilight Storm):** Sun `[-0.60, 0.22, -0.77]`, Sun `#a6c4e8` (`2.1`), Hemi sky `#586d8a` / ground `#2a282c` (`0.82`), Sky top `#151b2a`, horizon `#6d6882`, bottom `#25252b`, Fog `#494a5c` density `0.00160`, Exposure `1.20`, Weather `twilight_ash_storm`.
- **Campaign Variants:** `E22` Twilight Circuit · `E24` Reverse Elimination · `E26` **Warlord #4 Showdown** — *"Krieg-Voss"* driving **Autobahn Interceptor** (Midnight Storm; unlocks **Kala-Bhairav** or free discount bonus — exact rule locked in `PROGRESSION_ECONOMY.md §2`!).
- **Music:** `track_18` (Twilight), `track_19` (Reverse), `track_20` (Warlord #4 Midnight Storm).

---

### 9. `eu_alpine_fracture` — Alpine Fracture *(Tier 4 · Europe)*
- **Biome & Vibe:** Shattered Swiss-Italian mountain pass with majestic ruined stone viaduct arches, half-collapsed concrete snow tunnel, bone-dry dam spillway, and slate-grey overcast chill.
- **Geometry:** `4,394 m` · `3 laps` · Box `984 × 1,657 m` · Min `R = 115 m` · Elevation `-5 m → +96 m` (`Δ101 m` — highest climb in game!) · Width `16–20 m`.
- **Control Points:**
  ```ts
  [
    [0,30,0,0,20], [0,34,-260,0,20], [-100,48,-540,-8,18], [-60,70,-840,10,17],
    [180,88,-1060,12,17], [480,96,-1020,14,17], [760,84,-800,10,16], [880,62,-500,6,17],
    [740,34,-220,-10,17], [860,12,80,10,17], [740,-4,380,12,18], [460,0,580,10,18],
    [180,12,520,8,18], [20,22,300,4,19], [0,28,140,0,20]
  ]
  ```
- **Surfaces:** `0–1500 m` `asphalt` · `1500–2100 m` `stone_cobble` (viaduct arches!) · `2100–2550 m` `concrete` (collapsed tunnel!) · `2550–3450 m` `cracked_asphalt` · `3450–4394 m` `asphalt`.
- **Signature Landmarks:** Ruined Romanesque stone viaduct spanning chasm (`s=1500–1980`), half-collapsed concrete gallery tunnel with daylight skylight shafts (`s=2100–2480`), massive dry alpine spillway wall (`s=3150`), ragged granite mountain ridge skybox.
- **Gameplay Elements:** 2 Descent Jump Ramps (`s=2680` `17°`, `s=3680` `16°`) · 1 Tunnel Bypass Shelf (`s=2060–2380`, narrow edge, saves `2.3 s`) · 4 Nitro Pads · 4 Scrap Caches · 2 Repair Barrels · Hazards: Falling alpine rockslide (`s=950, 2750`), Slick frost/oil patches (`s=1720, 3250`).
- **Lighting Palette (Slate-Grey Overcast):** Sun `[0.30, 0.58, -0.75]`, Sun `#d5dee8` (`2.2`), Hemi sky `#8c98a6` / ground `#3f4247` (`1.05`), Sky top `#3c4654`, horizon `#a2adb8`, bottom `#4d5259`, Fog `#838e99` density `0.00170`, Exposure `1.14`, Weather `alpine_sleet_mist`.
- **Campaign Variants:** `E23` Overcast Circuit · `E25` Reverse Circuit · `E27` **Warlord #5 Showdown** — *"Valeria Cross"* driving **Euro Rally Scrapper** (Alpine Whiteout Ash!).
- **Music:** `track_21` (Overcast/Rev), `track_22` (Warlord #5).

---

## India Route (1 Route — 10%)

### 10. `in_thar_monsoon` — Thar Monsoon Corridor *(Tier 5 · India — Grand Fury Finale)*
- **Biome & Vibe:** Dramatic Rajasthan desert ruins fused with red-clay monsoon highway, carved sandstone stepwell arches, rusted steel railway overpass, dust-pink golden hour breaking into an apocalyptic ochre gale, swaying palm & banyan silhouettes, and a colossal crumbling palace gateway marking the final showdown!
- **Geometry:** `5,056 m` (longest, grandest circuit!) · `3 laps` · Box `1,141 × 1,894 m` · Min `R = 164 m` · Elevation `-6 m → +26 m` (`Δ32 m`) · Width `19–24 m`.
- **Control Points:**
  ```ts
  [
    [0,0,0,0,24], [0,2,-320,0,24], [-80,8,-640,-8,22], [60,18,-940,10,20],
    [320,26,-1120,12,20], [660,24,-1100,12,20], [940,12,-880,8,20], [1060,2,-540,6,19],
    [920,-6,-200,-10,19], [1040,4,160,10,20], [900,14,520,12,20], [620,10,740,10,21],
    [300,4,720,8,22], [60,0,500,6,23], [0,0,240,0,24]
  ]
  ```
- **Surfaces:** `0–1300 m` `cracked_asphalt` · `1300–2150 m` `stone_cobble` (palace ridge causeway) · `2150–3050 m` `red_mud` (monsoon wash!) · `3050–3550 m` `steel_grate` (rusted rail overpass) · `3550–5056 m` `cracked_asphalt`.
- **Signature Landmarks:** Colossal crumbling Rajasthan sandstone palace gateway (`s=0` and `s=1420`!), tiered stepwell arches flanking descent (`s=1980–2250`), rusted steel railway truss overpass (`s=3180`), weathered painted highway kilometer stones & abandoned chai/fuel shack (`s=4120`), wind-bent date palms & giant banyan silhouettes along horizons.
- **Gameplay Elements:** 3 Signature Jumps (`s=1620` `17°` palace ramp, `s=2880` `16°` mud gully, `s=4320` `18°` final straight!) · 1 Stepwell Courtyard Shortcut (`s=2060–2340`, saves `2.4 s`) · 5 Nitro Pads · 5 Scrap Caches · 3 Repair Barrels · Hazards: Ochre gale crosswinds (`1,400 N` max!), Mine field flanking final bridge (`s=3360`), Oil slick (`s=2640`), Flaming ceremonial oil braziers marking every apex!
- **Lighting Palette (Dust-Pink Golden Hour → Ochre Gale):**
  - *Standard Golden Hour (`E28`)*: Sun `[0.76, 0.30, -0.58]`, Sun `#ffb082` (`3.0`), Hemi sky `#d9878b` / ground `#63321e` (`0.98`), Sky top `#4f3d63`, horizon `#ec8c72`, bottom `#703720`, Fog `#d18362` density `0.00145`, Exposure `1.08`, Weather `golden_dust`.
  - *Grand Fury Gale (`E30`)*: Fog `#b86c32` density `0.00290`, strong amber storm wind streaks, Sun `#ff9638` (`2.4`), Exposure `1.18`, Weather `ochre_monsoon_gale`.
- **Campaign Variants:** `E28` Golden Hour Circuit · `E29` Reverse Dusk Elimination · `E30` **FINAL WARLORD #6 SHOWDOWN** — *"Raja Varma & The Kala-Rath"* driving custom boss-armored **Kala-Bhairav Monsoon Beast** (+2 escort rigs!).
- **Music:** `track_23` (Golden Hour), `track_24` (Reverse Dusk), `track_25` (Grand Finale Showdown).
