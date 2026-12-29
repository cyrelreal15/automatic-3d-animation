// The phone control panel. Everything here either changes the script, reads GitHub's public pages, or opens GitHub,
// where your own sign-in decides what may start. No key or password is ever stored in this page.
import { captionsFor, colourOf, castLines, claudeRequest, readHead, sceneLines, writeCast, writeHead, writeScene } from './cinema-text.js';
import { chunks, filmTime, STEP } from '../engine/estimate.js';
const $ = (s) => document.querySelector(s), node = (tag, text, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), text != null ? { textContent: text } : {}, props); e.append(...kids); return e; };
const host = location.hostname.match(/^(.+)\.github\.io$/), OWNER = host ? host[1] : 'cyrelreal15', REPO = host ? location.pathname.split('/')[1] : 'automatic-3d-animation', WEB = `https://github.com/${OWNER}/${REPO}`, API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, slow = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
let M = {}, view, plan, time = 0, playing = false, last = 0, captions = [], tab = 'story', timer;

// ---- projects, saved on this phone ----
let all = (() => { try { return JSON.parse(store.get('studio-projects')) || null; } catch { return null; } })();
const sample = async () => { try { const r = await fetch('stories/ang-baon-ni-nanay.txt'); return r.ok ? await r.text() : ''; } catch { return ''; } };
if (!all?.list?.length) { const old = store.get('kuwento-story'); all = { open: 'p1', list: [{ id: 'p1', text: old || await sample(), at: Date.now() }] }; }
const cur = () => all.list.find((p) => p.id === all.open) || all.list[0], titleOf = (t) => t.match(/^\s*(?:title|pamagat)\s*:\s*(.+)$/im)?.[1].trim() || t.trim().split('\n')[0]?.slice(0, 40) || 'Empty script';
const save = () => { cur().text = $('#story').value; cur().at = Date.now(); $('#autosave').textContent = store.set('studio-projects', JSON.stringify(all)) ? 'Saved on this phone' : 'This browser is not saving. Copy your script somewhere safe.'; };
function open(id) { all.open = id; $('#story').value = cur().text; time = 0; save(); update(); go('story'); }
function add(text) { const id = `p${Date.now()}`; all.list.unshift({ id, text, at: Date.now() }); open(id); }
function drawProjects() { $('#saved').replaceChildren(...[...all.list].sort((a, b) => b.at - a.at).map((p) => { const del = node('button', 'Delete'); del.onclick = () => { if (del.textContent === 'Delete') { del.textContent = 'Tap again to delete'; return; } all.list = all.list.filter((x) => x !== p); if (!all.list.length) all.list = [{ id: `p${Date.now()}`, text: '', at: Date.now() }]; if (all.open === p.id) { all.open = all.list[0].id; $('#story').value = cur().text; update(); } save(); drawProjects(); }; return node('div', null, { className: 'item' }, node('h3', titleOf(p.text)), node('p', `Changed ${new Date(p.at).toLocaleString()}`, { className: 'soft' }), node('div', null, { className: 'row' }, node('button', p.id === all.open ? 'Open now' : 'Open', { onclick: () => open(p.id) }), del)); })); }
const copy = async (t) => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
$('#ask').onclick = async () => { const topic = $('#topic').value.trim(); if (!topic) { $('#asked').textContent = 'Write what the story is about first.'; $('#topic').focus(); return; } const t = claudeRequest({ topic, minutes: +$('#length').value, language: $('#lang').value, repo: `${OWNER}/${REPO}` }); $('#openclaude').href = `https://claude.ai/new?q=${encodeURIComponent(t)}`; if (await copy(t)) $('#asked').textContent = 'Copied. Open Claude and paste it. When the script is ready, tap "Start with an empty script" and paste the script there.'; else { $('#asked').textContent = 'This browser blocked copying. Tap Open Claude: the request is filled in there.'; } };
$('#blank').onclick = () => { add(''); $('#story').focus(); };

// ---- tabs ----
function go(t) { tab = t; for (const s of document.querySelectorAll('[data-tab]')) s.hidden = s.dataset.tab !== t; for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-selected', b.dataset.go === t); clearTimeout(timer); if (t === 'projects') drawProjects(); if (t === 'review') drawReview(); if (t === 'film') github(); if (t === 'system') system(); scrollTo({ top: 0 }); }
document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => go(b.dataset.go))); $('#projects').onclick = () => go('projects');

// ---- preview ----
function captionAt(t) { const g = captions.find((c) => t >= c.start && t < c.end), box = $('#cap'); box.replaceChildren(); if (!g || !plan.captions) return; for (const w of g.words) box.append(node(t >= w.s && t < w.e ? 'b' : 'span', w.w), ' '); }
function size() { const b = $('#screen').getBoundingClientRect(); if (b.width) view?.resize(Math.round(b.width), Math.round(b.height)); }
function show() { if (!plan?.frames || !view) return; view.draw(time); captionAt(time); $('#seek').value = time; $('#seek').setAttribute('aria-valuetext', `${clock(time)} of ${clock(plan.duration)}`); }
const jump = (t) => { setPlay(false); time = Math.min(plan.duration - 0.05, Math.max(0, t)); show(); };
function tick(now) { if (!playing) return; time += Math.min(0.1, (now - last) / 1000); last = now; if (time >= plan.duration) { time = 0; setPlay(false); } show(); requestAnimationFrame(tick); }
function setPlay(on) { playing = on; $('#play').textContent = on ? 'Pause' : 'Play'; if (on) { last = performance.now(); requestAnimationFrame(tick); } }
$('#play').onclick = () => setPlay(!playing); $('#seek').oninput = (e) => jump(+e.target.value);

// ---- script ----
const set = (text) => { $('#story').value = text; save(); update(); };
const pick = (label, list, value, change) => { const s = node('select'); for (const o of list) { const [v, t] = Array.isArray(o) ? o : [o, o]; s.append(node('option', t, { value: v, selected: v === value })); } if (value && !list.some((o) => (Array.isArray(o) ? o[0] : o) === value)) s.prepend(node('option', value, { value, selected: true })); s.onchange = () => change(s.value); return node('label', label, {}, s); };
function update() {
  if (!M.planStory) return; const src = $('#story').value; plan = M.planStory(src); captions = captionsFor(plan); $('#name').textContent = src.trim() ? plan.title : 'New project'; $('#warn').replaceChildren(...plan.warnings.map((w) => node('li', w)));
  const ready = !!plan.frames; $('#play').disabled = $('#make').disabled = $('#check').disabled = !ready; const V = M.vocabulary(), head = readHead(src);
  $('#settings').replaceChildren(pick('Shape', [['vertical', 'Vertical, Shorts'], ['wide', 'Wide, YouTube'], ['square', 'Square']], plan.format, (v) => set(writeHead($('#story').value, 'FORMAT', v))), pick('Music', [['', 'Choose for me'], 'calm', 'hopeful', 'happy', 'sad', 'tense', 'none'], head.music || '', (v) => set(writeHead($('#story').value, 'MUSIC', v))), pick('Captions', [['on', 'On'], ['off', 'Off']], plan.captions ? 'on' : 'off', (v) => set(writeHead($('#story').value, 'CAPTIONS', v))));
  $('#scenes').replaceChildren(...sceneLines(src).map((s, i) => { const S = plan.scenes[i], P = S && plan.scenes.length === sceneLines(src).length ? S : null; return node('div', null, { className: 'item' }, node('h3', `${i + 1}. ${s.text}`), node('div', null, { className: 'row' }, pick('Place', Object.keys(V.places), P?.place, (v) => set(writeScene($('#story').value, s.at, v, P?.time || 'day'))), pick('Light', V.times, P?.time, (v) => set(writeScene($('#story').value, s.at, P?.place || 'sala', v))), node('button', 'Show', { disabled: !P, onclick: () => jump(P.start + 0.6) }))); }));
  if (!sceneLines(src).length) $('#scenes').append(node('p', 'Scenes appear here when your script has lines that start with SCENE:', { className: 'soft' }));
  drawCast(V); estimate(); if (tab === 'review') drawReview(); if (!ready) { $('#status').textContent = 'Write a line or two to see the preview.'; return; }
  $('#screen').className = plan.format === 'vertical' ? '' : plan.format; time = Math.min(time, plan.duration - 0.1); $('#seek').max = plan.duration; $('#status').textContent = `${clock(plan.duration)}, ${plan.scenes.length} scene${plan.scenes.length > 1 ? 's' : ''}, ${plan.shots.length} shots`;
  if (view) { view.setPlan(plan); size(); show(); }
}
$('#story').oninput = slow(() => { save(); update(); }, 700);
function drawCast(V) {
  const src = $('#story').value, list = castLines(src), L = V.looks; $('#cast').replaceChildren(...list.map((c) => { const k = plan.looks[c.name]; if (!k) return node('p', `${c.name} is not used yet.`, { className: 'soft' }); const change = (o) => set(writeCast($('#story').value, c.at, c.name, { ...c, ...o }, L)), at = plan.scenes.find((s) => s.people[c.name]); return node('div', null, { className: 'item' }, node('h3', c.name), node('p', c.desc, { className: 'soft' }), node('div', null, { className: 'row' }, pick('Who', L.who, c.who || k.kind.replace(/^(old|teen)/, '$1 '), (who) => change({ who })), pick('Hair', L.hair, k.hair, (hair) => change({ hair })), pick('Clothes', L.outfit, k.outfit, (outfit) => change({ outfit })), pick('Main colour', L.colour, colourOf(c.desc, L.colour), (colour) => change({ colour })), node('button', 'Show', { disabled: !at, onclick: () => { const s = plan.shots.find((x) => x.main === c.name && x.cam === 'close') || plan.shots.find((x) => x.main === c.name); jump(s ? (s.start + s.end) / 2 : at.start + 1); } }))); }));
  if (!list.length) $('#cast').append(node('p', 'No characters yet. Add one below.', { className: 'soft' }));
}
$('#addcast').onclick = () => { const n = $('#newname').value.replace(/[:\n(),]/g, '').trim(); if (!n) { $('#newname').focus(); return; } $('#newname').value = ''; set(writeCast($('#story').value, null, n, { who: 'woman', hair: 'long', outfit: 'tshirt', colour: 'teal' }, M.vocabulary().looks)); };

// ---- review ----
function drawReview() {
  if (!plan?.frames) { $('#review').replaceChildren(node('p', 'Write a script first.', { className: 'soft' })); return; } const r = M.review(plan);
  $('#review').replaceChildren(node('p', `${r.score}`, { className: 'big' }), node('p', r.ready ? 'Strong enough to film.' : 'Worth rewriting before you film.', { className: r.ready ? 'good' : 'bad' }), node('p', r.note, { className: 'soft' }), ...r.parts.map((p) => { const bar = node('i'); bar.style.width = `${p.score}%`; const d = node('div', null, { className: 'item' }, node('h3', `${p.name}: ${p.score}`), node('div', null, { className: 'meter' }, bar), node('p', p.why)); if (p.fix) d.append(node('p', p.fix, { className: 'soft' })); if (p.fix && p.at !== null) d.append(node('button', `Go to ${clock(p.at)}`, { onclick: () => jump(p.at + 0.2) })); return d; }));
  if (!r.ready) { const b = node('button', 'Copy the notes for Claude', { className: 'main', onclick: async () => { b.textContent = await copy(`Improve this script using these notes. Keep the format exactly.\n\n${M.reviewText(r)}\n\n${$('#story').value}`) ? 'Copied' : 'This browser blocked copying'; } }); $('#review').append(node('div', null, { className: 'row' }, b)); }
}
$('#check').onclick = async () => { const b = $('#check'), out = $('#checked'); b.disabled = true; b.textContent = 'Checking…'; out.replaceChildren(); await new Promise((r) => setTimeout(r, 30)); try { const { preflight } = await import('../tools/preflight.mjs'), r = preflight(plan); out.replaceChildren(...r.errors.map((e) => node('li', `Must fix: ${e}`, { className: 'bad' })), ...r.warnings.map((w) => node('li', w)), ...(r.errors.length + r.warnings.length ? [] : [node('li', 'No faults found.', { className: 'good' })])); } catch (e) { out.replaceChildren(node('li', `The check could not run: ${e.message}`, { className: 'bad' })); } b.disabled = false; b.textContent = 'Run the check'; };

// ---- film ----
function estimate() { if (!plan?.frames) { $('#estimate').textContent = ''; return; } const q = $('#quality').value, t = filmTime(plan.frames, q), n = chunks(plan.frames, STEP[q]).length; $('#estimate').textContent = `${n} part${n > 1 ? 's' : ''} in the cloud${t ? `, ${t}` : ''}.${plan.duration > 180 && q !== 'long' && q !== 'draft' ? ' For a film this long, the Long quality is several times faster.' : ''}`; const slugged = M.slug(plan.title); $('#upload').href = `${WEB}/upload/main/stories/voices/${slugged}`; $('#lines').replaceChildren(...plan.lines.slice(0, 400).map((l) => node('p', `${l.id}. ${l.who}: ${l.text}`, { className: 'soft' }))); }
$('#quality').onchange = estimate;
$('#make').onclick = async () => {
  save(); const story = $('#story').value.trim(), body = `quality: ${$('#quality').value}\n\n\`\`\`text\n${story.replace(/```/g, '')}\n\`\`\``, base = `${WEB}/issues/new`, title = encodeURIComponent(`[render] ${plan.title}`), url = `${base}?title=${title}&body=${encodeURIComponent(body)}`;
  if (body.length > 60000) { $('#next').textContent = 'This script is too long for one page on GitHub. Save it as a .txt file in the stories folder and use Run workflow.'; return; } if (url.length < 7000) { window.open(url, '_blank', 'noopener'); return; }
  if (await copy(body)) { $('#next').textContent = 'Your story is long, so I copied it. Paste it into the box on the GitHub page, then tap Create.'; window.open(`${base}?title=${title}`, '_blank', 'noopener'); } else $('#next').textContent = 'Your story is too long to send by link, and this browser blocked copying. Save it as a .txt file in the stories folder on GitHub instead.';
};
const ask = async (p) => { const r = await fetch(`${API}${p}`); if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub is limiting requests from this phone. Try again within an hour.' : r.status === 404 ? 'not-found' : `GitHub answered ${r.status}.`); return r.json(); };
async function github() {
  const jobs = $('#jobs'), vids = $('#videos'); clearTimeout(timer); let busy = false;
  try {
    const runs = (await ask('/actions/workflows/render.yml/runs?per_page=6')).workflow_runs || []; jobs.replaceChildren(); let looked = 0;
    for (const r of runs) { const live = r.status !== 'completed', d = node('div', null, { className: 'item' }, node('h3', r.display_title.replace('[render] ', ''))); busy ||= live; if ((live || r.conclusion === 'failure') && looked++ < 3) { const js = (await ask(`/actions/runs/${r.id}/jobs?per_page=100`)).jobs || [], film = js.filter((j) => j.name.startsWith('film')), ok = film.filter((j) => j.conclusion === 'success').length, bad = js.filter((j) => j.conclusion === 'failure'); if (live) { const bar = node('i'); bar.style.width = `${film.length ? (ok / film.length) * 100 : 3}%`; d.append(node('p', film.length ? `${ok} of ${film.length} parts drawn` : r.status === 'queued' ? 'Waiting for a machine' : 'Preparing voices and plan'), node('div', null, { className: 'meter' }, bar)); } if (bad.length) d.append(node('p', `Failed: ${bad.map((j) => `${j.name}${j.steps?.find((s) => s.conclusion === 'failure') ? ` (${j.steps.find((s) => s.conclusion === 'failure').name})` : ''}`).slice(0, 4).join(', ')}. Open it and tap Re-run failed jobs. Finished parts are kept.`, { className: 'bad' })); } else d.append(node('p', live ? 'Working' : r.conclusion === 'success' ? 'Finished' : `Ended: ${r.conclusion}`, { className: 'soft' })); d.append(node('div', null, { className: 'row' }, node('a', live ? 'Watch or cancel' : 'Details', { className: 'btn', href: r.html_url, target: '_blank', rel: 'noopener' }))); jobs.append(d); }
    if (!runs.length) jobs.append(node('p', 'Nothing has been filmed yet.', { className: 'soft' }));
  } catch (e) { jobs.replaceChildren(node('p', e.message === 'not-found' ? 'Filming is not switched on yet. It starts working after the pull request is merged into main.' : e.message.startsWith('GitHub') ? e.message : 'You seem to be offline.', { className: 'soft' })); }
  try { const rel = (await ask('/releases?per_page=12')).filter((r) => r.tag_name.startsWith('video-')); vids.replaceChildren(...rel.map((r) => node('div', null, { className: 'item' }, node('h3', r.name || r.tag_name), node('p', new Date(r.published_at).toLocaleString(), { className: 'soft' }), node('div', null, { className: 'row' }, ...r.assets.filter((a) => /\.(mp4|srt)$/.test(a.name)).map((a) => node('a', `${a.name.endsWith('.srt') ? 'Subtitles' : a.name.endsWith('-clean.mp4') ? 'Clean version' : 'Full video'}${a.name.endsWith('.mp4') ? `, ${Math.max(1, Math.round(a.size / 1e6))} MB` : ''}`, { className: 'btn', href: a.browser_download_url })))))); if (!rel.length) vids.append(node('p', 'No videos yet.', { className: 'soft' })); } catch { vids.replaceChildren(node('p', 'Finished videos could not be loaded.', { className: 'soft' })); }
  if (busy && tab === 'film') timer = setTimeout(github, 180000); // GitHub allows about 60 looks an hour
}
$('#refresh').onclick = github;

// ---- system ----
async function system() {
  const box = $('#system'), line = async (name, fn) => { const p = node('p', 'Testing…', { className: 'soft' }), d = node('div', null, { className: 'item' }, node('h3', name), p); box.append(d); try { p.textContent = await fn(); p.className = 'good'; } catch (e) { p.textContent = e.message === 'not-found' ? 'Not switched on. It needs the pull request merged into main.' : e.message; p.className = 'bad'; } }; box.replaceChildren();
  await line('3D preview', async () => { if (!view) throw new Error('This browser could not start WebGL.'); const t = performance.now(); if (plan?.frames) for (let i = 0; i < 5; i++) { view.draw(time); const c = view.r.getContext(); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, new Uint8Array(4)); } return plan?.frames ? `Working, about ${Math.max(1, Math.round(5000 / Math.max(1, performance.now() - t)))} pictures a second` : 'Working'; });
  await line('Saving on this phone', async () => { if (!store.set('studio-test', '1') || store.get('studio-test') !== '1') throw new Error('This browser does not save. Turn off private browsing.'); return `Working, ${all.list.length} project${all.list.length > 1 ? 's' : ''}`; });
  await line('GitHub', async () => { const r = await ask(''); return `Connected to ${r.full_name}, ${r.private ? 'private' : 'public'}`; });
  await line('Cloud filming', async () => { const r = await ask('/actions/workflows/render.yml'); if (r.state !== 'active') throw new Error('Workflows are paused. Open the Actions tab on GitHub and allow them.'); return 'Switched on'; });
  await line('Last automatic test', async () => { const r = (await ask('/actions/workflows/test.yml/runs?per_page=1')).workflow_runs?.[0]; if (!r) throw new Error('No test has run yet.'); if (r.conclusion && r.conclusion !== 'success') throw new Error(`${r.conclusion} on ${new Date(r.created_at).toLocaleString()}`); return `${r.conclusion ? 'Passed' : 'Running'}, ${new Date(r.created_at).toLocaleString()}`; });
}

// ---- start ----
$('#story').value = cur().text; go('story');
try {
  const [d, s, l, r] = await Promise.all([import('../engine/director.js'), import('../engine/story.js'), import('../engine/look.js'), import('../engine/retention.js')]); M = { ...d, ...r, slug: s.slug, vocabulary: () => ({ ...s.vocabulary(), looks: { who: ['woman', 'man', 'old woman', 'old man', 'teen girl', 'teen boy', 'girl', 'boy'], hair: l.HAIRS, outfit: Object.entries(l.OUTFITS), colour: [['', 'Choose for me'], 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'navy', 'purple', 'pink', 'brown', 'white', 'gray', 'black'] } }) }; update();
  const v = M.vocabulary(); $('#words').append(...[['Places', Object.keys(v.places)], ['Light', v.times], ['Feelings', v.emotions], ['Actions', v.actions], ['Things to hold', v.props], ['Cameras', [...v.cameras, ...v.moves]]].map(([k, a]) => node('p', null, {}, node('b', `${k}: `), a.join(', '))));
  const p = await import('../engine/preview.js'); view = new p.Preview($('#stage')); addEventListener('resize', slow(() => { size(); show(); }, 150)); update(); window.cinema = { get plan() { return plan; }, get time() { return time; } };
} catch (e) { console.error(e); $('#status').textContent = `The preview could not start: ${e.message}. You can still write a script and make a video.`; }
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
