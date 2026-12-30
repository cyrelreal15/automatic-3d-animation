// Plays a shot exported from Blender on the phone's own graphics chip.
import * as THREE from 'three';
import {OrbitControls} from '../vendor/addons/controls/OrbitControls.js';
import {GLTFLoader} from '../vendor/addons/loaders/GLTFLoader.js';

export function viewer(canvas, onTime, say) {
  const gl = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'low-power'});
  let ratio = Math.min(devicePixelRatio, 1.75), scene, film, mixer, clip, on = true, free = false, id, last = performance.now(), slow = 0, W = 0;
  gl.toneMapping = THREE.AgXToneMapping;
  gl.toneMappingExposure = 1.15;
  gl.shadowMap.enabled = true;
  const eye = new THREE.PerspectiveCamera(45, 1, .05, 600), hand = new OrbitControls(eye, canvas);
  hand.enabled = false;
  const size = () => { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || w * ratio === W) return; W = w * ratio; gl.setPixelRatio(ratio); gl.setSize(w, h, false); for (const c of [eye, film]) if (c) { const wide = w / h, a = c.userData.a ||= c.aspect, f = c.userData.f ||= c.fov; c.fov = c === film && wide < a ? 2 * Math.atan(Math.tan(f * Math.PI / 360) * a / wide) * 180 / Math.PI : f; c.aspect = wide; c.updateProjectionMatrix(); } };
  const seen = new ResizeObserver(() => { W = 0; size(); });
  seen.observe(canvas);
  function frame(now) {
    id = requestAnimationFrame(frame);
    const dt = Math.min(.1, (now - last) / 1000);
    last = now;
    if (!scene || document.hidden) return;
    if (on) { mixer.update(dt); onTime((mixer.time % clip.duration) / clip.duration); }
    if (free) hand.update();
    gl.render(scene, free ? eye : film);
    slow = dt > .045 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && ratio > .8) { ratio = Math.max(.8, ratio - .3); slow = 0; W = 0; size(); }      // keep older phones smooth
  }
  function drop() { scene?.traverse(o => { o.geometry?.dispose(); for (const m of [o.material].flat()) m?.dispose(); }); scene = null; }
  return {
    async open(url) {
      say('Loading the 3D scene…');
      let g;
      try { g = await new GLTFLoader().loadAsync(url); } catch { say('This preview could not be loaded. Check your connection and try again.'); return; }
      drop();
      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x8fa6bd);
      scene.add(g.scene, new THREE.HemisphereLight(0xeaf2ff, 0x6b5d50, 1.7));
      film = g.cameras[0];
      const sun = new THREE.DirectionalLight(0xfff0dd, 2.1);
      g.scene.updateMatrixWorld(true);
      g.scene.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = o.isSkinnedMesh; o.receiveShadow = true; } });
      mixer = new THREE.AnimationMixer(g.scene);
      clip = {duration: Math.max(.1, ...g.animations.map(a => a.duration))};
      for (const a of g.animations) mixer.clipAction(a).play();
      mixer.update(0);
      const p = film.getWorldPosition(new THREE.Vector3()), d = film.getWorldDirection(new THREE.Vector3());
      hand.target.copy(p).addScaledVector(d, 3);
      eye.position.copy(p);
      sun.position.copy(p).add(new THREE.Vector3(-2, 5, 1));
      sun.target.position.copy(hand.target);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      Object.assign(sun.shadow.camera, {left: -4, right: 4, top: 4, bottom: -4, far: 30});
      sun.shadow.bias = -.002;
      scene.add(sun, sun.target);
      W = 0; size();
      say(`${clip.duration.toFixed(1)} seconds. Drag after pressing "Look around".`);
      canvas.dataset.ready = '1';
    },
    toggle: () => on = !on,
    seek(t) { if (mixer) { mixer.setTime(t * clip.duration * .999); } },
    free() { free = !free; hand.enabled = free; return free; },
    stop() { cancelAnimationFrame(id); seen.disconnect(); drop(); hand.dispose(); gl.dispose(); },
    start: id = requestAnimationFrame(frame)
  };
}
