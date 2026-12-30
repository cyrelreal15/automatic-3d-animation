"""The camera director: which shot to use, where to stand, how to move, and proof that it frames the actors.

Sizes: EWS establishing, WS wide, MS medium, MCU medium close, CU close, ECU extreme close, OTS over the shoulder, TWO two people."""
import math
import numpy as np
from .skeleton import V, unit, smooth, lerp, rot

UP = V(0, 0, 1)
SIZES = {'EWS': (7.0, 24), 'WS': (2.55, 32), 'MS': (1.30, 40), 'MCU': (.92, 55), 'CU': (.66, 70), 'ECU': (.40, 85), 'OTS': (1.0, 50), 'TWO': (1.75, 38)}
MOVES = ('static', 'push', 'pull', 'pan', 'tilt', 'track', 'orbit', 'crane', 'zoom', 'handheld')
NAMES = {'establishing': 'EWS', 'extreme wide': 'EWS', 'wide': 'WS', 'full': 'WS', 'medium': 'MS', 'medium close': 'MCU', 'close': 'CU', 'close-up': 'CU',
         'extreme close-up': 'ECU', 'extreme close': 'ECU', 'over-the-shoulder': 'OTS', 'over the shoulder': 'OTS', 'two': 'TWO', 'two-shot': 'TWO'}
SENSOR = 36.
STRONG = {'shock': 'CU', 'fear': 'CU', 'sad': 'CU', 'angry': 'MCU', 'love': 'CU', 'suspense': 'MCU'}
PHYSICAL = {'walk', 'run', 'jump', 'fall', 'climb', 'dance', 'punch', 'throw', 'hug', 'handshake', 'sit', 'stand', 'lie', 'wake', 'open_door', 'close_door'}
HANDS = {'pick_up', 'place', 'drink', 'eat', 'write', 'type', 'use', 'touch', 'drop'}


def choose(shot, index, last, people):
    """Pick size and movement from what happens in the shot. Anything the writer set is kept."""
    cam = dict(shot.get('camera') or {}) if not isinstance(shot.get('camera'), str) else {'size': shot['camera']}
    acts = {a['a'] for a in shot.get('do', [])}
    lines = shot.get('lines', [])
    top = max(lines, key=lambda l: l.get('amount', .8), default=None)
    emo = top.get('emotion') if top else None
    if not cam.get('size'):
        if index == 0:
            s = 'WS'
        elif acts & {'punch', 'hug', 'handshake', 'throw'} and people > 1:
            s = 'TWO'
        elif acts & PHYSICAL:
            s = 'WS'
        elif acts & HANDS:
            s = 'MS'
        elif top and top.get('amount', .8) >= .85 and emo in STRONG:
            s = STRONG[emo]
        elif lines and people > 1:
            s = ('OTS', 'MCU', 'MS')[index % 3]
        elif lines:
            s = ('MS', 'MCU', 'CU')[index % 3]
        else:
            s = 'MS'
        if last and last.get('size') == s and last.get('on') == cam.get('on') and s in ('OTS', 'MCU', 'CU'):
            s = {'OTS': 'MCU', 'MCU': 'CU', 'CU': 'MCU'}[s]                # avoid a jump cut on the same size
        cam['size'] = s
    cam['size'] = NAMES.get(cam['size'].lower(), cam['size'].upper())
    if cam['size'] not in SIZES:
        raise ValueError(f'unknown shot size "{cam["size"]}". Use one of: {", ".join(SIZES)}')
    if not cam.get('move'):
        cam['move'] = ('track' if acts & {'walk', 'run'} else 'push' if emo in ('shock', 'fear', 'suspense', 'sad', 'love') else
                       'crane' if index == 0 and cam['size'] in ('EWS', 'WS') else 'handheld' if acts & {'punch', 'fall'} or emo == 'angry' else 'static')
    if cam['move'] not in MOVES:
        raise ValueError(f'unknown camera move "{cam["move"]}". Use one of: {", ".join(MOVES)}')
    if not cam.get('on'):
        cam['on'] = (top or {}).get('who') or next((a['who'] for a in shot.get('do', [])), None)
    return cam


def soft(x, n):
    """Heavy smoothing, so the camera glides instead of copying every step."""
    if n < 3 or len(x) < 3:
        return x
    k = np.hanning(n + 2)[1:-1]
    k /= k.sum()
    p = np.pad(x, ((n // 2, n - 1 - n // 2), (0, 0)), mode='edge')
    return np.column_stack([np.convolve(p[:, i], k, 'valid') for i in range(x.shape[1])])


def look(eye, at, roll=0.):
    z = unit(eye - at)
    x = unit(np.cross(UP, z))
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, np.cross(z, x), z, eye
    if roll:
        M[:3, :3] = M[:3, :3] @ rot((0, 0, 1), roll)
    return M


def project(M, lens, aspect, p):
    """World point to picture coordinates, 0 to 1 from the bottom left, and distance."""
    q = M[:3, :3].T @ (np.asarray(p) - M[:3, 3])
    d = -q[2]
    if d < 1e-3:
        return -9., -9., d
    f = lens / SENSOR * (1 if aspect >= 1 else 1 / aspect * aspect)
    s = max(1., aspect)                                                    # sensor fits the long side
    wide, tall = (1., 1 / aspect) if aspect >= 1 else (aspect, 1.)
    return .5 + q[0] / d * f / wide, .5 + q[1] / d * f / tall, d


def _hit(a, b, h):
    """Does the line a + t b, t from 0 to 0.96, cross a box of half size h round the origin?"""
    t0, t1 = 0., .96
    for i in range(3):
        if abs(b[i]) < 1e-9:
            if abs(a[i]) > h[i]:
                return False
            continue
        u, w = sorted(((-h[i] - a[i]) / b[i], (h[i] - a[i]) / b[i]))
        t0, t1 = max(t0, u), min(t1, w)
    return t0 < t1


def rays_blocked(world, eye, at):
    """Does furniture or a tree stand between the lens and the face? Walls behind the camera are hidden instead."""
    v = at - eye
    L = np.linalg.norm(v)
    for q in world.shapes:
        if q['k'] == 'door':                                                 # the leaf, closed and swung open
            a_ = world.anchors[q['id']]
            h0, al, n = V(*a_['hinge']), V(*a_['along']), V(*a_['inward'])
            for d_ in (al, n):
                c = h0 + d_ * q['w'] / 2 + UP * q['h'] / 2
                if _hit(eye - c, v, np.abs(d_) * q['w'] / 2 + V(.03, .03, q['h'] / 2)):
                    return True
            continue
        if q['k'] not in ('box', 'cyl', 'ball') or (q.get('tag') or '').startswith('wall'):
            continue
        c = V(*q['c'])
        if q['k'] == 'box':
            h = V(*q['s']) / 2
            R = rot(UP, q.get('rz', 0))
        elif q['k'] == 'cyl':
            r = max(q['r'], q['r2'])
            h, R = V(r, r, q['h'] / 2), np.eye(3)
        else:
            h, R = V(*q['s']) * q['r'], np.eye(3)
        if _hit(R.T @ (eye - c), R.T @ v, h):
            return True
    return False


def plan(cam, perf, world, axis, aspect, order=()):
    """Camera matrices for each frame of a shot.

    axis: the side of the action the camera stays on (unit vector), kept for a whole scene so
    left and right never swap between cuts."""
    n, fps = perf['n'], perf['fps']
    A = perf['actors']
    ids = list(A)
    on = cam.get('on') if cam.get('on') in A else None
    size = cam['size']
    h, lens = SIZES[size]
    h *= cam.get('scale', 1.)
    lens = cam.get('lens', lens)
    if aspect < 1:
        lens *= .9
    who = [on] if on and size not in ('EWS', 'TWO') else ids
    if size == 'WS' and on and not cam.get('solo'):                         # a wide shot includes everyone close by
        who = [w for w in ids if w == on or np.linalg.norm(A[w]['pel'][n // 2] - A[on]['pel'][n // 2]) < 2.6]
    if size == 'WS' and on is None or not who:
        who = ids
    if not ids:
        who, focus = [], np.repeat(V(0, 1, 1.2)[None], n, 0)
        near = focus
    if cam.get('at'):                                                       # a thing or a place, not a person
        focus = np.repeat(V(*cam['at'])[None], n, 0)
        h = cam.get('height', h)
        near = focus
    elif who:
        head = np.stack([A[w]['head'] for w in who])
        pel = np.stack([A[w]['pel'] for w in who])
        mid_h, mid_p = head.mean(0), pel.mean(0)
        r = .20
        top = head[:, :, 2].max(0) + r + .06
        k = {'ECU': None, 'EWS': None}.get(size, 1)
        focus = mid_h.copy()
        body_h = np.maximum(.4, head[:, :, 2].max(0) + r)
        if size == 'ECU':
            focus[:, 2] = mid_h[:, 2]
        elif size in ('WS', 'EWS'):
            low = np.minimum(pel[:, :, 2].min(0) - .85, 0)
            h = max(h, float((top - low).max()) * 1.12)
            focus[:, 2] = (top + low) / 2 + h * .02
        elif size == 'TWO':
            focus[:, 2] = top - h * .43
        else:
            focus[:, 2] = top - h * (.5 - .045)
        near = head.min(0) if len(who) == 1 else mid_h
        spread = np.linalg.norm((head - mid_h)[:, :, :2], axis=2).max() if len(who) > 1 else 0.
        h = max(h, (2 * spread + .95) / aspect * (1.0 if size != 'EWS' else 1.4))
        flat = lambda x: soft(x, int(fps * (.9 if cam['move'] in ('track', 'handheld') else 1.6)) | 1)
        focus = flat(focus)
        if cam['move'] not in ('track', 'handheld', 'pan', 'tilt'):
            travel = np.linalg.norm(focus.max(0) - focus.min(0))
            if travel < .25 * h:                                             # a still camera for a nearly still actor
                focus = np.repeat(np.median(focus, 0)[None], n, 0)
    f = lens / SENSOR
    tall = 1 / aspect if aspect >= 1 else 1.
    dist = h / (tall / f)
    ax = unit(V(axis[0], axis[1], 0))
    m0 = n // 2
    fr = A[on]['front'][m0] * V(1, 1, 0) if on and size != 'TWO' else ax
    fr = unit(fr) if np.linalg.norm(fr) > .3 else ax
    other = None
    if size == 'OTS':
        o = [w for w in ids if w != on]
        other = min(o, key=lambda w: np.linalg.norm(A[w]['head'][m0] - A[on]['head'][m0])) if o and on else None
    base = cam.get('angle')
    if base is not None:                                                    # degrees round the subject from its own front
        cands = [rot(UP, math.radians(base)) @ fr]
    elif other:
        cands = [None]
    elif size in ('WS', 'EWS', 'TWO') or not on:
        cands = [rot(UP, math.radians(a)) @ ax for a in (12, -14, 28, -30, 0, 45, -45, 62, -62, 80, -80)]
    else:
        side = 1. if np.cross(fr, ax)[2] >= 0 else -1.
        c = fr @ ax
        first = min(math.degrees(math.acos(min(1, max(-1, c)))), 34) if c < .94 else 20
        cands = [rot(UP, math.radians(a * side)) @ fr for a in (first, first * .5, first + 18, 8, -10, first + 34, -28, first + 60, -60)]
    height = cam.get('level', {'WS': -.05, 'EWS': .16, 'TWO': .0}.get(size, .015))
    if cam.get('tone') == 'low':
        height = -.32
    elif cam.get('tone') == 'high':
        height = .42

    def place(d, u=None):
        """Eye position for a direction, at every frame."""
        w = np.linspace(0, 1, n)
        w = np.array([smooth(x) for x in w])
        F, D = focus.copy(), np.full(n, dist)
        mv, amt = cam['move'], cam.get('amount', 1.)
        L = np.full(n, float(lens))
        dirs = np.repeat(unit(d + UP * height)[None], n, 0)
        if mv == 'push':
            D = dist * (1.10 - .22 * amt * w)
        elif mv == 'pull':
            D = dist * (.88 + .30 * amt * w)
        elif mv == 'zoom':
            L = lens * (1 + .35 * amt * w)
        elif mv == 'orbit':
            dirs = np.array([rot(UP, math.radians((x - .5) * 34 * amt)) @ dirs[0] for x in w])
        eye = F + dirs * D[:, None]
        if mv in ('pan', 'tilt'):                                            # the tripod stays put and the head turns
            eye = np.repeat(eye[n // 2][None], n, 0)
            if np.linalg.norm(F[-1] - F[0]) < .3:
                s = np.cross(UP, d) if mv == 'pan' else UP
                F = F + s * ((w - 1) * h * .55 * amt)[:, None]
        elif mv == 'crane':
            eye = eye + UP * ((1 - w) * h * .42 * amt)[:, None]
        elif mv == 'handheld':
            t = np.arange(n) / fps
            j = np.column_stack([np.sin(t * a + b) * .6 + np.sin(t * a * 2.3 + c_) * .4 for a, b, c_ in ((2.1, 0, 1), (1.7, 2, 4), (2.6, 5, 3))])
            eye, F = eye + j * .012 * h * amt, F + j[:, ::-1] * .008 * h * amt
        eye[:, 2] = np.maximum(eye[:, 2], .12)
        return eye, F, L

    best = None
    for i, d in enumerate(cands):
        if d is None:                                                        # over the shoulder of the listener
            H, O = A[on]['head'][m0], A[other]['head'][m0]
            v = unit((O - H) * V(1, 1, 0))
            sd = np.cross(UP, v)
            sd = sd * (1. if sd @ ax >= 0 else -1.)
            gap = np.linalg.norm((O - H)[:2])
            eye0 = O + v * .62 + sd * .44 + UP * .10
            d = unit((eye0 - H) * V(1, 1, 0))
            dist = float(np.linalg.norm(eye0 - focus[m0]))
            f_ = dist / h * tall
            lens = f_ * SENSOR
            focus = focus + np.cross(UP, d) * (-.10 if np.cross(d, sd)[2] > 0 else .10) * h
            height = .04
        eye, F, L = place(d)
        bad = 0.
        if world.indoor:                                                     # stay in the room if possible; a wall behind the lens is hidden
            w_, d_, hh = world.rect
            over = max(0, abs(eye[:, 0]).max() - w_ / 2 + .1) * 1.5 + max(0, eye[:, 1].max() - d_ / 2 + .1) * 1.5 + max(0, -eye[:, 1].min() - d_ / 2 - 3.)
            bad += over * 1.6
            eye[:, 2] = np.minimum(eye[:, 2], hh - .15)
        see = near if who else focus
        for j in (0, n // 2, n - 1):
            pts = [see[j]] if len(who) < 2 or size == 'OTS' else [A[w]['head'][j] for w in who]
            pts += [A[w]['pel'][j] for w in who] if size in ('WS', 'TWO') else []
            bad += 4. * sum(rays_blocked(world, eye[j], q) for q in pts) / max(1, len(pts)) * (1.5 if len(pts) > 1 else 1)
            for o in ids:                                                    # nobody's head in front of the subject
                if o != on and on and size != 'OTS':
                    a, b = A[on]['head'][j] - eye[j], A[o]['head'][j] - eye[j]
                    t = (b @ a) / (a @ a)
                    if 0 < t < .95 and np.linalg.norm(b - a * t) < .27:
                        bad += 3
                    q = project(look(eye[j], F[j]), L[j], aspect, A[o]['head'][j])
                    if 0 < t < .8 and -.1 < q[0] < 1.1:                      # a large back of the head in the foreground
                        bad += 1.6
        bad += i * .12
        if best is None or bad < best[0]:
            best = (bad, eye, F, L)
    _, eye, F, L = best
    M = np.stack([look(e, a) for e, a in zip(eye, F)])
    tgt = near if who else focus
    fd = np.linalg.norm(eye - tgt, axis=1) - (.17 if len(who) == 1 else 0)
    fst = {'EWS': 11, 'WS': 5.6, 'TWO': 4., 'MS': 2.8, 'MCU': 2.2, 'CU': 2., 'ECU': 2.8, 'OTS': 2.2}[size]
    return dict(M=M, lens=np.asarray(L, float), focus=np.maximum(fd, .2), fstop=cam.get('fstop', fst), size=size, move=cam['move'], on=on, who=who, aspect=aspect, clear=best[0] < 3)


def check(cp, perf, words=True):
    """Prove the framing: faces inside the picture, sensible headroom, no swinging about."""
    out = []
    n = perf['n']
    asp = cp['aspect']
    for w in cp['who']:
        P = perf['actors'][w]
        bad = 0
        for i in range(0, n, max(1, n // 24)):
            x, y, d = project(cp['M'][i], cp['lens'][i], asp, P['head'][i])
            e = project(cp['M'][i], cp['lens'][i], asp, P['head'][i] + V(0, 0, .22))
            if d < .25 or not .06 < x < .94 or not .10 < y < .95 or e[1] > 1.03 and cp['size'] not in ('ECU',):
                bad += 1
        if bad > 1:
            out.append(f'{w} leaves the frame in {bad} of {len(range(0, n, max(1, n // 24)))} checked frames')
    e = cp['M'][:, :3, 3]
    if len(e) > 2:
        v = np.linalg.norm(np.diff(e, axis=0), axis=1) * perf['fps']
        if v.max() > 4.5:
            out.append(f'camera moves at {v.max():.1f} m/s, too fast to watch')
    if not cp['clear']:
        out.append('something may stand between the camera and the face')
    return out
