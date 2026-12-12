"""Animaciones del constructor: Idle, Caminar y Saludar.

Uso:
  blender --background --python tools/blender/constructor/10-animaciones.py
"""
import bpy, math, mathutils, os
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_RIG", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_rig.blend")
OUT = os.environ.get("CONSTRUCTOR_WORK", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work")
bpy.ops.wm.open_mainfile(filepath=BLEND)
arm = bpy.data.objects["RigConstructor"]
bpy.context.view_layer.objects.active = arm
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)


def reset():
    for pb in arm.pose.bones:
        pb.rotation_quaternion = mathutils.Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
        pb.scale = Vector((1, 1, 1))
    bpy.context.view_layer.update()


def girar(nombre, rots):
    pb = arm.pose.bones[nombre]
    R = mathutils.Matrix.Identity(3)
    for eje, grados in rots:
        R = mathutils.Matrix.Rotation(math.radians(grados), 3, Vector(eje).normalized()) @ R
    M3 = pb.bone.matrix_local.to_3x3()
    pb.rotation_quaternion = (M3.inverted() @ R @ M3).to_quaternion()
    bpy.context.view_layer.update()


def apuntar(nombre, direccion, giro=0.0):
    pb = arm.pose.bones[nombre]
    bpy.context.view_layer.update()
    m = pb.matrix.copy()
    actual = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    objetivo = Vector(direccion).normalized()
    q = actual.rotation_difference(objetivo)
    if giro:
        q = mathutils.Quaternion(objetivo, math.radians(giro)) @ q
    cabeza = m.translation.copy()
    pb.matrix = (mathutils.Matrix.Translation(cabeza) @ q.to_matrix().to_4x4() @
                 mathutils.Matrix.Translation(-cabeza) @ m)
    bpy.context.view_layer.update()


def trasladar_hips(dx, dy, dz):
    # ejes locales de hips: X mundo X, Y mundo Z, Z mundo -Y
    arm.pose.bones["hips"].location = Vector((dx, dz, -dy))
    bpy.context.view_layer.update()


def espejo(pose):
    def nombre_opuesto(n):
        if n.endswith(".R"):
            return n[:-2] + ".L"
        if n.endswith(".L"):
            return n[:-2] + ".R"
        return n
    out = {"aim": [], "girar": [], "hips": pose.get("hips", (0, 0, 0))}
    for n, d in pose["aim"]:
        out["aim"].append((nombre_opuesto(n), (-d[0], d[1], d[2])))
    for n, rots in pose["girar"]:
        out["girar"].append((nombre_opuesto(n), [(eje, -g if eje in (Y, Z) else g) for eje, g in rots]))
    hx, hy, hz = pose.get("hips", (0, 0, 0))
    out["hips"] = (-hx, hy, hz)
    return out


def aplicar(pose):
    reset()
    for nombre, rots in pose.get("girar", []):
        girar(nombre, rots)
    trasladar_hips(*pose.get("hips", (0, 0, 0)))
    for nombre, direccion in pose.get("aim", []):
        apuntar(nombre, direccion)
    bpy.context.view_layer.update()


FRAME_OFFSET = -1


def key_pose(frame, pose):
    frame += FRAME_OFFSET
    aplicar(pose)
    for pb in arm.pose.bones:
        pb.keyframe_insert("rotation_quaternion", frame=frame)
        if pb.name in ("hips", "root"):
            pb.keyframe_insert("location", frame=frame)


def nueva_accion(nombre):
    if nombre in bpy.data.actions:
        bpy.data.actions.remove(bpy.data.actions[nombre])
    act = bpy.data.actions.new(nombre)
    act.use_fake_user = True
    if not arm.animation_data:
        arm.animation_data_create()
    arm.animation_data.action = act
    return act


# ---------------------------------------------------------------- poses base
RELAJADO = {
    "hips": (0, 0, 0),
    "girar": [],
    "aim": [
        ("upper_arm.R", (0.26, -0.02, -0.966)),
        ("forearm.R", (0.20, -0.30, -0.933)),
        ("hand.R", (0.18, -0.36, -0.915)),
        ("upper_arm.L", (-0.26, -0.02, -0.966)),
        ("forearm.L", (-0.20, -0.30, -0.933)),
        ("hand.L", (-0.18, -0.36, -0.915)),
        ("thigh.R", (0.14, 0.00, -0.990)),
        ("shin.R", (0.10, -0.06, -0.993)),
        ("foot.R", (0.03, -0.88, -0.47)),
        ("toe.R", (0.00, -0.99, -0.12)),
        ("thigh.L", (-0.14, 0.00, -0.990)),
        ("shin.L", (-0.10, -0.06, -0.993)),
        ("foot.L", (-0.03, -0.88, -0.47)),
        ("toe.L", (0.00, -0.99, -0.12)),
    ],
}

CONTACTO_R = {
    "hips": (0, 0, -0.010),
    "girar": [("spine", [(Z, 1)]), ("chest", [(Z, 4)]), ("head", [(Z, -3)])],
    "aim": [
        # pierna derecha adelante
        ("thigh.R", (0.14, -0.38, -0.914)),
        ("shin.R", (0.10, -0.30, -0.949)),
        ("foot.R", (0.03, -0.88, -0.47)),
        ("toe.R", (0.00, -0.99, -0.10)),
        # pierna izquierda atrÃ¡s, rodilla doblada
        ("thigh.L", (-0.14, 0.30, -0.943)),
        ("shin.L", (-0.10, 0.62, -0.778)),
        ("foot.L", (-0.03, -0.55, -0.835)),
        ("toe.L", (0.00, -0.97, -0.24)),
        # brazo derecho atrÃ¡s, izquierdo adelante
        ("upper_arm.R", (0.24, 0.38, -0.893)),
        ("forearm.R", (0.18, 0.22, -0.958)),
        ("hand.R", (0.16, 0.16, -0.974)),
        ("upper_arm.L", (-0.24, -0.44, -0.864)),
        ("forearm.L", (-0.18, -0.54, -0.822)),
        ("hand.L", (-0.16, -0.58, -0.797)),
    ],
}

PASO_R = {
    "hips": (0, 0, -0.002),
    "girar": [("spine", [(Z, 0)]), ("chest", [(Z, 0)]), ("head", [(Z, 0)])],
    "aim": [
        # derecha apoyada y estirada
        ("thigh.R", (0.14, 0.00, -0.990)),
        ("shin.R", (0.10, -0.02, -0.995)),
        ("foot.R", (0.03, -0.88, -0.47)),
        ("toe.R", (0.00, -0.99, -0.12)),
        # izquierda recogida y avanzando, con la rodilla alta
        ("thigh.L", (-0.14, -0.30, -0.943)),
        ("shin.L", (-0.10, 0.72, -0.687)),
        ("foot.L", (-0.03, -0.78, -0.625)),
        ("toe.L", (0.00, -0.98, -0.20)),
        # brazos al centro
        ("upper_arm.R", (0.26, 0.02, -0.965)),
        ("forearm.R", (0.20, -0.30, -0.933)),
        ("hand.R", (0.18, -0.36, -0.915)),
        ("upper_arm.L", (-0.26, 0.00, -0.966)),
        ("forearm.L", (-0.20, -0.32, -0.926)),
        ("hand.L", (-0.18, -0.38, -0.907)),
    ],
}

CONTACTO_L = espejo(CONTACTO_R)
PASO_L = espejo(PASO_R)

# ---------------------------------------------------------------- Idle
act = nueva_accion("Idle")


def idle_pose(dx, dy, dz, pecho, cabeza_z, brazo):
    p = {
        "hips": (dx, dy, dz),
        "girar": [("chest", [(X, pecho)]), ("head", [(Z, cabeza_z), (X, -pecho * 0.4)])],
        "aim": [],
    }
    for n, d in RELAJADO["aim"]:
        if n == "upper_arm.R":
            p["aim"].append((n, (0.26 + brazo, -0.02, -0.966)))
        elif n == "upper_arm.L":
            p["aim"].append((n, (-0.26 - brazo, -0.02, -0.966)))
        else:
            p["aim"].append((n, d))
    return p


key_pose(1, idle_pose(0.000, 0, 0.000, 0.0, 0.0, 0.000))
key_pose(25, idle_pose(0.002, 0, 0.003, -1.4, 1.6, 0.010))
key_pose(49, idle_pose(0.000, 0, 0.000, 0.8, -1.0, 0.000))
key_pose(73, idle_pose(-0.002, 0, -0.002, -0.8, 0.8, -0.008))
key_pose(97, idle_pose(0.000, 0, 0.000, 0.0, 0.0, 0.000))
act.frame_start, act.frame_end = 0, 96

# ---------------------------------------------------------------- Caminar
act = nueva_accion("Caminar")
key_pose(1, CONTACTO_R)
key_pose(9, PASO_R)
key_pose(17, CONTACTO_L)
key_pose(25, PASO_L)
key_pose(33, CONTACTO_R)
act.frame_start, act.frame_end = 0, 32

# ---------------------------------------------------------------- Saludar
SALUDO = {
    "hips": (0, 0, 0),
    "girar": [("chest", [(Z, -2)]), ("head", [(Z, 4)])],
    "aim": [
        ("upper_arm.R", (0.56, -0.06, 0.826)),
        ("forearm.R", (0.38, -0.16, 0.911)),
        ("hand.R", (0.30, -0.16, 0.941)),
        ("upper_arm.L", (-0.26, -0.02, -0.966)),
        ("forearm.L", (-0.20, -0.30, -0.933)),
        ("hand.L", (-0.18, -0.36, -0.915)),
    ] + RELAJADO["aim"][6:],
}

SALUDO_FUERA = {
    "hips": (0, 0, 0),
    "girar": [("chest", [(Z, -3)]), ("head", [(Z, 5)])],
    "aim": [
        ("upper_arm.R", (0.58, -0.10, 0.809)),
        ("forearm.R", (0.64, -0.12, 0.759)),
        ("hand.R", (0.72, -0.08, 0.689)),
        ("upper_arm.L", (-0.26, -0.02, -0.966)),
        ("forearm.L", (-0.20, -0.30, -0.933)),
        ("hand.L", (-0.18, -0.36, -0.915)),
    ] + RELAJADO["aim"][6:],
}

SALUDO_DENTRO = {
    "hips": (0, 0, 0),
    "girar": [("chest", [(Z, -1)]), ("head", [(Z, 3)])],
    "aim": [
        ("upper_arm.R", (0.52, -0.12, 0.846)),
        ("forearm.R", (0.22, -0.18, 0.959)),
        ("hand.R", (0.12, -0.18, 0.976)),
        ("upper_arm.L", (-0.26, -0.02, -0.966)),
        ("forearm.L", (-0.20, -0.30, -0.933)),
        ("hand.L", (-0.18, -0.36, -0.915)),
    ] + RELAJADO["aim"][6:],
}

ANTICIPA = {
    "hips": (0, 0, 0),
    "girar": [("chest", [(Z, -1)]), ("head", [(Z, 2)])],
    "aim": [("upper_arm.R", (0.30, 0.18, -0.937))] +
           [x for x in RELAJADO["aim"] if x[0] not in ("upper_arm.R",)],
}

act = nueva_accion("Saludar")
key_pose(1, RELAJADO)
key_pose(8, ANTICIPA)
key_pose(14, SALUDO)
key_pose(20, SALUDO_FUERA)
key_pose(26, SALUDO_DENTRO)
key_pose(32, SALUDO_FUERA)
key_pose(38, SALUDO_DENTRO)
key_pose(46, SALUDO)
key_pose(54, RELAJADO)
act.frame_start, act.frame_end = 0, 53

# ---------------------------------------------------------------- ajustes de curvas
def fcurves_de(a):
    if hasattr(a, "fcurves"):
        return list(a.fcurves)
    salida = []
    for capa in getattr(a, "layers", []):
        for tira in getattr(capa, "strips", []):
            for bolsa in getattr(tira, "channelbags", []):
                salida.extend(bolsa.fcurves)
    return salida


for a in bpy.data.actions:
    for fc in fcurves_de(a):
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
            kp.handle_left_type = 'AUTO_CLAMPED'
            kp.handle_right_type = 'AUTO_CLAMPED'

arm.animation_data.action = bpy.data.actions["Idle"]
bpy.context.scene.render.fps = 24
for a in bpy.data.actions:
    print("ACCION", a.name, tuple(a.frame_range), "fcurves", len(fcurves_de(a)))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "constructor_anim.blend"))
print("GUARDADO", os.path.join(OUT, "constructor_anim.blend"))
print("FIN_ANIM")

