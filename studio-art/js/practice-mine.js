// Your own practice templates: save an outline you drew (any layer of a painting), a Pixel Art sprite or a picture
// file as a Practice library page, with its own name, notes and palette. They open like the built-in shapes: the
// outline on a locked "Line art" layer (the bucket fills inside it), a ☀️ you can move, empty Colours and Cast
// shadow layers, and a coach card that shows your notes and your colours.
// The pictures live in IndexedDB (storage.js, store `templates`); a small index (names, notes, palettes) lives in
// settings `myTemplates`, so the coach can find a template straight away. Templates can be saved to a file and
// loaded on another device.
import { h, toast, sheet, tileBtn, downloadBlob, confirmSheet, pickFiles } from '../../tileset-creator/js/ui.js';
import { newPainting, newLayer, uid } from './model.js';
import { savePainting, listPaintings, loadPainting, listTemplateRecs, getTemplateRec, putTemplateRec, deleteTemplateRec } from './storage.js';
import { canvasToBlob } from './export.js';
import { asepriteBytes, handOffToPixelArt } from './lab-io.js';
import { listSprites, loadSprite } from '../../tileset-creator/js/pixelart.js';
import { compositeSpriteFrame } from '../../tileset-creator/js/slice.js';
import { coachHelpers, drawLight, lightById, pickLight, templateById } from './practice.js';

const W = 1600, H = 1200, MARGIN = 110, MAX_SIDE = 1600, MAX_COLOURS = 12;
export const MINE_CAT = { id: 'mine', title: 'My templates', icon: '⭐', blurb: 'Your own outlines: save a layer of any painting, a Pixel Art sprite or a picture, and practise on it again and again.' };
const store = () => KDL.store('studio-art');
const INDEX = 'myTemplates';

/* ------------------------------------------------------------------ colours */

const hex2 = v => v.toString(16).padStart(2, '0');
export const rgbHex = ([r, g, b]) => '#' + hex2(r) + hex2(g) + hex2(b);
const hexRgb = hx => [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16));
/** A plain name for a colour ("Dark blue", "Light orange", "Grey"), so palette chips read in the coach. */
export function colourName(hx) {
  const [r, g, b] = hexRgb(hx).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (l < 0.12) return 'Black';
  if (l > 0.93) return 'White';
  let hue = 0;
  if (d) hue = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue *= 60;
  const word = s < 0.15 ? 'Grey' : hue < 15 || hue >= 345 ? 'Red' : hue < 45 ? (l < 0.45 ? 'Brown' : 'Orange') : hue < 65 ? 'Yellow' : hue < 160 ? 'Green' : hue < 195 ? 'Teal' : hue < 255 ? 'Blue' : hue < 290 ? 'Purple' : 'Pink';
  const tone = l < 0.3 ? 'Dark ' : l > 0.72 ? 'Light ' : '';
  return tone + (tone ? word.toLowerCase() : word);
}
/** Name a list of colours, adding numbers where two get the same name. */
export function namePalette(hexes) {
  const names = hexes.map(colourName), seen = {};
  return hexes.map((c, i) => { const n = names[i], k = names.filter(x => x === n).length > 1 ? ` ${(seen[n] = (seen[n] || 0) + 1)}` : ''; return [n + k, c]; });
}
/**
 * Up to max main colours of some RGBA pixels, darkest first. Only solid pixels count (soft edges are blends), colours
 * close to one already picked are merged into it, and colours covering under 1% of the drawing are left out.
 */
export function mainColours(rgbaList, max = 8) {
  const counts = new Map(); let total = 0;
  for (const d of [].concat(rgbaList)) for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 230) continue;
    const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    const e = counts.get(key); if (e) { e.n++; e.r += d[i]; e.g += d[i + 1]; e.b += d[i + 2]; } else counts.set(key, { n: 1, r: d[i], g: d[i + 1], b: d[i + 2] });
    total++;
  }
  const picked = [];
  for (const e of [...counts.values()].sort((a, b) => b.n - a.n)) {
    if (picked.length >= max || e.n < total * 0.01) break;
    const c = [e.r / e.n, e.g / e.n, e.b / e.n].map(Math.round);
    if (picked.some(p => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < 48)) continue;
    picked.push(c);
  }
  const lum = ([r, g, b]) => r * 0.3 + g * 0.59 + b * 0.11;
  return picked.sort((a, b) => lum(a) - lum(b)).map(rgbHex);
}

/* ------------------------------------------------------------------ the index (sync) and records (IndexedDB) */

export const mineIndex = () => { const v = store().get(INDEX, []); return Array.isArray(v) ? v : []; };
const setIndex = list => store().set(INDEX, list);
const asTemplate = e => e && { id: e.id, kind: 'mine', cat: 'mine', title: e.name, icon: e.src === 'sprite' ? '👾' : e.src === 'picture' ? '🖼️' : '⭐', notes: e.notes || '', palette: e.palette || [], src: e.src, w: e.w, h: e.h, pxW: e.pxW || 0, pxH: e.pxH || 0 };
export const mineList = () => mineIndex().map(asTemplate);
export const mineById = id => asTemplate(mineIndex().find(e => e.id === id));
const entryOf = r => ({ id: r.id, name: r.name, notes: r.notes, palette: r.palette, src: r.src, w: r.w, h: r.h, pxW: r.pxW || 0, pxH: r.pxH || 0, created: r.created });

/** Make the settings index match what's in IndexedDB (after a reset or on another tab). */
export async function syncIndex() {
  const recs = await listTemplateRecs();
  setIndex(recs.map(entryOf));
  return recs;
}

/** The smallest box holding every pixel that isn't see-through, or null. */
function contentBox(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const canvas = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; return c; };

/**
 * Save a template. outline: a canvas (see-through background); it's cropped to the drawing. px: for sprites, the
 * sprite at its own size (a canvas) for the pixel version. Returns the new index entry.
 */
export async function saveTemplate({ id = null, name, notes = '', palette = [], src = 'drawn', outline, px = null }) {
  const old = id ? await getTemplateRec(id) : null;
  let outBlob = old ? old.outline : null, w = old ? old.w : 0, hh = old ? old.h : 0, thumb = old ? old.thumb : null, pxBlob = old ? old.px || null : null;
  let pxW = old ? old.pxW || 0 : 0, pxH = old ? old.pxH || 0 : 0;
  if (outline) {
    const b = contentBox(outline);
    if (!b) throw new Error('That layer is empty: draw something on it first');
    const k = Math.min(1, MAX_SIDE / Math.max(b.w, b.h));
    const c = canvas(Math.max(1, Math.round(b.w * k)), Math.max(1, Math.round(b.h * k))), g = c.getContext('2d');
    if (src === 'sprite') g.imageSmoothingEnabled = false;
    g.drawImage(outline, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height);
    outBlob = await canvasToBlob(c); w = c.width; hh = c.height;
    thumb = await canvasToBlob(thumbOf(c, src === 'sprite'));
  }
  if (px) { const b = contentBox(px) || { x: 0, y: 0, w: px.width, h: px.height }; const c = canvas(b.w, b.h); c.getContext('2d').drawImage(px, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h); pxBlob = await canvasToBlob(c); pxW = b.w; pxH = b.h; }
  const rec = { id: id || 'mine-' + uid(), name: String(name || 'My template').trim().slice(0, 40) || 'My template', notes: String(notes || '').slice(0, 600), palette: palette.slice(0, MAX_COLOURS).map(([n, c]) => [String(n).slice(0, 24), c]),
    src, w, h: hh, pxW, pxH, outline: outBlob, px: pxBlob, thumb, created: old ? old.created : Date.now(), modified: Date.now() };
  await putTemplateRec(rec);
  const list = mineIndex().filter(e => e.id !== rec.id);
  setIndex([entryOf(rec), ...list].sort((a, b) => (b.created || 0) - (a.created || 0)));
  return entryOf(rec);
}

export async function deleteTemplate(id) { await deleteTemplateRec(id); setIndex(mineIndex().filter(e => e.id !== id)); }

function thumbOf(c, crisp, w = 240) {
  const t = canvas(w, Math.round(w * 0.75)), g = t.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, t.width, t.height);
  const k = Math.min((t.width - 20) / c.width, (t.height - 20) / c.height);
  g.imageSmoothingEnabled = !crisp;
  g.drawImage(c, (t.width - c.width * k) / 2, (t.height - c.height * k) / 2, c.width * k, c.height * k);
  return t;
}
const bitmap = blob => createImageBitmap(blob);

/* ------------------------------------------------------------------ the practice page */

/** Draw the outline fitted into the 1600 × 1200 page (crisp pixels for sprites, whole-number scale). */
export function drawOutline(g, img, t) {
  let k = Math.min((W - 2 * MARGIN) / img.width, (H - 2 * MARGIN) / img.height);
  if (t.src === 'sprite' && k >= 1) k = Math.floor(k);
  const w = img.width * k, hh = img.height * k;
  g.save(); g.imageSmoothingEnabled = t.src !== 'sprite';
  g.drawImage(img, Math.round((W - w) / 2), Math.round((H - hh) / 2), Math.round(w), Math.round(hh));
  g.restore();
  g.save(); g.fillStyle = '#5b6b7e'; g.font = '600 24px system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'bottom';
  g.fillText(`${t.title} · my template`, W - 20, H - 16); g.restore();
}

const LAYER = { cast: 'Cast shadow', colours: 'Colours', light: 'Light', lines: 'Line art' };

export async function buildMinePainting(t, dir) {
  const rec = await getTemplateRec(t.id);
  if (!rec) throw new Error('That template is no longer on this device');
  const img = await bitmap(rec.outline);
  const draw = async fn => { const c = canvas(W, H); fn(c.getContext('2d')); return canvasToBlob(c); };
  const p = newPainting({ name: `Practice · ${t.title}`, w: W, h: H, paper: '#ffffff' });
  const cast = newLayer(LAYER.cast, { blend: 'multiply' }), colours = newLayer(LAYER.colours);
  const lightL = newLayer(LAYER.light, { locked: true, data: await draw(g => drawLight(g, dir)) });
  const lines = newLayer(LAYER.lines, { locked: true, data: await draw(g => drawOutline(g, img, t)) });
  p.layers = [cast, colours, lightL, lines]; p.active = colours.id;
  return p;
}

const links = settings => settings.get('lessons', {});
function setLink(settings, pid, patch) { const all = links(settings); all[pid] = { ...(all[pid] || {}), ...patch }; settings.set('lessons', all); }

export async function startMine(t, dir, { settings, open }) {
  const p = await buildMinePainting(t, dir);
  await savePainting(p, null);
  setLink(settings, p.id, { id: 'practice', tpl: t.id, light: dir, step: 0, small: false });
  return open(p.id);
}

function moveLight(ed, settings, dir) {
  const ll = ed.doc.layers.find(l => l.name === LAYER.light);
  if (!ll) { toast('This painting\'s Light layer has been renamed or deleted', { type: 'warn' }); return; }
  const a = ed.painter.paintLayer(ll.id, g => { g.clearRect(0, 0, W, H); drawLight(g, dir); });
  ed.structural('Move the light', () => {}, { undo: () => a.undo(), redo: () => a.redo() });
  setLink(settings, ed.doc.id, { light: dir });
  toast(`Light now comes from the ${lightById(dir).label.toLowerCase()}`, { ms: 2200 });
}

export function mineLesson(t, settings) {
  const C = coachHelpers;
  const chips = t.palette.map(([n, c]) => [`🎨 ${n}`, C.colour(c)]);
  const lightBtn = ['☀️ Move the light', ed => pickLight(templateById('sphere'), (links(settings)[ed.doc.id] || {}).light || 'tl', d => moveLight(ed, settings, d))];
  const steps = [
    { t: 'Your template', say: t.notes ? `Your notes: ${t.notes}` : 'This is your own outline, on a locked layer on top: you can\'t paint over it, and the bucket fills right up to its lines.',
      tip: t.palette.length ? `Your ${t.palette.length === 1 ? 'colour shows' : `${t.palette.length} colours show`} up as buttons in the steps that use ${t.palette.length === 1 ? 'it' : 'them'}.` : 'No colours saved with this template: pick your own with the Colour button, or add some in Practice → ⭐ My templates → ✏️ Manage.' },
    { t: 'Flat colours', say: 'Fill each part with its base colour on the Colours layer. Gaps in the outline let the bucket leak: close them with a small brush on the Colours layer first.',
      do: [['📄 Colours layer', C.useLayer(LAYER.colours)], ['🪣 Bucket', ed => ed.setShapeMode('bucket')], ...chips], point: '.toolbar [data-tool=shape]' },
    { t: 'Where\'s the light?', say: 'The ☀️ shows where the light comes from. Move it anywhere you like: every page of the same template can be lit a different way. Decide which side of each part faces it.', do: [lightBtn] },
    { t: 'Shadows', say: 'Alpha lock on for the Colours layer, so paint only lands on what you\'ve filled. Paint the side turned away from the light darker and a little cooler; keep a thin lighter edge in the shadow for reflected light.',
      do: [['◩ Alpha lock on', C.alphaOn], ['🖌️ Paint', C.brush('paint', 40)], ['💨 Airbrush', C.brush('airbrush', 120)], ['🤏 Blender', C.brush('blender', 60)], ...chips] },
    { t: 'Highlights', say: 'A small, bright highlight where the light hits most directly. Round parts get a soft spot, flat parts a crisp edge.',
      do: [['🖌️ Paint (small)', C.brush('paint', 18)], ['🔆 Soft glow', C.brush('glow', 70)], ['🎨 White', C.colour('#ffffff')]] },
    { t: 'Cast shadow and check', say: 'On the Cast shadow layer (Multiply), paint the shadow on the ground away from the light, darkest where it touches. Then the greyscale check: clear lights, mid-tones and darks?',
      do: [['📄 Cast shadow layer', C.useLayer(LAYER.cast)], ['💨 Airbrush', C.brush('airbrush', 140)], ['🎨 Shadow grey', C.colour('#6e6787')], ['⚫ Greyscale check', ed => ed.setChecks(!ed.checks.grey, false)]], done: true },
  ];
  return { id: 'practice', practice: true, title: t.title, label: `⭐ My template · ${t.title}`, steps,
    finish({ ed, open, collapse, onPractice }) {
      const cur = (links(settings)[ed.doc.id] || {}).light || 'tl';
      const s = sheet({ title: 'Nice work! ⭐' });
      s.body.append(h('p', { class: 'coach-cheer' }, `Another ${t.title} done, saved in your paintings.`),
        h('p', { class: 'hint' }, 'Do it again with the light from a different side: same outline, new problem to solve.'),
        h('div', { class: 'grid two' },
          tileBtn('☀️', 'Same one, new light', () => pickLight(templateById('sphere'), cur, async d => { s.close(); await ed.save(); startMine(t, d, { settings, open }).catch(e => toast(e.message || String(e), { type: 'error' })); }, 'New light for a fresh page')),
          tileBtn('🖍️', 'Practice library', async () => { s.close(); await ed.save(); onPractice && onPractice(); }),
          tileBtn('🖌️', 'Keep painting here', () => { s.close(); collapse(); })));
    } };
}

/* ------------------------------------------------------------------ pixel version */

/** { w, h, layers, palette } for Pixel Art. Sprites come back at their own size; drawn outlines are shrunk to fit n. */
export async function pixelMine(t, n) {
  const rec = await getTemplateRec(t.id);
  if (!rec) throw new Error('That template is no longer on this device');
  let w, hh, sprite;
  if (rec.px) {
    const img = await bitmap(rec.px); w = img.width; hh = img.height;
    const c = canvas(w, hh), g = c.getContext('2d'); g.drawImage(img, 0, 0); sprite = g.getImageData(0, 0, w, hh).data;
  } else {
    // Shrink with area averaging and keep pixels the line covers well: a one-to-two pixel outline in the ink colour.
    const img = await bitmap(rec.outline), k = Math.min(n / img.width, n / img.height);
    w = Math.max(1, Math.round(img.width * k)); hh = Math.max(1, Math.round(img.height * k));
    const ss = 4, big = canvas(w * ss, hh * ss), bg = big.getContext('2d'); bg.drawImage(img, 0, 0, big.width, big.height);
    const d = bg.getImageData(0, 0, big.width, big.height).data; sprite = new Uint8ClampedArray(w * hh * 4);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      let a = 0, r = 0, gg = 0, b = 0;
      for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const o = ((y * ss + j) * big.width + x * ss + i) * 4, al = d[o + 3]; a += al; r += d[o] * al; gg += d[o + 1] * al; b += d[o + 2] * al; }
      if (a / (ss * ss) > 60) sprite.set([r / a, gg / a, b / a, 255], (y * w + x) * 4);
    }
  }
  const pal = [...t.palette.map(([, c]) => hexRgb(c)), ...mainColours([sprite], 6).map(hexRgb), [255, 255, 255]];
  const uniq = [...new Map(pal.map(c => [c.join(','), c])).values()];
  return { w, h: hh, palette: uniq, layers: [{ name: 'Spare outline', visible: false, opacity: 255, rgba: new Uint8ClampedArray(sprite) }, { name: 'Sprite', visible: true, opacity: 255, rgba: sprite }] };
}

export async function openMinePixel(t, n, { go = url => { location.href = url; } } = {}) {
  const art = await pixelMine(t, n);
  const s = sheet({ title: `👾 ${t.title} · ${art.w} × ${art.h}` });
  const prev = canvas(art.w, art.h); prev.getContext('2d').putImageData(new ImageData(art.layers[1].rgba, art.w, art.h), 0, 0);
  const show = canvas(300, Math.round(300 * art.h / art.w)), sg = show.getContext('2d'); sg.fillStyle = '#fff'; sg.fillRect(0, 0, show.width, show.height); sg.imageSmoothingEnabled = false; sg.drawImage(prev, 0, 0, show.width, show.height);
  const name = `My ${t.title} ${art.w}x${art.h}`;
  const bytes = () => asepriteBytes({ w: art.w, h: art.h, palette: art.palette, layers: art.layers });
  const send = h('button', { class: 'btn wide', onclick: async () => {
    send.disabled = true;
    try { handOffToPixelArt(name, await bytes()); s.close(); toast('Opening Pixel Art…', { ms: 1500 }); go('../pixel-art/'); }
    catch (e) { toast(e.message || String(e), { type: 'error', ms: 6000 }); send.disabled = false; }
  } }, '🎨 Open in Pixel Art');
  const file = h('button', { class: 'btn ghost', onclick: async () => { downloadBlob(new Blob([await bytes()], { type: 'application/octet-stream' }), `${name.replace(/\s+/g, '-')}.aseprite`); toast('Saved: Pixel Art and Aseprite can open it', { type: 'ok', ms: 4000 }); } }, '💾 Save .aseprite');
  s.body.append(h('div', { class: 'px-wrap' }, show),
    h('p', { class: 'hint' }, t.src === 'sprite'
      ? `Your sprite at its own size (${art.w} × ${art.h}), whatever pixel size is picked. It's on the "Sprite" layer with a hidden "Spare outline" copy, and your colours are in the palette.`
      : `Your outline shrunk to fit ${n} × ${n} (${art.w} × ${art.h}). It's made by shrinking, not hand-pixelled: thin lines can break and thick ones double up, so tidy it in Pixel Art before filling. A hidden "Spare outline" layer keeps a copy.`),
    send, file);
  return s;
}

/* ------------------------------------------------------------------ making a template */

/** The form: preview, name, notes and colours. Resolves to the saved entry, or null. */
function templateForm({ title, preview, crisp = false, name = '', notes = '', palette = [], extra = null, onSave }) {
  const s = sheet({ title, className: 'mine-form' });
  let pal = palette.slice(0, MAX_COLOURS);
  const nameIn = h('input', { class: 'field', type: 'text', value: name, maxlength: 40, 'aria-label': 'Name' });
  const notesIn = h('textarea', { class: 'field', rows: 3, maxlength: 600, 'aria-label': 'Notes', placeholder: 'Notes for next time: what to practise, where the light should come from, colour ideas…' });
  notesIn.value = notes;
  const palRow = h('div', { class: 'chip-row mine-pal', 'aria-label': 'Colours' });
  const add = h('input', { type: 'color', value: '#5aa84a', 'aria-label': 'Add a colour', class: 'mine-add' });
  add.onchange = () => { if (pal.length >= MAX_COLOURS) return toast(`Up to ${MAX_COLOURS} colours`, { type: 'warn' }); if (!pal.some(p => p[1] === add.value)) pal = namePalette([...pal.map(p => p[1]), add.value]); drawPal(); };
  const drawPal = () => palRow.replaceChildren(...pal.map(([n, c]) => h('button', { class: 'chip mine-swatch', title: `${n} ${c}: tap to remove`, 'aria-label': `Remove ${n}`, onclick: () => { pal = namePalette(pal.filter(p => p[1] !== c).map(p => p[1])); drawPal(); } }, h('i', { style: { background: c } }), n, ' ✕')),
    h('label', { class: 'chip mine-addlbl' }, '➕ Add', add));
  drawPal();
  if (preview) { preview.classList.add('mine-preview'); if (crisp) preview.style.imageRendering = 'pixelated'; }
  const save = h('button', { class: 'btn wide' }, '⭐ Save template');
  save.onclick = async () => {
    save.disabled = true;
    try { const e = await onSave({ name: nameIn.value, notes: notesIn.value, palette: pal }); s.close(); toast(`Saved "${e.name}" in Practice → ⭐ My templates`, { type: 'ok', ms: 3500 }); s.done && s.done(e); }
    catch (e) { console.error(e); toast(e.message || String(e), { type: 'error', ms: 5000 }); save.disabled = false; }
  };
  s.body.append(...[preview ? h('div', { class: 'px-wrap' }, preview) : null, extra,
    h('label', { class: 'lbl-block' }, 'Name', nameIn), h('label', { class: 'lbl-block' }, 'Notes', notesIn),
    h('p', { class: 'lbl-block' }, 'Colours (the coach shows these as buttons; tap one to remove it)'), palRow, save].filter(Boolean));
  return s;
}

const previewOf = (c, crisp) => { const p = thumbOf(c, crisp, 320); return p; };

/**
 * Save a layer of a painting as a template. getCanvas(layer) gives that layer's picture (a canvas) – the live
 * editor's canvases, or decoded from a saved painting.
 */
export async function openFromPainting(doc, getCanvas, { onSaved } = {}) {
  const named = n => doc.layers.find(l => l.name === n);
  const withContent = [];
  for (const l of doc.layers) { const c = await getCanvas(l); if (c && contentBox(c)) withContent.push([l, c]); }
  if (!withContent.length) { toast('This painting is empty: draw an outline first', { type: 'warn' }); return null; }
  const pick0 = (named('Ink') && withContent.find(([l]) => l.name === 'Ink')) || (named('Line art') && withContent.find(([l]) => l.name === 'Line art')) || withContent.find(([l]) => l.id === doc.active) || withContent[withContent.length - 1];
  let chosen = pick0;
  const prevHost = h('div', { class: 'px-wrap' });
  const palFor = ([l]) => {
    const others = withContent.filter(([o]) => o.id !== l.id && o.visible).map(([, c]) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
    return namePalette(mainColours(others.length ? others : [chosen[1].getContext('2d').getImageData(0, 0, chosen[1].width, chosen[1].height).data], 8));
  };
  let form = null;
  const layerRow = h('div', { class: 'chip-row', role: 'radiogroup', 'aria-label': 'Outline layer' },
    h('span', { class: 'light-lbl' }, '📄 Outline'),
    ...withContent.map(([l, c]) => { const b = h('button', { class: 'chip' + (l.id === chosen[0].id ? ' on' : ''), role: 'radio', 'aria-checked': String(l.id === chosen[0].id), onclick: () => { chosen = [l, c]; [...layerRow.querySelectorAll('.chip')].forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); }); prevHost.replaceChildren(previewOf(c)); } }, l.name); return b; }));
  prevHost.append(previewOf(chosen[1]));
  const extra = h('div', {}, h('p', { class: 'hint' }, 'Pick the layer with your outline (usually Ink). The colours start as the main ones in the rest of the painting.'), layerRow, prevHost);
  form = templateForm({ title: '⭐ Save as a practice template', name: doc.name.replace(/^(Practice|Pose|Scene|Sheet) · /, ''), palette: palFor(chosen), extra,
    onSave: ({ name, notes, palette }) => saveTemplate({ name, notes, palette, src: 'drawn', outline: chosen[1] }) });
  form.done = onSaved;
  return form;
}

/** Pick a Pixel Art sprite and one of its layers (or all of them). */
export async function openFromSprite({ onSaved } = {}) {
  const sprites = await listSprites();
  const s = sheet({ title: '👾 A sprite from Pixel Art', wide: true });
  if (!sprites.length) { s.body.append(h('p', { class: 'hint' }, 'No sprites in Pixel Art on this device yet.')); return s; }
  s.body.append(h('p', { class: 'hint' }, 'Pick a sprite. Its first frame becomes the template, scaled up with crisp pixels.'),
    h('div', { class: 'grid two' }, ...sprites.map(sp => tileBtn('👾', `${sp.name || 'Sprite'} (${sp.width || '?'} × ${sp.height || '?'})`, async () => {
      const doc = await loadSprite(sp.id);
      if (!doc) return toast('That sprite is no longer in Pixel Art', { type: 'error' });
      s.close();
      const f0 = doc.frames[0].id;
      const layerPic = id => { const sub = { ...doc, layers: doc.layers.filter(l => id === 'all' ? l.visible : l.id === id).map(l => ({ ...l, visible: true })) }; const c = canvas(doc.width, doc.height); c.getContext('2d').putImageData(new ImageData(compositeSpriteFrame(sub, f0), doc.width, doc.height), 0, 0); return c; };
      let chosen = 'all', pic = layerPic('all');
      // The sprite's own palette when it's a small one (the colours it was made with); otherwise its main colours.
      const own = (doc.palette || []).filter(c => (c >>> 24) > 0).map(c => rgbHex([c & 255, (c >>> 8) & 255, (c >>> 16) & 255]));
      const used = () => namePalette(own.length && own.length <= MAX_COLOURS ? [...new Set(own)] : mainColours([layerPic('all').getContext('2d').getImageData(0, 0, doc.width, doc.height).data], MAX_COLOURS));
      const prevHost = h('div', { class: 'px-wrap' }, previewOf(pic, true));
      const opts = [['all', 'All layers'], ...doc.layers.filter(l => { const c = layerPic(l.id); return !!contentBox(c); }).map(l => [l.id, l.name])];
      const row = h('div', { class: 'chip-row', role: 'radiogroup', 'aria-label': 'Layer' }, h('span', { class: 'light-lbl' }, '📄 Use'),
        ...opts.map(([id, label]) => { const b = h('button', { class: 'chip' + (id === chosen ? ' on' : ''), role: 'radio', 'aria-checked': String(id === chosen), onclick: () => { chosen = id; pic = layerPic(id); [...row.querySelectorAll('.chip')].forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); }); prevHost.replaceChildren(previewOf(pic, true)); } }, label); return b; }));
      const f = templateForm({ title: '⭐ Sprite as a template', name: sp.name || 'Sprite', palette: used(), crisp: true,
        extra: h('div', {}, h('p', { class: 'hint' }, 'Use the whole sprite, or just its outline layer if it has one (best for colouring practice).'), row, prevHost),
        onSave: ({ name, notes, palette }) => saveTemplate({ name, notes, palette, src: 'sprite', outline: pic, px: pic }) });
      f.done = onSaved;
    }))));
  return s;
}

/** Turn white paper see-through: darker = more solid (for photos and scans of line art on paper). */
export function paperToAlpha(c) {
  const g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const lum = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, a = Math.max(0, Math.min(255, (235 - lum) * 1.8)); d[i + 3] = Math.round(d[i + 3] * a / 255); }
  g.putImageData(im, 0, 0); return c;
}

export async function openFromPicture({ onSaved, files = null } = {}) {
  const [file] = files || await pickFiles({ accept: 'image/*' });
  if (!file) return null;
  let img;
  try { img = await createImageBitmap(file); } catch (e) { toast('That file isn\'t a picture this device can open', { type: 'error' }); return null; }
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const base = canvas(Math.round(img.width * k), Math.round(img.height * k)); base.getContext('2d').drawImage(img, 0, 0, base.width, base.height);
  const hasSeeThrough = (() => { const d = base.getContext('2d').getImageData(0, 0, base.width, base.height).data; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 250) return true; return false; })();
  let paper = !hasSeeThrough;
  const make = () => { const c = canvas(base.width, base.height); c.getContext('2d').drawImage(base, 0, 0); return paper ? paperToAlpha(c) : c; };
  let pic = make();
  const prevHost = h('div', { class: 'px-wrap' }, previewOf(pic));
  const tog = h('button', { class: 'chip' + (paper ? ' on' : ''), 'aria-pressed': String(paper), onclick: () => { paper = !paper; tog.classList.toggle('on', paper); tog.setAttribute('aria-pressed', String(paper)); pic = make(); prevHost.replaceChildren(previewOf(pic)); } }, '📄 White paper → see-through');
  const f = templateForm({ title: '⭐ Picture as a template', name: file.name.replace(/\.[^.]+$/, '').slice(0, 40), palette: namePalette(mainColours([base.getContext('2d').getImageData(0, 0, base.width, base.height).data], 6)),
    extra: h('div', {}, h('p', { class: 'hint' }, 'A photo or scan of line art on paper? Keep "white paper → see-through" on so only the lines are kept.'), h('div', { class: 'chip-row' }, tog), prevHost),
    onSave: ({ name, notes, palette }) => saveTemplate({ name, notes, palette, src: 'picture', outline: pic }) });
  f.done = onSaved;
  return f;
}

/** From a saved painting (when you're not in it). */
async function openFromSavedPainting({ onSaved } = {}) {
  const list = await listPaintings();
  const s = sheet({ title: '🖌️ From one of your paintings', wide: true });
  if (!list.length) { s.body.append(h('p', { class: 'hint' }, 'No paintings yet.')); return s; }
  const urls = [];
  s.body.append(h('p', { class: 'hint' }, 'Pick the painting, then the layer with your outline. (Inside a painting: ⤓ Export → ⭐ Practice template does the same.)'),
    h('div', { class: 'grid two' }, ...list.slice(0, 40).map(m => {
      const b = tileBtn('🖌️', m.name, async () => {
        const p = await loadPainting(m.id); if (!p) return;
        s.close(); urls.forEach(u => URL.revokeObjectURL(u));
        openFromPainting(p, async l => { if (!l.data) return null; const img = await createImageBitmap(l.data); const c = canvas(p.w, p.h); c.getContext('2d').drawImage(img, 0, 0); return c; }, { onSaved });
      });
      if (m.thumb) { const u = URL.createObjectURL(m.thumb); urls.push(u); const ico = b.querySelector('.ico, span'); if (ico) ico.replaceWith(h('img', { class: 'mine-pthumb', src: u, alt: '' })); }
      return b;
    })));
  return s;
}

export function openMakeTemplate({ onSaved } = {}) {
  const s = sheet({ title: '➕ Make a template' });
  s.body.append(h('p', { class: 'hint' }, 'Your template keeps its outline, a name, notes and its colours, and shows up in Practice → ⭐ My templates.'),
    h('div', { class: 'grid two' },
      tileBtn('🖌️', 'From a painting', () => { s.close(); openFromSavedPainting({ onSaved }); }),
      tileBtn('👾', 'Sprite from Pixel Art', () => { s.close(); openFromSprite({ onSaved }).catch(e => toast(e.message || String(e), { type: 'error' })); }),
      tileBtn('🖼️', 'From a picture', () => { s.close(); openFromPicture({ onSaved }); })));
  return s;
}

/* ------------------------------------------------------------------ manage, save to a file, load */

const toDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const fromDataURL = async u => (await fetch(u)).blob();

export async function templatesFile() {
  const recs = await listTemplateRecs();
  const out = [];
  for (const r of recs) out.push({ id: r.id, name: r.name, notes: r.notes, palette: r.palette, src: r.src, created: r.created, outline: await toDataURL(r.outline), px: r.px ? await toDataURL(r.px) : null });
  return new Blob([JSON.stringify({ kind: 'kdl-studio-templates', version: 1, from: `Studio Art v${KDL.VERSION}`, templates: out })], { type: 'application/json' });
}

/** Load templates from a file; ones already here (same id) are skipped. Returns { added, skipped }. */
export async function loadTemplatesFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { throw new Error('That isn\'t a templates file'); }
  if (!data || data.kind !== 'kdl-studio-templates' || !Array.isArray(data.templates)) throw new Error('That isn\'t a Studio Art templates file');
  const have = new Set(mineIndex().map(e => e.id));
  let added = 0, skipped = 0;
  for (const t of data.templates) {
    if (!t || typeof t.outline !== 'string' || !t.outline.startsWith('data:image/')) { skipped++; continue; }
    const id = typeof t.id === 'string' && /^mine-[\w-]{1,40}$/.test(t.id) ? t.id : null;
    if (id && have.has(id)) { skipped++; continue; }
    const pic = async u => { const b = await fromDataURL(u), img = await createImageBitmap(b), c = canvas(img.width, img.height); c.getContext('2d').drawImage(img, 0, 0); return c; };
    const palette = Array.isArray(t.palette) ? t.palette.filter(p => Array.isArray(p) && /^#[0-9a-f]{6}$/i.test(p[1])).map(p => [String(p[0] || colourName(p[1])), p[1].toLowerCase()]) : [];
    const src = ['drawn', 'sprite', 'picture'].includes(t.src) ? t.src : 'drawn';
    const e = await saveTemplate({ name: t.name, notes: t.notes, palette, src, outline: await pic(t.outline), px: typeof t.px === 'string' && t.px.startsWith('data:image/') ? await pic(t.px) : null });
    if (id) { // keep the original id, so loading the same file twice doesn't double up
      const rec = await getTemplateRec(e.id); await deleteTemplateRec(e.id); rec.id = id; rec.created = t.created || rec.created; await putTemplateRec(rec);
      setIndex(mineIndex().map(x => x.id === e.id ? { ...x, id, created: rec.created } : x).sort((a, b) => (b.created || 0) - (a.created || 0)));
    }
    added++;
  }
  return { added, skipped };
}

export function openManage({ onChange } = {}) {
  const s = sheet({ title: '✏️ My templates', wide: true });
  const urls = [];
  const render = async () => {
    urls.splice(0).forEach(u => URL.revokeObjectURL(u));
    const recs = await syncIndex();
    const rows = recs.map(r => {
      const u = r.thumb ? URL.createObjectURL(r.thumb) : null; if (u) urls.push(u);
      return h('div', { class: 'mine-row' },
        u ? h('img', { class: 'mine-rthumb', src: u, alt: '' }) : h('span', { class: 'mine-rthumb' }, '⭐'),
        h('div', { class: 'mine-rtext' }, h('b', {}, r.name), h('span', { class: 'hint' }, `${r.palette.length} colour${r.palette.length === 1 ? '' : 's'}${r.notes ? ' · ' + r.notes.slice(0, 60) + (r.notes.length > 60 ? '…' : '') : ''}`)),
        h('button', { class: 'btn ghost', 'aria-label': `Edit ${r.name}`, onclick: () => {
          const f = templateForm({ title: `✏️ ${r.name}`, name: r.name, notes: r.notes, palette: r.palette, preview: null,
            onSave: v => saveTemplate({ id: r.id, ...v, src: r.src }) });
          f.done = () => { render(); onChange && onChange(); };
        } }, '✏️'),
        h('button', { class: 'btn ghost', 'aria-label': `Delete ${r.name}`, onclick: async () => {
          if (!(await confirmSheet({ title: `Delete "${r.name}"?`, message: 'The template goes from the library. Paintings you made from it stay.', confirmLabel: 'Delete', danger: true }))) return;
          await deleteTemplate(r.id); toast('Template deleted'); render(); onChange && onChange();
        } }, '🗑️'));
    });
    s.body.replaceChildren(
      recs.length ? h('div', { class: 'mine-list' }, ...rows) : h('p', { class: 'hint' }, 'No templates yet.'),
      h('p', { class: 'hint' }, 'Templates live on this device. Save them to a file to keep a copy or move them to your phone, tablet or laptop, then load the file there.'),
      h('div', { class: 'btn-row left' },
        h('button', { class: 'btn ghost', disabled: !recs.length, onclick: async () => { downloadBlob(await templatesFile(), 'studio-art-templates.json'); toast('Templates saved to a file', { type: 'ok' }); } }, '💾 Save all to a file'),
        h('button', { class: 'btn ghost', onclick: async () => {
          const [f] = await pickFiles({ accept: '.json,application/json' }); if (!f) return;
          try { const r = await loadTemplatesFile(f); toast(`Loaded ${r.added} template${r.added === 1 ? '' : 's'}${r.skipped ? ` (${r.skipped} already here)` : ''}`, { type: 'ok' }); render(); onChange && onChange(); }
          catch (e) { toast(e.message || String(e), { type: 'error', ms: 5000 }); }
        } }, '📂 Load from a file')));
  };
  render();
  return s;
}

/** A card picture for the library (async: the thumbnail is in IndexedDB). */
export async function mineThumb(t) {
  const rec = await getTemplateRec(t.id);
  if (!rec || !rec.thumb) return null;
  const img = await createImageBitmap(rec.thumb), c = canvas(img.width, img.height); c.getContext('2d').drawImage(img, 0, 0);
  return c;
}
