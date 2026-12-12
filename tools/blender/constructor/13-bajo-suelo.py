"""Lista vértices por debajo del suelo en un frame y sus pesos."""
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
bajos = [(p.z, i) for i, p in enumerate(co) if p.z < -0.002]
bajos.sort()
print("BAJOS", len(bajos))
for z, i in bajos[:15]:
    print("z %.3f v%d reposo(%.3f,%.3f,%.3f) %s" % (
        z, i, *me.vertices[i].co, [(inv[g.group], round(g.weight, 2)) for g in me.vertices[i].groups]))
ev.to_mesh_clear()
print("FIN_BAJOS")
