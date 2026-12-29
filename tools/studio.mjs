#!/usr/bin/env node
// Command line for the studio. Works on GitHub's machines, in a Claude session and in Termux (all but `render`).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planStory } from '../engine/director.js';
import { bake } from '../engine/bake.js';
import { collect, generate, freeVoices, isFilipino } from './voices.mjs';
import { finish, encodeChunk } from './finish.mjs';
import { stills, QUALITIES } from './still.mjs';
import { python, run, retry, lastLine } from './env.mjs';
import { missingFrames, inspect } from './verify.mjs';
import { PER_FRAME, STEP, chunks, cloudTime } from '../engine/estimate.js';
import { review, reviewText } from '../engine/retention.js';
import { preflight } from './preflight.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), [cmd, file, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; }, read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), write = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
const py = async (args, timeout) => { const r = await run(python(), args, { timeout, echo: true }); if (r.code) throw new Error(`${path.basename(args[0])} stopped: ${lastLine(r.err) || r.code}`); };
export { STEP, chunks, cloudTime };

export function makePlan(story, dir) { const v = collect(story, path.join(dir, 'voices')), plan = planStory(fs.readFileSync(story, 'utf8'), v.voices); plan.warnings.push(...v.notes); const look = preflight(plan); plan.errors = look.errors; plan.warnings.push(...look.warnings); if (!plan.frames) throw new Error('The story has no scenes to film.'); write(path.join(dir, 'plan.json'), plan); return plan; }
export async function renderPart(dir, from, to, quality, { draw = (b, shots, n) => py([path.join(ROOT, 'blender/render.py'), b, shots, '--quality', quality], 120000 + n * 180000) } = {}) {
  const plan = read(path.join(dir, 'plan.json')), step = STEP[quality], shots = path.join(dir, `frames-${quality}`), all = []; for (let f = from; f < to; f += step) all.push(f / step);
  fs.mkdirSync(shots, { recursive: true });
  for (let i = 0; i < all.length; i += 60) { // small batches keep memory low
    const batch = all.slice(i, i + 60), b = path.join(dir, `bake-${from}.json`);
    // Whole frames are kept and damaged ones are drawn again, so a crash costs one frame and not the whole part.
    await retry(async () => { const todo = missingFrames(shots, batch); if (!todo.length) return; const part = bake(plan, todo.map((f) => f * step)); part.frames.forEach((x, k) => (x.f = todo[k])); write(b, part); try { await draw(b, shots, todo.length); } finally { fs.rmSync(b, { force: true }); } const left = missingFrames(shots, todo); if (left.length) throw new Error(`${left.length} frames are missing or damaged`); }, { times: 3, wait: 2000, note: (m) => console.error(`! ${m}`) });
  }
  return { plan, shots, step };
}
export async function encodePart(dir, from, to, quality) { const { plan, shots, step } = await renderPart(dir, from, to, quality), seg = path.join(dir, 'segments', `${String(from).padStart(7, '0')}.mp4`); fs.mkdirSync(path.dirname(seg), { recursive: true }); encodeChunk(shots, from, to - from, step, plan.fps, seg); return seg; }
export async function finishAll(dir, out) { const plan = read(path.join(dir, 'plan.json')), seg = path.join(dir, 'segments'); const want = chunkCount(plan, seg); if (want) throw new Error(want); await py([path.join(ROOT, 'python/music.py'), path.join(dir, 'plan.json'), path.join(dir, 'audio')], 1800000); const r = finish({ plan, segments: fs.readdirSync(seg).filter((f) => f.endsWith('.mp4')).sort().map((f) => path.join(seg, f)), audio: path.join(dir, 'audio'), voices: path.join(dir, 'voices'), out, font: path.join(ROOT, 'assets') });
  const main = path.join(out, `${plan.slug}.mp4`), q = await inspect(['-i', main], { loudness: null }); r.review = q.problems; fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(r, null, 2)); return r;
}
/** Says which part is missing when the cloud lost one, instead of joining a film with a hole in it. */
export function chunkCount(plan, seg) { const have = new Set(fs.existsSync(seg) ? fs.readdirSync(seg).filter((f) => f.endsWith('.mp4')).map((f) => parseInt(f, 10)) : []), file = path.join(path.dirname(seg), 'parts.json'); if (!fs.existsSync(file)) return have.size ? null : 'No finished parts were found.'; const lost = read(file).filter((c) => !have.has(c.from)); return lost.length ? `Parts ${lost.map((c) => c.index).join(', ')} are missing. Run those parts again.` : null; }
const report = (p) => { console.log(`${p.title}: ${p.duration.toFixed(1)} s, ${p.scenes.length} scenes, ${p.shots.length} shots, ${p.lines.length} lines (${p.voicesMissing.length} without a voice), music ${p.music}`); for (const e of p.errors || []) console.log(`ERROR ${e}`); for (const w of p.warnings) console.log(`! ${w}`); };


async function main() {
  const q = opt('quality', 'standard'), dir = opt('dir', 'build'); if (!STEP[q] && !(cmd === 'still' && QUALITIES.includes(q))) throw new Error('Quality is draft, long, standard or high. Single pictures can also use cinema.');
  switch (cmd) {
    case 'check': { const p = planStory(fs.readFileSync(file, 'utf8')), look = preflight(p); p.errors = look.errors; p.warnings.push(...look.warnings); report(p); const n = Math.ceil(p.frames / STEP[q]); console.log(`Cloud plan: ${n} frames in ${chunks(p.frames, STEP[q]).length} parts${PER_FRAME[q] ? `, about ${cloudTime(n, chunks(p.frames, STEP[q]).length, PER_FRAME[q])}${q === 'long' ? ' (estimated from a local test)' : ''}` : ''}`); if (look.errors.length) process.exitCode = 1; break; }
    case 'retention': { const r = review(planStory(fs.readFileSync(file, 'utf8'))); console.log(rest.includes('--json') ? JSON.stringify(r, null, 1) : reviewText(r)); break; }
    case 'lines': for (const l of planStory(fs.readFileSync(file, 'utf8')).lines) console.log(`${l.id}\t${l.who}\t${l.emo || ''}\t${l.text}`); break;
    case 'voices': {
      const out = path.join(dir, 'voices'), key = process.env.ELEVENLABS_API_KEY, engine = opt('engine', key ? 'elevenlabs' : 'free');
      if (engine === 'elevenlabs') { if (!key) throw new Error('No ElevenLabs key is saved.'); const r = await generate(file, out, { key, api: process.env.ELEVENLABS_API, limit: +(process.env.VOICE_LIMIT || 2500) }); console.log(`Made ${r.made} voices with ElevenLabs (${r.chars} characters).`); break; }
      if (isFilipino(fs.readFileSync(file, 'utf8'))) { console.log('! The free voices speak English only. Add your own recordings for this Filipino story.'); break; }
      const r = await freeVoices(file, out); console.log(`Made ${r.made} free voices.`); break;
    }
    case 'plan': { const p = makePlan(file, dir); report(p); if (p.errors.length && !rest.includes('--force')) throw new Error('Fix the errors above first.'); write(path.join(dir, 'parts.json'), chunks(p.frames, STEP[q])); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `chunks=${JSON.stringify(chunks(p.frames, STEP[q]))}\nslug=${p.slug}\n`); break; }
    case 'part': console.log(await encodePart(file, +opt('from'), +opt('to'), q)); break;
    case 'finish': { const r = await finishAll(file, opt('out', 'out')); console.log(JSON.stringify(r, null, 2)); if (!r.ok) process.exitCode = 1; break; }
    case 'make': { const p = makePlan(file, dir); report(p); if (p.errors.length && !rest.includes('--force')) throw new Error('Fix the errors above first.'); write(path.join(dir, 'parts.json'), chunks(p.frames, STEP[q])); fs.rmSync(path.join(dir, 'segments'), { recursive: true, force: true }); for (const c of chunks(p.frames, STEP[q])) await encodePart(dir, c.from, c.to, q); const r = await finishAll(dir, opt('out', 'out')); console.log(JSON.stringify(r, null, 2)); if (!r.ok) process.exitCode = 1; break; }
    case 'still': { const at = opt('at'); for (const f of await stills(fs.readFileSync(file, 'utf8'), { at: at ? at.split(',').map(Number) : undefined, quality: q, out: opt('out', 'build/stills') })) console.log(`${f.seconds.toFixed(1)} s\t${f.file}`); break; }
    case 'blend': { const p = planStory(fs.readFileSync(file, 'utf8')), s = p.scenes[+opt('scene', 1) - 1]; if (!s) throw new Error('That scene does not exist.'); write('build/blend.json', bake(p, [Math.round((s.start + 1) * p.fps)])); await py([path.join(ROOT, 'blender/render.py'), 'build/blend.json', 'build', '--quality', 'high', '--blend', opt('out', `${p.slug}-scene${opt('scene', 1)}.blend`)], 600000); break; }
    default: console.log(`Usage: node tools/studio.mjs COMMAND\n  check STORY                     read a story and list problems\n  retention STORY [--json]        how well the story should hold attention, and what to rewrite\n  lines STORY                     list spoken lines with their voice numbers\n  make STORY [--quality draft|long|standard|high] [--out DIR]   story to finished video\n  still STORY [--at 2,9.5] [--quality cinema]   draw single pictures, one per scene unless you give times\n  blend STORY --scene N           save a scene as a Blender file\n  voices STORY [--engine free|elevenlabs]   make missing voices\n  plan | part | finish            steps used by the cloud`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(`Stopped: ${e.message}`); process.exit(1); });
