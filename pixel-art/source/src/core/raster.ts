// Rasterising helpers. All coordinates are integer pixel positions.

export type Plot = (x: number, y: number) => void;

export interface Pt { x: number; y: number; }

/** Bresenham line, inclusive of both ends. */
export function line(x0: number, y0: number, x1: number, y1: number, plot: Plot): void {
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

export function rect(x0: number, y0: number, x1: number, y1: number, filled: boolean, plot: Plot): void {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const ay = Math.min(y0, y1), by = Math.max(y0, y1);
  for (let y = ay; y <= by; y++) {
    for (let x = ax; x <= bx; x++) {
      if (filled || y === ay || y === by || x === ax || x === bx) plot(x, y);
    }
  }
}

/**
 * Ellipse fitted inside the bounding box (x0,y0)-(x1,y1), inclusive.
 * Integer error-term midpoint method for axis-aligned ellipses in a rectangle
 * (after A. Zingl, "A Rasterizing Algorithm for Drawing Curves", 2012).
 */
export function ellipse(x0: number, y0: number, x1: number, y1: number, filled: boolean, plot: Plot): void {
  if (x0 > x1) [x0, x1] = [x1, x0];
  if (y0 > y1) [y0, y1] = [y1, y0];
  // Collect the outline, then optionally fill each row between its extremes.
  const minX = new Map<number, number>();
  const maxX = new Map<number, number>();
  const seen = new Set<number>();
  const put = (x: number, y: number) => {
    if (y < y0 || y > y1) return;
    const k = y * 4096 + x;
    if (!seen.has(k)) { seen.add(k); if (!filled) plot(x, y); }
    minX.set(y, Math.min(minX.get(y) ?? x, x));
    maxX.set(y, Math.max(maxX.get(y) ?? x, x));
  };

  let a = x1 - x0;
  const b = y1 - y0;
  let b1 = b & 1;
  let dx = 4 * (1 - a) * b * b;
  let dy = 4 * (b1 + 1) * a * a;
  let err = dx + dy + b1 * a * a;
  let ya = y0 + ((b + 1) >> 1);
  let yb = ya - b1;
  let xa = x0, xb = x1;
  a *= 8 * a;
  b1 = 8 * b * b;
  do {
    put(xb, ya); put(xa, ya); put(xa, yb); put(xb, yb);
    const e2 = 2 * err;
    if (e2 <= dy) { ya++; yb--; err += dy += a; }
    if (e2 >= dx || 2 * err > dy) { xa++; xb--; err += dx += b1; }
  } while (xa <= xb);
  while (ya - yb < b) {
    put(xa - 1, ya); put(xb + 1, ya++);
    put(xa - 1, yb); put(xb + 1, yb--);
  }

  if (filled) {
    for (const [y, lo] of minX) {
      const hi = maxX.get(y)!;
      for (let x = lo; x <= hi; x++) plot(x, y);
    }
  }
}

/**
 * Contiguous (4-way) flood fill of the region matching the colour at (x,y).
 * `inside` optionally limits the fill (e.g. to a selection).
 * Returns the number of pixels changed.
 */
export function floodFill(
  buf: Uint32Array, w: number, h: number, x: number, y: number, color: number,
  inside?: (x: number, y: number) => boolean,
): number {
  if (x < 0 || y < 0 || x >= w || y >= h) return 0;
  if (inside && !inside(x, y)) return 0;
  const target = buf[y * w + x];
  if (target === color) return 0;
  const ok = (px: number, py: number) => buf[py * w + px] === target && (!inside || inside(px, py));
  const stack: number[] = [x, y];
  let changed = 0;
  while (stack.length) {
    const py = stack.pop()!;
    let px = stack.pop()!;
    while (px > 0 && ok(px - 1, py)) px--;
    let up = false, down = false;
    for (; px < w && ok(px, py); px++) {
      buf[py * w + px] = color;
      changed++;
      if (py > 0) {
        const u = ok(px, py - 1);
        if (u && !up) { stack.push(px, py - 1); up = true; } else if (!u) up = false;
      }
      if (py < h - 1) {
        const d = ok(px, py + 1);
        if (d && !down) { stack.push(px, py + 1); down = true; } else if (!d) down = false;
      }
    }
  }
  return changed;
}

/**
 * Tracks the pixels of a freehand stroke and reports "L-corner" pixels that
 * pixel-perfect mode should remove: a pixel whose neighbours before and after
 * are each orthogonally adjacent to it but diagonal to each other.
 */
export class PixelPerfectTracker {
  private pts: Pt[] = [];

  /** Add a pixel. Returns the pixel to un-plot, if any. */
  add(p: Pt): Pt | null {
    const n = this.pts.length;
    if (n && this.pts[n - 1].x === p.x && this.pts[n - 1].y === p.y) return null;
    this.pts.push({ x: p.x, y: p.y });
    if (this.pts.length < 3) return null;
    const [a, b, c] = this.pts.slice(-3);
    const ortho = (u: Pt, v: Pt) => Math.abs(u.x - v.x) + Math.abs(u.y - v.y) === 1;
    if (ortho(a, b) && ortho(b, c) && a.x !== c.x && a.y !== c.y) {
      this.pts.splice(this.pts.length - 2, 1);
      return b;
    }
    return null;
  }
}
