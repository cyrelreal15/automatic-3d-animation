// Acting: what the body and face do at time t. Everything is a pure function of time, so any frame can be drawn on its own.
import { euler, len, qbasis, qmul, qinv, qrot, qx, qy, qz, slerp, ik2, add, sub, lerp, lerpV, clamp, smooth, ease, back, hash, wobble, QI } from './math.js';
import { BODY as B } from './character.js';
import { restTilt, HEAVY } from './objects.js';
const { sin, cos, PI, abs, max, min, floor } = Math;

// curve: smile, open: mouth, wide, by: brow height, br: brow tilt (+ sad, - angry), lid: eye closing, low: lower lid, head: [pitch, yaw, roll], chest pitch, tears
export const EMOTIONS = {
  neutral: { curve: 0.25 }, happy: { curve: 1, wide: 0.6, by: 0.012, low: 0.28 }, laugh: { curve: 1, wide: 0.8, open: 0.5, by: 0.02, lid: 0.55, low: 0.4, head: [-0.12, 0, 0] }, love: { curve: 0.9, wide: 0.3, by: 0.012, br: 0.12, lid: 0.12, low: 0.25, head: [0, 0, 0.12] },
  sad: { curve: -0.8, wide: 0.1, by: 0.004, br: 0.42, lid: 0.3, head: [0.16, 0, 0.05], chest: 0.07 }, cry: { curve: -1, wide: 0.6, open: 0.22, by: 0.0, br: 0.55, lid: 0.34, low: 0.3, head: [0.2, 0, 0.06], chest: 0.1, tears: 1 },
  angry: { curve: -0.75, wide: 0.4, by: -0.022, br: -0.42, lid: 0.18, low: 0.15, head: [0.06, 0, 0], chest: 0.03 }, scared: { curve: -0.65, wide: 0.7, open: 0.25, by: 0.03, br: 0.35, lid: -0.2, head: [-0.05, 0, 0], chest: -0.05 },
  shocked: { curve: -0.1, wide: 0, open: 0.75, by: 0.042, br: 0.1, lid: -0.25, head: [-0.08, 0, 0], chest: -0.05 }, worried: { curve: -0.45, by: 0.012, br: 0.36, lid: 0.05, head: [0.05, 0, 0.05] },
  proud: { curve: 0.75, wide: 0.4, by: 0.012, lid: 0.15, low: 0.12, head: [-0.1, 0, 0], chest: -0.07 }, tired: { curve: -0.25, by: -0.006, br: 0.18, lid: 0.42, head: [0.14, 0, 0.04], chest: 0.09 }, thinking: { curve: -0.05, wide: -0.3, by: 0.014, br: -0.1, lid: 0.12, head: [-0.06, 0.12, 0.08] }, hopeful: { curve: 0.55, by: 0.022, br: 0.26, lid: -0.05, head: [-0.08, 0, 0] },
  excited: { curve: 1, wide: 0.75, open: 0.3, by: 0.034, lid: -0.18, low: 0.18, head: [-0.07, 0, 0], chest: -0.05 }, confused: { curve: -0.25, wide: -0.35, by: 0.016, br: 0.2, skew: 0.022, lid: 0.02, head: [0.02, 0, 0.2] }, curious: { curve: 0.35, wide: -0.15, by: 0.03, br: 0.05, skew: 0.012, lid: -0.14, head: [0.05, 0, -0.14], chest: 0.05 },
  frustrated: { curve: -0.6, wide: 0.7, by: -0.014, br: -0.26, lid: 0.34, low: 0.3, head: [0.1, 0, -0.04], chest: 0.04 }, disappointed: { curve: -0.6, wide: -0.1, by: -0.004, br: 0.26, lid: 0.36, head: [0.2, 0, -0.05], chest: 0.09 }, relieved: { curve: 0.7, wide: 0.25, open: 0.1, by: 0.014, br: 0.2, lid: 0.42, low: 0.2, head: [-0.05, 0, 0.05], chest: 0.05 },
  suspicious: { curve: -0.3, wide: -0.2, by: -0.012, br: -0.2, skew: 0.018, lid: 0.4, low: 0.42, head: [0.04, 0.1, -0.06] }, embarrassed: { curve: 0.3, wide: 0.35, by: 0.014, br: 0.4, lid: 0.22, low: 0.15, head: [0.18, 0.14, 0.08], chest: 0.05 }, confident: { curve: 0.55, wide: 0.3, by: 0.002, br: -0.12, skew: 0.008, lid: 0.16, low: 0.12, head: [-0.06, 0, 0], chest: -0.08 } };
// posture: what the lower body is doing. A posture stays until another action changes it.
export const ACTIONS = { stand: {}, talk: {}, walk: { move: 1 }, run: { move: 1 }, sit: { posture: 'sit' }, lie: { posture: 'lie' }, sleep: { posture: 'lie' }, wake: { posture: 'lie' }, kneel: { posture: 'kneel' }, pray: {}, wave: {}, point: {}, hug: { pair: 1 }, holdhands: { pair: 1 }, mano: { pair: 1 }, wipe: {}, cover: {}, think: {}, cheer: {}, clap: {}, dance: {}, jump: {}, climb: {}, swim: { posture: 'swim' }, eat: {}, cook: {}, sweep: { prop: 'broom' }, call: { prop: 'phone' }, text: { prop: 'phone' }, read: { prop: 'letter' }, hold: {}, give: { ev: 1 }, carry: {}, crossarms: {}, hips: {}, shrug: {}, nod: {}, shake: {}, bow: {}, fall: { posture: 'floor' }, reach: {}, shiver: {}, drive: { posture: 'sit' }, write: { prop: 'letter' },
  pickup: { ev: 1 }, putdown: { ev: 1 }, drop: { ev: 1 }, throw: { ev: 1 }, take: { ev: 1 }, catch: { ev: 1 }, handshake: { pair: 1, ev: 1 }, opendoor: { ev: 1 }, closedoor: { ev: 1 }, knock: { ev: 1 }, drink: { prop: 'cup' }, type: { posture: 'sit' } };

const REST = (s) => ({ h: [0.055 * s, -0.425, 0.035], pole: [0.35 * s, -0.1, -1], r: [0, 0, 0.0], curl: 0.35 });
function base() { return { hips: [0, 0, 0], hr: [0, 0, 0], sp: [0, 0, 0], ch: [0, 0, 0], hd: [0, 0, 0], feet: { L: [0.1, B.ankle, 0], R: [-0.1, B.ankle, 0] }, fp: { L: [0, 0.16, 0], R: [0, -0.16, 0] }, arm: { L: REST(1), R: REST(-1) }, sit: 0, lift: 0, gaze: [0, 0], face: {} }; }

function gait(p, dist, size, run) {
  const C = run ? 1.62 : 0.98, st = run ? 0.36 : 0.6, ph = dist / size / C, half = (C * st) / 2;
  for (const [S, off, s] of [['L', 0, 1], ['R', 0.5, -1]]) {
    const u = (((ph + off) % 1) + 1) % 1; let z, y = 0, pitch = 0;
    if (u < st) { const k = u / st; z = lerp(half, -half, k); pitch = k < 0.18 ? lerp(-0.32, 0, k / 0.18) : k > 0.68 ? lerp(0, 0.62, (k - 0.68) / 0.32) : 0; y = pitch > 0 ? pitch * 0.075 : 0; }
    else { const k = (u - st) / (1 - st); z = lerp(-half, half, smooth(k)); y = sin(k * PI) * (run ? 0.27 : 0.085) + 0.046 * (1 - k); pitch = lerp(run ? 1.1 : 0.62, -0.32, smooth(k)); }
    p.feet[S] = [0.066 * s, B.ankle + y, z]; p.fp[S] = [pitch, 0.05 * s, 0];
    const a = -cos((ph + off) * 2 * PI), sw = run ? 0.62 : 0.42;
    p.arm[S] = run ? { h: [0.03 * s - 0.05 * s * a, -0.17 + 0.1 * a, 0.1 + 0.2 * a], pole: [0.25 * s, -0.4, -1], r: [0, 0, 0], curl: 1.3 } : { h: [0.05 * s, -0.42 + 0.05 * abs(a), 0.045 + sw * 0.45 * a], pole: [0.3 * s, -0.1, -1], r: [0, 0, 0], curl: 0.45 };
  }
  const b = cos(ph * 4 * PI);
  p.hips[1] = (run ? -0.05 : -0.022) + (run ? -0.045 : -0.017) * b; p.hips[0] = 0.014 * sin(ph * 2 * PI);
  p.hr = [run ? 0.16 : 0.03, 0.09 * sin(ph * 2 * PI + PI / 2), 0.025 * sin(ph * 2 * PI)]; p.ch = [run ? 0.14 : 0.03, -0.15 * sin(ph * 2 * PI + PI / 2), 0]; p.hd = [run ? -0.16 : -0.02, 0.06 * sin(ph * 2 * PI + PI / 2), 0];
}
const posture = (p, kind, c) => {
  if (kind === 'sit') { const y = c.seat / c.size + 0.09; p.hips = [0, y - B.hip, -0.02]; p.hr = [-0.05, 0, 0]; const reach = max(B.ankle, y - 0.62); p.feet = { L: [0.1, reach, 0.35], R: [-0.1, reach, 0.35] }; p.sit = 1; for (const s of [1, -1]) p.arm[s > 0 ? 'L' : 'R'] = { h: [-0.055 * s, -0.255, 0.275], pole: [0.6 * s, -0.3, -0.6], r: [0, 0, 0], curl: 0.3 }; }
  if (kind === 'kneel') { p.hips = [0, -0.33, 0]; p.kneel = 1; p.feet = { L: [0.1, 0.05, -0.31], R: [-0.1, 0.05, -0.31] }; p.fp = { L: [1.35, 0, 0], R: [1.35, 0, 0] }; p.sit = 0.15; }
  if (kind === 'lie') { p.lie = 1; p.hips = [0, (c.seat + 0.015) / c.size + 0.125 - B.hip, -0.02]; p.hr = [-PI / 2, 0, 0]; p.arm.L = { h: [-0.1, -0.29, 0.2], pole: [1, 0, -0.4], r: [0, 0, 0], curl: 0.3 }; p.hd = [0.3, 0, 0]; }
  if (kind === 'swim') { p.lie = 1; p.swim = 1; p.hips = [0, -0.18, 0]; p.hr = [1.42, 0, 0]; p.hd = [-0.85, 0, 0]; }
  if (kind === 'floor') { p.hips = [0, 0.14 - B.hip, 0]; p.hr = [-0.12, 0, 0]; p.feet = { L: [0.14, B.ankle, 0.52], R: [-0.12, B.ankle, 0.42] }; p.sit = 1; for (const s of [1, -1]) p.arm[s > 0 ? 'L' : 'R'] = { h: [0.12 * s, -0.33, -0.2], pole: [0.4 * s, 0, -1], r: [-0.9, 0, 0], curl: 0 }; }
};
const both = (p, f) => { p.arm.L = { ...p.arm.L, ...f(1) }; p.arm.R = { ...p.arm.R, ...f(-1) }; };
const HOLD = { phone: { h: [0.03, -0.11, 0.26], look: 1 }, bag: { down: 1 }, lunchbox: { down: 1 }, letter: { h: [0.03, -0.1, 0.3], look: 1 }, money: { h: [0.03, -0.12, 0.3] }, flowers: { h: [0.07, -0.14, 0.24] }, plate: { h: [0.02, -0.16, 0.29], flat: 1 }, cup: { h: [0.02, -0.12, 0.26] }, book: { h: [0.06, -0.13, 0.27], look: 1 }, umbrella: { h: [-0.1, -0.13, 0.2] }, broom: { h: [0.0, -0.2, 0.25] }, medal: { h: [0.05, 0.02, 0.28] }, gift: { h: [0.1, -0.17, 0.28], two: 1, flat: 1 }, photo: { h: [0.06, -0.1, 0.27], look: 1 }, key: { h: [0.03, -0.1, 0.3] }, candle: { h: [0.08, -0.14, 0.26] } };

const holdArm = (prop) => { const H = HOLD[prop]; return !H ? REST(-1) : H.down ? { ...REST(-1), h: [-0.06, -0.425, 0.03], curl: 1.45 } : { h: H.h, pole: [-0.7, -0.9, -0.1], r: [-0.15, 0, 0], curl: H.flat ? 0.5 : 1.1 }; };
const holdTilt = (prop) => (prop === 'phone' ? [-0.5, 0, 0] : [0, 0, 0]);
const mixArm = (a, b, t) => ({ h: lerpV(a.h, b.h, t), pole: lerpV(a.pole, b.pole, t), r: lerpV(a.r || [0, 0, 0], b.r || [0, 0, 0], t), curl: lerp(a.curl, b.curl, t) });
HOLD.ball = { h: [0.03, -0.17, 0.26] };
// Body for one action. `a` = {act, t (time since it began), dur, emo, prop, talking, energy}
function act(c, a) {
  const p = base(), { act: A, t } = a, sd = c.seed, k = (d = 0.4, at = 0) => ease(t, at, at + d);
  if (a.moving) gait(p, a.dist, c.size, a.moving === 'run');
  else posture(p, a.posture, c);
  const br = sin(t * 1.9 + sd); p.ch[0] += 0.014 * br; p.hips[1] += a.moving || p.lie ? 0 : -0.006 - 0.004 * br;
  if (!a.moving && !p.lie && a.posture !== 'floor') { p.hips[0] += a.posture ? 0 : 0.016 * sin(t * 0.55 + sd); p.hr[2] += a.posture ? 0 : 0.018 * sin(t * 0.55 + sd); p.ch[2] -= 0.02 * sin(t * 0.55 + sd); }
  if (a.shuffle) for (const S of ['L', 'R']) { const f = a.shuffle[S]; p.feet[S] = add(p.feet[S], [f[0], f[1], f[2]]); } // small real steps instead of gliding
  if (a.listen > 0 && !a.talking && !a.moving) { const n = a.listen * 0.42 + sd * 0.13, u = n - floor(n); p.hd[0] += 0.075 * sin(clamp(u / 0.22) * PI * 2) * (floor(n) % 2 ? 1 : 0.25); p.ch[0] += 0.02 * smooth(a.listen); } // listeners nod and lean in now and then
  { const c2 = a.clock ?? t; p.hd[0] += 0.035 * wobble(c2 * 0.8, sd); p.hd[1] += 0.07 * wobble(c2 * 0.6, sd + 3); }
  const arms = !a.moving || !/walk|run|stand|talk/.test(A);
  const say = a.say ?? (a.talking ? smooth(t / 0.35) : 0), ck = a.clock ?? t; if (say > 0 && !p.lie && !a.prop) { // small hand gestures while speaking
    const g = a.energy ?? 0.7, w = (s) => { const n = ck * 2.1 + sd + (s > 0 ? 0 : 1.9); return { h: [-0.035 * s + 0.05 * s * sin(n), -0.23 + 0.075 * g * sin(n * 1.3 + 1), 0.235 + 0.05 * cos(n * 0.9)], pole: [0.65 * s, -0.45, -0.6], r: [0, 0.35 * s, 0], curl: 0.25 + 0.2 * sin(n) }; };
    const on = say * min(1, g); for (const [S, s] of [['L', 1], ['R', -1]]) { if (s > 0 && g < 0.6 && !a.posture) continue; const q = w(s), r = p.arm[S]; p.arm[S] = { h: lerpV(r.h, q.h, on), pole: q.pole, r: lerpV(r.r, q.r, on), curl: q.curl }; }
    p.hd[0] += 0.05 * say * g * sin(ck * 4.1 + sd); p.hd[2] += 0.035 * say * sin(ck * 1.7); p.ch[1] += 0.05 * say * sin(ck * 1.3 + sd);
  }
  const R = (o) => { p.arm.R = { ...p.arm.R, ...o }; }, Lf = (o) => { p.arm.L = { ...p.arm.L, ...o }; };
  const HB = 0.245 * (c.big - 1); // bigger heads need higher hands
  if (arms) switch (A) {
    case 'wave': R({ h: [-0.29, 0.17, 0.12 + 0.02 * sin(t * 9)], pole: [-1, -0.5, 0], r: [0, 1.4, 0.42 * sin(t * 9)], curl: 0 }); break;
    case 'point': R({ h: lerpV(REST(-1).h, [-0.06, 0.03, 0.43], back(t / 0.35)), pole: [-0.6, -0.8, 0], r: [0, 0, 0], curl: 0.0 }); p.ch[1] = 0.18; break;
    case 'pray': both(p, (s) => ({ h: [-0.118 * s, -0.05, 0.25], pole: [1 * s, -0.5, 0], r: [-0.55, 0, 0.62 * s], curl: 0 })); p.hd[0] += 0.3; p.face.lid = 0.95; break;
    case 'hug': both(p, (s) => ({ h: [-0.12 * s, s > 0 ? 0.03 : -0.08, 0.36], pole: [1 * s, -0.25, 0.1], r: [0, 0, 0.75 * s], curl: 0.25 })); p.hd = [0.12, 0, 0.2]; p.ch[0] += 0.12; p.ch[2] += 0.03 * sin(t * 1.4); break;
    case 'holdhands': both(p, (s) => ({ h: [-0.1 * s, -0.21, 0.31], pole: [0.6 * s, -0.8, -0.2], r: [0, 0, 0], curl: 0.8 })); break;
    case 'mano': { const q = ease(t, 0.1, 0.7) - ease(t, 2.0, 2.6); R({ h: lerpV(REST(-1).h, [0.13, 0.12 + HB, 0.33], q), pole: [-0.8, -0.8, 0], r: [-0.5, 0, 0], curl: 0.5 }); p.ch[0] += 0.42 * q; p.hd[0] += 0.42 * q; break; }
    case 'wipe': { const s = sin(t * 5); R({ h: [0.085 + 0.02 * s, 0.3 + HB, 0.27 + HB * 0.8], pole: [-1, -0.5, 0.2], r: [-0.3, 0, -0.3], curl: 1.0 }); p.hd[0] += 0.12; break; }
    case 'cover': both(p, (s) => ({ h: [-0.1 * s, 0.24 + HB, 0.3 + HB], pole: [1 * s, -0.6, 0.1], r: [-0.25, 0, 0.35 * s], curl: 0.2 })); p.hd[0] += 0.2; p.ch[0] += 0.12; break;
    case 'think': R({ h: [0.085, 0.13 + HB * 0.7, 0.255 + HB * 0.6], pole: [-0.6, -1, 0], r: [-0.3, 0, 0], curl: 1.1 }); Lf({ h: [-0.2, -0.17, 0.2], pole: [0.8, -0.8, 0], curl: 0.4 }); p.gaze = [0.3, 0.35]; break;
    case 'cheer': { const j = abs(sin(t * 6)); both(p, (s) => ({ h: [0.13 * s, 0.38 - 0.06 * j, 0.05], pole: [1 * s, 0, 0.2], r: [0, 0, 0], curl: 1.4 })); if (!a.posture) p.lift = 0.1 * j; break; }
    case 'clap': { const o = 0.05 + 0.07 * abs(sin(t * 9)); both(p, (s) => ({ h: [(-0.155 + o) * s, -0.06, 0.27], pole: [1 * s, -0.5, 0], r: [-0.5, 0, 0.55 * s], curl: 0.1 })); break; }
    case 'dance': { const w = sin(t * 5.6); p.hips[0] = 0.07 * w; p.hips[1] = -0.055 + 0.03 * cos(t * 11.2); p.hr = [0, 0.2 * w, -0.12 * w]; p.ch = [0, -0.25 * w, 0.16 * w]; p.hd = [0, 0, -0.1 * w]; both(p, (s) => ({ h: [0.16 * s, 0.03 + 0.17 * sin(t * 5.6 + s), 0.24], pole: [0.8 * s, -0.8, 0], curl: 0.7, r: [0, 0, 0] })); break; }
    case 'jump': { const u = (t % 1.15) / 1.15, cr = u < 0.28 ? sin(u / 0.28 * PI / 2) : u < 0.38 ? 1 - (u - 0.28) / 0.1 : u > 0.82 ? sin((u - 0.82) / 0.18 * PI) * 0.8 : 0, air = u > 0.33 && u < 0.83 ? sin(((u - 0.33) / 0.5) * PI) : 0; p.hips[1] = -0.17 * cr; p.lift = 0.42 * air; p.ch[0] += 0.35 * cr; for (const S of ['L', 'R']) { p.feet[S][1] += 0.1 * air; p.fp[S][0] = 0.6 * air; } both(p, (s) => ({ h: lerpV([0.08 * s, -0.36, -0.2], [0.17 * s, 0.34, 0.12], air), pole: [0.8 * s, 0, -0.6], curl: 0.6 })); break; }
    case 'climb': { const u = t * 1.1; for (const [S, s, o] of [['L', 1, 0], ['R', -1, 0.5]]) { const q = (u + o) % 1, y = q < 0.6 ? lerp(0.36, 0, q / 0.6) : lerp(0, 0.36, smooth((q - 0.6) / 0.4)), y2 = (u + o + 0.5) % 1, yy = y2 < 0.6 ? lerp(0.32, 0, y2 / 0.6) : lerp(0, 0.32, smooth((y2 - 0.6) / 0.4)); p.feet[S] = [0.1 * s, 0.06 + y, 0.17]; p.arm[S] = { h: [-0.02 * s, 0.04 + yy, 0.27], pole: [0.8 * s, -0.8, 0], r: [-0.4, 0, 0], curl: 1.4 }; } p.lift = (0.36 / 0.6) * u; p.hd[0] = -0.4; p.ch[0] = 0.05; break; }
    case 'swim': for (const [S, s, o] of [['L', 1, 0], ['R', -1, PI]]) { const w = t * 3.4 + o; p.arm[S] = { h: [0.12 * s, 0.4 * cos(w), 0.3 * sin(w)], pole: [1 * s, 0, -0.3], r: [0, 0, 0], curl: 0.1 }; } p.ch[1] = 0.28 * sin(t * 3.4); p.lift = 0.02 * sin(t * 3.4); break;
    case 'eat': { const u = (t % 2.2) / 2.2, m = u < 0.35 ? smooth(u / 0.35) : u < 0.55 ? 1 : 1 - smooth((u - 0.55) / 0.35); R({ h: lerpV([0.08, -0.17, 0.3], [0.125, 0.16 + HB, 0.31 + HB * 0.8], m), pole: [-0.9, -0.6, 0], r: [-0.4 * m, 0, 0], curl: 0.9 }); Lf({ h: [-0.12, -0.2, 0.29], pole: [0.8, -0.8, 0], curl: 0.6 }); p.hd[0] += 0.12 + 0.05 * sin(t * 8) * (m < 0.4 ? 1 : 0); p.gaze = [0, -0.35]; if (m > 0.75) p.face.open = 0.5; break; }
    case 'cook': { R({ h: [0.03 + 0.05 * cos(t * 4), -0.14, 0.3 + 0.045 * sin(t * 4)], pole: [-0.9, -0.5, -0.2], r: [-0.3, 0, 0], curl: 1.4 }); Lf({ h: [0.02, -0.2, 0.28], pole: [0.9, -0.6, -0.1], curl: 1.1 }); p.hd[0] += 0.24; p.gaze = [0, -0.45]; break; }
    case 'sweep': { const w = sin(t * 3.2); R({ h: [0.06 + 0.07 * w, -0.13, 0.27], pole: [-1, -0.5, -0.2], curl: 1.45, r: [0, 0, 0] }); Lf({ h: [-0.15 + 0.08 * w, -0.02, 0.27], pole: [1, -0.5, 0], curl: 1.45, r: [0, 0, 0] }); p.ch = [0.16, 0.22 * w, 0]; p.hd[0] = 0.18; p.gaze = [0, -0.45]; p.propTilt = [0.35 + 0.0 * w, 0, 0.32 * w]; break; }
    case 'call': R({ h: [-0.125 * c.big + 0.0, 0.225 + HB * 1.1, 0.075], pole: [-0.9, -0.9, 0.1], r: [-0.1, 0, 0.25], curl: 1.1 }); p.hd[2] = -0.08; p.propTilt = [0.12, -PI / 2, 0.1]; break;
    case 'text': case 'read': case 'write': { const h = A === 'read' ? 0.02 : -0.05; R({ h: [0.07, h - 0.08, 0.29], pole: [-0.8, -0.9, 0], r: [-0.4, 0, 0], curl: 1.0 }); Lf({ h: [-0.105 + (A === 'write' ? 0.015 * sin(t * 13) : 0), h - 0.08, 0.3], pole: [0.8, -0.9, 0], r: [-0.4, 0, 0], curl: 0.9 }); p.hd[0] += 0.24; p.gaze = [-0.05, -0.4]; p.propTilt = [-0.6, 0, 0]; if (A !== 'text') p.propShift = [0.07, 0, 0]; break; }
    case 'give': { if (a.touch) break; const q = back(t / 0.6); R({ h: lerpV([0.03, -0.16, 0.2], [0.06, -0.09, 0.42], q), pole: [-0.5, -1, 0], r: [-0.2, 0, 0], curl: a.prop ? 1.0 : 0.2 }); p.ch[0] += 0.1 * q; break; }
    case 'reach': R({ h: lerpV(REST(-1).h, [0.02, 0.1, 0.42], back(t / 0.5)), pole: [-0.5, -1, 0], r: [0, 1.0, 0], curl: 0.05 }); p.ch[0] += 0.12; break;
    case 'carry': both(p, (s) => ({ h: [-0.05 * s, -0.19, 0.27], pole: [0.6 * s, -0.9, -0.2], r: [-0.2, 0, 0], curl: 0.9 })); p.ch[0] -= 0.07; break;
    case 'crossarms': R({ h: [0.2, -0.125, 0.2], pole: [-1, -0.7, -0.1], r: [0, 0.4, 0], curl: 0.4 }); Lf({ h: [-0.2, -0.165, 0.235], pole: [1, -0.7, -0.1], r: [0, -0.4, 0], curl: 0.4 }); break;
    case 'hips': both(p, (s) => ({ h: [0.02 * s, -0.285, 0.055], pole: [1 * s, 0, -0.35], r: [0, 0, -0.7 * s], curl: 0.5 })); break;
    case 'shrug': { const q = sin(PI * clamp(t / 1.5)); both(p, (s) => ({ h: lerpV(REST(s).h, [0.12 * s, -0.15, 0.24], q), pole: [0.6 * s, -1, -0.3], r: [0, 1.5 * s * q, 0], curl: 0.1 })); p.hd[2] = 0.14 * q; p.shoulder = 0.03 * q; break; }
    case 'nod': p.hd[0] += 0.2 * sin(t * 6) * (1 - ease(t, 1.4, 2)); break;
    case 'shake': p.hd[1] += 0.38 * sin(t * 6.5) * (1 - ease(t, 1.5, 2.2)); break;
    case 'bow': { const q = ease(t, 0, 0.6) - ease(t, 1.5, 2.2); p.hr[0] = 0.55 * q; p.hips[2] = -0.09 * q; p.ch[0] += 0.4 * q; p.hd[0] += 0.3 * q; break; }
    case 'shiver': both(p, (s) => ({ h: [-0.2 * s, -0.09, 0.18], pole: [0.8 * s, -1, -0.1], curl: 0.6 })); p.hips[0] += 0.006 * sin(t * 45); p.ch[0] += 0.14; p.hd[0] += 0.14; break;
    case 'drive': both(p, (s) => ({ h: [-0.03 * s, -0.12 + 0.025 * sin(t * 1.3) * s, 0.36], pole: [0.8 * s, -0.8, 0], curl: 1.45, r: [0, 0, 0.2 * s] })); break;
    case 'drink': { const u = (t % 3.2) / 3.2, m = u < 0.25 ? smooth(u / 0.25) : u < 0.62 ? 1 : 1 - smooth((u - 0.62) / 0.25), tip = smooth((u - 0.27) / 0.1) - smooth((u - 0.54) / 0.09); R(holdArm('cup')); p.sip = m; p.propTilt = [-0.75 * tip, 0, 0]; p.hd[0] -= 0.13 * tip; if (tip > 0.3) p.face.open = 0.16; break; }
    case 'type': both(p, (s) => ({ h: [-0.06 * s, -0.18, 0.3], pole: [0.7 * s, -0.8, -0.3], r: [0, 0, 0], curl: 0.45 + 0.18 * sin(t * 17 + s * 2) })); p.hd[0] += 0.2; p.gaze = [0, -0.35]; break;
    case 'handshake': R({ curl: lerp(0.35, 0.75, a.touch?.R?.w || 0) }); break;
    case 'opendoor': case 'closedoor': R({ curl: lerp(0.35, 1.1, a.touch?.R?.w || 0) }); break;
    case 'knock': R({ curl: lerp(0.35, 1.5, a.touch?.R?.w || 0) }); break;
    case 'sleep': p.face.lid = 1; p.face.open = 0.08; p.ch[0] += 0.03 * sin(t * 1.4); break;
    case 'wake': { const q = ease(t, 0.5, 1.7); p.face.lid = 1 - ease(t, 0.15, 0.6) * 0.95; p.hr[0] = lerp(-PI / 2, -0.2, q); p.hips[1] += -0.03 * q; p.hd[0] = lerp(0.3, 0, q); p.wake = q; p.sit = q; both(p, (s) => ({ h: lerpV(p.arm[s > 0 ? 'L' : 'R'].h, [0.1 * s, -0.36, -0.12], q), pole: [0.3 * s, 0, -1], r: [-0.6 * q, 0, 0], curl: 0.1 })); break; }
  }
  if (a.touch && /pickup|putdown|drop|throw|take|catch|give/.test(A)) {
    const s = a.touch.s, held = holdArm(a.touch.prop), free = REST(-1), slow = 1 + 0.6 * (HEAVY[a.touch.prop] || 0), gets = /pickup|take|catch/.test(A), k = gets ? ease(s, 0, 0.3 * slow) : 1 - ease(s, 0, 0.3), grip = gets ? ease(s, -0.18, 0.02) : 1 - ease(s, -0.02, 0.14);
    p.arm.R = mixArm(free, held, k); p.arm.R.curl = lerp(0.12, held.curl > 1.2 ? 1.3 : Math.max(0.8, held.curl), max(grip, gets ? 0 : k * 0));
    if (HOLD[a.touch.prop]?.two) { p.propShift = [0.075 * (gets ? k : 1 - ease(s, -0.55, -0.1)), 0, 0]; p.arm.L = mixArm(REST(1), { h: [-0.1, -0.17, 0.28], pole: [0.7, -0.9, -0.1], curl: 0.5 }, k); }
    const T0 = restTilt(a.touch.prop), T1 = holdTilt(a.touch.prop); p.propTilt = A === 'pickup' ? lerpV(T0, T1, ease(s, 0.15, 0.5)) : A === 'putdown' ? lerpV(T1, T0, ease(s, -0.5, -0.05)) : T1;
    const see = (a.touch.R?.w || 0); if (/pickup|putdown/.test(A)) { p.hd[0] += 0.26 * see; p.hd[1] -= 0.3 * see; p.gaze = [-0.2 * see, -0.35 * see]; } if (A === 'drop') { const q = ease(s, 0.05, 0.4); p.hd[0] += 0.3 * q; p.gaze = [0, -0.4 * q]; }
    if (A === 'throw') { p.ch[1] = -0.3 * ease(s, -0.75, -0.35) + 0.5 * ease(s, -0.3, 0.05) - 0.2 * ease(s, 0.1, 0.6); p.hips[1] -= 0.04 * ease(s, -0.7, -0.35) * (1 - ease(s, -0.25, 0)); }
  }
  if (a.touch) p.touch = a.touch;
  if (a.prop && !a.touch && !/drink|type|call|text|read|write|sweep|give|wave|hug|wipe|cover|climb|swim|drive|cook|eat/.test(A)) {
    const H = HOLD[a.prop]; if (H.down) { if (!a.moving) R({ h: [-0.06, -0.425, 0.03], curl: 1.45 }); else p.arm.R.curl = 1.45; } else { R({ h: H.h, pole: [-0.7, -0.9, -0.1], r: [-0.15, 0, 0], curl: H.flat ? 0.5 : 1.1 }); if (H.two) Lf({ h: [-H.h[0], H.h[1], H.h[2]], pole: [0.7, -0.9, -0.1], curl: 0.5 }); if (H.look && !a.talking) { p.hd[0] += 0.18; p.gaze = [0, -0.4]; } }
    if (H.two) p.propShift = [0.075, 0, 0];
  }
  if (A === 'fall') { const q = ease(t, 0, 0.5), z = base(); p.hips = lerpV(z.hips, p.hips, q); p.hr = lerpV([0, 0, 0], p.hr, q); }
  return p;
}

const EYE_OPEN = -0.78, EYE_SHUT = 1.42;
// Turn a high-level pose into joint rotations.
function solve(c, p, a, F) {
  const q = {}, pos = {}, morph = {}, vis = {};
  const E = (r) => euler(r[0], r[1], r[2]);
  const sho = B.shoulder * (0.6 + (c.wide || 1) * 0.4) * 0.97, GR = (s) => [-0.028 * s, -0.062, 0];
  const torso = (lean) => { const hq = E([p.hr[0] + lean * 0.55, p.hr[1], p.hr[2]]), sq = euler(p.ch[0] * 0.4 + (F.chest || 0) + lean * 0.3, p.ch[1] * 0.4, p.ch[2] * 0.4), cq = euler(p.ch[0] * 0.6 + lean * 0.35, p.ch[1] * 0.6, p.ch[2] * 0.6), hp = add([0, B.hip, 0], add(p.hips, [0, -0.1 * lean, -0.1 * lean])), sp = add(hp, qrot(hq, [0, B.spine, 0])), s2 = qmul(hq, sq); return { hq, sq, cq, hp, chestQ: qmul(s2, cq), chestP: add(sp, qrot(s2, [0, B.chest, 0])) }; };
  const wrist = (H, at, s) => sub(at, qrot(H, GR(s)));
  let lean = 0; if (p.touch && !p.lie) for (const [S, s] of [['L', 1], ['R', -1]]) { const T = p.touch[S]; if (!T || T.w <= 0) continue; const far = (k) => { const b = torso(k); return len(sub(wrist(T.H, T.at, s), add(b.chestP, qrot(b.chestQ, [sho * s, 0.178, 0])))); }, most = (B.upper + B.fore) * 0.985; if (far(0) > most) { let hi = 0, best = far(0); for (let k = 0.05; k <= 1.3; k += 0.05) { const d = far(k); if (d < best) { best = d; hi = k; } if (d <= most) break; } if (best <= most) { let lo = max(0, hi - 0.05); for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; far(m) > most ? (lo = m) : (hi = m); } } lean = max(lean, hi * T.w); } } // bend towards anything out of reach
  const body = torso(lean); if (lean) { const b = body; p.hr = [p.hr[0] + lean * 0.55, p.hr[1], p.hr[2]]; p.hips = sub(b.hp, [0, B.hip, 0]); }
  const hipsQ = E(p.hr), hipsP = add([0, B.hip, 0], p.hips);
  q.hips = hipsQ; pos.hips = hipsP; pos.root = [0, p.lift || 0, 0];
  q.spine = body.sq; q.chest = body.cq;
  const chestW = qmul(hipsQ, qmul(q.spine, q.chest)), chestP = add(add(hipsP, qrot(hipsQ, [0, B.spine, 0])), qrot(qmul(hipsQ, q.spine), [0, B.chest, 0]));
  const hd = F.head || [0, 0, 0];
  const hy = clamp(p.hd[1] + hd[1] + (a.lookYaw || 0), -1.15, 1.15), hx = p.hd[0] + hd[0] + (a.lookPitch || 0) - lean * 0.5;
  q.neck = euler(hx * 0.35, hy * 0.4, p.hd[2] * 0.4); q.head = euler(hx * 0.65, hy * 0.6, p.hd[2] * 0.6 + hd[2]);
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    if (p.lie) { // lying and swimming use free legs
      const w = p.swim ? 0.32 * sin(a.t * 7 + (s > 0 ? 0 : PI)) : 0, k = p.wake || 0;
      q[`thigh${S}`] = euler(-1.3 * k + w + (p.swim ? 0 : -0.06), 0, 0.05 * s); q[`shin${S}`] = euler((p.swim ? 0.18 : 0.1) + 0.12 * k, 0, 0); q[`foot${S}`] = euler(p.swim ? 1.0 : 0.5, 0, 0);
    } else {
      const j = add(hipsP, qrot(hipsQ, [B.hipx * s, 0, 0])), [u, l] = ik2(qrot(qinv(hipsQ), sub(p.feet[S], j)), B.thigh, B.shin, p.kneel ? [0, -1, 0.35] : [0.12 * s, 0.05, 1]);
      q[`thigh${S}`] = u; q[`shin${S}`] = l; q[`foot${S}`] = qmul(qinv(qmul(hipsQ, qmul(u, l))), E(p.fp[S]));
    }
    const A = p.arm[S]; let [u, l] = ik2(A.h, B.upper, B.fore, A.pole, -1), h = E(A.r), T = p.touch?.[S];
    if (s < 0 && p.sip) { const hq = qmul(chestW, qmul(q.neck, q.head)), nk = add(add(chestP, qrot(chestW, [0, B.neck, 0])), qrot(qmul(chestW, q.neck), [0, 0.02, 0])), lip = add(nk, qrot(hq, [0, 0.148 * c.big, 0.012 + 0.238 * c.big])); T = { w: p.sip, H: qx(-1.45), at: sub(lip, qrot(E(p.propTilt), [0, 0.056, -0.034])) }; } // the rim of the cup meets the lips
    if (T && T.w > 0) { const w0 = qrot(qinv(chestW), sub(wrist(T.H, T.at, s), add(chestP, qrot(chestW, [sho * s, 0.178, 0])))), [u2, l2] = ik2(w0, B.upper, B.fore, T.pole || [0.8 * s, -0.8, -0.2], -1), h2 = qmul(qinv(qmul(chestW, qmul(u2, l2))), T.H); u = slerp(u, u2, T.w); l = slerp(l, l2, T.w); h = slerp(h, h2, T.w); }
    q[`arm${S}`] = u; q[`fore${S}`] = l; q[`hand${S}`] = h;
    const cu = A.curl; q[`fingA${S}`] = qz(-s * cu * 0.85); q[`fingB${S}`] = qz(-s * cu * 1.0); q[`thumb${S}`] = euler(-0.55 + cu * 0.25, 0, -s * cu * 0.55);
    const chestQ = qmul(hipsQ, qmul(q.spine, q.chest)), handQ = qmul(chestQ, qmul(u, qmul(l, q[`hand${S}`])));
    q[`prop${S}`] = qmul(qinv(handQ), E(p.propTilt || (a.prop === 'phone' ? [-0.5, 0, 0] : [0, 0, 0])));
  }
  pos.propR = p.propShift ? add([0.028, -0.062, 0], qrot(q.propR, p.propShift)) : [0.028, -0.062, 0];
  // face
  const blinkT = (a.clock + c.seed * 0.37) % (2.6 + (c.seed % 5) * 0.35), blink = blinkT < 0.16 ? sin((blinkT / 0.16) * PI) : 0;
  const lid = clamp(max(p.face.lid ?? 0, F.lid || 0) + (p.face.lid === undefined ? 0 : 0), -0.3, 1), shut = max(lid, blink * (1 - max(0, lid)) + max(0, lid)), up = shut < 0 ? shut * 0.4 : shut;
  const gx = clamp((a.gazeX || 0) + p.gaze[0] + 0.12 * Math.sign(sin(a.clock * 0.9 + c.seed)) * smooth(abs(sin(a.clock * 0.9 + c.seed)) * 3 - 1.6), -0.6, 0.6), gy = clamp(p.gaze[1] + (a.gazeY || 0), -0.5, 0.45);
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    q[`eye${S}`] = euler(-gy, gx, 0);
    q[`lid${S}`] = qmul(qz(-(F.br || 0) * 0.5 * s), qx(lerp(EYE_OPEN, EYE_SHUT, up) + 0.28 * max(0, -gy) * (1 - max(0, up))));
    q[`low${S}`] = qx(-lerp(EYE_OPEN - 0.35, 0.05, clamp((F.low || 0) + max(0, shut - 0.8) * 1.2)));
    q[`brow${S}`] = qz(-(F.br || 0) * s); pos[`brow${S}`] = [0, (F.by || 0) + (F.skew || 0) * s + 0.016 * (a.talking ? max(0, wobble(a.t * 1.6, c.seed)) : 0) - 0.012 * blink, 0];
    const tr = F.tears || 0, u = ((a.clock * 0.55 + (s > 0 ? 0 : 0.45)) % 1); vis[`tear${S}`] = tr > 0.5; pos[`tear${S}`] = [0.012 * s * sin(u * 3), -0.1 * u * u, 0.0];
  }
  const [mo, mw] = a.mouth || [0, 0], open = clamp(max(mo, (F.open || 0) * (1 - 0.5 * (a.say ?? (a.talking ? 1 : 0))), p.face.open || 0));
  morph.curve = (F.curve || 0) * (1 - 0.3 * (a.say ?? (a.talking ? 1 : 0))); morph.open = open; morph.wide = clamp((F.wide || 0) * (1 - 0.6 * min(1, mo * 2)) + mw * min(1, mo * 2), -0.9, 1); morph.sit = p.lie ? p.sit : max(p.sit, 0.6 * max(0, ...['L', 'R'].map((S) => qrot(q[`thigh${S}`], [0, -1, 0])[2]))); // cloth follows a raised knee
  morph.flare = p.lie || p.sit ? 0 : clamp(1.15 * max(0, ...['L', 'R'].map((S) => Math.abs(qrot(q[`thigh${S}`], [0, -1, 0])[2]))) - 0.2);
  return { q, pos, morph, vis };
}
const mixFace = (a, b, t) => { const o = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) o[k] = k === 'head' ? lerpV(a[k] || [0, 0, 0], b[k] || [0, 0, 0], t) : lerp(a[k] || 0, b[k] || 0, t); return o; };
const mixPose = (A, B2, t) => { const o = { q: {}, pos: {}, morph: {}, vis: t > 0.5 ? B2.vis : A.vis }; for (const k in B2.q) o.q[k] = slerp(A.q[k] || QI, B2.q[k], t); for (const k in B2.pos) o.pos[k] = A.pos[k] ? lerpV(A.pos[k], B2.pos[k], t) : B2.pos[k]; for (const k in B2.morph) o.morph[k] = lerp(A.morph[k], B2.morph[k], t); return o; };

// c: {size, seed, big, seat}. now/prev: beats {act, emo, posture, prop, start, moving, dist...}
export function pose(c, now, prev, clock) {
  const face = (b) => EMOTIONS[b.emo] || EMOTIONS.neutral, t = clock - now.start, w = prev ? smooth(t / 0.45) : 1;
  const F = prev ? mixFace(face(prev), face(now), smooth(t / 0.3)) : face(now);
  const one = (b) => solve(c, act(c, { ...b, t: clock - b.start, clock }), { ...b, t: clock - b.start, clock }, F);
  const N = one(now); if (w >= 1) return N;
  return mixPose(one({ ...prev, mouth: now.mouth, shuffle: now.shuffle, listen: now.listen }), N, w);
}

/** World place of a hand's grip: { pos, quat }. p: { x, z, yaw, size, ps }, wide: how broad the body is. */
export function gripOf(p, wide = 1, S = 'R') {
  const { q, pos } = p.ps, s = S === 'L' ? 1 : -1; let P = [0, 0, 0], Q = QI; const step = (off, r) => { P = add(P, qrot(Q, off)); Q = qmul(Q, r); };
  step(pos.hips, q.hips); step([0, B.spine, 0], q.spine); step([0, B.chest, 0], q.chest); step([B.shoulder * s * (0.6 + wide * 0.4) * 0.97, 0.178, 0], q[`arm${S}`]); step([0, -B.upper, 0], q[`fore${S}`]); step([0, -B.fore, 0], q[`hand${S}`]); step(S === 'R' ? pos.propR : [-0.028, -0.062, 0], q[`prop${S}`]);
  const y = qy(p.yaw), w = qrot(y, P); return { pos: [p.x + w[0] * p.size, (pos.root[1] + w[1]) * p.size, p.z + w[2] * p.size], quat: qmul(y, Q) };
}
/** Hand turned so the fingers point forward: grip for the side of a thing, flat for a keyboard. */
export const GRIP = qx(-1.15), typing = (s) => (s < 0 ? qbasis([0, -1, 0], [0, 0, -1], [1, 0, 0]) : qbasis([0, 1, 0], [0, 0, -1], [-1, 0, 0]));
