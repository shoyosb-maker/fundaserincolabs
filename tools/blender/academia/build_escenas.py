"""
Genera las escenas 3D originales de la Academia Comercial Fundaserinco con Blender 5.3.

Uso:
  blender -b -P tools/blender/academia/build_escenas.py -- [--preview]

Salidas:
  server/media/academia-estudio.glb   Estudio del concurso "¿Quién quiere ser millonario?"
  server/media/academia-sala.glb      Sala de negociación ejecutiva
  .work/academia/*.png                Previsualizaciones (si se pasa --preview)

Todo se construye por código (geometría y materiales propios), sin assets de terceros.
"""

import bpy
import math
import os
import sys
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
MEDIA = os.path.join(ROOT, "server", "media")
PREVIEW_DIR = os.path.join(ROOT, ".work", "academia")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
WANT_PREVIEW = "--preview" in ARGS


# ------------------------------------------------------------------ utilidades

def srgb(hex_color, alpha=1.0):
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    def lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), alpha)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, metallic=0.0, rough=0.5, emit=None, emit_strength=0.0, alpha=1.0):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = srgb(color, alpha)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        bsdf.inputs["Emission Color"].default_value = srgb(emit)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
    return mat


def _finish(obj, mat, smooth=False):
    if mat:
        obj.data.materials.append(mat)
    if smooth and obj.type == "MESH":
        for poly in obj.data.polygons:
            poly.use_smooth = True
    return obj


def box(name, loc, size, mat, rot=(0, 0, 0), bevel=0.0, segments=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    obj.rotation_euler = rot
    if bevel > 0:
        mod = obj.modifiers.new("bisel", "BEVEL")
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = "ANGLE"
    return _finish(obj, mat)


def cyl(name, loc, radius, depth, mat, rot=(0, 0, 0), vertices=48, bevel=0.0, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    if bevel > 0:
        mod = obj.modifiers.new("bisel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    return _finish(obj, mat, smooth)


def sphere(name, loc, radius, mat, scale=(1, 1, 1), segs=24, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    return _finish(obj, mat, True)


def torus(name, loc, major, minor, mat, rot=(0, 0, 0), maj_seg=96, min_seg=12):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=maj_seg, minor_segments=min_seg, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return _finish(obj, mat, True)


def cone(name, loc, radius1, radius2, depth, mat, rot=(0, 0, 0), vertices=32):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius1, radius2=radius2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return _finish(obj, mat, True)


def text_mesh(name, body, loc, size, mat, extrude=0.015, align="CENTER", rot=(math.radians(90), 0, 0), spacing=1.0):
    bpy.ops.object.text_add(location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.body = body
    obj.data.size = size
    obj.data.extrude = extrude
    obj.data.align_x = align
    obj.data.align_y = "CENTER"
    obj.data.space_character = spacing
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    return _finish(obj, mat)


def export_glb(filename):
    path = os.path.join(MEDIA, filename)
    os.makedirs(MEDIA, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        if obj.type in ("MESH", "EMPTY", "CURVE"):
            obj.select_set(True)
    kwargs = dict(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError:
        kwargs.pop("export_apply", None)
        bpy.ops.export_scene.gltf(**kwargs)
    size_kb = os.path.getsize(path) / 1024.0
    print("[academia] exportado %s (%.1f KB)" % (path, size_kb))


def setup_preview_camera(location, look_at, lens=30):
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = lens
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector(location)
    direction = Vector(look_at) - Vector(location)
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam
    return cam


def add_preview_lights(points, energy=900, color=(1, 0.96, 0.9)):
    for i, loc in enumerate(points):
        ld = bpy.data.lights.new("PreviewLight%d" % i, "POINT")
        ld.energy = energy
        ld.color = color
        lo = bpy.data.objects.new("PreviewLight%d" % i, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = Vector(loc)


def render_preview(name, location, look_at, lens=30, lights=None):
    if not WANT_PREVIEW:
        return
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    scene = bpy.context.scene
    setup_preview_camera(location, look_at, lens)
    add_preview_lights(lights or [(0, -4, 4), (4, 2, 4), (-4, 2, 3)])
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except Exception:
        try:
            scene.render.engine = "BLENDER_EEVEE"
        except Exception:
            pass
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    world = bpy.data.worlds.new("PreviewWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.015, 0.02, 0.04, 1)
        bg.inputs[1].default_value = 0.6
    scene.world = world
    scene.render.filepath = os.path.join(PREVIEW_DIR, name)
    try:
        bpy.ops.render.render(write_still=True)
        print("[academia] preview %s" % scene.render.filepath)
    except Exception as exc:
        print("[academia] no se pudo renderizar preview:", exc)


# ------------------------------------------------------------------ escena 1: estudio

def build_studio():
    reset()

    m_floor = material("est_floor", "#0A1022", metallic=0.45, rough=0.28)
    m_stage = material("est_stage", "#111B36", metallic=0.55, rough=0.22)
    m_stage_inner = material("est_stage_inner", "#18264A", metallic=0.4, rough=0.3)
    m_wall = material("est_wall", "#0C1428", metallic=0.1, rough=0.65)
    m_panel = material("est_panel", "#101C3A", metallic=0.35, rough=0.35)
    m_metal = material("est_metal", "#20293E", metallic=0.9, rough=0.3)
    m_cyan = material("est_cyan", "#39D5FF", emit="#39D5FF", emit_strength=2.6, rough=0.4)
    m_blue = material("est_blue", "#2E6BFF", emit="#2E6BFF", emit_strength=2.2, rough=0.4)
    m_amber = material("est_amber", "#FFB648", emit="#FFB648", emit_strength=2.6, rough=0.4)
    m_white = material("est_white", "#EAF6FF", emit="#CFEFFF", emit_strength=2.0, rough=0.4)
    m_dark_glass = material("est_glass", "#050A16", metallic=0.8, rough=0.12)

    # Piso circular grande
    cyl("piso", (0, 0, -0.12), 8.4, 0.24, m_floor, vertices=96)

    # Anillos emisivos del piso
    torus("anillo_cyan", (0, 0, 0.02), 4.35, 0.045, m_cyan)
    torus("anillo_blue", (0, 0, 0.02), 5.55, 0.035, m_blue)
    torus("anillo_amber", (0, 0, 0.02), 6.75, 0.028, m_amber)

    # Tarima central (dos niveles)
    cyl("tarima", (0, 0, 0.12), 2.75, 0.24, m_stage, vertices=96, bevel=0.03)
    cyl("tarima_interior", (0, 0, 0.255), 2.25, 0.03, m_stage_inner, vertices=96)
    torus("tarima_borde", (0, 0, 0.255), 2.76, 0.045, m_cyan, min_seg=10)
    torus("tarima_borde_interior", (0, 0, 0.275), 2.26, 0.02, m_blue, min_seg=8)

    # Muro del fondo con pantalla curva (3 paneles)
    box("muro_fondo", (0, 6.1, 2.4), (16, 0.25, 4.8), m_wall)
    box("panel_centro", (0, 5.55, 2.75), (7.2, 0.12, 3.3), m_dark_glass, bevel=0.08)
    box("panel_izq", (-4.35, 5.06, 2.75), (2.7, 0.12, 3.3), m_dark_glass, rot=(0, 0, math.radians(32)), bevel=0.08)
    box("panel_der", (4.35, 5.06, 2.75), (2.7, 0.12, 3.3), m_dark_glass, rot=(0, 0, math.radians(-32)), bevel=0.08)
    # Marcas emisivas de los paneles
    box("panel_centro_linea_sup", (0, 5.47, 4.42), (7.0, 0.05, 0.05), m_cyan)
    box("panel_centro_linea_inf", (0, 5.47, 1.11), (7.0, 0.05, 0.05), m_blue)
    box("panel_centro_linea_izq", (-3.52, 5.47, 2.75), (0.05, 0.05, 3.25), m_blue)
    box("panel_centro_linea_der", (3.52, 5.47, 2.75), (0.05, 0.05, 3.25), m_blue)

    # Rótulos del estudio
    text_mesh("rotulo_marca", "FUNDASERINCO", (0, 5.44, 3.42), 0.62, m_white, spacing=1.12)
    text_mesh("rotulo_curso", "ACADEMIA COMERCIAL", (0, 5.44, 2.78), 0.34, m_cyan, spacing=1.28)
    text_mesh("rotulo_juego", "EL RETO DEL CONOCIMIENTO", (0, 5.44, 2.32), 0.2, m_amber, spacing=1.22)

    # Arco de 7 pilares de luz (las 7 líneas)
    colores = [m_blue, m_cyan, m_amber, m_cyan, m_amber, m_blue, m_cyan]
    alturas = [2.9, 3.5, 4.0, 4.35, 4.0, 3.5, 2.9]
    for i in range(7):
        ang = math.radians(-54 + i * 18)
        radio = 4.9
        x = math.sin(ang) * radio
        y = 2.2 + math.cos(ang) * radio
        h = alturas[i]
        box("pilar_%d" % i, (x, y, h / 2 + 0.05), (0.34, 0.34, h), m_panel, rot=(0, 0, -ang), bevel=0.05)
        box("pilar_luz_%d" % i, (x - math.sin(ang) * 0.19, y - math.cos(ang) * 0.19, h / 2 + 0.05), (0.07, 0.03, h * 0.82), colores[i], rot=(0, 0, -ang))
        sphere("pilar_remate_%d" % i, (x, y, h + 0.16), 0.12, colores[i], segs=16, rings=8)

    # Torres de sonido laterales
    for lado, x in (("izq", -6.2), ("der", 6.2)):
        box("torre_" + lado, (x, 2.2, 2.3), (0.9, 0.9, 4.6), m_dark_glass, bevel=0.08)
        box("torre_luz_" + lado, (x - (0.47 if x > 0 else -0.47), 2.2, 2.3), (0.04, 0.5, 3.6), m_cyan)
        for k in range(3):
            cyl("torre_parlante_%s_%d" % (lado, k), (x, 1.72, 1.2 + k * 1.05), 0.27, 0.06, m_metal, rot=(math.radians(90), 0, 0), vertices=32)

    # Cercha superior con luminarias
    for y in (-1.9, 2.0):
        box("cercha_%s" % ("front" if y < 0 else "back"), (0, y, 5.35), (11.5, 0.16, 0.16), m_metal, bevel=0.02)
    for i, x in enumerate([-4.6, -3.1, -1.55, 0, 1.55, 3.1, 4.6]):
        box("foco_%d" % i, (x, 0.05, 5.12), (0.36, 0.36, 0.42), m_metal, bevel=0.05)
        cyl("foco_lente_%d" % i, (x, 0.05, 4.88), 0.14, 0.05, m_white if i % 2 == 0 else m_cyan, vertices=24)

    # Aro flotante sobre la tarima
    torus("halo", (0, 0.2, 4.95), 1.15, 0.06, m_blue, rot=(math.radians(90), 0, 0), maj_seg=80, min_seg=10)
    torus("halo_2", (0, 0.2, 4.95), 1.34, 0.028, m_cyan, rot=(math.radians(90), 0, math.radians(18)), maj_seg=80, min_seg=8)
    sphere("nucleo_halo", (0, 0.2, 4.95), 0.22, m_white, segs=32, rings=16)

    # Pantallas laterales inclinadas (paneles de concurso)
    for lado, x, rz in (("izq", -5.1, 38), ("der", 5.1, -38)):
        box("pantalla_" + lado, (x, 0.7, 2.3), (0.14, 1.6, 2.0), m_dark_glass, rot=(0, 0, math.radians(rz)), bevel=0.05)
        for k in range(4):
            box("pantalla_barra_%s_%d" % (lado, k), (x - (0.09 if x > 0 else -0.09), 0.7 + (k - 1.5) * 0.28, 2.3), (0.03, 0.9 - (k % 2) * 0.25, 0.08), m_cyan if k % 2 == 0 else m_blue, rot=(0, 0, math.radians(rz)))

    # Base de presentador (a la derecha de la tarima)
    cyl("podio_base", (2.15, 0.6, 0.32), 0.42, 0.14, m_stage, vertices=40, bevel=0.03)
    cyl("podio_columna", (2.15, 0.6, 0.85), 0.11, 0.9, m_metal, vertices=24)
    box("podio_top", (2.15, 0.6, 1.34), (0.72, 0.5, 0.08), m_dark_glass, rot=(math.radians(-18), 0, math.radians(-18)), bevel=0.03)
    box("podio_luz", (2.15, 0.85, 1.38), (0.6, 0.03, 0.03), m_cyan, rot=(0, 0, math.radians(-18)))

    export_glb("academia-estudio.glb")
    render_preview("estudio.png", (0, -9.6, 3.4), (0, 1.2, 2.2), lens=26, lights=[(0, -4, 4.5), (4.5, 1.5, 4), (-4.5, 1.5, 4), (0, 4, 3)])


# ------------------------------------------------------------------ escena 2: sala de negociación

def build_chair(name, x, y, facing_deg, mat_seat, mat_leg, mat_accent=None):
    """Silla ejecutiva procedural. facing_deg: hacia dónde mira el asiento (0 = -Y hacia cámara)."""
    rz = math.radians(facing_deg)
    box(name + "_base", (x, y, 0.05), (0.52, 0.52, 0.05), mat_leg, rot=(0, 0, rz), bevel=0.02)
    cyl(name + "_columna", (x, y, 0.26), 0.045, 0.42, mat_leg, vertices=20)
    box(name + "_asiento", (x, y, 0.5), (0.52, 0.52, 0.1), mat_seat, rot=(0, 0, rz), bevel=0.05)
    off = Vector((math.sin(rz) * 0.24, math.cos(rz) * 0.24, 0))
    box(name + "_respaldo", (x + off.x, y + off.y, 0.86), (0.52, 0.09, 0.62), mat_seat, rot=(math.radians(-8), 0, rz), bevel=0.05)
    if mat_accent:
        box(name + "_detalle", (x + off.x * 1.1, y + off.y * 1.1, 1.13), (0.5, 0.02, 0.03), mat_accent, rot=(0, 0, rz))
    for s in (-1, 1):
        side = Vector((math.cos(rz) * s, -math.sin(rz) * s, 0))
        box(name + "_apoyo_%d" % s, (x + side.x * 0.31, y + side.y * 0.31, 0.68), (0.06, 0.4, 0.05), mat_seat, rot=(0, 0, rz), bevel=0.02)
        cyl(name + "_apoyo_post_%d" % s, (x + side.x * 0.31, y + side.y * 0.31, 0.57), 0.025, 0.22, mat_leg, vertices=12)


def build_plant(x, y, escala=1.0):
    m_pot = material("sala_pot", "#2B3348", metallic=0.1, rough=0.7)
    m_tierra = material("sala_tierra", "#1A1410", rough=0.9)
    m_tallo = material("sala_tallo", "#2E5B3E", rough=0.8)
    m_hoja_a = material("sala_hoja_a", "#2F7D5B", rough=0.6)
    m_hoja_b = material("sala_hoja_b", "#3FA372", rough=0.55)
    cyl("maceta", (x, y, 0.24 * escala), 0.24 * escala, 0.48 * escala, m_pot, vertices=32, bevel=0.03)
    cyl("tierra", (x, y, 0.47 * escala), 0.2 * escala, 0.03 * escala, m_tierra, vertices=24)
    cyl("tallo", (x, y, 0.95 * escala), 0.03 * escala, 1.0 * escala, m_tallo, vertices=12)
    hojas = [
        (-0.24, 0.0, 1.28, 0.9, 0.5, 0.28, -35), (0.24, 0.05, 1.36, 0.95, 0.5, 0.3, 32),
        (-0.1, 0.12, 1.62, 0.95, 0.5, 0.26, -18), (0.14, -0.05, 1.74, 0.9, 0.45, 0.24, 24),
        (0.0, 0.0, 1.92, 0.85, 0.42, 0.24, 0), (-0.3, 0.14, 1.05, 0.8, 0.42, 0.24, -52),
        (0.3, -0.12, 1.08, 0.8, 0.42, 0.24, 48)
    ]
    for i, (dx, dy, z, sx, sy, sz, ang) in enumerate(hojas):
        obj = sphere("hoja_%d" % i, (x + dx * escala, y + dy * escala, z * escala), 0.32 * escala, m_hoja_a if i % 2 == 0 else m_hoja_b, scale=(sx, sy, sz), segs=20, rings=10)
        obj.rotation_euler = (0.2 * ((-1) ** i), math.radians(ang) * 0.35, math.radians(ang))


def build_sala():
    reset()

    m_piso = material("sala_piso", "#2A2C36", rough=0.42, metallic=0.08)
    m_pared = material("sala_pared", "#101A30", rough=0.75)
    m_pared2 = material("sala_pared2", "#15213C", rough=0.7)
    m_techo = material("sala_techo", "#0A1020", rough=0.85)
    m_madera = material("sala_madera", "#4A3122", rough=0.32, metallic=0.05)
    m_madera_clara = material("sala_madera_clara", "#7A5638", rough=0.45)
    m_metal = material("sala_metal", "#1F283B", metallic=0.85, rough=0.3)
    m_gold = material("sala_gold", "#C9A55A", metallic=0.85, rough=0.28)
    m_silla = material("sala_silla", "#1D2B45", rough=0.5)
    m_silla2 = material("sala_silla2", "#27395C", rough=0.5)
    m_tapete = material("sala_tapete", "#16243F", rough=0.95)
    m_tapete_borde = material("sala_tapete_borde", "#C9A55A", rough=0.7)
    m_cyan = material("sala_cyan", "#39D5FF", emit="#39D5FF", emit_strength=1.7, rough=0.4)
    m_amber = material("sala_amber", "#FFB648", emit="#FFB648", emit_strength=1.6, rough=0.4)
    m_teal = material("sala_teal", "#19C3A5", emit="#19C3A5", emit_strength=1.5, rough=0.4)
    m_blanco_cal = material("sala_luz", "#FFF1DC", emit="#FFE4BC", emit_strength=2.2, rough=0.5)
    m_ventana = material("sala_ventana", "#7CC6FF", emit="#8FD8FF", emit_strength=1.6, rough=0.2)
    m_edificio = material("sala_edificio", "#0B1730", rough=0.8)
    m_sol = material("sala_sol", "#FFC77A", emit="#FFC77A", emit_strength=2.5, rough=0.4)
    m_pantalla = material("sala_pantalla", "#0B1428", metallic=0.3, rough=0.2)
    m_cuadro = material("sala_cuadro", "#16223D", rough=0.5)
    m_cuadro_azul = material("sala_cuadro_azul", "#2E6BFF", rough=0.6)
    m_cove_azul = material("sala_cove_azul", "#2E6BFF", emit="#2E6BFF", emit_strength=1.6, rough=0.4)

    box("piso", (0, -0.6, -0.08), (8.6, 8.2, 0.16), m_piso)
    box("techo", (0, -0.6, 3.28), (8.6, 8.2, 0.12), m_techo)
    box("pared_fondo", (0, 3.2, 1.6), (8.6, 0.18, 3.2), m_pared)
    box("pared_izq", (-4.2, -0.6, 1.6), (0.18, 8.2, 3.2), m_pared2)
    box("pared_der", (4.2, -0.6, 1.6), (0.18, 8.2, 3.2), m_pared2)
    box("zocalo_izq", (-4.1, -0.6, 0.06), (0.03, 8.0, 0.05), m_cyan)
    box("zocalo_der", (4.1, -0.6, 0.06), (0.03, 8.0, 0.05), m_cyan)

    # Ventana panorámica al fondo con silueta urbana
    box("ventana_marco", (0, 3.08, 2.02), (3.7, 0.06, 2.1), m_metal, bevel=0.04)
    box("ventana_pano", (0, 3.04, 2.02), (3.46, 0.03, 1.86), m_ventana)
    sphere("ventana_sol", (0.95, 3.0, 2.38), 0.22, m_sol, scale=(1, 0.12, 1), segs=24, rings=12)
    skyline = [(-1.45, 0.36, 1.14), (-1.08, 0.46, 1.3), (-0.7, 0.32, 1.1), (-0.32, 0.5, 1.42), (0.06, 0.34, 1.12), (0.44, 0.52, 1.3), (0.86, 0.36, 1.12), (1.24, 0.44, 1.38), (1.56, 0.32, 1.1)]
    for i, (sx, w, top) in enumerate(skyline):
        box("edificio_%d" % i, (sx, 3.0, top / 2 + 1.0), (w, 0.04, top - 1.0), m_edificio)
        if i in (1, 3, 6, 7):
            box("edificio_luz_%d" % i, (sx, 2.97, 1.55), (w * 0.55, 0.02, 0.04), m_amber)
    for x in (-1.15, 0, 1.15):
        box("ventana_par_%d" % int(x * 10 + 100), (x, 3.0, 2.02), (0.05, 0.06, 1.86), m_metal)
    box("ventana_alfeizar", (0, 2.98, 0.98), (3.8, 0.2, 0.06), m_madera_clara, bevel=0.02)

    # Pantalla de pared derecha con dashboard HMI (barras)
    box("pantalla_marco", (2.95, 3.09, 2.05), (1.5, 0.06, 0.95), m_metal, bevel=0.04)
    box("pantalla_fondo", (2.95, 3.05, 2.05), (1.36, 0.03, 0.82), m_pantalla)
    alturas_barras = [0.2, 0.36, 0.28, 0.54, 0.42, 0.64, 0.5]
    for i, h in enumerate(alturas_barras):
        box("pantalla_barra_%d" % i, (2.42 + i * 0.16, 3.02, 1.72 + h / 2), (0.1, 0.02, h), m_cyan if i % 3 else m_amber)
    box("pantalla_titulo", (2.95, 3.02, 2.38), (1.05, 0.02, 0.04), m_teal)

    # Credenza bajo la pantalla
    box("credenza", (2.95, 2.88, 0.42), (1.5, 0.5, 0.84), m_madera, bevel=0.04)
    box("credenza_tapa", (2.95, 2.88, 0.86), (1.56, 0.55, 0.04), m_madera_clara, bevel=0.02)
    box("credenza_tirador", (2.95, 2.62, 0.5), (0.02, 0.02, 0.3), m_gold)
    cyl("lampara_base", (2.35, 2.86, 0.92), 0.09, 0.05, m_gold, vertices=24)
    cyl("lampara_pie", (2.35, 2.86, 1.1), 0.02, 0.34, m_gold, vertices=12)
    cyl("lampara_pantalla", (2.35, 2.86, 1.3), 0.16, 0.18, m_blanco_cal, vertices=32)

    # Cuadro abstracto a la izquierda del fondo
    box("cuadro_marco", (-2.95, 3.09, 2.12), (1.3, 0.05, 0.9), m_gold, bevel=0.02)
    box("cuadro_lienzo", (-2.95, 3.06, 2.12), (1.18, 0.03, 0.78), m_cuadro)
    box("cuadro_forma_a", (-3.2, 3.04, 2.14), (0.45, 0.02, 0.32), m_cuadro_azul, rot=(0, 0.4, 0), bevel=0.02)
    sphere("cuadro_forma_b", (-2.72, 3.03, 2.2), 0.16, m_amber, scale=(1, 0.15, 1), segs=24, rings=12)

    # Tapete bajo la mesa
    box("tapete_borde", (0, -0.35, 0.012), (4.5, 3.0, 0.022), m_tapete_borde)
    box("tapete", (0, -0.35, 0.022), (4.36, 2.86, 0.022), m_tapete)

    # Mesa de reuniones
    box("mesa_tapa", (0, -0.1, 0.77), (3.0, 1.3, 0.07), m_madera, bevel=0.045, segments=3)
    box("mesa_falda", (0, -0.1, 0.71), (2.86, 1.16, 0.05), m_metal, bevel=0.02)
    box("mesa_luz", (0, -0.1, 0.685), (2.8, 1.1, 0.015), m_cyan)
    for x in (-1.05, 1.05):
        box("mesa_pata_%d" % int(x * 10 + 100), (x, -0.1, 0.36), (0.14, 0.62, 0.68), m_metal, bevel=0.03)
        box("mesa_pata_base_%d" % int(x * 10 + 100), (x, -0.1, 0.04), (0.42, 0.78, 0.06), m_metal, bevel=0.02)

    # Sillas (dos por lado, mirando a la mesa) y silla de cabecera
    build_chair("silla_izq_frontal", -1.28, -0.62, -90, m_silla, m_metal, m_cyan)
    build_chair("silla_der_frontal", 1.28, -0.62, 90, m_silla, m_metal, m_cyan)
    build_chair("silla_izq_fondo", -1.28, 0.46, -90, m_silla2, m_metal, m_cyan)
    build_chair("silla_der_fondo", 1.28, 0.46, 90, m_silla2, m_metal, m_cyan)
    build_chair("silla_cabecera", 0, 1.32, 180, m_silla2, m_gold, m_amber)

    # Objetos sobre la mesa
    box("laptop_base", (-0.85, -0.05, 0.815), (0.38, 0.27, 0.015), m_metal, bevel=0.01)
    box("laptop_tapa", (-0.85, 0.08, 0.96), (0.38, 0.02, 0.28), m_pantalla, rot=(math.radians(-18), 0, 0), bevel=0.01)
    box("laptop_luz", (-0.85, 0.065, 0.96), (0.32, 0.01, 0.2), material("sala_laptop_luz", "#2B6E9E", emit="#3DA5E0", emit_strength=1.6, rough=0.4), rot=(math.radians(-18), 0, 0))
    cyl("taza", (0.95, -0.15, 0.85), 0.055, 0.09, material("sala_taza", "#EFE7DA", rough=0.35), vertices=32)
    cyl("taza_cafe", (0.95, -0.15, 0.897), 0.045, 0.005, material("sala_cafe", "#3A2114", rough=0.5), vertices=24)
    box("carpeta", (0.62, 0.15, 0.81), (0.36, 0.46, 0.02), m_madera_clara, rot=(0, 0, math.radians(-8)), bevel=0.01)
    box("carpeta_hoja", (0.62, 0.15, 0.822), (0.3, 0.4, 0.006), material("sala_papel", "#EDEFF5", rough=0.8), rot=(0, 0, math.radians(-8)))
    cyl("centro_maceta", (-0.05, -0.05, 0.86), 0.11, 0.14, m_gold, vertices=32, bevel=0.02)
    sphere("centro_verde_a", (-0.08, -0.05, 1.0), 0.12, material("sala_verde_a", "#2F7D5B", rough=0.6), scale=(1.1, 1.0, 0.8), segs=18, rings=10)
    sphere("centro_verde_b", (0.04, -0.03, 1.02), 0.1, material("sala_verde_b", "#3FA372", rough=0.55), scale=(1.0, 1.0, 0.85), segs=18, rings=10)

    # Lámparas colgantes sobre la mesa
    for i, x in enumerate((-1.15, 0, 1.15)):
        cyl("lampara_cable_%d" % i, (x, -0.1, 2.93), 0.008, 0.62, m_metal, vertices=8)
        cone("lampara_pantalla_%d" % i, (x, -0.1, 2.6), 0.26, 0.1, 0.16, m_metal, vertices=40)
        cyl("lampara_luz_%d" % i, (x, -0.1, 2.51), 0.17, 0.02, m_blanco_cal, vertices=32)

    # Planta de esquina
    build_plant(-3.55, 2.55, 1.05)

    # Tira LED superior perimetral
    box("cove_izq", (-4.08, -0.6, 3.14), (0.03, 7.9, 0.04), m_cyan)
    box("cove_der", (4.08, -0.6, 3.14), (0.03, 7.9, 0.04), m_cyan)
    box("cove_fondo", (0, 3.08, 3.14), (8.1, 0.03, 0.04), m_cove_azul)

    export_glb("academia-sala.glb")
    render_preview("sala.png", (0, -4.4, 1.75), (0, 0.6, 1.2), lens=24, lights=[(0, -2, 3.0), (-2.5, 0.5, 2.4), (2.5, 1.5, 2.5), (-3, 2, 2.2)])


if __name__ == "__main__":
    build_studio()
    build_sala()
    print("[academia] escenas listas")
