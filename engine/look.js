// Turns a short description ("old woman, bun, red duster, glasses") into a character look.
import { hash } from './math.js';
export const COLORS = { red: '#c8372d', orange: '#e07b2c', yellow: '#efbf3a', green: '#3f8f4f', blue: '#2f6fc0', navy: '#22345c', teal: '#2a9a98', purple: '#7a4aa8', pink: '#e58aa5', brown: '#7a4e2e', white: '#f2efe8', cream: '#eadfc4', gray: '#8c9097', grey: '#8c9097', black: '#25262b', gold: '#d6a53a', maroon: '#7c2232', lightblue: '#8fc0e6', khaki: '#b8a273',
  pula: '#c8372d', asul: '#2f6fc0', berde: '#3f8f4f', dilaw: '#efbf3a', puti: '#f2efe8', itim: '#25262b', rosas: '#e58aa5' };
export const SKINS = { fair: '#f0c4a0', light: '#e6b48a', tan: '#cf9466', brown: '#a9713f', dark: '#744a2c' };
export const HAIRS = ['short', 'side', 'spiky', 'buzz', 'curly', 'bun', 'long', 'bob', 'ponytail', 'pigtails', 'balding', 'bald'];
export const OUTFITS = {
  tshirt: 'T-shirt and jeans', tank: 'sando and shorts', polo: 'polo with collar', dress: 'dress', duster: 'house dress', uniform: 'school uniform', barong: 'barong tagalog',
  suit: 'suit and tie', gown: 'wedding gown', doctor: 'white coat', nurse: 'nurse scrubs', police: 'police', engineer: 'hard hat and safety vest', priest: 'cassock', farmer: 'farmer', jacket: 'hoodie', teacher: 'blouse and skirt', chef: 'chef', pajama: 'pajamas', sundalo: 'soldier' };
const KINDS = [
  [/\b(lola|grandma|grandmother|old woman|matandang babae|aling)\b/, 'oldwoman'], [/\b(lolo|grandpa|grandfather|old man|matandang lalaki|mang)\b/, 'oldman'],
  [/\b(teen ?age girl|teen girl|dalagita)\b/, 'teengirl'], [/\b(teen ?age boy|teen boy|teen|teenager|binatilyo)\b/, 'teenboy'],
  [/\b(girl|daughter|batang babae|anak na babae)\b/, 'girl'], [/\b(boy|son|child|kid|bata|anak|batang lalaki|bunso|totoy)\b/, 'boy'],
  [/\b(woman|nanay|mama|mommy|mom|mother|inay|ina|ate|tita|aunt|wife|asawang babae|sister|babae|bride|ma'am|mrs|ginang|dalaga)\b/, 'woman'],
  [/\b(man|tatay|papa|daddy|dad|father|itay|ama|kuya|tito|uncle|husband|brother|lalaki|groom|sir|mr|ginoo|binata|boss|driver)\b/, 'man']];
const JOBS = [[/\b(doctor|doktor|doktora)\b/, 'doctor'], [/\b(nurse|nars)\b/, 'nurse'], [/\b(police|pulis|cop)\b/, 'police'], [/\b(engineer|inhinyero|builder|construction)\b/, 'engineer'], [/\b(priest|pari|father \w+|padre)\b/, 'priest'],
  [/\b(farmer|magsasaka)\b/, 'farmer'], [/\b(teacher|guro)\b/, 'teacher'], [/\b(boss|manager|lawyer|abogado|groom)\b/, 'suit'], [/\b(bride)\b/, 'gown'], [/\b(student|estudyante|school)\b/, 'uniform'], [/\b(chef|cook|kusinero)\b/, 'chef'], [/\b(soldier|sundalo)\b/, 'sundalo']];
const SIZE = { man: 1, woman: 0.94, oldman: 0.95, oldwoman: 0.88, teenboy: 0.9, teengirl: 0.87, boy: 0.68, girl: 0.66 };

export function kindOf(text) { const t = ` ${text.toLowerCase()} `; for (const [re, k] of KINDS) if (re.test(t)) return k; return null; }
export function makeLook(name, desc = '') {
  const own = desc.toLowerCase(), all = `${own} ${name.toLowerCase()}`, h = hash(name.toLowerCase() + '|look'), pick = (a, k = 0) => a[(h >>> k) % a.length];
  const kind = kindOf(own) || kindOf(name) || pick(['man', 'woman'], 3);
  const fem = /woman|girl/.test(kind), old = /^old/.test(kind), kid = kind === 'boy' || kind === 'girl', teen = /^teen/.test(kind);
  const has = (w) => new RegExp(`\\b${w}\\b`).test(own);
  let hair = HAIRS.find((x) => has(x) || (x === 'short' && has('short hair'))) || (old ? (fem ? 'bun' : 'balding') : fem ? pick(kid ? ['pigtails', 'bob', 'ponytail'] : ['long', 'bun', 'ponytail', 'bob'], 5) : pick(kid || teen ? ['short', 'spiky', 'side'] : ['short', 'side', 'buzz'], 5));
  let outfit = Object.keys(OUTFITS).find((x) => has(x)) || (has('sando') && 'tank') || (has('hoodie') && 'jacket') || (has('scrubs') && 'nurse') || JOBS.find(([re]) => re.test(all))?.[1]
    || (old && fem ? 'duster' : fem ? pick(kid ? ['dress', 'tshirt'] : ['dress', 'tshirt', 'duster'], 7) : pick(['tshirt', 'polo', 'tank', 'jacket'], 7));
  // "red duster", "white hair": a colour right before a word belongs to that word.
  const near = (words) => { const m = own.match(new RegExp(`(\\w+)\\s+(?:${words})\\b`)); return m && COLORS[m[1]] ? m[1] : null; };
  const hairWord = near('hair|buhok|bun|curls|beard'), skinWord = Object.keys(SKINS).find((s) => has(`${s} skin`));
  const free = [...own.matchAll(/\b[a-z]+\b/g)].filter((m) => COLORS[m[0]] && !/^\s+(hair|buhok|skin|bun|curls|beard)/.test(own.slice(m.index + m[0].length))).map((m) => COLORS[m[0]]);
  const palette = ['#c65a4a', '#4b86b8', '#5d9a6c', '#d19a3f', '#8a6bb0', '#3f8f8c', '#c9738f', '#7c8a4c'];
  const hairColor = hairWord ? COLORS[hairWord] : own.match(/\bblond/) ? '#d8b264' : old ? pick(['#cfcdc8', '#b3b1ae', '#e4e2dc'], 9) : pick(['#1d1714', '#2a1d16', '#35241a'], 9);
  return { name, kind, fem, old, kid, teen, hair, outfit, size: SIZE[kind] * (0.97 + ((h >>> 11) % 7) / 100), skin: skinWord ? SKINS[skinWord] : pick([SKINS.tan, SKINS.light, SKINS.brown, SKINS.tan], 13), hairColor,
    c1: free[0] || pick(palette, 15), c2: free[1] || pick(['#3c4a63', '#4a4038', '#5a6472', '#374a45'], 17),
    glasses: /glasses|salamin/.test(own), beard: /beard|balbas/.test(own), mustache: /mustache|moustache|bigote/.test(own), apron: /apron/.test(own), backpack: /backpack/.test(own), cap: /\bcap\b|sombrero|\bhat\b/.test(own), salakot: /salakot/.test(own) || (outfit === 'farmer'),
    barefoot: /barefoot|nakapaa/.test(own), torn: /poor|torn|mahirap/.test(own), wide: /\b(fat|chubby|mataba|big)\b/.test(own) ? 1.22 : /\b(thin|payat|slim)\b/.test(own) ? 0.9 : 1 };
}
