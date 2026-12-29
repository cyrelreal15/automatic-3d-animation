// Every location is built from simple shapes merged into two meshes (lit + glowing),
// so a whole street or church costs the phone only two draw calls.
import * as THREE from 'three';

const PI = Math.PI;
const cache = {};
const geo = {
  box: () => (cache.box ||= new THREE.BoxGeometry(1, 1, 1)), cyl: () => (cache.cyl ||= new THREE.CylinderGeometry(1, 1, 1, 12)),
  cone: () => (cache.cone ||= new THREE.ConeGeometry(1, 1, 9)), pyr: () => (cache.pyr ||= new THREE.ConeGeometry(0.7071, 1, 4).rotateY(PI / 4)),
  ball: () => (cache.ball ||= new THREE.SphereGeometry(1, 10, 7)), rock: () => (cache.rock ||= new THREE.IcosahedronGeometry(1, 1)),
  disc: () => (cache.disc ||= new THREE.CircleGeometry(1, 40).rotateX(-PI / 2)),
};

function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

class Builder {
  constructor(seed, night) { this.lit = this.blank(); this.glow = this.blank(); this.r = rng(seed); this.night = night; this.lamps = []; this.m = new THREE.Matrix4(); this.n = new THREE.Matrix3(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.v = new THREE.Vector3(); this.c = new THREE.Color(); }
  blank() { return { p: [], n: [], c: [], i: [] }; }
  rand(a, b) { return a + (b - a) * this.r(); }
  one(list) { return list[Math.floor(this.r() * list.length)]; }
  add(kind, x, y, z, sx, sy, sz, color, o = {}) {
    const g = geo[kind](), T = o.glow ? this.glow : this.lit, P = g.attributes.position, N = g.attributes.normal, base = T.p.length / 3, v = this.v;
    this.m.compose(new THREE.Vector3(x, y, z), this.q.setFromEuler(this.e.set(o.rx || 0, o.ry || 0, o.rz || 0)), new THREE.Vector3(sx, sy, sz));
    this.n.getNormalMatrix(this.m); this.c.set(color);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(this.m); T.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i).applyMatrix3(this.n).normalize(); T.n.push(v.x, v.y, v.z); T.c.push(this.c.r, this.c.g, this.c.b);
    }
    if (g.index) for (const i of g.index.array) T.i.push(base + i); else for (let i = 0; i < P.count; i++) T.i.push(base + i);
  }
  // Box sitting on y, sized w×h×d
  box(x, y, z, w, h, d, c, o) { this.add('box', x, y + h / 2, z, w, h, d, c, o); }
  cyl(x, y, z, r, h, c, o) { this.add('cyl', x, y + h / 2, z, r, h, r, c, o); }
  roof(x, y, z, w, h, d, c, o) { this.add('pyr', x, y + h / 2, z, w, h, d, c, o); }
  gable(x, y, z, w, h, d, c) { const a = Math.atan2(h, w / 2), l = Math.hypot(h, w / 2) + 0.1; for (const s of [1, -1]) this.add('box', x + s * w / 4, y + h / 2, z, l, 0.09, d, c, { rz: -s * a }); }
  window(x, y, z, w, h, ry = 0) { const s = Math.sin(ry), c = Math.cos(ry); this.box(x, y, z, w + 0.14, h + 0.14, 0.07, '#f2ede0', { ry }); this.box(x + 0.03 * s, y + 0.07, z + 0.03 * c, w, h, 0.07, this.night ? '#ffc766' : '#7fb2cf', { ry, glow: this.night }); }
  lamp(x, y, z, c = '#ffd58a') { this.lamps.push([x, y, z, c]); }
  mesh(T, mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(T.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3)); g.setIndex(T.i); return new THREE.Mesh(g, mat); }
}

/* ---------- reusable pieces ---------- */
function palm(b, x, z, h = 5) {
  const lean = b.rand(-0.12, 0.12); let px = x;
  for (let i = 0; i < 5; i++) { b.cyl(px, i * h / 5, z, 0.15 - i * 0.015, h / 5 + 0.06, i % 2 ? '#8a6a48' : '#7a5c3d', { rz: -lean }); px += Math.sin(lean) * h / 5; }
  for (let i = 0; i < 9; i++) { const a = i * PI * 2 / 9 + lean, d = 0.35 + 0.15 * (i % 2); b.add('ball', px + Math.cos(a) * 0.95, h - 0.1 - d * 0.35, z + Math.sin(a) * 0.95, 1.1, 0.045, 0.22, i % 2 ? '#3f8f4a' : '#2f7a40', { ry: -a, rz: -d }); }
  for (let i = 0; i < 3; i++) b.add('ball', px + 0.17 * Math.cos(i * 2.1), h - 0.25, z + 0.17 * Math.sin(i * 2.1), 0.13, 0.15, 0.13, '#7b5a2e');
}
function tree(b, x, z, s = 1, c) { c ||= b.one(['#3d8b46', '#4f9a4a', '#2f7a45']); b.cyl(x, 0, z, 0.13 * s, 1.5 * s, '#6f4c30'); b.add('rock', x, 2.2 * s, z, 1.05 * s, 0.95 * s, 1.0 * s, c, { ry: b.r() * 6 }); b.add('rock', x + 0.6 * s, 1.8 * s, z + 0.2 * s, 0.65 * s, 0.6 * s, 0.65 * s, c); b.add('rock', x - 0.55 * s, 1.95 * s, z, 0.7 * s, 0.6 * s, 0.6 * s, c); }
function pine(b, x, z, s = 1, c = '#2c6b4a', snow) { b.cyl(x, 0, z, 0.13 * s, 0.8 * s, '#5c412c'); for (let i = 0; i < 3; i++) { b.add('cone', x, (1.25 + i * 0.8) * s, z, (1.05 - i * 0.26) * s, 1.3 * s, (1.05 - i * 0.26) * s, c); if (snow) b.add('cone', x, (1.42 + i * 0.8) * s, z, (0.82 - i * 0.24) * s, 1.0 * s, (0.82 - i * 0.24) * s, '#f3f8ff'); } }
function hills(b, c1, c2, n = 9) { for (let i = 0; i < n; i++) { const a = -PI * (0.08 + 0.84 * i / (n - 1)), d = b.rand(38, 46); b.add('rock', Math.cos(a) * d, -2, Math.sin(a) * d, b.rand(8, 13), b.rand(7, 14), 8, i % 2 ? c1 : c2, { ry: i }); } }
function ground(b, c, r = 60) { b.add('disc', 0, 0, 0, r, 1, r, c); }
function hut(b, x, z, s = 1, ry = 0) {
  const wall = b.one(['#c9a46a', '#b98f58', '#d2b27c']), roof = b.one(['#8f7040', '#7d6138', '#9b7a45']);
  for (const dx of [-1.2, 1.2]) for (const dz of [-0.9, 0.9]) b.cyl(x + dx * s, 0, z + dz * s, 0.07 * s, 0.7 * s, '#6b4c2e');
  b.box(x, 0.65 * s, z, 3 * s, 0.12 * s, 2.3 * s, '#8a6238'); b.box(x, 0.77 * s, z, 2.6 * s, 1.55 * s, 1.9 * s, wall);
  for (let i = 0; i < 7; i++) b.box(x + (i - 3) * 0.41 * s, 0.77 * s, z + 0.95 * s, 0.03 * s, 1.55 * s, 0.03, '#a07c49');
  b.window(x - 0.75 * s, 1.35 * s, z + 0.97 * s, 0.6 * s, 0.55 * s); b.box(x + 0.6 * s, 0.77 * s, z + 0.97 * s, 0.65 * s, 1.3 * s, 0.05, '#6b4527');
  b.roof(x, 2.3 * s, z, 3.9 * s, 1.35 * s, 3.1 * s, roof); b.roof(x, 2.55 * s, z, 3.2 * s, 1.3 * s, 2.5 * s, '#a58652');
  for (let i = 0; i < 3; i++) b.box(x + 0.6 * s, i * 0.22 * s, z + (1.75 - i * 0.24) * s, 0.75 * s, 0.07, 0.24 * s, '#8a6238');
  b.lamp(x - 0.2 * s, 1.9 * s, z + 1.1 * s);
}
function fence(b, x0, x1, z, c = '#a88556') { for (let x = x0; x <= x1; x += 0.32) b.box(x, 0, z, 0.07, 0.75, 0.05, c); b.box((x0 + x1) / 2, 0.5, z, x1 - x0, 0.05, 0.06, c); b.box((x0 + x1) / 2, 0.22, z, x1 - x0, 0.05, 0.06, c); }
function bush(b, x, z, s = 0.5) { b.add('rock', x, s * 0.5, z, s, s * 0.75, s, b.one(['#4f9a4a', '#3d8b46', '#5da552'])); for (let i = 0; i < 4; i++) b.add('ball', x + b.rand(-1, 1) * s * 0.7, s * b.rand(0.7, 1.1), z + s * 0.6, 0.05, 0.05, 0.05, b.one(['#ff7fa2', '#ffd24a', '#ffffff'])); }
function streetLamp(b, x, z) { b.cyl(x, 0, z, 0.05, 3.3, '#3c4250'); b.box(x + 0.25, 3.25, z, 0.6, 0.06, 0.08, '#3c4250'); b.add('ball', x + 0.5, 3.2, z, 0.13, 0.09, 0.13, b.night ? '#ffe2a0' : '#dfe3e8', { glow: b.night }); b.lamp(x + 0.5, 3.1, z); }
function jeepney(b, x, z, c) {
  b.box(x, 0.42, z, 3.6, 0.6, 1.35, c); b.box(x - 0.35, 1.02, z, 2.8, 0.7, 1.28, '#2b3340'); b.box(x - 0.35, 1.66, z, 3.0, 0.12, 1.42, '#e9edf2'); b.box(x + 1.45, 0.42, z, 0.75, 0.85, 1.2, '#dfe5ec');
  b.box(x, 0.72, z + 0.69, 3.5, 0.1, 0.02, '#ffd24a'); b.box(x, 0.56, z + 0.69, 3.5, 0.06, 0.02, '#ffffff'); for (let i = 0; i < 5; i++) b.box(x - 1.6 + i * 0.62, 1.02, z + 0.65, 0.06, 0.66, 0.04, c);
  for (const dx of [-1.15, 1.2]) for (const s of [1, -1]) { b.add('cyl', x + dx, 0.34, z + s * 0.66, 0.34, 0.2, 0.34, '#1d2027', { rx: PI / 2 }); b.add('cyl', x + dx, 0.34, z + s * 0.77, 0.16, 0.02, 0.16, '#cfd6de', { rx: PI / 2 }); }
  for (const s of [1, -1]) b.add('ball', x + 1.84, 0.85, z + s * 0.42, 0.06, 0.12, 0.12, '#fff2c4', { glow: true });
}

// Closed room: the camera always stays inside, so there are never empty edges in a vertical frame.
function room(b, { wall, wall2, floor, trim = '#f2ede0', w = 4.4, h = 3.5, tile }) {
  b.box(0, -0.1, 3, w * 2 + 0.4, 0.1, 13.4, floor);
  if (tile) for (let x = -w + 0.5; x < w; x += 1) for (let z = -3; z < 9; z += 1) if ((Math.round(x - 0.5) + Math.round(z)) & 1) b.box(x, 0, z + 0.5, 1, 0.004, 1, tile);
  if (!tile) for (let x = -w; x < w; x += 0.55) b.box(x, 0, 3, 0.018, 0.004, 13, '#7a4f2a');
  b.box(0, 0, -3.35, w * 2 + 0.4, h, 0.1, wall); b.box(-w - 0.05, 0, 3, 0.1, h, 13.4, wall2 || wall); b.box(w + 0.05, 0, 3, 0.1, h, 13.4, wall2 || wall);
  b.box(0, h, 3, w * 2 + 0.4, 0.1, 13.4, '#efe9dc'); b.box(0, 0, -3.28, w * 2, 0.14, 0.05, trim); for (const s of [1, -1]) b.box(s * (w - 0.01), 0, 3, 0.05, 0.14, 13, trim);
}
function picture(b, x, y, z, w, h, c) { b.box(x, y, z, w, h, 0.05, '#6b4a2c'); b.box(x, y + 0.05, z + 0.02, w - 0.1, h - 0.1, 0.04, c); b.add('ball', x + w * 0.18, y + h * 0.65, z + 0.045, w * 0.1, w * 0.1, 0.005, '#ffe08a'); b.add('ball', x - w * 0.05, y + h * 0.22, z + 0.045, w * 0.32, h * 0.16, 0.005, '#3f7f58'); }
function plant(b, x, z, s = 1) { b.cyl(x, 0, z, 0.17 * s, 0.32 * s, '#b5623a'); for (let i = 0; i < 7; i++) { const a = i * 0.9; b.add('ball', x + Math.cos(a) * 0.18 * s, 0.68 * s, z + Math.sin(a) * 0.18 * s, 0.06 * s, 0.36 * s, 0.1 * s, i % 2 ? '#3d8b46' : '#57a550', { rz: -Math.cos(a) * 0.5, rx: Math.sin(a) * 0.5 }); } }
function bulb(b, x, z, h = 3.5) { b.cyl(x, h - 0.55, z, 0.012, 0.55, '#333333'); b.add('cone', x, h - 0.6, z, 0.24, 0.2, 0.24, '#e8b23c'); b.add('ball', x, h - 0.72, z, 0.09, 0.09, 0.09, '#fff1c9', { glow: true }); b.lamp(x, h - 0.8, z); }
function curtains(b, x, y, z, w, h, c) { for (const s of [1, -1]) for (let i = 0; i < 4; i++) b.cyl(x + s * (w / 2 + 0.02 + i * 0.08), y - 0.15, z, 0.05, h + 0.35, i % 2 ? c : c, {}); b.add('cyl', x, y + h + 0.24, z, 0.02, w + 0.9, 0.02, '#6b4a2c', { rz: PI / 2 }); }

/* ---------- places ---------- */
const BUILD = {
  village(b) {
    ground(b, '#6fa04e'); hills(b, '#4f8a5c', '#5f9a68'); b.box(0, 0, 1.2, 60, 0.012, 3.1, '#c2a273');
    for (let i = 0; i < 22; i++) b.add('rock', b.rand(-9, 9), 0.02, b.rand(-0.4, 2.8), b.rand(0.04, 0.1), 0.05, b.rand(0.04, 0.1), '#a58a60');
    const flip = b.r() > 0.5 ? 1 : -1; hut(b, -2.9 * flip, -3.6, 1.05); hut(b, 4.1 * flip, -5.6, 0.95); hut(b, -8.8 * flip, -6.5, 1);
    for (const [x, z, h] of [[0.7, -4.8, 5.4], [6.6, -4, 4.8], [-6, -3.2, 5], [9.5, -8, 6], [-11, -9, 6], [1.8, -9, 6.2]]) palm(b, x * flip, z, h + b.rand(-0.4, 0.5));
    fence(b, flip > 0 ? 1.4 : -6, flip > 0 ? 6 : -1.4, -2.2); for (let i = 0; i < 7; i++) bush(b, b.rand(-9, 9), b.rand(-3, -1.4), b.rand(0.25, 0.42));
    for (let r = 0; r < 5; r++) for (let i = 0; i < 26; i++) b.add('cone', -13 + i + (r % 2) * 0.4, 0.2, -11 - r * 1.2, 0.17, 0.5, 0.17, r % 2 ? '#b9c24a' : '#9dbb48');
    for (let i = 0; i < 90; i++) b.add('cone', b.rand(-12, 12), 0.07, b.r() > 0.5 ? b.rand(-2.3, -0.6) : b.rand(3, 6), 0.03, 0.2, 0.03, '#5a8f42');
  },
  city(b) {
    ground(b, '#5b606b'); b.box(0, 0, 1.2, 70, 0.01, 5.2, '#3f444f'); for (let x = -30; x < 30; x += 2.2) b.box(x, 0.01, 3.1, 1.1, 0.006, 0.12, '#e8d264'); b.box(0, 0, -2.4, 70, 0.14, 2.2, '#9aa0a8'); b.box(0, 0, -1.28, 70, 0.16, 0.12, '#c7ccd2');
    const pal = ['#d98b5f', '#c9b48a', '#8aa5b8', '#c26a5a', '#7f9f86', '#b8a0b8', '#d9c36a']; let x = -17;
    while (x < 17) {
      const w = b.rand(2.8, 4.2), h = b.rand(4.5, 11), c = b.one(pal); b.box(x + w / 2, 0, -5.6, w - 0.06, h, 4, c); b.box(x + w / 2, h, -5.6, w + 0.1, 0.18, 4.1, '#e8e2d4');
      const n = Math.floor(w / 0.95); for (let f = 0; f * 1.35 + 2.7 < h - 0.8; f++) for (let i = 0; i < n; i++) { const lit = b.night && b.r() > 0.4; b.box(x + (i + 0.5) * w / n, 2.7 + f * 1.35, -3.6, 0.52, 0.75, 0.06, lit ? b.one(['#ffd27a', '#ffe7ae', '#9fd8ff']) : '#46607a', { glow: lit }); }
      const a = b.one(['#e4572e', '#2f8f83', '#f2b134', '#3667b0', '#b23a55']); b.box(x + w / 2, 0.14, -3.58, w - 0.7, 1.75, 0.05, '#2b3340'); b.box(x + w / 2, 2.0, -3.2, w - 0.3, 0.07, 0.85, a, { rx: 0.25 }); b.box(x + w / 2, 2.2, -3.52, w - 0.6, 0.36, 0.1, a, { glow: b.night }); for (let i = 0; i < 5; i++) b.box(x + w / 2 + (i - 2) * 0.32, 2.31, -3.45, b.rand(0.12, 0.24), 0.13, 0.03, '#ffffff', { glow: b.night }); x += w;
    }
    for (const x of [-7.5, -2.6, 2.9, 8]) streetLamp(b, x, -1.6); jeepney(b, b.r() > 0.5 ? 5.6 : -5.6, -0.3, b.one(['#d8323c', '#2f7fd1', '#3d9b5c'])); for (let i = 0; i < 4; i++) { b.add('cyl', 0, 4.4 + i * 0.16, -1.65, 0.012, 60, 0.012, '#22252c', { rz: PI / 2 }); }
    for (let i = 0; i < 12; i++) b.box(-26 + i * 4.8, 0, -20, 4, b.rand(12, 24), 4, i % 2 ? '#7f8794' : '#6d7686');
  },
  sala(b) {
    room(b, { wall: b.one(['#e9d3a5', '#c8ddd0', '#e6c3ae', '#cdd6e6']), floor: '#a9743f' }); const s = b.r() > 0.5 ? 1 : -1, c = b.one(['#2f8f83', '#b5473c', '#3a5f94', '#8b5aa0']);
    b.box(0.2, 0.002, 0, 3.6, 0.012, 2.4, b.one(['#c65a45', '#476a96', '#76915a'])); b.box(0.2, 0.004, 0, 3.2, 0.014, 2.0, '#efe0bd'); b.window(-1.9 * s, 1.15, -3.28, 1.25, 1.25); curtains(b, -1.9 * s, 1.15, -3.2, 1.3, 1.25, c);
    b.box(0.9 * s, 0.12, -2.75, 2.3, 0.35, 0.85, c); b.box(0.9 * s, 0.4, -3.05, 2.3, 0.55, 0.25, c); for (const d of [1.12, -1.12]) b.box(0.9 * s + d, 0.12, -2.75, 0.22, 0.6, 0.88, c); for (const d of [-0.6, 0.6]) b.box(0.9 * s + d, 0.48, -2.85, 0.42, 0.36, 0.14, '#f4d58a', { rx: -0.25 });
    picture(b, 0.5 * s, 1.75, -3.27, 0.95, 0.65, '#8cc3dd'); picture(b, 1.5 * s, 1.85, -3.27, 0.5, 0.5, '#f0b48a'); plant(b, 3.7 * s, -2.7, 1.35); plant(b, -3.8 * s, -2.8, 1.1); b.box(-3.9 * s, 0, -1, 0.6, 0.75, 1.6, '#7a5230'); b.box(-3.9 * s, 0.78, -1, 0.12, 0.75, 1.25, '#15181f'); bulb(b, 0, -0.9); b.box(3.95 * s, 0, 0.2, 0.55, 2.1, 1.2, '#8a5f38'); for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) b.box((3.72) * s, 0.2 + i * 0.5, -0.25 + j * 0.17, 0.12, 0.34, 0.1, b.one(['#d8323c', '#2f7fd1', '#f2b134', '#3d9b5c', '#efe0bd']));
  },
  kitchen(b) {
    const c = b.one(['#4d8f86', '#c9793f', '#5d7fae', '#8a9c58']); room(b, { wall: '#f0e3c4', floor: '#d8d2c2', tile: '#b9cdc6' }); b.box(0, 0, -2.95, 7.4, 0.88, 0.7, c); b.box(0, 0.88, -2.93, 7.5, 0.06, 0.76, '#e9e4da');
    for (let x = -3.2; x < 3.6; x += 0.92) { b.box(x, 0.12, -2.59, 0.8, 0.65, 0.03, '#ffffff'); b.box(x + 0.28, 0.42, -2.565, 0.03, 0.14, 0.03, '#8a8f98'); } for (let x = -4; x < 4; x += 0.4) for (let j = 0; j < 2; j++) b.box(x, 1.0 + j * 0.24, -3.29, 0.37, 0.21, 0.03, j % 2 ? '#dbe9e4' : '#ffffff');
    b.window(-0.3, 1.6, -3.28, 1.3, 1.05); curtains(b, -0.3, 1.6, -3.2, 1.35, 1.05, '#e4572e'); for (const x of [-2.6, 2.1]) b.box(x, 1.8, -3.1, 1.6, 0.85, 0.42, c); b.box(3.75, 0, -2.85, 0.95, 2.05, 0.85, '#e8ecef'); b.box(3.75, 1.25, -2.42, 0.95, 0.02, 0.02, '#8a8f98'); b.box(3.4, 1.4, -2.4, 0.04, 0.35, 0.04, '#8a8f98');
    b.box(-2.1, 0.94, -2.9, 0.75, 0.06, 0.5, '#2a2d35'); b.cyl(-2.25, 1.0, -2.9, 0.16, 0.2, '#b8bec7'); b.cyl(-1.92, 1.0, -2.9, 0.14, 0.09, '#2a2d35'); for (const [x, k] of [[0.9, '#d8323c'], [1.1, '#f2b134'], [1.32, '#3d9b5c']]) b.cyl(x, 0.94, -3, 0.07, 0.24, k); b.cyl(2.3, 0.94, -2.85, 0.17, 0.22, '#f4f4f4'); bulb(b, 0, -0.8); plant(b, -3.95, -2, 1.1);
  },
  bedroom(b) {
    const c = b.one(['#b9c9e2', '#e6c7c7', '#cfe0c4', '#e2d6b4']); room(b, { wall: c, floor: '#9c6d44' }); b.box(0, 0.002, 0.2, 3.2, 0.012, 2, '#ead9b8'); const s = b.r() > 0.5 ? 1 : -1;
    b.window(1.7 * s, 1.2, -3.28, 1.2, 1.3); curtains(b, 1.7 * s, 1.2, -3.2, 1.25, 1.3, '#f0b04c'); b.box(-2.9 * s, 0, -2.9, 1.7, 2.25, 0.75, '#8a5f38'); for (const d of [-0.42, 0.42]) { b.box((-2.9) * s + d, 0.1, -2.51, 0.78, 2.05, 0.03, '#a5764a'); b.cyl(-2.9 * s + d * 0.2, 1.05, -2.48, 0.025, 0.1, '#e0c070'); }
    b.box(3.7 * s, 0, -2.5, 0.65, 0.6, 0.55, '#8a5f38'); b.cyl(3.7 * s, 0.6, -2.5, 0.04, 0.25, '#ddd2bb'); b.add('cone', 3.7 * s, 0.98, -2.5, 0.2, 0.28, 0.2, '#ffdf9a', { glow: true }); b.lamp(3.6 * s, 1.1, -2.3); picture(b, -0.4 * s, 1.7, -3.27, 0.8, 0.6, '#f0b48a'); b.box(0.2 * s, 0, -3.0, 1.1, 0.75, 0.45, '#7a5230'); for (let i = 0; i < 4; i++) b.box((0 + i * 0.13) * s, 0.75, -3, 0.09, b.rand(0.22, 0.34), 0.2, b.one(['#d8323c', '#2f7fd1', '#f2b134'])); plant(b, -3.9 * s, -1.4, 1);
  },
  school(b) {
    room(b, { wall: '#dfe8c8', floor: '#b98a55' }); b.box(0, 0.95, -3.27, 4.3, 1.5, 0.06, '#8a5f38'); b.box(0, 1.02, -3.24, 4.15, 1.36, 0.05, '#28584a'); for (let j = 0; j < 3; j++) for (let i = 0; i < 6; i++) b.box(-1.6 + i * 0.52 + b.rand(-0.03, 0.03), 2.05 - j * 0.32, -3.2, b.rand(0.2, 0.42), 0.035, 0.02, '#e9f2ea'); b.box(0, 0.92, -3.18, 4.2, 0.04, 0.12, '#c8a06a');
    for (const s of [1, -1]) { b.window(s * 3.35, 1.2, -3.28, 1.1, 1.2); for (let z = -2; z < 4; z += 1.9) b.window(s * 4.33, 1.2, z, 1.2, 1.2, -s * PI / 2); }
    for (const [x, z] of [[-3, -1.8], [3, -1.8], [-3.2, -0.3], [3.2, -0.3], [-1.6, -2.1], [1.6, -2.1]]) { b.box(x, 0.68, z, 0.85, 0.04, 0.5, '#d0a468'); for (const dx of [-0.38, 0.38]) for (const dz of [-0.2, 0.2]) b.box(x + dx, 0, z + dz, 0.035, 0.68, 0.035, '#59616e'); b.box(x, 0.4, z + 0.55, 0.4, 0.04, 0.36, '#b07b46'); b.box(x, 0.0, z + 0.7, 0.35, 0.8, 0.035, '#b07b46'); }
    for (let i = 0; i < 9; i++) b.add('pyr', -4 + i, 2.95, -3.2, 0.35, 0.35, 0.02, ['#d8323c', '#f2b134', '#2f7fd1', '#3d9b5c'][i % 4], { rx: PI }); b.add('ball', 2.6, 0.95, -2.85, 0.17, 0.17, 0.17, '#4a90c2'); b.box(2.6, 0, -2.85, 0.7, 0.78, 0.45, '#8a5f38'); bulb(b, 0, -0.5);
  },
  hospital(b) {
    room(b, { wall: '#d3e8e6', wall2: '#e4f0ee', floor: '#cfd8da', tile: '#dde5e6' }); b.box(0, 1.0, -3.28, 8.8, 0.12, 0.05, '#5fae9f'); b.window(-2.5, 1.35, -3.27, 1.3, 1.2); b.box(2.9, 0, -3.25, 1.05, 2.2, 0.08, '#8cbcb4'); b.box(2.9, 1.45, -3.2, 0.4, 0.45, 0.06, '#eef6ff');
    b.box(0.6, 2.0, -3.27, 0.42, 0.42, 0.05, '#ffffff'); b.box(0.6, 2.06, -3.23, 0.1, 0.3, 0.04, '#d8323c'); b.box(0.6, 2.16, -3.23, 0.3, 0.1, 0.04, '#d8323c'); for (let i = 0; i < 12; i++) b.cyl(-4.2 + 0.09 * i, 0.4, -2.2 - 0.03 * (i % 2), 0.05, 2.1, '#a9d3cd');
    b.cyl(-1.2, 0, -2.4, 0.02, 1.9, '#aab2bb'); b.box(-1.2, 1.55, -2.4, 0.16, 0.3, 0.06, '#dff3ff'); b.box(1.4, 0, -2.7, 0.6, 1.0, 0.45, '#eef1f3'); b.box(1.4, 1.02, -2.7, 0.55, 0.42, 0.12, '#2a3140'); for (let i = 0; i < 9; i++) b.box(1.19 + i * 0.052, 1.2 + (i === 4 ? 0.06 : i === 5 ? -0.05 : 0), -2.63, 0.045, i === 4 || i === 5 ? 0.13 : 0.018, 0.01, '#5dffa0', { glow: true }); for (const x of [-2, 0, 2]) { b.box(x, 3.44, 0, 1.1, 0.05, 0.5, '#ffffff', { glow: true }); } b.lamp(0, 3.2, 0, '#eaf6ff'); plant(b, 3.9, -2.8, 1.1);
  },
  church(b) {
    room(b, { wall: '#ead9b8', floor: '#b9a384', h: 6.2, tile: '#cbb696' }); b.box(0, 0.01, 3, 1.4, 0.01, 12, '#a3252f'); b.box(0, 0, -2.75, 6, 0.2, 1.4, '#d8c9a8'); b.box(0, 0.2, -2.7, 2, 0.85, 0.6, '#f7f1e2'); b.box(0, 1.05, -2.7, 2.2, 0.06, 0.7, '#ffffff'); b.box(0, 0.3, -2.39, 0.5, 0.6, 0.02, '#c79a2b');
    b.box(0, 2.2, -3.2, 0.14, 1.7, 0.08, '#7a5230'); b.box(0, 3.15, -3.2, 0.95, 0.14, 0.08, '#7a5230'); for (const s of [1, -1]) { for (const x of [1.7, 3.1]) { const cs = ['#d8323c', '#2f7fd1', '#f2b134', '#3d9b5c', '#7b4fc9']; for (let j = 0; j < 7; j++) for (let i = 0; i < 2; i++) b.box(s * x + (i - 0.5) * 0.3, 1.9 + j * 0.3, -3.27, 0.28, 0.28, 0.04, cs[(i * 3 + j) % 5], { glow: true }); b.add('cyl', s * x, 4.0, -3.27, 0.3, 0.04, 0.3, '#f2b134', { rx: PI / 2, glow: true }); }
      for (let z = -1.6; z < 7; z += 1.9) { b.cyl(s * 4.1, 0, z, 0.2, 6.2, '#f4ecd9'); b.cyl(s * 4.1, 0, z, 0.3, 0.3, '#d8c9a8'); } for (const z of [-0.9, 0.2]) { b.box(s * 2.75, 0.42, z, 2.1, 0.05, 0.42, '#8a5f38'); b.box(s * 2.75, 0, z + 0.22, 2.1, 0.95, 0.05, '#7a5230'); } b.cyl(s * 0.75, 1.1, -2.7, 0.035, 0.3, '#fff6dd'); b.add('ball', s * 0.75, 1.46, -2.7, 0.025, 0.06, 0.025, '#ffb62e', { glow: true }); for (let i = 0; i < 6; i++) b.add('ball', s * (1.5 + 0.13 * (i % 3)), 0.75 + 0.12 * Math.floor(i / 3), -2.45, 0.09, 0.09, 0.09, i % 2 ? '#ffffff' : '#ff9db5'); b.cyl(s * 1.63, 0.2, -2.5, 0.12, 0.5, '#d8c9a8'); }
    b.lamp(0, 4.4, -1.5); b.add('cyl', 0, 4.7, 0.2, 0.7, 0.05, 0.7, '#c79a2b'); for (let i = 0; i < 8; i++) b.add('ball', 0.7 * Math.cos(i * PI / 4), 4.85, 0.2 + 0.7 * Math.sin(i * PI / 4), 0.05, 0.09, 0.05, '#fff1c9', { glow: true });
  },
  office(b) {
    room(b, { wall: '#dde3ea', floor: '#7c8794', wall2: '#c9d3de' }); for (let i = 0; i < 5; i++) { b.box(-3.3 + i * 1.65, 0.75, -3.3, 1.55, 2.3, 0.05, b.night ? '#1b2742' : '#a9d3ea', { glow: true }); b.box(-4.1 + i * 1.65, 0.7, -3.25, 0.07, 2.4, 0.08, '#ffffff'); }
    for (let i = 0; i < 16; i++) { const h = b.rand(0.3, 1.5), x = -3.9 + i * 0.52; b.box(x, 0.78, -3.27, 0.42, h, 0.03, b.night ? '#26345a' : '#7f9fb8'); for (let j = 0; b.night && j < 4; j++) b.box(x + b.rand(-0.14, 0.14), 0.85 + b.rand(0, h - 0.1), -3.25, 0.05, 0.05, 0.02, '#ffd27a', { glow: true }); }
    for (const [x, z] of [[-3.1, -2.1], [3.1, -2.1]]) { b.box(x, 0.7, z, 1.6, 0.05, 0.75, '#c79c68'); for (const d of [-0.75, 0.75]) b.box(x + d, 0, z, 0.05, 0.7, 0.7, '#59616e'); b.box(x, 0.85, z - 0.1, 0.65, 0.4, 0.03, '#1b2029'); b.box(x, 0.88, z - 0.08, 0.6, 0.34, 0.02, '#7fc4e8', { glow: true }); b.box(x, 0.75, z - 0.12, 0.08, 0.14, 0.05, '#59616e'); b.box(x, 0.35, z - 0.7, 0.45, 0.6, 0.4, '#2a3140'); } plant(b, 0, -2.9, 1.2); b.box(4.1, 0, 0.6, 0.5, 1.5, 1.6, '#8c97a5'); for (const x of [-2, 2]) b.box(x, 3.44, -0.5, 1.6, 0.05, 0.4, '#ffffff', { glow: true }); b.lamp(0, 3.2, -0.3, '#eef5ff');
  },
  market(b) {
    ground(b, '#a99a83'); for (let i = 0; i < 60; i++) b.box(b.rand(-10, 10), 0, b.rand(-3, 6), b.rand(0.3, 0.7), 0.008, b.rand(0.3, 0.6), i % 2 ? '#b8aa93' : '#978a75');
    const cs = [['#d8323c', '#ffffff'], ['#2f7fd1', '#ffffff'], ['#3d9b5c', '#ffe9a8'], ['#f2b134', '#ffffff']]; [-7.6, -4.4, -1.2, 2, 5.2, 8.4].forEach((x, k) => { const [a, c] = cs[(k + Math.floor(b.r() * 4)) % 4], z = -3.1 - (k % 2) * 0.35; b.box(x, 0, z, 2.7, 0.8, 1.1, '#9a6a3c'); b.box(x, 0.8, z + 0.05, 2.8, 0.05, 1.25, '#b98a55'); for (const d of [-1.35, 1.35]) { b.cyl(x + d, 0, z + 0.6, 0.04, 2.2, '#6b4c2e'); b.cyl(x + d, 0, z - 0.6, 0.04, 2.7, '#6b4c2e'); } for (let i = 0; i < 8; i++) b.box(x - 1.26 + i * 0.36, 2.38, z, 0.36, 0.05, 1.75, i % 2 ? a : c, { rx: 0.32 });
      const f = [['#e4572e', '#f2b134'], ['#6fae3f', '#d8323c'], ['#f2d34a', '#7b4fc9'], ['#c98a4a', '#8fbf4a']][k % 4]; for (let g = 0; g < 3; g++) { b.box(x - 0.85 + g * 0.85, 0.84, z + 0.1, 0.74, 0.1, 0.75, '#7a5230'); for (let i = 0; i < 12; i++) b.add('ball', x - 1.1 + g * 0.85 + (i % 4) * 0.17, 0.99 + (i > 7 ? 0.09 : 0), z - 0.12 + Math.floor((i % 8) / 4) * 0.22, 0.095, 0.09, 0.095, f[g % 2]); } if (b.night) { b.add('ball', x, 2.1, z + 0.4, 0.09, 0.09, 0.09, '#fff1c9', { glow: true }); } b.lamp(x, 2, z + 0.5); });
    for (let i = 0; i < 9; i++) b.box(-16 + i * 4, 0, -8, 3.9, b.rand(3, 5), 3, b.one(['#c9b48a', '#b88a6a', '#9fb0a8', '#d0a58a'])); for (let i = 0; i < 34; i++) b.add('pyr', -9 + i * 0.55, 3.35 - 0.25 * Math.sin((i % 9) / 8 * PI), -1.7, 0.26, 0.3, 0.02, ['#d8323c', '#f2b134', '#2f7fd1', '#3d9b5c', '#ffffff'][i % 5], { rx: PI });
  },
  beach(b) {
    ground(b, '#ecd6a0'); b.box(0, -0.02, -33, 130, 0.05, 56, '#2f9dc0'); b.box(0, 0.0, -6.6, 130, 0.045, 3.6, '#5fc3cf'); b.box(0, 0.0, -4.75, 130, 0.05, 0.3, '#f4fbff'); for (let i = 0; i < 60; i++) b.box(b.rand(-22, 22), 0.03, b.rand(-30, -6), b.rand(0.6, 2.4), 0.012, 0.07, '#bfe8ef');
    const s = b.r() > 0.5 ? 1 : -1; for (const [x, z, h] of [[-4.6, -3, 5.4], [-6.4, -1.4, 4.8], [6.8, -2.8, 5.6], [-9, -2.6, 6]]) palm(b, x * s, z, h); b.add('rock', -16, 0, -36, 11, 6, 5, '#4f8a6c'); b.add('rock', 17, 0, -40, 14, 9, 5, '#5a9576'); b.add('rock', 3.9 * s, 0.1, -3.6, 0.7, 0.5, 0.5, '#8d8a86'); b.add('rock', 4.7 * s, 0.1, -3.4, 0.4, 0.35, 0.4, '#a09c96');
    b.add('ball', 1.4 * s, 0.35, -9, 1.9, 0.32, 0.42, '#e4572e'); b.cyl(1.4 * s, 0.4, -9, 0.04, 2.4, '#7a5230'); b.add('pyr', 1.9 * s, 1.9, -9, 1.1, 1.8, 0.04, '#ffffff'); for (const d of [1, -1]) b.add('cyl', 1.4 * s, 0.35, -9 + d * 0.95, 0.04, 3, 0.04, '#d8b070', { rz: PI / 2 }); for (let i = 0; i < 16; i++) b.add('ball', b.rand(-7, 7), 0.015, b.rand(-2.8, 5), 0.05, 0.03, 0.045, b.one(['#ffffff', '#f3b7a4', '#d9c08a']));
  },
  forest(b) {
    ground(b, '#4a7a41'); hills(b, '#3d6f58', '#4a7f64', 11); b.box(0, 0, 1.2, 60, 0.012, 2.4, '#8f7550'); for (let i = 0; i < 44; i++) { const x = b.rand(-15, 15), z = b.rand(-15, -2.4); (b.r() > 0.55 ? pine : tree)(b, x, z, b.rand(1.1, 2.0)); } for (const s of [1, -1]) { tree(b, s * 5.4, -1.2, 1.6); pine(b, s * 7.4, 0.6, 1.8); }
    for (let i = 0; i < 12; i++) b.add('rock', b.rand(-8, 8), 0.05, b.rand(-2.6, -0.8), b.rand(0.12, 0.45), b.rand(0.12, 0.3), 0.25, '#8d9288'); for (let i = 0; i < 90; i++) b.add('cone', b.rand(-11, 11), 0.1, b.r() > 0.5 ? b.rand(-2.4, -0.3) : b.rand(2.7, 6), 0.04, 0.26, 0.04, '#5f9a48'); for (let i = 0; i < 26; i++) b.add('ball', b.rand(-8, 8), 0.2, b.rand(-2.4, -0.3), 0.05, 0.05, 0.05, b.one(['#ffffff', '#ffd24a', '#f27fa5'])); b.add('cyl', 3.2, 0.24, -1.1, 0.24, 1.8, 0.24, '#6b4c2e', { rz: PI / 2, ry: 0.3 });
  },
  stage(b) {
    const c = b.one(['#9c2230', '#27407e', '#5b2f7e']); b.box(0, -0.1, 3, 13, 0.1, 13.4, '#5b3a25'); for (let i = -9; i <= 9; i++) b.box(i * 0.6, 0, 3, 0.02, 0.004, 13, '#432a1a'); b.box(0, 0, -3.4, 13, 7, 0.1, '#181018'); for (let i = 0; i < 26; i++) b.cyl(-6.25 + i * 0.5, 0, -3.15 - 0.09 * (i % 2), 0.27, 7, c); for (const s of [1, -1]) for (let i = 0; i < 8; i++) b.cyl(s * (4.4 + (i % 2) * 0.12), 0, -2.9 + i * 0.5, 0.27, 7, c);
    for (const s of [1, -1]) b.box(s * 5, 0, 5, 0.1, 7, 9, '#1a1218'); b.box(0, 7, 3, 13, 0.1, 13, '#120c12'); b.box(0, 4.1, -2.55, 4.6, 0.75, 0.05, '#f7f1e2'); for (let i = 0; i < 11; i++) b.box(-1.7 + i * 0.34, 4.33, -2.5, 0.22, 0.28, 0.03, i % 3 ? '#27407e' : '#c79a2b'); for (let i = 0; i < 9; i++) { b.add('ball', -2.4 + i * 0.6, 5.2 + 0.18 * Math.sin(i), -2.5, 0.2, 0.25, 0.2, ['#f2b134', '#ffffff', '#5fa8e0'][i % 3]); } for (const s of [1, -1]) { b.box(s * 3.3, 0, -2.3, 0.6, 0.9, 0.5, '#c79a2b'); for (let i = 0; i < 9; i++) b.add('ball', s * 3.3 + 0.28 * Math.cos(i * 0.7), 1.02 + 0.12 * (i % 2), -2.3 + 0.2 * Math.sin(i * 0.7), 0.12, 0.11, 0.12, i % 2 ? '#ffffff' : '#ff9db5'); for (const x of [1.3, 3.1]) { b.add('cyl', s * x, 6.2, 1, 0.15, 0.4, 0.15, '#2a2d35', { rx: 0.7 }); b.add('ball', s * x, 6.05, 0.86, 0.12, 0.08, 0.12, '#fff1c9', { glow: true }); } } b.lamp(0, 5, 1); b.lamp(-2.4, 5, 1); b.lamp(2.4, 5, 1);
  },
  rooftop(b) {
    ground(b, '#59606c', 9); b.box(0, 0, -3.1, 18, 1.0, 0.18, '#a9a295'); b.box(0, 1.0, -3.1, 18, 0.07, 0.3, '#c9c2b4'); for (let i = 0; i < 40; i++) { const x = -32 + i * 1.65, d = b.rand(-34, -13), h = b.rand(4, 17) - 6; b.box(x, -8, d, b.rand(1.6, 3.2), h + 8, 2.5, b.one(['#7f8794', '#8d8276', '#6d7686', '#9a8a86'])); for (let j = 0; j < 14; j++) if (b.night && b.r() > 0.25) b.box(x + b.rand(-0.7, 0.7), b.rand(-3, h - 0.5), d + 1.28, 0.2, 0.26, 0.03, b.one(['#ffd27a', '#ffe7ae', '#9fd8ff']), { glow: true }); }
    const s = b.r() > 0.5 ? 1 : -1; b.cyl(-3.7 * s, 0.9, -2.1, 0.75, 1.5, '#c8733c'); for (const a of [0, 1.57, 3.14, 4.71]) b.cyl(-3.7 * s + 0.55 * Math.cos(a), 0, -2.1 + 0.55 * Math.sin(a), 0.05, 0.9, '#3c4250'); b.box(4 * s, 0, -2, 2.2, 2.4, 1.8, '#b7a78f'); b.box(4 * s, 0, -1.08, 0.85, 1.95, 0.05, '#5b7a6c'); for (const x of [-2, 2.4]) b.cyl(x * s, 0, -1.6, 0.035, 2.1, '#8a8f98'); b.add('cyl', 0.2 * s, 2.05, -1.6, 0.01, 4.4, 0.01, '#dfe3e8', { rz: PI / 2 }); ['#ffffff', '#e4572e', '#2f7fd1', '#f2b134', '#7fb68a'].forEach((c, i) => b.box((-1.5 + i * 0.78) * s, 1.3, -1.6, 0.55, 0.75, 0.025, c)); for (let i = 0; i < 26; i++) b.add('ball', -6 + i * 0.48, 2.75 - 0.32 * Math.sin((i % 13) / 12 * PI), -2.6, 0.045, 0.055, 0.045, '#ffdf9a', { glow: true }); b.lamp(0, 2.6, -2.2); plant(b, 2.2 * s, -2.6, 1.2); plant(b, -1.9 * s, -2.7, 1);
  },
  snow(b) {
    ground(b, '#e9f1f8'); hills(b, '#b9cde0', '#cddceb'); b.box(0, 0, 1.2, 60, 0.012, 2.6, '#cfdbe6'); [-5.4, 0.2, 5.6].forEach((x, i) => { const z = -4.6 - (i % 2) * 1.1, c = b.one(['#a5443a', '#4f7492', '#c79a56', '#5b7f68']); b.box(x, 0, z, 3.4, 2.3, 2.6, c); for (const d of [-1.7, 1.7]) b.box(x + d, 0, z + 1.31, 0.12, 2.3, 0.06, '#ffffff'); b.gable(x, 2.25, z, 4.1, 1.5, 3.1, '#f7fbff'); b.add('pyr', x, 2.85, z + 1.2, 3.0, 1.2, 0.2, c); b.window(x - 0.9, 0.9, z + 1.32, 0.75, 0.8); b.window(x + 0.95, 0.9, z + 1.32, 0.75, 0.8); b.box(x, 0, z + 1.32, 0.7, 1.6, 0.07, '#6b4527'); b.box(x + 1, 3, z - 0.3, 0.4, 1.3, 0.4, '#8c5a48'); b.box(x + 1, 4.3, z - 0.3, 0.5, 0.12, 0.5, '#ffffff'); b.lamp(x, 1.7, z + 1.6); });
    for (let i = 0; i < 20; i++) pine(b, b.rand(-14, 14), b.rand(-14, -8), b.rand(1.3, 2.3), '#2f6b55', true); pine(b, -2.7, -3, 1.35, '#2f6b55', true); for (let i = 0; i < 22; i++) b.add('ball', -2.7 + 1.1 * (1 - i / 26) * Math.cos(i * 1.3), 0.9 + i * 0.12, -3 + 1.1 * (1 - i / 26) * Math.sin(i * 1.3), 0.07, 0.07, 0.07, b.one(['#ff5a4f', '#ffd24a', '#6fc3ff']), { glow: true }); for (const x of [-7.2, 3]) streetLamp(b, x, -1.9); b.add('ball', 2.1, 0.35, -2.2, 0.42, 0.38, 0.42, '#ffffff'); b.add('ball', 2.1, 0.9, -2.2, 0.29, 0.27, 0.29, '#ffffff'); b.add('ball', 2.1, 1.3, -2.2, 0.19, 0.18, 0.19, '#ffffff'); b.add('cone', 2.1, 1.3, -1.98, 0.035, 0.22, 0.035, '#ff8c1a', { rx: PI / 2 }); for (let i = 0; i < 14; i++) b.add('ball', b.rand(-9, 9), 0, b.r() > 0.5 ? b.rand(-2.6, -0.6) : b.rand(3, 6), b.rand(0.4, 1.1), b.rand(0.08, 0.2), b.rand(0.3, 0.6), '#ffffff');
  },
  studio(b) { ground(b, b.one(['#d9a441', '#3f7f8c', '#b9574a', '#6b7fae', '#7a9a5c'])); },
};

export function buildPlace(name, variant, night) {
  const b = new Builder(variant * 97 + name.length * 13 + name.charCodeAt(0), night);
  (BUILD[name] || BUILD.village)(b);
  const g = new THREE.Group();
  const lit = b.mesh(b.lit, buildPlace.lit ||= new THREE.MeshLambertMaterial({ vertexColors: true })); lit.receiveShadow = true; g.add(lit);
  if (b.glow.i.length) g.add(b.mesh(b.glow, buildPlace.glow ||= new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
  g.userData.lamps = b.lamps;
  g.traverse((o) => { o.matrixAutoUpdate = false; });
  return g;
}
