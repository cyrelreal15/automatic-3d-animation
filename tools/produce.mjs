#!/usr/bin/env node
// Production coordinator. Takes a story through every stage in order, remembers what is finished, and carries on after a stop.
// Nothing that makes sound or pictures runs until the owner approves this exact story. Changing the story cancels the approval.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { planStory } from '../engine/director.js';
import { review } from '../engine/retention.js';
import { ACTIONS } from '../engine/motion.js';
import { ROOT } from './env.mjs';
import { preflight } from './preflight.mjs';
import { BOOK, compare, readBook, remember } from './characters.mjs';
import { STEP, chunks, cloudTime, encodePart, finishAll, makePlan } from './studio.mjs';
import { freeVoices, generate, isFilipino } from './voices.mjs';
const HOME = path.join(ROOT, 'build/projects'), sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16), clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const stop = (m) => { throw new Error(m); };

// Each stage returns a line about what it found, or throws with the reason it cannot go on.
const STAGES = [
  ['project', 'Project set up', (c) => `${c.plan.title}, ${c.plan.format}, ${clock(c.plan.duration)}`],
  ['story', 'Story strength', (c) => { const r = review(c.plan); c.save('review.json', r); const weak = r.parts.filter((p) => p.score < 50); if (weak.length && !c.state.accept) stop(`${weak.map((p) => `${p.name} ${p.score}/100: ${p.fix}`).join(' ')} Rewrite it, or run "accept" to film it as it is.`); return `${r.score}/100${weak.length ? ', accepted by the owner as it is' : ''}`; }],
  ['script', 'Script', (c) => { if (c.plan.warnings.length) stop(c.plan.warnings.join(' ')); return `${c.plan.lines.length} spoken lines, ${c.plan.scenes.length} scenes, no unreadable lines`; }],
  ['cast', 'Cast', (c) => `${Object.keys(c.plan.looks).length} characters: ${Object.keys(c.plan.looks).join(', ')}`],
  ['continuity', 'Character consistency', (c) => { const r = compare(c.cast, readBook(c.book)); if (r.changed.length) stop(r.changed.map((x) => `${x.name} looks different from the character book (${x.diff.join(', ')}). Use "${x.look}", or add "(new outfit)" for a change of clothes.`).join(' ')); if (r.fresh.length) remember(c.cast, r.fresh, c.book); return `${r.same.length} match the book, ${r.fresh.length} added to it`; }],
  ['storyboard', 'Storyboard', (c) => { c.save('storyboard.json', c.plan.shots.map((s, i) => ({ shot: i + 1, scene: s.scene + 1, place: c.plan.scenes[s.scene].place, start: +s.start.toFixed(2), seconds: +(s.end - s.start).toFixed(2), camera: s.cam, move: s.move, on: s.main, line: c.plan.lines.find((l) => l.id === s.line)?.text || null }))); return `${c.plan.shots.length} shots`; }],
  ['scenes', 'Scene plan', (c) => { const long = c.plan.scenes.filter((s) => s.end - s.start > 150); if (long.length) stop(`${long.length} scenes last over 2.5 minutes in one place. Split them.`); return c.plan.scenes.map((s) => `${s.place} ${clock(s.end - s.start)}`).slice(0, 12).join(', '); }],
  ['places', 'Places', (c) => `${new Set(c.plan.scenes.map((s) => s.place)).size} places built`],
  ['dialogue', 'Dialogue', (c) => { const who = {}; for (const l of c.plan.lines) who[l.who] = (who[l.who] || 0) + 1; return Object.entries(who).map(([n, k]) => `${n} ${k}`).join(', '); }],
  ['precheck', 'Pre-check of bodies, objects and cameras', (c) => { const r = preflight(c.plan); if (r.errors.length) stop(r.errors.join(' ')); return `no clipping, jumps or missed grips; ${r.warnings.length} warnings${r.warnings.length ? `: ${r.warnings.slice(0, 3).join('; ')}` : ''}`; }],
  ['approval', 'Your approval', (c) => { if (c.state.approved !== c.hash) { const e = new Error('Waiting for your approval. Nothing has been voiced or drawn.'); e.waiting = true; throw e; } return `approved ${c.state.approvedAt}`; }],
  ['voices', 'Voices', async (c) => { const key = process.env.ELEVENLABS_API_KEY, r = c.do.voices ? await c.do.voices(c) : key && c.state.paidVoices ? await generate(c.story, path.join(c.dir, 'voices'), { key, limit: +(process.env.VOICE_LIMIT || 2500) }) : isFilipino(c.text) ? { made: 0 } : await freeVoices(c.story, path.join(c.dir, 'voices')); return `${r.made} made`; }],
  ['performance', 'Lip sync, acting, objects and cameras timed to the voices', async (c) => { const p = c.do.plan ? c.do.plan(c) : makePlan(c.story, c.dir); if (p.errors?.length) stop(p.errors.join(' ')); c.final = p; return `${p.frames} frames, ${p.voicesMissing.length} lines without a voice`; }],
  ['render', 'Drawing', async (c) => { const p = c.final || JSON.parse(fs.readFileSync(path.join(c.dir, 'plan.json'), 'utf8')), list = chunks(p.frames, STEP[c.state.quality]); c.save('parts.json', list); let n = 0; for (const k of list) { const seg = path.join(c.dir, 'segments', `${String(k.from).padStart(7, '0')}.mp4`), ok = `${seg}.ok`; if (fs.existsSync(seg) && fs.existsSync(ok) && fs.readFileSync(ok, 'utf8') === c.key) { n++; continue; } await (c.do.part || encodePart)(c.dir, k.from, k.to, c.state.quality); fs.mkdirSync(path.dirname(ok), { recursive: true }); fs.writeFileSync(ok, c.key); c.say(`drew part ${k.index + 1} of ${list.length}`); } return `${list.length} parts, ${n} kept from before`; }],
  ['finish', 'Music, sound, editing, subtitles, checks and export', async (c) => { const r = await (c.do.finish || finishAll)(c.dir, path.join(c.dir, 'out')); if (!r.ok) stop(r.problems.join(' ')); return `exported; ${r.review?.length ? `please look at: ${r.review.join('; ')}` : 'no faults found'}`; }],
];
export const STAGE_NAMES = STAGES.map(([id, name]) => ({ id, name }));
const file = (slug, home) => path.join(home, slug, 'project.json');
const write = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.part`, JSON.stringify(o, null, 2)); fs.renameSync(`${f}.part`, f); }; // a stop while saving cannot damage it
export function load(story, home = HOME) { const text = fs.readFileSync(story, 'utf8'), plan = planStory(text), f = file(plan.slug, home), state = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { story: path.relative(ROOT, path.resolve(story)), quality: 'standard', done: {}, log: [] }; return { text, plan, hash: sha(text), f, state }; }
export function approve(story, { quality, paidVoices = false, home = HOME } = {}) { const p = load(story, home); if (quality && !STEP[quality]) stop('Quality is draft, long, standard or high.'); Object.assign(p.state, { approved: p.hash, approvedAt: new Date().toISOString(), quality: quality || p.state.quality, paidVoices }); write(p.f, p.state); return p.state; }
export function accept(story, home = HOME) { const p = load(story, home); p.state.accept = p.hash; write(p.f, p.state); return p.state; }
export async function produce(story, { home = HOME, book = BOOK, until, deps = {}, say = () => {} } = {}) {
  const p = load(story, home), { state } = p, dir = path.dirname(p.f), voices = path.join(path.dirname(story), 'voices', path.basename(story).replace(/\.[^.]+$/, '')), recorded = fs.existsSync(voices) ? fs.readdirSync(voices).sort().map((n) => `${n}:${fs.statSync(path.join(voices, n)).size}`).join() : '';
  if (state.accept !== p.hash) state.accept = null; const cast = {}; for (const [n, L] of Object.entries(p.plan.looks)) cast[n] = ''; for (const m of p.text.matchAll(/^[-*•]?\s*([^:=–\n]+?)\s*[:=–]\s*(.+)$/gm)) if (m[1] in cast && cast[m[1]] === '') cast[m[1]] = m[2].trim();
  const c = { ...p, state, dir, story, book, cast, do: deps, say, key: sha(`${p.hash}|${state.quality}|${recorded}`), save: (n, o) => write(path.join(dir, n), o) };
  for (const [id, name, fn] of STAGES) {
    const key = ['voices', 'performance', 'render', 'finish'].includes(id) ? c.key : p.hash, was = state.done[id]; if (was?.key === key && id !== 'approval') { say(`kept  ${name}`); if (id === until) break; continue; }
    const t = Date.now(); try { const detail = await fn(c); state.done[id] = { key, detail, seconds: +((Date.now() - t) / 1000).toFixed(1), at: new Date().toISOString() }; delete state.problem; write(p.f, state); say(`done  ${name}: ${detail}`); }
    catch (e) { state.problem = { stage: id, name, reason: e.message, waiting: !!e.waiting, at: new Date().toISOString() }; delete state.done[id]; state.log = [...(state.log || []), state.problem].slice(-50); write(p.f, state); return { ok: false, ...state.problem, dir, state }; }
    if (id === until) break;
  }
  return { ok: true, dir, state };
}
export function status(story, home = HOME) { const p = load(story, home); return { title: p.plan.title, approved: p.state.approved === p.hash, quality: p.state.quality, stages: STAGES.map(([id, name]) => ({ id, name, state: p.state.done[id] && (['voices', 'performance', 'render', 'finish'].includes(id) || p.state.done[id].key === p.hash) ? 'done' : p.state.problem?.stage === id ? (p.state.problem.waiting ? 'waiting for you' : 'stopped') : 'to do', detail: p.state.done[id]?.detail || (p.state.problem?.stage === id ? p.state.problem.reason : '') })) }; }
void ACTIONS;
async function main() {
  const [cmd, story, ...rest] = process.argv.slice(2), opt = (k) => { const i = rest.indexOf(`--${k}`); return i < 0 ? undefined : rest[i + 1]; }; if (!story || !fs.existsSync(story)) { console.log('Usage: node tools/produce.mjs COMMAND STORY\n  run STORY [--until STAGE]        go on from the last finished stage; stops at your approval\n  status STORY                     what is done and what is next\n  approve STORY [--quality draft|long|standard|high] [--paid-voices]   only after the owner says yes\n  accept STORY                     film it even though the story check found weak parts'); process.exitCode = story ? 1 : 0; return; }
  if (cmd === 'approve') { approve(story, { quality: opt('quality'), paidVoices: rest.includes('--paid-voices') }); const p = load(story), n = chunks(p.plan.frames, STEP[p.state.quality]).length; console.log(`Approved at ${p.state.quality} quality. In the cloud: ${n} parts${p.state.quality === 'long' ? `, about ${cloudTime(p.plan.frames / 2, n, 4.5)}` : p.state.quality === 'standard' ? `, about ${cloudTime(p.plan.frames, n)}` : ''}.`); return; }
  if (cmd === 'accept') { accept(story); console.log('The weak parts are accepted for this version of the story.'); return; }
  if (cmd === 'status') { const s = status(story); console.log(`${s.title}${s.approved ? ', approved' : ''}`); for (const x of s.stages) console.log(`${x.state.padEnd(16)}${x.name}${x.detail ? `: ${x.detail}` : ''}`); return; }
  if (cmd !== 'run') stop('Use run, status, approve or accept.'); const r = await produce(story, { until: opt('until'), say: console.log }); if (!r.ok) { console.log(`${r.waiting ? 'PAUSED' : 'STOPPED'} ${r.name}: ${r.reason}`); process.exitCode = r.waiting ? 0 : 1; }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(`Stopped: ${e.message}`); process.exit(1); });
