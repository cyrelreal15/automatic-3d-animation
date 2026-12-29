// Tests the machinery with deliberately planted faults. Draws no characters and saves no video.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { MODELS, ROOT, python, retry, run } from '../tools/env.mjs';
import { inspect, missingFrames, pngWhole } from '../tools/verify.mjs';
import { crowding, hit, preflight, readable } from '../tools/preflight.mjs';
import { chunkCount, chunks, cloudTime, renderPart } from '../tools/studio.mjs';
import { castVoices, collect, freeVoices, isFilipino } from '../tools/voices.mjs';
import { backup } from '../tools/backup.mjs';
import { planStory } from '../engine/director.js';
import { answer } from '../mcp/studio.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-')), TEXT = 'TITLE: Check\nCAST\nAna: woman\nBen: man\nSCENE: park\nAna: One two three.\nBen: Four five six.';
const png = (cut) => { const b = Buffer.alloc(200); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(8, 16); b.writeUInt32BE(8, 20); if (!cut) b.write('IEND', 192, 'latin1'); return b; };
const call = async (name, args = {}) => (await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
const hasBlender = !(await run(python(), ['-c', 'import bpy'], { timeout: 60000 })).code, hasVoice = fs.existsSync(path.join(MODELS, 'voices-v1.0.bin')) && !(await run(python(), ['-c', 'import kokoro_onnx'], { timeout: 60000 })).code;

test('a stuck program is stopped, a missing one is reported, a failing step is tried again', async () => {
  const t = Date.now(), r = await run('sh', ['-c', 'sleep 30 & sleep 30'], { timeout: 300 }); assert.equal(r.code, 124); assert.ok(Date.now() - t < 5000); assert.equal((await run('no-such-program')).code, 127);
  let n = 0; assert.equal(await retry(async () => { if (++n < 3) throw new Error('x'); return 'done'; }, { wait: 1 }), 'done'); await assert.rejects(retry(async () => { throw new Error('always'); }, { times: 2, wait: 1 }), /always/);
});
test('rendering recovers from a crash and from a damaged frame', async () => {
  const d = tmp(), plan = planStory(TEXT); fs.writeFileSync(path.join(d, 'plan.json'), JSON.stringify(plan)); const asked = []; let n = 0;
  const draw = async (bake, shots) => { const todo = JSON.parse(fs.readFileSync(bake, 'utf8')).frames.map((f) => f.f); asked.push(todo); n++; for (const f of todo) { if (n === 1 && f === 7) throw new Error('crash'); fs.writeFileSync(path.join(shots, `${String(f).padStart(6, '0')}.png`), png(n === 2 && f === 9)); } };
  const { shots } = await renderPart(d, 0, 12, 'standard', { draw }); assert.deepEqual(asked, [[...Array(12).keys()], [7, 8, 9, 10, 11], [9]]); assert.deepEqual(missingFrames(shots, [...Array(12).keys()]), []);
  await renderPart(d, 0, 12, 'standard', { draw }); assert.equal(asked.length, 3, 'finished frames are not drawn again'); await assert.rejects(renderPart(d, 12, 14, 'standard', { draw: async () => {} }), /2 frames are missing/);
});
test('drafts number their frames correctly', async () => { const d = tmp(); fs.writeFileSync(path.join(d, 'plan.json'), JSON.stringify(planStory(TEXT))); let got; await renderPart(d, 10, 20, 'draft', { draw: async (b, s) => { got = JSON.parse(fs.readFileSync(b, 'utf8')).frames; got.forEach((f) => fs.writeFileSync(path.join(s, `${String(f.f).padStart(6, '0')}.png`), png())); } }); assert.deepEqual(got.map((f) => f.f), [5, 6, 7, 8, 9]); assert.ok(Math.abs(got[0].t - 10.5 / 30) < 1e-3); });
test('damaged pictures are recognised', () => { const d = tmp(), f = path.join(d, 'a.png'); fs.writeFileSync(f, png()); assert.ok(pngWhole(f)); assert.ok(!pngWhole(f, [9, 9])); fs.writeFileSync(f, png(true)); assert.ok(!pngWhole(f)); assert.ok(!pngWhole(path.join(d, 'none.png'))); });
test('a lost cloud part is named, never skipped', () => { const d = tmp(), s = path.join(d, 'segments'); assert.match(chunkCount({}, s), /No finished parts/); fs.mkdirSync(s); fs.writeFileSync(path.join(d, 'parts.json'), JSON.stringify([{ index: 0, from: 0 }, { index: 1, from: 60 }])); fs.writeFileSync(path.join(s, '0000000.mp4'), ''); assert.match(chunkCount({}, s), /Parts 1 are missing/); fs.writeFileSync(path.join(s, '0000060.mp4'), ''); assert.equal(chunkCount({}, s), null); });
test('a 15 minute film splits into parts that fit the cloud time limit', () => { for (const min of [1, 6, 15]) { const c = chunks(min * 1800, 1); assert.ok(c.length <= 256); assert.ok(Math.max(...c.map((x) => x.to - x.from)) <= 300, `${min} min`); } assert.match(cloudTime(1147, 16), /^\d+ minutes$/); assert.match(cloudTime(18000, 75), /^\d+ hours$/); });
test('overlapping people, blocked views and fast captions are found', () => {
  assert.deepEqual(crowding([{ name: 'A', x: 0, z: 0 }, { name: 'B', x: 0.1, z: 0 }, { name: 'C', x: 2, z: 0 }]), ['A and B overlap']); assert.deepEqual(crowding([{ name: 'A', x: 0, z: 0, pair: 'B' }, { name: 'B', x: 0.1, z: 0 }]), []);
  const wall = [{ name: 'wall', v: [-1, -1, 0, 1, -1, 0, 0, 1, 0], f: [0, 1, 2] }]; assert.deepEqual(hit(wall, [0, 0, 2], [0, 0, -2]), { at: 2, name: 'wall' }); assert.equal(hit(wall, [3, 0, 2], [3, 0, -2]), null); assert.equal(hit(wall, [0, 0, 2], [0, 0, 1]), null);
  assert.match(readable({ id: '01', text: 'x'.repeat(60), start: 0, end: 1 }), /too briefly/); assert.equal(readable({ id: '01', text: 'short', start: 0, end: 1 }), null);
});
test('the pre-render check passes a sound plan and stops broken ones', () => {
  const box = () => ({ parts: [{ mat: 'wall', mesh: { v: [-9, -9, 1.2, 9, -9, 1.2, 0, 20, 1.2], f: [0, 1, 2] } }] }), clear = () => ({ parts: [] }), fresh = () => planStory(TEXT);
  assert.deepEqual(preflight(fresh(), { sets: clear }).errors, []); assert.match(preflight(fresh(), { sets: box }).warnings.join(), /wall hides/);
  const a = fresh(), P = a.scenes[0].people; P.Ben.spot = { ...P.Ana.spot }; assert.match(preflight(a, { sets: clear }).errors.join(), /overlap/); const b = fresh(); b.scenes[0].people.Ana.spot = { x: NaN, z: 0, yaw: 0 }; assert.equal(preflight(b, { sets: clear }).ok, false); assert.equal(preflight(planStory('')).ok, false);
});
test('flicker, freezes and silence are found, and a clean signal passes', async () => {
  const v = (f) => ['-f', 'lavfi', '-i', f], quiet = v('sine=r=48000:d=3'); const fl = await inspect([...v("testsrc2=s=64x64:r=30:d=3,eq=brightness='if(eq(mod(n,30),15),0.4,0)':eval=frame"), ...quiet], { loudness: null }); assert.deepEqual(fl.flicker, [15, 45, 75]);
  assert.deepEqual((await inspect([...v('testsrc2=s=64x64:r=30:d=3'), ...quiet], { loudness: null })).problems, []); assert.match((await inspect(v('sine=r=48000:d=3,volume=-20dB'), { video: false })).problems.join(), /loudness/); await assert.rejects(inspect(['-i', '/no/such/file.mp4']), /could not read/);
});
test('free voices fit the cast and refuse Filipino', () => { const c = castVoices({ Ana: 'woman', Bea: 'woman', Ben: 'boy', Lolo: 'old man' }); assert.equal(new Set(Object.values(c).map((x) => x.voice)).size, 5); assert.equal(castVoices({ Ana: 'woman' }, { Ana: 'bf_emma' }).Ana.voice, 'bf_emma'); assert.ok(isFilipino('Anak, heto na ang baon mo sa eskwela.')); assert.ok(!isFilipino('The old man opened the door and looked at the sea.')); });
test('a free voice sets the timing and mouth of a line', { skip: !hasVoice && 'free voices are not installed', timeout: 180000 }, async () => { const d = tmp(), f = path.join(d, 's.txt'); fs.writeFileSync(f, TEXT); assert.equal((await freeVoices(f, path.join(d, 'v'))).made, 2); const v = collect(f, path.join(d, 'v')).voices, p = planStory(TEXT, v); assert.deepEqual(p.voicesMissing, []); assert.ok(v['01'].dur > 0.4 && Math.max(...v['01'].env) === 1); assert.equal((await freeVoices(f, path.join(d, 'v'))).made, 0); });
test('the Claude Code connector answers and refuses bad requests', async () => {
  assert.equal((await answer({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).result.protocolVersion, '2025-06-18'); assert.equal(await answer({ jsonrpc: '2.0', method: 'notifications/initialized' }), null); assert.equal((await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'constructor' } })).error.code, -32602);
  const r = JSON.parse((await call('check_story', { story: TEXT })).content[0].text); assert.equal(r.scenes, 1); assert.equal((await call('check_story')).isError, true); for (const file of ['../../etc/passwd', 'nope.mp4']) assert.match((await call('inspect_media', { file })).content[0].text, /not in the project/);
});
test('Claude can drive Blender, and a stuck or broken script is reported', { skip: !hasBlender && 'Blender is not installed', timeout: 200000 }, async () => {
  const good = JSON.parse((await call('blender_python', { code: 'bpy.ops.mesh.primitive_cube_add()\nm=bpy.context.object.modifiers.new("b","BEVEL")\nprint(len(bpy.context.object.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices))' })).content[0].text); assert.equal(good.output.trim().split('\n').at(-1), '24');
  const bad = await call('blender_python', { code: 'raise ValueError("planted")' }); assert.ok(bad.isError); assert.match(bad.content[0].text, /planted/); const slow = await call('blender_python', { code: 'import time; time.sleep(60)', timeout: 4 }); assert.ok(slow.isError); assert.match(slow.content[0].text, /Stopped after 4 s/);
});
test('backups can really be restored', async () => { const d = tmp(), repo = path.join(d, 'r'), g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: repo, stdio: 'pipe' }); fs.mkdirSync(repo); g('init', '-q'); fs.writeFileSync(path.join(repo, 'a'), '1'); g('add', '.'); g('commit', '-qm', 'one'); const r = await backup(path.join(d, 'b.bundle'), repo); assert.ok(r.bytes > 100); assert.equal(r.unsaved, 0); });
test('nothing films by itself, and pages use only their own files', () => { const y = fs.readFileSync(path.join(ROOT, '.github/workflows/render.yml'), 'utf8'), on = y.slice(y.indexOf('\non:'), y.indexOf('\npermissions:')); assert.ok(!/push|schedule|pull_request/.test(on)); for (const f of ['index.html', 'studio.html']) assert.ok(!/<(?!a\b)[^>]*(src|href)="https?:|"three":"https?:/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f); });
