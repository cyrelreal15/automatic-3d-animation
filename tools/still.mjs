// Single pictures from a story, for checking a scene or making a thumbnail. Never makes a video.
import fs from 'node:fs';
import path from 'node:path';
import { planStory, stateAt } from '../engine/director.js';
import { bake } from '../engine/bake.js';
import { ROOT, python, run, lastLine } from './env.mjs';
export const QUALITIES = ['draft', 'standard', 'high', 'cinema'];

/** Draws the moments in `at` (seconds), or the middle of the first shot of each scene. Returns [{ file, seconds, scene, title, took }]. */
export async function stills(story, { at, quality = 'standard', out, most = 12 } = {}) {
  if (!QUALITIES.includes(quality)) throw new Error(`Quality is ${QUALITIES.join(', ')}.`);
  const plan = planStory(story); if (!plan.frames) throw new Error('The story has no scenes to draw.');
  const wanted = at || plan.scenes.map((_, i) => { const s = plan.shots.find((x) => x.scene === i); return (s.start + s.end) / 2; });
  if (!wanted.every((t) => Number.isFinite(t) && t >= 0 && t < plan.duration)) throw new Error(`Times go from 0 to ${plan.duration.toFixed(1)} seconds.`);
  const frames = [...new Set(wanted.slice(0, most).map((t) => Math.min(plan.frames - 1, Math.floor(t * plan.fps))))], file = path.join(out, 'still.json'); fs.mkdirSync(out, { recursive: true });
  for (const f of frames) fs.rmSync(path.join(out, `${String(f).padStart(6, '0')}.png`), { force: true });
  fs.writeFileSync(file, JSON.stringify(bake(plan, frames)));
  try { const r = await run(python(), [path.join(ROOT, 'blender/render.py'), file, out, '--quality', quality], { timeout: 120000 + frames.length * 600000 }); if (r.code) throw new Error(`Blender stopped: ${lastLine(r.err)}`);
    return frames.map((f) => ({ file: path.join(out, `${String(f).padStart(6, '0')}.png`), seconds: f / plan.fps, scene: stateAt(plan, f / plan.fps).sceneIndex + 1, title: plan.title, took: r.ms / 1000 / frames.length })); } finally { fs.rmSync(file, { force: true }); }
}
