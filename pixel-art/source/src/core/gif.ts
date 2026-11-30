// Animated GIF encoder (GIF89a) with LZW compression, written for this app.
// GIF has at most 256 colours and 1-bit transparency, so pixels with alpha
// below 128 become transparent and colours are reduced if needed.

export interface GifFrame { px: Uint32Array; delayMs: number; }

/** Median-cut colour reduction to at most `max` colours (RGB only). */
function medianCut(colors: number[], max: number): number[] {
  type Box = number[];
  const ch = (c: number, i: number) => (c >>> (i * 8)) & 255;
  const boxes: Box[] = [colors];
  while (boxes.length < max) {
    // Split the box with the widest channel range.
    let best = -1, bestRange = -1, bestCh = 0;
    boxes.forEach((b, bi) => {
      if (b.length < 2) return;
      for (let i = 0; i < 3; i++) {
        let lo = 255, hi = 0;
        for (const c of b) { const v = ch(c, i); if (v < lo) lo = v; if (v > hi) hi = v; }
        if (hi - lo > bestRange) { bestRange = hi - lo; best = bi; bestCh = i; }
      }
    });
    if (best < 0 || bestRange <= 0) break;
    const b = boxes[best].sort((a, c) => ch(a, bestCh) - ch(c, bestCh));
    const mid = b.length >> 1;
    boxes.splice(best, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => {
    let r = 0, g = 0, bl = 0;
    for (const c of b) { r += c & 255; g += (c >>> 8) & 255; bl += (c >>> 16) & 255; }
    const n = b.length;
    return (Math.round(r / n) | (Math.round(g / n) << 8) | (Math.round(bl / n) << 16)) >>> 0;
  });
}

function lzw(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const out: number[] = [];
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let codeSize = minCodeSize + 1, next = eoi + 1;
  let cur = 0, bits = 0;
  const emit = (code: number) => {
    cur |= code << bits;
    bits += codeSize;
    while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; }
  };
  let table = new Map<number, number>();
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const code = table.get(key);
    if (code !== undefined) { prefix = code; continue; }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      table = new Map();
      next = eoi + 1;
      codeSize = minCodeSize + 1;
    } else {
      if (next >= 1 << codeSize) codeSize++;
      table.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(cur & 255);
  return Uint8Array.from(out);
}

export function encodeGif(frames: GifFrame[], w: number, h: number): Uint8Array {
  // 1. Collect colours (opaque pixels only).
  const counts = new Map<number, number>();
  for (const f of frames) for (const c of f.px) {
    if (c >>> 24 < 128) continue;
    const rgb = c & 0xffffff;
    counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
  }
  let palette = [...counts.keys()];
  if (palette.length > 255) palette = medianCut(palette, 255);
  // Index 0 is reserved for transparency.
  const lut = new Map<number, number>();
  const nearest = (rgb: number) => {
    const hit = lut.get(rgb);
    if (hit !== undefined) return hit;
    let best = 0, bd = Infinity;
    const r = rgb & 255, g = (rgb >>> 8) & 255, b = (rgb >>> 16) & 255;
    palette.forEach((p, i) => {
      const d = (r - (p & 255)) ** 2 + (g - ((p >>> 8) & 255)) ** 2 + (b - ((p >>> 16) & 255)) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    lut.set(rgb, best + 1);
    return best + 1;
  };
  const used = palette.length + 1;
  let tableBits = 1;
  while (1 << tableBits < used) tableBits++;
  const tableSize = 1 << tableBits;

  const out: number[] = [];
  const u16 = (v: number) => out.push(v & 255, (v >>> 8) & 255);
  const str = (s: string) => { for (const ch of s) out.push(ch.charCodeAt(0)); };

  str('GIF89a');
  u16(w); u16(h);
  out.push(0x80 | 0x70 | (tableBits - 1), 0, 0); // global colour table, 8-bit resolution
  out.push(0, 0, 0); // index 0: transparent (black)
  for (let i = 1; i < tableSize; i++) {
    const p = palette[i - 1] ?? 0;
    out.push(p & 255, (p >>> 8) & 255, (p >>> 16) & 255);
  }
  // Loop forever.
  out.push(0x21, 0xff, 0x0b); str('NETSCAPE2.0'); out.push(0x03, 0x01); u16(0); out.push(0);

  const minCode = Math.max(2, tableBits);
  for (const f of frames) {
    const idx = new Uint8Array(w * h);
    for (let i = 0; i < idx.length; i++) {
      const c = f.px[i];
      idx[i] = c >>> 24 < 128 ? 0 : nearest(c & 0xffffff);
    }
    // Graphic control: dispose to background (so transparency stays clean), transparent index 0.
    out.push(0x21, 0xf9, 0x04, (2 << 2) | 1);
    u16(Math.max(2, Math.round(f.delayMs / 10)));
    out.push(0, 0);
    out.push(0x2c); u16(0); u16(0); u16(w); u16(h); out.push(0);
    out.push(minCode);
    const data = lzw(idx, minCode);
    for (let i = 0; i < data.length; i += 255) {
      const n = Math.min(255, data.length - i);
      out.push(n);
      for (let k = 0; k < n; k++) out.push(data[i + k]);
    }
    out.push(0);
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}
