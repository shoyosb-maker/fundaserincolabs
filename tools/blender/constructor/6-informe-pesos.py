"""Informe de pesos por isla del rig del constructor."""
import bpy, bmesh, os
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_BLEND", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_rig.blend")
bpy.ops.wm.open_mainfile(filepath=BLEND)
body = bpy.data.objects["Constructor"]
me = body.data
inv = {g.index: g.name for g in body.vertex_groups}

bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
seen = set(); islas = []
for v in bm.verts:
    if v.index in seen: continue
    stack=[v]; seen.add(v.index); comp=[]
    while stack:
        cur=stack.pop(); comp.append(cur.index)
        for e in cur.link_edges:
            ov=e.other_vert(cur)
            if ov.index not in seen:
                seen.add(ov.index); stack.append(ov)
    islas.append(comp)
bm.free()
islas.sort(key=len, reverse=True)

print("ISLAS", len(islas))
for n, comp in enumerate(islas[:35]):
    pts=[me.vertices[i].co for i in comp]
    a=Vector((min(p.x for p in pts),min(p.y for p in pts),min(p.z for p in pts)))
    b=Vector((max(p.x for p in pts),max(p.y for p in pts),max(p.z for p in pts)))
    c=sum(pts,Vector())/len(pts)
    tally={}
    for i in comp:
        for g in me.vertices[i].groups:
            if g.weight>0.05:
                nm=inv.get(g.group)
                if nm: tally[nm]=tally.get(nm,0)+g.weight
    top=sorted(tally.items(), key=lambda kv:-kv[1])[:3]
    print("n=%-4d bbox(%.2f,%.2f,%.2f)-(%.2f,%.2f,%.2f) c(%.2f,%.2f,%.2f) %s" % (
        len(comp),a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z,
        ", ".join("%s=%.0f"%(k,v) for k,v in top)))

print("GRUPOS", [(g.name, sum(1 for v in me.vertices if any(x.group==g.index and x.weight>0.1 for x in v.groups))) for g in body.vertex_groups])
print("FIN_INFORME")
