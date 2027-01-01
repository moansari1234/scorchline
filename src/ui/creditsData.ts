/**
 * SCORCHLINE — Verified Attribution Data & Live Audio Manifest Credits Loader
 *
 * - All 70 3D model, PBR texture, and HDRI entries are transcribed verbatim
 *   from docs/CREDITS_MODELS.md (100% CC0 1.0 Public Domain).
 * - Music track credits (up to 25 CC0 / CC-BY 4.0 tracks) are loaded live at
 *   runtime from ./assets/audio/music/manifest.json so there is zero drift
 *   between downloaded audio files and in-game CC-BY attribution.
 */

import { ASSET_BASE_URL } from '../core/constants';
import type { AudioManifestTrack, CreditsEntry } from '../core/types';

export const SOFTWARE_CREDITS: readonly CreditsEntry[] = [
  {
    kind: 'software',
    name: 'Three.js (v0.188)',
    author: 'Three.js Authors / mrdoob',
    license: 'MIT',
    sourceUrl: 'https://github.com/mrdoob/three.js',
    attribution: 'Three.js WebGL 3D engine — MIT License.',
  },
  {
    kind: 'software',
    name: 'Vite (v8.4)',
    author: 'Evan You & Vite Contributors',
    license: 'MIT',
    sourceUrl: 'https://github.com/vitejs/vite',
    attribution: 'Vite build toolchain & dev server — MIT License.',
  },
  {
    kind: 'software',
    name: 'TypeScript (v7.1)',
    author: 'Microsoft Corporation',
    license: 'Apache-2.0',
    sourceUrl: 'https://github.com/microsoft/TypeScript',
    attribution: 'TypeScript language & compiler — Apache License 2.0.',
  },
  {
    kind: 'software',
    name: 'Vitest (v5.1)',
    author: 'Vitest Contributors',
    license: 'MIT',
    sourceUrl: 'https://github.com/vitest-dev/vitest',
    attribution: 'Vitest unit test runner — MIT License.',
  },
];

const POLY_HAVEN_TEXTURES: readonly CreditsEntry[] = [
  {
    kind: 'texture',
    name: 'asphalt_cracked (asphalt_02)',
    author: 'Rob Tuytel',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/asphalt_02',
    attribution: '"asphalt_02" by Rob Tuytel, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'asphalt_worn (asphalt_04)',
    author: 'Jenelle van Heerden, Sergej Majboroda',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/asphalt_04',
    attribution: '"asphalt_04" by Jenelle van Heerden, Sergej Majboroda, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'desert_sand (sand_01)',
    author: 'Rob Tuytel',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/sand_01',
    attribution: '"sand_01" by Rob Tuytel, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'salt_cracked_earth (mud_cracked_dry_03)',
    author: 'Dario Barresi, Dimitrios Savva',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/mud_cracked_dry_03',
    attribution: '"mud_cracked_dry_03" by Dario Barresi, Dimitrios Savva, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'red_monsoon_mud (red_laterite_soil_stones)',
    author: 'Amal Kumar',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/red_laterite_soil_stones',
    attribution: '"red_laterite_soil_stones" by Amal Kumar, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'canyon_rock (rock_face_03)',
    author: 'Dario Barresi, Rico Cilliers',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/rock_face_03',
    attribution: '"rock_face_03" by Dario Barresi, Rico Cilliers, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'sandstone_ruins (sandstone_cracks)',
    author: 'Rob Tuytel',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/sandstone_cracks',
    attribution: '"sandstone_cracks" by Rob Tuytel, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'rust_coarse (rust_coarse_01)',
    author: 'Dimitrios Savva, Rico Cilliers',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/rust_coarse_01',
    attribution: '"rust_coarse_01" by Dimitrios Savva, Rico Cilliers, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'corrugated_iron (corrugated_iron)',
    author: 'Jenelle van Heerden, Dimitrios Savva',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/corrugated_iron',
    attribution: '"corrugated_iron" by Jenelle van Heerden, Dimitrios Savva, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'metal_plate_dark (metal_plate)',
    author: 'Rob Tuytel',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/metal_plate',
    attribution: '"metal_plate" by Rob Tuytel, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'concrete_worn (concrete_floor_worn_001)',
    author: 'Dimitrios Savva, Rico Cilliers',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/concrete_floor_worn_001',
    attribution: '"concrete_floor_worn_001" by Dimitrios Savva, Rico Cilliers, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'gravel_stones (gravel_stones)',
    author: 'Amal Kumar',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/gravel_stones',
    attribution: '"gravel_stones" by Amal Kumar, via Poly Haven (CC0 1.0).',
  },
  // 5 Equirectangular 1K HDRI skies / IBL
  {
    kind: 'texture',
    name: 'HDRI: wasteland_clouds_1k',
    author: 'Jarod Guest, Sergej Majboroda',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/wasteland_clouds_puresky',
    attribution: '"wasteland_clouds_puresky" HDRI by Jarod Guest, Sergej Majboroda, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'HDRI: industrial_sunset_1k',
    author: 'Jarod Guest, Sergej Majboroda',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/industrial_sunset_02_puresky',
    attribution: '"industrial_sunset_02_puresky" HDRI by Jarod Guest, Sergej Majboroda, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'HDRI: desert_clear_1k',
    author: 'Greg Zaal, Jarod Guest',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/syferfontein_18d_clear_puresky',
    attribution: '"syferfontein_18d_clear_puresky" HDRI by Greg Zaal, Jarod Guest, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'HDRI: storm_overcast_1k',
    author: 'Jarod Guest, Sergej Majboroda',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/overcast_soil_puresky',
    attribution: '"overcast_soil_puresky" HDRI by Jarod Guest, Sergej Majboroda, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'texture',
    name: 'HDRI: monsoon_dusk_1k',
    author: 'Andreas Mischok, Jarod Guest',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/drackenstein_quarry_puresky',
    attribution: '"drackenstein_quarry_puresky" HDRI by Andreas Mischok, Jarod Guest, via Poly Haven (CC0 1.0).',
  },
];

const MODEL_CREDITS: readonly CreditsEntry[] = [
  // Poly Haven 11 GLBs
  {
    kind: 'model',
    name: 'barrel_explosive (Barrel_01)',
    author: 'Jorge Camacho',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/Barrel_01',
    attribution: '"Barrel_01" 3D model by Jorge Camacho, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'barrel_oil (Barrel_02)',
    author: 'Jorge Camacho',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/Barrel_02',
    attribution: '"Barrel_02" 3D model by Jorge Camacho, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'barrel_rusted (barrel_03)',
    author: 'Serhii Khromov',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/barrel_03',
    attribution: '"barrel_03" 3D model by Serhii Khromov, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'barrel_brazier (barrel_stove)',
    author: 'MP',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/barrel_stove',
    attribution: '"barrel_stove" 3D model by MP, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'old_tyre',
    author: 'MP',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/old_tyre',
    attribution: '"old_tyre" 3D model by MP, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'ammo_crate (ammo_box)',
    author: 'DanKit',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/ammo_box',
    attribution: '"ammo_box" 3D model by DanKit, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'propane_tank',
    author: 'Slinc',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/propane_tank',
    attribution: '"propane_tank" 3D model by Slinc, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'stone_fire_pit',
    author: 'Sebastian Platen',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/stone_fire_pit',
    attribution: '"stone_fire_pit" 3D model by Sebastian Platen, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'utility_box (utility_box_01)',
    author: 'James Ray Cock',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/utility_box_01',
    attribution: '"utility_box_01" 3D model by James Ray Cock, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'brass_diya (brass_diya_lantern)',
    author: 'Bhargav Kubal',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/brass_diya_lantern',
    attribution: '"brass_diya_lantern" 3D model by Bhargav Kubal, via Poly Haven (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'covered_car_wreck (covered_car)',
    author: 'MP',
    license: 'CC0 1.0',
    sourceUrl: 'https://polyhaven.com/a/covered_car',
    attribution: '"covered_car" 3D model by MP, via Poly Haven (CC0 1.0).',
  },
  // Kenney & Quaternius 42 GLBs (verified CC0 1.0)
  {
    kind: 'model',
    name: 'cactus_tall',
    author: 'Kenney (Nature Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/nature/k-nature-cactus-tall.glb',
    attribution: '"cactus_tall" by Kenney (Nature Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'cactus_short',
    author: 'Kenney (Nature Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/nature/k-nature-cactus-short.glb',
    attribution: '"cactus_short" by Kenney (Nature Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'palm_tree_01',
    author: 'Quaternius (Nature Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/nature_pack/PalmTree_1.glb',
    attribution: '"palm_tree_01" by Quaternius (Nature Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'palm_tree_02',
    author: 'Quaternius (Nature Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/nature_pack/PalmTree_2.glb',
    attribution: '"palm_tree_02" by Quaternius (Nature Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'dead_tree_01',
    author: 'Quaternius (Nature Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/nature_pack/CommonTree_Dead_3.glb',
    attribution: '"dead_tree_01" by Quaternius (Nature Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'dead_tree_02',
    author: 'Quaternius (Nature Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/nature_pack/Willow_Dead_3.glb',
    attribution: '"dead_tree_02" by Quaternius (Nature Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'desert_rock_01',
    author: 'Quaternius (Nature Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/nature_pack/Rock_1.glb',
    attribution: '"desert_rock_01" by Quaternius (Nature Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'desert_rock_02',
    author: 'Quaternius (Nature Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/nature_pack/Rock_4.glb',
    attribution: '"desert_rock_02" by Quaternius (Nature Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'rock_group',
    author: 'Quaternius (RTS Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/real_time_strategy_pack/Rock_Group.glb',
    attribution: '"rock_group" by Quaternius (RTS Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'alpine_rock_snow',
    author: 'Quaternius (Nature Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/nature_pack/Rock_Snow_4.glb',
    attribution: '"alpine_rock_snow" by Quaternius (Nature Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'cliff_block_large',
    author: 'Kenney (Nature Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/nature/k-nature-cliff-large-rock.glb',
    attribution: '"cliff_block_large" by Kenney (Nature Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'campfire_logs',
    author: 'Kenney (Nature Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/nature/k-nature-campfire-logs.glb',
    attribution: '"campfire_logs" by Kenney (Nature Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'gas_can',
    author: 'Quaternius (Survival Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/survival_pack/GasCan.glb',
    attribution: '"gas_can" by Quaternius (Survival Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'bear_trap_open',
    author: 'Quaternius (Survival Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/survival_pack/BearTrap_Open.glb',
    attribution: '"bear_trap_open" by Quaternius (Survival Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'bonfire',
    author: 'Quaternius (Survival Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/survival_pack/Bonfire.glb',
    attribution: '"bonfire" by Quaternius (Survival Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'scrap_fence',
    author: 'Kenney (Survival Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/props/k-survival-fence-fortified.glb',
    attribution: '"scrap_fence" by Kenney (Survival Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'armor_metal_panel',
    author: 'Kenney (Survival Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/props/k-survival-metal-panel-screws.glb',
    attribution: '"armor_metal_panel" by Kenney (Survival Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'road_signpost',
    author: 'Kenney (Survival Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/props/k-survival-signpost.glb',
    attribution: '"road_signpost" by Kenney (Survival Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'scrap_canopy_roof',
    author: 'Kenney (Survival Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/props/k-survival-structure-metal-roof.glb',
    attribution: '"scrap_canopy_roof" by Kenney (Survival Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'traffic_cone',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-cone.glb',
    attribution: '"traffic_cone" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'streetlight_bent',
    author: 'Quaternius (Street Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/street_pack/Streetlight_Single.glb',
    attribution: '"streetlight_bent" by Quaternius (Street Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'stop_sign',
    author: 'Quaternius (Street Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/street_pack/Sign_Stop.glb',
    attribution: '"stop_sign" by Quaternius (Street Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'chimney_large',
    author: 'Kenney (City Kit Industrial)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-city-industrial-chimney-large.glb',
    attribution: '"chimney_large" by Kenney (City Kit Industrial) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'chimney_medium',
    author: 'Kenney (City Kit Industrial)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-city-industrial-chimney-medium.glb',
    attribution: '"chimney_medium" by Kenney (City Kit Industrial) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'oil_silo_tank',
    author: 'Kenney (City Kit Industrial)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-city-industrial-detail-tank.glb',
    attribution: '"oil_silo_tank" by Kenney (City Kit Industrial) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'factory_ruin_a',
    author: 'Kenney (City Kit Industrial)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-city-industrial-building-a.glb',
    attribution: '"factory_ruin_a" by Kenney (City Kit Industrial) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'factory_ruin_d',
    author: 'Kenney (City Kit Industrial)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-city-industrial-building-d.glb',
    attribution: '"factory_ruin_d" by Kenney (City Kit Industrial) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'fuel_shack_h',
    author: 'Kenney (City Kit Industrial)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-city-industrial-building-h.glb',
    attribution: '"fuel_shack_h" by Kenney (City Kit Industrial) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'bridge_pillar',
    author: 'Kenney (City Kit Roads)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-city-roads-bridge-pillar-wide.glb',
    attribution: '"bridge_pillar" by Kenney (City Kit Roads) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'bridge_deck',
    author: 'Kenney (City Kit Roads)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-city-roads-road-bridge.glb',
    attribution: '"bridge_deck" by Kenney (City Kit Roads) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'refinery_catwalk',
    author: 'Kenney (Factory/Conveyor)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/buildings/k-factory-catwalk-straight.glb',
    attribution: '"refinery_catwalk" by Kenney (Factory/Conveyor) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'wreck_flatbed',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-truck-flat.glb',
    attribution: '"wreck_flatbed" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'wreck_hauler',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-garbage-truck.glb',
    attribution: '"wreck_hauler" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'wreck_coupe',
    author: 'Quaternius (Cars Pack)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/q-cars-sportscar.glb',
    attribution: '"wreck_coupe" by Quaternius (Cars Pack) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'wheel_truck',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-wheel-truck.glb',
    attribution: '"wheel_truck" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'wheel_racing',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-wheel-racing.glb',
    attribution: '"wheel_racing" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'debris_bumper',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-debris-bumper.glb',
    attribution: '"debris_bumper" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'debris_door',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-debris-door.glb',
    attribution: '"debris_door" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'debris_tire',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-debris-tire.glb',
    attribution: '"debris_tire" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'debris_axle',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-debris-drivetrain-axle.glb',
    attribution: '"debris_axle" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'debris_spoiler',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-debris-spoiler-b.glb',
    attribution: '"debris_spoiler" by Kenney (Car Kit) (CC0 1.0).',
  },
  {
    kind: 'model',
    name: 'debris_plate',
    author: 'Kenney (Car Kit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://raw.githubusercontent.com/Touhid-HZ/shooter-asset-library/main/assets/vehicles/k-car-debris-plate-a.glb',
    attribution: '"debris_plate" by Kenney (Car Kit) (CC0 1.0).',
  },
  // Mint (mint.gg) 8 CC0 1.0 War Rig base meshes — rigged & kitbashed in Blender 4.2.16 (public/assets/models/rigs/*.glb)
  {
    kind: 'model',
    name: 'interceptor_v8 (post-apocalyptic-armored-car)',
    author: 'Mint (mint.gg)',
    license: 'CC0 1.0',
    sourceUrl: 'https://mint.gg/free-3d-models/post-apocalyptic-armored-car',
    attribution: '"post-apocalyptic-armored-car" 3D model via Mint (mint.gg), CC0 1.0 Universal. Rigged & kitbashed in Blender 4.2.16 (rigs/interceptor_v8.glb).',
  },
  {
    kind: 'model',
    name: 'dune_ripper (orange-dune-buggy)',
    author: 'Mint (mint.gg)',
    license: 'CC0 1.0',
    sourceUrl: 'https://mint.gg/free-3d-models/orange-dune-buggy',
    attribution: '"orange-dune-buggy" 3D model via Mint (mint.gg), CC0 1.0 Universal. Rigged & kitbashed in Blender 4.2.16 (rigs/dune_ripper.glb).',
  },
  {
    kind: 'model',
    name: 'twin_axle_muscle (rat-rod-pickup)',
    author: 'Mint (mint.gg)',
    license: 'CC0 1.0',
    sourceUrl: 'https://mint.gg/free-3d-models/rat-rod-pickup',
    attribution: '"rat-rod-pickup" 3D model via Mint (mint.gg), CC0 1.0 Universal. Rigged & kitbashed in Blender 4.2.16 (rigs/twin_axle_muscle.glb).',
  },
  {
    kind: 'model',
    name: 'euro_rally_scrapper (muddy-rally-car)',
    author: 'Mint (mint.gg)',
    license: 'CC0 1.0',
    sourceUrl: 'https://mint.gg/free-3d-models/muddy-rally-car',
    attribution: '"muddy-rally-car" 3D model via Mint (mint.gg), CC0 1.0 Universal. Rigged & kitbashed in Blender 4.2.16 (rigs/euro_rally_scrapper.glb).',
  },
  {
    kind: 'model',
    name: 'war_hauler (army-cargo-truck)',
    author: 'Mint (mint.gg)',
    license: 'CC0 1.0',
    sourceUrl: 'https://mint.gg/free-3d-models/army-cargo-truck',
    attribution: '"army-cargo-truck" 3D model via Mint (mint.gg), CC0 1.0 Universal. Rigged & kitbashed in Blender 4.2.16 (rigs/war_hauler.glb).',
  },
  {
    kind: 'model',
    name: 'autobahn_interceptor (track-only-hypercar)',
    author: 'Mint (mint.gg)',
    license: 'CC0 1.0',
    sourceUrl: 'https://mint.gg/free-3d-models/track-only-hypercar',
    attribution: '"track-only-hypercar" 3D model via Mint (mint.gg), CC0 1.0 Universal. Rigged & kitbashed in Blender 4.2.16 (rigs/autobahn_interceptor.glb).',
  },
  {
    kind: 'model',
    name: 'kala_bhairav (muddy-off-road-4x4)',
    author: 'Mint (mint.gg)',
    license: 'CC0 1.0',
    sourceUrl: 'https://mint.gg/free-3d-models/muddy-off-road-4x4',
    attribution: '"muddy-off-road-4x4" 3D model via Mint (mint.gg), CC0 1.0 Universal. Rigged & kitbashed in Blender 4.2.16 (rigs/kala_bhairav.glb).',
  },
  {
    kind: 'model',
    name: 'wasteland_behemoth (heavy-wrecker-tow-truck)',
    author: 'Mint (mint.gg)',
    license: 'CC0 1.0',
    sourceUrl: 'https://mint.gg/free-3d-models/heavy-wrecker-tow-truck',
    attribution: '"heavy-wrecker-tow-truck" 3D model via Mint (mint.gg), CC0 1.0 Universal. Rigged & kitbashed in Blender 4.2.16 (rigs/wasteland_behemoth.glb).',
  },
  {
    kind: 'texture',
    name: 'world_map.json (Natural Earth 110m)',
    author: 'Natural Earth (world-atlas@2)',
    license: 'Public Domain',
    sourceUrl: 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json',
    attribution: 'Natural Earth vector map data via world-atlas (Public Domain), Robinson-projected.',
  },
  {
    kind: 'software',
    name: 'Bebas Neue (400)',
    author: 'Ryoichi Tsunekawa (Dharma Type)',
    license: 'SIL OFL 1.1',
    sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2',
    attribution: 'Bebas Neue by Dharma Type, SIL Open Font License 1.1.',
  },
  {
    kind: 'software',
    name: 'Barlow Condensed (500/600/700)',
    author: 'Jeremy Tribby',
    license: 'SIL OFL 1.1',
    sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/barlow-condensed/',
    attribution: 'Barlow Condensed by Jeremy Tribby, SIL Open Font License 1.1.',
  },
];

export const STATIC_CREDITS: readonly CreditsEntry[] = [
  ...MODEL_CREDITS,
  ...POLY_HAVEN_TEXTURES,
  ...SOFTWARE_CREDITS,
];

let cachedAudioCredits: CreditsEntry[] | null = null;
let inflightAudioPromise: Promise<CreditsEntry[]> | null = null;

function mapTrackToCredit(track: AudioManifestTrack): CreditsEntry {
  const title = track.title?.trim() || track.id;
  const artist = track.artist?.trim() || 'Unknown Artist';
  const license = track.license?.trim() || 'CC0 / CC-BY';
  const sourceUrl = track.sourceUrl?.trim() || '';
  const attribution =
    track.attribution?.trim() || `"${title}" by ${artist} (${license}).`;
  return {
    kind: 'music',
    name: title,
    author: artist,
    license,
    sourceUrl,
    attribution,
  };
}

/**
 * Loads music track attribution live from ./assets/audio/music/manifest.json.
 * Supports both raw track array and `{ tracks: [...] }` JSON structures.
 */
export async function loadAudioCredits(forceRefresh = false): Promise<CreditsEntry[]> {
  if (!forceRefresh && cachedAudioCredits) return cachedAudioCredits;
  if (!forceRefresh && inflightAudioPromise) return inflightAudioPromise;

  const url = `${ASSET_BASE_URL}/audio/music/manifest.json`;
  inflightAudioPromise = (async () => {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) {
        return [];
      }
      const data: unknown = await res.json();
      const tracks: unknown = Array.isArray(data)
        ? data
        : data && typeof data === 'object' && Array.isArray((data as { tracks?: unknown }).tracks)
          ? (data as { tracks: unknown[] }).tracks
          : [];
      const entries = (tracks as AudioManifestTrack[])
        .filter((t) => Boolean(t && typeof t === 'object' && (t.title || t.id)))
        .map(mapTrackToCredit);
      if (entries.length > 0) {
        cachedAudioCredits = entries;
      }
      return entries;
    } catch {
      return [];
    } finally {
      inflightAudioPromise = null;
    }
  })();

  return inflightAudioPromise;
}

export async function loadAllCredits(forceRefresh = false): Promise<{
  entries: CreditsEntry[];
  audioLoaded: boolean;
  audioCount: number;
}> {
  const audio = await loadAudioCredits(forceRefresh);
  return {
    entries: [...audio, ...STATIC_CREDITS],
    audioLoaded: audio.length > 0,
    audioCount: audio.length,
  };
}

export function formatCreditsText(entries: readonly CreditsEntry[]): string {
  const lines = [
    'SCORCHLINE — CREDITS & OPEN-SOURCE ATTRIBUTIONS',
    '================================================',
    '',
  ];
  const groups: Array<{ kind: CreditsEntry['kind']; header: string }> = [
    { kind: 'music', header: 'MUSIC TRACKS (CC0 / CC-BY)' },
    { kind: 'model', header: '3D MODELS (CC0 1.0)' },
    { kind: 'texture', header: 'PBR TEXTURES & HDRI SKIES (CC0 1.0)' },
    { kind: 'software', header: 'ENGINE & TOOLCHAIN' },
  ];
  for (const g of groups) {
    const items = entries.filter((e) => e.kind === g.kind);
    if (items.length === 0) continue;
    lines.push(`${g.header} (${items.length})`);
    lines.push('------------------------------------------------');
    for (const item of items) {
      const urlPart = item.sourceUrl ? ` | ${item.sourceUrl}` : '';
      lines.push(`• ${item.name} — ${item.author} [${item.license}]${urlPart}`);
      if (item.attribution) lines.push(`  ${item.attribution}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
