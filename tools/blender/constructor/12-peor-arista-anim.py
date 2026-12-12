"""Inspecciona las aristas con más estiramiento absoluto en un frame de una acción."""
import bpy, os
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_ANIM", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_anim.blend")
ACCION = os.environ.get("CONSTRUCTOR_ACCION", "Caminar")
FRAME = int(os.environ.get("CONSTRUCTOR_FRAME", "1"))
bpy.ops.wm.open_mainfile(filepath=BLEND)
arm = bpy.data.objects["RigConstructor"]
body = bpy.data.objects["Constructor"]
me = body.data
inv = {g.index: g.name for g in body.vertex_groups}
arm.animation_data.action = bpy.data.actions[ACCION]
bpy.context.scene.frame_set(FRAME)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
ev = body.evaluated_get(dg)
m = ev.to_mesh()
co = [v.co.copy() for v in m.vertices]
rest = [v.co.copy() for v in me.vertices]
peores = []
for e in me.edges:
    a, b = e.vertices
    d = abs((co[a] - co[b]).length - (rest[a] - rest[b]).length)
    peores.append((d, a, b))
peores.sort(reverse=True)
for d, a, b in peores[:10]:
    print("abs %.4f  v%d(%.3f,%.3f,%.3f) v%d(%.3f,%.3f,%.3f)" % (
        d, a, *rest[a], b, *rest[b]))
    for i in (a, b):
        print("   v%d %s" % (i, [(inv[g.group], round(g.weight, 2)) for g in me.vertices[i].groups]))
ev.to_mesh_clear()
print("FIN_ARISTAS")
