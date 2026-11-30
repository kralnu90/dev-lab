import { describe, it, expect } from 'vitest';
import { Editor } from '../src/editor/editor';
import { createSprite } from '../src/core/sprite';
import { rgba } from '../src/core/color';
import { History } from '../src/core/history';

const RED = rgba(255, 0, 0);
const mk = (w = 8, h = 8) => {
  const ed = new Editor(createSprite({ name: 't', width: w, height: h, palette: [RED], paletteName: 'x' }));
  ed.setColor(RED);
  return ed;
};
const px = (ed: Editor, x: number, y: number) => ed.activeCel[y * ed.w + x];

describe('Editor', () => {
  it('draws, undoes and redoes a stroke', () => {
    const ed = mk();
    ed.begin({ x: 1, y: 1 }); ed.move({ x: 4, y: 1 }); ed.end();
    expect(px(ed, 3, 1)).toBe(RED);
    ed.undo();
    expect(px(ed, 3, 1)).toBe(0);
    ed.redo();
    expect(px(ed, 3, 1)).toBe(RED);
  });

  it('pixel-perfect pencil removes the L corner', () => {
    const ed = mk();
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 1, y: 0 }); ed.move({ x: 1, y: 1 }); ed.end();
    expect(px(ed, 1, 0)).toBe(0);
    expect(px(ed, 1, 1)).toBe(RED);
  });

  it('cancel restores pixels (second finger landing)', () => {
    const ed = mk();
    ed.begin({ x: 2, y: 2 });
    ed.cancel();
    expect(px(ed, 2, 2)).toBe(0);
    expect(ed.history.canUndo).toBe(false);
  });

  it('mirror X and Y draw four pixels', () => {
    const ed = mk();
    ed.opts.mirrorX = ed.opts.mirrorY = true;
    ed.begin({ x: 1, y: 2 }); ed.end();
    expect(px(ed, 1, 2)).toBe(RED);
    expect(px(ed, 6, 2)).toBe(RED);
    expect(px(ed, 1, 5)).toBe(RED);
    expect(px(ed, 6, 5)).toBe(RED);
  });

  it('shape preview replaces itself while dragging', () => {
    const ed = mk();
    ed.setTool('line');
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 7, y: 0 }); ed.move({ x: 0, y: 7 }); ed.end();
    expect(px(ed, 7, 0)).toBe(0);
    expect(px(ed, 0, 7)).toBe(RED);
  });

  it('select and move pixels, then undo the move', () => {
    const ed = mk();
    ed.begin({ x: 1, y: 1 }); ed.end(); // a red dot
    ed.setTool('select');
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 2, y: 2 }); ed.end();
    expect(ed.selection).toEqual({ x: 0, y: 0, w: 3, h: 3 });
    ed.begin({ x: 1, y: 1 }); ed.move({ x: 4, y: 3 }); ed.end();
    expect(px(ed, 1, 1)).toBe(0);
    expect(px(ed, 4, 3)).toBe(RED);
    ed.undo();
    expect(px(ed, 1, 1)).toBe(RED);
    expect(px(ed, 4, 3)).toBe(0);
  });

  it('drawing is clipped to the selection', () => {
    const ed = mk();
    ed.setTool('select');
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 1, y: 1 }); ed.end();
    ed.setTool('pencil');
    ed.begin({ x: 0, y: 0 }); ed.move({ x: 5, y: 0 }); ed.end();
    expect(px(ed, 1, 0)).toBe(RED);
    expect(px(ed, 3, 0)).toBe(0);
  });

  it('eyedropper picks the composite colour', () => {
    const ed = mk();
    ed.begin({ x: 3, y: 3 }); ed.end();
    ed.setColor(0);
    ed.setTool('picker');
    ed.begin({ x: 3, y: 3 }); ed.end();
    expect(ed.color).toBe(RED);
  });
});

describe('History', () => {
  it('caps the number of steps', () => {
    const h = new History(3);
    for (let i = 0; i < 5; i++) h.push({ label: String(i), bytes: 1, undo() {}, redo() {} });
    expect(h.size).toBe(3);
  });
  it('drops redo steps when a new change is made', () => {
    const h = new History();
    const c = () => ({ label: 'x', bytes: 1, undo() {}, redo() {} });
    h.push(c()); h.push(c()); h.undo(); h.push(c());
    expect(h.canRedo).toBe(false);
    expect(h.size).toBe(2);
  });
});

describe('tile mode wrapping', () => {
  it('strokes past the right edge continue on the left', () => {
    const ed = mk();
    ed.opts.wrap = true;
    ed.opts.pixelPerfect = false;
    ed.begin({ x: 6, y: 3 }); ed.move({ x: 9, y: 3 }); ed.end();
    expect(px(ed, 6, 3)).toBe(RED);
    expect(px(ed, 7, 3)).toBe(RED);
    expect(px(ed, 0, 3)).toBe(RED);
    expect(px(ed, 1, 3)).toBe(RED);
    expect(px(ed, 2, 3)).toBe(0);
  });
  it('fill and eyedropper work from a neighbouring tile', () => {
    const ed = mk();
    ed.opts.wrap = true;
    ed.setTool('fill');
    ed.begin({ x: -3, y: 10 }); ed.end(); // = (5, 2)
    expect(px(ed, 0, 0)).toBe(RED);
    ed.setColor(0);
    ed.setTool('picker');
    ed.begin({ x: 12, y: -1 }); ed.end();
    expect(ed.color).toBe(RED);
  });
  it('without tile mode, off-canvas pixels are ignored', () => {
    const ed = mk();
    ed.begin({ x: 9, y: 3 }); ed.end();
    expect([...ed.activeCel].every((v) => v === 0)).toBe(true);
  });
});
