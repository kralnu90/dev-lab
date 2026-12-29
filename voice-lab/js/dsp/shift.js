// The heart of Voice Lab: pitch, voice size (formants) and speed, each on its own.
//
// Speech is rebuilt one vocal-cord pulse at a time (pitch-synchronous overlap-add, "TD-PSOLA"):
//   · each pulse is cut out as a small windowed piece ("grain"), two pulses long;
//   · PITCH  = how close together the pieces are put back (closer = higher). The pieces aren't stretched, so
//     the mouth sound stays the same: no chipmunk.
//   · SIZE   = each piece is squeezed or stretched a little in place. That moves the resonances of the mouth and
//     throat (the formants) up or down, while the spacing (the pitch) stays put.
//   · SPEED  = pulses are repeated or skipped, so there are more or fewer of them at the same spacing.
// Sounds with no pulse (s, f, t, breaths) are passed through as they are, so consonants stay crisp; for SIZE their
// spectrum's outline is shifted with a gentle time-varying filter, and for SPEED they are overlap-added.
import { fft, sincTable, readAt, prng, clamp } from './util.js';
import { trackPitch, pitchMarks } from './pitch.js';

/** Everything about a recording that doesn't depend on the sliders. Slow part: do it once per take. */
export function analyse(x, sr) {
  const track = trackPitch(x, sr);
  return { x, sr, track, segs: pitchMarks(x, sr, track), median: track.median };
}

/* ---------- moving the formants of unvoiced sounds: shift the outline (envelope) of the spectrum ---------- */

const envCache = new WeakMap();
/**
 * x with its spectral outline scaled by `size` (1.2 = 20% higher), fine detail and timing untouched. `segs` = voiced
 * stretches: the middle of those is skipped, as nothing reads it (much quicker, same result everywhere else).
 */
export function warpEnvelope(x, sr, size, segs = []) {
  if (Math.abs(size - 1) < 1e-3) return x;
  let byX = envCache.get(x); if (!byX) envCache.set(x, byX = new Map());
  const key = size.toFixed(3); if (byX.has(key)) return byX.get(key);
  const N = 1024, H = N / 4, K = N / 2, lifter = Math.round(sr * 0.0011), n = x.length, out = new Float32Array(n + N);
  const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const re = new Float64Array(N), im = new Float64Array(N), cr = new Float64Array(N), ci = new Float64Array(N), g = new Float64Array(K + 1);
  let q0 = 0;
  for (let s = -N + H; s < n; s += H) {
    while (q0 < segs.length && segs[q0].to < s) q0++;
    if (q0 < segs.length && s > segs[q0].from + N && s + 2 * N < segs[q0].to) continue;
    let e = 0;
    for (let i = 0; i < N; i++) { const p = s + i, v = p >= 0 && p < n ? x[p] * win[i] : 0; re[i] = v; im[i] = 0; e += v * v; }
    if (e < 1e-12) continue;
    fft(re, im);
    for (let k = 0; k < N; k++) { cr[k] = Math.log(Math.hypot(re[k], im[k]) + 1e-7); ci[k] = 0; }
    fft(cr, ci, true); // cepstrum: keep only the slow part, which is the outline
    for (let q = 1; q < N; q++) { const d = Math.min(q, N - q); cr[q] *= d <= lifter ? 0.5 + 0.5 * Math.cos(Math.PI * d / (lifter + 1)) : 0; ci[q] = 0; }
    fft(cr, ci);
    let before = 0, after = 0;
    for (let k = 0; k <= K; k++) {
      const p = k / size, i = Math.floor(p), want = p >= K ? cr[K] - 6 * (p / K - 1) * 10 : cr[i] + (cr[Math.min(K, i + 1)] - cr[i]) * (p - i);
      g[k] = Math.exp(clamp(want - cr[k], -3.5, 2.8));
      const m = re[k] * re[k] + im[k] * im[k]; before += m; after += m * g[k] * g[k];
    }
    const lv = Math.sqrt(before / Math.max(1e-20, after)); // same loudness as it went in
    for (let k = 0; k <= K; k++) { const v = g[k] * lv; re[k] *= v; im[k] *= v; if (k && k < K) { re[N - k] *= v; im[N - k] *= v; } }
    fft(re, im, true);
    for (let i = 0; i < N; i++) { const p = s + i; if (p >= 0) out[p] += re[i] * win[i] * 0.5; }
  }
  const y = out.subarray(0, n); byX.set(key, y); if (byX.size > 2) byX.delete(byX.keys().next().value); // two: the voice and its shadow
  return y;
}

/* ---------- the resynthesis ---------- */

/**
 * @param a  analyse() result
 * @param {object} o
 *   semitones   pitch change
 *   size        formant scale, 1 = unchanged, 1.18 = 18% higher (a smaller voice)
 *   tempo       1 = unchanged, 0.9 = slower
 *   melody      how much the pitch moves around its middle: 1 = as spoken, 0 = flat (robot)
 *   rough       0..1 uneven pulses (creak and growl)
 *   from, to    the part of the recording to use (samples)
 * @returns {Float32Array}
 */
export function resynth(a, { semitones = 0, size = 1, tempo = 1, melody = 1, rough = 0, from = 0, to = a.x.length } = {}) {
  const { x, sr, segs, median } = a, n = to - from, outLen = Math.max(1, Math.round(n / tempo));
  if (Math.abs(semitones) < 1e-3 && Math.abs(size - 1) < 1e-3 && Math.abs(tempo - 1) < 1e-3 && Math.abs(melody - 1) < 1e-3 && rough < 1e-3) return x.slice(from, to);
  const ratio = Math.pow(2, semitones / 12), uv = warpEnvelope(x, sr, size, segs);
  const rnd = prng(0x4b524953), step = sr * 0.005;
  const vTab = sincTable(size > 1 ? 0.97 / size : 0.97, 12), uTab = sincTable(1, 12);

  // Where each piece goes: { u: place in the output, s: place in the recording, h: natural half-width (0 = unvoiced), g: gain }
  const G = [];
  let u = 0, si = 0, mi = 0, k = 0;
  while (u < outLen + step) {
    const s = from + u * tempo;
    while (si < segs.length && s > segs[si].to) { si++; mi = 0; }
    const seg = si < segs.length && s >= segs[si].from ? segs[si] : null;
    if (!seg) {
      // stop exactly at the start of the next voiced stretch, so the join is clean
      const next = si < segs.length ? (segs[si].from - from) / tempo : Infinity;
      G.push({ u, s, h: 0, g: 1 });
      u = u + step * 1.5 > next && next > u + 1 ? next : u + step;
      continue;
    }
    const m = seg.marks;
    while (mi + 1 < m.length && Math.abs(m[mi + 1] - s) <= Math.abs(m[mi] - s)) mi++;
    const T = mi === 0 ? m[1] - m[0] : mi === m.length - 1 ? m[mi] - m[mi - 1] : (m[mi + 1] - m[mi - 1]) / 2; // samples per pulse here
    const f = sr / T, want = ratio * median * Math.pow(f / median, melody);
    let P = sr / clamp(want, 25, 1200), g = 1;
    if (rough > 0) { // growl: every other pulse weaker and late (a sub-octave), and no two quite alike
      const odd = k & 1, r = rnd() * 2 - 1, q = rnd();
      P *= 1 + (odd ? 0.16 : -0.16) * rough * rough + 0.1 * rough * r;
      g = 1 - (odd ? 0.55 * rough : 0) - 0.3 * rough * q;
    }
    G.push({ u, s: m[mi], h: T / size, g });
    k++; u += Math.max(8, P);
  }

  const out = new Float32Array(outLen), sum = new Float32Array(outLen);
  for (let i = 0; i < G.length; i++) {
    const c = G[i], voiced = c.h > 0, L = G[i - 1], R = G[i + 1];
    const half = q => !q ? step : voiced && q.h > 0 ? c.h : Math.abs(q.u - c.u);
    const hl = Math.max(4, half(L)), hr = Math.max(4, half(R));
    const n0 = Math.max(0, Math.ceil(c.u - hl)), n1 = Math.min(outLen - 1, Math.floor(c.u + hr));
    const src = voiced ? x : uv, rate = voiced ? size : 1, tab = voiced ? vTab : uTab;
    const whole = !voiced && tempo === 1; // nothing to move: copy samples exactly
    for (let q = n0; q <= n1; q++) {
      const d = q - c.u, w = 0.5 + 0.5 * Math.cos(Math.PI * d / (d < 0 ? hl : hr));
      if (w <= 0) continue;
      out[q] += w * c.g * (whole ? src[from + q] || 0 : readAt(src, c.s + d * rate, tab));
      sum[q] += w;
    }
  }
  for (let q = 0; q < outLen; q++) if (sum[q] > 1) out[q] /= sum[q];
  return out;
}
