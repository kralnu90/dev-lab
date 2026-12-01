// Canvas helpers: the tile sheet used for drawing, a chunked cache of each layer (so big maps
// redraw fast when zoomed out), and flat map/atlas images for export and thumbnails.
import { EMPTY, packAtlas, layoutCols, tileOf, flagsOf, FLAG_MATRIX } from './model.js';

export const CHUNK = 32; // tiles per chunk side

export function makeCanvas(w, hgt) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, hgt);
  return c;
}
export function ctx2d(c) {
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  return g;
}

/** All tiles in one canvas (one column per SHEET_COLS), used as the drawImage source. */
const SHEET_COLS = 32;
export class TileSheet {
  constructor() { this.canvas = null; this.version = -1; this.count = 0; this.tw = 0; this.th = 0; }
  rebuild(p) {
    const n = p.tiles.length, tw = p.tileW, th = p.tileH;
    const cols = Math.min(SHEET_COLS, Math.max(1, n)), rows = Math.max(1, Math.ceil(n / cols));
    const c = makeCanvas(cols * tw, rows * th), g = ctx2d(c);
    if (n) {
      const img = g.createImageData(cols * tw, rows * th);
      p.tiles.forEach((t, i) => {
        const ox = (i % cols) * tw, oy = Math.floor(i / cols) * th;
        for (let y = 0; y < th; y++) img.data.set(t.px.subarray(y * tw * 4, (y + 1) * tw * 4), ((oy + y) * img.width + ox) * 4);
      });
      g.putImageData(img, 0, 0);
    }
    Object.assign(this, { canvas: c, count: n, tw, th, cols });
    this.version++;
  }
  /** Draw cell value v (tile + flip flags) with its top-left at (dx, dy) and size (dw, dh). */
  draw(g, v, dx, dy, dw = this.tw, dh = this.th) {
    const t = tileOf(v);
    if (t < 0 || t >= this.count) return;
    const sx = (t % this.cols) * this.tw, sy = Math.floor(t / this.cols) * this.th, f = flagsOf(v);
    if (!f) { g.drawImage(this.canvas, sx, sy, this.tw, this.th, dx, dy, dw, dh); return; }
    const [a, b, c, d] = FLAG_MATRIX[f];
    g.save();
    g.translate(dx + dw / 2, dy + dh / 2);
    g.transform(a, b, c, d, 0, 0);
    g.drawImage(this.canvas, sx, sy, this.tw, this.th, -dw / 2, -dh / 2, dw, dh);
    g.restore();
  }
}

/** Per-layer chunk canvases at 1 map pixel = 1 canvas pixel. Mark cells dirty after edits. */
export class LayerCache {
  constructor() { this.chunks = new Map(); this.sheetVersion = -1; this.skip = null; }
  /** Tiles to leave out of the cache (animated tiles, drawn live on top). null = draw everything. */
  setSkip(set) {
    const same = (!set && !this.skip) || (set && this.skip && set.size === this.skip.size && [...set].every(t => this.skip.has(t)));
    if (!same) { this.skip = set; this.chunks.clear(); }
  }
  key(layerId, cx, cy) { return layerId + ':' + cx + ',' + cy; }
  clear() { this.chunks.clear(); }
  dirtyCells(layerId, w, idxList) {
    for (const i of idxList) {
      const x = i % w, y = (i - x) / w;
      const c = this.chunks.get(this.key(layerId, Math.floor(x / CHUNK), Math.floor(y / CHUNK)));
      if (c) c.dirty = true;
    }
  }
  dirtyLayer(layerId) { for (const [k, c] of this.chunks) if (k.startsWith(layerId + ':')) c.dirty = true; }
  get(p, layer, cx, cy, sheet) {
    if (this.sheetVersion !== sheet.version) { this.chunks.clear(); this.sheetVersion = sheet.version; }
    const k = this.key(layer.id, cx, cy);
    let c = this.chunks.get(k);
    const m = p.map, tw = p.tileW, th = p.tileH;
    const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(m.w, x0 + CHUNK), y1 = Math.min(m.h, y0 + CHUNK);
    if (!c || c.w !== m.w || c.h !== m.h) {
      c = { canvas: makeCanvas((x1 - x0) * tw, (y1 - y0) * th), dirty: true, w: m.w, h: m.h, empty: true };
      this.chunks.set(k, c);
    }
    if (c.dirty) {
      const g = ctx2d(c.canvas);
      g.clearRect(0, 0, c.canvas.width, c.canvas.height);
      let any = false;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const v = layer.data[y * m.w + x];
        if (v === EMPTY || (this.skip && this.skip.has(tileOf(v)))) continue;
        sheet.draw(g, v, (x - x0) * tw, (y - y0) * th); any = true;
      }
      c.dirty = false; c.empty = !any;
    }
    return c;
  }
}

/** Flat image of the map (visible layers, with opacity). scale = whole-number pixel scale. */
export function renderMap(p, sheet, { scale = 1, includeHidden = false, region = null, map = p.map } = {}) {
  const r = region || { x0: 0, y0: 0, x1: map.w - 1, y1: map.h - 1 };
  const tw = p.tileW, th = p.tileH, cw = (r.x1 - r.x0 + 1) * tw, ch = (r.y1 - r.y0 + 1) * th;
  const c = makeCanvas(cw * scale, ch * scale), g = ctx2d(c);
  for (const l of map.layers) {
    if (!l.visible && !includeHidden) continue;
    g.globalAlpha = l.opacity;
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
      const t = l.data[y * map.w + x];
      if (t !== EMPTY) sheet.draw(g, t, (x - r.x0) * tw * scale, (y - r.y0) * th * scale, tw * scale, th * scale);
    }
  }
  g.globalAlpha = 1;
  return c;
}

/** Small preview for the project list (PNG data URL, fits in `max` px, crisp pixels). */
export function thumbnail(p, sheet, max = 160) {
  const full = renderMap(p, sheet);
  const k = Math.min(1, max / Math.max(full.width, full.height));
  const up = k >= 1 ? Math.max(1, Math.floor(max / Math.max(full.width, full.height))) : k;
  const c = makeCanvas(Math.round(full.width * up), Math.round(full.height * up)), g = ctx2d(c);
  g.imageSmoothingEnabled = up < 1; // shrinking: smooth; growing: keep pixels sharp
  g.drawImage(full, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

/** The tileset as a PNG-ready canvas, laid out like the export (layoutCols). */
export function atlasCanvas(p, cols = layoutCols(p)) {
  const a = packAtlas(p, cols);
  const c = makeCanvas(a.width, a.height);
  ctx2d(c).putImageData(new ImageData(a.data, a.width, a.height), 0, 0);
  return c;
}

export const canvasToBlob = (c, type = 'image/png') => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not make the image'))), type));

/** Decode an image File/Blob into ImageData-like { width, height, data }. */
export async function decodeImage(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch (e) {
    // Fallback for browsers without createImageBitmap support for this type.
    bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That file is not an image this browser can read')); i.src = URL.createObjectURL(file); });
  }
  const w = bmp.width, hgt = bmp.height;
  if (!w || !hgt) throw new Error('The image is empty');
  if (w * hgt > 4096 * 4096) throw new Error('That image is too big (max 4096 × 4096)');
  const c = makeCanvas(w, hgt), g = ctx2d(c);
  g.drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  const d = g.getImageData(0, 0, w, hgt);
  return { width: w, height: hgt, data: d.data };
}

/** Image data → canvas (for previews). */
export function imageToCanvas(img) {
  const c = makeCanvas(img.width, img.height);
  ctx2d(c).putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c;
}

/** One tile as a canvas (for buttons and the tray). */
export function tileCanvas(px, tw, th) {
  const c = makeCanvas(tw, th);
  ctx2d(c).putImageData(new ImageData(new Uint8ClampedArray(px), tw, th), 0, 0);
  return c;
}
