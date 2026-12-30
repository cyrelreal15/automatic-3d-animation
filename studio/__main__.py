"""Command line: python -m studio <command> <project folder>"""
import argparse
import json
import sys
import time
from pathlib import Path


def show(x):
    print(json.dumps(x, indent=1, ensure_ascii=False, default=str))


def main(argv=None):
    p = argparse.ArgumentParser(prog='studio', description='3D animation studio')
    s = p.add_subparsers(dest='cmd', required=True)

    def add(n, h, proj=True):
        q = s.add_parser(n, help=h)
        if proj:
            q.add_argument('project')
        return q
    add('setup', 'download the free voice and lip-sync models once', False)
    q = add('doctor', 'really test every tool', False)
    q.add_argument('--write')
    add('options', 'list every place, prop, action, emotion, outfit and voice', False)
    q = add('new', 'start a project folder')
    q.add_argument('--title', default='Untitled')
    q.add_argument('--format', default='16:9')
    q = add('outline', 'beat sheet with times and word budgets', False)
    q.add_argument('minutes', type=float)
    add('check', 'find mistakes in project.json')
    q = add('lint', 'advice on hook, pace and variety')
    q.add_argument('--minutes', type=float)
    add('voices', 'which lines have a clip')
    q = add('speak', 'make missing free voices and take in clips from voices/incoming')
    q.add_argument('--only', nargs='*')
    add('eleven', 'list the clips to make with ElevenLabs')
    q = add('qa', 'measure hands, feet, props, framing and lip sync')
    q = add('stills', 'draw single pictures for approval')
    q.add_argument('--at', nargs='*', help='shot:fraction, for example s1_02:0.5')
    q.add_argument('--quality', default='draft')
    q = add('preview', 'export one shot as a 3D file for the phone preview')
    q.add_argument('shot')
    q.add_argument('--out')
    q = add('dryrun', 'everything except the film: checks, sound mix, export test, time estimate')
    q.add_argument('--per-frame', type=float)
    q = add('approve', 'record the owner\'s clear yes')
    q.add_argument('--words', required=True)
    q = add('render', 'render frames; needs approval; carries on after a stop')
    q.add_argument('--budget', type=float, help='stop after this many seconds')
    q.add_argument('--only', nargs='*')
    q.add_argument('--shard', default='1/1')
    q2 = add('film', 'mix, assemble and verify the film; needs approval')
    q2.add_argument('--burn', action='store_true', help='print subtitles into the picture')
    q2.add_argument('--no-music', action='store_true')
    for x in (q, q2):
        x.add_argument('--quality', default='standard', choices=['draft', 'fast', 'standard', 'high', '4k'])
        x.add_argument('--hold', type=int, default=1, help='2 draws every second frame, half the time')
    add('index', 'refresh the project list that the phone panel reads', False)
    q = add('thumbnail', 'cover picture from a still')
    q.add_argument('picture')
    q.add_argument('--text', default='')
    a = p.parse_args(argv)

    from . import project
    if a.cmd == 'setup':
        from . import voice
        for n in voice.FILES:
            print(n, voice.fetch(n))
        print(voice.rhubarb())
        return 0
    if a.cmd == 'doctor':
        from . import doctor
        return 0 if doctor.run(a.write)['ready'] else 1
    if a.cmd == 'options':
        return show(options()) or 0
    if a.cmd == 'index':
        return show(index()) or 0
    if a.cmd == 'outline':
        from . import story
        return show(story.outline(a.minutes)) or 0
    if a.cmd == 'new':
        f = Path(a.project) / 'project.json'
        if f.exists():
            print(f'{f} already exists; nothing changed')
            return 1
        f.parent.mkdir(parents=True, exist_ok=True)
        t = json.loads((Path(__file__).with_name('template.json')).read_text())
        t.update(title=a.title, format=a.format)
        f.write_text(json.dumps(t, indent=1))
        print(f)
        return 0
    d = project.load(a.project)
    try:
        project.validate(d)
        if a.cmd == 'check':
            S = project.compile_all(d, only=set())
            show(dict(ok=True, shots=len(S), seconds=round(sum(x['dur'] for x in S), 1)))
        elif a.cmd == 'lint':
            from . import story
            show(story.lint(d, a.minutes))
        elif a.cmd == 'voices':
            from . import voice
            show(voice.status(d))
        elif a.cmd == 'speak':
            from . import voice
            show(voice.make(d, a.only))
        elif a.cmd == 'eleven':
            from . import voice
            j = voice.eleven_jobs(d)
            show(dict(jobs=j, characters=sum(x['characters'] for x in j)))
        elif a.cmd == 'qa':
            r = quality(d)
            show(r)
            return 0 if r['ok'] else 1
        elif a.cmd == 'stills':
            from . import render
            S = project.compile_all(d)
            pk = [(x.split(':')[0], float((x.split(':') + ['0.5'])[1])) for x in a.at] if a.at else [(x['id'], .55) for x in S]
            show(render.still(d, S, pk, Path(d['_dir']) / 'stills', a.quality))
        elif a.cmd == 'preview':
            from . import blend
            S = [x for x in project.compile_all(d, only={a.shot}) if x['id'] == a.shot]
            if not S:
                print(f'no shot called {a.shot}')
                return 1
            out = Path(a.out or Path(d['_dir']) / 'preview' / f'{a.shot}.glb').resolve()
            out.parent.mkdir(parents=True, exist_ok=True)
            blend.build_shot(d, S[0], 'draft', flat=True, preview=True)
            blend.export_glb(out)
            show(dict(file=str(out), megabytes=round(out.stat().st_size / 1e6, 1)))
        elif a.cmd == 'dryrun':
            show(dryrun(d, a.per_frame))
        elif a.cmd == 'approve':
            from . import render
            render.approve(d, a.words)
            print('approval saved')
        elif a.cmd == 'render':
            from . import render
            i, n = map(int, a.shard.split('/'))
            r = render.run(d, a.quality, a.hold, a.budget, a.only, (i - 1, n))
            show(r)
            return 0 if r['finished'] else 3
        elif a.cmd == 'film':
            from . import edit, render, sound
            if not render.approved(d):
                raise render.NotApproved('This film has not been approved yet.')
            S, out = project.compile_all(d), Path(d['_dir']) / 'film' / ('clean' if a.no_music else '')
            m = sound.mix(d, S, out / 'sound', not a.no_music)
            if m['missing']:
                print(f'{len(m["missing"])} lines have no voice: {", ".join(m["missing"][:8])}')
                return 1
            r = edit.assemble(d, S, a.quality, a.hold, out / 'sound' / 'soundtrack.wav', out, a.burn)
            show(r | dict(sound=m))
            return 0 if r['ok'] else 1
        elif a.cmd == 'thumbnail':
            from . import edit
            o = Path(d['_dir']) / 'thumbnail.jpg'
            edit.thumbnail(a.picture, a.text, o)
            print(o)
    except project.ProjectError as e:
        show(dict(ok=False, problems=e.problems))
        return 1
    except RuntimeError as e:
        print(f'STOPPED: {e}', file=sys.stderr)
        return 2
    return 0


def index():
    """Write panel/projects.json: what exists and how far each film has come. Read from files, never guessed."""
    from . import project, render, voice
    root, out = Path(__file__).resolve().parent.parent, []
    for p in sorted([*root.glob('projects/*/project.json'), *root.glob('examples/*/project.json')]):
        r = dict(folder=str(p.parent.relative_to(root)))
        try:
            d = project.validate(project.load(p))
            S = project.compile_all(d, only=set())
            v = [x['state'] for x in voice.status(d)]
            r.update(title=d['title'], format=d.get('format', '16:9'), scenes=len(d['scenes']), shots=len(S), seconds=round(sum(s['dur'] for s in S)), voices=f'{v.count("ready")}/{len(v)}', approved=render.approved(d),
                     previews=[f'{r["folder"]}/preview/{q.name}' for q in sorted((p.parent / 'preview').glob('*.glb'))], stills=[f'{r["folder"]}/boards/{q.name}' for q in sorted((p.parent / 'boards').glob('*.jpg'))])
            pr = sorted((p.parent / 'render').glob('*/progress*.json'), key=lambda q: q.stat().st_mtime)
            r['render'] = json.loads(pr[-1].read_text()) if pr else None
            f = p.parent / 'film' / 'report.json'
            r['film'] = json.loads(f.read_text()) if f.exists() else None
            e = p.parent / 'logs' / 'errors.jsonl'
            r['errors'] = [json.loads(x) for x in e.read_text().splitlines()[-10:]] if e.exists() else []
        except project.ProjectError as x:
            r.update(title=p.parent.name, problems=x.problems)
        out.append(r)
    render.save(root / 'panel' / 'projects.json', dict(at=render.now(), projects=out))
    return out


def quality(d, S=None):
    from . import project, qa
    S = S or project.compile_all(d)
    r = [x for s in S for x in qa.performance(d, s)] + qa.continuity(d, S)
    return dict(ok=not [x for x in r if x['level'] == 'error'], shots=len(S), errors=[x for x in r if x['level'] == 'error'], warnings=[x for x in r if x['level'] != 'error'],
                reframed=[dict(shot=s['id'], **s['fixed']) for s in S if s.get('fixed')], unsynced=[l['id'] for s in S for l in s['lines'] if not l['synced']])


def dryrun(d, per_frame=None):
    """The whole workflow, stopping just before a film would exist."""
    from . import edit, project, qa, render, sound
    t = time.time()
    S = project.compile_all(d)
    out = Path(d['_dir']) / 'dryrun'
    out.mkdir(exist_ok=True)
    m = sound.mix(d, S, out / 'sound')
    st = render.still(d, S, [(S[len(S) // 2]['id'], .5)], out)[0]
    per = per_frame or st['took'] * 7.5                                       # a full-size frame against the draft still just timed
    r = dict(quality=quality(d, S), sound=m | qa.sound(out / 'sound' / 'soundtrack.wav'), still=st, export_settings_tested=edit.test_encoder(d, S, st['file']), subtitles=edit.srt(S, out / 'subtitles.srt'),
             estimate={k: render.estimate(S, d.get('fps', 24), h, round(per * f, 1)) for k, h, f in (('fast, every 2nd frame', 2, .4), ('standard, every 2nd frame', 2, 1.), ('standard, every frame', 1, 1.))},
             video_created=False, approved=render.approved(d), took=round(time.time() - t, 1))
    render.save(out / 'report.json', r)
    return r


def options():
    from . import acting, camera, perform, project, props, sound, voice, worlds
    return dict(places={k: list(worlds.make(k).anchors) for k in worlds.PLACES}, times=worlds.TIMES, weather=worlds.WEATHER, moods=list(sound.MOOD), props={k: v['grip'] for k, v in props.P.items()}, actions=perform.Actor.ACTIONS,
                emotions=list(acting.EMOTIONS), shot_sizes=list(camera.SIZES), camera_moves=camera.MOVES, sounds=list(sound.SFX), hair=project.HAIR, hats=project.HATS, face=project.FACE, tops=project.TOPS, bottoms=project.BOTTOMS,
                shoes=project.SHOES, cloths=project.CLOTHS, patterns=project.PATTERNS, free_voices=voice.VOICES, formats=list(project.FORMATS))


if __name__ == '__main__':
    sys.exit(main())
