"""Exporta el constructor animado a GLB y guarda el .blend final.

Uso:
  blender --background --python tools/blender/constructor/14-exportar-glb.py
"""
import bpy, os

BLEND = os.environ.get("CONSTRUCTOR_ANIM", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_anim.blend")
OUT = os.environ.get("CONSTRUCTOR_WORK", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work")
ROOT = os.environ.get("CONSTRUCTOR_ROOT", r"D:\escritorio\Personal\CRM FUNDASERINCO")
GLB = os.path.join(ROOT, "constructor fundaserinco animado.glb")

bpy.ops.wm.open_mainfile(filepath=BLEND)
body = bpy.data.objects["Constructor"]
arm = bpy.data.objects["RigConstructor"]

bpy.context.view_layer.objects.active = body
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.delete_loose(use_verts=True, use_edges=True, use_faces=False)
bpy.ops.object.mode_set(mode='OBJECT')

if "Decimate" not in [m.name for m in body.modifiers]:
    dec = body.modifiers.new("Decimate", 'DECIMATE')
    dec.decimate_type = 'COLLAPSE'
    dec.ratio = 0.62
    dec.use_collapse_triangulate = True
bpy.ops.object.modifier_move_to_index(modifier="Decimate", index=0)
bpy.ops.object.modifier_apply(modifier="Decimate")
print("verts", len(body.data.vertices), "polys", len(body.data.polygons))

for img in bpy.data.images:
    nombre = img.name.lower()
    objetivo = 2048 if "basecolor" in nombre else 1024
    if img.size[0] > objetivo:
        img.scale(objetivo, objetivo)
        print("IMG", img.name, objetivo)

bpy.ops.export_scene.gltf(
    filepath=GLB,
    export_format='GLB',
    export_apply=False,
    export_animations=True,
    export_animation_mode='ACTIONS',
    export_yup=True,
    export_image_format='AUTO',
    export_skins=True,
    export_optimize_animation_size=True,
    export_cameras=False,
    export_lights=False,
)
print("EXPORTADO", GLB, os.path.getsize(GLB))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "constructor_final.blend"))
print("GUARDADO", os.path.join(OUT, "constructor_final.blend"))
print("FIN_EXPORT")
