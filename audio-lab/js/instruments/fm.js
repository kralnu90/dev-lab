// 2-operator FM synth: a modulator oscillator wobbles the pitch of a carrier oscillator very fast,
// which creates bright, clangy overtones. Great for bells, electric pianos, mallets and metallic sounds.
// The "index" (how hard the modulator pushes) has its own envelope, so a sound can start bright and mellow out.

import { InstrumentBase, adsr, release } from './base.js';
import { midiToFreq } from '../util/music.js';

export const FM_DEFAULTS = {
  carrier: { ratio: 1, wave: 'sine', detune: 0 },
  mod: { ratio: 2, wave: 'sine', fixed: 0 },  // fixed > 0 = modulator at a fixed frequency (Hz), for clangs
  index: 3,                                     // modulation depth (peak)
  indexEnv: { a: 0.002, d: 0.6, s: 0.2, r: 0.4 },
  velIndex: 0.6,                                // how much harder playing brightens the sound (0..1)
  ampEnv: { a: 0.002, d: 1.2, s: 0.3, r: 0.6 },
  tone: 12000,                                  // low-pass after the carrier (Hz)
  vibrato: { rate: 5, depth: 0 },               // depth in cents
  voices: 8, mode: 'poly', gain: 0.45,
};

const W = { sine: 'sine', triangle: 'triangle', square: 'square', saw: 'sawtooth' };

export class FMSynth extends InstrumentBase {
  constructor(ctx, dest, params) { super(ctx, dest); this.setParams(params); }

  setParams(p) {
    this.p = p;
    this.maxVoices = p.mode === 'poly' ? Math.max(1, Math.min(16, p.voices || 8)) : 1;
    this.tone = this.tone || this.ctx.createBiquadFilter();
    this.tone.type = 'lowpass'; this.tone.Q.value = 0.5;
    this.tone.frequency.value = Math.max(200, Math.min(20000, p.tone || 12000));
    if (!this._wired) { this.toneIn = this.tone; this.tone.connect(this.out); this._wired = true; }
  }

  startVoice(when, pitch, vel, endAt) {
    const ctx = this.ctx, p = this.p;
    const f = midiToFreq(pitch);
    const car = ctx.createOscillator(), mod = ctx.createOscillator(), modGain = ctx.createGain(), amp = ctx.createGain();
    car.type = W[p.carrier.wave] || 'sine'; mod.type = W[p.mod.wave] || 'sine';
    const cf = f * (p.carrier.ratio || 1);
    const mf = p.mod.fixed > 0 ? p.mod.fixed : f * (p.mod.ratio || 1);
    car.frequency.value = cf; mod.frequency.value = mf; // at once too, or the first 3 ms play at the browser's default 440 Hz
    car.frequency.setValueAtTime(cf, when); car.detune.setValueAtTime(p.carrier.detune || 0, when);
    mod.frequency.setValueAtTime(mf, when);
    mod.connect(modGain); modGain.connect(car.frequency);
    car.connect(amp); amp.connect(this.toneIn);
    // index → frequency deviation in Hz (deviation = index × modulator frequency)
    const idx = Math.max(0, p.index) * (1 - p.velIndex + p.velIndex * vel) * mf;
    const idxEnv = adsr(modGain.gain, when, p.indexEnv, 0, idx);
    const ampEnv = adsr(amp.gain, when, p.ampEnv, 0, (0.25 + 0.75 * vel) * p.gain);
    let lfo = null;
    if (p.vibrato && p.vibrato.depth > 0) {
      lfo = ctx.createOscillator(); const lg = ctx.createGain();
      lfo.frequency.value = p.vibrato.rate; lg.gain.value = p.vibrato.depth;
      lfo.connect(lg); lg.connect(car.detune); lg.connect(mod.detune);
      lfo.start(when);
    }
    car.start(when); mod.start(when);
    const sources = [car, mod].concat(lfo ? [lfo] : []);
    let ended = false, releasedAt = Infinity, rel = null;
    const ampAt = t => rel && t > rel.t ? rel.v * Math.exp(-(t - rel.t) / (Math.max(0.003, p.ampEnv.r) / 4)) : ampEnv.valueAt(t);
    const voice = {
      pitch,
      alive: t => !ended && t < releasedAt,
      release: t => {
        releasedAt = t; rel = { t, v: ampEnv.valueAt(t) };
        release(amp.gain, ampEnv, t, p.ampEnv.r);
        release(modGain.gain, idxEnv, t, p.indexEnv.r);
        const stopAt = t + Math.max(0.05, p.ampEnv.r * 1.6) + 0.05;
        for (const s of sources) { try { s.stop(stopAt); } catch (e) {} }
      },
      kill: t => {
        t = Math.max(t, ctx.currentTime);
        releasedAt = Math.min(releasedAt, t);
        amp.gain.cancelScheduledValues(t); amp.gain.setValueAtTime(ampAt(t), t); amp.gain.linearRampToValueAtTime(0, t + 0.008);
        for (const s of sources) { try { s.stop(t + 0.012); } catch (e) {} }
      },
      onEnd: null,
    };
    car.onended = () => {
      if (ended) return; ended = true;
      try { amp.disconnect(); modGain.disconnect(); } catch (e) {}
      voice.onEnd && voice.onEnd();
    };
    this._addVoice(voice, when);
    if (endAt != null) voice.release(endAt);
    return voice;
  }

  dispose() { super.dispose(); try { this.tone.disconnect(); } catch (e) {} }
}
