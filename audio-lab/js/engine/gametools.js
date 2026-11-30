// Game audio tools: SFX variation generator and ambience builder.
// The planning parts (which pitch/volume/filter each variation gets, where each one-shot lands)
// are pure and seeded, so they are unit-tested and the same settings always give the same result.

import { resample } from '../util/compress.js';

export function rng(seed) { // mulberry32
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- variation generator ---------- */

/**
 * Plan N variations. Pitches are spread evenly across the range (then shuffled and jittered) so no two
 * come out nearly the same. opts: { pitch: semitones ±, volume: dB ±, filter: 0..1, seed }.
 * Returns [{ pitch, gainDb, filter: { type: 'lowpass'|'highpass'|null, freq } }].
 */
export function planVariations(n, { pitch = 2, volume = 3, filter = 0.4, seed = 1 } = {}) {
  const r = rng(seed);
  const slots = Array.from({ length: n }, (_, i) => n === 1 ? 0 : -1 + 2 * i / (n - 1));
  for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  return slots.map(s => {
    const jitter = n > 1 ? (r() - 0.5) * (2 / (n - 1)) * 0.6 : (r() - 0.5);
    const p = +((Math.max(-1, Math.min(1, s + jitter))) * pitch).toFixed(2);
    const g = +((r() * 2 - 1) * volume).toFixed(2);
    let f = { type: null, freq: 0 };
    if (filter > 0) {
      const tone = (r() * 2 - 1) * filter;
      if (tone < -0.05) f = { type: 'lowpass', freq: Math.round(20000 * Math.pow(2, tone * 5)) };
      else if (tone > 0.05) f = { type: 'highpass', freq: Math.round(20 * Math.pow(2, tone * 5)) };
    }
    return { pitch: p, gainDb: g, filter: f };
  });
}

/** Render one variation of a sound offline. src: { channels, sampleRate }. Returns { channels, sampleRate }. */
export async function renderVariation(src, v) {
  const rate = Math.pow(2, v.pitch / 12), sr = src.sampleRate, nCh = src.channels.length;
  const len = Math.max(1, Math.ceil(src.channels[0].length / rate));
  const ctx = new OfflineAudioContext(nCh, len, sr);
  const b = ctx.createBuffer(nCh, src.channels[0].length, sr);
  src.channels.forEach((c, i) => b.copyToChannel(c, i));
  const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = Math.pow(10, v.gainDb / 20);
  let last = s;
  if (v.filter && v.filter.type) { const f = ctx.createBiquadFilter(); f.type = v.filter.type; f.frequency.value = v.filter.freq; f.Q.value = 0.707; s.connect(f); last = f; }
  last.connect(g); g.connect(ctx.destination); s.start();
  const out = await ctx.startRendering();
  const channels = Array.from({ length: nCh }, (_, c) => out.getChannelData(c).slice());
  let pk = 0; for (const c of channels) for (let i = 0; i < c.length; i++) pk = Math.max(pk, Math.abs(c[i]));
  if (pk > 0.98) { const k = 0.98 / pk; for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= k; }
  return { channels, sampleRate: sr };
}

/* ---------- ambience builder ---------- */

/**
 * Where to put the one-shots. layers: [{ density (hits per minute), volume: [minDb, maxDb], pan (0..1 spread),
 * pitch (semitones ±), duration (sec), minGap (sec) }]. Times wrap round the loop length, so a hit near the end
 * that rings past it continues at the start: the bed loops seamlessly.
 * Returns [{ layer, time, gainDb, pan, rate }] sorted by time.
 */
export function planAmbience(lengthSec, layers, seed = 1) {
  const r = rng(seed), out = [];
  layers.forEach((L, li) => {
    if (!(L.density > 0)) return;
    const mean = 60 / L.density, minGap = Math.max(0.05, L.minGap ?? Math.min(mean * 0.3, Math.max(0.2, (L.duration || 0.5) * 0.5)));
    let t = r() * mean;
    while (t < lengthSec) {
      const [lo, hi] = L.volume || [-12, -4];
      out.push({ layer: li, time: +t.toFixed(4), gainDb: +(lo + r() * (hi - lo)).toFixed(2), pan: +((r() * 2 - 1) * (L.pan ?? 0.6)).toFixed(3), rate: +Math.pow(2, ((r() * 2 - 1) * (L.pitch ?? 1)) / 12).toFixed(4) });
      t += minGap + -Math.log(1 - r() * 0.999) * Math.max(0.01, mean - minGap); // random (Poisson-like) gaps
    }
  });
  return out.sort((a, b) => a.time - b.time);
}

/** Loop length that fits the base bed a whole number of times (seamless if the bed itself loops cleanly). */
export function fitLength(wantSec, baseSec) {
  if (!(baseSec > 0)) return wantSec;
  return baseSec * Math.max(1, Math.round(wantSec / baseSec));
}

/**
 * Render an ambience bed. base: { channels, sampleRate } | null (looped underneath), shots: [{ channels, sampleRate }]
 * (one per layer), events from planAmbience. Output is exactly lengthSec long and loops seamlessly.
 */
export async function renderAmbience({ base, baseGainDb = 0, shots, events, lengthSec, sampleRate = 44100, fitted = true }) {
  const L = Math.round(lengthSec * sampleRate);
  const tail = Math.round(Math.max(0.1, ...shots.map(s => s ? s.channels[0].length / s.sampleRate : 0)) * 1.1 * sampleRate);
  const ctx = new OfflineAudioContext(2, L + tail, sampleRate);
  const bufs = shots.map(s => { if (!s) return null; const b = ctx.createBuffer(s.channels.length, s.channels[0].length, s.sampleRate); s.channels.forEach((c, i) => b.copyToChannel(c, i)); return b; });
  for (const ev of events) {
    const b = bufs[ev.layer]; if (!b) continue;
    const src = ctx.createBufferSource(); src.buffer = b; src.playbackRate.value = ev.rate;
    const g = ctx.createGain(); g.gain.value = Math.pow(10, ev.gainDb / 20);
    const p = ctx.createStereoPanner(); p.pan.value = ev.pan;
    src.connect(g); g.connect(p); p.connect(ctx.destination); src.start(ev.time);
  }
  const r = await ctx.startRendering();
  const out = [0, 1].map(c => { const o = new Float32Array(L), d = r.getChannelData(c); o.set(d.subarray(0, L)); for (let i = L; i < d.length; i++) o[(i - L) % L] += d[i]; return o; });
  if (base) {
    const bg = Math.pow(10, baseGainDb / 20);
    let bc = base.channels.map(c => resample(c, base.sampleRate, sampleRate));
    if (bc.length === 1) bc = [bc[0], bc[0]];
    const bl = bc[0].length, X = fitted ? 0 : Math.min(Math.round(0.75 * sampleRate), Math.floor(L / 3));
    for (let c = 0; c < 2; c++) {
      const src = bc[c], o = out[c];
      for (let i = 0; i < L; i++) o[i] += src[i % bl] * bg;
      // not a whole number of repeats: crossfade what would come next into the start so the seam is smooth
      for (let i = 0; i < X; i++) { const w = Math.sin((i / X) * Math.PI / 2) ** 2; o[i] += (src[(L + i) % bl] * (1 - w) - src[i % bl] * (1 - w)) * bg; }
    }
  }
  let pk = 0; for (const c of out) for (let i = 0; i < L; i++) pk = Math.max(pk, Math.abs(c[i]));
  if (pk > 0.89) { const k = 0.89 / pk; for (const c of out) for (let i = 0; i < L; i++) c[i] *= k; }
  return { channels: out, sampleRate, peak: Math.min(pk, 0.89) };
}
