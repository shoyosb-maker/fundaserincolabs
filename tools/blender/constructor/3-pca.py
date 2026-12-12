"""Calcula ejes y articulaciones aproximadas por PCA para brazos y piernas."""
import bpy, os, math
from mathutils import Vector

SRC = os.environ.get(
    "CONSTRUCTOR_GLB",
    r"D:\escritorio\Personal\CRM FUNDASERINCO\constructor fundaserinco.glb",
)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
body = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
co = [body.matrix_world @ v.co for v in body.data.vertices]


def pca(points):
    c = sum(points, Vector()) / len(points)
    xx = sum((p.x - c.x) ** 2 for p in points)
    yy = sum((p.y - c.y) ** 2 for p in points)
    zz = sum((p.z - c.z) ** 2 for p in points)
    xy = sum((p.x - c.x) * (p.y - c.y) for p in points)
    xz = sum((p.x - c.x) * (p.z - c.z) for p in points)
    yz = sum((p.y - c.y) * (p.z - c.z) for p in points)
    # autovector dominante por iteracion de potencia
    v = Vector((0.3, 0.1, 0.9)).normalized()
    for _ in range(80):
        nv = Vector((xx * v.x + xy * v.y + xz * v.z,
                     xy * v.x + yy * v.y + yz * v.z,
                     xz * v.x + yz * v.y + zz * v.z)).normalized()
        if (nv - v).length < 1e-9:
            break
        v = nv
    proj = [(p - c).dot(v) for p in points]
    return c, v, min(proj), max(proj)


for lado, signo in (("R", 1), ("L", -1)):
    pts = [p for p in co if signo * p.x > 0.135 and 0.35 < p.z < 0.72 and abs(p.y) < 0.12]
    c, v, a, b = pca(pts)
    if v.z > 0:  # que apunte de hombro a mano
        v = -v; a, b = -b, -a
    hombro = c + v * a
    mano = c + v * b
    print("BRAZO %s n=%d eje=(%.3f,%.3f,%.3f) hombro=(%.3f,%.3f,%.3f) mano=(%.3f,%.3f,%.3f) largo=%.3f"
          % (lado, len(pts), v.x, v.y, v.z, hombro.x, hombro.y, hombro.z, mano.x, mano.y, mano.z, b - a))
    # cortes a lo largo del brazo: ancho perpendicular para detectar codo
    pasos = 16
    for k in range(pasos + 1):
        t = a + (b - a) * k / pasos
        pto = c + v * t
        anillo = [p for p in pts if abs((p - c).dot(v) - t) < (b - a) / pasos / 2]
        if anillo:
            r = max((p - pto).length for p in anillo)
            print("   t=%.2f p(%.3f,%.3f,%.3f) radio=%.3f n=%d" % (t, pto.x, pto.y, pto.z, r, len(anillo)))

for lado, signo in (("R", 1), ("L", -1)):
    pts = [p for p in co if signo * p.x > 0.005 and p.z < 0.40 and signo * p.x < 0.18]
    c, v, a, b = pca(pts)
    if v.z > 0:
        v = -v; a, b = -b, -a
    cadera = c + v * a
    pie = c + v * b
    print("PIERNA %s n=%d eje=(%.3f,%.3f,%.3f) cadera=(%.3f,%.3f,%.3f) pie=(%.3f,%.3f,%.3f) largo=%.3f"
          % (lado, len(pts), v.x, v.y, v.z, cadera.x, cadera.y, cadera.z, pie.x, pie.y, pie.z, b - a))
print("FIN_PCA")
