"""Skeleton, forward and inverse kinematics. Pure numpy, no Blender, so it can be tested anywhere.

World axes are Blender's: Z up. A character with yaw 0 faces -Y. Every body frame is a 3x3
matrix whose columns are (left, up, front). Hand frames are (x, fingers, back-of-hand)."""
import math
import numpy as np

SIDES = ('L', 'R')
SIGN = {'L': 1.0, 'R': -1.0}
FINGER_X = (.030, .010, -.010, -.029)       # index to little, towards the thumb is positive


def V(*a):
    return np.array(a, float)


def unit(v):
    n = np.linalg.norm(v)
    return v / n if n > 1e-9 else V(0, 0, 1)


def smooth(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def lerp(a, b, t):
    return a + (b - a) * t


def rot(axis, ang):
    x, y, z = unit(np.asarray(axis, float))
    c, s = math.cos(ang), math.sin(ang)
    C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def body(yaw):
    """Body frame for a heading in radians."""
    s, c = math.sin(yaw), math.cos(yaw)
    return np.array([[c, 0, s], [s, 0, -c], [0, 1, 0]], float)


def yaw_to(a, b):
    d = np.asarray(b, float)[:2] - np.asarray(a, float)[:2]
    return math.atan2(d[0], -d[1])


def wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def local(pitch=0., yaw=0., roll=0.):
    """Pitch leans forward, yaw turns left, roll tips to the character's right."""
    return rot((0, 1, 0), yaw) @ rot((1, 0, 0), pitch) @ rot((0, 0, 1), roll)


def slerp(A, B, t):
    if t <= 0:
        return A
    if t >= 1:
        return B
    D = A.T @ B
    c = min(1, max(-1, (np.trace(D) - 1) / 2))
    a = math.acos(c)
    if a < 1e-6:
        return B
    if math.pi - a < 1e-3:                       # opposite: pick any stable axis
        w, v = np.linalg.eigh((D + D.T) / 2)
        ax = v[:, -1]
    else:
        ax = V(D[2, 1] - D[1, 2], D[0, 2] - D[2, 0], D[1, 0] - D[0, 1])
    return A @ rot(ax, a * t)


def hand_frame(fingers, palm):
    y = unit(np.asarray(fingers, float))
    z = -np.asarray(palm, float)
    z = z - y * (z @ y)
    if np.linalg.norm(z) < 1e-6:
        z = np.cross(y, V(1, .1, 0))
    z = unit(z)
    return np.column_stack([np.cross(y, z), y, z])


def limb_frame(d, pole):
    y = unit(d)
    z = pole - y * (pole @ y)
    if np.linalg.norm(z) < 1e-6:
        z = np.cross(y, V(.3, .2, 1))
    z = unit(z)
    return np.column_stack([np.cross(y, z), y, z])


def two_bone(root, target, a, b, pole):
    """Bend a two-part limb so its end meets the target. Returns middle joint, end, and the miss."""
    d = target - root
    L = np.linalg.norm(d)
    u = unit(d)
    reach = min(max(L, abs(a - b) + 1e-3), (a + b) * .9985)
    end = root + u * reach
    p = pole - u * (pole @ u)
    p = unit(p) if np.linalg.norm(p) > 1e-6 else unit(np.cross(u, V(.3, .2, 1)))
    x = (a * a - b * b + reach * reach) / (2 * reach)
    h = math.sqrt(max(0, a * a - x * x))
    return root + u * x + p * h, end, max(0., L - reach)


def dims(spec=None):
    """Body measurements in metres from a few simple numbers."""
    s = spec or {}
    k = s.get('height', 1.75) / 1.75
    leg, arm = s.get('legs', 1.0), s.get('arms', 1.0)
    w = s.get('shoulders', 1.0)
    d = dict(k=k, thigh=.385 * k * leg, shin=.375 * k * leg, ankle=.075 * k, hipw=.082 * k,
             spine0=.055 * k, spine1=.19 * k, spine2=.23 * k, neck=.065 * k, sw=.158 * k * w,
             sh=.175 * k, ua=.272 * k * arm, fa=.25 * k * arm, hand=.098 * k,
             head=.2 * s.get('head', 1.0) * (k ** .45), foot=.15 * k, limb=.036 * k * s.get('build', 1.0),
             build=s.get('build', 1.0))
    d['hip'] = d['ankle'] + (d['thigh'] + d['shin']) * .985
    d['headup'] = d['head'] * .86                # neck joint to the middle of the head
    d['eye'] = V(d['head'] * .36, d['head'] * .10, d['head'] * .77)
    d['mouth'] = V(0, -d['head'] * .42, d['head'] * .93)
    d['height'] = d['hip'] + d['spine0'] + d['spine1'] + d['spine2'] + d['neck'] + d['headup'] + d['head']
    return d


def bone_list():
    out = [('pelvis', None), ('spine', 'pelvis'), ('chest', 'spine'), ('neck', 'chest'), ('head', 'neck')]
    for s in SIDES:
        out += [(f'upperarm.{s}', 'chest'), (f'forearm.{s}', f'upperarm.{s}'), (f'hand.{s}', f'forearm.{s}'),
                (f'thumb1.{s}', f'hand.{s}'), (f'thumb2.{s}', f'thumb1.{s}')]
        for f in range(4):
            out += [(f'f{f}a.{s}', f'hand.{s}'), (f'f{f}b.{s}', f'f{f}a.{s}')]
        out += [(f'thigh.{s}', 'pelvis'), (f'shin.{s}', f'thigh.{s}'), (f'foot.{s}', f'shin.{s}'),
                (f'eye.{s}', 'head'), (f'lidup.{s}', 'head'), (f'lidlo.{s}', 'head')]
    return out


BONES = bone_list()


class Pose:
    """Everything needed to place a character in one frame."""
    __slots__ = ('pelvis', 'yaw', 'hips', 'chest', 'head', 'headR', 'shrug', 'wrist', 'handR', 'curl', 'thumb', 'elbow',
                 'ankle', 'footR', 'knee', 'gaze', 'lid', 'lidlo', 'face')

    def __init__(self):
        self.pelvis, self.yaw = V(0, 0, 0), 0.
        self.hips = [0., 0., 0.]                 # pitch, yaw, roll
        self.chest, self.head = [0., 0., 0.], [0., 0., 0.]
        self.headR = None
        self.shrug = {'L': 0., 'R': 0.}
        self.wrist, self.handR = {}, {}
        self.curl = {'L': [.3] * 4, 'R': [.3] * 4}
        self.thumb = {'L': .2, 'R': .2}
        self.elbow, self.knee = {}, {}
        self.ankle, self.footR = {}, {}
        self.gaze = (0., 0.)                     # left, up in radians
        self.lid, self.lidlo = 1.0, 0.0          # 1 open, 0 closed; lower-lid squint
        self.face = {}


def trunk(p, d):
    """Frames and joints of pelvis, spine, chest, neck and head."""
    B = body(p.yaw)
    Rp = B @ local(*p.hips)
    c = p.chest
    Rs = Rp @ local(c[0] * .45, c[1] * .45, c[2] * .45)
    Rc = Rp @ local(*c)
    Rh = p.headR if p.headR is not None else Rc @ local(*p.head)
    Rn = slerp(Rc, Rh, .5)
    J = {'pelvis': p.pelvis.copy()}
    J['spine'] = J['pelvis'] + Rp @ V(0, d['spine0'], 0)
    J['chest'] = J['spine'] + Rs @ V(0, d['spine1'], 0)
    J['neck'] = J['chest'] + Rc @ V(0, d['spine2'], 0)
    J['head'] = J['neck'] + Rn @ V(0, d['neck'], 0)
    R = {'pelvis': Rp, 'spine': Rs, 'chest': Rc, 'neck': Rn, 'head': Rh}
    for s in SIDES:
        J['sh.' + s] = J['chest'] + Rc @ V(SIGN[s] * d['sw'], d['sh'] + p.shrug[s], 0)
        J['hip.' + s] = J['pelvis'] + Rp @ V(SIGN[s] * d['hipw'], 0, 0)
    J['skull'] = J['head'] + Rh @ V(0, d['headup'], 0)
    return R, J


def finger_frames(H, wrist, curl, thumb, side, d):
    """Positions and frames of every finger joint for a hand frame."""
    k, s = d['k'], SIGN[side]
    R, J = {}, {}
    knuckle = d['hand'] * .82
    for f in range(4):
        base = wrist + H @ V(s * FINGER_X[f] * k, knuckle - abs(f - 1.2) * .004 * k, 0)
        a = curl[f]
        Ra = H @ rot((1, 0, 0), -a)
        L1 = (.040 if f in (1, 2) else .035) * k
        J[f'f{f}a'], R[f'f{f}a'] = base, Ra
        J[f'f{f}b'], R[f'f{f}b'] = base + Ra @ V(0, L1, 0), H @ rot((1, 0, 0), -min(3.0, a * 2.05))
        J[f'f{f}t'] = J[f'f{f}b'] + R[f'f{f}b'] @ V(0, .034 * k, 0)
    tdir = unit(V(s * .85 * (1 - thumb * .75), .62, -.25 - thumb * 1.0))
    t2 = unit(V(s * .45 * (1 - thumb * 1.7), .85, -.25 - thumb * .85))
    J['thumb1'] = wrist + H @ V(s * .026 * k, .026 * k, -.006 * k)
    R['thumb1'] = limb_frame(H @ tdir, H @ V(0, 0, 1))
    J['thumb2'] = J['thumb1'] + H @ tdir * .044 * k
    R['thumb2'] = limb_frame(H @ t2, H @ V(0, 0, 1))
    J['thumbt'] = J['thumb2'] + H @ t2 * .034 * k
    return R, J


def solve(p, d):
    """Pose to world frames. Returns rotations, joint positions and how far each limb missed."""
    R, J = trunk(p, d)
    miss = {}
    Rc, Rp = R['chest'], R['pelvis']
    for s in SIDES:
        g = SIGN[s]
        pole = p.elbow.get(s)
        pole = Rc @ V(g * .55, -.45, -.75) if pole is None else pole
        el, wr, m = two_bone(J['sh.' + s], p.wrist[s], d['ua'], d['fa'], pole)
        miss['hand.' + s] = m
        J['el.' + s], J['wr.' + s] = el, wr
        R['upperarm.' + s] = limb_frame(el - J['sh.' + s], el - (J['sh.' + s] + wr) / 2 + pole * 1e-3)
        R['forearm.' + s] = limb_frame(wr - el, el - (J['sh.' + s] + wr) / 2 + pole * 1e-3)
        H = p.handR[s]
        R['hand.' + s] = H
        fr, fj = finger_frames(H, wr, p.curl[s], p.thumb[s], s, d)
        R.update({f'{k}.{s}': v for k, v in fr.items()})
        J.update({f'{k}.{s}': v for k, v in fj.items()})
        kp = p.knee.get(s)
        kp = Rp @ V(g * .12, 0, 1) if kp is None else kp
        kn, an, m = two_bone(J['hip.' + s], p.ankle[s], d['thigh'], d['shin'], kp)
        miss['foot.' + s] = m
        J['kn.' + s], J['an.' + s] = kn, an
        mid = kn - (J['hip.' + s] + an) / 2
        R['thigh.' + s] = limb_frame(kn - J['hip.' + s], mid + kp * 1e-3)
        R['shin.' + s] = limb_frame(an - kn, mid + kp * 1e-3)
        F = p.footR[s]                           # left, up, front -> bone points to the toes
        R['foot.' + s] = np.column_stack([-F[:, 0], F[:, 2], F[:, 1]])
        J['ball.' + s] = an + F @ V(0, -d['ankle'], d['foot'] * .72)
        J['heel.' + s] = an + F @ V(0, -d['ankle'], -d['foot'] * .3)
        eye = J['skull'] + R['head'] @ (d['eye'] * V(g, 1, 1))
        J['eye.' + s] = eye
        R['eye.' + s] = R['head'] @ rot((0, 1, 0), p.gaze[0]) @ rot((1, 0, 0), -p.gaze[1])
        R['lidup.' + s] = R['head'] @ rot((1, 0, 0), 1.25 * (1 - p.lid) - .18 * max(0, p.lid - 1) * 4)
        R['lidlo.' + s] = R['head'] @ rot((1, 0, 0), -.62 * p.lidlo)
    return R, J, miss


HEADS = {'upperarm': 'sh', 'forearm': 'el', 'hand': 'wr', 'thigh': 'hip', 'shin': 'kn', 'foot': 'an', 'lidup': 'eye', 'lidlo': 'eye'}


def bone_matrices(R, J):
    """4x4 world matrix of every bone, in BONES order."""
    out = np.zeros((len(BONES), 4, 4))
    for i, (b, _) in enumerate(BONES):
        n, _, s = b.partition('.')
        out[i, :3, :3] = R[b]
        out[i, :3, 3] = J[(HEADS.get(n, n) + '.' + s) if s else n]
        out[i, 3, 3] = 1
    return out


def rest_pose(d):
    """Arms out, palms down: the shape every mesh is modelled in."""
    p = Pose()
    p.pelvis = V(0, 0, d['hip'])
    R, J = trunk(p, d)
    for s in SIDES:
        g = SIGN[s]
        p.wrist[s] = J['sh.' + s] + V(g * (d['ua'] + d['fa']) * .998, 0, 0)
        p.handR[s] = hand_frame((g, 0, 0), (0, 0, -1))
        p.elbow[s] = V(0, 1, 0)
        p.curl[s], p.thumb[s] = [0.] * 4, 0.
        p.ankle[s] = J['hip.' + s] - V(0, 0, (d['thigh'] + d['shin']) * .998)
        p.footR[s] = body(0)
        p.knee[s] = V(0, -1, 0)
    return p


def palm_point(H, wrist, d, depth=0.):
    """Middle of the palm, pushed out from the skin by depth."""
    return wrist + H @ V(0, d['hand'] * .72, -(.016 * d['k'] + depth))


def wrist_for(H, centre, d, depth=0.):
    return centre - H @ V(0, d['hand'] * .72, -(.016 * d['k'] + depth))


def grip_curl(radius, d):
    """Close each finger until its tip meets a cylinder of this radius lying across the palm."""
    H, w = np.eye(3), V(0, 0, 0)
    c = palm_point(H, w, d, radius)
    best = []
    for f in range(4):
        lo = None
        for a in np.linspace(.05, 1.5, 59):
            _, J = finger_frames(H, w, [a] * 4, .5, 'L', d)
            gap = min(math.hypot(*(J[f'f{f}{j}'] - c)[1:]) for j in ('t', 'b')) - radius - .010 * d['k']
            if lo is None or abs(gap) < lo[0] - 1e-5:
                lo = (abs(gap), a)
            if gap < 0:
                break
        best.append(float(lo[1]))
    return best
