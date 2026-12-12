"""Coloca el logo de Fundaserinco en la espalda del chaleco y en el bolsillo delantero.

Uso:
  blender --background --python tools/blender/constructor/31-logo-decal.py
"""
import bpy, os
from mathutils import Vector, kdtree

ROOT = os.environ.get("CONSTRUCTOR_ROOT", r"D:\escritorio\Personal\CRM FUNDASERINCO")
BLEND = os.path.join(ROOT, "constructor fundaserinco rig.blend")
ASSETS = os.path.join(ROOT, "assets")
OUT = os.path.join(ROOT, ".work")

bpy.ops.wm.open_mainfile(filepath=BLEND)
body = bpy.data.objects["Constructor"]
arm = bpy.data.objects["RigConstructor"]
arm.data.pose_position = 'REST'
if arm.animation_data:
    arm.animation_data.action = None
bpy.context.scene.frame_set(0)
bpy.context.view_layer.update()

# limpia decals anteriores si se vuelve a ejecutar
for nombre in ("LogoEspalda", "LogoBolsillo"):
    obj = bpy.data.objects.get(nombre)
    if obj:
        bpy.data.objects.remove(obj, do_unlink=True)

# ---------------------------------------------------------------- material
def material_logo(nombre, ruta):
    img = bpy.data.images.load(ruta, check_existing=True)
    img.colorspace_settings.name = 'sRGB'
    mat = bpy.data.materials.get(nombre)
    if mat:
        bpy.data.materials.remove(mat)
    mat = bpy.data.materials.new(nombre)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = 'Linear'
    tex.extension = 'CLIP'
    tex.location = (-400, 200)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.65
    bsdf.inputs["Metallic"].default_value = 0.0
    try:
        mat.surface_render_method = 'BLENDED'
        mat.blend_method = 'BLEND'
        mat.show_transparent_back = False
    except Exception as e:
        print("AVISO material", e)
    mat.use_backface_culling = True
    return mat


# ---------------------------------------------------------------- pesos
def pesos_cercanos(p):
    co, idx, dist = kd.find(p)
    if idx is None:
        return {}
    salida = {}
    for g in body.data.vertices[idx].groups:
        nombre = body.vertex_groups[g.group].name
        if g.weight > 0.001:
            salida[nombre] = g.weight
    return salida


def crear_decal(nombre, centro_x, centro_z, ancho, alto, cols, filas, frente, material, offset):
    verts = []
    uvs = []
    direccion = Vector((0, 1, 0)) if frente else Vector((0, -1, 0))
    salida = Vector((0, -1, 0)) if frente else Vector((0, 1, 0))
    for j in range(filas + 1):
        for i in range(cols + 1):
            x = centro_x + (i / cols - 0.5) * ancho
            z = centro_z + (j / filas - 0.5) * alto
            origen = Vector((x, -0.6 if frente else 0.6, z))
            ok, loc, nor, idx = body.ray_cast(origen, direccion)
            if ok:
                n = nor.normalized()
                if n.dot(salida) < 0:
                    n = -n
                p = loc + n * offset
            else:
                # respaldo: vértice más cercano en el plano XZ
                p = Vector((x, -0.03 if frente else 0.09, z))
                print("  SIN IMPACTO", nombre, round(x, 3), round(z, 3))
            verts.append(tuple(p))
            # La espalda se ve desde el otro lado: se invierte U para que el
            # logo no salga espejado.
            if frente:
                uvs.append((i / cols, j / filas))
            else:
                uvs.append((1.0 - i / cols, j / filas))

    caras = []
    for j in range(filas):
        for i in range(cols):
            a = j * (cols + 1) + i
            b = a + 1
            c = a + cols + 2
            d = a + cols + 1
            # El orden de los vértices define la normal hacia afuera sin
            # recurrir a flip(), que invertiría también las UV.
            caras.append((a, b, c, d) if frente else (a, d, c, b))

    me = bpy.data.meshes.new(nombre)
    me.from_pydata(verts, [], caras)
    me.update()
    uv = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            uv.data[li].uv = uvs[vi]
    me.materials.append(material)

    promedio = Vector((0, 0, 0))
    for poly in me.polygons:
        promedio += poly.normal
    if promedio.dot(salida) < 0:
        print("  AVISO normal invertida", nombre, tuple(promedio))

    obj = bpy.data.objects.new(nombre, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = arm
    obj.matrix_parent_inverse = arm.matrix_world.inverted()
    mod = obj.modifiers.new("Armature", 'ARMATURE')
    mod.object = arm

    # pesos copiados del vértice más cercano del cuerpo
    for vi, p in enumerate(verts):
        w = pesos_cercanos(Vector(p))
        if not w:
            continue
        total = sum(w.values()) or 1.0
        for grupo, peso in w.items():
            if peso / total < 0.01:
                continue
            vg = obj.vertex_groups.get(grupo) or obj.vertex_groups.new(name=grupo)
            vg.add([vi], peso / total, 'REPLACE')
    for poly in me.polygons:
        poly.use_smooth = True
    print("DECAL", nombre, "verts", len(verts), "caras", len(caras))
    return obj


kd = kdtree.KDTree(len(body.data.vertices))
for i, v in enumerate(body.data.vertices):
    kd.insert(body.matrix_world @ v.co, i)
kd.balance()

mat_espalda = material_logo("LogoFundaserincoEspalda", os.path.join(ASSETS, "logo fundaserinco borde.png"))
mat_bolsillo = material_logo("LogoFundaserincoBolsillo", os.path.join(ASSETS, "logo fundaserinco.png"))

# Logo grande centrado en la espalda amarilla, entre los tirantes reflectivos
crear_decal("LogoEspalda", 0.0, 0.617, 0.108, 0.0627, 36, 20, False, mat_espalda, 0.0018)
# Logo pequeño en el cuerpo del bolsillo cargo del muslo izquierdo
crear_decal("LogoBolsillo", 0.092, 0.368, 0.030, 0.0174, 20, 12, True, mat_bolsillo, 0.0012)

arm.data.pose_position = 'POSE'
if arm.animation_data:
    arm.animation_data.action = bpy.data.actions.get("Idle")
bpy.context.scene.frame_set(0)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("GUARDADO", BLEND)
print("FIN_LOGO")
