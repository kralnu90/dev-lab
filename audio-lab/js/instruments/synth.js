// Subtractive synth with chiptune mode.
// 2 oscillators (sine/square/saw/triangle/pulse/noise) with octave + detune, mix, filter (LP/HP/BP)
// with its own ADSR and key tracking, amp ADSR, LFO (pitch/filter/amp), glide, poly/mono/legato,
// pulse width and bitcrush for retro sounds.

import { InstrumentBase, adsr, release, noiseBuffers, pulseWave } from './base.js';
import { midiToFreq } from '../util/music.js';

export const SYNTH_DEFAULTS = {
  osc1: { wave: 'saw', octave: 0, detune: 0, pw: 0.5 },
  osc2: { wave: 'square', octave: 0, detune: 7, pw: 0.5 },
  mix: 0.35,
  filter: { type: 'lowpass', cutoff: 2400, q: 2, env: 2, keytrack: 0.5 },
  ampEnv: { a: 0.005, d: 0.25, s: 0.7, r: 0.25 },
  filtEnv: { a: 0.005, d: 0.3, s: 0.3, r: 0.3 },
  lfo: { target: 'off', rate: 5, depth: 0.3, wave: 'sine' },
  glide: 0, voices: 8, mode: 'poly',
  crush: { bits: 0, rate: 1 },
  gain: 0.5,
};

const clampF = f => Math.max(20, Math.min(20000, f));

export class Synth extends InstrumentBase {
  constructor(ctx, dest, params) {
    super(ctx, dest);
    this.mono = null; // the single voice in mono/legato mode
    this.setParams(params);
  }

  setParams(p) {
    this.p = p;
    this.maxVoices = p.mode === 'poly' ? Math.max(1, Math.min(16, p.voices || 8)) : 1;
    this.setCrush(p.crush ? p.crush.bits : 0, p.crush ? p.crush.rate : 1);
  }

  _osc(spec, freq, when) {
    const ctx = this.ctx;
    if (spec.wave === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffers(ctx)[this.p.crush && this.p.crush.bits ? 'lfsr' : 'white'];
      src.loop = true;
      src.start(when, Math.random() * 1.5);
      return { node: src, freqParam: null, detuneParam: src.detune || null };
    }
    const o = ctx.createOscillator();
    if (spec.wave === 'pulse') o.setPeriodicWave(pulseWave(ctx, spec.pw ?? 0.5));
    else o.type = { saw: 'sawtooth', sawtooth: 'sawtooth', square: 'square', triangle: 'triangle', sine: 'sine' }[spec.wave] || 'sawtooth';
    // Set at once as well as at `when`: with only the timed one, browsers start the note at their default 440 Hz for up to 3 ms.
    o.frequency.value = freq * Math.pow(2, spec.octave || 0);
    o.frequency.setValueAtTime(freq * Math.pow(2, spec.octave || 0), when);
    o.detune.setValueAtTime(spec.detune || 0, when);
    o.start(when);
    return { node: o, freqParam: o.frequency, detuneParam: o.detune, mult: Math.pow(2, spec.octave || 0) };
  }

  startVoice(when, pitch, vel, endAt) {
    const p = this.p;
    if (p.mode !== 'poly' && this.mono && this.mono.alive(when)) return this._monoNote(when, pitch, vel, endAt);
    const v = this._makeVoice(when, pitch, vel, p.mode !== 'poly' && this.lastPitch != null ? this.lastPitch : null);
    this._addVoice(v, when);
    if (p.mode !== 'poly') this.mono = v;
    this.lastPitch = pitch;
    if (endAt != null) v.release(endAt);
    return v;
  }

  _monoNote(when, pitch, vel, endAt) {
    const v = this.mono;
    v.glideTo(when, pitch);
    v.unrelease(when);
    if (this.p.mode === 'mono') v.retrigger(when, vel);
    this.lastPitch = pitch;
    if (endAt != null) v.release(endAt);
    return v;
  }

  _makeVoice(when, pitch, vel, fromPitch) {
    const ctx = this.ctx, p = this.p;
    const freq = midiToFreq(pitch);
    const startFreq = fromPitch != null && p.glide > 0 ? midiToFreq(fromPitch) : freq;
    const o1 = this._osc(p.osc1, startFreq, when), o2 = this._osc(p.osc2, startFreq, when);
    const g1 = ctx.createGain(), g2 = ctx.createGain();
    g1.gain.value = 1 - p.mix; g2.gain.value = p.mix;
    const filt = ctx.createBiquadFilter();
    filt.type = p.filter.type || 'lowpass';
    filt.Q.value = p.filter.q;
    const amp = ctx.createGain();
    o1.node.connect(g1); o2.node.connect(g2); g1.connect(filt); g2.connect(filt);
    let last = filt;
    let trem = null;
    if (p.lfo.target === 'amp') { trem = ctx.createGain(); trem.gain.value = 1 - p.lfo.depth * 0.5; filt.connect(trem); last = trem; }
    last.connect(amp); amp.connect(this.out);
    const oscs = [o1, o2];
    if (startFreq !== freq) for (const o of oscs) if (o.freqParam) o.freqParam.setTargetAtTime(freq * o.mult, when, p.glide / 3);

    // envelopes
    const velAmp = (0.25 + 0.75 * vel) * p.gain;
    const kt = Math.pow(freq / 261.63, p.filter.keytrack || 0);
    const base = clampF(p.filter.cutoff * kt);
    const peakF = clampF(base * Math.pow(2, (p.filter.env || 0) * (0.5 + 0.5 * vel)));
    let ampEnv = adsr(amp.gain, when, p.ampEnv, 0, velAmp);
    let filtEnv = adsr(filt.frequency, when, p.filtEnv, base, peakF);

    // LFO
    let lfo = null;
    if (p.lfo.target !== 'off' && p.lfo.depth > 0) {
      lfo = ctx.createOscillator(); lfo.type = p.lfo.wave || 'sine'; lfo.frequency.value = p.lfo.rate;
      const lg = ctx.createGain();
      lfo.connect(lg);
      if (p.lfo.target === 'pitch') { lg.gain.value = p.lfo.depth * 60; for (const o of oscs) if (o.detuneParam) lg.connect(o.detuneParam); }
      else if (p.lfo.target === 'filter') { lg.gain.value = p.lfo.depth * 2400; lg.connect(filt.detune); }
      else if (p.lfo.target === 'amp' && trem) { lg.gain.value = p.lfo.depth * 0.5; lg.connect(trem.gain); }
      lfo.start(when);
    }

    const sources = [o1.node, o2.node].concat(lfo ? [lfo] : []);
    let releasedAt = Infinity, ended = false, rel = null;
    const ampAt = t => rel && t > rel.t ? rel.v * Math.exp(-(t - rel.t) / (Math.max(0.003, p.ampEnv.r) / 4)) : ampEnv.valueAt(t);
    const voice = {
      pitch,
      alive: t => !ended && t < releasedAt,
      release: t => {
        releasedAt = t;
        rel = { t, v: ampEnv.valueAt(t) };
        release(amp.gain, ampEnv, t, p.ampEnv.r);
        release(filt.frequency, filtEnv, t, p.filtEnv.r, base);
        const stopAt = t + Math.max(0.05, p.ampEnv.r * 1.6) + 0.05;
        for (const s of sources) { try { s.stop(stopAt); } catch (e) {} }
      },
      unrelease: t => {
        if (releasedAt === Infinity) return;
        releasedAt = Infinity; rel = null;
        amp.gain.cancelScheduledValues(t); amp.gain.setValueAtTime(ampEnv.sustain, t);
        filt.frequency.cancelScheduledValues(t); filt.frequency.setValueAtTime(filtEnv.sustain, t);
        for (const s of sources) { try { s.stop(t + 3600); } catch (e) {} }
      },
      retrigger: (t, v2) => {
        const va = (0.25 + 0.75 * v2) * p.gain;
        ampEnv = adsr(amp.gain, t, p.ampEnv, ampAt(t), va); rel = null;
        filtEnv = adsr(filt.frequency, t, p.filtEnv, filtEnv.valueAt(t), peakF);
      },
      glideTo: (t, newPitch) => {
        const f = midiToFreq(newPitch);
        for (const o of oscs) if (o.freqParam) {
          o.freqParam.cancelScheduledValues(t);
          if (p.glide > 0) o.freqParam.setTargetAtTime(f * o.mult, t, p.glide / 3);
          else o.freqParam.setValueAtTime(f * o.mult, t);
        }
        voice.pitch = newPitch;
      },
      kill: t => {
        t = Math.max(t, ctx.currentTime);
        releasedAt = Math.min(releasedAt, t);
        amp.gain.cancelScheduledValues(t);
        amp.gain.setValueAtTime(ampAt(t), t);
        amp.gain.linearRampToValueAtTime(0, t + 0.008);
        for (const s of sources) { try { s.stop(t + 0.012); } catch (e) {} }
      },
      onEnd: null,
    };
    o1.node.onended = () => {
      if (ended) return; ended = true;
      try { amp.disconnect(); } catch (e) {}
      if (this.mono === voice) this.mono = null;
      voice.onEnd && voice.onEnd();
    };
    return voice;
  }
}
