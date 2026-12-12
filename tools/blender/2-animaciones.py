import bpy, math, mathutils, os

OUT = os.environ.get("SOLDADOR_WORK", os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".work")))
bpy.ops.wm.open_mainfile(filepath=os.path.join(OUT, "soldador_rig2.blend"))
arm = bpy.data.objects["RigSoldador"]
body = bpy.data.objects["Soldador"]
bpy.context.view_layer.objects.active = arm
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)


def reset():
    for pb in arm.pose.bones:
        pb.rotation_quaternion = mathutils.Quaternion((1, 0, 0, 0))
        pb.location = mathutils.Vector((0, 0, 0))
        pb.scale = mathutils.Vector((1, 1, 1))
    bpy.context.view_layer.update()


def girar(nombre, rots):
    pb = arm.pose.bones[nombre]
    R = mathutils.Matrix.Identity(3)
    for eje, grados in rots:
        R = mathutils.Matrix.Rotation(math.radians(grados), 3, mathutils.Vector(eje).normalized()) @ R
    M3 = pb.bone.matrix_local.to_3x3()
    pb.rotation_quaternion = (M3.inverted() @ R @ M3).to_quaternion()
    bpy.context.view_layer.update()


def apuntar(nombre, direccion, giro=0.0):
    pb = arm.pose.bones[nombre]
    bpy.context.view_layer.update()
    m = pb.matrix.copy()
    actual = (m.to_3x3() @ mathutils.Vector((0, 1, 0))).normalized()
    objetivo = mathutils.Vector(direccion).normalized()
    q = actual.rotation_difference(objetivo)
    if giro:
        q = mathutils.Quaternion(objetivo, math.radians(giro)) @ q
    cabeza = m.translation.copy()
    pb.matrix = (mathutils.Matrix.Translation(cabeza) @ q.to_matrix().to_4x4() @
                 mathutils.Matrix.Translation(-cabeza) @ m)
    bpy.context.view_layer.update()


def ik_brazo(lado, muneca, dir_mano, pista, giro_mano=0.0):
    """IK de dos huesos: la muñeca va al punto pedido y el codo se abre hacia
    `pista`. Las medidas salen del modelo de referencia (soldador pensativo)."""
    sup = arm.pose.bones["upper_arm." + lado]
    fore = arm.pose.bones["forearm." + lado]
    mano = arm.pose.bones["hand." + lado]
    S = sup.matrix.translation.copy()
    L1, L2 = sup.length, fore.length
    W = mathutils.Vector(muneca)
    v = W - S
    d = max(1e-4, v.length)
    dmax = (L1 + L2) * 0.998
    dmin = abs(L1 - L2) + 1e-3
    if d > dmax:
        v *= dmax / d
        d = dmax
        W = S + v
    elif d < dmin:
        v *= dmin / d
        d = dmin
        W = S + v
    u = v.normalized()
    a = (d * d + L1 * L1 - L2 * L2) / (2 * d)
    h = math.sqrt(max(0.0, L1 * L1 - a * a))
    p = mathutils.Vector(pista)
    n = p - u * p.dot(u)
    if n.length < 1e-5:
        n = mathutils.Vector((0, 0, -1)) - u * (-u.z)
    n.normalize()
    E = S + u * a + n * h
    apuntar("upper_arm." + lado, E - S)
    apuntar("forearm." + lado, W - E)
    apuntar("hand." + lado, dir_mano, giro_mano)
    punta = arm.pose.bones["hand." + lado].matrix @ mathutils.Vector((0, mano.length, 0))
    print("IK %s hombro (%.3f,%.3f,%.3f) codo (%.3f,%.3f,%.3f) muneca (%.3f,%.3f,%.3f) puno (%.3f,%.3f,%.3f)"
          % (lado, S.x, S.y, S.z, E.x, E.y, E.z, W.x, W.y, W.z, punta.x, punta.y, punta.z))
    return E, W


REPOSO = {
    "girar": {},
    "brazos": {
        "upper_arm.R": (0.30, -0.05, -0.95),
        "forearm.R": (0.24, -0.30, -0.92),
        "hand.R": (0.22, -0.36, -0.90),
        "upper_arm.L": (-0.30, -0.05, -0.95),
        "forearm.L": (-0.24, -0.30, -0.92),
        "hand.L": (-0.22, -0.36, -0.90),
    },
}

# Pose de brazos cruzados medida sobre el modelo de referencia
# (soldador pensativo): el puño derecho queda bajo el mentón y el antebrazo
# izquierdo cruza por debajo del codo derecho.
PENSANDO = {
    "girar": {
        "hips": [(Z, 2)],
        "spine": [(Z, 2), (X, 1.5)],
        "chest": [(Z, 4), (X, 2)],
        "head": [(Z, -4), (X, 6), (Y, 6)],
        "shoulder.R": [(Z, 4), (X, 3)],
        "shoulder.L": [(Z, 3), (X, 2)],
    },
    "ik": {
        "R": {"muneca": (0.034, -0.104, 0.752), "dir": (-0.16, -0.12, 0.98),
              "pista": (0.55, -0.42, -0.72), "giro": 200},
        "L": {"muneca": (0.022, -0.102, 0.652), "dir": (0.90, -0.14, 0.28),
              "pista": (-0.55, -0.45, -0.70), "giro": -14},
    },
}

ANTICIPA = {
    "girar": {"chest": [(Z, 1)], "head": [(Z, -2), (X, 2)]},
    "brazos": {
        "upper_arm.L": (-0.29, -0.02, -0.96),
        "forearm.L": (-0.21, -0.36, -0.91),
        "hand.L": (-0.20, -0.40, -0.89),
        "upper_arm.R": (0.30, -0.05, -0.95),
        "forearm.R": (0.24, -0.30, -0.92),
        "hand.R": (0.22, -0.36, -0.90),
    },
}

SUBE = {
    "girar": {"chest": [(Z, 3), (X, 1)], "head": [(Z, -3), (X, 3)]},
    "ik": {
        "R": {"muneca": (0.075, -0.118, 0.706), "dir": (-0.10, -0.30, 0.95),
              "pista": (0.55, -0.42, -0.72), "giro": 20},
        "L": {"muneca": (-0.010, -0.120, 0.628), "dir": (0.80, -0.25, 0.40),
              "pista": (-0.55, -0.45, -0.70), "giro": -14},
    },
}

SOBREPASA = {
    "girar": {
        "hips": [(Z, 2)],
        "spine": [(Z, 2), (X, 1)],
        "chest": [(Z, 5), (X, 1)],
        "head": [(Z, -5), (X, 4), (Y, 5)],
        "shoulder.R": [(Z, 6), (X, 4)],
        "shoulder.L": [(Z, 4), (X, 2)],
    },
    "ik": {
        "R": {"muneca": (0.026, -0.112, 0.762), "dir": (-0.18, -0.10, 0.98),
              "pista": (0.55, -0.42, -0.72), "giro": 22},
        "L": {"muneca": (0.030, -0.108, 0.646), "dir": (0.92, -0.10, 0.24),
              "pista": (-0.55, -0.45, -0.70), "giro": -14},
    },
}


def aplicar(pose):
    reset()
    for nombre, rots in pose["girar"].items():
        girar(nombre, rots)
    giros = pose.get("giros", {})
    for nombre in ("shoulder.R", "shoulder.L", "upper_arm.R", "forearm.R", "hand.R",
                   "upper_arm.L", "forearm.L", "hand.L"):
        if nombre in pose.get("brazos", {}):
            apuntar(nombre, pose["brazos"][nombre], giros.get(nombre, 0.0))
    for lado, datos in pose.get("ik", {}).items():
        ik_brazo(lado, datos["muneca"], datos["dir"], datos["pista"], datos.get("giro", 0.0))
    bpy.context.view_layer.update()


def key_pose(frame, pose):
    aplicar(pose)
    for pb in arm.pose.bones:
        pb.keyframe_insert("rotation_quaternion", frame=frame)


def nueva_accion(nombre):
    if nombre in bpy.data.actions:
        bpy.data.actions.remove(bpy.data.actions[nombre])
    act = bpy.data.actions.new(nombre)
    act.use_fake_user = True
    if not arm.animation_data:
        arm.animation_data_create()
    arm.animation_data.action = act
    return act


def mezcla(base, cambios):
    out = {"girar": dict(base["girar"]), "brazos": dict(base.get("brazos", {})),
           "ik": dict(base.get("ik", {})), "giros": dict(base.get("giros", {}))}
    for k, v in cambios.get("girar", {}).items():
        out["girar"][k] = v
    for k, v in cambios.get("brazos", {}).items():
        out["brazos"][k] = v
    for lado, v in cambios.get("ik", {}).items():
        nuevo = dict(out["ik"].get(lado, {}))
        nuevo.update(v)
        out["ik"][lado] = nuevo
    for k, v in cambios.get("giros", {}).items():
        out["giros"][k] = v
    return out


def mover_mano(pose, lado, dx=0.0, dy=0.0, dz=0.0):
    d = dict(pose["ik"][lado])
    m = d["muneca"]
    d["muneca"] = (m[0] + dx, m[1] + dy, m[2] + dz)
    return mezcla(pose, {"ik": {lado: d}})


FPS = 24

act = nueva_accion("Idle")
key_pose(1, REPOSO)
key_pose(24, mezcla(REPOSO, {
    "girar": {"chest": [(X, -1.4)], "head": [(X, 1.2), (Z, 2)]},
    "brazos": {"upper_arm.R": (0.33, -0.06, -0.94), "upper_arm.L": (-0.33, -0.06, -0.94)},
}))
key_pose(48, mezcla(REPOSO, {
    "girar": {"chest": [(X, 0.6)], "head": [(X, -0.8), (Z, -1)]},
    "brazos": {"upper_arm.R": (0.28, -0.05, -0.96), "upper_arm.L": (-0.28, -0.05, -0.96)},
}))
key_pose(72, mezcla(REPOSO, {
    "girar": {"chest": [(X, -1.0)], "head": [(X, 0.6), (Z, 1)]},
    "brazos": {"upper_arm.R": (0.32, -0.05, -0.95), "upper_arm.L": (-0.32, -0.05, -0.95)},
}))
key_pose(96, REPOSO)
act.frame_start, act.frame_end = 1, 96

act = nueva_accion("Saludo")
key_pose(1, REPOSO)
key_pose(5, ANTICIPA)
key_pose(13, SUBE)
key_pose(19, SOBREPASA)
key_pose(26, PENSANDO)
key_pose(31, PENSANDO)
act.frame_start, act.frame_end = 1, 31

act = nueva_accion("Pensando")
key_pose(1, PENSANDO)
key_pose(22, mover_mano(mezcla(PENSANDO, {
    "girar": {"chest": [(Z, 4), (X, 3.4)], "head": [(Z, -5), (X, 8), (Y, 7)]},
}), "R", dz=0.003, dy=-0.002))
key_pose(46, mover_mano(mezcla(PENSANDO, {
    "girar": {"chest": [(Z, 3.4), (X, 1.4)], "head": [(Z, -3), (X, 5), (Y, 5)]},
}), "R", dz=-0.002))
key_pose(70, mover_mano(mezcla(PENSANDO, {
    "girar": {"chest": [(Z, 4), (X, 2.6)], "head": [(Z, -4), (X, 7), (Y, 6)]},
}), "R", dz=0.002, dx=0.001))
key_pose(96, PENSANDO)
act.frame_start, act.frame_end = 1, 96

arm.animation_data.action = bpy.data.actions["Idle"]
bpy.context.scene.render.fps = FPS
for a in bpy.data.actions:
    print("ACCION", a.name, tuple(a.frame_range))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "soldador_anim4.blend"))
print("GUARDADO_ANIM")
