// The automatic director: turns a plain story (English, Filipino or mixed) into finished shots.
// Works offline with word matching, no paid service and no account.
import { makeCast, makeActor, makeShot, cleanProject, PLACES, INDOOR, SKIN, HAIRC } from './data.js';

const L = 'a-z0-9áéíóúñâêîôûàèìòù';
const res = new Map();
const has = (text, words) => {
  let r = res.get(words);
  if (!r) res.set(words, (r = new RegExp(`(^|[^${L}])(?:${words.replace(/\*/g, `[${L}]*`)})(?=$|[^${L}])`, 'i')));
  return r.test(text);
};
const find = (text, rules) => rules.find(([, w]) => has(text, w))?.[0];

const PLACE = [
  ['hospital', 'hospital|ospital|clinic|klinika|emergency room'], ['church', 'church|simbahan|wedding|kasal|altar|chapel|kapilya|binyag'],
  ['stage', 'stage|entablado|graduation|graduates|nagtapos|pagtatapos|concert|contest'], ['school', 'school|classroom|paaralan|eskwela*|iskul|silid-aralan|klase'],
  ['kitchen', 'kitchen|kusina|kainan|breakfast|almusal|hapunan|dinner|nagluluto'], ['bedroom', 'bedroom|kwarto|silid|bed|kama'],
  ['office', 'office|opisina|trabaho sa opisina'], ['market', 'market|palengke|talipapa|tindahan|store|shop'], ['beach', 'beach|dagat|sea|ocean|dalampasigan|tabing-dagat|baybayin|island|isla'],
  ['forest', 'forest|gubat|kagubatan|woods|jungle|mountain|bundok'], ['rooftop', 'rooftop|bubong|roof'], ['snow', 'snow town|snow village|nyebe|winter'], ['studio', 'plain studio|studio'],
  ['city', 'city|street|lungsod|siyudad|kalsada|kalye|maynila|manila|road|jeep|jeepney|edsa'], ['sala', 'living room|sala|house|bahay|home'], ['village', 'village|barangay|baryo|nayon|bukid|farm|probinsya|palayan|kubo|field'],
];
const TIME = [['night', 'night|gabi|hatinggabi|midnight|evening'], ['dawn', 'dawn|sunrise|madaling-araw|madaling araw|bukang-liwayway|umaga|umagang|morning|maagang'], ['sunset', 'sunset|dusk|takipsilim|dapithapon|hapon'], ['day', 'day|noon|tanghali|tanghaling|araw na araw']];
const SKY = [['rain', 'rain*|ulan|umuulan|bagyo|storm|bumuhos'], ['snow', 'snow*|nyebe'], ['mist', 'mist*|fog*|hamog|ulap'], ['clear', 'clear|sunny|maaraw']];
const ACT = [
  ['wake', 'wakes?|woke|gumigising|gumising|nagising|bumangon'], ['sleep', 'sleeps?|slept|asleep|sleeping|natutulog|tulog|nakatulog|natulog'], ['hug', 'hugs?|hugged|embrace*|niyakap|yumakap|nagyakap|yakap|nagyakapan'],
  ['mano', 'mano|nagmano|nagmamano'], ['cry', 'covers? (his|her|their) face|humagulgol|humahagulgol|sobs?|sobbing|weeps?|weeping'], ['kneel', 'kneels?|prays?|praying|knelt|lumuhod|nakaluhod|nagdasal|nagdarasal|dasal'],
  ['run', 'runs?|ran|running|tumakbo|tumatakbo|takbo|nagmamadali'], ['swim', 'swims?|swam|swimming|lumangoy|lumalangoy'], ['climb', 'climbs?|climbed|climbing|umakyat|umaakyat'], ['jump', 'jumps?|jumped|tumalon|tumatalon'],
  ['fall', 'falls?|fell|collapse[sd]?|nahulog|nadapa|bumagsak|hinimatay|natumba'], ['fight', 'fights?|fought|nag-away|nagsuntukan|sinuntok|suntok'], ['dance', 'dances?|danced|dancing|sumayaw|sumasayaw|nagsasayaw'],
  ['cheer', 'cheers?|cheered|celebrate*|nagdiwang|nagsaya|nagbunyi|nagtapos|graduates?'], ['clap', 'claps?|clapped|applaud*|pumalakpak|palakpakan|pumapalakpak'], ['laugh', 'laughs?|laughed|laughing|tumawa|tumatawa|nagtawanan|tawanan'],
  ['wave', 'waves?|waved|kumaway|kumakaway|paalam|goodbye'], ['eat', 'eats?|ate|eating|kumain|kumakain'], ['desk', 'types?|typing|studies|studying|writes?|writing|nag-aaral|nagsusulat|sumusulat'],
  ['dig', 'farms?|plants?|planting|digs?|nagtatanim|nagsasaka|naghuhukay|magtrabaho sa bukid|nagbubukid'], ['give', 'gives?|gave|hands? over|inabot|iniabot|ibinigay|binigay|nagbigay'], ['salute', 'salutes?|sumaludo'],
  ['argue', 'argues?|argued|shouts?|shouted|yells?|sumigaw|sumisigaw|nagtalo|nagalit|sinigawan'], ['point', 'points?|pointed|itinuro|tinuro'], ['sit', 'sits?|sat|sitting|umupo|nakaupo|naupo'],
  ['walk', 'walks?|walked|walking|arrives?|leaves?|goes|naglakad|naglalakad|lumakad|lumalakad|umalis|dumating|pumunta|pumasok|umuwi|papunta|pauwi'],
];
const MOOD = [
  ['cry', 'cry|cries|cried|crying|tears|umiyak|umiiyak|naiiyak|luha|luhaan|humagulgol|sobs?'], ['angry', 'angry|furious|mad|galit|nagalit|shouts?|sumigaw|argues?'], ['scared', 'scared|afraid|terrified|takot|natakot|kinabahan|nervous'],
  ['surprised', 'surprised|shocked|gulat|nagulat|nabigla|amazed'], ['tired', 'tired|exhausted|pagod|napagod|sick|may sakit'], ['happy', 'happy|happily|smil*|laughs?|laughing|joy*|proud|masaya|masayang|ngiti|ngumiti|nakangiti|tumawa|tuwa|salamat|cheers?|celebrate*|nagtapos'],
  ['sad', 'sad|sadly|lonely|lungkot|malungkot|nalungkot|quietly|hurt|nasaktan'],
];
const PROP = [['umbrella', 'umbrella|payong'], ['flowers', 'flowers?|bulaklak|bouquet'], ['phone', 'phone|cellphone|telepono|selpon|tumawag'], ['box', 'box|package|kahon|baon|gift|regalo'], ['letter', 'letter|liham|sulat|diploma|report card'], ['book', 'books?|libro|aklat|bible|bibliya'], ['candle', 'candle|kandila'], ['money', 'money|pera|salapi|sweldo|sahod'], ['mic', 'microphone|mikropono|sings?|singing|kumakanta|kumanta'], ['cup', 'coffee|kape|tea|tsaa'], ['bag', 'bag|maleta|suitcase|bayong|backpack']];
const CROWD = 'crowd|everyone|people|audience|maraming tao|mga tao|lahat|kaklase|classmates|wedding|kasal|graduation|nagtapos|palakpakan';
const FEMALE = 'nanay|inay|ina|mama|mommy|mom|mother|ate|lola|tita|aling|grandma|grandmother|aunt|girl|maria|ana|anna|mia|liza|rosa|grace|joy|sofia|bella|clara|nena|luz|daughter|sister|wife|asawa|bride|ella|jane|sarah';
const LOOK = [['doctor', 'doctor|doktor|doktora|dr'], ['nurse', 'nurse|nars'], ['priest', 'priest|father|padre|pari|fr'], ['police', 'police|pulis|officer|cop'], ['engineer', 'engineer|inhinyero|engr|worker'], ['teacher', "teacher|guro|ma'am|maam|titser|sir"], ['bride', 'bride'], ['suit', 'groom|boss|amo|manager|lawyer|attorney|atty|mayor'], ['elder', 'lolo|lola|grandpa|grandma|grandfather|grandmother|elder'], ['farmer', 'tatay|tay|itay|farmer|magsasaka|mang'], ['student', 'student|estudyante|bata|child|kid|boy|girl|anak|bunso|mia|leo']];
const NARR = /^(narrator|narration|tagapagsalaysay|voice ?over|v\.?o\.?|nar)$/i;
const KIN = ['nanay|inay|nay|ina|mama|mommy|mom|mother|ma', 'tatay|itay|tay|ama|papa|daddy|dad|father', 'lolo|grandpa|grandfather', 'lola|grandma|grandmother', 'ate|sister', 'kuya|brother', 'teacher|guro|titser', 'doctor|doktor|doktora', 'police|pulis|officer', 'priest|padre|pari'];
const PAIR = new Set(['hug', 'mano', 'give', 'fight', 'argue']);
const GROWN = 'years later|years after|taon ang lumipas|makalipas ang .{0,20}taon|pagkalipas ng .{0,20}taon|lumipas ang .{0,20}taon|grew up|lumaki';
const EXAMPLE_TOPS = ['#e4572e', '#2f7fd1', '#3d9b5c', '#7b4fc9', '#f2b134'];

const TITLES = 'Tatay|Nanay|Mama|Papa|Lolo|Lola|Ate|Kuya|Tita|Tito|Aling|Mang|Dr|Doktor|Teacher|Father|Padre|Officer|Engineer';
export function castFromName(name, i = 0) {
  const outfit = find(name, LOOK), fem = has(name, FEMALE), old = outfit === 'elder', kid = outfit === 'student';
  return makeCast({
    name, outfit: outfit || (fem ? 'dress' : 'casual'), top: outfit ? '' : EXAMPLE_TOPS[i % EXAMPLE_TOPS.length], skin: SKIN[1 + (i % 3)],
    hair: fem ? (old || outfit === 'nurse' || outfit === 'teacher' ? 'bun' : 'long') : ['short', 'spiky', 'curly'][i % 3], hairColor: old ? HAIRC[2] : HAIRC[0], size: kid ? 0.74 : fem ? 0.96 : 1,
  });
}
export const readTime = (text) => Math.round(Math.max(2.6, Math.min(14, text.length / 14.5 + 1.1)) * 2) / 2;
const DUR = { wake: 4.8, hug: 4, mano: 4, climb: 5, fall: 3.5, jump: 3 };

export function parseLines(text) {
  const out = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim().replace(/^[-*•]\s+/, '').replace(/\*\*/g, ''); if (!line || /^#+\s/.test(line)) continue;
    const place = line.match(/^\[(.+)\]$/) || line.match(/^(?:int|ext)[./ ]+(.+)$/i) || line.match(/^(?:scene|eksena|lugar|place)\s*\d*\s*[:.-]\s*(.+)$/i);
    if (place) { out.push({ kind: 'set', text: place[1] }); continue; }
    const said = line.match(/^([\p{L}][\p{L}\p{N} .'’-]{0,28}?)\s*(?:\(([^)]*)\))?\s*:\s*(?:\(([^)]*)\)\s*)?(.+)$/u);
    if (said && said[1].split(' ').length <= 4) { const note = [said[2], said[3]].filter(Boolean).join(' '), words = said[4].replace(/^["“”]|["“”]$/g, ''); out.push(NARR.test(said[1].trim()) ? { kind: 'tell', text: words } : { kind: 'say', name: said[1].trim(), note, text: words }); continue; }
    // Narration: one shot per sentence, joining very short ones
    let cur = ''; for (const s of line.match(/[^.!?…]+[.!?…]*["”]?\s*/g) || [line]) { if (cur && (cur + s).length > 95) { out.push({ kind: 'tell', text: cur.trim() }); cur = s; } else cur += s; } if (cur.trim()) out.push({ kind: 'tell', text: cur.trim() });
  }
  return out;
}

export function directScript(text, old = {}) {
  const lines = parseLines(text); if (!lines.some((l) => l.kind !== 'set')) throw new Error('Write at least one line of story first.');
  // Cast: keep people the user already dressed, add anyone new
  const names = new Map((old.cast || []).map((c) => [c.name.toLowerCase(), c])), used = new Map();
  const who = (name) => { const k = name.toLowerCase(); if (!used.has(k)) used.set(k, names.get(k) || castFromName(name, used.size)); return used.get(k); };
  for (const l of lines) if (l.kind === 'say') who(l.name);
  const titled = /\b(?:Tatay|Nanay|Mama|Papa|Lolo|Lola|Ate|Kuya|Tita|Tito|Aling|Mang|Dr\.?|Doktor|Teacher|Father|Padre|Officer|Engineer)\s+\p{Lu}[\p{L}]+/gu;
  for (const l of lines) if (l.kind === 'tell') for (const m of l.text.match(titled) || []) who(m.trim());
  // "a boy named Carlo", "si Carlo", "ni Ana"
  for (const l of lines) if (l.kind === 'tell') for (const m of l.text.matchAll(/(?:^|\s)(?:named|called|nagngangalang|[Ss]i|[Nn]i|[Kk]ay)\s+(\p{Lu}\p{L}+)/gu)) { const w = m[1]; if (!new RegExp(`^(${TITLES})$`, 'i').test(w) && ![...used.values()].some((c) => c.name.toLowerCase().split(' ').includes(w.toLowerCase()))) who(w); }
  if (!used.size) { const f = lines.find((l) => l.kind === 'tell'), stop = /^(The|A|An|One|In|On|At|He|She|They|It|Ang|Si|Sina|Isang|Sa|May|Noong|Habang|Nang|Kung|Para|Pero|But|And|When|After|Every|Araw|Maagang|Then|There|His|Her|My|I|We|Once|Today)$/; const m = lines.flatMap((l) => (l.kind === 'tell' ? l.text.match(/(?:\bsi |\bkay |\bni )\p{Lu}\p{L}+/gu)?.map((x) => x.split(' ')[1]) || l.text.match(/\b\p{Lu}\p{Ll}{2,}/gu)?.filter((w) => !stop.test(w)) || [] : [])); if (f) who(m[0] || (has(text, 'girl|babae|woman|she|nanay|ina') ? 'Ana' : 'Ben')); }

  let place = find(text, PLACE) || 'village', time = 'day', weather = 'clear', variant = 1 + (text.length % 40), last = [], lastSpeaker = null, fresh = true, n = 0;
  const shots = [], variants = {}, wear = new Map(); let grown = false, umbrella = null;
  for (const l of lines) {
    const src = l.kind === 'say' ? l.note || '' : l.text;
    if (l.kind !== 'say') {
      if (has(src, GROWN)) { grown = true; wear.clear(); }
      const explicit = l.kind === 'set', p = Object.keys(PLACES).find((k) => explicit && PLACES[k].toLowerCase() === src.split(',')[0].trim().toLowerCase()) || find(src, PLACE), t = find(src, TIME), w = find(src, SKY);
      if (p && (p !== place || explicit)) { if (p !== place) last = []; place = p; fresh = true; weather = 'clear'; }
      if (t) { if (t !== time) fresh = true; time = t; } else if (explicit) time = 'day'; if (w) weather = w; if (p === 'snow' && !w) weather = 'snow';
      if (explicit) { fresh = true; last = []; continue; }
    }
    variants[place] ||= variant + Object.keys(variants).length;
    const named = [...used.values()].filter((c) => new RegExp(`(^|[^${L}])${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^${L}])`, 'i').test(l.text) && l.kind === 'tell');
    if (l.kind === 'tell') for (const g of KIN) { const c = has(l.text, g) && [...used.values()].find((x) => has(x.name, g)); if (c && !named.includes(c)) named.push(c); }
    const speaker = l.kind === 'say' ? who(l.name) : null; let people = speaker ? [speaker] : named.length ? named : last.length ? last : [[...used.values()][0]];
    if (speaker) { // keep the conversation partner in the scene
      const next = lines.slice(lines.indexOf(l) + 1).find((x) => x.kind !== 'tell'); const partner = lastSpeaker && lastSpeaker !== speaker && last.includes(lastSpeaker) ? lastSpeaker : last.find((c) => c !== speaker) || (next?.kind === 'say' && who(next.name) !== speaker ? who(next.name) : null); if (partner) people = [speaker, partner];
    }
    const doing = find(src, ACT);
    if (PAIR.has(doing) && people.length < 2) { const mate = last.find((c) => c !== people[0]) || (lastSpeaker !== people[0] && lastSpeaker) || [...used.values()].find((c) => c !== people[0]); if (mate) people = [...people, mate]; }
    people = people.slice(0, 4); const order = [...people].sort((a, b) => [...used.values()].indexOf(a) - [...used.values()].indexOf(b));
    const act = doing, mood = find(src, MOOD) || (speaker ? find(l.text, MOOD) || (/!{2,}/.test(l.text) ? 'angry' : 'neutral') : act === 'cheer' || act === 'laugh' || act === 'dance' ? 'happy' : act === 'fall' ? 'scared' : 'neutral');
    const prop = find(src, PROP), gap = act === 'hug' ? 0.34 : act === 'mano' || act === 'give' ? 0.72 : 1.0, travel = act === 'walk' || act === 'run' || act === 'swim', move = act === 'run' ? 5 : act === 'walk' ? 2.8 : 2;
    const actors = order.map((c, i) => {
      const x = Math.round((i - (order.length - 1) / 2) * gap * 100) / 100, lead = c === people[0];
      const a = makeActor(c.id, { x, z: order.length > 2 && i % 2 ? -0.4 : 0, tx: x, mood: speaker ? (lead ? mood : 'neutral') : mood });
      a.tz = a.z; if (speaker) { a.act = lead ? (act && !travel ? act : 'talk') : 'idle'; if (act === 'hug') a.act = 'hug'; }
      else if (act && (lead || ['hug', 'walk', 'run', 'dance', 'cheer', 'laugh', 'swim', 'eat', 'fight', 'argue', 'sleep'].includes(act))) a.act = act;
      if (a.act === 'sleep' && !lead) a.act = 'idle'; if (a.act === 'eat' || a.act === 'desk') { a.x = a.tx = x * 1.7; a.face = 0; }
      if (travel && !speaker) { a.x = x - move / 2; a.tx = x + move / 2; } a.x = Math.round(a.x * 100) / 100; a.tx = Math.round(a.tx * 100) / 100;
      if (lead && prop) a.prop = prop; if (a.prop === 'umbrella') umbrella = c.id; else if (weather === 'rain' && umbrella === c.id && !INDOOR.has(place) && a.prop === 'none') a.prop = 'umbrella';
      if (lead && !speaker && has(src, 'nagtapos|graduates?|graduated|graduation')) wear.set(c.id, 'graduate'); if (wear.has(c.id)) a.wear = wear.get(c.id);
      if (grown && c.size < 0.85) { a.size = 0.96; if (!a.wear && c.outfit === 'student') a.wear = has(c.name, FEMALE) ? 'dress' : 'casual'; }
      if (order.length === 2 && act === 'fight') { a.x = a.tx = x * 0.9; } return a;
    });
    const crowd = has(src, CROWD) || (fresh && ['market', 'city'].includes(place)) || (place === 'stage' && order.length < 3) ? (place === 'stage' ? 0 : 6) : 0;
    let type; if (fresh) type = travel && !speaker ? 'track' : INDOOR.has(place) || order.length > 1 ? 'wide' : 'crane';
    else if (speaker) type = ['cry', 'sad', 'angry', 'scared', 'surprised'].includes(mood) || l.text.length < 26 ? 'close' : order.length > 1 ? ['ots', 'close', 'medium', 'dollyIn'][n % 4] : ['medium', 'close', 'dollyIn'][n % 3];
    else type = travel ? 'track' : act === 'hug' ? 'orbit' : act === 'cheer' ? 'low' : act === 'fall' ? 'high' : act === 'climb' ? 'wide' : ['dollyIn', 'medium', 'pan', 'crane'][n % 4];
    const bed = (act === 'sleep' || act === 'wake') && !INDOOR.has(place), where = bed ? 'bedroom' : place;
    shots.push(makeShot({ place: where, variant: variants[place], time, weather, dur: Math.max(readTime(l.text), DUR[act] || 0), trans: shots.length === 0 || (fresh && shots.at(-1).place !== place) ? 'fade' : 'cut', extras: act === 'sleep' || act === 'wake' ? 0 : crowd, cam: { type: act === 'wake' || act === 'sleep' ? 'wide' : type, focus: speaker && ['close', 'ots', 'dollyIn', 'medium'].includes(type) ? speaker.id : 'all', shake: ['run', 'fight', 'argue'].includes(act) || mood === 'angry' }, caption: l.text, speaker: speaker?.id || null, actors }));
    last = order; if (speaker) lastSpeaker = speaker; fresh = bed; n++;
  }
  shots.at(-1).cam = { type: 'dollyOut', focus: 'all', shake: false };
  return cleanProject({ ...old, script: text, cast: [...used.values()], shots });
}

// Instructions to paste into Claude so it can write a full film file, with every option listed.
export function claudePrompt(lists, idea) {
  const k = (o) => Object.keys(o).join(', ');
  return `Write a film for my 3D stickman animation studio. Reply with ONE JSON code block and nothing else.
Story idea: ${idea?.trim() || '(write my story idea here)'}

Format:
{"title":"...","aspect":"9:16","captions":true,
 "cast":[{"id":"ben","name":"Tatay Ben","outfit":"farmer","top":"","skin":"#d99b6c","hair":"short","hairColor":"#1c1a1e","size":1}],
 "shots":[{"place":"village","variant":1,"time":"dawn","weather":"clear","dur":5,"trans":"fade","extras":0,
   "cam":{"type":"wide","focus":"all","shake":false},"caption":"spoken or narrated line","speaker":"ben or null for narrator",
   "actors":[{"cast":"ben","act":"walk","mood":"tired","prop":"bag","x":-1.5,"z":0,"tx":1.5,"tz":0,"face":null,"wear":null,"size":null}]}]}

Allowed values:
outfit: ${k(lists.OUTFITS)}
hair: ${k(lists.HAIR)} | size: 0.7 child to 1.05 tall adult
place: ${k(lists.PLACES)} | variant: any whole number 1-999 (changes the layout and colors)
time: ${k(lists.TIMES)} | weather: ${k(lists.WEATHER)} | trans: ${k(lists.TRANSITIONS)}
cam.type: ${k(lists.CAMERAS).replace(', free', '')} | cam.focus: "all" or a cast id
act: ${k(lists.ACTIONS)}
mood: ${k(lists.MOODS)}
prop: ${k(lists.PROPS)}

Rules: one line of dialogue or narration per shot, 3-7 seconds each. x is left(-) to right(+) in metres, z is back(-2) to front(+2). Keep people 1 apart when talking, 0.34 apart when hugging. wear (an outfit) and size change one person for that shot only, for example a wedding or after growing up. For walk and run, tx/tz is where they end up. Vary the cameras: wide to open a place, close or ots for emotion.`;
}
