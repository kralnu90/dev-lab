import { describe, it, expect } from 'vitest';
import { Editor } from '../src/editor/editor';
import { createSprite } from '../src/core/sprite';
import { rgba } from '../src/core/color';
import { lassoMask, wandMask, fromFull, toFull, combine, selHas, turnBlock, scaleBlock, outlineCel, ditherOn, maskEdges } from '../src/core/selmask';

const A = rgba(200, 40, 40), B = rgba(40, 40, 200), K = rgba(0, 0, 0);
const mk = (w = 8, h = 8) => {
  const ed = new Editor(createSprite({ name: 't', width: w, height: h, palette: [A, B, K], paletteName: 'x' }));
  ed.opts.pixelPerfect = false;
  return ed;
};
const px = (ed: Editor, x: number, y: number) => ed.activeCel[y * ed.w + x];
const fill = (ed: Editor, x0: number, y0: number, x1: number, y1: number, c: number) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) ed.activeCel[y * ed.w + x] = c;
};
const count = (m: Uint8Array) => m.reduce((n, v) => n + v, 0);

describe('selection shapes', () => {
  it('lasso fills the inside of the loop and the line itself', () => {
    const m = lassoMask([{ x: 1, y: 1 }, { x: 6, y: 1 }, { x: 6, y: 6 }, { x: 1, y: 6 }], 8, 8);
    expect(count(m)).toBe(36);
    expect(m[0]).toBe(0);
    const tri = lassoMask([{ x: 0, y: 0 }, { x: 7, y: 0 }, { x: 0, y: 7 }], 8, 8);
    expect(tri[1 * 8 + 1]).toBe(1);
    expect(tri[7 * 8 + 7]).toBe(0);
  });
  it('magic wand: touching only, or the colour everywhere', () => {
    const cel = new Uint32Array(16);
    cel[0] = A; cel[1] = A; cel[3] = A; // row 0: A A . A
    expect(count(wandMask(cel, 4, 4, 0, 0, true))).toBe(2);
    expect(count(wandMask(cel, 4, 4, 0, 0, false))).toBe(3);
    expect(count(wandMask(cel, 4, 4, 2, 0, true))).toBe(13); // empty area
  });
  it('crop, add and take away', () => {
    const full = new Uint8Array(64); full[2 * 8 + 3] = 1; full[4 * 8 + 5] = 1;
    const s = fromFull(full, 8, 8)!;
    expect([s.x, s.y, s.w, s.h]).toEqual([3, 2, 3, 3]);
    expect(selHas(s, 4, 3)).toBe(false);
    expect(selHas(s, 5, 4)).toBe(true);
    const box = { x: 0, y: 0, w: 4, h: 4 };
    const both = combine(box, s, 'add', 8, 8)!;
    expect(count(toFull(both, 8, 8))).toBe(17);
    const less = combine(box, { x: 2, y: 0, w: 2, h: 4 }, 'subtract', 8, 8)!;
    expect([less.x, less.w, !!less.mask]).toEqual([0, 2, false]);
    expect(combine(box, null, 'subtract', 8, 8)).toEqual(box);
  });
  it('edges go round the shape', () => {
    const segs = maskEdges({ x: 0, y: 0, w: 2, h: 2, mask: new Uint8Array([1, 0, 1, 1]) });
    const len = segs.reduce((n, [a, b, c, d]) => n + Math.abs(c - a) + Math.abs(d - b), 0);
    expect(len).toBe(8); // an L of three pixels has a perimeter of 8
  });
});

describe('block maths', () => {
  it('turns, flips and scales crisply', () => {
    const b = new Uint32Array([1, 2, 3, 4, 5, 6]); // 3 wide, 2 high
    const cw = turnBlock(b, 3, 2, 'cw');
    expect([cw.w, cw.h, ...cw.buf]).toEqual([2, 3, 4, 1, 5, 2, 6, 3]);
    const back = turnBlock(cw.buf, cw.w, cw.h, 'ccw');
    expect([...back.buf]).toEqual([1, 2, 3, 4, 5, 6]);
    expect([...turnBlock(b, 3, 2, 'flipH').buf]).toEqual([3, 2, 1, 6, 5, 4]);
    expect([...scaleBlock(new Uint32Array([1, 2, 3, 4]), 2, 2, 4, 4)]).toEqual([1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4, 3, 3, 4, 4]);
    expect([...scaleBlock(new Uint32Array([1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4, 3, 3, 4, 4]), 4, 4, 2, 2)]).toEqual([1, 2, 3, 4]);
  });
  it('outlines outside, inside and with corners', () => {
    const cel = new Uint32Array(25); cel[12] = A; // one pixel in the middle of 5×5
    expect(outlineCel(cel, 5, 5, { color: K, inside: false, corners: false })!.filter((c) => c === K).length).toBe(4);
    expect(outlineCel(cel, 5, 5, { color: K, inside: false, corners: true })!.filter((c) => c === K).length).toBe(8);
    expect(outlineCel(cel, 5, 5, { color: K, inside: true, corners: false })![12]).toBe(K);
    expect(outlineCel(new Uint32Array(25), 5, 5, { color: K, inside: false, corners: true })).toBeNull();
  });
  it('dither patterns cover 25%, 50% and 75%', () => {
    for (const [p, share] of [['light', 0.25], ['checker', 0.5], ['heavy', 0.75]] as const) {
      let n = 0;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (ditherOn(x, y, p)) n++;
      expect(n / 64).toBe(share);
    }
  });
});

describe('batch 2 tools in the editor', () => {
  it('dither brush paints the pattern, optionally fills the gaps, follows the canvas grid', () => {
    const ed = mk();
    ed.setTool('dither'); ed.setColor(A); ed.opts.ditherSize = 2;
    ed.begin({ x: 2, y: 2 }); ed.move({ x: 5, y: 2 }); ed.end();
    expect(px(ed, 2, 2)).toBe(A);
    expect(px(ed, 3, 2)).toBe(0);
    expect(px(ed, 3, 3)).toBe(A);
    ed.opts.ditherBack = B;
    ed.begin({ x: 2, y: 6 }); ed.end();
    expect(px(ed, 2, 6)).toBe(A);
    expect(px(ed, 3, 6)).toBe(B);
    ed.undo();
    expect(px(ed, 3, 6)).toBe(0);
  });
  it('replace colour swaps a colour on this layer in one step (respecting the selection)', () => {
    const ed = mk();
    fill(ed, 0, 0, 7, 1, A);
    ed.setTool('replace'); ed.setColor(B);
    ed.selection = { x: 0, y: 0, w: 4, h: 8 };
    ed.begin({ x: 0, y: 0 }); ed.end();
    expect(px(ed, 3, 1)).toBe(B);
    expect(px(ed, 4, 1)).toBe(A);
    ed.undo();
    expect(px(ed, 3, 1)).toBe(A);
    let none = false; ed.on((w) => { if (w === 'replace-none') none = true; });
    ed.begin({ x: 7, y: 7 }); ed.end();
    expect(none).toBe(true);
  });
  it('lasso selects a shape; moving it carries only the shape', () => {
    const ed = mk();
    fill(ed, 0, 0, 7, 7, A);
    ed.setTool('lasso');
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 3, y: 0 }); ed.move({ x: 0, y: 3 }); ed.end();
    const sel = ed.selection!;
    expect(!!sel.mask).toBe(true);
    expect(ed.history.size).toBe(1);
    // Drag from inside: the triangle moves right by 4; the square corner it left is empty.
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 4, y: 0 }); ed.end();
    expect(px(ed, 0, 0)).toBe(0);
    expect(px(ed, 3, 3)).toBe(A); // outside the triangle: untouched
    ed.undo();
    expect(px(ed, 0, 0)).toBe(A);
  });
  it('magic wand with add and take away', () => {
    const ed = mk();
    fill(ed, 0, 0, 1, 1, A); fill(ed, 5, 5, 6, 6, A); fill(ed, 3, 0, 3, 0, B);
    ed.setTool('wand');
    ed.begin({ x: 0, y: 0 }); ed.end();
    expect([ed.selection!.w, ed.selection!.h]).toEqual([2, 2]);
    ed.opts.selMode = 'add';
    ed.begin({ x: 5, y: 5 }); ed.end();
    expect([ed.selection!.x, ed.selection!.w, !!ed.selection!.mask]).toEqual([0, 7, true]);
    ed.opts.selMode = 'subtract';
    ed.begin({ x: 0, y: 0 }); ed.end();
    expect([ed.selection!.x, ed.selection!.w]).toEqual([5, 2]);
    ed.undo(); ed.undo();
    expect([ed.selection!.w, ed.selection!.h]).toEqual([2, 2]);
  });
  it('rotate and resize the selection; undo puts everything back', () => {
    const ed = mk();
    fill(ed, 1, 1, 3, 1, A); // a 3×1 bar
    ed.selection = { x: 1, y: 1, w: 3, h: 1 };
    ed.transformSelection('cw');
    expect([ed.selection!.w, ed.selection!.h]).toEqual([1, 3]);
    expect(px(ed, 2, 0)).toBe(A);
    expect(px(ed, 2, 2)).toBe(A);
    expect(px(ed, 1, 1)).toBe(0);
    ed.transformSelection({ scale: 2 });
    expect([ed.selection!.w, ed.selection!.h]).toEqual([2, 6]);
    ed.undo(); ed.undo();
    expect(px(ed, 1, 1)).toBe(A);
    expect(px(ed, 2, 0)).toBe(0);
  });
  it('no selection: flip works on the whole layer and leaves nothing selected', () => {
    const ed = mk();
    ed.activeCel[0] = A;
    ed.transformSelection('flipH');
    expect(px(ed, 7, 0)).toBe(A);
    expect(px(ed, 0, 0)).toBe(0);
    expect(ed.selection).toBeNull();
  });
  it('outline the layer in one undo step', () => {
    const ed = mk();
    fill(ed, 3, 3, 4, 4, A);
    ed.setColor(K);
    expect(ed.outline({ inside: false, corners: true, allFrames: false })).toBe(12);
    expect(px(ed, 2, 2)).toBe(K);
    ed.undo();
    expect(px(ed, 2, 2)).toBe(0);
  });
  it('invert selection', () => {
    const ed = mk();
    ed.selection = { x: 0, y: 0, w: 8, h: 4 };
    ed.invertSelection();
    expect([ed.selection!.y, ed.selection!.h]).toEqual([4, 4]);
  });
});
