// Things in the world that people pick up, pass, throw, drop and put down, and doors they open.
// Each object has a history of parts: resting, held by someone, or flying. Every part follows from time alone.
import * as M from './mesh.js';
import { PROPS } from './character.js';
import { euler, qmul, qy, qrot, slerp, lerp, lerpV, smooth, clamp, add, sub, mul, qinv } from './math.js';
const { PI, sin, cos, sqrt, max } = Math;
export const G = 9.81, TABLE = 0.6, DESK = 0.7;
const FLAT = { phone: 1, letter: 1, money: 1, photo: 1, book: 1, key: 1, medal: 0 }, SIDE = { umbrella: 1, broom: 1 };
export const HEAVY = { bag: 1, gift: 1, lunchbox: 0.4, book: 0.3 };
export const restTilt = (p) => (FLAT[p] ? [-PI / 2, 0, 0] : SIDE[p] ? [0, 0, PI / 2] : [0, 0, 0]);
/** Extra height that keeps the hand out of the table when it takes something thin. */
export const clearance = (p) => (FLAT[p] ? 0.035 : p === 'medal' ? 0.03 : 0);
const low = new Map();
/** Distance from the grip down to the underside of a prop lying at rest. */
export function underside(p) { if (!low.has(p)) { const q = euler(...restTilt(p)); let y = 0; for (const [m] of PROPS[p]()) for (let i = 0; i < m.v.length; i += 3) y = Math.min(y, qrot(q, [m.v[i], m.v[i + 1], m.v[i + 2]])[1]); low.set(p, -y); } return low.get(p); }
/** A point in front of someone, in metres, as a world position. */
export const inFront = (sp, yaw, [x, y, z]) => add([sp.x, 0, sp.z], qrot(qy(yaw), [x, y, z]));

export const DOOR = { w: 0.86, h: 2.02, handle: [0.76, 0.92, 0.075] };
export const doorAngle = (d, t) => { let a = d.open; for (const e of d.moves) a = lerp(a, e.to, smooth((t - e.t) / 1.4)); return a * 1.35; };
export const doorHandle = (d, t) => add([d.x, 0, d.z], qrot(qy(doorAngle(d, t)), DOOR.handle));
export const doorParts = () => [[M.xf(M.box(DOOR.w, DOOR.h, 0.045, 0.008), { p: [DOOR.w / 2, DOOR.h / 2 + 0.01, 0] }), 'wood'], ...[0.52, 1.5].map((y) => [M.xf(M.box(DOOR.w - 0.26, 0.72, 0.012, 0.005), { p: [DOOR.w / 2, y, 0.024] }), 'cream']), [M.xf(M.ellipsoid(0.03, 0.03, 0.03), { p: DOOR.handle }), 'gold'], [M.xf(M.cyl(0.012, 0.05), { p: [DOOR.handle[0], DOOR.handle[1], 0.045], q: euler(PI / 2, 0, 0) }), 'gold']];

/** Where a thrown or dropped thing is, s seconds after it left the hand. */
export function flight(f, s) {
  if (f.bounce === undefined) { const u = clamp(s / f.T), p = lerpV(f.p0, f.p1, u); p[1] = f.p0[1] + ((f.p1[1] - f.p0[1]) / f.T + (G * f.T) / 2) * min0(s, f.T) - (G / 2) * min0(s, f.T) ** 2; return p; }
  const h = f.p0[1] - f.p1[1], t1 = sqrt((2 * h) / G), v2 = G * t1 * f.bounce, t2 = (2 * v2) / G, u = clamp(s / (t1 + t2)), p = lerpV(f.p0, f.p1, u);
  p[1] = s < t1 ? f.p0[1] - (G / 2) * s * s : s < t1 + t2 ? f.p1[1] + v2 * (s - t1) - (G / 2) * (s - t1) ** 2 : f.p1[1]; return p;
}
const min0 = (a, b) => Math.min(a, b);
export const EASE = 0.14; // seconds in which a thing settles into a hand or onto a table
const part = (o, t) => { let i = o.parts.length - 1; while (i > 0 && o.parts[i].t > t + 1e-6) i--; return i; };
export const holderAt = (o, t) => { const p = o.parts[part(o, t)]; return p.kind === 'held' ? p.who : null; };
/** World place of an object. grip(who) gives the hand of a person at this moment: { pos, quat }. inHand: draw it as part of the hand. */
export function objectAt(o, t, grip) {
  const at = (i, time) => { const p = o.parts[i], s = time - p.t; if (p.kind === 'held') return grip(p.who); if (p.kind === 'fly') { const q0 = qmul(qy(p.yaw), euler(...p.from)), q1 = qmul(qy(p.yaw), euler(...(p.to || p.from))); return { pos: flight(p, s), quat: slerp(q0, q1, smooth(s / (p.T || 0.5))) }; } const e = p.p0 ? smooth(s / EASE) : 1, q1 = qmul(qy(p.yaw), euler(...p.tilt)); return { pos: p.p0 ? lerpV(p.p0, p.pos, e) : p.pos, quat: p.tilt0 ? slerp(qmul(qy(p.yaw), euler(...p.tilt0)), q1, e) : q1 }; };
  const i = part(o, t), p = o.parts[i], now = at(i, t); if (p.kind !== 'held') return { ...now, inHand: false };
  const s = t - p.t; if (i === 0 || s >= EASE) return { ...now, inHand: true };
  const before = at(i - 1, o.parts[i - 1].kind === 'fly' ? p.t : t), k = smooth(s / EASE); return { pos: lerpV(before.pos, now.pos, k), quat: slerp(before.quat, now.quat, k), inHand: false };
}
export const toBody = (w, size, p) => mul(qrot(qinv(qy(w.yaw)), sub(p, [w.x, 0, w.z])), 1 / size);
void sin; void cos; void max;
