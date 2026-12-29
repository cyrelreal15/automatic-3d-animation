// Saves on the phone: the film in localStorage, voice recordings in IndexedDB.
const KEY = 'studio-film-v1';
export function loadFilm() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
export function saveFilm(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); return true; } catch { return false; } }

const open = () => new Promise((ok, no) => { const r = indexedDB.open('studio-voices', 1); r.onupgradeneeded = () => r.result.createObjectStore('v'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function run(mode, fn) { const db = await open(); try { return await new Promise((ok, no) => { const t = db.transaction('v', mode), r = fn(t.objectStore('v')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); } }
export const putVoice = (id, blob) => run('readwrite', (s) => s.put(blob, id));
export const getVoice = (id) => run('readonly', (s) => s.get(id));
