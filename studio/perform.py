"""Turns directions ("walk to the table, pick up the mug, drink") into a full performance.

Pure numpy. Each shot is simulated frame by frame for everybody at once, so hands, props, doors and
partners always agree. Feet are planted by construction and held objects follow the solved hand."""
import heapq
import math
import random
import numpy as np
from scipy.interpolate import PchipInterpolator
from . import acting, props as PR
from .skeleton import (V, SIDES, SIGN, Pose, body, local, rot, unit, smooth, lerp, slerp, wrap, yaw_to, hand_frame, trunk,
                       solve, dims, bone_matrices, palm_point, grip_curl, rest_pose)

UP = V(0, 0, 1)
G = 9.81
OTHER = {'L': 'R', 'R': 'L'}


def mat4(R, p):
    M = np.eye(4)
    M[:3, :3], M[:3, 3] = R, p
    return M


def pt(M, v):
    return M[:3, :3] @ np.asarray(v, float) + M[:3, 3]


def mix4(A, B, t):
    return mat4(slerp(A[:3, :3], B[:3, :3], t), lerp(A[:3, 3], B[:3, 3], t))


class DirectionError(ValueError):
    pass


# ------------------------------------------------------------------ how hands take things
def held_rel(pid_kind, side, d):
    """Where the prop sits in the hand's own frame."""
    p, s, k = PR.P[pid_kind], SIGN[side], d['k']
    g = p['grip']
    if g == 'flat':
        Rm = np.column_stack([(-1, 0, 0), (0, 0, 1), (0, 1, 0)]).astype(float)
        c = V(0, d['hand'] * .95, -(.016 * k + p['r']))
        return mat4(Rm, c - Rm @ V(0, 0, p['at']))
    if g == 'pinch':
        z = unit(V(s * .30, -.52, .80))
        x = unit(np.cross(V(0, 1, 0), z))
        Rm = np.column_stack([x, np.cross(z, x), z])
        return mat4(Rm, V(s * .022 * k, .112 * k, -.060 * k) - Rm @ V(0, 0, p['at']))
    z = V(s, 0, 0)
    x = V(0, 1, 0) if g == 'stick' else unit(V(0, .55, -.83))
    Rm = np.column_stack([x, np.cross(z, x), z])
    return mat4(Rm, V(0, d['hand'] * .72, -(.016 * k + p['r'])) - Rm @ V(0, 0, p['at']))


def held_curl(kind, d):
    p = PR.P[kind]
    if p['grip'] == 'flat':
        return [.30, .30, .32, .36], .55
    if p['grip'] == 'pinch':
        return [.62, .72, .95, 1.1], .9
    if p['grip'] == 'two':
        return [.18] * 4, .1
    return grip_curl(p['r'], d), .85


def rest_matrix(kind, pos, yaw=0.):
    """How a prop lies when nobody holds it. Long, flat and thin things lie down."""
    z = rot(UP, yaw)
    if PR.P[kind]['grip'] in ('stick', 'flat', 'pinch'):
        p = PR.P[kind]
        R = z @ np.column_stack([(0, 1, 0), (0, 0, -1), (-1, 0, 0)]).astype(float) @ rot((0, 0, 1), 0)
        thick = {'flat': p['box'][1], 'pinch': p['r']}.get(p['grip'], p['r'] + .004)
        return mat4(R, V(*pos) + z @ V(p['at'], 0, 0) + V(0, 0, thick))
    return mat4(z, V(*pos))


# ------------------------------------------------------------------ whole-body stances
def foot(ball, yaw, pitch, d):
    F = body(yaw) @ local(pitch)
    return ball - F @ V(0, -d['ankle'], d['foot'] * .72), F


def stance(kind, pos, yaw, h, d):
    """Lower-body target. pos is the ground point under the hips."""
    B, k = body(yaw), d['k']
    p = V(pos[0], pos[1], 0)
    out = dict(kind=kind, yaw=yaw, hip=[0., 0., 0.], chest=[0., 0., 0.], h=h, pos=p)

    def feet(lat, fwd, z=0., pitch=0., turn=.14):
        return {s: (p + B @ V(SIGN[s] * lat * k, 0, fwd) + V(0, 0, z), yaw + SIGN[s] * turn, pitch) for s in SIDES}
    if kind == 'stand':
        out.update(pel=p + V(0, 0, d['hip'] * .985), feet=feet(.105, .06 * k))
    elif kind == 'crouch':
        out.update(pel=p + V(0, 0, d['hip'] * .5) - B @ V(0, 0, .1 * k), feet=feet(.13, .1 * k, pitch=.0), hip=[.35, 0, 0], chest=[.3, 0, 0])
    elif kind == 'sit':
        out.update(pel=p + V(0, 0, h + .085 * k), feet=feet(.12, d['thigh'] + .07 * k), hip=[-.06, 0, 0], chest=[.05, 0, 0])
    elif kind == 'sitfloor':
        out.update(pel=p + V(0, 0, h + .09 * k), feet=feet(.1, d['thigh'] + d['shin'] - .02 + .0 * k, d['ankle'] + d['foot'] * .5, -1.15), hip=[-.05, 0, 0], chest=[.12, 0, 0])
    elif kind == 'lie':
        out.update(pel=p + V(0, 0, h + .10 * k), feet=feet(.1, d['thigh'] + d['shin'] - .02, h + d['ankle'] + d['foot'] * .45, -1.1), hip=[-1.52, 0, 0])
        for s in SIDES:
            b, y, q = out['feet'][s]
            out['feet'][s] = (b, y, q)
    else:
        raise DirectionError(f'unknown stance "{kind}"')
    if kind == 'sitfloor':
        for s in SIDES:
            b, y, q = out['feet'][s]
            out['feet'][s] = (b + V(0, 0, h), y, q)
    return out


def mix_low(a, b, t, arc=0.):
    """In-between of two stances; feet lift in an arc if they travel."""
    o = dict(b)
    o['pel'] = lerp(a['pel'], b['pel'], t)
    o['yaw'] = a['yaw'] + wrap(b['yaw'] - a['yaw']) * t
    o['hip'] = [lerp(x, y, t) for x, y in zip(a['hip'], b['hip'])]
    o['chest'] = [lerp(x, y, t) for x, y in zip(a['chest'], b['chest'])]
    o['feet'] = {}
    for s in SIDES:
        (p, y, q), (P, Y, Q) = a['feet'][s], b['feet'][s]
        u = smooth(t * 1.7 - (.7 if s == 'R' else 0)) if arc else t
        far = min(1, np.linalg.norm(P - p) / .12)
        o['feet'][s] = (lerp(p, P, u) + V(0, 0, arc * far * math.sin(math.pi * u) ** .45), y + wrap(Y - y) * u, lerp(q, Q, u))
    return o


# ------------------------------------------------------------------ finding a way round furniture
def route(a, b, boxes, pad=.27):
    a, b = V(*a[:2]), V(*b[:2])
    B = [(x0 - pad, x1 + pad, y0 - pad, y1 + pad) for x0, x1, y0, y1 in boxes]
    B = [q for q in B if not any(q[0] < p[0] < q[1] and q[2] < p[1] < q[3] for p in (a, b))]

    def clear(p, q):
        for x0, x1, y0, y1 in B:
            t0, t1 = 0., 1.
            for o, dd, lo, hi in ((p[0], q[0] - p[0], x0, x1), (p[1], q[1] - p[1], y0, y1)):
                if abs(dd) < 1e-9:
                    if not lo < o < hi:
                        t0 = 2
                    continue
                u, v = sorted(((lo - o) / dd, (hi - o) / dd))
                t0, t1 = max(t0, u), min(t1, v)
            if t0 < t1 - 1e-6:
                return False
        return True
    if clear(a, b):
        return [a, b]
    N = [a, b] + [V(x, y) for x0, x1, y0, y1 in B for x in (x0 - .01, x1 + .01) for y in (y0 - .01, y1 + .01)]
    dist, prev, q = {0: 0.}, {}, [(0., 0)]
    while q:
        c, i = heapq.heappop(q)
        if i == 1:
            path = [1]
            while path[-1]:
                path.append(prev[path[-1]])
            return [N[j] for j in path[::-1]]
        for j in range(1, len(N)):
            n = c + float(np.linalg.norm(N[i] - N[j]))
            if j != i and n < dist.get(j, 1e9) and clear(N[i], N[j]):
                dist[j], prev[j] = n, i
                heapq.heappush(q, (n, j))
    return [a, b]


class Actor:
    """One performer for one shot: state in, frames out."""

    def __init__(self, cid, spec, state, stage):
        self.id, self.spec, self.stage = cid, spec, stage
        self.d = dims(spec.get('body'))
        self.seed = f'{stage.seed}{cid}'
        self.low0 = state.get('low') or stance(state.get('pose', 'stand'), state['pos'], state['yaw'], state.get('h', 0.), self.d)
        self.held = dict(state.get('held', {}))            # L, R or B -> prop id
        self.segs, self.layers, self.adds, self.looks = [], [], [], []
        self.feel = [(-9., acting.name(state.get('emotion')), state.get('amount', .8))]
        self.t = 0.                                        # planning cursor
        self.end = self.low0
        self.f = {}                                        # filters
        self.phase = random.Random(self.seed).random()
        self.lines, self.visemes = [], []
        self.assist = None
        self.mode_from = {}

    # ---- planning helpers
    def seg(self, t0, dur, fn, end):
        self.segs.append((t0, t0 + dur, fn))
        self.end, self.t = end, max(self.t, t0 + dur)

    def hand(self, side, t0, t1, fn, ein=.35, eout=.4, busy=True):
        self.layers.append(dict(side=side, t0=t0, t1=t1, ein=ein, eout=eout, fn=fn, busy=busy))

    def busy(self, side, t0, t1):
        return any(l['side'] == side and l['busy'] and l['t0'] < t1 and l['t1'] > t0 for l in self.layers)

    def move(self, kind, pos, yaw, h, dur, arc=.05, ease=smooth, keep=False):
        a, b, t0 = self.end, stance(kind, pos, yaw, h, self.d), self.t
        if keep:                                           # the feet have no reason to move
            b['feet'] = a['feet']
        self.seg(t0, dur, lambda t: mix_low(a, b, ease((t - t0) / dur), arc), b)

    def turn(self, yaw):
        dy = abs(wrap(yaw - self.end['yaw']))
        if dy > .05 and self.end['kind'] == 'stand':
            self.move('stand', self.end['pos'], yaw, 0, .3 + .28 * dy, .055)

    def near(self, target, dist, tol=.12):
        """Walk until target is at arm's length, then face it."""
        t = V(*target[:2])
        if self.end['kind'] in ('sit', 'sitfloor', 'lie'):
            return
        me = self.end['pos'][:2]
        gap = np.linalg.norm(t - me)
        if gap > dist + tol or gap < dist - .2:
            self.a_walk(dict(to=list(t + unit(me - t) * dist) if gap > .05 else list(t + V(0, -dist))))
        self.turn(yaw_to(self.end['pos'], t))

    def point(self, ref):
        """A name (actor, prop or place) or coordinates, as a ground point."""
        if isinstance(ref, str):
            st = self.stage
            if ref in st.actors:
                return st.actors[ref].end['pos'][:2]
            if ref in st.props:
                return st.prop_plan(ref)[:3, 3][:2]
            if ref in st.world.anchors:
                return V(*st.world.anchors[ref]['pos'][:2])
            raise DirectionError(f'{self.id}: "{ref}" is not an actor, prop or place in this scene. Places: {", ".join(st.world.anchors)}')
        return V(*ref[:2])

    def free_hand(self, want=None, target=None):
        if want:
            return want
        free = [s for s in SIDES if s not in self.held and 'B' not in self.held]
        if not free:
            raise DirectionError(f'{self.id} has no free hand; place or drop something first')
        if target is not None and len(free) == 2:
            v = body(self.end['yaw']).T @ np.append(V(*target[:2]) - self.end['pos'][:2], 0)
            return 'L' if v[0] > .22 else 'R'
        return 'R' if 'R' in free else 'L'

    # ---- moving about
    def a_walk(self, a, run=False):
        if self.end['kind'] != 'stand':
            self.a_stand({})
        goal = self.point(a['to'])
        if isinstance(a['to'], str):                       # stop beside people and things, not inside them
            an = self.stage.world.anchors.get(a['to'], {})
            if 'stand' in an:
                goal = V(*an['stand'][:2])
            elif a['to'] in self.stage.actors:
                v = self.end['pos'][:2] - goal
                goal = goal + unit(v) * a.get('dist', .95)
        d, k = self.d, self.d['k']
        near = [o.end['pos'] for o in self.stage.actors.values() if o is not self and np.linalg.norm(o.end['pos'][:2] - goal) > .5]
        path = route(self.end['pos'], goal, self.stage.world.obstacles + [(q[0] - .1, q[0] + .1, q[1] - .1, q[1] + .1) for q in near])
        seg = [np.linalg.norm(q - p) for p, q in zip(path, path[1:])]
        L = sum(seg)
        if L < .12:
            return
        sp = a.get('speed', 1.)
        cum = np.concatenate([[0], np.cumsum(seg)])

        def at(s):
            s = min(max(s, 0), L)
            i = min(len(seg) - 1, int(np.searchsorted(cum, s, 'right') - 1))
            return path[i] + (path[i + 1] - path[i]) * ((s - cum[i]) / max(seg[i], 1e-9)), yaw_to(path[i], path[i + 1])
        self.turn(at(0)[1])
        step, dt = ((.98 * k, .30) if run else (.60 * k, .50))
        dt /= sp
        n = max(2, math.ceil(L / step))
        step = L / n
        more = int(run)                                    # runners need one more step to stop
        t0, T = self.t, (n + 1 + more) * dt
        first = 'R'
        land = {s: [(0., *self.end['feet'][s][:2])] for s in SIDES}       # time, ball, yaw
        for i in range(n + 1 + more):
            s = first if i % 2 == 0 else OTHER[first]
            last = i >= n - 1 + more
            p, y = at(L if last else (i + (.70 if run else 1)) * step)       # runners land under the body
            y = at(L)[1] if last else y
            off = body(y) @ V(SIGN[s] * (.105 if last else .065) * k, 0, .06 * k)
            land[s].append(((i + 1) * dt, V(p[0], p[1], 0) + off, y + SIGN[s] * .1))
        early = .42 * dt if run else .12 * dt                              # overlap of swings: running leaves the ground
        ts = [i * dt for i in range(n + 2 + more)]
        prog = PchipInterpolator(ts, [0] + [min(L, (i + .5) * step) for i in range(n)] + [L - .15 * step] * more + [L])
        yaws = [self.end['yaw']]
        for i in range(n + 1 + more):
            yaws.append(yaws[-1] + wrap(at(min(L, (i + 1.0) * step))[1] - yaws[-1]))
        yawf = PchipInterpolator(ts, yaws)
        lift, bob = (.15, .035) if run else (.06, .018)
        h0 = d['hip'] * (.945 if run else .972)
        toff = .62 if run else .48

        def fn(t):
            u = min(max(t - t0, 0), T)
            p, _ = at(float(prog(u)))
            y = float(yawf(u))
            ph = u / dt * math.pi
            e = min(1, u / (dt * .8), (T - u) / (dt * .8))
            z = lerp(d['hip'] * .985, h0 - bob * k * math.cos(2 * ph) * (-1 if run else 1), smooth(e))
            feet = {}
            for s in SIDES:
                ev = land[s]
                i = max(j for j in range(len(ev)) if ev[j][0] <= u + 1e-9 or j == 0)
                P, Y, q = ev[i][1], ev[i][2], 0.
                if i + 1 < len(ev):
                    b = ev[i + 1]
                    a0 = max(b[0] - dt - early, ev[i][0] + .01)
                    if u > a0:
                        w = (u - a0) / (b[0] - a0)
                        g = smooth(w)
                        far = min(1., np.linalg.norm(b[1] - P) / (step * .8))
                        P = lerp(P, b[1], g) + V(0, 0, lift * k * far * math.sin(math.pi * w) ** 1.0)
                        Y = Y + wrap(b[2] - Y) * g
                        q = far * (toff * (1 - w) ** 1.5 - .30 * max(0, w - .5) * 2 * (1 - w) * 4)
                    elif i > 0 or True:                                    # heel rises before the foot leaves
                        r = 1 - (a0 - u) / (dt * .55)
                        q = toff * smooth(r) if r > 0 else 0.
                        q *= min(1., np.linalg.norm(b[1] - P) / (step * .8))
                    if i > 0 and u - ev[i][0] < .1 * dt / .5:
                        pass
                feet[s] = (P, Y, q)
            amp = e * (.62 if run else .40)
            sw = {s: amp * math.sin(ph + (0 if s == first else math.pi) + math.pi / 2 + .35) * -1 for s in SIDES}
            lean = e * (.20 if run else .035)
            return dict(kind='stand', yaw=y, pel=V(p[0], p[1], z), hip=[lean * .5, e * .10 * math.cos(ph), e * .035 * math.sin(ph)],
                        chest=[lean * .7, -e * (.24 if run else .15) * math.cos(ph), -e * .03 * math.sin(ph)], feet=feet, h=0,
                        pos=V(p[0], p[1], 0), swing=sw, run=e if run else 0.)
        end = stance('stand', at(L)[0], at(L)[1], 0, d)
        end['feet'] = {s: (land[s][-1][1], land[s][-1][2], 0.) for s in SIDES}
        self.stage.steps += [(t0 + x[0], self.id, tuple(x[1][:2]), run) for s in SIDES for x in land[s][1:]]
        self.seg(t0, T, fn, end)
        if a.get('face') is not None:
            self.turn(yaw_to(self.end['pos'], self.point(a['face'])))

    def a_run(self, a):
        self.a_walk(a, True)

    def a_turn(self, a):
        self.turn(math.radians(a['yaw']) if 'yaw' in a else yaw_to(self.end['pos'], self.point(a['to'])))

    def a_jump(self, a):
        """Crouch, take off, fly on a real parabola, land and absorb."""
        d, k, s0, t0 = self.d, self.d['k'], self.end, self.t
        hgt = a.get('height', .32)
        go = self.point(a['to']) if 'to' in a else s0['pos'][:2]
        if 'to' in a and np.linalg.norm(go - s0['pos'][:2]) > .2:
            self.turn(yaw_to(s0['pos'], go))
            s0, t0 = self.end, self.t
        e = stance('stand', go, s0['yaw'], 0, d)
        A, F, C = .38, 2 * math.sqrt(2 * hgt / G), .42

        def fn(t):
            u = t - t0
            if u < A:
                w = u / A
                dip = smooth(w / .62) if w < .62 else 1 - smooth((w - .62) / .38)
                o = mix_low(s0, s0, 0)
                o['pel'] = s0['pel'] - V(0, 0, .24 * k * dip)
                o['hip'], o['chest'] = [.35 * dip, 0, 0], [.35 * dip, 0, 0]
                q = .5 * smooth((w - .8) / .2)
                o['feet'] = {s: (b, y, q) for s, (b, y, _) in s0['feet'].items()}
                o['swing'] = {s: -.9 * dip + 1.5 * smooth((w - .62) / .38) for s in SIDES}
            elif u < A + F:
                w = (u - A) / F
                z = 4 * hgt * w * (1 - w)
                o = mix_low(s0, e, w)
                o['pel'] = lerp(s0['pel'], e['pel'], w) + V(0, 0, z)
                tuck = .55 * math.sin(math.pi * w)
                o['feet'] = {s: (b + V(0, 0, z + .10 * tuck), y, .5 * (1 - w)) for s, (b, y, _) in o['feet'].items()}
                o['swing'] = {s: 1.5 - .9 * w for s in SIDES}
            else:
                w = min(1, (u - A - F) / C)
                dip = math.sin(math.pi * w ** .6)
                o = mix_low(e, e, 1)
                o['pel'] = e['pel'] - V(0, 0, .17 * k * dip)
                o['hip'], o['chest'] = [.25 * dip, 0, 0], [.22 * dip, 0, 0]
                o['swing'] = {s: .6 * (1 - w) for s in SIDES}
            return o
        self.stage.sfx += [(t0 + A, 'whoosh', .4), (t0 + A + F, 'land', .8)]
        self.seg(t0, A + F + C, fn, e)

    def a_sit(self, a):
        on = a.get('on')
        if on:
            an = self.stage.world.anchors.get(on)
            if not an or 'seat' not in an:
                raise DirectionError(f'{self.id}: cannot sit on "{on}"')
            y = an['yaw']
            f = body(y) @ V(0, 0, self.d['thigh'] + .06)
            self.a_walk(dict(to=[an['pos'][0] + f[0], an['pos'][1] + f[1]]))
            self.turn(y)
            self.move('sit', an['pos'], y, an['seat'], 1.05, .02)
        else:
            self.move('sitfloor', self.end['pos'], self.end['yaw'], 0., 1.3)

    def a_stand(self, a):
        e = self.end
        if e['kind'] == 'stand':
            return
        p = e['pos'] + body(e['yaw']) @ V(0, 0, self.d['thigh'] + .06 if e['kind'] == 'sit' else .3)
        if e['kind'] in ('lie', 'sitfloor') and e['h'] > .2:             # get off a bed sideways
            self.a_wake({})
            side = body(e['yaw']) @ V(a.get('side', -1.), 0, .15)
            q = e['pos'] + side * .5
            self.move('sit', q, yaw_to((0, 0), side), e['h'] - .02, 1.1, .12)
            p = q + unit(side) * (self.d['thigh'] + .06)
        t0 = self.t
        self.adds.append((t0, t0 + .95, lambda w: dict(chest=.5 * math.sin(math.pi * min(1, w * 1.25)))))
        self.move('stand', p, self.end['yaw'], 0, .95, .03)

    def a_crouch(self, a):
        self.move('crouch', self.end['pos'], self.end['yaw'], 0, .7, 0, keep=True)

    def a_lie(self, a):
        an = self.stage.world.anchors.get(a.get('on', ''), None)
        if an:
            self.near(an['pos'], .8)
            self.move('lie', an['pos'], an['yaw'], an['bed'], 1.8, .25)
        else:
            self.move('sitfloor', self.end['pos'], self.end['yaw'], 0, 1.1)
            self.move('lie', self.end['pos'], self.end['yaw'], 0, 1.0, 0)

    def a_wake(self, a):
        """Lie to sitting up, with a stretch."""
        if self.end['kind'] != 'lie':
            return
        t0 = self.t
        self.move('sitfloor', self.end['pos'], self.end['yaw'], self.end['h'], 1.5, 0)
        if a.get('stretch', False):
            for s in SIDES:
                self.hand(s, self.t, self.t + 1.5, self.free(s, (.32, .45, .12), (.3, .9, .1), (0, .2, 1)), .5, .5)
            self.t += 1.6
        self.feel_at(t0, a.get('emotion', self.feel[-1][1]), self.feel[-1][2])

    def a_fall(self, a):
        """Lose balance, drop under gravity, hit the ground, settle."""
        d, s0, t0 = self.d, self.end, self.t
        back = body(s0['yaw']) @ V(0, 0, -.42)
        e = stance('lie', s0['pos'] + back, s0['yaw'], 0, d)

        def fn(t):
            u = (t - t0) / 1.25
            if u < .3:
                w = smooth(u / .3)
                o = mix_low(s0, s0, 0)
                o['hip'] = [-.22 * w, 0, .08 * math.sin(u * 40) * (1 - w)]
                o['pel'] = s0['pel'] + back * .15 * w
                o['swing'] = {'L': 1.6 * w, 'R': 1.9 * w}
                return o
            w = min(1, (u - .3) / .42)
            o = mix_low(s0, e, w * w)
            o['pel'] = lerp(s0['pel'] + back * .15, e['pel'], w * w)
            o['hip'] = [lerp(-.22, -1.52, w ** 1.5), 0, 0]
            if u > .72:
                b = (u - .72) / .28
                o['pel'] = e['pel'] + V(0, 0, .035 * abs(math.sin(b * 6.28)) * (1 - b))
            o['swing'] = {'L': 1.9, 'R': 2.2}
            for s in SIDES:
                P, Y, q = o['feet'][s]
                o['feet'][s] = (P + V(0, 0, .35 * math.sin(math.pi * w)), Y, q)
            return o
        self.stage.sfx.append((t0 + .9, 'thud', 1.))
        self.seg(t0, 1.25, fn, e)

    def a_climb(self, a):
        """Hand over hand up a ladder; every hand and foot stays on its rung."""
        an = self.stage.world.anchors.get(a.get('on', ''), None)
        if not an or 'ladder' not in an:
            raise DirectionError(f'{self.id}: climb needs "on" set to a ladder')
        y, gap, d, k = an['yaw'], an['rung'], self.d, self.d['k']
        B = body(y)
        base = V(*an['pos'][:2], 0)
        self.near(base, .34, .06)
        n = a.get('rungs', 5)
        t0, dt = self.t, a.get('dur', n * .62) / n
        top0 = round((d['hip'] + .62 * k) / gap)

        def rung(limb, t):
            """Rung number for a limb: opposite hand and foot move together."""
            u = max(0, (t - t0) / dt)
            i = int(u)
            w = smooth((u - i) / .72)
            pair = 0 if limb in ('fL', 'hR') else 1
            c = lambda j: 2 * ((j + (1 if pair == 0 else 0)) // 2) + (0 if pair == 0 else 1)
            i2 = min(i, n)
            v0, v1 = c(i2), c(min(i2 + 1, n))
            if i >= n:
                w = 1.
            return lerp(v0, v1, w), math.sin(math.pi * w) if v1 != v0 else 0.

        def fn(t):
            hs = [rung('f' + s, t)[0] for s in SIDES]
            m = sum(hs) / 2
            pel = base + B @ V(0, 0, -.27 * k) + V(0, 0, m * gap + d['hip'] * .80)
            feet = {}
            for s in SIDES:
                r, l = rung('f' + s, t)
                feet[s] = (base + B @ V(SIGN[s] * .11 * k, 0, -.01 - .07 * l) + V(0, 0, max(r, 0) * gap + .018), y, 0.)
            return dict(kind='ladder', yaw=y, pel=pel, hip=[.04, 0, .05 * (hs[0] - hs[1])], chest=[.02, 0, 0], feet=feet, h=0, pos=base)
        w0, w1 = t0, t0 + n * dt
        for s in SIDES:
            def grab(t, X, s=s):
                r, l = rung('h' + s, t)
                p = base + B @ V(SIGN[s] * .17 * k, 0, -.02 - .10 * l) + V(0, 0, (top0 + r) * gap)
                H = hand_frame(B @ V(0, .75, .65), B @ V(0, -.65, .75))
                return p - H @ V(0, d['hand'] * .75, -.03 * k), H, [1.35 - .7 * l] * 4, .8
            self.hand(s, w0 - .3, w1 + 60, grab, .3, .3)
        e = fn(w1)
        self.seg(t0, w1 - t0, fn, e)

    def a_dance(self, a):
        s0, t0, k = self.end, self.t, self.d['k']
        T, bpm = a.get('dur', 4.), a.get('bpm', 112)
        w = bpm / 60 * math.pi

        def fn(t):
            u = t - t0
            e = min(1, u / .5, (T - u) / .5)
            sd = math.sin(w * u)
            o = mix_low(s0, s0, 0)
            o['pel'] = s0['pel'] + body(s0['yaw']) @ V(.075 * sd * e, 0, 0) - V(0, 0, (.045 + .035 * math.cos(2 * w * u)) * e)
            o['hip'], o['chest'] = [0, .22 * sd * e, .10 * sd * e], [.04 * e, -.38 * sd * e, -.14 * sd * e]
            o['feet'] = {s: (b + V(0, 0, 0), y, .55 * e * max(0, -SIGN[s] * sd)) for s, (b, y, _) in s0['feet'].items()}
            return o
        for s in SIDES:
            g = SIGN[s]

            def arm(t, X, g=g):
                b = math.sin(w * (t - t0) + (0 if g > 0 else math.pi))
                hi = int((t - t0) / (8 * math.pi / w)) % 2
                q = V(g * (.30 + .06 * b), (.18 if hi else -.18) + .16 * b, .24)
                return X.at(s_=('L' if g > 0 else 'R'), v=q), hand_frame(X.C @ V(g * .2, .9, .35), X.C @ V(-g * .4, .1, .9)), [.7] * 4, .4
            self.hand(s, t0, t0 + T, arm, .5, .5)
        self.seg(t0, T, fn, s0)

    # ---- hands: free gestures
    def free(self, s, v, fingers, palm, curl=.25, thumb=.2, fn=None):
        """Hand held at a place in the chest frame, measured in arm lengths from the shoulder. +x is outwards."""
        g = SIGN[s]

        def f(t, X):
            o = V(0, 0, 0) if fn is None else V(*fn(t))
            q = V(*v) + o
            H = hand_frame(X.C @ (V(*fingers) * V(g, 1, 1)), X.C @ (V(*palm) * V(g, 1, 1)))
            return X.at(s, V(g * q[0], q[1], q[2])), H, [curl] * 4, thumb
        return f

    def head_touch(self, s, v, fingers, palm, curl=.2):
        """Hand on the face or head; v is in head radii from the middle of the head."""
        g = SIGN[s]

        def f(t, X):
            r = self.d['head']
            H = hand_frame(X.H @ (V(*fingers) * V(g, 1, 1)), X.H @ (V(*palm) * V(g, 1, 1)))
            return X.skull + X.H @ (V(*v) * V(g, 1, 1) * r) - H @ V(0, self.d['hand'] * 1.1, -.03), H, [curl] * 4, .2
        return f

    def gesture(self, g):
        s, z = g['side'], g['size']
        if s in self.held or 'B' in self.held or self.busy(s, g['t0'], g['t1']):
            s = OTHER[s]
            if s in self.held or 'B' in self.held or self.busy(s, g['t0'], g['t1']):
                return
        t0, t1, k = g['t0'], g['t1'], g['kind']
        pulse = lambda t, f=7.: math.exp(-3 * max(0, t - t0 - .3)) * math.sin(f * max(0, t - t0 - .3))
        F = self.free
        both = lambda f: [self.hand(q, t0, t1, f(q), .32, .42, False) for q in SIDES if q not in self.held and not self.busy(q, t0, t1)]
        if k == 'open':
            fn = F(s, (.16 * z, -.42, .52 * z), (.35, .25, .9), (.1, .9, .1), fn=lambda t: (.05 * pulse(t), -.05 * pulse(t), .03))
        elif k == 'beat':
            fn = F(s, (.02, -.40, .52 * z), (-.15, .25, .95), (-.95, .2, 0), .35, fn=lambda t: (0, -.09 * pulse(t, 9), 0))
        elif k == 'self':
            fn = F(s, (-.34, -.24, .30), (-.9, .3, .1), (0, 0, -1), .2)
        elif k == 'give':
            fn = F(s, (-.05, -.24, .72 * z), (-.1, .05, 1), (0, .8, 0), .15)
        elif k == 'stab':
            fn = F(s, (-.02, -.12, .62 * z), (0, .3, .95), (-.4, -.9, 0), 1.35, fn=lambda t: (0, -.10 * pulse(t, 11), .05 * pulse(t, 11)))
        elif k == 'fist':
            fn = F(s, (.05, -.30, .42), (0, .9, .4), (-1, 0, 0), 1.5, .9, fn=lambda t: (0, -.06 * pulse(t, 12), 0))
        elif k == 'stop':
            fn = F(s, (.02, -.12, .50), (0, 1, .15), (0, -.1, 1), .1)
        elif k == 'chest':
            fn = F(s, (-.36, -.30, .26), (-.9, .4, 0), (0, 0, -1), .2)
        elif k == 'low':
            fn = F(s, (.12, -.68, .36), (.1, -.35, .9), (-.2, .8, .2), .4)
        elif k == 'think':
            fn = self.head_touch(s, (.25, -.80, .85), (-.5, .75, .35), (-.2, .3, -.95), .7)
        elif k == 'neck':
            fn = self.head_touch(s, (.55, -.85, -.85), (-.45, .6, -.65), (-.4, .1, .9), .5)
        elif k == 'mouth':
            fn = self.head_touch(s, (.10, -.46, 1.02), (-.65, .75, 0), (-.1, 0, -1), .25)
        elif k == 'up':
            return both(lambda q: F(q, (.30, .40, .25), (.1, 1, .1), (0, 0, 1), .15, fn=lambda t: (0, .05 * math.sin(14 * t), 0)))
        elif k == 'both':
            return both(lambda q: F(q, (.22 * z, -.34, .48 * z), (.45, .3, .85), (-.1, .9, .2), .2, fn=lambda t: (.05 * pulse(t), -.05 * pulse(t), 0)))
        elif k == 'shrug':
            self.adds.append((t0, t1, lambda w: dict(shrug=.04 * math.sin(math.pi * w) ** .6, roll=.08 * math.sin(math.pi * w))))
            return both(lambda q: F(q, (.30, -.44, .34), (.8, .15, .55), (0, 1, .1), .2))
        else:
            raise DirectionError(f'unknown gesture "{k}"')
        self.hand(s, t0, t1, fn, .32, .42, False)

    def a_gesture(self, a):
        g = dict(kind=a.get('kind', 'open'), t0=self.t, t1=self.t + a.get('dur', 1.4), side=a.get('hand', 'R'), size=1.)
        self.gesture(g)
        self.t = g['t1']

    def a_wave(self, a):
        s, t0 = self.free_hand(a.get('hand')), self.t
        T = a.get('dur', 1.8)
        base = self.free(s, (.30, .22, .22), (0, 1, .1), (0, 0, 1), .08)

        def f(t, X):
            p, H, c, th = base(t, X)
            w = .42 * math.sin(11 * (t - t0))
            return p + X.C @ V(-w * .10, 0, 0), rot(X.C[:, 2], w) @ H, c, th
        self.hand(s, t0, t0 + T, f)
        self.t += T

    def a_point(self, a):
        tgt = self.point(a['at_target'] if 'at_target' in a else a['to'])
        s, t0, T = self.free_hand(a.get('hand'), tgt), self.t, a.get('dur', 1.6)
        z = a.get('z', 1.2)
        if abs(wrap(yaw_to(self.end['pos'], tgt) - self.end['yaw'])) > 1.3 and self.end['kind'] == 'stand':
            self.turn(yaw_to(self.end['pos'], tgt))
            t0 = self.t

        def f(t, X):
            u = unit(V(tgt[0], tgt[1], z) - X.sh[s])
            return X.sh[s] + u * X.A * .93, hand_frame(u, -UP), [.03, 1.45, 1.5, 1.5], .85
        self.hand(s, t0, t0 + T, f)
        self.look(t0, V(tgt[0], tgt[1], z))
        self.t += T

    def a_nod(self, a, axis='head', n=2):
        t0, T = self.t, .42 * n + .2
        self.adds.append((t0, t0 + T, lambda w: {axis: .20 * math.sin(2 * math.pi * n * w) * (1 - w * .5)}))
        self.t += T

    def a_shake_head(self, a):
        self.a_nod(a, 'hyaw', 3)

    def a_clap(self, a):
        t0, T = self.t, a.get('dur', 2.)
        for s in SIDES:
            g = SIGN[s]

            def f(t, X, g=g, s=s):
                o = abs(math.sin(9.5 * (t - t0)))
                c = X.chest + X.C @ V(0, .12, .34)
                H = hand_frame(X.C @ V(-g * .15, .55, .8), X.C @ V(-g, 0, 0))
                return c + X.C @ V(g * (.022 + .11 * o), 0, 0) - H @ V(0, self.d['hand'] * .72, 0), H, [.1] * 4, .1
            self.hand(s, t0, t0 + T, f)
        n = int(T * 9.5 / math.pi)
        self.stage.sfx += [(t0 + i * math.pi / 9.5, 'clap', .5) for i in range(1, n)]
        self.t += T

    def a_cross_arms(self, a):
        t0, T = self.t, a.get('dur', 3.)
        for s in SIDES:
            g = SIGN[s]
            up = .045 if s == 'R' else -.012

            def f(t, X, g=g, up=up):
                H = hand_frame(X.C @ V(-g, .12, -.12), X.C @ V(0, 0, -1))
                return X.chest + X.C @ V(-g * .02, .05 + up, .165 + (.05 if up > 0 else 0)), H, [.35] * 4, .3
            self.hand(s, t0, t0 + T, f, .5, .5)
        if not a.get('stay'):
            self.t += T

    def a_react(self, a):
        """Startle: a sharp jerk back that settles."""
        t0 = self.t
        self.adds.append((t0, t0 + .9, lambda w: dict(chest=-.20 * math.exp(-4 * w) * math.sin(math.pi * min(1, w * 4)) * 2,
                                                      shrug=.045 * math.exp(-3 * w), head=-.12 * math.exp(-4 * w))))
        self.feel_at(t0, a.get('emotion', 'shock'), a.get('amount', 1.))
        self.t += .7

    # ---- fighting
    def a_punch(self, a):
        """Guard, twist, extend, recoil. The partner reacts at contact; nobody is really touched."""
        o = self.stage.actors[a['at_target'] if 'at_target' in a else a['to']]
        self.near(o.end['pos'], .82, .1)
        t0, s = self.t, a.get('hand', 'R')
        for q in SIDES:
            self.hand(q, t0, t0 + 1.15, self.free(q, (-.18, -.05, .34), (-.1, .8, .5), (-1, 0, -.2), 1.5, .9), .25, .35)
        hit = t0 + .52

        def f(t, X):
            c = o.last('skull') if a.get('high', True) else o.last('chest')
            u = unit(c - X.sh[s])
            stop = c - u * (self.d['hand'] + o.d['head'] * .92)
            H = hand_frame(u, -UP)
            return (stop if np.linalg.norm(stop - X.sh[s]) < X.A else X.sh[s] + u * X.A * .97), H, [1.5] * 4, .9
        self.hand(s, hit - .16, hit + .1, f, .14, .22)
        tw = -SIGN[s]
        self.adds.append((t0 + .15, t0 + .95, lambda w: dict(cyaw=tw * (-.25 * math.sin(math.pi * min(1, w / .35)) if w < .35 else .55 * math.sin(math.pi * (w - .35) / .65)),
                                                           chest=.12 * math.sin(math.pi * w))))
        o.adds.append((hit, hit + .9, lambda w: dict(head=-.45 * math.exp(-4.5 * w) * smooth(w * 12), chest=-.22 * math.exp(-4 * w) * smooth(w * 10),
                                                     hyaw=.35 * math.exp(-4 * w) * smooth(w * 12))))
        self.stage.sfx += [(hit - .14, 'whoosh', .6), (hit, 'hit', 1.)]
        self.t += 1.2

    def a_block(self, a):
        t0 = self.t
        for q in SIDES:
            self.hand(q, t0, t0 + 1., self.free(q, (-.20, .12, .34), (-.15, 1, .1), (-.3, 0, -1), 1.4, .9), .16, .35)
        self.t += 1.

    # ---- hands: objects
    def approach(self, pid, z=None):
        M = self.stage.prop_plan(pid)
        self.near(M[:3, 3], .46 * self.d['k'] + (.1 if PR.P[self.stage.kinds[pid]]['grip'] == 'two' else 0))
        if M[2, 3] < .32 and self.end['kind'] == 'stand':
            self.a_crouch({})
            return True

    def take_frame(self, pid, s, M):
        """Hand frame and wrist that close round a resting prop."""
        kind = self.stage.kinds[pid]
        p = PR.P[kind]
        Z = M[:3, 2]
        c = M[:3, 3] + Z * p['at']
        g = SIGN[s]
        a = V(*(c - self.stage.now_or_plan(self, 'sh.' + s))[:2], 0)
        a = unit(a)
        if abs(Z[2]) > .7:
            H = hand_frame(a, g * -np.cross(UP, a))
        else:
            H = hand_frame(np.cross(UP, g * Z), -UP)
            if (H[:, 1] @ a) < -.2:
                H = hand_frame(-H[:, 1], -UP)
        depth = p['r'] if p['grip'] != 'flat' else p['box'][1]
        if p['grip'] == 'pinch':
            return c - H @ V(g * .01, self.d['hand'] * 1.25, -.045 * self.d['k']), H
        return c - H @ V(0, self.d['hand'] * .72, -(.016 * self.d['k'] + depth)), H

    def a_pick_up(self, a):
        pid = a['prop']
        st = self.stage
        if pid not in st.props:
            raise DirectionError(f'{self.id}: there is no prop called "{pid}" in this scene')
        low = self.approach(pid)
        kind = st.kinds[pid]
        t0, tg = self.t, self.t + .62
        self.look(t0, pid)
        if PR.P[kind]['grip'] == 'two':
            if self.held:
                raise DirectionError(f'{self.id} needs both hands free to lift "{pid}"')
            for s in SIDES:
                self.hand(s, t0, tg + .12, lambda t, X, s=s: self.two_hand(st.now(pid), kind, s, X), .55, .3)
            st.event(tg, 'attach', pid, self, 'B')
            self.held['B'] = pid
        else:
            s = self.free_hand(a.get('hand'), st.prop_plan(pid)[:3, 3])
            c, th = held_curl(kind, self.d)

            def f(t, X):
                if st.holder.get(pid) == (self.id, s):
                    w, H = X.hold0[s]
                    return w, H, c, th
                w, H = self.take_frame(pid, s, st.now(pid))
                o = 1 - smooth((t - (tg - .24)) / .24)                    # arrive open, then close
                back = H @ V(0, -.05 * o, .02 * o)
                return w + back, H, [q * (1 - o) + .12 * o for q in c], th * (1 - o)
            self.hand(s, t0, tg + .12, f, .55, .45)
            st.event(tg, 'attach', pid, self, s)
            self.held[s] = pid
        st.sfx.append((tg, 'grab', .4))
        self.t = tg + .75
        if low:
            self.move('stand', self.end['pos'], self.end['yaw'], 0, .7, 0, keep=True)
        self.look(self.t, None)

    def two_hand(self, M, kind, s, X):
        p, g = PR.P[kind], SIGN[s]
        B = body(math.atan2(X.C[0, 2], -X.C[1, 2]))
        side = M[:3, 0] if M[:3, 0] @ B[:, 0] > 0 else -M[:3, 0]
        c = M[:3, 3] + UP * p['at'] + side * g * p['half']
        fr = unit(np.cross(side, UP) * -1)
        fr = fr if fr @ B[:, 2] > 0 else -fr
        thin = p['at'] < .05
        H = hand_frame(fr - UP * .25, UP if thin else -side * g)
        q = V(0, self.d['hand'] * .72, -.016 * self.d['k'])
        return c - (UP * .012 if thin else 0) - H @ q, H, [.18] * 4, .1

    def which(self, a, need=None):
        for s, pid in self.held.items():
            if a.get('prop') in (None, pid):
                return s, pid
        raise DirectionError(f'{self.id} is not holding {a.get("prop") or "anything"}')

    def a_place(self, a):
        """Set a held thing down so that its base meets the surface."""
        s, pid = self.which(a)
        st, kind = self.stage, self.stage.kinds[pid]
        tgt = a.get('on', a.get('at_point'))
        pos = st.world.spot(tgt, st.taken()) if isinstance(tgt, str) else V(*(list(tgt) + [0])[:3])
        self.near(pos, .5 * self.d['k'])
        if pos[2] < .3 and self.end['kind'] == 'stand':
            self.a_crouch({})
        t0, tr = self.t, self.t + .8
        yaw = self.end['yaw']
        M = rest_matrix(kind, pos, yaw + (math.pi if s == 'R' and PR.P[kind]['grip'] not in ('side', 'two') else 0))
        self.look(t0, pos)
        if s == 'B':
            st.event(t0, 'carry_to', pid, self, (M, .75))
            for q in SIDES:
                self.hand(q, tr, tr + .1, lambda t, X, q=q: self.two_hand(M, kind, q, X), .02, .45)
        else:
            def f(t, X):
                w, H = self.take_frame(pid, s, M)
                o = smooth((t - tr) / .25)
                c, th = held_curl(kind, self.d)
                hop = V(0, 0, .07 * (1 - smooth((t - t0 - .3) / .5)))
                return w + hop + H @ V(0, -.05 * o, .01 * o), H, [q * (1 - .8 * o) for q in c], th * (1 - o)
            self.hand(s, t0, tr + .3, f, .5, .45)
            st.event(tr - .3, 'regrip', pid, self, s)
        st.event(tr, 'rest', pid, self, M)
        st.sfx.append((tr, 'set', .4))
        del self.held[s]
        self.t = tr + .5
        self.look(self.t, None)
        if self.end['kind'] == 'crouch':
            self.move('stand', self.end['pos'], self.end['yaw'], 0, .7, 0, keep=True)

    def a_drop(self, a):
        s, pid = self.which(a)
        self.stage.event(self.t, 'fly', pid, self, None)
        del self.held[s]
        self.t += .1

    def a_throw(self, a):
        s, pid = self.which(a)
        if s == 'B':
            raise DirectionError('two-handed things cannot be thrown; use place or drop')
        o = self.stage.actors.get(a['to']) if isinstance(a['to'], str) else None
        tgt = self.point(a['to'])
        self.turn(yaw_to(self.end['pos'], tgt))
        t0, tr = self.t, self.t + .62
        c, th = held_curl(self.stage.kinds[pid], self.d)
        g = SIGN[s]

        def f(t, X):
            w = (t - t0) / .62
            u = smooth(min(1, w / .6)) if w < .6 else 1 - smooth((w - .6) / .4) * 1.0
            q = V(g * (.06 + .10 * u), lerp(.05, .16, u), lerp(.82, -.22, u))
            H = hand_frame(X.C @ V(0, .9, .35 - .9 * u), X.C @ V(-g * .4, 0, .9))
            open_ = smooth((t - tr) / .08)
            return X.at(s, q), H, [x * (1 - open_) + .1 for x in c], th * (1 - open_)
        self.hand(s, t0, tr + .22, f, .25, .4)
        self.adds.append((t0, tr + .4, lambda w: dict(cyaw=-g * (.42 * math.sin(math.pi * min(1, w / .55)) - .5 * smooth((w - .5) / .2) * (1 - smooth((w - .75) / .25))), chest=.16 * smooth((w - .45) / .2) * (1 - smooth((w - .75) / .25)))))
        del self.held[s]
        dist = np.linalg.norm(tgt - self.end['pos'][:2])
        T = .30 + .085 * dist
        self.stage.event(tr, 'fly', pid, self, dict(to=o or V(tgt[0], tgt[1], a.get('z', 0.)), T=T))
        self.stage.sfx.append((tr - .1, 'whoosh', .5))
        self.t = tr + .45
        if o:
            self.look(tr, pid)
            o.catch(pid, tr, tr + T)

    def catch(self, pid, t0, t1):
        s = self.free_hand(None)
        kind = self.stage.kinds[pid]
        c, th = held_curl(kind, self.d)
        self.look(t0 - .3, pid)

        def f(t, X):
            H = hand_frame(X.B @ V(-SIGN[s] * .2, .8, .55), X.B @ V(-SIGN[s] * .25, -.2, .95))
            aim = X.catch(s)
            o = 1 - smooth((t - t1 + .05) / .09)
            return aim - H @ V(0, self.d['hand'] * .72, -(.016 + PR.P[kind]['r'])) + X.B @ V(0, 0, -.07) * smooth((t - t1) / .15), H, [q * (1 - o) + .1 * o for q in c], th * (1 - o)
        self.hand(s, t0 - .15, t1 + .25, f, .4, .4)
        self.stage.event(t1, 'attach', pid, self, s)
        self.stage.sfx.append((t1, 'grab', .7))
        self.held[s] = pid
        self.look(t1 + .5, None)
        self.t = max(self.t, t1 + .5)

    def to_mouth(self, a, tilt, bites):
        s, pid = self.which(a)
        kind = self.stage.kinds[pid]
        p = PR.P[kind]
        if p['mouth'] is None or s == 'B':
            raise DirectionError(f'"{pid}" ({kind}) is not something to drink or eat')
        c, th = held_curl(kind, self.d)
        rel, g = held_rel(kind, s, self.d), SIGN[s]
        for _ in range(bites):
            t0 = self.t
            T = 1.5 if tilt else 1.0

            def f(t, X, t0=t0, T=T):
                w = (t - t0 - .45) / (T - .45)
                th_ = tilt * math.sin(math.pi * min(1, max(0, w))) ** .7
                R = X.H
                axis = unit(R @ V(0, math.cos(th_), -math.sin(th_)))
                y = R @ V(-g * .80, .0, .45)
                y = unit(y - axis * (y @ axis))
                H = hand_frame(y, np.cross(y, axis * g))
                if (H[:, 0] * g) @ axis < 0:
                    H = hand_frame(y, -np.cross(y, axis * g))
                m = X.skull + R @ (self.d['mouth'] + V(0, -.004, .012))
                back = unit(R @ V(0, 0, -1) - axis * (R @ V(0, 0, -1) @ axis))
                M0 = mat4(H, V(0, 0, 0)) @ rel
                rim = M0[:3, 3] + axis * p['mouth'] + back * p['box'][0] * .85
                return m - rim, H, c, th
            self.hand(s, t0, t0 + T, f, .45, .5)
            self.adds.append((t0 + .4, t0 + T, lambda w: dict(head=-.30 * math.sin(math.pi * w) if tilt else .06 * math.sin(math.pi * w))))
            if not tilt:
                self.chew = getattr(self, 'chew', []) + [(t0 + T * .8, t0 + T + 1.1)]
            self.stage.sfx.append((t0 + .7, 'sip' if tilt else 'bite', .4))
            self.t = t0 + T + (.55 if tilt else 1.0)

    def a_drink(self, a):
        self.to_mouth(a, 1.0, a.get('times', 1))

    def a_eat(self, a):
        self.to_mouth(a, 0., a.get('times', 2))

    def a_write(self, a):
        """The pen tip stays on the page while the hand travels along the lines."""
        s, pid = self.which(a)
        kind = self.stage.kinds[pid]
        if PR.P[kind]['tip'] is None:
            raise DirectionError(f'"{kind}" cannot write')
        w = self.stage.world
        an = w.anchors.get(a.get('on', ''), None)
        if not an or 'top' not in an:
            raise DirectionError(f'{self.id}: write needs "on" set to a table or desk')
        T, t0, g = a.get('dur', 3.), self.t, SIGN[s]
        rel = held_rel(kind, s, self.d)
        c, th = held_curl(kind, self.d)

        def f(t, X):
            u = t - t0
            line = (u * .28) % 1
            B = X.B
            o = V(*X.pel[:2], 0) + B @ V(g * .10 - g * 0 + (.07 - .14 * line) * -g * g * -1, 0, 0)
            reach = .40 if self.end['kind'] == 'sit' else .34
            tip = o + B @ V(0, 0, reach + .005 * math.sin(u * 19)) + B @ V(.006 * math.sin(u * 23), 0, 0)
            tip[2] = an['top'] + .001 + .008 * max(0, math.sin(u * 7.3) - .82) * 5
            H = hand_frame(B @ V(-g * .55, -.12, .8), B @ V(-g * .35, -.85, .1))
            return tip - H @ pt(rel, (0, 0, 0)), H, c, th
        self.hand(s, t0, t0 + T, f, .5, .4)
        self.look(t0, 'desk:' + a['on'])
        self.adds.append((t0, t0 + T, lambda w: dict(chest=.16 * smooth(w * 6) * smooth((1 - w) * 6))))
        self.stage.sfx.append((t0 + .4, 'scribble', .3))
        self.t += T
        self.look(self.t, None)

    def a_type(self, a):
        an = self.stage.world.anchors.get(a.get('on', ''), None)
        if not an or 'keys' not in an:
            raise DirectionError(f'{self.id}: type needs "on" set to a desk with a computer')
        T, t0 = a.get('dur', 3.), self.t
        K = V(*an['keys'])
        B = body(an['faces'])
        for s in SIDES:
            g = SIGN[s]

            def f(t, X, s=s, g=g):
                r = [max(0, math.sin((t - t0) * (13 + 2.3 * i) + i * 1.9 + g)) for i in range(4)]
                H = hand_frame(B @ V(-g * .22, -.22, 1), B @ V(0, -1, -.2))
                q = K + B @ V(g * .075 + .012 * math.sin((t - t0) * 2.1 + g), .058 + .006 * r[1], -.075)
                return q - H @ V(0, self.d['hand'] * .72, 0), H, [.50 + .28 * x for x in r], .45
            self.hand(s, t0, t0 + T, f, .5, .45)
        self.look(t0, 'screen:' + a['on'])
        self.stage.sfx.append((t0 + .4, 'keys', .4))
        self.t += T
        self.look(self.t, None)

    def a_use(self, a):
        """Swing a hammer-like tool so its head lands on the target again and again."""
        s, pid = self.which(a)
        kind = self.stage.kinds[pid]
        p = PR.P[kind]
        if p['tip'] is None or p['grip'] != 'stick':
            raise DirectionError(f'"{kind}" is not a tool to swing')
        tgt = V(*(a['at_point'] if 'at_point' in a else [*self.point(a['on']), self.stage.world.anchors[a['on']].get('top', 1.)]))
        self.near(tgt, .55)
        n, t0, per = a.get('times', 3), self.t, .55
        rel, g = held_rel(kind, s, self.d), SIGN[s]
        c, th = held_curl(kind, self.d)

        def f(t, X):
            u = ((t - t0 - .3) / per) % 1 if t > t0 + .3 else 0
            u = 0 if t > t0 + .3 + n * per else u
            lift = smooth(u / .7) if u < .7 else 1 - ((u - .7) / .3) ** 2
            H0 = hand_frame(X.B @ V(0, 0, 1), X.B @ V(-g, 0, 0))
            H = rot(X.B[:, 0], -1.05 * lift + .0) @ rot(X.B[:, 0], 1.0) @ H0
            Hc = rot(X.B[:, 0], 1.0) @ H0
            contact = tgt - Hc @ pt(rel, p['tip'])
            return contact + V(0, 0, .22 * lift) - X.B[:, 2] * .10 * lift, H, c, th
        self.hand(s, t0, t0 + .3 + n * per, f, .3, .4)
        self.stage.sfx += [(t0 + .3 + (i + .98) * per, 'knock', .9) for i in range(n)]
        self.look(t0, tgt)
        self.t = t0 + .3 + n * per + .3
        self.look(self.t, None)

    def a_open_door(self, a, close=False):
        """The hand stays on the handle while the door swings on its hinge."""
        w = self.stage.world
        did = a.get('door', 'door')
        an = w.anchors.get(did)
        if not an or 'hinge' not in an:
            raise DirectionError(f'{self.id}: no door called "{did}" here')
        th1 = 0. if close else math.radians(a.get('angle', 78)) * an['swing']
        th0 = self.stage.door_plan.get(did, 0.)
        P = w.handle(did, th0)
        n = V(*an['inward'])
        side = V(*an['along'])
        go = V(*P[:2]) + n[:2] * .52 + side[:2] * .10
        self.a_walk(dict(to=list(go)))
        self.turn(yaw_to(self.end['pos'], P))
        t0, s = self.t, self.free_hand(a.get('hand'), P)
        ta, tb = t0 + .55, t0 + .55 + 1.1

        def f(t, X):
            ang = self.stage.door_angle(did, t)
            q = w.handle(did, ang)
            u = rot(UP, ang) @ -n
            H = hand_frame(unit(u + V(0, 0, .12)), -UP)
            o = smooth((t - tb) / .2)
            return q - H @ V(0, self.d['hand'] * .75 + .06 * o, -.032), H, [1.05 * (1 - o) + .15] * 4, .6 * (1 - o)
        self.hand(s, t0, tb + .15, f, .5, .4)
        self.stage.doors.setdefault(did, []).append((ta, tb, th0, th1))
        self.stage.door_plan[did] = th1
        self.stage.sfx += [(ta, 'latch', .6), (ta + .2, 'creak', .5)] + ([(tb, 'shut', .8)] if close else [])
        self.t = tb + .4

    def a_close_door(self, a):
        self.a_open_door(a, True)

    def a_touch(self, a):
        tgt = V(*a['at_point']) if 'at_point' in a else V(*self.point(a['on']), self.stage.world.anchors.get(a['on'], {}).get('top', 1.1))
        self.near(tgt, .5)
        s, t0, T = self.free_hand(a.get('hand'), tgt), self.t, a.get('dur', 1.6)
        n = V(*a.get('normal', (0, 0, 1)))

        def f(t, X):
            u = tgt - X.sh[s]
            H = hand_frame(u + UP * .2, -n)
            return tgt + n * .016 - H @ V(0, self.d['hand'] * .9, 0), H, [.08] * 4, .15
        self.hand(s, t0, t0 + T, f, .5, .45)
        self.look(t0, tgt)
        self.t += T
        self.look(self.t, None)

    def a_handshake(self, a):
        o = self.stage.actors[a['to']]
        self.near(o.end['pos'], .86, .08)
        o.t = max(o.t, self.t - .6)
        o.turn(yaw_to(o.end['pos'], self.end['pos']))
        t0 = max(self.t, o.t)
        T = a.get('dur', 1.7)
        z = min(self.d['hip'], o.d['hip']) + .20
        for q, r in ((self, o), (o, self)):
            if 'R' in q.held or 'B' in q.held:
                raise DirectionError(f'{q.id} needs a free right hand to shake hands')

            def f(t, X, q=q, r=r):
                m = (q.now_pos() + r.now_pos()) / 2
                side = np.cross(UP, unit(V(*(r.now_pos() - q.now_pos())[:2], 0)))
                c = V(m[0], m[1], z + .028 * math.sin(max(0, t - t0 - .5) * 13) * math.exp(-.8 * max(0, t - t0 - .5)))
                H = hand_frame(unit(V(*(r.now_pos() - q.now_pos())[:2], .0)) + UP * .12, side)
                return c - H @ V(0, q.d['hand'] * .80, -.020), H, [.62, .66, .7, .75], .35
            q.hand('R', t0, t0 + T, f, .5, .45)
            q.t = t0 + T + .3
        self.stage.contacts.append((t0 + .55, t0 + T - .5, self.id, o.id))

    def a_hug(self, a):
        o = self.stage.actors[a['to']]
        if self.end['kind'] != 'stand':
            self.a_stand({})
        if o.end['kind'] != 'stand':
            o.a_stand({})
        me, you = self.end['pos'][:2], o.end['pos'][:2]
        if np.linalg.norm(me - you) > 1.:
            self.near(you, .8)
            me = self.end['pos'][:2]
        u = unit(me - you)
        spot = you + u * .40 + V(-u[1], u[0]) * .12         # heads pass side by side
        self.move('stand', spot, yaw_to(spot, you - V(-u[1], u[0]) * -.12), 0, .7, .05)
        o.t = max(o.t, self.t - .5)
        o.turn(yaw_to(o.end['pos'], self.end['pos']))
        t0, T = max(self.t, o.t) - .3, a.get('dur', 2.6)
        for q, r, hi in ((self, o, True), (o, self, False)):
            for s in SIDES:
                if s in q.held or 'B' in q.held:
                    continue
                g = SIGN[s]

                def f(t, X, q=q, r=r, g=g, hi=hi, s=s):
                    c = r.last('chest') if hi else r.last('spine')
                    u = unit(V(*(c - X.chest)[:2], 0))
                    lft = np.cross(UP, u)
                    p = c + u * .125 * r.d['k'] + lft * g * .055 + V(0, 0, (.13 if hi else .10) + g * .03)
                    H = hand_frame(-lft * g + UP * .25, -u)
                    return p - H @ V(0, q.d['hand'] * .5, -.02), H, [.25] * 4, .2
                q.hand(s, t0, t0 + T, f, .6, .6)
                q.layers[-1]['soft'] = True               # arms settle where they reach; no extra bending
            q.adds.append((t0, t0 + T, lambda w, hi=hi: dict(chest=.10 * math.sin(math.pi * w) ** .3, roll=(-.24 if hi else .24) * math.sin(math.pi * w) ** .3, hyaw=(-.3 if hi else .3) * math.sin(math.pi * w) ** .3)))
            q.t = t0 + T + .2

    def a_wait(self, a):
        self.t += a.get('dur', 1.)

    def a_look(self, a):
        self.look(self.t, a['to'] if isinstance(a['to'], str) else V(*a['to']))

    def a_feel(self, a):
        self.feel_at(self.t, a['emotion'], a.get('amount', .9))

    def look(self, t, target):
        self.looks.append((t, target))

    def feel_at(self, t, e, amount=.9):
        self.feel.append((t, acting.name(e), amount))
        self.feel.sort(key=lambda x: x[0])

    ACTIONS = ('walk run turn jump sit stand crouch lie wake fall climb dance gesture wave point nod shake_head clap cross_arms react punch '
               'block pick_up place drop throw drink eat write type use open_door close_door touch handshake hug wait look feel').split()

    def direct(self, a):
        n = a.get('a')
        if n not in self.ACTIONS:
            raise DirectionError(f'{self.id}: unknown action "{n}". Use one of: {", ".join(self.ACTIONS)}')
        if 'at' in a:
            self.t = max(self.t, a['at']) if n in ('walk', 'run', 'sit', 'stand', 'jump', 'fall', 'climb', 'lie', 'crouch', 'dance') else a['at']
        try:
            getattr(self, 'a_' + n)(a)
        except KeyError as e:
            raise DirectionError(f'{self.id}: action "{n}" needs {e}') from None

    # ---- performing
    def emotion(self, t):
        cur = [f for f in self.feel if f[0] <= t] or self.feel[:1]
        b = acting.feel(cur[-1][1], cur[-1][2])
        if len(cur) > 1 and t - cur[-1][0] < .4:
            b = acting.blend(acting.feel(cur[-2][1], cur[-2][2]), b, smooth((t - cur[-1][0]) / .4))
        return b

    def low_at(self, t):
        last = self.low0
        for t0, t1, fn in self.segs:
            if t < t0:
                break
            last = fn(min(t, t1))
        return last

    def now_pos(self):
        return self.pose.pelvis if getattr(self, 'pose', None) is not None else self.low0['pel']

    def last(self, j):
        return self.J[j]

    def frame(self, t, i, dt):
        d, st, k = self.d, self.stage, self.d['k']
        E, L = self.emotion(t), self.low_at(t)
        p = Pose()
        br = acting.breath(t, E['breath'], E['depth'], self.phase)
        sway = math.sin(t * .9 + self.phase * 9) * .5 + math.sin(t * .47 + self.phase * 5) * .5
        moving = 'swing' in L
        stand = L['kind'] == 'stand'
        talk = any(a <= t < b for a, b, *_ in self.lines)
        ad = dict(chest=0., cyaw=0., roll=0., head=0., hyaw=0., shrug=0.)
        for t0, t1, fn in self.adds:
            if t0 <= t <= t1:
                for q, v in fn((t - t0) / (t1 - t0)).items():
                    ad[q] += v
        up = 0. if L['kind'] == 'lie' else 1.
        shake = E['shake'] * .008 * math.sin(t * 47) * up
        p.yaw = L['yaw']
        p.pelvis = L['pel'] + body(p.yaw) @ V((0 if moving or not stand else .009 * sway * k), 0, 0) - V(0, 0, E['drop'] if stand else 0)
        lean = self.assist[i] if self.assist is not None else (0., 0.)
        p.pelvis = p.pelvis - V(0, 0, lean[1])
        p.hips = [L['hip'][0] + lean[0] * .55, L['hip'][1], L['hip'][2] + (.012 * sway if stand and not moving else 0)]
        p.chest = [L['chest'][0] + E['chest'] * up + lean[0] * .45 + ad['chest'] + br * .022 + shake, L['chest'][1] + ad['cyaw'], L['chest'][2] + .01 * sway + ad['roll'] * .4]
        p.shrug = {s: (E['shrug'] + ad['shrug'] + br * .006) * k for s in SIDES}
        # head and eyes: the eyes jump first, the head follows more slowly
        R, J = trunk(p, d)
        tgt = self.look_target(t)
        flat = body(p.yaw) @ local(L['hip'][0] * .9 + .0) if L['kind'] == 'lie' else R['chest'] @ local(-p.chest[0] * .7 - p.hips[0] * .7)
        if tgt is None:
            want = (0., 0.)
        else:
            v = flat.T @ (tgt - J['head'] - UP * d['headup'])
            want = (math.atan2(v[0], max(1e-3, math.hypot(0, v[2])) if v[2] > 0 else v[2]), math.atan2(v[1], math.hypot(v[0], v[2])))
        wy, wp = min(1.35, max(-1.35, want[0])), min(.75, max(-.8, want[1]))
        F = self.f
        hy, hp = wy * .82, wp * .75
        a = 1 - math.exp(-dt / .17)
        F['hy'], F['hp'] = (hy, hp) if 'hy' not in F else (F['hy'] + (hy - F['hy']) * a, F['hp'] + (hp - F['hp']) * a)
        go = acting.gaze_offset(E['gaze'], t, self.seed)
        ey = min(.5, max(-.5, wy - F['hy'] + go[0]))
        ez = min(.38, max(-.45, wp - F['hp'] + go[1]))
        b = 1 - math.exp(-dt / .035)
        F['ey'], F['ez'] = (ey, ez) if 'ey' not in F else (F['ey'] + (ey - F['ey']) * b, F['ez'] + (ez - F['ez']) * b)
        speak = (.030 * math.sin(t * 5.1 + self.phase * 7) + .022 * math.sin(t * 8.3)) * min(1.2, E['energy'] + .4) if talk else 0.
        nod = 0.
        if not talk and st.speaking(t, self.id):           # listeners nod now and then
            w = (t + self.phase * 3) % 3.1
            nod = .07 * math.sin(w / .7 * 2 * math.pi) if w < .7 else 0
        Rh = flat @ local(0, F['hy'] + ad['hyaw'] + speak * .6 + shake * 2, 0) @ local(-F['hp'] + E['head'] + ad['head'] + speak + nod, 0, E['roll'] + ad['roll'])
        p.headR = Rh
        p.gaze = (F['ey'], F['ez'])
        bl = 0. if L['kind'] == 'lie' and self.asleep(t) else 1 - acting.blink_amount(t, self.blink)
        p.lid = E['lid'] * bl + min(0, ez) * .55 * bl
        p.lidlo = E['squint'] * bl + .25 * (1 - bl)
        R, J = trunk(p, d)
        for s in SIDES:
            ball, y, q = L['feet'][s]
            p.ankle[s], p.footR[s] = foot(ball, y, q, d)
        X = Ctx(self, p, R, J, i)
        self.X = X
        for s in SIDES:
            w, H, c, th = self.base_hand(s, t, L, E, X, br, sway)
            X.hold0[s] = (w, H)
            for l in self.layers:
                if l['side'] != s or not l['t0'] <= t <= l['t1'] + l['eout']:
                    continue
                f = smooth((t - l['t0']) / l['ein']) if l['ein'] else 1.
                if t > l['t1']:
                    f = min(f, 1 - smooth((t - l['t1']) / l['eout']))
                w2, H2, c2, th2 = l['fn'](min(t, l['t1'] + .35), X)
                # travel round the body, not through it
                bow = X.C @ V(SIGN[s] * .05, 0, .07) * math.sin(math.pi * f) * min(1, np.linalg.norm(w2 - w) / .3)
                w, H = lerp(w, w2, f) + bow, slerp(H, H2, f)
                c, th = [lerp(a_, b_, f) for a_, b_ in zip(c, c2)], lerp(th, th2, f)
            was = F.get('H' + s)
            if was is not None:                            # a wrist can only turn so fast, whichever way round is shorter
                ang = math.acos(min(1, max(-1, (np.trace(was.T @ H) - 1) / 2)))
                if ang > 15 * dt:
                    H = slerp(was, H, 15 * dt / ang)
            F['H' + s] = H
            p.wrist[s], p.handR[s], p.curl[s], p.thumb[s] = self.keep_out(w, s, X), H, c, th
        p.face = dict(E['face'])
        for v, amt in self.mouth(t).items():
            p.face[v] = amt
        self.pose = p
        self.R, self.J, self.miss = solve(p, d)
        for s in SIDES:                                    # the hand really is where the arm reached
            p.wrist[s] = self.J['wr.' + s]

    def keep_out(self, w, s, X):
        """Push a wrist out of the chest and belly."""
        q = X.C.T @ (w - X.chest)
        if -.35 < q[1] < .26:
            rx, rz = .175 * self.d['k'] * self.d['build'], .135 * self.d['k'] * self.d['build']
            m = math.hypot(q[0] / rx, q[2] / rz)
            if 1e-6 < m < 1:
                q[0], q[2] = q[0] / m, q[2] / m
                return X.chest + X.C @ q
        return w

    def asleep(self, t):
        return self.low0['kind'] == 'lie' and self.feel[0][2] <= .01 and not any(a <= t for a, *_ in self.segs)

    def mouth(self, t):
        """Lip shapes at time t, eased between cues so the mouth never snaps."""
        out = {}
        for cues, end in self.visemes:
            if not cues or t < cues[0][0] - .06 or t > end + .08:
                continue
            for j, (c0, v) in enumerate(cues):
                c1 = cues[j + 1][0] if j + 1 < len(cues) else end
                ease = min(.055, (c1 - c0) * .5 + .012)
                a = smooth((t - c0 + ease) / (2 * ease)) * (1 - smooth((t - c1 + ease) / (2 * ease)))
                if a > .002 and v != 'X':
                    out['v_' + v] = max(out.get('v_' + v, 0), a)
        for a, b in getattr(self, 'chew', []):
            if a < t < b:
                out['v_B'] = .55 * max(0, math.sin((t - a) * 15))
        return out

    def look_target(self, t):
        cur = [x for x in self.looks if x[0] <= t]
        ref = cur[-1][1] if cur else None
        st = self.stage
        if ref is None:
            who = st.speaking(t, self.id)
            if not who:
                others = [o for o in st.actors.values() if o is not self and np.linalg.norm(o.now_pos() - self.now_pos()) < 5]
                if 'swing' in self.low_at(t) or not others:
                    return None
                who = min(others, key=lambda o: np.linalg.norm(o.now_pos() - self.now_pos())).id
            ref = who
        if isinstance(ref, str):
            if ref in st.actors:
                o = st.actors[ref]
                return o.J['skull'] if hasattr(o, 'J') else o.low0['pel'] + UP * .7
            if ref == 'camera':
                return self.now_pos() + body(self.low_at(t)['yaw']) @ V(0, .7, 3)
            if ref in st.props:
                return st.now(ref)[:3, 3] + UP * .04
            n, _, a = ref.partition(':')
            an = st.world.anchors.get(a or n)
            if an is None:
                raise DirectionError(f'{self.id}: cannot look at "{ref}"')
            if n == 'desk' and a:
                return self.now_pos() * V(1, 1, 0) + body(self.end['yaw']) @ V(0, 0, .38) + UP * an['top']
            if n == 'screen' and a:
                return V(*an['keys']) + body(an['faces']) @ V(0, .22, .2)
            return V(an['pos'][0], an['pos'][1], an.get('look', 1.2))
        return ref

    def base_hand(self, s, t, L, E, X, br, sway):
        """Where an arm goes when it has nothing special to do, or what it does with a held thing."""
        g, d, k = SIGN[s], self.d, self.d['k']
        A, B, C = X.A, X.B, X.C
        hold = self.stage.hold_state(self, s, t)
        if L['kind'] == 'lie':
            w, H, c = X.pel + B @ V(g * .25, 0, -.12) * k + V(0, 0, -.04), hand_frame(B @ V(0, 0, 1), -UP), .35
        elif L['kind'] == 'sit':
            w = X.pel + B @ V(g * .125, .105, d['thigh'] * .62)
            H, c = hand_frame(B @ V(-g * .12, -.12, 1), B @ V(0, -1, 0)), .3
        elif L['kind'] in ('sitfloor', 'crouch'):
            w = X.pel + B @ V(g * .16, .12 if L['kind'] == 'sitfloor' else .22, .34) * V(1, 1, 1)
            H, c = hand_frame(B @ V(-g * .1, -.2, 1), B @ V(0, -1, 0)), .35
        else:
            sw = L.get('swing', {}).get(s, 0.)
            run = L.get('run', 0.)
            ang = sw + .045 + .02 * sway
            bend = .97 - .02 * abs(sw) - .16 * run
            Bp = B @ local(L['hip'][0] * .4 + X.p.chest[0] * .25)
            v = Bp @ V(g * (.125 + .03 * run), -math.cos(ang), math.sin(ang) + .05)
            w = X.sh[s] + unit(v) * A * bend + UP * .30 * run * A + B @ V(0, 0, .16 * run)
            fw = Bp @ V(-g * .02, -math.cos(ang + .3), math.sin(ang + .3) + .02)
            if run > 0:
                fw = lerp(fw, B @ V(-g * .2, .25, 1), run)
            H, c = hand_frame(fw, B @ V(-g, 0, -.15)), E['curl'] + run * .7
            if not L.get('swing') and s not in self.held:
                m = E['hands']
                if m == 'guard':
                    w2 = X.at(s, V(g * -.10, -.26, .36))
                    H2 = hand_frame(C @ V(-g * .3, .85, .3), C @ V(-g * .25, -.1, .9))
                elif m == 'hips':
                    w2 = X.pel + X.Rp @ V(g * .165, .085, .03) * k
                    H2 = hand_frame(X.Rp @ V(-g * .55, -.35, .55), X.Rp @ V(-g, .0, -.4))
                elif m == 'fidget':
                    w2 = X.pel + X.Rp @ V(g * (.055 + .008 * math.sin(t * 3.1 + g)), .17 + .006 * math.sin(t * 4.3), .20) * k
                    H2 = hand_frame(X.Rp @ V(-g * .85, .1, .35), X.Rp @ V(-g * .1, .1, -1))
                else:
                    w2, H2 = w, H
                q = self.f.get('att' + s, 0.) + (float(m != 'hang') - self.f.get('att' + s, 0.)) * .10
                self.f['att' + s] = q
                q = smooth(q)
                w, H = lerp(w, w2, q), slerp(H, H2, q)
        curl, thumb = [c * (1 + .06 * f) for f in range(4)], .25
        if hold:
            kind, u, both, M = hold
            p = PR.P[kind]
            hc, ht = held_curl(kind, d)
            if both:
                w2, H2, hc, ht = self.two_hand(M, kind, s, X)
            elif p['grip'] == 'flat':
                H2 = hand_frame(B @ V(-g * .18, .86, .30), B @ V(-g * .12, .30, -.95))
                w2 = X.sh[s] + B @ V(-g * .12, -.36, .54) * A
            elif p['grip'] == 'stick' and p['box'][2] > .5:
                H2 = hand_frame(B @ V(-g * .1, .1, 1), B @ V(-g, 0, 0)) if kind == 'umbrella' else hand_frame(B @ V(0, -.55, .8), B @ V(-g, 0, 0))
                w2 = X.sh[s] + B @ V(-g * .02, -.42 if kind == 'umbrella' else -.80, .48 if kind == 'umbrella' else .25) * A
            else:
                lo = L['kind'] == 'sit'
                H2 = hand_frame(B @ V(-g * .22, .04, 1), B @ V(-g, -.0, -.22))
                w2 = X.sh[s] + B @ V(g * .02, -.50 if lo else -.52, .52) * A + UP * .006 * br
                if 'swing' in L:
                    w2 = w2 + B @ V(0, .012 * L['swing'][s], .05 * L['swing'][s])
            w, H = lerp(w, w2, u), slerp(H, H2, u)
            curl, thumb = [lerp(a, b, u if not both else 1) for a, b in zip(curl, hc)], lerp(thumb, ht, u)
            if self.stage.holder.get(self.stage.held_id(self, s)) and u < 1:
                curl, thumb = hc, ht
        return w, H, curl, thumb


class Ctx:
    """Body measurements a hand needs while it moves."""

    def __init__(self, act, p, R, J, i):
        self.p, self.C, self.H, self.Rp = p, R['chest'], R['head'], R['pelvis']
        self.B = body(p.yaw)
        self.sh = {s: J['sh.' + s] for s in SIDES}
        self.chest, self.skull, self.pel, self.J = J['chest'], J['skull'], J['pelvis'], J
        self.A = act.d['ua'] + act.d['fa']
        self.hold0 = {}

    def at(self, s_, v):
        return self.sh[s_] + self.C @ V(*v) * self.A

    def catch(self, s):
        return self.chest + self.B @ V(SIGN[s] * .10, .10, .43)


class Stage:
    """One shot being acted: the people, the things, the doors, the clock."""

    def __init__(self, world, chars, state, kinds, seed=1):
        self.world, self.kinds, self.seed = world, kinds, seed
        self.props = {k: np.array(v, float) for k, v in state['props'].items()}
        self.holder, self.grip0 = {}, {}
        self.events, self.sfx, self.steps, self.contacts, self.doors = [], [], [], [], {}
        self.door0 = dict(state.get('doors', {}))
        self.door_plan = dict(self.door0)
        self.plan = {k: v.copy() for k, v in self.props.items()}
        self.fly, self.carry = {}, {}
        self.actors = {c: Actor(c, chars[c], s, self) for c, s in state['actors'].items()}
        for a in self.actors.values():
            for s, pid in a.held.items():
                self.holder[pid] = (a.id, s)
                self.grip0[pid] = (-9., held_rel(kinds[pid], s, a.d) if s != 'B' else None)
                if s == 'B':
                    self.carry[pid] = dict(t=-9., M=self.props[pid], to=None)
        self.clock = 0.

    # ---- planning
    def event(self, t, kind, pid, actor, data):
        self.events.append((t, len(self.events), kind, pid, actor, data))
        if kind == 'rest':
            self.plan[pid] = data

    def prop_plan(self, pid):
        return self.plan[pid]

    def taken(self):
        return [M[:3, 3] for M in self.plan.values()]

    def speaking(self, t, me=None):
        for a in self.actors.values():
            if a.id != me and any(l[0] <= t < l[1] for l in a.lines):
                return a.id
        return None

    def door_angle(self, did, t):
        v = self.door0.get(did, 0.)
        for t0, t1, a, b in sorted(self.doors.get(did, [])):
            if t >= t0:
                v = lerp(a, b, smooth((t - t0) / (t1 - t0)))
        return v

    # ---- while running
    def now(self, pid):
        return self.props[pid]

    def now_or_plan(self, actor, j):
        return actor.J[j] if hasattr(actor, 'J') else actor.low0['pel'] + UP * .45

    def held_id(self, actor, s):
        for pid, (a, h) in self.holder.items():
            if a == actor.id and h in (s, 'B'):
                return pid

    def hold_state(self, actor, s, t):
        pid = self.held_id(actor, s)
        if not pid:
            return None
        both = self.holder[pid][1] == 'B'
        return self.kinds[pid], 1. if both else smooth((t - self.grip0[pid][0]) / .55), both, self.carry_pose(actor, pid, t) if both else self.props[pid]

    def carry_pose(self, a, pid, t):
        """Two-handed things travel from where they were lifted to the front of the body."""
        c = self.carry[pid]
        kind = self.kinds[pid]
        p = PR.P[kind]
        L = a.low_at(t)
        X = a.X if hasattr(a, 'X') else None
        pel = X.pel if X else L['pel']
        B = body(L['yaw'])
        side = np.column_stack([B[:, 0], -B[:, 2], UP])
        lift = .10 if p['at'] > .05 else .24
        M = mat4(side, V(*pel[:2], 0) + B @ V(0, 0, .19 * a.d['k'] + p['box'][1]) + UP * (pel[2] + lift * a.d['k'] - p['at'] * .5))
        if c['M'][:3, 0] @ B[:, 0] < 0:
            c['M'] = c['M'] @ mat4(rot(UP, math.pi), V(0, 0, 0))
        M = mix4(c['M'], M, smooth((t - c['t']) / .8))
        if c['to']:
            t0, goal, T = c['to']
            if goal[:3, 0] @ B[:, 0] < 0:
                goal = goal @ mat4(rot(UP, math.pi), V(0, 0, 0))
            u = smooth((t - t0) / T)
            M = mix4(M, goal, u)
            M[2, 3] += .06 * math.sin(math.pi * u)
        return M

    def update_props(self, t, prev):
        for ev in self.events:
            if not prev < ev[0] <= t + 1e-9:
                continue
            te, _, kind, pid, a, x = ev
            if kind == 'attach':
                f = self.fly.pop(pid, None)
                if f:                                      # caught between two frames: use the exact arrival point
                    self.props[pid][:3, 3] = f[1] + f[2] * (te - f[0]) - UP * G * (te - f[0]) ** 2 / 2 + UP * PR.P[self.kinds[pid]]['at'] - self.props[pid][:3, :3] @ V(0, 0, PR.P[self.kinds[pid]]['at'])
                self.holder[pid] = (a.id, x)
                if x == 'B':
                    self.carry[pid] = dict(t=te, M=self.props[pid].copy(), to=None)
                    self.grip0[pid] = (te, None)
                else:
                    H = mat4(a.R['hand.' + x], a.J['wr.' + x])
                    self.grip0[pid] = (te, np.linalg.inv(H) @ self.props[pid])
            elif kind == 'carry_to':
                self.carry[pid]['to'] = (te, x[0], x[1])
            elif kind == 'regrip':
                s = self.holder[pid][1]
                M = next(e[5] for e in self.events if e[2] == 'rest' and e[3] == pid and e[0] >= te)
                w, H = a.take_frame(pid, s, M)
                self.grip0[pid] = (te, held_rel(self.kinds[pid], s, a.d), np.linalg.inv(mat4(H, w)) @ M)
            elif kind == 'rest':
                self.holder.pop(pid, None)
                self.settle = getattr(self, 'settle', {})
                self.settle[pid] = (te, self.props[pid].copy(), x)
            elif kind == 'fly':
                self.holder.pop(pid, None)
                at = PR.P[self.kinds[pid]]['at']
                p0 = pt(self.props[pid], (0, 0, at)) - UP * at
                if x:
                    o = x['to']
                    end = (o.X.catch(o.free_hand_now(pid)) if isinstance(o, Actor) else o) - UP * at * isinstance(o, Actor)
                    v = (end - p0) / x['T'] + UP * G * x['T'] / 2
                else:
                    v = V(0, 0, 0)
                self.fly[pid] = [te, p0, v, self.props[pid][:3, :3].copy(), 0]
        for pid, (te, M0, M1) in list(getattr(self, 'settle', {}).items()):
            u = smooth((t - te) / .12)
            self.props[pid] = mix4(M0, M1, u)
            if u >= 1:
                del self.settle[pid]
        for pid, f in list(self.fly.items()):
            te, p0, v, R0, n = f
            u = t - te
            p = p0 + v * u - UP * G * u * u / 2
            floor = self.world.top_at(p, p0[2] + .05)
            vz = v[2] - G * u
            R = rot(np.cross(UP, v) if np.linalg.norm(v[:2]) > .1 else (1, 0, 0), u * 4 if n == 0 and np.linalg.norm(v[:2]) > .1 else 0) @ R0
            if p[2] <= floor and vz < 0:
                p[2] = floor
                if n == 0:
                    self.sfx.append((t, 'thud', .5))
                rest = rest_matrix(self.kinds[pid], p, math.atan2(R[1, 0], R[0, 0]))
                b = V(v[0] * .45, v[1] * .45, -vz * .38)
                if n >= 3 or abs(b[2]) < .35:
                    self.settle = getattr(self, 'settle', {})
                    at = PR.P[self.kinds[pid]]['at']
                    self.settle[pid] = (t, mat4(R, p + UP * at - R @ V(0, 0, at)), rest)
                    del self.fly[pid]
                else:
                    self.fly[pid] = [t, p, b, rest[:3, :3], n + 1]
                    self.fly[pid][1] = rest[:3, 3]
            at = PR.P[self.kinds[pid]]['at']
            self.props[pid] = mat4(R, p + UP * at - R @ V(0, 0, at))
        for pid, (aid, s) in self.holder.items():
            a = self.actors[aid]
            if s == 'B':
                self.props[pid] = self.carry_pose(a, pid, t)
                continue
            g = self.grip0[pid]
            goal = held_rel(self.kinds[pid], s, a.d)
            rel = mix4(g[1], g[2], smooth((t - g[0]) / .3)) if len(g) == 3 else mix4(g[1], goal, smooth((t - g[0]) / .35))
            self.props[pid] = mat4(a.R['hand.' + s], a.J['wr.' + s]) @ rel

    def snapshot(self):
        keep = ('props', 'holder', 'grip0', 'carry', 'fly', 'sfx')
        return {k: ({a: (b.copy() if hasattr(b, 'copy') else b) for a, b in getattr(self, k).items()} if isinstance(getattr(self, k), dict) else list(getattr(self, k))) for k in keep}

    def run(self, dur, fps):
        """Two passes: the first finds where arms fall short, the second bends the body to help."""
        n = max(2, round(dur * fps))
        snap = self.snapshot()
        for a in self.actors.values():
            a.blink = acting.blinks(a.emotion, dur, a.seed)
        out = None
        for final in (False, True):
            for k, v in snap.items():
                setattr(self, k, {a: (b.copy() if hasattr(b, 'copy') else b) for a, b in v.items()} if isinstance(v, dict) else list(v))
            self.settle = {}
            short = {a: np.zeros(n) for a in self.actors}
            for a in self.actors.values():
                a.f = {}
                for q in ('J', 'X', 'pose'):
                    if hasattr(a, q):
                        delattr(a, q)
            for a in self.actors.values():
                a.pose = None
            for a in self.actors.values():                 # warm-up so partners can see each other
                a.frame(0., 0, 1 / fps)
            self.update_props(0., -1e-6)
            for a in self.actors.values():
                a.f = {}
            out = dict(n=n, fps=fps, dur=n / fps, actors={a: dict(M=np.zeros((n, len(bone_matrices(q.R, q.J)), 4, 4)), face=[], miss=np.zeros((n, 4)),
                       ball=np.zeros((n, 2, 3)), planted=np.zeros((n, 2), bool), head=np.zeros((n, 3)), front=np.zeros((n, 3)), pel=np.zeros((n, 3)), hand=np.zeros((n, 2, 3)),
                       low=np.zeros((n, 3))) for a, q in self.actors.items()},
                       props={p: np.zeros((n, 4, 4)) for p in self.props}, held={p: [None] * n for p in self.props}, doors={})
            prev = -1e-6
            for i in range(n):
                t = i / fps
                for a in self.actors.values():
                    a.frame(t, i, 1 / fps)
                    short[a.id][i] = max(a.miss['hand.L'] if a.wants('L', t) else 0, a.miss['hand.R'] if a.wants('R', t) else 0)
                self.update_props(t, prev)
                prev = t
                for a in self.actors.values():
                    o = out['actors'][a.id]
                    o['M'][i] = bone_matrices(a.R, a.J)
                    o['face'].append(a.pose.face)
                    o['miss'][i] = [a.miss[q] for q in ('hand.L', 'hand.R', 'foot.L', 'foot.R')]
                    o['ball'][i] = [a.J['ball.L'], a.J['ball.R']]
                    L = a.low_at(t)
                    o['planted'][i] = [L['feet'][s][0][2] < .004 and L['kind'] in ('stand', 'sit', 'crouch') for s in SIDES]
                    o['head'][i], o['front'][i], o['pel'][i] = a.J['skull'], a.R['head'][:, 2], a.J['pelvis']
                    o['hand'][i] = [palm_point(a.R['hand.' + s], a.J['wr.' + s], a.d) for s in SIDES]
                    o['low'][i] = [min(a.J['heel.' + s][2] for s in SIDES), min(a.J['ball.' + s][2] for s in SIDES), 0]
                for p, M in self.props.items():
                    out['props'][p][i] = M
                    out['held'][p][i] = self.holder.get(p)
            if final:
                break
            for a in self.actors.values():
                a.assist = self.help(short[a.id], fps, a)
        for did in {*self.door0, *self.doors}:
            out['doors'][did] = np.array([self.door_angle(did, i / fps) for i in range(n)])
        out['sfx'] = sorted((t, k, v) for t, k, v in self.sfx if t < dur) + [(t, 'run' if r else 'step', .5) for t, _, _, r in self.steps if t < dur]
        out['contacts'] = self.contacts
        return out

    @staticmethod
    def help(short, fps, a):
        """Lean and bend the knees, eased in and out around the moment of reach."""
        m = np.minimum(short * 1.15 + (short > .002) * .03, .75)
        if m.max() <= 0:
            return np.zeros((len(m), 2))
        w = int(fps * .42)
        pad = np.pad(m, w, mode='edge')
        top = np.array([pad[i:i + 2 * w + 1].max() for i in range(len(m))])
        ker = np.hanning(2 * w + 3)[1:-1]
        g = np.convolve(np.pad(top, w, mode='edge'), ker / ker.sum(), 'valid')
        low = np.array([q['kind'] == 'stand' for q in (a.low_at(i / fps) for i in range(len(m)))], float)
        lean = np.minimum(g / .42, 1.0)
        return np.column_stack([lean, np.clip(g - .18, 0, .30) * low])

    def final_state(self):
        st = dict(actors={}, props={k: v.copy() for k, v in self.props.items()}, doors=dict(self.door_plan))
        for a in self.actors.values():
            L = a.end
            held = {s: p for p, (i, s) in self.holder.items() if i == a.id}
            st['actors'][a.id] = dict(low=L, pos=L['pos'], yaw=L['yaw'], held=held, emotion=a.feel[-1][1], amount=a.feel[-1][2])
        return st


def _wants(self, s, t):
    """Is this hand meant to be somewhere exact right now?"""
    return any(l['side'] == s and l['busy'] and not l.get('soft') and l['t0'] + l['ein'] * .9 <= t <= l['t1'] for l in self.layers)


def _free_now(self, pid):
    return next((s for s, q in self.held.items() if q == pid), 'R')


Actor.wants = _wants
Actor.free_hand_now = _free_now
