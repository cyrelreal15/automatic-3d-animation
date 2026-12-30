"""Editing and export with FFmpeg: grade, transitions, subtitles, sound, checks."""
import json
import subprocess
from pathlib import Path
from . import qa
from .project import FORMATS
from .render import NotApproved, approved, frames_dir, save

GRADE = {'neutral': 'eq=contrast=1.03:saturation=1.05', 'happy': 'eq=contrast=1.03:saturation=1.14:gamma=1.03,colorbalance=rm=.02:bm=-.02', 'sad': 'eq=saturation=.82:contrast=1.02,colorbalance=bs=.04:bm=.03',
         'suspense': 'eq=saturation=.88:contrast=1.09:gamma=.97,colorbalance=bs=.05:gs=.01:rh=.02', 'scary': 'eq=saturation=.72:contrast=1.12:gamma=.95,colorbalance=bs=.05:gs=.02', 'angry': 'eq=contrast=1.10:saturation=1.05,colorbalance=rm=.04',
         'romantic': 'eq=saturation=1.06:gamma=1.03,colorbalance=rm=.03:bm=-.01', 'epic': 'eq=contrast=1.08:saturation=1.1,colorbalance=bs=.03:rh=.03', 'dreamy': 'eq=saturation=1.08:gamma=1.06,colorbalance=rm=.02:bm=.03'}


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f'FFmpeg failed: {r.stderr.strip()[-600:]}')
    return r


def clock(t):
    m = max(0, round(t * 1000))
    return f'{m // 3600000:02d}:{m // 60000 % 60:02d}:{m // 1000 % 60:02d},{m % 1000:03d}'


def captions(shots, limit=42):
    """Short subtitle cards, broken at natural pauses and timed inside each line."""
    out = []
    for s in shots:
        for l in s['lines']:
            words, cards, cur = l['text'].split(), [], ''
            for w in words:
                if cur and (len(cur) + len(w) + 1 > limit * 2 or cur[-1] in '.!?\u2026' or cur[-1] in ',;:' and len(cur) > limit):
                    cards.append(cur)
                    cur = ''
                cur = (cur + ' ' + w).strip()
            cards.append(cur)
            n, t, D = sum(len(c) + 4 for c in cards), s['start'] + l['t0'], l['t1'] - l['t0']
            for c in cards:
                e = t + D * (len(c) + 4) / n
                if len(c) > limit:
                    i = min((abs(len(c) / 2 - k), k) for k, x in enumerate(c) if x == ' ')[1]
                    c = c[:i] + '\n' + c[i + 1:]
                out.append((t, e, c))
                t = e
    return out


def srt(shots, path):
    C = captions(shots)
    Path(path).write_text('\n'.join(f'{i + 1}\n{clock(a)} --> {clock(b)}\n{t}\n' for i, (a, b, t) in enumerate(C)), encoding='utf-8')
    return len(C)


def look(s, size, fps, first, last):
    """Filter for one shot: grade, gentle vignette, exact size, and a fade where a scene opens or closes."""
    D = s['perf']['n'] / fps
    f = [f'scale={size[0]}:{size[1]}:flags=lanczos', GRADE.get(s['mood'], GRADE['neutral']), 'vignette=angle=PI/7:eval=init', f'fps={fps}']
    if first:
        f.append('fade=t=in:st=0:d=0.45')
    if last:
        f.append(f'fade=t=out:st={max(0, D - .45):.3f}:d=0.45')
    return ','.join(f + ['format=yuv420p'])


def edges(shots, i):
    return i == 0 or shots[i - 1]['scene'] != shots[i]['scene'], i == len(shots) - 1 or shots[i + 1]['scene'] != shots[i]['scene']


def test_encoder(d, shots, picture=None):
    """Prove the export settings work by encoding into nothing. No video file is created."""
    size, fps = FORMATS[d.get('format', '16:9')], d.get('fps', 24)
    done = 0
    for i, s in enumerate(shots):
        src = ['-loop', '1', '-framerate', str(fps), '-i', str(picture)] if picture else ['-f', 'lavfi', '-i', f'color=gray:s=640x360:r={fps}']
        run(['ffmpeg', '-v', 'error', *src, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-frames:v', '3', '-t', '0.2', '-vf', look(s, size, fps, *edges(shots, i)), '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-f', 'null', '-'])
        done += 1
    return done


def assemble(d, shots, quality, hold, soundtrack, out, burn=False):
    """Frames to finished film. Refuses if a frame is missing or the film is not approved."""
    if not approved(d):
        raise NotApproved('This film has not been approved yet.')
    size, fps, root, out = FORMATS[d.get('format', '16:9')], d.get('fps', 24), frames_dir(d, quality), Path(out)
    if quality == '4k':
        size = (size[0] * 2, size[1] * 2)
    out.mkdir(parents=True, exist_ok=True)
    miss = [f'{s["id"]} frame {i}' for s in shots for i in range(0, s['perf']['n'], hold) if not (root / s['id'] / f'{i:05d}.png').exists()]
    if miss:
        raise RuntimeError(f'{len(miss)} frames are missing, first: {miss[0]}. Run render again.')
    flick = []
    parts = root / 'parts'
    parts.mkdir(exist_ok=True)
    names = []
    for i, s in enumerate(shots):
        F = [root / s['id'] / f'{k:05d}.png' for k in range(0, s['perf']['n'], hold)]
        for k in qa.flicker([qa.picture(f)['mean'] for f in F]) if quality != 'draft' else []:
            flick.append(qa.issue(s['id'], 'flickering', f'brightness jumps at frame {k * hold}', 'warning'))
        lst = parts / f'{s["id"]}.txt'
        lst.write_text(''.join(f"file '{f.resolve()}'\nduration {hold / fps:.6f}\n" for f in F) + f"file '{F[-1].resolve()}'\n")
        p = parts / f'{s["id"]}.mp4'
        run(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', str(lst), '-vf', look(s, size, fps, *edges(shots, i)), '-frames:v', str(s['perf']['n']), '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-profile:v', 'high',
             '-g', str(fps * 2), '-video_track_timescale', '90000', '-an', str(p)])
        names.append(p)
    (parts / 'all.txt').write_text(''.join(f"file '{p.resolve()}'\n" for p in names))
    n = srt(shots, out / 'subtitles.srt')
    base = ['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', str(parts / 'all.txt'), '-i', str(soundtrack), '-map', '0:v', '-map', '1:a']
    if burn:
        sub = str((out / 'subtitles.srt').resolve()).replace('\\', '/').replace(':', '\\:').replace("'", "\\'")
        base += ['-vf', f"subtitles='{sub}':force_style='FontName=DejaVu Sans,FontSize=17,Bold=1,Outline=2,MarginV=26'", '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p']
    else:
        base += ['-c:v', 'copy']
    f = out / 'film.mp4'
    run([*base, '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', str(f)])
    want = qa.expected(d, shots) | dict(size=size)
    found = qa.film(f, want) + flick
    rep = dict(file=str(f), subtitles=n, issues=found, ok=not [x for x in found if x['level'] == 'error'])
    save(out / 'report.json', rep)
    return rep


def thumbnail(picture, title, out, accent='#ffd23f'):
    """1280x720 cover: a still with big readable words."""
    from PIL import Image, ImageDraw, ImageFont
    im = Image.open(picture).convert('RGB')
    w, h = 1280, 720
    k = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    im = im.crop((x, y, x + w, y + h))
    if title:
        g = Image.new('L', (1, h), 0)
        for i in range(h):
            g.putpixel((0, i), int(max(0, i / h - .5) * 2 * 205))
        im.paste(Image.new('RGB', (w, h), '#05070d'), mask=g.resize((w, h)))
        dr, words, s = ImageDraw.Draw(im), title.upper().split(), 118
        fp = next((p for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf') if Path(p).exists()), None)
        while True:
            ft = ImageFont.truetype(fp, s) if fp else ImageFont.load_default(s)
            L, cur = [], ''
            for q in words:
                if cur and dr.textlength(cur + ' ' + q, ft) > w - 100:
                    L.append(cur)
                    cur = q
                else:
                    cur = (cur + ' ' + q).strip()
            L.append(cur)
            if len(L) <= 2 and max(dr.textlength(q, ft) for q in L) <= w - 100 or s < 50:
                break
            s -= 6
        for i, q in enumerate(L):
            dr.text((50, h - 40 - (len(L) - i) * s * 1.08), q, font=ft, fill=accent if i == len(L) - 1 else '#ffffff', stroke_width=max(4, s // 16), stroke_fill='#05070d')
    im.save(out, quality=93)
