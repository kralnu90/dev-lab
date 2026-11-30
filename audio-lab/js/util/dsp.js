// Offline DSP for the Audio Editor and recorder. Works on arrays of Float32Array channels.
// Every function returns NEW arrays (the editor keeps old versions for undo).

import { measureLoudness } from './loudness.js';

const copy = chans => chans.map(c => Float32Array.from(c));
const clampIdx = (i, n) => Math.max(0, Math.min(n, Math.round(i)));
export const peakOf = chans => { let p = 0; for (const c of chans) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > p) p = a; } return p; };
export const dbToGain = db => Math.pow(10, db / 20);

/** Range helper: [a, b) defaulting to the whole length. */
const rng = (chans, a, b) => { const n = chans[0].length; a = clampIdx(a ?? 0, n); b = clampIdx(b ?? n, n); return b > a ? [a, b] : [0, n]; };

export const sliceRange = (chans, a, b) => chans.map(c => c.slice(a, b));
export function deleteRange(chans, a, b) { return chans.map(c => { const o = new Float32Array(c.length - (b - a)); o.set(c.subarray(0, a)); o.set(c.subarray(b), a); return o; }); }
export function insertAt(chans, at, clip) {
  return chans.map((c, i) => { const src = clip[i] || clip[0]; const o = new Float32Array(c.length + src.length); o.set(c.subarray(0, at)); o.set(src, at); o.set(c.subarray(at), at + src.length); return o; });
}
export function silence(chans, a, b) { [a, b] = rng(chans, a, b); const o = copy(chans); o.forEach(c => c.fill(0, a, b)); return o; }
export function gain(chans, db, a, b) { [a, b] = rng(chans, a, b); const g = dbToGain(db), o = copy(chans); o.forEach(c => { for (let i = a; i < b; i++) c[i] *= g; }); return o; }
export function reverse(chans, a, b) { [a, b] = rng(chans, a, b); const o = copy(chans); o.forEach(c => c.subarray(a, b).reverse()); return o; }

/** Fade in or out over [a,b). curve: 'linear' | 'curved' (equal-power style, sounds smoother). */
export function fade(chans, dir, a, b, curve = 'curved') {
  [a, b] = rng(chans, a, b);
  const o = copy(chans), len = b - a;
  for (const c of o) for (let i = 0; i < len; i++) {
    const t = len > 1 ? i / (len - 1) : 1;
    const x = dir === 'in' ? t : 1 - t;
    c[a + i] *= curve === 'linear' ? x : Math.sin(x * Math.PI / 2) ** 2;
  }
  return o;
}

export function normalizePeak(chans, targetDb = -1, a, b) {
  [a, b] = rng(chans, a, b);
  const pk = peakOf(sliceRange(chans, a, b));
  return pk > 1e-9 ? gain(chans, targetDb - 20 * Math.log10(pk), a, b) : copy(chans);
}

/** Normalise to a loudness target (LUFS), then keep peaks under -1 dBFS with a gentle limiter. */
export function normalizeLoudness(chans, sr, targetLufs, ceilingDb = -1) {
  const m = measureLoudness(chans, sr);
  if (!Number.isFinite(m.integrated)) return { channels: copy(chans), before: m.integrated, gainDb: 0 };
  const g = targetLufs - m.integrated;
  const out = gain(chans, g);
  limitInPlace(out, dbToGain(ceilingDb), sr);
  return { channels: out, before: m.integrated, gainDb: g };
}

/** Look-ahead peak limiter (offline). */
export function limitInPlace(chans, ceiling, sr) {
  const n = chans[0].length, L = Math.max(2, Math.round(0.005 * sr));
  const req = new Float32Array(n);
  for (let i = 0; i < n; i++) { let p = 0; for (const c of chans) p = Math.max(p, Math.abs(c[i])); req[i] = p > ceiling ? ceiling / p : 1; }
  if (!req.some(v => v < 1)) return chans;
  const relCoef = 1 - Math.exp(-1 / (0.1 * sr));
  // backward-looking minimum over the look-ahead window, then smooth release
  const minWin = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = 1; for (let k = 0; k < L && i + k < n; k++) if (req[i + k] < m) m = req[i + k]; minWin[i] = m; }
  let g = 1;
  for (let i = 0; i < n; i++) {
    g = minWin[i] < g ? minWin[i] : g + (minWin[i] - g) * relCoef;
    for (const c of chans) { let y = c[i] * g; if (y > ceiling) y = ceiling; else if (y < -ceiling) y = -ceiling; c[i] = y; }
  }
  return chans;
}

/** Remove DC offset (a constant shift that wastes headroom and causes clicks): mean removal + gentle high-pass. */
export function removeDC(chans) {
  return chans.map(c => {
    let mean = 0; for (let i = 0; i < c.length; i++) mean += c[i]; mean /= c.length || 1;
    const o = new Float32Array(c.length), R = 0.9995;
    let x1 = 0, y1 = 0;
    for (let i = 0; i < c.length; i++) { const x = c[i] - mean; const y = x - x1 + R * y1; x1 = x; y1 = y; o[i] = y; }
    return o;
  });
}

export const toMono = chans => { if (chans.length === 1) return copy(chans); const n = chans[0].length, o = new Float32Array(n); for (const c of chans) for (let i = 0; i < n; i++) o[i] += c[i] / chans.length; return [o]; };
export const swapChannels = chans => chans.length < 2 ? copy(chans) : [Float32Array.from(chans[1]), Float32Array.from(chans[0]), ...chans.slice(2).map(c => Float32Array.from(c))];

/** Find where the sound starts and ends (above threshold). */
export function soundBounds(chans, sr, thresholdDb = -45, padSec = 0.01) {
  const thr = dbToGain(thresholdDb), n = chans[0].length, win = Math.max(1, Math.round(sr * 0.005));
  const loud = i => { let p = 0; for (const c of chans) for (let k = i; k < Math.min(n, i + win); k++) p = Math.max(p, Math.abs(c[k])); return p > thr; };
  let s = 0; while (s < n && !loud(s)) s += win;
  let e = n; while (e > s && !loud(Math.max(0, e - win))) e -= win;
  if (s >= e) return null;
  const pad = Math.round(padSec * sr);
  return [Math.max(0, s - pad), Math.min(n, e + pad * 3)];
}
/** Auto-trim silence at both ends, with tiny fades so the cut never clicks. */
export function autoTrim(chans, sr, thresholdDb = -45) {
  const b = soundBounds(chans, sr, thresholdDb);
  if (!b) return { channels: copy(chans), start: 0, end: chans[0].length, empty: true };
  let out = sliceRange(chans, b[0], b[1]);
  const f = Math.min(Math.round(sr * 0.005), Math.floor(out[0].length / 4));
  out = fade(out, 'in', 0, f, 'linear'); out = fade(out, 'out', out[0].length - f, out[0].length, 'linear');
  return { channels: out, start: b[0], end: b[1], empty: false };
}

/** Resample by a ratio (>1 = longer/lower). Linear interpolation; used for "change speed" and pitch shift. */
export function resample(chans, ratio) {
  const n = chans[0].length, m = Math.max(1, Math.round(n * ratio));
  return chans.map(c => { const o = new Float32Array(m); for (let i = 0; i < m; i++) { const x = i / ratio, k = Math.floor(x), f = x - k; o[i] = (c[k] || 0) * (1 - f) + (c[k + 1] || 0) * f; } return o; });
}

/**
 * Time stretch without changing pitch (WSOLA: overlapping 40 ms grains, each placed where it best matches
 * the previous one). factor > 1 = longer/slower. Good for small changes; large ones can sound grainy/phasey.
 */
export function timeStretch(chans, sr, factor) {
  if (Math.abs(factor - 1) < 1e-4) return copy(chans);
  const N = 2 * Math.round(sr * 0.02), Hs = N / 2, Ha = Hs / factor, tol = Math.round(sr * 0.008);
  const n = chans[0].length, outLen = Math.round(n * factor);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  const guide = chans.length === 1 ? chans[0] : toMono(chans)[0];
  const out = chans.map(() => new Float32Array(outLen + N)), norm = new Float32Array(outLen + N);
  let natural = 0;
  for (let k = 0; k * Hs < outLen; k++) {
    const target = Math.round(k * Ha);
    let best = target;
    if (k > 0) {
      let bestScore = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const p = target + d; if (p < 0 || p + N > n) continue;
        let s = 0; for (let i = 0; i < N; i += 4) s += guide[p + i] * (guide[natural + i] || 0);
        if (s > bestScore) { bestScore = s; best = p; }
      }
    }
    best = Math.max(0, Math.min(n - 1, best));
    const o = k * Hs;
    for (let c = 0; c < chans.length; c++) { const src = chans[c], dst = out[c]; for (let i = 0; i < N && best + i < n; i++) dst[o + i] += src[best + i] * win[i]; }
    for (let i = 0; i < N; i++) norm[o + i] += win[i];
    natural = best + Hs;
  }
  return out.map(c => { const r = new Float32Array(outLen); for (let i = 0; i < outLen; i++) r[i] = norm[i] > 1e-3 ? c[i] / norm[i] : c[i]; return r; });
}

/** Pitch shift keeping length: stretch, then resample back. */
export function pitchShift(chans, sr, semitones) {
  const f = Math.pow(2, semitones / 12);
  const st = timeStretch(chans, sr, f);
  const r = resample(st, 1 / f);
  const n = chans[0].length;
  return r.map(c => { const o = new Float32Array(n); o.set(c.subarray(0, n)); return o; });
}

/** Nearest zero crossing (sign change) to index i within radius samples, using the mixed signal. */
export function nearestZeroCrossing(chans, i, radius = 2000) {
  const g = chans.length === 1 ? chans[0] : toMono(chans)[0], n = g.length;
  for (let d = 0; d < radius; d++) {
    for (const j of [i + d, i - d]) if (j > 0 && j < n && ((g[j - 1] <= 0 && g[j] > 0) || (g[j - 1] >= 0 && g[j] < 0))) return j;
  }
  return i;
}

/**
 * Crossfade a loop seam so [s, e) repeats without a click: the audio just before e is blended with the
 * audio just before s (what the loop "should" lead into). Needs s >= len; otherwise blends the start with
 * the audio after e. Returns new channels (same length).
 */
export function loopCrossfade(chans, s, e, len) {
  const o = copy(chans), n = chans[0].length;
  len = Math.max(1, Math.min(len, Math.floor((e - s) / 2)));
  if (s >= len) {
    for (const [ci, c] of o.entries()) { const src = chans[ci]; for (let i = 0; i < len; i++) { const w = Math.sin((i / len) * Math.PI / 2) ** 2; c[e - len + i] = src[e - len + i] * (1 - w) + src[s - len + i] * w; } }
  } else if (e + len <= n) {
    for (const [ci, c] of o.entries()) { const src = chans[ci]; for (let i = 0; i < len; i++) { const w = Math.sin((i / len) * Math.PI / 2) ** 2; c[s + i] = src[e + i] * (1 - w) + src[s + i] * w; } }
  } else {
    // no spare audio either side: fade the seam itself
    for (const c of o) for (let i = 0; i < len; i++) { const w = i / len; c[s + i] *= w; c[e - 1 - i] *= w; }
  }
  return o;
}

/**
 * "Is this loop clean?" Compares the jump at the seam with normal sample-to-sample movement, and the
 * loudness just before the end with just after the start. Returns { level: 'clean'|'maybe'|'click', jump, levelDiffDb }.
 */
export function loopQuality(chans, s, e, sr) {
  const g = chans.length === 1 ? chans[0] : toMono(chans)[0];
  const w = Math.max(8, Math.round(sr * 0.002));
  let typ = 0, cnt = 0;
  for (const base of [s, e - w]) for (let i = base; i < base + w - 1; i++) if (i > 0 && i + 1 < g.length) { typ += Math.abs(g[i + 1] - g[i]); cnt++; }
  typ = Math.max(1e-4, typ / Math.max(1, cnt));
  const jump = Math.abs(g[e - 1] - g[s]) / typ;
  const slopeEnd = g[e - 1] - g[e - 2], slopeStart = g[s + 1] - g[s];
  const slopeJump = Math.abs(slopeEnd - slopeStart) / typ;
  const rms = (a, b) => { let x = 0; for (let i = a; i < b; i++) x += (g[i] || 0) ** 2; return Math.sqrt(x / Math.max(1, b - a)) + 1e-9; };
  const W = Math.round(sr * 0.02);
  const levelDiffDb = Math.abs(20 * Math.log10(rms(e - W, e) / rms(s, s + W)));
  const score = Math.max(jump, slopeJump / 2);
  const level = score < 2.5 && levelDiffDb < 4 ? 'clean' : score < 6 && levelDiffDb < 8 ? 'maybe' : 'click';
  return { level, jump: +score.toFixed(2), levelDiffDb: +levelDiffDb.toFixed(1) };
}

/** Find hits (transients) for slicing. sensitivity 0..1. Returns sample indices (always includes 0). */
export function detectTransients(chans, sr, sensitivity = 0.5) {
  const g = chans.length === 1 ? chans[0] : toMono(chans)[0];
  const hop = Math.round(sr * 0.005), n = Math.floor(g.length / hop);
  const env = new Float32Array(n);
  let prev = 0;
  for (let f = 0; f < n; f++) { let s = 0; for (let i = 0; i < hop; i++) { const x = g[f * hop + i]; const hp = x - prev; prev = x; s += hp * hp + x * x * 0.3; } env[f] = Math.sqrt(s / hop); }
  const flux = new Float32Array(n);
  for (let f = 1; f < n; f++) flux[f] = Math.max(0, env[f] - env[f - 1]);
  const sorted = Float32Array.from(flux).sort();
  const median = sorted[Math.floor(n / 2)] || 0, top = sorted[Math.floor(n * 0.98)] || 0;
  const thr = median + (top - median) * (0.9 - 0.75 * sensitivity);
  const minGap = Math.round(0.07 * sr / hop);
  const out = [0];
  for (let f = 1; f < n - 1; f++) {
    if (flux[f] > thr && flux[f] >= flux[f - 1] && flux[f] >= flux[f + 1] && f - out[out.length - 1] / hop >= minGap) {
      let b = f; while (b > 1 && env[b - 1] < env[b] && f - b < 4) b--; // back up to just before the hit
      out.push(b * hop);
    }
  }
  return out.filter((v, i, a) => i === 0 || v - a[i - 1] > hop);
}

/** Even slices. */
export const gridSlices = (len, count) => Array.from({ length: count }, (_, i) => Math.round(i * len / count));
