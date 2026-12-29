// Everything after the voice itself: cleaning up, tone, character effects, room, loudness and the safety limiter.
// Every function works on the lab's standard speech level (LEVEL below), so a quiet take and a loud take get the
// same treatment. Blocks return the array they were given unless they say otherwise.
import { biquad, filter, dbToGain, levels, peak, prng, rms, clamp } from './util.js';
import { measureLoudness } from '../../../audio-lab/js/util/loudness.js';

export const LEVEL = -20;          // dBFS: speech sits here while it is being worked on
export const TARGET_LUFS = -16;    // finished dialogue
export const CEILING_DB = -1.02;   // a hair under −1 dBFS, so rounding to 16 bits can't go over it

const coef = (ms, sr) => 1 - Math.exp(-1 / (ms * 0.001 * sr));

/** Noise gate that opens early and closes late: 24 dB down between words, never a hard cut. */
export function gate(x, sr, threshDb) {
  const { hop, rms: lv } = levels(x, sr, 0.012, 0.0025), n = lv.length, thr = dbToGain(threshDb);
  const want = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = lv[i] / thr; want[i] = r >= 1 ? 1 : Math.max(0.063, r * r); }
  const ahead = Math.round(0.02 / 0.0025), hold = Math.round(0.12 / 0.0025), g = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = 0; for (let k = Math.max(0, i - hold); k <= Math.min(n - 1, i + ahead); k++) if (want[k] > m) m = want[k]; g[i] = m; }
  for (let i = 1; i < n; i++) if (g[i] < g[i - 1]) g[i] = Math.max(g[i], g[i - 1] * 0.95); // slow close
  let c = g[0]; const k = coef(4, sr);
  for (let i = 0; i < x.length; i++) { c += (g[Math.min(n - 1, (i / hop) | 0)] - c) * k; x[i] *= c; }
  return x;
}

/** Turns down only the hiss of s, sh and t, and only when it sticks out over the rest of the voice. */
export function deEss(x, sr, amount) {
  if (amount <= 0) return x;
  const hi = filter(Float32Array.from(x), biquad('highpass', sr, 5200), biquad('highpass', sr, 5200));
  const at = coef(1.5, sr), rel = coef(45, sr), thr = dbToGain(LEVEL - 4 - amount * 0.1), slope = 0.35 + amount * 0.0045;
  let e = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(hi[i]); e += (a - e) * (a > e ? at : rel);
    if (e > thr) x[i] -= hi[i] * (1 - Math.pow(thr / e, slope));
  }
  return x;
}

/** Levels the performance: soft-knee compressor. amount 0..1. */
export function compress(x, sr, amount, { attack = 6, release = 110 } = {}) {
  if (amount <= 0) return x;
  const thr = LEVEL - 2 - 10 * amount, slope = 1 - 1 / (1.5 + 3.5 * amount), knee = 8, at = coef(attack, sr), rel = coef(release, sr), det = coef(3, sr);
  let p = 0, gr = 0;
  for (let i = 0; i < x.length; i++) {
    p += (x[i] * x[i] - p) * det;
    const over = 10 * Math.log10(p + 1e-12) - thr;
    const want = over <= -knee / 2 ? 0 : over >= knee / 2 ? over * slope : slope * (over + knee / 2) ** 2 / (2 * knee);
    gr += (want - gr) * (want > gr ? at : rel);
    x[i] *= Math.pow(10, -gr / 20);
  }
  return x;
}

/** Bass, mid and treble (Warmth and Brightness are the friendly versions of bass and treble). */
export function tone(x, sr, v) {
  const bass = v.bass + v.warmth * 0.9, treble = v.treble + v.brightness * 0.8, f = [];
  if (bass) f.push(biquad('lowshelf', sr, 220, { gain: bass }));
  if (v.mid) f.push(biquad('peaking', sr, 1800, { q: 0.7, gain: v.mid }));
  if (treble) f.push(biquad('highshelf', sr, 4500, { gain: treble }));
  if (v.nasal) { // a honk near 1 kHz and a hollow either side of it
    const a = v.nasal / 100;
    f.push(biquad('peaking', sr, 1050, { q: 1.6, gain: 11 * a }), biquad('peaking', sr, 420, { q: 1.1, gain: -8 * a }), biquad('peaking', sr, 2700, { q: 2, gain: 4 * a }));
  }
  return f.length ? filter(x, ...f) : x;
}

/** Breath: noise that follows the voice closely, so it breathes with the words and vanishes in the gaps. */
export function air(x, sr, amount) {
  if (amount <= 0) return x;
  const rnd = prng(0x41495221), n = x.length, noise = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = rnd() * 2 - 1;
  filter(noise, biquad('highpass', sr, 1700), biquad('peaking', sr, 4200, { q: 0.6, gain: 5 }), biquad('lowpass', sr, 9500));
  const body = filter(Float32Array.from(x), biquad('lowpass', sr, 3000)), at = coef(1.2, sr), rel = coef(9, sr), g = 0.75 * amount ** 1.4;
  let e = 0;
  for (let i = 0; i < n; i++) { const a = Math.abs(body[i]); e += (a - e) * (a > e ? at : rel); x[i] = x[i] * (1 - 0.12 * amount) + noise[i] * e * g; }
  return x;
}

/** Grit: the uneven pulses come from the resynthesis; this adds the rasp on top. */
export function grit(x, sr, amount) {
  if (amount <= 0) return x;
  const drive = 2 + 16 * amount * amount, mix = 0.75 * amount, wet = Float32Array.from(x), ref = dbToGain(LEVEL + 3);
  filter(wet, biquad('highpass', sr, 120));
  for (let i = 0; i < wet.length; i++) { const d = wet[i] / ref * drive * 0.5; wet[i] = (Math.tanh(d + 0.25) - 0.2449) * ref * 0.8; }
  filter(wet, biquad('highpass', sr, 90), biquad('lowpass', sr, 5200));
  for (let i = 0; i < x.length; i++) x[i] = x[i] * (1 - mix) + wet[i] * mix;
  return x;
}

/** Metal voice: ring modulation plus a short tuned echo (the "inside a tin" sound). */
export function robot(x, sr, amount) {
  if (amount <= 0) return x;
  const w = 2 * Math.PI * 62 / sr, D = Math.round(sr * 0.0075), line = new Float32Array(D), a = Math.min(1, amount);
  for (let i = 0; i < x.length; i++) {
    const s = Math.sin(w * i), ring = x[i] * (s + 0.35 * Math.sin(3 * w * i)) * 1.25, d = line[i % D];
    line[i % D] = x[i] + d * 0.55 * a;
    x[i] = x[i] * (1 - 0.72 * a) + ring * 0.62 * a + d * 0.5 * a;
  }
  return x;
}

/** Walkie-talkie: the band narrows as you turn it up, then it's squashed and slightly broken. */
export function radio(x, sr, amount) {
  if (amount <= 0) return x;
  const lo = 30 * Math.pow(420 / 30, amount), hi = Math.min(sr * 0.45, 16000 * Math.pow(2900 / 16000, amount));
  const band = () => [biquad('highpass', sr, lo, { q: 0.8 }), biquad('highpass', sr, lo), biquad('lowpass', sr, hi, { q: 0.9 }), biquad('lowpass', sr, hi)];
  filter(x, ...band(), biquad('peaking', sr, 1700, { q: 0.9, gain: 5 * amount }));
  compress(x, sr, 0.9 * amount, { attack: 2, release: 60 });
  const g = dbToGain(-LEVEL - 4) * (0.6 + 1.6 * amount), inv = 1 / g;
  for (let i = 0; i < x.length; i++) x[i] = x[i] * (1 - amount) + Math.tanh(x[i] * g) * inv * 1.6 * amount;
  return filter(x, biquad('lowpass', sr, hi * 1.15));
}

/** Two slowly drifting copies. In stereo they sit left and right. Returns new channels. */
export function chorus(chans, sr, amount) {
  if (amount <= 0) return chans;
  const n = chans[0].length, dry = 1 - 0.25 * amount, wet = 0.75 * amount;
  const voice = (x, base, depth, hz, ph) => {
    const o = new Float32Array(n), w = 2 * Math.PI * hz / sr;
    for (let i = 0; i < n; i++) { const p = i - sr * (base + depth * Math.sin(w * i + ph)), k = Math.floor(p), f = p - k; o[i] = k >= 1 && k + 1 < n ? x[k] + (x[k + 1] - x[k]) * f : 0; }
    return o;
  };
  const a = voice(chans[0], 0.017, 0.0032, 0.61, 0), b = voice(chans[chans.length - 1], 0.026, 0.0041, 0.43, 2);
  return chans.map((c, ch) => { const o = new Float32Array(n), st = chans.length > 1; for (let i = 0; i < n; i++) o[i] = c[i] * dry + (st ? (ch ? b[i] : a[i]) : (a[i] + b[i]) * 0.6) * wet; return o; });
}

/** Repeats, each a little darker. Returns new, longer channels. */
export function echo(chans, sr, amount, ms) {
  if (amount <= 0) return chans;
  const D = Math.round(sr * ms / 1000), fb = 0.25 + 0.35 * amount, wet = 0.65 * amount ** 1.2, times = Math.ceil(Math.log(0.004) / Math.log(fb)), n = chans[0].length + Math.min(D * times, sr * 4);
  return chans.map(c => {
    const o = new Float32Array(n), line = new Float32Array(D), lp = coef(0.06, sr); let z = 0;
    for (let i = 0; i < n; i++) { const d = line[i % D], x = i < c.length ? c[i] : 0; z += (d - z) * lp; line[i % D] = x + z * fb; o[i] = x + z * wet; }
    return o;
  });
}

const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], PASSES = [556, 441, 341, 225];
/** Room (Schroeder/Moorer, the classic "Freeverb" layout written from scratch). size 0 = inside a helmet, 1 = cathedral. */
export function reverb(chans, sr, amount, size) {
  if (amount <= 0) return chans;
  const scale = (0.16 + 1.25 * size) * sr / 44100, rt = 0.18 + 3.4 * size ** 1.6, wet = 0.9 * amount ** 1.35, dry = 1 - 0.35 * amount;
  const pre = Math.round(sr * (0.002 + 0.028 * size)), n = chans[0].length + Math.round(sr * Math.min(4, rt * 0.9)) + pre, damp = 0.12 + 0.3 * size;
  return chans.map((c, ch) => {
    const inp = filter(Float32Array.from(c), biquad('highpass', sr, 160)), o = new Float32Array(n), spread = ch * 23;
    for (const base of COMBS) {
      const D = Math.max(8, Math.round((base + spread) * scale)), line = new Float32Array(D), fb = Math.pow(10, -3 * D / sr / rt); let z = 0;
      for (let i = 0, p = 0; i < n; i++) { const d = line[p], q = i - pre; z = d * (1 - damp) + z * damp; if (z < 1e-15 && z > -1e-15) z = 0; line[p] = (q >= 0 && q < inp.length ? inp[q] : 0) + z * fb; o[i] += d; if (++p === D) p = 0; }
    }
    for (const base of PASSES) {
      const D = Math.max(4, Math.round((base + spread) * Math.min(scale, 1.2 * sr / 44100))), line = new Float32Array(D);
      for (let i = 0, p = 0; i < n; i++) { const d = line[p], v = o[i]; o[i] = d - v; line[p] = v + d * 0.5; if (++p === D) p = 0; }
    }
    const g = wet * 0.16 * (1 - 0.35 * size);
    for (let i = 0; i < n; i++) o[i] = o[i] * g + (i < c.length ? c[i] * dry : 0);
    return o;
  });
}

/** Fade the voice in and out (ms). At least a few ms always, so a cut never clicks. */
export function fades(x, sr, inMs, outMs) {
  const a = Math.min(x.length >> 1, Math.round(sr * Math.max(3, inMs) / 1000)), b = Math.min(x.length >> 1, Math.round(sr * Math.max(5, outMs) / 1000));
  for (let i = 0; i < a; i++) x[i] *= Math.sin(i / a * Math.PI / 2) ** 2;
  for (let i = 0; i < b; i++) x[x.length - 1 - i] *= Math.sin(i / b * Math.PI / 2) ** 2;
  return x;
}

/** Look-ahead limiter: smooth gain, and no sample ever above the ceiling. */
export function limit(chans, sr, ceilingDb = CEILING_DB) {
  const c = dbToGain(ceilingDb), n = chans[0].length, L = Math.max(2, Math.round(sr * 0.004));
  let hot = false; for (const x of chans) if (peak(x) > c) hot = true;
  if (!hot) return chans;
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) { let p = 0; for (const x of chans) { const a = Math.abs(x[i]); if (a > p) p = a; } need[i] = p > c ? c / p : 1; }
  // smallest gain needed over the next L samples (sliding minimum), slow recovery, then averaged over L: smooth and early
  const dq = new Int32Array(n); let h = 0, t = 0, g = 1; const rel = coef(80, sr), m = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    while (j < Math.min(n, i + L)) { while (t > h && need[dq[t - 1]] >= need[j]) t--; dq[t++] = j++; }
    while (dq[h] < i) h++;
    const v = need[dq[h]]; g = v < g ? v : g + (v - g) * rel; m[i] = g;
  }
  let s = L; // running average of the last L values (1 before the start)
  for (let i = 0; i < n; i++) { s += m[i] - (i >= L ? m[i - L] : 1); const k = Math.min(1, s / L); for (const x of chans) x[i] = clamp(x[i] * k, -c, c); }
  return chans;
}

const mono = chans => { if (chans.length === 1) return chans[0]; const o = new Float32Array(chans[0].length); for (const c of chans) for (let i = 0; i < o.length; i++) o[i] += c[i] / chans.length; return o; };
/** Integrated loudness in LUFS (ITU-R BS.1770, shared with Audio Lab), measured on the mono mix. Very short clips use plain RMS. */
export function loudnessOf(chans, sr) {
  const x = mono(chans), l = measureLoudness([x], sr).integrated;
  if (Number.isFinite(l)) return l;
  const r = rms(x); return r > 3e-4 ? 20 * Math.log10(r) - 0.7 : -Infinity;
}

/** The last stage. Loudness match (or plain gain), then the limiter. Returns { channels, gainDb }. */
export function finish(chans, sr, { normalize, volume = 0, gainDb = 0 }) {
  const target = TARGET_LUFS + volume, at = db => { const g = dbToGain(db); return limit(chans.map(c => { const o = new Float32Array(c.length); for (let i = 0; i < c.length; i++) o[i] = c[i] * g; return o; }), sr); };
  if (!normalize) return { channels: at(gainDb + volume), gainDb: gainDb + volume };
  const l = loudnessOf(chans, sr);
  if (!Number.isFinite(l)) return { channels: at(0), gainDb: 0 };
  let db = clamp(target - l, -60, 50), out = at(db);
  const miss = target - loudnessOf(out, sr); // the limiter shaved some off: make up what it can
  if (miss > 0.3) { db += Math.min(4, miss * 1.2); out = at(db); }
  return { channels: out, gainDb: db };
}
