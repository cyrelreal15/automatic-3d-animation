"""Quality control. Measures the performance, the pictures, the sound and the finished file.

Nothing here guesses: each check states what was measured and the limit it broke."""
import json
import math
import re
import subprocess
import wave
from pathlib import Path
import numpy as np
from . import props as PR
from .project import FORMATS, fingerprint
from .skeleton import V, dims, rot

UP = V(0, 0, 1)
LIMIT = dict(foot_slide=.02, reach=.025, grip=.03, below_floor=.03, jump=.55, spin=2.2, float=.02)


def issue(shot, kind, text, level='error', fix=None):
    return dict(shot=shot, kind=kind, text=text, level=level, fix=fix)


def inside(world, p, r=0.):
    """Name of the solid box a point is inside, if any."""
    for q in world.shapes:
        if q['k'] == 'box' and not (q.get('tag') or '').startswith('wall') and min(q['s']) > .012:
            v = rot(UP, -q.get('rz', 0)) @ (p - V(*q['c']))
            if (np.abs(v) < V(*q['s']) / 2 - r).all():
                return q['m']
    return None


def performance(d, shot):
    """Rig, contact, floating and sliding checks on the numbers that will be rendered."""
    out, perf, sid, w = [], shot['perf'], shot['id'], shot['world']
    n, fps = perf['n'], perf['fps']
    step = max(1, n // 40)
    for c, a in perf['actors'].items():
        if not np.isfinite(a['M']).all():
            out.append(issue(sid, 'broken rig', f'{c} has invalid bone positions'))
            continue
        for s in (0, 1):
            pl, b = a['planted'][:, s], a['ball'][:, s, :2]
            i, worst = 0, 0.
            while i < n:                                                     # travel of the ball of the foot while it bears weight
                if pl[i]:
                    j = i
                    while j + 1 < n and pl[j + 1]:
                        j += 1
                    worst = max(worst, float(np.linalg.norm(b[i:j + 1] - b[i], axis=1).max()))
                    i = j
                i += 1
            if worst > LIMIT['foot_slide']:
                out.append(issue(sid, 'foot sliding', f'{c}: {"left" if s == 0 else "right"} foot slides {worst * 100:.0f} cm while on the ground'))
        m = a['miss'][:, 2:].max()
        if m > .05:
            out.append(issue(sid, 'reach', f'{c}: a foot cannot reach its place by {m * 100:.0f} cm', 'warning'))
        if a['low'][:, :2].min() < -LIMIT['below_floor']:
            out.append(issue(sid, 'mesh intersection', f'{c}: foot goes {-a["low"][:, :2].min() * 100:.0f} cm under the floor', 'warning'))
        v = np.linalg.norm(np.diff(a['pel'], axis=0), axis=1)
        if len(v) and v.max() > LIMIT['jump'] * 24 / fps:
            out.append(issue(sid, 'unnatural movement', f'{c}: the body jumps {v.max() * 100:.0f} cm in one frame at {int(v.argmax()) / fps:.1f}s'))
        R = a['M'][:, :, :3, :3]
        turn = np.arccos(np.clip((np.einsum('nbij,nbij->nb', R[:-1], R[1:]) - 1) / 2, -1, 1))[:, [0, 2, 4, 7, 8, 9]] if n > 1 else np.zeros((1, 1))
        if turn.max() > LIMIT['spin'] * 24 / fps:
            k = np.unravel_index(turn.argmax(), turn.shape)
            out.append(issue(sid, 'unnatural movement', f'{c}: a joint snaps {math.degrees(turn.max()):.0f} degrees in one frame at {k[0] / fps:.1f}s', 'warning'))
        bad = {}
        for i in range(0, n, step):
            for s in (0, 1):
                h = inside(w, a['hand'][i, s], .015)
                if h:
                    bad[h] = bad.get(h, 0) + 1
            for q in ('pel', 'head'):
                h = inside(w, a[q][i], .02)
                if h:
                    bad[h] = bad.get(h, 0) + 1
        for h, k in bad.items():
            if k > 1:
                out.append(issue(sid, 'mesh intersection', f'{c}: body passes through something made of {h} in {k} checked frames', 'warning'))
    ids = list(perf['actors'])
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            gap = np.linalg.norm(perf['actors'][a]['head'] - perf['actors'][b]['head'], axis=1).min()
            r = d_head(d, a) + d_head(d, b)
            if gap < r * .92:
                out.append(issue(sid, 'mesh intersection', f'{a} and {b}: heads overlap by {(r - gap) * 100:.0f} cm', 'warning'))
    for p, M in perf['props'].items():
        kind = shot['kinds'][p]
        G = PR.P[kind]
        held = perf['held'][p]
        worst, when, fl = 0., 0, 0
        for i in range(n):
            if held[i]:
                a, s = perf['actors'][held[i][0]], held[i][1]
                if s == 'B':
                    c = M[i][:3, 3] + UP * G['at']
                    e = max(abs(abs((a['hand'][i, k] - c) @ M[i][:3, 0]) - G['half']) for k in (0, 1))
                else:
                    c = M[i][:3, 3] + M[i][:3, 2] * G['at']
                    e = np.linalg.norm(a['hand'][i, 0 if s == 'L' else 1] - c) - max(G['r'], .02)
                if G['grip'] in ('pinch', 'flat'):
                    e -= .06
                if e > worst:
                    worst, when = float(e), i
            elif i % step == 0 and np.linalg.norm(M[min(i + 1, n - 1)][:3, 3] - M[i][:3, 3]) < 1e-5 and np.linalg.norm(M[max(i - 1, 0)][:3, 3] - M[i][:3, 3]) < 1e-5:
                lo = M[i][2, 3] - (0 if M[i][2, 2] > .7 else {'flat': G['box'][1], 'pinch': G['r']}.get(G['grip'], G['r'] + .004))
                if lo - w.top_at(M[i][:3, 3] + M[i][:3, 2] * G['at'], lo + .03) > LIMIT['float']:
                    fl += 1
        if worst > LIMIT['grip']:
            out.append(issue(sid, 'bad grip', f'{p}: the hand is {worst * 100:.0f} cm away from it at {when / fps:.1f}s'))
        if fl:
            out.append(issue(sid, 'floating object', f'{p} hangs in the air with nobody holding it'))
    for t in shot.get('notes') or []:
        out.append(issue(sid, 'framing', t, 'warning' if 'may stand' in t else 'error'))
    for l in shot['lines']:
        if l['who'] == 'narrator':
            continue
        F = perf['actors'][l['who']]['face']
        a, b = int(l['t0'] * fps), min(n, int(l['t1'] * fps))
        op = [sum(v for k, v in F[i].items() if k.startswith('v_') and k != 'v_A') for i in range(a, b)]
        if op and max(op) < .3:
            out.append(issue(sid, 'lip sync', f'{l["who"]}: the mouth stays still during "{l["text"][:30]}"'))
        elif op:
            still = longest([x < .05 for x in op]) / fps
            if still > 1.3:
                out.append(issue(sid, 'lip sync', f'{l["who"]}: the mouth freezes for {still:.1f}s in the middle of a line', 'warning'))
    return out


def d_head(d, c):
    return dims(d['characters'][c].get('body'))['head']


def longest(x):
    b = c = 0
    for v in x:
        c = c + 1 if v else 0
        b = max(b, c)
    return b


def continuity(d, shots):
    """Same looks everywhere, and nobody teleports between shots of a scene."""
    out, seen, prev = [], {}, None
    for s in shots:
        for c in s['cast']:
            f = fingerprint(d['characters'][c])
            if seen.setdefault(c, f) != f:
                out.append(issue(s['id'], 'identity change', f'{c} looks different from before'))
        if prev and prev['scene'] == s['scene'] and prev['perf'] and s['perf']:
            for c in set(prev['cast']) & set(s['cast']):
                g = np.linalg.norm(prev['perf']['actors'][c]['pel'][-1] - s['perf']['actors'][c]['pel'][0])
                if g > .15:
                    out.append(issue(s['id'], 'continuity', f'{c} moves {g * 100:.0f} cm during the cut'))
        prev = s
    return out


# ------------------------------------------------------------------ pictures
def picture(path):
    """Is this a whole, sensibly exposed frame?"""
    from PIL import Image
    try:
        with Image.open(path) as im:
            im.load()
            a = np.asarray(im.convert('L').resize((96, 54)), float) / 255
    except Exception as e:                                                    # a broken file is a finding, not a crash
        return dict(ok=False, why=f'cannot be read ({type(e).__name__})')
    m, dark, hot = float(a.mean()), float((a < .02).mean()), float((a > .985).mean())
    why = 'nearly black' if m < .02 or dark > .93 else 'burnt out' if hot > .5 else None
    return dict(ok=why is None, why=why, mean=round(m, 4), dark=round(dark, 3), hot=round(hot, 3))


def flicker(means):
    """Brightness that jumps up and straight back down again. Returns the frames where it does."""
    m = np.asarray(means, float)
    if len(m) < 4:
        return []
    a, b = m[1:-1] - m[:-2], m[1:-1] - m[2:]
    return [int(i) + 1 for i in np.where((a * b > 0) & (np.minimum(abs(a), abs(b)) > .012))[0]]


# ------------------------------------------------------------------ sound
def sound(path):
    with wave.open(str(path)) as w:
        a = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, w.getnchannels()).astype(float) / 32768
        sr = w.getframerate()
    pk = float(abs(a).max()) if len(a) else 0
    clip = int(longest((abs(a).max(1) > .999)[: sr * 1200])) if pk > .999 else 0
    return dict(seconds=round(len(a) / sr, 3), rate=sr, channels=a.shape[1], peak_db=round(20 * math.log10(max(pk, 1e-6)), 2), clipped=clip > 2, silent=pk < .003)


# ------------------------------------------------------------------ finished film
def probe(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-count_packets', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_packets,duration,sample_rate,channels,pix_fmt:format=duration,size',
                        '-of', 'json', str(path)], capture_output=True, text=True)
    if r.returncode:
        return dict(error=r.stderr.strip()[-300:])
    return json.loads(r.stdout)


def judge(info, want):
    """Compare an ffprobe result with what the film should be."""
    if 'error' in info:
        return [f'the file cannot be read: {info["error"]}']
    out = []
    v = next((s for s in info.get('streams', []) if s['codec_type'] == 'video'), None)
    a = next((s for s in info.get('streams', []) if s['codec_type'] == 'audio'), None)
    if not v:
        return ['there is no picture in the file']
    if (v['width'], v['height']) != tuple(want['size']):
        out.append(f'size is {v["width"]}x{v["height"]}, expected {want["size"][0]}x{want["size"][1]}')
    p, q = map(int, v['r_frame_rate'].split('/'))
    if abs(p / q - want['fps']) > .01:
        out.append(f'frame rate is {p / q:.2f}, expected {want["fps"]}')
    n = int(v.get('nb_read_packets', 0))
    if n != want['frames']:
        out.append(f'{n} frames, expected {want["frames"]}')
    if v.get('pix_fmt') != 'yuv420p':
        out.append(f'pixel format {v.get("pix_fmt")} will not play on every phone')
    if want.get('audio', True):
        if not a:
            out.append('there is no sound in the file')
        elif abs(float(a.get('duration', 0)) - want['frames'] / want['fps']) > .12:
            out.append(f'sound lasts {float(a.get("duration", 0)):.2f}s but the picture lasts {want["frames"] / want["fps"]:.2f}s')
    return out


def film(path, want):
    """Watch the whole finished file for faults."""
    out = [issue('film', 'export', t) for t in judge(probe(path), want)]
    r = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(path), '-vf', 'blackdetect=d=0.7:pix_th=0.04,freezedetect=n=-62dB:d=2.5', '-af', 'silencedetect=n=-50dB:d=4,volumedetect', '-f', 'null', '-'],
                       capture_output=True, text=True)
    e = r.stderr
    if r.returncode or 'Invalid data' in e:
        out.append(issue('film', 'corrupted', 'the file does not play to the end'))
    for m in re.finditer(r'black_start:([\d.]+).*?black_duration:([\d.]+)', e):
        out.append(issue('film', 'black gap', f'black for {m[2]}s at {m[1]}s', 'warning'))
    for m in re.finditer(r'freeze_start: ([\d.]+)', e):
        out.append(issue('film', 'frozen picture', f'picture stands still from {m[1]}s', 'warning'))
    for m in re.finditer(r'silence_start: ([\d.]+)', e):
        out.append(issue('film', 'silence', f'no sound from {m[1]}s', 'warning'))
    m = re.search(r'max_volume: (-?[\d.]+)', e)
    if m and float(m[1]) > -.1:
        out.append(issue('film', 'audio clipping', f'peaks at {m[1]} dB'))
    return out


def expected(d, shots):
    f = FORMATS[d.get('format', '16:9')]
    return dict(size=f, fps=d.get('fps', 24), frames=sum(s['perf']['n'] for s in shots))
