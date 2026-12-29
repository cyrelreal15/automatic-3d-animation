// Shared lists, cast presets and the starter film. No rendering code here, so tests can load it in Node.

export const FPS = 30;
export const SIZES = {
  '9:16': { label: 'Vertical', w: 1080, h: 1920 },
  '16:9': { label: 'Widescreen', w: 1920, h: 1080 },
  '1:1': { label: 'Square', w: 1080, h: 1080 },
};

export const MOODS = {
  neutral: 'Calm', happy: 'Happy', sad: 'Sad', cry: 'Crying', angry: 'Angry',
  scared: 'Scared', surprised: 'Surprised', tired: 'Tired',
};

export const ACTIONS = {
  idle: 'Stand', talk: 'Talk', walk: 'Walk', run: 'Run', wave: 'Wave', point: 'Point',
  argue: 'Argue', cry: 'Cover face', laugh: 'Laugh', cheer: 'Cheer', clap: 'Clap', dance: 'Dance',
  jump: 'Jump', sit: 'Sit', eat: 'Eat', desk: 'Work at desk', sleep: 'Sleep', wake: 'Wake up',
  kneel: 'Kneel and pray', hug: 'Hug', mano: 'Mano po', give: 'Give', salute: 'Salute',
  dig: 'Farm work', fight: 'Fight', fall: 'Fall down', climb: 'Climb ladder', swim: 'Swim',
};
export const TRAVEL = new Set(['walk', 'run', 'swim']);

export const PROPS = {
  none: 'Nothing', box: 'Box', bag: 'Bag', umbrella: 'Umbrella', flowers: 'Flowers', phone: 'Phone',
  book: 'Book', letter: 'Letter', cup: 'Cup', mic: 'Microphone', candle: 'Candle', money: 'Money',
};

export const PLACES = {
  village: 'Barangay', city: 'City street', sala: 'Living room', kitchen: 'Kitchen', bedroom: 'Bedroom',
  school: 'Classroom', hospital: 'Hospital', church: 'Church', office: 'Office', market: 'Market',
  beach: 'Beach', forest: 'Forest', stage: 'Stage', rooftop: 'Rooftop', snow: 'Snow town', studio: 'Plain studio',
};
export const INDOOR = new Set(['sala', 'kitchen', 'bedroom', 'school', 'hospital', 'church', 'office', 'stage']);

export const TIMES = { dawn: 'Dawn', day: 'Day', sunset: 'Sunset', night: 'Night' };
export const WEATHER = { clear: 'Clear', rain: 'Rain', snow: 'Snow', mist: 'Mist' };
export const TRANSITIONS = { cut: 'Cut', fade: 'Fade from black', white: 'Fade from white' };

export const CAMERAS = {
  wide: 'Wide', medium: 'Medium', close: 'Close-up', dollyIn: 'Push in', dollyOut: 'Pull back',
  orbit: 'Orbit', low: 'Low hero', high: 'High angle', ots: 'Over shoulder', track: 'Follow',
  crane: 'Crane up', pan: 'Slow pan', free: 'My angle',
};

export const HAIR = { none: 'None', short: 'Short', spiky: 'Spiky', long: 'Long', bun: 'Bun', curly: 'Curly' };

// robe/skirt = lower garment, long = long sleeves, hat/extra = accessories
export const OUTFITS = {
  casual: { label: 'Casual', top: '#e4572e', bottom: '#2e4a7d' },
  dress: { label: 'Dress', top: '#d6457a', bottom: '#d6457a', skirt: 1 },
  barong: { label: 'Barong', top: '#f3e6c4', bottom: '#23252e', long: 1, extra: 'buttons' },
  farmer: { label: 'Farmer', top: '#a9713d', bottom: '#5a5240', long: 1, hat: 'salakot' },
  student: { label: 'Student', top: '#ffffff', bottom: '#27406e', extra: 'tie' },
  teacher: { label: 'Teacher', top: '#2f8f83', bottom: '#2a3142', skirt: 1, long: 1 },
  doctor: { label: 'Doctor', top: '#ffffff', bottom: '#3f6f9e', long: 1, robe: 1, extra: 'steth' },
  nurse: { label: 'Nurse', top: '#8fd0e0', bottom: '#8fd0e0', hat: 'nurse' },
  priest: { label: 'Priest', top: '#fbf7ea', bottom: '#fbf7ea', long: 1, robe: 1, extra: 'stole' },
  police: { label: 'Police', top: '#2b4c8c', bottom: '#1b2540', hat: 'police', extra: 'badge' },
  engineer: { label: 'Engineer', top: '#ff8c1a', bottom: '#38445c', long: 1, hat: 'hard', extra: 'vest' },
  suit: { label: 'Suit', top: '#2a3040', bottom: '#2a3040', long: 1, extra: 'suit' },
  bride: { label: 'Bride', top: '#ffffff', bottom: '#ffffff', robe: 1, long: 1, hat: 'veil' },
  graduate: { label: 'Graduate', top: '#24386b', bottom: '#24386b', robe: 1, long: 1, hat: 'grad', extra: 'medal' },
  elder: { label: 'Elder', top: '#7d8f69', bottom: '#4b4a55', long: 1 },
  plain: { label: 'Classic stickman', top: '', bottom: '' },
};

export const SKIN = ['#f4efe6', '#f1c9a0', '#d99b6c', '#a86b42', '#6f4327', '#20242e'];
export const HAIRC = ['#1c1a1e', '#4a2c1a', '#8a8d94', '#e8e6e1', '#a5482a'];
export const TOPS = ['', '#e4572e', '#f2b134', '#3d9b5c', '#2f7fd1', '#7b4fc9', '#d6457a', '#2a3040', '#ffffff'];

let n = 0;
export const uid = (p) => p + Date.now().toString(36).slice(-4) + (n++).toString(36);

export function makeCast(o = {}) {
  return { id: uid('c'), name: 'New person', outfit: 'casual', top: '', skin: SKIN[1], hair: 'short', hairColor: HAIRC[0], size: 1, ...o };
}
export function makeActor(cast, o = {}) {
  return { cast, act: 'idle', mood: 'neutral', prop: 'none', x: 0, z: 0, tx: 0, tz: 0, face: null, wear: null, size: null, ...o };
}
export function makeShot(o = {}) {
  return {
    id: uid('s'), place: 'village', variant: 1, time: 'day', weather: 'clear', dur: 4, trans: 'cut', extras: 0,
    cam: { type: 'wide', focus: 'all', shake: false }, caption: '', speaker: null, voice: null, actors: [], ...o,
  };
}

const num = (v, d, lo, hi) => { v = Number(v); return Number.isFinite(v) && v !== null ? Math.min(hi, Math.max(lo, v)) : d; };
const pick = (v, table, d) => (Object.hasOwn(table, v) ? v : d);
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const vec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

// Every project that enters the app (saved, opened, pasted from Claude) goes through here,
// so a damaged file or a slightly wrong AI answer can never crash the renderer.
export function cleanProject(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.shots)) throw new Error('This is not a studio project.');
  const ids = new Set();
  const cast = (Array.isArray(raw.cast) ? raw.cast : []).filter((c) => c && typeof c === 'object').slice(0, 24).map((c) => {
    let id = str(c.id, 40) || uid('c');
    if (ids.has(id)) id = uid('c');
    ids.add(id);
    return {
      id, name: str(c.name, 30) || 'Person', outfit: pick(c.outfit, OUTFITS, 'casual'), top: hex(c.top, ''),
      skin: hex(c.skin, SKIN[1]), hair: pick(c.hair, HAIR, 'short'), hairColor: hex(c.hairColor, HAIRC[0]), size: num(c.size, 1, 0.5, 1.2),
    };
  });
  const byName = (v) => (ids.has(v) ? v : cast.find((c) => c.name.toLowerCase() === String(v ?? '').toLowerCase())?.id);
  const sids = new Set();
  const shots = raw.shots.filter((s) => s && typeof s === 'object').slice(0, 300).map((s) => {
    const cam = s.cam && typeof s.cam === 'object' ? s.cam : {};
    let id = str(s.id, 40) || uid('s');
    if (sids.has(id)) id = uid('s');
    sids.add(id);
    const seen = new Set();
    const actors = (Array.isArray(s.actors) ? s.actors : []).filter((a) => a && typeof a === 'object').map((a) => {
      const c = byName(a.cast);
      if (!c || seen.has(c)) return null;
      seen.add(c);
      const x = num(a.x, 0, -9, 9), z = num(a.z, 0, -3, 6);
      return {
        cast: c, act: pick(a.act, ACTIONS, 'idle'), mood: pick(a.mood, MOODS, 'neutral'), prop: pick(a.prop, PROPS, 'none'),
        x, z, tx: num(a.tx, x, -9, 9), tz: num(a.tz, z, -3, 6), face: typeof a.face === 'number' && Number.isFinite(a.face) ? a.face : null,
        wear: pick(a.wear, OUTFITS, null), size: typeof a.size === 'number' ? num(a.size, null, 0.5, 1.2) : null,
      };
    }).filter(Boolean).slice(0, 8);
    const free = cam.free && vec(cam.free.pos) && vec(cam.free.target) ? { pos: [...cam.free.pos], target: [...cam.free.target] } : undefined;
    let type = pick(cam.type, CAMERAS, 'wide');
    if (type === 'free' && !free) type = 'wide';
    const out = {
      id, place: pick(s.place, PLACES, 'village'), variant: Math.round(num(s.variant, 1, 1, 999)),
      time: pick(s.time, TIMES, 'day'), weather: pick(s.weather, WEATHER, 'clear'), dur: num(s.dur, 4, 1, 60),
      trans: pick(s.trans, TRANSITIONS, 'cut'), extras: Math.round(num(s.extras, 0, 0, 14)),
      cam: { type, focus: byName(cam.focus) || 'all', shake: !!cam.shake },
      caption: str(s.caption, 600), speaker: byName(s.speaker) || null, voice: str(s.voice, 60) || null, actors,
    };
    if (free) out.cam.free = free;
    return out;
  });
  if (!shots.length) shots.push(makeShot());
  return {
    app: 'automatic-3d-animation', version: 1, title: str(raw.title, 80) || 'Untitled film', aspect: pick(raw.aspect, SIZES, '9:16'),
    captions: raw.captions !== false, bars: !!raw.bars, script: str(raw.script, 40000), cast, shots,
  };
}

export const SAMPLE_SCRIPT = `[Barangay, dawn]
Maagang gumigising si Tatay Ben para magtrabaho sa bukid.
[Kitchen, dawn]
Tatay Ben: Anak, heto ang baon mo. Huwag kang magpapagutom.
Mia (happy): Salamat po, Tay! Mag-iingat po kayo.
[Classroom, day]
Leo (laughs): Tuyo na naman ang baon mo?
Mia (sad): Luto po ito ng Tatay ko.
[Barangay, sunset, rain]
Naglalakad si Tatay Ben sa ulan, may dalang payong para kay Mia.
Mia (cries): Tay, basang-basa na po kayo!
Tatay Ben (smiles): Ayos lang, anak. Basta makauwi ka nang tuyo.
[Stage, night]
Makalipas ang maraming taon, nagtapos si Mia.
Mia (happy): Para sa inyo po ito, Tay.
Niyakap ni Mia si Tatay Ben.`;
