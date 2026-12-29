#!/usr/bin/env node
// Command line for the studio. Works on GitHub's machines, in a Claude session and in Termux (all but `render`).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planStory } from '../engine/director.js';
import { bake } from '../engine/bake.js';
import { collect, generate } from './voices.mjs';
import { finish, encodeChunk } from './finish.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), [cmd, file, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; }, read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), write = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); }, PY = process.env.PYTHON || 'python3';
const py = (...a) => { const r = spawnSync(PY, a, { stdio: 'inherit' }); if (r.status) throw new Error(`${path.basename(a[0])} stopped (${r.status ?? r.signal ?? r.error?.message}).`); };
export const STEP = { draft: 2, standard: 1, high: 1 }; // drafts draw every second frame
export function chunks(frames, step, most = 16, least = 60) { const units = Math.ceil(frames / step), n = Math.max(1, Math.min(most, Math.ceil(units / least))), out = []; for (let i = 0; i < n; i++) { const a = Math.floor((units * i) / n) * step, b = Math.min(frames, Math.floor((units * (i + 1)) / n) * step); out.push({ index: i, from: a, to: b }); } out.at(-1).to = frames; return out; }

function makePlan(story, dir) { const v = collect(story, path.join(dir, 'voices')), plan = planStory(fs.readFileSync(story, 'utf8'), v.voices); plan.warnings.push(...v.notes); if (!plan.frames) throw new Error('The story has no scenes to film.'); write(path.join(dir, 'plan.json'), plan); return plan; }
function renderPart(dir, from, to, quality) {
  const plan = read(path.join(dir, 'plan.json')), step = STEP[quality], shots = path.join(dir, `frames-${quality}`), all = []; for (let f = from; f < to; f += step) all.push(f);
  fs.mkdirSync(shots, { recursive: true });
  for (let i = 0; i < all.length; i += 60) { // small batches keep memory low
    const part = bake(plan, all.slice(i, i + 60)); part.frames.forEach((x) => (x.f = x.f / step)); const b = path.join(dir, `bake-${from}.json`); write(b, part); py(path.join(ROOT, 'blender/render.py'), b, shots, '--quality', quality); fs.rmSync(b); }
  const seg = path.join(dir, 'segments', `${String(from).padStart(7, '0')}.mp4`); fs.mkdirSync(path.dirname(seg), { recursive: true }); encodeChunk(shots, from, to - from, step, plan.fps, seg); return seg;
}
function finishAll(dir, out) { const plan = read(path.join(dir, 'plan.json')), seg = path.join(dir, 'segments'); py(path.join(ROOT, 'python/music.py'), path.join(dir, 'plan.json'), path.join(dir, 'audio')); return finish({ plan, segments: fs.readdirSync(seg).filter((f) => f.endsWith('.mp4')).sort().map((f) => path.join(seg, f)), audio: path.join(dir, 'audio'), voices: path.join(dir, 'voices'), out, font: path.join(ROOT, 'assets') }); }
const report = (p) => { console.log(`${p.title}: ${p.duration.toFixed(1)} s, ${p.scenes.length} scenes, ${p.shots.length} shots, ${p.lines.length} lines (${p.voicesMissing.length} without a voice), music ${p.music}`); for (const w of p.warnings) console.log(`! ${w}`); };

async function main() {
  const q = opt('quality', 'standard'), dir = opt('dir', 'build'); if (!STEP[q]) throw new Error('Quality is draft, standard or high.');
  switch (cmd) {
    case 'check': report(planStory(fs.readFileSync(file, 'utf8'))); break;
    case 'lines': for (const l of planStory(fs.readFileSync(file, 'utf8')).lines) console.log(`${l.id}\t${l.who}\t${l.emo || ''}\t${l.text}`); break;
    case 'voices': { if (!process.env.ELEVENLABS_API_KEY) { console.log('No ElevenLabs key. Using only your own voice files.'); break; } const r = await generate(file, path.join(dir, 'voices'), { key: process.env.ELEVENLABS_API_KEY, api: process.env.ELEVENLABS_API, limit: +(process.env.VOICE_LIMIT || 2500) }); console.log(`Made ${r.made} voices (${r.chars} characters).`); break; }
    case 'plan': { const p = makePlan(file, dir); report(p); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `chunks=${JSON.stringify(chunks(p.frames, STEP[q]))}\nslug=${p.slug}\n`); break; }
    case 'part': console.log(renderPart(file, +opt('from'), +opt('to'), q)); break;
    case 'finish': { const r = finishAll(file, opt('out', 'out')); console.log(JSON.stringify(r, null, 2)); if (!r.ok) process.exitCode = 1; break; }
    case 'make': { const p = makePlan(file, dir); report(p); fs.rmSync(path.join(dir, 'segments'), { recursive: true, force: true }); for (const c of chunks(p.frames, STEP[q])) renderPart(dir, c.from, c.to, q); const r = finishAll(dir, opt('out', 'out')); console.log(JSON.stringify(r, null, 2)); if (!r.ok) process.exitCode = 1; break; }
    case 'blend': { const p = planStory(fs.readFileSync(file, 'utf8')), s = p.scenes[+opt('scene', 1) - 1]; if (!s) throw new Error('That scene does not exist.'); write('build/blend.json', bake(p, [Math.round((s.start + 1) * p.fps)])); py(path.join(ROOT, 'blender/render.py'), 'build/blend.json', 'build', '--quality', 'high', '--blend', opt('out', `${p.slug}-scene${opt('scene', 1)}.blend`)); break; }
    default: console.log(`Usage: node tools/studio.mjs COMMAND\n  check STORY                     read a story and list problems\n  lines STORY                     list spoken lines with their voice numbers\n  make STORY [--quality draft|standard|high] [--out DIR]   story to finished video\n  blend STORY --scene N           save a scene as a Blender file\n  voices | plan | part | finish   steps used by the cloud`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(`Stopped: ${e.message}`); process.exit(1); });
