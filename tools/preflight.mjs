// Finds problems in a plan before any time is spent drawing it: clipping, jumps, hidden faces, unreadable captions, impossible renders.
import { stateAt, headHeight } from '../engine/director.js';
import { buildSet } from '../engine/sets.js';
import { sub, dot, cross, len, qrot, qinv } from '../engine/math.js';
const { hypot, abs, tan, PI, min, max } = Math;

/** Distance along the segment a to b where it first meets a triangle, or null. */
export function hit(meshes, a, b) {
  const d = sub(b, a); let best = null;
  for (const { v, f, name } of meshes) for (let i = 0; i < f.length; i += 3) {
    const p = f[i] * 3, q = f[i + 1] * 3, r = f[i + 2] * 3, A = [v[p], v[p + 1], v[p + 2]], e1 = [v[q] - A[0], v[q + 1] - A[1], v[q + 2] - A[2]], e2 = [v[r] - A[0], v[r + 1] - A[1], v[r + 2] - A[2]], h = cross(d, e2), k = dot(e1, h);
    if (abs(k) < 1e-9) continue; const s = sub(a, A), u = dot(s, h) / k; if (u < 0 || u > 1) continue; const c = cross(s, e1), w = dot(d, c) / k; if (w < 0 || u + w > 1) continue; const t = dot(e2, c) / k; if (t > 1e-4 && t < 1 && (!best || t < best.t)) best = { t, name };
  }
  return best && { at: best.t * len(d), name: best.name };
}
/** Pure check of who stands where in one moment. people: [{ name, x, z, pair }] */
export function crowding(people, gap = 0.34) { const out = []; for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) { const a = people[i], b = people[j]; if (a.pair === b.name || b.pair === a.name) continue; const d = hypot(a.x - b.x, a.z - b.z); if (d < gap) out.push(`${a.name} and ${b.name} overlap`); } return out; }
export function readable(line, most = 21) { const cps = line.text.length / max(0.1, line.end - line.start); return cps <= most ? null : `line ${line.id} is on screen too briefly to read (${Math.round(cps)} characters a second)`; }

export function preflight(plan, { step = 0.2, sets = buildSet } = {}) {
  const errors = new Map(), warnings = new Map(), add = (m, key, t) => { if (!m.has(key)) m.set(key, t); };
  if (!plan.frames || !plan.scenes.length) return { ok: false, errors: ['The story has no scenes to film.'], warnings: [] };
  const world = new Map(), scenery = (i) => { if (!world.has(i)) { const s = plan.scenes[i], b = sets(s.place, s.time, s.seed, s.seats); world.set(i, b.parts.map((p) => ({ ...p.mesh, name: p.mat }))); } return world.get(i); };
  let prev = null;
  for (let t = 0.02; t < plan.duration; t += step) {
    const st = stateAt(plan, t), seen = st.people.filter((p) => !p.hidden), beat = (n) => { const b = st.scene.people[n]?.beats; if (!b) return null; let i = b.length - 1; while (i > 0 && b[i].start > t) i--; return b[i]; };
    for (const p of st.people) for (const q of [...Object.values(p.ps.q), ...Object.values(p.ps.pos), [p.x, p.z, p.yaw]]) if (!q.every(Number.isFinite)) add(errors, `${p.name} has a broken pose`, t);
    for (const m of crowding(seen.map((p) => ({ name: p.name, x: p.x, z: p.z, pair: beat(p.name)?.with })))) add(errors, m, t);
    if (prev && prev.sceneIndex === st.sceneIndex) for (const p of seen) { const o = prev.people.find((q) => q.id === p.id); if (o && !o.hidden && hypot(p.x - o.x, p.z - o.z) / step > 5) add(errors, `${p.name} jumps to another spot`, t); }
    prev = st;
  }
  for (const sh of plan.shots) for (const u of [0.15, 0.5, 0.85]) {
    const t = sh.start + (sh.end - sh.start) * u, st = stateAt(plan, t), m = st.people.find((p) => p.name === sh.main), c = st.camera; if (!m || m.hidden) { if (u === 0.5 && sh.cam === 'close') add(warnings, `nobody is in the close-up of ${sh.main}`, t); continue; }
    const b = st.scene.people[sh.main]?.beats, now = b && b[max(0, b.findLastIndex((x) => x.start <= t))], stands = !now?.posture && now?.act !== 'climb'; if (!stands) continue;
    const face = [m.x, headHeight(plan.looks[sh.main]) - 0.12 + (m.ps.pos.root?.[1] || 0), m.z], v = qrot(qinv(c.quat), sub(face, c.pos)), k = tan(c.fov * PI / 360), asp = plan.size[0] / plan.size[1];
    if (v[2] > -0.1 || abs(v[0] / -v[2]) > k * asp || abs(v[1] / -v[2]) > k) { if (!now.path) add(warnings, `${sh.main}'s face leaves the picture`, t); continue; }
    const h = hit(scenery(st.sceneIndex), c.pos, face); if (h && h.at < len(sub(face, c.pos)) - 0.35) add(warnings, `${h.name} hides ${sh.main} from the camera`, t);
  }
  for (const l of plan.lines) { const r = readable(l); if (r) add(warnings, r, l.start); }
  for (const s of plan.shots) if (s.end - s.start > 9) add(warnings, `a shot lasts ${(s.end - s.start).toFixed(0)} s; long shots lose viewers`, s.start);
  const list = (m) => [...m].map(([k, t]) => `${k} (${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')})`);
  return { ok: !errors.size, errors: list(errors), warnings: list(warnings) };
}
