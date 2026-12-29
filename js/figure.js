// The stickman: one pose function per action, two-bone IK for every arm and leg,
// and instanced drawing so a whole cast costs about eight draw calls (sixteen with shadows).
import * as THREE from 'three';
import { OUTFITS } from './data.js';

const { sin, cos, abs, max, min, PI, sqrt, hypot, floor } = Math;
export const clamp = (v, a, b) => min(b, max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (v) => v - floor(v);
const UP = new THREE.Vector3(0, 1, 0);

/* ---------- instanced drawing ---------- */
const colors = new Map();
const col = (h) => { let c = colors.get(h); if (!c) colors.set(h, (c = new THREE.Color(h))); return c; };

export class Batcher {
  constructor(parent) {
    const S = THREE.SphereGeometry, C = THREE.CylinderGeometry;
    const mat = new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 28, specular: 0x222222 });
    this.rim = { value: new THREE.Color(0.2, 0.2, 0.25) };
    // Cheap rim light: gives the cinematic edge glow without a second light or post-processing.
    mat.onBeforeCompile = (s) => {
      s.uniforms.uRim = this.rim;
      s.fragmentShader = 'uniform vec3 uRim;\n' + s.fragmentShader.replace('#include <opaque_fragment>',
        'float rimK = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);\noutgoingLight += uRim * rimK * (0.35 + 0.65 * diffuseColor.rgb);\n#include <opaque_fragment>');
    };
    const defs = {
      ball: [new S(1, 12, 9), 1500], head: [new S(1, 28, 20), 90], cyl: [new C(1, 1, 1, 10), 1300],
      taper: [new C(0.55, 1, 1, 16), 90], chest: [new C(1, 0.72, 1, 16), 60], box: [new THREE.BoxGeometry(1, 1, 1), 260], cone: [new THREE.ConeGeometry(1, 1, 18), 160],
    };
    this.b = {};
    for (const [k, [g, cap]] of Object.entries(defs)) {
      const m = new THREE.InstancedMesh(g, mat, cap);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; m.castShadow = true; m.count = 0;
      parent.add(m);
      this.b[k] = m;
    }
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.p = new THREE.Vector3(); this.s = new THREE.Vector3(); this.d = new THREE.Vector3();
  }
  begin() { for (const k in this.b) this.b[k].count = 0; }
  end() {
    for (const k in this.b) {
      const m = this.b[k];
      m.visible = m.count > 0;
      if (!m.count) continue;
      for (const [a, n] of [[m.instanceMatrix, 16], [m.instanceColor, 3]]) {
        a.clearUpdateRanges(); a.addUpdateRange(0, m.count * n); a.needsUpdate = true;
      }
    }
  }
  put(kind, matrix, color) {
    const m = this.b[kind];
    if (m.count >= m.instanceMatrix.count) return;
    matrix.toArray(m.instanceMatrix.array, m.count * 16);
    col(color).toArray(m.instanceColor.array, m.count * 3);
    m.count++;
  }
  ball(p, r, color) { this.m.makeScale(r, r, r).setPosition(p); this.put('ball', this.m, color); }
  seg(a, b, r, color, kind = 'cyl', rz = r) {
    this.d.subVectors(b, a);
    const l = this.d.length();
    if (l < 1e-5) return;
    this.q.setFromUnitVectors(UP, this.d.divideScalar(l));
    this.p.addVectors(a, b).multiplyScalar(0.5);
    this.put(kind, this.m.compose(this.p, this.q, this.s.set(r, l, rz)), color);
  }
  // A shape placed inside a parent frame (head, torso, body, world)
  at(kind, M, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) {
    this.q.setFromEuler(this.e.set(rx, ry, rz));
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, sy, sz)).premultiply(M);
    this.put(kind, this.m, color);
  }
  dispose() { for (const k in this.b) { this.b[k].geometry.dispose(); this.b[k].dispose(); } }
}

/* ---------- two-bone IK ---------- */
const ikD = new THREE.Vector3(), ikP = new THREE.Vector3();
export function solveIK(a, c, l1, l2, pole, out) {
  ikD.subVectors(c, a);
  let d = ikD.length();
  const reach = (l1 + l2) * 0.998;
  if (d < 1e-4) { ikD.set(0, -1, 0); d = 1e-4; } else ikD.divideScalar(d);
  if (d > reach) { d = reach; c.copy(a).addScaledVector(ikD, d); }
  const lo = abs(l1 - l2) + 0.02;
  if (d < lo) { d = lo; c.copy(a).addScaledVector(ikD, d); }
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = sqrt(max(0, l1 * l1 - x * x));
  ikP.copy(pole).addScaledVector(ikD, -pole.dot(ikD));
  if (ikP.lengthSq() < 1e-8) ikP.set(0, 0, 1).addScaledVector(ikD, -ikD.z);
  ikP.normalize();
  return out.copy(a).addScaledVector(ikD, x).addScaledVector(ikP, h);
}

/* ---------- poses ---------- */
export const BODY = { thigh: 0.44, shin: 0.44, upper: 0.3, fore: 0.29, hipW: 0.085, shoulderW: 0.17, spine: 0.5, head: 0.2, ankle: 0.075 };
const LEFT = 1, RIGHT = -1;
const v = (a, x, y, z) => { a[0] = x; a[1] = y; a[2] = z; };

export function newPose() { return resetPose({ hl: [0, 0, 0], hr: [0, 0, 0], fl: [0, 0, 0], fr: [0, 0, 0], el: [0, 0, 0], er: [0, 0, 0] }); }
export function resetPose(P) {
  P.y = 0; P.pitch = 0; P.roll = 0; P.hip = 0.965; P.hipX = 0; P.hipZ = 0;
  P.lean = 0; P.side = 0; P.twist = 0; P.headP = 0; P.headY = 0; P.headR = 0;
  v(P.hl, 0.25, -0.54, 0.05); v(P.hr, -0.25, -0.54, 0.05);           // hands, from chest
  v(P.fl, 0.1, BODY.ankle, 0); v(P.fr, -0.1, BODY.ankle, 0);         // ankles, from ground
  v(P.el, 0.5, -0.3, -0.8); v(P.er, -0.5, -0.3, -0.8);               // elbow directions
  P.tl = 0; P.tr = 0;                                                 // toe pitch
  P.bodyHands = false; P.set = null; P.eyes = 1; P.curl = 0.35; P.freeHands = false; P.kneeOut = 0.12;
  return P;
}

export const GAIT = { walk: { stride: 1.2, stance: 0.6, speed: 1.25 }, run: { stride: 2.3, stance: 0.36, speed: 3.3 } };

// Where a foot is for a given distance walked. While planted it moves back exactly as fast as the
// body moves forward, so it stays glued to one spot on the ground.
export function footAt(g, dist, offset, out) {
  const p = frac(dist / g.stride + offset), half = (g.stride * g.stance) / 2;
  if (p < g.stance) {
    out.z = half - p * g.stride; out.y = 0;
    out.toe = -0.3 * (1 - smooth(0, 0.1, p)) + 0.35 * smooth(g.stance * 0.75, g.stance, p);
    out.planted = true;
  } else {
    const q = (p - g.stance) / (1 - g.stance), e = q * q * (3 - 2 * q);
    out.z = mix(-half, half, e); out.y = sin(PI * q) * (g === GAIT.run ? 0.3 : 0.12);
    out.toe = mix(0.35, -0.3, smooth(0.1, 0.9, q)) + (g === GAIT.run ? 0.5 * sin(PI * q) : 0);
    out.planted = false;
  }
  return out;
}
const F = {};

function gait(P, g, dist, mood) {
  const c = dist / g.stride, w = c * 2 * PI, run = g === GAIT.run;
  P.hip = (run ? 0.86 : 0.875) + (run ? 0.045 : 0.014) * cos(w * 2 + (run ? 2.2 : PI));
  footAt(g, dist, 0, F); v(P.fl, 0.075, BODY.ankle + F.y, F.z); P.tl = F.toe;
  footAt(g, dist, 0.5, F); v(P.fr, -0.075, BODY.ankle + F.y, F.z); P.tr = F.toe;
  const s = cos(w - 0.5), low = mood === 'sad' || mood === 'cry' || mood === 'tired';
  P.twist = -0.12 * s * (run ? 1.6 : 1); P.lean = run ? 0.26 : low ? 0.16 : 0.05; P.headP = run ? -0.14 : low ? 0.3 : 0;
  P.side = 0.03 * sin(w);
  if (run) {
    v(P.hl, 0.2, -0.24 - 0.1 * s, 0.14 - 0.3 * s); v(P.hr, -0.2, -0.24 + 0.1 * s, 0.14 + 0.3 * s); P.curl = 1;
  } else {
    const k = low ? 0.1 : 0.24;
    v(P.hl, 0.23, -0.54 + 0.05 * abs(s), 0.05 - k * s); v(P.hr, -0.23, -0.54 + 0.05 * abs(s), 0.05 + k * s);
  }
}

const A = {
  idle(P, t) {
    P.hipX = 0.02 * sin(t * 0.7); P.hip = 0.962 + 0.005 * sin(t * 1.9); P.side = -0.03 * sin(t * 0.7); P.headR = 0.03 * sin(t * 0.9);
    P.hl[2] += 0.02 * sin(t * 1.3); P.hr[2] += 0.02 * sin(t * 1.1 + 1);
  },
  talk(P, t) {
    A.idle(P, t);
    const a = 0.5 + 0.5 * sin(t * 1.35), b = 0.5 + 0.5 * sin(t * 0.9 + 2.4);
    v(P.hr, -0.24 - 0.06 * sin(t * 2.7), mix(-0.42, -0.14, a) + 0.03 * sin(t * 6), mix(0.16, 0.36, a));
    v(P.hl, 0.24 + 0.05 * sin(t * 2.1), mix(-0.5, -0.2, b), mix(0.1, 0.32, b));
    P.headP = 0.05 * sin(t * 3.1); P.headR += 0.05 * sin(t * 1.7); P.lean = 0.03 + 0.03 * sin(t * 1.35);
  },
  wave(P, t) { A.idle(P, t); v(P.hr, -0.36 + 0.1 * sin(t * 9), 0.4, 0.1); v(P.er, -1, -0.5, 0); P.curl = 0; P.headR = -0.08; },
  point(P, t) { A.idle(P, t); v(P.hr, -0.2, 0.02 + 0.01 * sin(t * 3), 0.6); P.lean = 0.06; P.pointing = true; },
  argue(P, t) {
    const j = max(0, sin(t * 6)) ** 2;
    P.lean = 0.12 + 0.05 * j; v(P.hr, -0.12, 0.0 + 0.07 * j, 0.4 + 0.12 * j); v(P.hl, 0.17, -0.42, 0.06); v(P.el, 1, 0, -0.4);
    P.headP = 0.08 * j; v(P.fl, 0.14, BODY.ankle, 0.12); v(P.fr, -0.12, BODY.ankle, -0.12); P.pointing = true; P.hip = 0.9;
  },
  cry(P, t) {
    const s = 0.012 * sin(t * 15) * (0.5 + 0.5 * sin(t * 1.6));
    P.lean = 0.24; P.headP = 0.34; P.hip = 0.95 + s; v(P.hl, 0.075, 0.2 + s, 0.29); v(P.hr, -0.075, 0.2 + s, 0.29);
    v(P.el, 0.6, -1, 0.1); v(P.er, -0.6, -1, 0.1); P.curl = 0.1;
  },
  laugh(P, t) {
    const s = sin(t * 13);
    P.lean = -0.1 + 0.04 * s; P.headP = -0.2 + 0.05 * s; P.hip = 0.95 + 0.008 * s; v(P.hl, 0.06, -0.36, 0.2); v(P.hr, -0.24, -0.3 + 0.02 * s, 0.24);
  },
  clap(P, t) { A.idle(P, t); const k = 0.035 + 0.13 * abs(sin(t * 8)); v(P.hl, k, -0.12, 0.36); v(P.hr, -k, -0.12, 0.36); P.curl = 0; },
  cheer(P, t) {
    const j = abs(sin(t * 4.4)); P.y = 0.17 * j; P.hip = 0.88 + 0.05 * j;
    v(P.hl, 0.28 + 0.04 * sin(t * 9), 0.46, 0.06); v(P.hr, -0.28 - 0.04 * sin(t * 9), 0.46, 0.06); v(P.el, 1, 0, -0.1); v(P.er, -1, 0, -0.1);
    P.tl = P.tr = 0.45 * j; P.headP = -0.12; P.curl = 1;
  },
  dance(P, t) {
    const w = t * 5; P.hipX = 0.08 * sin(w); P.hip = 0.885 + 0.025 * cos(w * 2); P.side = 0.14 * sin(w); P.twist = 0.25 * sin(w); P.headR = -0.14 * sin(w);
    v(P.hl, 0.32, 0.12 + 0.2 * sin(w), 0.2); v(P.hr, -0.32, 0.12 - 0.2 * sin(w), 0.2); v(P.el, 1, -0.6, 0); v(P.er, -1, -0.6, 0);
    P.fl[0] = 0.15; P.fr[0] = -0.15; P.fl[1] += 0.09 * max(0, sin(w)); P.fr[1] += 0.09 * max(0, -sin(w));
  },
  jump(P, t) {
    const p = frac(t / 1.5), air = clamp((p - 0.3) / 0.42, 0, 1), up = p > 0.3 && p < 0.72 ? 4 * air * (1 - air) : 0;
    const crouch = smooth(0.05, 0.24, p) * (1 - smooth(0.26, 0.32, p)) + smooth(0.7, 0.76, p) * (1 - smooth(0.8, 0.98, p)) * 0.8;
    P.y = 0.62 * up; P.hip = 0.96 - 0.26 * crouch; P.lean = 0.42 * crouch; const h = mix(-0.5, 0.48, smooth(0.2, 0.4, p) * (1 - smooth(0.6, 0.85, p)));
    v(P.hl, 0.27, h, 0.1 - 0.3 * crouch); v(P.hr, -0.27, h, 0.1 - 0.3 * crouch); v(P.el, 1, 0, -0.5); v(P.er, -1, 0, -0.5);
    P.fl[1] += 0.2 * up; P.fr[1] += 0.12 * up; P.fl[2] = 0.05 * up; P.fr[2] = -0.12 * up; P.tl = P.tr = 0.6 * up;
  },
  sit(P, t) {
    P.set = 'chair'; P.hip = 0.52; P.hipZ = -0.02; v(P.fl, 0.12, BODY.ankle, 0.4); v(P.fr, -0.12, BODY.ankle, 0.4);
    P.lean = 0.02 + 0.012 * sin(t * 1.8); v(P.hl, 0.13, -0.41, 0.31); v(P.hr, -0.13, -0.41, 0.31); v(P.el, 0.9, 0, -0.6); v(P.er, -0.9, 0, -0.6); P.freeHands = true;
  },
  eat(P, t) {
    A.sit(P, t); P.set = 'table'; const b = smooth(-0.2, 0.8, sin(t * 2.2)); v(P.hr, mix(-0.12, -0.03, b), mix(-0.24, 0.17, b), mix(0.42, 0.27, b));
    v(P.hl, 0.17, -0.27, 0.38); P.headP = 0.18 - 0.1 * b; P.lean = 0.1; P.spoon = true; P.freeHands = false;
  },
  desk(P, t) {
    A.sit(P, t); P.set = 'desk'; v(P.hl, 0.1, -0.25 + 0.012 * sin(t * 17), 0.42); v(P.hr, -0.1, -0.25 + 0.012 * sin(t * 14 + 1), 0.42); P.headP = 0.12; P.lean = 0.08; P.freeHands = false;
  },
  sleep(P, t) {
    P.set = 'bed'; P.hip = 0.965; P.pitch = -PI / 2; P.y = 0.62 - P.hip; P.eyes = 0; P.headP = 0.12; v(P.hl, 0.09, -0.36 , 0.17 + 0.012 * sin(t * 1.5)); v(P.hr, -0.24, -0.5, 0.03);
    v(P.el, 1, 0, -0.1); v(P.er, -1, 0, -0.1); P.tl = P.tr = 0.4;
  },
  wake(P, t) {
    const u = smooth(0.9, 2.1, t), st = smooth(2.2, 2.9, t) * (1 - smooth(3.9, 4.6, t));
    A.sleep(P, t); const a = mix(-PI / 2, 0, u); P.pitch = a; P.y = 0.62 - 0.965;
    const y = 0.965 + sin(a) * 0.88, z = cos(a) * 0.88; v(P.fl, 0.1, y, z); v(P.fr, -0.1, y, z); P.tl = P.tr = mix(0.4, -1.2, u);
    P.eyes = smooth(0.6, 1, t) * (t % 2.7 < 0.14 && t > 1.4 ? 0.1 : 1); P.lean = -0.08 * st + 0.1 * u; P.headP = 0.1 - 0.25 * st;
    v(P.hl, mix(0.2, 0.3, st), mix(-0.42, 0.45, st), mix(0.14, 0, st)); v(P.hr, mix(-0.2, -0.3, st), mix(-0.42, 0.45, st), mix(0.14, 0, st)); v(P.el, 1, 0, -0.4); v(P.er, -1, 0, -0.4); P.yawn = st;
  },
  kneel(P, t) {
    P.hip = 0.5; v(P.fl, 0.1, 0.09, -0.4); v(P.fr, -0.1, 0.09, -0.4); P.tl = P.tr = 1.2; P.headP = 0.3 + 0.03 * sin(t * 1.4); P.lean = 0.06;
    v(P.hl, 0.03, -0.12, 0.27); v(P.hr, -0.03, -0.12, 0.27); v(P.el, 0.7, -1, 0); v(P.er, -0.7, -1, 0); P.curl = 0; P.palms = true; P.freeHands = true; P.eyes = 0.05;
  },
  hug(P, t) {
    const k = smooth(0, 0.7, t); P.lean = 0.12 * k; P.headR = 0.22 * k; P.headP = 0.1 * k; P.hipX = 0.012 * sin(t * 1.4);
    v(P.hl, mix(0.25, 0.02, k), mix(-0.5, -0.06, k), mix(0.1, 0.42, k)); v(P.hr, mix(-0.25, -0.02, k), mix(-0.5, -0.2, k), mix(0.1, 0.42, k));
    v(P.el, 1, 0.1, 0); v(P.er, -1, 0.1, 0); P.eyes = mix(1, 0.05, k); P.curl = 0.2;
  },
  mano(P, t) { const k = smooth(0.2, 1, t) * (1 - smooth(2.8, 3.5, t)); A.idle(P, t); P.lean = 0.45 * k; P.headP = 0.3 * k; v(P.hr, -0.08, mix(-0.5, 0.18, k), mix(0.06, 0.34, k)); P.eyes = 1 - 0.9 * k; P.curl = 0.2; },
  give(P, t) { const k = smooth(0.1, 0.9, t); A.idle(P, t); P.lean = 0.12 * k; v(P.hl, mix(0.25, 0.13, k), mix(-0.5, -0.2, k), mix(0.08, 0.47, k)); v(P.hr, mix(-0.25, -0.13, k), mix(-0.5, -0.2, k), mix(0.08, 0.47, k)); P.freeHands = false; P.curl = 0.1; },
  salute(P, t) { A.idle(P, t); P.hip = 0.972; v(P.hr, -0.19, 0.3, 0.13); v(P.er, -1, -0.2, 0.1); P.curl = 0; },
  dig(P, t) {
    const s = sin(t * 3.2), k = smooth(-0.6, 0.8, s); P.lean = mix(0.62, 0.12, k); P.hip = mix(0.82, 0.9, k); v(P.fl, 0.14, BODY.ankle, 0.2); v(P.fr, -0.14, BODY.ankle, -0.14);
    v(P.hl, 0.06, mix(-0.3, 0.12, k), mix(0.42, 0.38, k)); v(P.hr, -0.05, mix(-0.38, 0.18, k), mix(0.2, 0.2, k)); P.tool = true; P.headP = 0.1; P.curl = 1; P.toolK = k;
  },
  fight(P, t) {
    const a = max(0, sin(t * 6)) ** 3, b = max(0, -sin(t * 6)) ** 3; P.hip = 0.85 + 0.02 * sin(t * 12); P.lean = 0.14; P.twist = 0.35 * (a - b);
    v(P.fl, 0.12, BODY.ankle, 0.22); v(P.fr, -0.13, BODY.ankle, -0.2); v(P.hl, 0.1, -0.02, 0.2 + 0.36 * b); v(P.hr, -0.1, -0.02, 0.2 + 0.36 * a); P.curl = 1;
  },
  fall(P, t) {
    const k = clamp((t - 0.35) / 0.65, 0, 1) ** 2, w = 1 - smooth(1, 1.4, t); P.pitch = -PI / 2 * k; P.hip = 0.965; P.y = mix(0, 0.13 - 0.965, k);
    P.lean = -0.1 * (1 - k); v(P.hl, 0.4, mix(-0.2, -0.1, k) + 0.12 * sin(t * 14) * w, mix(0.3, 0, k)); v(P.hr, -0.4, mix(-0.2, 0.1, k) - 0.12 * sin(t * 14) * w, mix(0.3, 0, k));
    P.fl[2] = 0.3 * sin(k * PI); P.fr[2] = 0.16 * sin(k * PI); P.eyes = t > 1.1 ? 0.15 : 1; P.curl = 0.2;
  },
  climb(P, t) {
    const y = min(2.1, t * 0.42), c = y / 0.6; P.set = 'ladder'; P.y = y; P.hip = 0.86; P.hipZ = -0.1; P.lean = 0.12; P.headP = -0.25; P.bodyHands = true; P.curl = 1;
    const lim = (off, base) => { const p = frac(c + off); return base + (p < 0.7 ? 0.3 - p * 0.6 : mix(-0.12, 0.3, smooth(0.7, 1, p))); };
    v(P.hl, 0.15, lim(0, 1.5), 0.33); v(P.hr, -0.15, lim(0.5, 1.5), 0.33); v(P.fl, 0.1, lim(0.5, 0.3) + 0.07, 0.27); v(P.fr, -0.1, lim(0, 0.3) + 0.07, 0.27);
  },
  swim(P, t) {
    const w = t * 4.2; P.set = 'water'; P.pitch = 1.42; P.y = 0.04 - 0.965 + 0.02 * sin(t * 2); P.roll = 0.18 * sin(w); P.headP = -0.75; P.headY = 0.3 * sin(w);
    const arm = (o, h, s) => v(h, s * 0.2, 0.5 * cos(w + o), -0.1 - 0.42 * sin(w + o) * 0.9); arm(0, P.hl, 1); arm(PI, P.hr, -1);
    v(P.el, 1, 0, -0.6); v(P.er, -1, 0, -0.6); v(P.fl, 0.08, 0.1, 0.1 * sin(w * 2)); v(P.fr, -0.08, 0.1, -0.1 * sin(w * 2)); P.tl = P.tr = 1.1; P.curl = 0;
  },
};

/* ---------- faces ---------- */
const FACE = {
  neutral: { smile: 0.15, brow: 0, by: 0, eye: 1, open: 0 }, happy: { smile: 1.5, brow: 0.05, by: 0.014, eye: 0.9, open: 0 },
  sad: { smile: -0.7, brow: 0.42, by: 0.004, eye: 0.75, open: 0 }, cry: { smile: -1, brow: 0.55, by: 0.008, eye: 0.35, open: 0.3, tears: 1 },
  angry: { smile: -0.6, brow: -0.5, by: -0.014, eye: 0.7, open: 0.05 }, scared: { smile: -0.5, brow: 0.45, by: 0.03, eye: 1.25, open: 0.3 },
  surprised: { smile: 0, brow: 0.05, by: 0.045, eye: 1.3, open: 0.75 }, tired: { smile: -0.25, brow: 0.2, by: -0.004, eye: 0.42, open: 0 },
};
const INK = '#15131a';
const a1 = new THREE.Vector3(), a2 = new THREE.Vector3();

function drawFace(B, H, mood, P, t, talk, seed, skin, k) {
  const f = FACE[mood] || FACE.neutral, dark = skin === '#20242e', ink = dark ? '#f7f5ef' : INK;
  const blink = frac(t * 0.27 + seed * 0.37) < 0.035 ? 0.08 : 1;
  const eye = max(0.06, f.eye * min(blink, P.eyes)), R = BODY.head;
  for (const s of [1, -1]) {
    if (eye > 0.3 && !dark) B.at('ball', H, s * 0.075, 0.025, 0.172, 0.043, 0.052 * min(1.15, eye), 0.02, '#ffffff', -0.1, s * 0.4);
    B.at('ball', H, s * 0.073, 0.022, 0.183, eye > 0.3 ? 0.023 : 0.034, eye > 0.3 ? 0.032 * min(1, eye + 0.15) : 0.007, 0.013, ink, -0.1, s * 0.4);
    if (eye > 0.3) B.at('ball', H, s * 0.073 + 0.008, 0.035, 0.196, 0.007, 0.008, 0.005, '#ffffff');
    B.at('ball', H, s * 0.077, 0.095 + f.by, 0.166, 0.04, 0.009, 0.012, ink, -0.3, s * 0.42, -s * f.brow);
    if (f.tears) for (let i = 0; i < 2; i++) { const q = frac(t * 0.65 + i * 0.5 + s * 0.13); B.at('ball', H, s * (0.08 + 0.012 * q), -0.01 - 0.15 * q, 0.187 - 0.05 * q * q, 0.011, 0.018, 0.01, '#9bd8ff'); }
    if (mood === 'happy' && !dark) B.at('ball', H, s * 0.115, -0.035, 0.155, 0.026, 0.017, 0.008, '#ef8d80', 0, s * 0.65);
  }
  const open = max(f.open * (talk > 0 ? 0.6 : 1), talk, P.yawn || 0), my = -0.082;
  const z = (x, y) => sqrt(max(0, R * R - x * x - y * y)) + 0.001;
  if (open > 0.12) {
    const w = mix(0.05, 0.036, open), h = 0.012 + 0.038 * open;
    B.at('ball', H, 0, my, z(0, my) - 0.004, w, h, 0.012, '#5a1620', 0.42);
    B.at('ball', H, 0, my - h * 0.45, z(0, my - h * 0.45) + 0.001, w * 0.6, h * 0.42, 0.009, '#e2707a', 0.45);
    if (f.smile > 0.5) { B.at('ball', H, 0, my + h * 0.5, z(0, my + h * 0.5) + 0.002, w * 0.72, h * 0.3, 0.008, '#ffffff', 0.4); for (const s of [1, -1]) B.at('ball', H, s * (w + 0.004), my + 0.014, z(w, my + 0.014), 0.012, 0.006, 0.006, ink, 0, s * 0.3, s * 0.7); }
  } else {
    const N = 7, w = 0.056 + max(0, f.smile) * 0.012; let px, py;
    for (let i = 0; i <= N; i++) {
      const u = (i / N) * 2 - 1, x = u * w, y = my + f.smile * 0.03 * (u * u - 0.5);
      if (i) { a1.set(px, py, z(px, py)).applyMatrix4(H); a2.set(x, y, z(x, y)).applyMatrix4(H); B.seg(a1, a2, 0.0075 * k, ink); B.ball(a2, 0.0075 * k, ink); }
      px = x; py = y;
    }
  }
}

function drawHair(B, H, style, c, wind, capped) {
  if (style === 'none') return;
  B.at('head', H, 0, 0.045, -0.04, 0.206, 0.19, 0.196, c);
  if (capped && style !== 'long') return;
  if (style === 'short') { B.at('ball', H, 0.05, 0.165, 0.075, 0.13, 0.05, 0.1, c, 0.35, 0, -0.2); B.at('ball', H, -0.08, 0.155, 0.08, 0.08, 0.045, 0.08, c, 0.4, 0, 0.35); }
  if (style === 'spiky') for (const [x, z, rx, rz] of [[0, 0.09, 0.7, 0], [0.09, 0.05, 0.4, -0.6], [-0.09, 0.05, 0.4, 0.6], [0.05, -0.05, -0.25, -0.3], [-0.05, -0.05, -0.25, 0.3], [0, -0.12, -0.8, 0]]) B.at('cone', H, x, 0.2, z, 0.065, 0.16, 0.065, c, rx, 0, rz);
  if (!capped && (style === 'long' || style === 'bun')) { B.at('ball', H, 0.09, 0.13, 0.095, 0.1, 0.05, 0.08, c, 0.6, 0, -0.55); B.at('ball', H, -0.09, 0.13, 0.095, 0.1, 0.05, 0.08, c, 0.6, 0, 0.55); }
  if (style === 'long') { B.at('ball', H, wind * 0.02, -0.13, -0.1, 0.18, 0.26, 0.095, c, 0.06); for (const s of [1, -1]) B.at('ball', H, s * 0.165 + wind * 0.01, -0.1, 0.0, 0.045, 0.2, 0.06, c, 0, 0, s * 0.05); }
  if (style === 'bun') B.at('ball', H, 0, 0.21, -0.12, 0.09, 0.085, 0.09, c);
  if (style === 'curly') for (let i = 0; i < 13; i++) { const a = i * 2.4, r = 0.17 * sqrt((i + 1) / 13); B.at('ball', H, cos(a) * r, 0.19 - 1.9 * r * r, sin(a) * r - 0.035, 0.072, 0.066, 0.072, c); }
}

function drawHat(B, H, hat) {
  if (hat === 'salakot') { B.at('cone', H, 0, 0.235, -0.01, 0.37, 0.2, 0.37, '#d9b46a'); B.at('ball', H, 0, 0.335, -0.01, 0.025, 0.025, 0.025, '#8d6a30'); }
  if (hat === 'hard') { B.at('head', H, 0, 0.1, -0.01, 0.225, 0.17, 0.24, '#ffd02e'); B.at('cyl', H, 0, 0.1, 0.03, 0.25, 0.015, 0.28, '#ffd02e'); B.at('box', H, 0, 0.255, -0.01, 0.035, 0.03, 0.3, '#f0b800'); }
  if (hat === 'police') { B.at('taper', H, 0, 0.17, -0.02, 0.21, 0.09, 0.21, '#17213c'); B.at('cyl', H, 0, 0.235, -0.01, 0.245, 0.05, 0.25, '#223156'); B.at('ball', H, 0, 0.145, 0.16, 0.13, 0.014, 0.08, '#0c0f18', 0.25); B.at('ball', H, 0, 0.21, 0.215, 0.028, 0.03, 0.02, '#f6cf52'); }
  if (hat === 'nurse') { B.at('box', H, 0, 0.215, 0.06, 0.2, 0.08, 0.07, '#ffffff', -0.35); B.at('box', H, 0, 0.222, 0.098, 0.05, 0.014, 0.01, '#d8323c', -0.35); B.at('box', H, 0, 0.222, 0.098, 0.014, 0.05, 0.01, '#d8323c', -0.35); }
  if (hat === 'grad') { B.at('cyl', H, 0, 0.165, -0.025, 0.205, 0.1, 0.215, '#182548'); B.at('box', H, 0, 0.225, -0.02, 0.42, 0.018, 0.42, '#24386b', 0, 0.78); B.at('cyl', H, 0.2, 0.16, 0.09, 0.008, 0.13, 0.008, '#f6cf52'); }
  if (hat === 'veil') { B.at('ball', H, 0, -0.15, -0.16, 0.24, 0.42, 0.06, '#ffffff', 0.12); for (let i = -2; i <= 2; i++) B.at('ball', H, i * 0.055, 0.185 - 0.008 * i * i, 0.09, 0.03, 0.03, 0.03, i % 2 ? '#ffd9e2' : '#ffffff'); }
}

/* ---------- the figure ---------- */
const W = new THREE.Matrix4(), Mt = new THREE.Matrix4(), Mh = new THREE.Matrix4(), Tm = new THREE.Matrix4(), Mg = new THREE.Matrix4();
const E = new THREE.Euler(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), VS = new THREE.Vector3();
const vec = () => new THREE.Vector3();
const J = { hip: vec(), chest: vec(), neck: vec(), hipL: vec(), hipR: vec(), kneeL: vec(), kneeR: vec(), ankL: vec(), ankR: vec(), shL: vec(), shR: vec(), elL: vec(), elR: vec(), haL: vec(), haR: vec() };
const p1 = vec(), p2 = vec(), p3 = vec(), side = vec(), fwd = vec(), nrm = vec();
const frame = (M, x, y, z, rx, ry, rz) => M.compose(p3.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), ONE);
const POSE = newPose(), POSE2 = newPose();
const FREE = new Set(['idle', 'walk', 'run', 'talk', 'sit', 'kneel', 'laugh', 'give', 'hug', 'dance']);

function holdProp(P, prop, t) {
  if (prop === 'box') { v(P.hl, 0.19, -0.3, 0.33); v(P.hr, -0.19, -0.3, 0.33); v(P.el, 1, -0.5, -0.4); v(P.er, -1, -0.5, -0.4); P.curl = 0.1; }
  else if (prop === 'book' || prop === 'letter') { v(P.hl, 0.1, -0.2, 0.35); v(P.hr, -0.1, -0.2, 0.35); P.headP += 0.22; }
  else if (prop === 'umbrella') { v(P.hr, -0.16, -0.14, 0.27); P.curl = 1; }
  else if (prop === 'mic') { v(P.hr, -0.05, 0.04, 0.3); P.curl = 1; }
  else if (prop === 'phone') { v(P.hr, -0.1, -0.1, 0.34); P.headP += 0.14; }
  else if (prop !== 'bag') { v(P.hr, -0.14, -0.17, 0.32); P.curl = 0.8; }
}

/**
 * Draw one person.
 * o: { x, z, yaw, t, act, mood, prop, talk 0..1, look (head yaw), dist (metres travelled), moving 0..1, seed, extra }
 * Returns the joints in world space (tests use them).
 */
export function drawFigure(B, cast, o) {
  const k = cast.size, fit = OUTFITS[cast.outfit] || OUTFITS.casual, t = o.t, P = resetPose(POSE);
  P.pointing = P.spoon = P.palms = P.tool = false; P.yawn = 0;
  const travel = o.act === 'walk' || o.act === 'run';
  if (travel) {
    if (o.moving > 0) gait(P, GAIT[o.act], o.dist / k, o.mood); else A.idle(P, t);
  } else (A[o.act] || A.idle)(P, t);
  // Just arrived: ease from the last step into the new pose instead of snapping.
  if (o.settle < 1 && !travel) {
    const G2 = resetPose(POSE2), e = smooth(0, 1, o.settle); gait(G2, GAIT[o.from] || GAIT.walk, o.dist / k, o.mood);
    for (const key in P) { if (typeof P[key] === 'number') { if (key in G2) P[key] = mix(G2[key], P[key], e); } else if (Array.isArray(P[key])) for (let i = 0; i < 3; i++) P[key][i] = mix(G2[key][i], P[key][i], e); }
  }
  if (cast.outfit === 'elder' && (travel || o.act === 'idle' || o.act === 'talk')) { P.lean += 0.14; P.headP -= 0.08; }
  if ((o.mood === 'sad' || o.mood === 'cry') && !travel && P.pitch === 0) { P.headP += 0.16; P.lean += 0.05; }
  if (o.act === 'idle' && o.mood === 'scared') { v(P.hl, 0.08, -0.08, 0.24); v(P.hr, -0.08, -0.08, 0.24); P.hipX += 0.006 * sin(t * 30); P.lean -= 0.08; }
  if (o.act === 'idle' && o.mood === 'surprised') { v(P.hl, 0.17, 0.12, 0.2); v(P.hr, -0.17, 0.12, 0.2); P.lean -= 0.1; P.curl = 0; v(P.el, 0.6, -1, 0); v(P.er, -0.6, -1, 0); }
  const prop = o.prop && o.prop !== 'none' ? o.prop : null;
  if (prop && (FREE.has(o.act) || P.freeHands)) holdProp(P, prop, t);
  if (P.pitch === 0) P.headY += o.look || 0;

  // Body frame → world
  W.makeRotationY(o.yaw).scale(VS.set(k, k, k)).setPosition(o.x, (o.y || 0) + P.y * k, o.z);
  Mg.makeRotationY(o.yaw).scale(VS).setPosition(o.x, o.y || 0, o.z);
  if (P.pitch || P.roll) { W.multiply(Tm.makeTranslation(0, P.hip, 0)); W.multiply(frame(Tm, 0, 0, 0, P.pitch, 0, P.roll)); W.multiply(Tm.makeTranslation(0, -P.hip, 0)); }
  Mt.multiplyMatrices(W, frame(Tm, P.hipX, P.hip, P.hipZ, P.lean, P.twist, P.side));
  Mh.multiplyMatrices(Mt, frame(Tm, 0, BODY.spine + 0.08, 0, P.headP, P.headY, P.headR)).multiply(Tm.makeTranslation(0, BODY.head + 0.02, 0.015));

  J.hip.set(P.hipX, P.hip, P.hipZ).applyMatrix4(W);
  J.chest.set(0, BODY.spine, 0).applyMatrix4(Mt); J.neck.set(0, BODY.spine + 0.1, 0).applyMatrix4(Mt);
  const T = BODY.thigh * k, S = BODY.shin * k, U = BODY.upper * k, L = BODY.fore * k;
  const leg = (s, f, h, kn, an) => {
    h.set(P.hipX + s * BODY.hipW, P.hip - 0.02, P.hipZ).applyMatrix4(W); an.set(f[0], f[1], f[2]).applyMatrix4(W);
    solveIK(h, an, T, S, p1.set(s * P.kneeOut, 0, 1).transformDirection(W), kn);
  };
  leg(LEFT, P.fl, J.hipL, J.kneeL, J.ankL); leg(RIGHT, P.fr, J.hipR, J.kneeR, J.ankR);
  const arm = (s, h, e, sh, el, ha) => {
    sh.set(s * BODY.shoulderW, BODY.spine - 0.015, 0).applyMatrix4(Mt);
    if (P.bodyHands) ha.set(h[0], h[1] , h[2]).applyMatrix4(W); else ha.set(h[0], h[1] + BODY.spine, h[2]).applyMatrix4(Mt);
    solveIK(sh, ha, U, L, p1.set(e[0], e[1], e[2]).transformDirection(Mt), el);
  };
  arm(LEFT, P.hl, P.el, J.shL, J.elL, J.haL); arm(RIGHT, P.hr, P.er, J.shR, J.elR, J.haR);

  // Clothes and limbs
  const skin = cast.skin, top = cast.top && fit.top ? cast.top : fit.top || skin;
  const bottom = fit.bottom ? ((fit.skirt && !fit.long) || fit.robe ? (fit.robe && cast.outfit !== 'doctor' ? top : fit.skirt ? top : fit.bottom) : fit.bottom) : skin;
  const plain = !fit.top, bare = fit.skirt && !fit.robe, legC = plain || bare ? skin : bottom, sleeve = fit.long ? top : skin;
  const lr = (plain ? 0.043 : bare ? 0.04 : 0.056) * k, ar = 0.037 * k, sr = (fit.long ? 0.045 : 0.037) * k;
  for (const [h, kn, an, toe] of [[J.hipL, J.kneeL, J.ankL, P.tl], [J.hipR, J.kneeR, J.ankR, P.tr]]) {
    B.seg(h, kn, lr, legC); B.seg(kn, an, lr * 0.9, legC); B.ball(kn, lr * 1.02, legC); B.ball(h, lr * 1.1, legC); B.ball(an, lr * 0.92, legC);
    // Shoe: follows body yaw and toe pitch
    Tm.extractRotation(W).multiply(frame(new4, 0, 0, 0, toe, 0, 0)); Tm.scale(VS.set(k, k, k)).setPosition(an);
    const shoe = plain ? skin : cast.outfit === 'bride' ? '#ffffff' : cast.outfit === 'farmer' ? '#6b4a2c' : '#26232c';
    B.at('ball', Tm, 0, -0.022, 0.055, 0.052, 0.046, 0.108, shoe);
    if (!plain && !o.extra) B.at('ball', Tm, 0, -0.054, 0.055, 0.056, 0.018, 0.114, '#f1ede4');
  }
  if (plain) { B.seg(J.hip, J.chest, 0.055 * k, skin); B.ball(J.chest, 0.06 * k, skin); B.ball(J.hip, 0.075 * k, skin); B.seg(J.shL, J.shR, 0.043 * k, skin); }
  else {
    B.at('chest', Mt, 0, 0.27, 0, 0.158, 0.44, 0.112, top); B.at('ball', Mt, 0, 0.485, 0, 0.162, 0.06, 0.108, top);
    B.at('ball', Mt, 0, 0.03, 0, 0.12, 0.09, 0.098, bare || fit.robe ? top : bottom);
    if (!fit.robe && !fit.skirt) B.at('cyl', Mt, 0, 0.075, 0, 0.121, 0.03, 0.09, '#2b2119');
    if (fit.skirt || fit.robe) {
      const seated = P.set === 'chair' || P.set === 'table' || P.set === 'desk', c = fit.skirt && cast.outfit === 'teacher' ? fit.bottom : top;
      if (seated || P.hip < 0.6) { p1.addVectors(J.kneeL, J.kneeR).multiplyScalar(0.5); B.seg(p1, J.hip, 0.17 * k, c, 'taper', 0.12 * k); }
      else { const len = fit.robe ? (cast.outfit === 'doctor' ? 0.42 : 0.78) : 0.42; p1.addVectors(J.kneeL, J.kneeR).multiplyScalar(0.5).sub(J.hip).normalize(); p2.copy(J.hip).addScaledVector(p1, len * k); p1.multiplyScalar(-0.06 * k).add(J.hip); B.seg(p2, p1, (fit.robe ? 0.235 : 0.22) * k, c, 'taper', 0.2 * k); }
    }
    if (!o.extra) extras(B, Mt, fit.extra);
  }
  B.seg(J.chest, J.neck, 0.043 * k, skin);
  for (const [s, sh, el, ha] of [[LEFT, J.shL, J.elL, J.haL], [RIGHT, J.shR, J.elR, J.haR]]) {
    B.seg(sh, el, sr, sleeve); B.ball(el, sr * 1.0, sleeve); B.ball(sh, sr * 1.12, plain ? skin : top);
    if (!plain && !fit.long) { p1.lerpVectors(sh, el, 0.55); B.seg(p1, sh, 0.066 * k, top, 'taper'); }
    B.seg(el, ha, fit.long ? sr * 0.92 : ar * 0.95, sleeve);
    if (o.extra) { B.ball(ha, 0.052 * k, skin); continue; }
    hand(B, el, ha, s, P, skin, k, (P.pointing && s === RIGHT));
  }
  // Head
  B.at('head', Mh, 0, 0, 0, BODY.head, BODY.head * 1.03, BODY.head, skin);
  for (const s of [1, -1]) if (!o.extra) B.at('ball', Mh, s * 0.198, -0.005, -0.005, 0.026, 0.045, 0.032, skin);
  drawFace(B, Mh, o.mood, P, t + (o.seed || 0) * 3, o.talk || 0, o.seed || 0, skin, k);
  // Straw hats come off indoors and under an umbrella
  const hat = fit.hat === 'salakot' && (o.indoors || prop === 'umbrella') ? null : fit.hat;
  drawHair(B, Mh, cast.hair, cast.hairColor, sin(t * 1.7) + (o.moving ? 2 * sin(t * 6) : 0), hat && hat !== 'veil' && hat !== 'nurse' && hat !== 'salakot');
  if (hat) drawHat(B, Mh, hat);
  if (prop) drawProp(B, prop, P, k, t);
  if (P.spoon) { p1.copy(J.haR); nrm.set(0.25, 0.3, 0.5).transformDirection(Mt); p2.copy(p1).addScaledVector(nrm, 0.13 * k); B.seg(p1, p2, 0.007 * k, '#d8dde3'); B.ball(p2, 0.018 * k, '#d8dde3'); }
  if (P.tool) { p1.subVectors(J.haL, J.haR).normalize(); p2.copy(J.haL).addScaledVector(p1, 0.55 * k); p3.copy(J.haR).addScaledVector(p1, -0.2 * k); B.seg(p3, p2, 0.017 * k, '#a27443'); nrm.set(0, -0.7, 0.1).transformDirection(Mg); p1.copy(p2).addScaledVector(nrm, 0.2 * k); B.seg(p1, p2, 0.08 * k, '#8b949d', 'cone', 0.015 * k); }
  if (P.set) setPiece(B, P.set, Mg, P);
  return J;
}
const new4 = new THREE.Matrix4();

function hand(B, el, ha, s, P, skin, k, pointing) {
  fwd.subVectors(ha, el).normalize();
  nrm.set(0, 0, 1).transformDirection(Mt); if (abs(nrm.dot(fwd)) > 0.9) nrm.set(0, 1, 0).transformDirection(Mt);
  side.crossVectors(fwd, nrm).normalize(); nrm.crossVectors(side, fwd).normalize();
  B.ball(ha, 0.043 * k, skin);
  p1.copy(ha).addScaledVector(fwd, 0.028 * k); B.ball(p1, 0.038 * k, skin);
  for (let i = -1; i <= 1; i++) {
    const c = pointing ? (i === 0 ? 0 : 1) : P.curl;
    p1.copy(ha).addScaledVector(fwd, 0.044 * k).addScaledVector(side, i * 0.022 * k);
    p2.copy(p1).addScaledVector(fwd, 0.052 * (1 - 0.7 * c) * k).addScaledVector(nrm, 0.04 * c * k).addScaledVector(side, i * 0.01 * (1 - c) * k);
    B.seg(p1, p2, 0.0135 * k, skin); B.ball(p2, 0.0135 * k, skin);
  }
  p1.copy(ha).addScaledVector(side, -s * 0.03 * k); p2.copy(p1).addScaledVector(fwd, 0.035 * k).addScaledVector(side, -s * 0.03 * k).addScaledVector(nrm, 0.022 * k);
  B.seg(p1, p2, 0.0145 * k, skin); B.ball(p2, 0.0145 * k, skin);
}

function extras(B, M, e) {
  if (e === 'tie') { B.at('cone', M, 0, 0.33, 0.112, 0.028, 0.2, 0.01, '#1f3e86', PI + 0.12); B.at('ball', M, 0, 0.445, 0.106, 0.024, 0.02, 0.014, '#1f3e86'); }
  if (e === 'buttons') for (let i = 0; i < 4; i++) B.at('ball', M, 0, 0.44 - i * 0.085, 0.113 - i * 0.006, 0.009, 0.009, 0.006, '#b79c63');
  if (e === 'suit') { B.at('box', M, 0, 0.38, 0.1, 0.07, 0.2, 0.024, '#ffffff'); B.at('cone', M, 0, 0.35, 0.117, 0.022, 0.2, 0.008, '#a3252f', PI); }
  if (e === 'steth') { for (const s of [1, -1]) B.at('cyl', M, s * 0.05, 0.4, 0.108, 0.008, 0.2, 0.008, '#333a48', 0.08, 0, s * 0.22); B.at('ball', M, 0, 0.29, 0.117, 0.02, 0.02, 0.01, '#c9d1da'); }
  if (e === 'stole') for (const s of [1, -1]) B.at('box', M, s * 0.065, 0.24, 0.108, 0.045, 0.52, 0.015, '#c79a2b', 0.05);
  if (e === 'badge') B.at('ball', M, 0.075, 0.39, 0.103, 0.022, 0.026, 0.01, '#f6cf52');
  if (e === 'vest') for (const s of [1, -1]) B.at('box', M, s * 0.075, 0.3, 0.1, 0.025, 0.34, 0.02, '#f4f36b', 0.05);
  if (e === 'medal') { for (const s of [1, -1]) B.at('cyl', M, s * 0.03, 0.4, 0.108, 0.008, 0.17, 0.008, '#d8323c', 0.05, 0, s * 0.35); B.at('ball', M, 0, 0.31, 0.12, 0.03, 0.03, 0.01, '#f6cf52'); }
}

const G = new THREE.Matrix4();
function drawProp(B, prop, P, k, t) {
  const two = prop === 'box' || prop === 'book' || prop === 'letter';
  if (two) p1.addVectors(J.haL, J.haR).multiplyScalar(0.5); else p1.copy(J.haR);
  // Props are drawn from the hand itself, upright in the body's direction, so they never float.
  G.extractRotation(Mt).scale(VS.set(k, k, k)).setPosition(p1);
  if (prop === 'box') { B.at('box', G, 0, 0.03, 0.02, 0.33, 0.24, 0.26, '#b98a55'); B.at('box', G, 0, 0.03, 0.02, 0.05, 0.245, 0.265, '#e0c28f'); }
  if (prop === 'bag') { G.copy(Mg).setPosition(p1); B.at('cyl', G, 0, -0.07, 0, 0.009, 0.12, 0.009, '#5a3418'); B.at('box', G, 0, -0.22, 0, 0.1, 0.2, 0.26, '#8c4a2a'); B.at('box', G, 0, -0.15, 0, 0.105, 0.06, 0.265, '#6d371e'); }
  if (prop === 'umbrella') {
    B.at('cyl', G, 0, 0.32, 0, 0.012, 0.95, 0.012, '#3a3f4b'); B.at('cone', G, 0, 0.84, 0, 0.66, 0.24, 0.66, '#d8323c'); B.at('ball', G, 0, -0.16, 0, 0.018, 0.03, 0.018, '#3a3f4b');
    for (let i = 0; i < 6; i++) B.at('ball', G, 0.64 * cos(i * PI / 3), 0.722, 0.64 * sin(i * PI / 3), 0.016, 0.016, 0.016, '#ffffff');
  }
  if (prop === 'flowers') { B.at('cone', G, 0, 0.02, 0.02, 0.09, 0.28, 0.09, '#f7efe0', PI); ['#e8436a', '#ffd24a', '#ffffff', '#f27fa5', '#e8436a', '#ffd24a', '#ffffff'].forEach((c, i) => B.at('ball', G, i ? 0.065 * cos(i * 1.05) : 0, 0.18 + (i ? 0 : 0.035), 0.02 + (i ? 0.065 * sin(i * 1.05) : 0), 0.04, 0.036, 0.04, c)); }
  if (prop === 'phone') { B.at('box', G, 0.01, 0.055, 0.025, 0.075, 0.15, 0.012, '#14161d', 0.5); B.at('box', G, 0.01, 0.052, 0.017, 0.064, 0.13, 0.006, '#cfeaff', 0.5); }
  if (prop === 'book') { for (const s of [1, -1]) { B.at('box', G, s * 0.075, 0.03, 0.02, 0.15, 0.2, 0.014, '#a3252f', 0.6, s * -0.25); B.at('box', G, s * 0.072, 0.038, 0.012, 0.135, 0.185, 0.014, '#fbf6e8', 0.6, s * -0.25); } }
  if (prop === 'letter') { B.at('box', G, 0, 0.05, 0.02, 0.2, 0.25, 0.005, '#fffaf0', 0.5); for (let i = 0; i < 5; i++) B.at('box', G, 0, 0.12 - i * 0.035, 0.052 - i * 0.019, 0.14, 0.007, 0.006, '#8c93a5', 0.5); }
  if (prop === 'cup') { B.at('chest', G, 0.01, 0.05, 0.04, 0.042, 0.1, 0.042, '#f4f4f4'); B.at('cyl', G, 0.01, 0.098, 0.04, 0.036, 0.004, 0.036, '#5b3216'); for (let i = 0; i < 2; i++) { const q = frac(t * 0.6 + i / 2); B.at('ball', G, 0.01 + 0.015 * sin(q * 7), 0.12 + q * 0.13, 0.04, 0.012 * (1 - q), 0.02 * (1 - q), 0.012 * (1 - q), '#ffffff'); } }
  if (prop === 'mic') { B.at('cyl', G, 0.01, 0.03, 0.01, 0.017, 0.16, 0.017, '#22252e', -0.5); B.at('ball', G, 0.01, 0.115, -0.035, 0.035, 0.04, 0.035, '#a8afbb'); }
  if (prop === 'candle') { B.at('cyl', G, 0, 0.07, 0.02, 0.02, 0.17, 0.02, '#fff4d8'); B.at('ball', G, 0, 0.185, 0.02, 0.013, 0.03 + 0.004 * sin(t * 17), 0.013, '#ffb62e'); }
  if (prop === 'money') for (let i = -1; i <= 1; i++) B.at('box', G, i * 0.03, 0.075, 0.025 + i * 0.004, 0.075, 0.16, 0.003, i ? '#7fb6d8' : '#9ed08a', 0.2, 0, -i * 0.3);
}

// Furniture and water that an action needs, so nobody sits or sleeps on air.
function setPiece(B, kind, M, P) {
  const wood = '#9a6a3c', dark = '#74492a';
  if (kind === 'chair' || kind === 'table' || kind === 'desk') {
    B.at('box', M, 0, 0.405, -0.03, 0.42, 0.045, 0.42, wood);
    for (const x of [-0.18, 0.18]) { B.at('box', M, x, 0.2, 0.14, 0.04, 0.4, 0.04, dark); B.at('box', M, x, 0.47, -0.22, 0.04, 0.94, 0.04, dark); }
    B.at('box', M, 0, 0.83, -0.22, 0.4, 0.16, 0.03, wood); B.at('box', M, 0, 0.63, -0.22, 0.4, 0.06, 0.03, wood);
  }
  if (kind === 'table' || kind === 'desk') {
    B.at('box', M, 0, 0.72, 0.62, 1.05, 0.04, 0.55, kind === 'desk' ? '#c79c68' : '#b07b46'); for (const x of [-0.46, 0.46]) for (const z of [0.4, 0.84]) B.at('box', M, x, 0.36, z, 0.05, 0.7, 0.05, dark);
    if (kind === 'table') { B.at('cyl', M, 0, 0.752, 0.55, 0.13, 0.015, 0.13, '#ffffff'); B.at('ball', M, 0.02, 0.76, 0.55, 0.08, 0.045, 0.08, '#fffdf4'); B.at('ball', M, -0.05, 0.765, 0.6, 0.05, 0.02, 0.03, '#a4622c'); B.at('cyl', M, 0.28, 0.79, 0.6, 0.032, 0.11, 0.032, '#bfe3ee'); }
    else { B.at('box', M, 0, 0.75, 0.55, 0.34, 0.015, 0.22, '#aeb6c2'); B.at('box', M, 0, 0.85, 0.7, 0.34, 0.21, 0.012, '#3a4150', 0.28); B.at('ball', M, 0, 0.86, 0.71, 0.02, 0.02, 0.006, '#dfe5ee'); }
  }
  if (kind === 'bed') {
    // Bed frame shares the sleeper's axes: head end is -z
    B.at('box', M, 0, 0.2, -0.05, 1.0, 0.22, 2.15, dark); B.at('box', M, 0, 0.4, -0.05, 0.96, 0.2, 2.08, '#f3efe6');
    B.at('box', M, 0, 0.5, -1.15, 1.04, 0.95, 0.07, wood); B.at('ball', M, 0, 0.53, -0.88, 0.32, 0.08, 0.2, '#ffffff');
    B.at('ball', M, 0, 0.5, 0.45, 0.5, 0.3, 0.72, '#4f7fb8'); B.at('box', M, 0, 0.42, 0.5, 0.99, 0.19, 1.0, '#4f7fb8');
  }
  if (kind === 'ladder') {
    for (const x of [-0.24, 0.24]) B.at('box', M, x, 2, 0.36, 0.045, 4, 0.05, wood);
    for (let y = 0.3; y < 4; y += 0.3) B.at('cyl', M, 0, y, 0.36, 0.018, 0.48, 0.018, dark, 0, 0, PI / 2);
  }
}
