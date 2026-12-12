"""Prueba de deformación: posa el rig y mide estiramiento + silueta."""
import bpy, math, mathutils, os
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_BLEND", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_rig.blend")
bpy.ops.wm.open_mainfile(filepath=BLEND)
body = bpy.data.objects["Constructor"]
arm = bpy.data.objects["RigConstructor"]
bpy.context.view_layer.objects.active = arm
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'


def reset():
    for pb in arm.pose.bones:
        pb.rotation_quaternion = mathutils.Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
        pb.scale = Vector((1, 1, 1))
    bpy.context.view_layer.update()


def apuntar(nombre, direccion):
    pb = arm.pose.bones[nombre]
    bpy.context.view_layer.update()
    m = pb.matrix.copy()
    actual = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    objetivo = Vector(direccion).normalized()
    q = actual.rotation_difference(objetivo)
    cabeza = m.translation.copy()
    pb.matrix = (mathutils.Matrix.Translation(cabeza) @ q.to_matrix().to_4x4() @
                 mathutils.Matrix.Translation(-cabeza) @ m)
    bpy.context.view_layer.update()


def brazo(lado, arriba, antebrazo, mano):
    apuntar("upper_arm." + lado, arriba)
    apuntar("forearm." + lado, antebrazo)
    apuntar("hand." + lado, mano)


reset()
brazo("R", (0.90, -0.10, 0.42), (1.0, -0.05, 0.05), (1.0, 0.0, 0.0))
brazo("L", (-0.25, -0.10, -0.96), (-0.20, -0.35, -0.91), (-0.18, -0.40, -0.90))
apuntar("thigh.R", (0.10, -0.45, -0.88))
apuntar("shin.R", (0.05, 0.35, -0.93))
apuntar("foot.R", (0.0, -0.95, -0.30))
apuntar("thigh.L", (0.10, 0.30, -0.95))
apuntar("shin.L", (0.05, 0.62, -0.78))
apuntar("foot.L", (0.0, -0.70, -0.50))
bpy.context.view_layer.update()

for n in ("upper_arm.R", "forearm.R", "hand.R", "thigh.R", "shin.R", "foot.R", "toe.R"):
    pb = arm.pose.bones[n]
    w = (arm.matrix_world @ pb.tail)
    print("POSE %-12s cola(%.3f,%.3f,%.3f)" % (n, w.x, w.y, w.z))

dg = bpy.context.evaluated_depsgraph_get()
body_eval = body.evaluated_get(dg)
me_eval = body_eval.to_mesh()
co = [v.co.copy() for v in me_eval.vertices]
mn = Vector((min(p.x for p in co), min(p.y for p in co), min(p.z for p in co)))
mx = Vector((max(p.x for p in co), max(p.y for p in co), max(p.z for p in co)))
print("EVAL bbox (%.3f,%.3f,%.3f)-(%.3f,%.3f,%.3f)" % (mn.x, mn.y, mn.z, mx.x, mx.y, mx.z))

# estiramiento de aristas
rest = [v.co.copy() for v in body.data.vertices]
peor = 0.0
peor_e = None
for e in body.data.edges:
    a, b = e.vertices
    l0 = (rest[a] - rest[b]).length
    l1 = (co[a] - co[b]).length
    if l0 > 1e-5:
        r = l1 / l0
        if r > peor:
            peor = r
            peor_e = (a, b)
print("ESTIRAMIENTO max %.3f arista %s" % (peor, peor_e))

# silueta frontal deformada
COLS, FILAS = 53, 32
grid = [[' '] * COLS for _ in range(FILAS)]
for p in co:
    cx = int((p.x - mn.x) / (mx.x - mn.x + 1e-9) * (COLS - 1))
    cz = int((p.z - mn.z) / (mx.z - mn.z + 1e-9) * (FILAS - 1))
    if 0 <= cx < COLS and 0 <= cz < FILAS:
        grid[cz][cx] = '#'
print("SILUETA POSADA")
for f in range(FILAS - 1, -1, -1):
    print("%.2f |%s|" % (mn.z + (mx.z - mn.z) * f / (FILAS - 1), ''.join(grid[f])))
body_eval.to_mesh_clear()
print("FIN_PRUEBA")
