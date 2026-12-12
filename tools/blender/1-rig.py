import bpy, math, mathutils, os, bmesh

SRC = os.environ.get("SOLDADOR_GLB", r"c:\Users\User1\Desktop\glb crm luxe grip\soldador.glb")
OUT = os.environ.get("SOLDADOR_WORK", os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".work")))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
body = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
body.name = "Soldador"

arm_data = bpy.data.armatures.new("RigSoldador")
arm = bpy.data.objects.new("RigSoldador", arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')

# name, head, tail, parent, conectado, roll_hint
BONES = [
    ("root",        (0, 0, 0.0),      (0, 0, 0.08),      None,         False, None),
    ("hips",        (0, 0, 0.40),     (0, 0, 0.50),      "root",       False, (0, -1, 0)),
    ("spine",       (0, 0, 0.50),     (0, 0, 0.62),      "hips",       True,  (0, -1, 0)),
    ("chest",       (0, 0, 0.62),     (0, 0, 0.78),      "spine",      True,  (0, -1, 0)),
    ("neck",        (0, 0, 0.78),     (0, 0, 0.845),     "chest",      True,  (0, -1, 0)),
    ("head",        (0, 0, 0.845),    (0, 0, 1.0),       "neck",       True,  (0, -1, 0)),

    ("shoulder.R",  (0.05, 0.006, 0.762), (0.155, 0.004, 0.750), "chest", False, (0, 1, 0)),
    ("upper_arm.R", (0.155, 0.004, 0.750), (0.250, -0.016, 0.624), "shoulder.R", True, (0, 1, 0)),
    ("forearm.R",   (0.250, -0.016, 0.624), (0.314, -0.052, 0.532), "upper_arm.R", True, (0, 1, 0)),
    ("hand.R",      (0.314, -0.052, 0.532), (0.348, -0.092, 0.474), "forearm.R", True, (0, 1, 0)),

    ("shoulder.L",  (-0.05, 0.006, 0.762), (-0.155, 0.004, 0.750), "chest", False, (0, 1, 0)),
    ("upper_arm.L", (-0.155, 0.004, 0.750), (-0.250, -0.016, 0.624), "shoulder.L", True, (0, 1, 0)),
    ("forearm.L",   (-0.250, -0.016, 0.624), (-0.314, -0.052, 0.532), "upper_arm.L", True, (0, 1, 0)),
    ("hand.L",      (-0.314, -0.052, 0.532), (-0.348, -0.092, 0.474), "forearm.L", True, (0, 1, 0)),

    ("thigh.R",     (0.085, 0.010, 0.400), (0.095, 0.005, 0.210), "hips", False, (0, -1, 0)),
    ("shin.R",      (0.095, 0.005, 0.210), (0.100, 0.020, 0.055), "thigh.R", True, (0, -1, 0)),
    ("foot.R",      (0.100, 0.020, 0.055), (0.108, -0.095, 0.018), "shin.R", True, (0, 0, 1)),
    ("thigh.L",     (-0.085, 0.010, 0.400), (-0.095, 0.005, 0.210), "hips", False, (0, -1, 0)),
    ("shin.L",      (-0.095, 0.005, 0.210), (-0.100, 0.020, 0.055), "thigh.L", True, (0, -1, 0)),
    ("foot.L",      (-0.100, 0.020, 0.055), (-0.108, -0.095, 0.018), "shin.L", True, (0, 0, 1)),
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
        made[name].align_roll(mathutils.Vector(roll))

bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# ---------------------------------------------------------------- islas sueltas
me = body.data
segs = {}
for b in arm.data.bones:
    if b.use_deform:
        segs[b.name] = (b.head_local.copy(), b.tail_local.copy())
ARM = ("shoulder.", "upper_arm.", "forearm.", "hand.")


def seg_dist(p, a, b):
    ab = b - a
    denom = ab.length_squared or 1e-9
    t = max(0.0, min(1.0, (p - a).dot(ab) / denom))
    return (p - (a + ab * t)).length


def nearest(p, names):
    best, bd = None, 1e9
    for n in names:
        a, b = segs[n]
        d = seg_dist(p, a, b)
        if d < bd:
            best, bd = n, d
    return best


groups_by_index = {g.index: g.name for g in body.vertex_groups}


def rigid(vertices, bone_name):
    if bone_name not in body.vertex_groups:
        body.vertex_groups.new(name=bone_name)
    vg = body.vertex_groups[bone_name]
    for g in [g for g in body.vertex_groups if g.name != bone_name]:
        g.remove(vertices)
    vg.add(vertices, 1.0, 'REPLACE')


bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
seen = set(); islands = []
for v in bm.verts:
    if v.index in seen:
        continue
    stack = [v]; seen.add(v.index); comp = []
    while stack:
        cur = stack.pop(); comp.append(cur.index)
        for e in cur.link_edges:
            ov = e.other_vert(cur)
            if ov.index not in seen:
                seen.add(ov.index); stack.append(ov)
    islands.append(comp)
bm.free()

body_bones = [n for n in segs if not n.startswith(ARM)]
todos = list(segs)

fixed = 0
for comp in islands:
    pts = [me.vertices[i].co for i in comp]
    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    cz = sum(p.z for p in pts) / len(pts)
    tally = {}
    for i in comp:
        for g in me.vertices[i].groups:
            if g.weight > 0.05:
                nm = groups_by_index[g.group]
                tally[nm] = tally.get(nm, 0.0) + g.weight
    if not tally:
        continue
    dom = max(tally.items(), key=lambda kv: kv[1])[0]
    if dom.startswith(ARM) and abs(cx) < 0.16:
        rigid(comp, nearest(mathutils.Vector((cx, cy, cz)), body_bones))
        fixed += 1

huerfanos = [v.index for v in me.vertices if not v.groups]
for i in huerfanos:
    rigid([i], nearest(me.vertices[i].co, todos))

# ---------------------------------------------------------------- suavizado de brazos
SUAVIZAR = ["shoulder.R", "upper_arm.R", "forearm.R", "hand.R",
            "shoulder.L", "upper_arm.L", "forearm.L", "hand.L"]
gidx = {g.name: g.index for g in body.vertex_groups}
objetivo = set(gidx[n] for n in SUAVIZAR if n in gidx)

adj = [[] for _ in range(len(me.vertices))]
for e in me.edges:
    a, b = e.vertices
    adj[a].append(b)
    adj[b].append(a)

W = [dict((g.group, g.weight) for g in v.groups) for v in me.vertices]
for _ in range(5):
    nuevo = []
    for i, w in enumerate(W):
        vecinos = adj[i]
        acc = dict(w)
        for g in objetivo:
            actual = w.get(g, 0.0)
            if vecinos:
                media = sum(W[j].get(g, 0.0) for j in vecinos) / len(vecinos)
                actual += 0.55 * (media - actual)
            acc[g] = actual
        nuevo.append(acc)
    W = nuevo

for gi in objetivo:
    nombre = [n for n, i in gidx.items() if i == gi][0]
    body.vertex_groups[nombre].remove(list(range(len(me.vertices))))
inv = {i: n for n, i in gidx.items()}
for i, w in enumerate(W):
    total = sum(v for v in w.values() if v > 0.001)
    if total <= 0:
        continue
    for gi, val in w.items():
        if val <= 0.001:
            continue
        body.vertex_groups[inv[gi]].add([i], val / total, 'REPLACE')

print("islas reasignadas:", fixed, "| huerfanos:", len(huerfanos))
print("sin peso:", sum(1 for v in me.vertices if not v.groups))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "soldador_rig2.blend"))
print("GUARDADO")
