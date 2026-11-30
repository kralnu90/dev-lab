import { describe, it, expect, beforeAll } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { unzlibSync } from 'fflate';
import { writeAseprite, readAseprite, AseError } from '../src/core/aseprite';
import { createSprite, celKey } from '../src/core/sprite';
import { buildTestSprite } from './fixtures';
import { rgba } from '../src/core/color';
import { PRESET_PALETTES } from '../src/core/palettes';

// ------------------------------------------------------------------
// Independent spec checker: walks the bytes exactly as the public
// .aseprite spec describes, without using the app's reader.
// ------------------------------------------------------------------
interface Parsed {
  header: Record<string, number>;
  frames: { bytes: number; magic: number; oldChunks: number; duration: number; newChunks: number; chunks: { type: number; size: number; body: DataView; offset: number }[] }[];
}

function specParse(buf: Uint8Array): Parsed {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const header = {
    fileSize: dv.getUint32(0, true), magic: dv.getUint16(4, true), frames: dv.getUint16(6, true),
    width: dv.getUint16(8, true), height: dv.getUint16(10, true), depth: dv.getUint16(12, true),
    flags: dv.getUint32(14, true), speed: dv.getUint16(18, true), zero1: dv.getUint32(20, true), zero2: dv.getUint32(24, true),
    transparentIndex: dv.getUint8(28), numColors: dv.getUint16(32, true), pixelW: dv.getUint8(34), pixelH: dv.getUint8(35),
    gridW: dv.getUint16(40, true), gridH: dv.getUint16(42, true),
  };
  const frames: Parsed['frames'] = [];
  let p = 128;
  for (let f = 0; f < header.frames; f++) {
    const fr = { bytes: dv.getUint32(p, true), magic: dv.getUint16(p + 4, true), oldChunks: dv.getUint16(p + 6, true), duration: dv.getUint16(p + 8, true), newChunks: dv.getUint32(p + 12, true), chunks: [] as Parsed['frames'][0]['chunks'] };
    let c = p + 16;
    for (let i = 0; i < fr.newChunks; i++) {
      const size = dv.getUint32(c, true), type = dv.getUint16(c + 4, true);
      fr.chunks.push({ type, size, body: new DataView(buf.buffer, buf.byteOffset + c + 6, size - 6), offset: c + 6 });
      c += size;
    }
    expect(c - p).toBe(fr.bytes); // chunks exactly fill the frame
    frames.push(fr);
    p += fr.bytes;
  }
  expect(p).toBe(buf.length); // frames exactly fill the file
  return { header, frames };
}

const readStr = (dv: DataView, at: number) => {
  const n = dv.getUint16(at, true);
  return new TextDecoder().decode(new Uint8Array(dv.buffer, dv.byteOffset + at + 2, n));
};

describe('.aseprite writer: 2 layers × 3 frames, checked against the spec', () => {
  let bytes: Uint8Array;
  let parsed: Parsed;
  const sp = buildTestSprite();

  beforeAll(() => {
    bytes = writeAseprite(sp);
    parsed = specParse(bytes);
    // Saved so CI can upload it for checking in Aseprite (see docs/TESTING.md).
    mkdirSync('test-output', { recursive: true });
    writeFileSync('test-output/kpl-test-2layers-3frames.aseprite', bytes);
  });

  it('header is 128 bytes with the right magic, size and fields', () => {
    const h = parsed.header;
    expect(h.magic).toBe(0xa5e0);
    expect(h.fileSize).toBe(bytes.length);
    expect(h.frames).toBe(3);
    expect([h.width, h.height]).toEqual([16, 16]);
    expect(h.depth).toBe(32);
    expect(h.flags & 1).toBe(1); // layer opacity is valid
    expect([h.zero1, h.zero2]).toEqual([0, 0]);
    expect(h.numColors).toBe(16);
    expect([h.pixelW, h.pixelH]).toEqual([1, 1]);
    expect([...bytes.subarray(44, 128)].every((b) => b === 0)).toBe(true); // reserved
  });

  it('every frame has the frame magic, its duration and matching chunk counts', () => {
    expect(parsed.frames.map((f) => f.magic)).toEqual([0xf1fa, 0xf1fa, 0xf1fa]);
    expect(parsed.frames.map((f) => f.duration)).toEqual([100, 200, 300]);
    for (const f of parsed.frames) {
      expect(f.oldChunks).toBe(f.newChunks);
      expect(f.chunks).toHaveLength(f.newChunks);
    }
  });

  it('first frame has colour profile, palettes and 2 layer chunks (bottom first); other frames only cels', () => {
    const types = (fi: number) => parsed.frames[fi].chunks.map((c) => c.type);
    expect(types(0)).toEqual([0x2007, 0x0004, 0x2019, 0x2004, 0x2004, 0x2005, 0x2005]);
    expect(types(1)).toEqual([0x2005, 0x2005]);
    expect(types(2)).toEqual([0x2005, 0x2005]);

    const layers = parsed.frames[0].chunks.filter((c) => c.type === 0x2004).map((c) => ({
      flags: c.body.getUint16(0, true), type: c.body.getUint16(2, true), level: c.body.getUint16(4, true),
      blend: c.body.getUint16(10, true), opacity: c.body.getUint8(12), name: readStr(c.body, 16),
    }));
    expect(layers).toEqual([
      { flags: 3, type: 0, level: 0, blend: 0, opacity: 255, name: 'Background' },
      { flags: 3, type: 0, level: 0, blend: 0, opacity: 128, name: 'Hero' },
    ]);
  });

  it('colour profile chunk is sRGB', () => {
    const c = parsed.frames[0].chunks[0];
    expect(c.size).toBe(6 + 16);
    expect(c.body.getUint16(0, true)).toBe(1);
  });

  it('palette chunks hold the 16 PICO-8 colours', () => {
    const pal = parsed.frames[0].chunks.find((c) => c.type === 0x2019)!;
    expect([pal.body.getUint32(0, true), pal.body.getUint32(4, true), pal.body.getUint32(8, true)]).toEqual([16, 0, 15]);
    const colors: number[] = [];
    for (let i = 0; i < 16; i++) {
      const o = 20 + i * 6;
      expect(pal.body.getUint16(o, true)).toBe(0); // no name
      colors.push(rgba(pal.body.getUint8(o + 2), pal.body.getUint8(o + 3), pal.body.getUint8(o + 4), pal.body.getUint8(o + 5)));
    }
    expect(colors).toEqual(PRESET_PALETTES[0].colors);
    const old = parsed.frames[0].chunks.find((c) => c.type === 0x0004)!;
    expect([old.body.getUint16(0, true), old.body.getUint8(2), old.body.getUint8(3)]).toEqual([1, 0, 16]);
  });

  it('cels are zlib-compressed RGBA, cropped, on the right layer, in the right place', () => {
    const pico = PRESET_PALETTES[0].colors;
    parsed.frames.forEach((f, fi) => {
      const cels = f.chunks.filter((c) => c.type === 0x2005).map((c) => {
        const b = c.body;
        const cel = { layer: b.getUint16(0, true), x: b.getInt16(2, true), y: b.getInt16(4, true), opacity: b.getUint8(6), type: b.getUint16(7, true), z: b.getInt16(9, true), w: b.getUint16(16, true), h: b.getUint16(18, true) };
        const data = unzlibSync(new Uint8Array(b.buffer, b.byteOffset + 20, b.byteLength - 20));
        expect(data.length).toBe(cel.w * cel.h * 4);
        return { ...cel, first: rgba(data[0], data[1], data[2], data[3]) };
      });
      expect(cels).toEqual([
        { layer: 0, x: 0, y: 12, opacity: 255, type: 2, z: 0, w: 16, h: 4, first: pico[1] },
        { layer: 1, x: 2 + fi * 3, y: 6, opacity: 255, type: 2, z: 0, w: 4, h: 4, first: pico[8] },
      ]);
    });
  });

  it('round-trips through the app reader without changes', () => {
    const { sprite: back, warnings } = readAseprite(bytes, 'kpl-test');
    expect(warnings).toEqual([]);
    expect(back.layers.map((l) => [l.name, l.opacity, l.visible])).toEqual([['Background', 255, true], ['Hero', 128, true]]);
    expect(back.frames.map((f) => f.duration)).toEqual([100, 200, 300]);
    expect(back.palette).toEqual(sp.palette);
    sp.frames.forEach((f, fi) => sp.layers.forEach((l, li) => {
      const a = sp.cels.get(celKey(l.id, f.id))!;
      const b = back.cels.get(celKey(back.layers[li].id, back.frames[fi].id))!;
      expect([...b]).toEqual([...a]);
    }));
  });
});

describe('.aseprite reader', () => {
  it('keeps hidden layers hidden and empty cels empty', () => {
    const sp = createSprite({ name: 'x', width: 8, height: 8, palette: [rgba(1, 2, 3)], paletteName: 'p' });
    sp.layers.push({ id: sp.nextId++, name: 'Ghost', visible: false, opacity: 255 });
    const back = readAseprite(writeAseprite(sp)).sprite;
    expect(back.layers.map((l) => l.visible)).toEqual([true, false]);
    expect(back.cels.size).toBe(0);
  });

  it('keeps a tileset grid and writes none for plain sprites', () => {
    const sp = createSprite({ name: 't', width: 128, height: 128, palette: [0xff000000], paletteName: 'p', grid: { w: 16, h: 16 } });
    expect(readAseprite(writeAseprite(sp)).sprite.grid).toEqual({ w: 16, h: 16 });
    const plain = createSprite({ name: 't', width: 32, height: 32, palette: [0xff000000], paletteName: 'p' });
    expect(readAseprite(writeAseprite(plain)).sprite.grid).toBeNull();
  });

  it('reads linked cels, indexed colour and layer groups', () => {
    // Hand-built indexed file: 8×8, 2 frames, group "G" containing layer "L".
    const parts: number[] = [];
    const u8 = (v: number) => parts.push(v & 255);
    const u16 = (v: number) => { u8(v); u8(v >> 8); };
    const u32 = (v: number) => { u16(v & 0xffff); u16(v >>> 16); };
    const str = (s: string) => { u16(s.length); for (const ch of s) u8(ch.charCodeAt(0)); };
    const chunkBytes = (type: number, body: number[]) => { const out: number[] = []; const save = parts.splice(0); u32(body.length + 6); u16(type); out.push(...parts.splice(0), ...body); parts.push(...save); return out; };
    const capture = (fn: () => void) => { const save = parts.splice(0); fn(); const out = parts.splice(0); parts.push(...save); return out; };

    const pal = capture(() => { u32(2); u32(0); u32(1); for (let i = 0; i < 8; i++) u8(0); u16(0); u8(0); u8(0); u8(0); u8(255); u16(0); u8(0); u8(255); u8(0); u8(255); });
    const layer = (name: string, type: number, level: number) => capture(() => { u16(1); u16(type); u16(level); u16(0); u16(0); u16(0); u8(255); u8(0); u8(0); u8(0); str(name); });
    const cel0 = capture(() => { u16(1); u16(0); u16(0); u8(255); u16(0); u16(0); for (let i = 0; i < 5; i++) u8(0); u16(2); u16(1); u8(1); u8(0); });
    const cel1 = capture(() => { u16(1); u16(0); u16(0); u8(255); u16(1); u16(0); for (let i = 0; i < 5; i++) u8(0); u16(0); });
    const frame = (chunks: number[][], dur: number) => { const body = chunks.flat(); return capture(() => { u32(16 + body.length); u16(0xf1fa); u16(chunks.length); u16(dur); u16(0); u32(chunks.length); parts.push(...body); }); };
    const f0 = frame([chunkBytes(0x2019, pal), chunkBytes(0x2004, layer('G', 1, 0)), chunkBytes(0x2004, layer('L', 0, 1)), chunkBytes(0x2005, cel0)], 120);
    const f1 = frame([chunkBytes(0x2005, cel1)], 90);
    const header = capture(() => { u32(128 + f0.length + f1.length); u16(0xa5e0); u16(2); u16(8); u16(8); u16(8); u32(1); u16(100); u32(0); u32(0); u8(0); u8(0); u8(0); u8(0); u16(2); u8(1); u8(1); u16(0); u16(0); u16(0); u16(0); for (let i = 0; i < 84; i++) u8(0); });
    const file = Uint8Array.from([...header, ...f0, ...f1]);

    const { sprite, warnings } = readAseprite(file, 'idx');
    expect(sprite.layers.map((l) => l.name)).toEqual(['L']);
    expect(warnings.join(' ')).toMatch(/groups were flattened/);
    expect(sprite.frames.map((f) => f.duration)).toEqual([120, 90]);
    const c0 = sprite.cels.get(celKey(sprite.layers[0].id, sprite.frames[0].id))!;
    const c1 = sprite.cels.get(celKey(sprite.layers[0].id, sprite.frames[1].id))!;
    expect(c0[0]).toBe(rgba(0, 255, 0));   // index 1 -> green
    expect(c0[1]).toBe(0);                 // index 0 = transparent index
    expect(c1[0]).toBe(rgba(0, 255, 0));   // linked cel copies frame 0
  });

  it('rejects files that are not .aseprite or are too big', () => {
    expect(() => readAseprite(new Uint8Array(200))).toThrow(AseError);
    const big = writeAseprite(createSprite({ name: 'b', width: 16, height: 16, palette: [0xff000000], paletteName: 'p' }));
    new DataView(big.buffer).setUint16(8, 512, true);
    expect(() => readAseprite(big)).toThrow(/up to 256/);
    expect(() => readAseprite(big.slice(0, 140))).toThrow(AseError);
  });
});
