// Colours are stored as packed 32-bit RGBA in the byte order of ImageData
// (R, G, B, A in memory). On little-endian devices (all Android phones and
// tablets) the uint32 value is therefore 0xAABBGGRR.

export type RGBA = number;

export const TRANSPARENT: RGBA = 0;

/** A palette slot holding a fully transparent value is an empty slot: it shows
 *  as a "+" square and is filled by picking a colour. (A transparent swatch
 *  can't be drawn with anyway; the eraser does that.) */
export const EMPTY_SLOT: RGBA = 0;
export const isEmptySlot = (c: RGBA) => (c >>> 24) === 0;

export function rgba(r: number, g: number, b: number, a = 255): RGBA {
  return ((a & 255) << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
}

export const red = (c: RGBA) => c & 255;
export const green = (c: RGBA) => (c >>> 8) & 255;
export const blue = (c: RGBA) => (c >>> 16) & 255;
export const alpha = (c: RGBA) => (c >>> 24) & 255;

export function toHex(c: RGBA, withAlpha = false): string {
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return '#' + h(red(c)) + h(green(c)) + h(blue(c)) + (withAlpha ? h(alpha(c)) : '');
}

export function fromHex(hex: string): RGBA | null {
  let s = hex.trim().replace(/^#/, '');
  if (s.length === 3) s = s.split('').map((ch) => ch + ch).join('');
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(s)) return null;
  const n = (i: number) => parseInt(s.slice(i, i + 2), 16);
  return rgba(n(0), n(2), n(4), s.length === 8 ? n(6) : 255);
}

export function toCss(c: RGBA): string {
  return `rgba(${red(c)},${green(c)},${blue(c)},${(alpha(c) / 255).toFixed(3)})`;
}

/** Straight-alpha "normal" blend of src over dst, with an extra 0-255 opacity. */
export function blendOver(dst: RGBA, src: RGBA, opacity = 255): RGBA {
  const sa = (alpha(src) * opacity) / 255;
  if (sa <= 0) return dst;
  const da = alpha(dst);
  if (sa >= 255 || da === 0) {
    return sa >= 255 ? (src | 0xff000000) >>> 0 : rgba(red(src), green(src), blue(src), Math.round(sa));
  }
  const s = sa / 255;
  const d = (da / 255) * (1 - s);
  const outA = s + d;
  const mix = (sc: number, dc: number) => Math.round((sc * s + dc * d) / outA);
  return rgba(mix(red(src), red(dst)), mix(green(src), green(dst)), mix(blue(src), blue(dst)), Math.round(outA * 255));
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

// --- Colour mixing --------------------------------------------------------
// Mixing straight in RGB gives muddy, greyish middles (blue + yellow → grey).
// OKLab is a perceptual colour space, so blends look like what the eye
// expects and steps in a ramp feel evenly spaced.

const toLinear = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLinear = (c: number) => {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
};

export function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = toLinear(r), lg = toLinear(g), lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

export function oklabToRgb(L: number, a: number, bb: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * bb) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * bb) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * bb) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ];
}

export type MixMode = 'smooth' | 'rgb';

/** Mix two colours: t = 0 gives a, t = 1 gives b. Alpha mixes linearly. */
export function mixColors(a: RGBA, b: RGBA, t: number, mode: MixMode = 'smooth'): RGBA {
  t = Math.max(0, Math.min(1, t));
  if (t === 0) return a;
  if (t === 1) return b;
  const al = Math.round(alpha(a) + (alpha(b) - alpha(a)) * t);
  if (mode === 'rgb') {
    const m = (x: number, y: number) => Math.round(x + (y - x) * t);
    return rgba(m(red(a), red(b)), m(green(a), green(b)), m(blue(a), blue(b)), al);
  }
  const A = rgbToOklab(red(a), green(a), blue(a));
  const B = rgbToOklab(red(b), green(b), blue(b));
  const [r, g, bl] = oklabToRgb(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
  return rgba(r, g, bl, al);
}

/** `steps` evenly spaced colours from a to b, both ends included. */
export function colorRamp(a: RGBA, b: RGBA, steps: number, mode: MixMode = 'smooth'): RGBA[] {
  const n = Math.max(2, Math.round(steps));
  return Array.from({ length: n }, (_, i) => mixColors(a, b, i / (n - 1), mode));
}
