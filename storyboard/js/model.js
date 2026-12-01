// Storyboard data and timing. Pure functions (no DOM), so Node can test them.
//
// A board is { id, name, aspect, panels: [panel], created, modified }.
// A panel is { id, ink (Blob | null: your drawing, transparent PNG), bg (Blob | null: a picture under it),
//   paper (colour), shot, move, duration (s), transition, action, dialogue: [{ who, line }], notes, prompt }.
// `prompt` is template guidance shown faintly while a panel has no text of its own; it is never exported as text.
// Part 2 adds: panel.sounds [{ id, ref, at (s into the panel), gainDb }], panel.stickers (see cleanSticker),
// panel.scene (a heading: a new scene starts at this panel), board.cast [{ id, name, color }] and
// board.music ({ ref, gainDb } | null). A sound `ref` is { name, blob, duration, from } – a copy of the sound,
// so the board keeps working if the original is changed or deleted.

export const ASPECTS = [
  { id: '16:9', w: 960, h: 540, label: 'Wide 16:9', sub: 'TV, PC and console games' },
  { id: '4:3', w: 800, h: 600, label: 'Classic 4:3', sub: 'Retro games, comics' },
  { id: '1:1', w: 720, h: 720, label: 'Square', sub: 'Social posts, comic panels' },
  { id: '9:16', w: 540, h: 960, label: 'Tall 9:16', sub: 'Phone games held upright' },
];
export const aspectOf = id => ASPECTS.find(a => a.id === id) || ASPECTS[0];

export const SHOTS = [
  { id: '', label: 'No shot type', short: '' },
  { id: 'establishing', label: 'Establishing shot', short: 'EST' },
  { id: 'wide', label: 'Wide shot', short: 'WS' },
  { id: 'medium', label: 'Medium shot', short: 'MS' },
  { id: 'close', label: 'Close-up', short: 'CU' },
  { id: 'extreme', label: 'Extreme close-up', short: 'ECU' },
  { id: 'over', label: 'Over the shoulder', short: 'OTS' },
  { id: 'pov', label: 'Point of view', short: 'POV' },
  { id: 'top', label: "Bird's-eye view", short: 'TOP' },
  { id: 'low', label: 'Low angle', short: 'LOW' },
];
export const MOVES = [
  { id: 'static', label: 'Still', icon: '⏹' },
  { id: 'zoom-in', label: 'Zoom in', icon: '🔍' },
  { id: 'zoom-out', label: 'Zoom out', icon: '🔭' },
  { id: 'pan-left', label: 'Pan left', icon: '⬅️' },
  { id: 'pan-right', label: 'Pan right', icon: '➡️' },
  { id: 'pan-up', label: 'Pan up', icon: '⬆️' },
  { id: 'pan-down', label: 'Pan down', icon: '⬇️' },
  { id: 'shake', label: 'Shake', icon: '💥' },
];
export const TRANSITIONS = [
  { id: 'cut', label: 'Cut' },
  { id: 'fade', label: 'Cross-fade' },
  { id: 'black', label: 'Fade from black' },
];
export const PAPERS = ['#ffffff', '#f4ecd8', '#dfe6ee', '#2a2c38', '#000000'];
export const DUR_MIN = 0.5, DUR_MAX = 30, DEFAULT_DUR = 3;
export const MAX_PANELS = 200;
export const MAX_LINES = 12;
export const MAX_SOUNDS = 4;     // per panel
export const MAX_STICKERS = 12;  // per panel
export const MAX_CAST = 24;
export const MAX_CHOICES = 4;   // per panel
export const MAX_ROUTE = 400;   // panels in one play-through (stops endless loops)
export const CAST_COLORS = ['#ffb547', '#2fd3a0', '#ff6fa8', '#5cc8ff', '#c49bff', '#ff8a3d', '#a3e05c', '#f2e86d'];

const clampN = (v, lo, hi, d) => (Number.isFinite(+v) && v !== '' && v !== null ? Math.max(lo, Math.min(hi, +v)) : d);
const str = (v, max) => String(v == null ? '' : v).slice(0, max);
const oneOf = (v, list, d) => (list.some(x => x.id === v) ? v : d);
const isBlob = v => !!v && typeof v === 'object' && typeof v.arrayBuffer === 'function' && typeof v.size === 'number';
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** Round to the nearest half second, inside the allowed range. */
export const cleanDuration = (v, d = DEFAULT_DUR) => Math.round(clampN(v, DUR_MIN, DUR_MAX, d) * 2) / 2;

export function newPanel(o = {}) {
  return {
    id: uid(), ink: null, bg: null, paper: PAPERS[0],
    shot: '', move: 'static', duration: DEFAULT_DUR, transition: 'cut',
    action: '', dialogue: [], notes: '', prompt: '',
    sounds: [], stickers: [], scene: '', choices: [], next: '',
    ...o,
  };
}

export function newBoard(name = 'My storyboard', { aspect = '16:9', panels = null } = {}) {
  const now = Date.now();
  return { id: uid(), name: str(name, 60) || 'My storyboard', aspect: aspectOf(aspect).id, panels: panels && panels.length ? panels : [newPanel()], cast: [], music: null, created: now, modified: now };
}

export function cleanLine(l) {
  if (!l || typeof l !== 'object') return null;
  return { who: str(l.who, 40).trim(), line: str(l.line, 400) };
}

export function cleanPanel(p) {
  const r = p && typeof p === 'object' ? p : {};
  return {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 40) : uid(),
    ink: isBlob(r.ink) ? r.ink : null,
    bg: isBlob(r.bg) ? r.bg : null,
    paper: /^#[0-9a-f]{6}$/i.test(r.paper) ? r.paper.toLowerCase() : PAPERS[0],
    shot: oneOf(r.shot, SHOTS, ''),
    move: oneOf(r.move, MOVES, 'static'),
    duration: cleanDuration(r.duration),
    transition: oneOf(r.transition, TRANSITIONS, 'cut'),
    action: str(r.action, 2000),
    dialogue: (Array.isArray(r.dialogue) ? r.dialogue : []).map(cleanLine).filter(Boolean).slice(0, MAX_LINES),
    notes: str(r.notes, 2000),
    prompt: str(r.prompt, 200),
    sounds: (Array.isArray(r.sounds) ? r.sounds : []).map(cleanPanelSound).filter(Boolean).slice(0, MAX_SOUNDS),
    stickers: (Array.isArray(r.stickers) ? r.stickers : []).map(cleanSticker).filter(Boolean).slice(0, MAX_STICKERS),
    scene: str(r.scene, 80),
    // Part 3: where the story goes after this panel. choices: [{ label, to: panel id }] (the player picks);
    // next: '' = the following panel, a panel id = jump there, 'end' = the story ends here.
    choices: (Array.isArray(r.choices) ? r.choices : []).map(c => (c && typeof c.to === 'string' && c.to ? { label: str(c.label, 60), to: c.to.slice(0, 40) } : null)).filter(Boolean).slice(0, MAX_CHOICES),
    next: typeof r.next === 'string' ? r.next.slice(0, 40) : '',
  };
}

/** A copied sound: { name, blob, duration (s), from: 'sound-lab' | 'audio-lab' | 'file' }. */
export function cleanSoundRef(r) {
  if (!r || typeof r !== 'object' || !isBlob(r.blob)) return null;
  return { name: str(r.name, 60) || 'Sound', blob: r.blob, duration: clampN(r.duration, 0, 3600, 0), from: ['sound-lab', 'audio-lab', 'file'].includes(r.from) ? r.from : 'file' };
}
export function cleanPanelSound(x) {
  const ref = x && cleanSoundRef(x.ref);
  if (!ref) return null;
  return { id: typeof x.id === 'string' && x.id ? x.id.slice(0, 40) : uid(), ref, at: Math.round(clampN(x.at, 0, DUR_MAX, 0) * 10) / 10, gainDb: Math.round(clampN(x.gainDb, -30, 6, 0)) };
}
export function cleanMusic(m) {
  const ref = m && cleanSoundRef(m.ref);
  return ref ? { ref, gainDb: Math.round(clampN(m.gainDb, -30, 6, -6)), fadeOut: m.fadeOut !== false } : null;
}

/**
 * A sticker: a picture placed on top of the panel's picture and under the drawing.
 * { id, name, img (PNG Blob: one frame, or frames side by side), frames, durations (ms each), pixel (draw sharp),
 *   x, y (centre, fractions of the panel), w (width, fraction of the panel width), rot (degrees), flip, from }.
 */
export function cleanSticker(r) {
  if (!r || typeof r !== 'object' || !isBlob(r.img)) return null;
  const frames = Math.round(clampN(r.frames, 1, 64, 1));
  const durs = Array.isArray(r.durations) ? r.durations : [];
  return {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 40) : uid(),
    name: str(r.name, 60) || 'Sticker', img: r.img, frames,
    durations: Array.from({ length: frames }, (_, i) => Math.round(clampN(durs[i], 20, 5000, 100))),
    pixel: !!r.pixel,
    x: clampN(r.x, -0.5, 1.5, 0.5), y: clampN(r.y, -0.5, 1.5, 0.5), w: clampN(r.w, 0.02, 4, 0.3),
    rot: ((Math.round(clampN(r.rot, -720, 720, 0)) % 360) + 360) % 360,
    flip: !!r.flip,
    from: ['pixel-art', 'tileset', 'studio-art', 'file'].includes(r.from) ? r.from : 'file',
  };
}
export const cloneSticker = (st, { newId = false } = {}) => ({ ...st, id: newId ? uid() : st.id, durations: st.durations.slice() });

/** Which frame of an animated sticker shows `ms` milliseconds in (frames loop). */
export function stickerFrame(st, ms) {
  if (st.frames <= 1) return 0;
  const total = st.durations.reduce((a, b) => a + b, 0);
  let t = ((ms % total) + total) % total;
  for (let i = 0; i < st.frames; i++) { if (t < st.durations[i]) return i; t -= st.durations[i]; }
  return st.frames - 1;
}

export function cleanCast(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((c, i) => {
    const name = str(c && c.name, 40).trim();
    if (!name || seen.has(name.toLowerCase())) return null;
    seen.add(name.toLowerCase());
    return { id: typeof c.id === 'string' && c.id ? c.id.slice(0, 40) : uid(), name, color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color.toLowerCase() : CAST_COLORS[i % CAST_COLORS.length] };
  }).filter(Boolean).slice(0, MAX_CAST);
}
/** The colour for a speaker (cast colour, or null for names not in the cast). */
export function castColor(board, who) {
  const n = String(who || '').trim().toLowerCase();
  const c = n && (board.cast || []).find(x => x.name.toLowerCase() === n);
  return c ? c.color : null;
}
/** Rename a cast member everywhere their name is used in dialogue. Returns how many lines changed. */
export function renameSpeaker(board, from, to) {
  const f = String(from).trim().toLowerCase();
  let n = 0;
  for (const p of board.panels) for (const l of p.dialogue) if (l.who.trim().toLowerCase() === f) { l.who = to; n++; }
  return n;
}

/** Make anything that claims to be a board safe to use (old saves, imported files, damaged data). */
export function normalizeBoard(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const now = Date.now();
  const panels = (Array.isArray(r.panels) ? r.panels : []).slice(0, MAX_PANELS).map(cleanPanel);
  // Two panels can't share an id (it would break selection and reordering).
  const seen = new Set();
  for (const p of panels) { while (seen.has(p.id)) p.id = uid(); seen.add(p.id); }
  fixLinks(panels);
  return {
    id: typeof r.id === 'string' && r.id ? r.id : uid(),
    name: str(r.name, 60).trim() || 'My storyboard',
    aspect: aspectOf(r.aspect).id,
    panels: panels.length ? panels : [newPanel()],
    cast: cleanCast(r.cast),
    music: cleanMusic(r.music),
    created: Number.isFinite(r.created) ? r.created : now,
    modified: Number.isFinite(r.modified) ? r.modified : now,
  };
}

/** A copy whose panels and lines can be changed without touching the original (pictures are shared: Blobs never change). */
export function clonePanel(p, { newId = false } = {}) {
  return { ...p, id: newId ? uid() : p.id, dialogue: p.dialogue.map(l => ({ ...l })),
    sounds: (p.sounds || []).map(x => ({ ...x, id: newId ? uid() : x.id })), stickers: (p.stickers || []).map(st => cloneSticker(st, { newId })),
    choices: (p.choices || []).map(c => ({ ...c })), next: p.next || '' };
}
export const snapshotPanels = panels => panels.map(p => clonePanel(p));

/** Copies of all panels with new ids, choices and jumps re-pointed at the copies (for duplicating a board). */
export function copyPanels(panels) {
  const out = panels.map(p => clonePanel(p, { newId: true }));
  const map = new Map(panels.map((p, i) => [p.id, out[i].id]));
  for (const q of out) {
    q.choices = q.choices.filter(c => map.has(c.to)).map(c => ({ ...c, to: map.get(c.to) }));
    if (q.next && q.next !== 'end') q.next = map.get(q.next) || '';
  }
  return out;
}

/* ---------- editing helpers (return new arrays; the editor keeps them for undo) ---------- */

export function movePanel(panels, from, to) {
  const a = panels.slice();
  if (from < 0 || from >= a.length) return a;
  to = Math.max(0, Math.min(a.length - 1, to));
  const [p] = a.splice(from, 1);
  a.splice(to, 0, p);
  return a;
}
export function insertPanel(panels, index, panel) {
  const a = panels.slice();
  a.splice(Math.max(0, Math.min(a.length, index)), 0, panel);
  return a;
}
export function removePanel(panels, index) {
  const a = panels.slice();
  a.splice(index, 1);
  return a.length ? a : [newPanel()];
}

/* ---------- timing (the animatic) ---------- */

/** Start and end of each panel in seconds. */
export function timeline(board) {
  let t = 0;
  return board.panels.map((p, i) => { const s = t; t += p.duration; return { index: i, start: s, end: t }; });
}
export const totalDuration = board => board.panels.reduce((t, p) => t + p.duration, 0);

/** Which panel is showing at time t, and how far into it (seconds). t past the end = the last panel's end. */
export function panelAt(board, t) {
  const tl = timeline(board);
  const total = tl.length ? tl[tl.length - 1].end : 0;
  const tt = Math.max(0, Math.min(total, t));
  for (const s of tl) if (tt < s.end) return { index: s.index, local: tt - s.start, start: s.start };
  const last = tl[tl.length - 1];
  return { index: last.index, local: last.end - last.start, start: last.start };
}

const ease = x => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
export const ZOOM = 1.18; // how far zoom and pan moves go (the picture is scaled up this much so pans never show an edge)

/**
 * The camera for a move at progress u (0..1 through the panel): { scale, x, y } where x and y are offsets
 * as a fraction of the picture size (positive = the picture moves right / down). Pans keep the picture
 * covering the frame: with scale s the spare margin each side is (s - 1) / 2.
 */
export function cameraAt(move, u, seed = 0) {
  const k = ease(Math.max(0, Math.min(1, u)));
  const m = (ZOOM - 1) / 2;
  switch (move) {
    case 'zoom-in': return { scale: 1 + (ZOOM - 1) * k, x: 0, y: 0 };
    case 'zoom-out': return { scale: ZOOM - (ZOOM - 1) * k, x: 0, y: 0 };
    // "Pan left" = the camera turns left, so the picture slides right.
    case 'pan-left': return { scale: ZOOM, x: -m + 2 * m * k, y: 0 };
    case 'pan-right': return { scale: ZOOM, x: m - 2 * m * k, y: 0 };
    case 'pan-up': return { scale: ZOOM, x: 0, y: -m + 2 * m * k };
    case 'pan-down': return { scale: ZOOM, x: 0, y: m - 2 * m * k };
    case 'shake': {
      // Strong at the start, settling down; deterministic so playback and export agree.
      const a = 0.025 * Math.pow(1 - Math.max(0, Math.min(1, u)), 1.5);
      const ph = u * 60 + seed;
      return { scale: 1.06, x: a * Math.sin(ph * 1.7), y: a * Math.cos(ph * 2.3) };
    }
    default: return { scale: 1, x: 0, y: 0 };
  }
}

/** Length of a panel's transition in seconds (never more than a third of the panel). */
export const transitionSec = p => (p.transition === 'cut' ? 0 : Math.min(0.6, p.duration / 3));

/**
 * How a frame at `local` seconds into panel i is mixed: { from: index | null, alpha (0..1 of panel i), black (0..1) }.
 * fade: cross-fade from the previous panel; black: fade up from black. The first panel cross-fades from black.
 */
export function mixAt(board, i, local) {
  const p = board.panels[i];
  const T = transitionSec(p);
  if (!T || local >= T) return { from: null, alpha: 1, black: 0 };
  const a = Math.max(0, local / T);
  if (p.transition === 'black' || i === 0) return { from: null, alpha: 1, black: 1 - a };
  return { from: i - 1, alpha: a, black: 0 };
}

/**
 * The dialogue line showing at `local` seconds: panel time is shared out by line length (with a small
 * minimum each) so long lines stay up longer. Returns { index, who, line } or null.
 */
/** Start and end (seconds into the panel) of each dialogue line, shared out the same way as lineAt. */
export function lineTimes(p) {
  const lines = p.dialogue.filter(l => l.line.trim() || l.who);
  const w = lines.map(l => 8 + l.line.length), sum = w.reduce((a, b) => a + b, 0);
  let t = 0;
  return lines.map((l, i) => { const s = t; t += w[i] / sum; return { who: l.who, line: l.line, start: Math.round(s * p.duration * 1000) / 1000, end: Math.round(t * p.duration * 1000) / 1000 }; });
}

export function lineAt(p, local) {
  const lines = p.dialogue.filter(l => l.line.trim() || l.who);
  if (!lines.length) return null;
  const w = lines.map(l => 8 + l.line.length);
  const sum = w.reduce((a, b) => a + b, 0);
  let t = 0;
  const u = Math.max(0, local) / p.duration;
  for (let i = 0; i < lines.length; i++) {
    t += w[i] / sum;
    if (u < t || i === lines.length - 1) return { index: i, who: lines[i].who, line: lines[i].line };
  }
  return null;
}

/** Suggested reading time: about 15 characters a second plus a beat, so a panel with a lot of talk can be lengthened. */
export function readingTime(p) {
  const chars = p.dialogue.reduce((n, l) => n + l.line.length, 0);
  return chars ? cleanDuration(1 + chars / 15) : 0;
}

export const fmtTime = s => {
  const t = Math.max(0, Math.round(s * 10) / 10);
  const m = Math.floor(t / 60), r = t - m * 60;
  return m ? `${m}:${(r < 10 ? '0' : '') + r.toFixed(0)}` : `${r % 1 ? r.toFixed(1) : r.toFixed(0)} s`;
};

/** The text to show for a panel on its card: action, else the first line, else the template prompt (dim). */
export function panelSummary(p) {
  if (p.action.trim()) return { text: p.action.trim(), dim: false };
  const l = p.dialogue.find(x => x.line.trim());
  if (l) return { text: (l.who ? l.who + ': ' : '') + '“' + l.line.trim() + '”', dim: false };
  return { text: p.prompt, dim: true };
}

/** Names used in dialogue so far (for quick picking), most used first. */
export function speakers(board) {
  const n = new Map();
  for (const c of board.cast || []) n.set(c.name, 1000);
  for (const p of board.panels) for (const l of p.dialogue) if (l.who) n.set(l.who, (n.get(l.who) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
}

/* ---------- starter boards ---------- */

export const TEMPLATES = [
  { id: 'blank', icon: '📄', label: 'Blank', sub: 'One empty panel', panels: [{}] },
  { id: 'cutscene', icon: '🎬', label: 'Cutscene', sub: '6 panels with prompts', panels: [
    { shot: 'establishing', move: 'pan-right', duration: 4, transition: 'black', prompt: 'Where are we? Show the place and the time of day.' },
    { shot: 'wide', duration: 3, prompt: 'Who is here? Bring the characters in.' },
    { shot: 'medium', duration: 3, prompt: 'What do they want? First line of dialogue.' },
    { shot: 'close', move: 'zoom-in', duration: 2.5, prompt: 'Something changes. Show a face reacting.' },
    { shot: 'pov', duration: 2.5, prompt: 'What do they see? The surprise, threat or goal.' },
    { shot: 'wide', move: 'zoom-out', duration: 4, transition: 'fade', prompt: 'Hand back to the player: where do they go now?' },
  ] },
  { id: 'intro', icon: '🎮', label: 'Game intro', sub: '4 panels: setting to title', panels: [
    { shot: 'establishing', move: 'zoom-out', duration: 4, transition: 'black', prompt: 'The world, before the trouble starts.' },
    { shot: 'medium', duration: 3, prompt: 'Meet the hero.' },
    { shot: 'wide', move: 'shake', duration: 3, prompt: 'The trouble arrives.' },
    { shot: 'close', move: 'zoom-in', duration: 3, transition: 'fade', prompt: 'Title screen: the game\'s name.' },
  ] },
  { id: 'strip', icon: '💬', label: 'Comic strip', sub: '4 panels, set-up to punchline', aspect: '1:1', panels: [
    { shot: 'wide', prompt: 'Set-up: where and who.' },
    { shot: 'medium', prompt: 'Build-up: something happens.' },
    { shot: 'close', prompt: 'Turn: a reaction.' },
    { shot: 'wide', prompt: 'Punchline.' },
  ] },
];

export function fromTemplate(id, { name, aspect } = {}) {
  const t = TEMPLATES.find(x => x.id === id) || TEMPLATES[0];
  return newBoard(name || (t.id === 'blank' ? 'My storyboard' : t.label), { aspect: aspect || t.aspect || '16:9', panels: t.panels.map(o => newPanel({ ...o })) });
}

/* ---------- files (shared `storyboard` asset) ---------- */

export const FILE_EXT = '.storyboard.json';

/**
 * The editable data for a `storyboard` asset. encode(blob) → data URL string (async; the browser passes
 * a FileReader, tests pass a fake). Pictures are kept as separate layers so the drawing stays editable.
 */
export async function toAssetData(board, encode) {
  const a = aspectOf(board.aspect);
  const ref = async r => ({ name: r.name, duration: r.duration, from: r.from, audio: await encode(r.blob) });
  const panels = [];
  let t = 0;
  for (const p of board.panels) {
    const sounds = [];
    for (const x of p.sounds || []) sounds.push({ id: x.id, at: x.at, gainDb: x.gainDb, ...(await ref(x.ref)) });
    const stickers = [];
    for (const st of p.stickers || []) {
      const { img, ...rest } = st;
      stickers.push({ ...rest, image: await encode(img) });
    }
    panels.push({
      id: p.id, start: Math.round(t * 1000) / 1000, duration: p.duration,
      shot: p.shot, move: p.move, transition: p.transition, paper: p.paper, scene: p.scene || '',
      action: p.action, dialogue: p.dialogue.map(l => ({ who: l.who, line: l.line })), notes: p.notes,
      ink: p.ink ? await encode(p.ink) : null,
      background: p.bg ? await encode(p.bg) : null,
      stickers, sounds,
      choices: (p.choices || []).map(c => ({ label: c.label, to: c.to })), next: p.next || '',
    });
    t += p.duration;
  }
  return {
    aspect: a.id, width: a.w, height: a.h, duration: Math.round(t * 1000) / 1000,
    cast: (board.cast || []).map(c => ({ id: c.id, name: c.name, color: c.color })),
    music: board.music ? { gainDb: board.music.gainDb, fadeOut: board.music.fadeOut, ...(await ref(board.music.ref)) } : null,
    panels,
  };
}

/** Back from an asset (or the raw data). decode(dataUrl) → Blob (async). Throws a readable error for other files. */
export async function fromAsset(json, decode) {
  const asset = json && typeof json === 'object' ? json : null;
  if (!asset) throw new Error('That is not a storyboard file.');
  if (asset.kdl && asset.type && asset.type !== 'storyboard') throw new Error(`That is a ${asset.type} file, not a storyboard. Open it in the tool that made it.`);
  const data = asset.kdl ? asset.data : asset;
  if (!data || !Array.isArray(data.panels)) throw new Error('That is not a storyboard file.');
  const pic = async u => (typeof u === 'string' && u.startsWith('data:image/') ? decode(u) : null);
  const snd = async x => (x && typeof x.audio === 'string' && /^data:(audio\/|application\/octet-stream)/.test(x.audio) ? { name: x.name, duration: x.duration, from: x.from, blob: await decode(x.audio) } : null);
  const panels = [];
  for (const p of data.panels.slice(0, MAX_PANELS)) {
    const stickers = [];
    for (const st of (Array.isArray(p.stickers) ? p.stickers : []).slice(0, MAX_STICKERS)) stickers.push({ ...st, id: undefined, img: await pic(st && st.image) });
    const sounds = [];
    for (const x of (Array.isArray(p.sounds) ? p.sounds : []).slice(0, MAX_SOUNDS)) sounds.push({ at: x && x.at, gainDb: x && x.gainDb, ref: await snd(x) });
    // Panel ids are kept (choices and jumps point at them); normalizeBoard fixes any clashes.
    const q = cleanPanel({ ...p, ink: null, bg: null, stickers, sounds });
    q.ink = await pic(p.ink);
    q.bg = await pic(p.background);
    panels.push(q);
  }
  const music = data.music ? { gainDb: data.music.gainDb, fadeOut: data.music.fadeOut, ref: await snd(data.music) } : null;
  return normalizeBoard({ name: asset.name || data.name, aspect: data.aspect, panels, cast: data.cast, music });
}

/* ---------- sound timing (the animatic) ---------- */

export const dbToGain = db => Math.pow(10, (db || 0) / 20);

/** Every panel sound as { start (s on the board), offset 0, dur, gain, ref, panel, id }, in time order. */
export function soundEvents(board) {
  const tl = timeline(board), out = [];
  board.panels.forEach((p, i) => {
    for (const x of p.sounds || []) out.push({ id: x.id, panel: i, start: tl[i].start + Math.min(x.at, p.duration), dur: x.ref.duration, gain: dbToGain(x.gainDb), ref: x.ref });
  });
  return out.sort((a, b) => a.start - b.start);
}

/**
 * What to start when playback begins (or resumes) at time t: [{ ev, when (s from now), offset (s into the sound) }].
 * Sounds already playing at t start part-way through; finished ones are left out.
 */
export function soundsFrom(events, t) {
  return events.filter(e => e.start + e.dur > t + 1e-3).map(e => ({ ev: e, when: Math.max(0, e.start - t), offset: Math.max(0, t - e.start) }));
}

/** Music level (0..1 of its volume) at time t: loops under the whole board, fading out over the last 1.5 s. */
export function musicLevel(board, t) {
  const m = board.music; if (!m) return 0;
  const total = totalDuration(board);
  if (!m.fadeOut) return 1;
  const f = Math.min(1.5, total / 3);
  return t >= total ? 0 : t > total - f ? (total - t) / f : 1;
}

export const fileBase = name => (String(name || 'storyboard').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() || 'storyboard').slice(0, 50);

/* ---------- story choices (part 3) ---------- */

/** Choices and jumps must point at a panel that exists (after deleting one, they are dropped). Returns how many were fixed. */
export function fixLinks(panels) {
  const ids = new Set(panels.map(p => p.id));
  let n = 0;
  for (const p of panels) {
    const keep = p.choices.filter(c => ids.has(c.to));
    n += p.choices.length - keep.length; p.choices = keep;
    if (p.next && p.next !== 'end' && !ids.has(p.next)) { p.next = ''; n++; }
  }
  return n;
}

export const hasBranches = board => board.panels.some(p => p.choices.length || p.next);
const indexOfId = (board, id) => board.panels.findIndex(p => p.id === id);

/**
 * The panels a play-through visits, from panel `start`, following jumps; at a panel with choices it takes
 * picks[n] (a panel id) for the n-th choice point, or the first choice when `auto`, else stops there.
 * Returns { route: [panel indices], waiting: true if it stopped at a choice still to be made, choicePoints }.
 */
export function routeFrom(board, start = 0, picks = [], { auto = false } = {}) {
  const route = [];
  let i = Math.max(0, Math.min(board.panels.length - 1, start)), n = 0;
  while (i >= 0 && i < board.panels.length && route.length < MAX_ROUTE) {
    route.push(i);
    const p = board.panels[i];
    if (p.choices.length) {
      const to = n < picks.length ? picks[n] : auto ? p.choices[0].to : null;
      n++;
      if (to == null) return { route, waiting: true, choicePoints: n };
      i = indexOfId(board, to);
      continue;
    }
    if (p.next === 'end') break;
    i = p.next ? indexOfId(board, p.next) : i + 1;
  }
  return { route, waiting: false, choicePoints: n };
}

/** A board whose panels are the route (same panel objects), so timing, mixing and sound work unchanged. */
export function routeBoard(board, route) {
  return { ...board, panels: route.map(i => board.panels[i]) };
}

/** Panels nothing leads to (when the board branches): useful to warn about. */
export function unreachable(board) {
  if (!hasBranches(board)) return [];
  const seen = new Set(), stack = [0];
  while (stack.length) {
    const i = stack.pop();
    if (i < 0 || i >= board.panels.length || seen.has(i)) continue;
    seen.add(i);
    const p = board.panels[i];
    if (p.choices.length) p.choices.forEach(c => stack.push(indexOfId(board, c.to)));
    else if (p.next === 'end') continue;
    else stack.push(p.next ? indexOfId(board, p.next) : i + 1);
  }
  return board.panels.map((_, i) => i).filter(i => !seen.has(i));
}

/** Where a panel leads, as text for cards, print and the script. */
export function flowText(board, p) {
  const num = id => indexOfId(board, id) + 1;
  if (p.choices.length) return p.choices.map(c => `“${c.label || '…'}” → ${num(c.to)}`).join(' · ');
  if (p.next === 'end') return 'The end';
  if (p.next) return `Go to ${num(p.next)}`;
  return '';
}
