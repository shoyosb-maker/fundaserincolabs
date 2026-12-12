"""Dibuja la silueta (vista frontal) del GLB de referencia en ASCII.

Sirve para leer dónde quedan las manos y los codos y así colocar los objetivos
de la pose. Celdas = puntos de la malla con y < umbral (mitad delantera).

Uso:
  blender --background --python tools/blender/7-silueta-referencia.py
"""
import bpy, os

REF = os.environ.get(
    "SOLDADOR_PENSATIVO",
    r"C:\Users\User1\Desktop\glb crm luxe grip\soldador pensativo.glb",
)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=REF)
obj = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
co = [obj.matrix_world @ v.co for v in obj.data.vertices]

minx = min(p.x for p in co); maxx = max(p.x for p in co)
miny = min(p.y for p in co); maxy = max(p.y for p in co)
minz = min(p.z for p in co); maxz = max(p.z for p in co)
print("BBOX x[%.3f..%.3f] y[%.3f..%.3f] z[%.3f..%.3f]" % (minx, maxx, miny, maxy, minz, maxz))

COLS, FILAS = 41, 26
z0, z1 = 0.48, 1.00
x0, x1 = -0.20, 0.20


def dibujar(umbral_y, titulo, sombra=False):
    grid = [[' '] * COLS for _ in range(FILAS)]
    for p in co:
        if p.z < z0 or p.z > z1:
            continue
        if not sombra and p.y > umbral_y:
            continue
        if sombra and abs(p.y - umbral_y) > 0.02:
            continue
        cx = int((p.x - x0) / (x1 - x0) * (COLS - 1))
        cz = int((p.z - z0) / (z1 - z0) * (FILAS - 1))
        if 0 <= cx < COLS and 0 <= cz < FILAS:
            grid[cz][cx] = '#'
    print("\n" + titulo)
    for f in range(FILAS - 1, -1, -1):
        z = z0 + (z1 - z0) * f / (FILAS - 1)
        print("%.2f |%s|" % (z, ''.join(grid[f])))
    print("     " + ''.join('|' if i % 5 == 0 else ' ' for i in range(COLS)))
    print("     x de %.2f a %.2f" % (x0, x1))


dibujar(-0.02, "SILUETA DELANTERA (y < -0.02)")
for corte in (-0.04, -0.07, -0.10, -0.125):
    dibujar(corte, "CORTE A y=%.3f" % corte, sombra=True)
