"""
Blender 4.x Cycles GPU Lightmap & Ambient Occlusion baker for 长安街突围.

Reconstructs exact world-space architecture from tools/colab/scene_layout.json
and bakes three mobile-friendly WebP maps into public/cinema/lightmaps/:
  - core_ground_ao.webp       (2048x2048, distance-bounded ray-traced contact AO)
  - core_ground_gi.webp       (1024x1024, diffuse indirect bounce + red-wall bleed)
  - openworld_ground_ao.webp  (2048x2048, 300m x 220m outer district contact AO)

Also emits public/cinema/lightmaps/manifest.json plus visual preview PNGs for
instant verification inside Google Colab.

Usage:
  blender --background --python tools/colab/bake_scene_lightmap.py -- \
      --layout tools/colab/scene_layout.json \
      --out-dir public/cinema/lightmaps \
      --preset fast
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector


def three_to_blender(x: float, y: float, z: float) -> Vector:
    """Convert Three.js Y-up (x, y, z) to Blender Z-up (x, -z, y)."""
    return Vector((x, -z, y))


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []

    p = argparse.ArgumentParser(description="Bake Cycles GPU AO/GI maps for Changan Escape 3D")
    p.add_argument("--layout", default="tools/colab/scene_layout.json")
    p.add_argument("--out-dir", default="public/cinema/lightmaps")
    p.add_argument("--preview-dir", default="tools/colab/previews")
    p.add_argument("--preset", choices=["fast", "cinema"], default="fast")
    p.add_argument("--ao-floor", type=float, default=0.22, help="Soft lower floor for AO shadows (0..0.6)")
    p.add_argument("--skip-gi", action="store_true")
    p.add_argument("--skip-openworld", action="store_true")
    p.add_argument("--skip-render-preview", action="store_true")
    return p.parse_args(argv)


def configure_cycles(scene: bpy.types.Scene, samples: int, use_denoising: bool = True) -> str:
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 1
    scene.cycles.transmission_bounces = 0
    scene.cycles.transparent_max_bounces = 2
    scene.cycles.sample_clamp_indirect = 4.0

    # Auto-detect best GPU backend inside Colab / desktop Linux / macOS
    chosen_backend = "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for backend in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                matches = [d for d in prefs.devices if d.type == backend]
                if matches:
                    for d in prefs.devices:
                        d.use = d.type == backend
                    scene.cycles.device = "GPU"
                    chosen_backend = f"{backend} ({matches[0].name})"
                    break
            except Exception:
                continue
        if chosen_backend == "CPU":
            scene.cycles.device = "CPU"
    except Exception:
        scene.cycles.device = "CPU"

    scene.cycles.use_denoising = use_denoising
    if use_denoising:
        try:
            scene.cycles.denoiser = "OPENIMAGEDENOISE"
            scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        except Exception:
            scene.cycles.use_denoising = False

    print(f"[bake] Cycles backend: {chosen_backend}, samples={samples}, denoise={scene.cycles.use_denoising}")
    return chosen_backend


def make_diffuse_mat(name: str, rgb: tuple[float, float, float], roughness: float = 0.85) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_ao_bake_mat(name: str, image: bpy.types.Image, distance: float, ao_samples: int) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = ao_samples
    ao.inside = False
    ao.only_local = False
    ao.inputs["Distance"].default_value = distance
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.select = True
    nt.nodes.active = tex
    nt.links.new(ao.outputs["AO"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def make_gi_bake_mat(name: str, image: bpy.types.Image) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.96
    bsdf.inputs["Metallic"].default_value = 0.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.select = True
    nt.nodes.active = tex
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def add_box(
    name: str,
    cx: float,
    cy_three: float,
    cz_three: float,
    sx: float,
    sy_three: float,
    sz_three: float,
    mat: bpy.types.Material,
    collection: bpy.types.Collection,
    rot_y_three: float = 0.0,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sz_three, sy_three, 1.0)))
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = three_to_blender(cx, cy_three, cz_three)
    if rot_y_three != 0.0:
        obj.rotation_euler = Euler((0.0, 0.0, rot_y_three), "XYZ")
    obj.data.materials.append(mat)
    collection.objects.link(obj)
    return obj


def add_cylinder(
    name: str,
    cx: float,
    cy_three: float,
    cz_three: float,
    radius_bottom: float,
    radius_top: float,
    height: float,
    segments: int,
    mat: bpy.types.Material,
    collection: bpy.types.Collection,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius_bottom,
        radius2=radius_top,
        depth=height,
    )
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = three_to_blender(cx, cy_three, cz_three)
    obj.data.materials.append(mat)
    collection.objects.link(obj)
    return obj


def add_hip_roof(
    name: str,
    cx: float,
    base_y_three: float,
    cz_three: float,
    width_x: float,
    depth_z: float,
    height: float,
    mat: bpy.types.Material,
    collection: bpy.types.Collection,
) -> bpy.types.Object:
    """Create a 4-sided pitched hip roof matching Three.js ConeGeometry(r, h, 4) rotated pi/4."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    hw = width_x * 0.5
    hd = depth_z * 0.5
    ridge_hw = max(0.0, hw - hd) * 0.72 if width_x >= depth_z else 0.0
    ridge_hd = max(0.0, hd - hw) * 0.72 if depth_z > width_x else 0.0

    v0 = bm.verts.new((-hw, -hd, 0.0))
    v1 = bm.verts.new((hw, -hd, 0.0))
    v2 = bm.verts.new((hw, hd, 0.0))
    v3 = bm.verts.new((-hw, hd, 0.0))

    if ridge_hw > 0.05:
        r0 = bm.verts.new((-ridge_hw, 0.0, height))
        r1 = bm.verts.new((ridge_hw, 0.0, height))
        bm.faces.new((v0, v1, r1, r0))
        bm.faces.new((v1, v2, r1))
        bm.faces.new((v2, v3, r0, r1))
        bm.faces.new((v3, v0, r0))
    elif ridge_hd > 0.05:
        r0 = bm.verts.new((0.0, -ridge_hd, height))
        r1 = bm.verts.new((0.0, ridge_hd, height))
        bm.faces.new((v0, v1, r0))
        bm.faces.new((v1, v2, r1, r0))
        bm.faces.new((v2, v3, r1))
        bm.faces.new((v3, v0, r0, r1))
    else:
        apex = bm.verts.new((0.0, 0.0, height))
        bm.faces.new((v0, v1, apex))
        bm.faces.new((v1, v2, apex))
        bm.faces.new((v2, v3, apex))
        bm.faces.new((v3, v0, apex))
    bm.faces.new((v3, v2, v1, v0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = three_to_blender(cx, base_y_three, cz_three)
    obj.data.materials.append(mat)
    collection.objects.link(obj)
    return obj


def create_ground_bake_plane(
    name: str,
    min_x: float,
    max_x: float,
    min_z: float,
    max_z: float,
    z_height: float,
    collection: bpy.types.Collection,
) -> bpy.types.Object:
    """
    Create flat ground plane whose UVs align identically to Three.js PlaneGeometry
    rotated -PI/2 around X:
      image top row (v=1)  -> North (min_z)
      image left col (u=0) -> West  (min_x)
    """
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    # Order SW -> SE -> NE -> NW so cross product points strictly +Z in Blender
    v_sw = bm.verts.new((min_x, -max_z, z_height))
    v_se = bm.verts.new((max_x, -max_z, z_height))
    v_ne = bm.verts.new((max_x, -min_z, z_height))
    v_nw = bm.verts.new((min_x, -min_z, z_height))
    face = bm.faces.new((v_sw, v_se, v_ne, v_nw))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def build_architecture(
    layout: dict,
    include_open_world: bool,
    collection: bpy.types.Collection,
) -> dict[str, bpy.types.Material]:
    mats = {
        "red_wall": make_diffuse_mat("RedWall", (0.56, 0.14, 0.11), 0.82),
        "gold_tile": make_diffuse_mat("GoldTile", (0.76, 0.56, 0.18), 0.42),
        "hutong": make_diffuse_mat("HutongBrick", (0.38, 0.37, 0.34), 0.9),
        "roof": make_diffuse_mat("GreyRoof", (0.20, 0.21, 0.22), 0.88),
        "marble": make_diffuse_mat("Marble", (0.84, 0.82, 0.78), 0.62),
        "granite": make_diffuse_mat("Granite", (0.64, 0.62, 0.58), 0.74),
        "tent_a": make_diffuse_mat("TentBlue", (0.20, 0.36, 0.48), 0.9),
        "tent_b": make_diffuse_mat("TentOchre", (0.62, 0.49, 0.24), 0.9),
        "bark": make_diffuse_mat("Bark", (0.22, 0.18, 0.14), 0.94),
        "foliage": make_diffuse_mat("Foliage", (0.22, 0.36, 0.18), 0.78),
        "metal": make_diffuse_mat("Metal", (0.24, 0.26, 0.28), 0.55),
        "concrete": make_diffuse_mat("Concrete", (0.34, 0.33, 0.31), 0.88),
    }

    def add_box_entry(b: dict, is_outer: bool = False) -> None:
        w = b["maxX"] - b["minX"]
        d = b["maxZ"] - b["minZ"]
        h = b["height"]
        cx = (b["minX"] + b["maxX"]) * 0.5
        cz = (b["minZ"] + b["maxZ"]) * 0.5
        kind = b["kind"]
        bid = b["id"]

        if kind == "city_wall":
            add_box(bid, cx, h * 0.5, cz, w, h, d, mats["red_wall"], collection)
            add_box(f"{bid}_cap", cx, h + 0.25, cz, w, 0.72, d + 0.7, mats["gold_tile"], collection)
            add_box(f"{bid}_trim", cx, 0.18, b["maxZ"] + 0.15, w, 0.36, 0.6, mats["marble"], collection)
        elif kind == "gatehouse":
            add_box(bid, cx, 4.4, cz, w, 8.8, d, mats["red_wall"], collection)
            add_box("gate_upper", cx, 11.4, cz, 30.0, 5.4, 8.2, mats["red_wall"], collection)
            add_box("gate_lower_eave", cx, 10.42, cz, 36.4, 1.05, 12.6, mats["gold_tile"], collection)
            add_hip_roof("gate_roof", cx, 14.4, cz, 35.2, 11.4, 4.1, mats["gold_tile"], collection)
            add_box("gate_rail", cx, 0.42, b["maxZ"] + 3.1, 36.0, 0.84, 0.46, mats["marble"], collection)
            for hx in (-13.5, 13.5):
                add_box(f"huabiao_base_{hx}", hx, 0.45, b["maxZ"] + 3.5, 1.7, 0.9, 1.7, mats["marble"], collection)
                add_cylinder(f"huabiao_col_{hx}", hx, 3.8, b["maxZ"] + 3.5, 0.56, 0.42, 7.6, 10, mats["marble"], collection)
        elif kind == "memorial_hall" and not is_outer:
            add_box(bid, cx, h * 0.5, cz, w, h, d, mats["granite"], collection)
            add_box("mem_plinth", cx, 0.86, cz, 53.4, 1.72, 14.4, mats["marble"], collection)
            add_box("mem_soffit", cx, h + 0.36, cz, 54.4, 0.36, 15.0, mats["roof"], collection)
            add_box("mem_cornice", cx, h + 1.16, cz, 54.8, 1.48, 15.2, mats["gold_tile"], collection)
            add_box("mem_upper_roof", cx, h + 2.28, cz, 50.6, 0.92, 12.2, mats["gold_tile"], collection)
            # 11 north colonnade columns matching world.ts
            for col_x in range(-20, 21, 4):
                add_box(f"mem_col_base_{col_x}", col_x, 1.94, b["minZ"] - 0.32, 1.52, 0.46, 1.52, mats["marble"], collection)
                add_cylinder(f"mem_col_{col_x}", col_x, 6.26, b["minZ"] - 0.32, 0.56, 0.48, 8.15, 12, mats["marble"], collection)
            # Entrance staircase
            for st in range(5):
                add_box(f"mem_step_{st}", cx, 0.17 + st * 0.31, b["minZ"] - 2.6 + st * 0.48, 11.6, 0.34, 0.56, mats["granite"], collection)
            for side in (-1, 1):
                add_box(f"mem_cheek_{side}", side * 6.1, 0.7, b["minZ"] - 1.5, 0.65, 1.4, 2.7, mats["marble"], collection)
        elif kind == "memorial_hall" and is_outer:
            add_box(bid, cx, h * 0.5, cz, w, h, d, mats["marble"], collection)
            add_box(f"{bid}_cornice", cx, h - 0.12, cz, w + 0.52, 0.34, d + 0.52, mats["marble"], collection)
            add_box(f"{bid}_cap", cx, h + 0.28, cz, w + 0.44, 0.72, d + 0.44, mats["roof"], collection)
            if "clinic" in bid:
                add_box(f"{bid}_canopy", cx, 3.4, b["minZ"] - 1.3, 6.8, 0.36, 2.8, mats["marble"], collection)
                for px in (-2.8, 2.8):
                    add_cylinder(f"{bid}_pcol_{px}", cx + px, 1.65, b["minZ"] - 2.3, 0.18, 0.16, 3.3, 8, mats["marble"], collection)
        elif kind == "monument":
            add_box("mon_step1", cx, 0.36, cz, 15.2, 0.72, 15.2, mats["marble"], collection)
            add_box("mon_step2", cx, 1.16, cz, 11.6, 0.92, 11.6, mats["marble"], collection)
            add_box("mon_plinth", cx, 3.65, cz, 6.3, 4.4, 6.3, mats["granite"], collection)
            add_box("mon_collar", cx, 5.9, cz, 6.8, 0.45, 6.8, mats["marble"], collection)
            add_box("mon_obelisk", cx, 14.8, cz, 3.4, 18.0, 2.2, mats["granite"], collection)
            add_hip_roof("mon_cap", cx, 23.8, cz, 3.75, 3.75, 2.2, mats["marble"], collection)
            for s in range(4):
                add_box(f"mon_st_{s}", cx, 0.14 + s * 0.24, 9.5 + s * 0.65, 6.8, 0.28, 0.78, mats["marble"], collection)
        elif kind == "hutong":
            add_box(bid, cx, h * 0.5, cz, w, h, d, mats["hutong"], collection)
            add_box(f"{bid}_eave", cx, h + 0.18, cz, w + 0.85, 0.36, d + 0.85, mats["roof"], collection)
            if not is_outer or (w <= 26.0 and d <= 20.0):
                add_hip_roof(f"{bid}_roof", cx, h + 0.32, cz, w + 0.95, d + 0.95, 2.15, mats["roof"], collection)
            else:
                add_box(f"{bid}_cap", cx, h + 0.28, cz, w + 0.44, 0.72, d + 0.44, mats["roof"], collection)
        elif kind == "camp_tent":
            mat = mats["tent_a"] if bid == "tent-a" else mats["tent_b"]
            add_hip_roof(bid, cx, 0.04, cz, w, d, h * 0.96, mat, collection)
        elif kind == "underpass_wall":
            add_box(bid, cx, h * 0.5, cz, w, h, d, mats["concrete"], collection)
        elif kind == "railing":
            # Gatehouse already includes its balustrade block; skip duplicate
            return
        elif kind == "prop":
            if bid.startswith("huabiao-") or bid.startswith("tree-"):
                return
            if bid.startswith("lamp-"):
                add_cylinder(bid, cx, 3.6, cz, 0.14, 0.09, 7.2, 6, mats["metal"], collection)
            elif bid.startswith("flagpole"):
                add_cylinder(bid, cx, 0.4, cz, 0.9, 0.75, 0.8, 12, mats["marble"], collection)
                add_cylinder(f"{bid}_pole", cx, 9.6, cz, 0.14, 0.09, 18.5, 8, mats["metal"], collection)
            else:
                add_box(bid, cx, h * 0.5, cz, w, h, d, mats["concrete"], collection)

    for b in layout["coreColliders"]:
        add_box_entry(b, is_outer=False)

    # Underpass roofs (matching world.ts lines 808-809)
    for up in layout["underpasses"]:
        add_box(f"{up['id']}_roof", up["x"], 2.85, up["z"] + 0.2, 3.6, 0.35, 5.2, mats["concrete"], collection)

    # Core avenue trees (trunks + soft canopy shadow blockers)
    for i, tr in enumerate(layout["treeCoords"]):
        add_cylinder(f"tree_trunk_{i}", tr["x"], 1.8, tr["z"], 0.36, 0.22, 3.6, 8, mats["bark"], collection)
        mesh = bpy.data.meshes.new(f"tree_canopy_{i}")
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=2.3)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"tree_canopy_{i}", mesh)
        obj.location = three_to_blender(tr["x"], 5.2, tr["z"])
        obj.scale = (1.05, 1.05, 0.88)
        obj.data.materials.append(mats["foliage"])
        collection.objects.link(obj)

    if include_open_world:
        for b in layout["openWorldExtras"]:
            add_box_entry(b, is_outer=True)

    return mats


def save_image_webp_or_png(img: bpy.types.Image, out_path_webp: Path, quality: int = 86) -> Path:
    """Save a Blender image buffer to crisp WebP via Pillow (fallback to PNG if Pillow missing)."""
    w, h = img.size[0], img.size[1]
    pixels = list(img.pixels[:])
    # Blender stores rows bottom-to-top in img.pixels; flip vertically for standard top-down image
    try:
        import numpy as np
        from PIL import Image

        arr = np.array(pixels, dtype=np.float32).reshape((h, w, 4))
        arr = np.flipud(arr)
        rgb = np.clip(arr[:, :, :3], 0.0, 1.0)
        u8 = (rgb * 255.0 + 0.5).astype(np.uint8)
        out_path_webp.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(u8, mode="RGB").save(out_path_webp, format="WEBP", quality=quality, method=6)
        return out_path_webp
    except ImportError:
        png_path = out_path_webp.with_suffix(".png")
        png_path.parent.mkdir(parents=True, exist_ok=True)
        img.filepath_raw = str(png_path)
        img.file_format = "PNG"
        img.save()
        return png_path


def postprocess_ao_image(img: bpy.types.Image, ao_floor: float) -> None:
    try:
        import numpy as np

        w, h = img.size[0], img.size[1]
        arr = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
        rgb = np.clip(arr[:, :, :3], 0.0, 1.0)
        # Gentle power curve + lift floor so contact shadows stay cinematic, not pitch-black ink
        rgb = ao_floor + (1.0 - ao_floor) * np.power(rgb, 0.88)
        arr[:, :, :3] = rgb
        arr[:, :, 3] = 1.0
        img.pixels[:] = arr.ravel().tolist()
    except ImportError:
        pass


def postprocess_gi_image(img: bpy.types.Image, exposure: float = 1.15) -> None:
    try:
        import numpy as np

        w, h = img.size[0], img.size[1]
        arr = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
        rgb = np.clip(arr[:, :, :3] * exposure, 0.0, 1.0)
        # Linear -> sRGB encoding for Three.js SRGBColorSpace additive overlay
        srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.maximum(rgb, 1e-6), 1.0 / 2.4) - 0.055)
        arr[:, :, :3] = np.clip(srgb, 0.0, 1.0)
        arr[:, :, 3] = 1.0
        img.pixels[:] = arr.ravel().tolist()
    except ImportError:
        pass


def save_preview_png(img: bpy.types.Image, out_path: Path, max_dim: int = 1024) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        import numpy as np
        from PIL import Image

        w, h = img.size[0], img.size[1]
        arr = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
        arr = np.flipud(arr)
        u8 = (np.clip(arr[:, :, :3], 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)
        pil = Image.fromarray(u8, mode="RGB")
        if max(w, h) > max_dim:
            pil.thumbnail((max_dim, max_dim))
        pil.save(out_path, format="PNG")
    except ImportError:
        img.filepath_raw = str(out_path)
        img.file_format = "PNG"
        img.save()


def setup_world_for_gi(scene: bpy.types.Scene, preset: dict, repo_root: Path) -> None:
    world = bpy.data.worlds.new("ChanganGIWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    hdri_path = repo_root / preset["hdri"]
    if hdri_path.exists():
        env = nt.nodes.new("ShaderNodeTexEnvironment")
        env.image = bpy.data.images.load(str(hdri_path))
        bg.inputs["Strength"].default_value = 0.85
        nt.links.new(env.outputs["Color"], bg.inputs["Color"])
        print(f"[bake] Using repo HDRI for GI: {hdri_path}")
    else:
        sky = nt.nodes.new("ShaderNodeTexSky")
        sky.sky_type = "NISHITA"
        sky.sun_disc = False
        bg.inputs["Strength"].default_value = 0.25
        nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
        print("[bake] HDRI missing; using Nishita sky fallback")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Matching directional morning sun to drive real palace-red wall bounce light
    sx, sy, sz = preset["sunOffset"]
    sun_dir = three_to_blender(sx, sy, sz).normalized()
    sun_data = bpy.data.lights.new("MorningSun", type="SUN")
    sun_data.energy = float(preset["sunStrength"])
    sun_data.angle = math.radians(2.2)
    sun_data.color = (1.0, 0.94, 0.84)
    sun_obj = bpy.data.objects.new("MorningSun", sun_data)
    sun_obj.location = sun_dir * 60.0
    sun_obj.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun_obj)


def render_street_preview(scene: bpy.types.Scene, out_path: Path, samples: int = 32) -> None:
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 28.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    # Eye-level FPV standing on central square facing Gatehouse across Chang'an Ave
    cam_obj.location = three_to_blender(2.0, 2.2, 5.5)
    target = three_to_blender(0.0, 6.2, -38.0)
    direction = (target - cam_obj.location).normalized()
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    scene.cycles.samples = samples
    out_path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)


def bake_ao_pass(
    scene: bpy.types.Scene,
    plane: bpy.types.Object,
    name: str,
    res: int,
    distance: float,
    ao_samples: int,
    ao_floor: float,
    out_webp: Path,
    preview_png: Path,
) -> Path:
    t0 = time.time()
    img = bpy.data.images.new(name, width=res, height=res, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    mat = make_ao_bake_mat(f"{name}_Mat", img, distance=distance, ao_samples=ao_samples)
    plane.data.materials.clear()
    plane.data.materials.append(mat)

    bpy.ops.object.select_all(action="DESELECT")
    plane.select_set(True)
    bpy.context.view_layer.objects.active = plane

    scene.render.bake.margin = 4
    scene.render.bake.use_clear = True
    bpy.ops.object.bake(type="EMIT")

    postprocess_ao_image(img, ao_floor=ao_floor)
    saved = save_image_webp_or_png(img, out_webp, quality=86)
    save_preview_png(img, preview_png, max_dim=1024)
    print(f"[bake] {saved.name} ({res}x{res}, dist={distance}m) done in {time.time() - t0:.1f}s")
    return saved


def bake_gi_pass(
    scene: bpy.types.Scene,
    plane: bpy.types.Object,
    name: str,
    res: int,
    out_webp: Path,
    preview_png: Path,
) -> Path:
    t0 = time.time()
    img = bpy.data.images.new(name, width=res, height=res, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Linear Rec.709"
    mat = make_gi_bake_mat(f"{name}_Mat", img)
    plane.data.materials.clear()
    plane.data.materials.append(mat)

    bpy.ops.object.select_all(action="DESELECT")
    plane.select_set(True)
    bpy.context.view_layer.objects.active = plane

    scene.render.bake.margin = 4
    scene.render.bake.use_clear = True
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"})

    postprocess_gi_image(img, exposure=1.25)
    saved = save_image_webp_or_png(img, out_webp, quality=84)
    save_preview_png(img, preview_png, max_dim=1024)
    print(f"[bake] {saved.name} ({res}x{res} indirect GI) done in {time.time() - t0:.1f}s")
    return saved


def main() -> None:
    args = parse_args()
    layout_path = Path(args.layout).resolve()
    repo_root = layout_path.parents[2]
    out_dir = Path(args.out_dir).resolve()
    preview_dir = Path(args.preview_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    preview_dir.mkdir(parents=True, exist_ok=True)

    with layout_path.open("r", encoding="utf-8") as f:
        layout = json.load(f)

    if args.preset == "cinema":
        ao_cycles_samples, ao_node_samples, gi_samples, preview_samples = 24, 12, 96, 64
        core_ao_res, core_gi_res, ow_ao_res = 2048, 1024, 2048
    else:
        ao_cycles_samples, ao_node_samples, gi_samples, preview_samples = 12, 8, 48, 28
        core_ao_res, core_gi_res, ow_ao_res = 2048, 1024, 1536

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.view_settings.view_transform = "Raw"
    backend = configure_cycles(scene, samples=ao_cycles_samples, use_denoising=True)

    arch_col = bpy.data.collections.new("Architecture")
    scene.collection.children.link(arch_col)
    build_architecture(layout, include_open_world=not args.skip_openworld, collection=arch_col)

    core = layout["bakeRegions"]["core"]
    ow = layout["bakeRegions"]["openWorld"]
    manifest_maps: dict[str, dict] = {}

    # 1) Core square ray-traced contact AO
    core_plane = create_ground_bake_plane(
        "CoreGroundBake", core["minX"], core["maxX"], core["minZ"], core["maxZ"], 0.0, scene.collection
    )
    core_ao_file = bake_ao_pass(
        scene,
        core_plane,
        "CoreGroundAO",
        res=core_ao_res,
        distance=float(core["aoDistance"]),
        ao_samples=ao_node_samples,
        ao_floor=args.ao_floor,
        out_webp=out_dir / "core_ground_ao.webp",
        preview_png=preview_dir / "preview_core_ao.png",
    )
    manifest_maps["coreAo"] = {
        "file": core_ao_file.name,
        "minX": core["minX"],
        "maxX": core["maxX"],
        "minZ": core["minZ"],
        "maxZ": core["maxZ"],
        "yOffset": core["yOffsetAo"],
    }

    # 2) Core square indirect bounce GI (red-wall warm bleed + sky occlusion)
    setup_world_for_gi(scene, layout["lightingPresets"]["morning"], repo_root)
    if not args.skip_gi:
        scene.cycles.samples = gi_samples
        core_gi_file = bake_gi_pass(
            scene,
            core_plane,
            "CoreGroundGI",
            res=core_gi_res,
            out_webp=out_dir / "core_ground_gi.webp",
            preview_png=preview_dir / "preview_core_gi.png",
        )
        manifest_maps["coreGi"] = {
            "file": core_gi_file.name,
            "minX": core["minX"],
            "maxX": core["maxX"],
            "minZ": core["minZ"],
            "maxZ": core["maxZ"],
            "yOffset": core["yOffsetGi"],
        }

    # 3) Outer 300m x 220m Open World contact AO
    if not args.skip_openworld:
        scene.cycles.samples = ao_cycles_samples
        core_plane.hide_render = True
        ow_plane = create_ground_bake_plane(
            "OpenWorldGroundBake", ow["minX"], ow["maxX"], ow["minZ"], ow["maxZ"], -0.005, scene.collection
        )
        ow_ao_file = bake_ao_pass(
            scene,
            ow_plane,
            "OpenWorldGroundAO",
            res=ow_ao_res,
            distance=float(ow["aoDistance"]),
            ao_samples=max(4, ao_node_samples // 2),
            ao_floor=args.ao_floor,
            out_webp=out_dir / "openworld_ground_ao.webp",
            preview_png=preview_dir / "preview_openworld_ao.png",
        )
        manifest_maps["openWorldAo"] = {
            "file": ow_ao_file.name,
            "minX": ow["minX"],
            "maxX": ow["maxX"],
            "minZ": ow["minZ"],
            "maxZ": ow["maxZ"],
            "yOffset": ow["yOffsetAo"],
        }
        ow_plane.hide_render = True

    # 4) Street-level beauty preview render for visual sanity check
    if not args.skip_render_preview:
        core_plane.hide_render = False
        gi_neutral = make_diffuse_mat("SquarePaverPreview", (0.58, 0.56, 0.52), 0.86)
        core_plane.data.materials.clear()
        core_plane.data.materials.append(gi_neutral)
        # Add subtle wide skirt ground so horizon looks grounded
        create_ground_bake_plane("HorizonSkirt", -180, 180, -80, 180, -0.03, scene.collection).data.materials.append(
            gi_neutral
        )
        render_street_preview(scene, preview_dir / "preview_street_cycles.png", samples=preview_samples)
        print(f"[bake] Preview render saved: {preview_dir / 'preview_street_cycles.png'}")

    manifest = {
        "enabled": True,
        "version": 1,
        "preset": args.preset,
        "backend": backend,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "maps": manifest_maps,
    }
    manifest_path = out_dir / "manifest.json"
    with manifest_path.open("w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    print(f"[bake] Manifest written: {manifest_path}")
    for key, info in manifest_maps.items():
        fp = out_dir / info["file"]
        kb = fp.stat().st_size / 1024.0 if fp.exists() else 0.0
        print(f"  - {key}: {info['file']} ({kb:.1f} KB)")


if __name__ == "__main__":
    main()
