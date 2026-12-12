"""Incrusta blender/city-towers.glb en CityTowersModel.html como base64.

Uso:
    python tools/embed_city_towers.py
"""

import base64
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GLB = os.path.join(ROOT, "blender", "city-towers.glb")
OUT = os.path.join(ROOT, "CityTowersModel.html")

HEADER = """<script>
/* Cluster de edificios 3D para el modal de ciudad, modelado en Blender 5.3
   (tools/build_city_towers.py). GLB sin Draco. Generado: no editar a mano. */
window.CITY_TOWERS_MODEL = 'data:model/gltf-binary;base64,"""

FOOTER = """';
</script>
"""


def main():
    with open(GLB, "rb") as handle:
        payload = base64.b64encode(handle.read()).decode("ascii")
    with open(OUT, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(HEADER + payload + FOOTER)
    print("[embed_city_towers] %s -> %s (%d KB)" % (GLB, OUT, os.path.getsize(OUT) // 1024))


main()
