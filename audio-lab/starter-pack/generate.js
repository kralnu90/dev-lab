// Kralnu Audio Lab starter pack — every sound is synthesised from scratch by this file.
// Licence: CC0 / "Kralnu original (generated)". No recordings or third-party audio involved.
// Pure JS DSP: runs in the browser (first launch) and in Node (tests). Deterministic (seeded noise).

export const SR = 44100;

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const N = sec => Math.round(sec * SR);
const TAU = Math.PI * 2;
const midi = n => 440 * Math.pow(2, (n - 69) / 12);

/** RBJ biquad with per-call coefficient update (cheap enough for offline generation). */
class Biquad {
  constructor(type = 'lowpass', freq = 1000, q = 0.707) { this.type = type; this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(freq, q); }
  set(freq, q = this.q) {
    this.q = q;
    const w = TAU * Math.min(freq, SR * 0.45) / SR, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q);
    let b0, b1, b2, a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
    if (this.type === 'lowpass') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
    else if (this.type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; } // bandpass (0 dB peak)
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

function normalize(chans, peakDb = -1) {
  let pk = 0; for (const c of chans) for (const v of c) pk = Math.max(pk, Math.abs(v));
  if (pk < 1e-9) return chans;
  const g = Math.pow(10, peakDb / 20) / pk;
  for (const c of chans) for (let i = 0; i < c.length; i++) c[i] *= g;
  return chans;
}
function fadeEdges(c, inSec = 0.002, outSec = 0.01) {
  const a = N(inSec), b = N(outSec);
  for (let i = 0; i < a && i < c.length; i++) c[i] *= i / a;
  for (let i = 0; i < b && i < c.length; i++) c[c.length - 1 - i] *= i / b;
  return c;
}
/** Make a seamless loop of length L from a render of length L+X by folding the extra onto the start. */
function foldLoop(c, L) { const out = c.slice(0, L); for (let i = L; i < c.length; i++) out[(i - L) % L] += c[i]; return out; }
/** Equal-power crossfade loop for noise beds: render L+X, blend the end into the start. */
function crossfadeLoop(c, L) {
  const X = c.length - L, out = c.slice(0, L);
  for (let i = 0; i < X; i++) { const t = i / X; out[i] = c[i] * Math.sin(t * Math.PI / 2) + c[L + i] * Math.cos(t * Math.PI / 2); }
  return out;
}
const mix = (dst, src, at, gain = 1) => { for (let i = 0; i < src.length && at + i < dst.length; i++) if (at + i >= 0) dst[at + i] += src[i] * gain; };

/* ---------------- drums ---------------- */
function kick(seed = 1) {
  const len = N(0.55), o = new Float32Array(len); let ph = 0; const r = rng(seed);
  for (let i = 0; i < len; i++) {
    const t = i / SR, f = 45 + 110 * Math.exp(-t * 28);
    ph += TAU * f / SR;
    o[i] = Math.sin(ph) * Math.exp(-t * 6.5) + (r() * 2 - 1) * Math.exp(-t * 250) * 0.35;
  }
  return fadeEdges(o, 0.0005);
}
function snare(seed = 2) {
  const len = N(0.32), o = new Float32Array(len), r = rng(seed), hp = new Biquad('highpass', 1200, 0.7);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const tone = (Math.sin(TAU * 185 * t) * 0.6 + Math.sin(TAU * 330 * t) * 0.3) * Math.exp(-t * 30);
    o[i] = tone + hp.run(r() * 2 - 1) * Math.exp(-t * 16) * 0.9;
  }
  return fadeEdges(o, 0.0005);
}
function clap(seed = 3) {
  const len = N(0.4), o = new Float32Array(len), r = rng(seed), bp = new Biquad('bandpass', 1300, 1.2);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let env = Math.exp(-t * 14) * 0.8;
    for (const d of [0, 0.011, 0.022]) if (t >= d) env = Math.max(env, Math.exp(-(t - d) * 180));
    o[i] = bp.run(r() * 2 - 1) * env;
  }
  return fadeEdges(o, 0.0005);
}
function hat(open, seed = 4) {
  const dec = open ? 0.42 : 0.07, len = N(open ? 0.6 : 0.12), o = new Float32Array(len), r = rng(seed);
  const hp = new Biquad('highpass', 7000, 0.8), hp2 = new Biquad('highpass', 7000, 0.8);
  const fs = [205.3, 304.4, 369.6, 522.7, 540, 800].map(f => f * 2.2);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let metal = 0; for (const f of fs) metal += Math.sign(Math.sin(TAU * f * t));
    o[i] = hp2.run(hp.run(metal * 0.12 + (r() * 2 - 1) * 0.6)) * Math.exp(-t * (open ? 1 / dec * 2.2 : 1 / dec * 3));
  }
  return fadeEdges(o, 0.0003);
}
function tom(base, seed = 5) {
  const len = N(0.5), o = new Float32Array(len), r = rng(seed); let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR, f = base * (1 + 0.5 * Math.exp(-t * 20));
    ph += TAU * f / SR;
    o[i] = Math.sin(ph) * Math.exp(-t * 7) + (r() * 2 - 1) * Math.exp(-t * 120) * 0.15;
  }
  return fadeEdges(o, 0.0005);
}
function rim() {
  const len = N(0.08), o = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / SR; o[i] = (Math.sin(TAU * 1700 * t) * 0.6 + Math.asin(Math.sin(TAU * 520 * t)) * 0.5) * Math.exp(-t * 70); }
  return fadeEdges(o, 0.0003);
}
function crash(seed = 6) {
  const len = N(2.4), o = new Float32Array(len), r = rng(seed), hp = new Biquad('highpass', 4500, 0.7), bp = new Biquad('bandpass', 9000, 0.6);
  const fs = [312, 437, 563, 694, 829, 1031, 1187];
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let metal = 0; for (const f of fs) metal += Math.sign(Math.sin(TAU * f * 3.1 * t));
    const n = r() * 2 - 1;
    o[i] = (hp.run(metal * 0.1 + n * 0.7) + bp.run(n) * 0.4) * (Math.exp(-t * 1.9) * (1 - Math.exp(-t * 400)));
  }
  return fadeEdges(o, 0.0005, 0.2);
}

/* ---------------- FX ---------------- */
function riser(seed = 7) {
  const len = N(4), o = new Float32Array(len), r = rng(seed), bp = new Biquad('bandpass', 300, 2); let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR, k = t / 4;
    if (i % 32 === 0) bp.set(300 * Math.pow(20, k), 2.5);
    const f = 110 * Math.pow(8, k); ph += TAU * f / SR;
    const saw = 2 * (ph / TAU - Math.floor(ph / TAU + 0.5));
    o[i] = (bp.run(r() * 2 - 1) * 1.4 + saw * 0.18) * Math.pow(k, 1.6);
  }
  return fadeEdges(o, 0.01, 0.005);
}
function impact(seed = 8) {
  const len = N(2.5), o = new Float32Array(len), r = rng(seed), lp = new Biquad('lowpass', 900, 0.8); let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR, f = 30 + 60 * Math.exp(-t * 6); ph += TAU * f / SR;
    if (i % 64 === 0) lp.set(200 + 3000 * Math.exp(-t * 8), 0.8);
    o[i] = Math.tanh(Math.sin(ph) * 1.6) * Math.exp(-t * 1.6) + lp.run(r() * 2 - 1) * Math.exp(-t * 5) * 0.8;
  }
  return fadeEdges(o, 0.0005, 0.2);
}
function downlifter(seed = 9) {
  const len = N(2), o = new Float32Array(len), r = rng(seed), lp = new Biquad('lowpass', 8000, 1.5); let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR, k = t / 2;
    if (i % 32 === 0) lp.set(8000 * Math.pow(0.02, k), 1.5);
    const f = 900 * Math.pow(0.08, k); ph += TAU * f / SR;
    o[i] = (lp.run(r() * 2 - 1) + Math.sin(ph) * 0.4) * Math.pow(1 - k, 1.3);
  }
  return fadeEdges(o, 0.002, 0.05);
}
function coin() {
  const len = N(0.45), o = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR, f = t < 0.07 ? midi(83) : midi(88);
    const sq = (t * f) % 1 < 0.5 ? 1 : -1;
    o[i] = sq * 0.5 * (t < 0.07 ? 1 : Math.exp(-(t - 0.07) * 7));
  }
  return fadeEdges(o, 0.001, 0.02);
}
function uiClick() {
  const len = N(0.05), o = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / SR; o[i] = Math.sin(TAU * 2400 * t) * Math.exp(-t * 160) + Math.sin(TAU * 800 * t) * Math.exp(-t * 90) * 0.5; }
  return fadeEdges(o, 0.0002);
}

/* ---------------- loops (120 BPM) ---------------- */
const BPM = 120, BEAT = 60 / BPM, STEP = BEAT / 4;

function drumLoop() {
  const L = N(8 * BEAT), o = new Float32Array(L + N(1));
  const K = kick(11), S = snare(12), H = hat(false, 13), OH = hat(true, 14);
  for (let s = 0; s < 32; s++) {
    const at = N(s * STEP);
    if ([0, 6, 8, 16, 22, 26].includes(s)) mix(o, K, at, 0.95);
    if (s % 8 === 4) mix(o, S, at, 0.8);
    if (s % 2 === 0 && s !== 14 && s !== 30) mix(o, H, at, s % 4 === 0 ? 0.35 : 0.22);
    if (s === 14 || s === 30) mix(o, OH, at, 0.3);
  }
  return foldLoop(o, L);
}
function saw(ph) { return 2 * (ph - Math.floor(ph + 0.5)); }
function bassLoop() {
  const L = N(8 * BEAT), o = new Float32Array(L + N(0.5));
  const notes = [[0, 33, 3], [3, 33, 1], [4, 45, 2], [6, 33, 2], [8, 29, 3], [11, 29, 1], [12, 41, 2], [14, 31, 2],
    [16, 36, 3], [19, 36, 1], [20, 48, 2], [22, 36, 2], [24, 31, 3], [27, 31, 1], [28, 43, 2], [30, 33, 2]];
  for (const [step, note, lenSteps] of notes) {
    const dur = lenSteps * STEP, n = N(dur + 0.05), f = midi(note), lp = new Biquad('lowpass', 2000, 4);
    const v = new Float32Array(n); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; ph += f / SR;
      if (i % 16 === 0) lp.set(180 + 1800 * Math.exp(-t * 18), 3);
      const env = t < dur ? 1 - Math.exp(-t * 600) : Math.exp(-(t - dur) * 120);
      v[i] = lp.run(saw(ph) * 0.7 + saw(ph * 1.005) * 0.3) * env;
    }
    mix(o, v, N(step * STEP), 0.8);
  }
  return foldLoop(o, L);
}
function padLoop() {
  const L = N(16 * BEAT), X = N(1.5), chords = [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]];
  const out = [new Float32Array(L + X), new Float32Array(L + X)];
  chords.forEach((ch, ci) => {
    const dur = 4 * BEAT, n = N(dur + 1.4), at = N(ci * dur);
    for (const [side, det] of [[0, -1], [1, 1]]) {
      const lp = new Biquad('lowpass', 1400, 0.9), v = new Float32Array(n);
      const phs = ch.flatMap(() => [Math.random() * 0, 0.33, 0.66]);
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        const env = t < dur ? Math.min(1, t / 0.6) : Math.exp(-(t - dur) * 3.2);
        let s = 0;
        ch.forEach((note, k) => {
          const f = midi(note) * Math.pow(2, det * (k + 1) * 0.07 / 12);
          s += saw(t * f + phs[k]) * 0.33 + saw(t * f * 1.003 + 0.25) * 0.2;
        });
        if (i % 64 === 0) lp.set(900 + 500 * Math.sin(TAU * t / 4 + side), 0.9);
        v[i] = lp.run(s) * env;
      }
      mix(out[side], v, at, 0.5);
    }
  });
  return out.map(c => foldLoop(c, L));
}
function arpLoop() {
  const L = N(8 * BEAT), o = new Float32Array(L + N(0.6));
  const seq = [69, 72, 76, 72, 65, 69, 72, 69, 67, 72, 76, 72, 67, 71, 74, 71];
  for (let s = 0; s < 32; s++) {
    const note = seq[s % 16] + (s >= 16 ? 0 : 0), f = midi(note), n = N(0.5), v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const sq = (t * f) % 1 < 0.25 ? 1 : -1;
      v[i] = (sq * 0.5 + Math.sin(TAU * f * t) * 0.5) * Math.exp(-t * 11) * (1 - Math.exp(-t * 2000));
    }
    mix(o, v, N(s * STEP), s % 4 === 0 ? 0.55 : 0.4);
  }
  // simple 3/16 echo for space
  const d = N(3 * STEP); for (let i = d; i < o.length; i++) o[i] += o[i - d] * 0.3;
  return foldLoop(o, L);
}

/* ---------------- ambience beds (seamless) ---------------- */
function windBed(seed = 21) {
  const L = N(8), X = N(1.5), r = rng(seed);
  return [0, 1].map(side => {
    const o = new Float32Array(L + X), lp = new Biquad('lowpass', 500, 1.5), bp = new Biquad('bandpass', 700, 3);
    for (let i = 0; i < o.length; i++) {
      const t = i / SR;
      const gust = 0.55 + 0.3 * Math.sin(TAU * t / 8 + side * 1.3) + 0.15 * Math.sin(TAU * t / 2.7 + side);
      if (i % 64 === 0) { lp.set(300 + 700 * gust, 1.2); bp.set(500 + 900 * gust, 4); }
      const n = r() * 2 - 1;
      o[i] = (lp.run(n) * 0.9 + bp.run(n) * 0.6) * gust;
    }
    return crossfadeLoop(o, L);
  });
}
function caveBed(seed = 31) {
  const L = N(8), X = N(1.5), r = rng(seed);
  const out = [0, 1].map(side => {
    const o = new Float32Array(L + X), lp = new Biquad('lowpass', 120, 0.9);
    for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] = lp.run(r() * 2 - 1) * (1.8 + 0.4 * Math.sin(TAU * t / 8 + side)); }
    return o;
  });
  // drips with a falling pitch and a cave echo
  const drips = [[0.7, 1900], [2.3, 1500], [3.1, 2300], [4.9, 1700], [6.2, 2100], [7.4, 1600]];
  drips.forEach(([at, f0], k) => {
    const n = N(0.25), v = new Float32Array(n); let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / SR, f = f0 * (1 + 0.8 * Math.exp(-t * 40)); ph += TAU * f / SR; v[i] = Math.sin(ph) * Math.exp(-t * 30) * 0.35; }
    for (let e = 0; e < 5; e++) {
      const side = (k + e) % 2;
      mix(out[side], v, N(at + e * 0.19), Math.pow(0.45, e));
    }
  });
  return out.map(c => crossfadeLoop(c, L));
}

/* ---------------- ambience one-shots (for the ambience builder) ---------------- */
function birdChirp(seed = 41) {
  const r = rng(seed), out = new Float32Array(N(1.1));
  let t0 = 0.02;
  const syll = 3 + Math.floor(r() * 3);
  for (let k = 0; k < syll; k++) {
    const len = 0.05 + r() * 0.07, f0 = 2800 + r() * 1800, f1 = f0 * (0.6 + r() * 0.9), n = N(len);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const x = i / n, f = f0 + (f1 - f0) * x + 300 * Math.sin(TAU * 38 * x);
      ph += TAU * f / SR;
      const e = Math.sin(Math.PI * x) ** 2;
      const j = N(t0) + i; if (j < out.length) out[j] += Math.sin(ph) * e * 0.6 + Math.sin(ph * 2) * e * 0.08;
    }
    t0 += len + 0.03 + r() * 0.08;
  }
  return out;
}
function waterDrip(seed = 43) {
  const r = rng(seed), out = new Float32Array(N(0.6)), f0 = 1100 + r() * 500;
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, f = f0 * (1 + 1.4 * Math.exp(-t * 55));
    ph += TAU * f / SR;
    out[i] = Math.sin(ph) * Math.exp(-t * 22) * (1 - Math.exp(-t * 900)) * 0.7;
  }
  const lp = new Biquad('lowpass', 5000, 0.7);
  for (let i = 0; i < out.length; i++) out[i] = lp.run(out[i]);
  return out;
}
function distantThunder(seed = 47) {
  const r = rng(seed), L = N(5);
  return [0, 1].map(side => {
    const o = new Float32Array(L), lp = new Biquad('lowpass', 180, 0.8), lp2 = new Biquad('lowpass', 420, 0.6);
    for (let i = 0; i < L; i++) {
      const t = i / SR;
      const env = (1 - Math.exp(-t * 6)) * Math.exp(-t * 0.9) * (1 + 0.6 * Math.sin(TAU * 1.3 * t + side) * Math.exp(-t));
      const crack = t < 0.6 ? lp2.run(r() * 2 - 1) * Math.exp(-t * 9) * 1.5 : 0;
      o[i] = (lp.run(r() * 2 - 1) * 3 * env + crack) * 0.7;
    }
    return o;
  });
}
function woodCreak(seed = 53) {
  const r = rng(seed), L = N(0.9), out = new Float32Array(L), bp = new Biquad('bandpass', 900, 6);
  let ph = 0, f = 140;
  for (let i = 0; i < L; i++) {
    const t = i / SR, x = t / 0.9;
    f += (r() - 0.5) * 6; f = Math.max(80, Math.min(260, f));
    ph += f / SR;
    const pulse = (ph % 1) < 0.08 ? 1 : 0;
    out[i] = bp.run(pulse * (0.7 + r() * 0.6)) * Math.sin(Math.PI * x) ** 0.7 * 3;
  }
  return out;
}

/* ---------------- catalogue ---------------- */
// Each entry: id, name, tags, bpm (if a loop), loop (seamless), since (starter pack version that added it), make() → Float32Array | Float32Array[]
export const STARTER_VERSION = 2;
export const CATALOGUE = [
  { id: 'kick', name: 'Kick', tags: ['drums', 'kick', 'one-shot'], make: () => kick() },
  { id: 'snare', name: 'Snare', tags: ['drums', 'snare', 'one-shot'], make: () => snare() },
  { id: 'clap', name: 'Clap', tags: ['drums', 'clap', 'one-shot'], make: () => clap() },
  { id: 'hat-closed', name: 'Hi-hat closed', tags: ['drums', 'hat', 'one-shot'], make: () => hat(false) },
  { id: 'hat-open', name: 'Hi-hat open', tags: ['drums', 'hat', 'one-shot'], make: () => hat(true) },
  { id: 'tom-low', name: 'Tom low', tags: ['drums', 'tom', 'one-shot'], make: () => tom(95) },
  { id: 'tom-high', name: 'Tom high', tags: ['drums', 'tom', 'one-shot'], make: () => tom(170, 15) },
  { id: 'rim', name: 'Rimshot', tags: ['drums', 'rim', 'one-shot'], make: () => rim() },
  { id: 'crash', name: 'Crash cymbal', tags: ['drums', 'cymbal', 'one-shot'], make: () => crash() },
  { id: 'riser', name: 'Riser (4 s)', tags: ['fx', 'transition'], make: () => riser() },
  { id: 'impact', name: 'Impact boom', tags: ['fx', 'cinematic', 'one-shot'], make: () => impact() },
  { id: 'downlifter', name: 'Downlifter', tags: ['fx', 'transition'], make: () => downlifter() },
  { id: 'coin', name: 'Coin pickup', tags: ['fx', 'chiptune', 'ui', 'one-shot'], make: () => coin() },
  { id: 'ui-click', name: 'UI click', tags: ['ui', 'one-shot'], make: () => uiClick() },
  { id: 'drum-loop-120', name: 'Drum loop 120', tags: ['loop', 'drums'], bpm: 120, loop: true, make: () => drumLoop() },
  { id: 'bass-loop-120', name: 'Bass loop 120 (A minor)', tags: ['loop', 'bass'], bpm: 120, loop: true, make: () => bassLoop() },
  { id: 'pad-loop-120', name: 'Pad loop 120 (Am F C G)', tags: ['loop', 'pad', 'chords'], bpm: 120, loop: true, make: () => padLoop() },
  { id: 'arp-loop-120', name: 'Chip arp loop 120', tags: ['loop', 'chiptune', 'melody'], bpm: 120, loop: true, make: () => arpLoop() },
  { id: 'wind-bed', name: 'Wind ambience bed', tags: ['ambience', 'loop', 'outdoor'], loop: true, make: () => windBed() },
  { id: 'cave-bed', name: 'Cave drips ambience bed', tags: ['ambience', 'loop', 'dungeon'], loop: true, make: () => caveBed() },
  { id: 'bird-chirp', name: 'Bird chirp', tags: ['fx', 'nature', 'one-shot'], since: 2, make: () => birdChirp() },
  { id: 'water-drip', name: 'Water drip', tags: ['fx', 'nature', 'dungeon', 'one-shot'], since: 2, make: () => waterDrip() },
  { id: 'thunder', name: 'Distant thunder', tags: ['fx', 'nature', 'weather', 'one-shot'], since: 2, make: () => distantThunder() },
  { id: 'creak', name: 'Wood creak', tags: ['fx', 'foley', 'one-shot'], since: 2, make: () => woodCreak() },
];

export const STARTER_LICENCE = {
  source: 'Audio Lab starter pack', author: 'Kralnu Games', licence: 'Kralnu original (generated)',
  url: '', notes: 'Synthesised from scratch by Audio Lab (starter-pack/generate.js). CC0: use freely, no credit needed.',
};

/** Render one catalogue entry → { channels: Float32Array[], sampleRate } normalised to -1 dBFS. */
export function renderStarter(entry) {
  const r = entry.make();
  const channels = Array.isArray(r) ? r : [r];
  normalize(channels, entry.tags.includes('ambience') ? -3 : -1);
  return { channels, sampleRate: SR };
}
