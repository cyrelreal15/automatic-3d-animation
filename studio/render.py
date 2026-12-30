"""The render queue. Every frame is its own saved file, so a stopped job carries on where it was.

Nothing renders a film until the owner has approved it (see approve)."""
import hashlib
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
from . import project, qa

ENGINE = '1'


class NotApproved(RuntimeError):
    pass


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def save(path, data):
    """Write in one step, so a crash can never leave half a file."""
    t = Path(path).with_suffix('.tmp')
    t.write_text(json.dumps(data, indent=1))
    os.replace(t, path)


def log_error(d, where, text, action):
    p = Path(d['_dir']) / 'logs'
    p.mkdir(exist_ok=True)
    with open(p / 'errors.jsonl', 'a') as f:
        f.write(json.dumps(dict(at=now(), where=where, error=str(text)[:500], action=action)) + '\n')


def approve(d, words):
    """Record the owner's own words. Only Claude, after a clear yes in chat, or the owner should call this."""
    if len(words.strip()) < 3:
        raise ValueError('say in the owner\'s own words what was approved')
    save(Path(d['_dir']) / 'approval.json', dict(title=d['title'], words=words.strip(), at=now()))


def approved(d):
    p = Path(d['_dir']) / 'approval.json'
    return p.exists() and json.loads(p.read_text()).get('title') == d['title']


def shot_key(d, s, quality, hold):
    """Changes when anything that affects this shot's pictures changes."""
    p = s['perf']
    h = hashlib.sha256(f'{ENGINE}{quality}{hold}{d.get("format")}{d.get("fps", 24)}{s["mood"]}{s["world"].name}{s["world"].time}{s["world"].weather}'.encode())
    for c in s['cast']:
        h.update(project.fingerprint(d['characters'][c]).encode())
        h.update(np.round(p['actors'][c]['M'], 4).tobytes())
        h.update(json.dumps([{k: round(v, 3) for k, v in f.items()} for f in p['actors'][c]['face']], sort_keys=True).encode())
    for q in p['props'].values():
        h.update(np.round(q, 4).tobytes())
    h.update(np.round(s['camera']['M'], 4).tobytes())
    h.update(np.round(s['camera']['lens'], 3).tobytes())
    return h.hexdigest()[:16]


def frames_dir(d, quality):
    return Path(d['_dir']) / 'render' / quality


def plan(d, shots, quality, hold):
    out = []
    for s in shots:
        fr = list(range(0, s['perf']['n'], hold))
        out.append(dict(id=s['id'], key=shot_key(d, s, quality, hold), frames=len(fr), seconds=s['perf']['n'] / d.get('fps', 24)))
    return out


def run(d, quality='standard', hold=1, budget=None, only=None, shard=(0, 1), log=print):
    """Render everything still missing. Returns progress; finished is True when no frame is left."""
    if not approved(d):
        raise NotApproved('This film has not been approved yet. Show the owner the script, the stills and the time estimate, get a clear yes, then run: studio approve')
    from . import blend
    t0, root = time.time(), frames_dir(d, quality)
    shots = project.compile_all(d)
    jobs = plan(d, shots, quality, hold)
    root.mkdir(parents=True, exist_ok=True)
    done = total = made = 0
    spent = []
    state = root / (f'progress_{shard[0]}.json' if shard[1] > 1 else 'progress.json')

    def report(cur, fin=False):
        av = float(np.mean(spent[-40:])) if spent else None
        save(state, dict(title=d['title'], quality=quality, hold=hold, done=done, total=total, shot=cur, seconds_per_frame=av and round(av, 2), minutes_left=av and round((total - done) * av / 60, 1), finished=fin, at=now(),
                         errors=sum(1 for _ in open(Path(d['_dir']) / 'logs' / 'errors.jsonl')) if (Path(d['_dir']) / 'logs' / 'errors.jsonl').exists() else 0))
    work = []
    for k, (s, j) in enumerate(zip(shots, jobs)):
        if only and s['id'] not in only or k % shard[1] != shard[0]:
            continue
        p = root / s['id']
        p.mkdir(exist_ok=True)
        kf = p / 'key.txt'
        if kf.exists() and kf.read_text() != j['key']:                       # the shot changed: its old frames are stale
            for f in p.glob('*.png'):
                f.unlink()
        kf.write_text(j['key'])
        need = [i for i in range(0, s['perf']['n'], hold) if not ((f := p / f'{i:05d}.png').exists() and f.stat().st_size > 1000)]
        total += j['frames']
        done += j['frames'] - len(need)
        work.append((s, p, need))
    for s, p, need in work:
        if not need:
            continue
        blend.build_shot(d, s, quality)
        for i in need:
            if budget and time.time() - t0 > budget:
                report(s['id'])
                return dict(finished=False, done=done, total=total, made=made)
            f, q = p / f'{i:05d}.png', p / f'part_{i:05d}.png'
            ok = None
            for attempt in (1, 2):
                t = time.time()
                try:
                    blend.render_frame(i, q)
                    ok = qa.picture(q)
                except RuntimeError as e:
                    ok = dict(ok=False, why=str(e))
                if ok['ok'] or attempt == 2:
                    break
                log_error(d, f'{s["id"]} frame {i}', ok['why'], 'rebuilt the scene and tried again')
                blend.build_shot(d, s, quality)
            if not q.exists():
                log_error(d, f'{s["id"]} frame {i}', ok['why'], 'stopped')
                raise RuntimeError(f'frame {i} of {s["id"]} could not be rendered: {ok["why"]}')
            if not ok['ok']:
                log_error(d, f'{s["id"]} frame {i}', ok['why'], 'kept the picture, needs a look')
            q.replace(f)
            spent.append(time.time() - t)
            done += 1
            made += 1
            report(s['id'])
        log(f'{s["id"]}: done ({done}/{total})')
    report(None, done == total)
    return dict(finished=done == total, done=done, total=total, made=made)


def still(d, shots, picks, out, quality='draft'):
    """Single pictures for approval. This is never a film."""
    from . import blend
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    M, res = {s['id']: s for s in shots}, []
    for sid, at in picks:
        s = M[sid]
        i = min(s['perf']['n'] - 1, int(at * s['perf']['n']))
        blend.build_shot(d, s, quality)
        f = out / f'{sid}_{i:05d}.png'
        t = time.time()
        blend.render_frame(i, f)
        res.append(dict(shot=sid, frame=i, file=str(f), took=round(time.time() - t, 1), **qa.picture(f)))
    return res


def estimate(shots, fps, hold, per_frame):
    n = sum(len(range(0, s['perf']['n'], hold)) for s in shots)
    return dict(frames=n, film_seconds=round(sum(s['perf']['n'] for s in shots) / fps, 1), hours=round(n * per_frame / 3600, 1), per_frame=per_frame)
