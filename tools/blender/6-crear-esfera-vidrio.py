"""Crea la esfera de vidrio del riel y la exporta para Three.js."""

import os
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(os.path.abspath(__file__)).parents[2]
MEDIA = ROOT / "server" / "media"
WORK = ROOT / ".work"
GLB_PATH = MEDIA / "rail-glass-orb.glb"
PREVIEW_PATH = WORK / "rail-glass-orb-preview.png"
BLEND_PATH = WORK / "rail-glass-orb.blend"

MEDIA.mkdir(parents=True, exist_ok=True)
WORK.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 24
scene.render.resolution_x = 320
scene.render.resolution_y = 320
scene.render.resolution_percentage = 100
scene.render.film_transparent = True

bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=0.76)
sphere = bpy.context.object
sphere.name = "LuxeGlassOrb"
sphere.data.name = "OrbGlass_Mesh"
for polygon in sphere.data.polygons:
    polygon.use_smooth = True

shell = sphere.modifiers.new("Thin_Glass_Shell", "SOLIDIFY")
shell.thickness = 0.025
shell.offset = -1.0
shell.use_rim = True
bpy.context.view_layer.objects.active = sphere
bpy.ops.object.modifier_apply(modifier=shell.name)

material = bpy.data.materials.new("LuxeGlassOrb_Material")
material.use_nodes = True
material.diffuse_color = (0.62, 0.87, 1.0, 1.0)
principled = material.node_tree.nodes.get("Principled BSDF")


def set_socket(names, value):
    for name in names:
        socket = principled.inputs.get(name)
        if socket:
            socket.default_value = value
            return


set_socket(("Base Color",), (0.62, 0.87, 1.0, 1.0))
set_socket(("Metallic",), 0.0)
set_socket(("Roughness",), 0.035)
set_socket(("IOR",), 1.25)
set_socket(("Transmission Weight", "Transmission"), 1.0)
set_socket(("Coat Weight", "Clearcoat"), 0.35)
set_socket(("Coat Roughness", "Clearcoat Roughness"), 0.035)
sphere.data.materials.append(material)

world = bpy.data.worlds.new("OrbStudio")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.38, 0.49, 0.6, 1.0)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.7
scene.world = world


def area_light(name, location, energy, color, size, shape="DISK", size_y=None):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = energy
    data.color = color
    data.shape = shape
    data.size = size
    if shape == "RECTANGLE":
        data.size_y = size_y or size
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (Vector((0, 0, 0)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj


area_light("Softbox_Left", (-1.6, 1.2, 2.4), 900, (0.82, 0.92, 1.0), 1.05, "RECTANGLE", 1.7)
area_light("Strip_Right", (1.7, 0.15, 1.2), 700, (0.76, 0.88, 1.0), 0.32, "RECTANGLE", 1.5)
area_light("Softbox_Lower", (0.55, -1.6, 1.8), 550, (1.0, 1.0, 1.0), 0.8, "RECTANGLE", 0.28)

camera_data = bpy.data.cameras.new("OrbPreviewCamera")
camera = bpy.data.objects.new("OrbPreviewCamera", camera_data)
scene.collection.objects.link(camera)
camera.location = (0, 0, 3.6)
camera.rotation_euler = (0, 0, 0)
camera_data.type = "ORTHO"
camera_data.ortho_scale = 2.0
scene.camera = camera

bpy.ops.object.select_all(action="DESELECT")
sphere.select_set(True)
bpy.context.view_layer.objects.active = sphere
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
bpy.ops.export_scene.gltf(
    filepath=str(GLB_PATH),
    export_format="GLB",
    use_selection=True,
    export_materials="EXPORT",
    export_apply=True,
)

scene.render.filepath = str(PREVIEW_PATH)
bpy.ops.render.render(write_still=True)
print("GLB:", GLB_PATH)
print("Preview:", PREVIEW_PATH)
