import { describe, it, expect } from 'vitest';
import { takeHandoff, HANDOFF_KEY } from '../src/app/handoff';
import { writeAseprite } from '../src/core/aseprite';
import { createSprite, getCel } from '../src/core/sprite';
import { rgba } from '../src/core/color';

class MemStorage {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
}
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

describe('handoff from other lab tools', () => {
  it('opens an .aseprite sent by Studio Art and removes it', () => {
    const sp = createSprite({ name: 'x', width: 12, height: 9, palette: [rgba(255, 0, 0), rgba(0, 0, 255)], paletteName: 'p' });
    getCel(sp, sp.layers[0].id, sp.frames[0].id)[5] = rgba(255, 0, 0);
    const st = new MemStorage();
    st.setItem(HANDOFF_KEY, JSON.stringify({ kind: 'kdl-handoff', format: 'aseprite', from: 'studio-art', name: 'Castle', data: b64(writeAseprite(sp)) }));
    const got = takeHandoff(st as unknown as Storage)!;
    expect(got.name).toBe('Castle');
    expect(got.from).toBe('Studio Art');
    expect(got.sprite.width).toBe(12);
    expect(got.sprite.height).toBe(9);
    expect(got.sprite.palette.length).toBe(2);
    const cel = got.sprite.cels.get(`${got.sprite.layers[0].id}:${got.sprite.frames[0].id}`)!;
    expect(cel[5]).toBe(rgba(255, 0, 0));
    expect(got.auto).toBe(false);
    expect(st.getItem(HANDOFF_KEY)).toBeNull();
    st.setItem(HANDOFF_KEY, JSON.stringify({ kind: 'kdl-handoff', format: 'aseprite', from: 'studio-art', name: 'Day 12 · Tea Break', auto: true, data: b64(writeAseprite(sp)) }));
    expect(takeHandoff(st as unknown as Storage)!.auto).toBe(true);
  });
  it('ignores nothing, junk and other formats (and clears junk)', () => {
    const st = new MemStorage();
    expect(takeHandoff(st as unknown as Storage)).toBeNull();
    st.setItem(HANDOFF_KEY, '{not json');
    expect(takeHandoff(st as unknown as Storage)).toBeNull();
    expect(st.getItem(HANDOFF_KEY)).toBeNull();
    st.setItem(HANDOFF_KEY, JSON.stringify({ kind: 'kdl-handoff', format: 'png', data: 'AAAA' }));
    expect(takeHandoff(st as unknown as Storage)).toBeNull();
  });
});

describe('Studio Art writer → Pixel Art reader', () => {
  it('reads the .aseprite that Studio Art writes (layers, palette, pixels, cropping)', async () => {
    // @ts-ignore plain JS module from the lab
    const { writeAseprite: studioWrite } = await import('../../../studio-art/js/formats.js');
    const { deflateSync } = await import('node:zlib');
    const w = 20, h = 10;
    const a = new Uint8ClampedArray(w * h * 4), b = new Uint8ClampedArray(w * h * 4);
    a.set([255, 0, 0, 255], (3 * w + 4) * 4);
    b.set([0, 0, 255, 255], (9 * w + 19) * 4);
    const bytes: Uint8Array = await studioWrite({ w, h, palette: [[255, 0, 0], [0, 0, 255]], layers: [
      { name: 'Ink é', visible: true, opacity: 255, rgba: a },
      { name: 'Hidden', visible: false, opacity: 128, rgba: b },
    ] }, async (u: Uint8Array) => new Uint8Array(deflateSync(u)));
    const { sprite, warnings } = (await import('../src/core/aseprite')).readAseprite(bytes, 'S');
    expect(warnings).toEqual([]);
    expect([sprite.width, sprite.height]).toEqual([20, 10]);
    expect(sprite.layers.map((l) => [l.name, l.visible, l.opacity])).toEqual([['Ink é', true, 255], ['Hidden', false, 128]]);
    expect(sprite.palette).toEqual([rgba(255, 0, 0), rgba(0, 0, 255)]);
    const f = sprite.frames[0].id;
    expect(sprite.cels.get(`${sprite.layers[0].id}:${f}`)![3 * w + 4]).toBe(rgba(255, 0, 0));
    expect(sprite.cels.get(`${sprite.layers[1].id}:${f}`)![9 * w + 19]).toBe(rgba(0, 0, 255));
  });
});
