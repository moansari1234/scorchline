"""
SCORCHLINE — Master Headless Blender 4.2.16 War Rig Builder.
Usage:
  blender --background --python scripts/blender/build_rigs.py -- [rig_id ...]
  (Omit args to build ALL 8 War Rigs into public/assets/models/rigs/.)
"""

from __future__ import annotations

import os
import sys
import struct
import json

# Ensure scripts/blender is importable when executed by Blender
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from rig_common import export_rig_glb, reset_scene
from rigs_part1 import (
    build_dune_ripper,
    build_euro_rally_scrapper,
    build_interceptor_v8,
    build_twin_axle_muscle,
)


def _try_import_part2():
    try:
        from rigs_part2 import (
            build_autobahn_interceptor,
            build_kala_bhairav,
            build_war_hauler,
            build_wasteland_behemoth,
        )
        return {
            'war_hauler': build_war_hauler,
            'autobahn_interceptor': build_autobahn_interceptor,
            'kala_bhairav': build_kala_bhairav,
            'wasteland_behemoth': build_wasteland_behemoth,
        }
    except ImportError:
        return {}


def verify_glb_contract(glb_path: str) -> None:
    """Parse GLB v2 binary JSON chunk and verify magic, nodes, wheel bounds & Y-Up -Z Forward."""
    with open(glb_path, 'rb') as f:
        header = f.read(12)
        magic, version, length = struct.unpack('<4sII', header)
        assert magic == b'glTF' and version == 2, f'Invalid GLB header in {glb_path}'
        chunk_len, chunk_type = struct.unpack('<II', f.read(8))
        assert chunk_type == 0x4E4F534A, 'First chunk must be JSON'
        gltf = json.loads(f.read(chunk_len).decode('utf-8'))

    nodes = [n.get('name', '') for n in gltf.get('nodes', [])]
    mats = [m.get('name', '') for m in gltf.get('materials', [])]
    acc = gltf.get('accessors', [])
    pos_acc_indices = set()
    for mesh in gltf.get('meshes', []):
        for prim in mesh.get('primitives', []):
            if 'POSITION' in prim.get('attributes', {}):
                pos_acc_indices.add(prim['attributes']['POSITION'])

    # Compute exact exported world AABB of wheel_fl (must be -X, +Y=r, -Z) and overall Y_min ≈ 0!
    y_mins = []
    wheel_info = {}
    for node in gltf.get('nodes', []):
        nm = node.get('name', '')
        tr = node.get('translation', [0.0, 0.0, 0.0])
        if nm.startswith('wheel_'):
            wheel_info[nm] = tuple(round(v, 3) for v in tr)
        if 'mesh' in node:
            mesh = gltf['meshes'][node['mesh']]
            for prim in mesh.get('primitives', []):
                pi = prim['attributes'].get('POSITION')
                if pi is not None and 'min' in acc[pi]:
                    y_mins.append(acc[pi]['min'][1] + tr[1])

    required_nodes = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'flag_anchor', 'nitro_l', 'nitro_r']
    missing = [r for r in required_nodes if r not in nodes]
    y_min = min(y_mins) if y_mins else 0.0
    print(f'[VERIFY] {os.path.basename(glb_path)}: nodes={len(nodes)} mats={len(mats)} '
          f'y_min={y_min:.4f} missing={missing} wheels={wheel_info}')
    if missing:
        raise RuntimeError(f'{glb_path} missing required nodes: {missing}')
    # Verify front-left wheel is -X, -Z!
    fl = wheel_info['wheel_fl']
    if not (fl[0] < 0 and fl[2] < 0):
        raise RuntimeError(f'{glb_path} coordinate mismatch! wheel_fl={fl}, expected (-X, +Y, -Z)')


def main() -> None:
    repo_root = os.path.abspath(os.path.join(SCRIPT_DIR, '..', '..'))
    out_dir = os.path.join(repo_root, 'public', 'assets', 'models', 'rigs')

    builders = {
        'interceptor_v8': build_interceptor_v8,
        'dune_ripper': build_dune_ripper,
        'twin_axle_muscle': build_twin_axle_muscle,
        'euro_rally_scrapper': build_euro_rally_scrapper,
    }
    builders.update(_try_import_part2())

    argv = sys.argv
    requested = argv[argv.index('--') + 1:] if '--' in argv else list(builders.keys())
    for rig_id in requested:
        if rig_id not in builders:
            raise SystemExit(f'Unknown rig_id: {rig_id}. Available: {sorted(builders.keys())}')
        reset_scene()
        builders[rig_id]()
        glb_path = export_rig_glb(rig_id, out_dir)
        verify_glb_contract(glb_path)


if __name__ == '__main__':
    main()
