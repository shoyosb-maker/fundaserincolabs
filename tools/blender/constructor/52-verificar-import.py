"""Reimporta el GLB exportado para comprobar que viaja completo."""
import bpy, os
from mathutils import Vector

ROOT = os.environ.get("CONSTRUCTOR_ROOT", r"D:\escritorio\Personal\CRM FUNDASERINCO")
GLB = os.path.join(ROOT, "constructor fundaserinco animado.glb")
OUT = os.path.join(ROOT, ".work")

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
print("OBJETOS", [(o.name, o.type) for o in bpy.context.scene.objects])
for o in bpy.context.scene.objects:
    if o.type == 'MESH':
        print("MALLA", o.name, len(o.data.vertices), len(o.data.polygons), [m.name for m in o.data.materials])
    if o.type == 'ARMATURE':
        print("ARMATURA", o.name, len(o.data.bones), [b.name for b in o.data.bones])
print("ACCIONES", [(a.name, tuple(a.frame_range)) for a in bpy.data.actions])

arm = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE'][0]
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 900
sc.render.resolution_y = 1100
sc.render.film_transparent = False
if sc.world is None:
    sc.world = bpy.data.worlds.new("MundoImport")
sc.world.use_nodes = True
fondo = sc.world.node_tree.nodes.get("Background")
fondo.inputs[0].default_value = (0.05, 0.05, 0.06, 1)
fondo.inputs[1].default_value = 0.9
luz_data = bpy.data.lights.new("LuzImport", 'AREA'); luz_data.energy = 200; luz_data.size = 1.5
luz = bpy.data.objects.new("LuzImport", luz_data); sc.collection.objects.link(luz)
luz.location = (0.8, -1.2, 1.4)
luz.rotation_euler = (Vector((0, 0, 0.55)) - luz.location).to_track_quat('-Z', 'Y').to_euler()
cam_data = bpy.data.cameras.new("CamImport"); cam_data.type = 'ORTHO'
cam = bpy.data.objects.new("CamImport", cam_data); sc.collection.objects.link(cam); sc.camera = cam

for nombre, loc, objetivo, escala in (
    ("import_frente", (0, -2.5, 0.52), (0, 0, 0.52), 1.15),
    ("import_espalda", (0, 2.5, 0.55), (0, 0, 0.55), 1.15),
    ("import_espalda_detalle", (0, 1.4, 0.60), (0, 0, 0.60), 0.35),
    ("import_bolsillo", (0.35, -0.9, 0.40), (0.08, 0, 0.38), 0.25),
):
    cam.location = Vector(loc)
    cam_data.ortho_scale = escala
    cam.rotation_euler = (Vector(objetivo) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(OUT, nombre + ".png")
    bpy.ops.render.render(write_still=True)
    print("RENDER", sc.render.filepath)
print("FIN_IMPORT")
