// Every shape is generated here once, so Three.js and Blender draw exactly the same model.
// A mesh is { v: [x,y,z,...], f: [a,b,c,...], smooth, morphs?: { name: [dx,dy,dz,...] } }.
import { sub, cross, norm, add, mul, qrot, qbasis } from './math.js';
const R = (n) => Math.round(n * 1e5) / 1e5;
export const mesh = (v, f, smooth = true) => ({ v: v.map(R), f, smooth });

// Grid surface from fn(u, v); u wraps around when `wrap` is set.
export function surface(nu, nv, fn, { wrap = true, keep } = {}) {
  const v = [], f = [], cols = wrap ? nu : nu + 1;
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) v.push(...fn(i / nu, j / nv));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    if (keep && !keep((i + 0.5) / nu, (j + 0.5) / nv)) continue;
    const a = j * cols + i, b = j * cols + ((i + 1) % cols), c = a + cols, d = b + cols;
    f.push(a, c, b, b, c, d);
  }
  return mesh(v, f);
}
// u runs around Y, v runs from the top pole to the bottom pole. +Z is the front.
const around = (u) => [Math.sin(u * 2 * Math.PI), Math.cos(u * 2 * Math.PI)];
export const ellipsoid = (rx, ry, rz, n = 24, m = 16) => surface(n, m, (u, v) => {
  const [s, c] = around(u), a = v * Math.PI; return [rx * Math.sin(a) * s, ry * Math.cos(a), rz * Math.sin(a) * c];
});
export const lathe = (profile, sx = 1, sz = 1, n = 28) => {
  // Profile runs from top to bottom as [radius, y]; it is smoothed with a Catmull-Rom curve.
  const pts = curve(profile.map(([r, y]) => [r, y, 0]), 4);
  return surface(n, pts.length - 1, (u, v) => { const p = pts[Math.round(v * (pts.length - 1))], [s, c] = around(u); return [Math.max(0, p[0]) * s * sx, p[1], Math.max(0, p[0]) * c * sz]; });
};
export function curve(p, k = 6) {
  const out = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    for (let j = 0; j < k; j++) { const t = j / k; out.push(b.map((_, x) => 0.5 * (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t ** 3))); }
  }
  out.push(p[p.length - 1]); return out;
}
// Rounded limb from the origin down -Y.
export const capsule = (r1, r2, length, n = 18, squash = 1) => surface(n, 16, (u, v) => {
  const [s, c] = around(u); let r, y;
  if (v <= 0.375) { const a = (v / 0.375) * Math.PI / 2; r = r1 * Math.sin(a); y = r1 * Math.cos(a); }
  else if (v >= 0.625) { const a = ((v - 0.625) / 0.375) * Math.PI / 2; r = r2 * Math.cos(a); y = -length - r2 * Math.sin(a); }
  else { const t = (v - 0.375) / 0.25; r = r1 + (r2 - r1) * t; y = -length * t; }
  return [r * s, y, r * c * squash];
});
export function tube(points, radius, n = 10, k = 5) {
  const p = curve(points, k), rad = typeof radius === 'function' ? radius : () => radius;
  let nrm = null; const rings = p.map((q, i) => {
    const t = norm(sub(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)]));
    if (!nrm) nrm = norm(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    nrm = norm(sub(nrm, mul(t, nrm[0] * t[0] + nrm[1] * t[1] + nrm[2] * t[2])));
    return [q, nrm, cross(t, nrm)];
  });
  const m = rings.length + 1;
  return surface(n, m, (u, v) => {
    const j = Math.round(v * m), i = Math.min(rings.length - 1, Math.max(0, j - 1)), end = j === 0 || j === m;
    const [q, a, b] = rings[i], r = end ? 1e-4 : rad(i / (rings.length - 1)), w = u * 2 * Math.PI;
    return add(q, add(mul(a, Math.cos(w) * r), mul(b, -Math.sin(w) * r)));
  });
}
// Box with bevelled edges, centred on the origin.
export function box(w, h, d, bevel = 0.02) {
  const b = Math.min(bevel, w / 2.01, h / 2.01, d / 2.01), X = w / 2, Y = h / 2, Z = d / 2, v = [], f = [], id = {};
  const vert = (sx, sy, sz, ax) => { const k = [sx, sy, sz, ax].join(); if (!(k in id)) { id[k] = v.length / 3; v.push(sx * (ax === 0 ? X : X - b), sy * (ax === 1 ? Y : Y - b), sz * (ax === 2 ? Z : Z - b)); } return id[k]; };
  const quad = (q, out) => { const P = (i) => v.slice(i * 3, i * 3 + 3), n = cross(sub(P(q[1]), P(q[0])), sub(P(q[2]), P(q[0]))); if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) q.reverse(); for (let i = 2; i < q.length; i++) f.push(q[0], q[i - 1], q[i]); };
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
    const o = [0, 0, 0]; o[ax] = s; const [i, j] = [0, 1, 2].filter((x) => x !== ax);
    quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => { const p = [0, 0, 0]; p[ax] = s; p[i] = a; p[j] = c; return vert(...p, ax); }), o);
    if (ax < 2) for (const s2 of [-1, 1]) for (let ay = ax + 1; ay < 3; ay++) {
      const k = [0, 1, 2].find((x) => x !== ax && x !== ay), e = [0, 0, 0]; e[ax] = s; e[ay] = s2;
      const p = (z, a) => { const q = [...e]; q[k] = z; return vert(...q, a); };
      quad([p(-1, ax), p(1, ax), p(1, ay), p(-1, ay)], e);
    }
  }
  for (const a of [-1, 1]) for (const c of [-1, 1]) for (const e of [-1, 1]) quad([0, 1, 2].map((ax) => vert(a, c, e, ax)), [a, c, e]);
  return mesh(v, f, false);
}
export const cyl = (r, h, r2 = r, n = 24) => {
  const e = Math.min(0.015, r / 4 + 0.001, h / 4), p = [[0, h / 2], [r2 - e, h / 2], [r2, h / 2 - e], [r, -h / 2 + e], [r - e, -h / 2], [0, -h / 2]];
  return { ...surface(n, 5, (u, v) => { const [q, y] = p[Math.round(v * 5)], [s, c] = around(u); return [Math.max(0, q) * s, y, Math.max(0, q) * c]; }), smooth: 'auto' };
};
export const plane = (w, d, n = 1, height) => {
  const m = surface(n, n, (u, v) => { const x = (u - 0.5) * w, z = (v - 0.5) * d; return [x, height ? height(x, z) : 0, z]; }, { wrap: false });
  return m;
};
// Move a mesh.
export const xf = (m, { p = [0, 0, 0], q, s = 1 } = {}) => {
  const k = Array.isArray(s) ? s : [s, s, s], v = [];
  for (let i = 0; i < m.v.length; i += 3) { let a = [m.v[i] * k[0], m.v[i + 1] * k[1], m.v[i + 2] * k[2]]; if (q) a = qrot(q, a); v.push(a[0] + p[0], a[1] + p[1], a[2] + p[2]); }
  const f = k[0] * k[1] * k[2] < 0 ? m.f.flatMap((_, i) => (i % 3 ? [] : [m.f[i], m.f[i + 2], m.f[i + 1]])) : m.f;
  return { ...mesh(v, f), smooth: m.smooth };
};
export const join = (...ms) => { const v = [], f = []; for (const m of ms.flat()) { const o = v.length / 3; for (const x of m.v) v.push(x); for (const x of m.f) f.push(x + o); } return { v, f, smooth: ms.flat()[0].smooth }; };
export const along = (dir) => { const y = norm(dir), x = norm(cross(y, Math.abs(y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); return qbasis(x, y, cross(x, y)); };
