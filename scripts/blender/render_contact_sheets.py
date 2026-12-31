"""
SCORCHLINE — Render ALL 8 Final Rigged War Rigs into 4x2 Front-3/4 & Rear-3/4 Contact Sheets.
Also turns front wheels slightly left (+22 deg) so visual inspection proves clean wheel separation!
"""

from __future__ import annotations

import math
import os
import sys

import bpy
from mathutils import Vector

RIG_IDS = [
    'interceptor_v8', 'dune_ripper', 'twin_axle_muscle', 'euro_rally_scrapper',
    'war_hauler', 'autobahn_interceptor', 'kala_bhairav', 'wasteland_behemoth',
]


def setup_scene_studio() -> bpy.types.Camera:
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x = 640
    scene.render.resolution_y = 360
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    if hasattr(scene.eevee, 'taa_render_samples'):
        scene.eevee.taa_render_samples = 8
    if hasattr(scene.eevee, 'use_raytracing'):
        scene.eevee.use_raytracing = False
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = 0.25

    world = bpy.data.worlds.new('W')
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (0.05, 0.055, 0.07, 1.0)
    ramp.color_ramp.elements[1].position = 0.65
    ramp.color_ramp.elements[1].color = (0.50, 0.36, 0.24, 1.0)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.75
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])

    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=14.0, depth=0.14, location=(0.0, 0.0, -0.07))
    fl = bpy.context.active_object
    fm = bpy.data.materials.new('Floor')
    fm.use_nodes = True
    bsdf = fm.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.09, 0.095, 0.11, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.68
    fl.data.materials.append(fm)

    def area(nm, loc, tgt, energy, color):
        ld = bpy.data.lights.new(nm, 'AREA')
        ld.energy = energy
        ld.size = 4.5
        ld.color = color
        lo = bpy.data.objects.new(nm, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (tgt - lo.location).to_track_quat('-Z', 'Y').to_euler()

    area('K', (7.0, 7.5, 5.5), Vector((0, 0, 0.8)), 1350, (1.0, 0.86, 0.68))
    area('R', (-7.5, -6.5, 4.5), Vector((0, 0, 0.8)), 880, (0.60, 0.78, 1.0))
    area('T', (0.0, 0.0, 9.0), Vector((0, 0, 0.8)), 520, (0.95, 0.94, 0.98))

    cd = bpy.data.cameras.new('C')
    cd.lens = 48.0
    cam = bpy.data.objects.new('C', cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def stitch_4x2(paths: list[str], out_path: str) -> None:
    """Stitch 8 640x360 PNGs into a 2560x720 contact sheet using pure Blender image buffer ops!"""
    w, h = 640, 360
    sheet = bpy.data.images.new('sheet', width=w * 4, height=h * 2, alpha=False)
    dst = [0.0] * (w * 4 * h * 2 * 4)
    for idx, p in enumerate(paths):
        im = bpy.data.images.load(p)
        src = list(im.pixels[:])
        col = idx % 4
        row = 1 - (idx // 4)  # Top row first!
        x0, y0 = col * w, row * h
        for py in range(h):
            s_off = py * w * 4
            d_off = ((y0 + py) * (w * 4) + x0) * 4
            dst[d_off:d_off + w * 4] = src[s_off:s_off + w * 4]
        bpy.data.images.remove(im)
    sheet.pixels[:] = dst
    sheet.filepath_raw = out_path
    sheet.file_format = 'PNG'
    sheet.save()
    bpy.data.images.remove(sheet)
    print(f'[SHEET] Saved {out_path}')


def main() -> None:
    argv = sys.argv
    out_dir = argv[argv.index('--') + 1]
    rigs_dir = argv[argv.index('--') + 2]
    os.makedirs(out_dir, exist_ok=True)
    tmp_dir = os.path.join(out_dir, '_tiles')
    os.makedirs(tmp_dir, exist_ok=True)

    front_tiles, rear_tiles = [], []
    for rid in RIG_IDS:
        glb = os.path.join(rigs_dir, f'{rid}.glb')
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=glb)

        # Turn front wheels 20 deg left to prove clean wheel extraction!
        for wn in ('wheel_fl', 'wheel_fr'):
            wo = bpy.data.objects.get(wn)
            if wo:
                wo.rotation_euler.z = math.radians(20.0)

        xs, ys, zs = [], [], []
        for o in bpy.context.scene.objects:
            if o.type == 'MESH':
                for c in o.bound_box:
                    wc = o.matrix_world @ Vector(c)
                    xs.append(wc.x); ys.append(wc.y); zs.append(wc.z)
        center = Vector(((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5))
        size = Vector((max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)))
        rad = max(size.x, size.y, size.z) * 0.52

        cam = setup_scene_studio()
        dist = rad * 2.55

        fp = os.path.join(tmp_dir, f'{rid}_f.png')
        rp = os.path.join(tmp_dir, f'{rid}_r.png')

        # Front-3/4 (+Y is forward after glTF import into Blender!)
        cam.location = center + Vector((dist * 0.72, dist * 0.74, size.z * 0.45 + 0.55))
        cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.scene.render.filepath = fp
        bpy.ops.render.render(write_still=True)

        # Rear-3/4
        cam.location = center + Vector((-dist * 0.74, -dist * 0.74, size.z * 0.48 + 0.55))
        cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.scene.render.filepath = rp
        bpy.ops.render.render(write_still=True)

        front_tiles.append(fp)
        rear_tiles.append(rp)

    stitch_4x2(front_tiles, os.path.join(out_dir, 'rigs_front_sheet.png'))
    stitch_4x2(rear_tiles, os.path.join(out_dir, 'rigs_rear_sheet.png'))


if __name__ == '__main__':
    main()
