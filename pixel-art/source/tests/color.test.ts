import { describe, it, expect } from 'vitest';
import { rgba, red, green, blue, alpha, rgbToOklab, oklabToRgb, mixColors, colorRamp } from '../src/core/color';

describe('colour mixing', () => {
  it('round-trips through OKLab', () => {
    for (const [r, g, b] of [[0, 0, 0], [255, 255, 255], [255, 0, 0], [12, 200, 77], [41, 173, 255], [128, 128, 128]]) {
      expect(oklabToRgb(...rgbToOklab(r, g, b))).toEqual([r, g, b]);
    }
  });

  it('keeps the ends exact', () => {
    const a = rgba(255, 0, 77), b = rgba(0, 135, 81);
    expect(mixColors(a, b, 0)).toBe(a);
    expect(mixColors(a, b, 1)).toBe(b);
  });

  it('simple mode is a plain RGB average', () => {
    const m = mixColors(rgba(0, 0, 0), rgba(200, 100, 50), 0.5, 'rgb');
    expect([red(m), green(m), blue(m)]).toEqual([100, 50, 25]);
  });

  it('smooth mode keeps blue + yellow from going grey', () => {
    const blueC = rgba(0, 0, 255), yellow = rgba(255, 255, 0);
    const smooth = mixColors(blueC, yellow, 0.5);
    const rgbMid = mixColors(blueC, yellow, 0.5, 'rgb');
    const spread = (c: number) => Math.max(red(c), green(c), blue(c)) - Math.min(red(c), green(c), blue(c));
    expect(spread(rgbMid)).toBe(0); // plain RGB gives grey
    expect(spread(smooth)).toBeGreaterThan(20); // smooth keeps some colour
  });

  it('smooth mix of black and white is a perceptual mid grey', () => {
    const m = mixColors(rgba(0, 0, 0), rgba(255, 255, 255), 0.5);
    expect(red(m)).toBe(green(m));
    expect(red(m)).toBeGreaterThan(92);
    expect(red(m)).toBeLessThan(106);
  });

  it('mixes alpha linearly', () => {
    expect(alpha(mixColors(rgba(0, 0, 0, 0), rgba(0, 0, 0, 255), 0.5))).toBe(128);
  });

  it('builds ramps with both ends included', () => {
    const a = rgba(29, 43, 83), b = rgba(255, 241, 232);
    const r = colorRamp(a, b, 5);
    expect(r).toHaveLength(5);
    expect(r[0]).toBe(a);
    expect(r[4]).toBe(b);
    const L = r.map((c) => rgbToOklab(red(c), green(c), blue(c))[0]);
    const d = L.slice(1).map((v, i) => v - L[i]);
    for (const x of d) expect(x).toBeCloseTo(d[0], 2); // evenly spaced lightness
    expect(colorRamp(a, b, 1)).toHaveLength(2);
  });
});
