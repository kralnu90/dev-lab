// Practice tools that work on colours: the shading brush's "next step"
// lookup, the greyscale (values) check and the shade-ramp maker.
// All maths is in OKLab so "lighter" means lighter to the eye.
import { RGBA, rgba, red, green, blue, alpha, rgbToOklab, oklabToRgb } from './color';

type Lab = [number, number, number];
const lab = (c: RGBA): Lab => rgbToOklab(red(c), green(c), blue(c));

/** How far apart two colours look (OKLab distance; about 0.02 is "barely different"). */
export function colorDistance(a: RGBA, b: RGBA): number {
  const A = lab(a), B = lab(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

/** Furthest a shading step may drift in hue/strength before it counts as another colour family. */
export const SHADE_FAMILY = 0.16;

/**
 * Close enough in hue and strength to belong to one ramp. A ramp can drift in
 * hue (hue shifting) and fade a little, but a strong colour and a grey, or a
 * green and an orange, are different families.
 */
export function sameFamily(A: Lab, P: Lab): boolean {
  if (Math.hypot(P[1] - A[1], P[2] - A[2]) > SHADE_FAMILY) return false;
  const ca = Math.hypot(A[1], A[2]), cp = Math.hypot(P[1], P[2]);
  // Very dark and very light colours lose strength anyway, so only mid tones are compared.
  const mid = (L: number) => L > 0.3 && L < 0.85;
  if (mid(A[0]) && mid(P[0]) && Math.max(ca, cp) > 0.09 && Math.min(ca, cp) / Math.max(ca, cp) < 0.3) return false; // colour vs grey
  if (Math.min(ca, cp) <= 0.06) return true; // hue means little when one is nearly grey
  let dh = Math.abs(Math.atan2(A[2], A[1]) - Math.atan2(P[2], P[1]));
  if (dh > Math.PI) dh = 2 * Math.PI - dh;
  return dh <= (70 * Math.PI) / 180;
}

/**
 * The palette colour one step lighter (dir = 1) or darker (dir = -1) than `c`,
 * staying in the same colour family. Picks the nearest lightness step, and
 * prefers colours of a similar hue. Returns null when there is no such step
 * (already the lightest/darkest of its ramp). Alpha is kept from `c`.
 */
export function shadeStep(c: RGBA, palette: RGBA[], dir: 1 | -1): RGBA | null {
  if (alpha(c) === 0) return null;
  const A = lab(c);
  let best: RGBA | null = null, bestScore = Infinity;
  for (const p of palette) {
    if (alpha(p) === 0) continue;
    const P = lab(p);
    const dL = (P[0] - A[0]) * dir;
    if (dL < 0.012) continue; // not lighter/darker enough to be a step
    if (!sameFamily(A, P)) continue;
    const dC = Math.hypot(P[1] - A[1], P[2] - A[2]);
    const score = dL + 1.6 * dC;
    if (score < bestScore) { bestScore = score; best = p; }
  }
  if (best == null) return null;
  return rgba(red(best), green(best), blue(best), alpha(c));
}

/**
 * Palette-order shading (like Aseprite's shading ink): the colour must be in
 * the palette, and the step is to the slot right next to it, whichever side
 * is lighter (or darker), as long as it's the same colour family. Your ramps
 * then work exactly as you laid them out. Falls back to `shadeStep` for a
 * colour that isn't in the palette.
 */
export function shadeStepByOrder(c: RGBA, palette: RGBA[], dir: 1 | -1): RGBA | null {
  if (alpha(c) === 0) return null;
  const i = palette.findIndex((p) => alpha(p) !== 0 && (p & 0xffffff) === (c & 0xffffff));
  if (i < 0) return shadeStep(c, palette, dir);
  const A = lab(c);
  let best: RGBA | null = null, bestL = 0;
  for (const j of [i - 1, i + 1]) {
    const p = palette[j];
    if (p == null || alpha(p) === 0) continue;
    const P = lab(p);
    const dL = (P[0] - A[0]) * dir;
    if (dL <= 0.004 || !sameFamily(A, P)) continue;
    if (best == null || dL < bestL) { best = p; bestL = dL; }
  }
  return best == null ? null : rgba(red(best), green(best), blue(best), alpha(c));
}

/** The colour as a grey of the same lightness (alpha kept). For the values check. */
export function toGrey(c: RGBA): RGBA {
  const [L] = lab(c);
  const [v] = oklabToRgb(L, 0, 0);
  return rgba(v, v, v, alpha(c));
}

/** Turn a buffer of pixels to greys in place. */
export function greyscaleInPlace(buf: Uint32Array): void {
  const cache = new Map<number, number>();
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if ((c >>> 24) === 0) continue;
    let g = cache.get(c);
    if (g === undefined) { g = toGrey(c); cache.set(c, g); }
    buf[i] = g;
  }
}

/**
 * A shading ramp built around one base colour: `steps` colours from dark to
 * light, with the base in the middle. Shadows lean towards `shadowHue`
 * (blue-purple by default) and highlights towards warm yellow by `hueShift`
 * (0 = plain tints and shades, 1 = strong shift). Shadows and highlights also
 * lose a little strength, as artists usually paint them.
 */
export function shadeRamp(base: RGBA, steps: number, hueShift = 0.5, contrast = 0.5): RGBA[] {
  const n = Math.max(3, Math.min(12, Math.round(steps)));
  const [L0, a0, b0] = lab(base);
  const mid = (n - 1) / 2;
  // How far the ends reach in lightness: 0.25 (gentle) to 0.6 (black to white-ish).
  const reach = 0.25 + 0.35 * Math.max(0, Math.min(1, contrast));
  const lo = Math.max(0.08, L0 - reach), hi = Math.min(0.97, L0 + reach);
  const C0 = Math.hypot(a0, b0);
  // Directions in the a/b plane: cool shadow (blue-purple) and warm light (yellow).
  const cool: [number, number] = [0.02, -0.11], warm: [number, number] = [0.01, 0.1];
  const out: RGBA[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i - mid) / (mid || 1); // -1 dark … 0 base … 1 light
    if (i === Math.round(mid) && n % 2 === 1) { out.push((base | 0xff000000) >>> 0); continue; }
    const L = t < 0 ? L0 + (L0 - lo) * t : L0 + (hi - L0) * t;
    const fade = 1 - 0.35 * Math.abs(t); // ends get a little less colourful
    const dir = t < 0 ? cool : warm;
    const k = Math.abs(t) * hueShift * Math.max(0.35, Math.min(1, C0 / 0.12));
    const a = a0 * fade + dir[0] * k;
    const b = b0 * fade + dir[1] * k;
    const [r, g, bl] = oklabToRgb(L, a, b);
    out.push(rgba(r, g, bl));
  }
  return out;
}
