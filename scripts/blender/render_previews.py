"""
SCORCHLINE — Studio 3/4 Turnaround Preview Renderer (Headless Blender 4.2.16 EEVEE Next).
Usage:
  blender --background --python scripts/blender/render_previews.py -- <glb_path> <out_png_front> [out_png_rear]
"""

from __future__ import annotations

import math
import os
import sys

import bpy
from mathutils import Vector


def setup_studio(center: Vector, radius: float) -> bpy.types.Camera:
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    if hasattr(scene.eevee, 'taa_render_samples'):
        scene.eevee.taa_render_samples = 16
    if hasattr(scene.eevee, 'use_raytracing'):
        scene.eevee.use_raytracing = False
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = 0.25

    # Moody warm-horizon studio world gradient so chrome/paint/glass catch rich reflections!
    world = bpy.data.worlds.new('StudioWorld')
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (0.04, 0.045, 0.06, 1.0)
    ramp.color_ramp.elements[1].position = 0.65
    ramp.color_ramp.elements[1].color = (0.48, 0.34, 0.22, 1.0)
    e_top = ramp.color_ramp.elements.new(0.92)
    e_top.color = (0.14, 0.20, 0.30, 1.0)
    tex_coord = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tex_coord.outputs['Generated'], sep.inputs['Vector'])
    nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.65
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])

    # Turntable matte dark studio floor catching crisp contact shadow
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=max(6.0, radius * 2.8), depth=0.14, location=(0.0, 0.0, -0.07))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new('Floor')
    fmat.use_nodes = True
    bsdf = fmat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.08, 0.088, 0.10, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.62
    bsdf.inputs['Metallic'].default_value = 0.15
    floor.data.materials.append(fmat)

    # 3-Point Automotive Studio Lighting: Warm amber key + cool steel rim + soft fill
    def add_area(name, loc, target, energy, size, color):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        direction = target - lo.location
        lo.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

    add_area('KeyWarm', (radius * 2.2, radius * 2.4, radius * 1.9), center, 900.0 * (radius / 2.6) ** 2, 3.8, (1.0, 0.85, 0.65))
    add_area('RimCool', (-radius * 2.4, -radius * 2.0, radius * 1.5), center, 620.0 * (radius / 2.6) ** 2, 4.2, (0.58, 0.78, 1.0))
    add_area('TopSoft', (0.0, radius * 0.4, radius * 3.0), center, 340.0 * (radius / 2.6) ** 2, 5.0, (0.95, 0.94, 0.98))

    cd = bpy.data.cameras.new('Cam')
    cd.lens = 50.0
    cam = bpy.data.objects.new('Cam', cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def aim_camera(cam: bpy.types.Camera, loc: Vector, target: Vector) -> None:
    cam.location = loc
    cam.rotation_euler = (target - loc).to_track_quat('-Z', 'Y').to_euler()


def render_glb(glb_path: str, out_front: str, out_rear: str | None = None) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb_path)

    # Compute imported bounds (note: Blender glTF import rotates Y-up back to Z-up, +Y forward!)
    xs, ys, zs = [], [], []
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            for corner in o.bound_box:
                wc = o.matrix_world @ Vector(corner)
                xs.append(wc.x)
                ys.append(wc.y)
                zs.append(wc.z)
    center = Vector(((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5))
    size = Vector((max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)))
    radius = max(size.x, size.y, size.z) * 0.52
    print(f'[BOUNDS] {os.path.basename(glb_path)}: min=({min(xs):.3f},{min(ys):.3f},{min(zs):.3f}) '
          f'max=({max(xs):.3f},{max(ys):.3f},{max(zs):.3f}) size=({size.x:.2f}x{size.y:.2f}x{size.z:.2f})')

    cam = setup_studio(center, radius)
    os.makedirs(os.path.dirname(out_front), exist_ok=True)

    # 3/4 Front Hero View (remember Blender +Y is front nose after glTF import!)
    dist = radius * 2.55
    aim_camera(cam, center + Vector((dist * 0.72, dist * 0.76, size.z * 0.58 + 0.55)), center + Vector((0.0, 0.1, -0.05)))
    bpy.context.scene.render.filepath = out_front
    bpy.ops.render.render(write_still=True)

    if out_rear:
        aim_camera(cam, center + Vector((-dist * 0.74, -dist * 0.74, size.z * 0.62 + 0.55)), center + Vector((0.0, -0.05, -0.05)))
        bpy.context.scene.render.filepath = out_rear
        bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    argv = sys.argv
    args = argv[argv.index('--') + 1:] if '--' in argv else []
    if len(args) < 2:
        raise SystemExit('Usage: render_previews.py -- <glb> <out_front> [out_rear]')
    render_glb(args[0], args[1], args[2] if len(args) > 2 else None)
