// Small DSP building blocks for Voice Lab. Pure functions on Float32Array: they run in the worker, on the page
// (fallback) and in Node (tests), and use no randomness of their own, so a render always comes out the same.

export const dbToGain = db => Math.pow(10, db / 20);
export const gainToDb = g => (g > 0 ? 20 * Math.log10(g) : -Infinity);
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function peak(x) { let p = 0; for (let i = 0; i < x.length; i++) { const a = x[i] < 0 ? -x[i] : x[i]; if (a > p) p = a; } return p; }
export function rms(x, a = 0, b = x.length) { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); }

/** Repeatable random numbers (mulberry32): the same seed gives the same "breath" and "growl" every render. */
export function prng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- FFT ---------- */

const tables = new Map();
function table(n) {
  let t = tables.get(n);
  if (!t) {
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n), bits = Math.log2(n);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
    tables.set(n, t = { cos, sin, rev });
  }
  return t;
}
/** In-place complex FFT (n a power of two). inverse = true also divides by n. */
export function fft(re, im, inverse = false) {
  const n = re.length, { cos, sin, rev } = table(n), sg = inverse ? 1 : -1;
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let s = 0; s < n; s += size) {
      for (let k = 0, j = s, ti = 0; k < half; k++, j++, ti += step) {
        const wr = cos[ti], wi = sg * sin[ti], l = j + half;
        const xr = re[l] * wr - im[l] * wi, xi = re[l] * wi + im[l] * wr;
        re[l] = re[j] - xr; im[l] = im[j] - xi; re[j] += xr; im[j] += xi;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/* ---------- sinc interpolation (resampling, reading between samples) ---------- */

const SINC_PHASES = 512;
const sincTables = new Map();
/** Kaiser-windowed sinc table: `cutoff` 0..1 of the source's Nyquist, `half` taps each side. */
export function sincTable(cutoff, half) {
  const key = `${Math.round(cutoff * 1000)}/${half}`;
  let t = sincTables.get(key);
  if (!t) {
    const beta = 8, i0 = v => { let s = 1, k = 1, y = v * v / 4; for (let i = 1; i < 30; i++) { k *= y / (i * i); s += k; if (k < 1e-10 * s) break; } return s; };
    const taps = half * 2, d = new Float32Array((SINC_PHASES + 1) * taps), b0 = i0(beta);
    for (let p = 0; p <= SINC_PHASES; p++) {
      let sum = 0;
      for (let k = 0; k < taps; k++) {
        const x = (k - half + 1) - p / SINC_PHASES, u = x / half;
        const w = Math.abs(u) < 1 ? i0(beta * Math.sqrt(1 - u * u)) / b0 : 0;
        const px = Math.PI * x * cutoff;
        const v = (Math.abs(x) < 1e-9 ? 1 : Math.sin(px) / px) * cutoff * w;
        d[p * taps + k] = v; sum += v;
      }
      for (let k = 0; k < taps; k++) d[p * taps + k] /= sum;
    }
    sincTables.set(key, t = { d, taps, half });
  }
  return t;
}
/** The signal's value at a fractional position. */
export function readAt(x, pos, tab) {
  const i = Math.floor(pos), o = ((pos - i) * SINC_PHASES + 0.5 | 0) * tab.taps, s = i - tab.half + 1;
  let v = 0;
  if (s >= 0 && s + tab.taps <= x.length) for (let k = 0; k < tab.taps; k++) v += x[s + k] * tab.d[o + k];
  else for (let k = 0; k < tab.taps; k++) { const q = s + k; if (q >= 0 && q < x.length) v += x[q] * tab.d[o + k]; }
  return v;
}
/** Change sample rate (band-limited). */
export function resample(x, from, to) {
  if (from === to) return Float32Array.from(x);
  const ratio = from / to, n = Math.max(1, Math.round(x.length / ratio)), out = new Float32Array(n);
  const cut = Math.min(1, to / from) * 0.94, tab = sincTable(cut, Math.min(64, Math.ceil(20 / cut)));
  for (let i = 0; i < n; i++) out[i] = readAt(x, i * ratio, tab);
  return out;
}

/* ---------- filters (RBJ cookbook biquads) ---------- */

export function biquad(type, fs, f, { q = Math.SQRT1_2, gain = 0 } = {}) {
  const w = 2 * Math.PI * clamp(f, 5, fs * 0.49) / fs, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gain / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') { b0 = b2 = (1 - c) / 2; b1 = 1 - c; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'highpass') { b0 = b2 = (1 + c) / 2; b1 = -(1 + c); a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bandpass') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'peaking') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  else {
    const r = 2 * Math.sqrt(A) * al;
    if (type === 'lowshelf') { b0 = A * (A + 1 - (A - 1) * c + r); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - r); a0 = A + 1 + (A - 1) * c + r; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - r; }
    else if (type === 'highshelf') { b0 = A * (A + 1 + (A - 1) * c + r); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - r); a0 = A + 1 - (A - 1) * c + r; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - r; }
    else throw new Error('unknown filter ' + type);
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}
/** Run one or more biquads over x, in place. */
export function filter(x, ...cs) {
  for (const c of cs) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      let y = c.b0 * v + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      if (y < 1e-20 && y > -1e-20) y = 0; // no denormals: they make silence slow
      x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y;
    }
  }
  return x;
}
/** Zero-phase version (forwards, then backwards): used for measuring, where timing matters. */
export function filterZeroPhase(x, ...cs) { filter(x, ...cs); x.reverse(); filter(x, ...cs); x.reverse(); return x; }

/** Short-time level (RMS over `sec`), one value every `hop` samples. */
export function levels(x, sr, sec = 0.02, hopSec = 0.005) {
  const hop = Math.max(1, Math.round(sr * hopSec)), half = Math.round(sr * sec / 2), n = Math.ceil(x.length / hop), out = new Float32Array(n);
  const cum = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) cum[i + 1] = cum[i] + x[i] * x[i];
  for (let f = 0; f < n; f++) { const a = Math.max(0, f * hop - half), b = Math.min(x.length, f * hop + half); out[f] = Math.sqrt(Math.max(0, cum[b] - cum[a]) / Math.max(1, b - a)); }
  return { hop, rms: out };
}
export function percentile(arr, p) { if (!arr.length) return 0; const s = Float64Array.from(arr).sort(); return s[clamp(Math.round((s.length - 1) * p), 0, s.length - 1)]; }
