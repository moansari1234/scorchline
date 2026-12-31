"""
SCORCHLINE — Shared Blender 4.2.16 Automotive Geometry & Material Library.

Coordinate Convention:
  - Internal Blender space: RH Z-Up, +Y Forward, +X Right, SI meters (1 unit = 1 m).
  - Exported glTF (`export_yup=True`): RH Y-Up, -Z Forward, +X Right.
    (x_b, y_b, z_b) -> (x_b, z_b, -y_b)
  - Wheel bottom rests EXACTLY at Blender Z = 0.0 -> glTF Y = 0.0.
"""

from __future__ import annotations

import math
import os
from typing import Dict, List, Optional, Sequence, Tuple

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector


Vec3 = Tuple[float, float, float]
Pt2 = Tuple[float, float]


# ---------------------------------------------------------------------------
# Scene & Export Helpers
# ---------------------------------------------------------------------------

def reset_scene() -> None:
    """Clear all objects, meshes, curves, materials, and orphan data."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0


def ensure_collection(name: str) -> bpy.types.Collection:
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def link_obj(obj: bpy.types.Object, col: Optional[bpy.types.Collection] = None) -> bpy.types.Object:
    target = col or bpy.context.scene.collection
    if obj.name not in target.objects:
        target.objects.link(obj)
    for c in list(obj.users_collection):
        if c != target:
            c.objects.unlink(obj)
    return obj


def set_origin_to_world_point(obj: bpy.types.Object, world_pt: Vec3) -> None:
    """Move object origin to world_pt while preserving vertex world positions."""
    target = Vector(world_pt)
    mw = obj.matrix_world.copy()
    delta_local = mw.inverted() @ target
    if obj.type == 'MESH':
        obj.data.transform(Matrix.Translation(-delta_local))
        obj.data.update()
    obj.matrix_world.translation = target


def finalize_smooth_normals(obj: bpy.types.Object, sharp_angle_deg: float = 40.0) -> None:
    """Apply silky smooth shading across curves and crisp split edges above angle threshold.

    Splitting only sharp creases ensures identical razor-sharp panel breaks and curved
    highlights in BOTH Blender EEVEE and Three.js glTF 2.0 (zero normal mushiness!).
    """
    if obj.type != 'MESH':
        return
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()

    thresh = math.radians(sharp_angle_deg)
    sharp_edges = []
    for e in bm.edges:
        if len(e.link_faces) == 2:
            n0 = e.link_faces[0].normal
            n1 = e.link_faces[1].normal
            if n0.length > 1e-6 and n1.length > 1e-6:
                ang = n0.angle(n1, 0.0)
                if ang > thresh:
                    e.smooth = False
                    sharp_edges.append(e)
                else:
                    e.smooth = True
            else:
                e.smooth = False
        else:
            e.smooth = False

    for f in bm.faces:
        f.smooth = True

    if sharp_edges:
        bmesh.ops.split_edges(bm, edges=sharp_edges)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.update()


def apply_modifiers(obj: bpy.types.Object) -> None:
    """Apply all modifiers cleanly using evaluated depsgraph (safe headless)."""
    if obj.type != 'MESH' or not obj.modifiers:
        return
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(deps)
    new_mesh = bpy.data.meshes.new_from_object(eval_obj)
    old_mesh = obj.data
    obj.modifiers.clear()
    obj.data = new_mesh
    if old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)


def assign_material(obj: bpy.types.Object, mat: bpy.types.Material) -> None:
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


def add_box_uv(obj: bpy.types.Object, scale: float = 0.5) -> None:
    """Assign simple deterministic triplanar/box UV projection so Three.js PBR textures tile cleanly."""
    if obj.type != 'MESH':
        return
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    uv_layer = me.uv_layers.active.data
    verts = me.vertices
    for poly in me.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = verts[me.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer[li].uv = (v.x * scale, v.y * scale)
            elif ax >= ay:
                uv_layer[li].uv = (v.y * scale, v.z * scale)
            else:
                uv_layer[li].uv = (v.x * scale, v.z * scale)


def join_objects(objs: Sequence[bpy.types.Object], name: str, sharp_angle_deg: Optional[float] = None) -> bpy.types.Object:
    """Join multiple mesh objects into a single mesh preserving all material slots."""
    valid = [o for o in objs if o is not None and o.type == 'MESH']
    if not valid:
        raise RuntimeError(f"join_objects({name}): no valid mesh objects")
    for o in valid:
        apply_modifiers(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in valid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = valid[0]
    if len(valid) > 1:
        bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = name
    out.data.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if sharp_angle_deg is not None:
        finalize_smooth_normals(out, sharp_angle_deg)
    return out


def add_empty(name: str, loc: Vec3, rot_deg: Vec3 = (0.0, 0.0, 0.0), size: float = 0.12) -> bpy.types.Object:
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = 'PLAIN_AXES'
    empty.empty_display_size = size
    empty.location = Vector(loc)
    empty.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ')
    link_obj(empty)
    return empty


def create_mesh_object(name: str, bm: bmesh.types.BMesh, mat: Optional[bpy.types.Material] = None,
                       loc: Vec3 = (0.0, 0.0, 0.0), rot_deg: Vec3 = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ')
    link_obj(obj)
    if mat is not None:
        assign_material(obj, mat)
    return obj


# ---------------------------------------------------------------------------
# Semantic PBR Material Library (matches VehicleFactory.ts auto-enhancement)
# ---------------------------------------------------------------------------

def _make_pbr_mat(
    name: str,
    color: Tuple[float, float, float],
    metallic: float = 0.0,
    roughness: float = 0.5,
    emission: Optional[Tuple[float, float, float]] = None,
    emission_strength: float = 0.0,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.12,
    alpha: float = 1.0,
    specular_ior: float = 0.5,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = specular_ior
    if 'Coat Weight' in bsdf.inputs and coat_weight > 0.0:
        bsdf.inputs['Coat Weight'].default_value = coat_weight
        bsdf.inputs['Coat Roughness'].default_value = coat_roughness
    if 'Alpha' in bsdf.inputs:
        bsdf.inputs['Alpha'].default_value = alpha
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emission_strength
    mat.diffuse_color = (*color, alpha)
    return mat


def create_materials(
    paint_color: Tuple[float, float, float] = (0.095, 0.10, 0.11),
    secondary_color: Tuple[float, float, float] = (0.72, 0.28, 0.06),
) -> Dict[str, bpy.types.Material]:
    """Create the exact semantic PBR materials used across all 8 War Rigs."""
    return {
        'paint': _make_pbr_mat(
            'mat_paint', paint_color, metallic=0.46, roughness=0.38,
            coat_weight=0.38, coat_roughness=0.14, specular_ior=0.6,
        ),
        'paint_secondary': _make_pbr_mat(
            'mat_paint_secondary', secondary_color, metallic=0.22, roughness=0.46,
            coat_weight=0.2, coat_roughness=0.18,
        ),
        'trim_gold': _make_pbr_mat(
            'mat_trim_gold', (0.84, 0.58, 0.16), metallic=0.95, roughness=0.26,
            coat_weight=0.15, coat_roughness=0.12,
        ),
        'armor_rust': _make_pbr_mat(
            'mat_armor_rust', (0.31, 0.135, 0.068), metallic=0.26, roughness=0.86,
            specular_ior=0.35,
        ),
        'armor_dark': _make_pbr_mat(
            'mat_armor_dark', (0.14, 0.115, 0.10), metallic=0.58, roughness=0.68,
        ),
        'chrome': _make_pbr_mat(
            'mat_chrome', (0.90, 0.91, 0.93), metallic=1.0, roughness=0.13,
            coat_weight=0.2, coat_roughness=0.05,
        ),
        'gunmetal': _make_pbr_mat(
            'mat_gunmetal', (0.17, 0.18, 0.205), metallic=0.84, roughness=0.40,
        ),
        'rubber': _make_pbr_mat(
            'mat_rubber', (0.042, 0.041, 0.040), metallic=0.0, roughness=0.88,
            specular_ior=0.28,
        ),
        'glass': _make_pbr_mat(
            'mat_glass', (0.045, 0.075, 0.105), metallic=0.22, roughness=0.07,
            coat_weight=1.0, coat_roughness=0.03, specular_ior=0.85,
        ),
        'interior': _make_pbr_mat(
            'mat_interior', (0.04, 0.038, 0.036), metallic=0.05, roughness=0.88,
        ),
        'caliper': _make_pbr_mat(
            'mat_caliper', (0.78, 0.10, 0.06), metallic=0.38, roughness=0.32,
            coat_weight=0.4, coat_roughness=0.1,
        ),
        'headlight': _make_pbr_mat(
            'mat_headlight', (1.0, 0.90, 0.68), metallic=0.0, roughness=0.15,
            emission=(1.0, 0.86, 0.56), emission_strength=6.5,
        ),
        'taillight': _make_pbr_mat(
            'mat_taillight', (0.95, 0.08, 0.03), metallic=0.0, roughness=0.18,
            emission=(1.0, 0.08, 0.02), emission_strength=5.0,
        ),
        'beacon': _make_pbr_mat(
            'mat_beacon', (1.0, 0.50, 0.04), metallic=0.0, roughness=0.20,
            emission=(1.0, 0.45, 0.04), emission_strength=5.5,
        ),
        'exhaust_glow': _make_pbr_mat(
            'mat_exhaust_glow', (0.95, 0.30, 0.04), metallic=0.0, roughness=0.30,
            emission=(1.0, 0.32, 0.03), emission_strength=4.0,
        ),
    }


# ---------------------------------------------------------------------------
# Multi-Station Lofted Car Body Shell Builder (All-Quad, Mirror-Ready!)
# ---------------------------------------------------------------------------

def build_lofted_shell(
    name: str,
    stations: Sequence[Tuple[float, Sequence[Pt2]]],
    mat: bpy.types.Material,
    mirror_x: bool = True,
    bevel_width: float = 0.0,
    bevel_segments: int = 2,
    subdiv_levels: int = 0,
    sharp_angle_deg: float = 36.0,
    cap_ends: bool = True,
) -> bpy.types.Object:
    """Build a sculpted multi-station lofted automotive body shell.

    Each station is `(y_forward, half_profile)` where `half_profile` is an ordered
    list of `(x_right >= 0, z_up)` points tracing from bottom centerline to top centerline.
    All stations MUST share the same vertex count.
    """
    n_pts = len(stations[0][1])
    for idx, (yv, prof) in enumerate(stations):
        if len(prof) != n_pts:
            raise ValueError(f"build_lofted_shell({name}): station {idx} has {len(prof)} pts, expected {n_pts}")

    bm = bmesh.new()
    rings: List[List[bmesh.types.BMVert]] = []
    for yv, prof in stations:
        ring = [bm.verts.new((float(x), float(yv), float(z))) for (x, z) in prof]
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n_pts - 1):
            try:
                bm.faces.new((r0[j], r1[j], r1[j + 1], r0[j + 1]))
            except ValueError:
                pass

    if cap_ends and n_pts >= 3:
        # Cap rear (stations[0]) and front (stations[-1]) on half-profile
        try:
            bm.faces.new(list(rings[0]))
        except ValueError:
            pass
        try:
            bm.faces.new(list(reversed(rings[-1])))
        except ValueError:
            pass

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = create_mesh_object(name, bm, mat)

    if mirror_x:
        mod = obj.modifiers.new('Mirror', 'MIRROR')
        mod.use_axis[0] = True
        mod.use_clip = True
        mod.use_mirror_merge = True
        mod.merge_threshold = 0.0025
        apply_modifiers(obj)

    if subdiv_levels > 0:
        mod_s = obj.modifiers.new('Subsurf', 'SUBSURF')
        mod_s.levels = subdiv_levels
        mod_s.render_levels = subdiv_levels
        apply_modifiers(obj)

    if bevel_width > 0.0:
        mod_b = obj.modifiers.new('Bevel', 'BEVEL')
        mod_b.width = bevel_width
        mod_b.segments = bevel_segments
        mod_b.limit_method = 'ANGLE'
        mod_b.angle_limit = math.radians(28.0)
        mod_b.use_clamp_overlap = True
        apply_modifiers(obj)

    finalize_smooth_normals(obj, sharp_angle_deg)
    return obj


def build_extruded_plate(
    name: str,
    profile_pts: Sequence[Pt2],
    thickness: float,
    mat: bpy.types.Material,
    axis: str = 'X',
    offset: float = 0.0,
    bevel_width: float = 0.012,
    bevel_segments: int = 2,
    sharp_angle_deg: float = 38.0,
) -> bpy.types.Object:
    """Extrude a 2D closed polygon into a clean beveled plate.

    axis='X': profile is (y, z), centered at x=offset.
    axis='Y': profile is (x, z), centered at y=offset.
    axis='Z': profile is (x, y), centered at z=offset.
    """
    bm = bmesh.new()
    half = thickness * 0.5
    front_v = []
    back_v = []
    for a, b in profile_pts:
        if axis == 'X':
            front_v.append(bm.verts.new((offset + half, a, b)))
            back_v.append(bm.verts.new((offset - half, a, b)))
        elif axis == 'Y':
            front_v.append(bm.verts.new((a, offset + half, b)))
            back_v.append(bm.verts.new((a, offset - half, b)))
        else:
            front_v.append(bm.verts.new((a, b, offset + half)))
            back_v.append(bm.verts.new((a, b, offset - half)))

    bm.faces.new(front_v)
    bm.faces.new(list(reversed(back_v)))
    n = len(profile_pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front_v[i], back_v[i], back_v[j], front_v[j]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = create_mesh_object(name, bm, mat)
    if bevel_width > 0.0:
        mod = obj.modifiers.new('Bevel', 'BEVEL')
        mod.width = bevel_width
        mod.segments = bevel_segments
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(28.0)
        mod.use_clamp_overlap = True
        apply_modifiers(obj)
    finalize_smooth_normals(obj, sharp_angle_deg)
    return obj


def build_beveled_box(
    name: str,
    size: Vec3,
    loc: Vec3,
    mat: bpy.types.Material,
    rot_deg: Vec3 = (0.0, 0.0, 0.0),
    bevel_width: float = 0.015,
    bevel_segments: int = 2,
    sharp_angle_deg: float = 42.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel_width > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_width,
            segments=bevel_segments,
            affect='EDGES',
            clamp_overlap=True,
            profile=0.5,
        )
    obj = create_mesh_object(name, bm, mat, loc=loc, rot_deg=rot_deg)
    finalize_smooth_normals(obj, sharp_angle_deg)
    return obj


def build_lathe_object(
    name: str,
    profile_rz: Sequence[Pt2],
    segments: int,
    mat: bpy.types.Material,
    axis: str = 'Z',
    loc: Vec3 = (0.0, 0.0, 0.0),
    rot_deg: Vec3 = (0.0, 0.0, 0.0),
    cap_ends: bool = False,
    sharp_angle_deg: float = 42.0,
) -> bpy.types.Object:
    """Revolve a `(radius, axial)` profile into a clean manifold mesh."""
    bm = bmesh.new()
    rings: List[List[bmesh.types.BMVert]] = []
    for r, ax in profile_rz:
        ring = []
        for s in range(segments):
            th = (2.0 * math.pi * s) / segments
            ca, sa = math.cos(th), math.sin(th)
            if axis == 'Z':
                co = (r * ca, r * sa, ax)
            elif axis == 'X':
                co = (ax, r * ca, r * sa)
            else:
                co = (r * ca, ax, r * sa)
            ring.append(bm.verts.new(co))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if cap_ends:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(list(rings[-1]))

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = create_mesh_object(name, bm, mat, loc=loc, rot_deg=rot_deg)
    finalize_smooth_normals(obj, sharp_angle_deg)
    return obj


def build_tube(
    name: str,
    points: Sequence[Vec3],
    radius: float,
    mat: bpy.types.Material,
    bevel_res: int = 5,
    curve_type: str = 'CATMULL',
    resolution_u: int = 10,
    closed: bool = False,
    cap: bool = True,
    sharp_angle_deg: float = 55.0,
) -> bpy.types.Object:
    """Create a smooth tubular curve mesh (roll-cages, headers, bull-bars, horns, snorkels)."""
    cd = bpy.data.curves.new(name + '_curve', 'CURVE')
    cd.dimensions = '3D'
    cd.resolution_u = resolution_u
    cd.bevel_depth = radius
    cd.bevel_resolution = bevel_res
    cd.use_fill_caps = cap

    if curve_type == 'POLY':
        sp = cd.splines.new('POLY')
        sp.points.add(len(points) - 1)
        for i, p in enumerate(points):
            sp.points[i].co = (p[0], p[1], p[2], 1.0)
        sp.use_cyclic_u = closed
    else:
        sp = cd.splines.new('NURBS')
        sp.points.add(len(points) - 1)
        for i, p in enumerate(points):
            sp.points[i].co = (p[0], p[1], p[2], 1.0)
        sp.order_u = min(3 if len(points) >= 3 else len(points), len(points))
        sp.use_endpoint_u = not closed
        sp.use_cyclic_u = closed

    obj = bpy.data.objects.new(name, cd)
    link_obj(obj)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target='MESH')
    mesh_obj = bpy.context.view_layer.objects.active
    mesh_obj.name = name
    assign_material(mesh_obj, mat)
    finalize_smooth_normals(mesh_obj, sharp_angle_deg)
    return mesh_obj


def boolean_cut(target: bpy.types.Object, cutter: bpy.types.Object, solver: str = 'EXACT') -> None:
    """Boolean-subtract cutter from target, apply modifier, and delete cutter."""
    mod = target.modifiers.new('BoolCut', 'BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.object = cutter
    mod.solver = solver
    try:
        apply_modifiers(target)
    except Exception:
        mod.solver = 'FAST'
        apply_modifiers(target)
    bpy.data.objects.remove(cutter, do_unlink=True)


def carve_wheel_arch(
    body_obj: bpy.types.Object,
    y_center: float,
    x_side: float,
    z_center: float,
    arch_radius: float,
    cut_depth: float = 0.56,
    segments: int = 28,
) -> None:
    """Boolean-carve a crisp cylindrical wheel arch + lower opening cleanly from a car body."""
    bm = bmesh.new()
    # Half-cylinder upper arc + skirt rectangle extending below z=0
    pts: List[Tuple[float, float]] = []
    for i in range(segments + 1):
        ang = math.pi * (i / segments)  # 0..pi (rear->top->front)
        pts.append((y_center + math.cos(ang) * arch_radius, z_center + math.sin(ang) * arch_radius))
    # Drop down past chassis sill cleanly
    pts.append((y_center - arch_radius, -0.15))
    pts.append((y_center + arch_radius, -0.15))

    x_in = x_side - math.copysign(cut_depth, x_side)
    x_out = x_side + math.copysign(0.45, x_side)
    x0, x1 = (x_in, x_out) if x_out > x_in else (x_out, x_in)

    r0 = [bm.verts.new((x0, py, pz)) for py, pz in pts]
    r1 = [bm.verts.new((x1, py, pz)) for py, pz in pts]
    bm.faces.new(r0)
    bm.faces.new(list(reversed(r1)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((r0[i], r1[i], r1[j], r0[j]))

    cutter = create_mesh_object('_arch_cutter', bm)
    boolean_cut(body_obj, cutter, solver='FAST')


def build_fender_flare(
    name: str,
    y_center: float,
    x_mount: float,
    z_center: float,
    inner_r: float,
    outer_r: float,
    flare_width: float,
    side_sign: float,
    mat_flare: bpy.types.Material,
    mat_liner: bpy.types.Material,
    mat_bolt: Optional[bpy.types.Material] = None,
    segments: int = 20,
    start_deg: float = -12.0,
    end_deg: float = 192.0,
    lip_drop: float = 0.045,
) -> List[bpy.types.Object]:
    """Build a sculpted flared bolted wheel-arch lip + dark inner wheel-well liner cup."""
    parts: List[bpy.types.Object] = []
    bm = bmesh.new()
    rings: List[List[bmesh.types.BMVert]] = []
    x_in = x_mount - side_sign * 0.035
    x_mid = x_mount + side_sign * (flare_width * 0.55)
    x_out = x_mount + side_sign * flare_width

    for i in range(segments + 1):
        t = i / segments
        ang = math.radians(start_deg + (end_deg - start_deg) * t)
        ca, sa = math.cos(ang), math.sin(ang)
        # Taper lip smoothly near bottom ends
        end_taper = 0.72 + 0.28 * math.sin(t * math.pi)
        w_eff = flare_width * end_taper
        x_m = x_mount + side_sign * (w_eff * 0.58)
        x_o = x_mount + side_sign * w_eff
        r_mid = inner_r + (outer_r - inner_r) * 0.52
        ring = [
            bm.verts.new((x_in, y_center + ca * inner_r, z_center + sa * inner_r)),
            bm.verts.new((x_in, y_center + ca * outer_r, z_center + sa * outer_r)),
            bm.verts.new((x_m, y_center + ca * (outer_r - 0.015), z_center + sa * (outer_r - 0.015))),
            bm.verts.new((x_o, y_center + ca * (inner_r + 0.025), z_center + sa * (inner_r + 0.025) - lip_drop * 0.35)),
            bm.verts.new((x_o - side_sign * 0.022, y_center + ca * inner_r, z_center + sa * inner_r - lip_drop * 0.3)),
        ]
        rings.append(ring)

    m = len(rings[0])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(m):
            jn = (j + 1) % m
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(list(rings[-1]))

    flare_obj = create_mesh_object(name, bm, mat_flare)
    finalize_smooth_normals(flare_obj, 42.0)
    parts.append(flare_obj)

    # Dark inner wheel-well liner tub (prevents seeing straight through body!)
    bm_l = bmesh.new()
    liner_w = 0.42
    x_lin_out = x_mount - side_sign * 0.01
    x_lin_in = x_mount - side_sign * liner_w
    lr0, lr1 = [], []
    for i in range(segments + 1):
        t = i / segments
        ang = math.radians(-10.0 + 200.0 * t)
        ca, sa = math.cos(ang), math.sin(ang)
        lr0.append(bm_l.verts.new((x_lin_out, y_center + ca * (inner_r - 0.005), z_center + sa * (inner_r - 0.005))))
        lr1.append(bm_l.verts.new((x_lin_in, y_center + ca * (inner_r - 0.005), z_center + sa * (inner_r - 0.005))))
    for i in range(len(lr0) - 1):
        bm_l.faces.new((lr0[i], lr1[i], lr1[i + 1], lr0[i + 1]))
    # Solid inner wall backing plate closing off sightlines
    bm_l.faces.new(lr1)
    liner_obj = create_mesh_object(name + '_liner', bm_l, mat_liner)
    finalize_smooth_normals(liner_obj, 55.0)
    parts.append(liner_obj)

    # Subtle bolted flange rivets
    if mat_bolt is not None:
        bolt_bm = bmesh.new()
        n_bolts = 7
        for b in range(n_bolts):
            tb = 0.08 + 0.84 * (b / (n_bolts - 1))
            ang = math.radians(start_deg + (end_deg - start_deg) * tb)
            r_b = inner_r + (outer_r - inner_r) * 0.62
            by = y_center + math.cos(ang) * r_b
            bz = z_center + math.sin(ang) * r_b
            bx = x_mount + side_sign * (flare_width * 0.42)
            mat_loc = Matrix.Translation((bx, by, bz)) @ Matrix.Rotation(math.pi * 0.5, 4, 'Y')
            bmesh.ops.create_cone(
                bolt_bm, cap_ends=True, cap_tris=False, segments=6,
                radius1=0.011, radius2=0.009, depth=0.016, matrix=mat_loc,
            )
        parts.append(create_mesh_object(name + '_bolts', bolt_bm, mat_bolt))

    return parts


# ---------------------------------------------------------------------------
# High-Craft Automotive Wheel, Tire, Rim & Brake Builder
# ---------------------------------------------------------------------------

def build_wheel_assembly(
    wheel_name: str,
    brake_name: str,
    hub_loc: Vec3,
    radius: float,
    width: float,
    side_sign: float,  # +1 right (+X), -1 left (-X)
    mats: Dict[str, bpy.types.Material],
    style: str = 'muscle',  # 'muscle', 'rally', 'turbine', 'truck', 'buggy_paddle'
    rim_ratio: float = 0.60,
    spoke_count: int = 5,
    hub_spike: bool = False,
) -> Tuple[bpy.types.Object, bpy.types.Object]:
    """Build a separate origin-centered automotive wheel + static non-spinning brake caliper/rotor."""
    hw = width * 0.5
    r_rim = radius * rim_ratio
    r_crown = radius * 0.962  # Leave room for sculpted tread lugs touching exact outer radius!

    # --- 1. Profiled rounded-sidewall tire ---
    tire_prof = [
        (r_rim - 0.008, -hw * 0.78),
        (r_rim + (r_crown - r_rim) * 0.25, -hw * 0.94),
        (r_rim + (r_crown - r_rim) * 0.68, -hw * 1.00),
        (r_crown - 0.025, -hw * 0.92),
        (r_crown, -hw * 0.78),
        (r_crown + 0.006, 0.0),
        (r_crown, hw * 0.78),
        (r_crown - 0.025, hw * 0.92),
        (r_rim + (r_crown - r_rim) * 0.68, hw * 1.00),
        (r_rim + (r_crown - r_rim) * 0.25, hw * 0.94),
        (r_rim - 0.008, hw * 0.78),
        (r_rim - 0.015, -hw * 0.78),
    ]
    tire = build_lathe_object(wheel_name + '_tire', tire_prof, 32, mats['rubber'], axis='X', sharp_angle_deg=48.0)

    # Sculpted tread lugs / blocks (keeps tire readable & aggressive at every angle!)
    lug_bm = bmesh.new()
    if style == 'buggy_paddle':
        n_lugs = 14
        lug_h = radius - r_crown + 0.008
        for i in range(n_lugs):
            ang = (2.0 * math.pi * i) / n_lugs
            rot_m = Matrix.Rotation(ang, 4, 'X')
            # Wide curved desert paddle scoop across tread
            m = rot_m @ Matrix.Translation((0.0, 0.0, r_crown + lug_h * 0.42)) @ Matrix.Rotation(0.28, 4, 'X')
            bmesh.ops.create_cube(
                lug_bm, size=1.0,
                matrix=m @ Matrix.Diagonal((width * 0.86, radius * 0.11, lug_h * 1.15, 1.0)),
            )
    else:
        n_lugs = 24 if style in ('muscle', 'turbine') else 20
        lug_h = radius - r_crown + 0.003
        for i in range(n_lugs):
            ang = (2.0 * math.pi * i) / n_lugs
            skew = 0.24 if style in ('muscle', 'turbine') else 0.14
            for row, x_off in enumerate((-hw * 0.44, hw * 0.44)):
                ang_r = ang + (math.pi / n_lugs if row == 1 else 0.0)
                rot_m = Matrix.Rotation(ang_r, 4, 'X')
                m = rot_m @ Matrix.Translation((x_off, 0.0, r_crown + lug_h * 0.4)) @ Matrix.Rotation(
                    skew if row == 0 else -skew, 4, 'Z'
                )
                lug_w = width * (0.34 if style == 'truck' else 0.30)
                lug_len = radius * (0.14 if style == 'truck' else 0.115)
                bmesh.ops.create_cube(
                    lug_bm, size=1.0,
                    matrix=m @ Matrix.Diagonal((lug_w, lug_len, lug_h * 1.1, 1.0)),
                )
    lugs_obj = create_mesh_object(wheel_name + '_lugs', lug_bm, mats['rubber'])
    finalize_smooth_normals(lugs_obj, 42.0)

    # --- 2. Deep-dish stepped chrome barrel rim ---
    s = side_sign
    x_lip = s * hw * 0.82
    x_dish = s * hw * 0.28
    x_back = -s * hw * 0.72
    barrel_prof = [
        (r_rim - 0.005, x_back),
        (r_rim + 0.014, x_back),
        (r_rim + 0.014, x_back + s * 0.025),
        (r_rim - 0.018, x_back + s * 0.032),
        (r_rim - 0.022, x_dish),
        (r_rim + 0.012, x_lip - s * 0.022),
        (r_rim + 0.018, x_lip),
        (r_rim - 0.010, x_lip + s * 0.006),
        (r_rim - 0.024, x_lip - s * 0.032),
        (r_rim - 0.032, x_dish),
        (r_rim - 0.028, x_back),
    ]
    if s < 0:
        barrel_prof = list(reversed(barrel_prof))
    rim_mat = mats['chrome'] if style in ('muscle', 'turbine', 'buggy_paddle') else mats['gunmetal']
    barrel = build_lathe_object(wheel_name + '_barrel', barrel_prof, 28, rim_mat, axis='X', sharp_angle_deg=38.0)

    # --- 3. Sculpted concave spoke face ---
    spoke_bm = bmesh.new()
    r_hub = r_rim * 0.30
    x_face_hub = s * hw * 0.38
    x_face_out = s * hw * 0.62
    for i in range(spoke_count):
        ang = (2.0 * math.pi * i) / spoke_count
        if style == 'turbine':
            # Directional twisted aero turbine blades
            for sub in (-0.06, 0.06):
                a_s = ang + sub * 0.35
                rot_m = Matrix.Rotation(a_s, 4, 'X')
                mid_r = (r_hub + r_rim * 0.90) * 0.5
                spoke_len = r_rim * 0.90 - r_hub * 0.75
                blade_w = r_rim * 0.14
                blade_t = width * 0.09
                m = (
                    rot_m
                    @ Matrix.Translation(((x_face_hub + x_face_out) * 0.5, mid_r * 0.18, mid_r))
                    @ Matrix.Rotation(s * 0.36, 4, 'Z')
                    @ Matrix.Rotation(-s * 0.24, 4, 'Y')
                    @ Matrix.Diagonal((blade_t, blade_w, spoke_len, 1.0))
                )
                bmesh.ops.create_cube(spoke_bm, size=1.0, matrix=m)
        elif style == 'rally':
            # Crisp split Y-spokes
            for split in (-0.18, 0.18):
                a_s = ang + split * 0.25
                rot_m = Matrix.Rotation(a_s, 4, 'X')
                mid_r = (r_hub + r_rim * 0.88) * 0.5
                spoke_len = r_rim * 0.88 - r_hub * 0.7
                m = (
                    rot_m
                    @ Matrix.Translation(((x_face_hub + x_face_out) * 0.5, split * r_rim * 0.40, mid_r))
                    @ Matrix.Rotation(split * 0.75, 4, 'X')
                    @ Matrix.Rotation(-s * 0.22, 4, 'Y')
                    @ Matrix.Diagonal((width * 0.085, r_rim * 0.11, spoke_len, 1.0))
                )
                bmesh.ops.create_cube(spoke_bm, size=1.0, matrix=m)
        else:
            # Classic deep concave tapered muscle / truck / buggy spoke
            rot_m = Matrix.Rotation(ang, 4, 'X')
            mid_r = (r_hub + r_rim * 0.90) * 0.5
            spoke_len = r_rim * 0.90 - r_hub * 0.65
            sp_w = r_rim * (0.28 if style == 'truck' else 0.22)
            m = (
                rot_m
                @ Matrix.Translation(((x_face_hub + x_face_out) * 0.5, 0.0, mid_r))
                @ Matrix.Rotation(-s * 0.24, 4, 'Y')
                @ Matrix.Diagonal((width * 0.12, sp_w, spoke_len, 1.0))
            )
            bmesh.ops.create_cube(spoke_bm, size=1.0, matrix=m)

    bmesh.ops.bevel(spoke_bm, geom=list(spoke_bm.edges), offset=0.004, segments=1,
                    affect='EDGES', clamp_overlap=True)
    spoke_mat = mats['gunmetal'] if style in ('muscle', 'rally') else (mats['chrome'] if style == 'turbine' else mats['armor_rust'])
    spokes = create_mesh_object(wheel_name + '_spokes', spoke_bm, spoke_mat)
    finalize_smooth_normals(spokes, 38.0)

    # --- 4. Center hub cap, lug nuts & optional Ben-Hur spike ---
    hub_bm = bmesh.new()
    m_hub = Matrix.Translation((x_face_hub, 0.0, 0.0)) @ Matrix.Rotation(s * math.pi * 0.5, 4, 'Y')
    bmesh.ops.create_cone(
        hub_bm, cap_ends=True, cap_tris=False, segments=16,
        radius1=r_hub * 1.02, radius2=r_hub * 0.68, depth=width * 0.26, matrix=m_hub,
    )
    n_lugs_nut = 5 if style in ('muscle', 'turbine', 'rally') else 8
    for i in range(n_lugs_nut):
        ang = (2.0 * math.pi * i) / n_lugs_nut
        ly = math.cos(ang) * r_hub * 0.72
        lz = math.sin(ang) * r_hub * 0.72
        m_nut = Matrix.Translation((x_face_hub + s * width * 0.08, ly, lz)) @ Matrix.Rotation(s * math.pi * 0.5, 4, 'Y')
        bmesh.ops.create_cone(
            hub_bm, cap_ends=True, cap_tris=False, segments=6,
            radius1=radius * 0.032, radius2=radius * 0.028, depth=width * 0.14, matrix=m_nut,
        )
    if hub_spike:
        m_sp = Matrix.Translation((x_face_hub + s * width * 0.30, 0.0, 0.0)) @ Matrix.Rotation(s * math.pi * 0.5, 4, 'Y')
        bmesh.ops.create_cone(
            hub_bm, cap_ends=True, cap_tris=False, segments=10,
            radius1=r_hub * 0.42, radius2=0.012, depth=width * 0.48, matrix=m_sp,
        )
    # Beadlock ring rivets around outer rim lip
    for i in range(12):
        ang = (2.0 * math.pi * i) / 12
        ry = math.cos(ang) * (r_rim - 0.012)
        rz = math.sin(ang) * (r_rim - 0.012)
        m_b = Matrix.Translation((x_lip + s * 0.004, ry, rz)) @ Matrix.Rotation(s * math.pi * 0.5, 4, 'Y')
        bmesh.ops.create_cone(
            hub_bm, cap_ends=True, cap_tris=False, segments=6,
            radius1=radius * 0.019, radius2=radius * 0.016, depth=0.016, matrix=m_b,
        )
    hub_obj = create_mesh_object(wheel_name + '_hub', hub_bm, mats['chrome'])
    finalize_smooth_normals(hub_obj, 42.0)

    wheel_obj = join_objects([tire, lugs_obj, barrel, spokes, hub_obj], wheel_name)
    wheel_obj.location = Vector(hub_loc)

    # --- 5. Non-spinning slotted brake rotor + 4-piston caliper ---
    rotor_r = r_rim * 0.78
    rot_bm = bmesh.new()
    m_rot = Matrix.Translation((s * hw * 0.14, 0.0, 0.0)) @ Matrix.Rotation(s * math.pi * 0.5, 4, 'Y')
    bmesh.ops.create_cone(
        rot_bm, cap_ends=True, cap_tris=False, segments=20,
        radius1=rotor_r, radius2=rotor_r, depth=0.032, matrix=m_rot,
    )
    rotor_obj = create_mesh_object(brake_name + '_rotor', rot_bm, mats['chrome'])
    finalize_smooth_normals(rotor_obj, 42.0)

    cal_bm = bmesh.new()
    cal_m = (
        Matrix.Translation((s * hw * 0.18, -rotor_r * 0.62, rotor_r * 0.42))
        @ Matrix.Rotation(-0.55, 4, 'X')
        @ Matrix.Diagonal((0.088, rotor_r * 0.58, rotor_r * 0.36, 1.0))
    )
    bmesh.ops.create_cube(cal_bm, size=1.0, matrix=cal_m)
    bmesh.ops.bevel(cal_bm, geom=list(cal_bm.edges), offset=0.008, segments=1,
                    affect='EDGES', clamp_overlap=True)
    cal_obj = create_mesh_object(brake_name + '_cal', cal_bm, mats['caliper'])
    finalize_smooth_normals(cal_obj, 45.0)

    brake_obj = join_objects([rotor_obj, cal_obj], brake_name)
    brake_obj.location = Vector(hub_loc)

    return wheel_obj, brake_obj


# ---------------------------------------------------------------------------
# Intricate Mechanical Wasteland Kitbash Builders
# ---------------------------------------------------------------------------

def build_supercharger_blower(
    prefix: str,
    base_loc: Vec3,
    scale: float,
    mats: Dict[str, bpy.types.Material],
    dual_carb: bool = False,
) -> Tuple[List[bpy.types.Object], bpy.types.Object]:
    """Build detailed exposed V8 block, Weiand ribbed blower, triple butterfly scoop, belt & pulley."""
    bx, by, bz = base_loc
    parts: List[bpy.types.Object] = []

    # V8 lower engine block + angled valve covers
    parts.append(build_beveled_box(
        f'{prefix}_block', (0.48 * scale, 0.56 * scale, 0.24 * scale),
        (bx, by, bz + 0.08 * scale), mats['gunmetal'], bevel_width=0.014 * scale,
    ))
    for sx in (-1.0, 1.0):
        vc = build_beveled_box(
            f'{prefix}_vc_{"r" if sx > 0 else "l"}',
            (0.14 * scale, 0.52 * scale, 0.11 * scale),
            (bx + sx * 0.21 * scale, by, bz + 0.17 * scale),
            mats['armor_dark'], rot_deg=(0.0, sx * 36.0, 0.0), bevel_width=0.012 * scale,
        )
        parts.append(vc)
        # 4 curved exhaust header runners sweeping down per bank
        for h_i in range(4):
            hy = by + (h_i - 1.5) * 0.12 * scale
            pts = [
                (bx + sx * 0.24 * scale, hy, bz + 0.16 * scale),
                (bx + sx * 0.37 * scale, hy - 0.015 * scale, bz + 0.11 * scale),
                (bx + sx * 0.42 * scale, hy - 0.04 * scale, bz + 0.01 * scale),
            ]
            parts.append(build_tube(f'{prefix}_hdr_{sx}_{h_i}', pts, 0.024 * scale, mats['armor_rust'], bevel_res=3))

    # Intake manifold plenum + ribbed Weiand supercharger case
    case_z = bz + 0.28 * scale
    case = build_beveled_box(
        f'{prefix}_case', (0.31 * scale, 0.42 * scale, 0.20 * scale),
        (bx, by, case_z), mats['chrome'], bevel_width=0.018 * scale,
    )
    parts.append(case)
    # Cooling ribs along blower case sides
    for r_i in range(5):
        ry = by + (r_i - 2.0) * 0.075 * scale
        parts.append(build_beveled_box(
            f'{prefix}_rib_{r_i}', (0.345 * scale, 0.022 * scale, 0.18 * scale),
            (bx, ry, case_z), mats['gunmetal'], bevel_width=0.004 * scale,
        ))

    # Arched bug-catcher scoop housing
    scoop_z = bz + 0.45 * scale
    scoop_offsets = (-0.17 * scale, 0.17 * scale) if dual_carb else (0.0,)
    for si, sx in enumerate(scoop_offsets):
        sc_w = (0.20 if dual_carb else 0.36) * scale
        sc_h = (0.14 if dual_carb else 0.16) * scale
        scoop = build_beveled_box(
            f'{prefix}_scoop_{si}', (sc_w, 0.46 * scale, sc_h),
            (bx + sx, by + 0.05 * scale, scoop_z),
            mats['chrome'], bevel_width=0.026 * scale, bevel_segments=3,
        )
        parts.append(scoop)
        # Recessed dark intake opening cavity
        parts.append(build_beveled_box(
            f'{prefix}_throat_{si}', (sc_w * 0.84, 0.06 * scale, sc_h * 0.72),
            (bx + sx, by + 0.268 * scale, scoop_z),
            mats['interior'], bevel_width=0.008 * scale,
        ))
        # Triple (or single) brass/crimson butterfly throttle flaps
        n_flaps = 1 if dual_carb else 3
        for fi in range(n_flaps):
            fx = bx + sx + (fi - (n_flaps - 1) * 0.5) * 0.095 * scale
            bm_f = bmesh.new()
            m_f = (
                Matrix.Translation((fx, by + 0.276 * scale, scoop_z))
                @ Matrix.Rotation(math.radians(78.0), 4, 'X')
            )
            bmesh.ops.create_cone(
                bm_f, cap_ends=True, cap_tris=False, segments=14,
                radius1=0.036 * scale, radius2=0.036 * scale, depth=0.01 * scale, matrix=m_f,
            )
            parts.append(create_mesh_object(f'{prefix}_flap_{si}_{fi}', bm_f, mats['caliper']))

    # Flat rubber drive belt connecting upper blower pulley & lower crank pulley
    pulley_y = by + 0.255 * scale
    upper_z = case_z + 0.02 * scale
    lower_z = bz + 0.05 * scale
    belt_pts = [
        (bx - 0.062 * scale, pulley_y, lower_z),
        (bx - 0.072 * scale, pulley_y, upper_z),
        (bx + 0.072 * scale, pulley_y, upper_z),
        (bx + 0.062 * scale, pulley_y, lower_z),
    ]
    parts.append(build_tube(f'{prefix}_belt', belt_pts, 0.016 * scale, mats['rubber'],
                            curve_type='POLY', bevel_res=2, closed=True, cap=False))
    # Lower crank pulley
    bm_lp = bmesh.new()
    bmesh.ops.create_cone(
        bm_lp, cap_ends=True, cap_tris=False, segments=18,
        radius1=0.068 * scale, radius2=0.068 * scale, depth=0.048 * scale,
        matrix=Matrix.Rotation(math.pi * 0.5, 4, 'X'),
    )
    parts.append(create_mesh_object(f'{prefix}_crank_pulley', bm_lp, mats['gunmetal'],
                                    loc=(bx, pulley_y, lower_z)))

    # Separate spinning blower_pulley centered on its spin axis (spins around Y in Blender -> Z in glTF!)
    bm_p = bmesh.new()
    m_rot = Matrix.Rotation(math.pi * 0.5, 4, 'X')
    bmesh.ops.create_cone(
        bm_p, cap_ends=True, cap_tris=False, segments=18,
        radius1=0.076 * scale, radius2=0.076 * scale, depth=0.054 * scale, matrix=m_rot,
    )
    # 4 recessed spoke holes visual contrast bars on pulley face
    for k in range(4):
        ang = k * (math.pi * 0.5)
        m_b = (
            Matrix.Translation((math.cos(ang) * 0.036 * scale, 0.032 * scale, math.sin(ang) * 0.036 * scale))
            @ m_rot
        )
        bmesh.ops.create_cone(
            bm_p, cap_ends=True, cap_tris=False, segments=8,
            radius1=0.012 * scale, radius2=0.012 * scale, depth=0.016 * scale, matrix=m_b,
        )
    pulley_obj = create_mesh_object('blower_pulley', bm_p, mats['chrome'], loc=(bx, pulley_y, upper_z))
    finalize_smooth_normals(pulley_obj, 42.0)

    return parts, pulley_obj


def build_fuel_drum(
    name: str,
    loc: Vec3,
    rot_deg: Vec3,
    radius: float,
    length: float,
    mats: Dict[str, bpy.types.Material],
    mat_body: Optional[bpy.types.Material] = None,
    strapped: bool = True,
) -> bpy.types.Object:
    """Realistic ribbed steel fuel drum with rolled chimes, rolling hoops, bung caps & straps."""
    hl = length * 0.5
    r = radius
    prof = [
        (0.02, -hl),
        (r * 0.96, -hl),
        (r * 1.045, -hl),
        (r * 1.045, -hl + 0.028),
        (r, -hl + 0.034),
        (r, -hl * 0.36),
        (r * 1.055, -hl * 0.33),
        (r * 1.055, -hl * 0.27),
        (r, -hl * 0.24),
        (r, hl * 0.24),
        (r * 1.055, hl * 0.27),
        (r * 1.055, hl * 0.33),
        (r, hl * 0.36),
        (r, hl - 0.034),
        (r * 1.045, hl - 0.028),
        (r * 1.045, hl),
        (r * 0.96, hl),
        (0.02, hl),
    ]
    drum = build_lathe_object(name + '_shell', prof, 24, mat_body or mats['armor_rust'], axis='Z', sharp_angle_deg=44.0)
    parts = [drum]

    # Top threaded bung caps
    cap_bm = bmesh.new()
    for cx, cy, cr in ((-r * 0.44, r * 0.22, r * 0.13), (r * 0.36, -r * 0.28, r * 0.08)):
        bmesh.ops.create_cone(
            cap_bm, cap_ends=True, cap_tris=False, segments=10,
            radius1=cr, radius2=cr, depth=0.036,
            matrix=Matrix.Translation((cx, cy, hl + 0.01)),
        )
    parts.append(create_mesh_object(name + '_caps', cap_bm, mats['gunmetal']))

    if strapped:
        for sz in (-hl * 0.56, hl * 0.56):
            st_prof = [
                (r + 0.002, sz - 0.022),
                (r + 0.018, sz - 0.022),
                (r + 0.018, sz + 0.022),
                (r + 0.002, sz + 0.022),
            ]
            parts.append(build_lathe_object(f'{name}_strap_{sz:.2f}', st_prof, 24, mats['gunmetal'], axis='Z'))

    joined = join_objects(parts, name)
    joined.location = Vector(loc)
    joined.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ')
    return joined


def build_jerry_can(
    name: str,
    loc: Vec3,
    rot_deg: Vec3,
    scale: float,
    mats: Dict[str, bpy.types.Material],
    mat_can: Optional[bpy.types.Material] = None,
) -> bpy.types.Object:
    """Stamped military jerry can with embossed X ribs, triple carry handles & spout cap."""
    body = build_beveled_box(
        name + '_body', (0.165 * scale, 0.34 * scale, 0.45 * scale),
        (0.0, 0.0, 0.0), mat_can or mats['armor_rust'], bevel_width=0.022 * scale,
    )
    parts = [body]
    for sx in (-1.0, 1.0):
        for ang in (35.0, -35.0):
            parts.append(build_beveled_box(
                f'{name}_rib_{sx}_{ang}', (0.014 * scale, 0.24 * scale, 0.022 * scale),
                (sx * 0.083 * scale, 0.0, -0.02 * scale),
                mats['armor_dark'], rot_deg=(ang, 0.0, 0.0), bevel_width=0.003 * scale,
            ))
    handle = build_tube(
        name + '_handle',
        [(0.0, -0.10 * scale, 0.22 * scale), (0.0, -0.10 * scale, 0.275 * scale),
         (0.0, 0.06 * scale, 0.275 * scale), (0.0, 0.06 * scale, 0.22 * scale)],
        0.014 * scale, mats['gunmetal'], curve_type='POLY', bevel_res=3,
    )
    parts.append(handle)
    spout_bm = bmesh.new()
    bmesh.ops.create_cone(
        spout_bm, cap_ends=True, cap_tris=False, segments=8,
        radius1=0.026 * scale, radius2=0.022 * scale, depth=0.06 * scale,
        matrix=Matrix.Translation((0.0, 0.125 * scale, 0.24 * scale)) @ Matrix.Rotation(math.radians(-35.0), 4, 'X'),
    )
    parts.append(create_mesh_object(name + '_spout', spout_bm, mats['chrome']))
    out = join_objects(parts, name)
    out.location = Vector(loc)
    out.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ')
    return out


def build_round_headlight(
    name: str,
    loc: Vec3,
    radius: float,
    mats: Dict[str, bpy.types.Material],
    mat_lens: Optional[bpy.types.Material] = None,
    mat_bezel: Optional[bpy.types.Material] = None,
    guard: bool = True,
    rot_deg: Vec3 = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    """Recessed circular automotive headlight with chrome bezel, convex glowing lens & wire guard."""
    bezel_prof = [
        (radius * 0.78, -0.055),
        (radius * 1.12, -0.055),
        (radius * 1.16, 0.020),
        (radius * 1.05, 0.052),
        (radius * 0.88, 0.052),
        (radius * 0.84, 0.010),
    ]
    bez = build_lathe_object(name + '_bezel', bezel_prof, 20, mat_bezel or mats['chrome'], axis='Y', sharp_angle_deg=42.0)
    lens_prof = [
        (0.005, 0.036),
        (radius * 0.42, 0.032),
        (radius * 0.78, 0.018),
        (radius * 0.88, 0.002),
    ]
    lens = build_lathe_object(name + '_lens', lens_prof, 20, mat_lens or mats['headlight'], axis='Y', sharp_angle_deg=55.0)
    parts = [bez, lens]
    if guard:
        parts.append(build_tube(
            name + '_gv', [(0.0, 0.052, -radius * 0.92), (0.0, 0.068, 0.0), (0.0, 0.052, radius * 0.92)],
            0.007, mats['gunmetal'], bevel_res=2,
        ))
        parts.append(build_tube(
            name + '_gh', [(-radius * 0.92, 0.052, 0.0), (0.0, 0.068, 0.0), (radius * 0.92, 0.052, 0.0)],
            0.007, mats['gunmetal'], bevel_res=2,
        ))
    out = join_objects(parts, name)
    out.location = Vector(loc)
    out.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ')
    return out


def build_exhaust_stack(
    name: str,
    base_loc: Vec3,
    height: float,
    radius: float,
    side_sign: float,
    mats: Dict[str, bpy.types.Material],
) -> bpy.types.Object:
    """Tall vertical diesel stack with curved elbow, perforated shield sleeve & hinged rain flap."""
    bx, by, bz = base_loc
    pipe_pts = [
        (bx - side_sign * 0.14, by + 0.05, bz),
        (bx - side_sign * 0.02, by + 0.01, bz + 0.04),
        (bx, by, bz + 0.18),
        (bx, by - 0.02, bz + height - 0.14),
        (bx + side_sign * 0.06, by - 0.12, bz + height),
    ]
    parts = [build_tube(name + '_pipe', pipe_pts, radius, mats['chrome'], bevel_res=5)]

    # Outer ribbed heat shield cage
    sh_r = radius * 1.38
    sh_h = height * 0.56
    sh_z0 = bz + height * 0.18
    sh_prof = [
        (sh_r, sh_z0),
        (sh_r, sh_z0 + sh_h),
        (sh_r * 0.94, sh_z0 + sh_h + 0.018),
        (radius * 1.05, sh_z0 + sh_h + 0.018),
        (radius * 1.05, sh_z0 - 0.018),
        (sh_r * 0.94, sh_z0 - 0.018),
        (sh_r, sh_z0),
    ]
    parts.append(build_lathe_object(name + '_shield', sh_prof, 18, mats['armor_rust'], axis='Z',
                                    loc=(bx, by - 0.008, 0.0), sharp_angle_deg=44.0))
    # Clamp rings around shield
    for zf in (0.12, 0.5, 0.88):
        rz = sh_z0 + sh_h * zf
        ring_prof = [(sh_r + 0.002, rz - 0.012), (sh_r + 0.012, rz - 0.012),
                     (sh_r + 0.012, rz + 0.012), (sh_r + 0.002, rz + 0.012)]
        parts.append(build_lathe_object(f'{name}_band_{zf:.2f}', ring_prof, 18, mats['chrome'],
                                        axis='Z', loc=(bx, by - 0.008, 0.0)))
    # Hinged rain-cap flap tilted open
    cap_bm = bmesh.new()
    bmesh.ops.create_cone(
        cap_bm, cap_ends=True, cap_tris=False, segments=14,
        radius1=radius * 1.18, radius2=radius * 1.18, depth=0.014,
        matrix=Matrix.Translation((bx + side_sign * 0.075, by - 0.145, bz + height + 0.055))
               @ Matrix.Rotation(math.radians(-42.0), 4, 'X'),
    )
    parts.append(create_mesh_object(name + '_flap', cap_bm, mats['gunmetal']))
    return join_objects(parts, name)


def build_louvers(
    name: str,
    top_l: Vec3, top_r: Vec3,
    bot_l: Vec3, bot_r: Vec3,
    count: int,
    slat_depth: float,
    slat_thick: float,
    mat: bpy.types.Material,
    tilt_deg: float = -22.0,
) -> bpy.types.Object:
    """Array of armored louvers spanning a sloped rear glass or window opening."""
    tl, tr, bl, br = Vector(top_l), Vector(top_r), Vector(bot_l), Vector(bot_r)
    parts: List[bpy.types.Object] = []
    for i in range(count):
        t = (i + 0.5) / count
        p_l = tl.lerp(bl, t)
        p_r = tr.lerp(br, t)
        mid = (p_l + p_r) * 0.5
        span = (p_r - p_l).length
        slat = build_beveled_box(
            f'{name}_{i}', (span, slat_depth, slat_thick),
            (mid.x, mid.y, mid.z), mat, rot_deg=(tilt_deg, 0.0, 0.0),
            bevel_width=0.003, bevel_segments=1,
        )
        parts.append(slat)
    # Two vertical support ribs holding louvers
    for sf in (0.12, 0.5, 0.88):
        p0 = tl.lerp(tr, sf)
        p1 = bl.lerp(br, sf)
        parts.append(build_tube(
            f'{name}_rail_{sf:.2f}', [(p0.x, p0.y, p0.z), (p1.x, p1.y, p1.z)],
            0.012, mat, curve_type='POLY', bevel_res=2,
        ))
    return join_objects(parts, name)


def build_coilover_spring(
    name: str,
    p_bot: Vec3,
    p_top: Vec3,
    radius: float,
    turns: float,
    wire_r: float,
    mat_spring: bpy.types.Material,
    mat_damper: bpy.types.Material,
) -> bpy.types.Object:
    """Real 3D helical coilover shock absorber (visible on dune_ripper & lifted trucks!)."""
    v0, v1 = Vector(p_bot), Vector(p_top)
    axis = v1 - v0
    length = axis.length
    z_dir = axis.normalized()
    up_ref = Vector((1.0, 0.0, 0.0)) if abs(z_dir.x) < 0.85 else Vector((0.0, 1.0, 0.0))
    u_dir = z_dir.cross(up_ref).normalized()
    v_dir = z_dir.cross(u_dir).normalized()

    # Damper rod + outer shock cylinder
    rod = build_tube(name + '_rod', [tuple(v0), tuple(v1)], radius * 0.28, mat_damper, curve_type='POLY', bevel_res=3)
    body = build_tube(
        name + '_body', [tuple(v0.lerp(v1, 0.36)), tuple(v0.lerp(v1, 0.94))],
        radius * 0.56, mat_damper, curve_type='POLY', bevel_res=4,
    )
    # Helical coil
    n_seg = int(turns * 10)
    pts: List[Vec3] = []
    for i in range(n_seg + 1):
        t = i / n_seg
        ang = t * turns * 2.0 * math.pi
        p = v0.lerp(v1, 0.14 + 0.70 * t) + u_dir * (math.cos(ang) * radius) + v_dir * (math.sin(ang) * radius)
        pts.append((p.x, p.y, p.z))
    coil = build_tube(name + '_coil', pts, wire_r, mat_spring, curve_type='POLY', bevel_res=2, cap=True)
    return join_objects([rod, body, coil], name)


def build_bullbar_spikes(
    name: str,
    y_front: float,
    half_w: float,
    z_bot: float,
    z_top: float,
    mats: Dict[str, bpy.types.Material],
    spike_count: int = 5,
    curve_back: float = 0.22,
    mat_bar: Optional[bpy.types.Material] = None,
) -> bpy.types.Object:
    """Curved tubular wasteland bull-bar with angled serrated wedge ram & forged spikes."""
    parts: List[bpy.types.Object] = []
    bar_m = mat_bar or mats['armor_rust']

    # Upper & lower swept horizontal tubular push bars
    for zi, z in enumerate((z_bot, z_bot + (z_top - z_bot) * 0.52, z_top)):
        w = half_w * (0.98 if zi == 0 else (1.02 if zi == 1 else 0.90))
        y_m = y_front + (0.09 if zi == 1 else (0.05 if zi == 0 else -0.02))
        pts = [
            (-w, y_front - curve_back, z),
            (-w * 0.65, y_m - 0.03, z),
            (0.0, y_m + 0.04, z),
            (w * 0.65, y_m - 0.03, z),
            (w, y_front - curve_back, z),
        ]
        parts.append(build_tube(f'{name}_bar_{zi}', pts, 0.026 if zi == 1 else 0.021, bar_m, bevel_res=4))

    # Vertical upright stanchions
    for sf in (-0.78, -0.34, 0.34, 0.78):
        sx = half_w * sf
        parts.append(build_tube(
            f'{name}_up_{sf:.2f}',
            [(sx, y_front - 0.04, z_bot - 0.04), (sx, y_front + 0.05, (z_bot + z_top) * 0.5),
             (sx * 0.94, y_front - 0.04, z_top + 0.03)],
            0.023, mats['gunmetal'], bevel_res=3,
        ))

    # Lower angled steel skid plate
    parts.append(build_beveled_box(
        f'{name}_skid', (half_w * 1.45, 0.045, (z_top - z_bot) * 0.42),
        (0.0, y_front + 0.02, z_bot + 0.05), mats['armor_rust'],
        rot_deg=(38.0, 0.0, 0.0), bevel_width=0.008,
    ))

    # Forged protruding spikes
    sp_bm = bmesh.new()
    for i in range(spike_count):
        t = (i / (spike_count - 1)) * 2.0 - 1.0 if spike_count > 1 else 0.0
        sx = t * half_w * 0.78
        sy = y_front + 0.14 - abs(t) * 0.06
        sz = (z_bot + z_top) * 0.46
        m_sp = (
            Matrix.Translation((sx, sy + 0.09, sz))
            @ Matrix.Rotation(math.radians(-84.0), 4, 'X')
            @ Matrix.Rotation(math.radians(-t * 10.0), 4, 'Z')
        )
        bmesh.ops.create_cone(
            sp_bm, cap_ends=True, cap_tris=False, segments=4,
            radius1=0.036, radius2=0.006, depth=0.22, matrix=m_sp,
        )
    parts.append(create_mesh_object(f'{name}_spikes', sp_bm, mats['chrome']))
    return join_objects(parts, name)


def export_rig_glb(rig_id: str, out_dir: str) -> str:
    """Export all scene mesh & empty objects to a single binary GLB v2 (RH Y-Up, -Z forward)."""
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f'{rig_id}.glb')

    bpy.ops.object.select_all(action='DESELECT')
    total_tris = 0
    for obj in bpy.context.scene.objects:
        if obj.type in ('MESH', 'EMPTY'):
            obj.select_set(True)
            if obj.type == 'MESH':
                add_box_uv(obj, scale=0.45)
                obj.data.calc_loop_triangles()
                total_tris += len(obj.data.loop_triangles)

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f'[EXPORT] {rig_id}.glb -> {size_kb:.1f} KB | {total_tris} tris | {out_path}')
    return out_path
