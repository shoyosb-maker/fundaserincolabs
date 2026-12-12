"""Compara la pose Pensando del rig con la pose de referencia (soldador pensativo).

Abre el blend ya rigueado, trae el GLB de referencia al lado y saca renders de
control en .work/: pose del rig, pose de referencia y una vista de perfil de
cada una. También imprime los huesos de la pose para poder ajustar los números.

Uso:
  set SOLDADOR_RIG=C:\\...\\glb crm luxe grip\\soldador-animado.blend
  blender --background --python tools/blender/5-comparar-pensando.py
"""
import bpy, os, math, mathutils

RIG = os.environ.get("SOLDADOR_RIG", r"c:\Users\User1\Desktop\glb crm luxe grip\soldador-animado.blend")
REF = os.environ.get(
    "SOLDADOR_PENSATIVO",
    r"C:\Users\User1\Desktop\glb crm luxe grip\soldador pensativo.glb",
)
WORK = os.environ.get(
    "SOLDADOR_WORK",
    os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".work")),
)
os.makedirs(WORK, exist_ok=True)

bpy.ops.wm.open_mainfile(filepath=RIG)
arm = bpy.data.objects["RigSoldador"]
if not arm.animation_data:
    arm.animation_data_create()
arm.animation_data.action = bpy.data.actions["Pensando"]
bpy.context.scene.frame_set(1)
bpy.context.view_layer.update()

separacion = 0.9
bpy.ops.import_scene.gltf(filepath=REF)
ref = next(o for o in bpy.context.selected_objects if o.type == 'MESH')
ref.location.x += separacion

for nombre in ("head", "neck", "chest", "shoulder.R", "upper_arm.R", "forearm.R", "hand.R",
               "shoulder.L", "upper_arm.L", "forearm.L", "hand.L"):
    pb = arm.pose.bones.get(nombre)
    if pb:
        p = arm.matrix_world @ pb.matrix.translation
        cola = arm.matrix_world @ (pb.matrix @ mathutils.Vector((0, pb.length, 0)))
        print("HUESO %-12s cabeza (%.3f, %.3f, %.3f)  punta (%.3f, %.3f, %.3f)"
              % (nombre, p.x, p.y, p.z, cola.x, cola.y, cola.z))

escena = bpy.context.scene
escena.render.engine = 'BLENDER_WORKBENCH'
escena.display.shading.light = 'STUDIO'
escena.display.shading.color_type = 'TEXTURE'
escena.display.shading.show_shadows = True
escena.render.image_settings.file_format = 'JPEG'
escena.render.film_transparent = False

cam_data = bpy.data.cameras.new("CamCmp")
cam_data.lens = 60
cam = bpy.data.objects.new("CamCmp", cam_data)
escena.collection.objects.link(cam)
escena.camera = cam

vistas = [
    ("frente", (0.45, -3.1, 0.62), (math.radians(90), 0, 0), 900, 620),
    ("perfil", (3.1, 0.0, 0.62), (math.radians(90), 0, math.radians(90)), 900, 620),
    ("detalle", (0.45, -1.5, 0.78), (math.radians(88), 0, 0), 900, 620),
]
for nombre, ubic, rot, rx, ry in vistas:
    cam.location = ubic
    cam.rotation_euler = rot
    escena.render.resolution_x = rx
    escena.render.resolution_y = ry
    escena.render.filepath = os.path.join(WORK, "cmp-" + nombre + ".jpg")
    bpy.ops.render.render(write_still=True)
    print("RENDER", escena.render.filepath)
