"""Verifica la estructura del GLB final con dedos y logos."""
import json, struct, os, sys

GLB = r"D:\escritorio\Personal\CRM FUNDASERINCO\constructor fundaserinco animado.glb"
with open(GLB, "rb") as f:
    data = f.read()
magic, version, length = struct.unpack_from("<III", data, 0)
print("GLB", magic, version, length, os.path.getsize(GLB))
off = 12
chunks = []
while off < length:
    clen, ctype = struct.unpack_from("<II", data, off)
    off += 8
    chunks.append((ctype, data[off:off + clen]))
    off += clen
js = json.loads(chunks[0][1].decode("utf-8").rstrip("\x00 "))
print("ASSET", js.get("asset"))
print("SCENES", len(js.get("scenes", [])), "NODES", len(js.get("nodes", [])), "MESHES", len(js.get("meshes", [])))
print("SKINS", len(js.get("skins", [])), "ANIMATIONS", len(js.get("animations", [])), "MATERIALS", len(js.get("materials", [])), "IMAGES", len(js.get("images", [])))
print("MESH_NAMES", [m.get("name") for m in js.get("meshes", [])])
print("SKIN_JOINTS", [len(s.get("joints", [])) for s in js.get("skins", [])])
if js.get("skins"):
    nodos = js["nodes"]
    print("JOINTS", [nodos[j].get("name") for j in js["skins"][0]["joints"]])
for m in js.get("meshes", []):
    for i, p in enumerate(m.get("primitives", [])):
        attrs = sorted(p.get("attributes", {}).keys())
        print("PRIM", m.get("name"), i, attrs, "mat", p.get("material"), "indices", p.get("indices"))
for i, mat in enumerate(js.get("materials", [])):
    print("MAT", i, mat.get("name"), "alphaMode", mat.get("alphaMode"), "doubleSided", mat.get("doubleSided"),
          "baseColorTexture", mat.get("pbrMetallicRoughness", {}).get("baseColorTexture"))
for i, img in enumerate(js.get("images", [])):
    bv = js.get("bufferViews", [])[img["bufferView"]] if "bufferView" in img else None
    print("IMG", i, img.get("name"), img.get("mimeType"), img.get("uri"), "bytes", bv.get("byteLength") if bv else None)
for i, anim in enumerate(js.get("animations", [])):
    canales = anim.get("channels", [])
    samplers = anim.get("samplers", [])
    maximos = []
    for s in samplers:
        acc = js["accessors"][s["input"]]
        if "max" in acc:
            maximos.append(acc["max"][0])
    print("ANIM", i, anim.get("name"), "channels", len(canales), "samplers", len(samplers), "duration", max(maximos) if maximos else None)
print("NODE_NAMES", [n.get("name") for n in js.get("nodes", [])][:80])
