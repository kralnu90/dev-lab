// Daily pixel challenge: a challenge a day (Day 1 = 30 Nov 2026), done in Pixel Art and tracked here.
//  - Today's brief: paste the one from the chat (title, size, palette hex codes, focus, light are read out of it),
//    or use the built-in challenge for the day. Character and gem challenges come with an outline.
//  - Start in Pixel Art: a sprite named "Day N · Title" with the palette (and the outline on the Sprite layer).
//  - Submit: finds that sprite in Pixel Art, makes a big crisp image with the brief and palette under it, named for
//    the day, to upload for the critique. One go per day, before midnight. Then log the score and the lesson.
//  - History and streak. Everything is stored in settings.daily = { briefs: { day: brief }, done: { day: entry } }.
import { h, toast, sheet, tileBtn, downloadBlob, confirmSheet, pickFiles } from '../../tileset-creator/js/ui.js';
import { listSprites, spriteSticker } from '../../storyboard/js/sources.js';
import { asepriteBytes, handOffToPixelArt } from './lab-io.js';
import { TEMPLATES, templateById, pixelTemplate, idForDeg, drawLines, drawLight, coachHelpers } from './practice.js';
import { newPainting, newLayer } from './model.js';
import { savePainting, loadPainting } from './storage.js';
import { canvasToBlob } from './export.js';
import { namePalette } from './practice-mine.js';

const START = new Date(2026, 10, 30);    // Day 1
const DAY_MS = 86400000;
const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const dayNumber = (d = new Date()) => Math.round((midnight(d) - midnight(START)) / DAY_MS) + 1;
export const dateOfDay = n => new Date(START.getFullYear(), START.getMonth(), START.getDate() + n - 1);
export const msToMidnight = (d = new Date()) => midnight(new Date(d.getTime() + DAY_MS)) - d;
const fmtLeft = ms => { const m = Math.max(0, Math.floor(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m} min`; };
const fmtDate = d => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/* ------------------------------------------------------------------ built-in challenges */

// [title, subject, size, palette, focus, light, outline template id or null]
const POOL = [
  ['Heart Container', 'a classic game heart, slightly chunky', 16, ['#1e1420', '#7a1f2b', '#c4323a', '#ff6b6b', '#ffd0d0'], 'symmetry: draw one half, mirror it, then add a highlight only on the light side', 'top-left', null],
  ['Pocket Money', 'a gold coin seen at a slight angle, showing its rim', 16, ['#2a1a08', '#7d5418', '#c4902a', '#f2cc5a', '#fff4c0'], 'the rim: a darker band along the bottom edge makes it a disc, not a circle', 'top-left', null],
  ['Skeleton Key', 'an old key on a diagonal, round bow at the bottom-left', 16, ['#1a1a22', '#6a5a3a', '#b8954a', '#ecd590'], 'clean one-pixel lines and a readable silhouette', 'top-left', null],
  ['Wish Upon', 'a five-pointed star, slightly cartoony', 16, ['#1e1830', '#c47a1a', '#f2b52a', '#ffe680', '#fffbe0'], 'even points: count the pixels on each arm so they match', 'top-left', null],
  ['Autumn Leaf', 'a single maple or oak leaf with a stem', 16, ['#2a1410', '#7a2a14', '#c4521e', '#f08a3a', '#f8c46a'], 'hue shifting: shadows lean red-brown, lights lean yellow', 'top-left', null],
  ['Dungeon Torch', 'a wall torch with a flame on top', 16, ['#1a1416', '#5a3a24', '#8a5a34', '#e04a1a', '#ff9a2a', '#ffe680'], 'the flame is the light: brightest at its core, wood lit from above', 'from the flame', null],
  ['Kaboom', 'a round black bomb with a fuse and a spark', 16, ['#121218', '#2e2e3e', '#5a5a74', '#ffb02a', '#fff2b0'], 'shading a dark object: you still need three values, just all dark', 'top-left', null],
  ['Spell Book', 'a closed book at a three-quarter angle, with a gem on the cover', 16, ['#1c1428', '#4a2a6a', '#7a4ab0', '#e0c06a', '#f4ecd8'], 'three faces of a box: cover, spine and page edges each get one value', 'top-left', null],
  ['Frog Friend', 'a sitting frog (outline provided)', 16, ['#142414', '#2f6b3a', '#6cc24a', '#c8f08a', '#f2e9a8'], 'two little balls (eyes) on a big squashed ball: highlights on all three', 'top-left', 'frog'],
  ['Night Wings', 'a cute bat with spread wings (outline provided)', 32, ['#140f1e', '#3a2560', '#7a5aa8', '#b89ae0', '#ff6b8a'], 'flat wing panels: one side lit, one side in shadow', 'top-left', 'bat'],
  ['Tabby', 'a sitting cat (outline provided)', 16, ['#2a1408', '#a0522d', '#f2a65a', '#ffd9a0', '#f7a1b5'], 'the head throws a shadow under the chin onto the body', 'top-left', 'cat'],
  ['Spring Chick', 'a round chick (outline provided)', 16, ['#2a1a08', '#c46a12', '#ffd23f', '#fff6b0', '#f28c28'], 'the wing is a small form on a big form: give it its own shadow', 'top-left', 'chick'],
  ['Brave Little Knight', 'a chibi knight with shield and sword (outline provided)', 32, ['#14161e', '#5b6b7e', '#b8c4d0', '#ffffff', '#d93b3b', '#3f7fd9'], 'shiny armour: very dark darks right next to bright highlights', 'top-left', 'knight'],
  ['Emerald Cut', 'a rectangular cut gem (outline provided)', 32, ['#0c2a1e', '#14603f', '#2fa86a', '#9cf0c0', '#e8fff2'], 'one flat colour per facet, then flip one or two for sparkle', 'top-left', 'mat-gem'],
  ['Rock Solid', 'a chunky boulder', 16, ['#1a1a20', '#4a4a56', '#7a7a88', '#b0b0bc', '#5a6a3a'], 'hard planes: treat the rock as a few flat faces, not a soft ball', 'top-left', null],
  ['Fluffy Cloud', 'a puffy white cloud', 16, ['#3a4a6a', '#8aa0c8', '#c8d8f0', '#ffffff'], 'round clumps, light from above: bottoms of each puff are darker', 'top', null],
  ['Crescent', 'a crescent moon with a soft glow', 16, ['#0e1028', '#2a3070', '#e8d890', '#fff8d0'], 'a 4-colour limit: make every colour count', 'none (it glows)', null],
  ['Catch of the Day', 'a fish side-on, facing right', 16, ['#101828', '#1a4a7a', '#3a8ac0', '#9ad0f0', '#f2f6ff', '#f08a3a'], 'suggest scales with a few pixels, don\'t draw them all', 'top-left', null],
  ['Daisy', 'a daisy flower head with a stem', 16, ['#1a2a14', '#3a7a2a', '#f2f2ea', '#c8c8d8', '#f2b52a'], 'radial symmetry: petals evenly spaced round the middle', 'top-left', null],
  ['What\'s Up Doc', 'a carrot with leafy top', 16, ['#2a140a', '#a0441a', '#f07a2a', '#ffb06a', '#3a8a2a', '#8ad04a'], 'a cone lying down: the shadow runs along one side', 'top-left', null],
  ['Heater Shield', 'a knight\'s shield with a simple emblem', 16, ['#14161e', '#5b6b7e', '#c4ccd8', '#2a4a9a', '#e0c06a'], 'a metal rim around a painted face: two materials, one light', 'top-left', null],
  ['Candlelight', 'a short candle with a flame and a drip of wax', 16, ['#1a1420', '#c8b890', '#f4ecd8', '#ff9a2a', '#ffe680'], 'the flame lights the top of the candle more than the bottom', 'from the flame', null],
  ['Message in a Scroll', 'a rolled-up scroll tied with a ribbon', 16, ['#2a1a10', '#a8784a', '#e8c890', '#fff0d0', '#c4323a'], 'cylinder ends: the rolled ends show spirals as small ellipses', 'top-left', null],
  ['Supply Crate', 'a wooden crate at a three-quarter angle', 16, ['#1e1208', '#5a3a1c', '#a0703a', '#d8a868', '#4a4a56'], 'three faces, three values: light top, mid front, dark side', 'top-left', null],
  ['Ice Block', 'a cube of ice', 16, ['#0e2a3a', '#3a8ac0', '#9ad8f0', '#e8fbff', '#ffffff'], 'glassy: bright edges and a sharp highlight, darker inside', 'top-left', null],
  ['Say Cheese', 'a wedge of cheese with holes', 16, ['#2a1a08', '#c4902a', '#f2cc5a', '#fff0a0'], 'flat planes, and holes that are darker on the side nearest the light', 'top-left', null],
  ['Little Tree', 'a small round tree on a trunk', 16, ['#101e12', '#2f5230', '#5a9a3a', '#a8d06a', '#5a3a24'], 'leaves as a few big clusters, each with its own light and dark', 'top-left', null],
  ['Raindrop', 'a single water drop', 16, ['#0a1e3a', '#1a5a9a', '#4aa0e0', '#bfe8ff', '#ffffff'], 'a lens: darker on the side facing the light, glowing on the far side', 'top-left', null],
  ['Shiny Ring', 'a gold ring with a small red gem', 16, ['#2a1a08', '#7d5418', '#e0b23a', '#fff4c0', '#c4323a'], 'tiny highlights: one or two pixels of white is enough', 'top-left', null],
  ['Pumpkin', 'a round pumpkin with a short stalk', 16, ['#2a1408', '#a0441a', '#f07a2a', '#ffb06a', '#3a6a2a'], 'ridges: each segment is its own little cylinder', 'top-left', null],
];

export function builtIn(day) {
  const i = ((day - 13) % POOL.length + POOL.length) % POOL.length;
  const [title, subject, size, palette, focus, light, outline] = POOL[i];
  return { day, title, subject, size, palette, focus, light, outline, source: 'built-in' };
}
export const POOL_SIZE = POOL.length;

/* ------------------------------------------------------------------ reading a pasted brief */

const LIGHT_WORDS = [['top-left', 'tl'], ['top left', 'tl'], ['upper left', 'tl'], ['top-right', 'tr'], ['top right', 'tr'], ['upper right', 'tr'], ['above', 't'], ['top', 't'], ['left', 'l'], ['right', 'r'], ['below', 'a90']];

/** Read a brief out of whatever was pasted. Returns { day?, title, size, w, h, palette, focus, light, outline } (fields may be empty). */
export function parseBrief(text) {
  const t = String(text || '');
  const day = (/\bday\s*(\d{1,4})\b/i.exec(t) || [])[1];
  const size = /\b(\d{1,3})\s*[x×]\s*(\d{1,3})\b/i.exec(t);
  const palette = [...new Set((t.match(/#[0-9a-f]{6}\b/gi) || []).map(c => c.toLowerCase()))].slice(0, 16);
  let title = (/[“"']([^”"'\n]{2,40})[”"']/.exec(t) || [])[1];
  if (!title) { const m = /\bday\s*\d+\s*(?:\([^)]*\))?\s*[:\-–—·]\s*([^\n,.(]{2,40})/i.exec(t); if (m) title = m[1]; }
  if (!title) title = (t.split('\n').map(s => s.replace(/[#*_>`]/g, '').trim()).find(s => s && !/^#?[0-9a-f]{6}$/i.test(s)) || '').slice(0, 40);
  title = title.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const subject = ((/(?:subject|draw|brief)\s*[:\-–]\s*([^\n]+)/i.exec(t) || [])[1] || '').replace(/[*_`]/g, '').trim().replace(/[.;]\s*$/, '').replace(/^(?:an?|the)\s+/i, m => m.toLowerCase()).slice(0, 160);
  const focus = ((/focus\s*[:\-–]?\s*([^\n]+)/i.exec(t) || [])[1] || '').replace(/[*_`]/g, '').trim().replace(/[.;]\s*$/, '').slice(0, 160);
  const lm = /light(?:ing)?\s+(?:is\s+|comes\s+)?from\s+(?:the\s+)?([a-z\- ]{2,14})/i.exec(t);
  const lightWord = lm ? lm[1].trim().toLowerCase() : '';
  const light = lightWord ? (LIGHT_WORDS.find(([w]) => lightWord.startsWith(w)) || [lightWord])[0] : '';
  // An outline was mentioned: try to match a library shape by name.
  let outline = null;
  if (/outline\s+(?:is\s+)?(?:provided|included|given|attached)/i.test(t)) {
    const words = (title + ' ' + t.slice(0, 300)).toLowerCase();
    const hit = TEMPLATES.filter(x => !x.kind).find(x => words.includes(x.title.toLowerCase()) || words.includes(x.id));
    outline = hit ? hit.id : null;
  }
  const w = size ? Math.min(256, Math.max(8, +size[1])) : 16, hh = size ? Math.min(256, Math.max(8, +size[2])) : w;
  return { day: day ? +day : null, title: title || 'Daily challenge', subject, size: Math.max(w, hh), w, h: hh, palette, focus, light, outline, source: 'pasted', text: t.slice(0, 2000) };
}

/* ------------------------------------------------------------------ storage */

const load = settings => { const d = settings.get('daily', {}); return { briefs: d.briefs || {}, done: d.done || {}, smooth: d.smooth || {} }; };
const save = (settings, d) => settings.set('daily', d);
export function briefFor(settings, day) { const d = load(settings); return d.briefs[day] || builtIn(day); }

/* ------------------------------------------------------------------ moving the history between devices */
// Each device keeps its own history. To bring them together, copy a history code (or save a file) on one device and
// paste (or load) it on another: the days are merged, nothing is thrown away. Per day: submitted if either says so
// (the earliest submission time is kept); the score and lesson come from whichever was edited last.
const CODE_PREFIX = 'KDLDAY1.';
const b64e = str => btoa(String.fromCharCode(...new TextEncoder().encode(str)));
const b64d = str => new TextDecoder().decode(Uint8Array.from(atob(str), c => c.charCodeAt(0)));
const cleanEntry = e => {
  if (!e || typeof e !== 'object') return null;
  const num = (v, lo, hi) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, +v)) : null);
  const out = { submitted: !!e.submitted, at: num(e.at, 0, 4e12) || 0, title: String(e.title || '').slice(0, 40) };
  if (e.size != null) out.size = num(e.size, 8, 256);
  if (typeof e.sprite === 'string') out.sprite = e.sprite.slice(0, 80);
  const sc = num(e.score, 0, 10); out.score = sc === null ? null : Math.round(sc);
  if (e.lesson) out.lesson = String(e.lesson).slice(0, 300);
  if (e.edited) out.edited = num(e.edited, 0, 4e12) || 0;
  if (e.style === 'smooth' || e.style === 'pixel') out.style = e.style;
  return out;
};
/** Everything worth moving: the days (done) and the briefs you pasted. */
export function historyData(settings) {
  const d = load(settings), briefs = {};
  for (const [k, b] of Object.entries(d.briefs)) if (b && b.source === 'pasted') briefs[k] = b;
  return { kind: 'kdl-daily-history', version: 1, sent: Date.now(), done: d.done, briefs };
}
export const historyCode = settings => CODE_PREFIX + b64e(JSON.stringify(historyData(settings)));
/** A history from a code or a file's text, or throws. */
export function parseHistory(text) {
  const t = String(text || '').trim().replace(/\s+/g, '');
  let data;
  try { data = JSON.parse(t.startsWith(CODE_PREFIX) ? b64d(t.slice(CODE_PREFIX.length)) : String(text).trim()); }
  catch (e) { throw new Error('That isn\'t a daily history code or file'); }
  if (!data || data.kind !== 'kdl-daily-history' || typeof data.done !== 'object') throw new Error('That isn\'t a daily history code or file');
  return data;
}
/** Merge a history into this device's. Returns { added, updated }. */
export function mergeHistory(settings, data) {
  const d = load(settings); let added = 0, updated = 0;
  for (const [k, raw] of Object.entries(data.done || {})) {
    const day = Math.round(+k); if (!(day >= 1 && day <= 100000)) continue;
    const r = cleanEntry(raw); if (!r) continue;
    const l = d.done[day];
    if (!l) { d.done[day] = r; added++; continue; }
    const before = JSON.stringify(l), m = { ...r, ...l };
    m.submitted = !!(l.submitted || r.submitted);
    const ats = [l, r].filter(e => e.submitted && e.at).map(e => e.at); m.at = ats.length ? Math.min(...ats) : (l.at || r.at || 0);
    m.title = l.title || r.title || '';
    const le = l.edited || 0, re = r.edited || 0;
    const pick = re > le ? r : le > re ? l : (l.score == null && r.score != null) || (!l.lesson && r.lesson) ? r : l;
    m.score = pick.score == null ? null : pick.score; m.lesson = pick.lesson || ''; if (pick.edited) m.edited = pick.edited;
    if (!m.lesson) delete m.lesson;
    d.done[day] = m;
    if (JSON.stringify(m) !== before) updated++;
  }
  for (const [k, b] of Object.entries(data.briefs || {})) if (!d.briefs[k] && b && typeof b === 'object' && b.title) d.briefs[k] = b;
  save(settings, d);
  return { added, updated };
}

/** The "other devices" part of the History sheet. */
function devicesSection(settings, after) {
  const report = r => toast(r.added || r.updated ? `Merged: ${r.added} day${r.added === 1 ? '' : 's'} added, ${r.updated} updated` : 'Nothing new: this device already had all of those days', { type: 'ok', ms: 3500 });
  const fromText = text => { try { const r = mergeHistory(settings, parseHistory(text)); report(r); after(); return true; } catch (e) { toast(e.message, { type: 'error', ms: 4000 }); return false; } };
  const copy = async () => {
    const code = historyCode(settings);
    try { await navigator.clipboard.writeText(code); toast('History code copied: paste it on your other device (Daily → History → Paste a code)', { type: 'ok', ms: 4500 }); }
    catch (e) { const cs = sheet({ title: '📋 Your history code' }); const ta = h('textarea', { class: 'field daily-code', rows: 6, readonly: true, 'aria-label': 'History code' }); ta.value = code; cs.body.append(h('p', { class: 'hint' }, 'Copy this and paste it on your other device.'), ta); setTimeout(() => ta.select(), 50); }
  };
  const share = navigator.share ? async () => { try { await navigator.share({ title: 'Daily history', text: historyCode(settings) }); } catch (e) { /* cancelled */ } } : null;
  const paste = () => {
    const ps = sheet({ title: '📥 Paste a history code' });
    const ta = h('textarea', { class: 'field daily-code', rows: 6, placeholder: 'KDLDAY1.…', 'aria-label': 'History code' });
    ps.body.append(h('p', { class: 'hint' }, 'Paste the code from your other device. Days are merged: nothing on this device is lost.'), ta,
      h('button', { class: 'btn wide', onclick: () => { if (fromText(ta.value)) ps.close(); } }, '🔄 Merge'));
  };
  const file = () => { downloadBlob(new Blob([JSON.stringify(historyData(settings))], { type: 'application/json' }), `daily-history-day-${dayNumber()}.json`); toast('History saved as a file', { type: 'ok' }); };
  const loadFile = async () => { const [f] = await pickFiles({ accept: '.json,application/json,text/plain' }); if (f) fromText(await f.text()); };
  return h('section', { class: 'daily-devices' },
    h('h4', {}, '📲 Phone, tablet and laptop'),
    h('p', { class: 'hint' }, 'Each device keeps its own history. To bring them together, copy your history code here and paste it on the other device (or save a file and load it there). The days are merged both ways: nothing is lost.'),
    h('div', { class: 'btn-row left' },
      h('button', { class: 'btn ghost', onclick: copy }, '📋 Copy history code'),
      share ? h('button', { class: 'btn ghost', onclick: share }, '📤 Share') : null,
      h('button', { class: 'btn ghost', onclick: paste }, '📥 Paste a code')),
    h('div', { class: 'btn-row left' },
      h('button', { class: 'btn ghost', onclick: file }, '💾 Save as file'),
      h('button', { class: 'btn ghost', onclick: loadFile }, '📂 Load a file')));
}

export const spriteName = b => `Day ${b.day} · ${b.title}`.slice(0, 60);
export function streak(settings, today = dayNumber()) {
  const done = load(settings).done; let n = 0, d = done[today] ? today : today - 1;
  while (done[d] && done[d].submitted) { n++; d--; }
  return n;
}
export function todayStatus(settings) { const day = dayNumber(); const e = load(settings).done[day]; return { day, submitted: !!(e && e.submitted) }; }

/* ------------------------------------------------------------------ Pixel Art */

const hexRgb = hx => [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16));

/** The starting sprite for a brief: palette, and the outline on the Sprite layer when there is one. */
export async function briefAseprite(b) {
  const w = b.w || b.size, hh = b.h || b.size;
  const tpl = b.outline && templateById(b.outline);
  const light = (LIGHT_WORDS.find(([word]) => (b.light || '').toLowerCase().startsWith(word)) || [, 'tl'])[1];
  const empty = () => new Uint8ClampedArray(w * hh * 4);
  let sprite = empty();
  if (tpl && w === hh) sprite = new Uint8ClampedArray(pixelTemplate(tpl, light || idForDeg(225), w).sprite);
  const layers = tpl && w === hh
    ? [{ name: 'Spare outline', visible: false, opacity: 255, rgba: new Uint8ClampedArray(sprite) }, { name: 'Sprite', visible: true, opacity: 255, rgba: sprite }]
    : [{ name: 'Sprite', visible: true, opacity: 255, rgba: sprite }];
  const palette = (b.palette.length ? b.palette : ['#24252d', '#ffffff']).map(hexRgb);
  return asepriteBytes({ w, h: hh, palette, layers });
}

async function findSprite(b) {
  const all = await listSprites(), name = spriteName(b);
  return all.find(s => s.name === name) || all.find(s => (s.name || '').startsWith(`Day ${b.day} `)) || null;
}

/** The submission picture: the sprite big and crisp, with the day, title and palette underneath. */
export async function submissionImage(b, spriteBlob, { w = 16, h = 16, smooth = false } = {}) {
  const img = await createImageBitmap(spriteBlob);
  // Pixel art is scaled up by a whole number with crisp pixels; a smooth painting is scaled to fit, smoothly.
  const k = smooth ? Math.min(1, 900 / Math.max(img.width, img.height)) : Math.max(1, Math.floor(640 / Math.max(img.width, img.height)));
  const W = Math.max(Math.round(img.width * k) + 48, 560), artH = Math.round(img.height * k) + 48, foot = 128;
  const c = document.createElement('canvas'); c.width = W; c.height = artH + foot;
  const g = c.getContext('2d');
  g.fillStyle = '#1b1c24'; g.fillRect(0, 0, W, c.height);
  const ox = Math.round((W - img.width * k) / 2), oy = 24, cs = Math.max(4, k / 2);
  if (smooth) { g.imageSmoothingQuality = 'high'; g.drawImage(img, ox, oy, Math.round(img.width * k), Math.round(img.height * k)); }
  else {
    for (let y = 0; y < img.height * k; y += cs) for (let x = 0; x < img.width * k; x += cs) { g.fillStyle = ((x / cs + y / cs) % 2) ? '#e6e6ea' : '#f6f6f8'; g.fillRect(ox + x, oy + y, cs, cs); }
    g.imageSmoothingEnabled = false; g.drawImage(img, ox, oy, img.width * k, img.height * k);
  }
  g.fillStyle = '#ffffff'; g.font = '700 26px system-ui, -apple-system, "Segoe UI", sans-serif'; g.textBaseline = 'top';
  g.fillText(`Day ${b.day} · ${b.title}`, 24, artH + 8);
  g.fillStyle = '#a3a8b8'; g.font = '500 18px system-ui, -apple-system, "Segoe UI", sans-serif';
  g.fillText(`${fmtDate(dateOfDay(b.day))} · ${smooth ? 'smooth, in Studio Art' : `${img.width} × ${img.height}`}${b.focus ? ' · focus: ' + b.focus : ''}`.slice(0, 90), 24, artH + 44);
  b.palette.slice(0, 16).forEach((col, i) => { g.fillStyle = col; g.fillRect(24 + i * 34, artH + 78, 28, 28); g.strokeStyle = '#3a3c48'; g.strokeRect(24.5 + i * 34, artH + 78.5, 27, 27); });
  void w; void h;
  return new Promise(res => c.toBlob(res, 'image/png'));
}
export const fileNameFor = b => `Day ${b.day} - ${b.title}`.replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) + '.png';

/** The brief for Pixel Art's daily card (pixel-art/daily-card.js shows it over the sprite with this name). */
export const CARD_KEY = 'kdl:daily:card';
export function setCard(b) {
  try { localStorage.setItem(CARD_KEY, JSON.stringify({ day: b.day, title: b.title, spriteName: spriteName(b), subject: b.subject || '', w: b.w || b.size, h: b.h || b.size, palette: b.palette || [], focus: b.focus || '', light: b.light || '', outline: !!b.outline })); } catch (e) { /* storage full: the card is a nice-to-have */ }
}

/* ------------------------------------------------------------------ the smooth version, in Studio Art */
// The same brief drawn with brushes: a 1600 × 1200 painting with the light marked, the outline (when the brief has
// one) on a locked layer, and a coach card with the brief, its colours and the focus. Submitted from the coach (or the
// daily screen) as an image like the pixel one; it's still one go per day, whichever way you draw it.

/** The practice light id for a brief's light words ("top-left", "from the left"…), or null (none / it glows). */
export function lightIdOf(words) {
  const w = String(words || '').toLowerCase();
  if (!w || /none|glow/.test(w)) return w ? null : 'tl';
  const up = /top|above|upper/.test(w), down = /below|bottom|under|lower/.test(w), left = /left/.test(w), right = /right/.test(w);
  if (down) return left ? idForDeg(135) : right ? idForDeg(45) : idForDeg(90);
  if (up) return left ? 'tl' : right ? 'tr' : 't';
  return left ? 'l' : right ? 'r' : 'tl';
}
const SMOOTH = { colours: 'Colours', lines: 'Line art', light: 'Light', sketch: 'Sketch', ink: 'Ink' };

export async function buildSmoothPainting(b) {
  const W = 1600, H = 1200;
  const draw = async fn => { const c = document.createElement('canvas'); c.width = W; c.height = H; fn(c.getContext('2d')); return canvasToBlob(c); };
  const p = newPainting({ name: `${spriteName(b)} (smooth)`.slice(0, 60), w: W, h: H, paper: '#ffffff' });
  const tpl = b.outline && templateById(b.outline), L = lightIdOf(b.light);
  const layers = [newLayer(SMOOTH.colours)];
  if (tpl) layers.push(newLayer(SMOOTH.lines, { locked: true, data: await draw(g => drawLines(g, tpl, { title: false })) }));
  if (L) layers.push(newLayer(SMOOTH.light, { locked: true, data: await draw(g => drawLight(g, L)) }));
  const sketch = newLayer(SMOOTH.sketch), ink = newLayer(SMOOTH.ink);
  p.layers = [...layers, sketch, ink]; p.active = sketch.id;
  return p;
}

/** Start (or carry on with) today's smooth version. */
export async function startSmooth(settings, b, open) {
  const d = load(settings), have = d.smooth[b.day];
  if (have && await loadPainting(have)) return open(have);
  const p = await buildSmoothPainting(b);
  await savePainting(p, null);
  const all = settings.get('lessons', {}); all[p.id] = { id: 'practice', tpl: 'daily', day: b.day, step: 0, small: false }; settings.set('lessons', all);
  const dd = load(settings); dd.smooth[b.day] = p.id; save(settings, dd);
  return open(p.id);
}

/** A painting flattened for the submission: every visible layer but the ☀️ Light marker. */
function flattenLive(ed) {
  const c = document.createElement('canvas'); c.width = ed.doc.w; c.height = ed.doc.h; const g = c.getContext('2d');
  if (ed.doc.paper) { g.fillStyle = ed.doc.paper; g.fillRect(0, 0, c.width, c.height); }
  for (const l of ed.doc.layers) if (l.name !== SMOOTH.light) ed.painter._drawLayer(g, l, ed.painter.canvasOf(l.id));
  return c;
}
async function flattenSaved(id) {
  const p = await loadPainting(id); if (!p) return null;
  const c = document.createElement('canvas'); c.width = p.w; c.height = p.h; const g = c.getContext('2d');
  if (p.paper) { g.fillStyle = p.paper; g.fillRect(0, 0, c.width, c.height); }
  for (const l of p.layers) {
    if (!l.visible || l.name === SMOOTH.light || !l.data || l.opacity <= 0) continue;
    const img = await createImageBitmap(l.data); g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend || 'source-over'; g.drawImage(img, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  return c;
}

/** Lock in a smooth submission (one go per day): confirm, save the entry, download the image. */
async function lockSmooth(settings, b, blob, pid, after) {
  const d = load(settings);
  if (d.done[b.day] && d.done[b.day].submitted) { toast(`Day ${b.day} is already submitted: that was your one go`, { ms: 4000 }); return false; }
  const ok = await confirmSheet({ title: 'Lock it in?', message: 'One attempt per day, like any other daily challenge. Submit this painting?', confirmLabel: 'Submit' });
  if (!ok) return false;
  const dd = load(settings); dd.done[b.day] = { submitted: true, at: Date.now(), title: b.title, size: b.size, style: 'smooth', painting: pid }; save(settings, dd);
  downloadBlob(blob, fileNameFor(b));
  toast(`Submitted! Saved "${fileNameFor(b)}": upload it to Claude for your critique`, { type: 'ok', ms: 6000 });
  after && after();
  return true;
}

/** The submit sheet from inside the painting. */
export async function submitSmoothFromEditor(ed, settings, day) {
  const b = briefFor(settings, day);
  if (day !== dayNumber()) { toast(`This was Day ${day}'s challenge: submissions close at midnight`, { ms: 4000 }); return; }
  await ed.save();
  const blob = await submissionImage(b, await canvasToBlob(flattenLive(ed)), { smooth: true });
  const url = URL.createObjectURL(blob);
  const ss = sheet({ title: `Submit Day ${b.day}?`, onClose: () => URL.revokeObjectURL(url) });
  ss.body.append(h('img', { class: 'daily-sub', src: url, alt: `Day ${b.day} submission` }),
    h('p', { class: 'hint' }, 'Everything you can see goes in (hide the Sketch layer first if you don\'t want it); the ☀️ marker is left out. This is your one go for today.'),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => ss.close() }, 'Not yet'),
      h('button', { class: 'btn', onclick: async () => { if (await lockSmooth(settings, b, blob, ed.doc.id)) ss.close(); } }, '📤 Submit and save the image')));
}

/** The coach card for the smooth daily painting (practice.js hands { tpl: 'daily' } links here). */
export function dailyLesson(link, settings) {
  const C = coachHelpers, b = briefFor(settings, link.day), chips = namePalette(b.palette || []).map(([n, c]) => [`🎨 ${n}`, C.colour(c)]);
  const tpl = b.outline && templateById(b.outline), L = lightIdOf(b.light);
  const submitBtn = ['📤 Submit today\'s', ed => submitSmoothFromEditor(ed, settings, link.day)];
  const steps = [
    { t: `Day ${b.day} · ${b.title}`, say: `${b.subject ? `Draw ${b.subject}. ` : ''}This is today's pixel challenge drawn smooth: same subject, same colours, same focus, with brushes instead of pixels.`,
      tip: b.focus ? `Focus: ${b.focus}` : undefined },
    { t: 'Sketch it big', say: tpl ? 'The outline is on the locked Line art layer: colour inside it, or sketch your own version on the Sketch layer over it.' : 'On the Sketch layer, block in the big shapes first, big enough to fill most of the page. Simple shapes, then refine.',
      do: [['📄 Sketch layer', C.useLayer(SMOOTH.sketch)], ['✏️ Pencil', ed => { ed.setBrush('pencil', { size: 6, opacity: 0.9 }); ed.setColor('#2b2b33'); }]] },
    { t: 'Flat colours', say: chips.length ? 'On the Colours layer (under the sketch), fill each part with a flat colour from today\'s palette. Sticking to the palette is part of the challenge.' : 'On the Colours layer, fill each part with a flat colour. No palette today: keep it to a few colours anyway.',
      do: [['📄 Colours layer', C.useLayer(SMOOTH.colours)], ['🪣 Bucket', ed => ed.setShapeMode('bucket')], ['🖍️ Marker', C.brush('marker', 34)], ...chips] },
    { t: 'Light and shadow', say: `${L ? `The light comes from the ${b.light}: the ☀️ shows where.` : `Light: ${b.light || 'your choice'}.`} Alpha lock the Colours layer, then paint the darker colours on the sides turned away and the lightest where the light hits.${b.focus ? ' Remember the focus: ' + b.focus + '.' : ''}`,
      do: [['◩ Alpha lock on', C.alphaOn], ['🖌️ Paint', C.brush('paint', 30)], ['💨 Airbrush', C.brush('airbrush', 110)], ...chips] },
    { t: 'Clean lines', say: 'Turn the sketch down or hide it, and ink your best lines on the Ink layer. Or go lineless: plenty of smooth art has no outlines at all.',
      do: [['📄 Ink layer', C.useLayer(SMOOTH.ink)], ['🖊️ Fineliner', C.brush('fineliner', 5)], ['✏️ Sketch on/off', C.toggleLayer(SMOOTH.sketch)]] },
    { t: 'Submit', say: 'Happy with it? Submit before midnight: you get an image named for the day to upload for your critique. One go per day, the same as the pixel version.',
      do: [submitBtn, ['✏️ Sketch on/off', C.toggleLayer(SMOOTH.sketch)]], done: true },
  ].map(st => (st.tip === undefined ? (delete st.tip, st) : st));
  return { id: 'practice', practice: true, title: b.title, label: `📅 Day ${b.day} · smooth`, steps,
    finish({ ed, collapse }) {
      const s = sheet({ title: 'Ready to submit? 📅' });
      s.body.append(h('p', { class: 'hint' }, 'Submit now, or keep painting and submit from the last step (or the daily screen) before midnight.'),
        h('div', { class: 'grid two' }, tileBtn('📤', 'Submit now', () => { s.close(); submitSmoothFromEditor(ed, settings, link.day); }), tileBtn('🖌️', 'Keep painting', () => { s.close(); collapse(); })));
    } };
}

/* ------------------------------------------------------------------ screens */

export function openDaily({ settings, go = url => { location.href = url; }, onChange, open = null } = {}) {
  const s = sheet({ title: '📅 Daily challenge', wide: true, className: 'daily-sheet' });
  let timer = 0;
  const render = () => {
    const day = dayNumber(), d = load(settings), b = briefFor(settings, day), entry = d.done[day], st = streak(settings);
    const left = h('span', { class: 'daily-left' }, `${fmtLeft(msToMidnight())} left`);
    clearInterval(timer); timer = setInterval(() => { if (!s.body.isConnected) return clearInterval(timer); if (dayNumber() !== day) render(); else left.textContent = `${fmtLeft(msToMidnight())} left`; }, 30000);
    const outlineTpl = b.outline && templateById(b.outline);
    const preview = h('div', { class: 'daily-prev' });
    if (outlineTpl && (b.w || b.size) === (b.h || b.size)) { try { const px = pixelTemplate(outlineTpl, 'tl', b.size), c = document.createElement('canvas'); c.width = b.size; c.height = b.size; c.getContext('2d').putImageData(new ImageData(px.sprite, b.size, b.size), 0, 0); c.className = 'daily-outline'; preview.append(c); } catch (e) { console.error(e); } }
    const card = h('section', { class: 'daily-card' },
      h('div', { class: 'daily-top' }, h('b', {}, `Day ${day}`), h('span', {}, fmtDate(new Date())), left, st ? h('span', { class: 'daily-streak' }, `🔥 ${st} day${st === 1 ? '' : 's'}`) : null),
      h('h3', {}, b.title), b.subject ? h('p', {}, `Draw ${b.subject}.`) : null,
      h('div', { class: 'daily-facts' },
        h('span', {}, `📐 ${b.w || b.size} × ${b.h || b.size}`), b.light ? h('span', {}, `☀️ Light: ${b.light}`) : null,
        outlineTpl ? h('span', {}, '✏️ Outline provided') : null, h('span', { class: 'daily-src' }, b.source === 'pasted' ? '📋 From your chat brief' : '📅 Built-in')),
      b.focus ? h('p', { class: 'daily-focus' }, h('b', {}, 'Focus: '), b.focus) : null,
      b.palette.length ? h('div', { class: 'daily-pal' }, ...b.palette.map(c => h('span', { class: 'cp-sw', style: { background: c }, title: c }))) : h('p', { class: 'hint' }, 'No palette: pick your own (try Colour → Palettes in Studio Art for ideas).'),
      preview);
    const actions = entry && entry.submitted
      ? h('div', { class: 'daily-done' },
          h('p', {}, `✅ Submitted at ${new Date(entry.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}. That's your one go for today.`),
          h('div', { class: 'btn-row left' }, h('button', { class: 'btn ghost', onclick: () => saveAgain(b) }, '💾 Save the image again'), h('button', { class: 'btn', onclick: () => logScore(day) }, entry.score != null ? `✏️ Score ${entry.score}/10` : '📝 Log my score')))
      : h('div', { class: 'grid two daily-actions' },
          tileBtn('🎨', 'Start in Pixel Art', () => start(b)),
          open ? tileBtn('🖌️', d.smooth[day] ? 'Carry on in Studio (smooth)' : 'Draw it smooth in Studio', () => { s.close(); startSmooth(settings, b, open).catch(e => toast(e.message || String(e), { type: 'error' })); }) : null,
          tileBtn('📤', 'Submit', () => submit(b)),
          tileBtn('📋', 'Paste today\'s brief', () => paste(day)),
          b.source === 'pasted' ? tileBtn('↩️', 'Use the built-in one', () => { const dd = load(settings); delete dd.briefs[day]; save(settings, dd); render(); }) : tileBtn('🗓️', 'History', () => openHistory()));
    s.body.replaceChildren(...[card, actions,
      b.source === 'pasted' ? h('details', { class: 'daily-bonus' }, h('summary', {}, '🎲 Bonus: today\'s built-in challenge'), (() => { const x = builtIn(day); return h('div', {}, h('p', {}, h('b', {}, x.title), ` · ${x.size} × ${x.size} · ${x.subject}`), h('p', { class: 'hint' }, `Focus: ${x.focus}. Just for practice: it doesn't count as your daily.`), h('button', { class: 'btn ghost', onclick: () => start({ ...x, title: x.title + ' (bonus)' }) }, '🎨 Start the bonus in Pixel Art')); })()) : null,
      open && !(entry && entry.submitted) ? h('p', { class: 'hint' }, 'Fancy drawing it smooth today? 🖌️ Draw it smooth in Studio opens the same brief as a painting with a coach; submit that instead (still one go per day).') : null,
      h('p', { class: 'hint' }, 'How it works: start it in Pixel Art (the sprite is named after the day, with the palette ready, and the brief in a card you can tuck away), draw it, then tap 📤 Submit on the card (or here) before midnight. You get a big, clear image named for the day to upload to Claude for your critique. One go per day.'),
      entry && entry.submitted ? h('div', { class: 'btn-row left' }, h('button', { class: 'btn ghost', onclick: () => openHistory() }, '🗓️ History')) : null].filter(Boolean));
    onChange && onChange();
  };

  async function start(b) {
    try {
      const existing = await findSprite(b);
      setCard(b);
      if (existing && !(b.title || '').endsWith('(bonus)')) { toast(`"${existing.name}" is already in Pixel Art: opening it`, { ms: 2500 }); go('../pixel-art/'); return; }
      handOffToPixelArt(spriteName(b), await briefAseprite(b), localStorage, { auto: true }); s.close(); toast('Opening Pixel Art…', { ms: 1500 }); go('../pixel-art/');
    } catch (e) { toast(e.message || String(e), { type: 'error', ms: 6000 }); }
  }
  async function picture(b) {
    const sp = await findSprite(b);
    if (!sp) return null;
    const st = await spriteSticker(sp.id, { frame: 0 });
    return { sp, blob: await submissionImage(b, st.img) };
  }
  let busy = false;
  async function submitSmooth(b, pid) {
    const c = await flattenSaved(pid); if (!c) { toast('That painting is gone'); return; }
    const blob = await submissionImage(b, await canvasToBlob(c), { smooth: true }), url = URL.createObjectURL(blob);
    const ss = sheet({ title: `Submit Day ${b.day}?`, onClose: () => URL.revokeObjectURL(url) });
    ss.body.append(h('img', { class: 'daily-sub', src: url, alt: `Day ${b.day} submission` }),
      h('p', { class: 'hint' }, 'Your smooth painting from Studio Art (every visible layer but the ☀️ marker). This is your one go for today.'),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => ss.close() }, 'Not yet'),
        h('button', { class: 'btn', onclick: async () => { if (await lockSmooth(settings, b, blob, pid, render)) ss.close(); } }, '📤 Submit and save the image')));
  }
  async function submit(b) {
    if (busy) return; busy = true;
    let got;
    toast('Getting your sprite from Pixel Art…', { ms: 1500 });
    try { got = await picture(b); } catch (e) { toast('Could not read Pixel Art: ' + (e.message || e), { type: 'error' }); return; } finally { busy = false; }
    const pid = load(settings).smooth[b.day], painting = pid && await loadPainting(pid) ? pid : null;
    if (painting && !got) return submitSmooth(b, painting);
    if (painting && got) {
      const cs = sheet({ title: 'Which one?' });
      cs.body.append(h('p', { class: 'hint' }, 'You\'ve started both. Which is your submission? (One go per day.)'),
        h('div', { class: 'grid two' }, tileBtn('👾', 'The Pixel Art sprite', () => { cs.close(); submitPixel(b, got); }), tileBtn('🖌️', 'The smooth painting', () => { cs.close(); submitSmooth(b, painting); })));
      return;
    }
    if (!got) { toast(`Nothing to submit yet: draw "${spriteName(b)}" in Pixel Art first (🎨 Start in Pixel Art makes it), or draw it smooth in Studio.`, { ms: 6000 }); return; }
    submitPixel(b, got);
  }
  function submitPixel(b, got) {
    const url = URL.createObjectURL(got.blob);
    const ss = sheet({ title: `Submit Day ${b.day}?`, onClose: () => URL.revokeObjectURL(url) });
    ss.body.append(h('img', { class: 'daily-sub', src: url, alt: `Day ${b.day} submission` }),
      h('p', { class: 'hint' }, `From Pixel Art: "${got.sp.name}". This is your one go for today: once you submit, it's locked in.`),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn ghost', onclick: () => ss.close() }, 'Not yet'),
        h('button', { class: 'btn', onclick: async () => {
          const ok = await confirmSheet({ title: 'Lock it in?', message: 'One attempt per day, like any other daily challenge. Submit this one?', confirmLabel: 'Submit' });
          if (!ok) return;
          const d = load(settings); d.done[b.day] = { submitted: true, at: Date.now(), title: b.title, size: b.size, sprite: got.sp.id }; save(settings, d);
          downloadBlob(got.blob, fileNameFor(b));
          ss.close(); toast(`Submitted! Saved "${fileNameFor(b)}": upload it to Claude for your critique`, { type: 'ok', ms: 6000 }); render();
        } }, '📤 Submit and save the image')));
  }
  async function saveAgain(b) {
    try {
      const e = load(settings).done[b.day];
      if (e && e.style === 'smooth') { const c = e.painting && await flattenSaved(e.painting); if (!c) return toast('That painting is no longer here'); return downloadBlob(await submissionImage(b, await canvasToBlob(c), { smooth: true }), fileNameFor(b)); }
      const got = await picture(b); if (got) downloadBlob(got.blob, fileNameFor(b)); else toast('That sprite is no longer in Pixel Art');
    } catch (e) { toast(e.message || String(e), { type: 'error' }); }
  }
  function paste(day) {
    const ps = sheet({ title: '📋 Paste today\'s brief' });
    const ta = h('textarea', { class: 'field daily-paste', rows: 8, placeholder: 'Paste the challenge from your chat here: title, size (16x16), palette hex codes, focus, light…' });
    const out = h('div', { class: 'daily-parsed' });
    let parsed = null;
    const show = () => {
      parsed = ta.value.trim() ? parseBrief(ta.value) : null;
      if (!parsed) { out.replaceChildren(); return; }
      out.replaceChildren(...[h('p', {}, h('b', {}, parsed.title), ` · ${parsed.w} × ${parsed.h}${parsed.light ? ' · light: ' + parsed.light : ''}${parsed.outline ? ' · outline: ' + templateById(parsed.outline).title : ''}`),
        parsed.palette.length ? h('div', { class: 'daily-pal' }, ...parsed.palette.map(c => h('span', { class: 'cp-sw', style: { background: c }, title: c }))) : h('p', { class: 'hint' }, 'No colours found (hex codes like #3f86e0).'),
        parsed.focus ? h('p', { class: 'hint' }, 'Focus: ' + parsed.focus) : null,
        parsed.subject ? h('p', { class: 'hint' }, 'Draw ' + parsed.subject) : null,
        parsed.day && parsed.day !== day ? h('p', { class: 'hint warn' }, `That says Day ${parsed.day}; today is Day ${day}. It will be used for today.`) : null].filter(Boolean));
    };
    ta.addEventListener('input', show);
    const pick = h('select', { class: 'field', 'aria-label': 'Outline' }, h('option', { value: '' }, 'No outline'), ...TEMPLATES.filter(x => !x.kind).map(x => h('option', { value: x.id }, `Outline: ${x.title}`)));
    const use = () => {
      if (!parsed) { toast('Paste the brief first'); return null; }
      const d = load(settings); d.briefs[day] = { ...parsed, day, outline: pick.value || parsed.outline }; save(settings, d);
      ps.close(); return d.briefs[day];
    };
    ps.body.append(ta, out, h('label', { class: 'hint' }, 'Outline from the Practice library (optional): ', pick),
      h('button', { class: 'btn wide', onclick: () => { const b = use(); if (b) start(b); } }, '🚀 Paste and start in Pixel Art'),
      h('button', { class: 'btn ghost wide', onclick: () => { if (use()) { toast('Today\'s brief is set', { type: 'ok' }); render(); } } }, '✅ Just set it for today'),
      h('p', { class: 'hint' }, 'Paste and start makes the canvas at the right size with the palette ready, opens it in Pixel Art, and shows the brief in a little card you can tuck away.'));
    setTimeout(() => ta.focus(), 50);
  }
  function logScore(day) {
    const d = load(settings), e = d.done[day] || {};
    const ls = sheet({ title: `Day ${day} · score and lesson` });
    const sel = h('select', { class: 'field', 'aria-label': 'Score' }, h('option', { value: '' }, 'No score yet'), ...Array.from({ length: 11 }, (_, i) => h('option', { value: i, selected: e.score === i }, `${i}/10`)));
    const lesson = h('textarea', { class: 'field', rows: 3, placeholder: 'The main lesson from the critique…' }); lesson.value = e.lesson || '';
    ls.body.append(h('label', {}, 'Score ', sel), lesson,
      h('button', { class: 'btn wide', onclick: () => { const dd = load(settings); dd.done[day] = { ...(dd.done[day] || {}), score: sel.value === '' ? null : +sel.value, lesson: lesson.value.trim().slice(0, 300), edited: Date.now() }; save(settings, dd); ls.close(); render(); } }, 'Save'));
  }
  function openHistory() {
    const hs = sheet({ title: '🗓️ Daily history', wide: true });
    const draw = () => {
      const d = load(settings), today = dayNumber(), days = Object.keys(d.done).map(Number).sort((a, b) => b - a);
      const scored = days.map(n => d.done[n].score).filter(v => v != null);
      hs.body.replaceChildren(...[
        h('div', { class: 'daily-stats' }, h('span', {}, `🔥 Streak: ${streak(settings)}`), h('span', {}, `✅ Done: ${days.filter(n => d.done[n].submitted).length}`), scored.length ? h('span', {}, `⭐ Average: ${(scored.reduce((a, b) => a + b, 0) / scored.length).toFixed(1)}/10`) : null),
        days.length ? h('div', { class: 'daily-list' }, ...days.map(n => { const e = d.done[n]; return h('button', { class: 'lesson-row' + (e.submitted ? ' done' : ''), onclick: () => logScore(n) },
          h('span', { class: 'lr-ico' }, e.submitted ? '✅' : '⏭️'), h('span', { class: 'lr-text' }, h('b', {}, `Day ${n} · ${e.title || ''}`), h('small', {}, e.lesson || (e.submitted ? 'Tap to log the score and lesson' : 'Skipped'))), h('span', { class: 'lr-state' }, e.score != null ? `${e.score}/10` : '')); }))
          : h('p', { class: 'hint' }, 'No days yet. Submit today\'s, or add the days you did before.'),
        h('button', { class: 'btn ghost', onclick: () => addPast(today, draw) }, '➕ Add a day I did before'),
        devicesSection(settings, () => { draw(); render(); })].filter(Boolean));
    };
    draw();
  }
  function addPast(today, after) {
    const as = sheet({ title: 'Add an earlier day' });
    const dayIn = h('input', { class: 'field num', type: 'number', min: 1, max: today - 1, value: Math.max(1, today - 1), 'aria-label': 'Day' });
    const title = h('input', { class: 'field', type: 'text', maxlength: 40, placeholder: 'Title, e.g. Toadstool Time', 'aria-label': 'Title' });
    const done = h('select', { class: 'field', 'aria-label': 'Did you submit?' }, h('option', { value: '1' }, 'Submitted'), h('option', { value: '0' }, 'Skipped'));
    const sel = h('select', { class: 'field', 'aria-label': 'Score' }, h('option', { value: '' }, 'No score'), ...Array.from({ length: 11 }, (_, i) => h('option', { value: i }, `${i}/10`)));
    const lesson = h('textarea', { class: 'field', rows: 2, placeholder: 'Lesson (optional)' });
    as.body.append(h('label', {}, 'Day ', dayIn), title, done, sel, lesson, h('button', { class: 'btn wide', onclick: () => {
      const n = Math.round(+dayIn.value); if (!(n >= 1 && n < today)) { toast('Pick a day before today'); return; }
      const d = load(settings); d.done[n] = { submitted: done.value === '1', at: dateOfDay(n).getTime(), title: title.value.trim().slice(0, 40), score: sel.value === '' ? null : +sel.value, lesson: lesson.value.trim().slice(0, 300), edited: Date.now() }; save(settings, d);
      as.close(); after();
    } }, 'Add'));
  }
  render();
  return s;
}
