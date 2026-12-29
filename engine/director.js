// Turns a parsed story into a timed plan, and any moment of that plan into positions, poses and a camera.
import { parseStory, slug } from './story.js';
import { makeLook } from './look.js';
import { ACTIONS, pose, speechShape } from './motion.js';
import { hash, rng, lerp, lerpV, smooth, clamp, wobble, lookAt, add, sub, len, norm, euler } from './math.js';
import { BODY } from './character.js';
const { sin, cos, atan2, tan, PI, abs, max, min } = Math;
export const FPS = 30;
export const SIZES = { vertical: [1080, 1920], wide: [1920, 1080], square: [1080, 1080] };
export const speechTime = (t) => { const syl = (t.toLowerCase().normalize('NFD').match(/[aeiou]/g) || []).length, pause = (t.match(/[,;:–—-]/g) || []).length * 0.16 + (t.match(/[.!?…]/g) || []).length * 0.28; return max(1.1, syl * 0.158 + pause + 0.25); };
const STRONG = /cry|angry|shocked|scared/;

// voices: { "01": { dur, env } } for lines that already have a recording.
export function planStory(src, voices = {}) {
  const st = typeof src === 'string' ? parseStory(src) : src, looks = {}, seedBase = slug(st.title);
  for (const [n, d] of Object.entries(st.cast)) looks[n] = makeLook(n, d);
  const plan = { version: 1, title: st.title, slug: seedBase, format: st.format, size: SIZES[st.format], fps: FPS, captions: st.captions, music: st.music, warnings: st.warnings, mode: st.mode, looks, scenes: [], shots: [], lines: [] };
  let t = 0; const moods = {};
  st.scenes.forEach((sc, si) => {
    const r = rng(`${seedBase}|${si}`), present = []; const see = (n) => { if (n && looks[n] && !present.includes(n)) present.push(n); };
    for (const l of sc.lines) { for (const c of l.cues) { see(c.who); see(c.to); } if (l.who !== 'NARRATOR') see(l.who); }
    if (!present.length) see(Object.keys(looks)[0]); if (present.length > 6) { plan.warnings.push(`Scene ${si + 1} has ${present.length} people; six fit well.`); present.length = 6; }
    const acts = sc.lines.flatMap((l) => l.cues), did = (n, re) => acts.some((c) => c.who === n && re.test(c.act || ''));
    const bedder = present.find((n) => did(n, /^(lie|sleep|wake)$/)), seats = [], spots = {}, tall = st.format !== 'wide', gap = tall ? 0.78 : 0.95;
    // Give everyone a place to stand: conversation partners side by side, more people in a gentle arc.
    const row = present.filter((n) => n !== bedder); row.forEach((n, i) => { const k = i - (row.length - 1) / 2, two = row.length > 3 && tall; const x = two ? (((i % 3) - 1) * 0.72 + (i > 2 ? 0.36 : 0)) : k * gap; spots[n] = { x, z: (two && i > 2 ? -0.72 : 0) - (two ? 0 : 0.1 * k * k), yaw: row.length === 1 ? 0.18 * (si % 2 ? 1 : -1) : clamp(-k * 0.62, -0.75, 0.75) }; });
    if (bedder) { spots[bedder] = { x: 0.12, z: -0.25, yaw: PI / 2, bed: 1 }; seats.push(['bed', 0, -0.25]); row.forEach((n, i) => { const k = i - (row.length - 1) / 2; spots[n] = { x: 0.62 + k * 0.62, z: -1.12, yaw: -0.4 }; }); }
    for (const n of row) { if (did(n, /^(sit|eat|drive|write)$/) && !(did(n, /^eat$/) && !did(n, /^sit$/) && did(n, /walk|run|stand/))) { spots[n].chair = 1; seats.push([bedder ? 'stool' : 'chair', spots[n].x, spots[n].z]); } if (did(n, /^climb$/)) { spots[n].z = -0.55; spots[n].yaw = PI; seats.push(['ladder', spots[n].x, -0.82]); } }
    const S = { place: sc.place, time: sc.time, seed: `${seedBase}-${sc.place}`, seats, start: t, people: {}, extras: [] };
    const starts = {}; for (const n of present) { const c = acts.find((q) => q.who === n && (q.act || q.enter)), l0 = sc.lines[0].cues.some((q) => q.who === n && q.enter); const late = c?.enter; const sit = spots[n].chair && (c?.act === 'sit' || c?.act === 'eat' || c?.act === 'drive' || c?.act === 'write'); starts[n] = late; S.people[n] = { spot: spots[n], beats: [{ start: t - 5, act: sit || spots[n].chair ? 'sit' : n === bedder ? (c?.act === 'lie' ? 'lie' : 'sleep') : 'stand', emo: sc.mood || (/sad|tired|worried|love|proud|hopeful/.test(moods[n]) ? moods[n] : 'neutral'), posture: spots[n].chair ? 'sit' : n === bedder ? 'lie' : null, prop: null, off: late ? 1 : 0 }], talk: [] }; void l0; void sit; }
    const busy = { market: 4, church: 4, airport: 3, school: 2, city: 2 }[sc.place] || 0, nx = sc.crowd ? max(5, busy) : busy;
    for (let i = 0; i < nx; i++) { const side = i % 2 ? 1 : -1, x = side * (row.length > 2 ? 1.45 : 1.15) + side * Math.floor(i / 2) * 0.72, kid = sc.place === 'school'; S.extras.push({ name: `extra ${sc.place} ${i} ${seedBase}`, desc: kid ? `${i % 2 ? 'boy' : 'girl'} uniform` : sc.place === 'church' ? `${i % 2 ? 'man barong' : 'woman dress'}` : i % 2 ? 'man' : 'woman', x, z: -1.45 - 0.35 * r(), yaw: -side * (0.35 + 0.5 * r()), act: sc.place === 'church' ? 'pray' : ['talk', 'stand', 'hold', 'talk'][i % 4], prop: sc.place === 'market' && i % 2 === 0 ? 'bag' : null }); }
    let lastCam = '', lastWho = null, speakersSeen = 0;
    sc.lines.forEach((l, li) => {
      const v = l.id && voices[l.id], speak = l.text ? (v ? v.dur : speechTime(l.text)) : 0, movers = l.cues.filter((c) => c.enter || c.leave || ACTIONS[c.act]?.move);
      let dur = l.text ? speak + 0.38 : l.secs || 2.4; if (movers.length) dur = max(dur, movers.some((c) => c.act === 'run') ? 2.0 : 2.7); if (l.cues.some((c) => /wake|mano|hug/.test(c.act || ''))) dur = max(dur, 2.9); if (l.secs) dur = max(dur, l.secs);
      dur = Math.round(dur * FPS) / FPS; const t0 = t, t1 = t + dur, voiceAt = t0 + 0.12;
      if (l.text) { const L = { id: l.id, who: l.who, text: l.text, start: voiceAt, end: voiceAt + speak, scene: si, emo: l.cues[0]?.emo || null, voiced: !!v }; plan.lines.push(L); if (l.who !== 'NARRATOR') S.people[l.who]?.talk.push({ start: voiceAt, end: voiceAt + speak, text: l.text, env: v?.env || null }); }
      const now = (n) => S.people[n].beats[S.people[n].beats.length - 1];
      for (const n of present) { const was = now(n); if (was.once && was.end <= t0 + 1e-6) S.people[n].beats.push({ ...was, act: was.posture === 'sit' ? 'sit' : was.posture ? was.act : 'stand', once: 0, moving: 0, leave: 0, off: was.leave ? 1 : was.off, start: t0, path: null, with: null, soft: 0, track: 0 }); }
      for (const c of l.cues) { const P = S.people[c.who]; if (!P) continue; const was = now(c.who); if (!c.act && !c.prop && !c.enter && !c.leave && !c.drop && was.with && was.start === t0) { if (c.emo) was.emo = c.emo; continue; } let A = c.act || (c.prop ? 'hold' : l.who === c.who ? 'talk' : /^(sit|lie|sleep)$/.test(was.act) ? was.act : 'stand'); if (c.leave || c.enter) A = c.act === 'run' ? 'run' : 'walk';
        const D = ACTIONS[A] || {}, po = D.posture || (A === 'stand' || D.move || /jump|dance|cheer/.test(A) ? null : was.posture), prop = c.drop ? null : D.prop || c.prop || (/hug|clap|pray|cover|cheer|climb|swim/.test(A) ? null : was.prop), b = { start: t0, end: t1, act: A, emo: c.emo || (l.who === c.who || D.pair ? was.emo : was.emo), posture: po, prop, to: c.to, once: !D.posture || A === 'wake', off: 0 };
        if (A === 'wake') { b.once = 0; } if (c.emo) moods[c.who] = c.emo; if (c.act === 'eat' && !prop && P.spot.chair) b.prop = 'plate';
        if (D.move || c.enter || c.leave) { const side = P.spot.x >= 0 ? 1 : -1, sp = A === 'run' ? 2.5 : 1.12, room = min(dur - 0.45, 3.2), dist = min(sp * room, 3.4); b.moving = A; if (c.enter || was.off) { b.path = [[P.spot.x + side * dist, P.spot.z + 0.12], [P.spot.x, P.spot.z]]; b.enter = 1; } else if (c.leave) { b.path = [[P.spot.x, P.spot.z], [P.spot.x + side * dist, P.spot.z + 0.12]]; b.leave = 1; } else { const long = sp * dur; b.path = [[-side * long / 2, 0.55], [side * long / 2, 0.55]]; b.track = 1; } b.t1 = b.track ? dur : dist / sp; }
        if (D.pair) { const o = c.to && S.people[c.to] ? c.to : present.find((n) => n !== c.who && !now(n).off); if (o) { b.with = o; const q = now(o); if (A !== 'mano') S.people[o].beats.push({ ...b, with: c.who, emo: l.cues.find((z) => z.who === o)?.emo || q.emo, prop: null, posture: q.posture }); else S.people[o].beats.push({ ...q, start: t0, end: t1, act: 'reach', once: 1, with: c.who, soft: 1 }); } }
        P.beats.push(b); P.off = 0;
      }
      // ---- camera ----
      const main = (l.who !== 'NARRATOR' && l.who) || l.cues[0]?.who || lastWho || present[0], beat = now(main), emo = beat.emo; let cam = l.cam, move = l.move; const count = present.filter((n) => !now(n).off).length;
      if (!cam) { if (l.cues.some((c) => ACTIONS[c.act]?.pair)) cam = 'two'; else if (movers.length || /jump|dance|climb|fall|swim|sweep|cheer|wake/.test(beat.act)) cam = 'wide'; else if (li === 0) cam = count > 1 || !l.text ? 'wide' : 'medium'; else if (STRONG.test(emo) && lastCam !== 'close') cam = 'close'; else if (main !== lastWho) cam = count > 1 && ++speakersSeen % 4 === 2 ? 'over' : r() < 0.5 ? 'medium' : 'close'; else cam = { close: 'medium', medium: 'close', wide: 'medium', two: 'close', over: 'close' }[lastCam] || 'medium'; }
      if (cam === lastCam && main === lastWho && !l.cam) cam = cam === 'close' ? 'medium' : cam === 'medium' ? 'close' : cam;
      if (beat.track && !l.cam) cam = 'medium'; if (!move) move = STRONG.test(emo) && cam === 'close' ? 'push' : beat.track ? 'follow' : ['push', 'orbit', 'pan', 'pull'][Math.floor(r() * 4)];
      if (l.cues.some((c) => c.leave && c.who === main) && /close|medium/.test(cam)) { const stay = l.cues.find((c) => !c.leave && c.who !== main && S.people[c.who])?.who; if (stay) { plan.shots.push({ scene: si, start: t0, end: t1, main: stay, other: main, cam, move, side: 1, group: present.filter((n) => !now(n).off), line: l.id || null }); lastCam = cam; lastWho = stay; t = t1; return; } if (!l.cam) cam = 'wide'; }
      const other = beat.with || l.cues[0]?.to || present.find((n) => n !== main && !now(n).off); if (cam === 'over' && !other) cam = 'medium';
      const shot = { scene: si, start: t0, end: t1, main, other: other || null, cam, move, side: r() < 0.5 ? -1 : 1, group: present.filter((n) => !now(n).off), line: l.id || null };
      // A long line gets a second angle, so the picture never sits still for long.
      if (dur > 5.2 && cam !== 'two' && !movers.length) { const mid = Math.round((t0 + dur * 0.52) * FPS) / FPS; plan.shots.push({ ...shot, end: mid }, { ...shot, start: mid, cam: cam === 'close' ? 'medium' : 'close', move: 'push', side: -shot.side }); } else plan.shots.push(shot);
      lastCam = plan.shots.at(-1).cam; lastWho = main; t = t1;
    });
    S.end = t; plan.scenes.push(S);
  });
  plan.duration = t; plan.frames = Math.round(t * FPS);
  if (!plan.music) { const e = plan.lines.map((l) => l.emo).filter(Boolean), c = (re) => e.filter((x) => re.test(x)).length; plan.music = c(/sad|cry|tired|worried/) >= max(1, c(/happy|laugh|proud/)) ? 'sad' : c(/scared|angry|shocked/) > c(/happy|laugh/) ? 'tense' : c(/happy|laugh|proud/) ? 'happy' : 'calm'; }
  plan.voicesMissing = plan.lines.filter((l) => !l.voiced).map((l) => l.id);
  return plan;
}

export const personId = (n) => 'p' + hash(n).toString(36);
export function castOf(plan, si) { const s = plan.scenes[si]; return [...Object.keys(s.people).map((n) => ({ name: n, id: personId(n), look: plan.looks[n] })), ...s.extras.map((e) => ({ name: e.name, id: personId(e.name), look: makeLook(e.name, e.desc), extra: e }))]; }
export function propsOf(plan, si) { const s = plan.scenes[si], out = {}; for (const [n, p] of Object.entries(s.people)) out[personId(n)] = [...new Set(p.beats.map((b) => b.prop).filter(Boolean))]; for (const e of s.extras) out[personId(e.name)] = e.prop ? [e.prop] : []; return out; }

function place(P, b, t, S) { // where someone is, and which way they face
  const sp = P.spot; let x = sp.x, z = sp.z, yaw = sp.yaw, dist = 0, off = b.off, walking = 0;
  if (b.path) { const u = clamp((t - b.start) / b.t1), [p, q] = b.path, L = Math.hypot(q[0] - p[0], q[1] - p[1]); x = lerp(p[0], q[0], u); z = lerp(p[1], q[1], u); dist = u * L; const dir = atan2(q[0] - p[0], q[1] - p[1]); const turn = b.enter ? smooth((t - b.start - b.t1 + 0.3) / 0.5) : b.leave ? 1 - smooth((t - b.start) / 0.35) : 0, f = clamp(dir, -1.18, 1.18); yaw = lerp(f, sp.yaw, turn); walking = u < 1 ? 1 : 0; }
  if (b.with && S.people[b.with] && !b.soft) { const o = S.people[b.with].spot, k = smooth((t - b.start) / 0.5), d = b.act === 'hug' ? 0.19 : b.act === 'mano' ? 0.33 : 0.27, side = sp.x <= o.x ? -1 : 1, mx = (sp.x + o.x) / 2; if (!sp.chair && !sp.bed) { x = lerp(sp.x, (o.chair || o.bed ? o.x + side * 0.55 : mx + side * d), k); z = lerp(sp.z, o.chair || o.bed ? o.z + 0.25 : (sp.z + o.z) / 2, k); } yaw = lerp(sp.yaw, sp.bed ? sp.yaw : -side * (b.act === 'hug' ? 1.25 : 1.2), k); }
  else if (b.soft) { const o = S.people[b.with].spot; yaw = lerp(sp.yaw, (sp.x <= o.x ? 1 : -1) * 1.0, smooth((t - b.start) / 0.5)); }
  return { x, z, yaw, dist, off, walking };
}
const beatAt = (beats, t) => { let i = beats.length - 1; while (i > 0 && beats[i].start > t + 1e-6) i--; return i; };
const meta = new Map();
const info = (n, look) => { let m = meta.get(n); if (!m || m.look !== look) { m = { look, size: look.size, seed: hash(n) % 97, big: look.kid ? 1.28 : look.teen ? 1.1 : 1, seat: 0.42 }; meta.set(n, m); } return m; };
export const headHeight = (look) => (BODY.hip + BODY.spine + BODY.chest + BODY.neck + 0.02 + 0.265 * (look.kid ? 1.28 : look.teen ? 1.1 : 1)) * look.size;

export function stateAt(plan, t) {
  const si = max(0, plan.scenes.findIndex((s) => t < s.end - 1e-6)) , sIdx = t >= plan.duration - 1e-6 ? plan.scenes.length - 1 : si, S = plan.scenes[sIdx], shot = plan.shots.find((s) => t < s.end - 1e-6) || plan.shots.at(-1), people = [], where = {};
  for (const [n, P] of Object.entries(S.people)) { const i = beatAt(P.beats, t); const b = P.beats[i], w = place(P, b, t, S), last = P.beats.slice(0, i).findLast((q) => q.start < b.start - 1e-6), k = smooth((t - b.start) / 0.5); if (last && k < 1 && !b.path && !last.off && !last.leave) { const v = place(P, last, b.start, S); w.x = lerp(v.x, w.x, k); w.z = lerp(v.z, w.z, k); if (!b.with) w.yaw = lerp(v.yaw, w.yaw, k); } where[n] = { ...w, i }; }
  const talker = Object.entries(S.people).find(([, P]) => P.talk.some((k) => t >= k.start && t <= k.end))?.[0];
  for (const [n, P] of Object.entries(S.people)) {
    const w = where[n], b = P.beats[w.i], prev = P.beats.slice(0, w.i).findLast((q) => q.start < b.start - 1e-6), L = plan.looks[n], c = info(n, L), k = P.talk.find((q) => t >= q.start - 0.02 && t <= q.end + 0.05);
    const beat = { ...b, talking: !!k, mouth: k ? speechShape(k.text, t - k.start, k.end - k.start, k.env) : [0, 0], dist: w.dist, moving: w.walking ? b.moving : 0, energy: /angry|laugh|shocked/.test(b.emo) ? 1.1 : /sad|cry|tired/.test(b.emo) ? 0.45 : 0.8 };
    if (b.path && !w.walking) beat.act = k ? 'talk' : 'stand';
    // Look at whoever is speaking, or at the person being spoken to.
    const tgt = b.with || (k ? b.to || shot.other : talker !== n ? talker : null); if (tgt && where[tgt] && tgt !== n && !where[tgt].off && !beat.moving) { const o = where[tgt], a = atan2(o.x - w.x, o.z - w.z + 0.25); let d = a - w.yaw; d = atan2(sin(d), cos(d)); const kk = smooth((t - (b.start)) / 0.5), lim = b.posture === 'lie' ? 0.5 : 0.75; if (abs(d) < 2.2) { beat.lookYaw = clamp(d * 0.6, -lim, lim) * kk; beat.gazeX = clamp(d * 0.4, -0.35, 0.35) * kk; } const dy = headHeight(plan.looks[tgt]) * (S.people[tgt].spot.chair ? 0.8 : 1) - headHeight(L) * (P.spot.chair ? 0.8 : 1); beat.lookPitch = clamp(-dy * 0.4, -0.3, 0.3) * kk; }
    const ps = pose(c, beat, prev && { ...prev, moving: 0, act: prev.path ? 'stand' : prev.act, dist: 0 }, t);
    people.push({ id: personId(n), name: n, x: w.x, z: w.z, yaw: w.yaw, size: L.size, hidden: !!w.off, prop: b.prop, ps });
  }
  for (const e of S.extras) { const L = makeLook(e.name, e.desc), c = info(e.name, L); people.push({ id: personId(e.name), name: e.name, x: e.x, z: e.z, yaw: e.yaw, size: L.size, hidden: false, prop: e.prop, extra: 1, ps: pose({ ...c }, { start: 0, act: e.act, emo: hash(e.name) % 2 ? 'happy' : 'neutral', prop: e.prop, talking: e.act === 'talk', energy: 0.7, mouth: e.act === 'talk' && !talker ? speechShape('kamusta na po kayo ngayon', t % 3, 3) : [0, 0] }, null, t) }); }
  return { t, sceneIndex: sIdx, scene: S, shot, people, camera: camera(plan, S, shot, where, t) };
}

function camera(plan, S, sh, where, t) {
  const [W, H] = plan.size, asp = W / H, u = clamp((t - sh.start) / max(0.1, sh.end - sh.start)), m = where[sh.main] || Object.values(where)[0], L = plan.looks[sh.main], P = S.people[sh.main], b = P.beats[m.i], tall = asp < 0.8;
  const low = (Q, look, act) => { const p = Q.posture; return p === 'sit' ? headHeight(look) - (BODY.hip * look.size - 0.42 - 0.09 * look.size) : p === 'lie' ? (act === 'wake' ? 1.08 * look.size + 0.1 : 0.72) : p === 'kneel' ? headHeight(look) - 0.33 * look.size : p === 'floor' ? headHeight(look) - 0.58 * look.size : p === 'swim' ? 0.62 : headHeight(look); };
  let hy = low(b, L, b.act), hx = m.x, hz = m.z; if (b.posture === 'lie' && b.act !== 'wake') hx = m.x - 0.92 * L.size; if (b.act === 'climb') hy += 0.6 * 1.1 * (t - b.start) * L.size;
  if (b.path && !b.track) { hx = lerp(hx, P.spot.x, b.leave ? 0.2 : 0.75); }
  const o = sh.other && where[sh.other], oh = o ? low(S.people[sh.other].beats[o.i], plan.looks[sh.other], '') : hy, big = L.kid ? 1.1 : 1;
  let tx, ty, tz, h, az = 0, el = 0.05, fov = 28, fit = 0;
  const face = b.posture === 'lie' || b.act === 'climb' ? (b.act === 'climb' ? 0.55 * sh.side : 0.1) : clamp(m.yaw * 0.8, -0.62, 0.62);
  switch (sh.cam) {
    case 'close': [tx, ty, tz, h, az, fov] = [hx, hy - 0.06, hz, 0.95 * big, face, 22]; break;
    case 'over': case 'two': { if (o) { if (sh.cam === 'over') { const s = Math.sign(hx - o.x) || 1; [tx, ty, tz, h, az, el, fov] = [hx - s * 0.12, hy - 0.1, hz, 1.25, -s * (tall ? 0.42 : 0.72), 0.06, 26]; break; } const span = abs(hx - o.x) + 0.72; [tx, ty, tz] = [(hx + o.x) / 2, (max(hy, oh) + min(hy, oh)) / 2 - 0.22, (hz + o.z) / 2]; h = max(1.35, abs(hy - oh) + 1.15); fit = span; az = 0.14 * sh.side; break; } }
    // falls through when nobody else is there
    case 'medium': [tx, ty, tz, h, az, fov] = [hx, hy - 0.27, hz, 1.42, face * 0.85, 26]; break;
    case 'low': [tx, ty, tz, h, az, el] = [hx, hy - 0.22, hz, 1.45, face * 0.7, -0.24]; break;
    case 'high': [tx, ty, tz, h, az, el] = [hx, hy - 0.5, hz, 2.2, face * 0.5, 0.55]; break;
    default: { const g = sh.group.map((n) => [where[n], n]).filter(([w]) => w && !w.off).map(([w, n]) => (S.people[n].beats[w.i].path ? { x: S.people[n].spot.x } : w)), xs = g.length ? g.map((w) => w.x) : [hx], a = min(...xs), z2 = max(...xs); [tx, ty, tz, h, az, el, fov] = [(a + z2) / 2, 0.92, -0.1, 2.35, 0.1 * sh.side, 0.07, 30]; fit = z2 - a + 0.95; if (S.people[sh.main].spot.bed || Object.values(S.people).some((p) => p.spot.bed)) { fit = max(fit, 2.3); tx = 0; ty = 0.85; } if (b.track) { tx = hx; tz = hz; fit = 0; h = 2.5; } if (b.act === 'climb') ty = hy - 0.7; }
  }
  if (fit) h = max(h, fit / asp * 0.98); if (sh.cam === 'close' && tall) h = max(h, 0.6 / asp); if (sh.cam === 'medium' && tall) h = max(h, 0.88 / asp);
  if (tall) ty -= h * (sh.cam === 'wide' ? 0.03 : 0.075); // keeps faces above the captions
  let d = h / 2 / tan((fov * PI) / 360); const e = smooth(u) * 0.5 + u * 0.5;
  if (sh.move === 'push') d *= lerp(1.05, 0.9, e); if (sh.move === 'pull') d *= lerp(0.92, 1.07, e); if (sh.move === 'orbit') az += sh.side * lerp(-0.1, 0.1, e); if (sh.move === 'pan') tx += sh.side * lerp(-0.05, 0.05, e) * h; if (sh.move === 'handheld') { tx += 0.012 * h * wobble(t * 2.2, 1); ty += 0.012 * h * wobble(t * 2.6, 5); }
  if (b.track) { az = -Math.sign(b.path[1][0] - b.path[0][0]) * 0.5 * -1; }
  const target = [tx, ty, tz], pos = add(target, [sin(az) * cos(el) * d, sin(el) * d, cos(az) * cos(el) * d]); pos[1] = max(0.25, pos[1]);
  if (S.water && pos[1] < 0.75) pos[1] = 0.75;
  return { pos, quat: lookAt(pos, target), fov, focus: len(sub(pos, [hx, hy, hz])), blur: { close: 1, medium: 0.7, over: 0.8, two: 0.45 }[sh.cam] || 0.12 };
}
