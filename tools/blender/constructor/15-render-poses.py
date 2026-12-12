"""Renderiza poses de las animaciones para revisión."""
import bpy, os, math
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_ANIM", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_anim.blend")
OUT = os.environ.get("CONSTRUCTOR_WORK", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work")
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=BLEND)
arm = bpy.data.objects["RigConstructor"]

sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'
sc.display.shading.color_type = 'TEXTURE'
sc.display.shading.show_shadows = True
sc.display.shading.show_cavity = True
sc.render.resolution_x = 720
sc.render.resolution_y = 960
sc.render.film_transparent = False
if sc.world is None:
    sc.world = bpy.data.worlds.new("MundoControl")
sc.world.color = (0.035, 0.04, 0.055)

cam_data = bpy.data.cameras.new("CamPreview")
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 1.22
cam = bpy.data.objects.new("CamPreview", cam_data)
sc.collection.objects.link(cam)
sc.camera = cam
cam.location = Vector((1.8, -2.6, 1.15))
d = Vector((0, 0, 0.52)) - cam.location
cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

for accion, frame, nombre in [
    ("Idle", 0, "idle"),
    ("Caminar", 0, "caminar_contacto"),
    ("Caminar", 8, "caminar_paso"),
    ("Saludar", 26, "saludar"),
]:
    arm.animation_data.action = bpy.data.actions[accion]
    sc.frame_set(frame)
    bpy.context.view_layer.update()
    sc.render.filepath = os.path.join(OUT, "pose_%s.png" % nombre)
    bpy.ops.render.render(write_still=True)
    print("RENDER", sc.render.filepath)
print("FIN_RENDER_POSES")
