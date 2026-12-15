// Recolour: shift the hue, strength and lightness of pixels, e.g. to turn a
// green slime into a red one. Done in OKLCh, so turning the hue keeps every
// shade as light as it was and the shading still reads the same.
import { RGBA, rgba, red, green, blue, alpha, rgbToOklab, oklabToRgb } from './color';

export interface Recolor {
  /** Hue turn in degrees, -180 to 180. */
  hue: number;
  /** Colour strength, -1 (grey) to 1 (much stronger). */
  sat: number;
  /** Lightness, -1 (black) to 1 (white). */
  light: number;
  /** Only change colours within this many degrees of `pick` (null = every colour). */
  only?: { pick: RGBA; range: number } | null;
}

export const NO_RECOLOR: Recolor = { hue: 0, sat: 0, light: 0, only: null };

export const isIdentity = (r: Recolor) => r.hue === 0 && r.sat === 0 && r.light === 0;

const hueOf = (a: number, b: number) => (Math.atan2(b, a) * 180) / Math.PI;

/** Does this colour fall inside the "only these colours" hue range? */
export function inRange(c: RGBA, only: Recolor['only']): boolean {
  if (!only) return true;
  const [, a, b] = rgbToOklab(red(c), green(c), blue(c));
  const [, pa, pb] = rgbToOklab(red(only.pick), green(only.pick), blue(only.pick));
  // Greys have no hue: they match only a grey pick.
  const grey = Math.hypot(a, b) < 0.025, pickGrey = Math.hypot(pa, pb) < 0.025;
  if (grey || pickGrey) return grey && pickGrey;
  let d = Math.abs(hueOf(a, b) - hueOf(pa, pb));
  if (d > 180) d = 360 - d;
  return d <= only.range;
}

/** One colour, recoloured. Alpha is kept; transparent stays transparent. */
export function recolor(c: RGBA, r: Recolor): RGBA {
  if (alpha(c) === 0 || isIdentity(r) || !inRange(c, r.only)) return c;
  let [L, a, b] = rgbToOklab(red(c), green(c), blue(c));
  if (r.hue) {
    const t = (r.hue * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t);
    [a, b] = [a * cs - b * sn, a * sn + b * cs];
  }
  if (r.sat) { const k = r.sat < 0 ? 1 + r.sat : 1 + r.sat * 1.5; a *= k; b *= k; }
  if (r.light) L = r.light > 0 ? L + (1 - L) * r.light : L * (1 + r.light);
  const [R, G, B] = oklabToRgb(L, a, b);
  return rgba(R, G, B, alpha(c));
}

/** A cached version for whole images (sprites use few colours). */
export function recolorer(r: Recolor): (c: RGBA) => RGBA {
  const cache = new Map<number, number>();
  return (c) => {
    if ((c >>> 24) === 0) return c;
    let v = cache.get(c);
    if (v === undefined) { v = recolor(c, r); cache.set(c, v); }
    return v;
  };
}
