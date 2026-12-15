import { describe, it, expect } from 'vitest';
import { Editor } from '../src/editor/editor';
import { createSprite } from '../src/core/sprite';
import { rgba, alpha, red, green, blue } from '../src/core/color';
import { shadeStep, shadeStepByOrder, shadeRamp, toGrey, greyscaleInPlace, colorDistance } from '../src/core/shading';
import { checkPixels, lumpsOnPath } from '../src/core/checker';
import { ellipse, line, rect } from '../src/core/raster';
import { rgbToOklab } from '../src/core/color';

const L = (c: number) => rgbToOklab(red(c), green(c), blue(c))[0];

// A green ramp, a red ramp and a grey, mixed up in palette order on purpose.
const G1 = rgba(20, 60, 30), G2 = rgba(40, 110, 50), G3 = rgba(80, 170, 80), G4 = rgba(170, 230, 140);
const R1 = rgba(90, 20, 30), R2 = rgba(170, 40, 50), R3 = rgba(240, 100, 90);
const GREY = rgba(128, 128, 128);
const PAL = [R3, G2, GREY, G4, R1, G1, R2, G3];

describe('shading brush step', () => {
  it('steps to the next lighter and darker colour in the same family', () => {
    expect(shadeStep(G2, PAL, 1)).toBe(G3);
    expect(shadeStep(G3, PAL, 1)).toBe(G4);
    expect(shadeStep(G2, PAL, -1)).toBe(G1);
    expect(shadeStep(R2, PAL, 1)).toBe(R3);
    expect(shadeStep(R2, PAL, -1)).toBe(R1);
  });
  it('stops at the end of a ramp instead of jumping to another colour', () => {
    expect(shadeStep(G4, PAL, 1)).toBeNull();
    expect(shadeStep(R1, PAL, -1)).toBeNull();
  });
  it('leaves transparent pixels alone and keeps alpha', () => {
    expect(shadeStep(0, PAL, 1)).toBeNull();
    const half = (G2 & 0xffffff) | (128 << 24);
    const out = shadeStep(half >>> 0, PAL, 1)!;
    expect(alpha(out)).toBe(128);
    expect(out & 0xffffff).toBe(G3 & 0xffffff);
  });
  it('works for colours that are not in the palette', () => {
    expect(shadeStep(rgba(45, 115, 55), PAL, 1)).toBe(G3);
  });
});

describe('shading by palette order', () => {
  // Two greens that are near neighbours by lightness, laid out as separate ramps.
  const A1 = rgba(30, 90, 40), A2 = rgba(60, 140, 60), A3 = rgba(120, 200, 110);
  const B1 = rgba(35, 95, 45), B2 = rgba(70, 150, 75);
  const ORDER = [A1, A2, A3, B1, B2];
  it('steps to the slot beside it, keeping your ramp', () => {
    expect(shadeStepByOrder(A1, ORDER, 1)).toBe(A2);
    expect(shadeStepByOrder(A2, ORDER, 1)).toBe(A3);
    expect(shadeStepByOrder(B1, ORDER, 1)).toBe(B2);
    expect(shadeStepByOrder(A2, ORDER, -1)).toBe(A1);
  });
  it('stops at the end of a ramp, not at the next ramp in the row', () => {
    expect(shadeStepByOrder(A3, ORDER, 1)).toBeNull();
    expect(shadeStepByOrder(B1, ORDER, -1)).toBeNull();
    expect(shadeStepByOrder(R1, PAL, 1)).toBeNull(); // its neighbours in PAL are greens
  });
  it('falls back to nearest lightness for colours not in the palette', () => {
    expect(shadeStepByOrder(rgba(45, 115, 55), PAL, 1)).toBe(G3);
  });
});

describe('shade tool in the editor', () => {
  const mk = () => {
    const ed = new Editor(createSprite({ name: 't', width: 8, height: 8, palette: PAL, paletteName: 'x' }));
    ed.setColor(G2);
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 5, y: 0 }); ed.end(); // a green line (pixel-perfect is off-axis safe)
    ed.setTool('shade');
    return ed;
  };
  const px = (ed: Editor, x: number, y: number) => ed.activeCel[y * ed.w + x];

  it('lightens each pixel once per stroke, even when brushed over twice', () => {
    const ed = mk();
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 3, y: 0 }); ed.move({ x: 0, y: 0 }); ed.end();
    expect(px(ed, 0, 0)).toBe(G3);
    expect(px(ed, 3, 0)).toBe(G3);
    expect(px(ed, 4, 0)).toBe(G2);
    ed.begin({ x: 0, y: 0 }); ed.end();
    expect(px(ed, 0, 0)).toBe(G4);
  });
  it('darkens when set to Darken, ignores empty pixels, and undoes in one step', () => {
    const ed = mk();
    ed.opts.shadeDarker = true;
    ed.begin({ x: 1, y: 0 }); ed.move({ x: 1, y: 3 }); ed.end();
    expect(px(ed, 1, 0)).toBe(G1);
    expect(px(ed, 1, 2)).toBe(0);
    ed.undo();
    expect(px(ed, 1, 0)).toBe(G2);
  });
  it('can follow palette order', () => {
    const ed = mk();
    ed.opts.shadeByOrder = true;
    ed.begin({ x: 0, y: 0 }); ed.end();
    // G2 sits between R3 and GREY in PAL: neither is a green, so nowhere to go.
    expect(px(ed, 0, 0)).toBe(G2);
  });
  it('replace colour swaps it everywhere in one undo step', () => {
    const ed = mk();
    ed.addFrame(true); // a copy, so the line is in two frames
    const n = ed.replaceColor(G2, R2);
    expect(n).toBe(12);
    expect(px(ed, 3, 0)).toBe(R2);
    ed.undo();
    expect(px(ed, 3, 0)).toBe(G2);
    expect(ed.replaceColor(rgba(1, 2, 3), R2)).toBe(0);
  });
  it('follows mirror mode', () => {
    const ed = mk();
    ed.opts.mirrorX = true;
    ed.begin({ x: 2, y: 0 }); ed.end(); // mirror of x=2 is x=5
    expect(px(ed, 2, 0)).toBe(G3);
    expect(px(ed, 5, 0)).toBe(G3);
  });
});

describe('greyscale check', () => {
  it('keeps lightness order and alpha', () => {
    const a = toGrey(G1), b = toGrey(G3);
    expect(red(a)).toBe(green(a));
    expect(red(a)).toBe(blue(a));
    expect(red(b)).toBeGreaterThan(red(a));
    const buf = new Uint32Array([0, G2]);
    greyscaleInPlace(buf);
    expect(buf[0]).toBe(0);
    expect(alpha(buf[1])).toBe(255);
  });
});

describe('shade ramp maker', () => {
  it('runs dark to light with the base in the middle', () => {
    const r = shadeRamp(G2, 5);
    expect(r).toHaveLength(5);
    expect(r[2]).toBe(G2);
    for (let i = 1; i < r.length; i++) expect(L(r[i])).toBeGreaterThan(L(r[i - 1]));
  });
  it('hue shift moves shadows cool and highlights warm', () => {
    const plain = shadeRamp(R2, 5, 0), shifted = shadeRamp(R2, 5, 1);
    expect(blue(shifted[0])).toBeGreaterThan(blue(plain[0]));
    expect(colorDistance(plain[4], shifted[4])).toBeGreaterThan(0.01);
  });
  it('the shade brush walks every made ramp end to end, both ways', () => {
    for (const base of [rgba(200, 60, 60), rgba(60, 160, 70), rgba(70, 90, 200), rgba(220, 190, 60), rgba(150, 90, 60), GREY, rgba(180, 80, 200)]) {
      for (const shift of [0, 0.5, 1]) for (const n of [5, 7, 9]) {
        const r = shadeRamp(base, n, shift, 0.5);
        for (let i = 0; i < r.length - 1; i++) {
          expect(shadeStep(r[i], r, 1)).toBe(r[i + 1]);
          expect(shadeStepByOrder(r[i + 1], r, -1)).toBe(r[i]);
        }
      }
    }
  });
  it('clamps the step count', () => {
    expect(shadeRamp(GREY, 1)).toHaveLength(3);
    expect(shadeRamp(GREY, 40)).toHaveLength(12);
  });
});

// Build a sprite buffer from rows of characters: '.' empty, letters are colours.
const COLS: Record<string, number> = { a: rgba(0, 0, 0), b: rgba(200, 50, 50), c: rgba(202, 51, 51), d: rgba(50, 50, 200) };
const grid = (rows: string[]) => {
  const w = rows[0].length, h = rows.length;
  const buf = new Uint32Array(w * h);
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') buf[y * w + x] = COLS[ch]; }));
  return { buf, w, h };
};
const has = (pts: { x: number; y: number }[], x: number, y: number) => pts.some((p) => p.x === x && p.y === y);

describe('pixel checker', () => {
  it('finds lone pixels but not dithering', () => {
    const { buf, w, h } = grid([
      '..........',
      '.a........',
      '..........',
      '......a.a.',
      '.......a..',
      '......a.a.',
    ]);
    const r = checkPixels(buf, w, h);
    expect(has(r.lone, 1, 1)).toBe(true);
    expect(r.lone).toHaveLength(1);
  });

  it('finds a speck in a flat area, but not the steps of a shaded line', () => {
    const { buf, w, h } = grid([
      'aaaaa.....',
      'aadaa.....',
      'aaaaa.....',
      '..........',
      '.bcdbcd...',
    ]);
    const r = checkPixels(buf, w, h);
    expect(r.lone).toEqual([{ x: 2, y: 1 }]);
  });

  it('flags jaggy elbows but not box corners', () => {
    const { buf, w, h } = grid([
      'aaaa......',
      'a..a......',
      'a..a......',
      'aaaa......',
      '..........',
      '.....aa...',
      '......aa..',
      '.......aa.',
    ]);
    const r = checkPixels(buf, w, h);
    expect(has(r.corners, 0, 0)).toBe(false);
    expect(has(r.corners, 3, 3)).toBe(false);
    expect(has(r.corners, 6, 5)).toBe(true);
    expect(has(r.corners, 7, 6)).toBe(true);
  });

  it('finds near-duplicate colours in use', () => {
    const { buf, w, h } = grid(['bc.d']);
    const r = checkPixels(buf, w, h);
    expect(r.colors).toBe(3);
    expect(r.close).toHaveLength(1);
    expect([r.close[0].a, r.close[0].b].sort()).toEqual([COLS.b, COLS.c].sort());
  });

  it('flags a lumpy run on a line but not even steps', () => {
    const path = (runs: number[]) => {
      const pts: { x: number; y: number }[] = [];
      let x = 0;
      runs.forEach((n, y) => { for (let i = 0; i < n; i++) pts.push({ x: x++, y }); });
      return pts;
    };
    expect(lumpsOnPath(path([2, 1, 2, 1, 2, 1]))).toHaveLength(0);
    expect(lumpsOnPath(path([1, 2, 3, 4]))).toHaveLength(0);
    const lumpy = lumpsOnPath(path([3, 3, 1, 3, 3]));
    expect(lumpy).toEqual([{ x: 6, y: 2 }]);
  });

  it('finds lumps on a drawn curve', () => {
    const { buf, w, h } = grid([
      'aaa.........',
      '...a........',
      '....aaaa....',
      '........a...',
      '.........aaa',
    ]);
    const r = checkPixels(buf, w, h);
    expect(r.lumps.length).toBeGreaterThan(0);
    expect(has(r.lumps, 3, 1)).toBe(true);
  });

  it("doesn't flag the app's own circles and lines", () => {
    for (const [W, H] of [[8, 8], [16, 16], [24, 16], [32, 32], [13, 21]]) {
      const w = 80, h = 40, buf = new Uint32Array(w * h);
      ellipse(2, 2, 1 + W, 1 + H, false, (x, y) => { buf[y * w + x] = 0xff000000; });
      line(45, 0, 75, 11, (x, y) => { buf[y * w + x] = 0xff000000; });
      const r = checkPixels(buf, w, h);
      expect(r.lumps.length + r.corners.length + r.lone.length).toBe(0);
    }
  });

  it('checks the edge of solid shapes: clean circles pass, a bump is found', () => {
    for (const [W, H] of [[6, 6], [8, 8], [16, 16], [24, 16], [32, 32], [13, 21]]) {
      const w = 40, h = 40, buf = new Uint32Array(w * h);
      ellipse(2, 2, 1 + W, 1 + H, true, (x, y) => { buf[y * w + x] = 0xff000000; });
      rect(36, 2, 39, 30, true, (x, y) => { buf[y * w + x] = 0xff0000ff; });
      expect(checkPixels(buf, w, h).lumps).toHaveLength(0);
    }
    const w = 20, h = 20, buf = new Uint32Array(w * h);
    ellipse(1, 1, 16, 16, true, (x, y) => { buf[y * w + x] = 0xff000000; });
    buf[3 * w + 14] = 0xff000000; buf[3 * w + 15] = 0xff000000;
    const r = checkPixels(buf, w, h);
    expect(has(r.lumps, 15, 3)).toBe(true);
    expect(r.lumps.length).toBeLessThan(5);
  });
});
