// Builds a character as a tree of joints with shapes attached. Units are metres, +Z is forward, +X is the character's left.
import * as M from './mesh.js';
import { euler, qx, qz, qy, rng, clamp } from './math.js';
const { sin, cos, sqrt, PI, max, abs } = Math;
export const BODY = { hip: 0.72, thigh: 0.34, shin: 0.32, ankle: 0.06, spine: 0.07, chest: 0.17, neck: 0.245, upper: 0.235, fore: 0.215, shoulder: 0.172, hipx: 0.085 };
const HY = 0.265; // head centre above the neck joint

const hw = (t) => 0.245 * (1 + 0.07 * sin(max(0, t - 0.45) * PI) ), hd = (t) => 0.228 * (1 + 0.03 * sin(max(0, t - 0.5) * PI * 1.4));
const HH = 0.262;
const headPt = (u, t, k = 1) => { const a = t * PI, r = sin(a) ** 0.92, th = u * 2 * PI; return [hw(t) * r * sin(th) * k, HH * cos(a) * k, hd(t) * r * cos(th) * k * (cos(th) < 0 ? 1.04 : 1)]; };
const faceZ = (x, y) => { const c = clamp(y / HH, -0.99, 0.99), t = Math.acos(c) / PI, r = sin(t * PI) ** 0.92; return hd(t) * r * sqrt(max(0.02, 1 - (x / (hw(t) * r)) ** 2)); };
// Hair or hat shell that follows the skull down to a chosen edge.
const shell = (edge, k = 1.07, lift = () => 0) => M.surface(40, 16, (u, v) => {
  const e = edge(u); if (v > 0.85) { const p = headPt(u, e, 1.0); const q = headPt(u, e, k); const w = (v - 0.85) / 0.15; return p.map((c, i) => q[i] + (c - q[i]) * w); }
  const t = (v / 0.8125) * e; return headPt(u, Math.min(t, e), k + lift(u, t));
});
const front = (u) => (cos(u * 2 * PI) + 1) / 2; // 1 at the face, 0 at the back
const line = (f, b, s) => (u) => { const c = cos(u * 2 * PI), k = abs(sin(u * 2 * PI)); return c > 0 ? f + (s - f) * k ** 3.2 : b + (s - b) * k ** 1.5; };

function hairParts(L) {
  const H = [], h = L.hair, add = (...m) => H.push(...m), blob = (x, y, z, a, b, c, q) => M.xf(M.ellipsoid(a, b, c, 16, 12), { p: [x, y, z], q });
  const lock = (pts, r) => M.tube(pts, (t) => r * (0.25 + 1.1 * sin(PI * clamp(0.18 + t * 0.78)) ), 10, 4);
  if (h === 'bald') return H;
  if (h === 'balding') { add(M.surface(40, 8, (u, v) => { const uu = 0.2 + u * 0.6; return headPt(uu, 0.36 + v * 0.32, 1.05 + 0.02 * sin(v * PI)); }, { wrap: false })); return H; }
  const cut = { buzz: line(0.27, 0.68, 0.5), short: line(0.25, 0.7, 0.5), side: line(0.26, 0.7, 0.53), spiky: line(0.26, 0.68, 0.5), curly: line(0.27, 0.72, 0.56), bun: line(0.26, 0.72, 0.5), long: line(0.28, 0.8, 0.62), bob: line(0.29, 0.82, 0.68), ponytail: line(0.25, 0.72, 0.5), pigtails: line(0.26, 0.74, 0.52) }[h];
  add(shell(cut, h === 'buzz' ? 1.03 : 1.075, (u, t) => (h === 'buzz' ? 0 : 0.05 * front(u) * sin(clamp(t / 0.3) * PI))));
  if (h === 'short') for (let i = 0; i < 9; i++) { const x = -0.17 + i * 0.042, j = [0, 0.012, -0.006][i % 3]; add(lock([[x * 0.55 + 0.02, 0.262, -0.05 + j], [x * 0.85 + 0.012, 0.262 - x * x * 1.6, 0.09], [x * 1.05 - 0.008, 0.2 - x * x * 1.9 + j, faceZ(x, 0.2) + 0.026], [x * 1.12 - 0.026, 0.135 - x * x * 1.2 + j * 1.5, faceZ(x * 1.1, 0.14) + 0.014]], 0.03 + (i % 2) * 0.005)); }
  if (h === 'side') for (let i = 0; i < 6; i++) add(lock([[0.12, 0.225 + i * 0.006, 0.12 - i * 0.03], [0.02, 0.29, 0.17 - i * 0.04], [-0.12, 0.235, 0.18 - i * 0.045], [-0.215, 0.12, 0.11 - i * 0.04]], 0.04));
  if (h === 'spiky') { const r = rng('spk'); for (let i = 0; i < 20; i++) { const a = i * 2.4, k = sqrt(i / 20) * 0.17, x = k * sin(a), z = k * cos(a); add(lock([[x, 0.22 - k * 0.4, z], [x * 1.25, 0.285 - k * 0.45, z * 1.25 + 0.01], [x * 1.55 + 0.01, 0.345 - k * 0.5 + r() * 0.02, z * 1.5 + 0.03]], 0.04)); } }
  if (h === 'curly') { const n = 74; for (let i = 0; i < n; i++) { const t = Math.acos(1 - 1.35 * (i + 0.5) / n) / PI, u = (i * 0.618034) % 1; if (t > cut(u) + 0.03) continue; const p = headPt(u, t, 1.09); add(blob(...p, 0.052, 0.05, 0.052)); } }
  const parted = () => { for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(lock([[0.015 * s, 0.27 - i * 0.004, 0.06 - i * 0.05], [0.1 * s, 0.235, 0.175 - i * 0.05], [0.19 * s, 0.13, 0.15 - i * 0.045], [0.245 * s, 0.0, 0.07 - i * 0.045]], 0.043)); };
  if (h === 'bun') { parted(); add(blob(0, 0.2, -0.235, 0.1, 0.095, 0.09)); add(M.xf(M.tube([[0.07, 0, 0], [0, 0, 0.07], [-0.07, 0, 0], [0, 0, -0.07], [0.07, 0, 0]], 0.014), { p: [0, 0.165, -0.185], q: qx(1.0) })); }
  const curtain = (bottom, flare, n = 13) => { for (let i = 0; i < n; i++) { const a = PI * (0.42 + 1.16 * (i / (n - 1))), x = sin(a), z = cos(a); add(lock([[0.2 * x, 0.12, 0.2 * z], [0.262 * x, -0.02, 0.245 * z], [0.258 * x, bottom * 0.5, 0.235 * z - 0.01], [(0.235 + flare) * x, bottom, (0.21 + flare) * z]], 0.056)); } };
  if (h === 'long') { parted(); curtain(-0.46, 0.0); }
  if (h === 'bob') { for (let i = 0; i < 9; i++) { const x = -0.16 + i * 0.04; add(lock([[x * 0.8, 0.26, 0.05], [x, 0.225 - x * x, 0.16], [x * 1.08, 0.105 + 0.006 * (i % 2), faceZ(x, 0.1) + 0.012]], 0.031)); } curtain(-0.21, 0.03); }
  if (h === 'ponytail') { parted(); add(lock([[0, 0.16, -0.23], [0, 0.2, -0.33], [0, 0.02, -0.38], [0, -0.22, -0.31]], 0.075)); }
  if (h === 'pigtails') { parted(); for (const s of [-1, 1]) add(lock([[0.22 * s, 0.05, -0.07], [0.33 * s, 0.08, -0.08], [0.36 * s, -0.08, -0.06], [0.31 * s, -0.24, -0.03]], 0.058)); }
  return H;
}
// Mouth: one surface with three independent morphs (curve, open, wide).
function mouthMesh(kind) {
  const N = 18, K = 6, y0 = -0.118;
  const at = (c, o, w) => { const out = []; for (let j = 0; j <= K; j++) for (let i = 0; i <= N; i++) {
    const s = (i / N) * 2 - 1, half = 0.058 + 0.026 * w, x = half * s, yc = c * (0.034 * s * s - 0.014), round = sqrt(max(0, 1 - s * s));
    let top = yc + (0.0045 + o * 0.02) * round, bot = yc - (0.0045 + o * 0.062) * round, z = 0.0045, k = 1;
    if (kind === 'teeth') { bot = top - (0.001 + o * 0.022) * round; k = 0.86; z = 0.0065; }
    if (kind === 'tongue') { const b = bot; top = b + o * 0.026 * round * 1.0; k = 0.66; bot = b + o * 0.004; z = 0.0065; }
    const y = y0 + top + (bot - top) * (j / K); out.push(x * k, y, faceZ(x * k, y) + z); } return out; };
  const base = at(0, 0, 0), f = []; for (let j = 0; j < K; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; f.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
  const d = (p) => p.map((v, i) => v - base[i]);
  return { v: base, f, smooth: true, morphs: { curve: d(at(1, 0, 0)), open: d(at(0, 1, 0)), wide: d(at(0, 0, 1)) } };
}
// Skirt that swings forward over the lap when the character sits.
function skirt(top, r0, r1, length, folds = 0) {
  const fn = (sit) => { const v = [], N = 40, K = 12; for (let j = 0; j <= K + 1; j++) for (let i = 0; i < N; i++) {
    const t = Math.min(j, K) / K, th = (i / N) * 2 * PI, inner = j > K ? 0.93 : 1, r = (r0 + (r1 - r0) * t ** 0.8) * inner * (1 + folds * t * sin(th * 9));
    let x = r * sin(th), z = r * 0.82 * cos(th), y = top - length * t;
    if (sit) { const lap = Math.min(length * t, BODY.thigh + 0.05), drop = max(0, length * t - lap), k = 0.78; const front = z; x *= k; z = lap + drop * 0.12 + (t > 0 ? 0 : front); y = top - 0.03 - drop + (front > 0 ? 0.55 : 0.75) * front * (t > 0.05 ? 1 : 0); if (drop > 0) { z += front * 0.6; y = top - 0.03 - drop + front * 0.2; } }
    v.push(x, y, z); } return v; };
  const N = 40, K = 13, f = [], base = fn(0), s = fn(1); for (let j = 0; j < K; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + ((i + 1) % N); f.push(a, a + N, b, b, a + N, b + N); }
  return { v: base, f, smooth: true, morphs: { sit: s.map((x, i) => x - base[i]), flare: base.map((x, i) => (i % 3 === 1 ? 0 : x * 0.55 * Math.sin(Math.min(1, (top - base[i - (i % 3) + 1]) / length) * PI * 0.62))) } };
}

export function buildCharacter(id, L) {
  const nodes = [], mats = {};
  const mat = (key, color, o = {}) => { mats[key] = { color, rough: 0.6, ...o }; return key; };
  const skin = mat('skin', L.skin, { rough: 0.48, sss: 0.08 }), hairM = mat('hair', L.hairColor, { rough: 0.42 });
  const node = (name, parent, pos, parts = [], extra = {}) => { nodes.push({ name: `${id}.${name}`, parent: parent && `${id}.${parent}`, pos, parts: parts.filter(Boolean), ...extra }); return name; };
  const P = (mesh, m) => ({ mesh, mat: m });
  const W = L.wide, o = L.outfit;

  // ---- clothes ----
  const plan = { tshirt: ['short', 'pants'], tank: ['none', 'shorts'], polo: ['short', 'pants'], dress: ['short', 'skirt'], duster: ['short', 'skirt'], uniform: ['short', L.fem ? 'skirt' : L.kid ? 'shorts' : 'pants'], barong: ['long', 'pants'], suit: ['long', 'pants'], gown: ['none', 'gown'], doctor: ['long', 'pants'], nurse: ['short', 'pants'], police: ['short', 'pants'], engineer: ['long', 'pants'], priest: ['long', 'gown'], farmer: ['long', 'pants'], jacket: ['long', 'pants'], teacher: ['short', 'skirt'], chef: ['long', 'pants'], pajama: ['long', 'pants'], sundalo: ['long', 'pants'] }[o];
  const top = { uniform: '#f4f2ec', barong: '#eadfc0', suit: '#2b3242', gown: '#f6f1ea', doctor: '#f4f6f7', nurse: '#6fb7bd', police: '#2a3f66', engineer: '#e07a2a', priest: '#23232a', chef: '#f4f3ef', sundalo: '#5d6845' }[o] || L.c1;
  const bottom = { uniform: L.fem ? '#7c2232' : '#26324f', barong: '#24242a', suit: '#2b3242', police: '#1d2a47', nurse: '#6fb7bd', gown: '#f6f1ea', priest: '#23232a', engineer: '#3c4f70', farmer: '#5a4a38', dress: L.c1, duster: L.c1, pajama: L.c1, chef: '#33363d', sundalo: '#5d6845' }[o] || L.c2;
  const topM = mat('top', top, { kind: o === 'duster' || o === 'pajama' || (o === 'dress' && L.kid) ? 'floral' : 'cloth', rough: 0.85, color2: '#fff4dc' }), botM = mat('bottom', bottom, { kind: o === 'duster' || o === 'pajama' ? 'floral' : 'cloth', rough: 0.85, color2: '#fff4dc' });
  const white = mat('white', '#f4f1ea', { rough: 0.7 }), dark = mat('dark', '#1f1f24', { rough: 0.5 }), gold = mat('gold', '#d9ab45', { rough: 0.3, metal: 0.8 });
  const shoe = mat('shoe', L.barefoot ? L.skin : /tank|duster|farmer|pajama/.test(o) ? '#4a77a8' : /gown|teacher|nurse/.test(o) ? '#e9e1d6' : '#2a2522', { rough: 0.5 });

  // ---- body ----
  node('root', null, [0, 0, 0]);
  const lean = L.fem ? 0.93 : 1;
  const hipsMesh = M.lathe([[0, 0.12], [0.12 * W * lean, 0.115], [0.142 * W * lean, 0.04], [0.156 * W, -0.03], [0.13 * W, -0.085], [0, -0.1]], 1, 0.8);
  node('hips', 'root', [0, BODY.hip, 0], [P(hipsMesh, plan[1] === 'pants' || plan[1] === 'shorts' ? botM : plan[1] === 'skirt' && o !== 'dress' && o !== 'duster' ? botM : topM)]);
  if (plan[1] === 'skirt') node('skirt', 'hips', [0, 0, 0], [P(skirt(0.07, 0.14 * W, 0.235 * W, L.kid ? 0.4 : o === 'duster' ? 0.55 : 0.46, o === 'duster' ? 0.02 : 0.035), o === 'uniform' || o === 'teacher' ? botM : topM)], { morph: true });
  if (plan[1] === 'gown') node('skirt', 'hips', [0, 0, 0], [P(skirt(0.08, 0.145 * W, o === 'gown' ? 0.42 : 0.24, 0.72, o === 'gown' ? 0.05 : 0.02), topM)], { morph: true });
  node('spine', 'hips', [0, BODY.spine, 0]);
  const chestProfile = [[0, 0.265], [0.062, 0.262], [0.112, 0.24], [0.166 * W, 0.2], [0.182 * W, 0.12], [(L.fem ? 0.166 : 0.176) * W, 0.03], [(L.fem ? 0.146 : 0.166) * W, -0.09], [(L.fem ? 0.14 : 0.156) * W, -0.16], [0, -0.18]];
  const chest = [P(M.lathe(chestProfile, 1, 0.76), topM)];
  const zc = 0.137 * W; // front of the chest
  const strip = (x, y0, y1, w, m, z = 0.004) => P(M.surface(2, 8, (u, v) => { const y = y0 + (y1 - y0) * v, xx = x + (u - 0.5) * w; return [xx, y, zAt(xx, y) + z]; }, { wrap: false }), m);
  const zAt = (x, y) => { const k = clamp((0.185 - y) / 0.3), r = (0.178 - (L.fem ? 0.035 : 0.014) * k) * W * (y > 0.185 ? sqrt(max(0.1, 1 - ((y - 0.185) / 0.085) ** 2)) : 1); return 0.76 * sqrt(max(0, r * r - x * x)); };
  const dot3 = (x, y, r, m) => P(M.xf(M.ellipsoid(r, r, r * 0.6, 12, 8), { p: [x, y, zAt(x, y) + 0.004] }), m);
  if (/polo|uniform|barong|suit|doctor|police|engineer|farmer|chef|teacher|sundalo|pajama/.test(o)) {
    chest.push(P(M.xf(M.tube([[-0.02, -0.012, 0.09], [-0.075, 0.02, 0.03], [-0.05, 0.035, -0.055], [0, 0.04, -0.075], [0.05, 0.035, -0.055], [0.075, 0.02, 0.03], [0.02, -0.012, 0.09]], 0.019), { p: [0, 0.235, 0] }), o === 'suit' || o === 'doctor' ? white : topM));
    if (!/suit|doctor|priest/.test(o)) for (let i = 0; i < 4; i++) chest.push(dot3(0, 0.15 - i * 0.075, 0.009, o === 'barong' ? topM : white));
  }
  if (o === 'suit' || o === 'doctor') { const vee = M.surface(8, 8, (u, v) => { const y = 0.225 - v * 0.2, x = (u - 0.5) * 0.13 * (1 - v); return [x, y, zAt(x, y) + 0.005]; }, { wrap: false }); chest.push(P(vee, o === 'suit' ? white : mat('inner', '#7fa9c9'))); chest.push(strip(0, 0.2, -0.02, 0.034, mat('tie', o === 'suit' ? '#8f2733' : '#394a66'), 0.011)); }
  if (o === 'barong') { const e = mat('embro', '#cdbd92'); for (const x of [-0.055, -0.035, 0.035, 0.055]) chest.push(strip(x, 0.17, -0.12, 0.008, e)); }
  if (o === 'engineer') { const v = mat('reflect', '#e9f06a', { emit: 0.15 }); chest.push(strip(-0.085, 0.2, -0.14, 0.03, v), strip(0.085, 0.2, -0.14, 0.03, v)); chest.push(P(M.xf(M.lathe([[0.17 * W, 0.02], [0.176 * W, 0], [0.17 * W, -0.03]], 1, 0.78), { p: [0, -0.01, 0], s: 1.02 }), v)); }
  if (o === 'police') chest.push(dot3(0.085, 0.13, 0.021, gold), P(M.xf(M.lathe([[0.15 * W, 0.02], [0.164 * W, 0], [0.15 * W, -0.02]], 1, 0.8), { p: [0, -0.13, 0], s: 1.03 }), dark));
  if (o === 'priest') { chest.push(P(M.xf(M.cyl(0.069, 0.03), { p: [0, 0.262, 0] }), white)); const s = mat('stole', '#6d3b8c'); chest.push(strip(-0.07, 0.2, -0.16, 0.04, s, 0.008), strip(0.07, 0.2, -0.16, 0.04, s, 0.008)); }
  if (o === 'doctor') chest.push(P(M.tube([[-0.07, 0.25, 0.02], [-0.085, 0.16, 0.13], [-0.02, 0.06, 0.15], [0.07, 0.13, 0.145], [0.075, 0.25, 0.02]], 0.008), dark));
  if (o === 'uniform') chest.push(P(M.xf(M.box(0.04, 0.05, 0.008, 0.004), { p: [0.08, 0.12, zAt(0.08, 0.12) + 0.004], q: qy(0.35) }), mat('patch', '#7c2232')));
  if (o === 'jacket') chest.push(P(M.xf(M.tube([[-0.1, 0, 0.05], [-0.09, 0.02, -0.07], [0, 0.0, -0.13], [0.09, 0.02, -0.07], [0.1, 0, 0.05]], 0.04), { p: [0, 0.235, 0] }), topM), strip(0, 0.2, -0.14, 0.012, white));
  if (L.apron || o === 'chef') { const a = mat('apron', o === 'chef' ? '#ffffff' : '#f0e3c8'); chest.push(P(M.surface(10, 10, (u, v) => { const y = 0.13 - v * 0.29, x = (u - 0.5) * (0.15 + v * 0.13); return [x, y, zAt(x, y) + 0.017]; }, { wrap: false }), a), strip(-0.062, 0.235, 0.125, 0.02, a, 0.012), strip(0.062, 0.235, 0.125, 0.02, a, 0.012));
    if (plan[1] === 'skirt') L.apronSkirt = 1; }
  if (L.torn) { const p = mat('patch2', L.c2); chest.push(P(M.surface(4, 4, (u, v) => { const y = 0.02 - v * 0.07, x = -0.09 + u * 0.07; return [x, y, zAt(x, y) + 0.005]; }, { wrap: false }), p)); }
  if (L.backpack) { const b = mat('bag', '#b8503c', { rough: 0.8 }); chest.push(P(M.xf(M.box(0.25, 0.31, 0.13, 0.05), { p: [0, 0.04, -0.2] }), b), strip(-0.105, 0.21, -0.08, 0.03, b, 0.01), strip(0.105, 0.21, -0.08, 0.03, b, 0.01)); }
  node('chest', 'spine', [0, BODY.chest, 0], chest);
  node('neck', 'chest', [0, BODY.neck, 0], [P(M.xf(M.capsule(0.062, 0.068, 0.1), { p: [0, 0.055, 0] }), skin)]);

  // ---- head ----
  const head = [P(M.surface(40, 28, (u, v) => headPt(u, v)), skin), P(M.xf(M.ellipsoid(0.03, 0.026, 0.03, 16, 12), { p: [0, -0.045, faceZ(0, -0.045) + 0.004] }), mat('nose', shade(L.skin, 0.94), { rough: 0.45, sss: 0.08 }))];
  for (const s of [-1, 1]) head.push(P(M.xf(M.ellipsoid(0.03, 0.05, 0.036, 14, 10), { p: [0.247 * s, -0.02, -0.005], q: qz(-0.18 * s) }), skin));
  const blush = mat('blush', mix(L.skin, '#e0605a', L.fem || L.kid ? 0.32 : 0.14));
  for (const s of [-1, 1]) head.push(P(M.surface(16, 4, (u, v) => { const x = s * 0.155 - v * 0.034 * sin(u * 2 * PI), y = -0.075 + v * 0.022 * cos(u * 2 * PI); return [x, y, faceZ(x, y) + 0.0025 - v * 0.0025]; }), blush));
  for (const m of hairParts(L)) head.push(P(m, hairM));
  if (L.old) { const w = mat('wrinkle', shade(L.skin, 0.78)); const on = (pts) => P(M.tube(pts.map(([x, y]) => [x, y, faceZ(x, y) + 0.001]), 0.0035, 6), w); for (const s of [-1, 1]) head.push(on([[0.05 * s, -0.06], [0.085 * s, -0.09], [0.098 * s, -0.13]]), on([[0.055 * s, -0.052 + 0.0], [0.09 * s, -0.064], [0.125 * s, -0.055]])); head.push(on([[-0.05, 0.135], [0, 0.142], [0.05, 0.135]])); }
  if (L.mustache || L.beard) for (const s of [-1, 1]) head.push(P(M.tube([[0.004 * s, -0.078], [0.035 * s, -0.082], [0.07 * s, -0.1]].map(([x, y]) => [x, y, faceZ(x, y) + 0.008]), (t) => 0.017 * (1.1 - t * 0.8)), hairM));
  if (L.beard) head.push(P(M.surface(24, 8, (u, v) => { const a = (u - 0.5) * PI * 0.94, x = 0.2 * sin(a), y = -0.155 - 0.1 * v - 0.02 * cos(a) + 0.1 * abs(sin(a)) ** 3; const z = faceZ(x, max(-0.235, y)) * cos(a * 0.3); return [x * (1 - v * 0.3), y, z + 0.012 * sin(v * PI)]; }, { wrap: false }), hairM));
  if (L.glasses) { const g = mat('frame', '#2a2422', { rough: 0.3 }); for (const s of [-1, 1]) { const ring = []; for (let i = 0; i <= 12; i++) { const a = (i / 12) * 2 * PI; ring.push([0.096 * s + 0.07 * cos(a), 0.012 + 0.068 * sin(a), 0.262 - abs(0.096 * s + 0.07 * cos(a)) * 0.18]); } head.push(P(M.tube(ring, 0.007, 8, 3), g), P(M.tube([[0.165 * s, 0.02, 0.232], [0.24 * s, 0.02, 0.12], [0.25 * s, 0.0, 0]], 0.006, 6), g)); } head.push(P(M.tube([[-0.03, 0.02, 0.256], [0, 0.026, 0.262], [0.03, 0.02, 0.256]], 0.006, 6), g)); }
  const brimHat = (m, r, h, y) => { head.push(P(M.xf(M.lathe([[0, h], [0.16, h - 0.012], [0.23, h * 0.5], [0.268, 0.012], [r, -0.012], [r, -0.02], [0.24, -0.004]], 1, 0.98), { p: [0, y, -0.012] }), m)); };
  if (L.salakot) { const m = mat('salakot', '#c9a35c', { rough: 0.9, kind: 'thatch' }); head.push(P(M.xf(M.lathe([[0, 0.2], [0.05, 0.175], [0.2, 0.09], [0.38, 0.0], [0.385, -0.012], [0.2, 0.06]], 1, 1), { p: [0, 0.16, -0.01] }), m)); }
  else if (o === 'engineer') brimHat(mat('hardhat', '#f3c12c', { rough: 0.3 }), 0.305, 0.17, 0.125);
  else if (o === 'chef') { head.push(P(M.xf(M.lathe([[0, 0.24], [0.19, 0.23], [0.235, 0.16], [0.2, 0.08], [0.205, 0.0], [0.2, -0.01]], 1, 0.95), { p: [0, 0.17, -0.02] }), white)); }
  else if (L.cap || o === 'police' || o === 'sundalo') { const m = mat('cap', o === 'police' ? '#1d2a47' : o === 'sundalo' ? '#4c5739' : L.c2, { rough: 0.8 }); head.push(P(shell(line(0.3, 0.42, 0.4), 1.12), m), P(M.surface(16, 5, (u, v) => { const a = (u - 0.5) * PI * 0.8, r = 0.2 + v * 0.13; return [r * sin(a) * 1.02, 0.135 - v * 0.03 - 0.03 * sin(a) ** 2, r * cos(a) + 0.03]; }, { wrap: false }), m)); if (o === 'police') head.push(P(M.xf(M.ellipsoid(0.03, 0.03, 0.012), { p: [0, 0.19, 0.225], q: qx(-0.5) }), gold)); }
  if (o === 'gown') { const v = mat('veil', '#ffffff', { alpha: 0.35, rough: 0.9 }); head.push(P(M.surface(24, 10, (u, t) => { const a = PI * (0.45 + 1.1 * u); return [(0.27 + t * 0.12) * sin(a), 0.2 - t * 0.85, (0.27 + t * 0.12) * cos(a) - 0.02]; }, { wrap: false }), v)); for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * PI * 0.9; head.push(P(M.xf(M.ellipsoid(0.026, 0.026, 0.026, 10, 8), { p: [0.225 * sin(a), 0.205, 0.17 * cos(a)] }), white)); } }
  const big = L.kid ? 1.28 : L.teen ? 1.1 : 1;
  node('head', 'neck', [0, 0.02, 0], []);
  node('skull', 'head', [0, HY * big, 0.012], head, { scale: big });
  node('mouth', 'skull', [0, 0, 0], [P(mouthMesh('lips'), mat('mouth', '#5b1f22', { rough: 0.5 })), P(mouthMesh('teeth'), mat('teeth', '#fbf8f0', { rough: 0.3 })), P(mouthMesh('tongue'), mat('tongue', '#cf6464', { rough: 0.5 }))], { morph: true });
  const iris = mat('iris', L.old ? '#5a4632' : '#3d2415', { rough: 0.15 }), pupil = mat('pupil', '#0b0807', { rough: 0.1 }), eyeW = mat('eyewhite', '#fbfaf6', { rough: 0.15 }), lidM = mat('lid', shade(L.skin, 0.97), { rough: 0.48, sss: 0.08 }), spark = mat('spark', '#ffffff', { emit: 1 });
  const cap = (r, ang, k = 1) => M.surface(24, 6, (u, v) => { const a = v * ang; return [r * sin(a) * sin(u * 2 * PI) * k, -r * sin(a) * cos(u * 2 * PI) * k, r * cos(a)]; });
  const er = 0.078;
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    const x = 0.088 * s, y = 0.008;
    node(`socket${S}`, 'skull', [x, y, faceZ(x, y) - 0.052], [], { scale: [1, 1.16, 1] });
    node(`eye${S}`, `socket${S}`, [0, 0, 0], [P(M.ellipsoid(er, er, er, 24, 18), eyeW), P(cap(er + 0.0012, 0.52), iris), P(cap(er + 0.002, 0.3), pupil)]);
    node(`spark${S}`, `socket${S}`, [0.016, 0.024, er - 0.003], [P(M.ellipsoid(0.0105, 0.0105, 0.004, 12, 8), spark)]);
    const lidShell = (dir) => M.surface(28, 10, (u, v) => { const a = v * PI / 2, r = er + (v > 0.94 ? 0.0015 : 0.005); return [r * sin(a) * sin(u * 2 * PI), dir * r * cos(a), dir * r * sin(a) * cos(u * 2 * PI)]; });
    node(`lid${S}`, `socket${S}`, [0, 0, 0], [P(lidShell(1), lidM), L.fem ? P(M.tube([-1, -0.6, -0.2, 0.2, 0.6, 1].map((t) => [(er + 0.006) * sin(t * 1.3), 0.001, (er + 0.006) * cos(t * 1.3)]), 0.0045, 6), dark) : null]);
    node(`low${S}`, `socket${S}`, [0, 0, 0], [P(M.xf(lidShell(1), { q: qz(PI) }), lidM)]);
    const thick = L.old ? 0.011 : L.fem ? 0.0095 : 0.0145;
    node(`brow${S}`, 'skull', [x, 0.104, faceZ(x, 0.11) + 0.004], [P(M.tube([[-0.055 * s, -0.004, 0.012], [-0.01 * s, 0.01, 0.008], [0.055 * s, -0.004, -0.02]], (t) => thick * (1.1 - 0.75 * t)), L.old ? hairM : mat('brow', shade(L.hairColor, 0.9)))]);
    node(`tear${S}`, 'skull', [x + 0.012 * s, -0.06, faceZ(x, -0.06) + 0.004], [P(M.lathe([[0, 0.03], [0.007, 0.012], [0.012, -0.006], [0, -0.018]], 1, 0.7, 14), mat('tear', '#bfe4ff', { rough: 0.02, emit: 0.25 }))]);
  }

  // ---- arms and legs ----
  const ar = (L.fem ? 0.041 : 0.047) * (0.5 + W / 2), sleeve = plan[0];
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    const up = [P(M.capsule(ar, ar * 0.9, BODY.upper), sleeve === 'long' ? mat('sleeve', top, mats.top) : skin)], lo = [P(M.capsule(ar * 0.9, ar * 0.72, BODY.fore), sleeve === 'long' ? 'sleeve' : skin)];
    if (sleeve === 'short') up.push(P(M.surface(20, 12, (u, v) => { const th = u * 2 * PI; if (v < 0.4) { const a = (v / 0.4) * PI / 2; return [(ar + 0.009) * sin(a) * sin(th), (ar + 0.009) * cos(a), (ar + 0.009) * sin(a) * cos(th)]; } const t = Math.min(1, (v - 0.4) / 0.5), r = ar + 0.009 + t * 0.014 - (v > 0.95 ? 0.014 : 0); return [r * sin(th), -t * 0.125, r * cos(th)]; }), topM));
    if (sleeve === 'long') { up[0] = P(M.capsule(ar + 0.012, ar + 0.006, BODY.upper), 'sleeve'); lo[0] = P(M.capsule(ar + 0.006, ar + 0.002, BODY.fore - 0.02), 'sleeve'); }
    if (sleeve === 'none' && o !== 'gown') up.push(P(M.ellipsoid(ar + 0.012, ar + 0.012, ar + 0.012), topM));
    node(`arm${S}`, 'chest', [BODY.shoulder * s * (0.6 + W * 0.4) * 0.97, 0.178, 0], up);
    node(`fore${S}`, `arm${S}`, [0, -BODY.upper, 0], lo);
    // Hand: palm facing the body, thumb forward, fingers in two rows of joints.
    node(`hand${S}`, `fore${S}`, [0, -BODY.fore, 0], [P(M.xf(M.ellipsoid(0.023, 0.045, 0.04, 16, 12), { p: [0, -0.032, 0] }), skin)]);
    const fing = (l, r, lens) => M.join(...[-0.0285, -0.0095, 0.0095, 0.0275].map((z, i) => M.xf(M.capsule(r, r * 0.92, l * lens[i], 10), { p: [0, 0, z] })));
    node(`fingA${S}`, `hand${S}`, [0, -0.066, 0], [P(fing(0.026, 0.0118, [0.85, 1, 1.05, 0.95]), skin)]);
    node(`fingB${S}`, `fingA${S}`, [0, -0.026, 0], [P(fing(0.023, 0.0109, [0.8, 1, 1.08, 0.95]), skin)]);
    node(`thumb${S}`, `hand${S}`, [-0.004 * s, -0.022, 0.032], [P(M.capsule(0.0138, 0.012, 0.038, 12), skin)]);
    node(`prop${S}`, `hand${S}`, [-0.028 * s, -0.062, 0]);
    const lr = (L.fem ? 0.063 : 0.067) * (0.4 + W * 0.6), pants = plan[1] === 'pants', shorts = plan[1] === 'shorts';
    const th = [P(M.capsule(lr + (pants ? 0.012 : 0), 0.05 + (pants ? 0.013 : 0), BODY.thigh), pants ? botM : skin)], sh = [P(M.capsule(0.05 + (pants ? 0.013 : 0), 0.036 + (pants ? 0.02 : 0), BODY.shin - (pants ? 0.015 : 0)), pants ? botM : skin)];
    if (shorts) th.push(P(M.surface(22, 12, (u, v) => { const t = u * 2 * PI; if (v < 0.35) { const a = (v / 0.35) * PI / 2, r = lr + 0.014; return [r * sin(a) * sin(t), r * cos(a), r * sin(a) * cos(t)]; } const k = Math.min(1, (v - 0.35) / 0.58), r = lr + 0.014 + k * 0.006 - (v > 0.95 ? 0.016 : 0); return [r * sin(t), -k * 0.27, r * cos(t)]; }), botM));
    if (o === 'uniform') sh.push(P(M.xf(M.capsule(0.043, 0.041, 0.09), { p: [0, -0.2, 0] }), white));
    node(`thigh${S}`, 'hips', [BODY.hipx * s * (0.5 + W / 2), 0, 0], th);
    node(`shin${S}`, `thigh${S}`, [0, -BODY.thigh, 0], sh);
    const foot = L.barefoot || /tank|duster|farmer|pajama/.test(o)
      ? [P(M.xf(M.ellipsoid(0.042, 0.032, 0.088, 18, 12), { p: [0, -0.024, 0.04] }), skin), ...(L.barefoot ? [] : [P(M.xf(M.surface(20, 4, (u, v) => { const a = u * 2 * PI, k = v < 0.34 ? v * 3 : 1; return [0.049 * sin(a) * (v > 0.9 ? 0 : k), v < 0.5 ? 0 : -0.014, 0.1 * cos(a) * (v > 0.9 ? 0 : k)]; }), { p: [0, -0.046, 0.04] }), shoe), P(M.tube([[-0.04, -0.035, 0.03], [-0.012, 0.004, 0.075], [0, 0.0, 0.092], [0.012, 0.004, 0.075], [0.04, -0.035, 0.03]], 0.0075, 8), shoe)])]
      : [P(M.xf(M.surface(22, 14, (u, v) => { const a = v * PI, t = u * 2 * PI, y = cos(a); return [0.05 * sin(a) * sin(t), max(-0.026, 0.046 * y * (1 - 0.35 * max(0, sin(a) * cos(t)))), 0.103 * sin(a) * cos(t)]; }), { p: [0, -0.02, 0.036] }), shoe), P(M.xf(M.cyl(0.05, 0.016), { p: [0, -0.052, 0.036], s: [1.02, 1, 2.08] }), /tshirt|jacket|uniform/.test(o) ? white : dark)];
    node(`foot${S}`, `shin${S}`, [0, -BODY.shin, 0], foot);
  }
  return { id, look: L, nodes, mats, big };
}
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const str = (a) => '#' + a.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export const shade = (c, k) => str(hex(c).map((v) => v * k));
export const mix = (a, b, t) => { const y = hex(b); return str(hex(a).map((v, i) => v + (y[i] - v) * t)); };

// ---- things people hold; the origin is the grip ----
export const PROPS = {
  phone: () => [[M.xf(M.box(0.066, 0.135, 0.012, 0.005), { p: [0, 0.02, 0] }), 'black'], [M.xf(M.box(0.056, 0.118, 0.002, 0.0005), { p: [0, 0.02, 0.0072] }), 'screen']],
  bag: () => [[M.xf(M.box(0.24, 0.26, 0.1, 0.035), { p: [0, -0.24, 0] }), 'leather'], [M.tube([[-0.07, -0.12, 0], [-0.045, -0.01, 0], [0.045, -0.01, 0], [0.07, -0.12, 0]], 0.009), 'leather']],
  lunchbox: () => [[M.xf(M.box(0.18, 0.1, 0.12, 0.025), { p: [0, -0.1, 0] }), 'tin'], [M.xf(M.box(0.185, 0.02, 0.125, 0.008), { p: [0, -0.075, 0] }), 'redp'], [M.tube([[-0.06, -0.06, 0], [-0.04, -0.005, 0], [0.04, -0.005, 0], [0.06, -0.06, 0]], 0.007), 'redp']],
  letter: () => [[M.xf(M.box(0.15, 0.2, 0.004, 0.001), { p: [0, 0.06, 0] }), 'paper'], ...[0, 1, 2, 3, 4].map((i) => [M.xf(M.box(0.11 - (i === 4 ? 0.05 : 0), 0.005, 0.002, 0.0005), { p: [i === 4 ? -0.025 : 0, 0.125 - i * 0.028, 0.0035] }), 'ink'])],
  money: () => [0, 1, 2].map((i) => [M.xf(M.box(0.14, 0.062, 0.003, 0.0008), { p: [0.01 * i, 0.03, 0.004 * i], q: qz(0.14 * (i - 1)) }), i % 2 ? 'cash2' : 'cash']),
  flowers: () => [[M.xf(M.lathe([[0.075, 0.1], [0.05, 0.02], [0.018, -0.07], [0, -0.09]]), {}), 'paper'], ...[...Array(9)].map((_, i) => { const a = i * 2.4, r = sqrt(i / 9) * 0.075; return [M.xf(M.ellipsoid(0.032, 0.028, 0.032, 12, 8), { p: [r * sin(a), 0.125 - r * 0.3, r * cos(a)] }), ['redp', 'yellowp', 'pinkp'][i % 3]]; }), ...[...Array(6)].map((_, i) => [M.xf(M.ellipsoid(0.02, 0.045, 0.01, 10, 6), { p: [0.085 * sin(i), 0.09, 0.085 * cos(i)], q: euler(0.6, i, 0) }), 'leaf'])],
  plate: () => [[M.lathe([[0.0, 0.012], [0.07, 0.012], [0.11, 0.028], [0.114, 0.022], [0.06, 0], [0, 0]]), 'ceramic'], [M.xf(M.ellipsoid(0.055, 0.045, 0.055), { p: [-0.02, 0.018, 0] }), 'rice'], [M.xf(M.ellipsoid(0.034, 0.018, 0.024), { p: [0.05, 0.028, 0.01] }), 'food']],
  ball: () => [[M.ellipsoid(0.075, 0.075, 0.075, 22, 16), 'redp'], [M.lathe([[0.0745, 0.014], [0.077, 0], [0.0745, -0.014]]), 'cream']],
  cup: () => [[M.xf(M.cyl(0.03, 0.08, 0.037), { p: [0, 0.02, 0] }), 'ceramic'], [M.xf(M.cyl(0.032, 0.004), { p: [0, 0.056, 0] }), 'coffee']],
  book: () => [[M.xf(M.box(0.15, 0.2, 0.035, 0.006), { p: [0, 0.05, 0] }), 'bluep'], [M.xf(M.box(0.145, 0.19, 0.027, 0.002), { p: [0.005, 0.05, 0] }), 'paper']],
  umbrella: () => [[M.xf(M.cyl(0.008, 0.95), { p: [0, 0.38, 0] }), 'steel'], [M.xf(M.surface(32, 8, (u, v) => { const a = u * 2 * PI, r = 0.58 * v * (1 - 0.05 * abs(sin(a * 4))); return [r * sin(a), 0.86 - 0.24 * v * v, r * cos(a)]; }), {}), 'redp']],
  broom: () => [[M.xf(M.cyl(0.011, 0.9), { p: [0, 0.1, 0] }), 'wood'], [M.xf(M.lathe([[0.02, 0], [0.05, -0.12], [0.11, -0.3], [0.0, -0.31]], 1, 0.4), { p: [0, -0.33, 0] }), 'straw']],
  medal: () => [[M.xf(M.cyl(0.04, 0.012), { p: [0, -0.1, 0], q: qx(PI / 2) }), 'gold'], [M.tube([[-0.03, 0.02, 0], [0, -0.065, 0], [0.03, 0.02, 0]], 0.007), 'redp']],
  gift: () => [[M.xf(M.box(0.2, 0.16, 0.2, 0.012), { p: [0, 0.06, 0] }), 'pinkp'], [M.xf(M.box(0.205, 0.165, 0.035, 0.004), { p: [0, 0.06, 0] }), 'yellowp'], [M.xf(M.ellipsoid(0.04, 0.025, 0.02), { p: [0.03, 0.16, 0] }), 'yellowp'], [M.xf(M.ellipsoid(0.04, 0.025, 0.02), { p: [-0.03, 0.16, 0] }), 'yellowp']],
  photo: () => [[M.xf(M.box(0.15, 0.19, 0.016, 0.005), { p: [0, 0.06, 0] }), 'wood'], [M.xf(M.box(0.12, 0.16, 0.004, 0.001), { p: [0, 0.06, 0.0085] }), 'cream'], [M.xf(M.ellipsoid(0.026, 0.03, 0.004), { p: [-0.02, 0.075, 0.011] }), 'food'], [M.xf(M.ellipsoid(0.02, 0.024, 0.004), { p: [0.028, 0.06, 0.011] }), 'food']],
  key: () => [[M.xf(M.tube([[0, 0.02, 0], [0.016, 0.036, 0], [0, 0.052, 0], [-0.016, 0.036, 0], [0, 0.02, 0]], 0.004), {}), 'gold'], [M.xf(M.cyl(0.004, 0.05), { p: [0, -0.005, 0] }), 'gold']],
  candle: () => [[M.xf(M.cyl(0.016, 0.13), { p: [0, 0.04, 0] }), 'cream'], [M.xf(M.lathe([[0, 0.035], [0.009, 0.01], [0, -0.01]]), { p: [0, 0.12, 0] }), 'flame']],
};
export const PROP_MATS = { black: { color: '#17181c', rough: 0.3 }, screen: { color: '#bfe0ff', emit: 1.2 }, leather: { color: '#6d4327', rough: 0.55 }, tin: { color: '#d4dbe0', rough: 0.35, metal: 0.4 }, redp: { color: '#c23a34', rough: 0.45 }, paper: { color: '#f5efdf', rough: 0.9 }, ink: { color: '#4a4a55' }, cash: { color: '#7fa88b', rough: 0.9 }, cash2: { color: '#a99acb', rough: 0.9 }, yellowp: { color: '#f0bf3b' }, pinkp: { color: '#e78aa8' }, leaf: { color: '#4f8f4a' }, ceramic: { color: '#f3f1ec', rough: 0.2 }, rice: { color: '#fbf8ef', rough: 0.9 }, food: { color: '#a5623a' }, coffee: { color: '#4a2a18', rough: 0.2 }, bluep: { color: '#3c62a0' }, steel: { color: '#b9bec4', rough: 0.3, metal: 0.8 }, wood: { color: '#8a5a34', rough: 0.7, kind: 'wood' }, straw: { color: '#cfa95a', rough: 0.95 }, gold: { color: '#dcae45', rough: 0.25, metal: 0.85 }, cream: { color: '#efe4c8' }, flame: { color: '#ffb14a', emit: 8 } };
