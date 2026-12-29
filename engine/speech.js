// Lip-sync. Turns a spoken line into mouth shapes (visemes) for Filipino, Taglish and English, and fits them to the recording.
// A shape is [open 0..1, wide -1 (round) .. 1 (spread), weight (relative length), shut (lips must meet)].
const SHAPE = {
  a: [0.85, 0.3, 1.25], e: [0.5, 0.75, 1.1], i: [0.3, 0.95, 1], o: [0.66, -0.6, 1.2], u: [0.34, -0.85, 1.05], x: [0.42, 0.1, 0.8], // x: the weak vowel in "about"
  m: [0, 0.05, 0.85, 1], f: [0.07, 0.25, 0.75], w: [0.16, -0.9, 0.6], r: [0.22, -0.35, 0.6], l: [0.26, 0.2, 0.55], t: [0.14, 0.3, 0.5], s: [0.1, 0.55, 0.75], h: [0.2, -0.45, 0.75], k: [0.24, 0.1, 0.5], d: [0.18, 0.2, 0.7],
  '.': [0, 0.1, 2.4, 1], ',': [0, 0.1, 1.3, 1] };
// Longest spelling first. Each value is a string of shape keys.
const COMMON = [['ng', 'k'], ['sh', 'h'], ['ch', 'h'], ['ts', 'h'], ['th', 'd'], ['ph', 'f']];
const ENGLISH = [['tion', 'hxt'], ['ough', 'o'], ['augh', 'o'], ['igh', 'ai'], ['oul', 'u'], ['you', 'iu'], ['eau', 'o'], ['tch', 'h'], ['qu', 'kw'], ['wh', 'w'], ['wr', 'r'], ['kn', 't'], ['ck', 'k'], ['ee', 'i'], ['ea', 'i'], ['ie', 'i'], ['ey', 'i'], ['oo', 'u'], ['ew', 'iu'], ['ou', 'au'], ['ow', 'au'], ['oa', 'ou'], ['oi', 'oi'], ['oy', 'oi'], ['ai', 'ei'], ['ay', 'ei'], ['au', 'o'], ['aw', 'o'], ['er', 'xr'], ['ir', 'xr'], ['ur', 'xr'], ['ar', 'ar'], ['or', 'or']];
const ONE = { b: 'm', p: 'm', m: 'm', f: 'f', v: 'f', w: 'w', r: 'r', l: 'l', t: 't', d: 't', n: 't', s: 's', z: 's', c: 'k', k: 'k', g: 'k', q: 'k', x: 'ks', j: 'h', y: 'i', h: '', a: 'a', e: 'e', i: 'i', o: 'o', u: 'u' };
const TAGALOG = /^(ang|ng|mga|sa|ako|ikaw|hindi|po|ko|mo|siya|niya|ni|kay|nang|anak|natin|tayo|kayo|wala|na|nga|ba|pero|lang|para|nay|tay|kuya|ate|opo|si|ay|ka|kita|mahal|iyan|ito|yan)$/;
const words = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z']+|[.!?…]+|[,;:–—-]+/g) || [];

function spell(word, tagalog) {
  let w = word.replace(/'/g, ''), out = ''; if (tagalog && w === 'ng') return 'ak'; if (tagalog && w === 'mga') return 'maka';
  if (!tagalog && w.length > 3 && /[^aeiou]e$/.test(w)) w = w.slice(0, -1); // the silent e in "home"
  const rules = tagalog ? COMMON : [...ENGLISH, ...COMMON];
  for (let i = 0; i < w.length;) { const r = rules.find(([s]) => w.startsWith(s, i)); if (r) { out += r[1]; i += r[0].length; continue; } const c = w[i]; if (c !== w[i - 1] || /[aeiou]/.test(c)) out += !tagalog && c === 'u' && w.length > 2 && i === 1 ? 'x' : ONE[c] || ''; i++; }
  return out;
}
const known = new Map();
/** Mouth shapes in order: [{ k, open, wide, w, shut, pause }]. The same text always gives the same list. */
export function visemes(text) {
  let v = known.get(text); if (v) return v; const list = words(text), spoken = list.filter((w) => /[a-z]/.test(w)), tl = spoken.filter((w) => TAGALOG.test(w)).length / Math.max(1, spoken.length) > 0.12; v = [];
  for (const w of list) for (const k of /[a-z]/.test(w) ? spell(w, tl) : /[.!?…]/.test(w) ? '.' : ',') { const [open, wide, n, shut = 0] = SHAPE[k]; if (k === 'm' && v.at(-1)?.k === 'm') continue; v.push({ k, open, wide, w: n, shut, pause: k === '.' || k === ',' }); }
  while (v.at(-1)?.pause) v.pop();
  if (known.size > 2000) known.clear(); known.set(text, v); return v;
}
const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const QUIET = 0.07, heard = new WeakMap();
function progress(env) { let c = heard.get(env); if (!c) { c = [0]; for (const e of env) c.push(c.at(-1) + (e > QUIET ? 0.45 + 0.55 * Math.min(1, e) : 0)); heard.set(env, c); } return c; }

/** [open, wide] at time t of a line lasting dur seconds. env: loudness per frame of the recording, if there is one. */
export function speechShape(text, t, dur, env) {
  if (!(t >= 0 && t <= dur)) return [0, 0]; const all = visemes(text), voiced = env?.length > 1, list = voiced ? all.filter((x) => !x.pause) : all; if (!list.length) return [0, 0];
  // With a recording, the shapes advance only while there is sound, so a pause in the voice is a pause of the mouth.
  let u = t / dur, loud = 1; if (voiced) { const c = progress(env), x = u * env.length, i = Math.min(env.length - 1, Math.floor(x)), end = c.at(-1); if (!end) return [0, 0]; u = mix(c[i], c[i + 1], x - i) / end; const e = env[i]; loud = e <= QUIET ? 0 : smooth((e - QUIET) / 0.2) * (0.62 + 0.38 * Math.min(1, e)); }
  const total = list.reduce((n, x) => n + x.w, 0); let at = u * total, i = 0; while (i < list.length - 1 && at > list[i].w) at -= list[i++].w;
  const s = list[i], k = Math.min(1, at / s.w), side = k < 0.5 ? list[i - 1] : list[i + 1], n = side || { open: 0, wide: 0 }, hold = s.shut ? 0.34 : 0.16, d = Math.abs(k - 0.5), b = d <= hold ? 0 : 0.5 * smooth((d - hold) / (0.5 - hold));
  return [mix(s.open, n.open, b) * loud, mix(s.wide, n.wide, b) * (0.35 + 0.65 * loud)];
}
