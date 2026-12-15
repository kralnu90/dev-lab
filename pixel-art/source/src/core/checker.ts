// The pixel checker: looks over a finished frame for the things a pixel-art
// teacher would circle in red. It only points things out; it never changes
// the drawing, because every rule here has good reasons to be broken.
//
// - Lone pixels: an opaque pixel floating on its own, or a one-pixel speck of
//   a different colour in the middle of one other colour. Often a stray tap.
//   (Dithering is fine: its pixels touch corner to corner. So is a pixel
//   among several colours, like a shaded line.)
// - Doubled corners: an L-shaped elbow in a one-pixel line, where the line
//   could step diagonally instead (what the pencil's pixel-perfect option
//   removes as you draw). Box corners, where both sides carry on straight,
//   are left alone.
// - Lumpy curves: along a one-pixel line, a run of pixels that is suddenly
//   much longer or shorter than the runs either side (e.g. 3-1-3 or 1-4-1).
//   Solid shapes are checked along their outside edge too (the silhouette),
//   so it works for thick, multi-colour or soft-edged outlines as well.
//   Even steps (2-1-2-1) are fine: that's a straight line at an angle. So is
//   a long run where the curve turns back, like the flat top of a circle.
// - Close colours: two colours in use that look almost the same.
import { RGBA } from './color';
import { colorDistance } from './shading';

export interface Pt { x: number; y: number; }

export interface CheckResult {
  lone: Pt[];
  corners: Pt[];
  lumps: Pt[];
  /** Pairs of used colours that look nearly the same, closest first. */
  close: { a: RGBA; b: RGBA; distance: number }[];
  /** How many different opaque colours the frame uses. */
  colors: number;
}

/** Colours closer than this (OKLab) count as "too close". */
export const CLOSE_COLOURS = 0.035;
const MAX_MARKS = 400;

const N8: [number, number][] = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export function checkPixels(px: Uint32Array, w: number, h: number): CheckResult {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : px[y * w + x]);
  const opaque = (c: number) => (c >>> 24) !== 0;
  const same = (x: number, y: number, c: number) => at(x, y) === c;
  const sameCount = (x: number, y: number, c: number) => {
    let n = 0;
    for (const [dx, dy] of N8) if (same(x + dx, y + dy, c)) n++;
    return n;
  };

  const lone: Pt[] = [], corners: Pt[] = [];
  const counts = new Map<number, number>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = px[y * w + x];
    if (!opaque(c)) continue;
    counts.set(c, (counts.get(c) ?? 0) + 1);
    const n = sameCount(x, y, c);
    if (n === 0) {
      // Lone = floating on its own, or a one-pixel speck in an area of one other
      // colour. A pixel among several different colours (a shaded line, say) is fine.
      let other = -1, speck = true;
      for (const [dx, dy] of N8) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const v = (px[ny * w + nx] >>> 24) === 0 ? 0 : px[ny * w + nx];
        if (other === -1) other = v; else if (v !== other) { speck = false; break; }
      }
      if (speck && lone.length < MAX_MARKS) lone.push({ x, y });
      continue;
    }
    if (n > 4) continue;
    // Elbow: same colour on exactly two perpendicular sides (one across, one up or
    // down), not on the diagonal between them. On a staircase the line also
    // carries on diagonally, so extra diagonal neighbours are allowed.
    const l = same(x - 1, y, c), r = same(x + 1, y, c), u = same(x, y - 1, c), d = same(x, y + 1, c);
    if (l === r || u === d) continue;
    const hx = l ? -1 : 1, vy = u ? -1 : 1;
    if (same(x + hx, y + vy, c)) continue;
    // A box corner carries on straight both ways; a jaggy elbow has a short arm.
    const longH = same(x + 2 * hx, y, c), longV = same(x, y + 2 * vy, c);
    if (longH && longV) continue;
    if (corners.length < MAX_MARKS) corners.push({ x, y });
  }

  // Lumps along 1-px lines of one colour, then along the edge of solid shapes
  // (whatever colours their edge is drawn in), without counting a pixel twice.
  const lumps = findLumps(px, w, h, at);
  const lumpSeen = new Set(lumps.map((p) => p.y * w + p.x));
  for (const p of silhouetteLumps(px, w, h)) {
    if (lumps.length >= MAX_MARKS) break;
    if (!lumpSeen.has(p.y * w + p.x)) { lumpSeen.add(p.y * w + p.x); lumps.push(p); }
  }

  const used = [...counts.keys()];
  const close: CheckResult['close'] = [];
  if (used.length <= 256) {
    for (let i = 0; i < used.length; i++) for (let j = i + 1; j < used.length; j++) {
      const d = colorDistance(used[i], used[j]);
      if (d < CLOSE_COLOURS) close.push({ a: used[i], b: used[j], distance: d });
    }
    close.sort((p, q) => p.distance - q.distance);
  }
  return { lone, corners, lumps, close: close.slice(0, 12), colors: used.length };
}

interface Run { len: number; axis: 'h' | 'v' | null; pts: Pt[]; }

/** Trace one-pixel-wide lines and flag runs that break the rhythm of their neighbours. */
function findLumps(px: Uint32Array, w: number, h: number, at: (x: number, y: number) => number): Pt[] {
  const thin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = px[y * w + x];
    if ((c >>> 24) === 0) continue;
    let n = 0;
    for (const [dx, dy] of N8) if (at(x + dx, y + dy) === c) n++;
    // Thin = part of a line (1 or 2 neighbours), and no 2×2 block of this colour.
    if (n < 1 || n > 2) continue;
    if ((at(x + 1, y) === c && at(x, y + 1) === c && at(x + 1, y + 1) === c)) continue;
    thin[y * w + x] = 1;
  }
  const seen = new Uint8Array(w * h);
  const out: Pt[] = [];
  const nextOf = (x: number, y: number, c: number): Pt | null => {
    // Prefer straight neighbours so an elbow is walked through, not skipped.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const i = ny * w + nx;
      if (thin[i] && !seen[i] && px[i] === c) return { x: nx, y: ny };
    }
    return null;
  };
  const walk = (sx: number, sy: number) => {
    const c = px[sy * w + sx];
    const path: Pt[] = [{ x: sx, y: sy }];
    seen[sy * w + sx] = 1;
    let p: Pt | null = { x: sx, y: sy };
    while ((p = nextOf(p.x, p.y, c))) { seen[p.y * w + p.x] = 1; path.push(p); }
    if (path.length >= 5) out.push(...lumpsOnPath(path));
  };
  // Start from line ends first, then any loops that are left.
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!thin[i] || seen[i]) continue;
      if (pass === 0) {
        const c = px[i];
        let n = 0;
        for (const [dx, dy] of N8) if (at(x + dx, y + dy) === c) n++;
        if (n !== 1) continue;
      }
      walk(x, y);
    }
  }
  return out.slice(0, MAX_MARKS);
}

// Moore-neighbour tracing directions, clockwise from west.
const MOORE: [number, number][] = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];

/** Trace the edges of solid shapes (anything opaque) and look for lumps along them. */
export function silhouetteLumps(px: Uint32Array, w: number, h: number): Pt[] {
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && (px[y * w + x] >>> 24) !== 0;
  const traced = new Uint8Array(w * h);
  const out: Pt[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!solid(x, y) || solid(x - 1, y) || traced[y * w + x]) continue;
    const path = traceEdge(x, y, solid, w * h * 4);
    for (const p of path) traced[p.y * w + p.x] = 1;
    // Only shapes with some body to them: 1-px lines are checked by colour already.
    const chunky = path.some((p) => solid(p.x + 1, p.y) && solid(p.x, p.y + 1) && solid(p.x + 1, p.y + 1))
      || path.some((p) => solid(p.x - 1, p.y) && solid(p.x, p.y - 1) && solid(p.x - 1, p.y - 1));
    if (!chunky || path.length < 8) continue;
    for (const seg of uniqueStretches(path)) out.push(...lumpsOnPath(seg));
  }
  return out;
}

/** Moore-neighbour edge trace from a solid pixel whose left side is empty. */
function traceEdge(sx: number, sy: number, solid: (x: number, y: number) => boolean, limit: number): Pt[] {
  const path: Pt[] = [{ x: sx, y: sy }];
  let cx = sx, cy = sy, back = 0; // backtrack: the empty pixel to the west
  for (let guard = 0; guard < limit; guard++) {
    let found = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      if (solid(cx + MOORE[d][0], cy + MOORE[d][1])) { found = d; break; }
    }
    if (found < 0) break; // a single pixel on its own
    const prev = (found + 7) % 8;
    const nx = cx + MOORE[found][0], ny = cy + MOORE[found][1];
    // The last empty pixel checked becomes the new backtrack, seen from the new pixel.
    const bx = cx + MOORE[prev][0] - nx, by = cy + MOORE[prev][1] - ny;
    back = MOORE.findIndex(([dx, dy]) => dx === bx && dy === by);
    cx = nx; cy = ny;
    if (cx === sx && cy === sy && back === 0) break; // back where we started, the same way
    path.push({ x: cx, y: cy });
  }
  return path;
}

/**
 * Parts of a traced edge where no pixel is visited twice. (Where a shape has a
 * 1-pixel spike the trace goes out and back along it; those bits are skipped.)
 * A clean closed edge is turned to start at a corner so no run is cut in two.
 */
function uniqueStretches(path: Pt[]): Pt[][] {
  const count = new Map<number, number>();
  const key = (p: Pt) => p.y * 65536 + p.x;
  for (const p of path) count.set(key(p), (count.get(key(p)) ?? 0) + 1);
  if (path.every((p) => count.get(key(p)) === 1)) {
    const i = path.findIndex((p, j) => {
      const q = path[(j + 1) % path.length];
      return p.x !== q.x && p.y !== q.y; // a diagonal step
    });
    return [i < 0 ? path : [...path.slice(i + 1), ...path.slice(0, i + 1)]];
  }
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  for (const p of path) {
    if (count.get(key(p)) === 1) cur.push(p);
    else { if (cur.length >= 5) out.push(cur); cur = []; }
  }
  if (cur.length >= 5) out.push(cur);
  return out;
}

/** Split a traced path into straight runs and flag the odd ones out. */
export function lumpsOnPath(path: Pt[]): Pt[] {
  const runs: Run[] = [];
  let cur: Run = { len: 1, axis: null, pts: [path[0]] };
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].x - path[i - 1].x, dy = path[i].y - path[i - 1].y;
    const axis = dy === 0 ? 'h' : dx === 0 ? 'v' : null;
    if (axis && (cur.axis === null || cur.axis === axis)) {
      cur.axis = axis; cur.len++; cur.pts.push(path[i]);
    } else {
      runs.push(cur);
      cur = { len: 1, axis, pts: [path[i]] };
      if (axis) { // an orthogonal step after a turn: this pixel starts a new run with the last one
        cur = { len: 2, axis, pts: [path[i - 1], path[i]] };
        runs[runs.length - 1].len--; runs[runs.length - 1].pts.pop();
        if (runs[runs.length - 1].len === 0) runs.pop();
      }
    }
  }
  runs.push(cur);
  const out: Pt[] = [];
  // Only compare runs that lie the same way (single pixels go either way).
  const fits = (a: Run, b: Run) => a.axis === null || b.axis === null || a.axis === b.axis;
  for (let i = 1; i < runs.length - 1; i++) {
    const a = runs[i - 1], r = runs[i], b = runs[i + 1];
    if (!fits(a, r) || !fits(r, b) || !fits(a, b)) continue;
    const axis = a.axis ?? r.axis ?? b.axis;
    if (!axis) continue;
    // Where the curve turns back (the top of a circle, say) the middle run is
    // meant to be the longest; only a run on a steady slope can be a lump.
    const perp = (p: Pt, q: Pt) => (axis === 'h' ? q.y - p.y : q.x - p.x);
    const into = perp(a.pts[a.pts.length - 1], r.pts[0]), out_ = perp(r.pts[r.pts.length - 1], b.pts[0]);
    if (into * out_ <= 0) continue;
    const spike = (r.len > a.len && r.len > b.len) || (r.len < a.len && r.len < b.len);
    if (!spike) continue;
    if (Math.abs(r.len - a.len) >= 2 && Math.abs(r.len - b.len) >= 2) out.push(...r.pts);
  }
  return out;
}
