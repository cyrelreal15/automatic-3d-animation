"""Uses the cinematic control panel like a person on an Android phone. GitHub is simulated. Makes no video.
Needs: pip install playwright and Google Chrome. Run from the project folder: python tests/cinema.py [PICTURE_FOLDER]"""
import functools, http.server, json, os, sys, tempfile, threading
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=os.getcwd()))
threading.Thread(target=srv.serve_forever, daemon=True).start()
errors = []
def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info); errors.extend([] if ok else [name])
RUN = lambda i, s, c: {'id': i, 'status': s, 'conclusion': c, 'display_title': f'[render] Film {i}', 'html_url': 'https://github.com/x', 'created_at': '2026-12-29T10:00:00Z'}
JOB = lambda n, c, step=None: {'name': n, 'conclusion': c, 'steps': [{'name': step, 'conclusion': 'failure'}] if step else []}
def github(route):
    u = route.request.url
    if '/jobs' in u: body = {'jobs': [JOB('plan', 'success')] + [JOB(f'film {i}', 'success' if i < 3 else None) for i in range(4)]} if '/runs/1/' in u else {'jobs': [JOB('film 0', 'success'), JOB('film 1', 'failure', 'Draw frames')]}
    elif 'render.yml/runs' in u: body = {'workflow_runs': [RUN(1, 'in_progress', None), RUN(2, 'completed', 'failure'), RUN(3, 'completed', 'success')]}
    elif 'test.yml/runs' in u: body = {'workflow_runs': [RUN(9, 'completed', 'success')]}
    elif u.endswith('render.yml'): body = {'state': 'active'}
    elif 'releases' in u: body = [{'tag_name': 'video-a-1', 'name': 'Film 3', 'published_at': '2026-12-29T10:00:00Z', 'assets': [{'name': 'a.mp4', 'size': 9e6, 'browser_download_url': 'https://github.com/a.mp4'}, {'name': 'a.srt', 'size': 100, 'browser_download_url': 'https://github.com/a.srt'}]}]
    else: body = {'full_name': 'owner/studio', 'private': False}
    route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=json.dumps(body))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = b.new_context(viewport={'width': 412, 'height': 839}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=['clipboard-read', 'clipboard-write'])
    ctx.route('https://api.github.com/**', github)
    g = ctx.new_page(); g.on('pageerror', lambda e: check('no page errors', False, str(e)))
    g.on('console', lambda m: check('no console errors', False, m.text) if m.type == 'error' else None)
    url = f'http://127.0.0.1:{srv.server_port}/studio.html'; n = g.evaluate; story = lambda: g.locator('#story').input_value()
    g.goto(url); g.wait_for_function('window.cinema&&!document.querySelector("#play").disabled', timeout=60000); g.wait_for_timeout(1200)
    tab = lambda t: (g.locator('nav button', has_text=t).tap(), g.wait_for_timeout(500))
    def look(name):
        g.screenshot(path=os.path.join(OUT, f'{name}.png')); check(f'{name}: nothing wider than the screen', n('document.documentElement.scrollWidth<=innerWidth'))
        small = n("[...document.querySelectorAll('button,.btn,select')].filter(b=>b.offsetParent&&(b.offsetHeight<44||b.offsetWidth<44)).map(b=>b.textContent)"); check(f'{name}: everything is big enough to tap', not small, small)
    look('1-script')
    drawn = n("(()=>{const c=document.querySelector('#stage'),d=document.createElement('canvas');d.width=d.height=40;document.querySelector('#seek').dispatchEvent(new Event('input'));const x=d.getContext('2d');x.drawImage(c,0,0,40,40);return new Set(x.getImageData(0,0,40,40).data).size})()"); check('the preview draws a picture', drawn > 20, drawn)
    g.locator('#settings select').nth(0).select_option('wide'); check('shape is written into the script', 'FORMAT: wide' in story() and n('cinema.plan.format') == 'wide')
    g.locator('#settings select').nth(1).select_option('hopeful'); check('music is written into the script', 'MUSIC: hopeful' in story())
    g.locator('#scenes select').nth(2).select_option('castle'); check('a scene moves to another place', n('cinema.plan.scenes[1].place') == 'castle')
    g.locator('#scenes button', has_text='Show').nth(2).tap(); check('Show jumps to the scene', n('cinema.time') > 20)
    tab('Cast'); look('2-cast'); g.locator('#cast .item').nth(1).locator('select').nth(1).select_option('curly'); check('hair changes', n("cinema.plan.looks['Ben'].hair") == 'curly', story().split('\n')[6]); check('other details stay', 'backpack' in story())
    g.locator('#newname').fill('Mia: x,'); g.locator('#addcast').tap(); check('a character is added safely', 'Mia x: woman' in story(), [l for l in story().split('\n') if 'Mia' in l])
    tab('Review'); look('3-review'); check('review gives a score', 0 < int(g.locator('#review .big').inner_text()) <= 100); g.locator('#check').tap(); g.wait_for_function("document.querySelector('#checked').children.length>0&&!document.querySelector('#check').disabled", timeout=60000); check('technical check really runs', 'could not run' not in g.locator('#checked').inner_text(), g.locator('#checked').inner_text()[:90])
    tab('Film'); g.wait_for_timeout(600); look('4-film'); t = g.locator('#jobs').inner_text(); check('progress of the running film', '3 of 4 parts drawn' in t); check('a failure is named', 'film 1 (Draw frames)' in t); check('videos can be opened', g.locator('#videos a').count() == 2); check('time is estimated', 'minutes' in g.locator('#estimate').inner_text(), g.locator('#estimate').inner_text())
    ctx.route('https://github.com/**', lambda r: r.fulfill(status=200, body='github'))
    with ctx.expect_page() as pop: g.locator('#make').tap()
    u = pop.value.url; check('Make the video opens GitHub with the story', 'issues/new' in u and '%5Brender%5D' in u and 'quality%3A%20standard' in u, u[:80]); pop.value.close()
    tab('System'); g.wait_for_timeout(2500); look('5-system'); t = g.locator('#system').inner_text(); check('every system line passes', t.count('Working') >= 2 and 'Switched on' in t and 'Passed' in t, t.replace('\n', ' | ')[:260])
    g.locator('#projects').tap(); g.locator('#ask').tap(); check('an empty topic is refused', 'first' in g.locator('#asked').inner_text()); g.locator('#topic').fill('A lighthouse that blinks for one person'); g.locator('#ask').tap(); g.wait_for_timeout(300); c = n('navigator.clipboard.readText()'); check('the request for Claude is copied', 'lighthouse' in c and '10 minutes' in c and 'English' in c and 'Do not make a video' in c); look('6-projects')
    before = n("JSON.parse(localStorage['studio-projects']).list.length"); g.locator('#blank').tap(); g.locator('#story').fill('TITLE: Two\nCAST\nAna: woman\nSCENE: park, day\nAna: Why me?'); g.wait_for_timeout(1300); check('a new project is separate', n("JSON.parse(localStorage['studio-projects']).list.length") == before + 1)
    g.reload(); g.wait_for_function('window.cinema', timeout=60000); check('work survives closing the page', story().startswith('TITLE: Two')); g.locator('#projects').tap(); d = g.locator('#saved button', has_text='Delete').first; d.tap(); check('delete asks first', n("JSON.parse(localStorage['studio-projects']).list.length") == before + 1); g.locator('#saved button', has_text='Tap again').tap(); check('then deletes one', n("JSON.parse(localStorage['studio-projects']).list.length") == before); tab('Script'); check('the first project is intact', 'castle' in story())
    g.set_viewport_size({'width': 839, 'height': 412}); g.wait_for_timeout(700); look('7-landscape'); ctx.unroute('https://api.github.com/**'); ctx.route('https://api.github.com/**', lambda r: r.fulfill(status=404, headers={'access-control-allow-origin': '*'}, body='{}')); g.on('console', lambda m: None)
    b.close()
print('\nPictures:', OUT); sys.exit(bool(errors))
