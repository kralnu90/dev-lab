import { describe, it, expect } from 'vitest';
import { line, rect, ellipse, floodFill, PixelPerfectTracker } from '../src/core/raster';

const collect = (fn: (plot: (x: number, y: number) => void) => void) => {
  const pts: string[] = [];
  fn((x, y) => pts.push(`${x},${y}`));
  return pts;
};

describe('line', () => {
  it('includes both ends and is continuous', () => {
    const pts = collect((p) => line(0, 0, 5, 2, p));
    expect(pts[0]).toBe('0,0');
    expect(pts[pts.length - 1]).toBe('5,2');
    expect(pts).toHaveLength(6);
  });
  it('handles a single point', () => {
    expect(collect((p) => line(3, 3, 3, 3, p))).toEqual(['3,3']);
  });
});

describe('rect', () => {
  it('outline of 4x3 has 10 pixels, filled has 12', () => {
    expect(collect((p) => rect(0, 0, 3, 2, false, p))).toHaveLength(10);
    expect(collect((p) => rect(3, 2, 0, 0, true, p))).toHaveLength(12);
  });
});

describe('ellipse', () => {
  it('stays inside its bounding box and touches all four sides', () => {
    const pts = collect((p) => ellipse(2, 3, 12, 9, false, p)).map((s) => s.split(',').map(Number));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    expect(Math.min(...xs)).toBe(2); expect(Math.max(...xs)).toBe(12);
    expect(Math.min(...ys)).toBe(3); expect(Math.max(...ys)).toBe(9);
  });
  it('is symmetric', () => {
    const set = new Set(collect((p) => ellipse(0, 0, 9, 6, false, p)));
    for (const s of set) {
      const [x, y] = s.split(',').map(Number);
      expect(set.has(`${9 - x},${y}`)).toBe(true);
      expect(set.has(`${x},${6 - y}`)).toBe(true);
    }
  });
  it('filled covers the outline with no duplicates', () => {
    const outline = new Set(collect((p) => ellipse(0, 0, 7, 7, false, p)));
    const fill = collect((p) => ellipse(0, 0, 7, 7, true, p));
    expect(new Set(fill).size).toBe(fill.length);
    for (const o of outline) expect(fill).toContain(o);
  });
  it('works for 1-pixel-tall boxes', () => {
    const pts = collect((p) => ellipse(0, 0, 4, 0, false, p));
    expect(pts.length).toBeGreaterThanOrEqual(5);
  });
});

describe('floodFill', () => {
  it('fills only the contiguous region', () => {
    const w = 5, h = 5, buf = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) buf[y * w + 2] = 9; // vertical wall
    const n = floodFill(buf, w, h, 0, 0, 7);
    expect(n).toBe(10);
    expect(buf[4]).toBe(0);
    expect(buf[0]).toBe(7);
  });
  it('respects a clip function', () => {
    const buf = new Uint32Array(16);
    floodFill(buf, 4, 4, 0, 0, 1, (x, y) => x < 2 && y < 2);
    expect([...buf].filter((v) => v === 1)).toHaveLength(4);
  });
  it('does nothing when the colour already matches', () => {
    expect(floodFill(new Uint32Array(4), 2, 2, 0, 0, 0)).toBe(0);
  });
});

describe('pixel-perfect', () => {
  it('removes the corner of an L step', () => {
    const t = new PixelPerfectTracker();
    expect(t.add({ x: 0, y: 0 })).toBeNull();
    expect(t.add({ x: 1, y: 0 })).toBeNull();
    expect(t.add({ x: 1, y: 1 })).toEqual({ x: 1, y: 0 });
  });
  it('keeps straight lines', () => {
    const t = new PixelPerfectTracker();
    for (let x = 0; x < 5; x++) expect(t.add({ x, y: 0 })).toBeNull();
  });
  it('turns a staircase into a clean diagonal', () => {
    const t = new PixelPerfectTracker();
    const path = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2], [3, 3]];
    const removed = path.map(([x, y]) => t.add({ x, y })).filter(Boolean);
    expect(removed).toEqual([{ x: 1, y: 0 }, { x: 2, y: 1 }, { x: 3, y: 2 }]);
  });
});
