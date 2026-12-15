// Shaped selections and the pixel maths behind batch 2's tools: lasso and magic
// wand masks, adding/subtracting selections, rotating and scaling pixel blocks,
// outlines and dither patterns. Pure functions, no DOM.
import type { Pt } from './raster';
import { line } from './raster';

/** A selection: its bounding box, plus an optional mask (1 = selected) the size of the box. */
export interface Sel { x: number; y: number; w: number; h: number; mask?: Uint8Array; }

export type SelMode = 'new' | 'add' | 'subtract';

export function selHas(s: Sel | null, x: number, y: number): boolean {
  if (!s) return true;
  if (x < s.x || y < s.y || x >= s.x + s.w || y >= s.y + s.h) return false;
  return !s.mask || s.mask[(y - s.y) * s.w + (x - s.x)] === 1;
}

/** The selection as a whole-canvas mask. */
export function toFull(s: Sel, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = Math.max(0, s.y); y < Math.min(h, s.y + s.h); y++)
    for (let x = Math.max(0, s.x); x < Math.min(w, s.x + s.w); x++)
      if (!s.mask || s.mask[(y - s.y) * s.w + (x - s.x)]) out[y * w + x] = 1;
  return out;
}

/** A whole-canvas mask cropped to its bounding box (no mask when the box is full). Null when empty. */
export function fromFull(full: Uint8Array, w: number, h: number): Sel | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (full[y * w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1;
  const mask = new Uint8Array(sw * sh);
  let all = true;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const v = full[(y + y0) * w + x + x0];
    mask[y * sw + x] = v;
    if (!v) all = false;
  }
  return all ? { x: x0, y: y0, w: sw, h: sh } : { x: x0, y: y0, w: sw, h: sh, mask };
}

/** Put a new selection together with the old one. */
export function combine(old: Sel | null, add: Sel | null, mode: SelMode, w: number, h: number): Sel | null {
  if (mode === 'new' || !old) return mode === 'subtract' ? old : add;
  if (!add) return old;
  const a = toFull(old, w, h), b = toFull(add, w, h);
  for (let i = 0; i < a.length; i++) a[i] = mode === 'add' ? a[i] | b[i] : a[i] & (1 - b[i]);
  return fromFull(a, w, h);
}

export function sameSel(a: Sel | null, b: Sel | null): boolean {
  if (!a || !b) return a === b;
  if (a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h || !!a.mask !== !!b.mask) return false;
  if (a.mask && b.mask) for (let i = 0; i < a.mask.length; i++) if (a.mask[i] !== b.mask[i]) return false;
  return true;
}

/** Lasso: pixels whose centres are inside the drawn loop, plus the pixels the line itself crossed. */
export function lassoMask(pts: Pt[], w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const set = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < w && y < h) out[y * w + x] = 1; };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    line(a.x, a.y, b.x, b.y, set);
  }
  if (pts.length >= 3) {
    for (let y = 0; y < h; y++) {
      const cy = y + 0.5, xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const ay = a.y + 0.5, by = b.y + 0.5;
        if ((ay <= cy) !== (by <= cy)) xs.push(a.x + 0.5 + ((cy - ay) / (by - ay)) * (b.x - a.x));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x < Math.min(w, Math.ceil(xs[k + 1] - 0.5)); x++) out[y * w + x] = 1;
      }
    }
  }
  return out;
}

/** Magic wand: the pixels of the tapped colour – touching it (4-way), or anywhere. */
export function wandMask(cel: Uint32Array, w: number, h: number, x: number, y: number, contiguous: boolean): Uint8Array {
  const out = new Uint8Array(w * h);
  if (x < 0 || y < 0 || x >= w || y >= h) return out;
  const norm = (c: number) => ((c >>> 24) === 0 ? 0 : c);
  const target = norm(cel[y * w + x]);
  if (!contiguous) {
    for (let i = 0; i < cel.length; i++) if (norm(cel[i]) === target) out[i] = 1;
    return out;
  }
  const stack = [y * w + x];
  out[y * w + x] = 1;
  while (stack.length) {
    const i = stack.pop()!, px = i % w, py = (i / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = px + dx, ny = py + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!out[j] && norm(cel[j]) === target) { out[j] = 1; stack.push(j); }
    }
  }
  return out;
}

/** Edges between selected and unselected pixels, as line segments in sprite units (for marching ants). */
export function maskEdges(s: Sel): [number, number, number, number][] {
  const segs: [number, number, number, number][] = [];
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h && (!s.mask || s.mask[y * s.w + x] === 1);
  for (let y = 0; y <= s.h; y++) {
    let start = -1;
    for (let x = 0; x <= s.w; x++) {
      const edge = x < s.w && on(x, y) !== on(x, y - 1);
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) { segs.push([s.x + start, s.y + y, s.x + x, s.y + y]); start = -1; }
    }
  }
  for (let x = 0; x <= s.w; x++) {
    let start = -1;
    for (let y = 0; y <= s.h; y++) {
      const edge = y < s.h && on(x, y) !== on(x - 1, y);
      if (edge && start < 0) start = y;
      if (!edge && start >= 0) { segs.push([s.x + x, s.y + start, s.x + x, s.y + y]); start = -1; }
    }
  }
  return segs;
}

export type Turn = 'cw' | 'ccw' | '180' | 'flipH' | 'flipV';

/** Turn or flip a block of pixels (any element type). */
export function turnBlock<T extends Uint32Array | Uint8Array>(src: T, w: number, h: number, t: Turn): { buf: T; w: number; h: number } {
  const swap = t === 'cw' || t === 'ccw';
  const nw = swap ? h : w, nh = swap ? w : h;
  const out = new (src.constructor as { new (n: number): T })(nw * nh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let nx: number, ny: number;
    if (t === 'cw') { nx = h - 1 - y; ny = x; }
    else if (t === 'ccw') { nx = y; ny = w - 1 - x; }
    else if (t === '180') { nx = w - 1 - x; ny = h - 1 - y; }
    else if (t === 'flipH') { nx = w - 1 - x; ny = y; }
    else { nx = x; ny = h - 1 - y; }
    out[ny * nw + nx] = src[y * w + x];
  }
  return { buf: out, w: nw, h: nh };
}

/** Resize a block with nearest-neighbour, so pixels stay crisp. */
export function scaleBlock<T extends Uint32Array | Uint8Array>(src: T, w: number, h: number, nw: number, nh: number): T {
  const out = new (src.constructor as { new (n: number): T })(nw * nh);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / nh));
    for (let x = 0; x < nw; x++) out[y * nw + x] = src[sy * w + Math.min(w - 1, Math.floor(((x + 0.5) * w) / nw))];
  }
  return out;
}

export interface OutlineOpts { color: number; inside: boolean; corners: boolean; }

/**
 * A one-pixel outline around everything opaque: just outside the shapes (on
 * empty pixels next to them) or just inside (on their edge pixels). With
 * corners, diagonal neighbours count too (a thicker-looking, closed outline).
 * `allowed` limits it to the selection. Returns a new array, or null if nothing changes.
 */
export function outlineCel(cel: Uint32Array, w: number, h: number, o: OutlineOpts, allowed?: (x: number, y: number) => boolean): Uint32Array | null {
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && (cel[y * w + x] >>> 24) !== 0;
  const nb = o.corners
    ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]
    : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let out: Uint32Array | null = null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (allowed && !allowed(x, y)) continue;
    const s = solid(x, y);
    if (s !== o.inside) continue;
    // Outside: an empty pixel touching a shape. Inside: a shape pixel touching empty space (or the edge).
    const hit = nb.some(([dx, dy]) => (o.inside ? !solid(x + dx, y + dy) : solid(x + dx, y + dy)));
    if (!hit || cel[y * w + x] === o.color) continue;
    out ??= cel.slice();
    out[y * w + x] = o.color;
  }
  return out;
}

export type DitherPattern = 'checker' | 'light' | 'heavy';

/** Whether a pixel is "on" in a dither pattern (fixed to the canvas, so strokes join up seamlessly). */
export function ditherOn(x: number, y: number, p: DitherPattern): boolean {
  const ex = (x & 1) === 0, ey = (y & 1) === 0;
  if (p === 'checker') return ex === ey;
  // 1 in 4, every other row shifted so it reads as an even tint rather than a grid.
  const quarter = ey && ((x + (y >> 1)) & 1) === 0;
  if (p === 'light') return quarter;
  return ey || ((x + ((y - 1) >> 1)) & 1) === 0; // heavy: 3 in 4, full rows between staggered half rows
}
