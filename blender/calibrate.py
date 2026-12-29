"""Proves that Blender works and sees the same picture as the studio engine. Usage: python calibrate.py OUT_DIR

Draws one still of plain coloured balls (no characters, no story) through the real renderer, then finds each ball
in the picture and compares it with the place the camera maths predicts. Prints one JSON line.
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import render  # noqa: E402

BALLS = [("red", (-0.6, 0.5, 0.0)), ("green", (0.5, 1.4, -0.4)), ("blue", (0.35, 0.35, 0.5))]
SIZE = (540, 960)


def ball(c, r=0.09, n=24, m=16):
    v, f = [], []
    for j in range(m + 1):
        for i in range(n):
            a, b = 2 * math.pi * i / n, math.pi * j / m
            v += [c[0] + r * math.sin(b) * math.cos(a), c[1] + r * math.cos(b), c[2] + r * math.sin(b) * math.sin(a)]
    for j in range(m):
        for i in range(n):
            a, b, k, d = j * n + i, j * n + (i + 1) % n, (j + 1) * n + i, (j + 1) * n + (i + 1) % n
            f += [a, b, d, a, d, k]
    return {"v": v, "f": f, "smooth": True}


def look_at(p, t):
    """Camera quaternion (x, y, z, w) in the engine's Y-up space."""
    from mathutils import Matrix, Vector

    z = (Vector(p) - Vector(t)).normalized()
    x = Vector((0, 1, 0)).cross(z).normalized()
    q = Matrix((x, z.cross(x), z)).transposed().to_quaternion()
    return q, [q.x, q.y, q.z, q.w]


def main() -> int:
    from mathutils import Vector

    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    pos, fov = (0.8, 1.5, 4.2), 32.0
    q, raw = look_at(pos, (0, 0.9, 0))
    colours = {"red": "#ff0000", "green": "#00ff00", "blue": "#0000ff"}
    data = {
        "set": {"mats": {**{k: {"color": c, "emit": 2} for k, c in colours.items()}, "floor": {"color": "#555555", "kind": "concrete"}},
                "parts": [{"mat": k, "mesh": ball(c)} for k, c in BALLS] + [{"mat": "floor", "mesh": {"v": [-9, 0, -9, 9, 0, -9, 9, 0, 9, -9, 0, 9], "f": [0, 2, 1, 0, 3, 2]}}],
                "light": {"horizon": "#777777", "sky": "#777777", "ambient": 0.4, "dir": [2, 5, 3], "lamp": 0, "sun": "#ffffff", "sunPower": 1}, "indoor": False, "lights": []},
        "people": [],
    }
    frame = {"f": 0, "t": 0, "people": [], "camera": {"pos": pos, "quat": raw, "fov": fov, "focus": 4.2, "blur": 0.05}}
    bpy.ops.wm.read_factory_settings(use_empty=True)
    render.setup(SIZE, "high")
    t0 = time.time()
    render.World(data, {}).frame(frame, SIZE)
    file = out / "calibration.png"
    bpy.context.scene.render.filepath = str(file)
    bpy.ops.render.render(write_still=True)
    secs = time.time() - t0
    im = bpy.data.images.load(str(file))
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[::-1]
    worst = 0.0
    for i, (name, c) in enumerate(BALLS):
        others = [k for k in range(3) if k != i]
        y, x = np.nonzero((px[..., i] > 0.35) & (px[..., others].max(axis=2) < px[..., i] * 0.6))
        if not len(x):
            print(json.dumps({"ok": False, "why": f"{name} ball is missing"}))
            return 1
        v = q.inverted() @ (Vector(c) - Vector(pos))
        k = h / 2 / math.tan(math.radians(fov) / 2)
        want = (w / 2 + v.x / -v.z * k, h / 2 - v.y / -v.z * k)
        got = ((x.min() + x.max() + 1) / 2, (y.min() + y.max() + 1) / 2)
        worst = max(worst, math.dist(want, got))
    print(json.dumps({"ok": worst < 3, "blender": bpy.app.version_string, "worstPixelError": round(worst, 2), "size": [w, h], "seconds": round(secs, 1)}))
    return 0 if worst < 3 else 1


if __name__ == "__main__":
    sys.exit(main())
