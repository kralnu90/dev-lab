// .aseprite / .ase reader and writer, written from the public file format
// specification (docs/ase-file-specs.md in the Aseprite repository).
// All numbers are little-endian. We always WRITE 32-bit RGBA sprites; we can
// READ RGBA, grayscale and indexed sprites.

import { zlibSync, unzlibSync } from 'fflate';
import { RGBA, rgba, alpha } from './color';
import { Sprite, Layer, Frame, Tag, TAG_COLORS, tagRange, celKey, MAX_SIZE, MIN_SIZE } from './sprite';

export const ASE_MAGIC = 0xa5e0;
export const FRAME_MAGIC = 0xf1fa;
export const CHUNK = {
  OLD_PALETTE: 0x0004,
  OLD_PALETTE_6BIT: 0x0011,
  LAYER: 0x2004,
  CEL: 0x2005,
  CEL_EXTRA: 0x2006,
  COLOR_PROFILE: 0x2007,
  TAGS: 0x2018,
  PALETTE: 0x2019,
  USER_DATA: 0x2020,
} as const;

const LAYER_VISIBLE = 1, LAYER_EDITABLE = 2, LAYER_BACKGROUND = 8, LAYER_REFERENCE = 64;
const HEADER_FLAG_LAYER_OPACITY = 1;

// ------------------------------------------------------------------ writer

class Writer {
  private buf = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  pos = 0;

  private ensure(n: number) {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const nb = new Uint8Array(size);
    nb.set(this.buf);
    this.buf = nb;
    this.view = new DataView(nb.buffer);
  }
  u8(v: number) { this.ensure(1); this.view.setUint8(this.pos, v); this.pos += 1; }
  u16(v: number) { this.ensure(2); this.view.setUint16(this.pos, v, true); this.pos += 2; }
  i16(v: number) { this.ensure(2); this.view.setInt16(this.pos, v, true); this.pos += 2; }
  u32(v: number) { this.ensure(4); this.view.setUint32(this.pos, v >>> 0, true); this.pos += 4; }
  zeros(n: number) { this.ensure(n); this.buf.fill(0, this.pos, this.pos + n); this.pos += n; }
  bytes(b: Uint8Array) { this.ensure(b.length); this.buf.set(b, this.pos); this.pos += b.length; }
  /** STRING: WORD length + UTF-8 bytes (no terminator). */
  str(s: string) { const b = new TextEncoder().encode(s); this.u16(b.length); this.bytes(b); }
  setU32(at: number, v: number) { this.view.setUint32(at, v >>> 0, true); }
  setU16(at: number, v: number) { this.view.setUint16(at, v, true); }
  done() { return this.buf.slice(0, this.pos); }
}

/** Write one chunk: DWORD size (incl. 6-byte header), WORD type, data. */
function chunk(w: Writer, type: number, body: (w: Writer) => void) {
  const start = w.pos;
  w.u32(0);
  w.u16(type);
  body(w);
  w.setU32(start, w.pos - start);
}

/** Bounding box of non-transparent pixels, or null if the cel is empty. */
export function opaqueBounds(px: Uint32Array, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[y * w + x] >>> 24) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function writeAseprite(sp: Sprite, opts: { level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 } = {}): Uint8Array {
  const w = new Writer();
  const W = sp.width, H = sp.height;
  const palette = sp.palette.slice(0, 256);

  // ---- Header (128 bytes)
  w.u32(0);                       // file size, patched at the end
  w.u16(ASE_MAGIC);
  w.u16(sp.frames.length);
  w.u16(W);
  w.u16(H);
  w.u16(32);                      // colour depth: RGBA
  w.u32(HEADER_FLAG_LAYER_OPACITY);
  w.u16(sp.frames[0]?.duration ?? 100); // deprecated speed field
  w.u32(0);
  w.u32(0);
  w.u8(0);                        // transparent index (indexed sprites only)
  w.zeros(3);
  w.u16(palette.length);          // number of colours
  w.u8(1);                        // pixel width
  w.u8(1);                        // pixel height
  w.i16(0);                       // grid x
  w.i16(0);                       // grid y
  w.u16(sp.grid?.w ?? 0);         // grid width (0 = no grid)
  w.u16(sp.grid?.h ?? 0);         // grid height
  w.zeros(84);
  if (w.pos !== 128) throw new Error('header size bug');

  // ---- Frames
  sp.frames.forEach((frame, fi) => {
    const frameStart = w.pos;
    w.u32(0);                     // bytes in frame, patched
    w.u16(FRAME_MAGIC);
    const oldCountAt = w.pos;
    w.u16(0);                     // old chunk count, patched
    w.u16(Math.max(0, Math.min(65535, Math.round(frame.duration))));
    w.zeros(2);
    const newCountAt = w.pos;
    w.u32(0);                     // new chunk count, patched
    let chunks = 0;

    if (fi === 0) {
      // Colour profile: sRGB, no special gamma.
      chunk(w, CHUNK.COLOR_PROFILE, (c) => { c.u16(1); c.u16(0); c.u32(0); c.zeros(8); });
      chunks++;
      // Old palette chunk, kept for older readers when every colour is opaque.
      if (palette.length && palette.every((c) => alpha(c) === 255)) {
        chunk(w, CHUNK.OLD_PALETTE, (c) => {
          c.u16(1);               // packets
          c.u8(0);                // skip
          c.u8(palette.length === 256 ? 0 : palette.length);
          for (const col of palette) { c.u8(col & 255); c.u8((col >>> 8) & 255); c.u8((col >>> 16) & 255); }
        });
        chunks++;
      }
      // New palette chunk.
      chunk(w, CHUNK.PALETTE, (c) => {
        c.u32(palette.length);
        c.u32(0);
        c.u32(Math.max(0, palette.length - 1));
        c.zeros(8);
        for (const col of palette) {
          c.u16(0);               // entry flags (no name)
          c.u8(col & 255); c.u8((col >>> 8) & 255); c.u8((col >>> 16) & 255); c.u8(col >>> 24);
        }
      });
      chunks++;
      // Layers, bottom-most first.
      for (const layer of sp.layers) {
        chunk(w, CHUNK.LAYER, (c) => {
          c.u16((layer.visible ? LAYER_VISIBLE : 0) | LAYER_EDITABLE);
          c.u16(0);               // type: normal image layer
          c.u16(0);               // child level
          c.u16(0); c.u16(0);     // default width/height (ignored)
          c.u16(0);               // blend mode: normal
          c.u8(layer.opacity);
          c.zeros(3);
          c.str(layer.name);
        });
        chunks++;
      }
      // Animation tags.
      const tags = (sp.tags ?? []).map((t) => ({ t, r: tagRange(sp, t) })).filter((x) => x.r);
      if (tags.length) {
        chunk(w, CHUNK.TAGS, (c) => {
          c.u16(tags.length);
          c.zeros(8);
          for (const { t, r } of tags) {
            c.u16(r![0]); c.u16(r![1]);
            c.u8(t.play === 'pingpong' ? (t.reverse ? 3 : 2) : t.reverse ? 1 : 0);
            c.u16(t.play === 'once' ? 1 : 0); // repeat: 0 = for ever
            c.zeros(6);
            const n = parseInt(t.color.slice(1), 16) || 0;
            c.u8((n >> 16) & 255); c.u8((n >> 8) & 255); c.u8(n & 255);
            c.u8(0);
            c.str(t.name);
          }
        });
        chunks++;
      }
    }

    // Cels: one compressed image per non-empty layer, cropped to its content.
    sp.layers.forEach((layer, li) => {
      const cel = sp.cels.get(celKey(layer.id, frame.id));
      if (!cel) return;
      const b = opaqueBounds(cel, W, H);
      if (!b) return;
      const raw = new Uint8Array(b.w * b.h * 4);
      for (let y = 0; y < b.h; y++) {
        for (let x = 0; x < b.w; x++) {
          const c = cel[(b.y + y) * W + b.x + x], o = (y * b.w + x) * 4;
          raw[o] = c & 255; raw[o + 1] = (c >>> 8) & 255; raw[o + 2] = (c >>> 16) & 255; raw[o + 3] = c >>> 24;
        }
      }
      const z = zlibSync(raw, { level: opts.level ?? 6 });
      chunk(w, CHUNK.CEL, (c) => {
        c.u16(li);                // layer index
        c.i16(b.x);
        c.i16(b.y);
        c.u8(255);                // cel opacity
        c.u16(2);                 // compressed image
        c.i16(0);                 // z-index
        c.zeros(5);
        c.u16(b.w);
        c.u16(b.h);
        c.bytes(z);
      });
      chunks++;
    });

    w.setU32(frameStart, w.pos - frameStart);
    w.setU16(oldCountAt, Math.min(chunks, 0xffff));
    w.setU32(newCountAt, chunks);
  });

  w.setU32(0, w.pos);
  return w.done();
}

// ------------------------------------------------------------------ reader

class Reader {
  private view: DataView;
  pos = 0;
  constructor(private buf: Uint8Array) { this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); }
  get length() { return this.buf.length; }
  need(n: number) { if (this.pos + n > this.buf.length) throw new AseError('The file ends too early (it may be damaged or only partly downloaded).'); }
  u8() { this.need(1); return this.view.getUint8(this.pos++); }
  u16() { this.need(2); const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  i16() { this.need(2); const v = this.view.getInt16(this.pos, true); this.pos += 2; return v; }
  u32() { this.need(4); const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  skip(n: number) { this.need(n); this.pos += n; }
  bytes(n: number) { this.need(n); const b = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return b; }
  str() { const n = this.u16(); return new TextDecoder().decode(this.bytes(n)); }
}

export class AseError extends Error {}

export interface AseImportResult {
  sprite: Sprite;
  /** Things that were simplified on import (shown to the user). */
  warnings: string[];
}

interface FileLayer { flags: number; type: number; level: number; blend: number; opacity: number; name: string; }

export function readAseprite(bytes: Uint8Array, name = 'Imported'): AseImportResult {
  const r = new Reader(bytes);
  const warnings = new Set<string>();
  if (bytes.length < 128) throw new AseError('This is not an Aseprite file (too small).');
  r.u32(); // file size
  if (r.u16() !== ASE_MAGIC) throw new AseError('This is not an Aseprite file (wrong magic number).');
  const nFrames = r.u16();
  const W = r.u16(), H = r.u16();
  const depth = r.u16();
  const flags = r.u32();
  r.u16(); r.u32(); r.u32();
  const transparentIndex = r.u8();
  r.skip(3);
  r.u16(); // number of colours
  r.u8(); r.u8(); // pixel ratio
  r.i16(); r.i16();
  const gridW = r.u16(), gridH = r.u16();
  r.skip(84);

  if (![8, 16, 32].includes(depth)) throw new AseError(`Unsupported colour depth (${depth} bits).`);
  if (W > MAX_SIZE || H > MAX_SIZE) throw new AseError(`This sprite is ${W}×${H}. Pixel Art supports up to ${MAX_SIZE}×${MAX_SIZE}.`);
  if (W < 1 || H < 1) throw new AseError('This sprite has no size.');
  if (W < MIN_SIZE || H < MIN_SIZE) warnings.add(`The canvas was enlarged to at least ${MIN_SIZE}×${MIN_SIZE}.`);
  const outW = Math.max(MIN_SIZE, W), outH = Math.max(MIN_SIZE, H);

  let palette: RGBA[] = [];
  let hasNewPalette = false;
  const fileLayers: FileLayer[] = [];
  const frames: Frame[] = [];
  // Per frame: layer index -> pixels (outW*outH)
  const celsByFrame: Map<number, Uint32Array>[] = [];
  const fileTags: { from: number; to: number; dir: number; repeat: number; color: string; name: string }[] = [];
  let nextId = 1;

  const decodePixels = (data: Uint8Array, count: number): Uint32Array => {
    const out = new Uint32Array(count);
    const bpp = depth / 8;
    if (data.length < count * bpp) throw new AseError('A cel has fewer pixels than expected.');
    for (let i = 0; i < count; i++) {
      if (depth === 32) {
        const o = i * 4;
        out[i] = rgba(data[o], data[o + 1], data[o + 2], data[o + 3]);
      } else if (depth === 16) {
        const v = data[i * 2], a = data[i * 2 + 1];
        out[i] = rgba(v, v, v, a);
      } else {
        out[i] = data[i]; // palette index, resolved per layer below
      }
    }
    return out;
  };

  for (let fi = 0; fi < nFrames; fi++) {
    const frameStart = r.pos;
    const frameBytes = r.u32();
    if (r.u16() !== FRAME_MAGIC) throw new AseError(`Frame ${fi + 1} is damaged (wrong frame magic).`);
    const oldChunks = r.u16();
    const duration = r.u16();
    r.skip(2);
    const newChunks = r.u32();
    const nChunks = newChunks === 0 ? oldChunks : newChunks;
    frames.push({ id: nextId++, duration: duration || 100 });
    const cels = new Map<number, Uint32Array>();
    celsByFrame.push(cels);

    for (let ci = 0; ci < nChunks; ci++) {
      const cStart = r.pos;
      const size = r.u32();
      const type = r.u16();
      if (size < 6) throw new AseError('A chunk has an invalid size.');
      const cEnd = cStart + size;
      if (cEnd > r.length) throw new AseError('The file ends too early (it may be damaged or only partly downloaded).');

      if (type === CHUNK.LAYER) {
        const lf = r.u16(), lt = r.u16(), level = r.u16();
        r.u16(); r.u16();
        const blend = r.u16();
        const opacity = r.u8();
        r.skip(3);
        const lname = r.str();
        fileLayers.push({ flags: lf, type: lt, level, blend, opacity: flags & HEADER_FLAG_LAYER_OPACITY ? opacity : 255, name: lname });
      } else if (type === CHUNK.CEL) {
        const li = r.u16(), cx = r.i16(), cy = r.i16(), celOpacity = r.u8(), celType = r.u16();
        r.i16(); r.skip(5);
        let px: Uint32Array | null = null, cw = 0, chh = 0;
        if (celType === 0 || celType === 2) {
          cw = r.u16(); chh = r.u16();
          const data = r.bytes(cEnd - r.pos);
          let rawData: Uint8Array;
          try { rawData = celType === 2 ? unzlibSync(data) : data; }
          catch { throw new AseError(`A cel in frame ${fi + 1} could not be decompressed.`); }
          px = decodePixels(rawData, cw * chh);
        } else if (celType === 1) {
          const linkFrame = r.u16();
          const src = celsByFrame[linkFrame]?.get(li);
          if (src) cels.set(li, src.slice());
        } else if (celType === 3) {
          warnings.add('Tilemap layers are not supported yet and were left out.');
        }
        if (px) {
          const full = new Uint32Array(outW * outH);
          const lay = fileLayers[li];
          const isBg = !!lay && !!(lay.flags & LAYER_BACKGROUND);
          for (let y = 0; y < chh; y++) {
            const dy = cy + y;
            if (dy < 0 || dy >= H) continue;
            for (let x = 0; x < cw; x++) {
              const dx = cx + x;
              if (dx < 0 || dx >= W) continue;
              let c = px[y * cw + x];
              if (depth === 8) {
                c = c === transparentIndex && !isBg ? 0 : (palette[c] ?? 0);
              }
              if (celOpacity < 255 && c >>> 24) {
                c = ((c & 0x00ffffff) | (Math.round(((c >>> 24) * celOpacity) / 255) << 24)) >>> 0;
              }
              full[dy * outW + dx] = c;
            }
          }
          cels.set(li, full);
        }
      } else if (type === CHUNK.PALETTE) {
        hasNewPalette = true;
        const total = r.u32(), first = r.u32(), last = r.u32();
        r.skip(8);
        if (palette.length < total) palette = palette.concat(new Array(total - palette.length).fill(rgba(0, 0, 0)));
        for (let i = first; i <= last && r.pos < cEnd; i++) {
          const ef = r.u16();
          const c = rgba(r.u8(), r.u8(), r.u8(), r.u8());
          if (ef & 1) r.str();
          palette[i] = c;
        }
      } else if (type === CHUNK.TAGS) {
        const count = r.u16();
        r.skip(8);
        for (let k = 0; k < count && r.pos < cEnd; k++) {
          const from = r.u16(), to = r.u16(), dir = r.u8(), repeat = r.u16();
          r.skip(6);
          const R = r.u8(), G = r.u8(), B = r.u8();
          r.skip(1);
          const tagName = r.str();
          fileTags.push({ from, to, dir, repeat, color: '#' + [R, G, B].map((v) => v.toString(16).padStart(2, '0')).join(''), name: tagName });
        }
      } else if (type === CHUNK.OLD_PALETTE && !hasNewPalette) {
        const packets = r.u16();
        let idx = 0;
        for (let p = 0; p < packets; p++) {
          idx += r.u8();
          let n = r.u8();
          if (n === 0) n = 256;
          for (let k = 0; k < n; k++) palette[idx++] = rgba(r.u8(), r.u8(), r.u8());
        }
      }
      // Every chunk (known or not) is skipped by its declared size.
      r.pos = cEnd;
    }
    if (frameBytes >= 16) r.pos = frameStart + frameBytes;
  }

  // ---- Map file layers to app layers (normal image layers only; groups flattened).
  const layers: Layer[] = [];
  const indexToId = new Map<number, number>();
  const hiddenAtLevel: boolean[] = [];
  fileLayers.forEach((fl, i) => {
    const parentHidden = fl.level > 0 && hiddenAtLevel.slice(0, fl.level).some(Boolean);
    hiddenAtLevel[fl.level] = !(fl.flags & LAYER_VISIBLE) || parentHidden;
    hiddenAtLevel.length = fl.level + 1;
    if (fl.type === 1) { warnings.add('Layer groups were flattened (their layers are kept).'); return; }
    if (fl.type === 2) { warnings.add('Tilemap layers are not supported yet and were left out.'); return; }
    if (fl.flags & LAYER_REFERENCE) { warnings.add('Aseprite reference layers were left out.'); return; }
    if (fl.blend !== 0) warnings.add('Blend modes other than Normal are shown as Normal.');
    const id = nextId++;
    indexToId.set(i, id);
    layers.push({ id, name: fl.name || `Layer ${layers.length + 1}`, visible: !hiddenAtLevel[fl.level], opacity: fl.opacity });
  });
  if (!layers.length) layers.push({ id: nextId++, name: 'Layer 1', visible: true, opacity: 255 });
  if (!frames.length) frames.push({ id: nextId++, duration: 100 });

  const celMap = new Map<string, Uint32Array>();
  celsByFrame.forEach((cels, fi) => {
    for (const [li, px] of cels) {
      const id = indexToId.get(li);
      if (id != null && frames[fi]) celMap.set(celKey(id, frames[fi].id), px);
    }
  });

  // Tags point at frames by index in the file; ours point at frame ids.
  const tags: Tag[] = [];
  for (const ft of fileTags) {
    const a = frames[Math.min(ft.from, ft.to)], b = frames[Math.max(ft.from, ft.to)];
    if (!a || !b) continue;
    const pingpong = ft.dir === 2 || ft.dir === 3;
    tags.push({
      name: ft.name || `Tag ${tags.length + 1}`, from: a.id, to: b.id,
      play: pingpong ? 'pingpong' : ft.repeat === 1 ? 'once' : 'loop',
      ...(ft.dir === 1 || ft.dir === 3 ? { reverse: true } : {}),
      color: ft.color === '#000000' ? TAG_COLORS[tags.length % TAG_COLORS.length] : ft.color,
    });
  }
  if (fileTags.some((ft) => ft.repeat > 1)) warnings.add('Tags that repeat a set number of times play as loops here.');

  if (!palette.length) palette = [rgba(0, 0, 0), rgba(255, 255, 255)];
  if (palette.length > 256) { palette = palette.slice(0, 256); warnings.add('Only the first 256 palette colours were kept.'); }

  return {
    sprite: {
      name,
      width: outW,
      height: outH,
      layers,
      frames,
      cels: celMap,
      palette,
      paletteName: `${name} palette`,
      grid: importGrid(gridW, gridH, outW, outH),
      nextId,
      ...(tags.length ? { tags } : {}),
    },
    warnings: [...warnings],
  };
}

/**
 * Aseprite stores a 16×16 grid in every file by default, so only treat the
 * grid as a tile grid when it looks deliberate: a non-default size, or the
 * default size on a tileset-sized canvas (64 px or more on both sides).
 */
function importGrid(gw: number, gh: number, w: number, h: number) {
  if (gw <= 0 || gh <= 0 || gw >= w || gh >= h) return null;
  if (gw === 16 && gh === 16 && (w < 64 || h < 64)) return null;
  return { w: gw, h: gh };
}
