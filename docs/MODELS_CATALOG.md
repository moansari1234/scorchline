# SCORCHLINE — 3D Models, PBR Textures & Technical Art Catalog (`MODELS_CATALOG.md`)

**Role:** Technical Art Director & 3D Asset Scout
**Budget Target (`SPEC_SHEET.md §2`):** `≤ 35.00 MB` on disk (`public/assets/models/` + `public/assets/textures/`)
**Actual Verified Footprint:** **`19.68 MB`** (`8.70 MB` 1K PBR textures + `5.66 MB` 1K HDRI skies + `5.32 MB` binary GLB v2 models) — **43.8% headroom under budget!**
**License Purity:** **100% CC0 1.0 Universal (Public Domain)** across all 70 downloaded assets (12 PBR sets, 5 HDRIs, 53 GLBs). Full creator notices live in [CREDITS_MODELS.md](./CREDITS_MODELS.md).
**Coordinate Convention (`MATH_BIBLE.md §1`):** **Right-Handed, Y-Up, `-Z` Forward, `+X` Right**, SI meters (`1 unit = 1 m`), native to Three.js and glTF 2.0.
**Runtime Manifests:** [public/assets/models/manifest.json](../public/assets/models/manifest.json) · [public/assets/textures/manifest.json](../public/assets/textures/manifest.json)

---

## 1. Verified Downloaded Asset Inventory

Every file on disk passed strict header/chunk validation: JPEG `FF D8 FF` + `1024×1024` verification for all 36 PBR maps, Radiance `#?RADIANCE` verification for all 5 `.hdr` skies, and GLB v2 magic `glTF` + version `2` + JSON/BIN chunk bounds + embedded image header verification for all 53 `.glb` models (`0` errors, `0` corrupt/HTML files, `0` untracked files).

### 1.1 Seamless 1K PBR Texture Sets (`public/assets/textures/`)

| Texture Set ID | Poly Haven Source | Maps (`1024×1024` JPG) | Total Size | License | Intended Game Usage |
| --- | --- | --- | :-: | :-: | --- |
| `asphalt_cracked` | [`asphalt_02`](https://polyhaven.com/a/asphalt_02) | `albedo.jpg` (399 KB), `normal.jpg` (434 KB), `arm.jpg` (243 KB) | `1078 KB` | CC0 1.0 | USA/EU cracked highway asphalt road surface |
| `asphalt_worn` | [`asphalt_04`](https://polyhaven.com/a/asphalt_04) | `albedo.jpg` (292 KB), `normal.jpg` (271 KB), `arm.jpg` (50 KB) | `615 KB` | CC0 1.0 | Pitted weathered asphalt & patch lanes |
| `desert_sand` | [`sand_01`](https://polyhaven.com/a/sand_01) | `albedo.jpg` (204 KB), `normal.jpg` (337 KB), `arm.jpg` (108 KB) | `651 KB` | CC0 1.0 | Wind-rippled desert sand shoulders & dunes |
| `salt_cracked_earth` | [`mud_cracked_dry_03`](https://polyhaven.com/a/mud_cracked_dry_03) | `albedo.jpg` (284 KB), `normal.jpg` (476 KB), `arm.jpg` (175 KB) | `937 KB` | CC0 1.0 | Bonneville salt flat crust & dried alkali lakebed |
| `red_monsoon_mud` | [`red_laterite_soil_stones`](https://polyhaven.com/a/red_laterite_soil_stones) | `albedo.jpg` (218 KB), `normal.jpg` (580 KB), `arm.jpg` (207 KB) | `1006 KB` | CC0 1.0 | India Thar Monsoon red-clay highway & runoff |
| `canyon_rock` | [`rock_face_03`](https://polyhaven.com/a/rock_face_03) | `albedo.jpg` (242 KB), `normal.jpg` (381 KB), `arm.jpg` (129 KB) | `753 KB` | CC0 1.0 | Mojave & Red Mesa stratified canyon rock |
| `sandstone_ruins` | [`sandstone_cracks`](https://polyhaven.com/a/sandstone_cracks) | `albedo.jpg` (302 KB), `normal.jpg` (493 KB), `arm.jpg` (184 KB) | `980 KB` | CC0 1.0 | India stepwell arches & mesa stone walls |
| `rust_coarse` | [`rust_coarse_01`](https://polyhaven.com/a/rust_coarse_01) | `albedo.jpg` (202 KB), `normal.jpg` (153 KB), `arm.jpg` (130 KB) | `486 KB` | CC0 1.0 | Heavy oxidized rust for War Rigs, wrecks & gantries |
| `corrugated_iron` | [`corrugated_iron`](https://polyhaven.com/a/corrugated_iron) | `albedo.jpg` (193 KB), `normal.jpg` (185 KB), `arm.jpg` (65 KB) | `444 KB` | CC0 1.0 | Scrap shacks, roadside walls & garage panels |
| `metal_plate_dark` | [`metal_plate`](https://polyhaven.com/a/metal_plate) | `albedo.jpg` (157 KB), `normal.jpg` (209 KB), `arm.jpg` (217 KB) | `584 KB` | CC0 1.0 | Dark industrial steel for armor plates & jump ramps |
| `concrete_worn` | [`concrete_floor_worn_001`](https://polyhaven.com/a/concrete_floor_worn_001) | `albedo.jpg` (105 KB), `normal.jpg` (95 KB), `arm.jpg` (126 KB) | `328 KB` | CC0 1.0 | Hoover Dam monolith, cooling towers & viaducts |
| `gravel_stones` | [`gravel_stones`](https://polyhaven.com/a/gravel_stones) | `albedo.jpg` (227 KB), `normal.jpg` (592 KB), `arm.jpg` (229 KB) | `1050 KB` | CC0 1.0 | Dusty off-road gravel verges & runoff tracks |

> **Three.js PBR Binding Note:** `arm.jpg` packs **AO → R**, **Roughness → G**, **Metallic → B**. Set `map.colorSpace = THREE.SRGBColorSpace` on `albedo.jpg` only; keep `normal.jpg` (`normalMap`, OpenGL `+Y`) and `arm.jpg` (`aoMap` + `roughnessMap` + `metalnessMap`) in linear `NoColorSpace`. Ensure `uv2`/`uv1` attribute alias is present when binding `aoMap` (Three.js r151+ supports `aoMap.channel = 0` directly!).

### 1.2 Equirectangular 1K HDRI Sky & IBL Maps (`public/assets/textures/hdri/`)

| HDRI ID | Path | Size | Format / Header | Poly Haven Source | License | Route / Mood Pairing |
| --- | --- | :-: | :-: | --- | :-: | --- |
| `wasteland_clouds_1k` | `public/assets/textures/hdri/wasteland_clouds_1k.hdr` | `1191 KB` | `#?RADIANCE` | [`wasteland_clouds_puresky`](https://polyhaven.com/a/wasteland_clouds_puresky) | CC0 1.0 | USA golden-amber dusty sky (Mojave, Red Mesa, Texas Gulf) |
| `industrial_sunset_1k` | `public/assets/textures/hdri/industrial_sunset_1k.hdr` | `1050 KB` | `#?RADIANCE` | [`industrial_sunset_02_puresky`](https://polyhaven.com/a/industrial_sunset_02_puresky) | CC0 1.0 | Scorched blood-orange dusk (Detroit Foundry, Route 66, Menu/Boss) |
| `desert_clear_1k` | `public/assets/textures/hdri/desert_clear_1k.hdr` | `1081 KB` | `#?RADIANCE` | [`syferfontein_18d_clear_puresky`](https://polyhaven.com/a/syferfontein_18d_clear_puresky) | CC0 1.0 | Harsh bleached desert sun (Bonneville Flats, Hoover Dam) |
| `storm_overcast_1k` | `public/assets/textures/hdri/storm_overcast_1k.hdr` | `1168 KB` | `#?RADIANCE` | [`overcast_soil_puresky`](https://polyhaven.com/a/overcast_soil_puresky) | CC0 1.0 | Slate-grey overcast storm (Ruhrbahn Zero, Alpine Fracture) |
| `monsoon_dusk_1k` | `public/assets/textures/hdri/monsoon_dusk_1k.hdr` | `1301 KB` | `#?RADIANCE` | [`drackenstein_quarry_puresky`](https://polyhaven.com/a/drackenstein_quarry_puresky) | CC0 1.0 | Ochre-pink monsoon golden hour (Thar Monsoon Corridor) |

### 1.3 Verified Binary GLB v2 Models (`public/assets/models/` — 53 GLBs)

| Category | File Path | Size | Triangles | Tex Res | Origin | License | Intended Game Usage |
| --- | --- | :-: | :-: | :-: | --- | :-: | --- |
| `nature` | `public/assets/models/nature/alpine_rock_snow.glb` | `13 KB` | `188` | `embedded/palette` | Quaternius | CC0 1.0 | Europe Alpine Fracture snow-dusted rock |
| `nature` | `public/assets/models/nature/cactus_short.glb` | `9 KB` | `116` | `embedded/palette` | Kenney | CC0 1.0 | USA desert short cactus cluster |
| `nature` | `public/assets/models/nature/cactus_tall.glb` | `9 KB` | `122` | `embedded/palette` | Kenney | CC0 1.0 | USA Mojave/Red Mesa tall saguaro cactus |
| `nature` | `public/assets/models/nature/campfire_logs.glb` | `9 KB` | `112` | `embedded/palette` | Kenney | CC0 1.0 | Charred logs for desert campfires |
| `nature` | `public/assets/models/nature/cliff_block_large.glb` | `3 KB` | `32` | `embedded/palette` | Kenney | CC0 1.0 | Modular canyon/cliff rock block |
| `nature` | `public/assets/models/nature/dead_tree_01.glb` | `51 KB` | `944` | `embedded/palette` | Quaternius | CC0 1.0 | Bare scorched tree silhouette |
| `nature` | `public/assets/models/nature/dead_tree_02.glb` | `23 KB` | `400` | `embedded/palette` | Quaternius | CC0 1.0 | Twisted arid dead tree (ghost banyan accent) |
| `nature` | `public/assets/models/nature/desert_rock_01.glb` | `5 KB` | `70` | `embedded/palette` | Quaternius | CC0 1.0 | Low-poly scatter desert rock A |
| `nature` | `public/assets/models/nature/desert_rock_02.glb` | `9 KB` | `128` | `embedded/palette` | Quaternius | CC0 1.0 | Low-poly angular boulder B |
| `nature` | `public/assets/models/nature/palm_tree_01.glb` | `98 KB` | `1,772` | `embedded/palette` | Quaternius | CC0 1.0 | India Thar Monsoon silhouette palm 1 |
| `nature` | `public/assets/models/nature/palm_tree_02.glb` | `70 KB` | `1,232` | `embedded/palette` | Quaternius | CC0 1.0 | India Thar Monsoon silhouette palm 2 |
| `nature` | `public/assets/models/nature/rock_group.glb` | `40 KB` | `868` | `embedded/palette` | Quaternius | CC0 1.0 | Clustered roadside rock outcrop |
| `props` | `public/assets/models/props/ammo_crate.glb` | `230 KB` | `4,382` | `512x512` | Poly Haven | CC0 1.0 | Military scrap / nitro pickup crate |
| `props` | `public/assets/models/props/armor_metal_panel.glb` | `35 KB` | `320` | `embedded/palette` | Kenney | CC0 1.0 | Bolted scrap metal wall plate |
| `props` | `public/assets/models/props/barrel_brazier.glb` | `373 KB` | `9,216` | `512x512` | Poly Haven | CC0 1.0 | Flaming barrel stove / wasteland brazier |
| `props` | `public/assets/models/props/barrel_explosive.glb` | `224 KB` | `2,682` | `512x512` | Poly Haven | CC0 1.0 | Explosive red hazard fuel barrel |
| `props` | `public/assets/models/props/barrel_oil.glb` | `170 KB` | `2,688` | `512x512` | Poly Haven | CC0 1.0 | Weathered steel oil drum |
| `props` | `public/assets/models/props/barrel_rusted.glb` | `166 KB` | `1,473` | `512x512` | Poly Haven | CC0 1.0 | Rusted industrial scrap drum |
| `props` | `public/assets/models/props/bear_trap_open.glb` | `34 KB` | `608` | `embedded/palette` | Quaternius | CC0 1.0 | Spiked road hazard / mine visual |
| `props` | `public/assets/models/props/bonfire.glb` | `35 KB` | `616` | `embedded/palette` | Quaternius | CC0 1.0 | Roadside checkpoint bonfire |
| `props` | `public/assets/models/props/brass_diya.glb` | `624 KB` | `12,742` | `512x512` | Poly Haven | CC0 1.0 | India Thar shrine brass diya lantern accent |
| `props` | `public/assets/models/props/gas_can.glb` | `45 KB` | `788` | `embedded/palette` | Quaternius | CC0 1.0 | Fuel/nitro pickup jerrycan |
| `props` | `public/assets/models/props/old_tyre.glb` | `214 KB` | `2,880` | `512x512` | Poly Haven | CC0 1.0 | Stackable weathered rubber tire barrier |
| `props` | `public/assets/models/props/propane_tank.glb` | `287 KB` | `5,238` | `512x512` | Poly Haven | CC0 1.0 | Pressurized explosive propane cylinder |
| `props` | `public/assets/models/props/road_signpost.glb` | `13 KB` | `44` | `embedded/palette` | Kenney | CC0 1.0 | Weathered wasteland route signpost |
| `props` | `public/assets/models/props/scrap_canopy_roof.glb` | `47 KB` | `456` | `embedded/palette` | Kenney | CC0 1.0 | Corrugated shack/chai stall roof |
| `props` | `public/assets/models/props/scrap_fence.glb` | `21 KB` | `120` | `embedded/palette` | Kenney | CC0 1.0 | Fortified wasteland barrier fence |
| `props` | `public/assets/models/props/stone_fire_pit.glb` | `253 KB` | `3,887` | `512x512` | Poly Haven | CC0 1.0 | Wasteland roadside fire pit marker |
| `props` | `public/assets/models/props/stop_sign.glb` | `21 KB` | `300` | `embedded/palette` | Quaternius | CC0 1.0 | Route 66 battered stop sign |
| `props` | `public/assets/models/props/streetlight_bent.glb` | `57 KB` | `1,028` | `embedded/palette` | Quaternius | CC0 1.0 | Autobahn / highway pole lamp |
| `props` | `public/assets/models/props/traffic_cone.glb` | `28 KB` | `172` | `embedded/palette` | Kenney | CC0 1.0 | Road hazard cone |
| `props` | `public/assets/models/props/utility_box.glb` | `255 KB` | `4,404` | `512x512` | Poly Haven | CC0 1.0 | Industrial electrical junction box |
| `structures` | `public/assets/models/structures/bridge_deck.glb` | `36 KB` | `248` | `embedded/palette` | Kenney | CC0 1.0 | Collapsed overpass/bridge segment |
| `structures` | `public/assets/models/structures/bridge_pillar.glb` | `17 KB` | `40` | `embedded/palette` | Kenney | CC0 1.0 | Elevated highway viaduct pillar |
| `structures` | `public/assets/models/structures/chimney_large.glb` | `33 KB` | `212` | `embedded/palette` | Kenney | CC0 1.0 | Refinery/foundry tall smokestack |
| `structures` | `public/assets/models/structures/chimney_medium.glb` | `26 KB` | `168` | `embedded/palette` | Kenney | CC0 1.0 | Secondary exhaust stack |
| `structures` | `public/assets/models/structures/factory_ruin_a.glb` | `184 KB` | `2,046` | `embedded/palette` | Kenney | CC0 1.0 | Collapsed auto-plant / refinery building |
| `structures` | `public/assets/models/structures/factory_ruin_d.glb` | `110 KB` | `1,158` | `embedded/palette` | Kenney | CC0 1.0 | Desert depot / warehouse ruin |
| `structures` | `public/assets/models/structures/fuel_shack_h.glb` | `73 KB` | `698` | `embedded/palette` | Kenney | CC0 1.0 | Small scrap fuel shack |
| `structures` | `public/assets/models/structures/oil_silo_tank.glb` | `35 KB` | `236` | `embedded/palette` | Kenney | CC0 1.0 | Industrial oil/fuel storage tank |
| `structures` | `public/assets/models/structures/refinery_catwalk.glb` | `44 KB` | `328` | `embedded/palette` | Kenney | CC0 1.0 | Industrial gantry/overpass truss |
| `vehicles` | `public/assets/models/vehicles/covered_car_wreck.glb` | `513 KB` | `12,592` | `512x512` | Poly Haven | CC0 1.0 | Derelict tarp-covered roadside vehicle wreck |
| `vehicles` | `public/assets/models/vehicles/debris_axle.glb` | `30 KB` | `200` | `embedded/palette` | Kenney | CC0 1.0 | Flying collision debris: axle |
| `vehicles` | `public/assets/models/vehicles/debris_bumper.glb` | `23 KB` | `116` | `embedded/palette` | Kenney | CC0 1.0 | Flying collision debris: bumper |
| `vehicles` | `public/assets/models/vehicles/debris_door.glb` | `19 KB` | `68` | `embedded/palette` | Kenney | CC0 1.0 | Flying collision debris: car door |
| `vehicles` | `public/assets/models/vehicles/debris_plate.glb` | `17 KB` | `40` | `embedded/palette` | Kenney | CC0 1.0 | Flying collision debris: armor shard |
| `vehicles` | `public/assets/models/vehicles/debris_spoiler.glb` | `21 KB` | `88` | `embedded/palette` | Kenney | CC0 1.0 | Flying collision debris: rear wing |
| `vehicles` | `public/assets/models/vehicles/debris_tire.glb` | `38 KB` | `288` | `embedded/palette` | Kenney | CC0 1.0 | Flying collision debris: spinning tire |
| `vehicles` | `public/assets/models/vehicles/wheel_racing.glb` | `41 KB` | `332` | `embedded/palette` | Kenney | CC0 1.0 | Wide slick wheel reference / debris |
| `vehicles` | `public/assets/models/vehicles/wheel_truck.glb` | `46 KB` | `428` | `embedded/palette` | Kenney | CC0 1.0 | Heavy off-road tire reference / debris |
| `vehicles` | `public/assets/models/vehicles/wreck_coupe.glb` | `178 KB` | `3,078` | `embedded/palette` | Quaternius | CC0 1.0 | Derelict sports coupe wreck |
| `vehicles` | `public/assets/models/vehicles/wreck_flatbed.glb` | `215 KB` | `2,488` | `embedded/palette` | Kenney | CC0 1.0 | Derelict roadside flatbed truck wreck |
| `vehicles` | `public/assets/models/vehicles/wreck_hauler.glb` | `274 KB` | `3,124` | `embedded/palette` | Kenney | CC0 1.0 | Heavy armored truck silhouette / wreck |

### 1.4 Recommended Visual Style Normalization Across Hybrid GLBs
Because `public/assets/models/` combines photorealistic **Poly Haven** props (`barrel_explosive.glb`, `old_tyre.glb`, `covered_car_wreck.glb`) with clean low-poly **Kenney / Quaternius** modular structures & flora (`cactus_tall.glb`, `palm_tree_01.glb`, `factory_ruin_a.glb`, `wreck_flatbed.glb`):
- Override Kenney/Quaternius flat vertex/colormap materials selectively with **triplanar/tiled CC0 PBR textures** (`rust_coarse`, `concrete_worn`, `corrugated_iron`, `sandstone_ruins`) tinted toward the route's warm dusty palette (`metalness: 0.35–0.75`, `roughness: 0.65–0.92`) so silhouettes sit seamlessly in the same ACES Filmic desert haze — zero toy/plastic pop!
- Add subtle **grime darkening at ground contact** (`vertexColors` or vertical world-Y gradient shader patch `smoothstep(0.0, 1.4, worldY)`) on roadside buildings, silos, and pillars.
- Set `envMapIntensity = 0.75–1.15` driven by the route's paired 1K `.hdr` sky (`PMREMGenerator`) so oxidized iron and blown supercharger chrome catch warm sun reflections!
- **Instancing & Batching:** Place all repeated rocks, cacti, palms, dead trees, barrels, cones, fence panels, lampposts, and tires via `THREE.InstancedMesh` (`castShadow` enabled only on `LOD0` hero props within `130 m` shadow frustum; disabled on tiny scatter rocks/bushes).

---

## 2. 3D Art & Procedural Blueprint — ALL 8 Playable War Rigs

All 8 playable War Rigs align **1:1** with IDs, masses, wheelbases, powertrains, and handling in [GAME_DESIGN.md §5](./GAME_DESIGN.md) and [MATH_BIBLE.md §3](./MATH_BIBLE.md).

### 2.1 Shared Articulated Scene-Graph Hierarchy (`VehicleFactory.ts`)
Every War Rig spawns as a `THREE.Group` oriented **nose toward `-Z`**, ground contact at `Y = 0` at static sag rest:

```text
RigRoot (THREE.Group — driven by interpolated VehicleRuntimeState pos/quat)
├── ChassisPivot (pitch/roll bounce visual offset from spring compression & weight transfer)
│   ├── BodyShell (sculpted beveled ExtrudeGeometry / Lofted hull plates + fenders + hood)
│   ├── CabinGlass (cracked tinted windshield/side slits, metalness 0.25, roughness 0.14)
│   ├── RollCage (Tubular CatmullRomCurve3/Cylinder steel bars welded across cab/bed)
│   ├── PowerplantBay (exposed V8 block, dual belt-driven roots blower OR turbo pods, scoop flap)
│   ├── RamBumper (upgraded visibly by `ramWeapons` L0→L5: bull bar → welded wedges → forged spikes!)
│   ├── ArmorPlates (upgraded visibly by `armor` L0→L5: louvered slats → bolted reactive plates)
│   ├── ExhaustStacks (side pipes or vertical twin stacks; emits smoke/flame anchor sockets)
│   ├── RearRigGear (welded fuel drums / spare wheels / harpoon or turret mount / spoiler)
│   ├── Headlights (2× warm emissive lenses `#ffe6b0` + optional night volumetric cone / SpotLight)
│   ├── Taillights (2× crimson emissive bars `#ff2a14`, brightness ×3.5 when braking!)
│   ├── NitroNozzles (twin burner rings + additive flame cone sockets at rear bumper)
│   ├── ShuntVents (left/right pneumatic side-thruster nozzles emitting puff bursts on Q/E)
│   └── DamageNodes (engine fire socket @ hood, smoke column socket @ block, spark hardpoints)
└── WheelsGroup (independent from chassis roll — tracks physics raycast contact directly!)
    ├── WheelPivot_FL (position [-Tw/2, y, -Lwb/2], rotates Y by Ackermann steerAngle)
    │   └── WheelSpin_FL (rotates X by -wheelSpinRad: tire tread + steel dish rim + lug nuts + disc)
    ├── WheelPivot_FR (position [+Tw/2, y, -Lwb/2], rotates Y by Ackermann steerAngle)
    │   └── WheelSpin_FR
    ├── WheelSpin_RL (position [-Tw/2, y, +Lwb/2])  (+ optional cosmetic Mid-Axle RL2 on 6×6 trucks)
    └── WheelSpin_RR (position [+Tw/2, y, +Lwb/2])  (+ optional cosmetic Mid-Axle RR2 on 6×6 trucks)
```

> **Note on Brake Calipers & Rotors:** Mount static brake caliper + glowing rotor disc mesh inside `WheelPivot_*` (so they steer with front knuckles while NOT spinning!), and tint rotor emissive `#ff5a14` dynamically with brake heat!
> **Note on 6×6 Heavy Haulers:** `war_hauler` and `wasteland_behemoth` render **6 visible rugged tires** (front steer + twin tandem rear axles) visually linked to the 4-wheel raycast physics solution (`RL2/RR2` mirror `RL/RR` compression & spin at `Z = +Lwb/2 ± 0.62 m`)!

### 2.2 Master Dimension, Triangle Budget & Material Spec Table (All 8 War Rigs)

| # | Rig ID | Name | Class | `L × W × H` (m) | Wheelbase `Lwb` (m) | Track `Tw` (m) | Wheel `r_w` / Width (m) | `h_cg` (m) | Susp `L_rest` (m) | LOD0 Tris | LOD1 Tris |
| :-: | --- | --- | --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 1 | `interceptor_v8` | **Interceptor V8 Coupe** | Interceptor | `4.68 × 1.96 × 1.36` | `2.74` | `1.62` | `0.36 / 0.28` | `0.52` | `0.34` | `4,200` | `1,350` |
| 2 | `dune_ripper` | **Dune Ripper Buggy** | Buggy | `4.10 × 2.12 × 1.54` | `2.65` | `1.78` | `0.42 / 0.30` | `0.58` | `0.44` | `3,800` | `1,200` |
| 3 | `twin_axle_muscle` | **Twin-Axle Muscle Rat** | Muscle | `4.92 × 2.08 × 1.44` | `2.86` | `1.72` | `0.39 / 0.33` | `0.52` | `0.34` | `4,600` | `1,450` |
| 4 | `euro_rally_scrapper` | **Euro Rally Scrapper** | Buggy | `4.22 × 1.94 × 1.46` | `2.58` | `1.66` | `0.37 / 0.26` | `0.58` | `0.44` | `4,100` | `1,300` |
| 5 | `war_hauler` | **War Hauler Armored Truck** | Heavy Hauler | `6.15 × 2.48 × 2.68` | `3.65` | `2.08` | `0.52 / 0.36` | `0.96` | `0.42` | `5,800` | `1,850` |
| 6 | `autobahn_interceptor` | **Autobahn Interceptor** | Interceptor | `4.76 × 2.02 × 1.28` | `2.78` | `1.68` | `0.35 / 0.30` | `0.52` | `0.34` | `4,400` | `1,400` |
| 7 | `kala_bhairav` | **Kala-Bhairav Monsoon Beast** | Muscle | `4.88 × 2.14 × 1.62` | `2.84` | `1.76` | `0.41 / 0.34` | `0.52` | `0.38` | `5,100` | `1,600` |
| 8 | `wasteland_behemoth` | **Wasteland Behemoth Rig** | Heavy Hauler | `6.85 × 2.66 × 3.05` | `4.10` | `2.22` | `0.56 / 0.40` | `0.96` | `0.42` | `6,600` | `2,100` |

*(LOD0 renders `≤ 55 m`, LOD1 `55–180 m`, billboard silhouette / culled beyond `450 m`. Total GPU triangles for an 8-car pack at start line ≈ `38k tris` — less than 9% of High preset's `450k` budget!)*

### 2.3 Per-Rig Signature Silhouette, Material Slots & Hybrid CC0 GLB Pairing

| Material Slot | PBR Texture Set (`public/assets/textures/`) | Roughness | Metalness | Usage |
| --- | --- | :-: | :-: | --- |
| `mat_paint_worn` | `rust_coarse` (blended w/ livery tint via `color`) | `0.52–0.78` | `0.35` | Sun-bleached chipped outer body panels |
| `mat_rusted_steel` | `rust_coarse` | `0.86` | `0.62` | Frame rails, bull bars, armor plates, scrap patches |
| `mat_gunmetal_chrome` | `metal_plate_dark` (brightened albedo tint) | `0.28` | `0.92` | Blower scoop, exhaust tips, pistons, spike tips, lug nuts |
| `mat_scorched_rubber` | `asphalt_worn` (dark `#181614` tint) | `0.90` | `0.04` | Off-road knobby treads, mudflaps, bumper strips |
| `mat_cracked_glass` | Procedural canvas crack normal/alpha (`#1f2428`) | `0.14` | `0.30` | Narrow armored windshield slits & pod covers |
| `mat_accent_brass` | `metal_plate_dark` (warm `#b88435` tint) | `0.38` | `0.88` | *Kala-Bhairav* talisman rivets & Warlord trim |

**6 Selectable Wasteland Livery Swatches (Garage UI):**
1. **Rust Black** `#1d1a18` (matte carbon-soot + orange oxide edge)
2. **Sunbleach Ochre** `#b57a3c` (Mojave sand-blasted primer)
3. **Oxide Crimson** `#7d291f` (blood-rust iron oxide)
4. **Salt Bone** `#c8bfb0` (Bonneville alkali bleached enamel)
5. **Autobahn Slate** `#3a444f` (cold Ruhr steel grey)
6. **Monsoon Copper** `#9e4c2a` (Thar red-clay bronze)

#### Detailed Rig-by-Rig Assembly Notes
1. **`interceptor_v8` — Interceptor V8 Coupe** *(Starter)*
   - **Silhouette:** Low wedge fastback muscle coupe, extended hood housing **exposed chrome dual-carb supercharger blower** (`0.52×0.44×0.36 m` protruding above hood with animated butterfly scoop valves), rear window louvers, ducktail lip spoiler.
   - **Attachments:** Forged 5-spike wedge ram bumper, dual chrome **side-exit zoomie pipes** (`L/R`), external **twin rear fuel tanks** nestled in fastback deck, welded windshield mesh guard, amber twin round headlights.
   - **CC0 GLB Combine:** Optional rear mini-fuel tank (`props/propane_tank.glb` scaled `0.42×`) + wreck debris spawned from `vehicles/debris_bumper.glb`, `debris_door.glb`, `debris_tire.glb`, `debris_spoiler.glb` on takedown!
2. **`dune_ripper` — Dune Ripper Buggy**
   - **Silhouette:** Open skeletal desert rail-buggy — zero heavy body doors, dramatic exposed tubular spaceframe roll cage (`r = 0.032 m`), visible coilover shocks + double A-arms articulated directly toward `WheelPivot_*`!
   - **Attachments:** High-mounted rear **spare knobby tire** (reuses `vehicles/wheel_truck.glb` scaled to `r=0.42 m`!), mid-rear exposed flat-4/V6 twin-intake engine cage, angled lightbar rack (4 amber LEDs), sleek aluminum skid-plate wedge nose, dual whip antennas on flex-oscillator spring.
   - **CC0 GLB Combine:** `props/gas_can.glb` strapped to side rail; `vehicles/wheel_truck.glb` spare tire.
3. **`twin_axle_muscle` — Twin-Axle Muscle Rat**
   - **Silhouette:** Chopped-roof brutalist hot-rod muscle beast with wide flared rear fenders, raked forward stance, massive rusted **cow-catcher plow** wrapping front corners.
   - **Attachments:** Quad angled vertical exhaust stacks flanking cab doors (belching smoke particles), dual-barrel velocity-stack V8 blower, riveted `corrugated_iron` side-skirt armor plates, rear drag-bar + dual jerrycans, heavy serrated side-spike hubs on rear wheels (visualizes spike ram bonus!).
   - **CC0 GLB Combine:** Dual rear `props/gas_can.glb` + `props/ammo_crate.glb` mounted in stripped trunk bay.
4. **`euro_rally_scrapper` — Euro Rally Scrapper**
   - **Silhouette:** Compact wide-body Group-B inspired wasteland rally hatchback — box-flared fenders, steep tailgate roof wing, tall ride height with crimson rally mudflaps behind all 4 wheels.
   - **Attachments:** Signature **4-lamp rally pod rack** across hood edge + roof LED bar, roof-mounted spare wheel, front skid bash-plate with tow hooks (`#e86f1c`), side snorkel intake on A-pillar, diagonal spare fuel canister in rear glass cutout.
   - **CC0 GLB Combine:** `vehicles/wheel_racing.glb` roof spare (scaled) + `props/gas_can.glb` rear brace.
5. **`war_hauler` — War Hauler Armored Truck** *(6×6 Cosmetic Twin-Rear)*
   - **Silhouette:** Brutal armored tanker/convoy truck cab-over-long-nose with armored slit visor, towering slab-steel bed carrying **2 horizontal rusted oil drums** + slatted steel troop cage ribs.
   - **Attachments:** Massive **V-shaped angled ramming wedge plow** across full `2.48 m` width, twin tall vertical diesel smokestacks behind cab with hinged flapper caps, rear axle tandem wheels (`6×6` visual), welded roof spotlight turret ring, bolted reactive plates (`metal_plate_dark`).
   - **CC0 GLB Combine:** Pair `props/barrel_rusted.glb` & `props/barrel_oil.glb` scaled onto rear flatbed; `props/propane_tank.glb` twin side air-brake tanks!
6. **`autobahn_interceptor` — Autobahn Interceptor**
   - **Silhouette:** Razor-low European grand-tourer interceptor (`1.28 m` tall!) — stretched sweeping fastback nose, shark-fin center roof stabilizer, wide slotted rear diffuser + twin-deck GT spoiler.
   - **Attachments:** Recessed **twin-turbo intercooler intakes** in rear deck glass (glowing warm cyan/amber heat glow under Nitro), aerodynamic steel-mesh bumper splitter (no bulky cow-catcher — sleek tungsten ram edges), quad center-exit titanium exhausts, aggressive slit headlight visor.
   - **CC0 GLB Combine:** `vehicles/debris_spoiler.glb` & `debris_plate.glb` for high-speed shed panels.
7. **`kala_bhairav` — Kala-Bhairav Monsoon Beast** *(India Signature Hero Rig)*
   - **Silhouette:** Fearsome armored Indian desert-monsoon brawler combining SUV-truck muscle with ceremonial battle-chariot proportions — tall arched fenders, raised roof battle rack, fierce swept **bull-horn forged steel ram bumper**.
   - **Attachments:** Signature **brass & copper riveted trim** (`mat_accent_brass`), hand-painted vermilion/ochre **talisman warning stripes** (procedural canvas decal strip on bumper/hood!), twin high-mounted **monsoon air-intake snorkels** arching over A-pillars, rear twin war-drum/fuel-pod silhouettes, ceremonial brass lanterns flanking roof rack (`props/brass_diya.glb` scaled accent or emissive mesh twin!).
   - **CC0 GLB Combine:** `props/barrel_explosive.glb` / `props/ammo_crate.glb` strapped in rear rack; `props/brass_diya.glb` miniature cab-shrine accent (optional LOD0 hero flourish in Garage!).
8. **`wasteland_behemoth` — Wasteland Behemoth Rig** *(Apex Juggernaut, 6×6 Cosmetic)*
   - **Silhouette:** Monumental twin-axle wasteland war-rig (`6.85 m` long, `3.05 m` tall!) — towering armored sleeper cab, massive **dozer scoop plow with 9 jagged steel teeth**, side catwalk rails, flatbed mounting a **rotating welded harpoon/turret rig** (cosmetic yaw sway tracking target rival!).
   - **Attachments:** Quad massive vertical smokestacks billowing dark soot plumes, giant corrugated-steel side armor skirts shielding tandem rear wheels, roof war-horn cluster + armored floodlight bank, chains/cable loops across plow, twin pressurized belly tanks, glowing furnace-amber grille core.
   - **CC0 GLB Combine:** `props/barrel_brazier.glb` or `props/propane_tank.glb` twin belly tanks + `props/ammo_crate.glb` turret ammo box!

---

## 3. Wasteland Prop & Landmark Catalog (36 Items — 70% USA / 20% EU / 10% IN + Shared)

### 3.1 USA Wasteland Landmarks & Props *(7 Routes — 70%)*
| # | Asset Name | Delivery | Dimensions (m) | Tri Budget | PBR / Source | Routes & Usage |
| :-: | --- | --- | :-: | :-: | --- | --- |
| 1 | **Highway Overhead Gantry Arch** | Procedural Three.js (truss box) + sign canvas | `26 × 9.5 × 2.4` | `640` | `rust_coarse` + `metal_plate_dark` | Mojave (`s=0`), Route 66, Texas — start/finish & sector arch |
| 2 | **Route 66 Dead Billboard** | Procedural Three.js (twin I-beams + torn slats) | `14 × 11 × 1.8` | `420` | `rust_coarse` + procedural faded canvas | Mojave (`s=620`), Route 66 ("STARLIGHT MOTEL"!) |
| 3 | **Stratified Canyon Mesa / Spire** | Procedural displaced cylinder/frustum | `45–180 × 28–95` | `850` | `canyon_rock` + `sandstone_ruins` | Mojave, Red Mesa Gorge Monument-Valley skyline |
| 4 | **Tall Saguaro Cactus** | **CC0 GLB** `nature/cactus_tall.glb` | `~1.8 × 5.2` | `122` | InstancedMesh | Mojave, Red Mesa, Route 66 desert shoulders |
| 5 | **Short Desert Cactus** | **CC0 GLB** `nature/cactus_short.glb` | `~1.2 × 2.1` | `116` | InstancedMesh | USA desert scatter flora |
| 6 | **Steel-Truss Canyon Jump Bridge** | Procedural trusses + `structures/bridge_deck.glb` | `22 × 18 × 180` | `1,600` | `rust_coarse` + `metal_plate_dark` | Red Mesa Gorge (`s=1450–1850`) gap span! |
| 7 | **Derelict Covered Car Wreck** | **CC0 GLB** `vehicles/covered_car_wreck.glb` | `4.5 × 1.9 × 1.5` | `12,592` *(LOD0 hero only)* | Poly Haven packed GLB | Route 66 car graveyard, Mojave shoulder wrecks |
| 8 | **Derelict Flatbed Truck Wreck** | **CC0 GLB** `vehicles/wreck_flatbed.glb` | `5.8 × 2.2 × 2.3` | `2,488` | Kenney GLB tinted rusted | Route 66 bus/truck chicane, Bonneville edge |
| 9 | **Derelict Garbage Hauler Wreck** | **CC0 GLB** `vehicles/wreck_hauler.glb` | `6.5 × 2.4 × 2.7` | `3,124` | Kenney GLB tinted rusted | Mojave (`s=2380`), Detroit yard |
| 10 | **Derelict Sports Coupe Wreck** | **CC0 GLB** `vehicles/wreck_coupe.glb` | `4.4 × 1.9 × 1.3` | `3,078` | Quaternius GLB tinted rusted | Route 66 stacks, Bonneville flats |
| 11 | **Tilted Wind Turbine (Dead)** | Procedural tapered mast + 3-blade rotor (slow creak spin) | `4 × 68 × 4` | `480` | `concrete_worn` + `rust_coarse` | Bonneville Rust Flats (`s=900, 2100, 3200`) |
| 12 | **Land-Speed Jet-Car Hull** | Procedural needle fuselage + fin + scorch decals | `9.5 × 2.4 × 2.1` | `540` | `rust_coarse` + `metal_plate_dark` | Bonneville (`s=1380`) signature landmark |
| 13 | **Refinery Smokestack / Flare Stack** | **CC0 GLB** `structures/chimney_large.glb` + flame plume | `6 × 38 × 6` | `212` | Kenney + flickering orange emissive | Detroit Foundry (`3×` fire stacks!), Texas Gulf |
| 14 | **Secondary Exhaust Chimney** | **CC0 GLB** `structures/chimney_medium.glb` | `4 × 24 × 4` | `168` | Kenney + soot puff | Detroit Foundry cluster |
| 15 | **Industrial Oil Silo Tank** | **CC0 GLB** `structures/oil_silo_tank.glb` | `12 × 14 × 12` | `236` | Kenney tinted `rust_coarse` | Detroit Foundry, Texas Gulf tank farms |
| 16 | **Collapsed Auto-Plant Ruin** | **CC0 GLB** `structures/factory_ruin_a.glb` & `d.glb` | `24–36 × 14–18` | `1,158–2,046` | Kenney GLB + grime shader | Detroit Foundry, Route 66 depot |
| 17 | **Curved Concrete Dam Monolith** | Procedural curved arc wall + twin intake towers | `280 × 92 × 26` | `1,400` | `concrete_worn` | Hoover Dustbowl Dam (`s=350–900`) centerpiece! |
| 18 | **Offshore Oil Derrick (Tilted)** | Procedural lattice pyramid tower + cross-bracing | `12 × 42 × 12` | `680` | `rust_coarse` | Texas Gulf Scrapway (`s=850, 1750`) mudflats |
| 19 | **Highway Viaduct Pillar** | **CC0 GLB** `structures/bridge_pillar.glb` | `5 × 16 × 3` | `40` | Kenney (`InstancedMesh`) | Detroit elevated I-94, Texas stilts |

### 3.2 Europe Autobahn & Alpine Landmarks & Props *(2 Routes — 20%)*
| # | Asset Name | Delivery | Dimensions (m) | Tri Budget | PBR / Source | Routes & Usage |
| :-: | --- | --- | :-: | :-: | --- | --- |
| 20 | **Autobahn Blue-White Steel Gantry** | Procedural box truss + weathered Euro blue signage | `30 × 10 × 2.2` | `680` | `metal_plate_dark` + canvas signage | Ruhrbahn Zero (`s=0, 1780, 3150`) |
| 21 | **Ruined Hyperbolic Cooling Tower** | Procedural LatheGeometry hyperboloid w/ jagged broken rim | `42 × 68 × 42` | `1,150` | `concrete_worn` | Ruhrbahn Zero (`s=1150, 3450`) iconic skyline! |
| 22 | **Steelworks Pipe Bridge / Catwalk** | **CC0 GLB** `structures/refinery_catwalk.glb` (scaled span) | `24 × 5 × 4` | `328` | Kenney GLB | Ruhrbahn Zero (`s=2550`) overhead crossing |
| 23 | **Bent Highway Streetlight** | **CC0 GLB** `props/streetlight_bent.glb` | `1.8 × 9.5 × 0.8` | `1,028` | Quaternius (`InstancedMesh`) | Ruhrbahn Zero, Hoover, Route 66 |
| 24 | **Romanesque Stone Viaduct Arch** | Procedural extruded multi-arch masonry span | `96 × 26 × 14` | `1,500` | `concrete_worn` + `sandstone_ruins` | Alpine Fracture (`s=1500–1980`) chasm crossing |
| 25 | **Collapsed Concrete Tunnel Portal** | Procedural ribbed half-arch gallery + daylight roof slots | `20 × 9.5 × 95` | `980` | `concrete_worn` | Alpine Fracture (`s=2100–2480`), Hoover cliff |
| 26 | **Alpine Snow-Dusted Boulder** | **CC0 GLB** `nature/alpine_rock_snow.glb` | `2.8 × 2.1 × 2.6` | `188` | Quaternius (`InstancedMesh`) | Alpine Fracture high pass ridges |

### 3.3 India Thar Monsoon Landmarks & Props *(1 Route — 10%, Grand Finale)*
| # | Asset Name | Delivery | Dimensions (m) | Tri Budget | PBR / Source | Routes & Usage |
| :-: | --- | --- | :-: | :-: | --- | --- |
| 27 | **Sandstone Palace Gateway Ruin** | Procedural twin bastions + pointed Indo-Islamic arch + chhatri dome silhouette | `34 × 24 × 10` | `1,950` | `sandstone_ruins` + ochre weathering | Thar Monsoon (`s=0` start/finish & `s=1420`!) |
| 28 | **Tiered Stepwell (Baori) Arches** | Procedural zigzag stone stair terrace + recessed arch walls | `48 × 14 × 12` | `1,250` | `sandstone_ruins` + `red_monsoon_mud` | Thar Monsoon (`s=1980–2250`) descent walls |
| 29 | **Rusted Steel Railway Overpass** | Procedural riveted diagonal truss bridge + `bridge_pillar.glb` | `26 × 11 × 42` | `960` | `rust_coarse` + `metal_plate_dark` | Thar Monsoon (`s=3180`) overhead span |
| 30 | **Monsoon Wind-Bent Palms** | **CC0 GLB** `nature/palm_tree_01.glb` & `palm_tree_02.glb` | `4.5 × 11 × 4.5` | `1,232–1,772` | Quaternius (`InstancedMesh` + wind sway shader!) | Thar Monsoon roadside silhouettes |
| 31 | **Ghost Banyan / Twisted Arid Tree** | **CC0 GLB** `nature/dead_tree_02.glb` + scaled canopy ribs | `7.5 × 9.0 × 7.0` | `400` | Quaternius (`InstancedMesh`) | Thar Monsoon ruin outskirts |
| 32 | **Painted KM Stone & Chai/Fuel Shack** | Procedural beveled milestone (`NH-15`) + `fuel_shack_h.glb` + `scrap_canopy_roof.glb` | `0.6×1.2` / `8×4.5×6` | `48` / `1,154` | `sandstone_ruins` + canvas stencil | Thar Monsoon (`s=4120`) + roadside markers |
| 33 | **Ceremonial Brass Diya Lantern** | **CC0 GLB** `props/brass_diya.glb` | `0.25–0.8` scaled | `12,742` *(LOD0 hero only)* | Poly Haven packed GLB | Thar shrine accent & *Kala-Bhairav* Garage detail |

### 3.4 Shared Racing Props, Pickups & Track Hazards *(All 10 Routes)*
| # | Asset Name | Delivery | Dimensions (m) | Tri Budget | PBR / Source | Gameplay Role |
| :-: | --- | --- | :-: | :-: | --- | --- |
| 34 | **Explosive / Oil / Rusted Barrels** | **CC0 GLB** `props/barrel_explosive.glb`, `barrel_oil.glb`, `barrel_rusted.glb` | `0.6 × 0.9` | `1,473–2,688` | Poly Haven packed GLBs | Flaming barrel gates, track hazards, flying barrels |
| 35 | **Flaming Brazier / Fire Pit / Bonfire** | **CC0 GLB** `props/barrel_brazier.glb`, `stone_fire_pit.glb`, `bonfire.glb` | `0.7–1.8 × 1.1` | `616–9,216` | Poly Haven / Quaternius + additive flame billboard | Apex beacons, night/storm visibility guides! |
| 36 | **Tire Stacks / Jersey Barriers / Fences** | **CC0 GLB** `props/old_tyre.glb`, `scrap_fence.glb`, `armor_metal_panel.glb` + Procedural Jersey barrier | `0.7×0.3` / `4×2.2` | `64–2,880` | `concrete_worn` + CC0 GLBs (`InstancedMesh`) | Trackside impact walls, chicanes, corner curbing |
| 37 | **Scrap Cache / Nitro Can / Repair Drum** | **CC0 GLB** `props/ammo_crate.glb` + `gas_can.glb` + tinted `barrel_oil.glb` (emerald cross) | `0.8–1.2` | `788–4,382` | Floating rotate + chevron halo ring | Pickups (`+Scrap`, `+Nitro`, `+35% HP`) |
| 38 | **Explosive Propane Tank & Spiked Mine** | **CC0 GLB** `props/propane_tank.glb` + `bear_trap_open.glb` (mine visual + pulsing red beacon) | `0.45×1.2` / `0.9×0.2` | `608–5,238` | Poly Haven / Quaternius | Mine zones, volatile roadside clusters |
| 39 | **Steel-Truss Jump Ramp** | Procedural wedge slab + side trusses + yellow hazard chevron canvas | `10–14 × 3.2 × 18` | `320` | `metal_plate_dark` + emissive strips | Launches War Rigs (`15°–19°` pitch!) |
| 40 | **Scatter Rocks & Dead Flora** | **CC0 GLB** `nature/desert_rock_01/02.glb`, `rock_group.glb`, `cliff_block_large.glb`, `dead_tree_01.glb` | `1.0–8.0` | `32–944` | Kenney / Quaternius (`InstancedMesh`) | Seamless roadside grounding across all 10 routes |

---

## 4. Honest Asset Gaps & Procedural Replacement Strategy

Per our strict unauthenticated CC0 sourcing policy (zero login walls, zero CAPTCHAs, zero copyrighted/NC assets, zero mismatched cute toy vehicles):

1. **8 Playable Mad Max-Grade War Rigs** — **Gap:** No unauthenticated CC0 pack contains 8 stylistically cohesive, articulated, combat-armored post-apocalyptic War Rigs with matching superchargers, spike upgrades (`L0→L5`), separate steering pivots, and clean `-Z` forward pivots. **Solution:** Custom sculpted articulated Three.js War Rigs (§2 above) dressed in our verified **1K Poly Haven CC0 PBR textures** (`rust_coarse`, `metal_plate_dark`, `corrugated_iron`) + real CC0 GLB add-ons (`propane_tank`, `gas_can`, `ammo_crate`, `barrel_rusted`, `wheel_truck`).
2. **Monumental Route-Specific Landmarks** — **Gap:** Unique landmarks (Hoover curved dam monolith, hyperbolic cooling towers, Rajasthan palace gateway, tiered stepwells, Route 66 dead billboards, giant tilted oil derricks, dead wind turbines) do not exist as lean CC0 `.glb`s. **Solution:** Parametric procedural Three.js landmarks textured directly with `concrete_worn`, `sandstone_ruins`, `canyon_rock`, and `rust_coarse` (tiny tri counts `420–1,950` each, zero bloat, crisp horizon silhouettes!).
3. **High-Poly Poly Haven Terrain Rocks & Road Barrier Excluded** — `sand_rocks_small_01` (`1.38M` tris / `23 MB`), `boulder_01` (`124k` tris), and `concrete_road_barrier` (`80k` tris) were intentionally **excluded** to preserve 60 FPS WebGL2 performance and stay well under `35 MB`. Replaced cleanly by Quaternius low-poly rocks (`70–868` tris) and procedural beveled Jersey barriers (`64` tris) sharing `concrete_worn` 1K PBR!
4. **Excluded Non-Commercial / Trademarked Samples** — Khronos `DamagedHelmet` (`CC BY-NC` non-commercial) and `CesiumMilkTruck` (Cesium trademark logo) were **rejected** during licensing verification.
5. **High-Poly Hero Prop Caution** — `props/brass_diya.glb` (`12,742` tris) and `vehicles/covered_car_wreck.glb` (`12,592` tris) should be used **sparingly** (Garage / near-track hero focal spots, max `2–4` visible at once, never mass-instanced!). All mass-instanced props use `≤ 944` tris (`cactus`, `desert_rock`, `bridge_pillar`, `scrap_fence`, `stop_sign`, etc.) except `palm_tree_01` (`1,772` tris, keep ≤ 60 instances).
