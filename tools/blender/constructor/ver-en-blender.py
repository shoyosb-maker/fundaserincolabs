"""Deja el archivo abierto en una vista cómoda para revisar el modelo y animarlo.

Se ejecuta al abrir el .blend desde la interfaz:
  blender "constructor fundaserinco rig.blend" --python tools/blender/constructor/ver-en-blender.py
"""
import bpy
import math
from mathutils import Vector

body = bpy.data.objects.get("Constructor")
arm = bpy.data.objects.get("RigConstructor")
if not body or not arm:
    raise RuntimeError("No se encontraron Constructor y RigConstructor en el archivo")

sc = bpy.context.scene
sc.render.fps = 24

# Idle para ver el logo de la espalda sin que el torso se mueva
act = bpy.data.actions.get("Idle") or bpy.data.actions.get("Caminar")
if act and arm.animation_data is None:
    arm.animation_data_create()
if act:
    arm.animation_data.action = act
    if hasattr(arm.animation_data, "action_slot") and getattr(act, "slots", None):
        try:
            arm.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
    sc.frame_start, sc.frame_end = int(act.frame_range[0]), int(act.frame_range[1])
    sc.frame_set(int(act.frame_range[0]))

# Cámara de presentación en tres cuartos desde atrás para ver el logo del chaleco
cam = bpy.data.objects.get("CamVista")
if cam is None:
    cam_data = bpy.data.cameras.new("CamVista")
    cam = bpy.data.objects.new("CamVista", cam_data)
    sc.collection.objects.link(cam)
cam.location = Vector((1.65, 2.25, 1.14))
objetivo = Vector((0, 0, 0.56))
cam.rotation_euler = (objetivo - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 60
sc.camera = cam

# Huesos visibles por encima de la malla
arm.data.display_type = 'OCTAHEDRAL'
arm.show_in_front = True
arm.data.show_names = False

bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
body.select_set(False)
bpy.context.view_layer.objects.active = arm
try:
    bpy.ops.object.mode_set(mode='POSE')
except Exception:
    pass

# Espacio de trabajo de animación y vista de cámara
try:
    ws = bpy.data.workspaces.get("Animation")
    if ws:
        bpy.context.window.workspace = ws
except Exception:
    pass

for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        space = area.spaces.active
        try:
            space.shading.type = 'MATERIAL'
            space.overlay.show_overlays = True
            space.region_3d.view_perspective = 'CAMERA'
        except Exception:
            pass
        break

print("VISTA_LISTA", act.name if act else "sin_accion", sc.frame_start, sc.frame_end,
      "huesos", len(arm.data.bones),
      "logos", [o.name for o in bpy.data.objects if o.name.startswith("Logo")])

try:
    with open(r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\blender-vista.txt", "w", encoding="utf-8") as f:
        f.write("ok %s %s %s\n" % (act.name if act else "sin_accion", sc.frame_start, sc.frame_end))
except Exception as e:
    print("No se pudo escribir el marcador:", e)
