"""The acting director: what each feeling does to the face, eyes, posture, breath and hands."""
import math
import random
import re

# face: weights of the face shapes. chest/head: forward lean in radians. lid: 1 is a normal open eye.
# hands: resting arm attitude. energy: how big and how often the hands talk.
_E = dict(face={}, chest=0., head=0., roll=0., shrug=0., lid=1., squint=0., breath=.25, depth=1., blink=3.6,
          energy=.5, hands='hang', shake=0., gaze='meet', drop=0., curl=.35, rate=1.)


def _e(**k):
    return {**_E, **k}


EMOTIONS = {
    'neutral': _e(face={'smile': .08}),
    'happy': _e(face={'smile': .85, 'brow_up': .3, 'cheek': .7}, chest=-.05, head=-.05, squint=.35, energy=.75, breath=.3),
    'sad': _e(face={'frown': .75, 'brow_sad': .95}, chest=.17, head=.28, shrug=-.008, lid=.68, breath=.18, depth=1.6,
              blink=2.6, energy=.18, gaze='down', drop=.012, rate=.88),
    'angry': _e(face={'frown': .45, 'brow_angry': 1., 'snarl': .5}, chest=.1, head=.08, shrug=.014, lid=.82, squint=.45,
                breath=.5, depth=1.7, blink=5.5, energy=1., curl=1.25, rate=1.08),
    'fear': _e(face={'frown': .35, 'brow_sad': .8, 'brow_up': .65, 'stretch': .5}, chest=-.09, head=.05, shrug=.032,
               lid=1.22, breath=.75, depth=.9, blink=1.8, energy=.4, hands='guard', shake=.6, gaze='dart', curl=.8, rate=1.1),
    'shock': _e(face={'brow_up': 1., 'jaw': .75}, chest=-.16, head=-.1, shrug=.026, lid=1.3, breath=.12, depth=.3, blink=9,
                energy=.25, hands='guard', curl=.15),
    'surprise': _e(face={'brow_up': .9, 'jaw': .4, 'smile': .2}, chest=-.09, head=-.08, shrug=.012, lid=1.22, blink=5, energy=.6),
    'confused': _e(face={'brow_up': .15, 'brow_skew': 1., 'frown': .25}, chest=.03, head=.03, roll=.2, lid=.92, squint=.25,
                   energy=.5, gaze='drift'),
    'excited': _e(face={'smile': 1., 'brow_up': .75, 'cheek': .8, 'jaw': .2}, chest=-.07, head=-.07, shrug=.012, lid=1.12,
                  breath=.55, energy=1.1, blink=2.6, curl=.2, rate=1.12),
    'nervous': _e(face={'brow_sad': .55, 'stretch': .45, 'smile': .15}, chest=.05, head=.08, shrug=.02, lid=1.03, breath=.55,
                  blink=1.4, energy=.35, hands='fidget', shake=.25, gaze='dart', rate=1.06),
    'disappointed': _e(face={'frown': .6, 'brow_sad': .5}, chest=.12, head=.2, roll=.06, shrug=-.006, lid=.74, depth=1.5,
                       energy=.25, gaze='down', drop=.008, rate=.92),
    'curious': _e(face={'brow_up': .55, 'brow_skew': .35, 'smile': .2}, chest=.13, head=-.05, roll=.13, lid=1.1, energy=.45),
    'suspense': _e(face={'brow_angry': .3, 'stretch': .15}, chest=.07, head=.05, shrug=.01, lid=.95, squint=.25, breath=.16,
                   depth=.6, blink=6, energy=.2, gaze='drift', curl=.6, rate=.94),
    'confident': _e(face={'smile': .45, 'brow_skew': .25}, chest=-.09, head=-.05, shrug=-.004, squint=.2, energy=.7,
                    hands='hips', blink=4.5),
    'love': _e(face={'smile': .65, 'brow_sad': .35, 'cheek': .6}, chest=.05, head=.05, roll=.15, lid=.85, squint=.3, breath=.2,
               depth=1.3, energy=.35, rate=.92),
}
ALIAS = {'happiness': 'happy', 'joy': 'happy', 'sadness': 'sad', 'anger': 'angry', 'scared': 'fear', 'afraid': 'fear',
         'shocked': 'shock', 'surprised': 'surprise', 'confusion': 'confused', 'excitement': 'excited', 'nervousness': 'nervous',
         'worried': 'nervous', 'disappointment': 'disappointed', 'curiosity': 'curious', 'tense': 'suspense',
         'confidence': 'confident', 'affection': 'love', 'calm': 'neutral', 'proud': 'confident'}
NUMERIC = [k for k, v in _E.items() if isinstance(v, float)] + ['blink']


def name(e):
    e = (e or 'neutral').lower()
    e = ALIAS.get(e, e)
    if e not in EMOTIONS:
        raise ValueError(f'unknown emotion "{e}". Use one of: {", ".join(EMOTIONS)}')
    return e


def feel(e, amount=1.0):
    """One emotion at a strength from 0 to 1.3."""
    a, n = EMOTIONS[name(e)], EMOTIONS['neutral']
    k = min(1.3, max(0, amount))
    out = {q: n[q] + (a[q] - n[q]) * k for q in NUMERIC}
    out['face'] = {q: n['face'].get(q, 0) * (1 - min(1, k)) + v * k for q, v in {**{x: 0 for x in n['face']}, **a['face']}.items()}
    out['hands'], out['gaze'] = (a['hands'], a['gaze']) if k > .45 else ('hang', 'meet')
    return out


def blend(a, b, t):
    out = {q: a[q] + (b[q] - a[q]) * t for q in NUMERIC}
    out['face'] = {q: a['face'].get(q, 0) * (1 - t) + b['face'].get(q, 0) * t for q in {*a['face'], *b['face']}}
    s = b if t > .5 else a
    out['hands'], out['gaze'] = s['hands'], s['gaze']
    return out


# ------------------------------------------------------------ reading a line of dialogue
WORDS = {
    'sad': "sorry miss missed gone died alone cry crying tears goodbye lost never again empty lonely",
    'angry': "hate liar lied stupid enough stop how dare fault betrayed shut furious get out",
    'fear': "help run scared afraid hide behind please don't monster dark following",
    'shock': "what no impossible can't dead god",
    'surprise': "wow oh really wait whoa",
    'confused': "why how what's strange weird understand sense huh confused",
    'excited': "yes amazing awesome finally won win incredible let's best",
    'nervous': "um uh maybe i mean guess hope worried nervous",
    'disappointed': "thought expected promised again hoped supposed",
    'curious': "wonder look see find open inside secret maybe what's",
    'confident': "trust easy know ready got this course obviously watch",
    'love': "love you're beautiful always together heart dear proud thank",
    'happy': "happy glad great good fun laugh smile thanks nice",
    'suspense': "listen quiet slowly door someone something heard footsteps",
}
WORDS = {k: set(v.split()) - {'you', 'the', 'i', 'get', 'got', 'this', 'mean', 'no', 'look', 'see', 'know'} for k, v in WORDS.items()}


def read_line(text):
    """First guess at the feeling in a line. The writer's own choice always wins over this."""
    w = re.findall(r"[a-z']+", text.lower())
    score = {k: sum(x in v for x in w) for k, v in WORDS.items()}
    if text.count('!'):
        for k in ('excited', 'angry', 'shock', 'fear', 'surprise'):
            score[k] += .5 * bool(score[k])
    if '?' in text:
        score['curious'] += .6
        score['confused'] += .4 * bool(score['confused'])
    if '...' in text or '\u2026' in text:
        for k in ('sad', 'nervous', 'suspense'):
            score[k] += .5
    best = max(score, key=score.get)
    if score[best] < .6:
        return 'neutral', .6
    return best, min(1.0, .6 + .12 * score[best] + .1 * text.count('!'))


GESTURE = {'neutral': ['open', 'beat'], 'happy': ['open', 'both', 'chest'], 'sad': ['chest', 'low'], 'angry': ['stab', 'fist', 'both'],
           'fear': ['stop', 'chest'], 'shock': ['mouth'], 'surprise': ['both', 'open'], 'confused': ['shrug', 'think'],
           'excited': ['up', 'both', 'open'], 'nervous': ['neck', 'low'], 'disappointed': ['low', 'open'], 'curious': ['think', 'open'],
           'suspense': ['stop', 'low'], 'confident': ['open', 'self', 'beat'], 'love': ['chest', 'open']}


def gestures(emotion, text, start, dur, seed):
    """Pick hand gestures and when they land. Big words get a beat, pauses stay still."""
    r = random.Random(f'{seed}|{text}|{emotion}')
    e = EMOTIONS[name(emotion)]
    if dur < .7 or e['energy'] < .1:
        return []
    out, t, last = [], start + r.uniform(.05, .25), None
    low = text.lower()
    pool = GESTURE[name(emotion)]
    if re.search(r'\b(i|me|my|mine)\b', low[:18]):
        pool = ['self', *pool]
    if re.search(r'\b(you|your)\b', low[:18]) and name(emotion) in ('angry', 'confident', 'neutral'):
        pool = ['give', *pool]
    gap = 2.3 - 1.1 * min(1, e['energy'])
    while t < start + dur - .45:
        g = r.choice([x for x in pool if x != last] or pool)
        ln = min(r.uniform(.9, 1.5), start + dur + .25 - t)
        out.append(dict(kind=g, t0=t, t1=t + ln, side=r.choice('RRL'), size=.75 + .35 * min(1, e['energy'])))
        last = g
        t += ln + r.uniform(.25, gap)
    return out


def blinks(emotion_at, dur, seed):
    r = random.Random(f'blink{seed}')
    out, t = [], r.uniform(.4, 2.2)
    while t < dur:
        out.append(t)
        if r.random() < .14:
            out.append(t + .27)
        t += max(.6, r.gauss(1, .3) * emotion_at(t)['blink'])
    return out


def blink_amount(t, times):
    """0 open to 1 shut: quick to close, slower to open."""
    v = 0.
    for b in times:
        x = t - b
        if -.08 < x < .16:
            v = max(v, 1 + x / .08 if x < 0 else 1 if x < .035 else 1 - (x - .035) / .125)
    return v


def gaze_offset(mode, t, seed):
    """Small eye darts so nobody stares like a doll. Radians, left and up."""
    r = random.Random(f'{seed}{int(t / (.45 if mode == "dart" else 1.35))}')
    a = {'meet': .035, 'dart': .30, 'drift': .16, 'down': .06}[mode]
    return r.uniform(-a, a), r.uniform(-a * .4, a * .4) - (.33 if mode == 'down' else 0)


def breath(t, rate, depth, phase):
    x = (t * rate + phase) % 1
    return depth * (math.sin(x / .4 * math.pi / 2) if x < .4 else math.cos((x - .4) / .6 * math.pi / 2)) - depth * .4


# Mouth shapes follow Rhubarb's A-H and X set. (width, open, round, upper teeth, tongue)
VISEMES = {'X': (1, 0, 0, 0, 0), 'A': (.96, 0, .05, 0, 0), 'B': (1.05, .20, 0, 1, 0), 'C': (1.02, .50, 0, .8, .2),
           'D': (1.0, .95, 0, .8, .5), 'E': (.78, .60, .4, .3, .2), 'F': (.48, .34, 1, 0, 0), 'G': (.98, .16, 0, 1.3, 0),
           'H': (.98, .55, 0, .8, 1)}
