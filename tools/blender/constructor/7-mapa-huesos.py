"""Mapa ASCII de hueso dominante por vertice (vista frontal y lateral)."""
import bpy, os
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_BLEND", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_rig.blend")
bpy.ops.wm.open_mainfile(filepath=BLEND)
body = bpy.data.objects["Constructor"]
me = body.data
inv = {g.index: g.name for g in body.vertex_groups}
LETRA = {
    "head": "H", "neck": "N", "chest": "C", "spine": "S", "hips": "P",
    "shoulder.R": "?", "shoulder.L": "?",
    "upper_arm.R": "A", "forearm.R": "F", "hand.R": "D",
    "upper_arm.L": "a", "forearm.L": "f", "hand.L": "d",
    "thigh.R": "T", "shin.R": "K", "foot.R": "O", "toe.R": "o",
    "thigh.L": "t", "shin.L": "k", "foot.L": "u", "toe.L": "U",
}
doms = []
for v in me.vertices:
    best = max(v.groups, key=lambda g: g.weight, default=None)
    doms.append(LETRA.get(inv.get(best.group), ".") if best else "?")

COLS, FILAS = 53, 32
mn = Vector((min(v.co.x for v in me.vertices), min(v.co.y for v in me.vertices), min(v.co.z for v in me.vertices)))
mx = Vector((max(v.co.x for v in me.vertices), max(v.co.y for v in me.vertices), max(v.co.z for v in me.vertices)))

for eje in ("x", "y"):
    grid = [[{} for _ in range(COLS)] for _ in range(FILAS)]
    for v, d in zip(me.vertices, doms):
        p = v.co
        u = (p.x - mn.x) / (mx.x - mn.x) if eje == "x" else (p.y - mn.y) / (mx.y - mn.y)
        cx = int(u * (COLS - 1))
        cz = int((p.z - mn.z) / (mx.z - mn.z) * (FILAS - 1))
        if 0 <= cx < COLS and 0 <= cz < FILAS:
            grid[cz][cx][d] = grid[cz][cx].get(d, 0) + 1
    print("\nMAPA %s (%s horizontal)" % ("FRONTAL" if eje == "x" else "LATERAL", eje.upper()))
    for f in range(FILAS - 1, -1, -1):
        line = ""
        for c in range(COLS):
            line += max(grid[f][c].items(), key=lambda kv: kv[1])[0] if grid[f][c] else " "
        print("%.2f |%s|" % (mn.z + (mx.z - mn.z) * f / (FILAS - 1), line))
print("FIN_MAPA")
