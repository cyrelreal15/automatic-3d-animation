// Guards for things that went wrong, or could, when parts of the studio were upgraded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { visemes, speechShape } from '../engine/speech.js';
import { bundleThree, TARGET } from '../tools/vendor.mjs';
import { newer } from '../tools/inventory.mjs';
import { stills } from '../tools/still.mjs';
const at = (text, dur, env) => Array.from({ length: Math.round(dur * 30) }, (_, i) => speechShape(text, (i + 0.5) / 30, dur, env));

test('lips meet on every M, B and P, and open on vowels', () => {
  const list = visemes('Mama, baby Bob'), total = list.reduce((n, x) => n + x.w, 0); let t = 0;
  for (const s of list) { const [open] = speechShape('Mama, baby Bob', ((t + s.w / 2) / total) * 2, 2); if (s.shut) assert.equal(open, 0, s.k); if (s.k === 'a') assert.ok(open > 0.7); t += s.w; }
});
test('the mouth is right for Filipino and English', () => {
  const k = (t) => visemes(t).map((x) => x.k).join('');
  assert.equal(k('Mahal kita'), 'maalkita'); assert.equal(k('mga bata'), 'makamata'); assert.equal(k('home'), 'om'); assert.equal(k('phone'), 'fot'); assert.equal(k('see you'), 'siiu');
});
test('a pause in the recording is a pause of the mouth, and every value is safe', () => {
  const env = [...Array(20).fill(0.8), ...Array(15).fill(0), ...Array(25).fill(0.7)], m = at('Anak, heto na ang baon mo.', 2, env);
  for (const [o] of m.slice(21, 34)) assert.equal(o, 0); assert.ok(Math.max(...m.slice(35).map((x) => x[0])) > 0.4);
  for (const text of ['', '...', '123', 'Ñ é 🙂', 'pst', 'a'.repeat(5000)]) for (const e of [undefined, null, [], [0, 0, 0], [1]]) for (const [o, w] of at(text, 1, e)) assert.ok(o >= 0 && o <= 1 && w >= -1 && w <= 1, text.slice(0, 5));
});
test('mouth movement is smooth enough not to flicker', () => { const m = at('Pasensya ka na, anak. Iyan lang ang kaya ko.', 3.2); for (let i = 1; i < m.length; i++) assert.ok(Math.abs(m[i][0] - m[i - 1][0]) < 0.75); });
test('the phone uses the same Three.js as the tests', async () => assert.ok((await bundleThree()).equals(fs.readFileSync(TARGET)), 'run: npm run vendor'));
test('no FFmpeg option that newer versions removed is used', () => { for (const f of ['finish', 'voices', 'verify']) assert.doesNotMatch(fs.readFileSync(`tools/${f}.mjs`, 'utf8'), /filter_complex_script|-vsync/); });
test('cloud steps are pinned to exact commits', () => { for (const f of fs.readdirSync('.github/workflows')) for (const [, v] of fs.readFileSync(`.github/workflows/${f}`, 'utf8').matchAll(/uses: [\w/-]+@(\S+)/g)) assert.match(v, /^[0-9a-f]{40}$/); });
test('versions compare as numbers', () => { assert.ok(newer('9.10', '9.9')); assert.ok(newer('5.3.1', '5.3')); assert.ok(!newer('1.0.0', '1')); assert.ok(!newer('v2.0', '2.0.0')); });
test('a still refuses bad times and qualities before Blender starts', async () => { const s = 'CAST\nAna: woman\nSCENE: park\nAna: Hello there.'; await assert.rejects(stills(s, { at: [999], out: '/tmp/none' }), /Times go/); await assert.rejects(stills(s, { quality: 'ultra', out: '/tmp/none' }), /Quality is/); });
