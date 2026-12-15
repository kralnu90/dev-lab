import { describe, it, expect } from 'vitest';
import { Editor } from '../src/editor/editor';
import { createSprite } from '../src/core/sprite';
import { rgba, red, green, blue, alpha, rgbToOklab } from '../src/core/color';
import { recolor, recolorer, inRange } from '../src/core/recolor';

const lab = (c: number) => rgbToOklab(red(c), green(c), blue(c));
const hue = (c: number) => { const [, a, b] = lab(c); return (Math.atan2(b, a) * 180) / Math.PI; };
const G1 = rgba(20, 70, 30), G2 = rgba(50, 140, 60), G3 = rgba(140, 220, 120);
const BLUE = rgba(40, 60, 200), GREY = rgba(120, 120, 120);

describe('recolour maths', () => {
  it('turning the hue keeps lightness, so shading still reads', () => {
    for (const c of [G1, G2, G3]) {
      const r = recolor(c, { hue: 150, sat: 0, light: 0 });
      expect(Math.abs(lab(r)[0] - lab(c)[0])).toBeLessThan(0.03);
      expect(red(r)).toBeGreaterThan(green(r)); // green turned to a red/pink
    }
    const ramp = [G1, G2, G3].map((c) => recolor(c, { hue: 150, sat: 0, light: 0 }));
    expect(lab(ramp[0])[0]).toBeLessThan(lab(ramp[1])[0]);
    expect(lab(ramp[1])[0]).toBeLessThan(lab(ramp[2])[0]);
  });
  it('strength and lightness', () => {
    const g = recolor(G2, { hue: 0, sat: -1, light: 0 });
    expect(Math.abs(red(g) - green(g))).toBeLessThan(3);
    expect(lab(recolor(G2, { hue: 0, sat: 0, light: 0.5 }))[0]).toBeGreaterThan(lab(G2)[0]);
    expect(lab(recolor(G2, { hue: 0, sat: 0, light: -0.5 }))[0]).toBeLessThan(lab(G2)[0]);
  });
  it('keeps alpha and leaves transparent pixels alone; no change at zero', () => {
    const half = ((G2 & 0xffffff) | (100 << 24)) >>> 0;
    expect(alpha(recolor(half, { hue: 90, sat: 0, light: 0 }))).toBe(100);
    expect(recolor(0, { hue: 90, sat: 0, light: 0 })).toBe(0);
    expect(recolor(G2, { hue: 0, sat: 0, light: 0 })).toBe(G2);
  });
  it('"only colours like this" picks one hue family', () => {
    const only = { pick: G2, range: 35 };
    expect(inRange(G1, only)).toBe(true);
    expect(inRange(G3, only)).toBe(true);
    expect(inRange(BLUE, only)).toBe(false);
    expect(inRange(GREY, only)).toBe(false);
    const f = recolorer({ hue: 120, sat: 0, light: 0, only });
    expect(f(BLUE)).toBe(BLUE);
    expect(f(G2)).not.toBe(G2);
    expect(Math.abs(hue(f(G2)) - hue(G2))).toBeGreaterThan(60);
  });
});

describe('recolour in the editor', () => {
  const mk = () => {
    const ed = new Editor(createSprite({ name: 't', width: 8, height: 8, palette: [G1, G2, G3, BLUE], paletteName: 'x' }));
    ed.opts.pixelPerfect = false;
    ed.setColor(G2); ed.begin({ x: 0, y: 0 }); ed.move({ x: 7, y: 0 }); ed.end();
    ed.setColor(BLUE); ed.begin({ x: 0, y: 1 }); ed.move({ x: 7, y: 1 }); ed.end();
    return ed;
  };
  const px = (ed: Editor, x: number, y: number) => ed.activeCel[y * ed.w + x];
  const f = recolorer({ hue: 150, sat: 0, light: 0 });

  it('preview changes the pixels without history, and ending it puts them back', () => {
    const ed = mk();
    const steps = ed.history.size;
    ed.beginPreview(ed.recolorTargets(false, true));
    ed.previewPixels(f);
    expect(px(ed, 3, 0)).toBe(f(G2));
    expect(ed.previewing).toBe(true);
    ed.endPreview();
    expect(px(ed, 3, 0)).toBe(G2);
    expect(ed.history.size).toBe(steps);
  });
  it('apply is one undo step and also recolours the used swatches only', () => {
    const ed = mk();
    ed.setColor(G2);
    ed.addFrame(true);
    const keys = ed.recolorTargets(false, true);
    expect(keys).toHaveLength(2);
    const used = ed.colorsIn(keys);
    const only = recolorer({ hue: 150, sat: 0, light: 0, only: { pick: G2, range: 35 } });
    const n = ed.mapPixels('Recolour', keys, only, (c) => (used.has(c) ? only(c) : c));
    expect(n).toBe(16); // the green row in both frames; blue untouched
    expect(px(ed, 3, 0)).toBe(only(G2));
    expect(px(ed, 3, 1)).toBe(BLUE);
    expect(ed.sprite.palette).toEqual([G1, only(G2), G3, BLUE]); // G1 and G3 aren't in the drawing
    ed.undo();
    expect(px(ed, 3, 0)).toBe(G2);
    expect(ed.sprite.palette).toEqual([G1, G2, G3, BLUE]);
    ed.redo();
    expect(px(ed, 3, 0)).toBe(only(G2));
  });
  it('respects the selection', () => {
    const ed = mk();
    ed.selection = { x: 0, y: 0, w: 4, h: 8 };
    ed.mapPixels('Recolour', ed.recolorTargets(false, false), f);
    expect(px(ed, 2, 0)).toBe(f(G2));
    expect(px(ed, 5, 0)).toBe(G2);
  });
});
