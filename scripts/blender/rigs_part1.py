"""
SCORCHLINE — Hero Rig Builders Part 1:
  1. interceptor_v8   (Iconic 1973-style wide-haunch fastback desert muscle coupe)
  2. dune_ripper      (Open tubular space-frame sand rail buggy w/ coilovers & paddles)
  3. twin_axle_muscle (6x4 twin-rear-axle chopped-roof muscle rat beast)
  4. euro_rally_scrapper (Flared widebody Group-B rally hatchback w/ quad fog pod & spare)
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
    build_bullbar_spikes,
    build_coilover_spring,
    build_exhaust_stack,
    build_extruded_plate,
    build_fender_flare,
    build_fuel_drum,
    build_jerry_can,
    build_lathe_object,
    build_lofted_shell,
    build_louvers,
    build_round_headlight,
    build_supercharger_blower,
    build_tube,
    build_wheel_assembly,
    carve_wheel_arch,
    create_materials,
    create_mesh_object,
    finalize_smooth_normals,
    join_objects,
)


# ---------------------------------------------------------------------------
# 1. INTERCEPTOR V8 COUPE (4.68 x 1.96 x 1.36 | WB 2.74 | TW 1.62 | R 0.36)
# ---------------------------------------------------------------------------

def build_interceptor_v8() -> Dict[str, object]:
    mats = create_materials(
        paint_color=(0.075, 0.080, 0.090),      # Iconic sinister satin charcoal-black
        secondary_color=(0.76, 0.30, 0.05),     # Sun-scorched copper-orange accent stripe
    )
    L, W, H = 4.68, 1.96, 1.36
    wb, tw, rw, ww = 2.74, 1.62, 0.36, 0.28
    half_wb, half_tw = wb * 0.5, tw * 0.5

    # --- Sculpted Multi-Station Lofted Fastback Muscle Body ---
    # Each station: (y_forward, [(x, z) from bottom center -> rocker -> bulge -> belt -> tumblehome -> roof center])
    # Notice curved haunches widening over rear wheels (y=-1.37), pinched waist (y=0.0), sleek nose cone (y=+2.28)!
    stations = [
        # Rear tail fascia tuck
        (-2.26, [(0.0, 0.34), (0.64, 0.34), (0.80, 0.44), (0.84, 0.72), (0.76, 0.90), (0.48, 0.92), (0.0, 0.93)]),
        # Rear ducktail lip & haunch peak
        (-2.10, [(0.0, 0.30), (0.74, 0.30), (0.91, 0.46), (0.95, 0.78), (0.85, 0.98), (0.56, 1.00), (0.0, 1.01)]),
        # Over rear axle — muscular wide coke-bottle haunch!
        (-1.42, [(0.0, 0.26), (0.78, 0.26), (0.96, 0.48), (0.98, 0.80), (0.86, 0.96), (0.58, 1.12), (0.0, 1.15)]),
        # Mid rear quarter / fastback sweep
        (-0.82, [(0.0, 0.25), (0.76, 0.25), (0.93, 0.46), (0.94, 0.79), (0.82, 0.94), (0.58, 1.30), (0.0, 1.34)]),
        # B-pillar / roof crest (classic low fastback tumblehome!)
        (-0.22, [(0.0, 0.24), (0.74, 0.24), (0.90, 0.44), (0.91, 0.77), (0.80, 0.92), (0.59, 1.33), (0.0, 1.36)]),
        # Windshield top header
        (0.28,  [(0.0, 0.24), (0.74, 0.24), (0.90, 0.44), (0.91, 0.76), (0.81, 0.91), (0.60, 1.30), (0.0, 1.33)]),
        # Cowl / base of sloped windshield (hood drop!)
        (0.84,  [(0.0, 0.24), (0.75, 0.24), (0.91, 0.45), (0.93, 0.76), (0.85, 0.90), (0.56, 0.90), (0.0, 0.92)]),
        # Front wheel arch crown — strong flared hood shoulder!
        (1.37,  [(0.0, 0.25), (0.76, 0.25), (0.94, 0.46), (0.95, 0.75), (0.85, 0.87), (0.54, 0.88), (0.0, 0.90)]),
        # Forward fender taper
        (1.94,  [(0.0, 0.27), (0.72, 0.27), (0.88, 0.45), (0.89, 0.70), (0.79, 0.80), (0.50, 0.82), (0.0, 0.84)]),
        # Sculpted Monza/XB-style wedge nose cone tip
        (2.26,  [(0.0, 0.30), (0.62, 0.30), (0.78, 0.44), (0.82, 0.64), (0.74, 0.73), (0.48, 0.74), (0.0, 0.75)]),
        # Nose undercut bevel
        (2.34,  [(0.0, 0.38), (0.54, 0.38), (0.68, 0.46), (0.72, 0.58), (0.66, 0.66), (0.42, 0.68), (0.0, 0.69)]),
    ]
    body = build_lofted_shell(
        'interceptor_body', stations, mats['paint'],
        mirror_x=True, bevel_width=0.018, bevel_segments=2, sharp_angle_deg=34.0,
    )

    # Boolean-carve 4 clean cylindrical wheel arches hugging the tires!
    for sx in (-1.0, 1.0):
        carve_wheel_arch(body, half_wb, sx * 0.94, rw + 0.015, rw + 0.068, cut_depth=0.46)
        carve_wheel_arch(body, -half_wb, sx * 0.96, rw + 0.02, rw + 0.072, cut_depth=0.48)

    # --- Sculpted Bolted Over-Fender Flares + Dark Inner Wheel-Well Liners ---
    flares: List[bpy.types.Object] = []
    for sx, side in ((-1.0, 'l'), (1.0, 'r')):
        flares.extend(build_fender_flare(
            f'flare_f_{side}', half_wb, sx * 0.88, rw + 0.015, rw + 0.066, rw + 0.145, 0.105, sx,
            mats['armor_dark'], mats['interior'], mats['chrome'],
        ))
        flares.extend(build_fender_flare(
            f'flare_r_{side}', -half_wb, sx * 0.90, rw + 0.02, rw + 0.070, rw + 0.158, 0.125, sx,
            mats['armor_dark'], mats['interior'], mats['chrome'],
        ))

    # --- Underbody Armored Chassis Pan + Side Rocker Armor Skirts ---
    chassis = build_beveled_box(
        'chassis_pan', (1.42, 3.85, 0.12), (0.0, 0.02, 0.25), mats['gunmetal'], bevel_width=0.015,
    )
    skirts = []
    for sx in (-1.0, 1.0):
        skirts.append(build_beveled_box(
            f'rocker_skirt_{sx}', (0.10, 1.86, 0.13), (sx * 0.87, 0.0, 0.30),
            mats['armor_rust'], bevel_width=0.014,
        ))
        # Accent racing stripe molding along side beltline
        skirts.append(build_beveled_box(
            f'stripe_side_{sx}', (0.022, 3.65, 0.048), (sx * 0.935, -0.02, 0.72),
            mats['paint_secondary'], bevel_width=0.004,
        ))

    # --- Recessed Dark Windshield, Side Quarter Glass, Window Pillars & Armor Louvers ---
    # Deep recessed windshield quad flush slightly inside cabin slope
    ws_bm = bmesh.new()
    v0 = ws_bm.verts.new((-0.66, 0.78, 0.90))
    v1 = ws_bm.verts.new((0.66, 0.78, 0.90))
    v2 = ws_bm.verts.new((0.55, 0.29, 1.29))
    v3 = ws_bm.verts.new((-0.55, 0.29, 1.29))
    ws_bm.faces.new((v0, v1, v2, v3))
    bmesh.ops.solidify(ws_bm, geom=list(ws_bm.faces), thickness=0.028)
    windshield = create_mesh_object('windshield_glass', ws_bm, mats['glass'])

    # Framing A-pillars & windshield armor mesh divider
    glass_parts = [windshield]
    for sx in (-1.0, 1.0):
        # Sculpted A-pillar framing glass
        glass_parts.append(build_tube(
            f'a_pillar_{sx}', [(sx * 0.72, 0.82, 0.90), (sx * 0.60, 0.28, 1.32)],
            0.036, mats['paint'], bevel_res=3,
        ))
        # B-pillar & C-pillar framing side window
        glass_parts.append(build_tube(
            f'b_pillar_{sx}', [(sx * 0.80, -0.14, 0.92), (sx * 0.60, -0.18, 1.33)],
            0.028, mats['gunmetal'], bevel_res=3,
        ))
        # Side door glass inset
        sb = bmesh.new()
        sv = [
            sb.verts.new((sx * 0.79, 0.70, 0.90)),
            sb.verts.new((sx * 0.79, -0.68, 0.94)),
            sb.verts.new((sx * 0.60, -0.64, 1.29)),
            sb.verts.new((sx * 0.59, 0.26, 1.29)),
        ]
        sb.faces.new(sv if sx > 0 else list(reversed(sv)))
        bmesh.ops.solidify(sb, geom=list(sb.faces), thickness=0.018)
        glass_parts.append(create_mesh_object(f'side_glass_{sx}', sb, mats['glass']))

    # Windshield protective welded mesh bars
    for f_i in (-0.32, 0.0, 0.32):
        glass_parts.append(build_tube(
            f'ws_bar_{f_i}', [(f_i, 0.81, 0.91), (f_i * 0.84, 0.30, 1.31)],
            0.0085, mats['gunmetal'], bevel_res=2,
        ))
    # Rear fastback glass recessed + classic Mad Max armor louvers!
    rg = bmesh.new()
    rv = [
        rg.verts.new((-0.56, -0.26, 1.32)),
        rg.verts.new((0.56, -0.26, 1.32)),
        rg.verts.new((0.68, -1.35, 1.02)),
        rg.verts.new((-0.68, -1.35, 1.02)),
    ]
    rg.faces.new(rv)
    bmesh.ops.solidify(rg, geom=list(rg.faces), thickness=0.025)
    glass_parts.append(create_mesh_object('rear_glass', rg, mats['glass']))
    glass_parts.append(build_louvers(
        'rear_louvers',
        (-0.56, -0.34, 1.32), (0.56, -0.34, 1.32),
        (-0.68, -1.32, 1.05), (0.68, -1.32, 1.05),
        count=7, slat_depth=0.11, slat_thick=0.016, mat=mats['gunmetal'], tilt_deg=-16.0,
    ))

    # Interior roll-cage visible behind windshield & side windows
    cage_pts = [
        [(-0.58, -0.22, 0.88), (-0.54, -0.20, 1.24), (0.54, -0.20, 1.24), (0.58, -0.22, 0.88)],
        [(-0.54, -0.20, 1.24), (-0.64, -1.25, 0.92)],
        [(0.54, -0.20, 1.24), (0.64, -1.25, 0.92)],
        [(-0.54, -0.20, 1.24), (0.58, -1.22, 0.92)],
    ]
    cage = [build_tube(f'cage_{i}', pts, 0.024, mats['gunmetal'], bevel_res=3) for i, pts in enumerate(cage_pts)]

    # --- Sculpted Front Fascia, Recessed Grille, Quad Round Headlights & Serrated Bull-Bar ---
    fascia: List[bpy.types.Object] = []
    # Recessed dark mesh nose grille cavity
    fascia.append(build_beveled_box(
        'front_grille_recess', (1.32, 0.16, 0.25), (0.0, 2.24, 0.54), mats['interior'], bevel_width=0.012,
    ))
    # Horizontal billet grille slats + center vertical divider
    for gi in range(4):
        fascia.append(build_beveled_box(
            f'grille_slat_{gi}', (1.28, 0.04, 0.016),
            (0.0, 2.30, 0.45 + gi * 0.056), mats['chrome'], bevel_width=0.004,
        ))
    fascia.append(build_beveled_box('grille_center', (0.036, 0.06, 0.23), (0.0, 2.30, 0.54), mats['gunmetal'], bevel_width=0.006))
    # Quad recessed circular headlight bezels + glass lenses + wire guards!
    for sx in (-1.0, 1.0):
        fascia.append(build_round_headlight(
            f'hl_outer_{sx}', (sx * 0.65, 2.25, 0.56), 0.086, mats, guard=True,
        ))
        fascia.append(build_round_headlight(
            f'hl_inner_{sx}', (sx * 0.45, 2.27, 0.56), 0.072, mats, guard=True,
        ))
    # Heavy flat armored front bumper beam with D-ring tow shackles (matches concept sheet!)
    fascia.append(build_beveled_box(
        'front_bumper_beam', (1.84, 0.22, 0.16), (0.0, 2.31, 0.36),
        mats['armor_dark'], bevel_width=0.018,
    ))
    for sx in (-1.0, 1.0):
        # Twin vertical push-bar stanchions framing center grille
        fascia.append(build_beveled_box(
            f'push_upright_{sx}', (0.052, 0.14, 0.40), (sx * 0.42, 2.40, 0.47),
            mats['armor_rust'], rot_deg=(-8.0, 0.0, 0.0), bevel_width=0.009,
        ))
        # D-ring tow shackle
        fascia.append(build_lathe_object(
            f'd_ring_{sx}', [(0.036, -0.010), (0.052, -0.010), (0.052, 0.010), (0.036, 0.010)],
            14, mats['chrome'], axis='X', loc=(sx * 0.56, 2.44, 0.33),
        ))
    # Lower angled serrated teeth plate (7 jagged triangular teeth along front blade!)
    fascia.append(build_beveled_box(
        'teeth_bar', (0.82, 0.055, 0.13), (0.0, 2.41, 0.36),
        mats['armor_rust'], rot_deg=(26.0, 0.0, 0.0), bevel_width=0.006,
    ))
    for ti in range(7):
        tx = -0.33 + ti * 0.11
        t_bm = bmesh.new()
        m_t = (
            Matrix.Translation((tx, 2.49, 0.36))
            @ Matrix.Rotation(math.radians(-68.0), 4, 'X')
        )
        bmesh.ops.create_cone(
            t_bm, cap_ends=True, cap_tris=False, segments=4,
            radius1=0.036, radius2=0.005, depth=0.14, matrix=m_t,
        )
        fascia.append(create_mesh_object(f'bumper_tooth_{ti}', t_bm, mats['chrome']))
    # Corner wrap-around tubular bumper guards
    for sx in (-1.0, 1.0):
        fascia.append(build_tube(
            f'corner_bar_{sx}',
            [(sx * 0.42, 2.38, 0.62), (sx * 0.88, 2.26, 0.46), (sx * 0.90, 2.04, 0.38)],
            0.022, mats['gunmetal'], curve_type='POLY', bevel_res=3,
        ))
    # Side hood vents + quarter-panel louver gills (matches concept sheet!)
    for sx in (-1.0, 1.0):
        fascia.append(build_beveled_box(
            f'hood_vent_{sx}', (0.24, 0.32, 0.032), (sx * 0.42, 1.48, 0.89),
            mats['interior'], rot_deg=(3.0, 0.0, 0.0), bevel_width=0.006,
        ))
        # Iconic vertical rear fender gill vents just behind doors
        for vi in range(3):
            fascia.append(build_beveled_box(
                f'side_gill_{sx}_{vi}', (0.04, 0.055, 0.14), (sx * 0.92, -0.78 - vi * 0.09, 0.86),
                mats['interior'], rot_deg=(0.0, 0.0, sx * 8.0), bevel_width=0.005,
            ))
        # Subtle door handle & fuel filler cap on left rear quarter
        fascia.append(build_beveled_box(
            f'door_handle_{sx}', (0.026, 0.12, 0.028), (sx * 0.92, -0.22, 0.84),
            mats['chrome'], bevel_width=0.004,
        ))

    # --- Exposed Hood Scoop Cutout + Supercharger V8 Blower + Hood Pin Trim ---
    fascia.append(build_beveled_box(
        'hood_cutout_collar', (0.72, 0.76, 0.055), (0.0, 1.38, 0.90), mats['armor_rust'], bevel_width=0.012,
    ))
    # Subtle sculpted hood power bulge & center hood stripe
    fascia.append(build_beveled_box(
        'hood_stripe', (0.34, 1.34, 0.025), (0.0, 1.56, 0.89),
        mats['paint_secondary'], rot_deg=(2.8, 0.0, 0.0), bevel_width=0.008,
    ))
    blower_parts, blower_pulley = build_supercharger_blower('v8_blower', (0.0, 1.36, 0.84), 1.05, mats, dual_carb=False)

    # --- Twin Ribbed Rear Fuel Drums + Curved Ducktail Spoiler + Quad Taillight Fascia ---
    rear_gear: List[bpy.types.Object] = []
    # Recessed rear deck tray cradling twin fuel drums
    rear_gear.append(build_beveled_box(
        'drum_cradle', (1.26, 0.74, 0.06), (0.0, -1.68, 0.96), mats['gunmetal'], bevel_width=0.012,
    ))
    for sx in (-1.0, 1.0):
        rear_gear.append(build_fuel_drum(
            f'fuel_drum_{sx}', (sx * 0.32, -1.68, 1.15), (90.0, 0.0, 0.0),
            0.22, 0.56, mats, mat_body=mats['armor_rust'], strapped=True,
        ))
    # Sculpted curved rear ducktail spoiler lip + side endplates
    spoiler = build_beveled_box(
        'rear_ducktail', (1.68, 0.28, 0.065), (0.0, -2.14, 1.07),
        mats['paint_secondary'], rot_deg=(-36.0, 0.0, 0.0), bevel_width=0.018,
    )
    rear_gear.append(spoiler)
    for sx in (-1.0, 1.0):
        rear_gear.append(build_extruded_plate(
            f'spoiler_end_{sx}',
            [(-2.00, 0.96), (-2.26, 1.12), (-2.24, 0.94), (-2.00, 0.92)],
            0.030, mats['armor_rust'], axis='X', offset=sx * 0.84, bevel_width=0.005,
        ))
    # Recessed taillight fascia + chrome bezel quad round lamps
    rear_gear.append(build_beveled_box(
        'tail_panel', (1.58, 0.09, 0.24), (0.0, -2.25, 0.66), mats['interior'], bevel_width=0.012,
    ))
    for sx in (-1.0, 1.0):
        for off_x in (0.48, 0.66):
            rear_gear.append(build_round_headlight(
                f'tl_{sx}_{off_x}', (sx * off_x, -2.29, 0.66), 0.066, mats,
                mat_lens=mats['taillight'], guard=False, rot_deg=(0.0, 0.0, 180.0),
            ))
    # Rear tubular bumper + twin nitro exhaust megaphone nozzles
    rear_gear.append(build_tube(
        'rear_bumper', [(-0.84, -2.26, 0.36), (-0.72, -2.35, 0.36), (0.72, -2.35, 0.36), (0.84, -2.26, 0.36)],
        0.044, mats['gunmetal'], bevel_res=5,
    ))
    for sx in (-1.0, 1.0):
        noz_prof = [(0.045, -0.10), (0.078, 0.0), (0.088, 0.14), (0.072, 0.14), (0.062, 0.0)]
        rear_gear.append(build_lathe_object(
            f'rear_noz_{sx}', noz_prof, 16, mats['chrome'], axis='Y', loc=(sx * 0.44, -2.30, 0.30),
        ))
        glow_bm = bmesh.new()
        bmesh.ops.create_cone(
            glow_bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.056, radius2=0.056, depth=0.02,
            matrix=Matrix.Translation((sx * 0.44, -2.38, 0.30)) @ Matrix.Rotation(math.pi * 0.5, 4, 'X'),
        )
        rear_gear.append(create_mesh_object(f'rear_noz_glow_{sx}', glow_bm, mats['exhaust_glow']))

    # --- Quad Chrome Side-Exit Zoomie Exhaust Pipes (Signature Interceptor!) ---
    zoomies: List[bpy.types.Object] = []
    for sx in (-1.0, 1.0):
        for i in range(4):
            zy = 0.62 - i * 0.145
            pts = [
                (sx * 0.78, zy, 0.34),
                (sx * 0.96, zy - 0.05, 0.31),
                (sx * 1.01, zy - 0.24, 0.30),
            ]
            zoomies.append(build_tube(f'zoomie_{sx}_{i}', pts, 0.028, mats['chrome'], bevel_res=4))

    # --- Roof Amber Beacon + Whip Antenna ---
    roof_gear = [
        build_beveled_box('beacon_base', (0.20, 0.22, 0.04), (0.0, -0.04, 1.37), mats['gunmetal'], bevel_width=0.008),
        build_lathe_object(
            'roof_beacon', [(0.068, 0.0), (0.068, 0.085), (0.052, 0.115), (0.01, 0.125)],
            14, mats['beacon'], axis='Z', loc=(0.0, -0.04, 1.38),
        ),
        # Side mirrors
        build_beveled_box('mirror_l', (0.14, 0.09, 0.08), (-0.92, 0.62, 0.96), mats['gunmetal'], bevel_width=0.012),
        build_beveled_box('mirror_r', (0.14, 0.09, 0.08), (0.92, 0.62, 0.96), mats['gunmetal'], bevel_width=0.012),
        # Rear whip antenna
        build_tube('whip_antenna', [(-0.74, -1.96, 0.96), (-0.75, -2.06, 1.65), (-0.76, -2.18, 2.28)],
                   0.011, mats['gunmetal'], bevel_res=3),
    ]

    # Join static chassis cleanly (keeps wheel nodes, brake nodes, blower_pulley, and empties separate!)
    join_objects(
        [body, chassis] + flares + skirts + glass_parts + cage + fascia + blower_parts + rear_gear + zoomies + roof_gear,
        'body_main',
    )

    # --- 4 Articulated Origin-Centered Wheels + Static Brake Assemblies ---
    wheel_specs = [
        ('wheel_fl', 'brake_fl', (-half_tw, half_wb, rw), -1.0, False),
        ('wheel_fr', 'brake_fr', (half_tw, half_wb, rw), 1.0, False),
        ('wheel_rl', 'brake_rl', (-half_tw, -half_wb, rw), -1.0, True),
        ('wheel_rr', 'brake_rr', (half_tw, -half_wb, rw), 1.0, True),
    ]
    for wn, bn, hloc, ss, is_rear in wheel_specs:
        build_wheel_assembly(
            wn, bn, hloc, rw, ww * (1.12 if is_rear else 1.0), ss, mats,
            style='muscle', rim_ratio=0.61, spoke_count=5, hub_spike=is_rear,
        )

    # Empties for Three.js VFX / SSS Flag
    add_empty('flag_anchor', (-0.76, -2.18, 2.26))
    add_empty('nitro_l', (-0.44, -2.42, 0.30))
    add_empty('nitro_r', (0.44, -2.42, 0.30))

    return {'id': 'interceptor_v8', 'dims': (L, W, H)}


# ---------------------------------------------------------------------------
# 2. DUNE RIPPER BUGGY (4.10 x 2.12 x 1.54 | WB 2.65 | TW 1.78 | R 0.42)
# ---------------------------------------------------------------------------

def build_dune_ripper() -> Dict[str, object]:
    mats = create_materials(
        paint_color=(0.76, 0.48, 0.14),     # Sun-bleached Baja ochre-amber
        secondary_color=(0.16, 0.15, 0.14), # Matte tactical charcoal
    )
    L, W, H = 4.10, 2.12, 1.54
    wb, tw, rw, ww = 2.65, 1.78, 0.42, 0.30
    half_wb, half_tw = wb * 0.5, tw * 0.5

    # Sleek tapered aluminum skid-plate buggy tub / nose pod
    nose_stations = [
        (-1.42, [(0.0, 0.38), (0.50, 0.38), (0.64, 0.56), (0.58, 0.72), (0.0, 0.74)]),
        (-0.78, [(0.0, 0.34), (0.54, 0.34), (0.68, 0.54), (0.62, 0.70), (0.0, 0.72)]),
        (0.18,  [(0.0, 0.34), (0.54, 0.34), (0.66, 0.56), (0.60, 0.74), (0.0, 0.76)]),
        (0.86,  [(0.0, 0.36), (0.48, 0.36), (0.60, 0.62), (0.52, 0.86), (0.0, 0.90)]),
        (1.48,  [(0.0, 0.42), (0.40, 0.44), (0.50, 0.62), (0.42, 0.76), (0.0, 0.79)]),
        (1.88,  [(0.0, 0.52), (0.28, 0.54), (0.34, 0.64), (0.26, 0.70), (0.0, 0.72)]),
    ]
    tub = build_lofted_shell('buggy_tub', nose_stations, mats['paint'], bevel_width=0.016, sharp_angle_deg=38.0)

    parts: List[bpy.types.Object] = [tub]
    # Armored lower skid plate curved up the nose
    parts.append(build_beveled_box(
        'skid_plate', (0.76, 1.15, 0.042), (0.0, 1.48, 0.42),
        mats['chrome'], rot_deg=(18.0, 0.0, 0.0), bevel_width=0.012,
    ))
    # Rear sculpted fiberglass engine cowl fairing
    parts.append(build_beveled_box(
        'roof_panel', (0.98, 0.96, 0.036), (0.0, -0.05, 1.48),
        mats['paint_secondary'], rot_deg=(-4.0, 0.0, 0.0), bevel_width=0.014,
    ))

    # --- Signature Open Curved Tubular Space-Frame Roll Cage ---
    cage_r = 0.034
    cage_paths = [
        # Left & right continuous main halo rails (nose -> A-pillar -> roof -> fastback -> tail)
        [(-0.34, 1.82, 0.64), (-0.54, 1.04, 0.88), (-0.48, 0.36, 1.46),
         (-0.48, -0.52, 1.46), (-0.54, -1.36, 1.08), (-0.48, -1.78, 0.72)],
        [(0.34, 1.82, 0.64), (0.54, 1.04, 0.88), (0.48, 0.36, 1.46),
         (0.48, -0.52, 1.46), (0.54, -1.36, 1.08), (0.48, -1.78, 0.72)],
        # Lower perimeter rock-slider rails
        [(-0.48, -1.68, 0.42), (-0.66, -0.78, 0.38), (-0.66, 0.42, 0.38), (-0.48, 1.38, 0.46), (-0.28, 1.90, 0.56)],
        [(0.48, -1.68, 0.42), (0.66, -0.78, 0.38), (0.66, 0.42, 0.38), (0.48, 1.38, 0.46), (0.28, 1.90, 0.56)],
        # Side door X-brace intrusion bars
        [(-0.62, 0.76, 0.82), (-0.54, -0.44, 0.44)],
        [(0.62, 0.76, 0.82), (0.54, -0.44, 0.44)],
        [(-0.60, 0.70, 0.46), (-0.50, -0.48, 1.02)],
        [(0.60, 0.70, 0.46), (0.50, -0.48, 1.02)],
        # Roof & windshield crossbars
        [(-0.48, 0.36, 1.46), (0.48, 0.36, 1.46)],
        [(-0.48, -0.52, 1.46), (0.48, -0.52, 1.46)],
        [(-0.54, 1.04, 0.88), (0.54, 1.04, 0.88)],
        [(-0.48, 0.36, 1.46), (0.48, -0.52, 1.46)],
        # Front bull-bar nose hoop
        [(-0.46, 1.62, 0.54), (-0.36, 2.02, 0.66), (0.36, 2.02, 0.66), (0.46, 1.62, 0.54)],
        # B-pillar upright + engine bay X-brace
        [(-0.58, -0.52, 0.44), (-0.48, -0.52, 1.46)],
        [(0.58, -0.52, 0.44), (0.48, -0.52, 1.46)],
        [(-0.48, -0.52, 1.46), (0.54, -1.36, 1.08)],
        [(0.48, -0.52, 1.46), (-0.54, -1.36, 1.08)],
        # Shock tower arches
        [(-0.34, half_wb, 1.02), (0.34, half_wb, 1.02)],
        [(-0.38, -half_wb, 1.12), (0.38, -half_wb, 1.12)],
    ]
    for i, path in enumerate(cage_paths):
        parts.append(build_tube(f'cage_{i}', path, cage_r if i < 4 else 0.025,
                                mats['gunmetal'] if i < 4 else mats['armor_rust'],
                                curve_type='NURBS' if i < 2 else 'POLY', bevel_res=4))

    # --- Sculpted Twin Racing Bucket Seats + Steering Wheel ---
    for sx in (-0.28, 0.28):
        parts.append(build_beveled_box(f'seat_base_{sx}', (0.42, 0.44, 0.10), (sx, -0.06, 0.46),
                                       mats['interior'], rot_deg=(8.0, 0.0, 0.0), bevel_width=0.025))
        parts.append(build_beveled_box(f'seat_back_{sx}', (0.38, 0.11, 0.68), (sx, -0.26, 0.78),
                                       mats['interior'], rot_deg=(-16.0, 0.0, 0.0), bevel_width=0.028))
        # Red harness bolster stripe
        parts.append(build_beveled_box(f'seat_belt_{sx}', (0.18, 0.04, 0.48), (sx, -0.20, 0.80),
                                       mats['caliper'], rot_deg=(-16.0, 0.0, 0.0), bevel_width=0.008))
    # Steering wheel on left driver side
    parts.append(build_tube('steer_col', [(-0.28, 0.74, 0.76), (-0.28, 0.36, 0.86)], 0.018, mats['gunmetal'], curve_type='POLY'))
    parts.append(build_lathe_object(
        'steer_wheel', [(0.13, -0.014), (0.155, -0.014), (0.155, 0.014), (0.13, 0.014)],
        18, mats['rubber'], axis='Y', loc=(-0.28, 0.34, 0.87), rot_deg=(-16.0, 0.0, 0.0),
    ))

    # --- Exposed Double-Wishbone Suspension A-Arms + Helical Coilover Shocks! ---
    for sx in (-1.0, 1.0):
        for y_a, is_front in ((half_wb, True), (-half_wb, False)):
            tx = sx * (half_tw - 0.18)
            cx = sx * 0.34
            # Upper & lower A-arms
            for za, z_hub in ((0.44, rw - 0.08), (0.72, rw + 0.12)):
                parts.append(build_tube(
                    f'a_arm_{sx}_{y_a}_{za}',
                    [(cx, y_a + 0.22, za), (tx, y_a, z_hub), (cx, y_a - 0.22, za)],
                    0.022, mats['chrome'] if is_front else mats['gunmetal'], curve_type='POLY', bevel_res=3,
                ))
            # Prominent helical coilover spring shock!
            parts.append(build_coilover_spring(
                f'coil_{sx}_{y_a}',
                (tx * 0.82, y_a, rw - 0.02), (sx * 0.38, y_a, 1.02 if is_front else 1.12),
                radius=0.056, turns=6.5, wire_r=0.014,
                mat_spring=mats['caliper'], mat_damper=mats['chrome'],
            ))

    # --- Rear Mid-Mounted Twin-Turbo V6 Engine + Swept Exhaust Horns ---
    parts.append(build_beveled_box('engine_v6', (0.58, 0.72, 0.38), (0.0, -1.04, 0.68),
                                   mats['gunmetal'], bevel_width=0.024))
    for sx in (-1.0, 1.0):
        # Twin turbo compressor snail housings
        parts.append(build_lathe_object(
            f'turbo_{sx}', [(0.02, -0.05), (0.11, -0.05), (0.12, 0.0), (0.11, 0.05), (0.02, 0.05)],
            16, mats['chrome'], axis='X', loc=(sx * 0.34, -1.24, 0.90),
        ))
        # Swept-back megaphone exhaust trumpets
        parts.append(build_tube(
            f'buggy_ex_{sx}',
            [(sx * 0.24, -0.82, 0.78), (sx * 0.36, -1.18, 0.94), (sx * 0.30, -1.78, 0.84)],
            0.036, mats['chrome'], bevel_res=4,
        ))
        glow_bm = bmesh.new()
        bmesh.ops.create_cone(
            glow_bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.032, radius2=0.032, depth=0.02,
            matrix=Matrix.Translation((sx * 0.30, -1.80, 0.84)) @ Matrix.Rotation(math.pi * 0.5, 4, 'X'),
        )
        parts.append(create_mesh_object(f'ex_glow_{sx}', glow_bm, mats['exhaust_glow']))

    # --- High Rear Spare Tire (Angled!) + Dual Jerry Cans + Roof LED Lightbar ---
    sp_prof = [(0.20, -0.11), (0.36, -0.13), (0.39, -0.09), (0.39, 0.09), (0.36, 0.13), (0.20, 0.11)]
    parts.append(build_lathe_object(
        'spare_tire', sp_prof, 22, mats['rubber'], axis='Z',
        loc=(0.0, -1.52, 1.06), rot_deg=(48.0, 0.0, 0.0),
    ))
    parts.append(build_lathe_object(
        'spare_rim', [(0.04, -0.08), (0.22, -0.08), (0.22, 0.08), (0.04, 0.08)],
        16, mats['chrome'], axis='Z', loc=(0.0, -1.52, 1.06), rot_deg=(48.0, 0.0, 0.0),
    ))
    for sx in (-1.0, 1.0):
        parts.append(build_jerry_can(f'jcan_{sx}', (sx * 0.44, -0.78, 0.72), (0.0, 0.0, 90.0), 0.72, mats))

    # Roof 4-pod Baja amber lightbar + dual front headlamps
    parts.append(build_beveled_box('lightbar_housing', (0.86, 0.09, 0.09), (0.0, 0.42, 1.54),
                                   mats['gunmetal'], bevel_width=0.012))
    for lx in (-0.30, -0.10, 0.10, 0.30):
        parts.append(build_round_headlight(f'rpod_{lx}', (lx, 0.48, 1.54), 0.048, mats, guard=False))
    for sx in (-1.0, 1.0):
        parts.append(build_round_headlight(f'bhl_{sx}', (sx * 0.36, 1.66, 0.78), 0.085, mats, guard=True))
        parts.append(build_round_headlight(f'btl_{sx}', (sx * 0.42, -1.78, 0.74), 0.052, mats,
                                           mat_lens=mats['taillight'], guard=False, rot_deg=(0.0, 0.0, 180.0)))

    # Dual desert whip antennas
    parts.append(build_tube('whip_l', [(-0.46, -1.55, 1.05), (-0.50, -1.72, 1.90), (-0.52, -1.86, 2.48)],
                            0.011, mats['gunmetal'], bevel_res=3))
    parts.append(build_tube('whip_r', [(0.46, -1.55, 1.05), (0.50, -1.72, 1.90), (0.52, -1.86, 2.48)],
                            0.011, mats['gunmetal'], bevel_res=3))

    join_objects(parts, 'body_main')

    # --- Giant Wide-Paddle Rear Tires + Knobby Front Buggy Wheels ---
    for wn, bn, hloc, ss, is_rear in [
        ('wheel_fl', 'brake_fl', (-half_tw, half_wb, rw), -1.0, False),
        ('wheel_fr', 'brake_fr', (half_tw, half_wb, rw), 1.0, False),
        ('wheel_rl', 'brake_rl', (-half_tw, -half_wb, rw), -1.0, True),
        ('wheel_rr', 'brake_rr', (half_tw, -half_wb, rw), 1.0, True),
    ]:
        build_wheel_assembly(
            wn, bn, hloc, rw, ww * (1.28 if is_rear else 0.92), ss, mats,
            style='buggy_paddle' if is_rear else 'muscle', rim_ratio=0.52, spoke_count=5, hub_spike=False,
        )

    add_empty('flag_anchor', (-0.52, -1.86, 2.46))
    add_empty('nitro_l', (-0.30, -1.84, 0.84))
    add_empty('nitro_r', (0.30, -1.84, 0.84))
    return {'id': 'dune_ripper', 'dims': (L, W, H)}


# ---------------------------------------------------------------------------
# 3. TWIN-AXLE MUSCLE RAT (6x4! 4.92 x 2.08 x 1.44 | WB 2.86 | TW 1.72 | R 0.39)
# ---------------------------------------------------------------------------

def build_twin_axle_muscle() -> Dict[str, object]:
    mats = create_materials(
        paint_color=(0.38, 0.11, 0.065),   # Deep oxide blood-rust crimson
        secondary_color=(0.14, 0.13, 0.12), # Scorched flat black
    )
    L, W, H = 4.92, 2.08, 1.44
    wb, tw, rw, ww = 2.86, 1.72, 0.39, 0.33
    half_wb, half_tw = wb * 0.5, tw * 0.5
    # Tandem rear axles centered cleanly inside rear extended deck!
    y_f = half_wb
    y_r1 = -half_wb + 0.42
    y_r2 = -half_wb - 0.44

    stations = [
        (-2.40, [(0.0, 0.34), (0.78, 0.34), (0.98, 0.54), (1.00, 0.84), (0.90, 0.96), (0.58, 0.98), (0.0, 0.99)]),
        (-1.82, [(0.0, 0.30), (0.86, 0.30), (1.02, 0.52), (1.04, 0.86), (0.92, 1.00), (0.62, 1.02), (0.0, 1.04)]),
        (-1.02, [(0.0, 0.28), (0.86, 0.28), (1.02, 0.52), (1.03, 0.86), (0.90, 1.00), (0.60, 1.18), (0.0, 1.22)]),
        (-0.36, [(0.0, 0.26), (0.82, 0.26), (0.98, 0.48), (0.99, 0.84), (0.87, 0.99), (0.62, 1.40), (0.0, 1.44)]),
        (0.32,  [(0.0, 0.26), (0.80, 0.26), (0.96, 0.48), (0.97, 0.82), (0.86, 0.97), (0.62, 1.38), (0.0, 1.42)]),
        (0.88,  [(0.0, 0.26), (0.80, 0.26), (0.96, 0.48), (0.97, 0.81), (0.88, 0.95), (0.56, 0.96), (0.0, 0.98)]),
        (1.46,  [(0.0, 0.27), (0.80, 0.27), (0.98, 0.49), (0.99, 0.80), (0.89, 0.92), (0.54, 0.93), (0.0, 0.95)]),
        (2.14,  [(0.0, 0.30), (0.76, 0.30), (0.94, 0.49), (0.95, 0.74), (0.84, 0.86), (0.50, 0.87), (0.0, 0.89)]),
        (2.42,  [(0.0, 0.35), (0.68, 0.35), (0.82, 0.48), (0.86, 0.68), (0.76, 0.78), (0.46, 0.80), (0.0, 0.81)]),
    ]
    body = build_lofted_shell('rat_body', stations, mats['paint'], bevel_width=0.018, sharp_angle_deg=35.0)
    for sx in (-1.0, 1.0):
        carve_wheel_arch(body, y_f, sx * 0.98, rw + 0.01, rw + 0.070, cut_depth=0.48)
        carve_wheel_arch(body, y_r1, sx * 1.02, rw + 0.01, rw + 0.068, cut_depth=0.50)
        carve_wheel_arch(body, y_r2, sx * 1.02, rw + 0.01, rw + 0.068, cut_depth=0.50)

    parts: List[bpy.types.Object] = [
        body,
        build_beveled_box('chassis_pan', (1.52, 4.30, 0.14), (0.0, 0.0, 0.27), mats['gunmetal']),
    ]
    for sx, side in ((-1.0, 'l'), (1.0, 'r')):
        parts.extend(build_fender_flare(f'ff_{side}', y_f, sx * 0.92, rw + 0.01, rw + 0.068, rw + 0.148, 0.105, sx,
                                        mats['armor_rust'], mats['interior'], mats['chrome']))
        # Long tandem widebody haunch flares!
        parts.extend(build_fender_flare(f'fr1_{side}', y_r1, sx * 0.96, rw + 0.01, rw + 0.066, rw + 0.150, 0.115, sx,
                                        mats['armor_rust'], mats['interior'], mats['chrome'], start_deg=-8, end_deg=182))
        parts.extend(build_fender_flare(f'fr2_{side}', y_r2, sx * 0.96, rw + 0.01, rw + 0.066, rw + 0.150, 0.115, sx,
                                        mats['armor_rust'], mats['interior'], mats['chrome'], start_deg=-2, end_deg=188))
        # Tall vertical angled stacks flanking rear doors
        parts.append(build_exhaust_stack(f'stack_{side}', (sx * 0.98, -0.46, 0.56), 1.08, 0.046, sx, mats))
        # Riveted side armor plating
        parts.append(build_beveled_box(f'side_armor_{side}', (0.045, 1.32, 0.42), (sx * 0.99, 0.24, 0.56),
                                       mats['paint_secondary'], bevel_width=0.008))

    # Chopped-roof narrow armored windshield + louvers + side steel bars
    ws_bm = bmesh.new()
    ws_bm.faces.new([
        ws_bm.verts.new((-0.68, 0.80, 0.96)), ws_bm.verts.new((0.68, 0.80, 0.96)),
        ws_bm.verts.new((0.58, 0.34, 1.38)), ws_bm.verts.new((-0.58, 0.34, 1.38)),
    ])
    bmesh.ops.solidify(ws_bm, geom=list(ws_bm.faces), thickness=0.026)
    parts.append(create_mesh_object('ws_glass', ws_bm, mats['glass']))
    for sx in (-0.30, 0.0, 0.30):
        parts.append(build_tube(f'ws_bar_{sx}', [(sx, 0.82, 0.96), (sx * 0.85, 0.34, 1.39)],
                                0.011, mats['armor_rust'], curve_type='POLY', bevel_res=2))
    parts.append(build_louvers('rear_louvers', (-0.56, -0.40, 1.38), (0.56, -0.40, 1.38),
                               (-0.68, -1.10, 1.04), (0.68, -1.10, 1.04), 5, 0.11, 0.018, mats['armor_rust']))

    # Twin-carb dual hood scoop blower!
    b_parts, _ = build_supercharger_blower('twin_blower', (0.0, 1.48, 0.88), 1.12, mats, dual_carb=True)
    parts.extend(b_parts)

    # Massive serrated wedge cow-catcher plow + quad lights
    parts.append(build_bullbar_spikes('rat_plow', 2.46, 0.92, 0.24, 0.72, mats, spike_count=7, curve_back=0.34))
    for sx in (-1.0, 1.0):
        parts.append(build_round_headlight(f'hl_{sx}', (sx * 0.68, 2.38, 0.62), 0.095, mats, guard=True))
        parts.append(build_round_headlight(f'tl_{sx}', (sx * 0.64, -2.41, 0.72), 0.072, mats,
                                           mat_lens=mats['taillight'], guard=False, rot_deg=(0.0, 0.0, 180.0)))
        parts.append(build_jerry_can(f'rcan_{sx}', (sx * 0.42, -1.96, 1.18), (0.0, 0.0, 0.0), 0.84, mats))

    # Heavy drag bar rear bumper + 4 rear exhausts
    parts.append(build_tube('rear_bar', [(-0.92, -2.38, 0.40), (-0.78, -2.46, 0.40), (0.78, -2.46, 0.40), (0.92, -2.38, 0.40)],
                            0.048, mats['armor_rust'], bevel_res=4))
    parts.append(build_beveled_box('rear_wing', (1.88, 0.34, 0.055), (0.0, -2.28, 1.14),
                                   mats['paint_secondary'], rot_deg=(-22.0, 0.0, 0.0), bevel_width=0.012))
    for sx in (-0.52, -0.32, 0.32, 0.52):
        parts.append(build_lathe_object(f'ex_{sx}', [(0.04, -0.08), (0.068, 0.14), (0.056, 0.14)],
                                        12, mats['chrome'], axis='Y', loc=(sx, -2.38, 0.32)))

    join_objects(parts, 'body_main')

    # 6x4 Wheels (front steer + twin tandem rear axles w/ spike hubs!)
    for wn, bn, hloc, ss, spk in [
        ('wheel_fl', 'brake_fl', (-half_tw, y_f, rw), -1.0, False),
        ('wheel_fr', 'brake_fr', (half_tw, y_f, rw), 1.0, False),
        ('wheel_rl', 'brake_rl', (-half_tw, y_r1, rw), -1.0, True),
        ('wheel_rr', 'brake_rr', (half_tw, y_r1, rw), 1.0, True),
        ('wheel_rl2', 'brake_rl2', (-half_tw, y_r2, rw), -1.0, True),
        ('wheel_rr2', 'brake_rr2', (half_tw, y_r2, rw), 1.0, True),
    ]:
        build_wheel_assembly(wn, bn, hloc, rw, ww, ss, mats, style='muscle', rim_ratio=0.58, spoke_count=5, hub_spike=spk)

    add_empty('flag_anchor', (-0.98, -0.58, 1.66))
    add_empty('nitro_l', (-0.42, -2.52, 0.32))
    add_empty('nitro_r', (0.42, -2.52, 0.32))
    return {'id': 'twin_axle_muscle', 'dims': (L, W, H)}


# ---------------------------------------------------------------------------
# 4. EURO RALLY SCRAPPER (4.22 x 1.94 x 1.46 | WB 2.58 | TW 1.66 | R 0.37)
# ---------------------------------------------------------------------------

def build_euro_rally_scrapper() -> Dict[str, object]:
    mats = create_materials(
        paint_color=(0.82, 0.32, 0.06),     # Classic Group-B burnt rally orange
        secondary_color=(0.82, 0.78, 0.70), # Salt-bone rally racing trim
    )
    L, W, H = 4.22, 1.94, 1.46
    wb, tw, rw, ww = 2.58, 1.66, 0.37, 0.26
    half_wb, half_tw = wb * 0.5, tw * 0.5

    # Box-flared crisp Group-B hatchback silhouette!
    stations = [
        (-2.06, [(0.0, 0.34), (0.68, 0.34), (0.86, 0.48), (0.89, 0.86), (0.80, 1.04), (0.62, 1.38), (0.0, 1.42)]),
        (-1.62, [(0.0, 0.30), (0.76, 0.30), (0.94, 0.50), (0.96, 0.90), (0.84, 1.06), (0.64, 1.42), (0.0, 1.46)]),
        (-1.26, [(0.0, 0.28), (0.78, 0.28), (0.97, 0.52), (0.97, 0.90), (0.84, 1.04), (0.64, 1.42), (0.0, 1.46)]),
        (-0.55, [(0.0, 0.27), (0.74, 0.27), (0.90, 0.49), (0.91, 0.88), (0.82, 1.02), (0.63, 1.42), (0.0, 1.45)]),
        (0.28,  [(0.0, 0.27), (0.74, 0.27), (0.90, 0.49), (0.91, 0.87), (0.82, 1.01), (0.62, 1.38), (0.0, 1.41)]),
        (0.84,  [(0.0, 0.28), (0.76, 0.28), (0.92, 0.49), (0.93, 0.86), (0.84, 0.96), (0.56, 0.97), (0.0, 0.99)]),
        (1.30,  [(0.0, 0.29), (0.78, 0.29), (0.96, 0.50), (0.96, 0.84), (0.85, 0.93), (0.52, 0.94), (0.0, 0.96)]),
        (1.88,  [(0.0, 0.32), (0.72, 0.32), (0.88, 0.48), (0.89, 0.78), (0.80, 0.87), (0.48, 0.88), (0.0, 0.90)]),
        (2.08,  [(0.0, 0.36), (0.62, 0.36), (0.76, 0.48), (0.78, 0.72), (0.70, 0.80), (0.42, 0.81), (0.0, 0.82)]),
    ]
    body = build_lofted_shell('rally_body', stations, mats['paint'], bevel_width=0.016, sharp_angle_deg=34.0)
    for sx in (-1.0, 1.0):
        carve_wheel_arch(body, half_wb, sx * 0.96, rw + 0.02, rw + 0.068, cut_depth=0.45)
        carve_wheel_arch(body, -half_wb, sx * 0.96, rw + 0.02, rw + 0.072, cut_depth=0.46)

    parts: List[bpy.types.Object] = [
        body,
        build_beveled_box('chassis_pan', (1.42, 3.62, 0.12), (0.0, 0.0, 0.27), mats['gunmetal']),
    ]
    # Box-flared widebody lips + crimson rally mudflaps behind all 4 wheels!
    for sx, side in ((-1.0, 'l'), (1.0, 'r')):
        parts.extend(build_fender_flare(f'rf_{side}', half_wb, sx * 0.90, rw + 0.02, rw + 0.066, rw + 0.148, 0.10, sx,
                                        mats['paint_secondary'], mats['interior'], mats['gunmetal']))
        parts.extend(build_fender_flare(f'rr_{side}', -half_wb, sx * 0.90, rw + 0.02, rw + 0.070, rw + 0.152, 0.11, sx,
                                        mats['paint_secondary'], mats['interior'], mats['gunmetal']))
        # Rally mudflaps
        for yf in (half_wb - rw - 0.08, -half_wb - rw - 0.08):
            parts.append(build_beveled_box(f'flap_{side}_{yf:.1f}', (0.29, 0.018, 0.28),
                                           (sx * 0.80, yf, 0.24), mats['caliper'], rot_deg=(-8.0, 0.0, 0.0), bevel_width=0.004))
        # Side intake vents + white rally livery stripe
        parts.append(build_beveled_box(f'livery_{side}', (0.025, 3.2, 0.18), (sx * 0.93, -0.05, 0.62),
                                       mats['paint_secondary'], bevel_width=0.004))

    # Recessed windshield, side glass, rear hatch window
    ws_bm = bmesh.new()
    ws_bm.faces.new([ws_bm.verts.new((-0.66, 0.80, 0.98)), ws_bm.verts.new((0.66, 0.80, 0.98)),
                     ws_bm.verts.new((0.56, 0.30, 1.38)), ws_bm.verts.new((-0.56, 0.30, 1.38))])
    bmesh.ops.solidify(ws_bm, geom=list(ws_bm.faces), thickness=0.024)
    parts.append(create_mesh_object('ws_glass', ws_bm, mats['glass']))
    for sx in (-1.0, 1.0):
        sb = bmesh.new()
        vs = [sb.verts.new((sx * 0.82, 0.68, 0.98)), sb.verts.new((sx * 0.80, -1.42, 1.06)),
              sb.verts.new((sx * 0.63, -1.38, 1.39)), sb.verts.new((sx * 0.61, 0.26, 1.37))]
        sb.faces.new(vs if sx > 0 else list(reversed(vs)))
        bmesh.ops.solidify(sb, geom=list(sb.faces), thickness=0.018)
        parts.append(create_mesh_object(f'sg_{sx}', sb, mats['glass']))
        # A-pillar snorkel intake on right side
        if sx > 0:
            parts.append(build_tube('snorkel', [(0.86, 1.18, 0.92), (0.88, 0.82, 1.02), (0.68, 0.32, 1.46)],
                                    0.044, mats['gunmetal'], bevel_res=4))

    # Signature Group-B Quad Round Rally Fog Pod across hood lip!
    parts.append(build_beveled_box('fog_pod_base', (1.16, 0.22, 0.14), (0.0, 1.88, 0.92),
                                   mats['paint_secondary'], bevel_width=0.025))
    for fx in (-0.42, -0.14, 0.14, 0.42):
        parts.append(build_round_headlight(f'fog_{fx}', (fx, 2.00, 0.93), 0.088, mats, guard=True))
    # Main headlights + bash skid plate + tow hooks
    for sx in (-1.0, 1.0):
        parts.append(build_round_headlight(f'hl_{sx}', (sx * 0.62, 2.04, 0.66), 0.082, mats, guard=True))
        parts.append(build_round_headlight(f'tl_{sx}', (sx * 0.64, -2.06, 0.78), 0.068, mats,
                                           mat_lens=mats['taillight'], guard=False, rot_deg=(0.0, 0.0, 180.0)))
    parts.append(build_beveled_box('bash_plate', (1.42, 0.34, 0.046), (0.0, 2.02, 0.34),
                                   mats['chrome'], rot_deg=(28.0, 0.0, 0.0), bevel_width=0.012))
    parts.append(build_bullbar_spikes('rally_bar', 2.09, 0.70, 0.38, 0.74, mats, spike_count=3, curve_back=0.20,
                                      mat_bar=mats['gunmetal']))

    # Roof Rack + Spare Tire + Jerry Can + Tall Roof Rally Wing!
    parts.append(build_tube('rack', [(-0.56, 0.18, 1.50), (0.56, 0.18, 1.50), (0.56, -1.28, 1.50), (-0.56, -1.28, 1.50)],
                            0.020, mats['gunmetal'], curve_type='POLY', closed=True))
    parts.append(build_lathe_object('roof_spare', [(0.19, -0.11), (0.34, -0.12), (0.36, 0.0), (0.34, 0.12), (0.19, 0.11)],
                                    22, mats['rubber'], axis='Z', loc=(-0.10, -0.58, 1.63)))
    parts.append(build_lathe_object('roof_spare_rim', [(0.04, -0.09), (0.20, -0.09), (0.20, 0.09), (0.04, 0.09)],
                                    16, mats['paint_secondary'], axis='Z', loc=(-0.10, -0.58, 1.63)))
    parts.append(build_jerry_can('roof_can', (0.38, -0.45, 1.62), (0.0, 90.0, 0.0), 0.78, mats, mat_can=mats['caliper']))

    # Steep twin-tier WRC/Group-B roof spoiler wing
    parts.append(build_beveled_box('wing_main', (1.58, 0.34, 0.045), (0.0, -1.96, 1.54),
                                   mats['paint_secondary'], rot_deg=(-18.0, 0.0, 0.0), bevel_width=0.012))
    for sx in (-0.76, 0.76):
        parts.append(build_extruded_plate(f'w_end_{sx}',
                                          [(-1.74, 1.38), (-2.12, 1.64), (-2.12, 1.38), (-1.78, 1.34)],
                                          0.028, mats['paint'], axis='X', offset=sx, bevel_width=0.004))
    # Rear twin titanium exhaust tips
    for sx in (-0.42, 0.42):
        parts.append(build_lathe_object(f'ex_{sx}', [(0.04, -0.08), (0.064, 0.14), (0.052, 0.14)],
                                        14, mats['chrome'], axis='Y', loc=(sx, -2.04, 0.34)))

    # Whip antenna
    parts.append(build_tube('whip', [(-0.56, -1.26, 1.50), (-0.58, -1.36, 2.24)], 0.010, mats['gunmetal']))

    join_objects(parts, 'body_main')

    for wn, bn, hloc, ss in [
        ('wheel_fl', 'brake_fl', (-half_tw, half_wb, rw), -1.0),
        ('wheel_fr', 'brake_fr', (half_tw, half_wb, rw), 1.0),
        ('wheel_rl', 'brake_rl', (-half_tw, -half_wb, rw), -1.0),
        ('wheel_rr', 'brake_rr', (half_tw, -half_wb, rw), 1.0),
    ]:
        build_wheel_assembly(wn, bn, hloc, rw, ww, ss, mats, style='rally', rim_ratio=0.60, spoke_count=6, hub_spike=False)

    add_empty('flag_anchor', (-0.58, -1.36, 2.22))
    add_empty('nitro_l', (-0.42, -2.14, 0.34))
    add_empty('nitro_r', (0.42, -2.14, 0.34))
    return {'id': 'euro_rally_scrapper', 'dims': (L, W, H)}
