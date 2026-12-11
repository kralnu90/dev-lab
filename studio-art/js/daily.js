// Daily pixel challenge: a challenge a day (Day 1 = 30 Nov 2026), done in Pixel Art and tracked here.
//  - Today's brief: paste the one from the chat (title, size, palette hex codes, focus, light are read out of it),
//    or use the built-in challenge for the day. Character and gem challenges come with an outline.
//  - Start in Pixel Art: a sprite named "Day N · Title" with the palette (and the outline on the Sprite layer).
//  - Submit: finds that sprite in Pixel Art, makes a big crisp image with the brief and palette under it, named for
//    the day, to upload for the critique. One go per day, before midnight. Then log the score and the lesson.
//  - History and streak. Everything is stored in settings.daily = { briefs: { day: brief }, done: { day: entry } }.
import { h, toast, sheet, tileBtn, downloadBlob, confirmSheet } from '../../tileset-creator/js/ui.js';
import { listSprites, spriteSticker } from '../../storyboard/js/sources.js';
import { asepriteBytes, handOffToPixelArt } from './lab-io.js';
import { TEMPLATES, templateById, pixelTemplate, idForDeg } from './practice.js';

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

const load = settings => { const d = settings.get('daily', {}); return { briefs: d.briefs || {}, done: d.done || {} }; };
const save = (settings, d) => settings.set('daily', d);
export function briefFor(settings, day) { const d = load(settings); return d.briefs[day] || builtIn(day); }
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
export async function submissionImage(b, spriteBlob, { w = 16, h = 16 } = {}) {
  const img = await createImageBitmap(spriteBlob);
  const k = Math.max(1, Math.floor(640 / Math.max(img.width, img.height))), W = Math.max(img.width * k + 48, 560), artH = img.height * k + 48, foot = 128;
  const c = document.createElement('canvas'); c.width = W; c.height = artH + foot;
  const g = c.getContext('2d');
  g.fillStyle = '#1b1c24'; g.fillRect(0, 0, W, c.height);
  const ox = Math.round((W - img.width * k) / 2), oy = 24, cs = Math.max(4, k / 2);
  for (let y = 0; y < img.height * k; y += cs) for (let x = 0; x < img.width * k; x += cs) { g.fillStyle = ((x / cs + y / cs) % 2) ? '#e6e6ea' : '#f6f6f8'; g.fillRect(ox + x, oy + y, cs, cs); }
  g.imageSmoothingEnabled = false; g.drawImage(img, ox, oy, img.width * k, img.height * k);
  g.fillStyle = '#ffffff'; g.font = '700 26px system-ui, -apple-system, "Segoe UI", sans-serif'; g.textBaseline = 'top';
  g.fillText(`Day ${b.day} · ${b.title}`, 24, artH + 8);
  g.fillStyle = '#a3a8b8'; g.font = '500 18px system-ui, -apple-system, "Segoe UI", sans-serif';
  g.fillText(`${fmtDate(dateOfDay(b.day))} · ${img.width} × ${img.height}${b.focus ? ' · focus: ' + b.focus : ''}`.slice(0, 90), 24, artH + 44);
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

/* ------------------------------------------------------------------ screens */

export function openDaily({ settings, go = url => { location.href = url; }, onChange } = {}) {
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
          tileBtn('📤', 'Submit', () => submit(b)),
          tileBtn('📋', 'Paste today\'s brief', () => paste(day)),
          b.source === 'pasted' ? tileBtn('↩️', 'Use the built-in one', () => { const dd = load(settings); delete dd.briefs[day]; save(settings, dd); render(); }) : tileBtn('🗓️', 'History', () => openHistory()));
    s.body.replaceChildren(...[card, actions,
      b.source === 'pasted' ? h('details', { class: 'daily-bonus' }, h('summary', {}, '🎲 Bonus: today\'s built-in challenge'), (() => { const x = builtIn(day); return h('div', {}, h('p', {}, h('b', {}, x.title), ` · ${x.size} × ${x.size} · ${x.subject}`), h('p', { class: 'hint' }, `Focus: ${x.focus}. Just for practice: it doesn't count as your daily.`), h('button', { class: 'btn ghost', onclick: () => start({ ...x, title: x.title + ' (bonus)' }) }, '🎨 Start the bonus in Pixel Art')); })()) : null,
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
  async function submit(b) {
    if (busy) return; busy = true;
    let got;
    toast('Getting your sprite from Pixel Art…', { ms: 1500 });
    try { got = await picture(b); } catch (e) { toast('Could not read Pixel Art: ' + (e.message || e), { type: 'error' }); return; } finally { busy = false; }
    if (!got) { toast(`Nothing to submit yet: draw "${spriteName(b)}" in Pixel Art first (🎨 Start in Pixel Art makes it).`, { ms: 6000 }); return; }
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
  async function saveAgain(b) { try { const got = await picture(b); if (got) downloadBlob(got.blob, fileNameFor(b)); else toast('That sprite is no longer in Pixel Art'); } catch (e) { toast(e.message || String(e), { type: 'error' }); } }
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
      h('button', { class: 'btn wide', onclick: () => { const dd = load(settings); dd.done[day] = { ...(dd.done[day] || {}), score: sel.value === '' ? null : +sel.value, lesson: lesson.value.trim().slice(0, 300) }; save(settings, dd); ls.close(); render(); } }, 'Save'));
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
        h('button', { class: 'btn ghost', onclick: () => addPast(today, draw) }, '➕ Add a day I did before')].filter(Boolean));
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
      const d = load(settings); d.done[n] = { submitted: done.value === '1', at: dateOfDay(n).getTime(), title: title.value.trim().slice(0, 40), score: sel.value === '' ? null : +sel.value, lesson: lesson.value.trim().slice(0, 300) }; save(settings, d);
      as.close(); after();
    } }, 'Add'));
  }
  render();
  return s;
}
