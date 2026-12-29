// Small vector and quaternion library. Shared by the phone preview and the cloud render.
export const V = (x = 0, y = 0, z = 0) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerpV = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const ease = (t, a, b) => smooth((t - a) / Math.max(1e-6, b - a));
export const back = (t) => { t = clamp(t); const c = 1.4; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

// Quaternions are [x, y, z, w].
export const QI = [0, 0, 0, 1];
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qaxis = (axis, ang) => { const s = Math.sin(ang / 2), n = norm(axis); return [n[0] * s, n[1] * s, n[2] * s, Math.cos(ang / 2)]; };
export const qx = (a) => qaxis([1, 0, 0], a);
export const qy = (a) => qaxis([0, 1, 0], a);
export const qz = (a) => qaxis([0, 0, 1], a);
export const euler = (x = 0, y = 0, z = 0) => qmul(qy(y), qmul(qx(x), qz(z)));
export const qrot = (q, v) => { const u = [q[0], q[1], q[2]], t = mul(cross(u, v), 2); return add(add(v, mul(t, q[3])), cross(u, t)); };
export const qnorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
export const slerp = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map((v) => -v); d = -d; }
  if (d > 0.9995) return qnorm(a.map((v, i) => lerp(v, b[i], t)));
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((v, i) => v * wa + b[i] * wb);
};
// Quaternion from three orthonormal basis columns.
export const qbasis = (x, y, z) => {
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const t = m00 + m11 + m22;
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  return qnorm(q);
};
// Rotation of a camera at `from` that looks along -Z at `to`.
export const lookAt = (from, to) => {
  const z = norm(sub(from, to));
  let x = cross([0, 1, 0], z); x = len(x) < 1e-5 ? [1, 0, 0] : norm(x);
  return qbasis(x, cross(z, x), z);
};
// Two-bone IK. Bones rest pointing down -Y. `target` and `pole` are relative to the joint root.
// Returns local rotations for the upper and lower bone.
export const ik2 = (target, l1, l2, pole, flip = 1) => {
  const d = clamp(len(target), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3), dir = norm(target);
  let side = sub(pole, mul(dir, dot(pole, dir)));
  side = len(side) < 1e-4 ? norm(cross(dir, [1, 0, 0.01])) : norm(side);
  const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const up = norm(add(mul(dir, Math.cos(a)), mul(side, Math.sin(a))));
  const elbow = mul(up, l1), low = norm(sub(mul(dir, d), elbow));
  const frame = (axis) => { const y = mul(axis, -1); let x = mul(cross(side, dir), flip); x = norm(sub(x, mul(y, dot(x, y)))); return qbasis(x, y, cross(x, y)); };
  const qu = frame(up), ql = frame(low);
  return [qu, qmul(qinv(qu), ql)];
};
// Repeatable randomness, so every render worker draws the same picture.
export const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export const rng = (seed) => { let a = hash(seed); return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const wobble = (t, s = 0) => (Math.sin(t * 1.1 + s) + Math.sin(t * 2.3 + s * 1.7) * 0.5 + Math.sin(t * 3.7 + s * 2.9) * 0.25) / 1.75;
