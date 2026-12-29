// "Fit to my voice": how high and how big is this speaker's voice? From one short recording of normal talking.
//   hz      the middle of their speaking pitch
//   throat  how high the upper resonances (3rd and 4th formant) sit, 1 = a typical man. Those two hardly move with
//           what is being said, so they tell you the size of the throat. Women are mostly 1.05 to 1.13.
// Resonances come from linear prediction (LPC): a short recipe of the mouth's filter, whose roots are the formants.
import { resample, percentile } from './util.js';

const RATE = 10600, ORDER = 11, F3 = 2600, F4 = 3580;
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/** LPC by the autocorrelation method (Levinson-Durbin). Returns [1, a1, …]. */
function lpc(w, order) {
  const r = new Float64Array(order + 1); for (let k = 0; k <= order; k++) for (let i = k; i < w.length; i++) r[k] += w[i] * w[i - k];
  if (r[0] < 1e-12) return null; r[0] *= 1.0001;
  let a = new Float64Array(order + 1), e = r[0]; a[0] = 1;
  for (let i = 1; i <= order; i++) { let k = r[i]; for (let j = 1; j < i; j++) k += a[j] * r[i - j]; k = -k / e; const b = a.slice(); for (let j = 1; j < i; j++) b[j] = a[j] + k * a[i - j]; b[i] = k; a = b; e *= 1 - k * k; }
  return a;
}
/** All roots of the polynomial at once (Durand-Kerner). */
function roots(a) {
  const n = a.length - 1, re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) { re[i] = 0.9 * Math.cos(2 * Math.PI * i / n + 0.4); im[i] = 0.9 * Math.sin(2 * Math.PI * i / n + 0.4); }
  for (let it = 0; it < 60; it++) {
    let move = 0;
    for (let i = 0; i < n; i++) {
      let pr = 1, pi = 0; for (let k = 1; k <= n; k++) { const t = pr * re[i] - pi * im[i] + a[k]; pi = pr * im[i] + pi * re[i]; pr = t; }
      let qr = 1, qi = 0; for (let j = 0; j < n; j++) if (j !== i) { const x = re[i] - re[j], y = im[i] - im[j], t = qr * x - qi * y; qi = qr * y + qi * x; qr = t; }
      const m = qr * qr + qi * qi || 1e-30, dr = (pr * qr + pi * qi) / m, di = (pi * qr - pr * qi) / m; re[i] -= dr; im[i] -= di; move = Math.max(move, Math.abs(dr) + Math.abs(di));
    }
    if (move < 1e-9) break;
  }
  return { re, im };
}

/**
 * @param a analyse() result (shift.js)
 * @returns {{ hz, throat, voiced (seconds of voice heard), ok }} ok = false: too little talking to go by
 */
export function measureVoice(a) {
  const { track, sr } = a, hop = track.hop, f0 = [...track.f0].filter(f => f > 0), voiced = f0.length * hop, hz = median(f0);
  const x = resample(a.x, sr, RATE), n = Math.round(RATE * 0.03), y = new Float32Array(x.length); for (let i = 1; i < x.length; i++) y[i] = x[i] - 0.94 * x[i - 1];
  const win = Float64Array.from({ length: n }, (_, i) => 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (n - 1))), lv = []; const frames = [];
  for (let k = 0; k < track.f0.length; k += 2) { if (!track.f0[k]) continue; const c = Math.round(k * hop * RATE), s = c - (n >> 1); if (s < 0 || s + n > y.length) continue; let e = 0; for (let i = 0; i < n; i++) e += x[s + i] ** 2; frames.push([s, e]); lv.push(e); }
  const loud = percentile(lv, 0.35), f3 = [], f4 = [], skip = Math.max(1, frames.length / 4000); // plenty, however long the recording
  for (let q = 0; q < frames.length; q += skip) {
    const [s, e] = frames[Math.floor(q)]; if (e < loud) continue; const w = new Float64Array(n); for (let i = 0; i < n; i++) w[i] = y[s + i] * win[i];
    const p = lpc(w, ORDER); if (!p) continue; const { re, im } = roots(p), f = [];
    for (let i = 0; i < re.length; i++) if (im[i] > 0) { const fr = Math.atan2(im[i], re[i]) * RATE / (2 * Math.PI), bw = -Math.log(Math.hypot(re[i], im[i])) * RATE / Math.PI; if (fr > 200 && fr < RATE / 2 - 100 && bw < 600) f.push(fr); }
    f.sort((u, v) => u - v); const k3 = f.findIndex(q => q > 2150 && q < 3250), k4 = f.findIndex((q, i) => i > k3 && k3 >= 0 && q > f[k3] + 350 && q < 4600); if (k3 >= 0) f3.push(f[k3]); if (k4 >= 0) f4.push(f[k4]);
  }
  const throat = Math.sqrt((median(f3) || F3) / F3 * (median(f4) || F4) / F4);
  return { hz: Math.round(hz * 10) / 10, throat: Math.round(throat * 1000) / 1000, voiced, ok: voiced > 1.5 && f3.length > 20 && f4.length > 20, f3: median(f3), f4: median(f4) };
}
