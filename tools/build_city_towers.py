"""Genera blender/city-towers.glb: cluster de edificios para el modal de ciudad.

Uso:
    "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b -P tools/build_city_towers.py

El modelo es una plaza hexagonal con un skyline de 7 torres y 5 bloques bajos:
cada torre lleva podio, fuste con bandas de ventanas emisivas, rotulo
luminoso, remate escalonado, caseta de azotea y (en dos de ellas) aguja.
Se exporta sin Draco y tools/embed_city_towers.py lo incrusta en base64
dentro de CityTowersModel.html.
"""

import math
import os

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(ROOT, "blender", "city-towers.glb")

ACCENTS = [
    (0.36, 0.90, 1.00),   # cian
    (1.00, 0.72, 0.18),   # ambar
    (1.00, 0.38, 0.44),   # coral
    (0.34, 0.90, 0.66),   # verde
    (0.77, 0.71, 0.99),   # violeta
]

# (x, y, ancho, alto, acento, aguja)
TOWERS = [
    (0.00, -0.10, 0.78, 3.05, 1, True),    # torre principal, centro
    (-0.98, -0.45, 0.62, 2.25, 0, False),
    (0.94, -0.55, 0.58, 1.95, 4, False),
    (-0.55, 0.66, 0.52, 1.55, 2, False),
    (0.62, 0.70, 0.54, 1.70, 0, True),
    (-1.18, 0.34, 0.44, 1.15, 3, False),
    (1.20, 0.30, 0.42, 1.05, 1, False),
]

# Bloques bajos de relleno (x, y, ancho, alto)
BLOCKS = [
    (-0.34, -0.80, 0.38, 0.62),
    (0.36, -0.86, 0.34, 0.48),
    (0.05, 0.98, 0.36, 0.55),
    (-0.82, -0.98, 0.30, 0.40),
    (0.98, -0.05, 0.32, 0.44),
]


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.objects):
        for item in list(block):
            try:
                block.remove(item)
            except Exception:
                pass


def material(name, color, metallic=0.5, roughness=0.4, emission=None, strength=2.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = metallic
        if "Roughness" in bsdf.inputs:
            bsdf.inputs["Roughness"].default_value = roughness
        if emission is not None:
            for key in ("Emission Color", "Emission"):
                if key in bsdf.inputs:
                    bsdf.inputs[key].default_value = (*emission, 1.0)
                    break
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def box(name, size, location, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0], size[1], size[2])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    return obj


def cylinder(name, radius, depth, location, mat, vertices=12):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices, radius=radius, depth=depth, location=location
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def build():
    clear_scene()

    body = material("tower_body", (0.045, 0.085, 0.125), metallic=0.70, roughness=0.30)
    body2 = material("tower_body_alt", (0.075, 0.135, 0.185), metallic=0.65, roughness=0.34)
    roof = material("tower_roof", (0.030, 0.055, 0.080), metallic=0.55, roughness=0.45)
    plate = material("plaza", (0.022, 0.040, 0.058), metallic=0.45, roughness=0.55)
    plate2 = material("plaza_tile", (0.040, 0.068, 0.092), metallic=0.40, roughness=0.55)
    bands = [
        material("band_%d" % i, (c[0] * 0.30, c[1] * 0.30, c[2] * 0.30), 0.30, 0.28, emission=c, strength=3.2)
        for i, c in enumerate(ACCENTS)
    ]
    rim = material("plaza_rim", (0.10, 0.09, 0.06), 0.35, 0.35, emission=(1.00, 0.72, 0.18), strength=1.4)

    # Plaza: hexagono bajo con borde elevado y anillo luminoso.
    cylinder("plaza", 1.55, 0.10, (0, 0, 0.05), plate, vertices=6)
    cylinder("plaza_top", 1.46, 0.03, (0, 0, 0.115), plate2, vertices=6)
    cylinder("plaza_rim", 1.50, 0.035, (0, 0, 0.135), rim, vertices=6)
    for index in range(3):
        angle = index * (math.pi * 2 / 3) + 0.5
        px, py = math.cos(angle) * 0.95, math.sin(angle) * 0.95
        box("tile_%d" % index, (0.52, 0.16, 0.012), (px, py, 0.135), plate2)

    def tower(index, x, y, width, height, accent, spire):
        band = bands[accent]
        base_z = 0.13
        tier1_h = height * 0.13
        tier2_h = height * 0.63
        tier3_h = height * 0.15
        tier4_h = height * 0.09

        box("t_%d_podium" % index, (width * 1.34, width * 1.34, tier1_h), (x, y, base_z + tier1_h / 2), body2)

        shaft_z = base_z + tier1_h
        box("t_%d_shaft" % index, (width, width, tier2_h), (x, y, shaft_z + tier2_h / 2), body)
        floors = max(2, min(4, int(height)))
        for f in range(floors):
            frac = (f + 1) / (floors + 1)
            box(
                "t_%d_band_%d" % (index, f),
                (width * 1.03, width * 1.03, max(0.01, height * 0.01)),
                (x, y, shaft_z + tier2_h * frac),
                band,
            )
        # rotulo luminoso en el fuste
        box(
            "t_%d_sign" % index,
            (width * 0.22, width * 1.04, height * 0.05),
            (x + width * 0.4, y, shaft_z + tier2_h * 0.58),
            band,
        )

        step_z = shaft_z + tier2_h
        box("t_%d_step" % index, (width * 0.72, width * 0.72, tier3_h), (x, y, step_z + tier3_h / 2), body2)

        crown_z = step_z + tier3_h
        box("t_%d_crown" % index, (width * 0.46, width * 0.46, tier4_h), (x, y, crown_z + tier4_h / 2), body)
        box(
            "t_%d_cap" % index,
            (width * 0.50, width * 0.50, tier4_h * 0.5),
            (x, y, crown_z + tier4_h * 0.78),
            band,
        )
        box(
            "t_%d_roofbox" % index,
            (width * 0.28, width * 0.28, height * 0.045),
            (x - width * 0.22, y + width * 0.22, crown_z + tier4_h + height * 0.022),
            roof,
        )
        if spire:
            top = crown_z + tier4_h
            cylinder("t_%d_mast" % index, 0.012, height * 0.30, (x, y, top + height * 0.15), roof, vertices=6)
            cylinder("t_%d_tip" % index, 0.028, 0.05, (x, y, top + height * 0.30), band, vertices=6)

    for index, (x, y, width, height, accent, spire) in enumerate(TOWERS):
        tower(index, x, y, width, height, accent, spire)

    for index, (x, y, width, height) in enumerate(BLOCKS):
        base_z = 0.13
        box("b_%d" % index, (width, width, height), (x, y, base_z + height / 2), body2)
        box(
            "b_%d_roof" % index,
            (width * 1.06, width * 1.06, height * 0.06),
            (x, y, base_z + height),
            roof,
        )
        box(
            "b_%d_band" % index,
            (width * 1.02, width * 1.02, height * 0.05),
            (x, y, base_z + height * 0.62),
            bands[3 if index % 2 else 0],
        )
        if height > 0.5:
            box(
                "b_%d_ac" % index,
                (width * 0.32, width * 0.32, 0.05),
                (x + width * 0.18, y - width * 0.18, base_z + height + 0.03),
                roof,
            )


build()

kwargs = dict(
    filepath=OUT_PATH,
    export_format="GLB",
    export_apply=True,
    use_selection=False,
    export_animations=False,
    export_cameras=False,
    export_lights=False,
    export_extras=True,
)
try:
    bpy.ops.export_scene.gltf(export_yup=True, **kwargs)
except TypeError:
    bpy.ops.export_scene.gltf(**kwargs)

print("[city-towers] exportado:", OUT_PATH, os.path.getsize(OUT_PATH), "bytes")
