"""Draws baked frames with Blender (Cycles, CPU). Usage: python render.py bake.json OUT_DIR [--quality draft|long|standard|high]

The story engine already decided every shape, pose and camera. This file adds materials, light, depth of field
and the final picture. It runs without a screen, so it works on free cloud machines.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector

QUALITY = {
    "draft": {"scale": 1 / 3, "samples": 4, "bounces": 1},
    "long": {"scale": 1 / 2, "samples": 4, "bounces": 1},
    "standard": {"scale": 2 / 3, "samples": 5, "bounces": 2},
    "high": {"scale": 1.0, "samples": 10, "bounces": 2},
    "cinema": {"scale": 1.0, "samples": 32, "bounces": 3},  # single pictures only: far too slow for a film
}
OFFSET = ("brow", "tear")  # these positions are added to the resting place


def rgb(h: str) -> tuple[float, float, float, float]:
    v = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v], 1.0)


def quat(q) -> Quaternion:
    return Quaternion((q[3], q[0], q[1], q[2]))


class Nodes:
    """Short helper for building shader graphs."""

    def __init__(self, tree):
        self.t = tree

    def new(self, kind: str, **values):
        n = self.t.nodes.new(kind)
        for k, v in values.items():
            if k in n.inputs:
                n.inputs[k].default_value = v
            else:
                setattr(n, k, v)
        return n

    def link(self, a, b):
        self.t.links.new(a, b)


def pattern(n: Nodes, kind: str, base, mat: dict):
    """Returns (colour socket, height socket, bump strength) for a procedural surface."""
    pos = n.new("ShaderNodeTexCoord").outputs["Object"]

    def scaled(x, y, z):
        m = n.new("ShaderNodeMapping")
        m.inputs["Scale"].default_value = (x, y, z)
        n.link(pos, m.inputs["Vector"])
        return m.outputs[0]

    def noise(vec, scale, detail=3.0):
        t = n.new("ShaderNodeTexNoise", Scale=scale, Detail=detail)
        n.link(vec, t.inputs["Vector"])
        return t.outputs[0]

    def ramp(fac, dark, light, lo=0.35, hi=0.65):
        r = n.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = lo, hi
        r.color_ramp.elements[0].color = tuple(c * dark for c in base[:3]) + (1,)
        r.color_ramp.elements[1].color = tuple(min(1, c * light) for c in base[:3]) + (1,)
        n.link(fac, r.inputs[0])
        return r.outputs[0]

    if kind == "wood":
        f = noise(scaled(1.2, 9, 9), 3.0, 4)
        return ramp(f, 0.62, 1.18), f, 0.08
    if kind in ("bamboo", "thatch", "corrugated"):
        w = n.new("ShaderNodeTexWave", Scale={"bamboo": 3.6, "thatch": 9.0, "corrugated": 3.2}[kind], Distortion={"bamboo": 0.5, "thatch": 5.0, "corrugated": 0.0}[kind], bands_direction="X")
        w.inputs["Detail"].default_value = 2
        n.link(pos, w.inputs["Vector"])
        return ramp(w.outputs[1], 0.72 if kind != "corrugated" else 0.8, 1.08, 0.05, 0.6), w.outputs[1], 0.35
    if kind in ("tile", "marble"):
        b = n.new("ShaderNodeTexBrick", Scale=1.0)
        b.offset = 0
        for k, v in {"Color1": base, "Color2": tuple(c * 0.93 for c in base[:3]) + (1,), "Mortar": tuple(c * 0.55 for c in base[:3]) + (1,), "Mortar Size": 0.008, "Brick Width": 0.6, "Row Height": 0.6}.items():
            b.inputs[k].default_value = v
        m = n.new("ShaderNodeCombineXYZ")
        s = n.new("ShaderNodeSeparateXYZ")
        n.link(pos, s.inputs[0])
        n.link(s.outputs[0], m.inputs[0])
        n.link(s.outputs[2], m.inputs[1])
        n.link(m.outputs[0], b.inputs["Vector"])
        return b.outputs[0], None, 0
    if kind == "floral":
        v = n.new("ShaderNodeTexVoronoi", Scale=17.0)
        n.link(pos, v.inputs["Vector"])
        r = n.new("ShaderNodeValToRGB")
        r.color_ramp.interpolation = "CONSTANT"
        r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = rgb(mat.get("color2", "#ffffff")), base
        r.color_ramp.elements[1].position = 0.27
        n.link(v.outputs["Distance"], r.inputs[0])
        return r.outputs[0], None, 0
    if kind == "water":
        return None, noise(scaled(1, 1, 2.2), 1.7, 5), 0.35
    cfg = {"plaster": (2.2, 0.9, 1.05, 0.05), "grass": (5.5, 0.6, 1.25, 0.5), "dirt": (4.0, 0.72, 1.15, 0.4), "sand": (9.0, 0.88, 1.06, 0.25), "asphalt": (12.0, 0.8, 1.15, 0.2), "concrete": (5.0, 0.82, 1.1, 0.12), "snow": (3.0, 0.93, 1.03, 0.2), "cloth": (90.0, 0.97, 1.02, 0.05)}
    scale, dark, light, bump = cfg.get(kind, (3.0, 1.0, 1.0, 0.0))
    f = noise(pos, scale, 5)
    return ramp(f, dark, light), f, bump


def material(name: str, m: dict):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:  # new materials already have nodes; the old switch goes away in Blender 6
        mat.use_nodes = True
    n = Nodes(mat.node_tree)
    bsdf = next(x for x in mat.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
    base = rgb(m["color"])
    bsdf.inputs["Base Color"].default_value = base
    bsdf.inputs["Roughness"].default_value = m.get("rough", 0.6)
    bsdf.inputs["Metallic"].default_value = m.get("metal", 0)
    if m.get("sss"):
        bsdf.inputs["Subsurface Weight"].default_value = m["sss"]
        bsdf.inputs["Subsurface Radius"].default_value = (0.09, 0.035, 0.02)
        bsdf.inputs["Subsurface Scale"].default_value = 0.4
    if m.get("emit"):
        bsdf.inputs["Emission Color"].default_value = base
        bsdf.inputs["Emission Strength"].default_value = m["emit"]
    if m.get("alpha"):
        bsdf.inputs["Alpha"].default_value = m["alpha"]
    if m.get("kind"):
        colour, height, strength = pattern(n, m["kind"], base, m)
        if colour:
            n.link(colour, bsdf.inputs["Base Color"])
        if height and strength:
            b = n.new("ShaderNodeBump", Strength=strength, Distance=0.03)
            n.link(height, b.inputs["Height"])
            n.link(b.outputs[0], bsdf.inputs["Normal"])
    return mat


def make_mesh(name: str, m: dict, mat):
    v = m["v"]
    me = bpy.data.meshes.new(name)
    f = m["f"]
    me.from_pydata([v[i : i + 3] for i in range(0, len(v), 3)], [], [f[i : i + 3] for i in range(0, len(f), 3)])
    me.materials.append(mat)
    if m.get("smooth"):
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        if m["smooth"] == "auto":
            me.set_sharp_from_angle(angle=math.radians(38))
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if m.get("morphs"):
        ob.shape_key_add(name="Basis")
        for key, d in m["morphs"].items():
            k = ob.shape_key_add(name=key)
            k.slider_min, k.slider_max = -1, 1
            k.data.foreach_set("co", [a + b for a, b in zip(v, d)])
    return ob


class World:
    """One place with its people. Everything hangs under a turned root, because the engine is Y-up and Blender is Z-up."""

    def __init__(self, data: dict, prop_mats: dict):
        self.wipe()
        sc = bpy.context.scene
        self.root = self.empty("root", None)
        self.root.rotation_euler = (math.pi / 2, 0, 0)
        st = data["set"]
        mats = {k: material("set." + k, m) for k, m in st["mats"].items() if any(p["mat"] == k for p in st["parts"])}
        for i, p in enumerate(st["parts"]):
            make_mesh(f"set{i}", p["mesh"], mats[p["mat"]]).parent = self.root
        self.weather = None
        if data.get("weather"):
            w = data["weather"]
            self.weather = make_mesh("weather", w["mesh"], material("weather", w["mat"]))
            self.weather.parent, self.wx = self.root, w
            self.weather.visible_shadow = False
        pm = {}
        self.people = {}
        for person in data["people"]:
            pid = person["id"]
            own = {k: material(f"{pid}.{k}", m) for k, m in person["mats"].items()}
            nodes = {}
            for nd in person["nodes"]:
                e = self.empty(nd["name"], nodes[nd["parent"].split(".")[1]][0] if nd["parent"] else self.root)
                e.location = nd["pos"]
                s = nd.get("scale", 1)
                e.scale = s if isinstance(s, list) else (s, s, s)
                shapes = [make_mesh(nd["name"], p["mesh"], own[p["mat"]]) for p in nd["parts"]]
                for o in shapes:
                    o.parent = e
                nodes[nd["name"].split(".")[1]] = (e, Vector(nd["pos"]), shapes)
            props = {}
            for name, parts in person["props"].items():
                props[name] = []
                for p in parts:
                    if p["mat"] not in pm:
                        pm[p["mat"]] = material("prop." + p["mat"], prop_mats[p["mat"]])
                    o = make_mesh(f"{pid}.{name}", p["mesh"], pm[p["mat"]])
                    o.parent = nodes["propR"][0]
                    props[name].append(o)
            self.people[pid] = {"nodes": nodes, "props": props}
        self.objects = {}
        for ob in data.get("objects", []):
            e = self.empty("object." + ob["id"], self.root)
            for p in ob["parts"]:
                if p["mat"] not in pm:
                    pm[p["mat"]] = material("prop." + p["mat"], prop_mats[p["mat"]])
                make_mesh("object." + ob["id"], p["mesh"], pm[p["mat"]]).parent = e
            self.objects[ob["id"]] = e
        cam = bpy.data.cameras.new("cam")
        self.cam = bpy.data.objects.new("cam", cam)
        sc.collection.objects.link(self.cam)
        self.cam.parent = self.root
        sc.camera = self.cam
        self.lights(st)

    @staticmethod
    def wipe():
        for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras, bpy.data.worlds):
            for x in list(coll):
                coll.remove(x)

    @staticmethod
    def empty(name, parent):
        e = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(e)
        e.parent = parent
        e.rotation_mode = "QUATERNION" if parent else "XYZ"
        return e

    def lamp(self, kind, pos, target, colour, power, size):
        li = bpy.data.lights.new("light", kind)
        li.color = rgb(colour)[:3]
        li.energy = power
        if kind == "SUN":
            li.angle = size
        elif kind == "AREA":
            li.size = size
        else:
            li.shadow_soft_size = size
        o = bpy.data.objects.new("light", li)
        bpy.context.scene.collection.objects.link(o)
        o.parent = self.root
        o.location = pos
        o.rotation_mode = "QUATERNION"
        o.rotation_quaternion = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y")
        return o

    def lights(self, st):
        T, inside = st["light"], bool(st["indoor"])
        w = bpy.data.worlds.new("world")
        bpy.context.scene.world = w
        if w.node_tree is None:
            w.use_nodes = True
        w.cycles.sampling_method = "NONE"  # the sky is a soft gradient, so aiming light rays at it only costs time
        n = Nodes(w.node_tree)
        bg = next(x for x in w.node_tree.nodes if x.type == "BACKGROUND")
        geo = n.new("ShaderNodeTexCoord")
        sep = n.new("ShaderNodeSeparateXYZ")
        r = n.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = rgb(T["horizon"]), rgb(T["sky"])
        r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = 0.02, 0.38
        n.link(geo.outputs["Generated"], sep.inputs[0])
        n.link(sep.outputs[2], r.inputs[0])
        n.link(r.outputs[0], bg.inputs[0])
        bg.inputs[1].default_value = T["ambient"] * (0.8 if inside else 1.0)
        d = Vector(T["dir"]).normalized() * 12
        night = T["lamp"] > 0.9
        self.lamp("SUN", d, (0, 0.8, 0), T["sun"], T["sunPower"] * (0.5 if inside else 1.0), 0.06 if not inside else 0.25)
        self.key = self.lamp("AREA", (-2.4, 3.0, 4.2), (0, 1.0, 0), T["sun"] if not night else "#ffdcb4", (135 if inside else 95), 2.4)
        self.lamp("AREA", (2.8, 2.6, -1.6), (0, 1.1, 0), "#cfe2ff" if not night else "#8fb4ff", 85 if inside else 60, 1.3)
        for p in st["lights"]:
            self.lamp("POINT", p["pos"], (0, 0, 0), p["color"], p["power"], p["size"])

    def frame(self, fr: dict, size):
        for p in fr["people"]:
            q = self.people[p["id"]]
            nodes = q["nodes"]
            root, _, _ = nodes["root"]
            s = 0.0001 if p["hidden"] else p["size"]
            lift = p["pos"].get("root", [0, 0, 0])[1] * p["size"]
            root.location = (p["x"], lift - (50 if p["hidden"] else 0), p["z"])
            root.scale = (s, s, s)
            root.rotation_quaternion = Quaternion((0, 1, 0), p["yaw"])
            for k, v in p["q"].items():
                nodes[k][0].rotation_quaternion = quat(v)
            for k, v in p["pos"].items():
                if k != "root":
                    e, rest, _ = nodes[k]
                    e.location = rest + Vector(v) if k.startswith(OFFSET) else Vector(v)
            for k, on in p["vis"].items():
                nodes[k][0].scale = (1, 1, 1) if on else (0, 0, 0)
            for k in ("mouth", "skirt"):
                if k in nodes:
                    for o in nodes[k][2]:
                        for b in o.data.shape_keys.key_blocks[1:]:
                            b.value = p["morph"].get(b.name, 0)
            for name, obs in q["props"].items():
                for o in obs:
                    o.hide_render = name != p["prop"]
            nodes["propR"][0].scale = (p.get("propScale", 1),) * 3
        for ob in fr.get("objects", []):
            e = self.objects[ob["id"]]
            e.location = (0, -50, 0) if ob["hidden"] else ob["pos"]
            e.rotation_quaternion = quat(ob["quat"])
            e.scale = (ob["scale"],) * 3
        c = fr["camera"]
        self.cam.rotation_mode = "QUATERNION"
        self.cam.location = c["pos"]
        self.cam.rotation_quaternion = quat(c["quat"])
        cam = self.cam.data
        cam.sensor_fit = "VERTICAL"
        cam.angle = math.radians(c["fov"])
        cam.clip_start, cam.clip_end = 0.05, 200
        cam.dof.use_dof = True
        cam.dof.focus_distance = c["focus"]
        cam.dof.aperture_fstop = 1.1 / max(0.05, c["blur"])
        if self.weather:
            y = -((fr["t"] * self.wx["speed"]) % self.wx["height"])
            self.weather.location = (0, y, 0)


def setup(size, quality):
    q, sc = QUALITY[quality], bpy.context.scene
    r = sc.render
    r.engine = "CYCLES"
    r.resolution_x, r.resolution_y = (int(round(v * q["scale"] / 2)) * 2 for v in size)
    r.resolution_percentage = 100
    r.image_settings.file_format = "PNG"
    r.image_settings.compression = 10
    r.use_persistent_data = True
    c = sc.cycles
    c.device = "CPU"
    c.samples = q["samples"]
    c.use_adaptive_sampling = False
    c.use_light_tree = False  # faster for these few lamps
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_quality = "HIGH" if quality not in ("draft", "long") else "FAST"
    # Cleaning the helper pictures first took a third of each frame and was not visible at these sizes (40.8 dB against 41.8 dB).
    c.denoising_prefilter = "ACCURATE" if quality in ("high", "cinema") else "FAST"
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces = q["bounces"] + 1, q["bounces"], 1
    c.transparent_max_bounces = 6
    c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 3
    c.sample_clamp_direct = 12
    for look in ("Khronos PBR Neutral", "Standard"):
        try:
            sc.view_settings.view_transform = look
            break
        except TypeError:
            continue
    sc.view_settings.exposure = 0.0


def finish_look(sc, strength: float = 1.0):
    """Compositing: light spills softly from bright things, and the corners fall away so the eye stays on the faces."""
    g = bpy.data.node_groups.new("finish", "CompositorNodeTree")
    g.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    n = Nodes(g)
    src = n.new("CompositorNodeRLayers")
    glow = n.new("CompositorNodeGlare", Threshold=1.0, Smoothness=0.4, Strength=0.1 * strength, Size=0.55)
    glow.inputs["Type"].default_value, glow.inputs["Quality"].default_value = "Bloom", "Medium"
    n.link(src.outputs["Image"], glow.inputs["Image"])
    # Vignette from picture coordinates, so it is the same at every size and shape.
    pos = n.new("CompositorNodeImageCoordinates")
    n.link(src.outputs["Image"], pos.inputs["Image"])
    away = n.new("ShaderNodeVectorMath", operation="DISTANCE")
    away.inputs[1].default_value = (0.5, 0.54, 0)
    n.link(pos.outputs["Normalized"], away.inputs[0])
    fall = n.new("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
    for k, v in {"From Min": 0.38, "From Max": 0.85, "To Min": 1.0, "To Max": 1.0 - 0.34 * strength}.items():
        fall.inputs[k].default_value = v
    n.link(away.outputs["Value"], fall.inputs["Value"])
    mul = n.new("ShaderNodeVectorMath", operation="SCALE")
    n.link(glow.outputs["Image"], mul.inputs[0])
    n.link(fall.outputs[0], mul.inputs["Scale"])
    out = n.new("NodeGroupOutput")
    n.link(mul.outputs[0], out.inputs[0])
    sc.compositing_node_group = g
    sc.render.use_compositing = True
    sc.render.compositor_device = "CPU"  # cloud machines have no graphics card


def main(argv=None) -> int:
    a = argparse.ArgumentParser()
    a.add_argument("bake", type=Path)
    a.add_argument("out", type=Path)
    a.add_argument("--quality", choices=QUALITY, default="standard")
    a.add_argument("--plain", action="store_true", help="leave out the glow and the darker corners")
    a.add_argument("--blend", type=Path, help="also save the first frame as a .blend file")
    o = a.parse_args(argv)
    data = json.loads(o.bake.read_text())
    o.out.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup(data["size"], o.quality)
    if not o.plain:
        finish_look(bpy.context.scene)
    scene, world, start, done = None, None, time.time(), 0
    for fr in data["frames"]:
        target = o.out / f"{fr['f']:06d}.png"
        if target.exists() and target.stat().st_size and not o.blend:
            continue  # a stopped render carries on where it was
        if fr["scene"] != scene:
            scene = fr["scene"]
            world = World(data["scenes"][str(scene)], data["propMats"])
        world.frame(fr, data["size"])
        if o.blend:
            bpy.ops.wm.save_as_mainfile(filepath=str(o.blend.resolve()))
            print(f"saved {o.blend}")
            return 0
        tmp = target.with_suffix(".part.png")
        bpy.context.scene.render.filepath = str(tmp)
        bpy.ops.render.render(write_still=True)
        tmp.replace(target)
        done += 1
        print(f"FRAME {fr['f']} {(time.time() - start) / done:.2f}s average", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
