"""Renderiza el modelo con los logos para revisar ubicación y transparencia."""
import bpy, os
from mathutils import Vector

ROOT = os.environ.get("CONSTRUCTOR_ROOT", r"D:\escritorio\Personal\CRM FUNDASERINCO")
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "constructor fundaserinco rig.blend"))
arm = bpy.data.objects["RigConstructor"]
arm.data.pose_position = 'REST'
if arm.animation_data:
    arm.animation_data.action = None
bpy.context.scene.frame_set(0)

for mat in bpy.data.materials:
    if mat.name.startswith("LogoFundaserinco"):
        print("MAT", mat.name, "blend", getattr(mat, "blend_method", None), "cull", mat.use_backface_culling)

sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 1100
sc.render.resolution_y = 1100
sc.render.film_transparent = False
if sc.world is None:
    sc.world = bpy.data.worlds.new("MundoLogo")
sc.world.use_nodes = True
fondo = sc.world.node_tree.nodes.get("Background")
fondo.inputs[0].default_value = (0.05, 0.05, 0.06, 1)
fondo.inputs[1].default_value = 0.9

luz_data = bpy.data.lights.new("LuzLogo", 'AREA')
luz_data.energy = 180
luz_data.size = 1.5
luz = bpy.data.objects.new("LuzLogo", luz_data)
sc.collection.objects.link(luz)
luz.location = (0.8, -1.2, 1.4)
luz.rotation_euler = (Vector((0, 0, 0.55)) - luz.location).to_track_quat('-Z', 'Y').to_euler()

luz2_data = bpy.data.lights.new("LuzLogo2", 'AREA')
luz2_data.energy = 100
luz2_data.size = 1.5
luz2 = bpy.data.objects.new("LuzLogo2", luz2_data)
sc.collection.objects.link(luz2)
luz2.location = (-0.8, 1.2, 1.2)
luz2.rotation_euler = (Vector((0, 0, 0.55)) - luz2.location).to_track_quat('-Z', 'Y').to_euler()

cam_data = bpy.data.cameras.new("CamLogo"); cam_data.type = 'ORTHO'
cam = bpy.data.objects.new("CamLogo", cam_data); sc.collection.objects.link(cam); sc.camera = cam

for nombre, loc, objetivo, escala in (
    ("logo_espalda", (0, 1.6, 0.58), (0, 0, 0.58), 0.36),
    ("logo_espalda_3cuartos", (0.55, 1.25, 0.75), (0, 0, 0.58), 0.42),
    ("logo_bolsillo", (0.078, -0.9, 0.375), (0.078, 0, 0.375), 0.20),
    ("logo_bolsillo_3cuartos", (0.45, -0.60, 0.48), (0.078, 0, 0.375), 0.22),
    ("logo_cuerpo_3cuartos", (1.35, -1.8, 1.05), (0, 0, 0.52), 1.15),
    ("logo_cuerpo_espalda", (-1.2, 1.9, 1.05), (0, 0, 0.52), 1.15),
):
    cam.location = Vector(loc)
    cam_data.ortho_scale = escala
    cam.rotation_euler = (Vector(objetivo) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(ROOT, ".work", nombre + ".png")
    bpy.ops.render.render(write_still=True)
    print("RENDER", sc.render.filepath)
print("FIN_RENDER_LOGO")
