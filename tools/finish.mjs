// Joins the drawn frames, voices, music and captions into finished MP4 files, then checks them.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: ['ignore', 'inherit', 'inherit'] });
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', f]));
const stamp = (t, s = '.') => { const c = Math.max(0, Math.round(t * (s === ',' ? 1000 : 100))), k = s === ',' ? 1000 : 100, p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(c / 3600 / k), s === ',' ? 2 : 1)}:${p(Math.floor(c / 60 / k) % 60)}:${p(Math.floor(c / k) % 60)}${s}${p(c % k, s === ',' ? 3 : 2)}`; };
export function groups(line, most = 4) { // short caption pieces, timed by length
  const words = line.text.split(/\s+/), out = []; let cur = [];
  words.forEach((w, i) => { cur.push(w); const left = words.length - 1 - i; if (/[.!?…]["”]?$/.test(w) || (/,$/.test(w) && cur.length > 1) || cur.length >= most && left !== 1 || cur.join(' ').length > 22) { out.push(cur); cur = []; } }); if (cur.length) out.push(cur);
  const weight = (w) => w.length + 2 + (/[.!?…]$/.test(w) ? 4 : /,$/.test(w) ? 2 : 0), total = words.reduce((n, w) => n + weight(w), 0); let t = line.start; const d = line.end - line.start;
  return out.map((g) => { const ws = g.map((w) => { const s = t; t += (weight(w) / total) * d; return { w, s, e: t }; }); return { start: ws[0].s, end: ws.at(-1).e, words: ws }; });
}
export function captionsASS(plan) {
  const [W, H] = plan.size, tall = H > W, size = Math.round(tall ? W * 0.088 : H * 0.066), mv = Math.round(H * (tall ? 0.2 : 0.07)), clean = (s) => s.replace(/[{}\\]/g, '');
  const head = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Cap,Poppins,${size},&H00FFFFFF,&H00FFFFFF,&H00141414,&H80000000,1,0,0,0,100,100,0,0,1,${Math.round(size * 0.1)},${Math.round(size * 0.04)},2,${Math.round(W * 0.07)},${Math.round(W * 0.07)},${mv},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const ev = []; for (const l of plan.lines) for (const g of groups(l, tall ? 4 : 7)) g.words.forEach((x, i) => ev.push(`Dialogue: 0,${stamp(x.s)},${stamp(i === g.words.length - 1 ? g.end : g.words[i + 1].s)},Cap,,0,0,0,,${g.words.map((y, j) => (j === i ? `{\\1c&H4BD8FF&}${clean(y.w)}{\\1c&HFFFFFF&}` : clean(y.w))).join(' ')}`));
  return head + ev.join('\n') + '\n';
}
export const captionsSRT = (plan) => plan.lines.flatMap((l) => groups(l, 8)).map((g, i) => `${i + 1}\n${stamp(g.start, ',')} --> ${stamp(g.end, ',')}\n${g.words.map((w) => w.w).join(' ')}\n`).join('\n');
export function encodeChunk(dir, from, count, step, fps, out) { ff('-framerate', `${fps}/${step}`, '-start_number', String(from / step), '-i', path.join(dir, '%06d.png'), '-frames:v', String(count), '-vf', `fps=${fps}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '9', '-pix_fmt', 'yuv420p', '-video_track_timescale', '15360', out); }

export function finish({ plan, segments, audio, voices, out, font }) {
  fs.mkdirSync(out, { recursive: true }); const list = path.join(out, 'list.txt'), pic = path.join(out, 'picture.mp4'), base = path.join(out, plan.slug), [W, H] = plan.size, dur = String(plan.duration);
  fs.writeFileSync(list, segments.map((s) => `file '${path.resolve(s).replace(/'/g, "'\\''")}'`).join('\n')); ff('-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', pic);
  // ---- sound: voices on their own track, music ducks underneath ----
  const said = plan.lines.filter((l) => fs.existsSync(path.join(voices, `${l.id}.wav`))), voice = path.join(out, 'voice.wav');
  if (said.length) { const inp = said.flatMap((l) => ['-i', path.join(voices, `${l.id}.wav`)]), g = path.join(out, 'mix.txt'); fs.writeFileSync(g, said.map((l, i) => `[${i}]aformat=channel_layouts=stereo,adelay=${Math.round(l.start * 1000)}:all=1[a${i}]`).join(';') + `;${said.map((_, i) => `[a${i}]`).join('')}amix=inputs=${said.length}:normalize=0:dropout_transition=0,apad[v]`); ff(...inp, '-filter_complex_script', g, '-map', '[v]', '-t', dur, '-ar', '48000', voice); fs.unlinkSync(g); } else ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', dur, voice);
  const fx = path.join(audio, 'effects.wav'), mu = path.join(audio, 'music.wav'), rough = path.join(out, 'mix.wav'), dry = path.join(out, 'clean.wav');
  ff('-i', voice, '-i', fx, '-i', mu, '-filter_complex', `[0]asplit=2[v][k];[2]volume=${said.length ? 0.32 : 0.75}[m];[m][k]sidechaincompress=threshold=0.02:ratio=5:attack=60:release=500[d];[v][1][d]amix=inputs=3:normalize=0[o]`, '-map', '[o]', '-t', dur, rough); ff('-i', voice, '-i', fx, '-filter_complex', 'amix=inputs=2:normalize=0', '-t', dur, dry);
  const loud = (f) => { const r = spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; return JSON.parse(r.slice(r.lastIndexOf('{'), r.lastIndexOf('}') + 1)); };
  const level = (f, to) => { const m = loud(f); return Number.isFinite(+m.input_i) && +m.input_i > -69 ? `volume=${Math.min(24, to - m.input_i).toFixed(2)}dB,alimiter=limit=0.84:level=0,aresample=48000` : 'anull'; };
  const target = said.length ? -14 : -18;
  // ---- picture ----
  const x264 = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', dur], big = `scale=${W}:${H}:flags=lanczos:out_color_matrix=bt709:out_range=tv,unsharp=3:3:0.35`;
  const ass = path.join(out, 'captions.ass'); fs.writeFileSync(ass, captionsASS(plan)); fs.writeFileSync(`${base}.srt`, captionsSRT(plan)); const q = (s) => path.resolve(s).replace(/([\\':,[\];])/g, '\\$1');
  ff('-i', pic, '-i', rough, '-map', '0:v', '-map', '1:a', '-vf', big + (plan.captions ? `,ass=${q(ass)}:fontsdir=${q(font)}` : ''), '-af', level(rough, target), ...x264, `${base}.mp4`);
  ff('-i', pic, '-i', dry, '-map', '0:v', '-map', '1:a', '-vf', big, '-af', said.length ? level(dry, target) : 'anull', ...x264, `${base}-clean.mp4`);
  const best = plan.shots.find((s) => s.cam === 'close') || plan.shots[0]; ff('-ss', String((best.start + best.end) / 2), '-i', `${base}-clean.mp4`, '-frames:v', '1', '-q:v', '2', `${base}.jpg`);
  // ---- checks ----
  const rep = { title: plan.title, seconds: plan.duration, voicesMissing: plan.lines.filter((l) => !said.includes(l)).map((l) => l.id), problems: [], files: {} };
  for (const f of [`${base}.mp4`, `${base}-clean.mp4`]) { const p = probe(f), v = p.streams.find((s) => s.codec_type === 'video'), a = p.streams.find((s) => s.codec_type === 'audio'), n = path.basename(f), bad = (c, m) => c && rep.problems.push(`${n}: ${m}`); rep.files[n] = { video: v?.codec_name, audio: a?.codec_name, size: `${v?.width}x${v?.height}`, frames: +v?.nb_read_packets, seconds: +p.format.duration, bytes: +p.format.size, loudness: +loud(f).input_i }; bad(v?.codec_name !== 'h264' || a?.codec_name !== 'aac', 'wrong format'); bad(+v?.nb_read_packets !== plan.frames, `${v?.nb_read_packets} frames, expected ${plan.frames}`); bad(Math.abs(v?.duration - a?.duration) > 0.1, 'sound and picture have different lengths'); bad(v?.width !== W || v?.height !== H, 'wrong size'); }
  const black = spawnSync('ffmpeg', ['-hide_banner', '-i', `${base}-clean.mp4`, '-vf', 'blackdetect=d=0.2:pix_th=0.06', '-an', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.match(/black_start/g); if (black) rep.problems.push(`${black.length} black gap(s) in the picture`);
  rep.ok = !rep.problems.length; fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(rep, null, 2)); for (const f of [list, pic, voice, rough, dry, ass]) fs.rmSync(f, { force: true });
  return rep;
}
