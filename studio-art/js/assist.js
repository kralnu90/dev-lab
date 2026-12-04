// Drawing assists and animation timing for Studio Art (v0.19). Pure functions (no DOM), so Node can test them.
//
// Perspective: { kind: 'one' | 'two' | 'three' | 'iso', vps: [{ x, y }], density (lines per point), snap (bool) }.
//   Vanishing points are in painting pixels and may lie outside the painting (two-point usually does).
// Animation: { on, fps, onion (frames each side), onionOpacity, loop: 'loop' | 'pingpong' | 'once',
//   bg (bottom layer stays on every frame), fg (top layer stays on every frame), holds: { layerId: frames } }.
//   Every other layer is one frame, bottom to top.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);

/* ---------- perspective ---------- */

export const PERSPECTIVES = [
  { id: 'off', label: 'Off' }, { id: 'one', label: '1-point' }, { id: 'two', label: '2-point' },
  { id: 'three', label: '3-point' }, { id: 'iso', label: 'Isometric' },
];
const VP_COUNT = { one: 1, two: 2, three: 3, iso: 0 };

/** Starting vanishing points for a w × h painting: on a horizon a little above the middle. */
export function defaultPersp(kind, w, h) {
  const hz = h * 0.45;
  const vps = kind === 'one' ? [{ x: w / 2, y: hz }]
    : kind === 'two' ? [{ x: -w * 0.3, y: hz }, { x: w * 1.3, y: hz }]
    : kind === 'three' ? [{ x: -w * 0.3, y: hz }, { x: w * 1.3, y: hz }, { x: w / 2, y: h * 2.6 }]
    : [];
  return { kind, vps, density: 18, snap: true };
}

/** A safe perspective setting, or null when off or broken. Points are kept within 20 paintings of the middle. */
export function cleanPersp(p, w = 1000, h = 1000) {
  if (!p || typeof p !== 'object' || !(p.kind in VP_COUNT)) return null;
  const d = defaultPersp(p.kind, w, h), lim = 20 * Math.max(w, h);
  const vps = d.vps.map((dv, i) => {
    const v = Array.isArray(p.vps) && p.vps[i] && typeof p.vps[i] === 'object' ? p.vps[i] : dv;
    return { x: clamp(num(v.x, dv.x), -lim, lim), y: clamp(num(v.y, dv.y), -lim, lim) };
  });
  return { kind: p.kind, vps, density: Math.round(clamp(num(p.density, 18), 4, 60)), snap: p.snap !== false };
}

/**
 * The families of lines a stroke can follow: { vp: { x, y } } (lines through a point) or { a } (parallel lines
 * at angle a, radians). One-point adds level and upright lines; two-point adds upright lines.
 */
export function lineFamilies(p) {
  if (!p) return [];
  const vps = p.vps.map(v => ({ vp: v }));
  if (p.kind === 'one') return [...vps, { a: 0 }, { a: Math.PI / 2 }];
  if (p.kind === 'two') return [...vps, { a: Math.PI / 2 }];
  if (p.kind === 'three') return vps;
  if (p.kind === 'iso') return [{ a: Math.PI / 6 }, { a: Math.PI * 5 / 6 }, { a: Math.PI / 2 }];
  return [];
}

/** Direction (unit vector) of a family's line through point a, or null (a sits on the vanishing point). */
export function familyDir(f, a) {
  if (f.vp) { const dx = f.vp.x - a.x, dy = f.vp.y - a.y, L = Math.hypot(dx, dy); return L < 1e-6 ? null : { x: dx / L, y: dy / L }; }
  return { x: Math.cos(f.a), y: Math.sin(f.a) };
}

/** The guide line a stroke starting at a and heading for b should lock to: { x, y (point), dx, dy (unit) } or null. */
export function chooseLine(families, a, b) {
  const mx = b.x - a.x, my = b.y - a.y, L = Math.hypot(mx, my);
  if (!families.length || L < 1e-6) return null;
  let best = null, score = -1;
  for (const f of families) {
    const d = familyDir(f, a); if (!d) continue;
    const c = Math.abs((d.x * mx + d.y * my) / L); // |cos| of the angle between them (direction either way)
    if (c > score) { score = c; best = d; }
  }
  return best && { x: a.x, y: a.y, dx: best.x, dy: best.y };
}

/** The closest point to p on a line { x, y, dx, dy }. */
export function projectToLine(line, p) {
  const t = (p.x - line.x) * line.dx + (p.y - line.y) * line.dy;
  return { ...p, x: line.x + line.dx * t, y: line.y + line.dy * t };
}

/**
 * Guide lines to draw (painting units, [{ x1, y1, x2, y2, kind }]); kind 'horizon' | 'ray' | 'grid'.
 * Rays from each vanishing point aim at evenly spaced points round the painting so they always cross it.
 */
export function perspLines(p, w, h) {
  if (!p) return [];
  const out = [], far = 40 * Math.max(w, h), n = p.density;
  const border = [];
  const per = Math.max(2, Math.round(n / 2));
  for (let i = 0; i <= per; i++) { const u = i / per; border.push({ x: u * w, y: 0 }, { x: u * w, y: h }, { x: 0, y: u * h }, { x: w, y: u * h }); }
  for (const vp of p.vps) {
    // Spread the aim points by angle as seen from the point, so rays are evenly fanned.
    const angs = [...new Set(border.map(b => Math.atan2(b.y - vp.y, b.x - vp.x)))].sort((a, b) => a - b);
    const lo = angs[0], hi = angs[angs.length - 1], wraps = hi - lo > Math.PI; // the point is inside the painting
    const count = wraps ? n * 2 : n;
    for (let i = 0; i < count; i++) {
      const a = wraps ? (i / count) * Math.PI * 2 : lo + (hi - lo) * (count === 1 ? 0.5 : i / (count - 1));
      out.push({ x1: vp.x, y1: vp.y, x2: vp.x + Math.cos(a) * far, y2: vp.y + Math.sin(a) * far, kind: 'ray' });
    }
  }
  if (p.kind === 'one') out.push({ x1: -far, y1: p.vps[0].y, x2: far, y2: p.vps[0].y, kind: 'horizon' });
  if (p.kind === 'two' || p.kind === 'three') {
    const [a, b] = p.vps, dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
    out.push({ x1: a.x - dx / L * far, y1: a.y - dy / L * far, x2: b.x + dx / L * far, y2: b.y + dy / L * far, kind: 'horizon' });
  }
  if (p.kind === 'one' || p.kind === 'two') {
    const step = w / Math.max(4, Math.round(n / 2));
    for (let x = step; x < w - 1; x += step) out.push({ x1: x, y1: 0, x2: x, y2: h, kind: 'grid' });
  }
  if (p.kind === 'iso') {
    const step = Math.min(w, h) / Math.max(4, Math.round(n / 2)), t = Math.tan(Math.PI / 6), span = w * t + h;
    for (let c = -span; c <= span; c += step) {
      out.push({ x1: 0, y1: c, x2: w, y2: c + w * t, kind: 'grid' }); // falling to the right (30°)
      out.push({ x1: 0, y1: c + w * t, x2: w, y2: c, kind: 'grid' }); // rising to the right (150°)
    }
    const vstep = step / t / 2;
    for (let x = vstep; x < w - 1; x += vstep) out.push({ x1: x, y1: 0, x2: x, y2: h, kind: 'grid' });
  }
  return out;
}

/** The smallest box (painting units) holding the painting and every vanishing point, with a margin. */
export function perspBounds(p, w, h) {
  let x0 = 0, y0 = 0, x1 = w, y1 = h;
  for (const v of (p ? p.vps : [])) { x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y); x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y); }
  const m = 0.05 * Math.max(x1 - x0, y1 - y0);
  return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
}

/* ---------- animation ---------- */

export const FPS_CHOICES = [4, 6, 8, 12, 15, 24, 30];
export const LOOPS = [{ id: 'loop', label: 'Loop' }, { id: 'pingpong', label: 'Ping-pong' }, { id: 'once', label: 'Once' }];

export function defaultAnim() { return { on: true, fps: 12, onion: 1, onionOpacity: 0.35, loop: 'loop', bg: false, fg: false, holds: {} }; }

/** Safe animation settings (or null). Holds are kept only for layers that exist, 1..24 frames. */
export function cleanAnim(a, layers = []) {
  if (!a || typeof a !== 'object') return null;
  const ids = new Set(layers.map(l => l && l.id));
  const holds = {};
  if (a.holds && typeof a.holds === 'object') for (const [k, v] of Object.entries(a.holds)) { const n = Math.round(num(v, 1)); if (ids.has(k) && n > 1) holds[k] = Math.min(24, n); }
  return {
    on: !!a.on, fps: Math.round(clamp(num(a.fps, 12), 1, 60)), onion: Math.round(clamp(num(a.onion, 1), 0, 3)),
    onionOpacity: Math.round(clamp(num(a.onionOpacity, 0.35), 0.05, 1) * 100) / 100,
    loop: LOOPS.some(l => l.id === a.loop) ? a.loop : 'loop', bg: !!a.bg, fg: !!a.fg, holds,
  };
}

/** The layers that are frames (bottom first): all of them minus the held background / foreground. */
export function frameLayers(layers, anim) {
  if (!anim) return layers.slice();
  let lo = 0, hi = layers.length;
  if (anim.bg && hi - lo > 1) lo++;
  if (anim.fg && hi - lo > 1) hi--;
  return layers.slice(lo, hi);
}
/** Layers that show on every frame. */
export function heldLayers(layers, anim) {
  const f = new Set(frameLayers(layers, anim).map(l => l.id));
  return layers.filter(l => !f.has(l.id));
}

/** Playback order (layer ids), following the loop style: ping-pong plays back without repeating the ends. */
export function playOrder(frames, loop) {
  const ids = frames.map(f => f.id);
  if (loop === 'pingpong' && ids.length > 2) return [...ids, ...ids.slice(1, -1).reverse()];
  return ids;
}

/** How long each frame shows, in milliseconds, holds included: [{ id, ms }]. */
export function frameTimes(order, anim) {
  const base = 1000 / (anim ? anim.fps : 12);
  return order.map(id => ({ id, ms: base * ((anim && anim.holds[id]) || 1) }));
}

/** GIF delays are whole hundredths of a second: round while carrying the error so the total stays right. */
export function gifDelays(msList) {
  let carry = 0;
  return msList.map(ms => {
    const want = ms / 10 + carry, d = Math.max(2, Math.round(want)); // browsers treat < 2 as slow, so 2 is the floor
    carry = want - d;
    return d;
  });
}

/** Onion skins around frame index i: [{ index, side: -1 | 1, alpha }], nearest strongest. */
export function onionFrames(count, i, anim) {
  if (!anim || !anim.onion || i < 0) return [];
  const out = [];
  for (let k = 1; k <= anim.onion; k++) {
    const alpha = anim.onionOpacity * (1 - (k - 1) / (anim.onion + 1));
    if (i - k >= 0) out.push({ index: i - k, side: -1, alpha });
    if (i + k < count) out.push({ index: i + k, side: 1, alpha });
  }
  return out;
}

/** A sprite sheet grid for n frames of fw × fh: about square (columns chosen from the frame shape). */
export function sheetGrid(n, fw, fh) {
  let cols = Math.max(1, Math.ceil(Math.sqrt(n * fh / fw)));
  cols = Math.min(n, cols);
  const rows = Math.ceil(n / cols);
  return { cols, rows, w: cols * fw, h: rows * fh, cells: Array.from({ length: n }, (_, i) => ({ x: (i % cols) * fw, y: Math.floor(i / cols) * fh, w: fw, h: fh })) };
}
