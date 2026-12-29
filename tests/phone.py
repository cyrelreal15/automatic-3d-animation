"""Uses the studio like a person on an Android phone, then exports and inspects a real video.
Needs: pip install playwright, Google Chrome, ffmpeg. Run from the project folder."""
import base64, functools, http.server, json, math, os, struct, subprocess, sys, tempfile, threading, wave
from playwright.sync_api import sync_playwright
args = [a for a in sys.argv[1:] if not a.startswith('--')]
VIDEO = '--no-video' not in sys.argv  # --no-video skips the export test, so no film is made
OUT = args[0] if args else tempfile.mkdtemp()
os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=os.getcwd()))
threading.Thread(target=srv.serve_forever, daemon=True).start()
errors = []
def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info); errors.extend([] if ok else [name])
wav = os.path.join(OUT, 'voice.wav')
with wave.open(wav, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000)
    w.writeframes(b''.join(struct.pack('<h', int(9000 * math.sin(i * .03) * (math.sin(i / 48000 * 14) > 0))) for i in range(48000 * 2)))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 412, 'height': 839}, device_scale_factor=2.6, is_mobile=True, has_touch=True, accept_downloads=True)
    g = ctx.new_page(); g.on('pageerror', lambda e: check('no page errors', False, str(e)))
    g.on('console', lambda m: check('no console errors', False, m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    g.goto(f'http://127.0.0.1:{srv.server_port}/'); g.wait_for_function('window.studio', timeout=30000); g.wait_for_timeout(2500)
    shot = lambda n: g.screenshot(path=os.path.join(OUT, n + '.png'))
    shot('1-story'); check('nothing wider than the screen', g.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    n = lambda e: g.evaluate(e)
    for i, t in enumerate(['Scene', 'People', 'Camera', 'Words']):
        g.locator('#tabs button', has_text=t).tap(); g.wait_for_timeout(700); shot(f'{i+2}-{t.lower()}')
        small = n("[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&(b.offsetHeight<40||b.offsetWidth<32)).map(b=>b.textContent||b.ariaLabel)"); check(f'{t}: buttons big enough to tap', not small, small)
    g.locator('#strip button').nth(1).tap(); g.locator('#tabs button', has_text='Scene').tap(); g.locator('#panel button', has_text='Beach').tap(); check('place changes', n('studio.film.shots[1].place') == 'beach')
    g.locator('#panel button', has_text='Rain').tap(); g.wait_for_timeout(600); g.locator('#undo').tap(); check('undo', n('studio.film.shots[1].weather') == 'clear'); g.locator('#redo').tap(); check('redo', n('studio.film.shots[1].weather') == 'rain')
    g.locator('#tabs button', has_text='People').tap(); before = n('studio.film.shots[1].actors[0].x'); r = g.locator('#screen').bounding_box(); g.touchscreen.tap(r['x'] + r['width'] * .3, r['y'] + r['height'] * .8); g.wait_for_timeout(400); check('tap the ground moves a person', n('studio.film.shots[1].actors[0].x') != before)
    g.locator('#panel button', has_text='Run').first.tap(); check('run gets a destination', n('Math.abs(studio.film.shots[1].actors[0].tx-studio.film.shots[1].actors[0].x)>1'))
    g.locator('#tabs button', has_text='Camera').tap(); c = ctx.new_cdp_session(g); cx, cy = r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
    c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': cx, 'y': cy}]})
    for k in range(8): c.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': cx + k * 6, 'y': cy + k * 3}]})
    c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); g.wait_for_timeout(300); check('dragging sets my own camera angle', n('studio.film.shots[1].cam.type') == 'free')
    g.locator('#tabs button', has_text='Words').tap(); g.locator('#panel input[type=file]').set_input_files(wav); g.wait_for_function('studio.film.shots[1].voice'); check('voice file sets shot length', n('studio.film.shots[1].dur') == 2.5, n('studio.film.shots[1].dur'))
    g.locator('#play').tap(); g.wait_for_timeout(2500); check('plays', n('+document.querySelector("#seek").value') > 5); g.locator('#play').tap()
    g.wait_for_timeout(900); saved = n('JSON.stringify(studio.film)'); g.reload(); g.wait_for_function('window.studio'); g.wait_for_timeout(1200); check('film survives closing the app', n('JSON.stringify(studio.film)') == saved); check('voice survives too', n('studio.voices.size') == 1)
    # Claude answer pasted with chatter around it
    g.locator('#tabs button', has_text='Story').tap(); g.locator('button', has_text='Write it with Claude').tap(); g.locator('#answer').fill('Here it is!\n```json\n{"title":"Test","cast":[{"id":"a","name":"Ana","outfit":"dress"}],"shots":[{"place":"beach","dur":2,"actors":[{"cast":"a","act":"walk","x":-1,"tx":1}]}]}\n```\nEnjoy'); g.locator('button', has_text='Make film from answer').tap(); check('Claude answer opens', n('studio.film.title') == 'Test')
    g.locator('#undo').tap(); check('and can be undone', n('JSON.stringify(studio.film)') == saved)
    # Real export: two shots, one with the voice
    if not VIDEO:
        check('this phone browser can encode H.264', n("VideoEncoder.isConfigSupported({codec:'avc1.640028',width:1080,height:1920,framerate:30}).then(r=>r.supported)"))
        g.set_viewport_size({'width': 839, 'height': 412}); g.wait_for_timeout(900); shot('8-landscape')
        c = ctx.new_page(); c.on('pageerror', lambda e: check('cinema page has no errors', False, str(e))); c.goto(f'http://127.0.0.1:{srv.server_port}/studio.html'); c.wait_for_function("!document.querySelector('#play').disabled", timeout=60000)
        check('cinema page: preview starts', 'scene' in c.locator('#status').inner_text(), c.locator('#status').inner_text()); check('cinema page: nothing wider than the screen', c.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        c.goto(f'http://127.0.0.1:{srv.server_port}/classic.html'); check('original page is still served', '3D ANIMATION STUDIO' in c.content())
        b.close(); print('\nPictures:', OUT); sys.exit(bool(errors))
    n('(()=>{const f=JSON.parse(JSON.stringify(studio.film));f.shots=f.shots.slice(1,3);studio.setFilm(f)})()'); g.wait_for_timeout(500); g.locator('#record').tap(); shot('6-export'); g.locator('dialog button', has_text='Make video').tap(); g.wait_for_function("document.querySelector('dialog h2').textContent!=='Making your video'", timeout=900000); shot('7-done')
    head = g.locator('dialog h2').inner_text(); check('export finishes', head == 'Your film is ready', g.locator('dialog').inner_text()[:200])
    with g.expect_download() as d: g.locator('dialog button', has_text='Save video').tap()
    f = os.path.join(OUT, 'film.mp4'); d.value.save_as(f); secs = n('studio.film.shots.reduce((s,x)=>s+x.dur,0)')
    j = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f])); v = next(s for s in j['streams'] if s['codec_type'] == 'video'); a = [s for s in j['streams'] if s['codec_type'] == 'audio']
    check('1080x1920 at 30 fps', (v['width'], v['height'], v['r_frame_rate']) == (1080, 1920, '30/1'), (v['codec_name'], v['width'], v['height'], v['r_frame_rate'])); check('no dropped frames', int(v['nb_read_frames']) == round(secs * 30), v['nb_read_frames']); check('48 kHz voice track', len(a) == 1 and a[0]['sample_rate'] == '48000', a and a[0]['codec_name'])
    check('decodes cleanly', not subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 'null', '-'], capture_output=True, text=True).stderr)
    g.locator('dialog button', has_text='Close').tap(); g.set_viewport_size({'width': 839, 'height': 412}); g.wait_for_timeout(900); shot('8-landscape'); b.close()
print('\nPictures and film:', OUT); sys.exit(bool(errors))
