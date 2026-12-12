"""Exporta el rig final con dedos y logos a GLB.

Uso:
  blender --background --python tools/blender/constructor/50-exportar-final.py
"""
import bpy, os

ROOT = os.environ.get("CONSTRUCTOR_ROOT", r"D:\escritorio\Personal\CRM FUNDASERINCO")
BLEND = os.path.join(ROOT, "constructor fundaserinco rig.blend")
OUT = os.path.join(ROOT, ".work")
GLB = os.path.join(ROOT, "constructor fundaserinco animado.glb")

bpy.ops.wm.open_mainfile(filepath=BLEND)
body = bpy.data.objects["Constructor"]
arm = bpy.data.objects["RigConstructor"]
print("MALLAS", [(o.name, len(o.data.vertices), len(o.data.polygons)) for o in bpy.context.scene.objects if o.type == 'MESH'])
print("HUESOS", len(arm.data.bones))

# La malla de Tripo son conchas superpuestas; sin doble cara se ven costuras oscuras.
for mat in body.data.materials:
    mat.use_backface_culling = False

bpy.context.view_layer.objects.active = body
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.delete_loose(use_verts=True, use_edges=True, use_faces=False)
bpy.ops.object.mode_set(mode='OBJECT')

# El rig ya viene decimado; solo se decima si se parte del modelo original.
if len(body.data.vertices) > 30000:
    if "Decimate" not in [m.name for m in body.modifiers]:
        dec = body.modifiers.new("Decimate", 'DECIMATE')
        dec.decimate_type = 'COLLAPSE'
        dec.ratio = 0.62
        dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_move_to_index(modifier="Decimate", index=0)
    bpy.ops.object.modifier_apply(modifier="Decimate")
    print("DECIMADO", len(body.data.vertices))
else:
    print("SIN_DECIMAR", len(body.data.vertices))

for img in bpy.data.images:
    nombre = img.name.lower()
    objetivo = 2048 if ("basecolor" in nombre or "normal" in nombre) else 1024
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
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "constructor_final_con_logo.blend"))
print("GUARDADO", os.path.join(OUT, "constructor_final_con_logo.blend"))
print("FIN_EXPORT_FINAL")
