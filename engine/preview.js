// Live preview for the phone. Uses the same models, poses and cameras as the Blender render.
import * as THREE from 'three';
import { stateAt } from './director.js';
import { sceneModels } from './bake.js';
import { PROP_MATS } from './character.js';
const OFFSET = /^(brow|tear)/;
export class Preview {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false }); this.r.setPixelRatio(Math.min(1.5, devicePixelRatio || 1)); this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.shadowMap.autoUpdate = false; this.r.toneMapping = THREE.NeutralToneMapping; this.camera = new THREE.PerspectiveCamera(30, 9 / 16, 0.05, 160); this.at = -1; this.plan = null;
  }
  resize(w, h) { this.r.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  setPlan(plan) { this.plan = plan; this.at = -1; }
  geometry(m) {
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(m.v, 3)); g.setIndex(m.f);
    if (m.morphs) { g.morphAttributes.position = Object.entries(m.morphs).map(([k, d]) => { const a = new THREE.Float32BufferAttribute(d, 3); a.name = k; return a; }); g.morphTargetsRelative = true; }
    if (m.smooth === true) g.computeVertexNormals(); return g;
  }
  material(m, flat) { return new THREE.MeshStandardMaterial({ color: m.color, roughness: m.rough ?? 0.6, metalness: (m.metal || 0) * 0.4, emissive: m.emit ? m.color : '#000000', emissiveIntensity: Math.min(1, m.emit || 0), transparent: !!m.alpha, opacity: m.alpha || 1, side: THREE.DoubleSide, flatShading: flat }); }
  mesh(p, mats, cache) { const flat = p.mesh.smooth !== true, k = p.mat + flat, o = new THREE.Mesh(this.geometry(p.mesh), (cache[k] ||= this.material(mats[p.mat], flat))); o.castShadow = !mats[p.mat].alpha && !mats[p.mat].emit; o.receiveShadow = true; o.frustumCulled = false; return o; }
  build(i) {
    this.scene?.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    const d = sceneModels(this.plan, i), S = (this.scene = new THREE.Scene()), T = d.set.light, inside = !!d.set.indoor, night = T.lamp > 0.9; S.background = new THREE.Color(T.horizon).lerp(new THREE.Color(T.sky), 0.5);
    S.add(new THREE.HemisphereLight(T.sky, '#a08a70', (night ? 1.9 : 1.5) * T.ambient + 0.35)); const sun = new THREE.DirectionalLight(T.sun, T.sunPower * (inside ? 0.45 : 0.8)); sun.position.set(...T.dir).multiplyScalar(9); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, far: 25 }); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03; const key = new THREE.DirectionalLight('#ffe6c8', inside ? 1.5 : 0.8); key.position.set(-2.4, 3, 4.5); S.add(sun, key);
    const c = {}; for (const p of d.set.parts) S.add(this.mesh(p, d.set.mats, c)); this.weather = null; if (d.weather) { this.weather = this.mesh({ mesh: d.weather.mesh, mat: 'w' }, { w: d.weather.mat }, c); this.weather.castShadow = false; this.wx = d.weather; S.add(this.weather); }
    this.people = {}; const pc = {}; for (const q of d.people) { const own = {}, nodes = {}, props = {}; for (const n of q.nodes) { const g = new THREE.Group(), [, k] = n.name.split('.'); g.position.set(...n.pos); const s = n.scale ?? 1; Array.isArray(s) ? g.scale.set(...s) : g.scale.setScalar(s); for (const p of n.parts) g.add(this.mesh(p, q.mats, own)); (n.parent ? nodes[n.parent.split('.')[1]].g : S).add(g); nodes[k] = { g, rest: n.pos }; } for (const [k, ps] of Object.entries(q.props)) { props[k] = new THREE.Group(); for (const p of ps) props[k].add(this.mesh(p, PROP_MATS, pc)); nodes.propR.g.add(props[k]); } this.people[q.id] = { nodes, props }; }
    this.objects = {}; for (const o of d.objects) { const g = new THREE.Group(); for (const p of o.parts) g.add(this.mesh(p, PROP_MATS, pc)); S.add(g); this.objects[o.id] = g; }
    this.at = i;
  }
  draw(t) {
    if (!this.plan) return; const s = stateAt(this.plan, Math.min(t, this.plan.duration - 1e-3)); const cut = s.sceneIndex !== this.at; if (cut) this.build(s.sceneIndex);
    // Shadows are redrawn on every second frame while playing: half the work for a phone, and nobody sees it.
    this.odd = !this.odd; if (cut || this.odd || Math.abs(t - this.last) > 0.05) this.r.shadowMap.needsUpdate = true; this.last = t;
    for (const p of s.people) { const { nodes, props } = this.people[p.id], root = nodes.root.g; root.visible = !p.hidden; root.position.set(p.x, (p.ps.pos.root?.[1] || 0) * p.size, p.z); root.scale.setScalar(p.size); root.rotation.set(0, p.yaw, 0); for (const [k, q] of Object.entries(p.ps.q)) nodes[k].g.quaternion.set(...q); for (const [k, v] of Object.entries(p.ps.pos)) if (k !== 'root') { const { g, rest } = nodes[k]; OFFSET.test(k) ? g.position.set(rest[0] + v[0], rest[1] + v[1], rest[2] + v[2]) : g.position.set(...v); } for (const [k, on] of Object.entries(p.ps.vis)) nodes[k].g.visible = on; for (const k of ['mouth', 'skirt']) nodes[k]?.g.children.forEach((o) => { const D = o.morphTargetDictionary; if (D) for (const [m, i] of Object.entries(D)) o.morphTargetInfluences[i] = p.ps.morph[m] || 0; }); for (const [k, g] of Object.entries(props)) g.visible = k === p.prop; nodes.propR.g.scale.setScalar(p.propScale || 1); }
    for (const o of s.objects) { const g = this.objects[o.id]; g.visible = !o.hidden; g.position.set(...o.pos); g.quaternion.set(...o.quat); g.scale.setScalar(o.scale); }
    if (this.weather) this.weather.position.y = -((s.t * this.wx.speed) % this.wx.height); const c = s.camera; this.camera.position.set(...c.pos); this.camera.quaternion.set(...c.quat); if (this.camera.fov !== c.fov) { this.camera.fov = c.fov; this.camera.updateProjectionMatrix(); } this.r.render(this.scene, this.camera); return s;
  }
}
