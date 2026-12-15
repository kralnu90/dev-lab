import { describe, it, expect } from 'vitest';
import { unzlibSync } from 'fflate';
import { writeFileSync, mkdirSync } from 'node:fs';
import { exportPng, exportGif, exportSheet, fileNames, slugify } from '../src/core/exports';
import { encodePng } from '../src/core/png';
import { encodeGif } from '../src/core/gif';
import { rgba } from '../src/core/color';
import { buildTestSprite } from './fixtures';

function decodePng(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset);
  expect([...b.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  let p = 8, w = 0, h = 0;
  const idat: Uint8Array[] = [];
  while (p < b.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(...b.subarray(p + 4, p + 8));
    if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); expect(b[p + 16]).toBe(8); expect(b[p + 17]).toBe(6); }
    if (type === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = unzlibSync(Uint8Array.from(idat.flatMap((x) => [...x])));
  const px = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    expect(raw[y * (w * 4 + 1)]).toBe(0);
    for (let x = 0; x < w; x++) { const o = y * (w * 4 + 1) + 1 + x * 4; px[y * w + x] = rgba(raw[o], raw[o + 1], raw[o + 2], raw[o + 3]); }
  }
  return { w, h, px };
}

/** Minimal GIF decoder (independent of the encoder) for checking output. */
function decodeGif(b: Uint8Array) {
  expect(String.fromCharCode(...b.subarray(0, 6))).toBe('GIF89a');
  const w = b[6] | (b[7] << 8), h = b[8] | (b[9] << 8);
  const gctSize = 2 << (b[10] & 7);
  const gct: number[] = [];
  for (let i = 0; i < gctSize; i++) gct.push(rgba(b[13 + i * 3], b[14 + i * 3], b[15 + i * 3]));
  let p = 13 + gctSize * 3;
  const frames: { delay: number; trans: number; idx: Uint8Array }[] = [];
  let delay = 0, trans = -1, loop = false;
  while (b[p] !== 0x3b) {
    if (b[p] === 0x21) {
      const label = b[p + 1];
      if (label === 0xf9) { delay = b[p + 4] | (b[p + 5] << 8); trans = b[p + 3] & 1 ? b[p + 6] : -1; }
      if (label === 0xff) loop = true;
      p += 2;
      while (b[p]) p += b[p] + 1;
      p++;
    } else if (b[p] === 0x2c) {
      p += 10;
      const min = b[p++];
      const data: number[] = [];
      while (b[p]) { data.push(...b.subarray(p + 1, p + 1 + b[p])); p += b[p] + 1; }
      p++;
      // LZW decode
      const clear = 1 << min, eoi = clear + 1;
      let size = min + 1, dict: number[][] = [], prev: number[] | null = null, bit = 0;
      const reset = () => { dict = []; for (let i = 0; i < clear; i++) dict[i] = [i]; dict[clear] = []; dict[eoi] = []; size = min + 1; prev = null; };
      reset();
      const out: number[] = [];
      for (;;) {
        let code = 0;
        for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
        if (code === clear) { reset(); continue; }
        if (code === eoi) break;
        let entry: number[];
        if (dict[code]) entry = dict[code];
        else if (prev) entry = [...prev, prev[0]];
        else throw new Error('bad code');
        out.push(...entry);
        if (prev) dict.push([...prev, entry[0]]);
        prev = entry;
        if (dict.length === 1 << size && size < 12) size++;
      }
      frames.push({ delay, trans, idx: Uint8Array.from(out) });
    } else throw new Error('bad block ' + b[p]);
  }
  return { w, h, gct, frames, loop };
}

describe('PNG', () => {
  it('encodes pixels that decode back exactly', () => {
    const px = Uint32Array.from({ length: 12 }, (_, i) => rgba(i * 20, 255 - i, i, i % 2 ? 255 : 0));
    const d = decodePng(encodePng(px, 4, 3));
    expect([d.w, d.h]).toEqual([4, 3]);
    expect([...d.px]).toEqual([...px]);
  });
  it('exports a scaled frame', () => {
    const sp = buildTestSprite();
    const f = exportPng(sp, 0, 2);
    expect(f.name).toBe('kpl-test@2x.png');
    const d = decodePng(f.data);
    expect([d.w, d.h]).toEqual([32, 32]);
  });
});

describe('GIF', () => {
  it('encodes frames, delays, transparency and looping', () => {
    const sp = buildTestSprite();
    const g = exportGif(sp);
    mkdirSync('test-output', { recursive: true });
    writeFileSync('test-output/kpl-test.gif', g.data);
    const d = decodeGif(g.data);
    expect([d.w, d.h]).toEqual([16, 16]);
    expect(d.loop).toBe(true);
    expect(d.frames.map((f) => f.delay)).toEqual([10, 20, 30]);
    for (const f of d.frames) {
      expect(f.idx.length).toBe(256);
      expect(f.trans).toBe(0);
      expect(f.idx[0]).toBe(0); // top-left is transparent
    }
    // Hero (50% opacity) blended over nothing has alpha 128 -> stays visible.
    const f0 = d.frames[0];
    expect(f0.idx[7 * 16 + 3]).not.toBe(0);
    expect(f0.idx[7 * 16 + 10]).toBe(0);
    expect(d.frames[2].idx[7 * 16 + 10]).not.toBe(0); // hero moved right
  });

  it('round-trips long noisy data through LZW (forces table resets)', () => {
    const w = 128, h = 128;
    let seed = 1;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    const cols = [rgba(255, 0, 0), rgba(0, 255, 0), rgba(0, 0, 255), rgba(9, 9, 9), rgba(200, 100, 50)];
    const px = Uint32Array.from({ length: w * h }, () => cols[rnd() % cols.length]);
    const d = decodeGif(encodeGif([{ px, delayMs: 100 }], w, h));
    const back = [...d.frames[0].idx].map((i) => d.gct[i]);
    expect(back).toEqual([...px]);
  });

  it('reduces to 255 colours when there are more', () => {
    const px = Uint32Array.from({ length: 64 * 64 }, (_, i) => rgba(i & 255, (i >> 4) & 255, (i >> 8) * 40));
    const d = decodeGif(encodeGif([{ px, delayMs: 50 }], 64, 64));
    expect(d.gct.length).toBe(256);
    expect(Math.max(...d.frames[0].idx)).toBeLessThanOrEqual(255);
  });
});

describe('sprite sheet + JSON', () => {
  it('row layout with Aseprite-style array JSON', () => {
    const sp = buildTestSprite();
    const { png, json, data } = exportSheet(sp, { appVersion: '0.3.0' });
    expect(png.name).toBe('kpl-test-sheet.png');
    expect(json.name).toBe('kpl-test-sheet.json');
    const d = decodePng(png.data);
    expect([d.w, d.h]).toEqual([48, 16]);
    expect(data.meta.image).toBe('kpl-test-sheet.png');
    expect(data.meta.size).toEqual({ w: 48, h: 16 });
    expect(data.frames.map((f) => [f.filename, f.frame.x, f.duration])).toEqual([
      ['kpl-test-0', 0, 100], ['kpl-test-1', 16, 200], ['kpl-test-2', 32, 300]]);
    expect(JSON.parse(new TextDecoder().decode(json.data))).toEqual(data);
    writeFileSync('test-output/kpl-test-sheet.png', png.data);
    writeFileSync('test-output/kpl-test-sheet.json', json.data);
  });

  it('grid layout at 2x', () => {
    const sp = buildTestSprite();
    const { data } = exportSheet(sp, { layout: 'grid', scale: 2 });
    expect(data.meta.size).toEqual({ w: 64, h: 64 });
    expect(data.frames[2].frame).toEqual({ x: 0, y: 32, w: 32, h: 32 });
    expect(data.meta.image).toBe('kpl-test-sheet@2x.png');
  });
});

describe('file names', () => {
  it('are tidy and consistent', () => {
    expect(slugify('Hero Walk (v2)!')).toBe('hero-walk-v2');
    expect(slugify('Café Sprite')).toBe('cafe-sprite');
    expect(slugify('***')).toBe('sprite');
    expect(fileNames('Hero Walk', 4)).toEqual({
      aseprite: 'hero-walk.aseprite', png: 'hero-walk@4x.png', gif: 'hero-walk@4x.gif',
      sheetPng: 'hero-walk-sheet@4x.png', sheetJson: 'hero-walk-sheet@4x.json', godot: 'hero-walk@4x.tres' });
  });
});
