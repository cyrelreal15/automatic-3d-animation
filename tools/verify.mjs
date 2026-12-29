// Quality control on pictures and sound. Every function takes ffmpeg input arguments, so it can check a file or a generated signal.
import fs from 'node:fs';
import path from 'node:path';
import { run } from './env.mjs';
const all = (re, s) => [...s.matchAll(re)].map((m) => Number(m[1]));

/** Looks for black gaps, frozen pictures, brightness flicker, silence, clipping and wrong loudness. */
export async function inspect(input, { video = true, audio = true, loudness = -14, timeout = 1800000 } = {}) {
  const maps = []; if (video) maps.push('-map', '0:v:0', '-vf', 'blackdetect=d=0.2:pix_th=0.06,freezedetect=n=0.0008:d=1.5,signalstats,metadata=mode=print:key=lavfi.signalstats.YAVG:file=-'); if (audio) maps.push('-map', `${input.filter((x) => x === '-i').length > 1 ? 1 : 0}:a:0`, '-af', 'silencedetect=n=-50dB:d=3,ebur128=peak=true');
  const r = await run('ffmpeg', ['-hide_banner', '-nostats', ...input, ...maps, '-f', 'null', '-'], { timeout });
  if (r.code) throw new Error(`FFmpeg could not read it: ${r.err.trim().split('\n').at(-1)}`);
  const problems = [], black = all(/black_start:([\d.]+)/g, r.err), frozen = all(/freeze_start: ([\d.]+)/g, r.err), silent = all(/silence_start: ([\d.-]+)/g, r.err), y = all(/YAVG=([\d.]+)/g, r.out), flicker = [];
  // Flicker is a jump that immediately reverses. A cut jumps and stays.
  for (let i = 1; i < y.length - 1; i++) { const a = y[i] - y[i - 1], b = y[i + 1] - y[i]; if (Math.abs(a) > 6 && Math.abs(b) > 6 && a * b < 0) flicker.push(i); }
  const tail = r.err.slice(r.err.lastIndexOf('Summary:')), lufs = audio ? Number(tail.match(/I:\s+(-?[\d.]+) LUFS/)?.[1] ?? -99) : null, peak = audio ? Number(tail.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1] ?? -99) : null;
  if (black.length) problems.push(`black picture at ${black.join(', ')} s`); if (frozen.length) problems.push(`frozen picture at ${frozen.join(', ')} s`); if (flicker.length) problems.push(`flicker at frame ${flicker.slice(0, 8).join(', ')}`);
  if (silent.length) problems.push(`more than 3 s of silence at ${silent.join(', ')} s`); if (audio && loudness !== null && Math.abs(lufs - loudness) > 2) problems.push(`loudness is ${lufs} LUFS, wanted ${loudness}`); if (audio && peak > -0.5) problems.push(`sound peaks at ${peak} dB and may distort`);
  return { ok: !problems.length, problems, frames: y.length, lufs, peak, black, frozen, silent, flicker };
}
/** A PNG that was cut off by a crash has no end marker. */
export function pngWhole(file, size) {
  let fd; try { fd = fs.openSync(file, 'r'); const n = fs.fstatSync(fd).size, a = Buffer.alloc(24), b = Buffer.alloc(8); if (n < 60) return false; fs.readSync(fd, a, 0, 24, 0); fs.readSync(fd, b, 0, 8, n - 8); return a.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 0, 4) === 'IEND' && (!size || (a.readUInt32BE(16) === size[0] && a.readUInt32BE(20) === size[1])); } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
/** Deletes damaged frames so they are drawn again. Returns the frame numbers still missing. */
export function missingFrames(dir, frames) { return frames.filter((f) => { const p = path.join(dir, `${String(f).padStart(6, '0')}.png`); if (pngWhole(p)) return false; fs.rmSync(p, { force: true }); return true; }); }
