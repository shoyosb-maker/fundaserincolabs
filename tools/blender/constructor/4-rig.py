"""Rig del constructor: limpia la malla, crea huesos y pinta pesos suaves.

Uso:
  blender --background --python tools/blender/constructor/4-rig.py
Variables:
  CONSTRUCTOR_GLB   ruta del GLB original
  CONSTRUCTOR_WORK  carpeta de salida (.work por defecto)
"""
import bpy, bmesh, math, os
from mathutils import Vector

SRC = os.environ.get(
    "CONSTRUCTOR_GLB",
    r"D:\escritorio\Personal\CRM FUNDASERINCO\constructor fundaserinco.glb",
)
OUT = os.environ.get(
    "CONSTRUCTOR_WORK",
    os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".work")),
)
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
body = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
body.name = "Constructor"

# ---------------------------------------------------------------- topología
print("ANTES verts", len(body.data.vertices), "polys", len(body.data.polygons))
bpy.context.view_layer.objects.active = body
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.delete_loose(use_verts=True, use_edges=True, use_faces=False)
bpy.ops.mesh.dissolve_degenerate(threshold=0.0001)
bpy.ops.mesh.remove_doubles(threshold=0.0005)
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.mesh.tris_convert_to_quads(face_threshold=3.14159, shape_threshold=3.14159, uvs=True)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()
print("DESPUES verts", len(body.data.vertices), "polys", len(body.data.polygons))

bm = bmesh.new(); bm.from_mesh(body.data)
print("boundary", sum(1 for e in bm.edges if len(e.link_faces) == 1),
      "nonmanifold", sum(1 for e in bm.edges if len(e.link_faces) > 2))
bm.free()

# ---------------------------------------------------------------- huesos
arm_data = bpy.data.armatures.new("RigConstructor")
arm = bpy.data.objects.new("RigConstructor", arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')

BONES = [
    ("root",  (0, 0, 0.0), (0, 0, 0.08), None, False, None),
    ("hips",  (0, 0, 0.36), (0, 0, 0.45), "root", False, (0, -1, 0)),
    ("spine", (0, 0, 0.45), (0, 0, 0.56), "hips", True, (0, -1, 0)),
    ("chest", (0, 0, 0.56), (0, 0, 0.68), "spine", True, (0, -1, 0)),
    ("neck",  (0, 0, 0.68), (0, 0, 0.735), "chest", True, (0, -1, 0)),
    ("head",  (0, 0, 0.735), (0, 0, 0.99), "neck", True, (0, -1, 0)),

    ("shoulder.R",  (0.035, 0.025, 0.655), (0.119, 0.045, 0.645), "chest", False, (0, 1, 0)),
    ("upper_arm.R", (0.119, 0.045, 0.645), (0.232, 0.001, 0.501), "shoulder.R", True, (0, 1, 0)),
    ("forearm.R",   (0.232, 0.001, 0.501), (0.293, -0.029, 0.423), "upper_arm.R", True, (0, 1, 0)),
    ("hand.R",      (0.293, -0.029, 0.423), (0.322, -0.044, 0.392), "forearm.R", True, (0, 1, 0)),

    ("shoulder.L",  (-0.035, 0.025, 0.655), (-0.119, 0.045, 0.645), "chest", False, (0, 1, 0)),
    ("upper_arm.L", (-0.119, 0.045, 0.645), (-0.232, 0.001, 0.501), "shoulder.L", True, (0, 1, 0)),
    ("forearm.L",   (-0.232, 0.001, 0.501), (-0.293, -0.029, 0.423), "upper_arm.L", True, (0, 1, 0)),
    ("hand.L",      (-0.293, -0.029, 0.423), (-0.322, -0.044, 0.392), "forearm.L", True, (0, 1, 0)),

    ("thigh.R", (0.057, 0.020, 0.400), (0.080, 0.012, 0.245), "hips", False, (0, -1, 0)),
    ("shin.R",  (0.080, 0.012, 0.245), (0.105, -0.005, 0.075), "thigh.R", True, (0, -1, 0)),
    ("foot.R",  (0.105, -0.005, 0.075), (0.110, -0.095, 0.020), "shin.R", True, (0, 0, 1)),
    ("toe.R",   (0.110, -0.095, 0.020), (0.110, -0.135, 0.015), "foot.R", True, (0, 0, 1)),

    ("thigh.L", (-0.057, 0.020, 0.400), (-0.080, 0.012, 0.245), "hips", False, (0, -1, 0)),
    ("shin.L",  (-0.080, 0.012, 0.245), (-0.105, -0.005, 0.075), "thigh.L", True, (0, -1, 0)),
    ("foot.L",  (-0.105, -0.005, 0.075), (-0.110, -0.095, 0.020), "shin.L", True, (0, 0, 1)),
    ("toe.L",   (-0.110, -0.095, 0.020), (-0.110, -0.135, 0.015), "foot.L", True, (0, 0, 1)),
]

made = {}
for name, head, tail, parent, connect, roll in BONES:
    b = arm_data.edit_bones.new(name)
    b.head = head
    b.tail = tail
    b.use_deform = name != "root"
    made[name] = b
for name, head, tail, parent, connect, roll in BONES:
    if parent:
        made[name].parent = made[parent]
        made[name].use_connect = connect
    if roll:
        made[name].align_roll(Vector(roll))

bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- pesos suaves
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_NAME')  # solo crea el modificador y el parenting

me = body.data
for g in list(body.vertex_groups):
    body.vertex_groups.remove(g)
grupos = {}
for b in arm.data.bones:
    if b.use_deform:
        grupos[b.name] = body.vertex_groups.new(name=b.name)


def suave(a, b, x):
    if b == a:
        return 1.0 if x >= b else 0.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


S = {"R": Vector((0.119, 0.045, 0.645)), "L": Vector((-0.119, 0.045, 0.645))}
H = {"R": Vector((0.322, -0.044, 0.392)), "L": Vector((-0.322, -0.044, 0.392))}


def distancia_eje(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / (ab.length_squared or 1e-9)))
    return (p - (a + ab * t)).length, t


def pesos_brazo(lado, t):
    el = suave(0.50, 0.64, t)
    mu = suave(0.81, 0.91, t)
    w = {}
    w[f"upper_arm.{lado}"] = max(0.0, 1.0 - el)
    w[f"forearm.{lado}"] = el * (1.0 - mu)
    w[f"hand.{lado}"] = mu
    return w


def pesos_torso(z):
    if z <= 0.44:
        return {"hips": 1.0}
    if z < 0.50:
        t = suave(0.44, 0.50, z)
        return {"hips": 1.0 - t, "spine": t}
    if z <= 0.57:
        return {"spine": 1.0}
    if z < 0.64:
        t = suave(0.57, 0.64, z)
        return {"spine": 1.0 - t, "chest": t}
    if z <= 0.70:
        return {"chest": 1.0}
    t = suave(0.70, 0.745, z)
    return {"chest": 1.0 - t, "neck": t}


def pesos_cabeza(z):
    if z <= 0.705:
        return {"neck": 1.0}
    if z < 0.765:
        t = suave(0.705, 0.765, z)
        return {"neck": 1.0 - t, "head": t}
    return {"head": 1.0}


def pesos_pierna(lado, z, y):
    if z >= 0.375:
        t = suave(0.375, 0.405, z)
        return {f"thigh.{lado}": 1.0 - 0.45 * t, "hips": 0.45 * t}
    if z >= 0.285:
        return {f"thigh.{lado}": 1.0}
    if z >= 0.230:
        t = suave(0.230, 0.285, z)
        return {f"shin.{lado}": 1.0 - t, f"thigh.{lado}": t}
    if z >= 0.105:
        return {f"shin.{lado}": 1.0}
    if z >= 0.060:
        t = suave(0.060, 0.105, z)
        return {f"foot.{lado}": 1.0 - t, f"shin.{lado}": t}
    # pie y puntera
    toe = suave(-0.090, -0.120, y)
    return {f"foot.{lado}": 1.0 - toe, f"toe.{lado}": toe}


conteo = {"arm": 0, "leg": 0, "head": 0, "torso": 0}
W = []
for v in me.vertices:
    p = v.co
    z = p.z
    # base por zona (torso, pierna o cabeza)
    if z >= 0.705:
        base = pesos_cabeza(z)
        conteo["head"] += 1
    elif z < 0.405 and abs(p.x) > 0.012:
        base = pesos_pierna("R" if p.x > 0 else "L", z, p.y)
        conteo["leg"] += 1
    else:
        base = pesos_torso(z)
        conteo["torso"] += 1

    # mezcla suave con el brazo segun distancia al eje y avance por el brazo
    mezclas = []
    for lado in ("R", "L"):
        d, t = distancia_eje(p, S[lado], H[lado])
        if z > 0.35 and d < 0.10:
            m = (1.0 - suave(0.055, 0.100, d)) * suave(0.02, 0.20, t)
            if m > 0.001:
                mezclas.append((m, lado, t))
    mix_total = min(1.0, sum(m[0] for m in mezclas))
    w = {k: val * (1.0 - mix_total) for k, val in base.items()}
    for m, lado, t in mezclas:
        for k, val in pesos_brazo(lado, t).items():
            w[k] = w.get(k, 0.0) + val * m
    if mezclas:
        conteo["arm"] += 1

    total = sum(w.values())
    if total <= 0:
        total = 1.0
    W.append({k: val / total for k, val in w.items() if val > 0.0005})

# suavizado por vecinos (difunde los pesos en las uniones)
adj = [[] for _ in range(len(me.vertices))]
for e in me.edges:
    a, b = e.vertices
    adj[a].append(b)
    adj[b].append(a)
for _ in range(10):
    nuevo = []
    for i, w in enumerate(W):
        vecinos = adj[i]
        acc = {k: val * 0.45 for k, val in w.items()}
        if vecinos:
            factor = 0.55 / len(vecinos)
            for j in vecinos:
                for k, val in W[j].items():
                    acc[k] = acc.get(k, 0.0) + val * factor
        nuevo.append(acc)
    W = nuevo

# limitar a 4 influencias y normalizar
for i, w in enumerate(W):
    pares = sorted(w.items(), key=lambda kv: kv[1], reverse=True)[:4]
    total = sum(v for k, v in pares)
    if total <= 0:
        continue
    for nombre, val in pares:
        if val / total > 0.002 and nombre in grupos:
            grupos[nombre].add([i], val / total, 'REPLACE')


# limpiar influencias diminutas y limitar a 4 por vértice (glTF)
inv = {g.index: g.name for g in body.vertex_groups}
for v in me.vertices:
    pares = sorted(((g.weight, g.group) for g in v.groups), reverse=True)
    for weight, gi in pares[4:]:
        nombre = inv.get(gi)
        if nombre:
            body.vertex_groups[nombre].remove([v.index])
    # renormalizar
    pares = [(g.weight, g.group) for g in v.groups]
    total = sum(x[0] for x in pares)
    if total > 0:
        for weight, gi in pares:
            nombre = inv.get(gi)
            if nombre:
                body.vertex_groups[nombre].add([v.index], weight / total, 'REPLACE')

print("VERTICES POR ZONA", conteo)
print("sin peso", sum(1 for v in me.vertices if not v.groups))
print("grupos", len(body.vertex_groups))
for b in arm.data.bones:
    if b.use_deform:
        vg = body.vertex_groups.get(b.name)
        n = sum(1 for v in me.vertices if vg and any(g.group == vg.index and g.weight > 0.1 for g in v.groups))
        print("BONO %-14s %d" % (b.name, n))

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "constructor_rig.blend"))
print("GUARDADO", os.path.join(OUT, "constructor_rig.blend"))
print("FIN_RIG")
