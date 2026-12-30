"""Sound design: effects, room tone and music made from scratch in code, so nothing needs a licence.

Mixes them with the voices in stereo, ducks music under speech and sets YouTube loudness."""
import json
import math
import re
import subprocess
from pathlib import Path
import numpy as np
from scipy.signal import butter, lfilter, sosfilt
from .voice import SR, read_wav, write_wav


def T(sec):
    return np.arange(int(sec * SR)) / SR


def band(x, lo, hi, order=2):
    lo, hi = max(20, lo), min(hi, SR * .47)
    return sosfilt(butter(order, [lo, hi], 'bandpass', fs=SR, output='sos'), x)


def noise(sec, seed=1):
    return np.random.default_rng(seed).normal(size=int(sec * SR)) * .3


class Snd(np.ndarray):
    """A sound that can be added to one of another length."""

    def __add__(self, o):
        n = max(len(self), len(o))
        a = np.zeros(n)
        a[:len(self)] += np.asarray(self)
        a[:len(o)] += np.asarray(o)
        return a.view(Snd)


def hit(sec, rate, seed, lo, hi):
    t = T(sec)
    return (band(noise(sec, seed), lo, hi) * np.exp(-t * rate)).view(Snd)


def thump(f0, f1, sec, rate):
    t = T(sec)
    f = f1 + (f0 - f1) * np.exp(-t * 22)
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * rate)).view(Snd)


def swell(sec, p=.6):
    t = np.linspace(0, 1, int(sec * SR))
    return np.where(t < p, (t / p) ** 2, ((1 - t) / (1 - p)) ** 1.5)


def scatter(sec, n, one, seed):
    g, out = np.random.default_rng(seed), np.zeros(int(sec * SR))
    for x in np.sort(g.uniform(0, max(.01, sec - .08), n)):
        k = one(g)
        i = int(x * SR)
        m = min(len(k), len(out) - i)
        out[i:i + m] += k[:m] * g.uniform(.5, 1)
    return out


def creak():
    t = T(.9)
    f = 190 + 90 * np.sin(3.1 * t) + 60 * t
    return band(np.sign(np.sin(2 * np.pi * np.cumsum(f) / SR)) * (.4 + .6 * np.sin(2 * np.pi * 27 * t) ** 2), 250, 2600) * swell(.9, .3) * .5


SFX = {
    'step': lambda s: thump(120, 55, .16, 34) * .7 + hit(.16, 45, s, 700, 4200) * .7, 'run': lambda s: thump(150, 60, .14, 30) + hit(.14, 40, s, 600, 5000),
    'land': lambda s: thump(140, 42, .35, 14) * 1.2 + hit(.25, 26, s, 300, 3000), 'thud': lambda s: thump(110, 38, .4, 12) * 1.3 + hit(.2, 30, s, 150, 1600),
    'hit': lambda s: thump(190, 50, .25, 18) * 1.2 + hit(.12, 38, s, 900, 6500) * 1.6, 'whoosh': lambda s: band(noise(.36, s), 350, 2400) * swell(.36) * 1.4,
    'clap': lambda s: hit(.12, 45, s, 900, 5200) * 2.6, 'grab': lambda s: hit(.09, 55, s, 500, 3200) * 1.4, 'set': lambda s: thump(420, 260, .09, 50) * .6 + hit(.07, 70, s, 1200, 6000) * .9,
    'knock': lambda s: thump(310, 170, .14, 32) + hit(.06, 70, s, 900, 4500) * 1.4, 'latch': lambda s: np.concatenate([hit(.06, 80, s, 1800, 7000) * 2, hit(.10, 60, s + 1, 900, 5000) * 1.8]),
    'creak': lambda s: creak(), 'shut': lambda s: thump(130, 55, .3, 16) * 1.2 + hit(.12, 40, s, 500, 3500) * 1.4, 'sip': lambda s: band(noise(.45, s), 1400, 5200) * swell(.45, .7) * .7,
    'bite': lambda s: scatter(.22, 9, lambda g: hit(.03, 120, int(g.integers(9999)), 1200, 7000) * 2, s), 'keys': lambda s: scatter(2.4, 17, lambda g: hit(.03, 130, int(g.integers(9999)), 1500, 6500) * 1.5, s),
    'scribble': lambda s: band(noise(2.3, s), 2200, 7500) * (np.sin(2 * np.pi * 5.5 * T(2.3)) ** 2) * .5,
    'heartbeat': lambda s: np.concatenate([thump(70, 42, .28, 14), thump(62, 38, .7, 13) * .8]), 'boom': lambda s: thump(75, 28, 2.2, 2.2) * 1.4 + band(noise(2.2, s), 30, 140) * np.exp(-T(2.2) * 2.4) * 2,
    'riser': lambda s: (band(noise(2.6, s), 500, 6000) * .8 + np.sin(2 * np.pi * np.cumsum(np.linspace(180, 900, len(T(2.6)))) / SR) * .25) * np.linspace(0, 1, len(T(2.6))) ** 2.4,
    'ding': lambda s: sum(np.sin(2 * np.pi * f * T(1.4)) * np.exp(-T(1.4) * r) * a for f, r, a in ((1318, 4, .5), (2637, 6, .25), (3951, 9, .12))),
    'phone': lambda s: np.concatenate([np.sin(2 * np.pi * (880 + 180 * (np.sin(2 * np.pi * 11 * T(.9)) > 0)) * T(.9)) * .35, np.zeros(int(.5 * SR))]),
    'thunder': lambda s: band(noise(4., s), 30, 420) * np.exp(-T(4.) * 1.1) * (1 + .7 * np.sin(2 * np.pi * 2.3 * T(4.))) * 4.5, 'glass': lambda s: scatter(.9, 26, lambda g: np.sin(2 * np.pi * g.uniform(2500, 8000) * T(.14)) * np.exp(-T(.14) * 34) * .5, s),
}


def ambience(sec, world, time, weather, seed=1):
    """Quiet room tone, wind, waves, traffic, birds or crickets for the place."""
    t = T(sec)
    n = noise(sec, seed)
    slow = lambda f, p=0.: .6 + .4 * np.sin(2 * np.pi * f * t + p)
    out = np.zeros(len(t))
    place, inside = world.name, world.indoor
    if inside:
        out += band(n, 60, 320) * .10
        if place in ('restaurant', 'shop'):
            out += band(noise(sec, seed + 1), 250, 1100) * slow(.7) * slow(1.9, 1) * .09
        if place == 'spaceship':
            out += np.sin(2 * np.pi * 58 * t) * .03 + band(n, 90, 240) * .12
    elif place == 'beach':
        out += band(n, 180, 2600) * (np.clip(np.sin(2 * np.pi * .11 * t), 0, 1) ** 1.6 + .15) * .32
    elif place in ('city', 'street', 'rooftop'):
        out += band(n, 50, 480) * slow(.07) * .30
    else:
        out += band(n, 180, 900) * slow(.09) * slow(.23, 2) * .20
    g = np.random.default_rng(seed + 5)
    if not inside and place in ('forest', 'park', 'house', 'fantasy', 'street'):
        if time == 'night':
            out += np.sin(2 * np.pi * 4300 * t) * (np.sin(2 * np.pi * 17 * t) > 0) * (np.sin(2 * np.pi * .8 * t) > .1) * .012
        elif weather == 'clear':
            for x in g.uniform(0, max(.1, sec - .6), int(sec * .55)):
                k = T(.34)
                f = g.uniform(2300, 4200) * (1 + .13 * np.sin(2 * np.pi * g.uniform(9, 19) * k))
                i = int(x * SR)
                b = np.sin(2 * np.pi * np.cumsum(f) / SR) * swell(.34, .3) * .035
                out[i:i + len(b)] += b[:len(out) - i]
    if weather == 'rain':
        out += band(noise(sec, seed + 2), 500, 9000 if not inside else 1500) * (.34 if not inside else .12)
    if weather == 'snow':
        out += band(noise(sec, seed + 3), 200, 700) * slow(.13) * .22
    return out


# chords as semitones from A2, one per two bars
MOOD = {'neutral': ([(0, 7, 16, 19), (-4, 3, 12, 19), (3, 10, 19, 22), (-2, 5, 14, 17)], 84, 'soft'), 'happy': ([(3, 10, 19, 22), (10, 14, 17, 22), (0, 7, 15, 19), (8, 12, 15, 20)], 112, 'pluck'),
        'sad': ([(0, 7, 12, 15), (-4, 3, 8, 12), (-9, 3, 7, 10), (-2, 5, 10, 14)], 62, 'soft'), 'suspense': ([(0, 7, 12, 13), (0, 6, 12, 15), (1, 8, 12, 13), (0, 6, 11, 15)], 74, 'pulse'),
        'romantic': ([(3, 10, 14, 19), (0, 7, 15, 19), (8, 12, 15, 19), (10, 14, 17, 20)], 70, 'pluck'), 'angry': ([(0, 7, 12, 15), (0, 7, 12, 13), (-4, 3, 8, 12), (-2, 5, 10, 13)], 124, 'pulse'),
        'scary': ([(0, 1, 6, 13), (0, 6, 11, 12), (-1, 5, 6, 12), (0, 1, 7, 13)], 58, 'drone'), 'epic': ([(0, 7, 12, 15), (-4, 3, 8, 12), (3, 10, 15, 19), (-2, 5, 10, 14)], 96, 'pulse'),
        'dreamy': ([(3, 10, 14, 17), (8, 12, 15, 19), (0, 7, 10, 15), (10, 14, 17, 24)], 72, 'pluck')}


def music(sec, mood='neutral', seed=1):
    """An original backing track for a mood: pads, bass, and plucks or pulse."""
    ch, bpm, style = MOOD.get(mood, MOOD['neutral'])
    beat = 60 / bpm
    bar = beat * 8
    out = np.zeros((int((sec + bar) * SR), 2))
    g = np.random.default_rng(seed)
    F = lambda s: 110 * 2 ** (s / 12)
    n = int(math.ceil(sec / bar)) + 1
    order = [0, 1, 2, 3, 0, 1, 3, 2]
    for b in range(n):
        c = ch[order[b % 8]]
        t = T(bar * 1.12)
        env = np.minimum(1, t / (beat * 1.2)) * np.minimum(1, (bar * 1.12 - t) / (beat * 1.4))
        pad = np.zeros((len(t), 2))
        for i, s in enumerate(c):
            for q, pan in ((-.0022, .25), (.0022, .75)):
                w = sum(np.sin(2 * np.pi * F(s) * (1 + q) * h * t + g.uniform(0, 6)) / h ** (1.9 if style != 'drone' else 1.3) for h in (1, 2, 3, 4))
                pad += np.outer(w * env * .050, (math.cos(pan * math.pi / 2), math.sin(pan * math.pi / 2)))
        i0 = int(b * bar * SR)
        m = min(len(t), len(out) - i0)
        if m <= 0:
            break
        out[i0:i0 + m] += pad[:m]
        lay = lambda k, at, x, pan=.5: _lay(out, x * k, i0 + int(at * SR), pan)
        for q in range(0, 8, 4 if style in ('soft', 'pluck') else 2):
            tt = T(beat * 1.9)
            lay(.15, q * beat, np.sin(2 * np.pi * F(c[0]) / 2 * tt) * np.exp(-tt * 1.7) * np.minimum(1, tt / .01))
        if style == 'pluck':
            for q in range(16):
                if g.random() < .72:
                    s = c[1 + int(g.integers(3))] + 12
                    tt = T(1.1)
                    x = (np.sin(2 * np.pi * F(s) * tt) + .35 * np.sin(4 * np.pi * F(s) * tt)) * np.exp(-tt * 4.6)
                    lay(.055, q * beat / 2 + g.uniform(0, .012), x, g.uniform(.25, .75))
        if style == 'pulse':
            for q in range(16):
                tt = T(.22)
                x = band(np.sign(np.sin(2 * np.pi * F(c[0]) * tt)), 80, 900) * np.exp(-tt * 15)
                lay(.050 if q % 4 else .085, q * beat / 2, x, .5)
            for q in (0, 4):
                lay(.24, q * beat, thump(95, 38, .7, 6))
    return out[:int(sec * SR)] * .9


def _lay(out, x, i, pan=.5):
    if i >= len(out):
        return
    m = min(len(x), len(out) - i)
    out[i:i + m] += np.outer(x[:m], (math.cos(pan * math.pi / 2) * 1.414, math.sin(pan * math.pi / 2) * 1.414))


def fade(x, a=.8, b=1.2):
    n, m = min(len(x), int(a * SR)), min(len(x), int(b * SR))
    x = x.copy()
    x[:n] *= np.linspace(0, 1, n)[:, None] if x.ndim > 1 else np.linspace(0, 1, n)
    x[-m:] *= np.linspace(1, 0, m)[:, None] if x.ndim > 1 else np.linspace(1, 0, m)
    return x


def mix(d, shots, out, with_music=True, voices=True):
    """The whole soundtrack as stems and a master. Returns what was measured."""
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    total = sum(s['perf']['n'] for s in shots) / d.get('fps', 24)
    N = int(round(total * SR))
    V_, F_, A_, M_ = (np.zeros((N, 2)) for _ in range(4))
    missing, t0, scenes = [], 0., []
    from .camera import project as proj
    for s in shots:
        dur = s['perf']['n'] / d.get('fps', 24)
        for l in s['lines']:
            p = Path(d['_dir']) / 'voices' / f'{l["id"]}.wav'
            if not l['real'] or not p.exists():
                missing.append(l['id'])
                continue
            a, _ = read_wav(p)
            pan = .5
            if l['who'] in s['perf']['actors']:                              # voices lean gently to where the speaker stands
                i = min(s['perf']['n'] - 1, int(l['t0'] * d.get('fps', 24)))
                x = proj(s['camera']['M'][i], s['camera']['lens'][i], s['camera']['aspect'], s['perf']['actors'][l['who']]['head'][i])[0]
                pan = .5 + .22 * float(np.clip(x - .5, -.5, .5))
            _lay(V_, a, int((t0 + l['t0']) * SR), pan)
        for i, (t, k, v) in enumerate(s['sfx']):
            if k not in SFX:
                raise ValueError(f'shot {s["id"]}: unknown sound "{k}". Use one of: {", ".join(SFX)}')
            _lay(F_, SFX[k](i * 7 + 3) * v * .34, int((t0 + t) * SR))
        if scenes and scenes[-1][0] == s['scene']:
            scenes[-1][2] += dur
        else:
            scenes.append([s['scene'], t0, dur, s])
        t0 += dur
    for sid, a, dur, s in scenes:
        sc = next(x for x in d['scenes'] if x['id'] == sid)
        i, n = int(a * SR), min(int(dur * SR), N - int(a * SR))
        x = ambience(dur, s['world'], s['world'].time, s['world'].weather, len(sid))[:n]
        A_[i:i + len(x)] += fade(np.column_stack([x, np.roll(x, 331)]), .4, .4) * .5
        if sc.get('music', sc.get('mood', 'neutral')) != 'none' and with_music:
            q = fade(music(dur, sc.get('music', sc.get('mood', 'neutral')), len(sid) + 3))[:n]
            M_[i:i + len(q)] += q
    env = lfilter([1 - math.exp(-1 / (.22 * SR))], [1, -math.exp(-1 / (.22 * SR))], abs(V_).max(1)) if voices else np.zeros(N)
    duck = 1 / (1 + (env / .02) ** 1.2 * .9)
    duck = .28 + .72 * duck
    M_ *= duck[:, None] * d.get('music_level', .55)
    F_ *= (.6 + .4 * duck)[:, None]
    stems = dict(voice=V_, effects=F_, ambience=A_, music=M_)
    raw = sum(stems.values())
    pk = abs(raw).max() if N else 0
    for k, v in stems.items():
        write_wav(out / f'stem_{k}.wav', v / max(1., pk), SR)
    write_wav(out / 'raw.wav', raw / max(1., pk), SR)
    info = master(out / 'raw.wav', out / 'soundtrack.wav', N)
    (out / 'raw.wav').unlink()
    return dict(seconds=total, missing=missing, **info)


def master(src, dst, n=None):
    """Two-pass loudness to -14 LUFS with safe peaks."""
    base = 'loudnorm=I=-14:TP=-1.5:LRA=11'
    r = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(src), '-af', base + ':print_format=json', '-f', 'null', '-'], capture_output=True, text=True)
    m = json.loads(re.search(r'\{[^{}]+\}\s*$', r.stderr.strip()[r.stderr.rfind('{'):])[0]) if '{' in r.stderr else {}
    if not m or m.get('input_i') in ('-inf', None):
        af = 'anull'
    else:
        af = base + ':linear=true:' + ':'.join(f'{a}={m[b]}' for a, b in (('measured_I', 'input_i'), ('measured_TP', 'input_tp'), ('measured_LRA', 'input_lra'), ('measured_thresh', 'input_thresh'), ('offset', 'target_offset')))
    af += f',aresample={SR}' + (f',apad=whole_len={n},atrim=end_sample={n}' if n else '')
    r = subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(src), '-af', af, '-ar', str(SR), '-c:a', 'pcm_s16le', str(dst)], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f'mastering failed: {r.stderr.strip()[-300:]}')
    q = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(dst), '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    i, p = re.findall(r'I:\s+(-?[\d.]+|-inf) LUFS', q), re.findall(r'Peak:\s+(-?[\d.]+|-inf) dBFS', q)
    return dict(lufs=float(i[-1]) if i else None, true_peak=float(p[-1]) if p else None)
