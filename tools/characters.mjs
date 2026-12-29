// The character book: one agreed look and voice for each recurring character, so nobody changes between films.
import fs from 'node:fs';
import path from 'node:path';
import { makeLook } from '../engine/look.js';
import { ROOT } from './env.mjs';
export const BOOK = path.join(ROOT, 'stories/characters.json');
export const readBook = (f = BOOK) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
const SHOWN = ['kind', 'hair', 'outfit', 'skin', 'hairColor', 'c1', 'c2', 'glasses', 'beard', 'mustache', 'apron', 'backpack', 'cap', 'wide', 'size'];
/** Compares a story's cast with the book. Clothes may change on purpose: write "(new outfit)" in the description. */
export function compare(cast, book) {
  const changed = [], fresh = [], same = []; for (const [name, desc] of Object.entries(cast)) {
    const k = Object.keys(book).find((x) => x.toLowerCase() === name.toLowerCase()); if (!k) { fresh.push(name); continue; }
    const a = makeLook(k, book[k].look), b = makeLook(name, desc), wear = /new outfit/i.test(desc) ? ['outfit', 'c1', 'c2', 'apron', 'backpack', 'cap'] : [], diff = SHOWN.filter((x) => !wear.includes(x) && JSON.stringify(a[x]) !== JSON.stringify(b[x])); diff.length ? changed.push({ name, diff, look: book[k].look }) : same.push(name);
  } return { changed, fresh, same };
}
export function remember(cast, names, file = BOOK) { const b = readBook(file); for (const n of names) b[n] = { look: cast[n] || makeLook(n, '').kind, voice: null, personality: '', relationships: '' }; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(b, null, 2) + '\n'); return b; }
