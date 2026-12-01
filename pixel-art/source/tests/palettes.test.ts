import { describe, it, expect } from 'vitest';
import { parseGpl, serializeGpl, PRESET_PALETTES } from '../src/core/palettes';
import { rgba, toHex, fromHex, blendOver } from '../src/core/color';

describe('palettes', () => {
  it('presets have the expected sizes', () => {
    expect(PRESET_PALETTES.map((p) => [p.name, p.colors.length])).toEqual([
      ['PICO-8', 16], ['DB16', 16], ['DB32', 32], ['Game Boy', 4]]);
  });
  it('round-trips .gpl', () => {
    const p = { name: 'Test', colors: [rgba(1, 2, 3), rgba(255, 128, 0)] };
    const back = parseGpl(serializeGpl(p));
    expect(back.name).toBe('Test');
    expect(back.colors).toEqual(p.colors);
  });
  it('parses GIMP/Aseprite style files with names, comments and RGBA channels', () => {
    const txt = 'GIMP Palette\nName: Mine\nColumns: 4\n# comment\n255   0   0\tRed\n  0 255   0 Green\n';
    expect(parseGpl(txt).colors).toEqual([rgba(255, 0, 0), rgba(0, 255, 0)]);
    const rgbaTxt = 'GIMP Palette\nChannels: RGBA\n10 20 30 128 Semi\n';
    expect(parseGpl(rgbaTxt).colors).toEqual([rgba(10, 20, 30, 128)]);
  });
  it('rejects files that are not palettes', () => {
    expect(() => parseGpl('hello')).toThrow(/GIMP Palette/);
  });
});

describe('color', () => {
  it('hex round trip', () => {
    expect(toHex(fromHex('#1d2b53')!)).toBe('#1d2b53');
    expect(fromHex('nope')).toBeNull();
  });
  it('blends half-transparent red over blue', () => {
    const c = blendOver(rgba(0, 0, 255), rgba(255, 0, 0), 128);
    expect(toHex(c)).toBe('#80007f');
  });
});

import { emptySlot, addColors, closeGaps, filledColors } from '../src/core/palettes';
import { rgba as rgbaC, EMPTY_SLOT, isEmptySlot } from '../src/core/color';

describe('empty palette slots', () => {
  const A = rgbaC(255, 0, 0), B = rgbaC(0, 255, 0), C = rgbaC(0, 0, 255), D = rgbaC(9, 9, 9);

  it('emptying a slot keeps the others in place', () => {
    const p = emptySlot([A, B, C], 1);
    expect(p).toEqual([A, EMPTY_SLOT, C]);
    expect(isEmptySlot(p[1])).toBe(true);
    expect(filledColors(p)).toEqual([A, C]);
    expect(closeGaps(p)).toEqual([A, C]);
  });

  it('adding fills the first gap, then appends', () => {
    const r = addColors([A, EMPTY_SLOT, C, EMPTY_SLOT], [D, B, rgbaC(1, 2, 3)]);
    expect(r.palette).toEqual([A, D, C, B, rgbaC(1, 2, 3)]);
    expect(r.added).toBe(3);
  });

  it('skips colours already there and stops at the limit', () => {
    const r = addColors([A, B], [A, C, C, D], 3);
    expect(r.palette).toEqual([A, B, C]);
    expect(r.added).toBe(1);
    expect(r.skipped).toBe(1);
  });

  it('never writes empty slots into a .gpl file', () => {
    const text = serializeGpl({ name: 'Gaps', colors: [A, EMPTY_SLOT, C] });
    expect(parseGpl(text).colors).toEqual([A, C]);
  });
});
