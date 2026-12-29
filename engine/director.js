// Turns a parsed story into a timed plan, and any moment of that plan into positions, poses and a camera.
import { parseStory, slug } from './story.js';
import { makeLook } from './look.js';
import { ACTIONS, pose, gripOf, GRIP, typing } from './motion.js';
import { track, mouthAt } from './viseme.js';
import { TABLE, DESK, DOOR, inFront, underside, clearance, restTilt, objectAt, holderAt, doorAngle, doorHandle, toBody, HEAVY, G } from './objects.js';
import { qy, qrot, hash, rng, lerp, lerpV, smooth, ease, clamp, wobble, lookAt, add, sub, len, norm, euler } from './math.js';
import { BODY } from './character.js';
const { sin, cos, atan2, tan, PI, abs, max, min } = Math;
export const FPS = 30;
export const SIZES = { vertical: [1080, 1920], wide: [1920, 1080], square: [1080, 1080] };
export const speechTime = (t) => { const syl = (t.toLowerCase().normalize('NFD').match(/[aeiou]/g) || []).length, pause = (t.match(/[,;:–—-]/g) || []).length * 0.16 + (t.match(/[.!?…]/g) || []).length * 0.28; return max(1.1, syl * 0.158 + pause + 0.25); };
const STRONG = /cry|angry|shocked|scared|frustrated/;
const EVENTS = { pickup: 1.9, putdown: 1.9, drop: 2.0, give: 2.3, throw: 2.6, handshake: 2.6, opendoor: 2.7, closedoor: 2.7, knock: 2.0, drink: 3.0, type: 2.4 };
const CONTACT = { pickup: 0.8, putdown: 0.8, drop: 0.5, give: 0.95, throw: 0.95, handshake: 0.8, opendoor: 0.8, closedoor: 0.8, knock: 0.6 }; // seconds from the start of the action to the touch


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
    const bedder = present.find((n) => did(n, /^(lie|sleep|wake)$/)), seats = [], spots = {}, tall = st.format !== 'wide', gap = acts.some((c) => c.act === 'throw') ? 1.5 : tall ? 0.78 : 0.95;
    // Give everyone a place to stand: conversation partners side by side, more people in a gentle arc.
    const row = present.filter((n) => n !== bedder); row.forEach((n, i) => { const k = i - (row.length - 1) / 2, two = row.length > 3 && tall; const x = two ? (((i % 3) - 1) * 0.72 + (i > 2 ? 0.36 : 0)) : k * gap; spots[n] = { x, z: (two && i > 2 ? -0.72 : 0) - (two ? 0 : 0.1 * k * k), yaw: row.length === 1 ? 0.18 * (si % 2 ? 1 : -1) : clamp(-k * 0.62, -0.75, 0.75) }; });
    if (bedder) { spots[bedder] = { x: 0.12, z: -0.25, yaw: PI / 2, bed: 1 }; seats.push(['bed', 0, -0.25]); row.forEach((n, i) => { const k = i - (row.length - 1) / 2; spots[n] = { x: 0.62 + k * 0.62, z: -1.12, yaw: -0.4 }; }); }
    const visitor = row.find((n) => did(n, /^(opendoor|closedoor|knock)$/)); let door = null; if (visitor) { const sp = spots[visitor], h = inFront({ x: sp.x, z: sp.z - 0.4 }, 2.7, [-0.12 * looks[visitor].size, 0, 0.41 * looks[visitor].size]); sp.z -= 0.4; door = { x: h[0] - DOOR.handle[0], z: h[2] - DOOR.handle[2], open: acts.find((c) => /^(opendoor|closedoor)$/.test(c.act || ''))?.act === 'closedoor' ? (looks[visitor].size < 0.8 ? 0.05 : 0.25) : 0, moves: [] }; seats.push(['door', door.x, door.z]); }
    for (const n of row) { if (did(n, /^(sit|eat|drive|write|type)$/) && !(did(n, /^eat$/) && !did(n, /^sit$/) && did(n, /walk|run|stand/))) { spots[n].chair = 1; seats.push([bedder ? 'stool' : 'chair', spots[n].x, spots[n].z]); } if (did(n, /^climb$/)) { spots[n].z = -0.55; spots[n].yaw = PI; seats.push(['ladder', spots[n].x, -0.82]); }
      if (did(n, /^type$/)) { spots[n].yaw = 0; seats.push(['desk', spots[n].x, spots[n].z + 0.5]); }
      if (did(n, /^(pickup|putdown)$/) && !did(n, /^type$/)) { const k = 0.35 + 0.65 * looks[n].size, c = inFront(spots[n], spots[n].yaw, [-0.36 * k, 0, 0.31 * k]); spots[n].table = [c[0], c[2]]; seats.push(['sidetable', c[0], c[2]]); } }
    const S = { place: sc.place, time: sc.time, seed: `${seedBase}-${sc.place}`, seats, start: t, people: {}, extras: [], objects: [], door };
    const starts = {}; for (const n of present) { const c = acts.find((q) => q.who === n && (q.act || q.enter)), l0 = sc.lines[0].cues.some((q) => q.who === n && q.enter); const late = c?.enter; const sit = spots[n].chair && (c?.act === 'sit' || c?.act === 'eat' || c?.act === 'drive' || c?.act === 'write' || c?.act === 'type'); starts[n] = late; S.people[n] = { spot: spots[n], beats: [{ start: t - 5, act: sit || spots[n].chair ? 'sit' : n === bedder ? (c?.act === 'lie' ? 'lie' : 'sleep') : 'stand', emo: sc.mood || (/sad|tired|worried|love|proud|hopeful/.test(moods[n]) ? moods[n] : 'neutral'), posture: spots[n].chair ? 'sit' : n === bedder ? 'lie' : null, prop: null, off: late ? 1 : 0 }], talk: [] }; void l0; void sit; }
    const busy = { market: 4, church: 4, airport: 3, school: 2, city: 2 }[sc.place] || 0, nx = sc.crowd ? max(5, busy) : busy;
    for (let i = 0; i < nx; i++) { const side = i % 2 ? 1 : -1, x = side * (row.length > 2 ? 1.45 : 1.15) + side * Math.floor(i / 2) * 0.72, kid = sc.place === 'school'; S.extras.push({ name: `extra ${sc.place} ${i} ${seedBase}`, desc: kid ? `${i % 2 ? 'boy' : 'girl'} uniform` : sc.place === 'church' ? `${i % 2 ? 'man barong' : 'woman dress'}` : i % 2 ? 'man' : 'woman', x, z: -1.45 - 0.35 * r(), yaw: -side * (0.35 + 0.5 * r()), act: sc.place === 'church' ? 'pray' : ['talk', 'stand', 'hold', 'talk'][i % 4], prop: sc.place === 'market' && i % 2 === 0 ? 'bag' : null }); }
    let lastCam = '', lastWho = null, speakersSeen = 0;
    sc.lines.forEach((l, li) => {
      const v = l.id && voices[l.id], speak = l.text ? (v ? v.dur : speechTime(l.text)) : 0, movers = l.cues.filter((c) => c.enter || c.leave || ACTIONS[c.act]?.move);
      let dur = l.text ? speak + 0.38 : l.secs || 2.4; if (movers.length) dur = max(dur, movers.some((c) => c.act === 'run') ? 2.0 : 2.7); if (l.cues.some((c) => /wake|mano|hug/.test(c.act || ''))) dur = max(dur, 2.9); if (l.secs) dur = max(dur, l.secs); for (const c of l.cues) if (EVENTS[c.act]) dur = max(dur, EVENTS[c.act]);
      dur = Math.round(dur * FPS) / FPS; const t0 = t, t1 = t + dur, voiceAt = t0 + 0.12;
      if (l.text) { const L = { id: l.id, who: l.who, text: l.text, start: voiceAt, end: voiceAt + speak, scene: si, emo: l.cues[0]?.emo || null, voiced: !!v }; plan.lines.push(L); if (l.who !== 'NARRATOR') S.people[l.who]?.talk.push({ start: voiceAt, end: voiceAt + speak, text: l.text, env: v?.env || null, ipa: v?.ipa || null }); }
      const now = (n) => S.people[n].beats[S.people[n].beats.length - 1];
      for (const n of present) { const was = now(n); if (was.once && was.end <= t0 + 1e-6) S.people[n].beats.push({ ...was, act: was.posture === 'sit' ? 'sit' : was.posture ? was.act : 'stand', once: 0, moving: 0, leave: 0, off: was.leave ? 1 : was.off, start: t0, path: null, with: null, soft: 0, track: 0, ev: null }); }
      for (const c of l.cues) { const P = S.people[c.who]; if (!P) continue; if (now(c.who).start === t0 && now(c.who).ev && !c.act && !c.prop) { if (c.emo) now(c.who).emo = c.emo; continue; } const was = now(c.who); if (!c.act && !c.prop && !c.enter && !c.leave && !c.drop && was.with && was.start === t0) { if (c.emo) was.emo = c.emo; continue; } let A = c.act || (c.prop ? 'hold' : l.who === c.who ? 'talk' : /^(sit|lie|sleep)$/.test(was.act) ? was.act : 'stand'); if (c.leave || c.enter) A = c.act === 'run' ? 'run' : 'walk';
        const D = ACTIONS[A] || {}, po = D.posture || (A === 'stand' || D.move || /jump|dance|cheer/.test(A) ? null : was.posture), prop = c.drop ? null : D.prop || c.prop || (/hug|clap|pray|cover|cheer|climb|swim/.test(A) ? null : was.prop), b = { start: t0, end: t1, act: A, emo: c.emo || (l.who === c.who || D.pair ? was.emo : was.emo), posture: po, prop, to: c.to, once: !D.posture || A === 'wake', off: 0 };
        if (A === 'wake') { b.once = 0; } if (c.emo) moods[c.who] = c.emo; if (c.act === 'eat' && !prop && P.spot.chair) b.prop = 'plate';
        if (D.move || c.enter || c.leave) { const side = P.spot.x >= 0 ? 1 : -1, sp = A === 'run' ? 2.5 : 1.12, room = min(dur - 0.45, 3.2), dist = min(sp * room, 3.4); b.moving = A; if (c.enter || was.off) { b.path = [[P.spot.x + side * dist, P.spot.z + 0.12], [P.spot.x, P.spot.z]]; b.enter = 1; } else if (c.leave) { b.path = [[P.spot.x, P.spot.z], [P.spot.x + side * dist, P.spot.z + 0.12]]; b.leave = 1; } else { const long = sp * dur; b.path = [[-side * long / 2, 0.55], [side * long / 2, 0.55]]; b.track = 1; } b.t1 = b.track ? dur : dist / sp; }
        if (D.pair) { const o = c.to && S.people[c.to] ? c.to : present.find((n) => n !== c.who && !now(n).off); if (o) { b.with = o; const q = now(o); if (A !== 'mano') S.people[o].beats.push({ ...b, with: c.who, emo: l.cues.find((z) => z.who === o)?.emo || q.emo, prop: null, posture: q.posture }); else S.people[o].beats.push({ ...q, start: t0, end: t1, act: 'reach', once: 1, with: c.who, soft: 1 }); } }
        P.beats.push(b); P.off = 0; if (D.ev) stageEvent(plan, S, l, c, b, was, { t0, t1, present, now });
      }
      // ---- camera ----
      const main = (l.who !== 'NARRATOR' && l.who) || l.cues[0]?.who || lastWho || present[0], beat = now(main), emo = beat.emo; let cam = l.cam, move = l.move; const count = present.filter((n) => !now(n).off).length;
      if (!cam) { if (l.cues.some((c) => ACTIONS[c.act]?.pair)) cam = 'two'; else if (l.cues.some((c) => c.act === 'give' && now(c.who).ev)) cam = 'two'; else if (l.cues.some((c) => /door|throw|knock|drop|type/.test(c.act || ''))) cam = 'wide'; else if (l.cues.some((c) => /pickup|putdown|drink/.test(c.act || ''))) cam = 'medium'; else if (movers.length || /jump|dance|climb|fall|swim|sweep|cheer|wake/.test(beat.act)) cam = 'wide'; else if (li === 0) cam = count > 1 || !l.text ? 'wide' : 'medium'; else if (STRONG.test(emo) && lastCam !== 'close') cam = 'close'; else if (main !== lastWho) cam = count > 1 && ++speakersSeen % 4 === 2 ? 'over' : r() < 0.5 ? 'medium' : 'close'; else cam = { close: 'medium', medium: 'close', wide: 'medium', two: 'close', over: 'close' }[lastCam] || 'medium'; }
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

/** Plans one touch: who meets which object, where and when. The object keeps its own history from then on. */
function stageEvent(plan, S, l, c, b, was, { t0, t1, present, now }) {
  const A = b.act, n = c.who, P = S.people[n], sp = P.spot, size = plan.looks[n].size, at = t0 + (CONTACT[A] || 0.8), held = (who) => { for (let i = S.objects.length - 1; i >= 0; i--) if (holderAt(S.objects[i], 1e9) === who) return S.objects[i]; return null; };
  const make = (prop, first) => { const o = { id: `o${S.objects.length}`, prop, size, parts: [first] }; S.objects.push(o); return o; };
  const partner = () => (c.to && S.people[c.to] && !now(c.to).off ? c.to : present.find((x) => x !== n && !now(x).off)), empty = (act) => { b.act = act; b.ev = null; b.prop = was.prop; };
  const spotOn = (prop) => { const used = S.objects.filter((o) => { const q = o.parts.at(-1); return q.kind === 'rest' && q.on === n; }).length, off = [[0, 0], [-0.09, 0.05], [0.07, -0.06], [-0.05, -0.09]][used % 4], y = TABLE + underside(prop) * size; return [sp.table[0] + off[0], y, sp.table[1] + off[1]]; };
  if (A === 'handshake') { b.ev = { kind: A, t: at }; const q = b.with && S.people[b.with].beats.at(-1); if (q) q.ev = { kind: A, t: at }; b.prop = null; return; }
  if (/door|knock/.test(A)) { if (!S.door) return; if (A !== 'knock') S.door.moves.push({ t: at + 0.05, to: A === 'opendoor' ? 1 : 0 }); b.ev = { kind: A, t: at }; b.prop = null; return; }
  if (A === 'pickup') {
    if (!sp.table) return empty('hold'); const prop = c.prop || S.objects.findLast((o) => o.parts.at(-1).on === n)?.prop || 'cup'; const mine = held(n); if (mine) mine.parts.push({ t: t0, kind: 'gone' });
    let o = S.objects.findLast((x) => x.prop === prop && x.parts.at(-1).kind === 'rest' && x.parts.at(-1).on === n); if (!o) o = make(prop, { t: S.start, kind: 'rest', on: n, pos: spotOn(prop), yaw: sp.yaw, tilt: restTilt(prop) });
    const q = o.parts.at(-1); o.parts.push({ t: at, kind: 'held', who: n }); b.ev = { kind: A, t: at, prop, pos: add(q.pos, [0, clearance(prop) * size, 0]) }; b.prop = prop; return;
  }
  const prop = c.prop || was.prop || (A === 'throw' ? 'ball' : null); if (!prop) { if (A !== 'give') empty('stand'); else b.ev = null; return; }
  let o = held(n); if (o && o.prop !== prop) { o.parts.push({ t: t0, kind: 'gone' }); o = null; } if (!o) o = make(prop, { t: was.prop === prop ? was.start : t0, kind: 'held', who: n });
  if (A === 'putdown') { if (!sp.table) return empty('hold'); const pos = spotOn(prop), hand = add(pos, [0, clearance(prop) * size, 0]); o.parts.push({ t: at, kind: 'rest', on: n, p0: hand, pos, yaw: sp.yaw, tilt: restTilt(prop) }); b.ev = { kind: A, t: at, prop, pos: hand }; b.prop = null; return; }
  if (A === 'drop') { const p0 = inFront(sp, sp.yaw, [-0.12 * size, 0.92 * size, 0.33 * size]), end = inFront(sp, sp.yaw, [-0.16 * size, 0, 0.62 * size]); end[1] = underside(prop) * size; const T = Math.sqrt((2 * (p0[1] - end[1])) / G); o.parts.push({ t: at, kind: 'fly', p0, p1: end, bounce: prop === 'ball' ? 0.45 : 0.2, T, yaw: sp.yaw, from: [0, 0, 0], to: restTilt(prop) }); b.ev = { kind: A, t: at, prop, pos: p0 }; b.prop = null; return; }
  const to = partner(); if (!to) return A === 'throw' ? empty('hold') : void (b.ev = null); const Q = S.people[to], q = now(to), os = plan.looks[to].size, seated = (X) => (X.spot.chair ? 0.72 : 1);
  if (A === 'give') {
    const y = (0.95 * size * seated(P) + 0.95 * os * seated(Q)) / 2, busy = held(to); if (busy) busy.parts.push({ t: t0, kind: 'gone' }); b.with = to; b.near = 0.3; b.prop = null; b.ev = { kind: A, t: at + 0.1, prop, y, to };
    Q.beats.push({ ...q, start: t0, end: t1, act: 'take', emo: l.cues.find((z) => z.who === to)?.emo || q.emo, prop, once: 1, with: n, near: 0.3, soft: 0, path: null, ev: { kind: 'take', t: at + 0.1, prop, y, to: n } }); o.parts.push({ t: at + 0.1, kind: 'held', who: to }); return;
  }
  if (A === 'throw') {
    const T = 0.62, aim = Math.atan2(Q.spot.x - sp.x, Q.spot.z - sp.z), back = Math.atan2(sp.x - Q.spot.x, sp.z - Q.spot.z), p0 = inFront(sp, aim, [-0.1 * size, 1.0 * size * seated(P), 0.4 * size]), p1 = inFront(Q.spot, back, [-0.05 * os, 0.98 * os * seated(Q), 0.36 * os]);
    const busy = held(to); if (busy) busy.parts.push({ t: t0, kind: 'gone' }); o.parts.push({ t: at, kind: 'fly', p0, p1, T, yaw: aim, from: [0, 0, 0] }, { t: at + T, kind: 'held', who: to }); b.turn = aim; b.prop = null; b.ev = { kind: A, t: at, prop, pos: p0, wind: inFront(sp, aim, [-0.2 * size, 0.72 * size * seated(P), 0.05 * size]) };
    Q.beats.push({ ...q, start: t0, end: t1, act: 'catch', emo: l.cues.find((z) => z.who === to)?.emo || q.emo, prop, once: 1, with: null, turn: back, path: null, ev: { kind: 'catch', t: at + T, prop, pos: p1 } });
  }
}
/** Where the hands must be at time t, in the person's own space. */
function touchAt(plan, S, n, b, w, where, t) {
  const size = plan.looks[n].size, T = {}, me = (p) => toBody(w, size, p), s = b.ev ? t - b.ev.t : 0, R = (pos, k, H = GRIP) => { T.R = { at: me(pos), w: k, H }; };
  if (b.act === 'type') { const y = DESK + 0.055, sp = w, tap = (q) => 0.008 * max(0, sin(t * 17 + q)); for (const [K, x, q] of [['R', -0.085, 0], ['L', 0.085, 2]]) T[K] = { at: me(add(inFront(sp, w.yaw, [x + 0.012 * sin(t * 2.3 + q), 0, 0.34]), [0, y + tap(q), 0])), w: smooth((t - b.start) / 0.5), H: typing(K === 'R' ? -1 : 1), pole: [K === 'R' ? -0.8 : 0.8, -0.5, -0.6] }; return { ...T, s: 0 }; }
  if (!b.ev) return null; const e = b.ev, slow = 1 + 0.6 * (HEAVY[e.prop] || 0), into = ease(s, -0.62, -0.08), out = 1 - ease(s, 0.12, 0.6 * slow);
  if (/pickup|putdown/.test(e.kind)) R(e.pos, into * out); else if (e.kind === 'drop') R(e.pos, ease(s, -0.45, -0.05) * (1 - ease(s, 0.1, 0.6)));
  else if (e.kind === 'catch') { R(e.pos, ease(s, -0.5, -0.04) * out); const side = inFront({ x: 0, z: 0 }, w.yaw, [0.11 * size, 0.0, 0]); T.L = { at: me(add(e.pos, side)), w: ease(s, -0.5, -0.04) * (1 - ease(s, 0.25, 0.7)), H: GRIP }; }
  else if (e.kind === 'throw') { const k = ease(s, -0.34, 0), arc = lerpV(e.wind, e.pos, k), k2 = clamp(s / 0.25), after = add(e.pos, [0, 0.16 * size * sin(k2 * PI / 2), 0]); R(s < 0 ? arc : lerpV(e.pos, after, k2), ease(s, -0.85, -0.45) * (1 - ease(s, 0.2, 0.7))); }
  else if (/give|take|handshake/.test(e.kind)) { const o = where[b.with]; if (!o) return null; const y = e.y || (0.92 * size + 0.92 * plan.looks[b.with].size) / 2, mid = [(w.x + o.x) / 2, y, (w.z + o.z) / 2]; if (e.kind === 'handshake') { mid[1] += 0.035 * sin(s * 13) * ease(s, 0.05, 0.2) * (1 - ease(s, 0.75, 1.0)); R(mid, into * (1 - ease(s, 1.0, 1.45))); } else R(mid, into * out); }
  else if (e.kind === 'knock') { const k = max(0, sin(s * 16)) * (s > -0.1 && s < 0.9 ? 1 : 0); R(add([S.door.x, 0, S.door.z], [DOOR.handle[0] - 0.06, 1.12 * size + 0.12, 0.1 + 0.06 * (1 - k)]), into * (1 - ease(s, 0.95, 1.4))); }
  else if (/door/.test(e.kind)) R(doorHandle(S.door, t), into * (1 - ease(s, 0.1, 0.5)) * (1 - smooth((len(sub(doorHandle(S.door, t), add([S.door.x, 0, S.door.z], DOOR.handle))) - 0.3) / 0.25)));
  return { ...T, s, prop: e.prop };
}
export const personId = (n) => 'p' + hash(n).toString(36);
export function castOf(plan, si) { const s = plan.scenes[si]; return [...Object.keys(s.people).map((n) => ({ name: n, id: personId(n), look: plan.looks[n] })), ...s.extras.map((e) => ({ name: e.name, id: personId(e.name), look: makeLook(e.name, e.desc), extra: e }))]; }
export function propsOf(plan, si) { const s = plan.scenes[si], out = {}; for (const [n, p] of Object.entries(s.people)) out[personId(n)] = [...new Set(p.beats.map((b) => b.prop).filter(Boolean))]; for (const o of s.objects || []) for (const p of o.parts) if (p.kind === 'held') { const k = personId(p.who); if (!out[k].includes(o.prop)) out[k].push(o.prop); } for (const e of s.extras) out[personId(e.name)] = e.prop ? [e.prop] : []; return out; }

function place(P, b, t, S) { // where someone is, and which way they face
  const sp = P.spot; let x = sp.x, z = sp.z, yaw = sp.yaw, dist = 0, off = b.off, walking = 0;
  if (b.path) { const u = clamp((t - b.start) / b.t1), [p, q] = b.path, L = Math.hypot(q[0] - p[0], q[1] - p[1]); x = lerp(p[0], q[0], u); z = lerp(p[1], q[1], u); dist = u * L; const dir = atan2(q[0] - p[0], q[1] - p[1]); const turn = b.enter ? smooth((t - b.start - b.t1 + 0.3) / 0.5) : b.leave ? 1 - smooth((t - b.start) / 0.35) : 0, f = clamp(dir, -1.18, 1.18); yaw = lerp(f, sp.yaw, turn); walking = u < 1 ? 1 : 0; }
  if (b.with && S.people[b.with] && !b.soft) { const o = S.people[b.with].spot, k = smooth((t - b.start) / 0.5), d = b.near || (b.act === 'handshake' ? 0.3 : 0) || (b.act === 'hug' ? 0.19 : b.act === 'mano' ? 0.33 : 0.27), side = sp.x <= o.x ? -1 : 1, mx = (sp.x + o.x) / 2; if (!sp.chair && !sp.bed) { x = lerp(sp.x, (o.chair || o.bed ? o.x + side * 0.55 : mx + side * d), k); z = lerp(sp.z, o.chair || o.bed ? o.z + 0.25 : (sp.z + o.z) / 2, k); } yaw = lerp(sp.yaw, sp.bed ? sp.yaw : -side * (b.act === 'hug' ? 1.25 : 1.2), k); }
  else if (b.turn !== undefined) { let d = b.turn - sp.yaw; d = atan2(sin(d), cos(d)); const k = smooth((t - b.start) / 0.45); yaw = sp.yaw + d * k; }
  else if (/door|knock/.test(b.act)) yaw = lerp(sp.yaw, 2.7, smooth((t - b.start) / 0.55));
  else if (b.soft) { const o = S.people[b.with].spot; yaw = lerp(sp.yaw, (sp.x <= o.x ? 1 : -1) * 1.0, smooth((t - b.start) / 0.5)); }
  return { x, z, yaw, dist, off, walking };
}
const sayAt = (talk, t) => talk.reduce((m, k) => max(m, smooth((t - k.start) / 0.35) * (1 - smooth((t - k.end) / 0.3))), 0); // gestures grow and fade with the voice
const beatAt = (beats, t) => { let i = beats.length - 1; while (i > 0 && beats[i].start > t + 1e-6) i--; return i; };
const meta = new Map(), lips = new WeakMap(), chat = track({ text: 'kamusta na po kayo ngayon', dur: 3 });
const lip = (k) => { let v = lips.get(k); if (!v) lips.set(k, (v = track({ text: k.text, ipa: k.ipa, dur: k.end - k.start, env: k.env }))); return v; };
const info = (n, look) => { let m = meta.get(n); if (!m || m.look !== look) { m = { look, size: look.size, seed: hash(n) % 97, big: look.kid ? 1.28 : look.teen ? 1.1 : 1, seat: 0.42, wide: look.wide }; meta.set(n, m); } return m; };
export const headHeight = (look) => (BODY.hip + BODY.spine + BODY.chest + BODY.neck + 0.02 + 0.265 * (look.kid ? 1.28 : look.teen ? 1.1 : 1)) * look.size;

export function stateAt(plan, t) {
  const si = max(0, plan.scenes.findIndex((s) => t < s.end - 1e-6)) , sIdx = t >= plan.duration - 1e-6 ? plan.scenes.length - 1 : si, S = plan.scenes[sIdx], shot = plan.shots.find((s) => t < s.end - 1e-6) || plan.shots.at(-1), people = [], where = {};
  for (const [n, P] of Object.entries(S.people)) { const i = beatAt(P.beats, t); const b = P.beats[i], w = place(P, b, t, S), last = P.beats.slice(0, i).findLast((q) => q.start < b.start - 1e-6), k = smooth((t - b.start) / 0.5); if (last && k < 1 && !b.path && !last.off && !last.leave && !last.track) { const v = place(P, last, b.start, S); w.x = lerp(v.x, w.x, k); w.z = lerp(v.z, w.z, k); if (!b.with) w.yaw = lerp(v.yaw, w.yaw, k); }
    const s0 = t - b.start; if (!b.path && last && !last.off && !last.leave && !last.track && s0 < 0.5 && !P.spot.chair && !P.spot.bed && !b.posture) { const from = place(P, last, b.start, S), to = place(P, b, b.start + 1, S), D = Math.hypot(to.x - from.x, to.z - from.z); if (D > 0.02) { const u = s0 / 0.5, inv = qy(-w.yaw), sz = plan.looks[n].size, foot = (q) => { const g = smooth(q), v = qrot(inv, [lerp(from.x, to.x, g) - w.x, 0, lerp(from.z, to.z, g) - w.z]); return [v[0] / sz, 0.055 * sin(PI * clamp(q)) * min(1, D / 0.2), v[2] / sz]; }; const lead = to.x > from.x ? 'L' : 'R'; w.shuffle = { [lead]: foot(clamp(u * 2)), [lead === 'L' ? 'R' : 'L']: foot(clamp(u * 2 - 1)) }; } }
    where[n] = { ...w, i }; }
  const talker = Object.entries(S.people).find(([, P]) => P.talk.some((k) => t >= k.start && t <= k.end))?.[0];
  const talk = talker && S.people[talker].talk.find((k) => t >= k.start && t <= k.end);
  for (const [n, P] of Object.entries(S.people)) {
    const w = where[n], b = P.beats[w.i], prev = P.beats.slice(0, w.i).findLast((q) => q.start < b.start - 1e-6), L = plan.looks[n], c = info(n, L), k = P.talk.find((q) => t >= q.start - 0.02 && t <= q.end + 0.05);
    const beat = { ...b, talking: !!k, say: sayAt(P.talk, t), mouth: k ? mouthAt(lip(k), t - k.start) : [0, 0], dist: w.dist, moving: w.walking ? b.moving : 0, energy: /angry|laugh|shocked/.test(b.emo) ? 1.1 : /sad|cry|tired/.test(b.emo) ? 0.45 : 0.8 };
    if (b.path && !w.walking) beat.act = k ? 'talk' : 'stand'; beat.shuffle = w.shuffle; beat.listen = talk && talker !== n ? t - talk.start : 0; beat.touch = b.ev || b.act === 'type' ? touchAt(plan, S, n, b, w, where, t) : null;
    // Look at whoever is speaking, or at the person being spoken to.
    const tgt = b.with || (k ? b.to || shot.other : talker !== n ? talker : null); if (tgt && where[tgt] && tgt !== n && !where[tgt].off && !beat.moving) { const o = where[tgt], a = atan2(o.x - w.x, o.z - w.z + 0.25); let d = a - w.yaw; d = atan2(sin(d), cos(d)); const kk = smooth((t - (b.start)) / 0.5), lim = b.posture === 'lie' ? 0.5 : 0.75; if (abs(d) < 2.2) { beat.lookYaw = clamp(d * 0.6, -lim, lim) * kk; beat.gazeX = clamp(d * 0.4, -0.35, 0.35) * kk; } const dy = headHeight(plan.looks[tgt]) * (S.people[tgt].spot.chair ? 0.8 : 1) - headHeight(L) * (P.spot.chair ? 0.8 : 1); beat.lookPitch = clamp(-dy * 0.4, -0.3, 0.3) * kk; }
    const ps = pose(c, beat, prev && { ...prev, moving: 0, act: prev.path || prev.ev ? 'stand' : prev.act, ev: null, dist: 0, say: beat.say, talking: beat.talking, energy: beat.energy, touch: prev.act === 'type' ? touchAt(plan, S, n, prev, w, where, t) : null }, t);
    people.push({ id: personId(n), name: n, x: w.x, z: w.z, yaw: w.yaw, size: L.size, hidden: !!w.off, prop: b.prop, ps });
  }
  const objects = [], hand = (n) => { const p = people.find((q) => q.name === n); return gripOf(p, plan.looks[n].wide); };
  for (const o of S.objects || []) {
    const last = o.parts.filter((p) => p.t <= t + 1e-6).at(-1), out = { id: o.id, prop: o.prop, scale: o.size, hidden: true, pos: [0, -50, 0], quat: [0, 0, 0, 1] }; for (const p of people) if (p.prop === o.prop && o.parts.some((q) => q.who === p.name) && last?.who !== p.name && !S.objects.some((x) => x !== o && x.prop === o.prop && holderAt(x, t) === p.name)) p.prop = null;
    if (last && last.kind !== 'gone') { const a = objectAt(o, t, hand); if (a.inHand) { const p = people.find((q) => q.name === last.who); p.prop = o.prop; p.propScale = o.size / p.size; } else Object.assign(out, { hidden: people.find((q) => q.name === last.who)?.hidden || false, pos: a.pos, quat: a.quat }); if (!a.inHand && last.kind === 'held') { const p = people.find((q) => q.name === last.who); if (p.prop === o.prop) p.prop = null; } } else if (last?.kind === 'gone') void 0;
    objects.push(out);
  }
  if (S.door) objects.push({ id: 'door', prop: '@door', scale: 1, hidden: false, pos: [S.door.x, 0, S.door.z], quat: qy(doorAngle(S.door, t)) });
  for (const e of S.extras) { const L = makeLook(e.name, e.desc), c = info(e.name, L); people.push({ id: personId(e.name), name: e.name, x: e.x, z: e.z, yaw: e.yaw, size: L.size, hidden: false, prop: e.prop, extra: 1, ps: pose({ ...c }, { start: 0, act: e.act, emo: hash(e.name) % 2 ? 'happy' : 'neutral', prop: e.prop, talking: e.act === 'talk', energy: 0.7, mouth: e.act === 'talk' && !talker ? mouthAt(chat, t % 3) : [0, 0] }, null, t) }); }
  return { t, sceneIndex: sIdx, scene: S, shot, people, objects, camera: camera(plan, S, shot, where, t) };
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
