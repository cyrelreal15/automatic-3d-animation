// Reads a story written in plain words (English, Filipino or Taglish) and turns it into scenes and lines.
import { ACTIONS, EMOTIONS } from './motion.js';
import { PROPS } from './character.js';
import { PLACES, findPlace, findTime } from './sets.js';
import { kindOf } from './look.js';

const EMO = { neutral: 'neutral|calm|kalmado|seryoso|serious', happy: 'happy|happily|smil(?:e|es|ing)|masaya|masayang|ngumiti|nakangiti|joy', laugh: 'laugh(?:s|ing)?|tumawa|tawa|tumatawa', love: 'love|loving|lovingly|tender|gentle|gently|warm|mahal|malambing|mapagmahal', sad: 'sad|sadly|malungkot|lungkot|lonely|broken|heartbroken', cry: 'cry|cries|crying|cried|umiyak|umiiyak|iyak|tears|luha|weeping|sobbing',
  angry: 'angry|angrily|galit|nagalit|shout(?:s|ing)?|sumigaw|mad|furious|strict', scared: 'scared|afraid|takot|natakot|terrified|nervous|kinakabahan', shocked: 'shocked|surprised|gulat|nagulat|stunned|gasps?', worried: 'worried|worry|nag-aalala|nag-alala|anxious|concerned', proud: 'proud|proudly|ipinagmamalaki', confident: 'confident|confidently|tiwala', excited: 'excited|excitedly|thrilled|eager|sabik|nasasabik', curious: 'curious|curiously|intrigued|nagtataka', confused: 'confused|puzzled|baffled|nalilito|naguguluhan', frustrated: 'frustrated|annoyed|irritated|fed up|naiinis|inis', disappointed: 'disappointed|let down|dismayed|dismaya|nadismaya|bigo', relieved: 'relieved|relief|nakahinga|gumaan', suspicious: 'suspicious|suspiciously|doubtful|wary|nagdududa|duda', embarrassed: 'embarrassed|ashamed|shy|nahihiya|napahiya', tired: 'tired|pagod|napagod|weak|sleepy|exhausted|sick|may sakit|mahina', thinking: 'thinking|nag-iisip|wondering|thoughtful', hopeful: 'hopeful|umaasa|pag-asa|grateful|thankful' };
const ACT = { pickup: 'pick(?:s|ing|ed)?(?: \\w+){0,2} up|pickup|grabs?|pinulot|dinampot|kinuha', putdown: 'put(?:s|ting)?(?: \\w+){0,2} down|set(?:s|ting)?(?: \\w+){0,2} down|putdown|inilapag|nilapag|ibinaba', drop: 'drop(?:s|ping|ped)?|binitawan|nabitawan|nahulog', throw: 'throw(?:s|ing)?|threw|toss(?:es|ing|ed)?|inihagis|hinagis|binato', handshake: 'shak(?:e|es|ing) hands?|handshake|nakipagkamay|kinamayan', opendoor: 'open(?:s|ing|ed)? (?:the |a |his |her )?door|opendoor|binuksan ang pinto|nagbukas ng pinto', closedoor: 'clos(?:e|es|ing|ed) (?:the |a |his |her )?door|closedoor|isinara ang pinto|nagsara ng pinto', knock: 'knock(?:s|ing|ed)?|kumatok|kumakatok', drink: 'drink(?:s|ing)?|drank|sip(?:s|ping)?|umiinom|uminom', type: 'typ(?:e|es|ing|ed)|nagta-type|works? (?:on|at) (?:a |the |his |her )?(?:laptop|computer)', walk: 'walk(?:s|ing|ed)?|lumakad|naglakad|naglalakad|lakad', run: 'run(?:s|ning)?|ran|tumakbo|tumatakbo|takbo', sit: 'sit(?:s|ting)?|sat|umupo|nakaupo|upo', lie: 'lie(?:s)?|lying|nakahiga|humiga|higa', sleep: 'sleep(?:s|ing)?|slept|natutulog|natulog|tulog', wake: 'wakes?(?: up)?|waking|woke|gumising|nagising|gising', kneel: 'kneel(?:s|ing)?|lumuhod|nakaluhod|luhod', pray: 'pray(?:s|ing)?|nagdasal|nagdarasal|nanalangin|dasal', wave: 'wav(?:e|es|ing)|kumaway|kaway', point: 'point(?:s|ing)?|tinuro|itinuro',
  hug: 'hug(?:s|ged|ging)?|embrac(?:e|es|ed)|niyakap|yumakap|nagyakap|yakap', holdhands: 'hold(?:s|ing)? hands?|holds? (?:his|her|their) hands?|magkahawak|hinawakan ang kamay', mano: 'mano|nagmano|mano po', wipe: 'wip(?:e|es|ing)|nagpunas|pinunasan', cover: 'cover(?:s|ing)? (?:face|mouth|his face|her face)|cover', think: 'thinks?|nag-iisip|nag-isip', cheer: 'cheer(?:s|ing)?|celebrat(?:e|es|ing)|nagdiwang|hooray', clap: 'clap(?:s|ping)?|pumalakpak|palakpak', dance: 'danc(?:e|es|ing)|sumayaw|sumasayaw|sayaw', jump: 'jump(?:s|ing)?|tumalon|tumatalon|talon', climb: 'climb(?:s|ing)?|umakyat|umaakyat|akyat', swim: 'swim(?:s|ming)?|swam|lumangoy|lumalangoy|langoy',
  eat: 'eat(?:s|ing)?|ate|kumain|kumakain|kain', cook: 'cook(?:s|ing)?|nagluto|nagluluto|luto', sweep: 'sweep(?:s|ing)?|nagwalis|nagwawalis|walis', call: 'call(?:s|ing)?|on the phone|tumawag|tumatawag|phone call', text: 'text(?:s|ing)?|looks? at (?:the |his |her )?phone|nag-text', read: 'read(?:s|ing)?|nagbasa|nagbabasa|binasa|binabasa', write: 'writ(?:e|es|ing)|wrote|nagsulat|nagsusulat|sumulat', give: 'giv(?:e|es|ing)|gave|inabot|ibinigay|binigay', reach: 'reach(?:es|ing)?', carry: 'carr(?:y|ies|ying)|nagbuhat|buhat', crossarms: 'cross(?:es|ed)? arms|arms crossed|crossarms', hips: 'hands on hips|nakapamewang', shrug: 'shrugs?|nagkibit', nod: 'nod(?:s|ding)?|tumango|tango', shake: 'shak(?:e|es|ing) (?:his |her )?head|umiling|iling|shake', bow: 'bow(?:s|ing)?|yumuko', fall: 'fall(?:s|ing)?|fell|nadapa|natumba|bumagsak|collaps(?:e|es)', shiver: 'shiver(?:s|ing)?|nanginginig|giniginaw', drive: 'driv(?:e|es|ing)|nagmamaneho|nagmaneho', stand: 'stand(?:s|ing)?|stood|tumayo|nakatayo', talk: 'talk(?:s|ing)?' };
const CAM = { wide: 'wide|full shot', medium: 'medium', close: 'close|close-?up|closeup', two: 'two ?shot', over: 'over(?: the)? shoulder', low: 'low(?: angle)?', high: 'high(?: angle)?|top view' };
const MOVE = { push: 'push(?: in)?|zoom in|dolly in', pull: 'pull(?: out)?|zoom out', orbit: 'orbit|circle', pan: 'pan', handheld: 'handheld|shaky', still: 'static|locked|still camera' };
const compile = (o) => Object.entries(o).map(([k, v]) => [k, new RegExp(`(?:^|[^\\p{L}])(?:${v})(?=$|[^\\p{L}])`, 'iu')]);
const RX = { emo: compile(EMO), act: compile(ACT), cam: compile(CAM), move: compile(MOVE), prop: compile({ ...Object.fromEntries(Object.keys(PROPS).map((p) => [p, p])), ball: 'ball|bola', phone: 'cellphone|phone|selpon', lunchbox: 'lunch ?box|baon', letter: 'letter|sulat|liham|paper|papel', money: 'money|pera|cash', flowers: 'flowers?|bulaklak|bouquet', plate: 'plate|plato|food|pagkain|kanin', cup: 'cup|coffee|kape|baso', bag: 'bag|suitcase|maleta|luggage', book: 'book|libro|notebook', umbrella: 'umbrella|payong', broom: 'broom|walis', medal: 'medal|medalya|trophy', gift: 'gift|regalo|box|present', photo: 'photo|picture|larawan|litrato', key: 'keys?|susi', candle: 'candle|kandila' }) };
const first = (list, t) => { let b = null, at = 1e9; for (const [k, r] of list) { const m = r.exec(t); if (m && m.index < at) { at = m.index; b = k; } } return b; };
export function readCues(t) {
  const c = { emo: first(RX.emo, t), act: first(RX.act, t), cam: first(RX.cam, t), move: first(RX.move, t), prop: first(RX.prop, t) };
  if (/\b(enters?|arriv(?:e|es)|comes? in|(?:runs?|walks?|rush(?:es)?|bursts?) in(?!to)|dumating|pumasok)\b/i.test(t)) c.enter = 1;
  if (/\b(leaves?|exits?|goes? away|walks? (?:away|out)|umalis|lumabas)\b/i.test(t)) c.leave = 1;
  if (c.act === 'call' && !/phone|call|tawag/i.test(t)) c.act = null;
  const s = t.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)\b/i); if (s) c.secs = +s[1];
  return c;
}
const NARR = /^(narrator|narration|vo|voice ?over|tagapagsalaysay|nagsasalaysay)$/i;
const cleanText = (s) => s.replace(/\s+/g, ' ').trim().replace(/^["“”']+|["“”']+$/g, '').trim();
export const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'story';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function parseStory(src) {
  const text = String(src).replace(/\r/g, '').replace(/```\w*/g, ''), st = { title: '', format: 'vertical', music: null, captions: true, cast: {}, scenes: [], warnings: [] };
  const warn = (n, m) => st.warnings.push(n ? `Line ${n}: ${m}` : m);
  const structured = /^\s*(scene|eksena|tagpo)\b/im.test(text) || (text.match(/^\s*[\p{L}][\p{L} .'-]{0,24}(\([^)]*\))?\s*:/gmu) || []).length >= 3;
  let scene = null, inCast = false;
  const open = (d) => { const place = findPlace(d); scene = { place: place || 'sala', time: findTime(d) || 'day', crowd: /crowd|people|maraming tao|busy/i.test(d), desc: d.trim(), lines: [] }; st.scenes.push(scene); return place; };
  const castName = (n) => { const k = Object.keys(st.cast).find((c) => c.toLowerCase() === n.toLowerCase()); return k || null; };
  const addCast = (n, d = '') => { const k = castName(n); if (k) { if (d) st.cast[k] = d; return k; } if (Object.keys(st.cast).length >= 12) return null; st.cast[n] = d; return n; };
  const named = (t) => Object.keys(st.cast).filter((n) => new RegExp(`(?:^|[^\\p{L}])${esc(n)}(?=$|[^\\p{L}])`, 'iu').test(t)).sort((a, b) => t.toLowerCase().indexOf(a.toLowerCase()) - t.toLowerCase().indexOf(b.toLowerCase()));
  // "Ben runs in, happy. Nanay hugs Ben" gives one cue for each person.
  const people = (t, fallback) => { const out = []; for (const part of t.split(/[.;]|\bwhile\b|\bhabang\b/i)) { const who = named(part), c = readCues(part); if (!who.length) { if (fallback && (c.emo || c.act || c.prop || c.enter || c.leave)) out.push({ who: fallback, ...c }); continue; } out.push({ who: who[0], ...c, to: who[1] || null }); if (who.length > 1 && /\band\b|\bat\b|&/i.test(part) && !ACTIONS[c.act]?.pair) for (const w of who.slice(1)) out.push({ who: w, ...c }); } return out; };
  st.people = people;

  if (!structured) { // plain prose: the narrator reads it and the director finds the people, places and feelings
    const lines = text.split('\n').map((l) => l.trim()).filter((l) => { const m = l.match(/^(format|music|captions?)\s*:\s*(.+)$/i); if (!m) return l; const k = m[1].toLowerCase(); if (k === 'format') st.format = /wide|16:9|horizontal|landscape/i.test(m[2]) ? 'wide' : /square|1:1/i.test(m[2]) ? 'square' : 'vertical'; else if (k === 'music') st.music = (m[2].match(/sad|happy|tense|calm|hopeful|none|off/i) || ['calm'])[0].toLowerCase().replace('off', 'none'); else st.captions = !/off|none|no\b/i.test(m[2]); return false; }); let body = lines;
    const t0 = lines[0]?.match(/^title\s*:\s*(.+)$/i); if (t0) { st.title = t0[1]; body = lines.slice(1); } else if (lines.length > 1 && lines[0].length < 60 && !/[.!?]$/.test(lines[0])) { st.title = lines[0]; body = lines.slice(1); }
    const all = body.join('\n'), stop = new Set('Ang Ng Sa Si Ni Kay Isang Isa Noong Nang Habang Pero Ngunit At The A An One When Then But And She He They It His Her In On At After Before Every There This That Dahil Kaya Hindi Oo Siya Sila Ako Ikaw Kami Tayo Araw Gabi Umaga Bawat Sabi Mga May Wala Minsan Doon Dito Pagkatapos Nagulat Umiyak Tumakbo Ngayon Bukas God Diyos Manila Maynila Pilipinas Philippines'.split(' '));
    const count = {}; for (const m of all.matchAll(/\b(Aling|Mang|Lola|Lolo|Nanay|Tatay|Kuya|Ate|Tita|Tito|Mrs?\.?|Sir|Ma'am|Inay|Itay)\s+(\p{Lu}\p{Ll}+)|\b(\p{Lu}\p{Ll}{2,})\b/gu)) { const n = m[1] ? `${m[1]} ${m[2]}` : m[3]; if (m[1] ? true : !stop.has(n)) count[n] = (count[n] || 0) + (m[1] ? 2 : 1); }
    for (const [n] of Object.entries(count).filter(([n, c]) => c >= 2 || kindOf(n)).sort((a, b) => b[1] - a[1]).slice(0, 5)) addCast(n);
    // "Si Marco ay isang mahirap na bata" / "Marco is a poor boy" describes Marco.
    for (const n of Object.keys(st.cast)) { const d = all.match(new RegExp(`${esc(n)}\\s*(?:,|ay|is|was)\\s+([^.!?]{3,60})`, 'i')); if (d && !kindOf(n)) st.cast[n] = d[1].replace(/\b(sa|in|who|na nakatira|from)\b.*$/i, ''); }
    const has = Object.entries(st.cast).map(([n, d]) => kindOf(d) || kindOf(n)).filter(Boolean);
    const generic = has.length ? [] : all.match(/\b(nanay|tatay|lola|lolo|mother|father|boy|girl|grandmother|grandfather|bata|ina|ama|son|daughter|anak|doctor|teacher|guro)\b/gi) || []; for (const g of generic) if (Object.keys(st.cast).length < 3) addCast(g[0].toUpperCase() + g.slice(1).toLowerCase());
    if (!Object.keys(st.cast).length) addCast('Ana', 'young woman');
    let last = Object.keys(st.cast)[0]; open((body[0] || '').split(/[.!?]/)[0]);
    for (const s of all.replace(/\n+/g, ' ').match(/[^.!?…]+[.!?…]+["”]?|[^.!?…]+$/g) || []) { const t = cleanText(s); if (!t) continue; const pl = findPlace(t), tm = findTime(t); if (scene.lines.length && ((pl && pl !== scene.place) || (tm && tm !== scene.time))) { const old = scene; open(t); if (!pl) scene.place = old.place; if (!tm) scene.time = old.time; } const p = people(t, last); if (named(t)[0]) last = named(t)[0]; if (!p.length) p.push({ who: last, emo: readCues(t).emo }); scene.lines.push({ who: 'NARRATOR', text: t, cues: p, cam: null, move: null }); }
    st.mode = 'prose';
  } else {
    st.mode = 'script';
    text.split('\n').forEach((raw, i) => {
      const n = i + 1, l = raw.replace(/\*\*/g, '').trim(); if (!l || /^(#|\/\/|---)/.test(l) && !/^#+\s*(scene|eksena|cast)/i.test(l)) return;
      const line = l.replace(/^#+\s*/, ''); let m;
      if ((m = line.match(/^(title|pamagat)\s*:\s*(.+)$/i))) { st.title = m[2].trim(); return; }
      if ((m = line.match(/^format\s*:\s*(.+)$/i))) { st.format = /wide|16:9|horizontal|landscape/i.test(m[1]) ? 'wide' : /square|1:1/i.test(m[1]) ? 'square' : 'vertical'; return; }
      if ((m = line.match(/^music\s*:\s*(.+)$/i))) { st.music = (m[1].match(/sad|happy|tense|calm|hopeful|none|off/i) || ['calm'])[0].toLowerCase().replace('off', 'none'); return; }
      if ((m = line.match(/^captions?\s*:\s*(.+)$/i))) { st.captions = !/off|none|no\b/i.test(m[1]); return; }
      if (/^(cast|characters?|mga tauhan|tauhan)\s*:?\s*$/i.test(line)) { inCast = true; return; }
      if ((m = line.match(/^(scene|eksena|tagpo)\s*\d*\s*[:.\-–]?\s*(.*)$/i))) { inCast = false; if (!open(m[2])) warn(n, `I do not know the place in "${m[2]}". I used a living room. Places: ${Object.keys(PLACES).join(', ')}.`); return; }
      if (inCast) { if ((m = line.match(/^[-*•]?\s*([^:=–]+?)\s*[:=–]\s*(.+)$/))) { if (!addCast(m[1].trim(), m[2].trim())) warn(n, 'Twelve characters is the limit.'); } else warn(n, `Write a cast line as "Name: description". I skipped "${line}".`); return; }
      if (!scene) open('sala, day');
      if ((m = line.match(/^[*>•\-]\s*(.+)$/)) || (m = line.match(/^\[(.+)\]$/)) || (m = line.match(/^\((.+)\)$/))) { const c = readCues(m[1]), p = people(m[1]); if (!p.length) { if (c.cam || c.move) scene.next = { cam: c.cam, move: c.move }; else warn(n, `This action names nobody from the cast: "${m[1]}".`); if (!c.cam && !c.move) return; if (!c.secs) return; } scene.lines.push({ who: null, text: '', cues: p, cam: c.cam || scene.next?.cam, move: c.move || scene.next?.move, secs: c.secs || 0, src: n }); scene.next = null; return; }
      if ((m = line.match(/^([\p{L}][\p{L}\d .'’-]{0,30}?)\s*(?:[(\[]([^)\]]*)[)\]])?\s*:\s*(.*)$/u)) && m[3]) {
        let who = m[1].trim(); const cue = m[2] || '', c = readCues(cue), nar = NARR.test(who);
        if (!nar) { const known = castName(who); if (!known) warn(n, `"${who}" was not in the cast, so I invented a look.`); who = known || addCast(who) || Object.keys(st.cast)[0]; }
        let p; if (nar) { p = people(cue); const t = people(m[3]); for (const q of t) if (!p.some((x) => x.who === q.who)) p.push(q); if (!p.length && c.emo) scene.mood = c.emo; } else { const target = named(cue).find((x) => x !== who); p = [{ who, ...c, to: target || null, main: 1 }]; }
        scene.lines.push({ who: nar ? 'NARRATOR' : who, text: cleanText(m[3]), cues: p, cam: c.cam || scene.next?.cam, move: c.move || scene.next?.move, src: n }); scene.next = null; return;
      }
      if (/[.!?…]$/.test(line)) { scene.lines.push({ who: 'NARRATOR', text: cleanText(line), cues: people(line), src: n }); return; }
      warn(n, `I could not read "${line.slice(0, 60)}".`);
    });
  }
  st.scenes = st.scenes.filter((s) => s.lines.length);
  if (!st.title) st.title = st.scenes[0]?.lines.find((l) => l.text)?.text.split(' ').slice(0, 6).join(' ') || 'My story';
  if (!st.scenes.length) st.warnings.push('The story has no lines yet.');
  let id = 0; for (const s of st.scenes) for (const l of s.lines) if (l.text) l.id = String(++id).padStart(2, '0');
  delete st.people; return st;
}
export const vocabulary = () => ({ places: PLACES, times: ['morning', 'day', 'sunset', 'night', 'rain'], actions: Object.keys(ACTIONS), emotions: Object.keys(EMOTIONS), props: Object.keys(PROPS), cameras: Object.keys(CAM), moves: Object.keys(MOVE) });
