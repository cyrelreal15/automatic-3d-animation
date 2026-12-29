// How a film is split for the cloud and how long that takes. Used by the tools and by the phone page.
export const STEP = { draft: 2, long: 2, standard: 1, high: 1 }; // draft and long draw every second frame
// Seconds a frame. Standard was measured on GitHub's machines on 2026-12-29; long follows from comparing both on one machine.
export const PER_FRAME = { standard: 13, long: 4.5 };
// Each part must finish well inside GitHub's six hours, so long films get more parts.
export function chunks(frames, step, most = 120, least = 60, target = 240) { const units = Math.ceil(frames / step), n = Math.max(1, Math.min(most, units <= least * 16 ? Math.ceil(units / least) : Math.max(16, Math.ceil(units / target)))), out = []; for (let i = 0; i < n; i++) { const a = Math.floor((units * i) / n) * step, b = Math.min(frames, Math.floor((units * (i + 1)) / n) * step); out.push({ index: i, from: a, to: b }); } out.at(-1).to = frames; return out; }
export function cloudTime(frames, parts, perFrame = 13, machines = 8) { const h = (Math.ceil(parts / machines) * ((frames / parts) * perFrame + 90)) / 3600; return h < 1.5 ? `${Math.max(5, Math.round((h * 60) / 5) * 5)} minutes` : `${Math.round(h)} hours`; }
/** "about 35 minutes", or null where no speed was measured. */
export function filmTime(frames, quality) { const n = Math.ceil(frames / STEP[quality]); return PER_FRAME[quality] ? `about ${cloudTime(n, chunks(frames, STEP[quality]).length, PER_FRAME[quality])}` : null; }
