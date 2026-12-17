// "Add tiles": pick a source (image file or a Pixel Art sprite), preview how it slices, then add.
import { h, sheet, toast, toggle, row, numberField, pickFiles, esc } from './ui.js';
import { sliceImage, gridFor, guessTileSize, spriteToImage, placeSlice } from './slice.js';
import { decodeImage, imageToCanvas, ctx2d } from './render.js';
import { listSprites, loadSprite } from './pixelart.js';
import { MAX_TILE, MAX_TILES, layoutCols } from './model.js';
import * as labclip from '../../shared/labclip.js';

/** Tiles from the Dev Lab clipboard (a picture copied in Pixel Art, Studio Art, Storyboard…). False if empty. */
export async function addFromClipboard(p, onDone, pic) {
  pic = pic || await labclip.readPicture();
  if (!pic) { toast('Nothing to paste yet: copy something in any Dev Lab tool first'); return false; }
  const d = labclip.rgbaOf(pic.canvas); // the slicer works on raw pixels
  sliceSheet(p, { width: d.width, height: d.height, data: d.data }, { name: pic.name || (pic.from ? `pasted from ${pic.from}` : 'pasted picture') }, onDone);
  return true;
}

/** Step 1: choose where the tiles come from. onDone(result) as in sliceSheet. */
export function openAddTiles(p, onDone) {
  const s = sheet({ title: 'Add tiles' });
  // 📋 shows once we know the Dev Lab clipboard has a picture on it.
  const clipRow = h('div', { class: 'grid two', style: { display: 'none' } });
  labclip.peek().then(m => {
    if (!m) return;
    clipRow.append(h('button', { class: 'tile', onclick: async () => { if (await addFromClipboard(p, onDone)) s.close(); } },
      h('span', { class: 'ico' }, '📋'), h('span', { class: 'lbl' }, 'Paste'), h('span', { class: 'sub' }, labclip.describe(m))));
    clipRow.style.display = '';
  }).catch(() => {});
  const pixelBtn = h('button', { class: 'tile', onclick: () => pixelArtPicker(p, s, onDone) },
    h('span', { class: 'ico' }, '🎨'), h('span', { class: 'lbl' }, 'From Pixel Art'), h('span', { class: 'sub' }, 'Your sprites in the lab'));
  s.body.append(
    h('p', {}, `Tiles in this map are ${p.tileW} × ${p.tileH} pixels.${p.tiles.length ? '' : ' You can still change that in the next step.'}`),
    h('div', { class: 'grid two' },
      h('button', { class: 'tile', onclick: async () => {
        const [file] = await pickFiles({ accept: 'image/png,image/gif,image/webp,image/jpeg,image/bmp' });
        if (!file) return;
        try {
          const img = await decodeImage(file);
          s.close();
          sliceSheet(p, img, { name: file.name.replace(/\.[^.]+$/, '') }, onDone);
        } catch (e) { toast(e.message || 'Could not read that image', { type: 'error' }); }
      } }, h('span', { class: 'ico' }, '🖼️'), h('span', { class: 'lbl' }, 'Image file'), h('span', { class: 'sub' }, 'PNG, GIF, WebP, JPG')),
      pixelBtn),
    clipRow,
    h('p', { class: 'hint' }, 'Tip: a tileset sheet, a sprite sheet, or even a screenshot of a level all work. Duplicate tiles can be merged automatically.'));
}

async function pixelArtPicker(p, parent, onDone) {
  const sprites = await listSprites();
  const s = sheet({ title: 'From Pixel Art' });
  if (!sprites.length) {
    s.body.append(h('p', {}, 'No Pixel Art sprites found on this device yet.'),
      h('p', { class: 'hint' }, 'Draw something in 🎨 Pixel Art (in the lab), then come back. Tiles are read straight from it; nothing is changed there.'),
      h('a', { class: 'btn', href: '../pixel-art/' }, 'Open Pixel Art'));
    return;
  }
  const list = h('div', { class: 'sprite-list' });
  for (const sp of sprites) {
    list.append(h('button', { class: 'sprite-item', onclick: async () => {
      if (await addFromPixelArt(p, sp.id, sp.name, onDone)) { s.close(); parent.close(); }
    } },
    sp.thumb ? h('img', { src: sp.thumb, alt: '' }) : h('span', { class: 'ph' }, '🎨'),
    h('span', {}, h('b', {}, sp.name || 'Untitled'), h('small', {}, `${sp.width} × ${sp.height}${sp.frames > 1 ? ` · ${sp.frames} frames` : ''}`))));
  }
  s.body.append(h('p', { class: 'hint' }, 'Every frame is placed side by side, so animation frames become neighbouring tiles.'), list);
}

/** Open the slice step for one Pixel Art sprite (by its id in Pixel Art). Resolves false if it can't be read. */
export async function addFromPixelArt(p, id, name, onDone) {
  const doc = await loadSprite(id);
  if (!doc) { toast('Could not open that sprite', { type: 'error' }); return false; }
  const img = spriteToImage(doc);
  sliceSheet(p, img, { name: name || doc.name, hint: doc.grid && doc.grid.w ? { w: doc.grid.w, h: doc.grid.h } : { w: doc.width, h: doc.height }, frames: doc.frames.length, frameW: doc.width, frameH: doc.height, durations: doc.frames.map(f => f.duration || 100) }, onDone);
  return true;
}

/**
 * Step 2: slice preview. onDone({ add, cols, tileW, tileH, srcIndex, srcCols, srcRows, place, name })
 */
export function sliceSheet(p, img, { name = 'image', hint, frames, frameW, frameH, durations } = {}, onDone) {
  const canChangeSize = p.tiles.length === 0;
  let tw = p.tileW, th = p.tileH;
  if (canChangeSize) { const g = guessTileSize(img.width, img.height, hint); tw = g.w; th = g.h; }
  const o = { offX: 0, offY: 0, gapX: 0, gapY: 0 };
  let keepLayout = true, place = false, animate = frames > 1;

  const s = sheet({ title: `Add tiles: ${name}`, wide: true });
  const src = imageToCanvas(img);
  const prev = h('canvas', { class: 'slice-canvas', 'aria-label': 'Slice preview' });
  const summary = h('p', { class: 'slice-summary' });
  const addBtn = h('button', { class: 'btn' }, 'Add tiles');

  const twF = numberField(tw, { min: 1, max: MAX_TILE, aria: 'Tile width' }, v => { tw = v; update(); });
  const thF = numberField(th, { min: 1, max: MAX_TILE, aria: 'Tile height' }, v => { th = v; update(); });
  if (!canChangeSize) { twF.disabled = true; thF.disabled = true; }
  const f = k => numberField(0, { min: 0, max: 512, aria: k }, v => { o[k] = v; update(); });

  s.body.append(
    h('div', { class: 'slice-wrap' }, prev),
    summary,
    row('Tile size', h('span', { class: 'pair' }, twF, '×', thF), canChangeSize ? 'Sets the tile size for this map' : 'Fixed: this map already has tiles'),
    row('Keep sheet layout', toggle(keepLayout, v => { keepLayout = v; update(); }), 'Groups (trees, houses) stay together. Off: skip empty and duplicate tiles'),
    row('Also paint it on the map', toggle(place, v => { place = v; }), 'Rebuilds the picture on the current layer, from the top-left'),
    frames > 1 ? row('Animate across frames', toggle(animate, v => { animate = v; update(); }), `Each tile plays through the ${frames} frames, with Pixel Art's timing`) : null,
    h('details', { class: 'adv' }, h('summary', {}, 'Margins and gaps'),
      row('Offset X / Y', h('span', { class: 'pair' }, f('offX'), f('offY')), 'Pixels to skip at the left and top'),
      row('Gap X / Y', h('span', { class: 'pair' }, f('gapX'), f('gapY')), 'Pixels between tiles')),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Cancel'), addBtn));

  let result = null;
  function update() {
    const grid = gridFor(img.width, img.height, tw, th, o);
    const sliced = grid.cols && grid.rows
      ? sliceImage(img, tw, th, { ...o, skipEmpty: !keepLayout, skipDupes: !keepLayout, existing: canChangeSize ? [] : p.tiles.map(t => t.px) })
      : null;
    // preview: image scaled up, grid drawn over it, skipped tiles dimmed
    const maxW = Math.min(640, s.body.clientWidth - 8 || 320);
    const k = Math.max(1, Math.floor(maxW / img.width)) || 1;
    const scale = img.width * k > maxW ? maxW / img.width : k;
    prev.width = Math.round(img.width * scale); prev.height = Math.round(img.height * scale);
    const g = ctx2d(prev);
    g.drawImage(src, 0, 0, prev.width, prev.height);
    g.strokeStyle = 'rgba(255,210,63,.9)'; g.lineWidth = 1;
    if (sliced) for (let r = 0; r < sliced.rows; r++) for (let c = 0; c < sliced.cols; c++) {
      const x = (o.offX + c * (tw + o.gapX)) * scale, y = (o.offY + r * (th + o.gapY)) * scale;
      const t = sliced.map[r * sliced.cols + c];
      const isNew = t >= (canChangeSize ? 0 : p.tiles.length);
      if (!isNew) { g.fillStyle = 'rgba(10,10,20,.55)'; g.fillRect(x, y, tw * scale, th * scale); }
      g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(tw * scale) - 1, Math.round(th * scale) - 1);
    }
    if (!sliced) { summary.textContent = 'The tile size is bigger than the image.'; addBtn.disabled = true; result = null; return; }
    const placed = placeSlice(sliced, canChangeSize ? 0 : p.tiles.length, layoutCols(p), tw, th, keepLayout);
    const total = (canChangeSize ? 0 : p.tiles.length) + placed.add.length;
    const parts = [`${sliced.total} tiles in a ${sliced.cols} × ${sliced.rows} grid`];
    if (!keepLayout) parts.push(`${sliced.tiles.length} new`, `${sliced.empty} empty skipped`, `${sliced.dupes} duplicate${sliced.dupes === 1 ? '' : 's'} merged`);
    else parts.push(`${placed.add.length} added (with spacing to keep the layout)`);
    if (frames > 1) parts.push(`${frames} frames`);
    let warn = '';
    if (!canChangeSize && placed.cols !== layoutCols(p)) warn = ` The tileset will widen from ${layoutCols(p)} to ${placed.cols} columns, so existing groups may shift.`;
    if (total > MAX_TILES) warn = ` That is more than ${MAX_TILES} tiles in total: try turning Keep sheet layout off.`;
    summary.innerHTML = esc(parts.join(' · ') + '.') + (warn ? `<br><span class="warn-text">${esc(warn.trim())}</span>` : '');
    addBtn.disabled = !placed.add.length || total > MAX_TILES;
    result = { ...placed, tileW: tw, tileH: th, srcCols: sliced.cols, srcRows: sliced.rows, name, anims: animate ? frameAnims(placed.srcIndex, sliced.cols) : [] };
    if (result.anims.length) summary.append(h('br'), `▶ ${result.anims.length} animated tile${result.anims.length === 1 ? '' : 's'} will be made from the frames.`);
    else if (animate && frames > 1) summary.append(h('br'), h('span', { class: 'hint' }, 'No animation: the frames must split into whole tiles with no offset or gaps, and differ from each other.'));
  }
  /** One animation per tile position inside a frame: the same position in frame 1, 2, 3 … */
  function frameAnims(srcIndex, srcCols) {
    if (!(frames > 1) || o.offX || o.offY || o.gapX || o.gapY || frameW % tw || frameH % th) return [];
    const fc = frameW / tw, fr = frameH / th, out = [];
    for (let r = 0; r < fr; r++) for (let c = 0; c < fc; c++) {
      const tiles = [];
      for (let k = 0; k < frames; k++) tiles.push(srcIndex[r * srcCols + k * fc + c]);
      if (tiles.every(t => t >= 0) && new Set(tiles).size > 1) out.push({ tiles, ms: durations });
    }
    return out;
  }
  addBtn.onclick = () => { if (!result) return; s.close(); onDone({ ...result, place }); };
  requestAnimationFrame(update);
}
