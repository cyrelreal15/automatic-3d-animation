import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';
import * as D from '../js/data.js';
import { directScript, parseLines, claudePrompt } from '../js/script.js';
import { footAt, GAIT, solveIK, Batcher, drawFigure } from '../js/figure.js';
import { buildPlace } from '../js/places.js';
import { filmLength, locate, captionAt, actorAt } from '../js/stage.js';

test('planted feet do not slide', () => {
  for (const g of Object.values(GAIT)) {
    let anchor = null, F = {};
    for (let d = 0; d < 12; d += 0.01) { footAt(g, d, 0, F); if (F.planted) { const world = d + F.z; if (anchor !== null) assert.ok(Math.abs(world - anchor) < 1e-9); anchor = world; } else anchor = null; }
  }
});
test('walking figure keeps its planted ankle still in the world', () => {
  const B = new Batcher(new THREE.Group()), cast = D.makeCast(); let prev = null, checked = 0;
  for (let d = 0.02; d < 3; d += 0.02) { B.begin(); const F = footAt(GAIT.walk, d, 0, {}), J = drawFigure(B, cast, { x: 0, z: d, yaw: 0, t: d, act: 'walk', mood: 'neutral', dist: d, moving: 1, settle: 1 }); if (F.planted) { if (prev !== null) { assert.ok(Math.abs(J.ankL.z - prev) < 0.004, `slid ${J.ankL.z - prev}`); checked++; } prev = J.ankL.z; } else prev = null; }
  assert.ok(checked > 50);
});
test('limbs keep their length', () => {
  const a = new THREE.Vector3(0, 1, 0);
  for (const c of [[0, 0.2, 0], [0.3, 0.4, 0.2], [0, -3, 0], [0, 1, 0]]) { const e = new THREE.Vector3(...c), k = solveIK(a, e, 0.44, 0.44, new THREE.Vector3(0, 0, 1), new THREE.Vector3()); assert.ok(Math.abs(k.distanceTo(a) - 0.44) < 1e-6); assert.ok(Math.abs(k.distanceTo(e) - 0.44) < 1e-6); }
});
test('every action, mood, outfit and prop draws valid numbers', () => {
  const B = new Batcher(new THREE.Group());
  const ok = (o, c = {}) => { B.begin(); drawFigure(B, D.makeCast(c), { x: 0, z: 0, yaw: 0.4, t: 1, act: 'idle', mood: 'neutral', dist: 0.7, moving: 1, settle: 1, seed: 1, ...o }); let n = 0; for (const m of Object.values(B.b)) { n += m.count; for (let i = 0; i < m.count * 16; i++) assert.ok(Number.isFinite(m.instanceMatrix.array[i]), JSON.stringify(o)); } assert.ok(n > 25); };
  for (const act in D.ACTIONS) for (const t of [0, 0.4, 1.3, 2.6, 5]) ok({ act, t });
  for (const mood in D.MOODS) ok({ mood, talk: 0.6 }); for (const prop in D.PROPS) ok({ prop }); for (const outfit in D.OUTFITS) { ok({}, { outfit }); ok({ act: 'sit' }, { outfit, hair: 'curly' }); }
  ok({ act: 'idle', settle: 0.4, from: 'run', dist: 2 });
});
test('feet stay on or above the floor while standing and walking', () => {
  const B = new Batcher(new THREE.Group());
  for (const act of ['idle', 'talk', 'walk', 'run', 'cheer', 'jump', 'dance']) for (let t = 0; t < 3; t += 0.05) { B.begin(); const J = drawFigure(B, D.makeCast(), { x: 0, z: 0, yaw: 0, t, act, mood: 'neutral', dist: t, moving: 1, settle: 1 }); assert.ok(Math.min(J.ankL.y, J.ankR.y) > 0.05, `${act} ${t}`); }
});
test('every place builds and stays light enough for a phone', () => {
  for (const p in D.PLACES) for (const v of [1, 7]) for (const night of [false, true]) { const g = buildPlace(p, v, night); let tris = 0; g.children.forEach((m) => { tris += m.geometry.index.count / 3; for (const x of m.geometry.attributes.position.array) assert.ok(Number.isFinite(x)); }); assert.ok(g.children.length <= 2); assert.ok(tris < 40000, `${p}: ${tris}`); }
});
test('the sample story becomes a complete film', () => {
  const p = directScript(D.SAMPLE_SCRIPT); assert.equal(p.shots.length, 11); assert.deepEqual(p.cast.map((c) => c.name), ['Tatay Ben', 'Mia', 'Leo']);
  const at = (w) => p.shots.find((s) => s.caption.includes(w)); assert.equal(at('gumigising').place, 'bedroom'); assert.equal(at('ulan').weather, 'rain'); assert.equal(at('ulan').actors[0].prop, 'umbrella'); assert.equal(at('basang-basa').actors[1].mood, 'cry'); assert.equal(at('nagtapos').actors[0].wear, 'graduate'); assert.ok(at('Niyakap').actors.every((a) => a.act === 'hug'));
});
test('scripts of many styles are understood', () => {
  assert.equal(parseLines('INT. HOSPITAL - NIGHT\nANA (crying): "Doc?"\nShe waits.').map((x) => x.kind).join(), 'set,say,tell');
  const p = directScript('One rainy night a boy named Carlo ran in the city.\nHis mother hugs him.\nNanay Rosa: Anak!'); assert.equal(p.shots[0].actors[0].act, 'run'); assert.equal(p.shots[1].actors.length, 2);
  assert.throws(() => directScript('  \n ')); assert.ok(directScript('hello').shots.length === 1); assert.ok(directScript('[Beach]\nNarrator: The end.').cast.length === 1);
  const kept = directScript('Mia: Hi', { cast: [D.makeCast({ id: 'k', name: 'Mia', outfit: 'police' })] }); assert.equal(kept.cast[0].outfit, 'police');
});
test('damaged or hostile project files are repaired or refused', () => {
  for (const bad of [null, 5, {}, { shots: 'x' }]) assert.throws(() => D.cleanProject(bad));
  const p = D.cleanProject({ aspect: 'constructor', cast: [{ id: 'a', name: 'A', outfit: '__proto__', size: 'big' }, { id: 'a', name: 'B' }, null], shots: [{ place: 'toString', dur: -4, cam: { type: 'free', focus: 'zz' }, actors: [{ cast: 'A', x: 1e9, act: 'nope' }, { cast: 'ghost' }, 7], speaker: 'b' }, null] });
  assert.equal(p.aspect, '9:16'); assert.equal(p.shots[0].place, 'village'); assert.equal(p.shots[0].dur, 1); assert.equal(p.shots[0].cam.type, 'wide'); assert.equal(p.shots[0].actors.length, 1); assert.equal(p.shots[0].actors[0].x, 9); assert.notEqual(p.cast[0].id, p.cast[1].id); assert.equal(p.shots[0].speaker, p.cast[1].id);
  assert.deepEqual(D.cleanProject(JSON.parse(JSON.stringify(p))), p);
});
test('timing: shots, captions and travel', () => {
  const p = directScript(D.SAMPLE_SCRIPT); let t = 0; p.shots.forEach((s, i) => { assert.equal(locate(p, t + 0.01).i, i); t += s.dur; }); assert.equal(filmLength(p), t); assert.equal(locate(p, t + 99).i, p.shots.length - 1);
  const s = D.makeShot({ caption: Array.from({ length: 40 }, (_, i) => 'word' + i).join(' '), dur: 10 }); const seen = new Set(); for (let x = 0; x < 10; x += 0.1) seen.add(captionAt(s, x)); assert.ok(seen.size >= 3); for (const c of seen) assert.ok(c.length <= 58);
  const a = D.makeActor('x', { act: 'walk', x: -2, tx: 2 }); assert.equal(actorAt(s, a, 0).x, -2); assert.equal(actorAt(s, a, 10).x, 2);
});
test('the Claude request lists every option, and the app works offline', () => {
  const t = claudePrompt(D, 'x'); for (const k of [...Object.keys(D.ACTIONS), ...Object.keys(D.PLACES), ...Object.keys(D.OUTFITS)]) assert.ok(t.includes(k), k);
  const sw = readFileSync('sw.js', 'utf8'), names = sw.match(/\['app'[^\]]+\]/)[0]; for (const f of JSON.parse(names.replace(/'/g, '"'))) assert.ok(existsSync(`js/${f}.js`)); assert.ok(!/https?:\/\//.test(readFileSync('index.html', 'utf8')));
});
