// Packs a stretch of the plan into plain data: models once, then positions for every frame. Blender only has to draw it.
import { stateAt, castOf, propsOf } from './director.js';
import { buildSet } from './sets.js';
import { buildCharacter, PROPS, PROP_MATS } from './character.js';
import * as M from './mesh.js';
import { rng } from './math.js';
import { doorParts } from './objects.js';
export function weatherMesh(kind) { // two stacked copies, so the fall can loop without a seam
  const r = rng('weather' + kind), parts = [], H = 5; for (let i = 0; i < (kind === 'rain' ? 200 : 230); i++) { const x = (r() - 0.5) * 7, y = r() * H, z = -3.6 + r() * 5.4; for (const k of [0, H]) parts.push(kind === 'rain' ? M.xf(M.box(0.005, 0.26, 0.005, 0.001), { p: [x, y + k, z] }) : M.xf(M.ellipsoid(0.017, 0.017, 0.017, 6, 4), { p: [x, y + k, z] })); }
  return { mesh: { ...M.join(parts), smooth: kind !== 'rain' }, height: H, speed: kind === 'rain' ? 7.5 : 0.55, mat: kind === 'rain' ? { color: '#cfe0ee', rough: 0.2, emit: 0.35, alpha: 0.5 } : { color: '#ffffff', rough: 0.9, emit: 0.25 } };
}
export function sceneModels(plan, i) {
  const s = plan.scenes[i], held = propsOf(plan, i), set = buildSet(s.place, s.time, s.seed, s.seats);
  return { set, weather: set.weather && !set.indoor ? weatherMesh(set.weather) : null, people: castOf(plan, i).map(({ id, look }) => ({ ...buildCharacter(id, look), props: Object.fromEntries(held[id].filter((p) => PROPS[p]).map((p) => [p, PROPS[p]().map(([mesh, mat]) => ({ mesh, mat }))])) })), objects: [...(s.objects || []).map((o) => ({ id: o.id, parts: PROPS[o.prop]().map(([mesh, mat]) => ({ mesh, mat })) })), ...(s.door ? [{ id: 'door', parts: doorParts().map(([mesh, mat]) => ({ mesh, mat })) }] : [])] };
}
const r4 = (o) => (typeof o === 'number' ? Math.round(o * 1e4) / 1e4 : Array.isArray(o) ? o.map(r4) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r4(v)])) : o);
export function bake(plan, frames) {
  const out = { size: plan.size, fps: plan.fps, propMats: PROP_MATS, scenes: {}, frames: [] };
  for (const f of frames) { const s = stateAt(plan, (f + 0.5) / plan.fps), k = s.sceneIndex; out.scenes[k] ||= sceneModels(plan, k); out.frames.push({ f, t: r4(s.t), scene: k, camera: r4(s.camera), people: s.people.map(({ id, x, z, yaw, size, hidden, prop, propScale, ps }) => r4({ id, x, z, yaw, size, hidden, prop, propScale: propScale || 1, ...ps })), objects: s.objects.map(({ id, pos, quat, scale, hidden }) => r4({ id, pos, quat, scale, hidden })) }); }
  return out;
}
