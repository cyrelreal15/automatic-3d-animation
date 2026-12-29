// Turns "project + time" into a picture. Everything is a pure function of time, which is why
// scrubbing is instant and the exported film is identical to the preview.
import * as THREE from 'three';
import { SIZES, INDOOR, TRAVEL } from './data.js';
import { Batcher, drawFigure, GAIT, clamp, mix, smooth } from './figure.js';
import { buildPlace } from './places.js';

const { sin, cos, tan, abs, max, min, PI, hypot, atan2 } = Math;
const D2R = PI / 180;

const LIGHT = {
  dawn: { top: '#5f86b8', low: '#ffd3a6', sun: '#ffc591', si: 2.1, sky: '#a9c0e0', gnd: '#7a6a58', hi: 1.35, dir: [-5, 4, 4], disc: '#ffe9c4', exp: 1.05, rim: '#6b4a3a' },
  day: { top: '#3d87d6', low: '#cfe9f7', sun: '#fff3dc', si: 2.7, sky: '#cfe4ff', gnd: '#8a8468', hi: 1.55, dir: [4, 8, 5], disc: '#fffbe8', exp: 1.02, rim: '#3d4a58' },
  sunset: { top: '#4b3d78', low: '#ff9a5c', sun: '#ff9f5a', si: 2.5, sky: '#d8b8d0', gnd: '#7d5548', hi: 1.75, dir: [6, 3.6, 5], disc: '#ffe0a0', exp: 1.05, rim: '#a0522d' },
  night: { top: '#0a1230', low: '#2c3f6e', sun: '#9fbcff', si: 1.35, sky: '#4a62a0', gnd: '#262b44', hi: 1.6, dir: [-4, 7, 6], disc: '#f4f6ff', exp: 1.12, rim: '#4a68b8' },
};

/* ---------- film timing ---------- */
export function filmLength(p) { return p.shots.reduce((s, x) => s + x.dur, 0); }
export function locate(p, t) {
  let a = 0;
  for (let i = 0; i < p.shots.length; i++) { const d = p.shots[i].dur; if (t < a + d - 1e-6 || i === p.shots.length - 1) return { i, shot: p.shots[i], start: a, local: clamp(t - a, 0, d) }; a += d; }
}
// Long captions are split so each part fits on a phone and stays up long enough to read.
export function captionAt(shot, local) {
  if (!shot.caption.trim()) return '';
  const words = shot.caption.trim().split(/\s+/), parts = []; let cur = '';
  for (const w of words) { if (cur && (cur + ' ' + w).length > 58) { parts.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
  parts.push(cur);
  const total = parts.reduce((s, x) => s + x.length + 6, 0); let acc = 0;
  for (const x of parts) { acc += (x.length + 6) / total * shot.dur; if (local < acc) return x; }
  return parts.at(-1);
}
export function actorAt(shot, a, t, size = 1) {
  const D = TRAVEL.has(a.act) ? hypot(a.tx - a.x, a.tz - a.z) : 0;
  if (D < 0.05) return { x: a.x, z: a.z, dist: 0, moving: 0, travels: false, arrived: true };
  const natural = (GAIT[a.act]?.speed || 0.7) * size, speed = max(natural, D / max(0.5, shot.dur));
  const s = min(D, speed * t), k = s / D;
  return { x: mix(a.x, a.tx, k), z: mix(a.z, a.tz, k), dist: s, moving: s < D - 1e-4 ? 1 : 0, travels: true, arrived: s >= D - 1e-4, since: t - D / speed, yaw: atan2(a.tx - a.x, a.tz - a.z) };
}
function facing(shot, a, pos, all) {
  if (a.face !== null) return a.face;
  if (pos.travels && !pos.arrived) return pos.yaw;
  if (a.act === 'sleep' || a.act === 'wake') return PI / 2;
  if (a.act === 'climb') return 2.5;
  let other = null, best = 1e9;
  const sp = shot.speaker && shot.speaker !== a.cast ? all.get(shot.speaker) : null;
  if (sp) other = sp; else for (const [id, q] of all) if (id !== a.cast) { const d = hypot(q.x - pos.x, q.z - pos.z); if (d < best) { best = d; other = q; } }
  if (!other) return 0;
  const yaw = atan2(other.x - pos.x, other.z - pos.z), close = a.act === 'hug' || a.act === 'fight' || a.act === 'mano' || a.act === 'give';
  const lim = close ? 1.5 : 1.0; // cheat towards the lens so faces stay readable
  return clamp(yaw, -lim, lim);
}

/* ---------- renderer ---------- */
export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false }));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.setPixelRatio(1);
    this.maxSize = min(r.capabilities.maxTextureSize, 4096);
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog('#ffffff', 16, 60);
    this.cam = new THREE.PerspectiveCamera(35, 9 / 16, 0.1, 160);
    this.hemi = new THREE.HemisphereLight('#fff', '#888', 1.4);
    const sun = (this.sun = new THREE.DirectionalLight('#fff', 2)); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0012; sun.shadow.normalBias = 0.025; sun.shadow.radius = 2.5;
    Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 30 });
    this.lamp = new THREE.PointLight('#ffc879', 0, 12, 1.4);
    this.scene.add(this.hemi, sun, sun.target, this.lamp);
    this.figs = new Batcher(this.scene); this.makeSky(); this.makeWeather(); this.makeWater();
    this.places = new Map(); this.place = null; this.shadows = true; this.pos = new Map();
    this.P = new THREE.Vector3(); this.T = new THREE.Vector3(); this.ray = new THREE.Raycaster();
  }
  makeSky() {
    this.skyU = { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sun: { value: new THREE.Color() }, dir: { value: new THREE.Vector3() }, night: { value: 0 }, cloud: { value: 0 }, t: { value: 0 } };
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyU,
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `precision highp float; varying vec3 d; uniform vec3 top,low,sun,dir; uniform float night,cloud,t;
        float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ vec3 v=normalize(d); float y=max(v.y,0.); vec3 c=mix(low,top,pow(y,.55)); float s=max(dot(v,dir),0.);
          c+=sun*(smoothstep(.9965,.9975,s)*.9+pow(s,24.)*.28*(1.-night*.6));
          if(v.y>.02){ vec2 q=v.xz/(v.y+.18); float k=n(q*1.6+t*.02)*.6+n(q*3.7-t*.015)*.4; c=mix(c,mix(low,vec3(1.),.45*(1.-night)),smoothstep(.52,.8,k)*mix(.55,.95,cloud)*smoothstep(.02,.2,v.y)*(1.-night*.75));
            if(night>.5){ vec2 g=v.xz/(v.y+.4)*46.; vec2 i=floor(g); float r=h(i); vec2 o=fract(g)-.5; c+=step(.93,r)*smoothstep(.16,.0,length(o))*(.6+.4*sin(t*2.+r*90.)); } }
          gl_FragColor=vec4(c,1.); #include <colorspace_fragment>
        }`.replace('#include', '\n#include').replace('fragment>\n', 'fragment>\n') });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), m); this.sky.frustumCulled = false; this.sky.renderOrder = -1; this.scene.add(this.sky);
  }
  makeWeather() {
    const n = 900, p = new Float32Array(n * 6), e = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
    this.wU = { t: { value: 0 }, c: { value: new THREE.Vector3() }, size: { value: 1 } };
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.wU,
      vertexShader: 'attribute float e; uniform float t; uniform vec3 c; varying float a; void main(){ vec3 p=position; p.y=fract(p.y-t*(1.5+.5*fract(p.x*17.))); vec3 w=(p-vec3(.5,0.,.5))*vec3(13.,8.,13.)+vec3(c.x,0.,c.z); w.y+=e*.34; w.x+=e*.05; a=e; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }',
      fragmentShader: 'varying float a; void main(){ gl_FragColor=vec4(.82,.9,1.,.1+.4*(1.-a)); }' }));
    const sp = new Float32Array(1100 * 3).map(() => Math.random()), sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.snow = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.wU,
      vertexShader: 'uniform float t,size; uniform vec3 c; void main(){ vec3 p=position; float r=fract(p.x*37.); p.y=fract(p.y-t*(.09+.06*r)); vec3 w=(p-vec3(.5,0.,.5))*vec3(14.,8.,14.)+vec3(c.x,0.,c.z); w.x+=.35*sin(t*.9+r*40.); w.z+=.3*cos(t*.7+r*60.); vec4 q=viewMatrix*vec4(w,1.); gl_PointSize=clamp(size*(.024+.03*r)/max(-q.z,.4),1.,40.); gl_Position=projectionMatrix*q; }',
      fragmentShader: 'void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor=vec4(1.,1.,1.,.9*(1.-smoothstep(.25,.5,d))); }' }));
    for (const o of [this.rain, this.snow]) { o.frustumCulled = false; o.visible = false; o.renderOrder = 5; this.scene.add(o); }
  }
  makeWater() {
    const m = new THREE.MeshPhongMaterial({ color: '#2f9dc0', shininess: 90, specular: '#ffffff' }); this.waterU = { value: 0 };
    m.onBeforeCompile = (s) => { s.uniforms.uT = this.waterU; s.vertexShader = 'uniform float uT;\n' + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normalize(vec3(.22*cos(position.x*2.3+uT*1.7)+.12*cos(position.z*4.1-uT*2.),1.,.2*cos(position.z*2.7+uT*1.3)));'); };
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(44, 30, 110, 70).rotateX(-PI / 2), m); this.water.position.set(0, 0.03, 0); this.water.visible = false; this.water.receiveShadow = true; this.scene.add(this.water);
  }
  usePlace(shot) {
    const key = shot.place + shot.variant + (shot.time === 'night' ? 'n' : '');
    if (this.place?.key === key) return;
    if (this.place) this.place.g.visible = false;
    let g = this.places.get(key);
    if (g) { this.places.delete(key); } else { g = buildPlace(shot.place, shot.variant, shot.time === 'night'); this.scene.add(g); }
    this.places.set(key, g); g.visible = true; this.place = { key, g };
    while (this.places.size > 6) { const [k, o] = this.places.entries().next().value; this.places.delete(k); this.scene.remove(o); o.traverse((m) => m.geometry?.dispose()); }
  }
  light(shot, t) {
    const L = LIGHT[shot.time], inside = INDOOR.has(shot.place), wet = !inside && (shot.weather === 'rain' || shot.weather === 'mist'), night = shot.time === 'night';
    this.usePlace(shot); this.r.toneMappingExposure = L.exp;
    const U = this.skyU, grey = night ? '#232c44' : '#9aa6b4'; U.top.value.set(L.top); U.low.value.set(L.low); if (wet) { U.top.value.lerp(tmpC.set(grey), 0.7); U.low.value.lerp(tmpC.set(grey), 0.6); }
    U.sun.value.set(L.disc).multiplyScalar(wet ? 0.1 : 1); U.dir.value.set(L.dir[0], night ? 6 : L.dir[1] * 0.8, -11).normalize(); U.night.value = night && !wet ? 1 : 0; U.cloud.value = wet ? 1 : 0; U.t.value = t; this.sky.visible = !inside;
    const f = this.scene.fog; f.color.copy(U.low.value); if (shot.weather === 'mist' && !inside) { f.near = 4; f.far = 24; } else if (wet) { f.near = 9; f.far = 44; } else if (shot.place === 'studio') { f.near = 9; f.far = 40; } else { f.near = 18; f.far = 74; } if (inside) { f.near = 60; f.far = 200; }
    this.hemi.color.set(L.sky); this.hemi.groundColor.set(L.gnd); this.hemi.intensity = L.hi * (wet ? 1.3 : 1); this.sun.color.set(L.sun); this.sun.intensity = L.si * (wet ? 0.5 : 1); this.figs.rim.value.set(L.rim);
    if (inside) { const warm = shot.place === 'hospital' || shot.place === 'office' ? '#f2f8ff' : '#ffe3b8'; this.hemi.color.lerp(tmpC.set(warm), 0.65); this.hemi.groundColor.set('#8a7a68'); this.hemi.intensity = night ? 1.0 : 1.55; this.sun.color.lerp(tmpC.set(warm), 0.6); this.sun.intensity = shot.place === 'stage' ? 2.4 : night ? 1.35 : 1.7; if (shot.place === 'stage') this.hemi.intensity = 0.85; }
    const lamps = this.place.g.userData.lamps, on = (night || inside) && lamps.length; this.lamp.intensity = on ? (inside ? (night ? 14 : 5) : 16) : 0;
    if (on) { let b = lamps[0], d = 1e9; for (const l of lamps) { const e = hypot(l[0] - this.focus.x, l[2] - this.focus.z); if (e < d) { d = e; b = l; } } this.lamp.position.set(b[0], b[1], b[2] + 0.35); this.lamp.color.set(b[3]); }
    const c = this.focus, dir = inside ? [2.4, 7, 5] : L.dir, l = hypot(...dir); this.sun.target.position.set(c.x, 0, c.z); this.sun.position.set(c.x + dir[0] / l * 14, dir[1] / l * 14, c.z + dir[2] / l * 14);
    const R = this.shadowR; const sc = this.sun.shadow.camera; if (sc.right !== R) { sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.updateProjectionMatrix(); }
    this.rain.visible = !inside && shot.weather === 'rain'; this.snow.visible = !inside && shot.weather === 'snow'; this.wU.t.value = t; this.wU.c.value.set(this.P.x * 0.5 + c.x * 0.5, 0, this.P.z * 0.5 + c.z * 0.5);
  }
  /** Resolve who is where, then draw the cast. voice = loudness 0..1 of a recorded line, or null. */
  drawCast(project, shot, t, voice) {
    const cast = new Map(project.cast.map((c) => [c.id, c])), all = this.pos; all.clear();
    for (const a of shot.actors) { let c = cast.get(a.cast); if (c && (a.wear || a.size)) cast.set(a.cast, (c = { ...c, outfit: a.wear || c.outfit, top: a.wear ? '' : c.top, size: a.size || c.size })); if (c) all.set(a.cast, actorAt(shot, a, t, c.size)); }
    this.figs.begin(); let i = 0;
    for (const a of shot.actors) {
      const c = cast.get(a.cast), p = all.get(a.cast); if (!p) continue;
      p.h = c.size * (a.act === 'sit' || a.act === 'eat' || a.act === 'desk' ? 1.4 : a.act === 'sleep' || (a.act === 'fall' && t > 1) ? 0.85 : a.act === 'wake' ? 1.45 : a.act === 'kneel' ? 1.4 : a.act === 'swim' ? 0.55 : a.act === 'jump' ? 2.4 : a.act === 'cheer' ? 2.1 : 1.9);
      if (a.act === 'climb') p.h += min(2.1, t * 0.42); p.low = a.act === 'climb' ? min(2.1, t * 0.42) : 0; p.size = c.size;
      p.lie = a.act === 'sleep' || a.act === 'fall' || a.act === 'swim' || a.act === 'wake';
      p.face = facing(shot, a, p, all);
    }
    for (const a of shot.actors) {
      const c = cast.get(a.cast), p = all.get(a.cast); if (!p) continue;
      const speaking = shot.speaker === a.cast; let look = 0;
      const target = !speaking && shot.speaker ? all.get(shot.speaker) : null; if (target && target !== p) { let d = atan2(target.x - p.x, target.z - p.z) - p.face; d = atan2(sin(d), cos(d)); look = abs(d) < 2 ? clamp(d, -0.6, 0.6) : 0; }
      let talk = 0; if (speaking) { if (voice !== null && voice !== undefined) talk = voice; else if (shot.caption && t > 0.15 && t < shot.dur - 0.35) talk = clamp(0.35 + 0.4 * sin(t * 17) + 0.3 * sin(t * 11.3 + 1), 0, 0.85) * (sin(t * 2.6) > -0.86 ? 1 : 0.1); }
      const act = p.travels && p.arrived && a.act !== 'swim' ? (speaking ? 'talk' : 'idle') : a.act;
      drawFigure(this.figs, c, { x: p.x, z: p.z, yaw: p.face, t: t + i * 0.9 * (TIMED.has(act) ? 0 : 1), act, mood: a.mood, prop: a.prop, talk, look, dist: p.dist, moving: p.travels ? p.moving : 0, settle: p.arrived && p.travels ? clamp(p.since / 0.35, 0, 1) : 1, from: a.act, seed: i, indoors: INDOOR.has(shot.place) });
      i++;
    }
    // Background crowd: cheap versions of the same figure behind the action.
    for (let k = 0; k < shot.extras; k++) { const s = k * 7.31 + shot.variant, row = k % 2, x = (k % 2 ? 1 : -1) * (0.55 + Math.floor(k / 2) * 0.72) + 0.2 * sin(s * 3), z = -1.35 - row * 0.45 - 0.2 * abs(sin(s)); drawFigure(this.figs, CROWD[(k + shot.variant) % CROWD.length], { x, z, yaw: clamp(-x * 0.16, -0.7, 0.7), t: t + s, act: shot.actors.some((a) => a.act === 'cheer') ? (k % 3 ? 'clap' : 'cheer') : 'idle', mood: shot.actors.some((a) => a.act === 'cheer' || a.act === 'laugh') ? 'happy' : 'neutral', seed: k, extra: true }); }
    this.figs.end();
    const swim = shot.actors.some((a) => a.act === 'swim'); this.water.visible = swim; this.waterU.value = t;
  }
  frame(project, shot, t, aspect) {
    const C = shot.cam, u = clamp(t / shot.dur, 0, 1), inside = INDOOR.has(shot.place), P = this.P, T = this.T;
    let set = C.focus !== 'all' && this.pos.has(C.focus) ? [this.pos.get(C.focus)] : [...this.pos.values()];
    if ((C.type === 'close' || C.type === 'ots') && C.focus === 'all' && this.pos.has(shot.speaker)) set = [this.pos.get(shot.speaker)];
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, h = 0, low = 1e9; for (const p of set) { const m = p.lie ? 1 : 0.28; x0 = min(x0, p.x - m); x1 = max(x1, p.x + m); z0 = min(z0, p.z); z1 = max(z1, p.z); h = max(h, p.h); low = min(low, p.low || 0); }
    if (!set.length) { x0 = -1; x1 = 1; z0 = z1 = 0; h = 1.8; low = 0; }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0; (this.focus ||= {}).x = cx; this.focus.z = cz; this.shadowR = clamp(Math.ceil(w / 2 + 2.6), 4, 9);
    let fov = 32, size = h + 0.9, wide = w + 0.7, ty = h * 0.5, yaw = 0.12, el = 0.08; const sm = u * u * (3 - 2 * u), headY = h - 0.24 * (set[0]?.size || 1);
    const close = () => { size = 0.95 * max(0.75, set[0]?.size || 1); wide = set.length > 1 ? w + 0.25 : 0.62; ty = headY - 0.1; fov = 25; const f = set.length === 1 ? set[0].face || 0 : 0; yaw = clamp(f * 0.45, -0.5, 0.5); el = 0.03; };
    const medium = () => { size = max(1.25, (h - low) * 0.66); wide = w + 0.35; ty = h - size * 0.40; fov = 29; yaw = 0.16; el = 0.05; };
    switch (C.type) {
      case 'medium': medium(); break; case 'close': close(); break;
      case 'dollyIn': medium(); size *= mix(1.75, 0.9, sm); wide = mix(w + 1.4, w + 0.2, sm); ty = mix(h * 0.55, h - size * 0.4, sm); break;
      case 'dollyOut': medium(); size *= mix(0.85, 2.3, sm); wide = mix(w + 0.2, w + 2.2, sm); ty = mix(h * 0.78, h * 0.6, sm); el = mix(0.03, 0.16, sm); break;
      case 'orbit': size = h + 0.35; yaw = mix(-0.75, 0.75, u) * (inside ? 0.7 : 1.15); el = 0.1; break;
      case 'low': size = h * 0.95; ty = h * 0.62; el = -0.2; yaw = 0.28; fov = 38; break;
      case 'high': size = h + 1.2; el = inside ? 0.42 : 0.72; yaw = -0.3; ty = h * 0.4; break;
      case 'crane': size = h + 0.6; el = mix(0.02, inside ? 0.34 : 0.6, sm); yaw = mix(0.1, -0.25, sm); size *= mix(0.9, 1.35, sm); ty = h * 0.52; break;
      case 'pan': size = h + 0.7; yaw = mix(0.3, -0.3, u); break;
      case 'track': medium(); size = (h - low) + 0.25; ty = h * 0.55; yaw = 0.42; break;
      default: size = h + (inside ? 1.0 : 1.3); wide = w + 1.0; ty = h * 0.5 + 0.12; yaw = 0.1; el = 0.09;
    }
    if (C.type === 'free' && C.free) { P.fromArray(C.free.pos); T.fromArray(C.free.target); fov = 32; }
    else if (C.type === 'ots' && this.pos.size > 1) {
      const s = set[0]; let o = null; for (const p of this.pos.values()) if (p !== s && (!o || hypot(p.x - s.x, p.z - s.z) < hypot(o.x - s.x, o.z - s.z))) o = p;
      const dx = o.x - s.x, dz = o.z - s.z, l = hypot(dx, dz) || 1, nx = dx / l, nz = dz / l, sg = nx > 0 ? 1 : -1; const back = aspect < 1 ? 1.75 : 0.95, off = aspect < 1 ? 0.8 : 0.65;
      P.set(o.x + nx * back - nz * sg * off, max(o.h, 1.2) + 0.02, o.z + nz * back + nx * sg * off); T.set(mix(s.x, o.x, 0.12), s.h - 0.3, mix(s.z, o.z, 0.12)); fov = aspect < 1 ? 40 : 32;
    } else {
      if (C.type === 'ots') close();
      const tv = tan(fov * D2R / 2), d = max(size / (2 * tv), wide / (2 * tv * aspect)) + (z1 - z0) / 2;
      // Leave room for captions in the lower part of vertical films
      T.set(cx, ty - (aspect < 1 ? min(0.22, d * tv * 0.1) : 0), cz); P.set(T.x + sin(yaw) * cos(el) * d, T.y + sin(el) * d, T.z + cos(yaw) * cos(el) * d);
    }
    if (C.shake) { P.x += 0.018 * sin(t * 2.3) + 0.01 * sin(t * 5.1); P.y += 0.016 * sin(t * 2.9 + 1) + 0.008 * sin(t * 6.3); T.x += 0.02 * sin(t * 1.9 + 2); T.y += 0.018 * sin(t * 2.6); }
    if (inside) { const wx = shot.place === 'stage' ? 3.9 : 4.1, wy = shot.place === 'church' || shot.place === 'stage' ? 5.6 : 3.25; P.x = clamp(P.x, -wx, wx); P.y = clamp(P.y, 0.15, wy); P.z = clamp(P.z, -2.9, 9.3); }
    P.y = max(P.y, 0.15); const c = this.cam; c.fov = fov; c.aspect = aspect; c.position.copy(P); c.lookAt(T); c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
  render(project, time, w, h, voice = null) {
    const L = locate(project, time), { shot, local } = L;
    if (this.canvas.width !== w || this.canvas.height !== h) this.r.setSize(w, h, false);
    this.drawCast(project, shot, local, voice); this.frame(project, shot, local, w / h); this.light(shot, local);
    this.wU.size.value = h / (2 * tan(this.cam.fov * D2R / 2));
    if (this.sun.castShadow !== this.shadows) this.sun.castShadow = this.shadows;
    this.r.render(this.scene, this.cam); return L;
  }
  /** Ground position under a tap. nx, ny in -1..1 */
  pick(nx, ny) {
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.cam); const o = this.ray.ray.origin, d = this.ray.ray.direction; if (d.y > -0.005) return null; const k = -o.y / d.y;
    return { x: Math.round(clamp(o.x + d.x * k, -4, 4) * 20) / 20, z: Math.round(clamp(o.z + d.z * k, -2.2, 4) * 20) / 20 };
  }
}
const tmpC = new THREE.Color();
const TIMED = new Set(['wake', 'fall', 'climb', 'hug', 'mano', 'give', 'walk', 'run', 'sleep']);
const CROWD = [
  ['casual', '#3d9b5c', 'short', 1], ['dress', '#f2b134', 'long', 0.96], ['casual', '#7b4fc9', 'spiky', 1.02], ['elder', '', 'short', 0.95], ['casual', '#2f7fd1', 'curly', 0.98], ['dress', '#2f8f83', 'bun', 0.95], ['casual', '#e4572e', 'short', 0.72],
].map(([outfit, top, hair, size], i) => ({ id: 'x' + i, outfit, top, hair, size, skin: ['#f1c9a0', '#d99b6c', '#a86b42'][i % 3], hairColor: i === 3 ? '#8a8d94' : '#1c1a1e' }));

/* ---------- 2D finishing layer: vignette, bars, fades, captions ---------- */
export function fadeAt(project, L) {
  if (L.still) return { a: 0, c: '#000' }; // paused in the editor: always show the picture
  const { shot, local, i } = L; let a = 0, c = '#000';
  if (shot.trans !== 'cut' && local < 0.5) { a = 1 - local / 0.5; c = shot.trans === 'white' ? '#fff' : '#000'; }
  const next = project.shots[i + 1], left = shot.dur - local; if (next && next.trans !== 'cut' && left < 0.4) { a = max(a, 1 - left / 0.4); c = next.trans === 'white' ? '#fff' : '#000'; }
  if (!next && left < 0.6) { a = max(a, 1 - left / 0.6); c = '#000'; } return { a: Math.round(clamp(a, 0, 1) * 40) / 40, c };
}
export function overlayKey(project, L) { const f = fadeAt(project, L); return [f.a, f.c, project.bars, project.captions, project.captions ? captionAt(L.shot, L.local) : '', L.shot.speaker].join('|'); }
export function drawOverlay(ctx, w, h, project, L) {
  const vertical = h > w, g = ctx.createRadialGradient(w / 2, h * 0.47, min(w, h) * 0.45, w / 2, h / 2, hypot(w, h) * 0.56); g.addColorStop(0, 'rgba(6,8,20,0)'); g.addColorStop(1, 'rgba(6,8,20,.5)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  const bar = project.bars ? (vertical ? h * 0.085 : h * 0.105) : 0; if (bar) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, bar); ctx.fillRect(0, h - bar, w, bar); }
  const f = fadeAt(project, L); if (f.a) { ctx.globalAlpha = f.a; ctx.fillStyle = f.c; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; }
  const text = project.captions ? captionAt(L.shot, L.local) : ''; if (!text || f.a > 0.6) return;
  const size = Math.round(vertical ? w * 0.056 : h * 0.052), lh = size * 1.24; ctx.font = `800 ${size}px system-ui, Roboto, "Noto Sans", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  const lines = []; let cur = ''; for (const word of text.split(' ')) { const n = cur ? cur + ' ' + word : word; if (cur && ctx.measureText(n).width > w * 0.84) { lines.push(cur); cur = word; } else cur = n; } lines.push(cur);
  const who = project.cast.find((c) => c.id === L.shot.speaker), base = vertical ? h * 0.8 : h * 0.92 - bar * 0.35, y0 = base - (lines.length - 1) * lh;
  const put = (s, y, fill) => { ctx.lineWidth = size * 0.24; ctx.strokeStyle = 'rgba(10,10,20,.92)'; ctx.strokeText(s, w / 2, y); ctx.fillStyle = fill; ctx.fillText(s, w / 2, y); };
  if (who) { ctx.save(); ctx.font = `800 ${Math.round(size * 0.68)}px system-ui, Roboto, sans-serif`; put(who.name, y0 - lh * 0.95, '#ffcf4d'); ctx.restore(); } lines.forEach((s, i) => put(s, y0 + i * lh, '#fff'));
}
export { SIZES };
