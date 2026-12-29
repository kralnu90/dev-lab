// Finding the voice's pitch: where the vocal cords are buzzing, how fast, and exactly when each pulse happens.
//
// 1. trackPitch: for every 5 ms, how well does the voice repeat itself after a gap of T? (normalised
//    cross-correlation). The best path through the candidates is chosen over the whole take, so one odd frame
//    can't make the pitch jump an octave (dynamic programming, the approach Praat uses).
// 2. pitchMarks: one mark per vocal-cord pulse, each placed where it best matches the one before.
import { biquad, filterZeroPhase, rms as rmsOf, percentile, clamp } from './util.js';

const HOP = 0.005, F_MIN = 55, F_MAX = 500;

/** @returns {{ hop: number, f0: Float32Array, strength: Float32Array, median: number }} f0 is 0 where unvoiced. */
export function trackPitch(x, sr) {
  // Below 1 kHz only, at about 12 kHz: the pulses are clearest there, and hiss doesn't count.
  const dec = Math.max(1, Math.round(sr / 12000)), fs = sr / dec;
  const low = filterZeroPhase(Float32Array.from(x), biquad('lowpass', sr, 1000), biquad('highpass', sr, 50));
  const n = Math.floor(low.length / dec), y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = low[i * dec];
  const hop = fs * HOP, frames = Math.max(1, Math.floor(n / hop)), W = Math.round(fs * 0.025), half = W >> 1;
  const minLag = Math.max(2, Math.floor(fs / F_MAX)), maxLag = Math.ceil(fs / F_MIN);
  const cum = new Float64Array(n + 1); for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + y[i] * y[i];
  const loud = []; for (let f = 0; f < frames; f++) loud.push(rmsOf(y, Math.max(0, Math.round(f * hop) - half), Math.min(n, Math.round(f * hop) + half)));
  const ref = Math.max(1e-6, percentile(loud, 0.95));

  const NC = 6, cand = new Float32Array(frames * NC), score = new Float32Array(frames * NC).fill(-1e9), str = new Float32Array(frames * NC);
  const nc = new Float32Array(maxLag + 2);
  for (let f = 0; f < frames; f++) {
    const c = Math.round(f * hop), quiet = Math.max(0, 1 - loud[f] / (ref * 0.06)); // near silence: lean towards "no pitch"
    cand[f * NC] = 0; score[f * NC] = 0.48 + 0.6 * quiet; // candidate 0: unvoiced
    if (loud[f] < ref * 0.004) continue;
    nc.fill(0);
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      const a = c - (lag >> 1) - half, b = a + lag;
      if (a < 0 || b + W > n) continue;
      let s = 0; for (let i = 0; i < W; i++) s += y[a + i] * y[b + i];
      const e = Math.sqrt((cum[a + W] - cum[a]) * (cum[b + W] - cum[b]));
      nc[lag] = e > 1e-12 ? s / e : 0;
    }
    const peaks = [];
    for (let lag = minLag; lag <= maxLag; lag++) if (nc[lag] > 0.3 && nc[lag] >= nc[lag - 1] && nc[lag] > nc[lag + 1]) {
      const l = nc[lag - 1], r = nc[lag + 1], d = l - 2 * nc[lag] + r, off = d < 0 ? clamp(0.5 * (l - r) / d, -0.5, 0.5) : 0;
      const v = nc[lag] - 0.25 * (l - r) * off, hz = fs / (lag + off);
      peaks.push([v - 0.045 * Math.log2(F_MAX / hz), hz, v]); // slightly prefer the shorter repeat (else half-speed wins)
    }
    peaks.sort((p, q) => q[0] - p[0]);
    for (let k = 0; k < Math.min(NC - 1, peaks.length); k++) { score[f * NC + 1 + k] = peaks[k][0]; cand[f * NC + 1 + k] = peaks[k][1]; str[f * NC + 1 + k] = peaks[k][2]; }
  }
  // best path
  const back = new Uint8Array(frames * NC); let prev = score.slice(0, NC);
  for (let f = 1; f < frames; f++) {
    const cur = new Float32Array(NC).fill(-1e9);
    for (let k = 0; k < NC; k++) {
      const s = score[f * NC + k]; if (s < -1e8) continue;
      const hz = cand[f * NC + k]; let best = -1e12, bi = 0;
      for (let j = 0; j < NC; j++) {
        if (prev[j] < -1e8) continue;
        const ph = cand[(f - 1) * NC + j];
        const cost = !hz && !ph ? 0 : !hz || !ph ? 0.16 : 0.9 * Math.abs(Math.log2(hz / ph));
        if (prev[j] - cost > best) { best = prev[j] - cost; bi = j; }
      }
      cur[k] = best + s; back[f * NC + k] = bi;
    }
    prev = cur;
  }
  const f0 = new Float32Array(frames), strength = new Float32Array(frames);
  let k = 0; for (let j = 1; j < NC; j++) if (prev[j] > prev[k]) k = j;
  for (let f = frames - 1; f >= 0; f--) { f0[f] = cand[f * NC + k]; strength[f] = str[f * NC + k]; k = back[f * NC + k]; }
  // buzzes shorter than 25 ms aren't speech
  for (let f = 0; f < frames; f++) if (f0[f]) { let e = f; while (e < frames && f0[e]) e++; if (e - f < 5) f0.fill(0, f, e); f = e; }
  return { hop: HOP, f0, strength, median: percentile([...f0].filter(Boolean), 0.5) };
}

/** Pitch (Hz) at a time in seconds: between frames where both are voiced; 0 when unvoiced. */
export function pitchAt(track, t) {
  const p = t / track.hop, i = clamp(Math.floor(p), 0, track.f0.length - 1), j = Math.min(i + 1, track.f0.length - 1), a = track.f0[i], b = track.f0[j];
  if (a && b) return a + (b - a) * clamp(p - i, 0, 1);
  return p - i < 0.5 ? a : b;
}

/** Voiced stretches, each with a mark (in samples, between samples allowed) on every vocal-cord pulse. */
export function pitchMarks(x, sr, track) {
  const dec = Math.max(1, Math.round(sr / 16000)), fs = sr / dec;
  const low = filterZeroPhase(Float32Array.from(x), biquad('lowpass', sr, 2500), biquad('highpass', sr, 50));
  const n = Math.floor(low.length / dec), y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = low[i * dec];
  const corr = (a, b, w) => { // likeness of the windows around a and b (whole samples)
    let s = 0, ea = 1e-12, eb = 1e-12;
    for (let i = -w; i <= w; i++) { const p = y[a + i] || 0, q = y[b + i] || 0; s += p * q; ea += p * p; eb += q * q; }
    return s / Math.sqrt(ea * eb);
  };
  const segs = [], F = track.f0.length;
  for (let f = 0; f < F; f++) {
    if (!track.f0[f]) continue;
    let e = f; while (e < F && track.f0[e]) e++;
    const t0 = Math.max(0, (f - 0.5) * track.hop), t1 = (e - 0.5) * track.hop, mid = (t0 + t1) / 2, T = fs / pitchAt(track, mid);
    // start on the strongest peak near the middle, then walk outwards pulse by pulse
    let s = Math.round(mid * fs), best = -1;
    for (let i = Math.round(mid * fs - T / 2); i <= mid * fs + T / 2; i++) if (Math.abs(y[i] || 0) > best) { best = Math.abs(y[i] || 0); s = i; }
    const marks = [s];
    for (const dir of [1, -1]) {
      let p = s;
      for (;;) {
        const T1 = fs / (pitchAt(track, p / fs) || fs / T), lo = Math.max(2, Math.floor(T1 * 0.82)), hi = Math.ceil(T1 * 1.2), w = Math.round(T1 * 0.55), a = Math.round(p);
        let bc = -2, bl = Math.round(T1); const c = [];
        for (let l = lo - 1; l <= hi + 1; l++) { const v = corr(a, a + dir * l, w) - 0.15 * Math.abs(Math.log2(l / T1)); c.push(v); if (l >= lo && l <= hi && v > bc) { bc = v; bl = l; } }
        const i = bl - lo + 1, d = c[i - 1] - 2 * c[i] + c[i + 1], off = d < 0 ? clamp(0.5 * (c[i - 1] - c[i + 1]) / d, -0.5, 0.5) : 0;
        const q = a + dir * (bl + off) + (p - a);
        if (q / fs > t1 || q / fs < t0 || q < 0 || q >= n) break;
        if (dir > 0) marks.push(q); else marks.unshift(q);
        p = q;
      }
    }
    if (marks.length >= 3) segs.push({ from: t0 * sr, to: Math.min(x.length, t1 * sr), marks: Float64Array.from(marks, m => m * dec) });
    f = e;
  }
  return segs;
}
