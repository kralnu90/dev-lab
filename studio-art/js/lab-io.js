// Part 3: Studio Art and the rest of the lab.
//  - bring a Pixel Art sprite or a Tileset Creator level in as a layer (read-only: their databases are never written)
//  - send a painting to Pixel Art as pixel art (handoff in localStorage, picked up when Pixel Art opens),
//    or save it as an .aseprite file
//  - save a layered PSD
import { h, sheet, toast, row, segmented, toggle, downloadBlob } from '../../tileset-creator/js/ui.js';
import { listSprites, spriteSticker, listTilesetProjects, tilesetLevels, levelPicture } from '../../storyboard/js/sources.js';
import { writePSD, writeAseprite, medianCut, quantize, hardAlpha, pixelSize } from './formats.js';
import { fileBase } from './model.js';

export const PIXEL_HANDOFF = 'kdl:handoff:pixel-art';

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
const rgbaOf = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
const loadImg = async blob => createImageBitmap(blob);

/* ---------------------------------------------------------------- bring in */

/**
 * Choose a sprite or a level. Resolves with { name, img (ImageBitmap), pixel: true, kind: 'sprite' | 'level' } or null.
 */
export function pickFromLab({ settings } = {}) {
  return new Promise(resolve => {
    let done = false;
    const s = sheet({ title: 'From the lab', wide: true, onClose: () => { if (!done) resolve(null); } });
    const finish = r => { done = true; s.close(); resolve(r); };
    const busy = async fn => { try { return await fn(); } catch (e) { toast(e.message || String(e), { type: 'error', ms: 5000 }); return null; } };
    let tab = settings ? settings.get('labTab', 'sprite') : 'sprite';
    const list = h('div', { class: 'pick-list src-list' });
    const empty = (what, hint, href, label) => list.replaceChildren(h('p', {}, what), h('p', { class: 'hint' }, hint), h('a', { class: 'btn ghost', href, target: '_blank', rel: 'noopener' }, label));

    async function sprites() {
      const all = await listSprites();
      if (!all.length) return empty('No Pixel Art sprites on this device yet.', 'Draw a character or prop in 🎨 Pixel Art and it will be here, ready to paint a scene around it.', '../pixel-art/', 'Open Pixel Art');
      list.replaceChildren(...all.map(sp => h('button', { class: 'sprite-item', onclick: async () => {
        const r = await busy(() => spriteSticker(sp.id, { frame: 0 }));
        if (r) finish({ name: sp.name || 'Sprite', img: await loadImg(r.img), pixel: true, kind: 'sprite' });
      } }, sp.thumb ? h('img', { src: sp.thumb, alt: '' }) : h('span', { class: 'ph' }, '🎨'),
      h('span', {}, h('b', {}, sp.name || 'Untitled'), h('small', {}, `${sp.width} × ${sp.height}${sp.frames > 1 ? ` · first of ${sp.frames} frames` : ''}`)))));
    }
    async function levels() {
      const all = await listTilesetProjects();
      if (!all.length) return empty('No Tileset Creator maps on this device yet.', 'Paint a level in 🧱 Tileset Creator, then bring it here to paint a concept or key art over it.', '../tileset-creator/', 'Open Tileset Creator');
      list.replaceChildren(...all.map(pr => h('button', { class: 'sprite-item', onclick: async () => {
        const info = await busy(() => tilesetLevels(pr.id));
        if (!info) return;
        const use = async lv => { const r = await busy(() => levelPicture(info.project, lv.index)); if (r) finish({ name: `${pr.name || 'Map'} – ${lv.name}`, img: await loadImg(r.img), pixel: true, kind: 'level' }); };
        if (info.levels.length === 1) return use(info.levels[0]);
        list.replaceChildren(...info.levels.map(lv => h('button', { class: 'sprite-item', onclick: () => use(lv) }, h('span', { class: 'ph' }, '🗺️'), h('span', {}, h('b', {}, lv.name), h('small', {}, `${lv.w} × ${lv.h} tiles`)))));
      } }, pr.thumb ? h('img', { src: pr.thumb, alt: '' }) : h('span', { class: 'ph' }, '🧱'),
      h('span', {}, h('b', {}, pr.name || 'Untitled map'), h('small', {}, `${pr.levels || 1} level${(pr.levels || 1) === 1 ? '' : 's'}`)))));
    }
    async function fill() { list.replaceChildren(h('p', { class: 'hint' }, 'Loading…')); try { await (tab === 'sprite' ? sprites() : levels()); } catch (e) { list.replaceChildren(h('p', {}, 'Could not read the other tool: ' + (e.message || e))); } }
    s.body.append(
      segmented([{ value: 'sprite', label: '🎨 Pixel Art sprite' }, { value: 'level', label: '🧱 Level' }], tab, v => { tab = v; settings && settings.set('labTab', v); fill(); }, 'Where from'),
      list,
      h('p', { class: 'hint' }, 'It comes in on a new layer, scaled up with crisp pixels. It is a copy: changing the original later does not change your painting.'));
    fill();
  });
}

/** Where a picture goes on the painting: pixel art at a whole-number scale (crisp), centred.
 *  Sprites fill about 40% of the short side; levels fit the whole painting. */
export function placement(imgW, imgH, w, h, kind) {
  const target = kind === 'level' ? Math.min(w / imgW, h / imgH) : Math.min(w, h) * 0.4 / Math.max(imgW, imgH);
  const k = target >= 1 ? Math.max(1, Math.floor(target)) : target;
  const dw = Math.round(imgW * k), dh = Math.round(imgH * k);
  return { x: Math.round((w - dw) / 2), y: Math.round((h - dh) / 2), w: dw, h: dh, k };
}

/* ---------------------------------------------------------------- PSD */

export async function psdBlob(painter, doc) {
  const layers = doc.layers.map(l => ({ name: l.name, opacity: l.opacity, visible: l.visible, blend: l.blend, alphaLock: l.alphaLock, rgba: rgbaOf(painter.canvasOf(l.id)) }));
  if (doc.paper) {
    const c = mk(doc.w, doc.h), g = c.getContext('2d'); g.fillStyle = doc.paper; g.fillRect(0, 0, doc.w, doc.h);
    layers.unshift({ name: 'Paper', opacity: 1, visible: true, blend: 'source-over', rgba: rgbaOf(c) });
  }
  await new Promise(r => setTimeout(r, 0));
  const bytes = writePSD({ w: doc.w, h: doc.h, layers, composite: rgbaOf(painter.flatten(1, { paper: true })) });
  return new Blob([bytes], { type: 'image/vnd.adobe.photoshop' });
}

/* ---------------------------------------------------------------- pixel art */

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

/** A smaller copy of a canvas, halving step by step so detail averages instead of sparkling. */
function shrink(src, w, h) {
  let cur = src;
  while (cur.width / 2 >= w && cur.height / 2 >= h) {
    const n = mk(Math.round(cur.width / 2), Math.round(cur.height / 2)), g = n.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, n.width, n.height); cur = n;
  }
  const out = mk(w, h), g = out.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, w, h);
  return out;
}

/**
 * The painting as pixel art: { w, h, layers: [{ name, visible, opacity, rgba }], palette: [[r,g,b]] }.
 * opts: longest side (16..256), colours (palette size), keepLayers, paper (include the paper as a bottom layer).
 */
export function toPixelArt(painter, doc, { longest = 64, colours = 16, keepLayers = false, paper = true } = {}) {
  const { w, h } = pixelSize(doc.w, doc.h, longest);
  let layers;
  if (keepLayers) {
    layers = doc.layers.filter(l => l.visible).map(l => {
      const c = mk(doc.w, doc.h), g = c.getContext('2d'); g.globalAlpha = l.opacity; g.drawImage(painter.canvasOf(l.id), 0, 0);
      return { name: l.name, visible: true, opacity: 255, rgba: rgbaOf(shrink(c, w, h)) };
    });
    if (paper && doc.paper) { const c = mk(w, h), g = c.getContext('2d'); g.fillStyle = doc.paper; g.fillRect(0, 0, w, h); layers.unshift({ name: 'Paper', visible: true, opacity: 255, rgba: rgbaOf(c) }); }
  } else layers = [{ name: doc.name.slice(0, 40) || 'Painting', visible: true, opacity: 255, rgba: rgbaOf(shrink(painter.flatten(1, { paper }), w, h)) }];
  layers.forEach(l => hardAlpha(l.rgba));
  const palette = medianCut(layers.map(l => l.rgba), colours);
  layers.forEach(l => quantize(l.rgba, palette));
  return { w, h, layers: layers.filter(l => l.rgba.some((v, i) => i % 4 === 3 && v)), palette };
}

export async function asepriteBytes(art) {
  return writeAseprite({ w: art.w, h: art.h, layers: art.layers.length ? art.layers : [{ name: 'Layer 1', visible: true, opacity: 255, rgba: new Uint8ClampedArray(art.w * art.h * 4) }], palette: art.palette }, deflate);
}

/** Leave the sprite for Pixel Art to pick up the next time it opens (or straight away if it is open in another tab). */
export function handOffToPixelArt(name, bytes, storage = localStorage, { auto = false } = {}) {
  const msg = { kind: 'kdl-handoff', format: 'aseprite', from: 'studio-art', name: String(name).slice(0, 60), sent: Date.now(), data: b64(bytes), ...(auto ? { auto: true } : {}) };
  try { storage.setItem(PIXEL_HANDOFF, JSON.stringify(msg)); }
  catch (e) { throw new Error('Not enough room to send it: try a smaller size, or save the .aseprite file instead'); }
}

export function openSendToPixelArt(painter, doc, settings) {
  const s = sheet({ title: 'Send to Pixel Art', wide: true });
  let longest = settings.get('pxLongest', 64), colours = settings.get('pxColours', 16), keepLayers = settings.get('pxLayers', false), paper = settings.get('pxPaper', true);
  const prev = mk(1, 1); prev.className = 'px-prev';
  const info = h('p', { class: 'hint' });
  let art = null, timer = 0;
  const update = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      art = toPixelArt(painter, doc, { longest, colours, keepLayers, paper });
      prev.width = art.w; prev.height = art.h;
      const zoom = Math.max(1, Math.floor(Math.min(320 / art.w, 240 / art.h)));
      prev.style.width = art.w * zoom + 'px'; prev.style.height = art.h * zoom + 'px';
      const g = prev.getContext('2d'); g.clearRect(0, 0, art.w, art.h);
      const tmp = mk(art.w, art.h), tg = tmp.getContext('2d');
      for (const l of art.layers) { tg.putImageData(new ImageData(new Uint8ClampedArray(l.rgba), art.w, art.h), 0, 0); g.drawImage(tmp, 0, 0); }
      info.textContent = `${art.w} × ${art.h} pixels · ${art.palette.length} colours${keepLayers ? ` · ${art.layers.length} layer${art.layers.length === 1 ? '' : 's'}` : ''}`;
    }, 60);
  };
  const send = h('button', { class: 'btn wide' }, '🎨 Send to Pixel Art');
  send.onclick = async () => {
    if (!art) return;
    send.disabled = true;
    try { handOffToPixelArt(doc.name, await asepriteBytes(art)); toast('Sent: open Pixel Art and it will ask to open it', { type: 'ok', ms: 4500 }); s.close(); }
    catch (e) { toast(e.message || String(e), { type: 'error', ms: 6000 }); } finally { send.disabled = false; }
  };
  const file = h('button', { class: 'btn ghost' }, '💾 Save .aseprite');
  file.onclick = async () => { if (!art) return; downloadBlob(new Blob([await asepriteBytes(art)], { type: 'application/octet-stream' }), `${fileBase(doc.name)}.aseprite`); toast('Saved: Pixel Art and Aseprite can open it', { type: 'ok' }); };
  s.body.append(
    h('div', { class: 'px-wrap' }, prev), info,
    row('Size', segmented([16, 32, 64, 128, 256].map(v => ({ value: v, label: String(v) })), longest, v => { longest = v; settings.set('pxLongest', v); update(); }, 'Size'), 'Pixels on the longest side'),
    row('Colours', segmented([4, 8, 16, 32, 64].map(v => ({ value: v, label: String(v) })), colours, v => { colours = v; settings.set('pxColours', v); update(); }, 'Colours')),
    row('Keep the layers', toggle(keepLayers, v => { keepLayers = v; settings.set('pxLayers', v); update(); }), 'Off: one flat layer'),
    row('Include the paper', toggle(paper, v => { paper = v; settings.set('pxPaper', v); update(); }), 'Off: see-through background'),
    send, file,
    h('p', { class: 'hint' }, 'Pixel Art sprites are at most 256 × 256, with hard edges and a small palette, so the painting is shrunk and its colours are simplified. The painting itself is not changed.'));
  update();
  return s;
}
