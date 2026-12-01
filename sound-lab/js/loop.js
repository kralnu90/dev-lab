// Loops: a small step sequencer. Pure functions (no DOM), so Node can test them.
//
// A loop is { bpm, steps (8 | 16 | 32 sixteenth notes), swing (0..0.6), rows: [{ id, name, src, gainDb,
// pitch (semitones), muted, pattern: [0 | 1 | 2] }] } where 1 = hit, 2 = accent (louder).
// Rendering is seamless: anything that rings past the end of the loop wraps round to the start, and
// effect tails (echo, reverb) are folded round the same way, which is exactly what you hear once the
// loop has been playing for a while.
import { generate } from './generate.js';
import { cleanParams } from './params.js';

export const MAX_ROWS = 8;
export const STEP_OPTIONS = [8, 16, 32];
export const BPM_MIN = 60, BPM_MAX = 200;
export const ACCENT_GAIN = 1.0, HIT_GAIN = 0.6; // an accent is about 4.4 dB louder than a normal hit

const clampN = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);

/** Seconds per step (a sixteenth note). */
export const stepSec = bpm => 60 / bpm / 4;
export const loopSec = loop => loop.steps * stepSec(loop.bpm);

/** Start time of each step in seconds; swing pushes every second step later (up to 60% of a step). */
export function stepTimes(loop) {
  const d = stepSec(loop.bpm);
  return Array.from({ length: loop.steps }, (_, i) => i * d + (i % 2 ? loop.swing * d * 0.6 : 0));
}

/** The source to play for a row, with the row's pitch applied (synths: shift the pitch settings). */
export function pitchedSource(src, semitones) {
  if (!semitones) return src;
  const k = Math.pow(2, semitones / 12);
  if (src.kind === 'synth') {
    const p = { ...src.params, freq: src.params.freq * k };
    if (p.freqEnd != null) p.freqEnd = src.params.freqEnd * k;
    return { ...src, params: cleanParams(p) };
  }
  return { ...src, sample: { ...src.sample, edits: { ...src.sample.edits, pitch: Math.max(-24, Math.min(24, (src.sample.edits.pitch || 0) + semitones)) } } };
}

/**
 * Render a loop to exactly loopSec * sampleRate samples.
 * renderSource(src, sr) → { channels, sampleRate } (from model.js); resample(ch, from, to) for odd rates;
 * post(channels) optional effects; their output (with tails) is folded round the loop point.
 */
export function renderLoop(loop, sampleRate, { renderSource, resample, post } = {}) {
  const N = Math.max(1, Math.round(loopSec(loop) * sampleRate));
  const times = stepTimes(loop);
  const rows = loop.rows.filter(r => !r.muted && r.pattern.some(Boolean));
  const parts = rows.map(r => {
    let a = renderSource(pitchedSource(r.src, r.pitch), sampleRate);
    let ch = a.sampleRate === sampleRate ? a.channels : resample(a.channels, a.sampleRate, sampleRate);
    return { ch, gain: Math.pow(10, (r.gainDb || 0) / 20), pattern: r.pattern };
  });
  const nCh = Math.max(1, ...parts.map(p => p.ch.length));
  const out = Array.from({ length: nCh }, () => new Float32Array(N));
  for (const p of parts) {
    for (let s = 0; s < loop.steps; s++) {
      const v = p.pattern[s];
      if (!v) continue;
      const g = p.gain * (v === 2 ? ACCENT_GAIN : HIT_GAIN);
      const o = Math.round(times[s] * sampleRate);
      for (let c = 0; c < nCh; c++) {
        const src = p.ch[c] || p.ch[0], dst = out[c];
        for (let i = 0; i < src.length; i++) dst[(o + i) % N] += src[i] * g; // wrap the tail round to the start
      }
    }
  }
  if (!post) return out;
  // Echo and reverb are linear, so the loop playing forever = one pass with its whole tail folded round
  // (processing two copies would count the tails twice). Drive has no memory, so it is unaffected.
  return post(out).map(c => {
    const o = new Float32Array(N);
    for (let i = 0; i < c.length; i++) o[i % N] += c[i];
    return o;
  });
}

/* ---------- documents ---------- */

export const emptyPattern = steps => Array(steps).fill(0);

export function newRow(src, { name = 'Row', steps = 16, pattern = null, gainDb = 0, pitch = 0 } = {}) {
  return { id: Math.random().toString(36).slice(2, 10), name: String(name).slice(0, 40), src, gainDb, pitch, muted: false, pattern: fitPattern(pattern || emptyPattern(steps), steps) };
}

/** Lengthen (repeat) or shorten a pattern to `steps`. */
export function fitPattern(p, steps) {
  const src = (p && p.length ? p : [0]).map(v => (v === 2 ? 2 : v ? 1 : 0));
  return Array.from({ length: steps }, (_, i) => (i < src.length ? src[i] : src[i % src.length]));
}

export function setSteps(loop, steps) {
  loop.steps = steps;
  for (const r of loop.rows) r.pattern = fitPattern(r.pattern, steps);
}

export const cycleStep = v => (v === 0 ? 1 : v === 1 ? 2 : 0);

export function cleanLoop(raw, cleanSource) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const steps = STEP_OPTIONS.includes(r.steps) ? r.steps : 16;
  const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, MAX_ROWS).map(row => {
    const src = cleanSource(row && row.src);
    if (!src) return null;
    return { id: row.id || Math.random().toString(36).slice(2, 10), name: String(row.name || 'Row').slice(0, 40), src, gainDb: clampN(row.gainDb, -24, 6, 0), pitch: Math.round(clampN(row.pitch, -24, 24, 0)), muted: !!row.muted, pattern: fitPattern(row.pattern, steps) };
  }).filter(Boolean);
  return { bpm: Math.round(clampN(r.bpm, BPM_MIN, BPM_MAX, 120)), steps, swing: clampN(r.swing, 0, 0.6, 0), rows };
}

/* ---------- starter patterns ---------- */

const P = s => s.replace(/\s/g, '').split('').map(c => (c === 'X' ? 2 : c === 'x' ? 1 : 0));
export const TEMPLATES = [
  { id: 'chip', icon: '👾', label: 'Chiptune beat', bpm: 140, steps: 16, swing: 0,
    rows: [['kick', 'X...x...X...x...'], ['snare', '....X.......X...'], ['hat', 'x.x.x.x.x.x.x.xx'], ['bass', 'x..x..x.x..x..x.', 0], ['coin', '..............x.', 5]] },
  { id: 'four', icon: '💃', label: 'Four on the floor', bpm: 124, steps: 16, swing: 0,
    rows: [['kick', 'X...X...X...X...'], ['clap', '....X.......X...'], ['hat', '..x...x...x...x.'], ['bass', '..x...x...x..xx.', 0]] },
  { id: 'adventure', icon: '🗺️', label: 'Adventure march', bpm: 104, steps: 16, swing: 0.25,
    rows: [['kick', 'X.......x.x.....'], ['tom', '......x.......xx'], ['snare', '....X.......X..x'], ['hat', 'x.xxx.xxx.xxx.xx']] },
  { id: 'ambient', icon: '🌙', label: 'Calm pulse', bpm: 80, steps: 16, swing: 0,
    rows: [['bass', 'X.......x.......', 0], ['blip', 'x...x...x..x.x..', 12], ['hat', '..x...x...x...x.']] },
];

/** A loop from a template, its sounds generated from `seed` (so a template can be re-rolled). */
export function fromTemplate(id, seed = 1, nameOf = c => c) {
  const t = TEMPLATES.find(x => x.id === id) || TEMPLATES[0];
  return {
    bpm: t.bpm, steps: t.steps, swing: t.swing,
    rows: t.rows.map(([cat, pat, pitch = 0], k) => newRow({ kind: 'synth', params: generate(cat, seed * 7919 + k * 104729), category: cat }, { name: nameOf(cat), steps: t.steps, pattern: P(pat), pitch })),
  };
}
