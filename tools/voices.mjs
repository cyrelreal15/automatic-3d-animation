// Finds the recording for each spoken line, trims it and measures it. Optionally makes missing ones with ElevenLabs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { FPS } from '../engine/director.js';
import { parseStory } from '../engine/story.js';
import { makeLook } from '../engine/look.js';
import { MODELS, ROOT, python, run, lastLine } from './env.mjs';
const RATE = 48000, EXT = ['.mp3', '.wav', '.m4a', '.ogg', '.opus', '.flac', '.aac', '.mp4'];

export function measure(pcm) { // Int16 mono -> { from, to, dur, env }
  const hop = Math.round(RATE / FPS), n = Math.floor(pcm.length / hop), rms = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * hop; j < (i + 1) * hop; j++) s += (pcm[j] / 32768) ** 2; rms.push(Math.sqrt(s / hop)); }
  const peak = Math.max(0, ...rms); if (peak < 0.003) return null; // silent file
  const on = rms.map((v) => v > peak * 0.045), a = Math.max(0, on.indexOf(true) - 1), b = Math.min(n, on.lastIndexOf(true) + 3);
  return { from: a / FPS, to: b / FPS, dur: (b - a) / FPS, env: rms.slice(a, b).map((v) => Math.round(Math.min(1, v / peak) * 100) / 100) };
}
export function collect(storyFile, outDir) {
  const base = path.basename(storyFile).replace(/\.[^.]+$/, ''), dirs = [path.join(outDir, 'made'), path.join(path.dirname(storyFile), 'voices', base)], st = parseStory(fs.readFileSync(storyFile, 'utf8')), out = {}, notes = [];
  fs.mkdirSync(outDir, { recursive: true });
  for (const l of st.scenes.flatMap((s) => s.lines).filter((x) => x.id)) {
    let file = null; for (const d of dirs) if (fs.existsSync(d)) { const f = fs.readdirSync(d).find((n) => EXT.includes(path.extname(n).toLowerCase()) && Number(n.match(/^\D*?(\d+)/)?.[1]) === Number(l.id)); if (f) file = path.join(d, f); }
    if (!file) continue;
    let raw; try { raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], { maxBuffer: 1 << 28 }); } catch { notes.push(`Line ${l.id}: ${path.basename(file)} is not a sound file I can read.`); continue; }
    const m = measure(new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~1)))); if (!m) { notes.push(`Line ${l.id}: ${path.basename(file)} is silent.`); continue; }
    const wav = path.join(outDir, `${l.id}.wav`); execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(m.from), '-t', String(m.dur), '-i', file, '-ac', '1', '-ar', String(RATE), '-af', 'loudnorm=I=-17:TP=-2:LRA=9,aresample=48000', wav]); const said = path.join(path.dirname(file), `${l.id}.json`); let ipa = null; if (fs.existsSync(said)) try { ipa = JSON.parse(fs.readFileSync(said, 'utf8')).ipa || null; } catch { /* spelling rules are used instead */ } out[l.id] = { dur: m.dur, env: m.env, ...(ipa ? { ipa } : {}) };
  }
  return { voices: out, notes, lines: st.scenes.flatMap((s) => s.lines).filter((x) => x.id) };
}
// Optional. Uses the owner's own ElevenLabs key and stops before it passes `limit` characters.
export async function generate(storyFile, outDir, { key, api = 'https://api.elevenlabs.io', limit = 2500 } = {}) {
  const { voices, lines } = collect(storyFile, outDir), missing = lines.filter((l) => !voices[l.id]), chars = missing.reduce((n, l) => n + l.text.length, 0);
  if (!missing.length) return { made: 0, chars: 0 };
  if (chars > limit) throw new Error(`The missing lines use ${chars} characters and the limit is ${limit}. Raise VOICE_LIMIT or shorten the story.`);
  const st = parseStory(fs.readFileSync(storyFile, 'utf8')), file = path.join(path.dirname(storyFile), 'voices.json'), chosen = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}, h = { 'xi-api-key': key, 'content-type': 'application/json' };
  const res = await fetch(`${api}/v1/voices`, { headers: h }); if (!res.ok) throw new Error(`ElevenLabs refused the key (${res.status}).`);
  const all = (await res.json()).voices || [], used = new Set(Object.values(chosen)), pick = (who) => { if (chosen[who]) return chosen[who]; const L = who === 'NARRATOR' ? null : makeLook(who, st.cast[who]), want = L ? (L.fem || L.kid ? 'female' : 'male') : 'female', age = L?.old ? /old/ : L?.kid || L?.teen ? /young/ : /./; const score = (v) => (v.labels?.gender === want ? 4 : 0) + (age.test(v.labels?.age || '') ? 2 : 0) + (used.has(v.voice_id) ? 0 : 1); const v = [...all].sort((a, b) => score(b) - score(a))[0]; if (!v) throw new Error('This ElevenLabs account has no voices.'); used.add(v.voice_id); return (chosen[who] = v.voice_id); };
  fs.mkdirSync(path.join(outDir, 'made'), { recursive: true });
  for (const l of missing) { const r = await fetch(`${api}/v1/text-to-speech/${pick(l.who)}?output_format=mp3_44100_128`, { method: 'POST', headers: h, body: JSON.stringify({ text: l.text, model_id: 'eleven_multilingual_v2' }) }); if (!r.ok) throw new Error(`ElevenLabs could not make line ${l.id} (${r.status}).`); fs.writeFileSync(path.join(outDir, 'made', `${l.id}.mp3`), Buffer.from(await r.arrayBuffer())); }
  return { made: missing.length, chars };
}

// Free voices: Kokoro runs offline on the same machine, needs no account, and speaks English.
const KOKORO = { narrator: ['am_michael'], man: ['am_fenrir', 'bm_george', 'am_puck', 'bm_fable', 'am_eric'], woman: ['af_heart', 'bf_emma', 'af_bella', 'af_sarah', 'af_nicole'], oldman: ['bm_lewis', 'am_onyx'], oldwoman: ['bf_isabella', 'af_kore'], kid: ['af_sky', 'af_nova', 'af_jessica'] };
export const isFilipino = (t) => { const w = t.toLowerCase().match(/\p{L}+/gu) || [], n = w.filter((x) => /^(ang|ng|mga|sa|ako|ikaw|hindi|po|ko|mo|siya|niya|ni|kay|nang|anak|natin|tayo|kayo|wala|na|nga|ba|pero|lang|para)$/.test(x)).length; return n / Math.max(1, w.length) > 0.06; };
export function castVoices(cast, chosen = {}) { const used = new Set(Object.values(chosen)), out = {}; for (const [who, desc] of [['NARRATOR', null], ...Object.entries(cast)]) { const L = desc === null ? null : makeLook(who, desc), group = !L ? 'narrator' : L.kid ? 'kid' : L.old ? (L.fem ? 'oldwoman' : 'oldman') : L.fem ? 'woman' : 'man', list = KOKORO[group]; const v = chosen[who] || list.find((x) => !used.has(x)) || list[0]; used.add(v); out[who] = { voice: v, speed: L?.old ? 0.92 : 1 }; } return out; }
export async function freeVoices(storyFile, outDir) {
  const { voices, lines } = collect(storyFile, outDir), missing = lines.filter((l) => !voices[l.id]); if (!missing.length) return { made: 0 };
  const model = path.join(MODELS, 'kokoro-v1.0.int8.onnx'), bank = path.join(MODELS, 'voices-v1.0.bin'); if (!fs.existsSync(model) || !fs.existsSync(bank)) throw new Error('The free voices are not installed. Run: npm run setup');
  const st = parseStory(fs.readFileSync(storyFile, 'utf8')), file = path.join(path.dirname(storyFile), 'free-voices.json'), book = path.join(path.dirname(storyFile), 'characters.json'), known = fs.existsSync(book) ? Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(book, 'utf8'))).filter(([n, c]) => c.voice && n in st.cast).map(([n, c]) => [n, c.voice])) : {}, who = castVoices(st.cast, { ...known, ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}) }), made = path.join(outDir, 'made'), spec = path.join(outDir, 'voice-jobs.json');
  fs.mkdirSync(made, { recursive: true }); fs.writeFileSync(spec, JSON.stringify({ model, voices: bank, jobs: missing.map((l) => ({ id: l.id, text: l.text, ...who[l.who] })) }));
  const r = await run(python(), [path.join(ROOT, 'python/voice.py'), spec, made], { timeout: 60000 + missing.length * 60000 }); fs.rmSync(spec, { force: true }); if (r.code) throw new Error(`The free voices stopped: ${lastLine(r.err)}`); return { made: missing.length };
}
