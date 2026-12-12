"""
Genera el puzzle 3D de Estados Unidos para Luxe Grip CRM.

Uso (headless):
  blender --background --factory-startup --python build_puzzle.py -- <geo.json> <salida.glb>

<geo.json> debe contener { "geo": <FeatureCollection>, "codes": { nombre: "TX", ... } }
(se extrae de UsStatesData.html).

Cada estado se exporta como un objeto independiente con nombre = codigo (TX, CA...)
y su propio material "state_<CODIGO>", con la base apoyada en z = 0 para poder
escalar la altura por ventas desde three.js.
"""

import bpy
import json
import math
import sys

from mathutils import Vector
from mathutils.geometry import tessellate_polygon

argv = sys.argv
args = argv[argv.index("--") + 1:] if "--" in argv else []
GEO_PATH = args[0]
OUT_PATH = args[1]

CENTER_LON = -95.5
CENTER_LAT = 36.8
SCALE = 0.052
COS_LAT = math.cos(math.radians(CENTER_LAT))
GAP = 0.972          # separacion entre piezas (efecto puzzle)
DEPTH = 0.02         # altura base; el resto lo escala three.js por ventas
BEVEL = 0.0032       # chaflan de la pieza


def inset(lon, lat, code):
    if code == "AK":
        return (-119 + (lon + 152) * 0.34, 22.4 + (lat - 58) * 0.34)
    if code == "HI":
        return (-110.5 + (lon + 157) * 0.55, 21.2 + (lat - 20.5) * 0.55)
    return (lon, lat)


def project(lon, lat):
    return ((lon - CENTER_LON) * COS_LAT * SCALE, (lat - CENTER_LAT) * SCALE)


with open(GEO_PATH, encoding="utf-8") as handle:
    payload = json.load(handle)

geo = payload["geo"]
codes = payload["codes"]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

created = 0
skipped = 0

for feature in geo["features"]:
    code = codes.get(feature["properties"]["name"], "")
    if not code:
        skipped += 1
        continue

    verts = []
    faces = []

    for rings in feature["geometry"]["coordinates"]:
        if not rings or len(rings[0]) < 4:
            continue

        outer = rings[0]
        projected = [project(*inset(lon, lat, code)) for lon, lat in outer]
        cx = sum(p[0] for p in projected) / len(projected)
        cy = sum(p[1] for p in projected) / len(projected)

        # Encoge cada anillo alrededor del centroide: deja la separacion de puzzle.
        polylines = []
        for ring in rings:
            pts = []
            for lon, lat in ring:
                x, y = project(*inset(lon, lat, code))
                pts.append(Vector((cx + (x - cx) * GAP, cy + (y - cy) * GAP)))
            if len(pts) > 1 and (pts[0] - pts[-1]).length < 1e-9:
                pts.pop()
            if len(pts) >= 3:
                polylines.append(pts)

        if not polylines:
            continue

        index = {}
        flat = []
        for line in polylines:
            for point in line:
                index[(round(point.x, 7), round(point.y, 7))] = len(flat)
                flat.append(point)

        triangles = tessellate_polygon(polylines)
        base = len(verts)
        for tri in triangles:
            # Blender 5 devuelve indices; versiones antiguas devolvian vectores.
            if isinstance(tri[0], int):
                i0, i1, i2 = tri[0], tri[1], tri[2]
            else:
                i0 = index.get((round(tri[0].x, 7), round(tri[0].y, 7)))
                i1 = index.get((round(tri[1].x, 7), round(tri[1].y, 7)))
                i2 = index.get((round(tri[2].x, 7), round(tri[2].y, 7)))
            if i0 is None or i1 is None or i2 is None:
                continue
            a, b, c = flat[i0], flat[i1], flat[i2]
            cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
            if cross < 0:               # normales hacia +Z
                i1, i2 = i2, i1
            faces.append([base + i0, base + i1, base + i2])

        for point in flat:
            verts.append((point.x, point.y, 0.0))

    if not faces:
        skipped += 1
        continue

    mesh = bpy.data.meshes.new("mesh_" + code)
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    mesh.update()

    # Fusiona vertices duplicados del teselado (reduce mucho el peso del GLB).
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    obj = bpy.data.objects.new(code, mesh)
    obj["code"] = code
    obj["state_name"] = feature["properties"]["name"]
    scene.collection.objects.link(obj)

    solid = obj.modifiers.new("Solid", "SOLIDIFY")
    solid.thickness = DEPTH
    solid.offset = 1.0
    solid.use_even_offset = True

    bevel = obj.modifiers.new("Bevel", "BEVEL")
    bevel.width = BEVEL
    bevel.segments = 1
    bevel.limit_method = "ANGLE"
    bevel.angle_limit = math.radians(40)

    # Une triangulos coplanares: la cara superior queda como un poligono limpio.
    decimate = obj.modifiers.new("Coplanar", "DECIMATE")
    decimate.decimate_type = "DISSOLVE"
    decimate.angle_limit = math.radians(0.6)

    mat = bpy.data.materials.new("state_" + code)
    mat.use_nodes = True
    mat.use_backface_culling = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        if "Base Color" in bsdf.inputs:
            bsdf.inputs["Base Color"].default_value = (0.16, 0.19, 0.24, 1.0)
        if "Roughness" in bsdf.inputs:
            bsdf.inputs["Roughness"].default_value = 0.62
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = 0.12
    obj.data.materials.append(mat)

    created += 1

print("[puzzle] objetos:", created, "omitidos:", skipped)

kwargs = dict(
    filepath=OUT_PATH,
    export_format="GLB",
    export_apply=True,
    use_selection=False,
    export_animations=False,
    export_cameras=False,
    export_lights=False,
    export_extras=True,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=10,
    export_draco_texcoord_quantization=12,
)

try:
    bpy.ops.export_scene.gltf(export_yup=True, **kwargs)
except TypeError:
    bpy.ops.export_scene.gltf(**kwargs)

print("[puzzle] exportado:", OUT_PATH)
