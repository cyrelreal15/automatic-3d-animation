// Phone control panel. Edits project.json on this phone; Claude (or the notebook) does the heavy work.
// It never asks for a password, key or token.
const REPO = 'cyrelreal15/automatic-3d-animation';
const $ = s => document.querySelector(s), main = $('#main');
const el = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) if (v !== undefined) n.startsWith('on') ? e.addEventListener(n.slice(2), v) : n === 'class' ? e.className = v : n in e && n !== 'list' ? e[n] = v : e.setAttribute(n, v);
  e.append(...k.flat().filter(x => x != null && x !== false));
  return e;
};
const get = async f => { const r = await fetch(f, {cache: 'no-store'}); if (!r.ok) throw Error(`${f}: ${r.status}`); return r.json(); };
const slug = (s, used = []) => { let b = (s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '') || 'item').slice(0, 24), n = b, i = 2; while (used.includes(n)) n = b + '_' + i++; return n; };
const nice = s => s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

const blank = () => ({title: 'My new film', language: 'en', format: '16:9', fps: 24, brief: {topic: '', minutes: 10}, music_level: .55, narrator: {voice: {engine: 'kokoro', id: 'bm_fable'}}, characters: {}, scenes: []});
let P = blank(), O, tab = 'home', stop = null;
try { P = JSON.parse(localStorage.getItem('studio.project')) || P; } catch { /* storage can be switched off; the page still works */ }
const save = () => { $('#title').textContent = P.title || 'Animation Studio'; try { localStorage.setItem('studio.project', JSON.stringify(P)); $('#save').textContent = 'Saved on this phone'; } catch { $('#save').textContent = 'Not saved: storage is off'; } };

// ---- form pieces
const field = (name, o, k, more = {}) => { const {parse = x => x, fallback = '', type = 'text', tag = 'input', after, ...rest} = more;
  return el('label', {}, name, el(tag, {type: tag === 'input' ? type : undefined, value: o[k] ?? fallback, oninput: e => { const v = parse(e.target.value); if (v === '' && more.optional) delete o[k]; else o[k] = v; save(); after?.(); }, ...rest})); };
const pick = (name, o, k, list, more = {}) => { const s = el('select', {onchange: e => { if (e.target.value === '') delete o[k]; else o[k] = more.parse ? more.parse(e.target.value) : e.target.value; save(); more.after?.(); }},
    more.auto ? el('option', {value: ''}, more.auto) : null, ...list.map(x => { const [v, t] = Array.isArray(x) ? x : [x, nice(String(x))]; return el('option', {value: v}, t); }));
  s.value = o[k] ?? more.fallback ?? (more.auto ? '' : ''); if (s.selectedIndex < 0) s.selectedIndex = 0; return el('label', {}, name, s); };
const btn = (t, f, c = '') => el('button', {class: c, onclick: f, type: 'button'}, t);
const sheet = (title, ...k) => { const d = $('#dlg'); d.replaceChildren(el('h3', {}, title), el('div', {style: 'height:12px'}), ...k.flat(), btn('Done', () => d.close(), 'go')); d.onclose = () => draw(); d.showModal(); };
const sure = (q, f) => { const d = $('#dlg'); d.onclose = null; d.replaceChildren(el('p', {}, q), el('div', {class: 'row'}, btn('Keep it', () => d.close()), btn('Delete', () => { f(); save(); d.close(); draw(); }, 'bad'))); d.showModal(); };
const move = (l, i, d) => { if (l[i + d]) { [l[i], l[i + d]] = [l[i + d], l[i]]; save(); draw(); } };

// ---- hand-over
const clean = () => { const c = structuredClone(P); return c; };
const text = () => JSON.stringify(clean(), null, 1);
const order = () => `Use the ultimate-3d-animation-producer skill.\nStory: ${P.brief?.topic || P.title}\nLength: ${P.brief?.minutes ?? 10} minutes\nLanguage: ${P.language}\nFormat: ${P.format}\n\nShow me the script, stills and time estimate first. Do not render the film until I say yes.\n\nMy project.json so far:\n${text()}`;
const say = t => { const s = $('#save'); s.textContent = t; };
async function copy(t) { try { await navigator.clipboard.writeText(t); say('Copied'); } catch { const a = el('textarea', {value: t, readOnly: true}); sheet('Copy this text', a); a.select(); } }
async function share() { if (navigator.share) { try { await navigator.share({title: P.title, text: order()}); return; } catch (e) { if (e.name === 'AbortError') return; } } copy(order()); }
function download() { const a = el('a', {href: URL.createObjectURL(new Blob([text()], {type: 'application/json'})), download: 'project.json'}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
function github() { const path = `projects/${slug(P.title).replace(/_/g, '-')}/project.json`, u = `https://github.com/${REPO}/new/main?filename=${encodeURIComponent(path)}`, full = u + '&value=' + encodeURIComponent(JSON.stringify(clean()));
  if (full.length < 7000) open(full, '_blank', 'noopener'); else { copy(text()); open(u, '_blank', 'noopener'); } }
const load = async f => { try { P = {...blank(), ...JSON.parse(await f.text())}; save(); draw(); } catch { sheet('That file is not a project', el('p', {}, 'Choose a project.json made by this studio.')); } };

// ---- how long is it?
const words = s => (s.match(/[\w']+/g) || []).length;
const seconds = () => P.scenes.reduce((a, s) => a + s.shots.reduce((b, h) => b + Math.max(h.dur || 0, 1.2, (h.lines || []).reduce((c, l) => c + words(l.text) / 2.55 + .5, .5) + (h.do?.length && !h.lines?.length ? 1.6 * h.do.length : 0)), 0), 0);
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// ---- pages
const pages = {
  async home() {
    const list = await get('panel/projects.json').catch(() => null);
    return [el('h2', {}, 'Your story'), el('div', {class: 'card'},
        field('What happens?', P.brief ??= {}, 'topic', {tag: 'textarea', placeholder: 'A boy finds a letter that he wrote himself, dated next week'}),
        field('Title', P, 'title'),
        el('div', {class: 'row'}, pick('Length', P.brief, 'minutes', [[1, '1 minute'], [3, '3 minutes'], [7, '7 minutes'], [10, '10 minutes'], [15, '15 minutes'], [20, '20 minutes']], {parse: Number, fallback: 10}),
          pick('Language', P, 'language', [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['it', 'Italian'], ['pt', 'Portuguese'], ['hi', 'Hindi'], ['fil', 'Filipino']]), pick('Shape', P, 'format', [['16:9', 'Wide 16:9'], ['9:16', 'Tall 9:16'], ['1:1', 'Square']])),
        P.language === 'fil' ? el('p', {class: 'note'}, 'There is no free Filipino voice. Use ElevenLabs or your own recording for each character.') : null,
        el('div', {class: 'row'}, btn('Send to Claude', share, 'go'), btn('Copy', () => copy(order()))),
        el('p', {class: 'note'}, 'Claude writes the script, designs the cast and shows you stills. Nothing is rendered until you say yes.')),
      el('h2', {}, 'Keep or move this project'), el('div', {class: 'card row'}, btn('Save to GitHub', github), btn('Download', download),
        el('label', {class: 'btn', style: 'margin:0;color:var(--ink);font-size:16px'}, 'Open a file', el('input', {type: 'file', accept: '.json,application/json', hidden: true, onchange: e => e.target.files[0] && load(e.target.files[0])})),
        btn('Start new', () => sure('Replace the project on this phone with an empty one?', () => P = blank()), 'bad')),
      el('p', {class: 'note'}, 'Your GitHub repository is public, so anything saved there can be read by anyone.'),
      el('h2', {}, 'Projects in the studio'), list ? list.projects.map(p => btn('', () => pages.project(p), 'item')).map((b, i) => { const p = list.projects[i]; b.append(el('span', {}, p.title, el('small', {}, p.problems ? `${p.problems.length} problems to fix` : `${mmss(p.seconds)}, ${p.shots} shots, voices ${p.voices}`)), el('span', {class: p.film?.ok ? 'ok' : 'note'}, p.film?.ok ? 'Film ready' : p.render ? `${Math.round(100 * p.render.done / p.render.total)}%` : p.approved ? 'Approved' : 'Not rendered')); return b; }) : el('p', {class: 'note'}, 'The project list could not be loaded.')];
  },
  project(p) {
    main.replaceChildren(btn('Back', () => draw(), 'quiet'), el('h2', {style: 'margin-top:4px'}, p.title),
      p.stills?.length ? el('div', {class: 'strip'}, p.stills.map(s => el('img', {src: s, alt: nice(s.split('/').pop().replace(/^\d+_|\.jpg$/g, '')), loading: 'lazy'}))) : '',
      el('div', {class: 'card'}, el('ul', {class: 'plain'}, el('li', {}, `Length: ${mmss(p.seconds || 0)} in ${p.scenes || 0} scenes and ${p.shots || 0} shots`), el('li', {}, `Voices ready: ${p.voices || 'none'}`), el('li', {}, p.approved ? 'You approved this film' : 'Waiting for your approval'),
        el('li', {}, 'Rendering: ', p.render ? el('span', {}, `${p.render.done} of ${p.render.total} frames${p.render.minutes_left ? `, about ${Math.round(p.render.minutes_left)} minutes left` : ''}`, el('progress', {value: p.render.done, max: p.render.total})) : 'not started'),
        el('li', {}, 'Export: ', p.film ? (p.film.ok ? 'finished and checked' : `${p.film.issues.length} faults found`) : 'none yet'))),
      p.problems ? el('div', {class: 'card'}, el('h3', {class: 'badt'}, 'To fix'), el('ul', {class: 'plain'}, p.problems.map(x => el('li', {}, x)))) : '',
      p.errors?.length ? el('div', {class: 'card'}, el('h3', {}, 'Error log'), el('ul', {class: 'plain'}, p.errors.map(x => el('li', {}, `${x.where}: ${x.error}. ${nice(x.action)}.`)))) : '',
      el('div', {class: 'row'}, btn('Open in editor', async () => { try { P = {...blank(), ...await get(p.folder + '/project.json')}; save(); go('scenes'); } catch (e) { say(e.message); } }, 'go'), p.previews?.length ? btn('3D preview', () => { pages.want = p.previews[0]; go('preview'); }) : ''));
    scrollTo(0, 0);
  },
  cast() {
    const C = P.characters;
    return [el('h2', {}, 'Characters'), el('p', {class: 'note'}, 'A character keeps exactly these looks in every scene.'),
      Object.entries(C).map(([id, c]) => { const b = btn('', () => person(id), 'item'); const col = v => v?.color; b.append(el('span', {}, c.name || nice(id), el('small', {}, c.about || voiceName(c.voice))), el('span', {}, [c.skin, col(c.hair), col(c.top), col(c.bottom)].filter(Boolean).map(x => el('i', {class: 'swatch', style: `background:${x}`})))); return b; }),
      btn('Add a character', () => { const id = slug('person', Object.keys(C)); C[id] = {name: 'New person', skin: '#f1ece4', hair: {style: 'short', color: '#2a1c14'}, top: {style: 'tshirt', color: '#3f6fa8'}, bottom: {style: 'pants', color: '#2d3748'}, shoes: {style: 'sneakers', color: '#e8e6e1'}, voice: {engine: 'kokoro', id: 'am_michael'}}; save(); person(id); }, 'go'),
      el('h2', {}, 'Sound'), el('div', {class: 'card'}, voice('Narrator voice', P.narrator ??= {}), field('Music level', P, 'music_level', {type: 'range', min: 0, max: 1, step: .05, parse: Number, fallback: .55}))];
  },
  scenes() {
    const ids = P.scenes.map(s => s.id);
    return [el('h2', {}, 'Scenes'), el('p', {class: 'note'}, `About ${mmss(seconds())} so far${P.brief?.minutes ? `, aiming for ${P.brief.minutes} min` : ''}. Claude fills these in from your story; change anything you like.`),
      P.scenes.map((s, i) => el('div', {class: 'card'}, el('div', {class: 'row'}, el('h3', {}, `${i + 1}. ${nice(s.id)}`), btn('↑', () => move(P.scenes, i, -1), 'fit quiet'), btn('↓', () => move(P.scenes, i, 1), 'fit quiet'), btn('Edit', () => scene(s), 'fit')),
        el('p', {class: 'note', style: 'margin:2px 0 8px'}, `${nice(s.place)}, ${s.time || 'day'}, ${s.weather || 'clear'}`),
        el('ul', {class: 'plain'}, s.shots.map((h, j) => el('li', {}, el('div', {class: 'row'}, el('span', {}, (h.lines || []).map(l => `${nice(l.who)}: ${l.text}`).join(' ') || (h.do || []).map(a => `${nice(a.who)} ${nice(a.a).toLowerCase()}`).join(', ') || 'Empty shot'), btn('Edit', () => shot(s, h, j), 'fit quiet'))))),
        btn('Add a shot', () => { const all = P.scenes.flatMap(x => x.shots.map(y => y.id)); const h = {id: slug(`${s.id}_shot`, all), lines: [], do: []}; s.shots.push(h); save(); shot(s, h, s.shots.length - 1); }))),
      btn('Add a scene', () => { const s = {id: slug('scene', ids), place: 'living_room', time: 'day', weather: 'clear', mood: 'neutral', cast: {}, props: {}, shots: []}; P.scenes.push(s); save(); scene(s); }, 'go')];
  },
  async preview() {
    const list = (await get('panel/projects.json').catch(() => ({projects: []}))).projects.flatMap(p => (p.previews || []).map(f => [f, `${p.title}: ${nice(f.split('/').pop().replace('.glb', ''))}`]));
    const c = el('canvas', {ariaLabel: '3D preview; drag to look around'}), info = el('p', {class: 'note', ariaLive: 'polite'}, list.length ? 'Loading the 3D scene…' : 'No previews yet. Ask Claude to export one.');
    const o = {f: pages.want && list.some(l => l[0] === pages.want) ? pages.want : list[0]?.[0]}, play = btn('Pause', () => play.textContent = v.toggle() ? 'Pause' : 'Play'), bar = el('input', {type: 'range', min: 0, max: 1, step: .001, value: 0, ariaLabel: 'Time', oninput: e => v.seek(+e.target.value)});
    const cam = btn('Look around', () => cam.textContent = v.free() ? 'Film camera' : 'Look around');
    let v = {toggle() {}, seek() {}, free() {}, stop() {}, open() {}};
    if (list.length) import('./preview.js').then(async m => { v = m.viewer(c, t => bar.value = t, t => info.textContent = t); stop = () => v.stop(); await v.open(o.f); }).catch(e => info.textContent = `This phone could not show 3D: ${e.message}`);
    return [el('h2', {}, 'Preview'), list.length ? pick('Shot', o, 'f', list, {after: () => v.open(o.f)}) : null, c, bar, el('div', {class: 'row'}, play, cam), info,
      el('p', {class: 'note'}, 'This is a light version for checking acting and camera. The film itself is rendered in Blender with full light, shadow and materials.'), el('a', {class: 'btn', href: 'legacy/index.html'}, 'Open the original stickman page')];
  },
  async system() {
    const s = await get('panel/status.json').catch(() => null);
    return [el('h2', {}, 'Tools'), s ? [el('p', {class: 'note'}, `Each tool was really used in this test on ${new Date(s.at).toLocaleString()}, on a computer with ${s.processors} processors.`),
      el('div', {class: 'card'}, el('ul', {class: 'plain'}, s.checks.map(c => el('li', {}, el('span', {class: c.ok ? 'ok' : c.required ? 'badt' : 'note'}, c.ok ? 'Works: ' : c.required ? 'Broken: ' : 'Not here: '), c.name, el('small', {style: 'display:block;color:var(--dim)'}, nice(c.detail))))))] : el('p', {class: 'note'}, 'No test result found.'),
      el('h2', {}, 'Rendering a long film'), el('div', {class: 'card'}, el('p', {style: 'margin-top:0'}, "Claude's own computer has no graphics card, so it suits stills and short films. For 7 minutes or more, use the notebook with a free Google graphics card when one is available."),
        el('a', {class: 'btn go', href: `https://colab.research.google.com/github/${REPO}/blob/main/notebooks/render_on_gpu.ipynb`, target: '_blank', rel: 'noopener'}, 'Open the GPU notebook'), el('p', {class: 'note'}, 'It works once this version is on the main branch. Google does not promise a graphics card, and a session can end early; finished frames are kept in your Drive.'))];
  }
};
const voiceName = v => !v ? 'No voice yet' : v.engine === 'kokoro' ? nice(O.free_voices[v.id] || v.id) : v.engine === 'elevenlabs' ? 'ElevenLabs voice' : 'My own recording';
function voice(name, o) {
  const v = o.voice ??= {engine: 'kokoro', id: 'am_michael'}, box = el('div');
  const show = () => box.replaceChildren(v.engine === 'kokoro' ? pick(name, v, 'id', Object.entries(O.free_voices).map(([a, b]) => [a, nice(b)])) : v.engine === 'elevenlabs' ? field('ElevenLabs voice ID', v, 'id', {placeholder: 'Ask Claude to pick one for you'}) : el('p', {class: 'note'}, 'Attach one sound file per line in the chat with Claude.'), v.engine === 'kokoro' ? field('Speed', v, 'speed', {type: 'range', min: .7, max: 1.3, step: .05, parse: Number, fallback: 1}) : '');
  show();
  return el('div', {}, pick('Voice from', v, 'engine', [['kokoro', 'Free voice'], ['elevenlabs', 'ElevenLabs'], ['recording', 'My own recording']], {after: () => { v.id = v.engine === 'kokoro' ? 'am_michael' : ''; save(); show(); }}), box);
}
function person(id) {
  const c = P.characters[id];
  const piece = (k, name, list) => { if (typeof c[k] !== 'object' || !c[k]) c[k] = {style: c[k] || list[0], color: '#444444'}; const o = c[k]; return el('div', {class: 'row'}, pick(name, o, 'style', list), field('Colour', o, 'color', {type: 'color', fallback: '#444444'}), ['top', 'bottom'].includes(k) ? pick('Pattern', o, 'pattern', O.patterns, {fallback: 'plain'}) : null); };
  c.face ??= []; c.body ??= {};
  sheet(c.name || nice(id), field('Name', c, 'name'), field('Personality', c, 'about', {optional: true}), el('div', {class: 'row'}, field('Skin', c, 'skin', {type: 'color'}), field('Eyes', c, 'eyes', {type: 'color', fallback: '#4a7fa8'})),
    field('Height in metres', c.body, 'height', {type: 'number', min: .8, max: 2.4, step: .05, parse: Number, fallback: 1.75}), piece('hair', 'Hair', O.hair), pick('Hat', c, 'hat', O.hats, {auto: 'No hat'}),
    el('div', {}, O.face.map(f => el('label', {style: 'display:inline-block;margin-right:16px'}, el('input', {type: 'checkbox', checked: c.face.includes(f), onchange: e => { c.face = e.target.checked ? [...c.face, f] : c.face.filter(x => x !== f); save(); }}), nice(f)))),
    piece('top', 'Top', O.tops), piece('bottom', 'Trousers or skirt', O.bottoms), piece('shoes', 'Shoes', O.shoes), voice('Voice', c),
    btn('Delete this character', () => { const used = P.scenes.filter(s => s.cast?.[id]); if (used.length) { sheet('Still in use', el('p', {}, `Take ${c.name} out of ${used.map(s => nice(s.id)).join(', ')} first.`)); } else sure(`Delete ${c.name}?`, () => delete P.characters[id]); }, 'bad'));
}
function scene(s) {
  s.cast ??= {}; s.props ??= {};
  const people = el('div'), things = el('div');
  const spots = () => O.places[s.place] || [];
  const show = () => { people.replaceChildren(el('h3', {}, 'Who is here'), ...Object.keys(P.characters).map(id => { const on = !!s.cast[id], o = s.cast[id] || {}; return el('div', {}, el('label', {style: 'color:var(--ink);font-size:16px;margin:12px 0 6px'}, el('input', {type: 'checkbox', checked: on, onchange: e => { if (e.target.checked) s.cast[id] = {at: [(Object.keys(s.cast).length - .5) * 1.1, -1]}; else delete s.cast[id]; save(); show(); }}), P.characters[id].name || nice(id)),
      on ? el('div', {class: 'row'}, el('label', {}, 'Starts at', (() => { const q = el('select', {onchange: e => { o.at = e.target.value ? e.target.value : [0, -1]; save(); }}, el('option', {value: ''}, 'Middle of the room'), spots().map(x => el('option', {value: x}, nice(x)))); q.value = typeof o.at === 'string' ? o.at : ''; return q; })()), pick('Feeling', o, 'emotion', O.emotions, {fallback: 'neutral'})) : null); }));
    things.replaceChildren(el('h3', {}, 'Things'), ...Object.entries(s.props).map(([k, o]) => el('div', {class: 'row'}, el('span', {}, nice(k)), btn('Remove', () => { delete s.props[k]; save(); show(); }, 'fit quiet'))), addThing()); };
  const addThing = () => { const o = {kind: 'mug', on: spots().find(x => /table|desk|counter|bench/.test(x))}; return el('div', {class: 'row'}, pick('Add', o, 'kind', Object.keys(O.props)), pick('On', o, 'on', spots(), {auto: 'The floor'}), btn('Add', () => { const k = slug(o.kind, Object.keys(s.props)); s.props[k] = o.on ? {kind: o.kind, on: o.on} : {kind: o.kind, at: [.5, -.6]}; save(); show(); }, 'fit')); };
  show();
  sheet(nice(s.id), pick('Place', s, 'place', Object.keys(O.places), {after: () => { for (const c of Object.values(s.cast)) if (typeof c.at === 'string') c.at = [0, -1]; for (const p of Object.values(s.props)) if (p.on) { delete p.on; p.at = [.5, -.6]; } save(); show(); }}), el('div', {class: 'row'}, pick('Time', s, 'time', O.times), pick('Weather', s, 'weather', O.weather)),
    el('div', {class: 'row'}, pick('Light and mood', s, 'mood', O.moods), pick('Music', s, 'music', [...O.moods, 'none'], {auto: 'Same as mood'})), people, el('div', {style: 'height:14px'}), things, btn('Delete this scene', () => sure(`Delete ${nice(s.id)} and its shots?`, () => P.scenes.splice(P.scenes.indexOf(s), 1)), 'bad'));
}
function shot(s, h, i) {
  if (typeof h.camera !== 'object') h.camera = h.camera ? {size: h.camera} : {};
  h.lines ??= []; h.do ??= [];
  const cast = Object.keys(s.cast || {}), box = el('div'), NEED = {pick_up: 'prop', drink: '', place: 'on', walk: 'to', run: 'to', sit: 'on', throw: 'to', handshake: 'to', hug: 'to', punch: 'to', write: 'on', type: 'on', climb: 'on', look: 'to', point: 'to', feel: 'emotion'};
  const targets = k => k === 'prop' ? Object.keys(s.props || {}) : k === 'emotion' ? O.emotions : k === 'on' ? O.places[s.place] : [...cast, ...O.places[s.place], ...Object.keys(s.props || {})];
  const show = () => box.replaceChildren(el('h3', {}, 'Dialogue'), ...h.lines.map((l, j) => el('div', {class: 'card', style: 'padding:10px 0;margin:0'}, el('div', {class: 'row'}, pick('Who', l, 'who', [...cast, 'narrator']), pick('Feeling', l, 'emotion', O.emotions, {auto: 'Read from the words'})), field('Words', l, 'text', {tag: 'textarea'}), btn('Remove line', () => { h.lines.splice(j, 1); save(); show(); }, 'quiet'))),
    btn('Add a line', () => { h.lines.push({who: cast[0] || 'narrator', text: ''}); save(); show(); }), el('h3', {style: 'margin-top:20px'}, 'Actions'),
    ...h.do.map((a, j) => { const k = NEED[a.a]; return el('div', {}, el('div', {class: 'row'}, pick('Who', a, 'who', cast), pick('Does', a, 'a', O.actions, {after: () => { for (const q of ['to', 'on', 'prop', 'emotion']) delete a[q]; const n = NEED[a.a]; if (n) a[n] = targets(n)[0]; save(); show(); }}), k ? pick(k === 'emotion' ? 'Feeling' : 'What or where', a, k, targets(k)) : null), btn('Remove action', () => { h.do.splice(j, 1); save(); show(); }, 'quiet')); }),
    cast.length ? btn('Add an action', () => { h.do.push({who: cast[0], a: 'nod'}); save(); show(); }) : el('p', {class: 'note'}, 'Put someone in the scene first.'));
  show();
  sheet(`Shot ${i + 1}`, el('h3', {}, 'Camera'), el('div', {class: 'row'}, pick('Size', h.camera, 'size', [['EWS', 'Establishing'], ['WS', 'Wide'], ['MS', 'Medium'], ['MCU', 'Medium close'], ['CU', 'Close-up'], ['ECU', 'Extreme close-up'], ['OTS', 'Over the shoulder'], ['TWO', 'Two people']], {auto: 'Director decides'}), pick('Movement', h.camera, 'move', O.camera_moves, {auto: 'Director decides'}), pick('Looking at', h.camera, 'on', cast, {auto: 'Whoever speaks'})), box, el('div', {style: 'height:16px'}),
    btn('Delete this shot', () => sure('Delete this shot?', () => s.shots.splice(s.shots.indexOf(h), 1)), 'bad'));
}

// ---- navigation
const I = {home: 'M3 11l9-7 9 7v9H3zM9 20v-6h6v6', cast: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6', scenes: 'M3 9h18v11H3zM3 9l2-5 16 0-2 5M9 4L7 9M15 4l-2 5', preview: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500', system: 'M4 13h4l2-7 4 13 2-6h4'};
const NAMES = {home: 'Story', cast: 'Cast', scenes: 'Scenes', preview: 'Preview', system: 'System'};
async function draw() {
  stop?.(); stop = null;
  const at = tab;
  for (const b of $('#nav').children) b.ariaCurrent = b.dataset.t === tab ? 'page' : null;
  const k = [await pages[tab]()].flat(3).filter(Boolean);
  if (at === tab) main.replaceChildren(...k);
}
const go = t => { tab = t; draw(); scrollTo(0, 0); };
for (const t in NAMES) { const b = btn('', () => go(t)); b.dataset.t = t; b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${I[t]}"/></svg>${NAMES[t]}`; $('#nav').append(b); }
$('#save').onclick = save;
try { O = await get('panel/options.json'); save(); await draw(); } catch (e) { main.replaceChildren(el('p', {class: 'badt'}, `The studio could not start: ${e.message}. Check your connection and reload.`)); }
