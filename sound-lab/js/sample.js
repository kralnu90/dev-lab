// Recorded / imported sounds ("samples"): non-destructive edits rendered on demand. Pure functions on
// arrays of Float32Array channels, so Node can test them.

export const SAMPLE_EDITS = { trimStart: 0, trimEnd: 0, gainDb: 0, pitch: 0, reverse: false, fadeIn: 0, fadeOut: 0, normalize: false };
export const MAX_SAMPLE_SEC = 30;

export function cleanEdits(raw, durationSec) {
  const e = { ...SAMPLE_EDITS };
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (k, lo, hi) => { if (typeof r[k] === 'number' && Number.isFinite(r[k])) e[k] = Math.max(lo, Math.min(hi, r[k])); };
  num('trimStart', 0, Math.max(0, durationSec - 0.01)); num('trimEnd', 0, durationSec);
  if (e.trimStart + e.trimEnd > durationSec - 0.01) e.trimEnd = Math.max(0, durationSec - 0.01 - e.trimStart);
  num('gainDb', -24, 24); num('pitch', -24, 24); num('fadeIn', 0, 5); num('fadeOut', 0, 5);
  e.reverse = !!r.reverse; e.normalize = !!r.normalize;
  return e;
}

/**
 * Apply edits in this order: trim → reverse → pitch (by resampling, so it also changes length,
 * like a tape) → fades → gain → normalise (peak to -1 dBFS).
 */
export function processSample(channels, sampleRate, edits) {
  const dur = channels[0].length / sampleRate;
  const e = cleanEdits(edits, dur);
  const len = channels[0].length;
  const a = Math.min(len - 1, Math.round(e.trimStart * sampleRate)), b = Math.max(a + 1, len - Math.round(e.trimEnd * sampleRate));
  let out = channels.map(c => c.slice(a, b)); // always at least one sample
  if (e.reverse) out = out.map(c => c.reverse());
  if (e.pitch) {
    const rate = Math.pow(2, e.pitch / 12), n = Math.max(1, Math.floor(out[0].length / rate));
    out = out.map(c => {
      const o = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = i * rate, k = Math.floor(x), f = x - k;
        o[i] = (c[k] || 0) * (1 - f) + (c[k + 1] || 0) * f;
      }
      return o;
    });
  }
  const n = out[0].length;
  const fi = Math.min(n, Math.round(e.fadeIn * sampleRate)), fo = Math.min(n, Math.round(e.fadeOut * sampleRate));
  const g = Math.pow(10, e.gainDb / 20);
  for (const c of out) for (let i = 0; i < n; i++) {
    let k = g;
    if (i < fi) k *= i / fi;
    if (i >= n - fo) k *= (n - 1 - i) / Math.max(1, fo);
    c[i] *= k;
  }
  if (e.normalize) {
    const pk = peak(out);
    if (pk > 1e-6) { const k = 0.891 / pk; for (const c of out) for (let i = 0; i < n; i++) c[i] *= k; }
  }
  return out;
}

export function peak(channels) {
  let m = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > m) m = v; }
  return m;
}

/** Min/max pairs for drawing a waveform `width` pixels wide (first channel, or mixed). */
export function peaksFor(channels, width) {
  const c = channels[0], n = c.length, out = new Float32Array(width * 2);
  for (let x = 0; x < width; x++) {
    const a = Math.floor(x * n / width), b = Math.max(a + 1, Math.floor((x + 1) * n / width));
    let lo = 0, hi = 0;
    for (let i = a; i < b && i < n; i++) { let v = 0; for (const ch of channels) v += ch[i]; v /= channels.length; if (v < lo) lo = v; if (v > hi) hi = v; }
    out[x * 2] = lo; out[x * 2 + 1] = hi;
  }
  return out;
}

/**
 * Where the sound really starts and ends: the first and last moments louder than `thresholdDb`
 * (with a little padding), in seconds. Used to tidy up microphone recordings. null if all silent.
 */
export function detectSound(channels, sampleRate, { thresholdDb = -40, padSec = 0.01 } = {}) {
  const th = Math.pow(10, thresholdDb / 20), n = channels[0].length;
  const loud = i => channels.some(c => Math.abs(c[i]) >= th);
  let a = 0; while (a < n && !loud(a)) a++;
  if (a >= n) return null;
  let b = n - 1; while (b > a && !loud(b)) b--;
  const pad = Math.round(padSec * sampleRate);
  return { start: Math.max(0, a - pad) / sampleRate, end: Math.min(n, b + 1 + pad) / sampleRate };
}

/** Two identical channels (a mono microphone) become one. */
export function collapseMono(channels) {
  if (channels.length < 2) return channels;
  const [l, r] = channels;
  for (let i = 0; i < l.length; i++) if (Math.abs(l[i] - r[i]) > 1e-4) return channels;
  return [l];
}
