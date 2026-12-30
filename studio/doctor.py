"""Honest health check: every tool is really used once. A name in a settings file proves nothing."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def sh(*c, **k):
    return subprocess.run(c, capture_output=True, text=True, timeout=k.pop('timeout', 120), **k)


def t_ffmpeg():
    r = sh('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:d=0.2', '-f', 'lavfi', '-i', 'sine=d=0.2', '-c:v', 'libx264', '-c:a', 'aac', '-f', 'null', '-')
    assert r.returncode == 0, r.stderr[-200:]
    return sh('ffmpeg', '-version').stdout.split()[2] + ', H.264 and AAC encoders work'


def t_ffprobe():
    from .voice import write_wav
    from .qa import probe
    import numpy as np
    with tempfile.TemporaryDirectory() as t:
        write_wav(f'{t}/a.wav', np.sin(np.arange(4800) * .06) * .3, 48000)
        i = probe(f'{t}/a.wav')
    assert abs(float(i['format']['duration']) - .1) < .001, i
    return 'measures a sound file correctly'


def t_blender():
    from . import blend
    import bpy
    from .qa import picture
    blend.reset()
    o = blend.make_obj('b', *blend.box_mesh((0, 0, 0), (1, 1, 1)), [blend.material('m', '#c04030')], None, False)
    blend.lamp('sun', (0, 0, 5), 3, '#ffffff', .1, (1, 1, -1))
    import numpy as np
    from .camera import look
    blend.set_camera(dict(M=np.stack([look(np.array([2.5, -3, 2.]), np.zeros(3))] * 2), lens=[40, 40], focus=[4, 4], fstop=8))
    blend.set_render((160, 90), 24, 'draft')
    with tempfile.TemporaryDirectory() as t:
        blend.render_frame(0, f'{t}/a.png')
        assert Path(f'{t}/a.png').exists()
    return f'{bpy.app.version_string} drew a test picture on {blend.use_gpu()}'


def t_physics():
    import numpy as np
    from . import perform, worlds
    w = worlds.make('park')
    st = dict(actors={'a': dict(pos=np.array([0, -1.]), yaw=0., pose='stand', held={'R': 'b'})}, props={'b': perform.mat4(np.eye(3), np.array([0, 0, 1.]))})
    s = perform.Stage(w, {'a': {}}, st, {'b': 'ball'})
    s.actors['a'].direct(dict(a='drop'))
    r = s.run(2.5, 24)
    z = r['props']['b'][:, 2, 3]
    assert z[2] > .5 and abs(z[-1]) < .01, z[-1]
    return 'a dropped ball falls, bounces and comes to rest on the ground'


def t_voice():
    from . import voice
    if not (voice.HOME / 'kokoro.onnx').exists():
        raise FileNotFoundError('models not downloaded yet: run "studio setup"')
    a, sr, _ = voice.speak('Testing one two three.', {'id': 'af_heart'})
    assert len(a) / sr > .7
    return f'Kokoro spoke {len(a) / sr:.1f}s of English'


def t_lips():
    from . import voice
    if not (voice.HOME / 'rhubarb.zip').exists():
        raise FileNotFoundError('not downloaded yet: run "studio setup"')
    a, sr, _ = voice.speak('My mother bought apples.', {'id': 'af_heart'})
    with tempfile.TemporaryDirectory() as t:
        voice.write_wav(f'{t}/a.wav', a / abs(a).max() * .8, sr)
        c = voice.lipsync(f'{t}/a.wav', 'My mother bought apples.')
    assert len({v for _, v in c}) >= 4, c
    return f'Rhubarb found {len(c)} mouth shapes in a spoken line'


def t_sound():
    from . import sound
    import numpy as np
    m = sound.music(4, 'suspense')
    assert np.isfinite(m).all() and .02 < abs(m).max() < 1.5
    for k, f in sound.SFX.items():
        x = f(3)
        assert np.isfinite(x).all() and abs(x).max() > .01, k
    return f'{len(sound.SFX)} sound effects and {len(sound.MOOD)} music moods made in code'


def t_git():
    r = sh('git', '-C', str(ROOT), 'rev-parse', '--is-inside-work-tree')
    assert r.stdout.strip() == 'true', 'not inside a Git repository (fine when used as a skill)'
    r = sh('git', '-C', str(ROOT), 'ls-remote', 'origin', 'HEAD', timeout=40)
    assert r.returncode == 0, 'the GitHub repository could not be reached'
    return 'GitHub repository answers'


def t_node():
    v = sh('node', '--version').stdout.strip()
    assert v and int(v[1:].split('.')[0]) >= 20, v or 'missing'
    return v


def t_panel():
    p = ROOT / 'vendor' / 'three.module.min.js'
    assert p.exists(), 'three.js is missing from vendor/'
    r = sh('node', '--input-type=module', '-e', f"const T=await import('{p.as_uri()}');const v=new T.Vector3(1,2,3).length();if(Math.abs(v-3.7416573)>1e-5)process.exit(1);console.log(T.REVISION)")
    assert r.returncode == 0, r.stderr[-200:]
    return f'three.js revision {r.stdout.strip()} loads'


def t_mcp():
    import asyncio
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    async def go():
        async with stdio_client(StdioServerParameters(command=sys.executable, args=['-m', 'studio.mcp_server'], cwd=str(ROOT))) as (r, w):
            async with ClientSession(r, w) as s:
                await s.initialize()
                n = len((await s.list_tools()).tools)
                q = await s.call_tool('list_options', {})
                assert not getattr(q, 'is_error', getattr(q, 'isError', False))
                return n
    return f'our own MCP server started, answered a call and offers {asyncio.run(asyncio.wait_for(go(), 60))} tools'


def t_gpu():
    from . import blend
    g = blend.use_gpu()
    assert g != 'CPU', 'no graphics card here; rendering uses the processor and is slow'
    return g


CHECKS = [('Blender', t_blender, True), ('FFmpeg', t_ffmpeg, True), ('FFprobe', t_ffprobe, True), ('Object physics', t_physics, True), ('Free voices (Kokoro)', t_voice, True), ('Lip sync (Rhubarb)', t_lips, True),
          ('Sound and music', t_sound, True), ('Studio MCP server', t_mcp, False), ('Git and GitHub', t_git, False), ('Node.js', t_node, False), ('Phone preview (three.js)', t_panel, False), ('Graphics card', t_gpu, False)]


def run(write=None, log=print):
    out = []
    for n, f, must in CHECKS:
        t = time.time()
        try:
            r = dict(name=n, ok=True, detail=f())
        except Exception as e:                                                # the reason is the result here
            r = dict(name=n, ok=False, detail=(str(e) or type(e).__name__).strip()[:240])
        r.update(required=must, seconds=round(time.time() - t, 1))
        out.append(r)
        log(f'{"ok  " if r["ok"] else "FAIL" if must else "no  "} {n}: {r["detail"]}')
    from .render import now, save
    rep = dict(at=now(), processors=os.cpu_count(), python=sys.version.split()[0], disk_free_gb=shutil.disk_usage('/').free // 2 ** 30, checks=out, ready=all(r['ok'] for r in out if r['required']))
    if write:
        save(write, rep)
    return rep
