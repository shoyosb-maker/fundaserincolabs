"""Inspecciona la arista con mayor estiramiento en una pose de prueba."""
import bpy, math, mathutils, os
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_BLEND", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_rig.blend")
bpy.ops.wm.open_mainfile(filepath=BLEND)
body = bpy.data.objects["Constructor"]
arm = bpy.data.objects["RigConstructor"]
me = body.data
inv = {g.index: g.name for g in body.vertex_groups}
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'


def reset():
    for pb in arm.pose.bones:
        pb.rotation_quaternion = mathutils.Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
    bpy.context.view_layer.update()


def apuntar(nombre, direccion):
    pb = arm.pose.bones[nombre]
    bpy.context.view_layer.update()
    m = pb.matrix.copy()
    actual = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = actual.rotation_difference(Vector(direccion).normalized())
    cabeza = m.translation.copy()
    pb.matrix = (mathutils.Matrix.Translation(cabeza) @ q.to_matrix().to_4x4() @
                 mathutils.Matrix.Translation(-cabeza) @ m)
    bpy.context.view_layer.update()


reset()
apuntar("upper_arm.R", (0.90, -0.10, 0.42))
apuntar("forearm.R", (1.0, -0.05, 0.05))
apuntar("hand.R", (1.0, 0.0, 0.0))
bpy.context.view_layer.update()

dg = bpy.context.evaluated_depsgraph_get()
me_eval = body.evaluated_get(dg).to_mesh()
co = [v.co.copy() for v in me_eval.vertices]

peores = []
for e in me.edges:
    a, b = e.vertices
    l0 = (me.vertices[a].co - me.vertices[b].co).length
    l1 = (co[a] - co[b]).length
    if l0 > 1e-8:
        peores.append((l1 / l0, l0, l1, a, b))
peores.sort(reverse=True)
for r, l0, l1, a, b in peores[:12]:
    print("ratio %.2f  l0 %.5f l1 %.5f  v%d(%.3f,%.3f,%.3f) v%d(%.3f,%.3f,%.3f)" % (
        r, l0, l1, a, *me.vertices[a].co, b, *me.vertices[b].co))
    for i in (a, b):
        print("   v%d grupos %s" % (i, [(inv[g.group], round(g.weight, 3)) for g in me.vertices[i].groups]))
print("FIN_ARISTA")
