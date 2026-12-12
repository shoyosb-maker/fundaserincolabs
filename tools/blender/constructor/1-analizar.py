"""Analiza el GLB del constructor: dimensiones, islas, pose y silueta.

Uso:
  blender --background --python tools/blender/constructor/1-analizar.py
"""
import bpy, bmesh, os
from mathutils import Vector

SRC = os.environ.get(
    "CONSTRUCTOR_GLB",
    r"D:\escritorio\Personal\CRM FUNDASERINCO\constructor fundaserinco.glb",
)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
print("OBJETOS", [(o.name, o.type) for o in bpy.context.scene.objects])
body = meshes[0]
print("MESH", body.name, "verts", len(body.data.vertices), "polys", len(body.data.polygons))
print("MATERIALES", [m.name for m in body.data.materials])

co = [body.matrix_world @ v.co for v in body.data.vertices]
mn = Vector((min(p.x for p in co), min(p.y for p in co), min(p.z for p in co)))
mx = Vector((max(p.x for p in co), max(p.y for p in co), max(p.z for p in co)))
print("BBOX min", tuple(round(v, 4) for v in mn), "max", tuple(round(v, 4) for v in mx))
print("DIM", tuple(round(v, 4) for v in (mx - mn)))
print("CENTRO", tuple(round(v, 4) for v in ((mn + mx) * 0.5)))

xs = [p.x for p in co]
print("X media %.4f  mediana %.4f" % (sum(xs) / len(xs), sorted(xs)[len(xs) // 2]))

bm = bmesh.new()
bm.from_mesh(body.data)
bm.verts.ensure_lookup_table()
boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
nonman = sum(1 for e in bm.edges if len(e.link_faces) > 2)
loose = sum(1 for v in bm.verts if not v.link_edges)
tris = sum(1 for f in bm.faces if len(f.verts) == 3)
quads = sum(1 for f in bm.faces if len(f.verts) == 4)
ngons = sum(1 for f in bm.faces if len(f.verts) > 4)
print("EDGES boundary", boundary, "nonmanifold", nonman, "loose_verts", loose)
print("CARAS tris", tris, "quads", quads, "ngons", ngons)

seen = set()
islas = []
for v in bm.verts:
    if v.index in seen:
        continue
    stack = [v]
    seen.add(v.index)
    comp = []
    while stack:
        cur = stack.pop()
        comp.append(cur.index)
        for e in cur.link_edges:
            ov = e.other_vert(cur)
            if ov.index not in seen:
                seen.add(ov.index)
                stack.append(ov)
    islas.append(comp)
bm.free()

islas.sort(key=len, reverse=True)
print("ISLAS", len(islas), "| mayores:", [len(i) for i in islas[:12]])
for n, comp in enumerate(islas[:12]):
    pts = [co[i] for i in comp]
    a = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    b = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = sum(pts, Vector()) / len(pts)
    print("  isla %d verts %d bbox(%.3f,%.3f,%.3f)-(%.3f,%.3f,%.3f) centro(%.3f,%.3f,%.3f)" % (
        n, len(comp), a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z))

for img in bpy.data.images:
    print("IMG", img.name, tuple(img.size), img.colorspace_settings.name, img.packed_file is not None)

COLS, FILAS = 45, 30
z0, z1 = mn.z, mx.z
x0, x1 = mn.x, mx.x

grid = [[' '] * COLS for _ in range(FILAS)]
for p in co:
    cx = int((p.x - x0) / (x1 - x0 + 1e-9) * (COLS - 1))
    cz = int((p.z - z0) / (z1 - z0 + 1e-9) * (FILAS - 1))
    if 0 <= cx < COLS and 0 <= cz < FILAS:
        grid[cz][cx] = '#'
print("\nSILUETA FRONTAL (X horizontal)")
for f in range(FILAS - 1, -1, -1):
    z = z0 + (z1 - z0) * f / (FILAS - 1)
    print("%.2f |%s|" % (z, ''.join(grid[f])))

grid = [[' '] * COLS for _ in range(FILAS)]
for p in co:
    cx = int((p.y - mn.y) / (mx.y - mn.y + 1e-9) * (COLS - 1))
    cz = int((p.z - z0) / (z1 - z0 + 1e-9) * (FILAS - 1))
    if 0 <= cx < COLS and 0 <= cz < FILAS:
        grid[cz][cx] = '#'
print("\nSILUETA LATERAL (Y horizontal, derecha = +Y)")
for f in range(FILAS - 1, -1, -1):
    z = z0 + (z1 - z0) * f / (FILAS - 1)
    print("%.2f |%s|" % (z, ''.join(grid[f])))

print("FIN_ANALISIS")
