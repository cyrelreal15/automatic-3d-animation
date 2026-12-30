"""The production file (project.json): checking it, timing it and acting it out shot by shot."""
import hashlib
import json
import math
import re
from pathlib import Path
import numpy as np
from . import acting, camera, perform, props as PR, worlds
from .skeleton import V, dims, yaw_to

FORMATS = {'16:9': (1920, 1080), '9:16': (1080, 1920), '1:1': (1080, 1080)}
ID = re.compile(r'^[a-z][a-z0-9_]{0,31}$')
HAIR = ('none', 'short', 'spiky', 'side', 'long', 'bob', 'ponytail', 'bun', 'curly', 'afro', 'mohawk')
HATS = ('cap', 'beanie', 'hardhat', 'fedora', 'police', 'chef', 'crown', 'party')
FACE = ('glasses', 'sunglasses', 'beard', 'moustache', 'headphones', 'eyepatch')
TOPS = ('none', 'tshirt', 'tank', 'shirt', 'hoodie', 'jacket', 'suit', 'uniform', 'coat', 'dress')
BOTTOMS = ('none', 'pants', 'shorts', 'skirt')
SHOES = ('none', 'sneakers', 'boots', 'dress')
CLOTHS = ('cotton', 'denim', 'leather', 'silk', 'wool')
PATTERNS = ('plain', 'stripes', 'checks', 'dots')
FEEL_WORDS = 2.55                                                          # words a second for a relaxed English speaker


class ProjectError(ValueError):
    def __init__(self, problems):
        self.problems = problems
        super().__init__('\n'.join(problems))


def load(path):
    p = Path(path)
    p = p / 'project.json' if p.is_dir() else p
    d = json.loads(p.read_text(encoding='utf-8'))
    d['_dir'] = str(p.parent.resolve())
    return d


def fingerprint(spec):
    """Identity of a character's looks. It must not change inside a film."""
    looks = {k: v for k, v in spec.items() if k not in ('voice', 'name', 'about')}
    return hashlib.sha256(json.dumps(looks, sort_keys=True).encode()).hexdigest()[:12]


def _pick(out, where, val, ok, what):
    if val is not None and val not in ok:
        out.append(f'{where}: unknown {what} "{val}". Use one of: {", ".join(ok)}')


def validate(d):
    """Every mistake at once, in plain words."""
    e = []
    for k in ('title', 'characters', 'scenes'):
        if not d.get(k):
            e.append(f'project: "{k}" is missing')
    if e:
        raise ProjectError(e)
    _pick(e, 'project', d.get('format', '16:9'), FORMATS, 'format')
    if d.get('fps', 24) not in (12, 15, 24, 25, 30, 50, 60):
        e.append('project: fps must be 12, 15, 24, 25, 30, 50 or 60')
    col = re.compile(r'^#[0-9a-fA-F]{6}$')
    for c, s in d['characters'].items():
        w = f'character {c}'
        if not ID.match(c) or c == 'narrator':
            e.append(f'{w}: names use small letters, digits and _, and "narrator" is reserved')
        for k, ok in (('hair', HAIR), ('hat', HATS), ('top', TOPS), ('bottom', BOTTOMS), ('shoes', SHOES)):
            v = s.get(k)
            _pick(e, w, v.get('style') if isinstance(v, dict) else v, ok, k)
            if isinstance(v, dict):
                _pick(e, w, v.get('cloth'), CLOTHS, 'cloth')
                _pick(e, w, v.get('pattern'), PATTERNS, 'pattern')
                for q in ('color', 'color2'):
                    if q in v and not col.match(str(v[q])):
                        e.append(f'{w}: {k} {q} must look like #a1b2c3')
        if 'skin' in s and not col.match(str(s['skin'])):
            e.append(f'{w}: skin must look like #a1b2c3')
        for x in s.get('face', []):
            _pick(e, w, x, FACE, 'face item')
        b = s.get('body', {})
        if not .8 <= b.get('height', 1.75) <= 2.4:
            e.append(f'{w}: height must be 0.8 to 2.4 metres')
    ids = set()
    for sc in d['scenes']:
        sid = sc.get('id', '?')
        if not ID.match(sid) or sid in ids:
            e.append(f'scene "{sid}": needs its own id in small letters')
        ids.add(sid)
        try:
            w = worlds.make(sc.get('place', '?'), sc.get('time', 'day'), sc.get('weather', 'clear'), sc.get('seed', 1))
        except ValueError as x:
            e.append(f'scene {sid}: {x}')
            continue
        for c, s in sc.get('cast', {}).items():
            if c not in d['characters']:
                e.append(f'scene {sid}: "{c}" is in the cast but has no character entry')
            if isinstance(s.get('at'), str) and s['at'] not in w.anchors:
                e.append(f'scene {sid}: {c} starts at "{s["at"]}", which is not here. Places: {", ".join(w.anchors)}')
            if s.get('emotion'):
                try:
                    acting.name(s['emotion'])
                except ValueError as x:
                    e.append(f'scene {sid}: {x}')
        for p, s in sc.get('props', {}).items():
            _pick(e, f'scene {sid} prop {p}', s.get('kind', p), PR.P, 'prop')
            if 'on' in s and s['on'] not in w.anchors:
                e.append(f'scene {sid}: prop {p} is on "{s["on"]}", which is not here')
        if not sc.get('shots'):
            e.append(f'scene {sid}: has no shots')
        seen = set()
        for i, sh in enumerate(sc.get('shots', [])):
            q = sh.setdefault('id', f'{sid}_{i + 1:02d}')
            if q in seen or not ID.match(q):
                e.append(f'scene {sid}: shot id "{q}" is repeated or not valid')
            seen.add(q)
            for l in sh.get('lines', []):
                if l.get('who') != 'narrator' and l.get('who') not in sc.get('cast', {}):
                    e.append(f'shot {q}: "{l.get("who")}" speaks but is not in the cast of scene {sid}')
                if not str(l.get('text', '')).strip():
                    e.append(f'shot {q}: a line has no text')
                try:
                    acting.name(l.get('emotion'))
                except ValueError as x:
                    e.append(f'shot {q}: {x}')
            for a in sh.get('do', []):
                if a.get('who') not in sc.get('cast', {}):
                    e.append(f'shot {q}: "{a.get("who")}" acts but is not in the cast of scene {sid}')
                _pick(e, f'shot {q}', a.get('a'), perform.Actor.ACTIONS, 'action')
    if e:
        raise ProjectError(e)
    return d


# ------------------------------------------------------------------ lines, clips and mouth shapes
def estimate(text, emotion='neutral', speed=1.):
    """Seconds a line takes to say when there is no recording yet."""
    w = len(re.findall(r"[\w']+", text))
    pause = .22 * len(re.findall(r'[,;:\u2014-] ', text)) + .42 * len(re.findall(r'[.!?\u2026]+ ', text))
    return max(.6, (w / FEEL_WORDS + pause) / speed / acting.EMOTIONS[acting.name(emotion)]['rate'])


LETTERS = [('th', 'H'), ('sh', 'B'), ('ch', 'B'), ('oo', 'F'), ('ou', 'E'), ('ow', 'E'), ('ee', 'C'), ('ea', 'C'), ('ai', 'C'), ('qu', 'F'), ('ph', 'G'), ('wh', 'F'),
           ('a', 'D'), ('e', 'C'), ('i', 'C'), ('o', 'E'), ('u', 'F'), ('y', 'C'), ('b', 'A'), ('m', 'A'), ('p', 'A'), ('f', 'G'), ('v', 'G'), ('l', 'H'), ('w', 'F'),
           ('r', 'E'), ('h', 'C')]


def guess_mouth(text, dur):
    """Rough lip shapes from spelling, used only until a real clip has been analysed."""
    seq, t = [], text.lower()
    i = 0
    while i < len(t):
        for k, v in LETTERS:
            if t.startswith(k, i):
                seq.append((v, 1.45 if v in 'CDEF' else .7))
                i += len(k)
                break
        else:
            if t[i] in ' \n':
                seq.append(('B', .35))
            elif t[i] in '.,!?;:\u2026':
                seq.append(('X', 2.6))
            elif t[i].isalpha():
                seq.append(('B', .7))
            i += 1
    tot = sum(x[1] for x in seq) or 1
    out, c = [], 0.
    for v, w in seq:
        if not out or out[-1][1] != v:
            out.append((round(c, 3), v))
        c += w / tot * dur
    return out


def clip(d, lid):
    """Measured clip data written by the voice step, if it belongs to the present wording."""
    p = Path(d.get('_dir', '.')) / 'voices' / f'{lid}.json'
    if p.exists() and (p.parent / f'{lid}.wav').exists():
        return json.loads(p.read_text())
    return None


def text_key(text):
    return hashlib.sha256(re.sub(r'\s+', ' ', text.strip()).encode()).hexdigest()[:12]


def lines_of(d):
    """Every spoken line with its id, speaker, voice and feeling."""
    for sc in d['scenes']:
        for i, sh in enumerate(sc['shots']):
            sh.setdefault('id', f'{sc["id"]}_{i + 1:02d}')
            for j, l in enumerate(sh.get('lines', [])):
                emo, amt = (l['emotion'], l.get('amount', .85)) if l.get('emotion') else acting.read_line(l['text'])
                l['emotion'], l['amount'] = acting.name(emo), amt
                yield dict(id=f'{sh["id"]}_{j + 1}', shot=sh['id'], scene=sc['id'], who=l['who'], text=l['text'], emotion=l['emotion'], amount=l['amount'], line=l)


# ------------------------------------------------------------------ acting it out
def opening(sc, d, world):
    """Where everybody and everything is when a scene starts."""
    st = dict(actors={}, props={}, doors={k: math.radians(v) for k, v in sc.get('doors', {}).items()})
    cast = sc.get('cast', {})
    n = len(cast)
    for i, (c, s) in enumerate(cast.items()):
        at, pose = s.get('at'), s.get('pose')
        h = 0.
        if isinstance(at, str):
            an = world.anchors[at]
            if 'seat' in an and pose in (None, 'sit'):
                pos, yaw, pose, h = an['pos'], an['yaw'], 'sit', an['seat']
            elif 'bed' in an and pose in (None, 'lie'):
                pos, yaw, pose, h = an['pos'], an['yaw'], 'lie', an['bed']
            else:
                pos, yaw = an.get('stand', an['pos']), an['yaw']
        else:
            pos, yaw = at or [(i - (n - 1) / 2) * 1.15, -.6], 0.
        st['actors'][c] = dict(pos=V(*pos[:2]), yaw=yaw, pose=pose or 'stand', h=h, emotion=s.get('emotion'), amount=s.get('amount', .8), held={})
    for c, s in cast.items():
        a = st['actors'][c]
        if 'yaw' in s:
            a['yaw'] = math.radians(s['yaw'])
        elif s.get('face') in st['actors']:
            a['yaw'] = yaw_to(a['pos'], st['actors'][s['face']]['pos'])
        elif a['pose'] == 'stand' and n == 2 and not isinstance(s.get('at'), str):
            o = next(v for k, v in st['actors'].items() if k != c)
            a['yaw'] = yaw_to(a['pos'], o['pos'])
    kinds, taken = {}, []
    for p, s in sc.get('props', {}).items():
        kind = kinds[p] = s.get('kind', p)
        if s.get('held_by'):
            c = s['held_by']
            if c not in st['actors']:
                raise ProjectError([f'scene {sc["id"]}: prop {p} is held by "{c}", who is not in the scene'])
            st['actors'][c]['held'][s.get('hand', 'B' if PR.P[kind]['grip'] == 'two' else 'R')] = p
            st['props'][p] = perform.mat4(np.eye(3), V(*st['actors'][c]['pos'], 1.))
            continue
        pos = world.spot(s['on'], taken) if 'on' in s else V(*(list(s.get('at', [0, 0])) + [0, 0])[:3])
        if 'on' in s and 'at' in s:
            pos = V(s['at'][0], s['at'][1], pos[2])
        taken.append(pos)
        # long things lie so that the person who will take them can do it naturally
        user = next((a['who'] for sh in sc['shots'] for a in sh.get('do', []) if a.get('prop') == p), None)
        yaw = math.radians(s['yaw']) if 'yaw' in s else (yaw_to(st['actors'][user]['pos'], pos) + math.pi if user else 0.)
        st['props'][p] = perform.rest_matrix(kind, pos, yaw)
    return st, kinds


def axis_for(st, world):
    """The side of the action the camera keeps to: towards the open front of the set."""
    P = [a['pos'] for a in st['actors'].values()]
    if len(P) < 2:
        return V(0, -1, 0)
    v = np.append(P[1] - P[0], 0)
    n = np.cross(v, V(0, 0, 1))
    n = n / (np.linalg.norm(n) or 1)
    if abs(n[1]) < .25:                                                      # actors stand in depth: use the roomier side
        n = V(np.sign(-np.mean([p[0] for p in P]) or 1), 0, 0) * .8 + V(0, -.6, 0)
    return n if n[1] < 0 else -n


def compile_scene(d, sc, only=None):
    """Act out a scene. Positions, held things and open doors carry from shot to shot."""
    world = worlds.make(sc['place'], sc.get('time', 'day'), sc.get('weather', 'clear'), sc.get('seed', 1))
    st, kinds = opening(sc, d, world)
    fps, asp = d.get('fps', 24), (lambda f: f[0] / f[1])(FORMATS[d.get('format', '16:9')])
    ax = axis_for(st, world)
    out, last = [], None
    ids = {l['id']: l for l in lines_of(d)}                                 # also fills in feelings
    for i, sh in enumerate(sc['shots']):
        stage = perform.Stage(world, d['characters'], st, kinds, d.get('seed', 1))
        t, lines = sh.get('lead', .35), []
        for j, l in enumerate(sh.get('lines', [])):
            lid = f'{sh["id"]}_{j + 1}'
            c = clip(d, lid)
            real = bool(c and c['text'] == text_key(l['text']))
            voice = d['characters'].get(l['who'], d.get('narrator', {})).get('voice', {}) or {}
            dur = c['dur'] if real else estimate(l['text'], l['emotion'], voice.get('speed', 1.))
            t = l['at'] if 'at' in l else t + l.get('pause', .0)
            cues = [tuple(x) for x in c['cues']] if real and c.get('cues') else guess_mouth(l['text'], dur)
            lines.append(dict(id=lid, who=l['who'], text=l['text'], emotion=l['emotion'], t0=t, t1=t + dur, real=real, synced=bool(real and c.get('cues')), cues=cues))
            t += dur + .28
        for l in lines:
            a = stage.actors.get(l['who'])
            if a:
                a.lines.append((l['t0'], l['t1']))
                a.visemes.append(([(l['t0'] + x, v) for x, v in l['cues']], l['t1']))
        try:
            for c, f in (sh.get('feel') or {}).items():
                stage.actors[c].feel_at(0., *(f if isinstance(f, list) else [f]))
            for a in sh.get('do', []):
                q = stage.actors[a['who']]
                a = dict(a)
                if 'after' in a:
                    q.t = max(q.t, stage.actors[a['after']].t)
                if 'line' in a:
                    a['at'] = lines[a['line'] - 1]['t0'] + a.get('offset', 0.)
                q.direct(a)
            for l, src in zip(lines, sh.get('lines', [])):
                a = stage.actors.get(l['who'])
                if a:
                    a.feel_at(max(0, l['t0'] - .25), l['emotion'], src.get('amount', .85))
                    if src.get('to'):
                        a.look(max(0, l['t0'] - .3), src['to'])
                    if src.get('gestures', True):
                        for g in acting.gestures(l['emotion'], l['text'], l['t0'], l['t1'] - l['t0'], stage.seed):
                            a.gesture(g)
        except perform.DirectionError as x:
            raise ProjectError([f'shot {sh["id"]}: {x}']) from None
        except KeyError as x:
            raise ProjectError([f'shot {sh["id"]}: {x} is not in this scene']) from None
        end = max([sh.get('dur', 0), 1.2, *(l['t1'] + sh.get('tail', .45) for l in lines), *(a.t + .15 for a in stage.actors.values() if a.segs or a.layers)])
        if only is None or sh['id'] in only:
            perf = stage.run(end, fps)
        else:
            perf = None
            stage.run(end, 4)
        cam = camera.choose(sh, i, last, len(stage.actors))
        last = cam
        rec = dict(id=sh['id'], scene=sc['id'], dur=end, perf=perf, lines=lines, sfx=(perf['sfx'] if perf else []) + [(x.get('at', 0), x['sound'], x.get('vol', .7)) for x in sh.get('sfx', [])],
                   world=world, kinds=kinds, cast=list(stage.actors), camera=None, choice=cam, mood=sc.get('mood', 'neutral'))
        if perf:
            rec['camera'] = camera.plan(cam, perf, world, ax, asp)
            rec['notes'] = camera.check(rec['camera'], perf)
            if rec['notes'] and 'angle' not in cam:                          # try simpler framing before giving up
                for fix in (dict(move='track'), dict(scale=1.35), dict(scale=1.35, move='track'), dict(scale=1.8, move='static'), dict(size='WS', move='track')):
                    alt = camera.plan({**cam, **fix}, perf, world, ax, asp)
                    left = camera.check(alt, perf)
                    if len(left) < len(rec['notes']):
                        rec['camera'], rec['fixed'] = alt, {'was': rec['notes'], 'change': fix}
                        rec['notes'] = left
                    if not left:
                        break
        st = stage.final_state()
        out.append(rec)
    return out


def compile_all(d, only=None):
    validate(d)
    out, t = [], 0.
    for sc in d['scenes']:
        for r in compile_scene(d, sc, only):
            r['start'] = t
            n = round(r['dur'] * d.get('fps', 24))
            t += (r['perf']['n'] if r['perf'] else n) / d.get('fps', 24)
            out.append(r)
    return out


def body_of(d, c):
    return dims(d['characters'][c].get('body'))
