#!/usr/bin/env node
// Local MCP server for Claude Code (stdio). Gives Claude headless Blender, story checks, quality control and the health check.
// The remote connector for ordinary Claude chats is worker.js. Nothing here starts a video.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { planStory } from '../engine/director.js';
import { vocabulary } from '../engine/story.js';
import { review } from '../engine/retention.js';
import { status } from '../tools/produce.mjs';
import { preflight } from '../tools/preflight.mjs';
import { inspect } from '../tools/verify.mjs';
import { doctor } from '../tools/doctor.mjs';
import { stills } from '../tools/still.mjs';
import { inventory } from '../tools/inventory.mjs';
import { ROOT, python, run } from '../tools/env.mjs';
import GUIDE from './guide.js';
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'], s = (description, x = {}) => ({ type: 'string', description, ...x }), n = (description, x = {}) => ({ type: 'number', description, ...x });
const TOOLS = {
  studio_health: { d: 'Runs real tests on every part of the studio and says how to fix what fails.', p: { full: { type: 'boolean', description: 'Also draw a Blender test picture and speak a test sentence (about 40 seconds).' } }, ro: 1, run: async (a) => doctor({ full: !!a.full }) },
  studio_guide: { d: 'The story format, with every place, action, feeling and prop. Read it before writing a story.', p: {}, ro: 1, run: async () => ({ guide: GUIDE, vocabulary: vocabulary() }) },
  check_story: { d: 'Checks a story before filming: format, overlapping people, jumps, hidden faces, captions too fast to read. Draws nothing.', p: { story: s('The full story script.') }, need: ['story'], ro: 1, run: async (a) => { const p = planStory(a.story), q = preflight(p); return { title: p.title, seconds: Math.round(p.duration), scenes: p.scenes.length, shots: p.shots.length, lines: p.lines.length, ok: q.ok, errors: q.errors, warnings: [...p.warnings, ...q.warnings] }; } },
  review_story: { d: 'Rates how well a story should hold attention: hook, curiosity, pacing, variety, feeling, filler and payoff, with the time and a fix for each. Writing rules of thumb, not a forecast of views.', p: { story: s('The full story script.') }, need: ['story'], ro: 1, run: async (a) => review(planStory(a.story)) },
  production_status: { d: 'Shows which production stages are finished for a story file and what is next. Starts nothing.', p: { file: s('Story file, such as stories/my-story.txt.') }, need: ['file'], ro: 1, run: async (a) => { const f = path.resolve(ROOT, a.file); if (!f.startsWith(path.join(ROOT, 'stories') + path.sep) || !fs.existsSync(f)) throw new Error('That story is not in the stories folder.'); return status(f); } },
  inspect_media: { d: 'Checks a finished video or sound file in this project for black gaps, frozen pictures, flicker, silence, distortion and loudness.', p: { file: s('Path inside the project.'), loudness: n('Wanted loudness in LUFS.', { default: -14 }) }, need: ['file'], ro: 1, run: async (a) => {
    const f = path.resolve(ROOT, a.file); if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f)) throw new Error('That file is not in the project.'); const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate:format=duration,size', '-of', 'json', f]); if (r.code) throw new Error('That is not a video or sound file.'); const info = JSON.parse(r.out), has = (k) => info.streams.some((x) => x.codec_type === k); return { info, ...(await inspect(['-i', f], { video: has('video'), audio: has('audio'), loudness: a.loudness ?? -14 })) }; } },
  draw_still: { d: 'Draws one finished-quality picture from a story with Blender and returns it. Use it to look at a scene before filming. Makes no video. Takes about 20 to 90 seconds.', p: { story: s('The full story script.'), seconds: n('Moment in the film. Leave out for the first scene.'), quality: s('draft, standard, high or cinema.', { enum: ['draft', 'standard', 'high', 'cinema'], default: 'standard' }) }, need: ['story'], ro: 1, run: async (a) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-still-')); try { const [f] = await stills(a.story, { at: a.seconds === undefined ? undefined : [a.seconds], quality: a.quality || 'standard', out: dir, most: 1 }); return { image: fs.readFileSync(f.file).toString('base64'), note: `${f.title}, ${f.seconds.toFixed(1)} s, scene ${f.scene}, ${f.took.toFixed(0)} s to draw` }; } finally { fs.rmSync(dir, { recursive: true, force: true }); } } },
  studio_versions: { d: 'Lists every part of the studio with its installed version, the newest release and whether an update is waiting. Changes nothing.', p: {}, ro: 1, run: async () => inventory() },
  blender_python: { d: 'Runs Python with Blender (bpy) in a fresh background process and returns what it prints. For modelling, rigging, materials, inspection and files. Each call starts empty: save a .blend file to keep work. ROOT is the project folder.', p: { code: s('Python code. `import bpy` works.'), timeout: n('Seconds, 1 to 1800.', { default: 120 }) }, need: ['code'], run: async (a) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-bpy-')), f = path.join(dir, 'job.py'); fs.writeFileSync(f, `import bpy\nROOT = ${JSON.stringify(ROOT)}\nbpy.ops.wm.read_factory_settings(use_empty=True)\n${a.code}\n`); const r = await run(python(), ['-I', f], { timeout: Math.min(1800, Math.max(1, a.timeout || 120)) * 1000 }); fs.rmSync(dir, { recursive: true, force: true }); if (r.code) throw new Error(`Blender stopped (${r.code}).\n${r.err.slice(-3000)}`); return { output: r.out.slice(-20000), seconds: r.ms / 1000 }; } },
};
export async function answer(m) {
  if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return { jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
  if (m.id === undefined || m.id === null) return null; const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result }), no = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  if (m.method === 'initialize') return ok({ protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'studio', title: 'Animation studio', version: '4.0.0' }, instructions: 'Run studio_health first in a new session. Check every story with check_story and show it to the owner before filming.' });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.d, inputSchema: { type: 'object', properties: t.p, required: t.need || [] }, annotations: { readOnlyHint: !!t.ro } })) });
  if (m.method !== 'tools/call') return no(-32601, 'Method not found');
  const t = Object.hasOwn(TOOLS, m.params?.name) && TOOLS[m.params.name], a = m.params?.arguments || {}; if (!t) return no(-32602, 'Unknown tool');
  const text = (x, isError) => ok({ ...(isError ? { isError } : {}), content: [{ type: 'text', text: typeof x === 'string' ? x : JSON.stringify(x, null, 1) }] });
  for (const k of t.need || []) if (typeof a[k] !== 'string' || !a[k].trim()) return text(`"${k}" is missing.`, true);
  try { const r = await t.run(a); return r?.image ? ok({ content: [{ type: 'image', data: r.image, mimeType: 'image/png' }, { type: 'text', text: r.note }] }) : text(r); } catch (e) { return text(e.message, true); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'mcp/studio.mjs')) {
  const send = (o) => o && process.stdout.write(JSON.stringify(o) + '\n'); console.log = console.error; // stdout belongs to the protocol
  readline.createInterface({ input: process.stdin }).on('line', async (l) => { if (!l.trim()) return; let m; try { m = JSON.parse(l); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); } send(await answer(m)); });
}
