"""Sondea la pose: cortes por altura, intervalos en X y piezas alejadas.

Uso:
  blender --background --python tools/blender/constructor/2-sondear.py
"""
import bpy, bmesh, os
from mathutils import Vector

SRC = os.environ.get(
    "CONSTRUCTOR_GLB",
    r"D:\escritorio\Personal\CRM FUNDASERINCO\constructor fundaserinco.glb",
)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
body = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
co = [body.matrix_world @ v.co for v in body.data.vertices]

print("CORTES POR ALTURA (intervalos de X con separacion > 0.02)")
for zi in range(30, 72, 2):
    z = zi / 100.0
    band = [p for p in co if abs(p.z - z) < 0.008]
    if not band:
        continue
    xs = sorted(p.x for p in band)
    grupos = [[xs[0]]]
    for x in xs[1:]:
        if x - grupos[-1][-1] > 0.02:
            grupos.append([x])
        else:
            grupos[-1].append(x)
    txt = " | ".join("%.3f..%.3f(n%d)" % (g[0], g[-1], len(g)) for g in grupos)
    # rango Y del corte
    ys = [p.y for p in band]
    print("z=%.2f y[%.3f..%.3f]  %s" % (z, min(ys), max(ys), txt))

# Islas con centroides fuera del torso
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
seen = set(); islas = []
for v in bm.verts:
    if v.index in seen: continue
    stack=[v]; seen.add(v.index); comp=[]
    while stack:
        cur=stack.pop(); comp.append(cur.index)
        for e in cur.link_edges:
            ov=e.other_vert(cur)
            if ov.index not in seen:
                seen.add(ov.index); stack.append(ov)
    islas.append(comp)
bm.free()

print("\nPIEZAS ALEJADAS (|x|>0.15 o z>0.7) ordenadas por verts")
filas=[]
for comp in islas:
    pts=[co[i] for i in comp]
    a=Vector((min(p.x for p in pts),min(p.y for p in pts),min(p.z for p in pts)))
    b=Vector((max(p.x for p in pts),max(p.y for p in pts),max(p.z for p in pts)))
    c=sum(pts,Vector())/len(pts)
    if abs(c.x)>0.15 or c.z>0.7 or len(comp)>700:
        filas.append((len(comp),a,b,c))
filas.sort(key=lambda t:-t[0])
for n,a,b,c in filas[:40]:
    print("n=%-4d bbox(%.3f,%.3f,%.3f)-(%.3f,%.3f,%.3f) c(%.3f,%.3f,%.3f)"%(n,a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z))
print("FIN_SONDEO")
