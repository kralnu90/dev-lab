// Sampler: plays Library samples across the keyboard, pitch-shifted from a root note.
// ADSR, loop start/end, one-shot vs sustain, a brightness filter and multi-sample key zones.

import { InstrumentBase, adsr, release } from './base.js';

export const SAMPLER_DEFAULTS = {
  zones: [], // [{ sampleId, root: 60, lo: 0, hi: 127 }]
  ampEnv: { a: 0.003, d: 0.3, s: 1, r: 0.25 },
  mode: 'sustain', // or 'oneshot'
  loop: { on: false, start: 0, end: 0 }, // seconds; end 0 = end of sample
  tune: 0, cutoff: 18000, gain: 0.8, voices: 12,
};

export class Sampler extends InstrumentBase {
  constructor(ctx, dest, params, getBuffer) {
    super(ctx, dest);
    this.getBuffer = getBuffer;
    this.buffers = new Map();
    this.setParams(params);
  }
  setParams(p) { this.p = p; this.maxVoices = p.voices || 12; }
  async prepare() {
    for (const z of this.p.zones) {
      if (z.sampleId && !this.buffers.has(z.sampleId) && this.getBuffer) {
        try { this.buffers.set(z.sampleId, await this.getBuffer(z.sampleId)); } catch (e) { console.warn(e); }
      }
    }
  }
  zoneFor(pitch) {
    const zs = this.p.zones.filter(z => this.buffers.has(z.sampleId));
    return zs.find(z => pitch >= z.lo && pitch <= z.hi) ||
      zs.slice().sort((a, b) => Math.abs(a.root - pitch) - Math.abs(b.root - pitch))[0];
  }

  startVoice(when, pitch, vel, endAt) {
    const p = this.p, ctx = this.ctx;
    const z = this.zoneFor(pitch);
    if (!z) return null;
    const buf = this.buffers.get(z.sampleId);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = Math.pow(2, (pitch - z.root + (p.tune || 0)) / 12);
    src.playbackRate.value = rate;
    const loopOn = p.loop && p.loop.on;
    if (loopOn) {
      src.loop = true;
      src.loopStart = Math.min(p.loop.start || 0, buf.duration - 0.01);
      src.loopEnd = p.loop.end > src.loopStart ? Math.min(p.loop.end, buf.duration) : buf.duration;
    }
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = p.cutoff || 18000; filt.Q.value = 0.7;
    const amp = ctx.createGain();
    src.connect(filt); filt.connect(amp); amp.connect(this.out);
    const peak = (0.2 + 0.8 * vel) * p.gain;
    const env = adsr(amp.gain, when, p.ampEnv, 0, peak);
    src.start(when);
    const natural = loopOn ? Infinity : buf.duration / rate;
    let ended = false, releasedAt = Infinity;
    const v = {
      pitch, alive: t => !ended && t < releasedAt,
      release: t => {
        if (p.mode === 'oneshot' && !loopOn) return; // plays to the end
        releasedAt = t;
        release(amp.gain, env, t, p.ampEnv.r);
        try { src.stop(t + p.ampEnv.r * 1.6 + 0.05); } catch (e) {}
      },
      kill: t => { t = Math.max(t, ctx.currentTime); releasedAt = t; amp.gain.cancelScheduledValues(t); amp.gain.setValueAtTime(env.valueAt(t), t); amp.gain.linearRampToValueAtTime(0, t + 0.008); try { src.stop(t + 0.012); } catch (e) {} },
      onEnd: null,
    };
    if (Number.isFinite(natural)) try { src.stop(when + natural + 0.01); } catch (e) {}
    src.onended = () => { if (ended) return; ended = true; try { amp.disconnect(); } catch (e) {} v.onEnd && v.onEnd(); };
    this._addVoice(v, when);
    if (endAt != null) v.release(endAt);
    return v;
  }
}
