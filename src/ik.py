import bpy
from mathutils import Matrix, Vector

LIMBS = [
    ("IK left arm", "hand.L", "elbow.L", ["Bip01_L_UpperArm", "Bip01_L_Forearm", "Bip01_L_Hand"], "Bip01_Prop2", 1),
    ("IK right arm", "hand.R", "elbow.R", ["Bip01_R_UpperArm", "Bip01_R_Forearm", "Bip01_R_Hand"], "Bip01_Prop1", 1),
    ("IK left leg", "foot.L", "knee.L", ["Bip01_L_Thigh", "Bip01_L_Calf", "Bip01_L_Foot"], "", -1),
    ("IK right leg", "foot.R", "knee.R", ["Bip01_R_Thigh", "Bip01_R_Calf", "Bip01_R_Foot"], "", -1),
]
REACH = 0.3


def fits(o):
    return o and o.type == "ARMATURE" and all(n in o.data.bones for l in LIMBS for n in l[3])


def ready(o):
    return fits(o) and "IK hand.L" in o.data.bones


def rig_of(context):
    o = context.object
    while o and not fits(o):
        o = o.parent
    if o:
        return o
    return next((x for x in context.scene.objects if fits(x)), None)


def bend(a, b, c, spare):
    line = (c - a).normalized()
    out = (b - a) - line * (b - a).dot(line)
    if out.length < 0.004:
        out = spare - line * spare.dot(line)
    return out.normalized()


def shape(name, points, edges):
    m = bpy.data.meshes.new(name)
    m.from_pydata(points, edges, [])
    return bpy.data.objects.new(name, m)


def add_bones(o):
    edit = o.data.edit_bones
    root = edit.get("Dummy01")

    def new(name, parent, head, tail):
        b = edit.new(name)
        b.head, b.tail, b.parent = head, tail, parent
        b.use_deform = False
        return b

    def copy(name, parent, old):
        b = new(name, parent, old.head, old.tail)
        b.matrix = old.matrix
        return b

    for label, end, joint, names, prop, way in LIMBS:
        up, low, tip = [edit[n] for n in names]
        out = bend(up.head, low.head, tip.head, Vector((0, way, 0)))
        a = new(f"ik {end} 1", up.parent, up.head, low.head)
        b = new(f"ik {end} 2", a, low.head, tip.head)
        for x in (a, b):
            x.align_roll(out.cross(x.tail - x.head))
        copy(f"ik {end} 3", a, up)
        copy(f"ik {end} 4", b, low)
        copy("IK " + end, root, tip)
        at = low.head + out * REACH
        new("IK " + joint, root, at, at + Vector((0, 0, 0.05)))
        if prop in edit:
            copy(f"ik {end} 5", tip, edit[prop])


def add_controls(o):
    r = range(8)
    box = shape(
        "IK box",
        [(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)],
        [(a, b) for a in r for b in r if a < b and bin(a ^ b).count("1") == 1],
    )
    star = shape("IK star", [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)], [
        (a, b) for a in range(6) for b in range(6) if a < b and a // 2 != b // 2
    ])
    for label, end, joint, names, prop, way in LIMBS:
        o[label] = 1.0
        o.id_properties_ui(label).update(min=0.0, max=1.0, soft_min=0.0, soft_max=1.0)
        k = o.pose.bones[f"ik {end} 2"].constraints.new("IK")
        k.target = k.pole_target = o
        k.subtarget, k.pole_subtarget = "IK " + end, "IK " + joint
        k.chain_count = 2
        jobs = [
            (names[0], "COPY_TRANSFORMS", f"ik {end} 3"),
            (names[1], "COPY_TRANSFORMS", f"ik {end} 4"),
            (names[2], "COPY_ROTATION", "IK " + end),
        ]
        if prop in o.pose.bones:
            jobs.append((prop, "COPY_TRANSFORMS", f"ik {end} 5"))
        for bone, kind, goal in jobs:
            c = o.pose.bones[bone].constraints.new(kind)
            c.name = "IK"
            c.target, c.subtarget = o, goal
            d = c.driver_add("influence").driver
            d.type = "AVERAGE"
            v = d.variables.new()
            v.targets[0].id = o
            v.targets[0].data_path = f'["{label}"]'
        for n in range(1, 6):
            p = o.pose.bones.get(f"ik {end} {n}")
            if p:
                (p if hasattr(p, "hide") else p.bone).hide = True
        for name, s, size in (("IK " + end, box, 0.045), ("IK " + joint, star, 0.02)):
            p = o.pose.bones[name]
            p.custom_shape = s
            p.use_custom_shape_bone_size = False
            p.custom_shape_scale_xyz = (size, size, size)
            p.color.palette = "THEME01" if end.endswith("L") else "THEME04"
            p.lock_scale = (True, True, True)
            if s == star:
                p.lock_rotation = (True, True, True)
    o.show_in_front = True


def put(p, goal):
    q = p.parent
    base = q.matrix @ q.bone.matrix_local.inverted() @ p.bone.matrix_local if q else p.bone.matrix_local
    p.matrix_basis = base.inverted() @ goal


def match(context, o):
    bones = o.pose.bones
    was = {l[0]: o[l[0]] for l in LIMBS}

    def switch(values):
        for k in values:
            o[k] = values[k]
        o.update_tag()
        context.view_layer.update()

    switch(dict.fromkeys(was, 0.0))
    now = {p.name: p.matrix.copy() for p in bones}
    for label, end, joint, names, prop, way in LIMBS:
        a, b, c = [now[n].translation for n in names]
        turn = now[names[0]].to_3x3() @ bones[names[0]].bone.matrix_local.to_3x3().inverted()
        out = bend(a, b, c, turn @ Vector((0, way, 0)))
        put(bones["IK " + end], now[names[2]])
        put(bones["IK " + joint], Matrix.Translation(b + out * REACH) @ bones["IK " + joint].bone.matrix_local.to_3x3().to_4x4())
    context.view_layer.update()
    for label, end, joint, names, prop, way in LIMBS:
        put(bones[f"ik {end} 3"], now[names[0]])
        put(bones[f"ik {end} 4"], now[names[1]])
        if prop in bones:
            put(bones[f"ik {end} 5"], now[prop])
    switch(was)


def build(context, o):
    if context.object and context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for x in context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    add_bones(o)
    bpy.ops.object.mode_set(mode="POSE")
    add_controls(o)
    match(context, o)


class ZOMBOID_OT_match_ik(bpy.types.Operator):
    bl_idname = "zomboid.match_ik"
    bl_label = "Match handles to pose"
    bl_description = "Put the IK handles where the current pose or animation frame has the hands and feet"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        match(context, rig_of(context))
        return {"FINISHED"}


class ZOMBOID_PT_ik(bpy.types.Panel):
    bl_label = "Zomboid IK"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Zomboid"

    @classmethod
    def poll(cls, context):
        return ready(rig_of(context))

    def draw(self, context):
        o = rig_of(context)
        for l in LIMBS:
            self.layout.prop(o, f'["{l[0]}"]', text=l[0][3:].capitalize(), slider=True)
        self.layout.operator("zomboid.match_ik")
        self.layout.label(text="1 follows the handles")
        self.layout.label(text="0 plays the animation")


for c in (ZOMBOID_OT_match_ik, ZOMBOID_PT_ik):
    old = getattr(bpy.types, c.__name__, None)
    if old:
        bpy.utils.unregister_class(old)
    bpy.utils.register_class(c)

found = [o for o in bpy.context.scene.objects if fits(o)]
if not found:
    raise Exception("Import the character first, then run this again.")
for o in found:
    if not ready(o):
        build(bpy.context, o)
