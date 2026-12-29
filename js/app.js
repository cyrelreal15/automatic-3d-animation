import { Stage, filmLength, locate, drawOverlay, overlayKey } from './stage.js';
import { exportFilm, recordFilm, canExport } from './export.js';
import { directScript, claudePrompt, castFromName, readTime } from './script.js';
import * as D from './data.js';
import * as store from './store.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) n[k] = v; else if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v); } n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false)); return n; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const status = $('#status'); let sTimer;
function say(text, ms = 2600) { status.textContent = text; status.className = ''; clearTimeout(sTimer); if (ms) sTimer = setTimeout(() => { status.className = 'off'; }, ms); }

let film, stage, time = 0, playing = false, tab = 'story', who = null, place = 'start', dirty = true, busy = false, overKey = '';
const past = [], future = []; let snap = '';
const voices = new Map(); // id → { buffer, env }
let ac = null, live = [];

/* ---------- film state ---------- */
const L = () => locate(film, time);
const shot = () => L().shot;
const startOf = (i) => film.shots.slice(0, i).reduce((s, x) => s + x.dur, 0);
let saveT, histT;
function changed({ ui = true, thumbs = true } = {}) {
  dirty = true; overKey = ''; time = Math.min(time, filmLength(film) - 0.01);
  clearTimeout(histT); histT = setTimeout(commit, 350); if (thumbs) stale.add(shot().id); if (ui) draw(); else clock();
}
function commit() {
  clearTimeout(histT); const now = JSON.stringify(film); if (now === snap) return; if (snap) { past.push(snap); if (past.length > 60) past.shift(); } snap = now; future.length = 0; buttons();
  clearTimeout(saveT); saveT = setTimeout(save, 400);
}
function save() { clearTimeout(saveT); if (film && !store.saveFilm(film)) say('Storage is full. Use Save project file in the menu.', 5000); }
function jump(from, to) { commit(); const s = from.pop(); if (!s) return; to.push(snap); snap = s; film = JSON.parse(s); film.shots.forEach((x) => stale.add(x.id)); time = Math.min(time, filmLength(film) - 0.01); dirty = true; overKey = ''; fit(); draw(); buttons(); save(); loadVoices(); }
function buttons() { $('#undo').disabled = !past.length; $('#redo').disabled = !future.length; }
function setFilm(p, msg) { pause(); film = p; time = 0; who = null; stale.clear(); thumbs.clear(); film.shots.forEach((s) => stale.add(s.id)); fit(); overKey = ''; dirty = true; commit(); draw(); loadVoices(); if (msg) say(msg); }

/* ---------- voices ---------- */
const audio = () => (ac ||= new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 }));
async function decode(id, blob) {
  const buffer = await audio().decodeAudioData(await blob.arrayBuffer()), d = buffer.getChannelData(0), n = Math.ceil(buffer.duration * D.FPS), step = buffer.sampleRate / D.FPS, env = new Float32Array(n); let top = 0.001;
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.floor(i * step); j < Math.min(d.length, (i + 1) * step); j += 4) { s += d[j] * d[j]; c++; } env[i] = Math.sqrt(s / Math.max(1, c)); top = Math.max(top, env[i]); }
  for (let i = 0; i < n; i++) env[i] = Math.min(0.95, env[i] / top * 1.35); voices.set(id, { buffer, env }); return buffer;
}
async function loadVoices() { for (const s of film.shots) if (s.voice && !voices.has(s.voice)) { try { const b = await store.getVoice(s.voice); if (b) { await decode(s.voice, b); dirty = true; } } catch { /* voice missing on this phone */ } } if (tab === 'words') drawPanel(); }
function voiceAt(t) { const l = locate(film, t), v = voices.get(l.shot.voice); if (!v) return null; const f = l.local * D.FPS, i = Math.floor(f), a = v.env[i] || 0, b = v.env[i + 1] || 0; const e = a + (b - a) * (f - i); return e < 0.1 ? 0 : e; }
function hush() { for (const n of live) { try { n.stop(); } catch { /* already stopped */ } } live = []; }
function speak() {
  hush(); if (!film.shots.some((s) => voices.has(s.voice))) return; const a = audio(); a.resume(); let t = 0;
  for (const s of film.shots) { const b = voices.get(s.voice)?.buffer; if (b && t + s.dur > time) { const off = Math.max(0, time - t); if (off < b.duration) { const n = a.createBufferSource(); n.buffer = b; n.connect(a.destination); n.start(a.currentTime + Math.max(0, t - time), off, s.dur - off); live.push(n); } } t += s.dur; }
}

/* ---------- playback ---------- */
function play() { if (time >= filmLength(film) - 0.05) time = 0; playing = true; last = 0; document.body.classList.add('playing'); $('#play').setAttribute('aria-label', 'Pause'); $('#hint').hidden = true; speak(); }
function pause() { playing = false; hush(); document.body.classList.remove('playing'); $('#play').setAttribute('aria-label', 'Play'); dirty = true; if (film) hint(); }
function seek(t, ui = true) { const before = film && shot().id; time = Math.max(0, Math.min(filmLength(film) - 0.01, t)); dirty = true; if (playing) speak(); clock(); if (shot().id !== before && ui) { who = null; draw(); } }
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function clock() { const n = filmLength(film); $('#seek').max = n; $('#seek').value = time; $('#clock').textContent = `${mmss(time)} / ${mmss(n)}`; }

/* ---------- preview, with quality that adapts to the phone ---------- */
let box = { w: 1, h: 1 }, q = 1, last = 0, avg = 16.7, slow = 0, good = 0, frames = 0;
function fit() {
  const v = $('#view'), S = D.SIZES[film.aspect], k = Math.min(v.clientWidth / S.w, v.clientHeight / S.h); if (k <= 0) return;
  box = { w: Math.round(S.w * k), h: Math.round(S.h * k) }; const s = $('#screen').style; s.width = box.w + 'px'; s.height = box.h + 'px'; overKey = ''; dirty = true;
}
function adapt(dt) {
  if (dt > 250) return; avg += (dt - avg) * 0.08; frames++; if (frames < 20) return;
  if (avg > 27) { slow++; good = 0; } else if (avg < 19) { good++; slow = 0; } else slow = good = 0;
  if (slow > 24 && (q > 0.5 || stage.shadows)) { if (q > 0.5) q = Math.max(0.5, q * 0.84); else stage.shadows = false; slow = 0; frames = 0; }
  else if (good > 300 && q < 1) { q = Math.min(1, q * 1.1); good = 0; }
}
function paint() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2) * (playing ? q : Math.max(q, 0.85)), w = Math.max(2, Math.round(box.w * dpr)), h = Math.max(2, Math.round(box.h * dpr)); const l = stage.render(film, time, w, h, voiceAt(time)); l.still = !playing; const key = overlayKey(film, l) + box.w + box.h;
  if (key !== overKey) { overKey = key; const o = $('#over'), k = Math.min(window.devicePixelRatio || 1, 2); o.width = Math.round(box.w * k); o.height = Math.round(box.h * k); const c = o.getContext('2d'); c.clearRect(0, 0, o.width, o.height); drawOverlay(c, o.width, o.height, film, l); }
}
let shown = null;
function loop(now) {
  requestAnimationFrame(loop); if (busy || document.hidden) { last = 0; return; }
  if (playing) { const dt = last ? now - last : 16.7; last = now; time += Math.min(dt, 250) / 1000; adapt(dt); if (time >= filmLength(film) - 0.01) { time = filmLength(film) - 0.7; pause(); clock(); } const id = shot().id; if (id !== shown) { shown = id; mark(); if (!document.body.classList.contains('cine') && tab !== 'story') drawPanel(); } clock(); dirty = true; }
  if (dirty) { dirty = false; paint(); } else if (stale.size) thumb();
}

/* ---------- shot strip ---------- */
const stale = new Set(), thumbs = new Map();
function thumb() {
  const id = stale.values().next().value; stale.delete(id); const i = film.shots.findIndex((s) => s.id === id); if (i < 0) return; const s = film.shots[i], S = D.SIZES[film.aspect], h = 116, w = Math.round(h * S.w / S.h);
  stage.render(film, startOf(i) + Math.min(s.dur * 0.6, s.dur - 0.05), w, h); let c = thumbs.get(id); if (!c) thumbs.set(id, (c = el('canvas'))); c.width = w; c.height = h; c.getContext('2d').drawImage(stage.canvas, 0, 0); const slot = $(`#strip [data-id="${id}"]`); if (slot && !slot.contains(c)) slot.prepend(c); dirty = true;
}
function mark() { const id = shot().id; for (const b of $('#strip').children) { const on = b.dataset.id === id; if (b.getAttribute('role')) b.setAttribute('aria-selected', on); if (on) { const p = $('#strip'); p.scrollTo({ left: b.offsetLeft - p.offsetLeft - p.clientWidth / 2 + b.offsetWidth / 2, behavior: 'auto' }); } } }
function drawStrip() {
  const S = D.SIZES[film.aspect], w = Math.round(58 * S.w / S.h) + 6;
  $('#strip').replaceChildren(...film.shots.map((s, i) => { const b = el('button', { role: 'option', 'aria-label': `Shot ${i + 1}, ${D.PLACES[s.place]}, ${s.dur} seconds`, onclick: () => { pause(); seek(startOf(i) + Math.min(0.6, s.dur / 3)); mark(); } }, thumbs.get(s.id) || '', el('span', {}, String(i + 1))); b.dataset.id = s.id; b.style.width = w + 'px'; return b; }),
    el('button', { className: 'add', 'aria-label': 'Add a shot', onclick: addShot }, '+')); mark();
}
function addShot() { const i = L().i, n = clone(shot()); n.id = D.uid('s'); Object.assign(n, { caption: '', speaker: null, voice: null, trans: 'cut' }); film.shots.splice(i + 1, 0, n); time = startOf(i + 1) + 0.3; changed(); stale.add(n.id); say('Shot added. Change anything below.'); }

/* ---------- panels ---------- */
const TABS = { story: 'Story', scene: 'Scene', cast: 'People', camera: 'Camera', words: 'Words' };
const h3 = (t) => el('h3', {}, t);
const chips = (opts, value, pick, slide) => el('div', { className: 'chips' + (slide ? ' slide' : '') }, Object.entries(opts).map(([k, v]) => el('button', { 'aria-pressed': String(k === String(value)), onclick: () => pick(k) }, typeof v === 'string' ? v : v.label)));
const swatches = (list, value, pick, names = 'Color') => el('div', { className: 'chips' }, list.map((c, i) => { const b = el('button', { className: 'sw' + (c ? '' : ' auto'), 'aria-label': c ? `${names} ${i}` : 'Outfit color', 'aria-pressed': String(c === value), onclick: () => pick(c) }); if (c) b.style.background = c; return b; }));
function slider(label, min, max, step, value, unit, set) { const o = el('span', { className: 'val' }, value + unit); return el('div', {}, h3(label), el('div', { className: 'row' }, el('input', { type: 'range', min, max, step, value, 'aria-label': label, oninput: (e) => { const v = Number(e.target.value); o.textContent = v + unit; set(v); changed({ ui: false }); }, onchange: drawStrip }), o)); }
const setS = (k) => (v) => { shot()[k] = v; changed(); };

const PANELS = {
  story() {
    const box = el('textarea', { id: 'script', value: film.script, placeholder: 'Write your story here…', oninput: (e) => { film.script = e.target.value; clearTimeout(histT); histT = setTimeout(commit, 700); } });
    return [h3('Write a story in Tagalog, English or both'), box,
      el('div', { className: 'row gap' }, el('button', { className: 'go', onclick: () => { try { const old = snap; const p = directScript(box.value, film); setFilm(p, `Film ready: ${p.shots.length} shots, ${mmss(filmLength(p))}`); if (old) play(); } catch (e) { say(e.message, 4000); } } }, 'Make film')),
      el('p', {}, 'Name: words = that person speaks. [Beach, sunset, rain] = new place. Other lines are narration, and words like tumakbo, umiyak or hugs become acting. Making the film replaces all shots; Undo brings them back.'),
      el('div', { className: 'row gap' }, el('button', { onclick: askClaude }, 'Write it with Claude'), el('button', { onclick: () => { box.value = film.script = D.SAMPLE_SCRIPT; commit(); } }, 'Use sample story'))];
  },
  scene() {
    const s = shot(), i = L().i, inside = D.INDOOR.has(s.place);
    const all = (keys, msg) => { for (const x of film.shots) if (x !== s && x.place === s.place) { for (const k of keys) x[k] = s[k]; stale.add(x.id); } changed(); say(msg); };
    return [h3('Place'), chips(D.PLACES, s.place, setS('place'), true),
      el('div', { className: 'row gap' }, el('button', { onclick: () => { s.variant = 1 + Math.floor(Math.random() * 999); changed(); } }, 'New look for this place'), film.shots.some((x) => x !== s && x.place === s.place) && el('button', { onclick: () => all(['variant', 'time', 'weather'], 'Same look on all shots here') }, 'Match other shots')),
      h3('Time'), chips(D.TIMES, s.time, setS('time')), !inside && h3('Weather'), !inside && chips(D.WEATHER, s.weather, setS('weather')),
      slider('Shot length', 1, 15, 0.5, s.dur, ' s', (v) => { const l = L(); s.dur = v; time = startOf(l.i) + Math.min(l.local, v - 0.05); }),
      slider('Background crowd', 0, 14, 1, s.extras, '', (v) => { s.extras = v; }), h3('How this shot starts'), chips(D.TRANSITIONS, s.trans, setS('trans')),
      h3('Shot'), el('div', { className: 'row' }, el('button', { disabled: i === 0, onclick: () => move(-1) }, 'Move left'), el('button', { disabled: i === film.shots.length - 1, onclick: () => move(1) }, 'Move right'), el('button', { className: 'danger', disabled: film.shots.length < 2, onclick: () => { film.shots.splice(i, 1); time = startOf(Math.max(0, i - 1)) + 0.3; changed(); say('Shot deleted. Undo brings it back.'); } }, 'Delete'))];
  },
  cast() {
    const s = shot(), here = s.actors.map((a) => [a, film.cast.find((c) => c.id === a.cast)]).filter((x) => x[1]); if (who && !here.some(([a]) => a.cast === who)) who = null; who ||= here[0]?.[0].cast || null;
    const away = film.cast.filter((c) => !s.actors.some((a) => a.cast === c.id)), a = s.actors.find((x) => x.cast === who), c = film.cast.find((x) => x.id === who);
    const enter = (id) => { if (s.actors.length >= 8) return say('A shot holds up to 8 people. Use the crowd slider for more.'); const x = [0, 1, -1, 2, -2, 0.5, -0.5, 1.5].find((v) => !s.actors.some((q) => Math.abs(q.x - v) < 0.45)) ?? 0; s.actors.push(D.makeActor(id, { x, tx: x })); who = id; changed(); };
    const out = [h3('In this shot'), el('div', { className: 'chips' }, here.map(([x, k]) => el('button', { 'aria-pressed': String(x.cast === who), onclick: () => { who = x.cast; place = 'start'; drawPanel(); hint(); } }, k.name)), away.map((k) => el('button', { onclick: () => enter(k.id) }, '+ ' + k.name)), el('button', { onclick: () => { if (film.cast.length >= 24) return say('24 people is the limit.'); const k = castFromName('Person ' + (film.cast.length + 1), film.cast.length); film.cast.push(k); enter(k.id); } }, '+ New person'))];
    if (!a || !c) return [...out, el('p', {}, 'Add someone to this shot to start acting.')];
    const set = (k) => (v) => { a[k] = v; if (k === 'act' && D.TRAVEL.has(v) && Math.hypot(a.tx - a.x, a.tz - a.z) < 0.3) { a.tx = Math.min(4, a.x + 2.4); if (a.tx - a.x < 1) a.tx = a.x - 2.4; } changed(); }, look = (k) => (v) => { c[k] = v; film.shots.forEach((x) => x.actors.some((y) => y.cast === c.id) && stale.add(x.id)); changed(); }, go = D.TRAVEL.has(a.act);
    return [...out, h3('Action'), chips(D.ACTIONS, a.act, set('act'), true), h3('Emotion'), chips(D.MOODS, a.mood, set('mood'), true), h3('Holding'), chips(D.PROPS, a.prop, set('prop'), true),
      h3(go ? 'Tap the picture to place them' : 'Tap the picture to move them'), go && chips({ start: 'Starts here', end: 'Ends here' }, place, (v) => { place = v; drawPanel(); hint(); }),
      h3('Facing'), chips({ auto: 'Automatic', 0: 'Front', '-0.8': 'Left', '-1.57': 'Far left', 0.8: 'Right', 1.57: 'Far right', 3.14: 'Back' }, a.face === null ? 'auto' : a.face, (v) => set('face')(v === 'auto' ? null : Number(v)), true),
      h3('Name'), el('input', { className: 'field', id: 'cname', value: c.name, maxLength: 30, 'aria-label': 'Name', oninput: (e) => { c.name = e.target.value || 'Person'; changed({ ui: false, thumbs: false }); }, onchange: () => drawPanel() }),
      h3('Outfit'), chips(D.OUTFITS, c.outfit, look('outfit'), true), h3('Outfit in this shot only'), chips({ same: 'Same', ...D.OUTFITS }, a.wear || 'same', (v) => set('wear')(v === 'same' ? null : v), true), h3('Outfit color'), swatches(D.TOPS, c.top, look('top')), h3('Skin'), swatches(D.SKIN, c.skin, look('skin'), 'Skin'),
      h3('Hair'), chips(D.HAIR, c.hair, look('hair'), true), el('div', { style: 'height:8px' }), swatches(D.HAIRC, c.hairColor, look('hairColor'), 'Hair color'), slider('Height', 0.55, 1.15, 0.05, c.size, '×', (v) => { c.size = v; }),
      el('div', { className: 'row gap' }, el('button', { onclick: () => { s.actors = s.actors.filter((x) => x !== a); if (s.speaker === c.id) s.speaker = null; if (s.cam.focus === c.id) s.cam.focus = 'all'; who = null; changed(); } }, 'Remove from shot'), el('button', { className: 'danger', onclick: () => { film.cast = film.cast.filter((x) => x !== c); for (const x of film.shots) { x.actors = x.actors.filter((y) => y.cast !== c.id); if (x.speaker === c.id) x.speaker = null; if (x.cam.focus === c.id) x.cam.focus = 'all'; stale.add(x.id); } who = null; changed(); say(`${c.name} deleted. Undo brings them back.`); } }, 'Delete person'))];
  },
  camera() {
    const s = shot(), types = { ...D.CAMERAS }; if (!s.cam.free) delete types.free;
    return [h3('Camera move'), chips(types, s.cam.type, (v) => { s.cam.type = v; changed(); }), el('p', {}, 'Or drag the picture to turn, pinch to zoom, and move two fingers to slide. That angle is kept for this shot.'),
      h3('Look at'), chips({ all: 'Everyone', ...Object.fromEntries(s.actors.map((a) => [a.cast, film.cast.find((c) => c.id === a.cast)?.name || '?'])) }, s.cam.focus, (v) => { s.cam.focus = v; changed(); }), h3('Handheld'), chips({ false: 'Steady', true: 'Handheld shake' }, s.cam.shake, (v) => { s.cam.shake = v === 'true'; changed(); })];
  },
  words() {
    const s = shot(), v = voices.get(s.voice), file = el('input', { type: 'file', accept: 'audio/*', hidden: true, onchange: async () => { const f = file.files[0]; if (!f) return; const target = s; say('Reading voice…', 0); try { const id = D.uid('v'), b = await decode(id, f); try { await store.putVoice(id, f); } catch { say('Voice works now, but this phone could not save it for later.', 4500); } target.voice = id; target.dur = Math.min(60, Math.max(1, Math.ceil((b.duration + 0.35) * 2) / 2)); changed(); say(`Voice added. Shot is now ${target.dur} s.`); } catch { say('That sound file could not be opened. Try MP3 or WAV.', 4000); } } });
    return [h3('Who speaks'), chips({ none: 'Narrator', ...Object.fromEntries(s.actors.map((a) => [a.cast, film.cast.find((c) => c.id === a.cast)?.name || '?'])) }, s.speaker || 'none', (k) => { s.speaker = k === 'none' ? null : k; const a = s.actors.find((x) => x.cast === k); if (a?.act === 'idle') a.act = 'talk'; changed(); }),
      h3('Line'), el('textarea', { id: 'line', value: s.caption, maxLength: 600, placeholder: 'What is said in this shot', oninput: (e) => { s.caption = e.target.value; changed({ ui: false, thumbs: false }); } }),
      el('div', { className: 'row gap' }, el('button', { onclick: () => { s.dur = readTime(s.caption); changed(); say(`Shot is now ${s.dur} s`); } }, 'Fit length to line'), el('button', { onclick: () => file.click() }, s.voice ? 'Change voice' : 'Add voice file')), file,
      s.voice && el('div', { className: 'row gap' }, el('span', {}, v ? `Voice: ${v.buffer.duration.toFixed(1)} s` : 'Voice is not on this phone'), el('button', { className: 'danger', onclick: () => { s.voice = null; changed(); } }, 'Remove voice')),
      el('p', {}, 'Add an ElevenLabs file here and the mouth follows the real voice. It is included in the exported film.'), h3('Captions on the film'), chips({ true: 'On', false: 'Off (clean version)' }, film.captions, (k) => { film.captions = k === 'true'; changed(); })];
  },
};
function drawPanel() { const p = $('#panel'), same = p.dataset.tab === tab + shot().id, y = p.scrollTop, xs = [...p.querySelectorAll('.slide')].map((n) => n.scrollLeft); p.replaceChildren(...PANELS[tab]().flat().filter(Boolean)); p.dataset.tab = tab + shot().id; p.scrollTop = same ? y : 0; [...p.querySelectorAll('.slide')].forEach((n, i) => { if (same && xs.length) n.scrollLeft = xs[i] || 0; else { const on = n.querySelector('[aria-pressed=true]'); if (on) n.scrollLeft = on.offsetLeft - n.offsetLeft - 60; } }); }
function draw() { if (document.activeElement !== $('#title')) $('#title').value = film.title; $('#tabs').replaceChildren(...Object.entries(TABS).map(([k, v]) => el('button', { 'aria-selected': String(k === tab), onclick: () => { tab = k; if (k !== 'story' && playing) pause(); draw(); } }, v))); drawStrip(); drawPanel(); clock(); hint(); }
function hint() { const h = $('#hint'), a = shot().actors.find((x) => x.cast === who); h.hidden = playing || !((tab === 'cast' && a) || tab === 'camera'); h.textContent = tab === 'camera' ? 'Drag to turn, pinch to zoom' : a && D.TRAVEL.has(a.act) ? (place === 'start' ? 'Tap where they start' : 'Tap where they end') : 'Tap the ground to move them'; }
function move(d) { const i = L().i, [s] = film.shots.splice(i, 1); film.shots.splice(i + d, 0, s); time = startOf(i + d) + 0.3; changed(); }

/* ---------- touch on the picture ---------- */
const fingers = new Map(); let gesture = null;
function grip() { const p = [...fingers.values()]; return p.length < 2 ? { x: p[0].x, y: p[0].y, d: 0 } : { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) }; }
function touch() {
  const s = $('#screen');
  s.onpointerdown = (e) => { s.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 1) gesture = { moved: 0 }; Object.assign(gesture || (gesture = { moved: 0 }), grip()); };
  s.onpointermove = (e) => {
    if (!fingers.has(e.pointerId) || !gesture) return; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); const g = grip(), dx = g.x - gesture.x, dy = g.y - gesture.y; gesture.moved += Math.hypot(dx, dy) + Math.abs(g.d - gesture.d);
    if (tab === 'camera' && !playing && gesture.moved > 6) {
      const sh = shot(), cam = sh.cam; if (cam.type !== 'free') { cam.free = { pos: stage.P.toArray(), target: stage.T.toArray() }; cam.type = 'free'; }
      const { pos: p, target: t } = cam.free, o = p.map((v, i) => v - t[i]); let r = Math.hypot(...o), yaw = Math.atan2(o[0], o[2]), el = Math.asin(o[1] / r);
      if (fingers.size > 1) { if (gesture.d && g.d) r = Math.max(0.7, Math.min(24, r * gesture.d / g.d)); const k = r * 0.58 / box.h, c = Math.cos(yaw), n = Math.sin(yaw); t[0] = Math.max(-6, Math.min(6, t[0] - dx * k * c)); t[2] = Math.max(-4, Math.min(5, t[2] + dx * k * n)); t[1] = Math.max(0, Math.min(5, t[1] + dy * k)); }
      else { yaw -= dx * 0.008; el = Math.max(-0.25, Math.min(1.4, el + dy * 0.006)); }
      p[0] = t[0] + r * Math.cos(el) * Math.sin(yaw); p[1] = Math.max(0.15, t[1] + r * Math.sin(el)); p[2] = t[2] + r * Math.cos(el) * Math.cos(yaw); dirty = true; gesture.cam = true;
    } else if (tab === 'cast' && !playing && who && gesture.moved > 10) putAt(e);
    Object.assign(gesture, g);
  };
  const up = (e) => {
    if (!fingers.delete(e.pointerId)) return; if (fingers.size) { Object.assign(gesture, grip()); return; } const g = gesture; gesture = null; if (!g) return; if (g.cam || g.put) { changed(); return; }
    if (g.moved < 10 && e.type === 'pointerup') { if (tab === 'cast' && !playing && who) { if (putAt(e)) changed(); } else if (tab !== 'camera' || playing) playing ? pause() : play(); }
  }; s.onpointerup = up; s.onpointercancel = up;
}
function putAt(e) {
  const r = $('#screen').getBoundingClientRect(), a = shot().actors.find((x) => x.cast === who); if (!a) return false;
  // Use one steady camera for the whole drag, or the view would chase the person.
  const g = gesture; if (g && !g.cam0) g.cam0 = stage.cam.clone(); const cam = stage.cam; if (g?.cam0) stage.cam = g.cam0; const p = stage.pick((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); stage.cam = cam; if (!p) return false;
  if (D.TRAVEL.has(a.act) && place === 'end') { a.tx = p.x; a.tz = p.z; } else { const d = [a.tx - a.x, a.tz - a.z]; a.x = p.x; a.z = p.z; if (!D.TRAVEL.has(a.act)) { a.tx = p.x; a.tz = p.z; } else { a.tx = Math.max(-9, Math.min(9, p.x + d[0])); a.tz = Math.max(-3, Math.min(6, p.z + d[1])); } } if (g) g.put = true; dirty = true; return true;
}

/* ---------- dialogs ---------- */
const dlg = $('#dlg');
function modal(...kids) { dlg.replaceChildren(...kids.flat().filter(Boolean)); if (!dlg.open) dlg.showModal(); }
const closer = (t = 'Close') => el('button', { onclick: () => dlg.close() }, t);
const fileName = (ext) => (film.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'film') + '.' + ext;
function download(blob, name) { const url = URL.createObjectURL(blob), a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }

function settings() {
  const file = el('input', { type: 'file', accept: '.json,application/json,text/plain', hidden: true, onchange: async () => { const f = file.files[0]; if (!f) return; try { openText(await f.text()); } catch (e) { say(e.message, 4000); } } });
  modal(el('h2', {}, 'Film settings'), h3('Shape'), chips(Object.fromEntries(Object.entries(D.SIZES).map(([k, v]) => [k, `${v.label} ${k}`])), film.aspect, (k) => { film.aspect = k; film.shots.forEach((s) => stale.add(s.id)); thumbs.clear(); fit(); changed(); settings(); }), h3('Cinema bars'), chips({ false: 'Off', true: 'On' }, film.bars, (k) => { film.bars = k === 'true'; changed(); settings(); }),
    h3('Cinema studio'), el('div', { className: 'stack' }, el('button', { onclick: () => { location.href = 'studio.html'; } }, 'Open Blender-quality studio')), h3('Files'), el('div', { className: 'stack' }, el('button', { onclick: () => { download(new Blob([JSON.stringify(film, null, 1)], { type: 'application/json' }), fileName('json')); say('Project saved to Downloads'); } }, 'Save project file'), el('button', { onclick: () => file.click() }, 'Open project file'), el('button', { onclick: () => { const p = D.cleanProject({ title: 'New film', aspect: film.aspect, cast: [], shots: [D.makeShot()] }); tab = 'story'; dlg.close(); setFilm(p, 'New film. Undo brings the old one back.'); } }, 'Start a new film'), closer('Done')), el('p', {}, 'Your film saves by itself on this phone. Project files do not include voice recordings.'), file);
}
function openText(text) { const m = text.match(/```(?:json)?\s*([\s\S]*?)```/), body = (m ? m[1] : text).trim(), a = body.indexOf('{'), b = body.lastIndexOf('}'); let raw; try { raw = JSON.parse(body.slice(a, b + 1)); } catch { throw new Error('No film found in that text. Copy the whole answer, from { to }.'); } const p = D.cleanProject(raw); dlg.close(); setFilm(p, `Opened: ${p.shots.length} shots`); }
function askClaude() {
  const idea = el('textarea', { id: 'idea', placeholder: 'Your story idea, for example: isang anak na umuwi matapos ang sampung taon' }), answer = el('textarea', { id: 'answer', placeholder: 'Paste the answer from Claude here' });
  modal(el('h2', {}, 'Write it with Claude'), el('p', {}, '1. Type your idea and copy the request.'), idea, el('div', { className: 'stack' }, el('button', { className: 'go', onclick: async () => { const t = claudePrompt(D, idea.value); try { await navigator.clipboard.writeText(t); say('Copied. Paste it into Claude.'); } catch { idea.value = t; idea.select(); say('Hold the text to copy it.', 4000); } } }, 'Copy request')), el('p', {}, '2. Paste it into a Claude chat. 3. Copy the answer and paste it here.'), answer, el('div', { className: 'stack' }, el('button', { onclick: () => { try { openText(answer.value); } catch (e) { say(e.message, 4500); } } }, 'Make film from answer'), closer('Cancel')));
}
let quality = 1;
function exportDialog() {
  pause(); const S = D.SIZES[film.aspect], opts = { 1: 'Full HD', 0.667: 'Fast HD' }, n = Math.round(filmLength(film) * D.FPS), voiced = film.shots.filter((s) => voices.has(s.voice)).length, lost = film.shots.filter((s) => s.voice && !voices.has(s.voice)).length;
  modal(el('h2', {}, 'Export film'), h3('Quality'), chips(opts, quality, (k) => { quality = Number(k); exportDialog(); }), h3('Captions'), chips({ true: 'On', false: 'Off (clean)' }, film.captions, (k) => { film.captions = k === 'true'; changed(); exportDialog(); }),
    el('p', {}, `${Math.round(S.w * quality / 2) * 2}×${Math.round(S.h * quality / 2) * 2}, ${D.FPS} fps, ${mmss(filmLength(film))} (${n} frames). ${voiced ? `${voiced} voice file${voiced > 1 ? 's' : ''} included.` : 'No sound: add voices and music in CapCut.'} ${lost ? `${lost} voice file${lost > 1 ? 's are' : ' is'} missing on this phone.` : ''} Keep this screen open while it works.`), el('div', { className: 'stack' }, el('button', { className: 'go', onclick: runExport }, 'Make video'), closer('Cancel')));
}
async function runExport() {
  commit(); const ctl = new AbortController(), bar = el('progress', { max: 1, value: 0 }), note = el('p', {}, 'Starting…'), prev = el('canvas', { className: 'prev' }), S = D.SIZES[film.aspect]; prev.height = 360; prev.width = Math.round(360 * S.w / S.h);
  modal(el('h2', {}, 'Making your video'), prev, bar, note, el('div', { className: 'stack' }, el('button', { className: 'danger', onclick: () => ctl.abort() }, 'Stop'))); dlg.oncancel = (e) => e.preventDefault(); busy = true; let k = 0;
  const job = clone(film), opt = { scale: quality, voices, voiceAt, signal: ctl.signal, onProgress: (p, left, out) => { bar.value = p; note.textContent = `${Math.round(p * 100)}%` + (left !== null ? `, about ${left < 60 ? Math.max(1, Math.round(left)) + ' s' : Math.ceil(left / 60) + ' min'} left` : ''); if (k++ % 5 === 0) prev.getContext('2d').drawImage(out, 0, 0, prev.width, prev.height); } };
  try {
    const r = await (canExport() ? exportFilm : recordFilm)(stage, job, opt), name = fileName(r.ext), url = URL.createObjectURL(r.blob), file = new File([r.blob], name, { type: r.blob.type }); window.lastExport = r;
    modal(el('h2', {}, 'Your film is ready'), el('video', { src: url, controls: true, playsInline: true }), el('p', {}, `${r.w}×${r.h} ${r.codec}, ${(r.blob.size / 1e6).toFixed(1)} MB`), r.audio === 'Opus' && el('p', {}, 'If CapCut plays it without sound, add your voice files there.'), el('div', { className: 'stack' }, el('button', { className: 'go', onclick: () => { download(r.blob, name); say('Saved to Downloads'); } }, 'Save video'), navigator.canShare?.({ files: [file] }) && el('button', { onclick: () => navigator.share({ files: [file], title: film.title }).catch(() => {}) }, 'Share or open in CapCut'), closer()));
    dlg.addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
  } catch (e) { if (e.name === 'AbortError') { dlg.close(); say('Export stopped'); } else { console.error(e); modal(el('h2', {}, 'Export did not finish'), el('p', {}, e.message || 'Something went wrong.'), el('p', {}, 'Try Fast HD, or split a long film into parts.'), el('div', { className: 'stack' }, closer())); } }
  finally { busy = false; dlg.oncancel = null; dirty = true; overKey = ''; }
}

/* ---------- start ---------- */
function start() {
  stage = new Stage($('#stage')); let saved = null; try { const s = store.loadFilm(); if (s) saved = D.cleanProject(s); } catch { /* damaged save: start fresh */ }
  film = saved || directScript(D.SAMPLE_SCRIPT, { title: 'Ang Baon ni Mia', aspect: '9:16' }); snap = JSON.stringify(film); film.shots.forEach((s) => stale.add(s.id)); if (!saved) time = 3.3;
  $('#play').onclick = () => (playing ? pause() : play()); $('#reset').onclick = () => { seek(0); mark(); }; $('#seek').oninput = (e) => { pause(); seek(Number(e.target.value)); mark(); }; $('#undo').onclick = () => jump(past, future); $('#redo').onclick = () => jump(future, past); $('#menu').onclick = settings; $('#record').onclick = exportDialog;
  $('#title').oninput = (e) => { film.title = e.target.value.slice(0, 80) || 'Untitled film'; clearTimeout(histT); histT = setTimeout(commit, 600); };
  $('#full').onclick = async () => { const on = document.body.classList.toggle('cine'); try { if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* still fills the page */ } fit(); if (on) play(); };
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('cine'); fit(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (playing) pause(); commit(); save(); } dirty = true; }); window.addEventListener('pagehide', () => { commit(); save(); });
  $('#stage').addEventListener('webglcontextlost', (e) => { e.preventDefault(); pause(); say('Graphics paused by the phone. One moment…', 0); }); $('#stage').addEventListener('webglcontextrestored', () => { dirty = true; say('Back again'); });
  document.addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|BUTTON/.test(e.target.tagName) && !dlg.open) { e.preventDefault(); playing ? pause() : play(); } });
  new ResizeObserver(fit).observe($('#view')); touch(); fit(); draw(); buttons(); loadVoices(); requestAnimationFrame(loop); say('3D Studio ready!');
  window.studio = { get film() { return film; }, get stage() { return stage; }, get quality() { return q; }, setFilm, seek, play, pause, voices, decode, D };
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
try { start(); } catch (e) { console.error(e); say(/WebGL/i.test(e.message) ? 'This browser has 3D graphics turned off. Try Chrome.' : 'ERROR: ' + e.message, 0); }
