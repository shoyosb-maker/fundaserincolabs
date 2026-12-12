"""Valida las animaciones: deformación, altura de manos/pies y bucle."""
import bpy, math, os
from mathutils import Vector

BLEND = os.environ.get("CONSTRUCTOR_ANIM", r"D:\escritorio\Personal\CRM FUNDASERINCO\.work\constructor_anim.blend")
bpy.ops.wm.open_mainfile(filepath=BLEND)
arm = bpy.data.objects["RigConstructor"]
body = bpy.data.objects["Constructor"]
me = body.data
rest = [v.co.copy() for v in me.vertices]
sc = bpy.context.scene

for act in bpy.data.actions:
    arm.animation_data.action = act
    if hasattr(arm.animation_data, "action_slot") and getattr(act, "slots", None):
        try:
            arm.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    muestras = sorted(set([f0, (f0 + f1) // 4, (f0 + f1) // 2, (3 * (f0 + f1)) // 4, f1]))
    print("\nACCION", act.name, f0, f1)
    for f in muestras:
        sc.frame_set(f)
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        ev = body.evaluated_get(dg)
        m = ev.to_mesh()
        co = [v.co.copy() for v in m.vertices]
        mnz = min(p.z for p in co)
        maxz = max(p.z for p in co)
        peor_abs = 0.0
        for e in me.edges:
            a, b = e.vertices
            l1 = (co[a] - co[b]).length
            l0 = (rest[a] - rest[b]).length
            peor_abs = max(peor_abs, abs(l1 - l0))
        manos = {}
        for n in ("hand.R", "hand.L", "foot.R", "foot.L", "head"):
            pb = arm.pose.bones[n]
            w = arm.matrix_world @ pb.tail
            manos[n] = (round(w.x, 3), round(w.y, 3), round(w.z, 3))
        ev.to_mesh_clear()
        print("  f%-3d minz %.3f maxz %.3f estiramiento_abs %.4f  %s" % (
            f, mnz, maxz, peor_abs, manos))
print("FIN_VALIDAR")
