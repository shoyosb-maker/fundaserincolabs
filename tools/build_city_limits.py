"""Genera UsCityLimits.html con los limites oficiales de las ciudades de EE.UU.

Fuente: U.S. Census Bureau, TIGER/Line 2023 "Places" en su version cartografica
1:500.000 (cb_2023_us_place_500k). Es informacion de dominio publico.

Uso (una sola vez, o cuando se quiera actualizar el dataset):

    pip install pyshp
    python tools/build_city_limits.py

El script descarga el shapefile si no existe, toma las 16 ciudades mas pobladas
de cada estado (las mismas que dibuja el visor 3D) y escribe un HTML con
`window.CITY_LIMITS = { ESTADO: { ciudad: [ anillo, ... ] } }`, donde cada
anillo es una lista de [lon, lat] ya simplificada.

Ajustes utiles:
  TOP_PER_STATE  cuantas ciudades por estado (16 = las que etiqueta el visor)
  TOLERANCE      simplificacion Douglas-Peucker en grados (0.006 ~ 660 m)
  MIN_AREA       descarta anillos insignificantes (islas, restos)
"""

import json
import math
import os
import re
import urllib.request
import zipfile

import shapefile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", ".cache")
URL = "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_place_500k.zip"
OUT = os.path.join(ROOT, "UsCityLimits.html")

TOP_PER_STATE = 16
TOLERANCE = 0.006
DECIMALS = 3
MIN_POINTS = 5
MIN_AREA = 3e-5


def normalize(name):
    text = str(name).lower().replace("st.", "saint ").replace("ft.", "fort ")
    text = re.sub(r"[^a-z0-9 ]", " ", text)
    text = re.sub(
        r"\b(city|town|village|cdp|urban|county|davidson|jefferson|bibb)\b", " ", text
    )
    return re.sub(r"\s+", " ", text).strip()


def ensure_shapefile():
    os.makedirs(CACHE, exist_ok=True)
    shp = os.path.join(CACHE, "cb_2023_us_place_500k.shp")
    if os.path.exists(shp):
        return shp
    archive = os.path.join(CACHE, "cb_2023_us_place_500k.zip")
    if not os.path.exists(archive):
        print("descargando", URL)
        urllib.request.urlretrieve(URL, archive)
    with zipfile.ZipFile(archive) as zf:
        zf.extractall(CACHE)
    return shp


def load_cities():
    path = os.path.join(ROOT, "UsCitiesData.html")
    src = open(path, encoding="utf-8").read()
    start = src.index("window.US_CITIES = ") + len("window.US_CITIES = ")
    end = src.index(";\n</script>")
    return json.loads(src[start:end])


def perpendicular(point, a, b):
    if a == b:
        return math.hypot(point[0] - a[0], point[1] - a[1])
    x, y = point
    x1, y1 = a
    x2, y2 = b
    dx, dy = x2 - x1, y2 - y1
    t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))


def simplify(points, epsilon):
    """Douglas-Peucker iterativo (evita recursion profunda en costas)."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        best, index = 0.0, -1
        for k in range(i + 1, j):
            d = perpendicular(points[k], points[i], points[j])
            if d > best:
                best, index = d, k
        if best > epsilon and index > 0:
            keep[index] = True
            stack.append((i, index))
            stack.append((index, j))
    return [p for p, k in zip(points, keep) if k]


def ring_area(ring):
    total = 0.0
    for i in range(len(ring) - 1):
        total += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
    return abs(total) / 2


def build(shapefile_path):
    by_state = {}
    for name, code, _lat, _lon, pop in load_cities():
        by_state.setdefault(code, []).append((pop, name))

    targets = {}
    for code, items in by_state.items():
        items.sort(reverse=True)
        targets[code] = {normalize(name) for _pop, name in items[:TOP_PER_STATE]}

    reader = shapefile.Reader(shapefile_path)
    fields = [f[0] for f in reader.fields[1:]]
    i_state = fields.index("STUSPS")
    i_name = fields.index("NAME")

    limits = {}
    for record in reader.iterShapeRecords():
        code = record.record[i_state]
        if code not in targets:
            continue
        key = normalize(record.record[i_name])
        if key not in targets[code]:
            continue
        shape = record.shape
        if not shape.points:
            continue
        bounds = list(shape.parts) + [len(shape.points)]
        rings = []
        for i in range(len(bounds) - 1):
            ring = shape.points[bounds[i]:bounds[i + 1]]
            if len(ring) < MIN_POINTS:
                continue
            if ring[0] != ring[-1]:
                ring = ring + [ring[0]]
            simple = simplify(
                [(round(x, DECIMALS), round(y, DECIMALS)) for x, y in ring], TOLERANCE
            )
            if len(simple) < MIN_POINTS or ring_area(simple) < MIN_AREA:
                continue
            rings.append([[p[0], p[1]] for p in simple])
        if rings:
            limits.setdefault(code, {})[key] = rings
    return limits


def main():
    limits = build(ensure_shapefile())
    payload = json.dumps(limits, separators=(",", ":"))
    total_cities = sum(len(state) for state in limits.values())
    total_rings = sum(len(rings) for state in limits.values() for rings in state.values())
    html = (
        "<script>\n"
        "/* Limites oficiales de ciudades - U.S. Census Bureau, TIGER/Line 2023\n"
        "   (cartographic boundary 1:500k, dominio publico). Simplificado a\n"
        "   ~0.006 grados; suficiente para el zoom del visor.\n"
        "   Formato: { ESTADO: { ciudad_normalizada: [ anillo, ... ] } }\n"
        "   Generado con tools/build_city_limits.py; no editar a mano. */\n"
        "window.CITY_LIMITS = " + payload + ";\n</script>\n"
    )
    with open(OUT, "wb") as fh:
        fh.write(html.encode("utf-8"))
    print("estados:", len(limits), "| ciudades:", total_cities, "| anillos:", total_rings)
    print("archivo:", OUT, round(len(html.encode("utf-8")) / 1024), "KB")


if __name__ == "__main__":
    main()
