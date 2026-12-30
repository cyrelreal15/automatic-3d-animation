"""Blender side: turns world data, character specs and performances into a scene and renders it.

Uses Blender as a Python module (pip install bpy), so no screen and no Blender app are needed."""
import math
import random
import bpy
import numpy as np
from mathutils import Matrix
from . import props as PR
from .acting import VISEMES
from .skeleton import (V, BONES, SIDES, SIGN, dims, solve, rest_pose, bone_matrices, body, rot, unit, smooth, limb_frame, FINGER_X)

UP = V(0, 0, 1)


# ------------------------------------------------------------------ materials
def lin(h, a=1.):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in v], a)


def shade(h, k):
    v = [min(255, max(0, round(int(h[i:i + 2], 16) * k))) for i in (1, 3, 5)]
    return '#%02x%02x%02x' % tuple(v)


SKIN_DEPTH = False                                                          # soft light inside skin; costs time, so high quality only


def material(name, col, rough=.6, metal=0., ex=None, flat=False, haze=None, rest=False):
    """One physically based material, with optional pattern, bump, glow, glass and distance haze."""
    ex = ex or {}
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    N, L = nt.nodes, nt.links
    b = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
    I = b.inputs
    I['Base Color'].default_value, I['Roughness'].default_value, I['Metallic'].default_value = lin(col), rough, metal
    m.diffuse_color, m.roughness, m.metallic = lin(col), rough, metal
    if ex.get('glass') and not flat:
        I['Transmission Weight'].default_value = ex['glass']
        I['IOR'].default_value = 1.33
    if ex.get('emit'):
        I['Emission Color'].default_value, I['Emission Strength'].default_value = lin(col), ex['emit']
    if ex.get('sheen'):
        I['Sheen Weight'].default_value = ex['sheen']
    if ex.get('sub') and SKIN_DEPTH and not flat:
        I['Subsurface Weight'].default_value = ex['sub']
        I['Subsurface Radius'].default_value = (.02, .008, .004)
    t = ex.get('tex')
    if flat:
        return m
    if t or ex.get('bump'):
        if rest:
            co = N.new('ShaderNodeAttribute')
            co.attribute_name = 'rest'
            vec = co.outputs['Vector']
        else:
            vec = N.new('ShaderNodeTexCoord').outputs['Object']
        mp = N.new('ShaderNodeMapping')
        L.new(vec, mp.inputs[0])
        sc, fac, colour = ex.get('scale', 1.), None, None
        if t in ('noise', 'wood', None):
            n = N.new('ShaderNodeTexNoise')
            n.inputs['Scale'].default_value, n.inputs['Detail'].default_value = sc * (1.5 if t == 'wood' else 1), 5
            if t == 'wood':
                mp.inputs['Scale'].default_value = (1, 1, 9)
            fac = n.outputs[0]
            L.new(mp.outputs[0], n.inputs['Vector'])
            r = N.new('ShaderNodeValToRGB')
            r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = .36, .64
            L.new(fac, r.inputs[0])
            fac = r.outputs[0]
        elif t in ('checker', 'stripes', 'checks', 'dots'):
            if t == 'checker':
                n = N.new('ShaderNodeTexChecker')
                n.inputs['Scale'].default_value = sc
                L.new(mp.outputs[0], n.inputs['Vector'])
                fac = n.outputs['Fac']
            elif t == 'dots':
                n = N.new('ShaderNodeTexVoronoi')
                n.inputs['Scale'].default_value, n.inputs['Randomness'].default_value = 16, 0
                L.new(mp.outputs[0], n.inputs['Vector'])
                q = N.new('ShaderNodeMath')
                q.operation, q.inputs[1].default_value = 'LESS_THAN', .3
                L.new(n.outputs['Distance'], q.inputs[0])
                fac = q.outputs[0]
            else:
                s = N.new('ShaderNodeSeparateXYZ')
                L.new(mp.outputs[0], s.inputs[0])
                fs = []
                for ax in (('Z',) if t == 'stripes' else ('Z', 'X')):
                    a, f, g = (N.new('ShaderNodeMath') for _ in range(3))
                    a.operation, a.inputs[1].default_value = 'MULTIPLY', 12
                    f.operation = 'FRACT'
                    g.operation, g.inputs[1].default_value = 'GREATER_THAN', .62
                    L.new(s.outputs[ax], a.inputs[0])
                    L.new(a.outputs[0], f.inputs[0])
                    L.new(f.outputs[0], g.inputs[0])
                    fs.append(g.outputs[0])
                fac = fs[0]
                if len(fs) > 1:
                    q = N.new('ShaderNodeMath')
                    q.operation = 'ADD'
                    L.new(fs[0], q.inputs[0])
                    L.new(fs[1], q.inputs[1])
                    h = N.new('ShaderNodeMath')
                    h.operation, h.inputs[1].default_value = 'MULTIPLY', .5
                    L.new(q.outputs[0], h.inputs[0])
                    fac = h.outputs[0]
        elif t in ('brick', 'plank', 'tile'):
            n = N.new('ShaderNodeTexBrick')
            n.inputs['Scale'].default_value = {'brick': 4., 'plank': 1., 'tile': sc}[t]
            n.inputs['Mortar Size'].default_value = {'brick': .02, 'plank': .003, 'tile': .008}[t]
            n.inputs['Brick Width'].default_value = {'brick': .9, 'plank': 1.6, 'tile': 1.}[t]
            n.inputs['Row Height'].default_value = {'brick': .32, 'plank': .14, 'tile': 1.}[t]
            n.offset = 0 if t == 'tile' else .5
            c1, c2 = lin(col), lin(shade(col, .84))
            n.inputs['Color1'].default_value, n.inputs['Color2'].default_value = c1, c2 if t != 'tile' else c1
            n.inputs['Mortar'].default_value = lin(ex['col2']) if t != 'plank' else lin(shade(col, .4))
            if t == 'brick':
                mp.inputs['Rotation'].default_value = (math.pi / 2, 0, 0)
            L.new(mp.outputs[0], n.inputs['Vector'])
            colour, fac = n.outputs['Color'], n.outputs['Fac']
        if t and colour is None:
            x = N.new('ShaderNodeMix')
            x.data_type = 'RGBA'
            L.new(fac, x.inputs[0])
            x.inputs[6].default_value, x.inputs[7].default_value = lin(col), lin(ex.get('col2', col))
            colour = x.outputs[2]
        if colour is not None:
            L.new(colour, I['Base Color'])
        if ex.get('bump'):
            bp = N.new('ShaderNodeBump')
            bp.inputs['Strength'].default_value, bp.inputs['Distance'].default_value = ex['bump'], .04 if sc < 20 else .004
            L.new(fac, bp.inputs['Height'])
            L.new(bp.outputs[0], I['Normal'])
    if haze:
        c, k, start = haze
        cd, a, e, p, x, em = N.new('ShaderNodeCameraData'), N.new('ShaderNodeMath'), N.new('ShaderNodeMath'), N.new('ShaderNodeMath'), N.new('ShaderNodeMixShader'), N.new('ShaderNodeEmission')
        a.operation, a.inputs[1].default_value = 'SUBTRACT', start
        a.use_clamp = False
        mx = N.new('ShaderNodeMath')
        mx.operation, mx.inputs[1].default_value = 'MAXIMUM', 0
        e.operation, e.inputs[1].default_value = 'MULTIPLY', -k
        p.operation = 'EXPONENT'
        em.inputs[0].default_value, em.inputs[1].default_value = lin(c[0]), c[1]
        L.new(cd.outputs['View Distance'], a.inputs[0])
        L.new(a.outputs[0], mx.inputs[0])
        L.new(mx.outputs[0], e.inputs[0])
        L.new(e.outputs[0], p.inputs[0])
        L.new(p.outputs[0], x.inputs[0])
        L.new(em.outputs[0], x.inputs[1])
        L.new(b.outputs[0], x.inputs[2])
        L.new(x.outputs[0], out.inputs[0])
    return m


# ------------------------------------------------------------------ shapes as numbers
def box_mesh(c, s, rz=0., bev=.01):
    h = V(*s) / 2
    b = min(bev, h.min() * .45)
    R = rot(UP, rz)
    if b < 1e-5:
        v = np.array([(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float) * h
        f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        return v @ R.T + V(*c), f
    v, ix = [], {}
    for x in (-1, 1):
        for y in (-1, 1):
            for z in (-1, 1):
                for a in range(3):
                    p = V(x, y, z) * (h - b)
                    p[a] += (x, y, z)[a] * b
                    ix[x, y, z, a] = len(v)
                    v.append(p)
    f = []
    q = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    for a in range(3):
        u, w = (a + 1) % 3, (a + 2) % 3
        for s_ in (-1, 1):
            k = []
            for i, j in q:
                t = [0, 0, 0]
                t[a], t[u], t[w] = s_, i, j
                k.append(ix[(*t, a)])
            f.append(tuple(k if s_ > 0 else k[::-1]))
        for i in (-1, 1):
            for j in (-1, 1):
                t = [0, 0, 0]
                t[u], t[w] = i, j
                t0, t1 = list(t), list(t)
                t0[a], t1[a] = -1, 1
                e = (ix[(*t0, u)], ix[(*t1, u)], ix[(*t1, w)], ix[(*t0, w)])
                f.append(e if i * j > 0 else e[::-1])
    for x in (-1, 1):
        for y in (-1, 1):
            for z in (-1, 1):
                t = tuple(ix[x, y, z, a] for a in range(3))
                f.append(t if x * y * z > 0 else t[::-1])
    return np.array(v) @ R.T + V(*c), f


def rings_mesh(R, caps=(True, True)):
    """Skin a list of closed rings."""
    n, k = len(R), len(R[0])
    v = np.concatenate(R)
    f = [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(n - 1) for j in range(k)]
    if caps[0]:
        f.append(tuple(range(k))[::-1])
    if caps[1]:
        f.append(tuple((n - 1) * k + j for j in range(k)))
    return v, f


def tube(P, r, seg=14, ref=None, flat=1., power=2.):
    """A tube along points; radius may change, and may be a pair for an oval section."""
    P = [V(*p) for p in P]
    out = []
    ref = V(*(ref if ref is not None else (0, 0, 1)))
    a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    ca, sa = np.cos(a), np.sin(a)
    e = 2 / power
    ca, sa = np.sign(ca) * abs(ca) ** e, np.sign(sa) * abs(sa) ** e
    for i, p in enumerate(P):
        d = unit(P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)])
        x = np.cross(d, ref)
        x = unit(x) if np.linalg.norm(x) > 1e-4 else unit(np.cross(d, V(1, .1, 0)))
        y = np.cross(x, d)
        q = r[i] if isinstance(r, list) else r
        rx, ry = q if hasattr(q, '__len__') else (q, q * flat)
        out.append(p + np.outer(ca * rx, x) + np.outer(sa * ry, y))
    return out


def sphere(c, r, s=(1, 1, 1), seg=20, rings=12, rough=0., seed=0):
    v, f = [], []
    for i in range(rings + 1):
        t = math.pi * i / rings
        for j in range(seg):
            a = 2 * math.pi * j / seg
            v.append((math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t)))
    v = np.array(v)
    if rough:
        g = np.random.default_rng(seed)
        n = np.zeros(len(v))
        for q in range(9):
            k = g.normal(size=3) * (2 + q * .7)
            n += np.sin(v @ k + g.uniform(0, 6)) / 9 ** .5 / 1.6
        v = v * (1 + rough * n)[:, None]
    f = [(i * seg + j, (i + 1) * seg + j, (i + 1) * seg + (j + 1) % seg, i * seg + (j + 1) % seg) for i in range(rings) for j in range(seg)]
    return v * V(*s) * r + V(*c), f


def make_obj(name, v, f, mats, idx=None, smooth_=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in v], [], [tuple(q) for q in f])
    for m in mats:
        me.materials.append(m)
    if idx is not None:
        me.polygons.foreach_set('material_index', idx)
    me.polygons.foreach_set('use_smooth', np.full(len(me.polygons), bool(smooth_)) if isinstance(smooth_, bool) else np.asarray(smooth_, bool))
    me.validate()
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def shape_mesh(q):
    """Vertices, faces and shading for one world or prop shape."""
    k = q['k']
    if k == 'box':
        v, f = box_mesh(q['c'], q['s'], q.get('rz', 0), q.get('bev', .01))
        return v, f, False
    if k == 'cyl':
        ax = {'z': V(0, 0, 1), 'x': V(1, 0, 0), 'y': V(0, 1, 0)}[q.get('axis', 'z')]
        c, h = V(*q['c']), q['h']
        b = min(.004, h * .2, min(q['r'], q['r2']) * .4)
        R = tube([c - ax * h / 2, c - ax * (h / 2 - b), c + ax * (h / 2 - b), c + ax * h / 2], [q['r'] - b, q['r'], q['r2'], q['r2'] - b], q.get('seg', 24), (0, 1, 0) if q.get('axis', 'z') == 'z' else (0, 0, 1))
        v, f = rings_mesh(R)
        return v, f, [True] * (len(f) - 2) + [False] * 2
    if k == 'rod':
        v, f = rings_mesh(tube([q['a'], q['b']], q['r'], 14))
        return v, f, [True] * (len(f) - 2) + [False] * 2
    if k == 'ball':
        v, f = sphere(q['c'], q['r'], q.get('s', (1, 1, 1)), 24, 14, q.get('rough', 0), q.get('seed', 0))
        return v, f, True
    if k == 'ring':
        a = np.linspace(0, 2 * math.pi, 22)
        P = [V(*q['c']) + q['r'] * V(math.cos(x), 0, math.sin(x)) for x in a]
        v, f = rings_mesh(tube(P, q['t'], 10, (0, 1, 0)))
        return v, f, True
    if k == 'leaf':
        a, d = V(*q['a']), unit(V(*q['v']))
        side = unit(np.cross(d, UP) + V(1e-3, 0, 0))
        v, f = [], []
        for i in range(7):
            t = i / 6
            c = a + d * q['L'] * t - UP * q['L'] * .62 * t * t
            w = q['w'] * math.sin(math.pi * min(.97, t * .9 + .08))
            v += [c - side * w - UP * w * .3, c, c + side * w - UP * w * .3]
        for i in range(6):
            f += [(i * 3, i * 3 + 1, i * 3 + 4, i * 3 + 3), (i * 3 + 1, i * 3 + 2, i * 3 + 5, i * 3 + 4)]
        return np.array(v), f, True
    if k == 'roof':
        x, y, z = q['c']
        w, d, h = q['w'] / 2, q['d'] / 2, q['h']
        v = [(x - w, y - d, z), (x + w, y - d, z), (x + w, y + d, z), (x - w, y + d, z), (x - w, y, z + h), (x + w, y, z + h),
             (x - w, y - d, z - .1), (x + w, y - d, z - .1), (x + w, y + d, z - .1), (x - w, y + d, z - .1)]
        return np.array(v), [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (6, 7, 1, 0), (7, 8, 2, 1), (8, 9, 3, 2), (9, 6, 0, 3), (9, 8, 7, 6)], False
    if k == 'tufts':
        g = np.random.default_rng(q['seed'])
        v, f = [], []
        for _ in range(q['n']):
            a, r = g.uniform(0, 6.283), q['r'] * math.sqrt(g.uniform())
            x, y = r * math.cos(a), r * math.sin(a)
            if r < q['hole'] or abs(y) < q.get('band', 0):
                continue
            for _ in range(3):
                b, h = g.uniform(0, 6.283), q['h'] * g.uniform(.6, 1.3)
                p = V(x + g.normal() * .04, y + g.normal() * .04, 0)
                s, l = V(math.cos(b), math.sin(b), 0) * .008, V(-math.sin(b), math.cos(b), 0) * h * .4
                i = len(v)
                v += [p - s, p + s, p + l + UP * h]
                f.append((i, i + 1, i + 2))
        return np.array(v), f, False
    raise ValueError(k)


# ------------------------------------------------------------------ worlds
HAZE = {('day', 0): ('#b9d3ea', .0075, 14), ('golden', 0): ('#f0b98a', .009, 12), ('night', 0): ('#101a33', .012, 14)}


def haze_for(w):
    if w.indoor:
        return None
    c, k, s = HAZE[w.time, 0]
    e = {'day': .85, 'golden': .75, 'night': .32}[w.time]
    if w.weather == 'fog':
        k, s = .075, 3.5
        c = {'day': '#c9d2d8', 'golden': '#e8c3a0', 'night': '#27324a'}[w.time]
    elif w.weather in ('rain', 'snow', 'cloudy'):
        k *= 2.2
        c = {'day': '#aab7c2', 'golden': '#c9a58c', 'night': '#1a2336'}[w.time]
    return ((c, e), k, s)


def side_of(w, q):
    """Which wall a shape hangs on, so it can vanish with that wall when the camera is behind it."""
    if (q.get('tag') or '').startswith('wall:'):
        t = q['tag'][5:]
        if t in ('back', 'front', 'left', 'right', 'top'):
            return t
    if not w.indoor or 'c' not in q:
        return ''
    W, D, H = w.rect
    x, y, z = q['c']
    for n, v in (('left', -W / 2 - x), ('right', x - W / 2), ('front', -D / 2 - y), ('back', y - D / 2)):
        if v > -.16:
            return n
    return ''


def build_world(w, dur=1., fps=24, flat=False, preview=False):
    """Merge everything of one material into one mesh, which keeps rendering fast."""
    hz = haze_for(w)
    mats, groups, objs = {}, {}, dict(doors={}, walls={})

    def mat(n):
        if n not in mats:
            c, r, me, ex = w.mats[n]
            mats[n] = material('w_' + n, c, r, me, ex, flat, hz if not ex.get('emit') else None)
        return mats[n]
    for q in w.shapes:
        k = q['k']
        if k in ('rain', 'snow'):
            if not preview:
                falling(q, w, dur, fps, mat(q['m']))
            continue
        if k == 'text':
            cu = bpy.data.curves.new('sign', 'FONT')
            cu.body, cu.size, cu.extrude = q['s'], q['size'], .006
            cu.materials.append(mat(q['m']))
            o = bpy.data.objects.new('sign', cu)
            bpy.context.scene.collection.objects.link(o)
            o.location, o.rotation_euler = q['c'], (math.pi / 2, 0, q['rz'])
            objs['walls'].setdefault(side_of(w, q), []).append(o)
            continue
        if k == 'door':
            objs['doors'][q['id']] = door(q, mat)
            continue
        if k == 'peak':
            peak(q, mat)
            continue
        v, f, s = shape_mesh(q)
        g = groups.setdefault((q['m'], side_of(w, q)), [[], [], [], 0])
        g[0].append(v)
        g[1] += [tuple(i + g[3] for i in t) for t in f]
        g[2] += list(s) if hasattr(s, '__len__') else [bool(s)] * len(f)
        g[3] += len(v)
    for (m, side), (v, f, s, _) in groups.items():
        o = make_obj(f'env_{m}_{side}', np.concatenate(v), f, [mat(m)], None, np.array(s))
        objs['walls'].setdefault(side, []).append(o)
    objs['mat'] = mat
    return objs


def door(q, mat):
    w, h, s = q['w'], q['h'], q['side']
    V_, F, I = [], [], []

    def add(v, f, i):
        o = sum(len(x) for x in V_)
        V_.append(v)
        F.extend(tuple(j + o for j in t) for t in f)
        I.extend([i] * len(f))
    add(*box_mesh((w / 2, 0, h / 2 + .01), (w, .045, h - .02), 0, .004), 0)
    for z, hh in ((.55, .7), (1.45, .8)):
        for y in (-1, 1):
            add(*box_mesh((w / 2, y * .026, z), (w * .62, .012, hh), 0, .006), 0)
    for y in (-1, 1):
        add(*rings_mesh(tube([(w - .11, y * .02, 1.), (w - .11, y * .075, 1.)], .011, 10)), 1)
        add(*rings_mesh(tube([(w - .10, y * .075, 1.), (w - .23, y * .075, 1.)], .011, 10)), 1)
    o = make_obj('door_' + q['id'], np.concatenate(V_), F, [mat(q['m']), mat('metal')], I, False)
    o.location = q['hinge']
    o['rz'] = q['rz']
    o.rotation_euler = (0, 0, q['rz'])
    return o


def peak(q, mat):
    g = np.random.default_rng(q['seed'])
    n, m = 26, 40
    ph = g.uniform(0, 6.28, 8)
    v, f, idx = [], [], []
    for i in range(n + 1):
        t = i / n
        for j in range(m):
            a = 2 * math.pi * j / m
            r = q['r'] * t * (1 + .16 * math.sin(3 * a + ph[0]) + .11 * math.sin(7 * a + ph[1] + 3 * t) + .06 * math.sin(13 * a + ph[2]))
            z = q['h'] * (1 - t) ** 1.25 * (1 + .10 * math.sin(5 * a + ph[3]) * t + .07 * math.sin(11 * a + 9 * t + ph[4]) * t)
            v.append((q['c'][0] + r * math.cos(a), q['c'][1] + r * math.sin(a), q['c'][2] + z))
    for i in range(n):
        for j in range(m):
            f.append((i * m + j, (i + 1) * m + j, (i + 1) * m + (j + 1) % m, i * m + (j + 1) % m))
            idx.append(int(v[(i + 1) * m + j][2] > q['h'] * (.42 + .1 * math.sin(j * 1.7))))
    make_obj('peak', v, f, [mat(q['m']), mat(q['cap'])], idx, False)


def falling(q, w, dur, fps, m):
    """Rain streaks or snowflakes that really fall for the whole shot."""
    g = np.random.default_rng(q['seed'])
    rain = q['k'] == 'rain'
    sp = 8.5 if rain else 1.1
    H = 6.5 + sp * dur
    n = min(9000, int(q['n'] * H / 6.5))
    v, f = [], []
    for _ in range(n):
        x, y, z = g.uniform(-7, 7), g.uniform(-5, 9), g.uniform(0, H)
        s = (.0022, .16) if rain else (g.uniform(.008, .016),) * 2
        i = len(v)
        v += [(x + s[0], y, z), (x, y + s[0], z), (x - s[0], y, z), (x, y - s[0], z), (x, y, z + s[1]), (x, y, z - s[1])]
        f += [(i, i + 1, i + 4), (i + 1, i + 2, i + 4), (i + 2, i + 3, i + 4), (i + 3, i, i + 4), (i + 1, i, i + 5), (i + 2, i + 1, i + 5), (i + 3, i + 2, i + 5), (i, i + 3, i + 5)]
    o = make_obj('falling', v, f, [m], None, False)
    o.visible_shadow = False
    N = max(2, round(dur * fps))
    loc = np.zeros((N, 3))
    loc[:, 2] = -sp * np.arange(N) / fps
    animate(o, {'location': loc})
    return o


# ------------------------------------------------------------------ characters
class Mesh:
    """Collects parts with materials and bone weights before they become one object."""

    def __init__(self):
        self.v, self.f, self.m, self.w, self.sm, self.mats, self.keys = [], [], [], [], [], [], {}
        self.names = []

    def mat(self, name, make):
        if name not in self.names:
            self.names.append(name)
            self.mats.append(make())
        return self.names.index(name)

    def add(self, v, f, m, w, sm=True):
        """w: a bone name, or a function from vertex number to {bone: weight}."""
        o = len(self.v)
        self.v += [tuple(map(float, p)) for p in v]
        self.f += [tuple(i + o for i in t) for t in f]
        self.m += [m] * len(f)
        self.sm += [sm] * len(f)
        self.w += [{w: 1.}] * len(v) if isinstance(w, str) else [w(i) for i in range(len(v))]
        return range(o, o + len(v))

    def tube(self, P, r, m, W, seg=14, ref=None, caps=(True, True), power=2., flat=1.):
        """W: weights for each ring."""
        v, f = rings_mesh(tube(P, r, seg, ref, flat, power), caps)
        return self.add(v, f, m, lambda i: W[i // seg])

    def build(self, name, arm):
        o = make_obj(name, self.v, self.f, self.mats, self.m, np.array(self.sm))
        at = o.data.attributes.new('rest', 'FLOAT_VECTOR', 'POINT')
        at.data.foreach_set('vector', np.array(self.v, 'f').ravel())
        gs = {b: o.vertex_groups.new(name=b) for b in {b for w in self.w for b in w}}
        for i, w in enumerate(self.w):
            for b, x in w.items():
                if x > 1e-3:
                    gs[b].add([i], x, 'REPLACE')
        o.parent = arm
        md = o.modifiers.new('arm', 'ARMATURE')
        md.object = arm
        if self.keys:
            o.shape_key_add(name='Basis')
            for k, v in self.keys.items():
                kb = o.shape_key_add(name=k)
                kb.slider_min, kb.slider_max = -1, 2
                kb.data.foreach_set('co', np.asarray(v, 'f').ravel())
        return o


CLOTH = {'cotton': (.9, dict(bump=.10, scale=90, sheen=.2)), 'denim': (.95, dict(bump=.25, scale=160)), 'leather': (.38, dict(bump=.12, scale=30)),
         'silk': (.28, dict(sheen=.5)), 'wool': (1., dict(bump=.45, scale=60, sheen=.4))}


def piece(spec, key, style, col, cloth='cotton'):
    v = spec.get(key, style)
    v = dict(style=v) if isinstance(v, str) else dict(v)
    return dict(style=v.get('style', style), color=v.get('color', col), color2=v.get('color2', shade(v.get('color', col), 1.5 if sum(lin(v.get('color', col))[:3]) < 1 else .55)),
                cloth=v.get('cloth', cloth), pattern=v.get('pattern', 'plain'))


def cloth_mat(p, flat):
    r, ex = CLOTH[p['cloth']]
    ex = dict(ex)
    if p['pattern'] != 'plain':
        ex.update(tex=p['pattern'], col2=p['color2'], bump=0)
    return material('cloth', p['color'], r, 0, ex, flat, rest=True)


def on_head(d, x, y, lift=0.):
    """Point on the front of the head at x left, y up (metres), in the head frame."""
    r = d['head']
    a, b, c = r * .96, r * 1.04, r * .97
    q = max(.02, 1 - (x / a) ** 2 - (y / b) ** 2)
    n = unit(V(x / a ** 2, y / b ** 2, math.sqrt(q) / c))
    return V(x, y, c * math.sqrt(q)) + n * lift


def mouth_shape(d, w=1., o=0., rnd=0., teeth=0., tongue=0., smile=0., snarl=0.):
    """All mouth points for one shape: inside, teeth, tongue and lips."""
    r = d['head']
    W, H, cy = .30 * r * w, .30 * r * o, -.40 * r
    nx = 21
    T = np.linspace(-1, 1, nx)

    def edge(t, up):
        k = (1 - abs(t) ** (2.4 - .5 * rnd))
        y = (.42 if up else -1.) * H * k + smile * .17 * r * (t * t - .35) - .02 * r * smile
        if up:
            y += snarl * .05 * r * k
        return t * W * (1 + .16 * max(0, smile) * abs(t)), cy + y
    fwd = .05 * r * rnd
    P = lambda x, y, l: on_head(d, x, y, l + fwd * .6)
    ins, tee, ton = [], [], []
    for t in T:
        (xa, ya), (xb, yb) = edge(t, True), edge(t, False)
        for j in range(6):
            ins.append(P(xa + (xb - xa) * j / 5, ya + (yb - ya) * j / 5, .0012))
        s = t * .84
        (xa, ya), (xb, yb) = edge(s, True), edge(s, False)
        h = min(.105 * r * teeth, max(0, ya - yb) * .55)
        tee += [P(xa, ya - .001, .0022), P(xa, ya - h, .0022)]
        s = t * .62
        (xa, ya), (xb, yb) = edge(s, True), edge(s, False)
        h = max(0, ya - yb) * .55 * tongue * (1 - t * t * .75)
        ton += [P(xb, yb + .0005, .0018), P(xb, yb + h, .0020)]
    loop = [edge(t, True) for t in T] + [edge(t, False) for t in T[::-1][1:-1]]
    C = [P(x, y, .003) for x, y in loop]
    lips, n = [], len(C)
    seg, rr = 8, (.024 * r)
    for i in range(n):
        dd = unit(C[(i + 1) % n] - C[i - 1] + V(1e-6, 0, 0))
        nn = unit(C[i] * V(1, 1, 1))
        x = unit(np.cross(dd, nn))
        t = (T[i] if i < nx else T[::-1][1:-1][i - nx])
        q = rr * (.45 + .55 * (1 - t * t)) * (1 + .35 * rnd)
        for a in range(seg):
            g = 2 * math.pi * a / seg
            lips.append(C[i] + x * q * math.cos(g) + nn * q * .8 * math.sin(g))
    return np.array(ins), np.array(tee), np.array(ton), np.array(lips), nx, n, seg


def brow_shape(d, up=0., sad=0., angry=0., skew=0.):
    r = d['head']
    out = []
    for s in SIDES:
        g = SIGN[s]
        P = []
        for i in range(9):
            t = i / 8
            y = (.415 + .055 * math.sin(math.pi * (t * .8 + .1))) * r
            y += up * .08 * r + sad * (.10 * (1 - t) ** 1.3 - .075 * t) * r + angry * (-.135 * (1 - t) ** 1.2 + .035 * t) * r + skew * g * (.10 if g > 0 else .05) * r
            x = (.13 + .46 * t - .035 * angry * (1 - t)) * r
            P.append(on_head(d, g * x, y, .010))
        out.append(np.concatenate(tube(P, [.012 * r + .026 * r * math.sin(math.pi * (.14 + .78 * i / 8)) for i in range(9)], 8, (0, 0, 1))))
    return np.concatenate(out)


def character(cid, spec, flat=False):
    """Build one rigged person. The same spec always gives exactly the same person."""
    d = dims(spec.get('body'))
    k, r = d['k'], d['head']
    p0 = rest_pose(d)
    R, J, _ = solve(p0, d)
    M0 = bone_matrices(R, J)
    lens = {'pelvis': .1, 'head': r * 1.6}
    ad = bpy.data.armatures.new(cid)
    arm = bpy.data.objects.new(cid, ad)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for i, (b, par) in enumerate(BONES):
        e = ad.edit_bones.new(b)
        e.head, e.tail = (0, 0, 0), (0, lens.get(b, .06 if b[0] != 'f' or b.startswith('fore') or b.startswith('foot') else .03), 0)
        e.matrix = Matrix(M0[i].tolist())
        if par:
            e.parent = ad.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    arm.hide_render = True
    skin = spec.get('skin', '#f1ece4')
    dark = sum(lin(skin)[:3]) < .35
    top = piece(spec, 'top', 'tshirt', '#3f6fa8')
    bot = piece(spec, 'bottom', 'pants', '#2d3748', 'denim')
    sho = piece(spec, 'shoes', 'sneakers', '#e8e6e1', 'leather')
    hair = piece(spec, 'hair', 'short', '#2a1c14')
    m = Mesh()
    SK = m.mat('skin', lambda: material('skin', skin, .5, 0, dict(sub=.10), flat))
    TP = m.mat('top', lambda: cloth_mat(top, flat))
    BT = m.mat('bottom', lambda: cloth_mat(bot, flat))
    SH = m.mat('shoe', lambda: cloth_mat(sho, flat))
    SO = m.mat('sole', lambda: material('sole', '#f2f0ea' if sho['style'] == 'sneakers' else '#1c1a19', .7, 0, None, flat))
    T2 = m.mat('trim', lambda: material('trim', top['color2'], .7, 0, None, flat))
    st, bs = top['style'], bot['style']
    b_ = d['build']
    Rl = d['limb']

    # --- trunk, as one lofted body in the shirt's colour, with hips in the trouser colour
    zp, zs, zc, zn = J['pelvis'][2], J['spine'][2], J['chest'][2], J['neck'][2]
    hips = [(-.075, .070, .060), (-.045, .112, .088), (.0, .128, .099), (.045, .126, .096), (.085, .121, .092)]
    tors = [(.055, .128, .098), (.10, .125, .096), (.17, .124, .095), (.25, .134, .100), (.33, .148, .104), (.40, .155, .101), (.445, .142, .092), (.475, .100, .076), (.495, .064, .060)]
    thick = {'hoodie': 1.12, 'jacket': 1.13, 'suit': 1.09, 'coat': 1.13, 'uniform': 1.06, 'none': .9, 'tank': 1.0}.get(st, 1.03)
    zz = [zp, zs, zc, zn]

    def trunk_w(z):
        pts = [(zp, 'pelvis'), (zs + .06 * k, 'spine'), (zc + .07 * k, 'chest'), (zn + .02 * k, 'chest')]
        for (a, A), (b, B) in zip(pts, pts[1:]):
            if z <= b:
                t = smooth((z - a) / (b - a))
                return {A: 1 - t, B: t} if A != B else {A: 1.}
        return {'chest': 1.}

    def loft(rows, mt, grow=1., W=None, seg=32, power=2.35):
        P = [(0, 0, zp + z * k) for z, _, _ in rows]
        rr = [(x * k * grow * (.75 + .25 * b_) * b_ ** .5, y * k * grow * b_ ** .8) for _, x, y in rows]
        R_ = [np.array([(math.copysign(abs(math.cos(a)) ** (2 / power), math.cos(a)) * rx, math.copysign(abs(math.sin(a)) ** (2 / power), math.sin(a)) * ry, z)
                        for a in np.linspace(0, 2 * math.pi, seg, endpoint=False)]) for (_, _, z), (rx, ry) in zip(P, rr)]
        v, f = rings_mesh(R_)
        m.add(v, f, mt, (lambda i: (W or trunk_w)(v[i][2]) if W is None else W(v[i])))
        return rr
    hm = BT if bs != 'none' else SK
    loft(hips, hm, 1.02)
    loft(tors, TP if st != 'none' else SK, thick)
    if st not in ('none', 'dress'):                                          # hem
        loft([(.052, .131, .101), (.06, .134, .104), (.075, .134, .104), (.083, .129, .099)], T2 if st in ('hoodie',) else TP, thick)
    elif st == 'none' and bs != 'none':
        loft([(.07, .124, .095), (.075, .127, .098), (.095, .127, .098), (.10, .12, .094)], T2)
    # --- neck and head skin
    n0, h0 = J['neck'], J['head']
    m.tube([n0 - UP * .05 * k, n0, h0, h0 + UP * .07], [Rl * 1.5, Rl * 1.35, Rl * 1.3, Rl * 1.3], SK, [{'chest': 1}, {'chest': .5, 'neck': .5}, {'neck': 1}, {'head': 1}], 18)

    # --- limbs
    def chain(a, j, e, names, r0, r1, mt, t0=0., t1=1., seg=16, grow=0., n=22, tip=False, prev=None):
        """Limb along two bones; bends are softened over a short stretch either side of the joint."""
        L1, L2 = np.linalg.norm(j - a), np.linalg.norm(e - j)
        L = L1 + L2
        P, rr, W = [], [], []
        for i in range(n):
            s = (t0 + (t1 - t0) * i / (n - 1)) * L
            q = a + (j - a) * (s / L1) if s < L1 else j + (e - j) * ((s - L1) / L2)
            t = smooth((s - L1 + .05 * k) / (.10 * k))
            w = {names[0]: 1 - t, names[1]: t}
            if prev and s < .06 * k:
                u = .5 * (1 - smooth(s / (.06 * k)))
                w = {x: y * (1 - u) for x, y in w.items()}
                w[prev] = w.get(prev, 0) + u
            P.append(q)
            rr.append((r0 + (r1 - r0) * (s / L)) + grow)
            W.append(w)
        if tip:
            for c in (.55, .85, .99):
                P.append(P[n - 1] + unit(e - j) * rr[n - 1] * c)
                rr.append(rr[n - 1] * math.sqrt(1 - c * c) + 1e-4)
                W.append(W[n - 1])
        return m.tube(P, rr, mt, W, seg, (0, 1, 0) if abs(unit(e - a)[2]) > .5 else (0, 0, 1))
    sleeve = {'none': 0, 'tank': .0, 'tshirt': .30, 'dress': .26}.get(st, .985)
    fat = {'hoodie': .017, 'jacket': .017, 'coat': .017, 'suit': .012}.get(st, .010) * k
    for s in SIDES:
        g = SIGN[s]
        S, E, W_ = J['sh.' + s], J['el.' + s], J['wr.' + s]
        nm = ('upperarm.' + s, 'forearm.' + s)
        chain(S, E, W_, nm, Rl * 1.12, Rl * .80, SK, prev='chest')
        # shoulder cap joins arm and trunk
        v, f = sphere(S - V(g * .012 * k, 0, 0), Rl * 1.10 + (fat if sleeve or st == 'tank' else 0), (1.15, 1.0, 1.0), 22, 14)
        m.add(v, f, TP if sleeve else SK, lambda i: {'chest': .5, nm[0]: .5})
        if sleeve:
            chain(S, E, W_, nm, Rl * 1.18, Rl * (1.02 if sleeve > .5 else 1.3), TP, 0, sleeve, 18, fat, 24, prev='chest')
            q = S + (E - S) * (sleeve / (d['ua'] / (d['ua'] + d['fa']))) if sleeve < .5 else E + (W_ - E) * .95
            m.tube([q - V(g * .012, 0, 0), q - V(g * .010, 0, 0), q + V(g * .008, 0, 0), q + V(g * .010, 0, 0)], [Rl * .9, Rl * (1.05 if sleeve > .5 else 1.22) + fat + .003] * 1 + [Rl * (1.05 if sleeve > .5 else 1.22) + fat + .003, Rl * .85],
                   T2 if st in ('hoodie', 'uniform', 'jacket') else TP, [{nm[sleeve > .5]: 1.}] * 4, 18)
        hand(m, d, s, J, R, SK)
        H, K, A = J['hip.' + s], J['kn.' + s], J['an.' + s]
        nl = ('thigh.' + s, 'shin.' + s)
        chain(H, K, A, nl, Rl * 1.35, Rl * .95, SK, prev='pelvis', tip=False)
        leg = {'none': 0, 'shorts': .46, 'skirt': 0, 'pants': .965}[bs]
        if leg:
            v, f = sphere(H + UP * .005, .072 * k * b_ ** .5, (1., 1.05, 1.0), 18, 12)
            m.add(v, f, BT, lambda i: {'pelvis': .5, nl[0]: .5})
            chain(H, K, A, nl, .066 * k * b_ ** .5, (.052 if leg > .5 else .062) * k * b_ ** .5, BT, 0, leg, 20, 0, 26, prev='pelvis')
        shoe(m, d, s, J, sho['style'], SH if sho['style'] != 'none' else SK, SO, T2)
    if bs == 'skirt' or st in ('dress', 'coat'):
        mt = BT if bs == 'skirt' and st not in ('dress',) else TP
        ln = {'coat': .42}.get(st, .40) * d['thigh'] / .385
        rows = [(.09, .127, .098), (.03, .140, .108), (-.05, .158, .124), (-ln * .55, .184, .150), (-ln, .205, .172), (-ln - .004, .198, .165)]

        def sw(q):
            t = smooth((zp + .03 * k - q[2]) / (.26 * k))
            l = smooth(.5 + q[0] / (.17 * k))
            return {'pelvis': 1 - t * .86, 'thigh.L': t * .86 * l, 'thigh.R': t * .86 * (1 - l)}
        loft(rows, mt, 1.03 if st != 'coat' else 1.12, sw, 40, 2.1)
    outfit(m, d, J, st, thick, top, TP, T2, flat, k, zp, b_)
    face_parts(m, d, J, R, spec, skin, SK, flat)
    hair_parts(m, d, J, R, spec, hair, flat)
    bodyo = m.build(cid + '_body', arm)
    faceo = face_mesh(d, J, R, spec, skin, dark, hair['color'], flat).build(cid + '_face', arm)
    return dict(arm=arm, body=bodyo, face=faceo, rest=M0, d=d, id=cid)


def hand(m, d, s, J, R, mt):
    k, g = d['k'], SIGN[s]
    H, w = R['hand.' + s], J['wr.' + s]
    P = lambda x, y, z: w + H @ V(x * g, y, z) * k
    b = 'hand.' + s
    rows = [(-.012, .0, .021, .017), (.012, .0, .026, .017), (.045, .001, .036, .0165), (.075, .001, .039, .015), (.090, .0, .035, .012), (.096, .0, .026, .007)]
    m.tube([P(x, y, 0) for y, x, _, _ in rows], [(rx * k, rz * k) for _, _, rx, rz in rows], mt,
           [{b: .5, 'forearm.' + s: .5}] + [{b: 1.}] * 5, 18, H[:, 2], power=2.5)
    for f in range(4):
        a, q, t = (J[f'f{f}{x}.{s}'] for x in 'abt')
        fr = (.0105 if f < 3 else .0092) * k
        back = unit(q - a)
        m.tube([a - back * .012 * k, a, a + (q - a) * .55, q - back * .004, q + back * .004, q + (t - q) * .6, t, t + back * fr * .7, t + back * fr * .98],
               [fr * 1.02, fr * 1.05, fr * .98, fr, fr, fr * .94, fr * .86, fr * .6, fr * .1], mt,
               [{b: 1}, {b: .5, f'f{f}a.{s}': .5}, {f'f{f}a.{s}': 1}, {f'f{f}a.{s}': .6, f'f{f}b.{s}': .4}, {f'f{f}a.{s}': .4, f'f{f}b.{s}': .6}] + [{f'f{f}b.{s}': 1}] * 4, 12, H[:, 2])
    a, q, t = J['thumb1.' + s], J['thumb2.' + s], J['thumbt.' + s]
    fr, u = .0125 * k, unit(t - q)
    m.tube([a - unit(q - a) * .014 * k, a, a + (q - a) * .6, q, q + (t - q) * .6, t, t + u * fr * .7, t + u * fr * .98], [fr * 1.1, fr * 1.2, fr * 1.05, fr, fr * .97, fr * .85, fr * .58, fr * .1], mt,
           [{b: 1}, {b: .5, 'thumb1.' + s: .5}, {'thumb1.' + s: 1}, {'thumb1.' + s: .5, 'thumb2.' + s: .5}] + [{'thumb2.' + s: 1}] * 4, 12, H[:, 2])


def shoe(m, d, s, J, style, mt, sole, trim):
    k, A = d['k'], J['an.' + s]
    b = 'foot.' + s
    P = lambda f, u: A + V(0, -f, u) * k                                      # rest feet point to -Y
    an = d['ankle'] / k
    if style == 'none':
        rows = [(-.045, -an + .024, .018, .016), (-.03, -an + .030, .030, .028), (.02, -an + .032, .033, .030), (.08, -an + .024, .039, .023), (.115, -an + .016, .036, .015), (.135, -an + .012, .022, .010)]
    else:
        rows = [(-.062, -an + .046, .020, .024), (-.052, -an + .046, .036, .036), (-.01, -an + .048, .041, .042), (.04, -an + .044, .043, .036), (.09, -an + .038, .047, .028), (.13, -an + .034, .043, .023), (.152, -an + .030, .030, .017), (.160, -an + .028, .014, .009)]
    m.tube([P(f, u) for f, u, _, _ in rows], [(x * k, z * k) for _, _, x, z in rows], mt, [{b: 1.}] * len(rows), 20, UP, power=2.4)
    if style != 'none':
        so = [(-.066, .024, .014), (-.056, .040, .014), (-.01, .044, .014), (.05, .046, .014), (.10, .050, .014), (.14, .044, .014), (.160, .030, .013), (.168, .012, .011)]
        m.tube([P(f, -an + .0145) for f, _, _ in so], [(x * k, z * k) for _, x, z in so], sole, [{b: 1.}] * len(so), 20, UP, power=5.)
        hi = .15 if style == 'boots' else .035 if style == 'sneakers' else .015
        m.tube([A - UP * .03 * k, A, A + UP * hi * k, A + UP * (hi + .004) * k], [.044 * k, .046 * k, .048 * k if style == 'boots' else .044 * k, .03 * k], mt,
               [{b: 1.}, {b: .8, 'shin.' + s: .2}, {'shin.' + s: 1.} if style == 'boots' else {b: .4, 'shin.' + s: .6}, {'shin.' + s: 1.} if style == 'boots' else {b: .4, 'shin.' + s: .6}], 18)
        if style == 'sneakers':
            for i in range(3):
                f, u = .035 + i * .022, -an + .083 - i * .0085
                m.tube([P(f, u) + V(x * k, 0, -abs(x) * k * .42) for x in (-.026, -.012, .012, .026)], .0035 * k, sole, [{b: 1.}] * 4, 6)


def outfit(m, d, J, st, thick, top, TP, T2, flat, k, zp, b_):
    """Collars, ties, hoods, badges: the details that tell clothes apart."""
    F = lambda x, z, off=.004: V(x * k, -(.104 * thick * b_ ** .8 * math.sqrt(max(0, 1 - abs(x / .165) ** 2.35)) * (1 - .10 * max(0, (z - .36) / .1)) + off) * k, zp + z * k)
    neck = J['neck']
    white = m.mat('white', lambda: material('white', '#f1efe9', .8, 0, None, flat))
    W1 = lambda n: [{'chest': 1.}] * n
    if st in ('shirt', 'uniform', 'suit'):
        c = white if st == 'suit' else TP
        for g in (-1, 1):
            P = [neck + V(g * math.sin(a) * .058 * k, -math.cos(a) * .058 * k, -.012 * k) for a in np.linspace(.12, 2.9, 9)]
            m.tube(P, [(.006 * k, (.018 + .012 * (i < 2)) * k) for i in range(9)], c, W1(9), 8, UP, power=3)
    if st in ('shirt', 'uniform'):
        for z in (.15, .22, .29, .36, .42):
            v, f = sphere(F(0, z, .001), .0065 * k, (1, .5, 1), 10, 6)
            m.add(v, f, T2 if st == 'uniform' else white, 'chest' if z > .24 else 'spine')
    if st in ('suit', 'jacket', 'coat'):
        inner = white if st == 'suit' else T2
        n = 9
        z0 = .19 if st == 'suit' else .075
        v, f = [], []
        for i in range(n):
            t = i / (n - 1)
            z, hw = z0 + (.468 - z0) * t, .008 + (.046 if st == 'suit' else .030) * t ** .8
            for x in np.linspace(-hw, hw, 5):
                v.append(F(x, z, .0035))
        f = [(i * 5 + j, i * 5 + j + 1, (i + 1) * 5 + j + 1, (i + 1) * 5 + j) for i in range(n - 1) for j in range(4)]
        m.add(v, f, inner, lambda i: {'chest': smooth((v[i][2] - J['spine'][2]) / .2), 'spine': 1 - smooth((v[i][2] - J['spine'][2]) / .2)})
        for g in (-1, 1):
            P = [F(g * (.010 + (.050 if st == 'suit' else .034) * t ** .8 + .012), z0 + (.468 - z0) * t, .008) for t in np.linspace(0, 1, 8)]
            m.tube(P, [(.017 * k * (1 if st == 'suit' else .5), .004 * k)] * 8, TP, [{'chest': smooth((p[2] - J['spine'][2]) / .2), 'spine': 1 - smooth((p[2] - J['spine'][2]) / .2)} for p in P], 8, (0, -1, 0), power=3)
        if st == 'suit':
            tie = m.mat('tie', lambda: material('tie', top['color2'], .4, 0, None, flat))
            P = [F(0, z, .009) for z in (.455, .435, .41, .34, .27, .235, .215)]
            m.tube(P, [(w * k, .004 * k) for w in (.013, .016, .009, .014, .019, .021, .002)], tie, W1(5) + [{'chest': .7, 'spine': .3}] * 2, 8, (0, -1, 0), power=4)
    if st == 'hoodie':
        P = [neck + V(math.sin(a) * .078 * k, -math.cos(a) * .070 * k + .012 * k, (-.020 + .030 * (1 - math.cos(a)) / 2) * k) for a in np.linspace(-2.95, 2.95, 19)]
        m.tube(P, [(.024 + .020 * (1 - math.cos(a)) / 2) * k for a in np.linspace(-2.95, 2.95, 19)], TP, W1(19), 12, UP)
        for g in (-1, 1):
            m.tube([F(g * .022, .455, .012), F(g * .026, .40, .010), F(g * .024, .34, .008)], .0035 * k, white, W1(3), 8)
        v = [F(x, z, .010) for z, w in ((.10, .085), (.13, .085), (.17, .068), (.205, .05)) for x in np.linspace(-w, w, 7)]
        m.add(v, [(i * 7 + j, i * 7 + j + 1, (i + 1) * 7 + j + 1, (i + 1) * 7 + j) for i in range(3) for j in range(6)], T2, 'spine')
    if st == 'uniform':
        gold = m.mat('gold', lambda: material('gold', '#d9a73a', .3, 1, None, flat))
        v, f = rings_mesh(tube([F(.065, .365, .0), F(.065, .365, .007)], .017 * k, 5))
        m.add(v, f, gold, 'chest', False)
        blk = m.mat('black', lambda: material('black', '#17181c', .4, 0, None, flat))
        P = [V(math.cos(a) * .135 * k * b_ ** .7, math.sin(a) * .106 * k * b_ ** .8, zp + .072 * k) for a in np.linspace(0, 2 * math.pi, 29)]
        m.tube(P, (.004 * k, .015 * k), blk, [{'pelvis': .7, 'spine': .3}] * 29, 8, UP, power=5)
        v, f = box_mesh((0, -.112 * k * b_ ** .8, zp + .072 * k), (.045 * k, .012 * k, .036 * k), 0, .003)
        m.add(v, f, gold, 'pelvis', False)


def face_parts(m, d, J, R, spec, skin, SK, flat):
    """Eyes with real eyelids. Each eye and lid follows its own bone."""
    r, H = d['head'], R['head']
    er = .235 * r
    WH = m.mat('eye', lambda: material('eye', '#fbfaf6', .12, 0, None, flat))
    IR = m.mat('iris', lambda: material('iris', spec.get('eyes', '#4a7fa8'), .2, 0, None, flat))
    PU = m.mat('pupil', lambda: material('pupil', '#07070a', .08, 0, None, flat))
    HL = m.mat('glint', lambda: material('glint', '#ffffff', .1, 0, dict(emit=2.2), flat))
    LID = m.mat('lid', lambda: material('lid', shade(skin, .93), .5, 0, None, flat))
    for s in SIDES:
        c, n = J['eye.' + s], 26
        ang = [0, .20, .335, .36, .55, .68, .71, .95, 1.2, 1.5, 1.9, 2.4, math.pi - .01]
        v = [c + H @ V(math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a)) * er for a in ang for b in np.linspace(0, 2 * math.pi, n, endpoint=False)]
        for i in range(len(ang) - 1):
            f = [(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) for j in range(n)]
            use = [q for t in f for q in t]
            lo = min(use)
            m.add(v[lo:lo + 2 * n], [tuple(q - lo for q in t) for t in f], PU if i < 2 else IR if i < 5 else WH, 'eye.' + s)
        g, fc = sphere(c + H @ (unit(V(.30, .34, 1)) * er * .985), er * .105, (1, 1, 1), 10, 6)
        m.add(g, fc, HL, 'eye.' + s)
        for b, lo, hi, q in (('lidup.', .76, 3.0, 1.075), ('lidlo.', -.74, -3.0, 1.055)):
            na, nb = 22, 12
            v = []
            for i in range(na + 1):
                a = .10 + (math.pi - .20) * i / na
                for j in range(nb + 1):
                    p = lo + (hi - lo) * j / nb
                    e = er * q * (1 + (.035 if j == 0 else 0))
                    v.append(c + H @ V(math.cos(a), math.sin(a) * math.sin(p), math.sin(a) * math.cos(p)) * e)
            f = [(i * (nb + 1) + j, (i + 1) * (nb + 1) + j, (i + 1) * (nb + 1) + j + 1, i * (nb + 1) + j + 1) for i in range(na) for j in range(nb)]
            m.add(v, f, LID, b + s)
            if spec.get('lashes') and b == 'lidup.':
                BK = m.mat('lash', lambda: material('lash', '#17110f', .6, 0, None, flat))
                P = [c + H @ V(math.cos(a), math.sin(a) * math.sin(lo), math.sin(a) * math.cos(lo)) * er * 1.13 for a in np.linspace(.25, math.pi - .25, 12)]
                m.tube(P, .010 * r / .2 * .5, BK, [{'lidup.' + s: 1}] * 12, 8)
    things = spec.get('face', [])
    C = J['skull']
    P = lambda x, y, z: C + H @ V(x, y, z) * r
    if 'glasses' in things or 'sunglasses' in things:
        fr = m.mat('frame', lambda: material('frame', '#15161a', .3, 0, None, flat))
        gl = m.mat('lens', lambda: material('lens', '#0b0d12' if 'sunglasses' in things else '#dfeefa', .05, 0, {} if 'sunglasses' in things else dict(glass=1), flat))
        for g in (-1, 1):
            rim = [P(g * (.375 + .27 * math.copysign(abs(math.cos(a)) ** .7, math.cos(a))), .10 + .225 * math.copysign(abs(math.sin(a)) ** .7, math.sin(a)), 1.13 - .16 * (.375 + .27 * math.cos(a)) ** 2) for a in np.linspace(0, 2 * math.pi, 25)]
            m.tube(rim, .022 * r, fr, [{'head': 1}] * 25, 8, H[:, 2])
            if 'sunglasses' in things:
                m.add([P(g * .375, .10, 1.12), *rim[:-1]], [(0, i + 1, (i + 1) % 24 + 1) for i in range(24)], gl, 'head')
            m.tube([P(g * .64, .14, 1.06), P(g * .93, .14, .75), P(g * 1.03, .12, .1), P(g * 1.0, .0, -.1)], .02 * r, fr, [{'head': 1}] * 4, 8)
        m.tube([P(-.11, .15, 1.13), P(0, .17, 1.15), P(.11, .15, 1.13)], .02 * r, fr, [{'head': 1}] * 3, 8)
    if 'headphones' in things:
        fr = m.mat('frame', lambda: material('frame', '#15161a', .3, 0, None, flat))
        ac = m.mat('accent', lambda: material('accent', '#c22f2b', .4, 0, None, flat))
        m.tube([P(1.14 * math.cos(a), 1.18 * math.sin(a), 0) for a in np.linspace(0, math.pi, 21)], .045 * r, fr, [{'head': 1}] * 21, 10, H[:, 2])
        for g in (-1, 1):
            m.tube([P(g * q, 0, 0) for q in (.93, .97, 1.14, 1.18)], [.24 * r, .28 * r, .28 * r, .22 * r], ac, [{'head': 1}] * 4, 20)
    if 'eyepatch' in things:
        fr = m.mat('frame', lambda: material('frame', '#15161a', .3, 0, None, flat))
        v, f = sphere(P(-.37, .10, .92), .29 * r, (1, .45, 1), 18, 10)
        m.add(v, f, fr, 'head')
        m.tube([P(1.0 * math.cos(a), .32 + .22 * math.cos(a), 1.02 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 40)], .018 * r, fr, [{'head': 1}] * 40, 6)


def face_mesh(d, J, R, spec, skin, dark, haircol, flat):
    """Head skin, nose, ears, brows, mouth, teeth and tongue, with every expression as a shape key."""
    m = Mesh()
    r, H, C = d['head'], R['head'], J['skull']
    W = lambda P: [C + H @ p for p in P]
    SK = m.mat('skin', lambda: material('skin', skin, .5, 0, dict(sub=.10), flat))
    IN = m.mat('mouth', lambda: material('mouth', '#3d0f12', .5, 0, None, flat))
    TE = m.mat('teeth', lambda: material('teeth', '#fbf8f0', .2, 0, None, flat))
    TO = m.mat('tongue', lambda: material('tongue', '#c9545a', .4, 0, None, flat))
    LP = m.mat('lips', lambda: material('lips', spec.get('lips', shade(skin, .42) if not dark else shade(skin, .62)), .45, 0, None, flat))
    BR = m.mat('brow', lambda: material('brow', spec.get('brows', shade(haircol, .8)), .8, 0, None, flat))
    seg, rings = 44, 30
    sv, sf = sphere((0, 0, 0), 1., (1, 1, 1), seg, rings)
    sv = np.column_stack([sv[:, 0] * .96, sv[:, 2] * 1.04, sv[:, 1] * .97]) * r           # poles up
    low = np.clip(-sv[:, 1] / r - .1, 0, 1)
    sv[:, 0] *= 1 - .13 * low                                                 # a hint of a chin
    head = m.add(W(sv), [t[::-1] for t in sf], SK, 'head')
    nose, nf = sphere((0, -.10 * r, .985 * r), .085 * r, (.95, .85, 1.1), 14, 9)
    m.add(W(nose), nf, SK, 'head')
    for g in (-1, 1):
        ear, ef = sphere((g * 1.03 * r, .02 * r, .0), .19 * r, (.42, 1.1, .75), 14, 9)
        m.add(W(ear), ef, SK, 'head')
    if 'beard' in spec.get('face', []) or 'moustache' in spec.get('face', []):
        BE = m.mat('beard', lambda: material('beard', haircol, .9, 0, dict(bump=.5, scale=60), flat))
        if 'moustache' in spec['face']:
            for g in (-1, 1):
                P = [on_head(d, g * x * r, (-.235 - .16 * x * x * 4) * r, .012) for x in np.linspace(0, .34, 7)]
                m.tube(W(P), [.036 * r * q for q in (1, 1.15, 1.2, 1.1, .9, .6, .15)], BE, [{'head': 1}] * 7, 10)
        if 'beard' in spec['face']:
            v, sf2 = sphere((0, 0, 0), 1., (1, 1, 1), 120, 90)
            v = np.column_stack([v[:, 0] * .96, v[:, 2] * 1.04, v[:, 1] * .97]) * r
            v[:, 0] *= 1 - .13 * np.clip(-v[:, 1] / r - .1, 0, 1)
            a, h = np.arctan2(v[:, 0], v[:, 2]), v[:, 1] / r
            cov = np.array([smooth((-.34 - .0 - hh + .55 * smooth((abs(x) - .62) / .5)) / .10) * smooth((2.0 - abs(x)) / .3) for x, hh in zip(a, h)])
            hole = np.array([1 - smooth(((x / .46) ** 2 + ((hh + .42) / .17) ** 2 - .8) / .35) for x, hh in zip(a, h)])
            cov = cov * (1 - hole)
            m.add(W(v * (.94 + .15 * cov)[:, None]), [t[::-1] for t in sf2], BE, 'head')
    base = mouth_shape(d)
    nx, nl, ls = base[4:]
    ofs = {}
    ofs['ins'] = m.add(W(base[0]), [(i * 6 + j, i * 6 + j + 1, (i + 1) * 6 + j + 1, (i + 1) * 6 + j) for i in range(nx - 1) for j in range(5)], IN, 'head')
    strip = [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(nx - 1)]
    ofs['tee'] = m.add(W(base[1]), strip, TE, 'head')
    ofs['ton'] = m.add(W(base[2]), strip, TO, 'head')
    ofs['lip'] = m.add(W(base[3]), [(i * ls + a, i * ls + (a + 1) % ls, ((i + 1) % nl) * ls + (a + 1) % ls, ((i + 1) % nl) * ls + a) for i in range(nl) for a in range(ls)], LP, 'head')
    bv = brow_shape(d)
    bf = [(q * 72 + i * 8 + a, q * 72 + i * 8 + (a + 1) % 8, q * 72 + (i + 1) * 8 + (a + 1) % 8, q * 72 + (i + 1) * 8 + a) for q in range(2) for i in range(8) for a in range(8)]
    ofs['brow'] = m.add(W(bv), bf, BR, 'head')
    B = np.array(m.v)
    chin = np.clip(-sv[:, 1] / r - .35, 0, 1) * np.clip(sv[:, 2] / r + .35, 0, 1)

    def key(name, brow=None, **mk):
        v = B.copy()
        if mk:
            q = mouth_shape(d, **mk)
            for n, x in zip(('ins', 'tee', 'ton', 'lip'), q[:4]):
                v[list(ofs[n])] = W(x)
            o = mk.get('o', 0)
            v[list(head)] = W(sv + np.outer(chin, V(0, -.17 * r * o, .02 * r * o)))
        if brow:
            v[list(ofs['brow'])] = W(brow_shape(d, **brow))
        m.keys[name] = v
    for n, (w, o, rd, te, tn) in VISEMES.items():
        if n != 'X':
            key('v_' + n, w=w, o=o, rnd=rd, teeth=te, tongue=tn)
    key('smile', smile=1., w=1.12)
    key('frown', smile=-.8, w=.92)
    key('jaw', o=.85, w=.82, rnd=.25, teeth=.5, tongue=.4)
    key('stretch', w=1.22, o=.14, teeth=1.2)
    key('snarl', w=1.08, o=.16, teeth=1.3, snarl=1.)
    key('brow_up', dict(up=1))
    key('brow_sad', dict(sad=1))
    key('brow_angry', dict(angry=1))
    key('brow_skew', dict(skew=1))
    return m


def hair_parts(m, d, J, R, spec, hair, flat):
    r, H, C = d['head'], R['head'], J['skull']
    st, hat = hair['style'], spec.get('hat')
    hat = dict(style=hat) if isinstance(hat, str) else hat
    P = lambda x, y, z: C + H @ V(x, y, z) * r
    HB = [{'head': 1.}]
    g = random.Random(st)
    if st != 'none':
        HM = m.mat('hair', lambda: material('hair', hair['color'], .55, 0, dict(bump=.35, scale=26, sheen=.15), flat, rest=True))
        line = {'side': .50, 'long': .47, 'bob': .40, 'spiky': .52, 'mohawk': 9.}.get(st, .54)
        back = {'long': -.6, 'bob': -.75, 'afro': -.6, 'curly': -.6}.get(st, -.62)
        full = {'afro': .34, 'curly': .16, 'long': .10, 'bob': .13}.get(st, .075)
        if st == 'mohawk':
            for i in range(11):
                a = math.radians(-20 + i * 15)
                q = P(0, .98 * math.sin(a + .5), .98 * math.cos(a + .5))
                n = H @ V(0, math.sin(a + .5), math.cos(a + .5))
                m.tube([q - n * .05 * r, q + n * .18 * r, q + n * .42 * r - H @ V(0, 0, .1 * r)], [(.055 * r, .15 * r), (.045 * r, .12 * r), (.005 * r, .02 * r)], HM, HB * 3, 10, H[:, 0])
        else:
            v, f = sphere((0, 0, 0), 1., (1, 1, 1), 112, 72)
            v = np.column_stack([v[:, 0] * .96, v[:, 2] * 1.04, v[:, 1] * .97])
            out = []
            for x, y, z in v:
                a = abs(math.atan2(x, z))                                     # 0 front, pi back
                h = line + (.16 * x / .96 if st == 'side' else 0) - .30 * smooth((a - .75) / .5) * (1 if st != 'bob' else 1.5) + (back - line + .30) * smooth((a - 1.72) / .4)
                c = smooth((y - h) / .17)
                q = .95 + (.05 + full) * c + (.05 * math.sin(9 * a + 5 * y) * c if st in ('curly', 'afro') else 0)
                out.append(C + H @ (V(x, y, z) * q * r))
            m.add(out, [t[::-1] for t in f], HM, 'head')
        if st in ('short', 'spiky', 'side'):
            for i in range({'short': 9, 'spiky': 26, 'side': 9}[st]):
                if st == 'spiky':
                    a, e = i * 2.4, .5 + .95 * (i / 26)
                    n = V(math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e) - .15)
                    q, L = n * 1.0, .36
                    tip = n * (1 + L) + V(0, .10, .02)
                else:
                    x = -.55 + 1.1 * i / 8
                    q = V(x, math.sqrt(max(0, 1 - x * x * .9)) * .80, .60 - .15 * abs(x))
                    q = q / np.linalg.norm(q) * 1.03
                    tip = q + (V(.34, -.05, .16) if st == 'side' else V(.10 * g.uniform(-1, 1), -.10 - .05 * g.random(), .13))
                m.tube([C + H @ q * r, C + H @ (q * .55 + tip * .45 + unit(q) * .07) * r, C + H @ tip * r], [.15 * r, .10 * r, .008 * r], HM, HB * 3, 10)
        if st in ('long', 'bob'):
            Z = 1.55 if st == 'long' else .72
            for i in range(17):
                a = math.radians(68 + 224 * i / 16)
                x, z = math.sin(a), math.cos(a)
                m.tube([P(x * .92, .35, z * .92), P(x * 1.08, 0, z * 1.05), P(x * 1.09, -.45 * Z / 1.2, z * 1.05), P(x * 1.02, -Z * .85, z * .98), P(x * .95, -Z, z * .93)], [.16 * r, .19 * r, .20 * r, .16 * r, .03 * r], HM, HB * 5, 12, H @ V(math.cos(a), 0, -math.sin(a)))
        if st == 'ponytail':
            tie = m.mat('tie2', lambda: material('tie2', hair['color2'], .5, 0, None, flat))
            m.tube([P(0, .50, -.95), P(0, .55, -1.12)], .14 * r, tie, HB * 2, 14)
            m.tube([P(0, .52, -1.02), P(0, .62, -1.35), P(0, .25, -1.62), P(0, -.45, -1.62), P(0, -1.05, -1.45)], [.12 * r, .24 * r, .27 * r, .20 * r, .01 * r], HM, HB * 5, 16, H[:, 0])
        if st == 'bun':
            v, f = sphere(P(0, .98, -.42), .36 * r, (1, 1, .9), 20, 12)
            m.add(v, f, HM, 'head')
        if st in ('curly', 'afro'):
            for i in range(70 if st == 'curly' else 90):
                y = 1 - 1.45 * (i + .5) / 90
                a = i * 2.39996
                q = math.sqrt(max(0, 1 - y * y))
                x, z = q * math.sin(a), q * math.cos(a)
                if z > .3 and y < .52 or y < .0 and z > -.1:
                    continue
                v, f = sphere(P(x * (1 + full * .85), y * (1 + full * .85), z * (1 + full * .85)), (.19 if st == 'curly' else .24) * r, (1, 1, 1), 10, 7)
                m.add(v, f, HM, 'head')
    if hat:
        hs, col = hat['style'], hat.get('color', {'hardhat': '#f0b323', 'chef': '#f4f2ec', 'police': '#1d2a44', 'crown': '#e0ac3a', 'fedora': '#5a4030'}.get(hat['style'], '#c22f2b'))
        HT = m.mat('hat', lambda: material('hat', col, .3 if hs in ('hardhat', 'crown') else .85, float(hs == 'crown'), None if hs in ('hardhat', 'crown') else dict(bump=.2, scale=80), flat, rest=True))
        H2 = m.mat('hat2', lambda: material('hat2', hat.get('color2', shade(col, .55)), .6, 0, None, flat))
        ring = lambda y, rx, rz, n=36, dz=0.: np.array([P(math.cos(a) * rx, y, math.sin(a) * rz + dz) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)])

        def lathe(rows, mt):
            v, f = rings_mesh([ring(y, x, x * 1.02, dz=q) for y, x, q in rows])
            m.add(v, f, mt, 'head')
        if hs in ('cap', 'hardhat', 'police', 'beanie'):
            k = 1.17 if st in ('none', 'short', 'side', 'bun', 'ponytail') else 1.24
            y0 = .36 if hs != 'beanie' else .28
            lathe([(y0, k * .97, 0), *[(y0 + (1.27 - y0) * math.sin(t), k * math.cos(t) + .005, 0) for t in np.linspace(.02, 1.5, 12)]], HT)
            if hs == 'beanie':
                lathe([(.24, k * 1.0, 0), (.25, k * 1.05, 0), (.46, k * 1.05, 0), (.47, k * .99, 0)], H2)
                v, f = sphere(P(0, 1.34, 0), .15 * r, (1, 1, 1), 14, 9)
                m.add(v, f, H2, 'head')
            elif hs == 'hardhat':
                lathe([(.34, k * 1.0, .03), (.33, k * 1.16, .06), (.37, k * 1.17, .06), (.40, k * 1.0, .03)], HT)
                m.tube([P(0, y0 + (1.30 - y0) * math.sin(t), k * 1.02 * math.cos(t)) for t in np.linspace(.15, 2.99, 15)], (.09 * r, .03 * r), HT, HB * 15, 8, H[:, 0])
            else:
                n, v = 15, []
                for a in np.linspace(-1.05, 1.05, n):
                    for q, dy in ((.98, .0), (1.35, -.05), (1.62, -.13)):
                        z = max(q * math.cos(a), math.cos(a) * k)
                        v += [P(math.sin(a) * k * (1 - .06 * (q > 1.5)), y0 + .03 + dy * max(0, math.cos(a)), z if q > 1 else k * math.cos(a)), P(math.sin(a) * k * (1 - .06 * (q > 1.5)), y0 - .01 + dy * max(0, math.cos(a)), z if q > 1 else k * math.cos(a))]
                f = []
                for i in range(n - 1):
                    a, b = i * 6, (i + 1) * 6
                    f += [(a, a + 2, b + 2, b), (a + 2, a + 4, b + 4, b + 2), (a + 1, b + 1, b + 3, a + 3), (a + 3, b + 3, b + 5, a + 5), (a + 4, a + 5, b + 5, b + 4)]
                m.add(v, f, H2 if hs == 'police' else HT, 'head')
                if hs == 'police':
                    lathe([(.36, k, 0), (.37, k * 1.03, 0), (.55, k * 1.03, 0), (.56, k * .99, 0)], H2)
                    lathe([(.72, k * 1.02, 0), (.90, k * 1.20, .02), (1.02, k * 1.12, .02), (1.10, k * .5, 0)], HT)
                    gd = m.mat('gold', lambda: material('gold', '#d9a73a', .3, 1, None, flat))
                    v, f = sphere(P(0, .66, k * 1.02), .11 * r, (1, .5, 1.2), 12, 8)
                    m.add(v, f, gd, 'head')
        elif hs == 'fedora':
            lathe([(.40, 1.10, 0), (.38, 1.62, 0), (.42, 1.70, 0), (.45, 1.62, 0), (.46, 1.12, 0), (.85, 1.06, 0), (1.18, .92, 0), (1.27, .70, 0), (1.18, .3, 0)], HT)
            lathe([(.45, 1.12, 0), (.46, 1.145, 0), (.62, 1.115, 0), (.63, 1.08, 0)], H2)
        elif hs == 'chef':
            lathe([(.42, 1.10, 0), (.44, 1.14, 0), (.85, 1.14, 0), (.92, 1.30, 0), (1.12, 1.46, 0), (1.38, 1.36, 0), (1.55, .95, 0), (1.60, .3, 0)], HT)
        elif hs == 'crown':
            n = 40
            a = np.linspace(0, 2 * math.pi, n, endpoint=False)
            up = np.array([P(1.12 * math.cos(x), .98 + .24 * abs(math.sin(2.5 * x)) ** .6 * 1., 1.12 * math.sin(x)) for x in a])
            v, f = rings_mesh([ring(.52, 1.10, 1.12, n), up, up * 1. + (C - up) * .04, ring(.52, 1.05, 1.07, n)], (False, False))
            m.add(v, f, HT, 'head')
        elif hs == 'party':
            lathe([(.72, .72, 0), (.73, .74, 0), (2.0, .02, 0)], HT)
            v, f = sphere(P(0, 2.02, 0), .13 * r, (1, 1, 1), 12, 8)
            m.add(v, f, H2, 'head')


# ------------------------------------------------------------------ props
def prop_object(pid, kind, flat=False, cache=None):
    from .worlds import M
    V_, F, I, S, mats, names = [], [], [], [], [], []
    for q in PR.P[kind]['shapes']:
        v, f, s = shape_mesh(q)
        o = sum(len(x) for x in V_)
        if q['m'] not in names:
            names.append(q['m'])
            c, r, me, ex = M[q['m']]
            mats.append(material('p_' + q['m'], c, r, me, ex, flat))
        V_.append(v)
        F += [tuple(i + o for i in t) for t in f]
        I += [names.index(q['m'])] * len(f)
        S += list(s) if hasattr(s, '__len__') else [bool(s)] * len(f)
    return make_obj('prop_' + pid, np.concatenate(V_), F, mats, I, np.array(S))


# ------------------------------------------------------------------ animation
def curves(owner, name='act'):
    """F-curve store for an ID, on both the old and the layered action system."""
    ad = owner.animation_data or owner.animation_data_create()
    act = bpy.data.actions.new(name)
    ad.action = act
    if hasattr(act, 'fcurves') and not hasattr(act, 'layers'):
        return act.fcurves
    slot = act.slots.new(owner.id_type, name)
    ad.action_slot = slot
    strip = act.layers.new('l').strips.new(type='KEYFRAME')
    return strip.channelbag(slot, ensure=True).fcurves


def put(fcs, path, index, values, group=None):
    fc = fcs.new(path, index=index)
    n = len(values)
    fc.keyframe_points.add(n)
    co = np.empty(n * 2, 'f')
    co[0::2], co[1::2] = np.arange(1, n + 1), values
    fc.keyframe_points.foreach_set('co', co)
    fc.keyframe_points.foreach_set('interpolation', np.full(n, 1, 'i'))         # linear, one key per frame
    fc.update()


def animate(o, tracks, owner=None):
    fcs = curves(owner or o)
    for path, arr in tracks.items():
        arr = np.asarray(arr, float)
        if arr.ndim == 1:
            put(fcs, path, 0, arr)
        else:
            for i in range(arr.shape[1]):
                put(fcs, path, i, arr[:, i])


def quats(R):
    """Rotation matrices (n,3,3) to continuous quaternions wxyz."""
    m = R
    n = len(m)
    q = np.empty((n, 4))
    t = m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]
    K = np.stack([1 + t, 1 + 2 * m[:, 0, 0] - t, 1 + 2 * m[:, 1, 1] - t, 1 + 2 * m[:, 2, 2] - t], 1)
    b = K.argmax(1)
    s = np.sqrt(np.maximum(K[np.arange(n), b], 1e-12)) * 2
    for i in range(n):
        a, c = m[i], s[i]
        q[i] = [(c / 4, (a[2, 1] - a[1, 2]) / c, (a[0, 2] - a[2, 0]) / c, (a[1, 0] - a[0, 1]) / c),
                ((a[2, 1] - a[1, 2]) / c, c / 4, (a[0, 1] + a[1, 0]) / c, (a[0, 2] + a[2, 0]) / c),
                ((a[0, 2] - a[2, 0]) / c, (a[0, 1] + a[1, 0]) / c, c / 4, (a[1, 2] + a[2, 1]) / c),
                ((a[1, 0] - a[0, 1]) / c, (a[0, 2] + a[2, 0]) / c, (a[1, 2] + a[2, 1]) / c, c / 4)][b[i]]
        if i and q[i] @ q[i - 1] < 0:
            q[i] *= -1
    return q


def perform(ch, act):
    """Bake a performance onto a character's bones and face."""
    M, rest = act['M'], np.array([np.array(ch['arm'].data.bones[b].matrix_local) for b, _ in BONES])
    ix = {b: i for i, (b, _) in enumerate(BONES)}
    fcs = curves(ch['arm'])
    inv = np.linalg.inv
    for i, (b, par) in enumerate(BONES):
        pb = ch['arm'].pose.bones[b]
        pb.rotation_mode = 'QUATERNION'
        if par:
            j = ix[par]
            basis = inv(inv(rest[j]) @ rest[i]) @ inv(M[:, j]) @ M[:, i]
        else:
            basis = inv(rest[i]) @ M[:, i]
        q = quats(basis[:, :3, :3])
        for a in range(4):
            put(fcs, f'pose.bones["{b}"].rotation_quaternion', a, q[:, a])
        if par is None or abs(basis[:, :3, 3]).max() > 1e-4:
            for a in range(3):
                put(fcs, f'pose.bones["{b}"].location', a, basis[:, a, 3])
    keys = ch['face'].data.shape_keys
    fc = curves(keys)
    names = [k.name for k in keys.key_blocks][1:]
    F = act['face']
    talk = np.array([sum(v for k, v in f.items() if k.startswith('v_')) for f in F])
    for n in names:
        v = np.array([f.get(n, 0.) for f in F])
        if n in ('smile', 'frown', 'jaw', 'stretch', 'snarl'):
            v = v * (1 - {'jaw': 1., 'stretch': .7, 'snarl': .6}.get(n, .35) * np.minimum(1, talk))
        if n.startswith('v_'):
            v = v / np.maximum(1, talk)
        put(fc, f'key_blocks["{n}"].value', 0, v)


def place(o, M):
    o.rotation_mode = 'QUATERNION'
    animate(o, {'location': M[:, :3, 3], 'rotation_quaternion': quats(M[:, :3, :3])})


# ------------------------------------------------------------------ light, sky, lens
MOODS = {'neutral': (1., 1., '#fff4e6', 0.), 'happy': (1.15, 1.35, '#fff0d8', .1), 'sad': (.75, .6, '#cfdcf2', -.12), 'suspense': (.8, .35, '#b9cdf0', -.05), 'romantic': (.9, .8, '#ffd2ac', 0.),
         'angry': (.95, .35, '#ffc9a8', -.05), 'scary': (.7, .2, '#a9c4ee', -.1), 'epic': (1.2, .6, '#ffe2bd', .05), 'dreamy': (1., 1.3, '#f2e0ff', .1)}


def lamp(kind, c, power, col, size=1., aim=None, name='light'):
    l = bpy.data.lights.new(name, kind.upper())
    l.energy, l.color = power, lin(col)[:3]
    if kind == 'area':
        l.shape, l.size = 'DISK', size
    elif kind == 'spot':
        l.spot_size, l.spot_blend, l.shadow_soft_size = 2.1, .7, size
    elif kind == 'sun':
        l.angle = size
    else:
        l.shadow_soft_size = size
    o = bpy.data.objects.new(name, l)
    bpy.context.scene.collection.objects.link(o)
    o.location = c
    if aim is not None:
        v = unit(V(*aim) - V(*c))
        o.rotation_mode = 'QUATERNION'
        o.rotation_quaternion = Matrix(limb_frame(v, V(0, .01, 1) if abs(v[2]) < .98 else V(0, 1, 0))[:, [0, 2, 1]].tolist()).to_quaternion() if False else __import__('mathutils').Vector(v).to_track_quat('-Z', 'Y')
    o.visible_camera = False
    return o


def sky(w, mood, full=False):
    sc = bpy.context.scene
    wd = bpy.data.worlds.new('sky')
    sc.world = wd
    wd.use_nodes = True
    N, L = wd.node_tree.nodes, wd.node_tree.links
    bg = next(n for n in N if n.type == 'BACKGROUND')
    if w.indoor:
        bg.inputs[0].default_value, bg.inputs[1].default_value = lin('#8fa0b8' if w.time != 'night' else '#2b3656'), (.22 if w.time != 'night' else .14) * (1 if full else 4.2)
        return
    grey = w.weather in ('rain', 'cloudy', 'snow', 'fog')
    top, mid, low, p = {('day', 0): ('#2f74c9', '#8dbbe8', '#d8e8f5', .95), ('golden', 0): ('#3b5a9a', '#e79a6b', '#ffd9a0', .85), ('night', 0): ('#040914', '#0c1732', '#1d2b4c', .75),
                        ('day', 1): ('#8a99a8', '#a9b6c1', '#c6cfd6', .8), ('golden', 1): ('#7c7885', '#c09a8a', '#dcb79c', .7), ('night', 1): ('#070b14', '#101828', '#1c2639', .7)}[w.time, int(grey)]
    tc, sp, rp = N.new('ShaderNodeTexCoord'), N.new('ShaderNodeSeparateXYZ'), N.new('ShaderNodeValToRGB')
    L.new(tc.outputs['Generated'], sp.inputs[0])
    L.new(sp.outputs['Z'], rp.inputs[0])
    e = rp.color_ramp.elements
    e[0].position, e[0].color, e[1].position, e[1].color = 0., lin(low), .62, lin(top)
    x = e.new(.16)
    x.color = lin(mid)
    last = rp.outputs[0]
    if w.time != 'night' or grey:                                             # soft clouds
        mp, n, r2, mx = N.new('ShaderNodeMapping'), N.new('ShaderNodeTexNoise'), N.new('ShaderNodeValToRGB'), N.new('ShaderNodeMix')
        mp.inputs['Scale'].default_value = (1.4, 1.4, 4.2)
        n.inputs['Scale'].default_value, n.inputs['Detail'].default_value = 1.7, 7
        r2.color_ramp.elements[0].position, r2.color_ramp.elements[1].position = (.50, .72) if not grey else (.30, .8)
        mx.data_type = 'RGBA'
        mx.inputs[7].default_value = lin({'day': '#ffffff', 'golden': '#ffc9a0', 'night': '#2a344d'}[w.time] if not grey else {'day': '#d5dce2', 'golden': '#d8b8a4', 'night': '#1d2536'}[w.time])
        L.new(tc.outputs['Generated'], mp.inputs[0])
        L.new(mp.outputs[0], n.inputs['Vector'])
        L.new(n.outputs[0], r2.inputs[0])
        L.new(r2.outputs[0], mx.inputs[0])
        L.new(last, mx.inputs[6])
        last = mx.outputs[2]
    else:
        vo, lt, ad = N.new('ShaderNodeTexVoronoi'), N.new('ShaderNodeMath'), N.new('ShaderNodeMix')
        vo.inputs['Scale'].default_value = 95
        lt.operation, lt.inputs[1].default_value = 'LESS_THAN', .045
        ad.data_type = 'RGBA'
        ad.inputs[7].default_value = (2.2, 2.3, 2.6, 1)
        L.new(tc.outputs['Generated'], vo.inputs['Vector'])
        L.new(vo.outputs['Distance'], lt.inputs[0])
        L.new(lt.outputs[0], ad.inputs[0])
        L.new(last, ad.inputs[6])
        last = ad.outputs[2]
    L.new(last, bg.inputs[0])
    bg.inputs[1].default_value = p


def light_scene(w, mood, cam, perf):
    """Practical lights of the place, plus a film-style key, fill and rim on the person in the shot."""
    kp, fl, tint, ev = MOODS.get(mood, MOODS['neutral'])
    dim = {'suspense': .55, 'scary': .4, 'sad': .8, 'angry': .8}.get(mood, 1.)
    for l in w.lights:
        lamp(l['kind'], l['c'], l['power'] * (dim if l['role'] in ('ceiling', 'window') else 1.), l['col'], l['size'], l['aim'], 'set')
    grey = w.weather != 'clear'
    if not w.indoor:
        c, pw, d, sz = {'day': ('#fff1dc', 4.2, (.55, .62, -1.), .012), 'golden': ('#ffb066', 3.8, (-.95, .35, -.38), .02), 'night': ('#8fb0ff', .42, (.5, .5, -1.), .02)}[w.time]
        lamp('sun', (0, 0, 20), pw * (.28 if grey else 1), c, sz if not grey else .5, V(0, 0, 20) + V(*d), 'sun')
    ids = list(cam['who'])
    if ids:
        i = perf['n'] // 2
        H = np.mean([perf['actors'][a]['head'][i] for a in ids], 0)
        eye = cam['M'][i][:3, 3]
        v = unit((eye - H) * V(1, 1, 0))
        s = np.cross(UP, v)
        s = s * (1 if s @ V(-.55, -.62, 0) > 0 else -1)
        base = {'day': 34, 'golden': 30, 'night': 24}[w.time] if w.indoor else {'day': 30, 'golden': 34, 'night': 44}[w.time]
        base *= max(1., np.linalg.norm(np.ptp([perf['actors'][a]['head'][i] for a in ids], 0)) / 1.2) if len(ids) > 1 else 1.
        rim = {'day': '#ffffff', 'golden': '#ffc58a', 'night': '#8fb4ff'}[w.time]
        put_ = lambda q: np.minimum(q, V(1e9, 1e9, w.rect[2] - .12)) if w.indoor else q
        lamp('area', put_(H + v * 1.7 + s * 1.5 + UP * .95), base * kp, tint, .9, H, 'key')
        lamp('area', put_(H + v * 1.9 - s * 1.6 + UP * .25), base * .30 * fl, '#cfe0ff' if w.time == 'night' else '#eaf1ff', 1.6, H, 'fill')
        lamp('area', put_(H - v * 1.6 - s * 1.0 + UP * 1.15), base * 1.15, rim, .6, H, 'rim')
    return ev + (.75 if w.time == 'night' and not w.indoor else 0.)


# samples, size against 1080p, motion blur, full light bounces
QUALITY = {'draft': (8, .5, False, False), 'fast': (12, 2 / 3, False, False), 'standard': (14, 1., False, False), 'high': (128, 1., True, True), '4k': (96, 2., True, True)}


def use_gpu():
    """Turn on a graphics card if there is one. Returns the kind, or CPU."""
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
    except KeyError:
        return 'CPU'
    for t in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL'):
        try:
            pr.compute_device_type = t
            pr.get_devices()
        except (TypeError, RuntimeError):
            continue
        ds = [x for x in pr.devices if x.type == t]
        if ds:
            for x in pr.devices:
                x.use = x.type == t
            return t
    return 'CPU'


def set_render(size, fps, quality='standard', ev=0., samples=None):
    sc = bpy.context.scene
    q = QUALITY[quality]
    r = sc.render
    r.engine = 'CYCLES'
    r.resolution_x, r.resolution_y, r.resolution_percentage = size[0], size[1], round(q[1] * 100)
    r.fps = fps
    r.use_persistent_data = True
    r.image_settings.file_format, r.image_settings.color_mode = 'PNG', 'RGB'
    r.image_settings.compression = 15
    r.use_motion_blur, r.motion_blur_shutter = q[2], .5
    c = sc.cycles
    c.samples, c.use_adaptive_sampling, c.adaptive_threshold = samples or q[0], True, .02 if q[3] else .06
    c.use_denoising = True
    for k, v in dict(denoiser='OPENIMAGEDENOISE', denoising_prefilter='FAST', max_bounces=8 if q[3] else 4, diffuse_bounces=3 if q[3] else 1, glossy_bounces=4 if q[3] else 2, transmission_bounces=6 if q[3] else 3, transparent_max_bounces=6,
                     use_light_tree=q[3], use_fast_gi=not q[3], fast_gi_method='REPLACE', ao_bounces_render=1, ao_bounces=1,
                     caustics_reflective=False, caustics_refractive=False, sample_clamp_indirect=4., blur_glossy=1., seed=7, use_animated_seed=False).items():
        if hasattr(c, k):
            setattr(c, k, v)
    if sc.world:
        sc.world.light_settings.distance = 3.
    if use_gpu() != 'CPU':
        c.device = 'GPU'
    v = sc.view_settings
    v.view_transform = 'AgX'
    for look in ('AgX - Medium High Contrast', 'Medium High Contrast'):
        try:
            v.look = look
            break
        except TypeError:
            pass
    v.exposure = .35 + ev
    return sc


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_camera(cam):
    cd = bpy.data.cameras.new('cam')
    o = bpy.data.objects.new('cam', cd)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.scene.camera = o
    cd.sensor_width, cd.sensor_fit, cd.clip_start, cd.clip_end = 36., 'AUTO', .03, 900
    place(o, cam['M'])
    cd.dof.use_dof = True
    cd.dof.aperture_fstop = cam['fstop']
    fcs = curves(cd)
    put(fcs, 'lens', 0, cam['lens'])
    put(fcs, 'dof.focus_distance', 0, cam['focus'])
    return o


def build_shot(d, shot, quality='standard', flat=False, preview=False):
    """The complete Blender scene for one compiled shot."""
    global SKIN_DEPTH
    from .project import FORMATS
    SKIN_DEPTH = QUALITY[quality][3]
    reset()
    w, perf, cam = shot['world'], shot['perf'], shot['camera']
    size, fps = FORMATS[d.get('format', '16:9')], d.get('fps', 24)
    env = build_world(w, perf['dur'], fps, flat, preview)
    chars = {}
    for c, act in perf['actors'].items():
        chars[c] = character(c, d['characters'][c], flat)
        perform(chars[c], act)
    for p, M in perf['props'].items():
        place(prop_object(p, shot['kinds'][p], flat), M)
    for did, ang in perf['doors'].items():
        o = env['doors'][did]
        r = np.zeros((perf['n'], 3))
        r[:, 2] = o['rz'] + ang
        animate(o, {'rotation_euler': r})
    set_camera(cam)
    if w.indoor:                                                              # walls behind the camera give no picture but keep their light
        W, D, H = w.rect
        e = cam['M'][:, :3, 3]
        for n, hid in (('left', (e[:, 0] < -W / 2 + .25).any()), ('right', (e[:, 0] > W / 2 - .25).any()), ('front', (e[:, 1] < -D / 2 + .25).any()), ('back', (e[:, 1] > D / 2 - .25).any())):
            for o in env['walls'].get(n, []) if hid else []:
                o.hide_render = True
            for did, o in env['doors'].items() if hid else []:
                a = w.anchors[did]
                if {'left': a['pos'][0] < -W / 2 + .1, 'right': a['pos'][0] > W / 2 - .1, 'front': a['pos'][1] < -D / 2 + .1, 'back': a['pos'][1] > D / 2 - .1}[n]:
                    o.hide_render = True
    sky(w, shot['mood'], SKIN_DEPTH)
    ev = light_scene(w, shot['mood'], cam, perf)
    sc = set_render(size, fps, quality, ev)
    sc.frame_start, sc.frame_end = 1, perf['n']
    return dict(env=env, chars=chars, scene=sc)


def render_frame(i, path):
    """One still picture. i counts from 0."""
    sc = bpy.context.scene
    sc.frame_set(i + 1)
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def export_glb(path):
    """A light 3D file of the present scene for the phone preview."""
    for o in list(bpy.context.scene.objects):
        if o.type == 'LIGHT' or o.name.startswith('falling') or (o.hide_render and o.type != 'ARMATURE'):
            bpy.data.objects.remove(o)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_cameras=True, export_animations=True, export_animation_mode='SCENE', export_morph_normal=False,
                              export_force_sampling=True, export_frame_range=True, export_apply=False, export_yup=True)
