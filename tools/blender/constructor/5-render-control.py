"""Render rápido de control (frente, lateral y tres cuartos) para revisar el rig."""
import bpy, os, math
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_BLEND", "")
GLB = os.environ.get("CONSTRUCTOR_GLB", r"D:\escritorio\Personal\CRM FUNDASERINCO\constructor fundaserinco.glb")
OUT = os.environ.get("CONSTRUCTOR_WORK", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work")
os.makedirs(OUT, exist_ok=True)

if BLEND:
    bpy.ops.wm.open_mainfile(filepath=BLEND)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB)

sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'
sc.display.shading.color_type = 'TEXTURE'
sc.display.shading.show_shadows = True
sc.display.shading.show_cavity = True
sc.render.resolution_x = 640
sc.render.resolution_y = 900
sc.render.film_transparent = False
if sc.world is None:
    sc.world = bpy.data.worlds.new("MundoControl")
sc.world.color = (0.03, 0.035, 0.05)

cam_data = bpy.data.cameras.new("CamControl")
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 1.25
cam = bpy.data.objects.new("CamControl", cam_data)
sc.collection.objects.link(cam)
sc.camera = cam

target = Vector((0, 0, 0.5))


def apuntar(obj, punto):
    d = punto - obj.location
    obj.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


vistas = {
    "frente": Vector((0, -3, 0.55)),
    "lateral": Vector((3, 0, 0.55)),
    "tres_cuartos": Vector((2.1, -2.1, 1.15)),
}
for nombre, pos in vistas.items():
    cam.location = pos
    apuntar(cam, target)
    sc.render.filepath = os.path.join(OUT, "constructor_%s.png" % nombre)
    bpy.ops.render.render(write_still=True)
    print("RENDER", sc.render.filepath)
print("FIN_RENDER")
