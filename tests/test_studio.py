"""Fast tests of the parts that decide whether a film is right. No test creates a video file."""
import copy
import json
import subprocess
from pathlib import Path
import numpy as np
import pytest
from studio import acting, camera, edit, perform, project, props, qa, render, sound, story, voice, worlds
from studio.__main__ import quality
from studio.skeleton import V, body, dims, hand_frame, rest_pose, solve, two_bone

ROOT = Path(__file__).resolve().parent.parent
EX = ROOT / 'examples' / 'warm-mug'


def film(do=(), lines=(), cast=None, prop=None, place='park', **shot):
    return dict(title='t', characters={'a': {}, 'b': {'body': {'height': 1.6}}}, scenes=[dict(id='s', place=place, cast=cast or {'a': {'at': [-.8, -1]}, 'b': {'at': [.8, -1]}}, props=prop or {},
                shots=[dict(id='s1', do=list(do), lines=list(lines), **shot)])])


def test_arm_reaches_target_and_keeps_its_length():
    r, t = V(0, 0, 1), V(.3, -.2, .8)
    m, e, miss = two_bone(r, t, .27, .25, V(0, 1, 0))
    assert miss == 0 and np.allclose(e, t) and np.isclose(np.linalg.norm(m - r), .27) and np.isclose(np.linalg.norm(e - m), .25)


def test_every_bone_frame_is_a_true_rotation():
    d = dims()
    R, J, _ = solve(rest_pose(d), d)
    for n, M in R.items():
        assert np.allclose(M.T @ M, np.eye(3), atol=1e-6) and np.isclose(np.linalg.det(M), 1), n


@pytest.mark.parametrize('kind', list(props.P))
def test_every_prop_can_be_held_without_a_gap(kind):
    both = props.P[kind]['grip'] == 'two'
    d = film(prop={'x': dict(kind=kind, held_by='a', hand='B' if both else 'R')}, do=[dict(who='a', a='walk', to=[-2.5, -1.4])])
    r = quality(d)
    assert not [x for x in r['errors'] if x['kind'] in ('bad grip', 'floating object', 'foot sliding')], r['errors']


SAFE = [dict(a='walk', to=[-2, -2]), dict(a='run', to=[-4, -1]), dict(a='turn', yaw=120), dict(a='jump'), dict(a='sit', on='bench1'), dict(a='crouch'), dict(a='fall'), dict(a='dance', dur=2), dict(a='wave'), dict(a='point', to='b'),
        dict(a='nod'), dict(a='shake_head'), dict(a='clap'), dict(a='cross_arms'), dict(a='react'), dict(a='punch', to='b'), dict(a='block'), dict(a='handshake', to='b'), dict(a='hug', to='b'), dict(a='look', to='b'), dict(a='feel', emotion='sad')]


@pytest.mark.parametrize('act', SAFE, ids=lambda a: a['a'])
def test_action_has_no_measured_faults(act):
    r = quality(film(do=[dict(act, who='a')]))
    assert r['ok'], r['errors']


def test_pick_carry_place_keeps_contact_and_ends_on_the_table():
    d = film(place='kitchen', cast={'a': {'at': [-.6, -1.2]}}, prop={'mug': dict(on='table')}, do=[dict(who='a', a='pick_up', prop='mug'), dict(who='a', a='drink'), dict(who='a', a='place', prop='mug', on='table')])
    assert quality(d)['ok']
    s = project.compile_all(d)[0]
    assert abs(s['perf']['props']['mug'][-1, 2, 3] - .74) < .005 and s['perf']['held']['mug'][-1] is None


def test_throw_is_caught():
    d = film(prop={'ball': dict(held_by='a')}, do=[dict(who='a', a='throw', to='b')])
    s = project.compile_all(d)[0]
    assert s['perf']['held']['ball'][-1][0] == 'b' and quality(d)['ok']


def test_state_carries_between_shots():
    d = film(do=[dict(who='a', a='walk', to=[-3, -2])])
    d['scenes'][0]['shots'].append(dict(id='s2', do=[dict(who='a', a='nod')]))
    a, b = project.compile_all(d)
    assert np.linalg.norm(a['perf']['actors']['a']['pel'][-1] - b['perf']['actors']['a']['pel'][0]) < .05


def test_quality_control_catches_planted_faults():
    d = film(prop={'ball': dict(held_by='a')}, lines=[dict(who='a', text='This line has plenty of words in it.')])
    s = project.compile_all(d)[0]
    kinds = lambda: {x['kind'] for x in qa.performance(d, s)}
    assert not kinds() & {'bad grip', 'foot sliding', 'lip sync', 'broken rig'}
    s['perf']['props']['ball'][:, :3, 3] += .3
    assert 'bad grip' in kinds()
    s['perf']['actors']['b']['ball'][:, 0, 0] += np.linspace(0, .2, s['perf']['n'])
    assert 'foot sliding' in kinds()
    for f in s['perf']['actors']['a']['face']:
        for k in [k for k in f if k.startswith('v_')]:
            del f[k]
    assert 'lip sync' in kinds()
    s['perf']['actors']['a']['M'][3, 2, 0, 0] = np.nan
    assert 'broken rig' in kinds()


def test_mistakes_are_explained_in_words():
    d = film(do=[dict(who='zed', a='fly')], lines=[dict(who='a', text='')])
    d['scenes'][0]['place'] = 'moon'
    d['characters']['a']['hair'] = 'purple'
    with pytest.raises(project.ProjectError) as e:
        project.validate(d)
    t = str(e.value)
    assert 'unknown place "moon"' in t and 'unknown hair' in t


@pytest.mark.parametrize('place', list(worlds.PLACES))
def test_every_place_frames_two_people(place):
    d = film(place=place, cast={'a': {'at': [-.6, -1.]}, 'b': {'at': [.6, -1.]}}, lines=[dict(who='a', text='Is somebody there?')])
    s = project.compile_all(d)[0]
    assert not [n for n in s['notes'] if 'leaves the frame' in n], s['notes']
    assert np.allclose(worlds.make(place).shapes[0]['c'], worlds.make(place).shapes[0]['c'])


def test_places_are_identical_each_time():
    assert json.dumps(worlds.make('forest').shapes, default=float) == json.dumps(worlds.make('forest').shapes, default=float)


def test_camera_stays_on_one_side_of_the_conversation():
    d = film(lines=[dict(who='a', text='You were there.')], camera={'size': 'MCU'})
    d['scenes'][0]['shots'].append(dict(id='s2', lines=[dict(who='b', text='I was not.')], camera={'size': 'MCU'}))
    S = project.compile_all(d)
    assert all(s['camera']['M'][0][1, 3] < s['perf']['actors']['a']['head'][0][1] for s in S)


def test_emotions_really_change_the_face_and_body():
    seen = {json.dumps(acting.feel(e, 1.), sort_keys=True) for e in acting.EMOTIONS}
    assert len(seen) == len(acting.EMOTIONS) == 15
    assert acting.read_line('Help! Run, it is following us!')[0] == 'fear'


def test_story_outline_fills_the_time():
    for m in (7, 10, 15, 20):
        assert abs(sum(b['seconds'] for b in story.outline(m)) - m * 60) < 12


def test_lint_flags_a_greeting():
    d = film(lines=[dict(who='a', text='Hello and welcome to my channel.')])
    assert any('greeting' in a['advice'] for a in story.lint(d)['advice'])


def test_subtitles_are_short_and_in_order():
    S = [dict(start=0., lines=[dict(text='word ' * 60, t0=.3, t1=20.)])]
    C = edit.captions(S)
    assert all(len(r) <= 60 for c in C for r in c[2].split('\n')) and all(a[1] <= b[0] + 1e-6 for a, b in zip(C, C[1:])) and abs(C[-1][1] - 20) < 1e-6


def test_no_film_without_approval(tmp_path):
    d = film() | {'_dir': str(tmp_path)}
    for f in (lambda: render.run(d), lambda: edit.assemble(d, [], 'draft', 1, 'x.wav', tmp_path)):
        with pytest.raises(render.NotApproved):
            f()
    assert not list(tmp_path.rglob('*.mp4'))


def test_render_queue_resumes_and_repairs(tmp_path, monkeypatch):
    """Frames only, drawn by a stand-in, to test the queue itself."""
    from PIL import Image
    from studio import blend
    n = [0]

    def fake(i, p):
        n[0] += 1
        Image.fromarray(np.random.default_rng(i).integers(60, 200, (90, 160, 3), 'u1')).save(p) if n[0] != 2 else Image.new('RGB', (160, 90)).save(p)
    monkeypatch.setattr(blend, 'build_shot', lambda *a, **k: None)
    monkeypatch.setattr(blend, 'render_frame', fake)
    d = film(do=[dict(who='a', a='nod')]) | {'_dir': str(tmp_path)}
    render.approve(d, 'test only')
    r = render.run(d, 'draft', 8)
    assert r['finished'] and n[0] == r['total'] + 1                          # one black frame was noticed and redrawn
    assert 'black' in (tmp_path / 'logs' / 'errors.jsonl').read_text()
    next((tmp_path / 'render' / 'draft' / 's1').glob('*.png')).unlink()
    r = render.run(d, 'draft', 8)
    assert r['made'] == 1 and r['finished']
    d['characters']['a']['skin'] = '#aa8866'                                 # changed looks: every frame is stale
    assert render.run(d, 'draft', 8)['made'] == r['total']


def test_export_judge_finds_every_kind_of_fault():
    ok = dict(streams=[dict(codec_type='video', width=1920, height=1080, r_frame_rate='24/1', nb_read_packets='240', pix_fmt='yuv420p'), dict(codec_type='audio', duration='10.0')])
    want = dict(size=(1920, 1080), fps=24, frames=240)
    assert qa.judge(ok, want) == []
    for i, k, v in ((0, 'width', 1280), (0, 'r_frame_rate', '30/1'), (0, 'nb_read_packets', '239'), (1, 'duration', '8.0')):
        b = copy.deepcopy(ok)
        b['streams'][i][k] = v
        assert len(qa.judge(b, want)) == 1, k
    assert 'no sound' in qa.judge(dict(streams=ok['streams'][:1]), want)[0]


def test_flicker_detector():
    assert qa.flicker([.3, .3, .36, .3, .3]) == [2] and qa.flicker(np.linspace(.2, .6, 20)) == []


def test_soundtrack_is_loud_enough_and_never_clips(tmp_path):
    d = film(do=[dict(who='a', a='clap')], lines=[dict(who='a', text='Hello there.')]) | {'_dir': str(tmp_path)}
    m = sound.mix(d, project.compile_all(d), tmp_path / 'sound')
    q = qa.sound(tmp_path / 'sound' / 'soundtrack.wav')
    assert m['missing'] == ['s1_1'] and not q['clipped'] and not q['silent'] and m['true_peak'] < -1 and abs(q['seconds'] - m['seconds']) < .01


def test_changed_words_make_the_old_clip_stale():
    d = project.load(EX)
    assert {x['state'] for x in voice.status(d)} == {'ready'}
    d['scenes'][0]['shots'][0]['lines'][0]['text'] += ' Really.'
    assert 'words changed' in {x['state'] for x in voice.status(d)}


def test_example_is_clean():
    r = quality(project.load(EX))
    assert r['ok'] and not r['unsynced'], r


def test_long_film_compiles():
    d = json.loads((EX / 'project.json').read_text())
    base = d['scenes']
    d['scenes'] = [dict(copy.deepcopy(s), id=f'{s["id"]}{i}') for i in range(18) for s in base]
    for s in d['scenes']:
        for h in s['shots']:
            h['id'] = f'{h["id"]}_{s["id"]}'
    S = project.compile_all(d, only=set())
    assert sum(s['dur'] for s in S) > 600


def test_no_secrets_in_the_repository():
    import re
    pat = re.compile(rb'(ghp_|github_pat_|sk-ant-|sk_[0-9a-f]{40}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)' + rb'[A-Za-z0-9_\-]{8,}')
    for f in subprocess.run(['git', '-C', str(ROOT), 'ls-files', '-co', '--exclude-standard'], capture_output=True, text=True).stdout.split('\n'):
        p = ROOT / f
        if f and p.is_file() and p.stat().st_size < 3e6:
            assert not pat.search(p.read_bytes()), f
