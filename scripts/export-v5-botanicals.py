"""Read-only V5 botanical source -> independent, simplified glTF assets.

Run: /Applications/Blender.app/Contents/MacOS/Blender -b \
  /Users/claraescobar/Documents/Amphibious-Territories/Amphibious_Territories_Botanical_Collection_v5.blend \
  --python scripts/export-v5-botanicals.py
Never saves the source .blend. All destructive operations happen on temporary copies.
"""
import json
import os
from collections import defaultdict
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public/projects/amphibious-territories/models/v5"
OUT.mkdir(parents=True, exist_ok=True)
SOURCE = "Amphibious_Territories_Botanical_Collection_v5.blend"
assert Path(bpy.data.filepath).name == SOURCE, "The V5 source must be explicitly opened"

SPECS = {
    "renaco": ("Ficus trigona", "Renaco • below ground", "Renaco • syconia"),
    "punga": ("Pseudobombax munguba", "Punga • below ground", "Punga • capsules"),
    "timareo": ("Laetia corymbulosa • II", "Timareo • below ground", "Timareo • ripe fruit"),
}
RATIOS = {"near": 0.20, "medium": 0.075, "far": 0.025}
REPORT = {}


def material(source):
    name = source.name if source else "Unpainted bark"
    result = bpy.data.materials.get("Web V5 • " + name)
    if result:
        return result
    result = bpy.data.materials.new("Web V5 • " + name)
    result.use_nodes = True
    nodes = result.node_tree.nodes
    nodes.clear()
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    output = nodes.new("ShaderNodeOutputMaterial")
    result.node_tree.links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])
    if source and source.use_nodes:
        original = next((n for n in source.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if original:
            bsdf.inputs["Base Color"].default_value = original.inputs["Base Color"].default_value[:]
            bsdf.inputs["Roughness"].default_value = original.inputs["Roughness"].default_value
        # The V5 kapok bark/cap palette includes packed photographic atlases.
        if name in {"KapokBark", "KapokBranch", "Cap_02"}:
            image = next((n.image for n in source.node_tree.nodes
                          if n.type == "TEX_IMAGE" and n.image), None)
            if image:
                tex = nodes.new("ShaderNodeTexImage")
                tex.image = image
                result.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if name == "Renaco • furrow":
        bsdf.inputs["Base Color"].default_value = (0.18, 0.15, 0.105, 1)
    if name == "New cambium":
        bsdf.inputs["Base Color"].default_value = (0.19, 0.16, 0.105, 1)
    if name == "Unpainted bark":
        bsdf.inputs["Base Color"].default_value = (0.25, 0.25, 0.20, 1)
    return result


def duplicate(source, collection):
    obj = source.copy()
    obj.data = source.data.copy()
    obj.animation_data_clear()
    obj.parent = None
    obj.matrix_world = source.matrix_world.copy()
    collection.objects.link(obj)
    if obj.type == "CURVE":
        obj.data.resolution_u = 1
        obj.data.bevel_resolution = 0
        obj.data.resolution_u = 1
    for idx, mat in enumerate(obj.data.materials):
        obj.data.materials[idx] = material(mat)
    return obj


def decimate(obj, ratio):
    if obj.type != "MESH" or len(obj.data.polygons) < 200:
        return
    mod = obj.modifiers.new("Web LOD", "DECIMATE")
    mod.ratio = ratio
    bpy.context.view_layer.objects.active = obj
    try:
        bpy.ops.object.modifier_apply(modifier=mod.name)
    except RuntimeError:
        obj.modifiers.remove(mod)


def temp_scene(name):
    scene = bpy.data.scenes.new(name)
    bpy.context.window.scene = scene
    collection = bpy.data.collections.new(name + " geometry")
    scene.collection.children.link(collection)
    return scene, collection


def export(name, sources, ratio, curve_stride=1):
    scene, collection = temp_scene(name)
    objects = []
    for idx, src in enumerate(sources):
        if src.type == "CURVE" and idx % curve_stride:
            continue
        obj = duplicate(src, collection)
        if obj.type == "MESH":
            decimate(obj, ratio)
        objects.append(obj)
    # Convert curves as a batch, then join meshes by material signature to
    # reduce glTF nodes/draw calls. Preserve transforms and UV coordinates.
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        if obj.type == "CURVE":
            obj.select_set(True)
    curves = [obj for obj in objects if obj.type == "CURVE"]
    if curves:
        bpy.context.view_layer.objects.active = curves[0]
        bpy.ops.object.convert(target="MESH")
    meshes = [o for o in collection.objects if o.type == "MESH"]
    buckets = defaultdict(list)
    for obj in meshes:
        signature = tuple(mat.name if mat else "" for mat in obj.data.materials)
        buckets[signature].append(obj)
    for group in buckets.values():
        if len(group) < 2:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in group:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        bpy.ops.object.join()
    bpy.ops.object.select_all(action="DESELECT")
    meshes = [obj for obj in collection.objects if obj.type == "MESH"]
    for obj in meshes:
        obj.select_set(True)
    if meshes:
        bpy.context.view_layer.objects.active = meshes[0]
        path = OUT / (name + ".glb")
        bpy.ops.export_scene.gltf(
            filepath=str(path), export_format="GLB", use_selection=True,
            export_apply=True, export_yup=True,
            export_normals=True, export_texcoords=True, export_materials="EXPORT",
            export_animations=False, export_cameras=False, export_lights=False,
            export_image_format="AUTO",
        )
        REPORT[name] = {"objects": len(meshes),
                        "polygons": sum(len(obj.data.polygons) for obj in meshes),
                        "bytes": path.stat().st_size}
        print("EXPORTED", name, REPORT[name], flush=True)
    bpy.context.window.scene = bpy.data.scenes["04_Botanical_Collection"]
    bpy.data.scenes.remove(scene)


def canopy_sources(species, level):
    collection = bpy.data.collections[SPECS[species][0]]
    main = list(collection.objects)
    if species == "renaco":
        # Preserve the mature fig silhouette and aerial roots; omit thousands
        # of hair-thin twigs and unseasoned fruit from the default tree asset.
        keep = [o for o in main if o.type == "MESH"]
        if level == "near":
            keep += [o for i, o in enumerate(main) if o.type == "CURVE" and i % 8 == 0]
        return keep
    if species == "punga":
        return [o for o in main if o.type == "MESH"]
    # The Timareo II crown has thousands of individually modeled leaf sprays.
    # Spread a deterministic subsample around the whole crown, not one quadrant.
    stride = {"near": 10, "medium": 22, "far": 48}[level]
    sprays = [o for o in main if o.type == "MESH"]
    wood = [o for o in main if o.type == "CURVE" and
            (o.name.startswith(("Bole", "Crown arm", "Secondary")) or
             (level == "near" and o.name.startswith("Tertiary")))]
    return wood + sprays[::stride]


for species in SPECS:
    for level, ratio in RATIOS.items():
        export(f"{species}-{level}", canopy_sources(species, level), ratio,
               curve_stride=1 if level == "near" else 3)
    # Root meshes are separate and never requested by the above-ground loader.
    roots = list(bpy.data.collections[SPECS[species][1]].objects)
    if roots:
        export(f"{species}-roots", roots, 0.12, curve_stride=1 if species != "timareo" else 4)
    if species == "timareo":
        fruit = list(bpy.data.collections[SPECS[species][2]].objects)
        export("timareo-fruit", fruit[::12], 0.5)

(OUT / "manifest.json").write_text(json.dumps({
    "source": bpy.data.filepath, "species": REPORT,
    "note": "Botanical reconstructions from V5; selective decimation and simplified PBR materials, not field scans.",
}, indent=2))
