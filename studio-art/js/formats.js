// File formats and picture maths for part 3. Pure functions (no DOM), so Node can test them.
//  - writePSD: a layered Photoshop file (8-bit RGB, PackBits compressed), opened by Photoshop, Krita, GIMP, Photopea…
//  - writeAseprite: an .aseprite sprite for Pixel Art (and Aseprite itself)
//  - medianCut / quantize / hardAlpha: turning a painting into pixel art colours
//  - thumbFrames: the boxes of a thumbnail sheet; thinFrames: keeping a timelapse short

/* ---------------------------------------------------------------- byte writer */

class Bytes {
  constructor(n = 1 << 16) { this.buf = new Uint8Array(n); this.view = new DataView(this.buf.buffer); this.pos = 0; this.le = false; }
  ensure(n) {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2; while (size < this.pos + n) size *= 2;
    const nb = new Uint8Array(size); nb.set(this.buf.subarray(0, this.pos)); this.buf = nb; this.view = new DataView(nb.buffer);
  }
  u8(v) { this.ensure(1); this.buf[this.pos++] = v & 255; }
  u16(v) { this.ensure(2); this.view.setUint16(this.pos, v & 0xffff, this.le); this.pos += 2; }
  i16(v) { this.ensure(2); this.view.setInt16(this.pos, v, this.le); this.pos += 2; }
  u32(v) { this.ensure(4); this.view.setUint32(this.pos, v >>> 0, this.le); this.pos += 4; }
  i32(v) { this.ensure(4); this.view.setInt32(this.pos, v | 0, this.le); this.pos += 4; }
  ascii(s) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); }
  bytes(b) { this.ensure(b.length); this.buf.set(b, this.pos); this.pos += b.length; }
  zeros(n) { this.ensure(n); this.buf.fill(0, this.pos, this.pos + n); this.pos += n; }
  setU32(at, v) { this.view.setUint32(at, v >>> 0, this.le); }
  setU16(at, v) { this.view.setUint16(at, v & 0xffff, this.le); }
  done() { return this.buf.slice(0, this.pos); }
}

/** Box around the pixels that aren't fully see-through: { x, y, w, h } or null. rgba is w*h*4 bytes. */
export function alphaBounds(rgba, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (rgba[row + x * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/* ---------------------------------------------------------------- PSD */

/** PackBits (the RLE used by PSD and TIFF) of one row of bytes. */
export function packBits(src) {
  const out = []; let i = 0; const n = src.length;
  while (i < n) {
    // a run of 3 or more of the same byte?
    let run = 1;
    while (i + run < n && run < 128 && src[i + run] === src[i]) run++;
    if (run >= 3) { out.push(257 - run, src[i]); i += run; continue; }
    // otherwise copy bytes until the next run of 3 (at most 128)
    let j = i;
    while (j < n && j - i < 128) {
      if (j + 2 < n && src[j] === src[j + 1] && src[j] === src[j + 2]) break;
      j++;
    }
    out.push(j - i - 1); for (let k = i; k < j; k++) out.push(src[k]);
    i = j;
  }
  return Uint8Array.from(out);
}
/** The opposite of packBits (used by the tests). */
export function unpackBits(src, length) {
  const out = new Uint8Array(length); let o = 0, i = 0;
  while (o < length && i < src.length) {
    const c = src[i++], n = c > 127 ? c - 256 : c;
    if (n >= 0) { for (let k = 0; k <= n; k++) out[o++] = src[i++]; }
    else if (n !== -128) { const v = src[i++]; for (let k = 0; k < 1 - n; k++) out[o++] = v; }
  }
  return out;
}

/** Studio Art blend mode → Photoshop blend key. */
export const PSD_BLEND = {
  'source-over': 'norm', multiply: 'mul ', screen: 'scrn', overlay: 'over', 'soft-light': 'sLit', 'hard-light': 'hLit',
  'color-dodge': 'div ', 'color-burn': 'idiv', darken: 'dark', lighten: 'lite', difference: 'diff', exclusion: 'smud',
  hue: 'hue ', saturation: 'sat ', color: 'colr', luminosity: 'lum ', lighter: 'lddg',
};

/** One channel (0 R, 1 G, 2 B, 3 A) of a box of an RGBA picture, PackBits compressed, row by row.
 *  Returns { counts: [bytes per row], data: [Uint8Array per row] }. */
function rleChannel(rgba, stride, box, ch) {
  const counts = [], data = [], row = new Uint8Array(box.w);
  for (let y = 0; y < box.h; y++) {
    const base = ((box.y + y) * stride + box.x) * 4 + ch;
    for (let x = 0; x < box.w; x++) row[x] = rgba[base + x * 4];
    const p = packBits(row); counts.push(p.length); data.push(p);
  }
  return { counts, data };
}

/**
 * A layered PSD. layers (bottom first): [{ name, rgba (w*h*4), opacity 0..1, visible, blend, alphaLock }].
 * composite: the finished picture (w*h*4), shown by programs that don't read layers.
 */
export function writePSD({ w, h, layers, composite }) {
  const b = new Bytes(1 << 20);
  // Header
  b.ascii('8BPS'); b.u16(1); b.zeros(6); b.u16(4); b.u32(h); b.u32(w); b.u16(8); b.u16(3);
  b.u32(0);                               // colour mode data: none (RGB)
  b.u32(0);                               // image resources: none
  // Layer and mask information
  const lmAt = b.pos; b.u32(0);
  const liAt = b.pos; b.u32(0);
  b.i16(-layers.length);                  // negative: the composite's first alpha channel is its transparency
  const chans = layers.map(l => {
    const box = alphaBounds(l.rgba, w, h);
    return { box, ch: box ? [3, 0, 1, 2].map(c => rleChannel(l.rgba, w, box, c)) : null };
  });
  layers.forEach((l, i) => {
    const { box, ch } = chans[i];
    if (box) { b.i32(box.y); b.i32(box.x); b.i32(box.y + box.h); b.i32(box.x + box.w); }
    else { b.i32(0); b.i32(0); b.i32(0); b.i32(0); }
    b.u16(4);
    [-1, 0, 1, 2].forEach((id, k) => {
      b.i16(id);
      b.u32(ch ? 2 + ch[k].counts.length * 2 + ch[k].counts.reduce((s, n) => s + n, 0) : 2);
    });
    b.ascii('8BIM'); b.ascii(PSD_BLEND[l.blend] || 'norm');
    b.u8(Math.round(Math.max(0, Math.min(1, l.opacity ?? 1)) * 255));
    b.u8(0);                              // clipping: base
    b.u8((l.alphaLock ? 1 : 0) | (l.visible === false ? 2 : 0) | 8); // bit 3: bit 4 is meaningful (not set: pixel data matters)
    b.u8(0);
    const exAt = b.pos; b.u32(0);
    b.u32(0);                             // no layer mask
    b.u32(0);                             // no blending ranges
    // Pascal name (Mac Roman; plain ASCII here), padded to a multiple of 4 with its length byte.
    const ascii = String(l.name || 'Layer').replace(/[^\x20-\x7e]/g, '_').slice(0, 255);
    b.u8(ascii.length); b.ascii(ascii); b.zeros((4 - ((ascii.length + 1) % 4)) % 4);
    // Unicode name ('luni'), so accents and emoji survive.
    const name = String(l.name || 'Layer').slice(0, 255);
    b.ascii('8BIM'); b.ascii('luni');
    const units = [...name].flatMap(c => { const cp = c.codePointAt(0); return cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp]; });
    const len = 4 + units.length * 2, pad = (4 - (len % 4)) % 4;
    b.u32(len + pad); b.u32(units.length); units.forEach(u => b.u16(u)); b.zeros(pad);
    b.setU32(exAt, b.pos - exAt - 4);
  });
  // Channel image data, in the same order as the records.
  chans.forEach(({ ch }) => {
    for (let k = 0; k < 4; k++) {
      if (!ch) { b.u16(0); continue; }  // empty layer: raw, no bytes
      b.u16(1); ch[k].counts.forEach(n => b.u16(n)); ch[k].data.forEach(d => b.bytes(d));
    }
  });
  if ((b.pos - liAt - 4) % 2) b.u8(0);  // layer info is padded to an even length
  b.setU32(liAt, b.pos - liAt - 4);
  b.u32(0);                               // global layer mask info: none
  b.setU32(lmAt, b.pos - lmAt - 4);
  // The finished picture: R, G, B, A planes, PackBits.
  const full = { x: 0, y: 0, w, h }, planes = [0, 1, 2, 3].map(c => rleChannel(composite, w, full, c));
  b.u16(1);
  planes.forEach(p => p.counts.forEach(n => b.u16(n)));
  planes.forEach(p => p.data.forEach(d => b.bytes(d)));
  return b.done();
}

/* ---------------------------------------------------------------- Aseprite */

/**
 * An .aseprite file (32-bit RGBA, one frame). layers (bottom first): [{ name, visible, opacity 0..255, rgba (w*h*4) }].
 * palette: [[r, g, b]]. deflate: async (Uint8Array) => zlib bytes (the browser's CompressionStream('deflate')).
 */
export async function writeAseprite({ w, h, layers, palette = [] }, deflate) {
  const b = new Bytes(1 << 16); b.le = true;
  const chunk = async (type, body) => { const at = b.pos; b.u32(0); b.u16(type); await body(); b.setU32(at, b.pos - at); };
  const pal = palette.slice(0, 256);
  b.u32(0); b.u16(0xa5e0); b.u16(1); b.u16(w); b.u16(h); b.u16(32); b.u32(1); b.u16(100); b.u32(0); b.u32(0);
  b.u8(0); b.zeros(3); b.u16(pal.length); b.u8(1); b.u8(1); b.i16(0); b.i16(0); b.u16(0); b.u16(0); b.zeros(84);
  const frameAt = b.pos; b.u32(0); b.u16(0xf1fa); const oldAt = b.pos; b.u16(0); b.u16(100); b.zeros(2); const newAt = b.pos; b.u32(0);
  let n = 0;
  await chunk(0x2007, () => { b.u16(1); b.u16(0); b.u32(0); b.zeros(8); }); n++;
  if (pal.length) {
    await chunk(0x0004, () => { b.u16(1); b.u8(0); b.u8(pal.length === 256 ? 0 : pal.length); pal.forEach(([r, g, bl]) => { b.u8(r); b.u8(g); b.u8(bl); }); }); n++;
    await chunk(0x2019, () => { b.u32(pal.length); b.u32(0); b.u32(pal.length - 1); b.zeros(8); pal.forEach(([r, g, bl]) => { b.u16(0); b.u8(r); b.u8(g); b.u8(bl); b.u8(255); }); }); n++;
  }
  for (const l of layers) {
    await chunk(0x2004, () => {
      b.u16((l.visible === false ? 0 : 1) | 2); b.u16(0); b.u16(0); b.u16(0); b.u16(0); b.u16(0);
      b.u8(l.opacity ?? 255); b.zeros(3);
      const s = new TextEncoder().encode(String(l.name || 'Layer').slice(0, 60)); b.u16(s.length); b.bytes(s);
    }); n++;
  }
  for (let li = 0; li < layers.length; li++) {
    const box = alphaBounds(layers[li].rgba, w, h);
    if (!box) continue;
    const raw = new Uint8Array(box.w * box.h * 4);
    for (let y = 0; y < box.h; y++) raw.set(layers[li].rgba.subarray(((box.y + y) * w + box.x) * 4, ((box.y + y) * w + box.x + box.w) * 4), y * box.w * 4);
    const z = await deflate(raw);
    await chunk(0x2005, () => { b.u16(li); b.i16(box.x); b.i16(box.y); b.u8(255); b.u16(2); b.i16(0); b.zeros(5); b.u16(box.w); b.u16(box.h); b.bytes(z); }); n++;
  }
  b.setU32(frameAt, b.pos - frameAt); b.setU16(oldAt, n); b.setU32(newAt, n);
  b.setU32(0, b.pos);
  return b.done();
}

/* ---------------------------------------------------------------- pixel art colours */

/** Up to `max` colours that represent the opaque pixels (alpha ≥ 128) of one or more RGBA arrays: [[r, g, b]]. */
export function medianCut(sources, max = 16) {
  const px = [];
  for (const rgba of [].concat(sources)) for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] >= 128) px.push((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
  if (!px.length) return [];
  const unique = [...new Set(px)];
  if (unique.length <= max) return unique.map(c => [c >> 16, (c >> 8) & 255, c & 255]);
  let boxes = [Int32Array.from(px)];
  const range = box => {
    let lo = [255, 255, 255], hi = [0, 0, 0];
    for (const c of box) { const v = [c >> 16, (c >> 8) & 255, c & 255]; for (let k = 0; k < 3; k++) { if (v[k] < lo[k]) lo[k] = v[k]; if (v[k] > hi[k]) hi[k] = v[k]; } }
    const d = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], ch = d.indexOf(Math.max(...d));
    return { ch, size: d[ch] };
  };
  while (boxes.length < max) {
    // split the box with the widest colour spread (weighted by how many pixels it holds)
    let best = -1, score = 0, info = null;
    boxes.forEach((bx, i) => { if (bx.length < 2) return; const r = range(bx), s = r.size * Math.sqrt(bx.length); if (s > score) { score = s; best = i; info = r; } });
    if (best < 0 || !info.size) break;
    const shift = [16, 8, 0][info.ch], bx = boxes[best].slice().sort((a, c) => ((a >> shift) & 255) - ((c >> shift) & 255));
    const mid = bx.length >> 1;
    boxes.splice(best, 1, bx.subarray(0, mid), bx.subarray(mid));
  }
  return boxes.map(bx => {
    let r = 0, g = 0, bl = 0; for (const c of bx) { r += c >> 16; g += (c >> 8) & 255; bl += c & 255; }
    return [Math.round(r / bx.length), Math.round(g / bx.length), Math.round(bl / bx.length)];
  });
}

/** Snap every opaque pixel to its nearest palette colour (in place). */
export function quantize(rgba, palette) {
  if (!palette.length) return rgba;
  const cache = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    if (!rgba[i + 3]) continue;
    const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    let best = cache.get(key);
    if (best === undefined) {
      let d0 = Infinity;
      palette.forEach((p, k) => {
        // weighted distance: eyes are most sensitive to green
        const dr = p[0] - rgba[i], dg = p[1] - rgba[i + 1], db = p[2] - rgba[i + 2], d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
        if (d < d0) { d0 = d; best = k; }
      });
      cache.set(key, best);
    }
    const p = palette[best]; rgba[i] = p[0]; rgba[i + 1] = p[1]; rgba[i + 2] = p[2];
  }
  return rgba;
}

/** Pixel art has no soft edges: alpha under `cut` becomes see-through, the rest solid (in place). */
export function hardAlpha(rgba, cut = 128) {
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = rgba[i] >= cut ? 255 : 0;
  for (let i = 0; i < rgba.length; i += 4) if (!rgba[i + 3]) rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
  return rgba;
}

/** The size a painting becomes in Pixel Art when its longest side is `longest` (8..256 each side). */
export function pixelSize(w, h, longest) {
  const k = longest / Math.max(w, h);
  return { w: Math.max(8, Math.min(256, Math.round(w * k))), h: Math.max(8, Math.min(256, Math.round(h * k))) };
}

/* ---------------------------------------------------------------- concept helpers */

/** Boxes for a thumbnail sheet: cols × rows boxes with the painting's own shape, centred, with gaps. */
export function thumbFrames(w, h, cols, rows, gapFrac = 0.04) {
  const gap = Math.round(Math.min(w, h) * gapFrac);
  const cellW = (w - gap * (cols + 1)) / cols, cellH = (h - gap * (rows + 1)) / rows;
  // keep the painting's shape inside each cell
  const k = Math.min(cellW / w, cellH / h), bw = Math.floor(w * k), bh = Math.floor(h * k);
  const ox = Math.round((w - (bw * cols + gap * (cols - 1))) / 2), oy = Math.round((h - (bh * rows + gap * (rows - 1))) / 2);
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: ox + c * (bw + gap), y: oy + r * (bh + gap), w: bw, h: bh, n: r * cols + c + 1 });
  return out;
}

/** Composition guide lines in painting units: [{ x1, y1, x2, y2 }]. kind: 'thirds' | 'golden' | 'centre' | 'diagonal'. */
export function guideLines(kind, w, h) {
  const v = (x) => ({ x1: x, y1: 0, x2: x, y2: h }), hz = (y) => ({ x1: 0, y1: y, x2: w, y2: y });
  if (kind === 'thirds') return [v(w / 3), v(2 * w / 3), hz(h / 3), hz(2 * h / 3)];
  if (kind === 'golden') { const g = 0.381966; return [v(w * g), v(w * (1 - g)), hz(h * g), hz(h * (1 - g))]; }
  if (kind === 'centre') return [v(w / 2), hz(h / 2)];
  if (kind === 'diagonal') return [{ x1: 0, y1: 0, x2: w, y2: h }, { x1: w, y1: 0, x2: 0, y2: h }];
  return [];
}
export const GUIDES = [{ id: 'off', label: 'Off' }, { id: 'thirds', label: 'Thirds' }, { id: 'golden', label: 'Golden' }, { id: 'centre', label: 'Centre' }, { id: 'diagonal', label: 'Diagonals' }];

/* ---------------------------------------------------------------- timelapse */

export const TIMELAPSE_MAX = 600;     // frames kept per painting
export const TIMELAPSE_SIDE = 720;    // longest side of a frame

/** When the list is full, keep every other frame (the first and newest always stay). Returns a new list. */
export function thinFrames(frames, max = TIMELAPSE_MAX) {
  if (frames.length <= max) return frames;
  const out = frames.filter((_, i) => i % 2 === 0);
  if (out[out.length - 1] !== frames[frames.length - 1]) out.push(frames[frames.length - 1]);
  return out;
}
/** How long a timelapse plays: about `seconds`, never faster than 30 or slower than 4 frames a second. */
export function timelapseFps(count, seconds = 15) { return Math.max(4, Math.min(30, Math.round(count / seconds) || 4)); }

/* ---------------------------------------------------------------- animated GIF (v0.19) */

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** RGBA bytes → palette indices (nearest colour, weighted). Pixels with alpha < 128 get `clear` (when ≥ 0). */
export function indexPixels(rgba, w, palette, { clear = -1, dither = false } = {}) {
  const n = rgba.length >> 2, out = new Uint8Array(n), cache = new Map();
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (clear >= 0 && rgba[o + 3] < 128) { out[i] = clear; continue; }
    let r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    if (dither) { const t = (BAYER4[((i / w | 0) & 3) * 4 + (i % w & 3)] / 16 - 0.47) * 24; r = Math.max(0, Math.min(255, r + t)); g = Math.max(0, Math.min(255, g + t)); b = Math.max(0, Math.min(255, b + t)); }
    const key = (r << 16) | (g << 8) | b;
    let best = cache.get(key);
    if (best === undefined) {
      let d0 = Infinity; best = 0;
      for (let k = 0; k < palette.length; k++) {
        const p = palette[k], dr = p[0] - r, dg = p[1] - g, db = p[2] - b, d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
        if (d < d0) { d0 = d; best = k; }
      }
      cache.set(key, best);
    }
    out[i] = best;
  }
  return out;
}

/** GIF LZW compression of palette indices with the given minimum code size; returns the sub-blocked bytes. */
export function lzw(indices, minCode) {
  const out = [], clearCode = 1 << minCode, eoi = clearCode + 1;
  let codeSize = minCode + 1, next = eoi + 1, cur = 0, bits = 0;
  const emit = code => { cur |= code << bits; bits += codeSize; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  let dict = new Map();
  emit(clearCode);
  let prefix = indices.length ? indices[0] : 0;
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i], key = prefix * 4096 + c, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << codeSize) && codeSize < 12) codeSize++; }
    else { emit(clearCode); dict = new Map(); codeSize = minCode + 1; next = eoi + 1; }
    prefix = c;
  }
  if (indices.length) emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(cur & 255);
  // split into sub-blocks of at most 255 bytes
  const blocks = [];
  for (let i = 0; i < out.length; i += 255) { const part = out.slice(i, i + 255); blocks.push(part.length, ...part); }
  blocks.push(0);
  return blocks;
}

/**
 * An animated GIF89a. frames: [{ rgba (w × h × 4), delay (hundredths of a second) }]; palette: [[r, g, b]] (≤ 256,
 * or ≤ 255 when `transparent`, which adds a see-through colour). loop: true repeats forever, false plays once.
 */
export function writeGIF({ w, h, frames, palette, transparent = false, loop = true, dither = false }) {
  const pal = palette.slice(0, transparent ? 255 : 256);
  if (!pal.length) pal.push([0, 0, 0]);
  const clear = transparent ? pal.length : -1;
  const total = pal.length + (transparent ? 1 : 0);
  let bitsPer = 1; while ((1 << bitsPer) < total) bitsPer++;
  const size = 1 << bitsPer, bytes = [];
  const u16 = v => bytes.push(v & 255, (v >> 8) & 255);
  bytes.push(...[...'GIF89a'].map(c => c.charCodeAt(0)));
  u16(w); u16(h);
  bytes.push(0x80 | ((bitsPer - 1) << 4) | (bitsPer - 1), 0, 0); // global colour table, its size
  for (let i = 0; i < size; i++) { const p = pal[i] || [0, 0, 0]; bytes.push(p[0], p[1], p[2]); }
  if (loop) bytes.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0);
  const minCode = Math.max(2, bitsPer);
  for (const f of frames) {
    // graphic control: disposal 2 (clear) when see-through so frames don't pile up, else 1 (keep)
    bytes.push(0x21, 0xf9, 4, ((transparent ? 2 : 1) << 2) | (transparent ? 1 : 0)); u16(Math.max(0, Math.round(f.delay))); bytes.push(transparent ? clear : 0, 0);
    bytes.push(0x2c); u16(0); u16(0); u16(w); u16(h); bytes.push(0);
    bytes.push(minCode);
    const idx = indexPixels(f.rgba, w, pal, { clear, dither });
    const enc = lzw(idx, minCode);
    for (let i = 0; i < enc.length; i++) bytes.push(enc[i]);
  }
  bytes.push(0x3b);
  return Uint8Array.from(bytes);
}

/** A sample of RGBA pixels from several frames (every `step`-th opaque pixel), for building one palette. */
export function samplePixels(frames, maxSamples = 400000) {
  let total = 0; for (const f of frames) total += f.length >> 2;
  const step = Math.max(1, Math.floor(total / maxSamples));
  const out = [];
  for (const f of frames) for (let i = 0; i < f.length; i += 4 * step) if (f[i + 3] >= 128) out.push(f[i], f[i + 1], f[i + 2], 255);
  return Uint8ClampedArray.from(out);
}
