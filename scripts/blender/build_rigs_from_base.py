"""
SCORCHLINE — Master CC0 Base-Car Rigging, Optimization & Mad-Max Kitbash Pipeline (Blender 4.2.16).

Imports all 8 verified sculpted CC0 1.0 PBR GLBs from `public/assets/models/base_cars/*.glb`,
and outputs lean, articulated, game-ready binary GLB v2 rigs in `public/assets/models/rigs/*.glb`
plus `public/assets/models/rigs/manifest.json`.

Coordinate Contract (exported via `export_yup=True`):
  - Internal Blender: RH Z-Up, +Y Forward, +X Right
  - Exported glTF/Three.js: RH Y-Up, -Z Forward, +X Right, tires resting cleanly at Y = 0.0
"""

from __future__ import annotations

import json
import math
import os
import struct
import sys
import tempfile
from typing import Dict, List, Optional, Sequence, Tuple

import bmesh
import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from rig_common import (
    add_empty,
    build_beveled_box,
    build_exhaust_stack,
    build_fuel_drum,
    build_lathe_object,
    build_round_headlight,
    build_supercharger_blower,
    build_tube,
    create_materials,
    create_mesh_object,
    finalize_smooth_normals,
    join_objects,
    reset_scene,
)


# Target physical dimensions & scale policy per vehicle (preserving sculpted silhouettes!)
# Using length-driven uniform scaling unless a boxy SUV/truck would blow past realistic width/height.
RIG_CONFIGS: Dict[str, Dict[str, object]] = {
    'interceptor_v8': {
        'target_l': 4.68, 'max_w': 2.18, 'max_h': 2.05, 'decimate': 0.65,
        'kitbash': 'interceptor', 'wheel_r_cap': 0.42,
    },
    'dune_ripper': {
        'target_l': 4.10, 'max_w': 2.26, 'max_h': 1.85, 'decimate': 0.65,
        'kitbash': 'dune', 'wheel_r_cap': 0.46,
    },
    'twin_axle_muscle': {
        'target_l': 4.88, 'max_w': 2.24, 'max_h': 1.98, 'decimate': 0.65,
        'kitbash': 'rat_rod', 'wheel_r_cap': 0.43,
    },
    'euro_rally_scrapper': {
        'target_l': 4.24, 'max_w': 2.06, 'max_h': 1.78, 'decimate': 0.65,
        'kitbash': 'rally', 'wheel_r_cap': 0.38,
    },
    'war_hauler': {
        'target_l': 6.18, 'max_w': 2.54, 'max_h': 3.18, 'decimate': 0.62,
        'kitbash': 'hauler', 'wheel_r_cap': 0.52,
    },
    'autobahn_interceptor': {
        'target_l': 4.76, 'max_w': 2.16, 'max_h': 1.38, 'decimate': 0.65,
        'kitbash': 'autobahn', 'wheel_r_cap': 0.37,
    },
    'kala_bhairav': {
        'target_l': 4.82, 'max_w': 2.28, 'max_h': 2.38, 'decimate': 0.62,
        'kitbash': 'kala', 'wheel_r_cap': 0.48,
    },
    'wasteland_behemoth': {
        'target_l': 6.72, 'max_w': 2.66, 'max_h': 3.15, 'decimate': 0.62,
        'kitbash': 'behemoth', 'wheel_r_cap': 0.56,
    },
}


# ---------------------------------------------------------------------------
# PBR Texture Downscale & Clean Embedding (2048px -> 1024px JPEG Q84!)
# ---------------------------------------------------------------------------

def optimize_embedded_textures(max_res: int = 1024, jpeg_quality: int = 84) -> None:
    """Downscale 2K embedded PBR maps to crisp 1024px JPEGs so all 8 GLBs stay lean (<12 MB)."""
    tmp_dir = tempfile.mkdtemp(prefix='scorch_tex_')
    orig_quality = bpy.context.scene.render.image_settings.quality
    orig_fmt = bpy.context.scene.render.image_settings.file_format
    try:
        for img in list(bpy.data.images):
            if img.size[0] == 0 or img.size[1] == 0:
                continue
            w, h = img.size[0], img.size[1]
            # Scale down oversized textures keeping aspect ratio
            if max(w, h) > max_res:
                scale = max_res / float(max(w, h))
                nw = max(64, int(round(w * scale)))
                nh = max(64, int(round(h * scale)))
                img.scale(nw, nh)
            # Re-pack cleanly as JPEG (keeps normals sharp at Q88, diffuse/ORM at Q82!)
            nm_l = img.name.lower()
            is_data = ('norm' in nm_l) or ('orm' in nm_l) or ('rough' in nm_l) or ('metal' in nm_l)
            is_normal = 'norm' in nm_l
            orig_cs = img.colorspace_settings.name
            out_path = os.path.join(tmp_dir, f'{img.name}.jpg')
            if img.packed_file is not None:
                img.unpack(method='REMOVE')
            img.filepath_raw = out_path
            img.file_format = 'JPEG'
            bpy.context.scene.render.image_settings.file_format = 'JPEG'
            bpy.context.scene.render.image_settings.quality = 88 if is_normal else jpeg_quality
            try:
                img.save()
            except Exception as exc:
                print(f'  [WARN] img.save({img.name}): {exc}')
            if os.path.exists(out_path) and os.path.getsize(out_path) > 512:
                img.filepath = out_path
                img.reload()
                img.colorspace_settings.name = 'Non-Color' if is_data else orig_cs
                img.pack()
    finally:
        bpy.context.scene.render.image_settings.file_format = orig_fmt
        bpy.context.scene.render.image_settings.quality = orig_quality


def apply_material_polish(obj: bpy.types.Object) -> None:
    """Keep baked PBR maps intact while ensuring crisp realistic metal/roughness settings."""
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        mat.name = 'mat_base_pbr'
        nt = mat.node_tree
        bsdf = nt.nodes.get('Principled BSDF')
        if bsdf and 'Coat Weight' in bsdf.inputs:
            bsdf.inputs['Coat Weight'].default_value = 0.08
            bsdf.inputs['Coat Roughness'].default_value = 0.36


# ---------------------------------------------------------------------------
# Smart Axle Detection & Clean Wheel Separation (Zero Torn Fenders!)
# ---------------------------------------------------------------------------

def detect_axles_and_radii(obj: bpy.types.Object, r_cap: float = 0.56) -> Tuple[List[float], List[float], float]:
    """Detect axle Y coordinates (front->rear or sorted ascending Y), estimated wheel radii, and outer X."""
    verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    zmin = min(v.z for v in verts)
    zmax = max(v.z for v in verts)
    h = zmax - zmin
    low = [v for v in verts if v.z < zmin + h * 0.045]
    # Histogram Y buckets (0.09 m scaled)
    bucket_w = 0.08
    hist: Dict[int, List[Vector]] = {}
    for v in low:
        if abs(v.x) < 0.15:
            continue
        k = int(round(v.y / bucket_w))
        hist.setdefault(k, []).append(v)

    keys = sorted(hist.keys())
    groups: List[List[Vector]] = []
    for k in keys:
        if not groups:
            groups.append(list(hist[k]))
        else:
            prev_y = sum(p.y for p in groups[-1]) / len(groups[-1])
            cur_y = sum(p.y for p in hist[k]) / len(hist[k])
            if cur_y - prev_y < 0.42:
                groups[-1].extend(hist[k])
            else:
                groups.append(list(hist[k]))

    # Keep only real wheel clusters (>= 12 vertices)
    axle_ys: List[float] = []
    axle_radii: List[float] = []
    max_x_abs = 0.0
    for g in groups:
        if len(g) < 12:
            continue
        # Only count left side for symmetric peak
        left_g = [p for p in g if p.x < 0]
        right_g = [p for p in g if p.x > 0]
        if len(left_g) < 5 or len(right_g) < 5:
            continue
        ay = sum(p.y for p in g) / len(g)
        axle_ys.append(ay)
        lx_min = min(p.x for p in left_g)
        rx_max = max(p.x for p in right_g)
        max_x_abs = max(max_x_abs, abs(lx_min), abs(rx_max))

        # Estimate wheel radius from tire outer side face vertical extent!
        # Select outer tire sidewall slice near x_min and check max contiguous Z below wheel-well gap.
        outer_slice = [
            v for v in verts
            if abs(v.y - ay) < 0.12 and v.x < lx_min + 0.16 and v.z < zmin + h * 0.62
        ]
        # Scan upward in 0.03m Z bins from zmin until hitting empty arch gap (or peak of tire)
        max_tire_z = zmin + 0.72
        z_bins: Dict[int, int] = {}
        for v in outer_slice:
            zb = int((v.z - zmin) / 0.04)
            z_bins[zb] = z_bins.get(zb, 0) + 1
        # Tire diameter typically 0.58–1.25 m; find wheel center z from max width in Y around axle!
        best_r = 0.36
        best_span = 0.0
        for zb in sorted(z_bins.keys()):
            zc = zmin + (zb + 0.5) * 0.04
            if zc < zmin + 0.24 or zc > zmin + 0.68:
                continue
            band = [v.y for v in verts if abs(v.z - zc) < 0.035 and v.x < lx_min + 0.22 and abs(v.y - ay) < 0.65]
            if len(band) >= 4:
                span_front = max(band) - ay
                span_back = ay - min(band)
                sym_r = min(span_front, span_back)
                if 0.22 <= sym_r <= 0.62 and sym_r > best_span * 0.96:
                    # Prefer height closest to sym_r (true circle center: zc ≈ sym_r!)
                    if abs(zc - sym_r) < 0.12:
                        best_span = sym_r
                        best_r = (zc + sym_r) * 0.5
        axle_radii.append(max(0.28, min(r_cap, best_r)))

    # Sort descending Y (+Y Blender is FRONT -> axle[0] is front steer!)
    paired = sorted(zip(axle_ys, axle_radii), key=lambda pair: -pair[0])
    return [p[0] for p in paired], [p[1] for p in paired], max_x_abs


def separate_wheels_cleanly(
    body_obj: bpy.types.Object,
    axle_ys: List[float],
    axle_radii: List[float],
    max_x_abs: float,
    rig_id: str,
) -> Tuple[List[bpy.types.Object], List[Dict[str, object]]]:
    """Extract cylindrical wheel chunks cleanly into separate origin-centered objects.

    Each face is assigned to a wheel if ALL its vertices lie inside the tight tire cylinder
    `(dy^2 + dz^2) <= (r * 1.03)^2` AND `|x| >= x_inner_cut` — guaranteeing crisp tires with
    zero ripped fender arches or hood corners!
    """
    me = body_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    mw = body_obj.matrix_world

    # Determine inner X cut threshold: wheels sit on outer ~28% of each side (buggies have wider inset!)
    inner_ratio = 0.42 if rig_id == 'dune_ripper' else (0.58 if rig_id in ('war_hauler', 'wasteland_behemoth') else 0.65)
    x_cut_abs = max_x_abs * inner_ratio

    # Build wheel specs: front axle -> fl/fr, rear axle 1 -> rl/rr, rear axle 2 -> rl2/rr2
    wheel_defs = []
    for ai, (ay, r_est) in enumerate(zip(axle_ys, axle_radii)):
        if ai == 0:
            names = ('wheel_fl', 'wheel_fr')
        elif ai == 1:
            names = ('wheel_rl', 'wheel_rr')
        else:
            names = ('wheel_rl2', 'wheel_rr2')
        for side_idx, sx in enumerate((-1.0, 1.0)):
            wheel_defs.append({
                'name': names[side_idx],
                'sx': sx,
                'ay': ay,
                'az': r_est,
                'r_cut': r_est * 1.015,
                'x_cut': sx * x_cut_abs,
                'r_est': r_est,
                'faces': [],
            })

    # Assign faces that sit strictly inside a single wheel cylinder
    for f in bm.faces:
        coords = [mw @ v.co for v in f.verts]
        cx = sum(c.x for c in coords) / len(coords)
        cy = sum(c.y for c in coords) / len(coords)
        cz = sum(c.z for c in coords) / len(coords)
        if cz > 1.25:
            continue
        matched = None
        for wd in wheel_defs:
            if wd['sx'] * cx < abs(wd['x_cut']):
                continue
            # Ensure every vertex sits comfortably inside the wheel cylinder + below fender arch crown
            inside = True
            for c in coords:
                if wd['sx'] * c.x < abs(wd['x_cut']) - 0.04:
                    inside = False
                    break
                dy = c.y - wd['ay']
                dz = c.z - wd['az']
                if dy * dy + dz * dz > wd['r_cut'] * wd['r_cut']:
                    inside = False
                    break
                # Hard guard so tall truck fenders aren't sliced
                if c.z > wd['az'] + wd['r_est'] * 1.02:
                    inside = False
                    break
            if inside:
                matched = wd
                break
        if matched is not None:
            matched['faces'].append(f)

    # Create separate mesh objects for each wheel cleanly preserving UVs, materials, and normals!
    wheel_objs: List[bpy.types.Object] = []
    wheel_meta: List[Dict[str, object]] = []
    faces_to_remove = []

    for wd in wheel_defs:
        wfaces = wd['faces']
        if len(wfaces) < 25:
            print(f"  [WARN] {rig_id}/{wd['name']}: only {len(wfaces)} wheel faces extracted; widening search skipped")
            continue
        # Compute exact bounding box center of extracted wheel vertices!
        w_pts = []
        seen_v = set()
        for f in wfaces:
            for v in f.verts:
                if v.index not in seen_v:
                    seen_v.add(v.index)
                    w_pts.append(mw @ v.co)
        hub_x = (min(p.x for p in w_pts) + max(p.x for p in w_pts)) * 0.5
        hub_y = wd['ay']
        min_z = min(p.z for p in w_pts)
        max_z = max(p.z for p in w_pts)
        hub_z = (min_z + max_z) * 0.5
        true_r = (max_z - min_z) * 0.5

        # Duplicate faces into a brand-new BMesh preserving UVMap!
        sub_bm = bmesh.new()
        uv_src = bm.loops.layers.uv.active
        uv_dst = sub_bm.loops.layers.uv.new(uv_src.name if uv_src else 'UVMap') if uv_src else None
        v_map: Dict[int, bmesh.types.BMVert] = {}
        for f in wfaces:
            new_vs = []
            for v in f.verts:
                nv = v_map.get(v.index)
                if nv is None:
                    wp = mw @ v.co
                    nv = sub_bm.verts.new((wp.x - hub_x, wp.y - hub_y, wp.z - hub_z))
                    v_map[v.index] = nv
                new_vs.append(nv)
            try:
                nf = sub_bm.faces.new(new_vs)
                nf.smooth = f.smooth
                nf.material_index = f.material_index
                if uv_src and uv_dst:
                    for ls, ld in zip(f.loops, nf.loops):
                        ld[uv_dst].uv = ls[uv_src].uv.copy()
            except ValueError:
                pass
        bmesh.ops.recalc_face_normals(sub_bm, faces=sub_bm.faces)
        w_me = bpy.data.meshes.new(wd['name'])
        sub_bm.to_mesh(w_me)
        sub_bm.free()
        for slot in body_obj.material_slots:
            w_me.materials.append(slot.material)
        w_obj = bpy.data.objects.new(wd['name'], w_me)
        w_obj.location = Vector((hub_x, hub_y, hub_z))
        bpy.context.scene.collection.objects.link(w_obj)
        wheel_objs.append(w_obj)
        wheel_meta.append({
            'name': wd['name'],
            'hub_blender': (round(hub_x, 4), round(hub_y, 4), round(hub_z, 4)),
            'radius': round(true_r, 4),
            'faces': len(wfaces),
        })
        faces_to_remove.extend(wfaces)

    # Delete extracted wheel faces from body mesh cleanly
    if faces_to_remove:
        bmesh.ops.delete(bm, geom=list(set(faces_to_remove)), context='FACES')
    bm.to_mesh(me)
    bm.free()
    me.update()
    return wheel_objs, wheel_meta


# ---------------------------------------------------------------------------
# Hero Mad-Max Kitbash Attachments (blends cleanly w/ baked CC0 PBR bodies!)
# ---------------------------------------------------------------------------

def add_kitbash_for_rig(rig_id: str, kit_type: str, bbox_min: Vector, bbox_max: Vector) -> Tuple[bool, List[bpy.types.Object]]:
    """Attach signature Mad-Max weapons, exhausts, blowers, tusks, plows & anchors."""
    mats = create_materials(
        paint_color=(0.14, 0.13, 0.12),
        secondary_color=(0.28, 0.11, 0.05),
    )
    # Match weathered burnt iron/steel PBR tone of the base CC0 cars (NOT bright salmon-orange!)
    bsdf_r = mats['armor_rust'].node_tree.nodes.get('Principled BSDF')
    if bsdf_r:
        bsdf_r.inputs['Base Color'].default_value = (0.165, 0.088, 0.055, 1.0)
        bsdf_r.inputs['Metallic'].default_value = 0.60
        bsdf_r.inputs['Roughness'].default_value = 0.72
    bsdf_c = mats['chrome'].node_tree.nodes.get('Principled BSDF')
    if bsdf_c:
        bsdf_c.inputs['Base Color'].default_value = (0.76, 0.78, 0.80, 1.0)
        bsdf_c.inputs['Roughness'].default_value = 0.18
    # Give furnace grille its own glowing semantic material name (`mat_furnace`)
    mat_furnace = mats['exhaust_glow'].copy()
    mat_furnace.name = 'mat_furnace'

    W = bbox_max.x - bbox_min.x
    L = bbox_max.y - bbox_min.y
    H = bbox_max.z - bbox_min.z
    half_w = W * 0.5
    y_front = bbox_max.y
    y_rear = bbox_min.y
    parts: List[bpy.types.Object] = []
    has_pulley = False

    def roof_z_at(y_frac: float = 0.0, half_x: float = 0.35) -> float:
        return H * y_frac

    # Helper to probe exact body surface Z height at (x, y) via direct vertex query!
    body_obj = bpy.data.objects.get('body')
    body_vs = [body_obj.matrix_world @ v.co for v in body_obj.data.vertices] if body_obj else []

    def surface_z(tx: float, ty: float, rad: float = 0.22) -> float:
        cand = [v.z for v in body_vs if abs(v.x - tx) <= rad and abs(v.y - ty) <= rad]
        return max(cand) if cand else H * 0.55

    def front_y_at(z_min_f: float, z_max_f: float, x_lim: float = 0.55) -> float:
        cand = [v.y for v in body_vs if z_min_f <= v.z <= z_max_f and abs(v.x) <= x_lim]
        return max(cand) if cand else y_front

    def rear_y_at(z_min_r: float, z_max_r: float, x_lim: float = 0.55) -> float:
        cand = [v.y for v in body_vs if z_min_r <= v.z <= z_max_r and abs(v.x) <= x_lim]
        return min(cand) if cand else y_rear

    if kit_type == 'interceptor':
        # Gleaming ribbed chrome Weiand supercharger blower bursting cleanly out of the front hood!
        hood_y = L * 0.23
        hood_z = surface_z(0.0, hood_y, 0.24)
        b_parts, _ = build_supercharger_blower('v8_blower', (0.0, hood_y, hood_z - 0.18), 0.72, mats, dual_carb=False)
        parts.extend(b_parts)
        has_pulley = True
        # Dual chrome side-exit exhaust pipes tucked snugly along rocker skirts
        for sx in (-1.0, 1.0):
            side_x = half_w * 0.88 * sx
            parts.append(build_tube(
                f'side_ex_{sx}',
                [(side_x * 0.84, 0.38, 0.30), (side_x * 0.99, 0.24, 0.29),
                 (side_x * 0.99, -0.58, 0.29)],
                0.036, mats['chrome'], bevel_res=4,
            ))
        # Twin rear nitro nozzle rings (facing backward -Y!)
        ry = rear_y_at(0.28, 0.65, 0.65)
        for sx in (-1.0, 1.0):
            parts.append(build_lathe_object(f'noz_{sx}', [(0.044, -0.10), (0.072, 0.02), (0.060, 0.02)],
                                            14, mats['chrome'], axis='Y', loc=(sx * 0.42, ry - 0.02, 0.36)))
        # Rear corner antenna whip + flag anchor
        ant_x, ant_y = -half_w * 0.66, y_rear + 0.22
        ant_z = surface_z(ant_x, ant_y, 0.22)
        parts.append(build_tube('whip', [(ant_x, ant_y, ant_z - 0.04), (ant_x - 0.02, ant_y - 0.10, ant_z + 1.02)],
                                0.011, mats['gunmetal']))
        add_empty('flag_anchor', (ant_x - 0.02, ant_y - 0.10, ant_z + 1.00))
        add_empty('nitro_l', (-0.42, ry - 0.14, 0.36))
        add_empty('nitro_r', (0.42, ry - 0.14, 0.36))

    elif kit_type == 'kala':
        # Iconic sweeping hammered-brass bull-horn tusks mounted onto the 4x4 front bull-bar!
        fy = front_y_at(0.55, 1.25, 0.68)
        bar_z = 0.88
        parts.append(build_lathe_object('tusk_bar', [(0.042, -half_w * 0.64), (0.066, -half_w * 0.58),
                                                     (0.066, half_w * 0.58), (0.042, half_w * 0.64)],
                                        16, mats['trim_gold'], axis='X', loc=(0.0, fy + 0.04, bar_z)))
        for rx in (-0.48, -0.22, 0.0, 0.22, 0.48):
            parts.append(build_lathe_object(f'tcol_{rx}', [(0.066, rx - 0.020), (0.088, rx - 0.016),
                                                           (0.088, rx + 0.016), (0.066, rx + 0.020)],
                                            14, mats['armor_rust'], axis='X', loc=(0.0, fy + 0.04, bar_z)))
        for sx in (-1.0, 1.0):
            # Curved tapered bull horn sweeping outward, forward & UP!
            horn_bm = bmesh.new()
            n_st, n_sg = 16, 12
            prev = None
            for st in range(n_st + 1):
                t = st / n_st
                hx = sx * (half_w * 0.58 + 0.30 * math.sin(t * math.pi * 0.65))
                hy = fy + 0.04 + 0.36 * math.sin(t * math.pi * 0.58)
                hz = bar_z + 0.54 * (t ** 1.55)
                rad = 0.070 * ((1.0 - t) ** 0.72) + 0.010
                t2 = min(1.0, t + 0.02)
                tang = Vector((
                    sx * (half_w * 0.58 + 0.30 * math.sin(t2 * math.pi * 0.65)) - hx,
                    fy + 0.04 + 0.36 * math.sin(t2 * math.pi * 0.58) - hy,
                    bar_z + 0.54 * (t2 ** 1.55) - hz,
                ))
                tang = tang.normalized() if tang.length > 1e-5 else Vector((0.0, 0.2, 1.0)).normalized()
                ref = Vector((0.0, 1.0, 0.0)) if abs(tang.y) < 0.85 else Vector((1.0, 0.0, 0.0))
                u = tang.cross(ref).normalized()
                v = tang.cross(u).normalized()
                ring = [horn_bm.verts.new(Vector((hx, hy, hz)) + u * (math.cos(2 * math.pi * k / n_sg) * rad)
                                          + v * (math.sin(2 * math.pi * k / n_sg) * rad)) for k in range(n_sg)]
                if prev is not None:
                    for k in range(n_sg):
                        kn = (k + 1) % n_sg
                        horn_bm.faces.new((prev[k], prev[kn], ring[kn], ring[k]))
                prev = ring
            horn_bm.faces.new(prev)
            horn_obj = create_mesh_object(f'brass_horn_{sx}', horn_bm, mats['trim_gold'])
            finalize_smooth_normals(horn_obj, 48.0)
            parts.append(horn_obj)
            # Brass geometric side molding trim rail hugging doors tightly
            parts.append(build_beveled_box(f'gold_trim_{sx}', (0.032, L * 0.62, 0.042),
                                           (sx * (half_w * 0.87), -0.05, H * 0.50), mats['trim_gold'], bevel_width=0.006))
            # Tall heat-shielded vertical diesel exhaust stacks behind cab doors!
            parts.append(build_exhaust_stack(f'kstack_{sx}', (sx * (half_w * 0.88), -L * 0.14, 0.78),
                                             H * 0.68, 0.052, sx, mats))
        # Subtle amber roof strobe accents on front edge of roof rack
        rz_rack = surface_z(0.0, L * 0.12, 0.35)
        for lx in (-0.42, -0.14, 0.14, 0.42):
            parts.append(build_beveled_box(f'kstrobe_{lx}', (0.14, 0.05, 0.04), (lx, L * 0.18, rz_rack - 0.05),
                                           mats['beacon'], bevel_width=0.006))
        ry = rear_y_at(0.35, 0.90, 0.65)
        for sx in (-1.0, 1.0):
            parts.append(build_lathe_object(f'noz_{sx}', [(0.044, -0.10), (0.076, 0.02), (0.064, 0.02)],
                                            14, mats['chrome'], axis='Y', loc=(sx * 0.50, ry - 0.02, 0.52)))
        add_empty('flag_anchor', (-half_w * 0.94, -L * 0.16, 0.78 + H * 0.68))
        add_empty('nitro_l', (-0.50, ry - 0.14, 0.52))
        add_empty('nitro_r', (0.50, ry - 0.14, 0.52))

    elif kit_type == 'hauler':
        # Heavy V-split dark-steel cowcatcher wedge plow + twin vertical exhaust stacks w/ rain flaps!
        fy = front_y_at(0.42, 1.45, 0.85)
        for sx in (-1.0, 1.0):
            parts.append(build_beveled_box(
                f'plow_{sx}', (half_w * 0.90, 0.12, 0.74),
                (sx * half_w * 0.40, fy + 0.12, 0.58), mats['armor_rust'],
                rot_deg=(24.0, 0.0, -sx * 24.0), bevel_width=0.018,
            ))
            for gx in (0.26, 0.58):
                parts.append(build_beveled_box(
                    f'prib_{sx}_{gx}', (0.052, 0.20, 0.64),
                    (sx * gx, fy + 0.20 - gx * 0.32, 0.55), mats['gunmetal'],
                    rot_deg=(24.0, 0.0, -sx * 24.0), bevel_width=0.008,
                ))
            parts.append(build_exhaust_stack(f'hstack_{sx}', (sx * (half_w * 0.86), L * 0.06, 0.96),
                                             H * 0.68, 0.068, sx, mats))
        ry = rear_y_at(0.45, 1.10, 0.75)
        for sx in (-1.0, 1.0):
            parts.append(build_lathe_object(f'noz_{sx}', [(0.052, -0.10), (0.088, 0.02), (0.074, 0.02)],
                                            14, mats['chrome'], axis='Y', loc=(sx * 0.56, ry - 0.04, 0.62)))
        add_empty('flag_anchor', (-half_w * 0.92, L * 0.02, 0.96 + H * 0.68))
        add_empty('nitro_l', (-0.56, ry - 0.16, 0.62))
        add_empty('nitro_r', (0.56, ry - 0.16, 0.62))

    elif kit_type == 'behemoth':
        # Colossal curved serrated bulldozer blade + glowing furnace grille + side flame braziers!
        fy = front_y_at(0.45, 1.85, 0.95)
        blade_w = max(2.44, W * 1.08)
        b_bm = bmesh.new()
        c_pts = [(0.16, 0.24), (0.0, 0.48), (-0.09, 0.78), (-0.04, 1.06), (0.14, 1.26)]
        rings = []
        for xs in (-blade_w * 0.5, -0.5, 0.0, 0.5, blade_w * 0.5):
            y_off = fy + 0.16 - abs(xs) * 0.14
            rings.append([b_bm.verts.new((xs, y_off + py, pz)) for py, pz in c_pts])
        for i in range(len(rings) - 1):
            for j in range(len(c_pts) - 1):
                b_bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]))
        bmesh.ops.solidify(b_bm, geom=list(b_bm.faces), thickness=0.09)
        bl_obj = create_mesh_object('dozer_blade', b_bm, mats['armor_rust'])
        finalize_smooth_normals(bl_obj, 36.0)
        parts.append(bl_obj)
        t_bm = bmesh.new()
        for i in range(9):
            tx = -blade_w * 0.44 + i * (blade_w * 0.88 / 8.0)
            ty = fy + 0.34 - abs(tx) * 0.14
            m_t = Matrix.Translation((tx, ty, 0.24)) @ Matrix.Rotation(math.radians(-78.0), 4, 'X')
            bmesh.ops.create_cone(t_bm, cap_ends=True, cap_tris=False, segments=4,
                                  radius1=0.068, radius2=0.008, depth=0.32, matrix=m_t)
        parts.append(create_mesh_object('dozer_teeth', t_bm, mats['chrome']))
        # Menacing glowing furnace grille core nestled inside tall semi grille!
        parts.append(build_beveled_box('furnace_glow', (0.68, 0.08, 0.68), (0.0, fy + 0.02, 1.32),
                                       mat_furnace, bevel_width=0.01))
        for gx in (-0.26, -0.13, 0.0, 0.13, 0.26):
            parts.append(build_beveled_box(f'fbar_{gx}', (0.036, 0.10, 0.72), (gx, fy + 0.06, 1.32),
                                           mats['gunmetal'], bevel_width=0.005))
        # Dual fender-top flaming steel brazier cages!
        for sx in (-1.0, 1.0):
            bx, by = sx * (half_w * 0.76), fy - 0.54
            bz = surface_z(bx, by, 0.26)
            parts.append(build_lathe_object(f'braz_{sx}', [(0.02, 0.0), (0.16, 0.0), (0.18, 0.06), (0.13, 0.08)],
                                            12, mats['armor_rust'], axis='Z', loc=(bx, by, bz - 0.02)))
            parts.append(build_lathe_object(f'bcoal_{sx}', [(0.01, 0.06), (0.12, 0.08), (0.09, 0.24), (0.02, 0.28)],
                                            10, mats['beacon'], axis='Z', loc=(bx, by, bz)))
            for k in range(6):
                ang = (2.0 * math.pi * k) / 6
                parts.append(build_tube(f'bbar_{sx}_{k}',
                                        [(bx + math.cos(ang) * 0.16, by + math.sin(ang) * 0.16, bz + 0.04),
                                         (bx + math.cos(ang) * 0.16, by + math.sin(ang) * 0.16, bz + 0.34)],
                                        0.013, mats['gunmetal'], curve_type='POLY', bevel_res=2))
            parts.append(build_exhaust_stack(f'bstack_{sx}', (sx * (half_w * 0.86), L * 0.06, 1.02),
                                             H * 0.64, 0.072, sx, mats))
        ry = rear_y_at(0.45, 1.20, 0.85)
        for sx in (-1.0, 1.0):
            parts.append(build_lathe_object(f'noz_{sx}', [(0.056, -0.10), (0.098, 0.02), (0.082, 0.02)],
                                            14, mats['chrome'], axis='Y', loc=(sx * 0.62, ry - 0.04, 0.66)))
        add_empty('flag_anchor', (-half_w * 0.92, L * 0.02, 1.02 + H * 0.64))
        add_empty('nitro_l', (-0.62, ry - 0.18, 0.66))
        add_empty('nitro_r', (0.62, ry - 0.18, 0.66))

    elif kit_type == 'rat_rod':
        # Rat-rod pickup ALREADY has chrome blower & vertical headers! Add serrated front plow + tucked bed drums!
        fy = front_y_at(0.26, 0.88, 0.68)
        for sx in (-1.0, 1.0):
            parts.append(build_beveled_box(
                f'plow_{sx}', (half_w * 0.78, 0.10, 0.44),
                (sx * half_w * 0.34, fy + 0.10, 0.38), mats['armor_rust'],
                rot_deg=(28.0, 0.0, -sx * 22.0), bevel_width=0.014,
            ))
        t_bm = bmesh.new()
        for i in range(7):
            tx = -half_w * 0.54 + i * (half_w * 1.08 / 6.0)
            m_t = Matrix.Translation((tx, fy + 0.22 - abs(tx) * 0.16, 0.24)) @ Matrix.Rotation(math.radians(-74.0), 4, 'X')
            bmesh.ops.create_cone(t_bm, cap_ends=True, cap_tris=False, segments=4,
                                  radius1=0.038, radius2=0.006, depth=0.18, matrix=m_t)
        parts.append(create_mesh_object('plow_teeth', t_bm, mats['chrome']))
        # Twin strapped steel fuel drums nestled neatly INSIDE pickup bed floor!
        bed_pts = [v.z for v in body_vs if abs(v.x) <= 0.36 and (-L * 0.36 <= v.y <= -L * 0.14)]
        bed_z = min(bed_pts) if bed_pts else 0.56
        for sx in (-1.0, 1.0):
            parts.append(build_fuel_drum(f'rdrum_{sx}', (sx * 0.28, -L * 0.26, bed_z + 0.18), (90.0, 0.0, 0.0),
                                         0.18, 0.56, mats, mat_body=mats['armor_rust'], strapped=True))
        ry = rear_y_at(0.28, 0.65, 0.65)
        for sx in (-1.0, 1.0):
            parts.append(build_lathe_object(f'noz_{sx}', [(0.044, -0.10), (0.072, 0.02), (0.060, 0.02)],
                                            14, mats['chrome'], axis='Y', loc=(sx * 0.44, ry - 0.02, 0.40)))
        ant_x, ant_y = -half_w * 0.60, y_rear + 0.18
        ant_z = surface_z(ant_x, ant_y, 0.22)
        parts.append(build_tube('whip', [(ant_x, ant_y, ant_z - 0.04), (ant_x - 0.02, ant_y - 0.10, ant_z + 1.08)],
                                0.011, mats['gunmetal']))
        add_empty('flag_anchor', (ant_x - 0.02, ant_y - 0.10, ant_z + 1.06))
        add_empty('nitro_l', (-0.44, ry - 0.14, 0.40))
        add_empty('nitro_r', (0.44, ry - 0.14, 0.40))

    else:
        # dune_ripper, euro_rally_scrapper, autobahn_interceptor — sleek rear exhaust nozzles + rear antenna whip!
        ry = rear_y_at(0.22, 0.72, 0.65)
        nz = 0.56 if kit_type == 'dune' else (0.36 if kit_type == 'rally' else 0.34)
        nx = 0.36 if kit_type == 'dune' else (0.38 if kit_type == 'rally' else 0.28)
        for sx in (-1.0, 1.0):
            parts.append(build_lathe_object(f'noz_{sx}', [(0.040, -0.10), (0.068, 0.02), (0.056, 0.02)],
                                            14, mats['chrome'], axis='Y', loc=(sx * nx, ry - 0.02, nz)))
            parts.append(build_lathe_object(f'glow_{sx}', [(0.01, -0.02), (0.046, -0.02), (0.046, 0.02), (0.01, 0.02)],
                                            12, mats['exhaust_glow'], axis='Y', loc=(sx * nx, ry - 0.09, nz)))
        ant_x = -half_w * (0.42 if kit_type == 'dune' else 0.56)
        ant_y = y_rear + 0.36
        ant_z = surface_z(ant_x, ant_y, 0.28)
        whip_h = 0.88 if kit_type == 'autobahn' else 1.02
        parts.append(build_tube('whip', [(ant_x, ant_y, ant_z - 0.04), (ant_x - 0.02, ant_y - 0.08, ant_z + whip_h)],
                                0.010, mats['gunmetal']))
        add_empty('flag_anchor', (ant_x - 0.02, ant_y - 0.08, ant_z + whip_h - 0.02))
        add_empty('nitro_l', (-nx, ry - 0.14, nz))
        add_empty('nitro_r', (nx, ry - 0.14, nz))

    return has_pulley, parts


def build_one_rig(rig_id: str, cfg: Dict[str, object], base_dir: str, out_dir: str) -> Dict[str, object]:
    reset_scene()
    src_path = os.path.join(base_dir, f'{rig_id}.glb')
    bpy.ops.import_scene.gltf(filepath=src_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    body_obj = join_objects(meshes, 'body', sharp_angle_deg=None)

    # 1. Bake imported glTF world transform (handles QUATERNION rotation_mode!) then rotate
    #    180 deg around Z on raw vertex data so ALL 8 rigs' FRONT noses sit at +Y Blender -> -Z glTF!
    body_obj.data.transform(body_obj.matrix_world)
    body_obj.matrix_world = Matrix.Identity(4)
    body_obj.rotation_mode = 'XYZ'
    body_obj.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
    body_obj.data.update()

    # 2. Scale preserving sculpted silhouette (clamped gently if boxy SUV/truck exceeds max_w/max_h)
    vs = [body_obj.matrix_world @ v.co for v in body_obj.data.vertices]
    raw_w = max(v.x for v in vs) - min(v.x for v in vs)
    raw_l = max(v.y for v in vs) - min(v.y for v in vs)
    raw_h = max(v.z for v in vs) - min(v.z for v in vs)
    s_l = float(cfg['target_l']) / raw_l
    s_w = float(cfg['max_w']) / raw_w
    s_h = float(cfg['max_h']) / raw_h
    # Uniform scale when close; gently taper up to 12% only if SUV/truck exceeds bounds significantly
    s_base = min(s_l, max(s_l * 0.84, min(s_w, s_h)))
    scale_x = min(s_w, s_base * 1.04) if raw_w * s_base > float(cfg['max_w']) else s_base
    scale_y = s_base if raw_l * s_base >= float(cfg['target_l']) * 0.90 else float(cfg['target_l']) * 0.92 / raw_l
    scale_z = min(s_h, s_base * 1.04) if raw_h * s_base > float(cfg['max_h']) else s_base
    body_obj.scale = (scale_x, scale_y, scale_z)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # 3. Ground tire bottoms EXACTLY at Z = 0.0 and center X/Y at 0.0!
    vs = [body_obj.matrix_world @ v.co for v in body_obj.data.vertices]
    cx = (min(v.x for v in vs) + max(v.x for v in vs)) * 0.5
    cy = (min(v.y for v in vs) + max(v.y for v in vs)) * 0.5
    min_z = min(v.z for v in vs)
    body_obj.data.transform(Matrix.Translation((-cx, -cy, -min_z)))
    body_obj.data.update()

    # 4. Separate wheels BEFORE decimate so tire treads & hub centers stay razor sharp!
    axle_ys, axle_radii, max_x_abs = detect_axles_and_radii(body_obj, float(cfg.get('wheel_r_cap', 0.56)))
    print(f'\n[RIG] {rig_id}: scale=({scale_x:.2f},{scale_y:.2f},{scale_z:.2f}) axles={[(round(y,3), round(r,3)) for y,r in zip(axle_ys, axle_radii)]} maxX={max_x_abs:.3f}')
    wheel_objs, wheel_meta = separate_wheels_cleanly(body_obj, axle_ys, axle_radii, max_x_abs, rig_id)
    for wm in wheel_meta:
        print(f"  wheel {wm['name']}: hub={wm['hub_blender']} r={wm['radius']} faces={wm['faces']}")

    # 5. Gentle decimation preserving UVs & silhouette (~11-13k tris total!)
    ratio = float(cfg['decimate'])
    for obj in [body_obj] + wheel_objs:
        mod = obj.modifiers.new('Decimate', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = ratio if obj is body_obj else max(0.68, ratio)
        mod.use_collapse_triangulate = False
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    apply_material_polish(body_obj)
    optimize_embedded_textures(max_res=1024, jpeg_quality=82)

    # 6. Compute exact body bbox after decimation & attach hero Mad-Max kitbash!
    vs = [body_obj.matrix_world @ v.co for v in body_obj.data.vertices]
    bmin = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    bmax = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    has_pulley, kit_parts = add_kitbash_for_rig(rig_id, str(cfg['kitbash']), bmin, bmax)

    # Keep kitbash joined separately as `kitbash` (preserves body's exact baked UV/texture & zero seam bugs!)
    if kit_parts:
        kit_obj = join_objects(kit_parts, 'kitbash')
        kit_obj.data.calc_loop_triangles()

    # 7. Export binary GLB v2 (`export_yup=True`, keeping wheel node origins intact!)
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f'{rig_id}.glb')

    bpy.ops.object.select_all(action='DESELECT')
    total_tris = 0
    for obj in bpy.context.scene.objects:
        if obj.type in ('MESH', 'EMPTY'):
            obj.select_set(True)
            if obj.type == 'MESH':
                obj.data.calc_loop_triangles()
                total_tris += len(obj.data.loop_triangles)

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=False,          # Preserve exact local wheel hub origins!
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )

    # 8. Verify exported GLB JSON header, embedded images (0 external URIs!), nodes & exact bounds
    with open(out_path, 'rb') as f:
        magic, version, length = struct.unpack('<4sII', f.read(12))
        assert magic == b'glTF' and version == 2
        clen, ctype = struct.unpack('<II', f.read(8))
        gltf = json.loads(f.read(clen).decode('utf-8'))

    ext_uris = [img['uri'] for img in gltf.get('images', []) if 'uri' in img]
    assert not ext_uris, f'{rig_id}.glb has external URIs: {ext_uris}'
    nodes_by_name = {n.get('name', ''): n for n in gltf.get('nodes', [])}
    acc = gltf.get('accessors', [])

    # Compute overall exported GLTF bbox (RH Y-Up, -Z forward!)
    gmin = [1e9, 1e9, 1e9]
    gmax = [-1e9, -1e9, -1e9]
    for n in gltf.get('nodes', []):
        if 'mesh' not in n:
            continue
        tr = n.get('translation', [0.0, 0.0, 0.0])
        for p in gltf['meshes'][n['mesh']]['primitives']:
            pi = p['attributes'].get('POSITION')
            if pi is not None and 'min' in acc[pi]:
                for k in range(3):
                    gmin[k] = min(gmin[k], acc[pi]['min'][k] + tr[k])
                    gmax[k] = max(gmax[k], acc[pi]['max'][k] + tr[k])

    wheel_nodes = sorted([nm for nm in nodes_by_name if nm.startswith('wheel_')])
    fl_tr = nodes_by_name.get('wheel_fl', {}).get('translation', [0, 0, 0])
    w_rad_est = sum(m['radius'] for m in wheel_meta) / len(wheel_meta) if wheel_meta else 0.36
    w_cy_est = sum(m['hub_blender'][2] for m in wheel_meta) / len(wheel_meta) if wheel_meta else 0.36
    size_bytes = os.path.getsize(out_path)
    print(f'[EXPORT OK] {rig_id}.glb: {size_bytes/1024:.1f} KB | {total_tris} tris | wheels={wheel_nodes} '
          f'| fl={tuple(round(v,3) for v in fl_tr)} | bboxY=({gmin[1]:.3f},{gmax[1]:.3f}) bboxZ=({gmin[2]:.3f},{gmax[2]:.3f})')

    def empty_pos(nm: str) -> Optional[List[float]]:
        if nm in nodes_by_name and 'translation' in nodes_by_name[nm]:
            return [round(v, 4) for v in nodes_by_name[nm]['translation']]
        return None

    return {
        'id': rig_id,
        'filename': f'{rig_id}.glb',
        'bytes': size_bytes,
        'tris': total_tris,
        'wheelNodes': wheel_nodes,
        'bboxMin': [round(v, 4) for v in gmin],
        'bboxMax': [round(v, 4) for v in gmax],
        'wheelRadiusEstimate': round(w_rad_est, 4),
        'wheelCenterY': round(w_cy_est, 4),
        'forwardAxis': '-Z',
        'hasBlowerPulley': has_pulley,
        'flagAnchor': empty_pos('flag_anchor'),
        'nitroAnchors': [p for p in (empty_pos('nitro_l'), empty_pos('nitro_r')) if p is not None],
    }


def main() -> None:
    repo_root = os.path.abspath(os.path.join(SCRIPT_DIR, '..', '..'))
    base_dir = os.path.join(repo_root, 'public', 'assets', 'models', 'base_cars')
    out_dir = os.path.join(repo_root, 'public', 'assets', 'models', 'rigs')

    argv = sys.argv
    requested = argv[argv.index('--') + 1:] if '--' in argv else list(RIG_CONFIGS.keys())
    entries: List[Dict[str, object]] = []
    manifest_path = os.path.join(out_dir, 'manifest.json')
    existing: Dict[str, Dict[str, object]] = {}
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
                for e in data.get('rigs', []):
                    existing[e['id']] = e
        except Exception:
            pass

    for rig_id in requested:
        info = build_one_rig(rig_id, RIG_CONFIGS[rig_id], base_dir, out_dir)
        existing[rig_id] = info

    entries = [existing[k] for k in RIG_CONFIGS.keys() if k in existing]
    total_bytes = sum(int(e['bytes']) for e in entries)
    manifest = {
        'version': 1,
        'forwardAxis': '-Z',
        'upAxis': '+Y',
        'rightAxis': '+X',
        'totalBytes': total_bytes,
        'totalMB': round(total_bytes / (1024 * 1024), 2),
        'rigs': entries,
    }
    os.makedirs(out_dir, exist_ok=True)
    with open(manifest_path, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=2)
    print(f'\n[MANIFEST] Wrote {len(entries)} rigs -> {manifest["totalMB"]:.2f} MB total ({manifest_path})')


if __name__ == '__main__':
    main()
