// Guards for things that went wrong, or could, when parts of the studio were upgraded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { track, mouthAt, fromText } from '../engine/viseme.js';
import { bundleThree, TARGET } from '../tools/vendor.mjs';
import { newer } from '../tools/inventory.mjs';
import { stills } from '../tools/still.mjs';
const film = (text, dur, env) => { const tr = track({ text, dur, env }); return { tr, m: Array.from({ length: Math.round(dur * 30) }, (_, i) => mouthAt(tr, (i + 0.5) / 30)) }; };

test('every M, B and P closes the lips in a picture that is really drawn', () => {
  for (const dur of [1.9, 2.3, 3.1]) { const { tr, m } = film('Mama, baby Bob, umuwi ka po.', dur), shut = tr.keys.filter((k) => k.s === 'mbp'); assert.equal(shut.length, 8); for (const k of shut) { const i = Math.round(k.m * 30 - 0.5); assert.ok([i - 1, i, i + 1].some((j) => m[j]?.[0] === 0), `${dur} s: at ${k.m}`); } }
});
test('Filipino words that are not said as spelled', () => { assert.deepEqual(fromText('ng'), fromText('nang')); assert.deepEqual(fromText('mga'), fromText('manga')); });
test('a pause in the recording is a pause of the mouth, and every value is safe', () => {
  const env = [...Array(20).fill(0.8), ...Array(15).fill(0), ...Array(25).fill(0.7)], { m } = film('Anak, heto na ang baon mo.', 2, env); for (const [o] of m.slice(22, 33)) assert.ok(o < 0.02); assert.ok(Math.max(...m.slice(35).map((x) => x[0])) > 0.4);
  for (const text of ['', '...', '123', 'Ñ é 🙂', 'pst', 'a'.repeat(3000)]) for (const e of [undefined, null, [], [0, 0, 0], [1]]) for (const [o, w] of film(text, 1, e).m) assert.ok(o >= 0 && o <= 1 && w >= -1 && w <= 1, text.slice(0, 5));
});
test('the phone uses the same Three.js as the tests', async () => assert.ok((await bundleThree()).equals(fs.readFileSync(TARGET)), 'run: npm run vendor'));
test('no FFmpeg option that newer versions removed is used', () => { for (const f of ['finish', 'voices', 'verify']) assert.doesNotMatch(fs.readFileSync(`tools/${f}.mjs`, 'utf8'), /filter_complex_script|-vsync/); });
test('cloud steps are pinned to exact commits', () => { for (const f of fs.readdirSync('.github/workflows')) for (const [, v] of fs.readFileSync(`.github/workflows/${f}`, 'utf8').matchAll(/uses: [\w/-]+@(\S+)/g)) assert.match(v, /^[0-9a-f]{40}$/); });
test('versions compare as numbers', () => { assert.ok(newer('9.10', '9.9')); assert.ok(newer('5.3.1', '5.3')); assert.ok(!newer('1.0.0', '1')); assert.ok(!newer('v2.0', '2.0.0')); });
test('a still refuses bad times and qualities before Blender starts', async () => { const s = 'CAST\nAna: woman\nSCENE: park\nAna: Hello there.'; await assert.rejects(stills(s, { at: [999], out: '/tmp/none' }), /Times go/); await assert.rejects(stills(s, { quality: 'ultra', out: '/tmp/none' }), /Quality is/); });
