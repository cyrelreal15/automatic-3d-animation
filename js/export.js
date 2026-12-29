// Frame-by-frame MP4 export. The phone may render slower than real time, but the film never
// drops a frame, because each frame is drawn, encoded and only then replaced by the next.
import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.mjs';
import { FPS, SIZES } from './data.js';
import { filmLength, locate, drawOverlay } from './stage.js';

export const canExport = () => 'VideoEncoder' in window && 'VideoFrame' in window;
export const RATE = 48000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pickVideo(w, h, bitrate) {
  const base = { width: w, height: h, bitrate, framerate: FPS };
  for (const hw of ['prefer-hardware', 'no-preference', 'prefer-software']) for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.42001f']) {
    const c = { ...base, codec, hardwareAcceleration: hw, avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) return { cfg: c, mux: 'avc', label: 'H.264' }; } catch { /* try the next one */ }
  }
  const c = { ...base, codec: 'vp09.00.40.08' }; if ((await VideoEncoder.isConfigSupported(c)).supported) return { cfg: c, mux: 'vp9', label: 'VP9' };
  throw new Error('This browser cannot encode video. Update Chrome and try again.');
}
async function pickAudio() {
  if (!('AudioEncoder' in window)) return null;
  for (const [codec, mux, label] of [['mp4a.40.2', 'aac', 'AAC'], ['opus', 'opus', 'Opus']]) { const cfg = { codec, sampleRate: RATE, numberOfChannels: 2, bitrate: 160000 }; try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return { cfg, mux, label }; } catch { /* next */ } }
  return null;
}
/** Every recorded line placed at its shot, as one 48 kHz stereo track. */
export async function mixVoices(project, voices) {
  if (!project.shots.some((s) => voices.get(s.voice)?.buffer)) return null;
  const len = Math.ceil(filmLength(project) * RATE), ctx = new OfflineAudioContext(2, len, RATE); let t = 0;
  for (const s of project.shots) { const b = voices.get(s.voice)?.buffer; if (b) { const n = ctx.createBufferSource(); n.buffer = b; n.connect(ctx.destination); n.start(t, 0, s.dur); } t += s.dur; }
  return ctx.startRendering();
}

export async function exportFilm(stage, project, { scale = 1, voices = new Map(), voiceAt = () => null, onProgress = () => {}, signal } = {}) {
  const S = SIZES[project.aspect], w = Math.round(S.w * scale / 2) * 2, h = Math.round(S.h * scale / 2) * 2, length = filmLength(project), total = Math.max(1, Math.round(length * FPS));
  const bitrate = Math.round((length > 150 ? 6e6 : 1e7) * scale ** 1.5), V = await pickVideo(w, h, bitrate), track = await mixVoices(project, voices), A = track ? await pickAudio() : null;
  if (track && !A) throw new Error('This browser cannot encode sound. Update Chrome, or remove the voices and add them in CapCut.');
  const target = new ArrayBufferTarget(), muxer = new Muxer({ target, fastStart: 'in-memory', firstTimestampBehavior: 'offset', video: { codec: V.mux, width: w, height: h, frameRate: FPS }, ...(A ? { audio: { codec: A.mux, numberOfChannels: 2, sampleRate: RATE } } : {}) });
  let fail = null; const oops = (e) => { fail ||= e; };
  const video = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: oops }); video.configure({ ...V.cfg, latencyMode: 'quality' });
  const out = document.createElement('canvas'); out.width = w; out.height = h; const ctx = out.getContext('2d', { alpha: false }), shadows = stage.shadows; stage.shadows = true;
  let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
  let audio = null;
  try {
    const began = performance.now();
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); if (fail) throw fail; if (stage.r.getContext().isContextLost()) throw new Error('The phone ran low on graphics memory. Close other apps and try Fast quality.');
      const t = i / FPS; stage.render(project, t, w, h, voiceAt(t)); ctx.drawImage(stage.canvas, 0, 0); drawOverlay(ctx, w, h, project, locate(project, t));
      const f = new VideoFrame(out, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); video.encode(f, { keyFrame: i % (FPS * 2) === 0 }); f.close();
      while (video.encodeQueueSize > 3 && !fail) await sleep(4);
      if (i % 3 === 0 || i === total - 1) { const el = (performance.now() - began) / 1000; onProgress((i + 1) / total, i > 15 ? el / (i + 1) * (total - i - 1) : null, out); await sleep(0); }
    }
    await video.flush(); if (fail) throw fail;
    if (A) {
      audio = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: oops }); audio.configure(A.cfg); const l = track.getChannelData(0), r = track.getChannelData(1), N = 4800;
      for (let o = 0; o < track.length; o += N) { const n = Math.min(N, track.length - o), d = new Float32Array(n * 2); d.set(l.subarray(o, o + n), 0); d.set(r.subarray(o, o + n), n); const a = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(o / RATE * 1e6), data: d }); audio.encode(a); a.close(); while (audio.encodeQueueSize > 20 && !fail) await sleep(4); }
      await audio.flush(); if (fail) throw fail;
    }
    muxer.finalize(); return { blob: new Blob([target.buffer], { type: 'video/mp4' }), w, h, frames: total, codec: V.label, audio: A?.label || null, ext: 'mp4' };
  } finally { for (const e of [video, audio]) if (e && e.state !== 'closed') e.close(); stage.shadows = shadows; lock?.release?.().catch(() => {}); }
}

/** Older browsers: record the film while it plays once. */
export async function recordFilm(stage, project, { voices = new Map(), voiceAt = () => null, onProgress = () => {}, signal } = {}) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error('Please update Chrome to save video.');
  const S = SIZES[project.aspect], w = Math.round(S.w * 0.667 / 2) * 2, h = Math.round(S.h * 0.667 / 2) * 2, out = document.createElement('canvas'); out.width = w; out.height = h; const ctx = out.getContext('2d', { alpha: false }), length = filmLength(project), stream = out.captureStream(FPS), track = await mixVoices(project, voices); let ac;
  if (track) { ac = new AudioContext(); const d = ac.createMediaStreamDestination(), n = ac.createBufferSource(); n.buffer = track; n.connect(d); n.start(); stream.addTrack(d.stream.getAudioTracks()[0]); }
  const type = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }), parts = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise((r) => { rec.onstop = r; }); rec.start(1000); const t0 = performance.now();
  try { for (;;) { const t = (performance.now() - t0) / 1000; if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); if (t >= length) break; stage.render(project, t, w, h, voiceAt(t)); ctx.drawImage(stage.canvas, 0, 0); drawOverlay(ctx, w, h, project, locate(project, t)); onProgress(t / length, length - t, out); await new Promise(requestAnimationFrame); } } finally { rec.stop(); await done; ac?.close(); stream.getTracks().forEach((t) => t.stop()); }
  return { blob: new Blob(parts, { type: type.split(';')[0] }), w, h, codec: type, audio: track ? 'yes' : null, ext: type.includes('mp4') ? 'mp4' : 'webm' };
}
