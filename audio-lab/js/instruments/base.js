// Shared instrument plumbing: output chain with optional bitcrusher, ADSR helpers, noise buffers,
// voice limit with stealing. Voices are short-lived node groups (Web Audio oscillators can only start once),
// but the instrument keeps a fixed voice budget and steals the oldest voice when it runs out.

import { hasWorklets } from '../engine/mixer.js';

const noiseCache = new WeakMap();
/** 2 s of white noise, and an 8-bit style "periodic" noise (LFSR) for chiptune drums. */
export function noiseBuffers(ctx) {
  let c = noiseCache.get(ctx);
  if (c) return c;
  const n = Math.round(ctx.sampleRate * 2);
  const white = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = white.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) >>> 0; d[i] = (seed / 4294967296) * 2 - 1; }
  const lfsrBuf = ctx.createBuffer(1, n, ctx.sampleRate);
  const e = lfsrBuf.getChannelData(0);
  let reg = 1, hold = 0;
  const period = Math.round(ctx.sampleRate / 22000);
  for (let i = 0; i < n; i++) {
    if (i % period === 0) { const bit = (reg ^ (reg >> 1)) & 1; reg = (reg >> 1) | (bit << 14); hold = (reg & 1) ? 0.8 : -0.8; }
    e[i] = hold;
  }
  c = { white, lfsr: lfsrBuf };
  noiseCache.set(ctx, c);
  return c;
}

const pulseCache = new WeakMap();
/** Pulse wave with a given duty cycle (0.05..0.95) as a PeriodicWave. */
export function pulseWave(ctx, duty) {
  let m = pulseCache.get(ctx);
  if (!m) { m = new Map(); pulseCache.set(ctx, m); }
  const key = Math.round(duty * 100);
  if (m.has(key)) return m.get(key);
  const N = 64, real = new Float32Array(N), imag = new Float32Array(N);
  const d = key / 100;
  for (let n = 1; n < N; n++) real[n] = (2 / (n * Math.PI)) * Math.sin(Math.PI * n * d);
  const w = ctx.createPeriodicWave(real, imag);
  m.set(key, w);
  return w;
}

/**
 * ADSR on an AudioParam, scheduled ahead. Returns an object that can compute its value at any time
 * (needed for clean releases without cancelAndHoldAtTime, which not every browser has).
 */
export function adsr(param, when, { a, d, s }, from, peak, sustainTarget) {
  a = Math.max(0.001, a); d = Math.max(0.005, d);
  const sus = sustainTarget ?? (from + (peak - from) * s);
  param.cancelScheduledValues(when);
  param.setValueAtTime(from, when);
  param.linearRampToValueAtTime(peak, when + a);
  param.setTargetAtTime(sus, when + a, d / 3);
  return {
    valueAt(t) {
      if (t <= when) return from;
      if (t < when + a) return from + (peak - from) * (t - when) / a;
      return sus + (peak - sus) * Math.exp(-(t - when - a) / (d / 3));
    },
    sustain: sus, when, a, d,
  };
}
/** Release an envelope at time t towards `to` over roughly r seconds. */
export function release(param, env, t, r, to = 0) {
  const v = env.valueAt(t);
  param.cancelScheduledValues(t);
  param.setValueAtTime(v, t);
  param.setTargetAtTime(to, t, Math.max(0.003, r) / 4);
}

export class InstrumentBase {
  constructor(ctx, dest) {
    this.ctx = ctx;
    this.dest = dest;
    this.out = ctx.createGain();
    this.crusher = null;
    this.voices = [];      // active voices, oldest first
    this.held = new Map(); // live-played pitch -> voice
    this.maxVoices = 8;
    this.out.connect(dest);
  }

  /** bits 0 = off. rate = sample-hold factor. */
  setCrush(bits, rate = 1) {
    const want = bits > 0 && bits < 16 && hasWorklets(this.ctx);
    if (want && !this.crusher) {
      this.crusher = new AudioWorkletNode(this.ctx, 'kdl-bitcrush', { outputChannelCount: [2] });
      this.out.disconnect(); this.out.connect(this.crusher); this.crusher.connect(this.dest);
    } else if (!want && this.crusher) {
      this.out.disconnect(); this.crusher.disconnect(); this.crusher = null; this.out.connect(this.dest);
    }
    if (this.crusher) {
      this.crusher.parameters.get('bits').value = bits;
      this.crusher.parameters.get('rate').value = Math.max(1, rate);
    }
  }

  _addVoice(v, when) {
    while (this.voices.length >= this.maxVoices) {
      const old = this.voices.shift();
      old.kill(when);
    }
    this.voices.push(v);
    v.onEnd = () => { const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); };
  }

  get voiceCount() { return this.voices.length; }

  /** Live playing (keyboard/MIDI). */
  noteOn(pitch, vel = 0.8, when = this.ctx.currentTime) {
    if (this.held.has(pitch)) this.noteOff(pitch, when);
    const v = this.startVoice(when, pitch, vel, null);
    if (v) this.held.set(pitch, v);
  }
  noteOff(pitch, when = this.ctx.currentTime) {
    const v = this.held.get(pitch);
    if (!v) return;
    this.held.delete(pitch);
    v.release(when);
  }
  /** Sequenced playing: start and end are both known. */
  playNote(when, pitch, vel, dur) { this.startVoice(when, pitch, vel, when + dur); }

  allOff(when = this.ctx.currentTime) {
    this.held.clear();
    for (const v of [...this.voices]) v.kill(when);
    this.voices.length = 0;
  }
  async prepare() {}
  dispose() { this.allOff(); try { this.out.disconnect(); } catch (e) {} if (this.crusher) try { this.crusher.disconnect(); } catch (e) {} }
}
