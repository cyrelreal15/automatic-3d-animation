"""Proves that the Blender features a film studio needs really work here. Prints one JSON line: {name: [ok, detail]}.

Each check builds something small, runs it and measures the result. Nothing is drawn or saved.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import traceback

import bpy

RESULT = {}


def sc():
    return bpy.context.scene


def check(name):
    def run(fn):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        try:
            RESULT[name] = [True, fn()]
        except Exception:
            RESULT[name] = [False, traceback.format_exc().strip().splitlines()[-1][:200]]
        return fn

    return run


@check("inverse kinematics")
def _():
    a = bpy.data.armatures.new("a")
    o = bpy.data.objects.new("a", a)
    sc().collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    b = a.edit_bones.new("up")
    b.head = (0, 0, 2)
    b.tail = (0, -0.05, 1)
    c = a.edit_bones.new("lo")
    c.head = b.tail
    c.tail = (0, 0, 0)
    c.parent = b
    c.use_connect = True
    bpy.ops.object.mode_set(mode="OBJECT")
    e = bpy.data.objects.new("t", None)
    sc().collection.objects.link(e)
    e.location = (0.6, 0.2, 0.9)
    k = o.pose.bones["lo"].constraints.new("IK")
    k.target = e
    k.chain_count = 2
    k.iterations = 200
    bpy.context.view_layer.update()
    err = (o.matrix_world @ o.pose.bones["lo"].tail - e.location).length
    assert err < 0.01, err
    return f"IK misses target by {err * 1000:.2f} mm"


@check("skinning")
def _():
    bpy.ops.mesh.primitive_cylinder_add(depth=2, radius=0.2, vertices=12, location=(0, 0, 1))
    m = bpy.context.object
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.subdivide(number_cuts=6)
    bpy.ops.object.mode_set(mode="OBJECT")
    a = bpy.data.armatures.new("a")
    o = bpy.data.objects.new("a", a)
    sc().collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    b = a.edit_bones.new("A")
    b.head = (0, 0, 0)
    b.tail = (0, 0, 1)
    c = a.edit_bones.new("B")
    c.head = (0, 0, 1)
    c.tail = (0, 0, 2)
    c.parent = b
    bpy.ops.object.mode_set(mode="OBJECT")
    m.select_set(True)
    o.select_set(True)
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    assert all(len(v.groups) for v in m.data.vertices)
    p = o.pose.bones["B"]
    p.rotation_mode = "XYZ"
    p.rotation_euler = (1.2, 0, 0)
    bpy.context.view_layer.update()
    ev = m.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    mv = max((x.co - y.co).length for x, y in zip(ev.vertices, m.data.vertices))
    assert mv > 0.5
    return f"auto weights on {len(m.data.vertices)} points, bend moves {mv:.2f} m"


@check("face shapes")
def _():
    bpy.ops.mesh.primitive_cube_add()
    o = bpy.context.object
    o.shape_key_add(name="Basis")
    k = o.shape_key_add(name="open")
    k.data[0].co.z -= 1
    k.value = 0.5
    bpy.context.view_layer.update()
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    d = abs(ev.vertices[0].co.z - o.data.vertices[0].co.z)
    assert abs(d - 0.5) < 1e-4
    return "face shape blends to 50%"


@check("rigid body physics")
def _():
    bpy.ops.mesh.primitive_plane_add(size=10)
    bpy.ops.rigidbody.object_add(type="PASSIVE")
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 4))
    o = bpy.context.object
    bpy.ops.rigidbody.object_add()
    for i in range(1, 90):
        sc().frame_set(i)
    z = o.matrix_world.translation.z
    assert 0.4 < z < 0.65, z
    return f"box falls 4 m and rests at {z:.2f} m"


@check("cloth physics")
def _():
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5)
    bpy.ops.object.modifier_add(type="COLLISION")
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=20, y_subdivisions=20, size=2, location=(0, 0, 0.8))
    o = bpy.context.object
    bpy.ops.object.modifier_add(type="CLOTH")
    for i in range(1, 45):
        sc().frame_set(i)
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    z = [(o.matrix_world @ v.co).z for v in ev.vertices]
    assert max(z) > 0.4 and min(z) < 0.2, (max(z), min(z))
    return f"cloth drapes from {max(z):.2f} to {min(z):.2f} m"


@check("procedural modelling")
def _():
    g = bpy.data.node_groups.new("g", "GeometryNodeTree")
    g.interface.new_socket("G", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    n = g.nodes
    gr = n.new("GeometryNodeMeshGrid")
    gr.inputs["Vertices X"].default_value = 5
    gr.inputs["Vertices Y"].default_value = 5
    out = n.new("NodeGroupOutput")
    g.links.new(gr.outputs[0], out.inputs[0])
    bpy.ops.mesh.primitive_cube_add()
    o = bpy.context.object
    o.modifiers.new("g", "NODES").node_group = g
    bpy.context.view_layer.update()
    c = len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh().vertices)
    assert c == 25
    return "procedural grid 25 points"


@check("glTF export and import")
def _():
    bpy.ops.mesh.primitive_cube_add()
    p = os.path.join(tempfile.mkdtemp(), "cube.glb")
    bpy.ops.export_scene.gltf(filepath=p)
    n = os.path.getsize(p)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=p)
    assert len(bpy.data.meshes) == 1
    return f"glb round trip {n} bytes"


print(json.dumps(RESULT))
sys.exit(not all(ok for ok, _ in RESULT.values()))
