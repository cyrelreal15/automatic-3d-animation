// Lip sync. Sounds become mouth shapes (visemes) and are laid over the real voice: the mouth waits in pauses,
// closes on M, B and P, touches the lip on F and V, and rounds on O, U and W.
// Free voices supply true phonemes. Recordings use spelling rules for English and Filipino plus the loudness of the voice.
import { clamp, lerp, smooth } from './math.js';
// name: [open, wide, length]. open 0 is closed; wide -1 is round, +1 is stretched.
export const SHAPES = { aa: [0.85, 0.3, 1.5], ae: [0.7, 0.6, 1.4], ee: [0.32, 0.95, 1.3], eh: [0.52, 0.65, 1.2], er: [0.38, -0.2, 1.2], oh: [0.66, -0.6, 1.5], oo: [0.3, -0.9, 1.3], uh: [0.42, 0.1, 0.9],
  mbp: [0, 0.05, 0.8], fv: [0.1, 0.35, 0.8], th: [0.2, 0.25, 0.7], l: [0.28, 0.3, 0.6], tdn: [0.18, 0.35, 0.6], sz: [0.12, 0.6, 0.9], sh: [0.2, -0.45, 0.9], kg: [0.26, 0.2, 0.6], r: [0.22, -0.4, 0.7], w: [0.16, -0.95, 0.7], rest: [0, 0, 1.4] };
const IPA = { ɑ: 'aa', a: 'aa', ɒ: 'aa', ʌ: 'uh', æ: 'ae', i: 'ee', ɪ: 'ee', e: 'eh', ɛ: 'eh', ə: 'uh', ɐ: 'uh', ᵊ: 'uh', ɚ: 'er', ɜ: 'er', ɝ: 'er', o: 'oh', ɔ: 'oh', u: 'oo', ʊ: 'oo', m: 'mbp', b: 'mbp', p: 'mbp', f: 'fv', v: 'fv', θ: 'th', ð: 'th', l: 'l', ɫ: 'l', t: 'tdn', d: 'tdn', n: 'tdn', ɾ: 'tdn', T: 'tdn', s: 'sz', z: 'sz', ʃ: 'sh', ʒ: 'sh', ʧ: 'sh', ʤ: 'sh', k: 'kg', ɡ: 'kg', g: 'kg', ŋ: 'kg', h: 'kg', j: 'ee', ɹ: 'r', r: 'r', w: 'w', A: 'eh', I: 'aa', W: 'aa', Y: 'oh', O: 'oh', Q: 'oh' };
const HOLD = 1 / 60 + 1e-6, SAID = { ng: 'nang', mga: 'manga' }; // Filipino words that are not said as they are spelled
const PAUSE = /[,.;:!?…—–]/;
export function fromPhonemes(ipa) { const out = []; for (const c of ipa) { if (PAUSE.test(c)) out.push('rest'); else if (c === 'ː') { if (out.length) out.push(out.at(-1)); } else if (IPA[c]) out.push(IPA[c]); } return out; }
const RULES = [[/^(tion|sion)/, ['sh', 'uh', 'tdn']], [/^igh/, ['aa', 'ee']], [/^(oo|ou|ew|ue)/, ['oo']], [/^(ee|ea|ie|ey)/, ['ee']], [/^(ai|ay|ei)/, ['eh', 'ee']], [/^(oa|ow)/, ['oh', 'w']], [/^(au|aw)/, ['oh']], [/^(oi|oy)/, ['oh', 'ee']], [/^(er|ir|ur)(?![aeiou])/, ['er']], [/^(sh|ch|tch)/, ['sh']], [/^th/, ['th']], [/^ph/, ['fv']], [/^(ng|ck|gh)/, ['kg']], [/^wh/, ['w']], [/^qu/, ['kg', 'w']],
  [/^a/, ['aa']], [/^e/, ['eh']], [/^i/, ['ee']], [/^o/, ['oh']], [/^u/, ['oo']], [/^y(?=[aeiou])/, ['ee']], [/^y/, ['ee']], [/^[mbp]/, ['mbp']], [/^[fv]/, ['fv']], [/^[tdn]/, ['tdn']], [/^[szx]/, ['sz']], [/^c(?=[eiy])/, ['sz']], [/^j/, ['sh']], [/^[ckgqh]/, ['kg']], [/^l/, ['l']], [/^r/, ['r']], [/^w/, ['w']]];
export function fromText(text) {
  const out = []; for (const raw of text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/)) {
    let w = raw.replace(/([a-z])\1/g, (m, c) => (/[aeo]/.test(c) ? m : c)); if (/[a-z]{2,}[^aeiou\W]e\b/.test(w) && !/[aeiou]e$/.test(w) && /[aeiou]/.test(w.slice(0, -2))) w = w.replace(/e(?=[^a-z]*$)/, ''); // a silent final e
    w = w.replace(/^(ng|mga)\b/, (m) => SAID[m]);
    while (w) { if (PAUSE.test(w[0])) { out.push('rest'); w = w.slice(1); continue; } const r = RULES.find(([re]) => re.test(w)); if (!r) { w = w.slice(1); continue; } out.push(...r[1]); w = w.slice(w.match(r[0])[0].length); }
  } return out;
}
/** Lays shapes over a line of `dur` seconds. env: loudness 0..1 for every 1/30 s, if there is a recording. */
export function track({ text, ipa, dur, env }) {
  const seq = ipa ? fromPhonemes(ipa) : fromText(text), keys = []; while (seq.at(-1) === 'rest') seq.pop(); if (!seq.length) return { keys, env, dur };
  // With a recording, time only runs while the voice is heard, so the pauses take care of themselves.
  const list = env?.length ? seq.filter((s) => s !== 'rest') : seq, total = list.reduce((n, s) => n + SHAPES[s][2], 0), step = env?.length ? dur / env.length : 0, voiced = env?.length ? env.map((v) => (v > 0.07 ? 1 : 0)) : null, sum = voiced ? voiced.reduce((a, b) => a + b, 0) || 1 : 1;
  const clock = (k) => { if (!voiced) return k * dur; let left = k * sum; for (let i = 0; i < voiced.length; i++) { if (voiced[i]) { if (left < 1) return (i + left) * step; left--; } } return dur; };
  let at = 0; for (const s of list) { const a = clock(at / total), b = clock((at + SHAPES[s][2]) / total - 1e-9); keys.push({ s, a, b, m: (a + b) / 2 }); at += SHAPES[s][2]; }
  return { keys, env, dur };
}
/** Mouth at time t of the line: [open, wide]. */
export function mouthAt(tr, t) {
  const { keys, env, dur } = tr; if (t < 0 || t > dur || !keys.length) return [0, 0];
  for (const k of keys) if (k.s === 'mbp' && Math.abs(t - k.m) <= HOLD) return [0, SHAPES.mbp[1]]; // a film draws 30 pictures a second: hold long enough to be seen
  let i = keys.findIndex((k) => t < k.m); if (i < 0) i = keys.length; const A = keys[i - 1], B = keys[i], a = A ? SHAPES[A.s] : SHAPES.rest, b = B ? SHAPES[B.s] : SHAPES.rest, ta = A ? A.m : 0, tb = B ? B.m : dur;
  const u = smooth(clamp((t - ta) / Math.max(1e-3, tb - ta))); let o = lerp(a[0], b[0], u), w = lerp(a[1], b[1], u);
  if (env?.length) { const j = Math.min(env.length - 1, Math.floor((t / dur) * env.length)), e = (env[Math.max(0, j - 1)] + env[j] * 2 + env[Math.min(env.length - 1, j + 1)]) / 4; o *= clamp(e * 1.9, 0, 1.12); }
  return [clamp(o), w];
}
