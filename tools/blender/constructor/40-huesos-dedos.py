"""Añade un hueso por dedo (3 dedos + pulgar) a cada mano y pinta sus pesos.

La malla de Tripo tiene los dedos como conchas separadas; una sola
articulación por dedo evita que se abran huecos al flexionar.

Uso:
  blender --background --python tools/blender/constructor/40-huesos-dedos.py
"""
import bpy, bmesh, os
import numpy as np
from mathutils import Vector

ROOT = os.environ.get("CONSTRUCTOR_ROOT", r"D:\escritorio\Personal\CRM FUNDASERINCO")
BLEND = os.path.join(ROOT, "constructor fundaserinco rig.blend")
OUT = os.path.join(ROOT, ".work")
os.makedirs(OUT, exist_ok=True)
BASE = os.path.join(OUT, "constructor_rig_sin_dedos.blend")

# Se parte siempre del rig sin dedos para que el script sea repetible.
if os.path.exists(BASE):
    bpy.ops.wm.open_mainfile(filepath=BASE)
else:
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    bpy.ops.wm.save_as_mainfile(filepath=BASE)

body = bpy.data.objects["Constructor"]
arm = bpy.data.objects["RigConstructor"]
me = body.data
arm.data.pose_position = 'REST'
if arm.animation_data:
    arm.animation_data.action = None
bpy.context.scene.frame_set(0)
bpy.context.view_layer.update()

# ---------------------------------------------------------------- islas
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
visit = set(); islas = []
for v in bm.verts:
    if v.index in visit:
        continue
    pila = [v]; comp = []; visit.add(v.index)
    while pila:
        a = pila.pop(); comp.append(a.index)
        for e in a.link_edges:
            o = e.other_vert(a)
            if o.index not in visit:
                visit.add(o.index); pila.append(o)
    islas.append(comp)
bm.free()
print("ISLAS", len(islas))

co = [body.matrix_world @ v.co for v in me.vertices]
hand_gi = {lado: body.vertex_groups["hand." + lado].index for lado in ("R", "L")}


def peso(vi, gi):
    for g in me.vertices[vi].groups:
        if g.group == gi:
            return g.weight
    return 0.0


def pca(pts):
    a = np.array([[p.x, p.y, p.z] for p in pts], dtype=float)
    media = a.mean(axis=0)
    cov = np.cov((a - media).T)
    _, _, vt = np.linalg.svd(cov)
    eje = vt[0]
    eje = eje / (np.linalg.norm(eje) or 1.0)
    return Vector(media), Vector(eje)


def extremos(pts, eje, centro):
    proy = np.array([(p - centro).dot(eje) for p in pts])
    base = np.mean([pts[i] for i in np.where(proy >= np.percentile(proy, 85))[0]], axis=0)
    punta = np.mean([pts[i] for i in np.where(proy <= np.percentile(proy, 15))[0]], axis=0)
    return Vector(base), Vector(punta)


def suave(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))) if b != a else 1.0
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------- huesos
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
nuevos = {}


def crear(nombre, head, tail, padre):
    if nombre in arm.data.edit_bones:
        arm.data.edit_bones.remove(arm.data.edit_bones[nombre])
    b = arm.data.edit_bones.new(nombre)
    b.head = head
    b.tail = tail
    b.use_deform = True
    b.parent = arm.data.edit_bones[padre]
    b.use_connect = False
    b.align_roll(Vector((0, 1, 0)))
    nuevos[nombre] = b
    return b


info = {}
for lado, signo in (("R", 1.0), ("L", -1.0)):
    candidatas = []
    for i, comp in enumerate(islas):
        pts = [co[j] for j in comp]
        cen = sum(pts, Vector()) / len(pts)
        if not (0.24 < abs(cen.x) < 0.35 and 0.38 < cen.z < 0.47):
            continue
        if signo * cen.x < 0.24:
            continue
        if len(comp) > 130 or len(comp) < 18:
            continue
        candidatas.append((i, len(comp), cen, pts, comp))
    candidatas.sort(key=lambda t: t[2].y)
    grupos = []
    for c in candidatas:
        if grupos and abs(c[2].y - grupos[-1][-1][2].y) < 0.012:
            grupos[-1].append(c)
        else:
            grupos.append([c])
    print("LADO", lado, "grupos", [[(g[0], g[1], round(g[2].y, 3)) for g in gr] for gr in grupos])

    for gi, grupo in enumerate(grupos):
        pts = [p for g in grupo for p in g[3]]
        vis = [j for g in grupo for j in g[4]]
        centro, eje = pca(pts)
        base, punta = extremos(pts, eje, centro)
        if base.z < punta.z:
            base, punta = punta, base
        nombre = ["index", "middle", "ring"][gi] if gi < 3 else "finger%d" % gi
        nombre += "." + lado
        crear(nombre, base, punta, "hand." + lado)
        info[(lado, gi)] = (nombre, base, punta, vis)
        print("  %-12s base=(%.3f,%.3f,%.3f) punta=(%.3f,%.3f,%.3f) n=%d" %
              (nombre, base.x, base.y, base.z, punta.x, punta.y, punta.z, len(vis)))

    vis_pulgar = []
    for v in me.vertices:
        p = co[v.index]
        if peso(v.index, hand_gi[lado]) < 0.02:
            continue
        if 0.39 < p.z < 0.46 and p.y < 0.01 and 0.235 < signo * p.x < 0.264:
            vis_pulgar.append(v.index)
    print("  pulgar", lado, "verts", len(vis_pulgar))
    if vis_pulgar:
        pts = [co[j] for j in vis_pulgar]
        centro, eje = pca(pts)
        base, punta = extremos(pts, eje, centro)
        muneca = Vector((0.293 * signo, -0.029, 0.423))
        if (base - muneca).length > (punta - muneca).length:
            base, punta = punta, base
        base = base + (base - punta).normalized() * 0.012
        nombre = "thumb." + lado
        crear(nombre, base, punta, "hand." + lado)
        info[(lado, "thumb")] = (nombre, base, punta, vis_pulgar)
        print("  %-12s base=(%.3f,%.3f,%.3f) punta=(%.3f,%.3f,%.3f) n=%d" %
              (nombre, base.x, base.y, base.z, punta.x, punta.y, punta.z, len(vis_pulgar)))

bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- pesos
for nombre in nuevos:
    if nombre not in body.vertex_groups:
        body.vertex_groups.new(name=nombre)


def asignar(vi, nombre, base, punta, es_pulgar):
    p = co[vi]
    eje = punta - base
    t = max(0.0, min(1.0, (p - base).dot(eje) / (eje.length_squared or 1e-9)))
    if es_pulgar:
        reparto = 0.30 + 0.70 * suave(0.0, 1.0, t)
    else:
        reparto = suave(0.0, 0.22, t)
    antiguos = [(g.group, g.weight) for g in me.vertices[vi].groups]
    total = sum(w for _, w in antiguos) or 1.0
    for gi, w in antiguos:
        body.vertex_groups[gi].add([vi], w / total * (1.0 - reparto), 'REPLACE')
    body.vertex_groups[nombre].add([vi], reparto, 'REPLACE')


modificados = set()
for clave, (nombre, base, punta, vis) in info.items():
    for vi in vis:
        asignar(vi, nombre, base, punta, clave[1] == "thumb")
        modificados.add(vi)
    print("PESOS", nombre, len(vis))

# limitar a 4 influencias y normalizar
for vi in modificados:
    pares = sorted(((g.weight, g.group) for g in me.vertices[vi].groups), reverse=True)
    for w, gi in pares[4:]:
        body.vertex_groups[gi].remove([vi])
    total = sum(w for w, gi in pares[:4])
    if total > 0:
        for w, gi in pares[:4]:
            body.vertex_groups[gi].add([vi], w / total, 'REPLACE')
me.update()

print("TOTAL_HUESOS", len(arm.data.bones), [b.name for b in arm.data.bones if b.name.split(".")[0] in ("thumb", "index", "middle", "ring")])
for nombre in nuevos:
    vg = body.vertex_groups[nombre]
    n = sum(1 for v in me.vertices if any(g.group == vg.index and g.weight > 0.1 for g in v.groups))
    print("GRUPO %-12s %d" % (nombre, n))

bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("GUARDADO", BLEND)
print("FIN_DEDOS")
