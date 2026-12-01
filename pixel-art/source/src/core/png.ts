// Minimal PNG encoder (RGBA, 8-bit, no interlace) using zlib from fflate.
import { zlibSync } from 'fflate';

const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(b: Uint8Array, start: number, end: number) {
  let c = -1;
  for (let i = start; i < end; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** Encode packed RGBA pixels (see core/color) as a PNG file. */
export function encodePng(px: Uint32Array, w: number, h: number): Uint8Array {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const c = px[y * w + x], o = row + 1 + x * 4;
      raw[o] = c & 255; raw[o + 1] = (c >>> 8) & 255; raw[o + 2] = (c >>> 16) & 255; raw[o + 3] = c >>> 24;
    }
  }
  const idat = zlibSync(raw, { level: 9 });
  const out = new Uint8Array(8 + 25 + 12 + idat.length + 12);
  const dv = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  let p = 8;
  const chunk = (type: string, data: Uint8Array | null, len: number, fill?: (at: number) => void) => {
    dv.setUint32(p, len); p += 4;
    const start = p;
    for (let i = 0; i < 4; i++) out[p++] = type.charCodeAt(i);
    if (data) { out.set(data, p); } else fill?.(p);
    p += len;
    dv.setUint32(p, crc32(out, start, p)); p += 4;
  };
  chunk('IHDR', null, 13, (at) => { dv.setUint32(at, w); dv.setUint32(at + 4, h); out[at + 8] = 8; out[at + 9] = 6; out[at + 10] = 0; out[at + 11] = 0; out[at + 12] = 0; });
  chunk('IDAT', idat, idat.length);
  chunk('IEND', null, 0);
  return out;
}

/** Nearest-neighbour upscale by a whole number. */
export function scalePixels(px: Uint32Array, w: number, h: number, s: number): Uint32Array {
  if (s === 1) return px;
  const out = new Uint32Array(w * s * h * s);
  for (let y = 0; y < h * s; y++) {
    const sy = (y / s) | 0;
    for (let x = 0; x < w * s; x++) out[y * w * s + x] = px[sy * w + ((x / s) | 0)];
  }
  return out;
}
