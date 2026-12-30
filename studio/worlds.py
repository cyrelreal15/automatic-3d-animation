"""Places. Every world is plain data (shapes, materials, lights, named spots), built the same way each time.

Actors use the named spots: chairs to sit on, tables to put things on, doors to open, ladders to climb.
The camera usually looks from -Y towards +Y. Units are metres."""
import math
import random
import numpy as np
from .skeleton import V, rot, body

UP = V(0, 0, 1)

# colour, roughness, metal, extras: tex (pattern), col2, scale, bump, emit, glass
M = {
    'ceramic': ('#f2efe8', .25, 0, {}), 'coffee': ('#2b1408', .15, 0, {}), 'glass': ('#dff1f5', .03, 0, dict(glass=1)),
    'juice': ('#f59a1f', .2, 0, {}), 'water': ('#6fb9dd', .06, 0, dict(glass=.7)), 'blue': ('#2563b8', .4, 0, {}),
    'bread': ('#c98d4b', .85, 0, {}), 'green': ('#4c9a3a', .6, 0, {}), 'red': ('#c22f2b', .4, 0, {}), 'orange': ('#ea7a22', .5, 0, {}),
    'wood': ('#8a5a34', .5, 0, dict(tex='wood', col2='#6a4022', scale=2.2)), 'darkwood': ('#4a2c1a', .42, 0, dict(tex='wood', col2='#2e1a0f', scale=2.2)),
    'lightwood': ('#c79a66', .5, 0, dict(tex='wood', col2='#ad7f4d', scale=2.0)), 'metal': ('#b9bec4', .28, 1, {}), 'black': ('#15161a', .38, 0, {}),
    'steel': ('#6f757c', .45, .9, {}), 'gold': ('#d9a73a', .28, 1, {}), 'leather': ('#5a3a26', .5, 0, {}), 'cover': ('#7a2230', .55, 0, {}),
    'paper': ('#f5f1e4', .9, 0, {}), 'screen': ('#8fd0ff', .3, 0, dict(emit=1.6)), 'lamp': ('#fff1cf', .3, 0, dict(emit=9)), 'cardboard': ('#b98a57', .85, 0, {}),
    'tape': ('#d8c294', .4, 0, {}), 'purple': ('#7a3fa8', .5, 0, {}), 'food': ('#c9822e', .6, 0, dict(tex='noise', col2='#5d8b2e', scale=30)),
    'grass': ('#5c8c3a', .95, 0, dict(tex='noise', col2='#3f6b28', scale=1.3, bump=.5)), 'leaf': ('#3f7a34', .8, 0, dict(tex='noise', col2='#6aa04a', scale=6, bump=.7)),
    'pine': ('#2a5a3a', .85, 0, dict(tex='noise', col2='#3f7a4c', scale=8, bump=.8)), 'bark': ('#5d4431', .95, 0, dict(tex='noise', col2='#3d2b1d', scale=9, bump=.8)),
    'rock': ('#83807a', .9, 0, dict(tex='noise', col2='#5e5b57', scale=1.4, bump=.9)), 'sand': ('#dcc08c', .95, 0, dict(tex='noise', col2='#c9a86e', scale=2.2, bump=.35)),
    'snow': ('#eef3f8', .7, 0, dict(tex='noise', col2='#d5e0ec', scale=.8, bump=.3)), 'dirt': ('#7a5b3e', .95, 0, dict(tex='noise', col2='#5e452e', scale=2, bump=.6)),
    'asphalt': ('#3b3d41', .85, 0, dict(tex='noise', col2='#2f3135', scale=26, bump=.25)), 'concrete': ('#a5a39d', .85, 0, dict(tex='noise', col2='#8f8d87', scale=3, bump=.2)),
    'line': ('#e9e4d2', .7, 0, {}), 'sea': ('#1f7f9c', .08, 0, dict(tex='noise', col2='#2f9db3', scale=1.1, bump=.6)),
    'tile': ('#dfe3e2', .22, 0, dict(tex='tile', col2='#aeb5b4', scale=2.2)), 'checker': ('#efece4', .2, 0, dict(tex='checker', col2='#2c3036', scale=2.)),
    'plank': ('#a87447', .38, 0, dict(tex='plank', col2='#8a5a33', scale=1.)), 'brick': ('#9c4f39', .9, 0, dict(tex='brick', col2='#c9bcae', scale=1.)),
    'carpet': ('#7c3b3b', 1, 0, dict(tex='noise', col2='#6b2f30', scale=60, bump=.3)), 'fabric': ('#466a86', .95, 0, dict(tex='noise', col2='#3c5d77', scale=70, bump=.25)),
    'fabric2': ('#b5563f', .95, 0, dict(tex='noise', col2='#a04932', scale=70, bump=.25)), 'sheet': ('#e8ecf2', .9, 0, {}), 'white': ('#ece9e2', .6, 0, {}),
    'board': ('#24483a', .8, 0, {}), 'window': ('#ffd99a', .3, 0, dict(emit=2.2)), 'winday': ('#cfe8ff', .15, 0, dict(emit=2.6)), 'neon': ('#ff3f8e', .3, 0, dict(emit=6)),
    'neon2': ('#2fe6ff', .3, 0, dict(emit=6)), 'hull': ('#8f99a6', .35, .6, {}), 'crystal': ('#8d6bff', .08, 0, dict(emit=1.3)), 'mushroom': ('#d8455a', .5, 0, {}),
    'glow': ('#7dffcf', .4, 0, dict(emit=4)), 'fire': ('#ff8a2a', .5, 0, dict(emit=14)), 'moon': ('#f4f1dc', .8, 0, dict(emit=3)),
}


class World:
    def __init__(self, name, seed=1):
        self.name, self.r = name, random.Random(f'{name}{seed}')
        self.shapes, self.anchors, self.obstacles, self.tops, self.lights = [], {}, [], [], []
        self.mats = {k: list(v) for k, v in M.items()}
        self.indoor, self.walls, self.sky, self.size = False, [], None, 8
        self.ground = 'plank'

    # ---- shapes
    def colour(self, name, col, rough=.8, **k):
        self.mats[name] = [col, rough, 0, k]
        return name

    def box(self, c, s, m, rz=0., bev=.01, tag=None, inst=None):
        self.shapes.append(dict(k='box', c=list(map(float, c)), s=list(map(float, s)), m=m, rz=rz, bev=bev, tag=tag))

    def cyl(self, c, r, h, m, r2=None, axis='z', seg=24, tag=None):
        self.shapes.append(dict(k='cyl', c=list(map(float, c)), r=r, r2=r if r2 is None else r2, h=h, m=m, axis=axis, seg=seg, tag=tag))

    def ball(self, c, r, m, s=(1, 1, 1), rough=0., seed=0, tag=None):
        self.shapes.append(dict(k='ball', c=list(map(float, c)), r=r, m=m, s=s, rough=rough, seed=seed, tag=tag))

    def text(self, c, size, s, m='line', rz=0.):
        self.shapes.append(dict(k='text', c=list(map(float, c)), size=size, s=s, m=m, rz=rz, tag=None))

    def light(self, kind, c, power, col='#ffffff', size=1., aim=None, role='practical'):
        self.lights.append(dict(kind=kind, c=list(map(float, c)), power=power, col=col, size=size, aim=aim, role=role))

    def block(self, x, y, w, d, top=None):
        """Something people walk around, and can put things on if it has a top."""
        self.obstacles.append((x - w / 2, x + w / 2, y - d / 2, y + d / 2))
        if top:
            self.tops.append((x - w / 2, x + w / 2, y - d / 2, y + d / 2, top))

    def top_at(self, p, below):
        z = 0.
        for x0, x1, y0, y1, t in self.tops:
            if x0 - .02 < p[0] < x1 + .02 and y0 - .02 < p[1] < y1 + .02 and t <= below + .02:
                z = max(z, t)
        return z

    def spot(self, name, taken=()):
        a = self.anchors.get(name)
        if a is None:
            raise ValueError(f'no place called "{name}" in {self.name}. Places: {", ".join(self.anchors)}')
        z = a.get('top', 0.)
        for o in [(0, 0), *a.get('offs', [])]:
            p = V(a['pos'][0] + o[0], a['pos'][1] + o[1], z)
            if all(np.linalg.norm(p[:2] - q[:2]) > .2 or abs(p[2] - q[2]) > .3 for q in taken):
                return p
        return V(a['pos'][0], a['pos'][1], z)

    def mark(self, name, x, y, yaw=0., **k):
        self.anchors[name] = dict(pos=(x, y), yaw=yaw, **k)

    # ---- furniture
    def table(self, x, y, w=1.5, d=.8, h=.74, m='wood', name='table', legs=True):
        self.box((x, y, h - .02), (w, d, .04), m)
        if legs:
            for i in (-1, 1):
                for j in (-1, 1):
                    self.box((x + i * (w / 2 - .06), y + j * (d / 2 - .06), (h - .04) / 2), (.06, .06, h - .04), m)
        self.block(x, y, w, d, h)
        front = y - d / 2 - .36
        self.mark(name, x, y - d * .22, top=h, stand=(x, front), look=h, offs=[(.3, 0), (-.3, 0), (.5, .05), (-.5, .05), (0, d * .3)])

    def chair(self, x, y, yaw=0., m='wood', name='chair', seat=.46, cushion='fabric2'):
        c, s = math.cos(yaw), math.sin(yaw)

        def P(a, b, z):
            return (x + a * c + b * s, y + a * s - b * c, z)              # a: left, b: front
        self.box(P(0, 0, seat - .035), (.44, .44, .04), m, yaw)
        self.box(P(0, 0, seat - .008), (.40, .40, .03), cushion, yaw, .012)
        for a in (-1, 1):
            for b in (-1, 1):
                self.box(P(a * .19, b * .19, (seat - .05) / 2), (.04, .04, seat - .05), m, yaw)
            self.box(P(a * .19, -.21, seat + .22), (.04, .035, .5), m, yaw)
        for z in (.18, .31, .44):
            self.box(P(0, -.21, seat + z), (.36, .02, .06), m, yaw)
        self.block(x, y, .44, .44)
        self.mark(name, x, y, yaw, seat=seat + .007, look=seat)

    def sofa(self, x, y, yaw=0., w=1.9, m='fabric', name='sofa'):
        c, s = math.cos(yaw), math.sin(yaw)
        P = lambda a, b, z: (x + a * c + b * s, y + a * s - b * c, z)
        self.box(P(0, 0, .18), (w, .86, .22), m, yaw, .04)
        n = 2 if w < 2.1 else 3
        for i in range(n):
            a = (i - (n - 1) / 2) * (w - .36) / n
            self.box(P(a, .05, .35), ((w - .4) / n, .70, .16), m, yaw, .05)
            self.box(P(a, -.30, .60), ((w - .4) / n, .2, .44), m, yaw, .07)
            self.mark(f'{name}{i + 1}', *P(a, .06, 0)[:2], yaw, seat=.43, look=.5)
        for a in (-1, 1):
            self.box(P(a * (w / 2 - .1), 0, .40), (.2, .86, .34), m, yaw, .06)
        self.block(x, y, w if abs(c) > .7 else .86, .86 if abs(c) > .7 else w)
        self.anchors[name] = dict(self.anchors[name + '1'])

    def bed(self, x, y, yaw=0., name='bed'):
        """yaw is where the feet point."""
        c, s = math.cos(yaw), math.sin(yaw)
        P = lambda a, b, z: (x + a * c + b * s, y + a * s - b * c, z)
        self.box(P(0, 0, .16), (1.45, 2.08, .24), 'darkwood', yaw)
        self.box(P(0, 0, .37), (1.38, 2.0, .20), 'sheet', yaw, .06)
        self.box(P(0, -1.06, .55), (1.5, .07, .95), 'darkwood', yaw, .03)
        for a in (-.33, .33):
            self.box(P(a, -.76, .52), (.56, .36, .10), 'white', yaw, .045)
        self.box(P(.0, .62, .478), (1.41, .75, .03), 'fabric', yaw, .012)
        w, d = (1.5, 2.1) if abs(c) > .7 else (2.1, 1.5)
        self.block(x, y, w, d)
        self.mark(name, *P(0, .02, 0)[:2], yaw, bed=.47, look=.5)

    def lamp(self, x, y, z=0., h=1.5, power=45):
        self.cyl((x, y, z + .015), .13, .03, 'black')
        self.cyl((x, y, z + h / 2), .012, h, 'metal')
        self.cyl((x, y, z + h), .17, .24, 'lamp', .11)
        self.light('point', (x, y, z + h - .02), power, '#ffcf8f', .10)

    def shelf(self, x, y, w=1., h=1.9, m='wood', things=True):
        for z in np.linspace(.05, h, 5):
            self.box((x, y, z), (w, .3, .03), m)
        for a in (-1, 1):
            self.box((x + a * w / 2, y, h / 2), (.03, .3, h), m)
        if things:
            for z in np.linspace(.05, h, 5)[:-1]:
                t = x - w / 2 + .05
                while t < x + w / 2 - .1:
                    bw, bh = self.r.uniform(.022, .05), self.r.uniform(.2, .33)
                    if self.r.random() < .82:
                        col = self.r.choice(['#7a2230', '#27496d', '#d9a441', '#3f6b4d', '#8b8378', '#c9573f', '#e6ddc9', '#473a5c'])
                        self.box((t + bw / 2, y - .02, z + .015 + bh / 2), (bw * .94, .2, bh), self.colour('book' + col[1:], col), bev=.003)
                    else:
                        bw = .09
                    t += bw + .003
        self.block(x, y, w, .3)

    def desk(self, x, y, yaw=0., name='desk', computer=True):
        """yaw: the way the person using it faces."""
        B = body(yaw)
        P = lambda a, b, z: tuple(V(x, y, 0) + B @ V(a, 0, b) + V(0, 0, z))
        self.box(P(0, 0, .72), (1.4, .68, .035), 'lightwood', yaw)
        for a in (-1, 1):
            self.box(P(a * .66, 0, .35), (.04, .62, .70), 'white', yaw)
        w, d = (1.4, .68) if abs(math.cos(yaw)) > .7 else (.68, 1.4)
        self.block(x, y, w, d, .7375)
        q = P(0, -.12, 0)
        self.mark(name, q[0], q[1], yaw, top=.7375, faces=yaw, stand=P(0, -.75, 0)[:2], look=.8, offs=[tuple((B @ V(a, 0, b))[:2]) for a, b in ((-.4, .0), (.42, .0), (-.5, .18))])
        if computer:
            self.box(P(0, .20, .755), (.24, .16, .02), 'black', yaw)
            self.box(P(0, .24, .87), (.04, .03, .22), 'black', yaw)
            self.box(P(0, .22, 1.06), (.62, .03, .37), 'black', yaw, .008)
            self.box(P(0, .203, 1.06), (.59, .003, .34), 'screen', yaw, 0)
            self.box(P(0, -.14, .748), (.42, .13, .018), 'steel', yaw, .005)
            for i in range(4):
                self.box(P(0, -.14 + (i - 1.5) * .028, .7605), (.38, .021, .008), 'black', yaw, .002)
            self.anchors[name]['keys'] = P(0, -.14, .765)

    def door(self, name, x, y, axis='x', width=.92, height=2.05, m='darkwood', inward=(0, -1, 0), out='winday', swing=None):
        """A door in a wall running along x or y; it opens into the room. x, y is the middle."""
        al = V(1, 0, 0) if axis == 'x' else V(0, 1, 0)
        n = V(*inward)
        hinge = V(x, y, 0) - al * width / 2
        sw = float(np.sign(np.cross(al, n)[2])) if swing is None else swing
        # local shape: the leaf runs from the hinge along `al`
        self.anchors[name] = dict(pos=(x, y), yaw=0, hinge=tuple(hinge), along=tuple(al), inward=tuple(n), swing=sw, width=width, height=height, look=1.2,
                                  stand=tuple((V(x, y, 0) + n * .6)[:2]), top=1.)
        for i in (-1, 1):
            c = V(x, y, height / 2) + al * i * (width / 2 + .045)
            self.box(c, (.09, .16, height) if axis == 'x' else (.16, .09, height), 'white', tag='wall:' + name)
        self.box(V(x, y, height + .045), (width + .18, .16, .09) if axis == 'x' else (.16, width + .18, .09), 'white')
        rz = 0. if axis == 'x' else math.pi / 2
        self.shapes.append(dict(k='door', id=name, hinge=list(hinge), rz=rz, w=width, h=height, m=m, side=float(np.sign(rot(UP, -rz) @ n @ V(0, 1, 0))), tag=None))
        self.box(V(x, y, height / 2) - n * .9, (3.2, .02, height + 1) if axis == 'x' else (.02, 3.2, height + 1), out, bev=0)

    def handle(self, did, ang):
        a = self.anchors[did]
        R = rot(UP, ang)
        return V(*a['hinge']) + R @ (V(*a['along']) * (a['width'] - .11) + V(*a['inward']) * .075) + V(0, 0, 1.0)

    def ladder(self, x, y, yaw=0., rungs=11, gap=.29, name='ladder'):
        """yaw: the way the climber faces."""
        B = body(yaw)
        for i in (-1, 1):
            self.cyl(V(x, y, rungs * gap / 2 + .1) + B @ V(i * .235, 0, 0), .024, rungs * gap + .3, 'steel', seg=12)
        for i in range(1, rungs + 1):
            self.shapes.append(dict(k='rod', a=list(V(x, y, i * gap) + B @ V(-.235, 0, 0)), b=list(V(x, y, i * gap) + B @ V(.235, 0, 0)), r=.017, m='steel', tag=None))
        self.mark(name, x, y, yaw, ladder=rungs, rung=gap, look=1.5)

    def window(self, x, y, axis='x', w=1.3, h=1.2, z=1.55, night=False, n=(0, -1, 0)):
        N = V(*n)
        al = V(1, 0, 0) if axis == 'x' else V(0, 1, 0)
        S = lambda a, t, b: (a, t, b) if axis == 'x' else (t, a, b)
        c = V(x, y, z) + N * .012
        self.box(c, S(w, .02, h), 'nightglass' if night else 'winday', bev=0)
        for i in (-1, 0, 1):
            self.box(c + al * i * w / 2 + N * .02, S(.05, .05, h + .05), 'white')
        for j in (-1, 0, 1):
            self.box(c + UP * j * h / 2 + N * .02, S(w + .05, .05, .05), 'white')
        for i in (-1, 1):
            for q in range(5):
                self.cyl(c + al * i * (w / 2 + .20 - q * .055) + N * .09 + UP * -.05, .036, h + .35, 'curtain', seg=10)
        self.light('area', c + N * .12, (9 if night else 150) * w * h, '#6f8fd0' if night else '#dcebff', w, aim=list(c + N * 3 - UP * 1.0), role='window')

    def picture(self, x, y, z=1.6, w=.7, h=.5, axis='x', n=-1, col=None):
        c = col or self.r.choice(['#c9573f', '#27496d', '#d9a441', '#5f8f7a'])
        S = lambda a, t, b: (a, t, b) if axis == 'x' else (t, a, b)
        N = V(0, n, 0) if axis == 'x' else V(n, 0, 0)
        self.box(V(x, y, z) + N * .02, S(w, .03, h), 'black')
        self.box(V(x, y, z) + N * .038, S(w - .07, .006, h - .07), 'white', bev=0)
        self.ball(V(x, y, z) + N * .038, .12, self.colour('art' + c[1:], c), S(1.3, .06, 1))

    def plant(self, x, y, s=1.):
        self.cyl((x, y, .14 * s), .12 * s, .28 * s, 'orange', .15 * s)
        for i in range(11):
            a, e = i * 2.4, .35 + .5 * self.r.random()
            v = V(math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))
            self.shapes.append(dict(k='leaf', a=[x, y, .28 * s], v=list(v), L=.55 * s * self.r.uniform(.8, 1.2), w=.09 * s, m='leaf', tag=None))

    # ---- shells
    def room(self, w=6., d=5., h=2.8, wall='#c9b79c', floor='plank', trim='white', night=False):
        self.indoor, self.size, self.ground, self.rect = True, max(w, d), floor, (w, d, h)
        self.colour('nightglass', '#16233f', .1, emit=.25)
        self.mats.setdefault('curtain', ['#a34a3c', .95, 0, {}])
        self.colour('wallpaint', wall, .9, tex='noise', col2=wall, scale=40, bump=.05)
        self.box((0, 0, -.05), (w + 9, d + 9, .1), floor, bev=0)            # runs on past the walls that the camera may remove
        self.box((0, 0, h + .04), (w, d, .08), 'white', bev=0, tag='wall:top')
        for t, c, s in (('back', (0, d / 2 + .05, h / 2), (w + .2, .1, h)), ('front', (0, -d / 2 - .01, h / 2), (w + .2, .02, h)),
                        ('left', (-w / 2 - .01, 0, h / 2), (.02, d, h)), ('right', (w / 2 + .01, 0, h / 2), (.02, d, h))):
            self.box(c, s, 'wallpaint', bev=0, tag='wall:' + t)
        for c, s in (((0, d / 2 - .01, .06), (w, .02, .12)), ((-w / 2 + .01, 0, .06), (.02, d, .12)), ((w / 2 - .01, 0, .06), (.02, d, .12))):
            self.box(c, s, trim, bev=.004)
        self.light('area', (0, -d * .1, h - .06), 60 if night else 85, '#ffd9ad' if night else '#fff2e0', min(w, d) * .55, aim=[0, -d * .1, 0], role='ceiling')

    def tree(self, x, y, s=1., kind='leaf'):
        r = self.r
        if kind == 'pine':
            self.cyl((x, y, .5 * s), .13 * s, 1. * s, 'bark', .10 * s, seg=10)
            for i in range(5):
                self.cyl((x, y, (1.1 + i * .72) * s), (1.25 - i * .22) * s, 1.15 * s, 'pine', .03, seg=14)
        elif kind == 'palm':
            top = V(x + .5 * s, y, 3.9 * s)
            for i in range(7):
                q = i / 7
                self.cyl((x + .5 * s * q * q, y, (q + .07) * 3.9 * s), (.14 - .05 * q) * s, .62 * s, 'bark', (.12 - .05 * q) * s, seg=10)
            for i in range(11):
                a = i * 2 * math.pi / 11 + r.random() * .3
                self.shapes.append(dict(k='leaf', a=list(top), v=[math.cos(a), math.sin(a), .42], L=2.1 * s, w=.30 * s, m='leaf', tag=None))
        else:
            self.cyl((x, y, 1.0 * s), .17 * s, 2.0 * s, 'bark', .11 * s, seg=10)
            for i in range(6):
                a = i * 1.05
                q = .62 if i else 0
                self.ball((x + q * s * math.cos(a), y + q * s * math.sin(a), (2.5 + .28 * r.random() + (.45 if not i else 0)) * s), (.78 + .15 * r.random()) * s, 'leaf', (1, 1, .85), .16, r.randrange(999))
        self.obstacles.append((x - .2 * s, x + .2 * s, y - .2 * s, y + .2 * s))

    def rock(self, x, y, s=.5, m='rock'):
        self.ball((x, y, s * .22), s, m, (1, .85, .62), .22, self.r.randrange(999))
        self.block(x, y, s * 1.5, s * 1.3)

    def hills(self, m='grass', far=60, h=9, n=11, back=True, snow=False):
        for i in range(n):
            a = math.pi * (.08 + .84 * i / (n - 1)) if back else 2 * math.pi * i / n
            q = far * self.r.uniform(.85, 1.25)
            self.ball((math.cos(a) * q, math.sin(a) * q, -h * .25), h * self.r.uniform(.9, 1.6), m, (1.9, 1.3, 1), .10, self.r.randrange(999))

    def house(self, x, y, w=5., d=4., h=2.8, col='#d8c3a0', roof='#8c3b2e', face=-1, night=False, floors=1):
        m, r = self.colour('hw' + col[1:], col, .9), self.colour('hr' + roof[1:], roof, .8)
        H = h * floors
        self.box((x, y, H / 2), (w, d, H), m, bev=.02)
        self.shapes.append(dict(k='roof', c=[x, y, H], w=w + .7, d=d + .8, h=1.5, m=r, tag=None))
        f = y + face * d / 2
        for fl in range(floors):
            for i in (-1, 1):
                c = V(x + i * w * .29, f + face * .02, fl * h + 1.55)
                self.box(c, (1.0, .04, 1.05), 'window' if night else 'nightpane', bev=0)
                self.box(c + V(0, face * .02, 0), (.05, .05, 1.05), 'white')
                self.box(c + V(0, face * .02, 0), (1.0, .05, .05), 'white')
                self.box(c - V(0, -face * .05, .58), (1.2, .16, .07), 'white')
        self.box((x, f + face * .03, 1.03), (.95, .06, 2.06), 'darkwood')
        self.ball((x + .35, f + face * .09, 1.0), .035, 'gold')
        self.box((x, f + face * .5, .06), (1.5, 1., .12), 'concrete')
        self.obstacles.append((x - w / 2, x + w / 2, y - d / 2, y + d / 2))

    def tower(self, x, y, w, d, h, col, night, face=-1):
        m = self.colour('tw' + col[1:], col, .7)
        self.box((x, y, h / 2), (w, d, h), m, bev=0)
        nx = max(2, int(w / 1.5))
        for fl in range(int(h / 3)):
            for i in range(nx):
                lit = self.r.random() < (.55 if night else 0)
                self.box((x + (i - (nx - 1) / 2) * w / nx, y + face * (d / 2 + .01), fl * 3 + 1.9), (w / nx * .62, .04, 1.6), 'window' if lit else 'nightpane', bev=0)
        self.obstacles.append((x - w / 2, x + w / 2, y - d / 2, y + d / 2))

    def street_lamp(self, x, y, on, side=1):
        self.cyl((x, y, 2.3), .05, 4.6, 'steel', .035, seg=10)
        self.box((x, y - side * .35, 4.6), (.12, .8, .06), 'steel')
        self.box((x, y - side * .65, 4.555), (.16, .34, .03), 'lamp' if on else 'white')
        if on:
            self.light('spot', (x, y - side * .65, 4.5), 520, '#ffc47a', .15, aim=[x, y - side * .8, 0])

    def car(self, x, y, col='#b8322a', yaw=0.):
        m = self.colour('car' + col[1:], col, .22)
        c, s = math.cos(yaw), math.sin(yaw)
        P = lambda a, b, z: (x + a * c - b * s, y + a * s + b * c, z)
        self.box(P(0, 0, .55), (4.1, 1.7, .55), m, yaw, .14)
        self.box(P(-.15, 0, 1.05), (2.2, 1.5, .62), 'nightpane', yaw, .18)
        self.box(P(-.15, 0, 1.34), (1.7, 1.42, .08), m, yaw, .03)
        for a in (-1.3, 1.3):
            for b in (-.8, .8):
                self.shapes.append(dict(k='rod', a=list(P(a, b - .1, .33)), b=list(P(a, b + .1, .33)), r=.33, m='black', tag=None))
                self.shapes.append(dict(k='rod', a=list(P(a, b - .108, .33)), b=list(P(a, b + .108, .33)), r=.18, m='metal', tag=None))
        for b in (-.6, .6):
            self.box(P(2.05, b, .62), (.04, .32, .14), 'lamp', yaw)
            self.box(P(-2.05, b, .62), (.04, .32, .14), 'red', yaw)
        w, d = (4.1, 1.7) if abs(c) > .7 else (1.7, 4.1)
        self.block(x, y, w, d)

    def flat(self, m, size=160):
        self.ground, self.size = m, 30
        self.box((0, 0, -.25), (size, size, .5), m, bev=0)


# ------------------------------------------------------------------ the places
def living_room(w, night):
    w.mats['curtain'] = ['#6d7f5a', .95, 0, {}]
    w.room(6.4, 5.4, 2.8, '#b9a58a', 'plank', night=night)
    w.box((0, .55, .008), (3.2, 2.1, .016), 'carpet', bev=.004)
    w.sofa(0, 1.75, 0, 2.2, name='sofa')
    w.table(0, .62, 1.15, .6, .42, 'darkwood', 'coffee_table')
    w.chair(-2.1, .7, math.radians(62), name='chair')
    w.shelf(-2.3, 2.5, 1.3)
    w.lamp(1.65, 2.1)
    w.window(3.2, .6, 'y', 1.5, 1.35, 1.5, night, (-1, 0, 0))
    w.picture(.0, 2.7, 1.75, 1.0, .65)
    w.plant(2.7, 2.3, 1.15)
    w.door('door', -3.2, -.9, 'y', inward=(1, 0, 0), out='nightglass' if night else 'winday')


def bedroom(w, night):
    w.mats['curtain'] = ['#4a5a8c', .95, 0, {}]
    w.room(5.4, 4.8, 2.7, '#8fa3b5', 'plank', night=night)
    w.bed(.9, 1.25, 0)
    w.box((2.05, 2.05, .27), (.45, .42, .54), 'darkwood')
    w.tops.append((1.82, 2.28, 1.84, 2.26, .54))
    w.mark('nightstand', 2.05, 2.0, top=.54, look=.6, stand=(2.05, 1.3))
    w.lamp(2.12, 2.12, .54, .42, 26)
    w.window(-1.4, 2.4, 'x', 1.4, 1.3, 1.5, night)
    w.shelf(-2.3, 2.2, .7, 1.5)
    w.box((-.9, -.1, .008), (1.8, 1.5, .016), 'carpet', bev=.004)
    w.picture(.9, 2.4, 1.75, .8, .5)
    w.door('door', -2.7, .2, 'y', inward=(1, 0, 0), out='nightglass' if night else 'white')


def kitchen(w, night):
    w.mats['curtain'] = ['#d9a441', .95, 0, {}]
    w.room(5.8, 4.8, 2.7, '#d6cdb8', 'checker', night=night)
    cab = w.colour('cab', '#3f6674', .5)
    w.box((.4, 2.1, .44), (3.6, .6, .88), cab)
    w.box((.4, 2.08, .9), (3.66, .66, .04), 'darkwood')
    for i in range(6):
        w.box((-1.1 + i * .6, 1.785, .44), (.54, .02, .74), cab, bev=.012)
        w.box((-.95 + i * .6, 1.765, .7), (.12, .02, .015), 'metal')
    w.box((-.55, 2.24, 1.85), (1.5, .32, .7), cab)
    w.box((1.75, 2.24, 1.85), (.8, .32, .7), cab)
    w.block(.4, 2.1, 3.66, .66, .92)
    w.mark('counter', .0, 1.98, math.pi, top=.92, look=.95, stand=(0, 1.35), offs=[(.4, 0), (-.5, 0)])
    w.box((-2.35, 2.0, .95), (.75, .72, 1.9), 'metal', bev=.03)
    w.block(-2.35, 2.0, .75, .72)
    w.box((-2.1, 1.62, 1.2), (.03, .04, .5), 'steel')
    w.cyl((1.75, 2.1, 1.0), .15, .16, 'steel')
    w.window(.75, 2.4, 'x', .95, .9, 1.65, night)
    w.table(.2, .15, 1.4, .8, .74, 'lightwood', 'table')
    w.chair(-.95, .15, math.pi / 2, name='chair1')
    w.chair(1.35, .15, -math.pi / 2, name='chair2')
    w.cyl((.2, .1, 2.35), .012, .75, 'black', seg=8)
    w.cyl((.2, .1, 1.95), .22, .16, 'black', .06)
    w.light('point', (.2, .1, 1.82), 38, '#ffd29a', .08)


def office(w, night):
    w.room(7., 5.4, 2.9, '#b8c0c6', 'carpet', night=night)
    w.mats['carpet'][0], w.mats['carpet'][3]['col2'] = '#4b5966', '#434f5b'
    w.mats['curtain'] = ['#8a9199', .9, 0, {}]
    w.desk(.0, 1.2, 0, 'desk')
    w.chair(.0, 1.98, 0, 'black', 'office_chair', .47, 'black')
    w.desk(-2.4, .3, math.pi / 2 * -1, 'desk2')
    w.window(-1.4, 2.7, 'x', 1.8, 1.4, 1.6, night)
    w.window(1.4, 2.7, 'x', 1.8, 1.4, 1.6, night)
    w.shelf(3.0, 2.5, .8)
    w.plant(2.9, .8, 1.3)
    w.chair(.3, .15, math.pi, 'black', 'visitor_chair', .45, 'black')
    w.door('door', 3.5, -.9, 'y', inward=(-1, 0, 0), out='white')


def classroom(w, night):
    w.mats['curtain'] = ['#d8d2b8', .95, 0, {}]
    w.room(8., 7., 3., '#d8cfae', 'plank', night=night)
    w.box((0, 3.46, 1.65), (3.6, .04, 1.3), 'board')
    w.box((0, 3.44, .98), (3.7, .09, .05), 'wood')
    w.text((-1.45, 3.43, 1.95), .24, "Today's question")
    w.text((-1.45, 3.43, 1.5), .17, 'What would you do?')
    w.mark('board', 0, 3.3, top=1.5, look=1.6, stand=(0, 2.9))
    w.desk(2.2, 2.2, 0, 'teacher_desk', False)
    n = 0
    for r in range(2):
        for c in (-1.7, 0, 1.7):
            n += 1
            w.table(c, .55 - r * 1.75, .8, .5, .70, 'lightwood', f'desk{n}')
            w.chair(c, -.02 - r * 1.75, math.pi, 'lightwood', f'seat{n}', .43, 'lightwood')
    for y in (-1.3, 1.):
        w.window(-4., y, 'y', 1.6, 1.4, 1.6, night, (1, 0, 0))
    w.door('door', 4., 1.6, 'y', inward=(-1, 0, 0), out='white')


def restaurant(w, night):
    w.mats['curtain'] = ['#5c1f24', .95, 0, {}]
    w.room(7., 5.6, 2.9, '#7a3b34', 'plank', night=night)
    for i, (x, y) in enumerate(((0, .4), (-2.2, 1.5), (2.2, 1.5))):
        w.cyl((x, y, .73), .45, .035, 'sheet', seg=40)
        w.cyl((x, y, .36), .04, .72, 'black')
        w.cyl((x, y, .015), .24, .03, 'black')
        w.block(x, y, .8, .8, .7475)
        w.mark(f'table{i + 1}', x, y - .12, top=.7475, look=.8, stand=(x, y - .75), offs=[(.2, .1), (-.2, .1), (0, .3)])
        w.chair(x - .82, y, math.pi / 2, 'darkwood', f'chair{i * 2 + 1}')
        w.chair(x + .82, y, -math.pi / 2, 'darkwood', f'chair{i * 2 + 2}')
        w.cyl((x, y + .1, .80), .018, .10, 'paper')
        w.ball((x, y + .1, .865), .012, 'fire', (1, 1, 1.8))
        w.light('point', (x, y + .1, .95), 7, '#ffae5c', .03)
        w.cyl((x, y, 2.05), .16, .2, 'lamp', .10)
        w.light('point', (x, y, 1.9), 26, '#ffc98a', .1)
    w.anchors['table'] = w.anchors['table1']
    w.window(0, 2.8, 'x', 2.0, 1.4, 1.6, night)
    w.picture(-2.6, 2.8)
    w.picture(2.6, 2.8)
    w.door('door', -3.5, -1., 'y', inward=(1, 0, 0), out='nightglass')


def shop(w, night):
    w.mats['curtain'] = ['#3c7a5a', .95, 0, {}]
    w.room(6.4, 5., 2.9, '#cfd8cf', 'tile', night=night)
    for x in (-2.2, -.8, .6):
        w.shelf(x, 2.3, 1.3, 2.)
    w.box((1.9, .6, .48), (.6, 1.8, .96), 'lightwood')
    w.block(1.9, .6, .6, 1.8, .98)
    w.box((1.9, .6, .97), (.66, 1.86, .03), 'darkwood')
    w.box((1.9, 1.1, 1.1), (.3, .32, .22), 'black')
    w.mark('counter', 1.82, .3, top=.985, look=1., stand=(1.2, .3), offs=[(0, .3), (0, -.3)])
    w.window(-3.2, -.2, 'y', 1.8, 1.5, 1.5, night, (1, 0, 0))
    w.text((-.6, 2.44, 2.35), .3, 'CORNER SHOP', 'red')
    w.door('door', 3.2, -1.2, 'y', inward=(-1, 0, 0), out='nightglass')


def workshop(w, night):
    w.mats['curtain'] = ['#5a5a5a', .95, 0, {}]
    w.room(6.4, 5.2, 3.6, '#8b7f70', 'concrete', night=night)
    w.table(-.3, 1.1, 2.0, .8, .88, 'wood', 'bench')
    w.shelf(-2.4, 2.35, 1.2, 1.9, 'steel')
    w.ladder(1.9, 2.3, math.pi, 11)
    for i in range(4):
        w.box((2.6, .2 - i * .02, .2 + i * .4), (.6 - i * .05, .5, .38), 'cardboard', .08 * i)
    w.block(2.6, .2, .65, .55)
    w.window(-.4, 2.6, 'x', 1.3, 1., 2., night)
    w.cyl((-.3, .9, 2.2), .28, .18, 'steel', .08)
    w.light('point', (-.3, .9, 2.05), 60, '#ffd9a6', .1)
    w.door('door', -3.2, -.7, 'y', inward=(1, 0, 0), out='nightglass')


def street(w, night):
    w.flat('asphalt')
    w.colour('nightpane', '#26343f', .12)
    w.box((0, 4.3, .06), (90, 3., .12), 'concrete', bev=0)
    w.box((0, -5.6, .06), (90, 3., .12), 'concrete', bev=0)
    for i in range(-10, 11):
        w.box((i * 3.4, -.6, .004), (1.6, .13, .008), 'line', bev=0)
    cols = ['#d8c3a0', '#b8d0cf', '#d9a98c', '#c5c9a4', '#cbb3c9']
    roofs = ['#8c3b2e', '#4a5560', '#6b4a35']
    for i in range(-3, 4):
        w.house(i * 7.2 + 1.5, 9., 5.4, 4.6, 2.9, cols[(i + 3) % 5], roofs[(i + 3) % 3], night=night, floors=1 + (i % 2 == 0))
    for i in (-2, -1, 1, 2):
        w.tree(i * 7.2 - 2.1, 5.2, 1.15)
    for i in (-1.5, -.5, .5, 1.5):
        w.street_lamp(i * 9, 3.3, night)
    w.car(6.2, 1.6, '#27496d')
    w.car(-8.5, 1.6, '#b8322a')
    w.mark('door', 1.5, 6.2, look=1.2, stand=(1.5, 5.6))
    w.mark('bench', -2.6, 4.7, 0, seat=.45, look=.5)
    w.box((-2.6, 4.7, .42), (1.5, .42, .05), 'wood')
    w.box((-2.6, 4.92, .72), (1.5, .04, .38), 'wood')
    for a in (-.6, .6):
        w.box((-2.6 + a, 4.7, .2), (.05, .4, .4), 'steel')
    w.block(-2.6, 4.7, 1.5, .45)


def city(w, night):
    w.flat('asphalt')
    w.colour('nightpane', '#2b3b49', .08)
    w.box((0, 5.5, .06), (120, 4., .12), 'concrete', bev=0)
    for i in range(-14, 15):
        w.box((i * 3.4, -.8, .004), (1.7, .14, .008), 'line', bev=0)
    cols = ['#6f7a86', '#8c7f73', '#59636e', '#a3988a', '#4f5a66', '#7d8791']
    x = -46.
    while x < 46:
        ww = w.r.uniform(7, 11)
        w.tower(x + ww / 2, 13., ww, 9., w.r.uniform(15, 42), w.r.choice(cols), night)
        x += ww + .7
    for i, (x, t, m) in enumerate(((-4., 'HOTEL', 'neon'), (6.5, 'CAFE', 'neon2'), (-14, 'CINEMA', 'neon2'))):
        w.box((x, 8.3, 3.4), (len(t) * .62 + .5, .2, 1.), 'black')
        w.text((x - len(t) * .27, 8.18, 3.12), .8, t, m)
        if night:
            w.light('area', (x, 7.9, 3.2), 130, '#ff5fa0' if m == 'neon' else '#4fe6ff', 1.6, aim=[x, 4, 0])
    for i in range(-3, 4):
        w.street_lamp(i * 8, 3.7, night)
    w.car(5.5, 1.5, '#e0b02c')
    w.car(-6.5, 1.5, '#d9dde0')


def house(w, night):
    w.flat('grass')
    w.colour('nightpane', '#26343f', .12)
    w.house(0, 6.5, 7.4, 5., 2.9, '#e3d2b0', '#7d3a30', night=night, floors=2)
    w.box((0, 1., .01), (1.4, 6., .02), 'concrete', bev=0)
    for i in range(-14, 15):
        if abs(i) > 1:
            w.box((i * .42, -2.6, .42), (.09, .03, .84), 'white')
    for x in (-3.3, 3.3):
        w.box((x, -2.58, .3), (5., .03, .06), 'white')
        w.box((x, -2.58, .62), (5., .03, .06), 'white')
    w.tree(-5.2, 3.4, 1.4)
    w.tree(5.6, 4.4, 1.2)
    w.hills('grass', 55, 7)
    w.mark('door', 0, 3.95, look=1.2, stand=(0, 3.1))


def forest(w, night):
    w.flat('dirt')
    for _ in range(70):
        a, q = w.r.uniform(0, 6.283), w.r.uniform(4.6, 30)
        x, y = math.cos(a) * q, math.sin(a) * q
        if y < -3 and abs(x) < 5:
            continue
        w.tree(x, y, w.r.uniform(1.1, 2.), w.r.choice(['leaf', 'pine', 'pine']))
    for _ in range(12):
        a, q = w.r.uniform(.2, 2.9), w.r.uniform(2.8, 8)
        w.rock(math.cos(a) * q, math.sin(a) * q, w.r.uniform(.2, .6))
    w.shapes.append(dict(k='tufts', n=1500, r=12, hole=.8, m='grass', h=.17, seed=3, tag=None))
    w.shapes.append(dict(k='rod', a=[-2.5, 2.1, .2], b=[-1.0, 1.7, .2], r=.2, m='bark', tag=None))
    w.mark('log', -1.75, 1.9, 0, seat=.40, look=.5)
    w.block(-1.75, 1.9, 1.5, .4)


def mountain(w, night):
    w.flat('snow')
    for i in range(9):
        a = math.pi * (.1 + .8 * i / 8)
        q, h = w.r.uniform(60, 95), w.r.uniform(26, 48)
        w.shapes.append(dict(k='peak', c=[math.cos(a) * q, math.sin(a) * q, -2], r=h * .95, h=h, m='rock', cap='snow', seed=i, tag=None))
    for _ in range(26):
        a, q = w.r.uniform(.1, 3.), w.r.uniform(7, 32)
        w.tree(math.cos(a) * q, math.sin(a) * q, w.r.uniform(1.1, 1.9), 'pine')
    for x, y, s in ((-2.6, 2.2, .8), (3., 3.1, 1.1), (4.2, 1.4, .5)):
        w.rock(x, y, s)


def beach(w, night):
    w.flat('sand')
    w.box((0, 68, .01), (260, 120, .06), 'sea', bev=0)
    for i in range(3):
        w.box((0, 8. - i * .55, .02), (200, .22, .035), 'line', bev=.01)
    w.tree(-3.6, 2.6, 1.05, 'palm')
    w.tree(4.6, 3.4, 1.2, 'palm')
    w.tree(6.4, 1.6, .9, 'palm')
    w.rock(-5.6, 5., .8)
    w.cyl((2.1, 2.0, 1.05), .02, 2.1, 'metal', seg=10)
    w.cyl((2.1, 2.0, 2.0), 1.15, .4, 'fabric2', .02, seg=16)
    w.box((1.7, 1.7, .012), (.9, 1.8, .024), 'fabric', .1)
    w.hills('leaf', 110, 10, 5)


def park(w, night):
    w.flat('grass')
    w.box((0, 0, .008), (60, 2.2, .016), 'dirt', bev=0)
    for x, y, s in ((-4.6, 4, 1.4), (4.9, 5, 1.6), (-9, 7, 1.7), (9.5, 6.5, 1.5), (0.6, 10, 1.7), (-14, 11, 1.8), (15, 11, 1.9)):
        w.tree(x, y, s)
    w.box((0, 2., .43), (1.8, .45, .05), 'wood')
    w.box((0, 2.24, .75), (1.8, .04, .36), 'wood')
    for a in (-.75, .75):
        w.box((a, 2., .2), (.06, .42, .42), 'black')
    w.block(0, 2., 1.8, .5)
    w.mark('bench', -.42, 2., 0, seat=.455, look=.5)
    w.mark('bench1', -.42, 2., 0, seat=.455, look=.5)
    w.mark('bench2', .42, 2., 0, seat=.455, look=.5)
    w.street_lamp(-2.2, 2.6, night)
    w.hills('grass', 60, 7)
    w.shapes.append(dict(k='tufts', n=900, r=11, hole=0, band=1.2, m='grass', h=.10, seed=5, tag=None))


def fantasy(w, night):
    w.flat('grass')
    w.mats['grass'][0], w.mats['grass'][3] = '#3f7a6b', dict(tex='noise', col2='#2a5a5c', scale=1.3, bump=.5)
    for x, y, s in ((-3.2, 3.6, 1.5), (3.6, 4.2, 2.), (-6.5, 7, 2.6), (7.5, 8, 3.), (1.2, 9, 2.3)):
        w.cyl((x, y, .75 * s), .20 * s, 1.5 * s, 'white', .13 * s)
        w.ball((x, y, 1.5 * s), .95 * s, 'mushroom', (1, 1, .62))
        for i in range(7):
            a = i * .9
            w.ball((x + .62 * s * math.cos(a), y + .62 * s * math.sin(a), 1.93 * s), .13 * s, 'white', (1, 1, .6))
        w.obstacles.append((x - .25 * s, x + .25 * s, y - .25 * s, y + .25 * s))
    for i in range(16):
        a, q = w.r.uniform(.2, 2.95), w.r.uniform(3, 11)
        x, y, h = math.cos(a) * q, math.sin(a) * q, w.r.uniform(.5, 1.7)
        w.cyl((x, y, h / 2), h * .17, h, 'crystal', .01, seg=6)
    for i in range(22):
        w.ball((w.r.uniform(-7, 7), w.r.uniform(1.5, 9), w.r.uniform(.6, 3.4)), .028, 'glow')
    w.light('point', (-1.8, 3., 1.4), 90, '#9f7dff', .4)
    w.light('point', (2.6, 3., .8), 70, '#5dffd2', .4)
    w.hills('rock', 50, 12, 9)
    w.shapes.append(dict(k='tufts', n=1200, r=11, hole=.7, m='grass', h=.2, seed=8, tag=None))


def spaceship(w, night):
    w.mats['curtain'] = ['#4a5563', .5, 0, {}]
    w.room(7., 6., 2.9, '#77828f', 'steel', 'hull', night=True)
    w.mats['wallpaint'] = ['#77828f', .4, .5, {}]
    w.box((0, 2.96, 1.6), (4.4, .05, 1.5), w.colour('space', '#03050d', .2), bev=0)
    for _ in range(60):
        w.ball((w.r.uniform(-2.15, 2.15), 2.92, w.r.uniform(.9, 2.3)), w.r.uniform(.004, .012), 'moon')
    w.ball((1.2, 2.93, 1.5), .5, w.colour('planet', '#c96f4a', .8, tex='noise', col2='#8a3f2c', scale=4), (1, .05, 1))
    for i in (-1, 1):
        w.box((i * 2.3, 2.9, 1.6), (.16, .16, 1.8), 'hull')
        w.box((i * 3.42, 0, 2.3), (.04, 5.4, .06), 'neon2')
        w.light('area', (i * 3.3, 0, 2.3), 55, '#58d8ff', 2.5, aim=[0, 0, .6])
    w.desk(0, 1.75, math.pi, 'console', False)
    w.box((0, 2.0, .80), (1.2, .3, .02), 'screen', bev=0)
    w.anchors['console'].update(keys=(0, 1.62, .765), faces=math.pi)
    w.chair(0, .92, math.pi, 'black', 'pilot_seat', .47, 'black')
    w.door('door', 3.5, -1., 'y', inward=(-1, 0, 0), out='hull', m='hull')


def rooftop(w, night):
    city(w, night)
    keep = [q for q in w.shapes if q['k'] in ('box', 'text') and q['c'][1] > 8]
    for q in keep:
        q['c'][2] -= 11
        q['c'][1] += 8
    w.shapes, w.obstacles, w.lights, w.anchors = keep, [], [], {}
    w.box((0, 0, -.25), (12, 9, .5), 'concrete', bev=0)
    w.box((0, 4.4, .45), (12, .2, .9), 'brick', bev=.01)
    for i in (-1, 1):
        w.box((i * 5.9, 0, .45), (.2, 9, .9), 'brick', bev=.01)
    w.mark('ledge', 0, 4.1, top=.9, look=2., stand=(0, 3.85))
    w.block(0, 4.4, 12, .2, .9)
    w.box((3.6, 2.6, .55), (1.4, 1.1, 1.1), 'hull')
    w.block(3.6, 2.6, 1.4, 1.1, 1.1)
    w.cyl((-4.2, 3., 1.5), .75, 1.9, 'wood')
    w.block(-4.2, 3., 1.5, 1.5)
    w.light('point', (-1.8, 3.9, 2.3), 45, '#ffc98a', .1)
    for i in range(12):
        w.ball((-5 + i * .9, 3.9, 2.45 - .18 * math.sin(i / 11 * math.pi)), .03, 'lamp')


PLACES = {f.__name__: f for f in (living_room, bedroom, kitchen, office, classroom, restaurant, shop, workshop, street, city, house, forest,
                                  mountain, beach, park, fantasy, spaceship, rooftop)}
SAME = {'home': 'living_room', 'room': 'living_room', 'school': 'classroom', 'road': 'street', 'store': 'shop', 'cafe': 'restaurant', 'woods': 'forest',
        'scifi': 'spaceship', 'hotel': 'bedroom', 'garage': 'workshop', 'house_exterior': 'house'}
TIMES = ('day', 'golden', 'night')
WEATHER = ('clear', 'cloudy', 'rain', 'snow', 'fog')


def make(name, time='day', weather='clear', seed=1):
    name = SAME.get(name, name)
    if name not in PLACES:
        raise ValueError(f'unknown place "{name}". Use one of: {", ".join(PLACES)}')
    if time not in TIMES:
        raise ValueError(f'unknown time "{time}". Use one of: {", ".join(TIMES)}')
    if weather not in WEATHER:
        raise ValueError(f'unknown weather "{weather}". Use one of: {", ".join(WEATHER)}')
    w = World(name, seed)
    PLACES[name](w, time == 'night')
    w.time, w.weather = time, weather
    if weather in ('rain', 'snow') and not w.indoor:
        w.shapes.append(dict(k=weather, n=900 if weather == 'rain' else 1300, m='water' if weather == 'rain' else 'snow', seed=2, tag=None))
    return w
