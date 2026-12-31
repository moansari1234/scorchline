"""
SCORCHLINE — Hero Rig Builders Part 2:
  5. war_hauler           (6x4 sculpted rounded-nose armored semi tanker w/ cowcatcher plow)
  6. autobahn_interceptor (Razor-low European wedge GT supercar w/ louvers & swan-neck wing)
  7. kala_bhairav         (Indian monsoon armored crew-cab SUV/truck w/ curved brass bull-horns!)
  8. wasteland_behemoth   (Colossal 6x6 double-deck Warlord fortress rig w/ furnace grille & jets!)
"""

from __future__ import annotations

import math
from typing import Dict, List

import bmesh
import bpy
from mathutils import Matrix

from rig_common import (
    add_empty,
    build_beveled_box,
    build_exhaust_stack,
    build_extruded_plate,
    build_fender_flare,
    build_fuel_drum,
    build_lathe_object,
    build_lofted_shell,
    build_louvers,
    build_round_headlight,
    build_tube,
    build_wheel_assembly,
    carve_wheel_arch,
    create_materials,
    create_mesh_object,
    finalize_smooth_normals,
    join_objects,
)


# ---------------------------------------------------------------------------
# 5. WAR HAULER ARMORED TRUCK (6x4 | 6.15 x 2.48 x 2.68 | WB 3.65 | TW 2.08 | R 0.52)
# ---------------------------------------------------------------------------

def build_war_hauler() -> Dict[str, object]:
    mats = create_materials(
        paint_color=(0.36, 0.16, 0.08),     # Sun-baked rusted oxide bronze-brown
        secondary_color=(0.15, 0.14, 0.13), # Oil-dark chassis steel
    )
    L, W, H = 6.15, 2.48, 2.68
    wb, tw, rw, ww = 3.65, 2.08, 0.52, 0.36
    half_tw = tw * 0.5
    y_f = 1.98
    y_r1 = -1.24
    y_r2 = -2.38

    parts: List[bpy.types.Object] = []

    # Heavy I-beam truck ladder chassis rails
    for sx in (-0.54, 0.54):
        parts.append(build_beveled_box(f'rail_{sx}', (0.14, 5.55, 0.24), (sx, -0.05, 0.58),
                                       mats['gunmetal'], bevel_width=0.015))
    parts.append(build_beveled_box('frame_deck', (1.96, 3.20, 0.08), (0.0, -1.36, 0.72),
                                   mats['armor_dark'], bevel_width=0.012))

    # --- Sculpted Rounded-Nose Armored Semi-Truck Hood (Kenworth/Mack Silhouette!) ---
    hood_stations = [
        (0.76, [(0.0, 0.80), (0.72, 0.80), (0.76, 1.48), (0.70, 1.66), (0.42, 1.72), (0.0, 1.74)]),
        (1.62, [(0.0, 0.80), (0.70, 0.80), (0.74, 1.44), (0.68, 1.62), (0.40, 1.68), (0.0, 1.70)]),
        (2.42, [(0.0, 0.80), (0.64, 0.80), (0.68, 1.38), (0.62, 1.56), (0.36, 1.60), (0.0, 1.62)]),
        (2.74, [(0.0, 0.82), (0.58, 0.82), (0.62, 1.32), (0.56, 1.48), (0.32, 1.52), (0.0, 1.54)]),
    ]
    parts.append(build_lofted_shell('truck_hood', hood_stations, mats['paint'], bevel_width=0.024, sharp_angle_deg=34.0))

    # Sculpted curved semi-truck front fenders hugging steer tires!
    for sx, side in ((-1.0, 'l'), (1.0, 'r')):
        parts.extend(build_fender_flare(
            f'front_fender_{side}', y_f, sx * 0.76, rw + 0.02, rw + 0.09, rw + 0.24, 0.44, sx,
            mats['paint'], mats['interior'], mats['chrome'], segments=22, start_deg=-5, end_deg=185,
        ))
        # Side cab step box & cylindrical diesel belly tank
        parts.append(build_beveled_box(f'step_box_{side}', (0.42, 0.72, 0.34), (sx * 0.96, 0.74, 0.64),
                                       mats['gunmetal'], bevel_width=0.015))
        parts.append(build_lathe_object(
            f'belly_tank_{side}', [(0.04, -0.58), (0.28, -0.58), (0.30, -0.52), (0.30, 0.52), (0.28, 0.58), (0.04, 0.58)],
            20, mats['armor_rust'], axis='Y', loc=(sx * 0.94, -0.14, 0.60),
        ))
        # Cylindrical air-cleaner canister bolted beside cowl!
        parts.append(build_lathe_object(
            f'air_can_{side}', [(0.02, 0.0), (0.16, 0.0), (0.16, 0.54), (0.02, 0.54)],
            16, mats['armor_dark'], axis='Z', loc=(sx * 0.80, 1.06, 1.24),
        ))

    # --- Tall Armored Day-Cab with Tumblehome & Horizontal Louvered Visor Shutters ---
    cab_stations = [
        (-0.22, [(0.0, 0.76), (0.98, 0.76), (1.06, 1.66), (0.98, 2.48), (0.76, 2.64), (0.0, 2.68)]),
        (0.40,  [(0.0, 0.76), (0.98, 0.76), (1.06, 1.66), (0.98, 2.46), (0.76, 2.62), (0.0, 2.66)]),
        (0.84,  [(0.0, 0.76), (0.96, 0.76), (1.04, 1.66), (0.94, 2.40), (0.72, 2.54), (0.0, 2.58)]),
    ]
    parts.append(build_lofted_shell('truck_cab', cab_stations, mats['paint'], bevel_width=0.022, sharp_angle_deg=34.0))

    # Twin recessed armored split windshields + horizontal louver shutters!
    for sx in (-1.0, 1.0):
        wb_m = bmesh.new()
        wb_m.faces.new([
            wb_m.verts.new((sx * 0.06, 0.87, 1.72)), wb_m.verts.new((sx * 0.80, 0.87, 1.72)),
            wb_m.verts.new((sx * 0.74, 0.84, 2.28)), wb_m.verts.new((sx * 0.06, 0.84, 2.28)),
        ])
        bmesh.ops.solidify(wb_m, geom=list(wb_m.faces), thickness=0.03)
        parts.append(create_mesh_object(f'cab_ws_{sx}', wb_m, mats['glass']))
        # Slatted horizontal armored shutter louvers over windshield!
        parts.append(build_louvers(
            f'cab_louver_{sx}',
            (sx * 0.07, 0.88, 2.26), (sx * 0.75, 0.88, 2.26),
            (sx * 0.07, 0.90, 1.74), (sx * 0.79, 0.90, 1.74),
            count=4, slat_depth=0.09, slat_thick=0.020, mat=mats['gunmetal'], tilt_deg=-26.0,
        ))
        # Side door glass + louvers + wing mirror bracket
        sb_m = bmesh.new()
        sv = [sb_m.verts.new((sx * 1.02, 0.68, 1.70)), sb_m.verts.new((sx * 1.02, -0.02, 1.70)),
              sb_m.verts.new((sx * 0.96, -0.02, 2.26)), sb_m.verts.new((sx * 0.96, 0.66, 2.26))]
        sb_m.faces.new(sv if sx > 0 else list(reversed(sv)))
        bmesh.ops.solidify(sb_m, geom=list(sb_m.faces), thickness=0.025)
        parts.append(create_mesh_object(f'cab_sg_{sx}', sb_m, mats['glass']))
        # Tall vertical side mirrors
        parts.append(build_beveled_box(f'mirror_{sx}', (0.06, 0.14, 0.42), (sx * 1.24, 0.68, 2.02),
                                       mats['chrome'], bevel_width=0.010))
        parts.append(build_tube(f'mir_arm_{sx}', [(sx * 1.02, 0.68, 2.24), (sx * 1.24, 0.68, 2.22),
                                                  (sx * 1.24, 0.68, 1.80), (sx * 1.02, 0.68, 1.78)],
                                0.016, mats['gunmetal'], curve_type='POLY', bevel_res=2))
        # Roof air-horn trumpets
        parts.append(build_lathe_object(f'horn_{sx}', [(0.025, -0.22), (0.032, 0.0), (0.072, 0.24), (0.060, 0.24)],
                                        14, mats['chrome'], axis='Y', loc=(sx * 0.56, 0.56, 2.66)))

    # Tall rectangular chrome slatted semi-truck grille + quad bumper headlamps
    parts.append(build_beveled_box('grille_frame', (0.98, 0.12, 0.72), (0.0, 2.74, 1.16),
                                   mats['chrome'], bevel_width=0.022))
    parts.append(build_beveled_box('grille_recess', (0.86, 0.12, 0.60), (0.0, 2.76, 1.16),
                                   mats['interior'], bevel_width=0.010))
    for gi in range(6):
        parts.append(build_beveled_box(f'gslat_{gi}', (0.84, 0.04, 0.024), (0.0, 2.81, 0.90 + gi * 0.10),
                                       mats['chrome'], bevel_width=0.004))
    parts.append(build_beveled_box('g_center', (0.04, 0.05, 0.58), (0.0, 2.81, 1.16), mats['chrome']))
    for sx in (-1.0, 1.0):
        for off_x in (0.72, 0.92):
            parts.append(build_round_headlight(f'hl_{sx}_{off_x}', (sx * off_x, 2.68, 0.96), 0.074, mats, guard=True))

    # --- Massive V-Split Armored Cowcatcher Wedge Plow (Ribbed Gussets!) ---
    for sx in (-1.0, 1.0):
        parts.append(build_beveled_box(
            f'plow_wing_{sx}', (1.30, 0.14, 0.76), (sx * 0.56, 2.88, 0.52),
            mats['armor_rust'], rot_deg=(24.0, 0.0, -sx * 24.0), bevel_width=0.018,
        ))
        # Structural vertical gusset ribs on plow face
        for gx in (0.28, 0.62, 0.96):
            parts.append(build_beveled_box(
                f'plow_rib_{sx}_{gx}', (0.055, 0.24, 0.68), (sx * gx, 2.98 - gx * 0.34, 0.50),
                mats['gunmetal'], rot_deg=(24.0, 0.0, -sx * 24.0), bevel_width=0.008,
            ))
    # Upper tubular push-bar cage framing radiator
    parts.append(build_tube('plow_guard',
                            [(-1.12, 2.74, 0.90), (-1.06, 2.94, 1.16), (0.0, 3.04, 1.16),
                             (1.06, 2.94, 1.16), (1.12, 2.74, 0.90)],
                            0.036, mats['armor_rust'], curve_type='POLY', bevel_res=4))

    # --- Twin Towering Heat-Shielded Vertical Diesel Smokestacks ---
    for sx, side in ((-1.0, 'l'), (1.0, 'r')):
        parts.append(build_exhaust_stack(f'stack_{side}', (sx * 1.10, -0.02, 0.88), 1.98, 0.072, sx, mats))

    # --- Huge Horizontal Pressurized Rear Fuel Tanker + Steel Catwalk + Rear Ladder ---
    tank_r, tank_len = 0.82, 2.86
    tank_prof = [
        (0.06, -tank_len * 0.5 - 0.22),
        (tank_r * 0.62, -tank_len * 0.5 - 0.14),
        (tank_r * 0.94, -tank_len * 0.5 - 0.02),
        (tank_r, -tank_len * 0.42),
        (tank_r, tank_len * 0.42),
        (tank_r * 0.94, tank_len * 0.5 + 0.02),
        (tank_r * 0.62, tank_len * 0.5 + 0.14),
        (0.06, tank_len * 0.5 + 0.22),
    ]
    parts.append(build_lathe_object('fuel_tanker', tank_prof, 28, mats['paint'], axis='Y',
                                    loc=(0.0, -1.62, 1.68), sharp_angle_deg=44.0))
    # Rolled structural hoops/ribs + top catwalk hatches + safety rail
    for hy in (-2.72, -2.02, -1.24, -0.56):
        hoop = [(tank_r + 0.005, hy - 0.045), (tank_r + 0.055, hy - 0.035),
                (tank_r + 0.055, hy + 0.035), (tank_r + 0.005, hy + 0.045)]
        parts.append(build_lathe_object(f'hoop_{hy:.1f}', hoop, 28, mats['armor_rust'], axis='Y', loc=(0.0, 0.0, 1.68)))
    for sx in (-1.0, 1.0):
        # Side manifold transfer pipe
        parts.append(build_tube(f'manifold_{sx}', [(sx * 0.88, -0.58, 1.18), (sx * 0.88, -2.76, 1.18)],
                                0.052, mats['gunmetal'], curve_type='POLY', bevel_res=3))
        # Catwalk top safety rails
        parts.append(build_tube(f'cat_rail_{sx}', [(sx * 0.42, -0.36, 2.58), (sx * 0.42, -2.86, 2.58)],
                                0.020, mats['gunmetal'], curve_type='POLY'))
        # Tandem rear mudguard arched over both rear axles
        parts.append(build_beveled_box(f'rear_guard_{sx}', (0.48, 2.58, 0.08), (sx * 1.00, -1.81, 1.12),
                                       mats['armor_dark'], bevel_width=0.015))
        # Taillights + beacon
        parts.append(build_round_headlight(f'tl_{sx}', (sx * 0.72, -3.02, 0.82), 0.082, mats,
                                           mat_lens=mats['taillight'], guard=False, rot_deg=(0.0, 0.0, 180.0)))
    # Top tanker hatches
    for hy in (-2.28, -1.56, -0.84):
        parts.append(build_lathe_object(f'hatch_{hy}', [(0.02, 0.0), (0.24, 0.0), (0.24, 0.09), (0.02, 0.09)],
                                        14, mats['gunmetal'], axis='Z', loc=(0.0, hy, 2.48)))
    # Heavy rear bumper + twin exhaust nozzles
    parts.append(build_beveled_box('rear_bumper', (2.36, 0.24, 0.28), (0.0, -3.00, 0.72), mats['gunmetal'], bevel_width=0.02))
    for sx in (-0.54, 0.54):
        parts.append(build_lathe_object(f'rnoz_{sx}', [(0.05, -0.08), (0.09, 0.16), (0.075, 0.16)],
                                        14, mats['chrome'], axis='Y', loc=(sx, -3.04, 0.56)))

    join_objects(parts, 'body_main')

    # 6x4 Heavy Truck Wheels!
    for wn, bn, hloc, ss in [
        ('wheel_fl', 'brake_fl', (-half_tw, y_f, rw), -1.0),
        ('wheel_fr', 'brake_fr', (half_tw, y_f, rw), 1.0),
        ('wheel_rl', 'brake_rl', (-half_tw, y_r1, rw), -1.0),
        ('wheel_rr', 'brake_rr', (half_tw, y_r1, rw), 1.0),
        ('wheel_rl2', 'brake_rl2', (-half_tw, y_r2, rw), -1.0),
        ('wheel_rr2', 'brake_rr2', (half_tw, y_r2, rw), 1.0),
    ]:
        build_wheel_assembly(wn, bn, hloc, rw, ww, ss, mats, style='truck', rim_ratio=0.52, spoke_count=6, hub_spike=False)

    add_empty('flag_anchor', (-1.16, -0.14, 2.86))
    add_empty('nitro_l', (-0.54, -3.14, 0.56))
    add_empty('nitro_r', (0.54, -3.14, 0.56))
    return {'id': 'war_hauler', 'dims': (L, W, H)}


# ---------------------------------------------------------------------------
# 6. AUTOBAHN INTERCEPTOR (4.76 x 2.02 x 1.28 | WB 2.78 | TW 1.68 | R 0.35)
# ---------------------------------------------------------------------------

def build_autobahn_interceptor() -> Dict[str, object]:
    mats = create_materials(
        paint_color=(0.24, 0.27, 0.31),     # Cold Ruhr metallic gunmetal-slate
        secondary_color=(0.86, 0.32, 0.05), # Autobahn hyper-orange center stripe
    )
    L, W, H = 4.76, 2.02, 1.28
    wb, tw, rw, ww = 2.78, 1.68, 0.35, 0.30
    half_wb, half_tw = wb * 0.5, tw * 0.5

    # Razor-low sculpted Italian-German wedge GT supercar body!
    stations = [
        # Rear aggressive diffuser fascia
        (-2.34, [(0.0, 0.26), (0.78, 0.26), (0.94, 0.42), (0.96, 0.72), (0.86, 0.84), (0.54, 0.85), (0.0, 0.86)]),
        (-1.82, [(0.0, 0.22), (0.86, 0.22), (1.00, 0.44), (1.01, 0.78), (0.88, 0.90), (0.58, 0.96), (0.0, 0.98)]),
        # Wide sculpted rear mid-engine haunches!
        (-1.34, [(0.0, 0.20), (0.86, 0.20), (1.01, 0.45), (1.01, 0.80), (0.88, 0.94), (0.56, 1.08), (0.0, 1.11)]),
        (-0.56, [(0.0, 0.19), (0.84, 0.19), (0.98, 0.42), (0.98, 0.76), (0.84, 0.92), (0.54, 1.22), (0.0, 1.26)]),
        # Canopy apex — razor-low 1.28 m teardrop bubble!
        (0.08,  [(0.0, 0.19), (0.82, 0.19), (0.95, 0.40), (0.95, 0.74), (0.82, 0.90), (0.54, 1.24), (0.0, 1.28)]),
        # Base of super-raked windshield
        (0.98,  [(0.0, 0.19), (0.80, 0.19), (0.93, 0.39), (0.94, 0.68), (0.84, 0.80), (0.52, 0.84), (0.0, 0.86)]),
        # Front wheel arch crown
        (1.42,  [(0.0, 0.20), (0.80, 0.20), (0.94, 0.38), (0.94, 0.64), (0.82, 0.74), (0.48, 0.76), (0.0, 0.78)]),
        # Low sloped wedge nose
        (2.04,  [(0.0, 0.20), (0.72, 0.20), (0.84, 0.34), (0.84, 0.50), (0.72, 0.56), (0.44, 0.58), (0.0, 0.60)]),
        # Sharp aerodynamic front splitter nose tip
        (2.38,  [(0.0, 0.22), (0.58, 0.22), (0.70, 0.30), (0.72, 0.40), (0.60, 0.44), (0.36, 0.46), (0.0, 0.47)]),
    ]
    body = build_lofted_shell('gt_body', stations, mats['paint'], bevel_width=0.014, sharp_angle_deg=32.0)
    for sx in (-1.0, 1.0):
        carve_wheel_arch(body, half_wb, sx * 0.94, rw + 0.01, rw + 0.056, cut_depth=0.45)
        carve_wheel_arch(body, -half_wb, sx * 1.00, rw + 0.01, rw + 0.062, cut_depth=0.48)

    parts: List[bpy.types.Object] = [
        body,
        build_beveled_box('undertray', (1.68, 4.42, 0.08), (0.0, 0.02, 0.19), mats['gunmetal']),
        # Center burnt-orange GT racing stripe sweeping nose -> roof -> tail
        build_beveled_box('stripe_nose', (0.28, 1.48, 0.025), (0.0, 1.62, 0.71),
                          mats['paint_secondary'], rot_deg=(12.5, 0.0, 0.0), bevel_width=0.006),
        build_beveled_box('stripe_roof', (0.26, 0.92, 0.025), (0.0, -0.18, 1.26),
                          mats['paint_secondary'], rot_deg=(-4.0, 0.0, 0.0), bevel_width=0.006),
    ]
    # Bolted widebody flares + aggressive angular side skirts & air-intake scoops!
    for sx, side in ((-1.0, 'l'), (1.0, 'r')):
        parts.extend(build_fender_flare(f'ff_{side}', half_wb, sx * 0.88, rw + 0.01, rw + 0.054, rw + 0.128, 0.092, sx,
                                        mats['armor_dark'], mats['interior'], mats['chrome']))
        parts.extend(build_fender_flare(f'fr_{side}', -half_wb, sx * 0.94, rw + 0.01, rw + 0.060, rw + 0.140, 0.108, sx,
                                        mats['armor_dark'], mats['interior'], mats['chrome']))
        parts.append(build_beveled_box(f'skirt_{side}', (0.14, 1.72, 0.065), (sx * 0.94, 0.02, 0.21),
                                       mats['armor_dark'], bevel_width=0.010))
        # Angular side mid-engine air-intake scoop recess
        parts.append(build_beveled_box(f'intake_{side}', (0.14, 0.62, 0.34), (sx * 0.94, -0.66, 0.62),
                                       mats['interior'], rot_deg=(0.0, 0.0, -sx * 8.0), bevel_width=0.012))
        # Sharp slit LED headlights
        parts.append(build_beveled_box(f'hl_{side}', (0.28, 0.18, 0.052), (sx * 0.56, 2.12, 0.54),
                                       mats['headlight'], rot_deg=(12.0, -sx * 10.0, sx * 22.0), bevel_width=0.008))
        # Rear LED blade taillight
        parts.append(build_beveled_box(f'tl_{side}', (0.48, 0.05, 0.048), (sx * 0.58, -2.35, 0.72),
                                       mats['taillight'], bevel_width=0.006))

    # Front aggressive angular splitter lip + Y-shaped air-dam blades
    parts.append(build_beveled_box('front_splitter', (1.84, 0.36, 0.036), (0.0, 2.28, 0.21),
                                   mats['armor_dark'], bevel_width=0.008))
    parts.append(build_beveled_box('air_dam', (1.42, 0.18, 0.18), (0.0, 2.28, 0.31),
                                   mats['interior'], bevel_width=0.010))

    # Super-raked armored windshield + slatted louvers on side windows & engine deck!
    ws_bm = bmesh.new()
    ws_bm.faces.new([ws_bm.verts.new((-0.62, 0.96, 0.84)), ws_bm.verts.new((0.62, 0.96, 0.84)),
                     ws_bm.verts.new((0.52, 0.14, 1.24)), ws_bm.verts.new((-0.52, 0.14, 1.24))])
    bmesh.ops.solidify(ws_bm, geom=list(ws_bm.faces), thickness=0.022)
    parts.append(create_mesh_object('ws_glass', ws_bm, mats['glass']))
    parts.append(build_louvers('ws_louvers', (-0.52, 0.22, 1.22), (0.52, 0.22, 1.22),
                               (-0.62, 0.90, 0.87), (0.62, 0.90, 0.87), 5, 0.08, 0.013, mats['gunmetal'], tilt_deg=-18.0))
    # Rear louvered mid-engine deck cover
    parts.append(build_louvers('deck_louvers', (-0.48, -0.46, 1.22), (0.48, -0.46, 1.22),
                               (-0.56, -1.68, 0.94), (0.56, -1.68, 0.94), 6, 0.14, 0.016, mats['armor_dark'], tilt_deg=-14.0))
    # Side window dark glass + horizontal louver bars
    for sx in (-1.0, 1.0):
        sb = bmesh.new()
        vs = [sb.verts.new((sx * 0.78, 0.82, 0.83)), sb.verts.new((sx * 0.80, -0.58, 0.88)),
              sb.verts.new((sx * 0.56, -0.52, 1.20)), sb.verts.new((sx * 0.54, 0.14, 1.22))]
        sb.faces.new(vs if sx > 0 else list(reversed(vs)))
        bmesh.ops.solidify(sb, geom=list(sb.faces), thickness=0.018)
        parts.append(create_mesh_object(f'sg_{sx}', sb, mats['glass']))

    # Swan-neck high-downforce GT Rear Wing + sculpted rear diffuser strakes!
    parts.append(build_beveled_box('gt_wing', (1.92, 0.34, 0.038), (0.0, -2.22, 1.26),
                                   mats['armor_dark'], rot_deg=(-12.0, 0.0, 0.0), bevel_width=0.010))
    for sx in (-0.54, 0.54):
        parts.append(build_extruded_plate(f'wing_pylon_{sx}',
                                          [(-1.98, 0.86), (-2.18, 1.28), (-2.30, 1.28), (-2.10, 0.86)],
                                          0.034, mats['gunmetal'], axis='X', offset=sx, bevel_width=0.005))
    for sx in (-0.95, 0.95):
        parts.append(build_extruded_plate(f'wing_end_{sx}',
                                          [(-2.00, 1.12), (-2.42, 1.34), (-2.42, 1.14), (-2.04, 1.08)],
                                          0.026, mats['paint_secondary'], axis='X', offset=sx, bevel_width=0.004))
    # Rear aggressive 5-fin diffuser + quad center-exit titanium exhausts
    for fx in (-0.64, -0.32, 0.0, 0.32, 0.64):
        parts.append(build_beveled_box(f'diff_fin_{fx}', (0.032, 0.30, 0.24), (fx, -2.26, 0.30),
                                       mats['armor_dark'], bevel_width=0.005))
    for sx in (-0.36, -0.14, 0.14, 0.36):
        parts.append(build_lathe_object(f'ex_{sx}', [(0.038, -0.08), (0.062, 0.14), (0.052, 0.14)],
                                        16, mats['chrome'], axis='Y', loc=(sx, -2.32, 0.44)))
    parts.append(build_tube('whip', [(-0.74, -1.62, 0.92), (-0.76, -1.78, 1.68)], 0.009, mats['gunmetal']))

    join_objects(parts, 'body_main')

    # Directional Aero Turbine Wheels!
    for wn, bn, hloc, ss, is_rear in [
        ('wheel_fl', 'brake_fl', (-half_tw, half_wb, rw), -1.0, False),
        ('wheel_fr', 'brake_fr', (half_tw, half_wb, rw), 1.0, False),
        ('wheel_rl', 'brake_rl', (-half_tw, -half_wb, rw), -1.0, True),
        ('wheel_rr', 'brake_rr', (half_tw, -half_wb, rw), 1.0, True),
    ]:
        build_wheel_assembly(wn, bn, hloc, rw, ww * (1.14 if is_rear else 0.96), ss, mats,
                             style='turbine', rim_ratio=0.68, spoke_count=10, hub_spike=False)

    add_empty('flag_anchor', (-0.76, -1.78, 1.66))
    add_empty('nitro_l', (-0.25, -2.42, 0.44))
    add_empty('nitro_r', (0.25, -2.42, 0.44))
    return {'id': 'autobahn_interceptor', 'dims': (L, W, H)}


# ---------------------------------------------------------------------------
# 7. KALA-BHAIRAV MONSOON BEAST (4.88 x 2.14 x 1.62 | WB 2.84 | TW 1.76 | R 0.41)
#    Iconic curved crimson & gunmetal 4-door armored off-road pickup w/ BRASS BULL HORNS!
# ---------------------------------------------------------------------------

def build_kala_bhairav() -> Dict[str, object]:
    mats = create_materials(
        paint_color=(0.56, 0.11, 0.075),    # Deep monsoon vermilion-crimson
        secondary_color=(0.15, 0.15, 0.16), # Armored gunmetal door slabs
    )
    L, W, H = 4.88, 2.14, 1.62
    wb, tw, rw, ww = 2.84, 1.76, 0.41, 0.34
    half_wb, half_tw = wb * 0.5, tw * 0.5

    # --- Sculpted Muscular 4-Door Crew-Cab Off-Road Pickup Body (NOT a wedge box!) ---
    stations = [
        # Rear tailgate fascia
        (-2.38, [(0.0, 0.56), (0.82, 0.56), (0.98, 0.72), (1.00, 1.18), (0.94, 1.24), (0.0, 1.24)]),
        # Rear bed over axle
        (-1.42, [(0.0, 0.52), (0.86, 0.52), (1.02, 0.74), (1.03, 1.22), (0.94, 1.26), (0.0, 1.26)]),
        # Rear cab backwall transition (step UP to full crew cab!)
        (-0.84, [(0.0, 0.50), (0.86, 0.50), (1.00, 0.72), (1.01, 1.22), (0.84, 1.60), (0.0, 1.62)]),
        # Mid crew cab roof
        (0.02,  [(0.0, 0.48), (0.86, 0.48), (1.00, 0.70), (1.01, 1.20), (0.84, 1.60), (0.0, 1.62)]),
        # Top windshield header
        (0.56,  [(0.0, 0.48), (0.86, 0.48), (1.00, 0.70), (1.00, 1.18), (0.82, 1.56), (0.0, 1.58)]),
        # Cowl / hood drop (distinct truck silhouette!)
        (0.96,  [(0.0, 0.48), (0.86, 0.48), (1.00, 0.72), (1.00, 1.18), (0.86, 1.26), (0.0, 1.28)]),
        # Front wheel arch crown
        (1.48,  [(0.0, 0.50), (0.86, 0.50), (1.00, 0.74), (1.00, 1.18), (0.86, 1.24), (0.0, 1.26)]),
        # Upright sculpted SUV/truck nose
        (2.14,  [(0.0, 0.54), (0.82, 0.54), (0.94, 0.74), (0.94, 1.14), (0.82, 1.20), (0.0, 1.22)]),
        (2.28,  [(0.0, 0.58), (0.76, 0.58), (0.88, 0.76), (0.88, 1.08), (0.76, 1.14), (0.0, 1.16)]),
    ]
    body = build_lofted_shell('kala_body', stations, mats['paint'], bevel_width=0.022, sharp_angle_deg=34.0)
    for sx in (-1.0, 1.0):
        carve_wheel_arch(body, half_wb, sx * 1.00, rw + 0.04, rw + 0.11, cut_depth=0.48)
        carve_wheel_arch(body, -half_wb, sx * 1.02, rw + 0.04, rw + 0.11, cut_depth=0.50)

    parts: List[bpy.types.Object] = [
        body,
        build_beveled_box('ladder_frame', (1.40, 4.30, 0.16), (0.0, -0.04, 0.44), mats['gunmetal'], bevel_width=0.015),
        # Recessed dark truck bed floor cavity
        build_beveled_box('bed_liner', (1.72, 1.46, 0.10), (0.0, -1.62, 1.22), mats['interior'], bevel_width=0.012),
    ]
    # Heavy bolted gunmetal wide Fender Flares + Side Armor Door Panels + Gold Filigree Trim!
    for sx, side in ((-1.0, 'l'), (1.0, 'r')):
        parts.extend(build_fender_flare(f'kf_{side}', half_wb, sx * 0.94, rw + 0.04, rw + 0.106, rw + 0.215, 0.125, sx,
                                        mats['armor_dark'], mats['interior'], mats['trim_gold']))
        parts.extend(build_fender_flare(f'kr_{side}', -half_wb, sx * 0.96, rw + 0.04, rw + 0.106, rw + 0.215, 0.125, sx,
                                        mats['armor_dark'], mats['interior'], mats['trim_gold']))
        # Gunmetal armored door slabs + brass decorative side molding strip
        parts.append(build_beveled_box(f'door_slab_{side}', (0.045, 1.56, 0.56), (sx * 1.00, 0.06, 0.90),
                                       mats['paint_secondary'], bevel_width=0.010))
        parts.append(build_beveled_box(f'brass_trim_{side}', (0.026, 3.82, 0.048), (sx * 1.02, -0.06, 1.18),
                                       mats['trim_gold'], bevel_width=0.006))
        parts.append(build_beveled_box(f'rock_rail_{side}', (0.16, 1.72, 0.08), (sx * 1.00, 0.04, 0.44),
                                       mats['gunmetal'], bevel_width=0.014))
        # Tall heat-shielded vertical exhaust stacks right behind cab doors!
        parts.append(build_exhaust_stack(f'kstack_{side}', (sx * 1.02, -0.94, 0.80), 1.48, 0.056, sx, mats))
        # Side mirrors
        parts.append(build_beveled_box(f'mirror_{side}', (0.14, 0.12, 0.24), (sx * 1.12, 0.68, 1.32),
                                       mats['armor_dark'], bevel_width=0.014))

    # --- Recessed Armored Mesh-Cage Windshield + Louvered Rear Side Windows ---
    ws_bm = bmesh.new()
    ws_bm.faces.new([ws_bm.verts.new((-0.78, 0.94, 1.24)), ws_bm.verts.new((0.78, 0.94, 1.24)),
                     ws_bm.verts.new((0.74, 0.58, 1.56)), ws_bm.verts.new((-0.74, 0.58, 1.56))])
    bmesh.ops.solidify(ws_bm, geom=list(ws_bm.faces), thickness=0.026)
    parts.append(create_mesh_object('ws_glass', ws_bm, mats['glass']))
    # Protective welded mesh grid across windshield (matches concept sheet!)
    for gx in (-0.52, -0.26, 0.0, 0.26, 0.52):
        parts.append(build_tube(f'wsg_{gx}', [(gx, 0.96, 1.25), (gx * 0.94, 0.60, 1.57)],
                                0.010, mats['gunmetal'], curve_type='POLY', bevel_res=2))
    for gz in (0.28, 0.56, 0.80):
        z_v = 1.25 + (1.57 - 1.25) * gz
        y_v = 0.96 + (0.60 - 0.96) * gz
        parts.append(build_tube(f'wsh_{gz}', [(-0.76, y_v, z_v), (0.76, y_v, z_v)],
                                0.008, mats['gunmetal'], curve_type='POLY', bevel_res=2))
    for sx in (-1.0, 1.0):
        parts.append(build_louvers(
            f'side_louver_{sx}',
            (sx * 0.94, -0.02, 1.52), (sx * 0.94, -0.76, 1.52),
            (sx * 0.98, -0.02, 1.22), (sx * 0.98, -0.76, 1.22),
            count=4, slat_depth=0.07, slat_thick=0.016, mat=mats['gunmetal'], tilt_deg=-18.0,
        ))
        sb = bmesh.new()
        vs = [sb.verts.new((sx * 0.96, 0.72, 1.22)), sb.verts.new((sx * 0.96, 0.02, 1.22)),
              sb.verts.new((sx * 0.86, 0.02, 1.54)), sb.verts.new((sx * 0.86, 0.58, 1.54))]
        sb.faces.new(vs if sx > 0 else list(reversed(vs)))
        bmesh.ops.solidify(sb, geom=list(sb.faces), thickness=0.02)
        parts.append(create_mesh_object(f'front_sg_{sx}', sb, mats['glass']))

    # --- Sculpted Hood Scoop + Ornate Stepped Grille + Quad Headlights ---
    parts.append(build_beveled_box('hood_scoop', (0.68, 0.74, 0.11), (0.0, 1.52, 1.27),
                                   mats['armor_dark'], bevel_width=0.022))
    parts.append(build_beveled_box('grille_frame', (1.16, 0.14, 0.34), (0.0, 2.26, 0.94),
                                   mats['armor_dark'], bevel_width=0.018))
    for gi in range(3):
        parts.append(build_beveled_box(f'gslat_{gi}', (1.06, 0.05, 0.028), (0.0, 2.32, 0.85 + gi * 0.095),
                                       mats['trim_gold'], bevel_width=0.005))
    # Brass central Kala emblem shield
    parts.append(build_beveled_box('brass_emblem', (0.14, 0.06, 0.18), (0.0, 2.34, 0.94),
                                   mats['trim_gold'], bevel_width=0.012))
    for sx in (-1.0, 1.0):
        parts.append(build_beveled_box(f'hl_pod_{sx}', (0.28, 0.12, 0.22), (sx * 0.72, 2.26, 0.94),
                                       mats['armor_dark'], bevel_width=0.016))
        parts.append(build_round_headlight(f'hl_{sx}', (sx * 0.72, 2.30, 0.94), 0.072, mats, guard=True))
        parts.append(build_round_headlight(f'tl_{sx}', (sx * 0.84, -2.40, 0.92), 0.074, mats,
                                           mat_lens=mats['taillight'], guard=True, rot_deg=(0.0, 0.0, 180.0)))

    # --- Signature Giant Curved BRASS BULL-HORN TUSKS + Winch Steel Bumper! ---
    # Heavy angled winch bumper + D-rings
    parts.append(build_beveled_box('winch_bumper', (2.02, 0.30, 0.28), (0.0, 2.36, 0.58),
                                   mats['armor_dark'], bevel_width=0.022))
    parts.append(build_lathe_object('winch_drum', [(0.04, -0.16), (0.09, -0.16), (0.09, 0.16), (0.04, 0.16)],
                                    14, mats['chrome'], axis='X', loc=(0.0, 2.48, 0.62)))
    for sx in (-1.0, 1.0):
        parts.append(build_lathe_object(f'd_ring_{sx}', [(0.042, -0.012), (0.062, -0.012), (0.062, 0.012), (0.042, 0.012)],
                                        14, mats['chrome'], axis='X', loc=(sx * 0.52, 2.52, 0.54)))
    # Horizontal hammered-brass tusk crossbar!
    parts.append(build_lathe_object('tusk_bar', [(0.055, -0.78), (0.082, -0.72), (0.078, 0.72), (0.055, 0.78)],
                                    18, mats['trim_gold'], axis='X', loc=(0.0, 2.48, 0.78)))
    # Ornate ring collars along tusk crossbar
    for rx in (-0.64, -0.32, 0.0, 0.32, 0.64):
        parts.append(build_lathe_object(f'tcollar_{rx}', [(0.080, rx - 0.025), (0.105, rx - 0.02),
                                                          (0.105, rx + 0.02), (0.080, rx + 0.025)],
                                        16, mats['armor_rust'], axis='X', loc=(0.0, 2.48, 0.78)))
    # Sweeping TAPERED curved bull-horn tusks (revolved along curved path via lofted circles!)
    for sx in (-1.0, 1.0):
        horn_bm = bmesh.new()
        n_steps = 18
        n_seg = 14
        prev_ring = None
        for st in range(n_steps + 1):
            t = st / n_steps
            # Dramatic sweeping outward, forward & UP curve!
            hx = sx * (0.72 + 0.36 * math.sin(t * math.pi * 0.65))
            hy = 2.48 + 0.42 * math.sin(t * math.pi * 0.58)
            hz = 0.78 + 0.56 * (t ** 1.65)
            rad = 0.084 * ((1.0 - t) ** 0.72) + 0.010
            # Approximate tangent frame
            t2 = min(1.0, t + 0.02)
            nx = sx * (0.72 + 0.36 * math.sin(t2 * math.pi * 0.65))
            ny = 2.48 + 0.42 * math.sin(t2 * math.pi * 0.58)
            nz = 0.78 + 0.56 * (t2 ** 1.65)
            tang = Vector((nx - hx, ny - hy, nz - hz)).normalized() if t < 1.0 else Vector((0.0, 0.2, 1.0)).normalized()
            ref = Vector((0.0, 1.0, 0.0)) if abs(tang.y) < 0.85 else Vector((1.0, 0.0, 0.0))
            u = tang.cross(ref).normalized()
            v = tang.cross(u).normalized()
            ring = []
            for k in range(n_seg):
                ang = (2.0 * math.pi * k) / n_seg
                pt = Vector((hx, hy, hz)) + u * (math.cos(ang) * rad) + v * (math.sin(ang) * rad)
                ring.append(horn_bm.verts.new(pt))
            if prev_ring is not None:
                for k in range(n_seg):
                    kn = (k + 1) % n_seg
                    horn_bm.faces.new((prev_ring[k], prev_ring[kn], ring[kn], ring[k]))
            prev_ring = ring
        horn_bm.faces.new(prev_ring)
        horn_obj = create_mesh_object(f'brass_horn_{sx}', horn_bm, mats['trim_gold'])
        finalize_smooth_normals(horn_obj, 48.0)
        parts.append(horn_obj)

    # --- Heavy Tubular Roof Rack + Fuel Drum + Tarped Crate + Amber Strobe Lightbar! ---
    parts.append(build_tube('roof_rack',
                            [(-0.76, 0.44, 1.69), (0.76, 0.44, 1.69), (0.76, -0.78, 1.69), (-0.76, -0.78, 1.69)],
                            0.024, mats['gunmetal'], curve_type='POLY', closed=True))
    for rx in (-0.76, 0.76):
        for ry in (0.42, -0.76):
            parts.append(build_tube(f'rack_leg_{rx}_{ry}', [(rx, ry, 1.56), (rx, ry, 1.69)], 0.020, mats['gunmetal'], curve_type='POLY'))
    parts.append(build_fuel_drum('roof_drum', (0.0, -0.46, 1.92), (0.0, 90.0, 0.0), 0.23, 0.68, mats,
                                 mat_body=mats['armor_dark'], strapped=True))
    parts.append(build_beveled_box('roof_crate', (0.86, 0.46, 0.28), (0.0, 0.12, 1.82),
                                   mats['armor_rust'], bevel_width=0.045))
    # Amber LED strobe roof bar (reined-in emissive size so bloom sparkles, never blows out!)
    parts.append(build_beveled_box('strobe_housing', (1.28, 0.11, 0.075), (0.0, 0.56, 1.68),
                                   mats['gunmetal'], bevel_width=0.012))
    for lx in (-0.48, -0.24, 0.24, 0.48):
        parts.append(build_beveled_box(f'strobe_{lx}', (0.16, 0.06, 0.048), (lx, 0.61, 1.68),
                                       mats['beacon'], bevel_width=0.008))

    # --- Bed Roll-Cage Bars + Full-Size Tailgate-Mounted Spare Tire! ---
    for sx in (-1.0, 1.0):
        parts.append(build_tube(f'bed_bar_{sx}', [(sx * 0.86, -0.92, 1.58), (sx * 0.86, -1.56, 1.58),
                                                  (sx * 0.90, -2.18, 1.24)],
                                0.032, mats['gunmetal'], curve_type='POLY', bevel_res=3))
    parts.append(build_tube('bed_hoop', [(-0.86, -0.92, 1.24), (-0.86, -0.92, 1.58), (0.86, -0.92, 1.58),
                                         (0.86, -0.92, 1.24)],
                            0.032, mats['gunmetal'], curve_type='POLY', bevel_res=3))
    # Tailgate-mounted knobby spare tire!
    parts.append(build_lathe_object('tail_spare', [(0.22, -0.15), (0.40, -0.16), (0.42, 0.0), (0.40, 0.16), (0.22, 0.15)],
                                    24, mats['rubber'], axis='Y', loc=(0.0, -2.54, 1.00)))
    parts.append(build_lathe_object('tail_spare_rim', [(0.05, -0.10), (0.24, -0.10), (0.24, 0.10), (0.05, 0.10)],
                                    16, mats['trim_gold'], axis='Y', loc=(0.0, -2.54, 1.00)))
    # Rear heavy bumper + twin exhaust nozzles
    parts.append(build_beveled_box('rear_bumper', (2.10, 0.24, 0.22), (0.0, -2.42, 0.56), mats['armor_dark'], bevel_width=0.02))
    for sx in (-0.58, 0.58):
        parts.append(build_lathe_object(f'rnoz_{sx}', [(0.045, -0.08), (0.075, 0.14), (0.062, 0.14)],
                                        14, mats['chrome'], axis='Y', loc=(sx, -2.46, 0.44)))

    join_objects(parts, 'body_main')

    # Spiked brass/dark-steel off-road wheels!
    for wn, bn, hloc, ss in [
        ('wheel_fl', 'brake_fl', (-half_tw, half_wb, rw), -1.0),
        ('wheel_fr', 'brake_fr', (half_tw, half_wb, rw), 1.0),
        ('wheel_rl', 'brake_rl', (-half_tw, -half_wb, rw), -1.0),
        ('wheel_rr', 'brake_rr', (half_tw, -half_wb, rw), 1.0),
    ]:
        build_wheel_assembly(wn, bn, hloc, rw, ww, ss, mats, style='truck', rim_ratio=0.54, spoke_count=6, hub_spike=True)

    add_empty('flag_anchor', (-1.08, -1.04, 2.28))
    add_empty('nitro_l', (-0.58, -2.56, 0.44))
    add_empty('nitro_r', (0.58, -2.56, 0.44))
    return {'id': 'kala_bhairav', 'dims': (L, W, H)}


# ---------------------------------------------------------------------------
# 8. WASTELAND BEHEMOTH RIG (6x6 | 6.85 x 2.66 x 3.05 | WB 4.10 | TW 2.22 | R 0.56)
#    Colossal Warlord Fortress Rig w/ Bulldozer Blade, Furnace Grille, Braziers & Twin Turbines!
# ---------------------------------------------------------------------------

def build_wasteland_behemoth() -> Dict[str, object]:
    mats = create_materials(
        paint_color=(0.14, 0.135, 0.13),    # Heavy dark gunmetal-soot warplate
        secondary_color=(0.38, 0.15, 0.06), # Scorched iron rust ribs
    )
    L, W, H = 6.85, 2.66, 3.05
    wb, tw, rw, ww = 4.10, 2.22, 0.56, 0.40
    half_tw = tw * 0.5
    y_f = 2.08
    y_r1 = -1.32
    y_r2 = -2.58

    parts: List[bpy.types.Object] = []

    # Heavy frame rails
    for sx in (-0.64, 0.64):
        parts.append(build_beveled_box(f'rail_{sx}', (0.18, 6.10, 0.28), (sx, -0.10, 0.66),
                                       mats['gunmetal'], bevel_width=0.018))

    # --- Long Menacing Armored Engine Nose w/ Spine Spikes & Furnace Grille! ---
    nose_stations = [
        (0.86, [(0.0, 0.90), (0.84, 0.90), (0.88, 1.68), (0.80, 1.88), (0.48, 1.94), (0.0, 1.96)]),
        (1.88, [(0.0, 0.90), (0.80, 0.90), (0.84, 1.62), (0.76, 1.80), (0.44, 1.86), (0.0, 1.88)]),
        (2.86, [(0.0, 0.92), (0.74, 0.92), (0.78, 1.56), (0.70, 1.72), (0.40, 1.76), (0.0, 1.78)]),
    ]
    parts.append(build_lofted_shell('beh_hood', nose_stations, mats['paint'], bevel_width=0.024, sharp_angle_deg=34.0))

    # Menacing glowing furnace vertical-bar grille!
    parts.append(build_beveled_box('furnace_glow', (0.98, 0.14, 0.68), (0.0, 2.86, 1.32),
                                   mats['exhaust_glow'], bevel_width=0.012))
    parts.append(build_beveled_box('furnace_surround', (1.16, 0.16, 0.80), (0.0, 2.84, 1.32),
                                   mats['armor_dark'], bevel_width=0.02))
    for gx in (-0.42, -0.28, -0.14, 0.0, 0.14, 0.28, 0.42):
        parts.append(build_beveled_box(f'fbar_{gx}', (0.042, 0.12, 0.72), (gx, 2.94, 1.32),
                                       mats['gunmetal'], bevel_width=0.006))

    # Row of menacing forged hood spine spikes
    sp_bm = bmesh.new()
    for sy in (1.28, 1.62, 1.96, 2.30, 2.62):
        for sx in (-0.46, 0.0, 0.46):
            m = Matrix.Translation((sx, sy, 1.92 - (sy - 1.28) * 0.10)) @ Matrix.Rotation(math.radians(-16.0), 4, 'X')
            bmesh.ops.create_cone(sp_bm, cap_ends=True, cap_tris=False, segments=4,
                                  radius1=0.048, radius2=0.006, depth=0.22, matrix=m)
    parts.append(create_mesh_object('hood_spikes', sp_bm, mats['chrome']))

    # --- Colossal Double-Deck Armored Warlord Sleeper Cab! ---
    cab_stations = [
        (-0.88, [(0.0, 0.86), (1.06, 0.86), (1.16, 1.72), (1.08, 2.62), (0.86, 2.96), (0.0, 3.00)]),
        (0.18,  [(0.0, 0.86), (1.06, 0.86), (1.16, 1.72), (1.08, 2.62), (0.86, 2.98), (0.0, 3.02)]),
        (0.92,  [(0.0, 0.86), (1.04, 0.86), (1.12, 1.72), (1.02, 2.48), (0.80, 2.74), (0.0, 2.78)]),
    ]
    parts.append(build_lofted_shell('beh_cab', cab_stations, mats['paint'], bevel_width=0.024, sharp_angle_deg=32.0))
    # Twin deck armored slit windows
    for sx in (-1.0, 1.0):
        parts.append(build_beveled_box(f'ws_low_{sx}', (0.78, 0.08, 0.28), (sx * 0.44, 1.06, 2.18),
                                       mats['glass'], rot_deg=(-12.0, 0.0, sx * 8.0), bevel_width=0.010))
        parts.append(build_beveled_box(f'ws_high_{sx}', (0.58, 0.08, 0.20), (sx * 0.36, 0.96, 2.66),
                                       mats['glass'], rot_deg=(-16.0, 0.0, 0.0), bevel_width=0.008))
        # Twin roof turret twin-barrel guns!
        parts.append(build_beveled_box(f'tur_base_{sx}', (0.30, 0.36, 0.16), (sx * 0.56, 0.38, 2.98), mats['gunmetal']))
        for bx in (-0.06, 0.06):
            parts.append(build_tube(f'gun_{sx}_{bx}', [(sx * 0.56 + bx, 0.48, 3.02), (sx * 0.56 + bx, 1.12, 3.02)],
                                    0.022, mats['chrome'], curve_type='POLY', bevel_res=3))

    # --- Sculpted Front Fenders + Flaming Steel Brazier Cages! ---
    for sx, side in ((-1.0, 'l'), (1.0, 'r')):
        parts.extend(build_fender_flare(f'bff_{side}', y_f, sx * 0.84, rw + 0.02, rw + 0.10, rw + 0.26, 0.46, sx,
                                        mats['armor_dark'], mats['interior'], mats['chrome'], segments=22))
        # Flaming side brazier cage perched atop each front fender!
        bc_loc = (sx * 0.98, 2.16, 1.72)
        parts.append(build_lathe_object(f'braz_base_{side}', [(0.02, 0.0), (0.20, 0.0), (0.22, 0.06), (0.16, 0.08)],
                                        14, mats['armor_rust'], axis='Z', loc=bc_loc))
        parts.append(build_lathe_object(f'braz_coal_{side}', [(0.01, 0.08), (0.15, 0.10), (0.12, 0.28), (0.02, 0.32)],
                                        12, mats['beacon'], axis='Z', loc=bc_loc))
        for k in range(8):
            ang = (2.0 * math.pi * k) / 8
            bx, by = bc_loc[0] + math.cos(ang) * 0.20, bc_loc[1] + math.sin(ang) * 0.20
            parts.append(build_tube(f'cage_bar_{side}_{k}', [(bx, by, 1.76), (bx, by, 2.16)],
                                    0.014, mats['gunmetal'], curve_type='POLY', bevel_res=2))
        # Side quad armored headlamps + belly fuel tank
        parts.append(build_round_headlight(f'hl_{side}', (sx * 0.98, 2.74, 1.18), 0.095, mats, guard=True))
        parts.append(build_lathe_object(f'belly_{side}', [(0.04, -0.68), (0.34, -0.68), (0.34, 0.68), (0.04, 0.68)],
                                        20, mats['armor_rust'], axis='Y', loc=(sx * 1.06, -0.18, 0.68)))
        # Tall vertical side stacks
        parts.append(build_exhaust_stack(f'bstack_{side}', (sx * 1.24, -0.58, 0.92), 2.18, 0.082, sx, mats))

    # --- Colossal Curved Serrated Bulldozer Blade w/ 9 Jagged Teeth! ---
    blade_bm = bmesh.new()
    blade_w = 2.66
    # Curved C-shaped dozer scoop cross-section swept across X
    c_pts = [(0.16, 0.24), (0.0, 0.44), (-0.08, 0.68), (-0.04, 0.96), (0.14, 1.16)]
    rings = []
    for xs in (-blade_w * 0.5, -0.45, 0.0, 0.45, blade_w * 0.5):
        y_off = 3.16 - abs(xs) * 0.14  # Subtle V-sweep forward!
        rings.append([blade_bm.verts.new((xs, y_off + py, pz)) for py, pz in c_pts])
    for i in range(len(rings) - 1):
        for j in range(len(c_pts) - 1):
            blade_bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]))
    bmesh.ops.solidify(blade_bm, geom=list(blade_bm.faces), thickness=0.095)
    parts.append(create_mesh_object('dozer_blade', blade_bm, mats['armor_rust']))
    finalize_smooth_normals(parts[-1], 36.0)
    # 9 forged jagged dozer teeth
    t_bm = bmesh.new()
    for i in range(9):
        tx = -1.16 + i * 0.29
        ty = 3.36 - abs(tx) * 0.14
        m_t = Matrix.Translation((tx, ty, 0.24)) @ Matrix.Rotation(math.radians(-78.0), 4, 'X')
        bmesh.ops.create_cone(t_bm, cap_ends=True, cap_tris=False, segments=4,
                              radius1=0.068, radius2=0.008, depth=0.34, matrix=m_t)
    parts.append(create_mesh_object('dozer_teeth', t_bm, mats['chrome']))
    # Push frame tubular arms
    for sx in (-0.82, 0.82):
        parts.append(build_tube(f'dozer_arm_{sx}', [(sx, 2.24, 0.72), (sx, 3.04, 0.52)],
                                0.065, mats['gunmetal'], curve_type='POLY', bevel_res=3))

    # --- Twin Stacked Jet-Turbine Rear Engine Nacelles (Signature Behemoth!) ---
    parts.append(build_beveled_box('rear_deck', (2.34, 2.40, 0.36), (0.0, -1.96, 1.12),
                                   mats['armor_dark'], bevel_width=0.025))
    for sx in (-0.72, 0.72):
        for tz in (1.76, 2.46):
            # Sleek tapered turbine pod nacelle
            n_prof = [
                (0.24, -0.84), (0.36, -0.58), (0.40, 0.0), (0.38, 0.58),
                (0.32, 0.80), (0.28, 0.80), (0.28, 0.55), (0.14, -0.78),
            ]
            parts.append(build_lathe_object(f'turb_{sx}_{tz}', n_prof, 22, mats['gunmetal'], axis='Y',
                                            loc=(sx, -1.78, tz), sharp_angle_deg=38.0))
            # Glowing afterburner turbine exit ring!
            parts.append(build_lathe_object(f'tglow_{sx}_{tz}', [(0.02, -0.02), (0.25, -0.02), (0.25, 0.02), (0.02, 0.02)],
                                            18, mats['exhaust_glow'], axis='Y', loc=(sx, -2.58, tz)))
            # Front spinner cone
            parts.append(build_lathe_object(f'tspin_{sx}_{tz}', [(0.16, 0.0), (0.08, 0.14), (0.01, 0.24)],
                                            14, mats['chrome'], axis='Y', loc=(sx, -1.04, tz)))
    # Heavy armored rear tandem fender guards + taillights
    for sx in (-1.0, 1.0):
        parts.append(build_beveled_box(f'rfend_{sx}', (0.52, 2.74, 0.12), (sx * 1.12, -1.95, 1.24),
                                       mats['armor_dark'], bevel_width=0.018))
        parts.append(build_round_headlight(f'tl_{sx}', (sx * 0.82, -3.14, 0.96), 0.095, mats,
                                           mat_lens=mats['taillight'], guard=True, rot_deg=(0.0, 0.0, 180.0)))

    join_objects(parts, 'body_main')

    # 6x6 Colossal Warlord Wheels w/ Hub Spikes!
    for wn, bn, hloc, ss in [
        ('wheel_fl', 'brake_fl', (-half_tw, y_f, rw), -1.0),
        ('wheel_fr', 'brake_fr', (half_tw, y_f, rw), 1.0),
        ('wheel_rl', 'brake_rl', (-half_tw, y_r1, rw), -1.0),
        ('wheel_rr', 'brake_rr', (half_tw, y_r1, rw), 1.0),
        ('wheel_rl2', 'brake_rl2', (-half_tw, y_r2, rw), -1.0),
        ('wheel_rr2', 'brake_rr2', (half_tw, y_r2, rw), 1.0),
    ]:
        build_wheel_assembly(wn, bn, hloc, rw, ww, ss, mats, style='truck', rim_ratio=0.52, spoke_count=6, hub_spike=True)

    add_empty('flag_anchor', (-1.30, -0.70, 3.10))
    add_empty('nitro_l', (-0.72, -2.66, 1.76))
    add_empty('nitro_r', (0.72, -2.66, 1.76))
    return {'id': 'wasteland_behemoth', 'dims': (L, W, H)}
