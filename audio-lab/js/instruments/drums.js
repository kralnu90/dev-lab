// Drum machine voices, synthesised live: kick, snare, clap, closed/open hat, low/high tom, rim, cymbal.
// Each pad has tune (semitones), decay (×), tone (0..1), level; any pad can play a Library sample instead.
// Kit styles change the synthesis: 'analog' (electronic), 'acoustic' (rock), '8bit', 'orch' (orchestral percussion).

import { InstrumentBase, noiseBuffers } from './base.js';
import { DRUM_PADS, padByNote, emptyPattern } from '../engine/notes.js';

export const DRUM_DEFAULTS = {
  style: 'analog', crush: { bits: 0, rate: 1 }, gain: 0.9, swing: 0,
  pads: Object.fromEntries(DRUM_PADS.map(p => [p.id, { tune: 0, decay: 1, tone: 0.5, level: 1, pan: 0, sampleId: null }])),
};

export class DrumMachine extends InstrumentBase {
  constructor(ctx, dest, params, getBuffer) {
    super(ctx, dest);
    this.getBuffer = getBuffer;
    this.buffers = new Map();
    this.maxVoices = 24;
    this.openHats = new Set();
    this.setParams(params);
  }
  setParams(p) { this.p = p; this.setCrush(p.crush ? p.crush.bits : 0, p.crush ? p.crush.rate : 1); }

  async prepare() {
    for (const pad of Object.values(this.p.pads)) {
      if (pad.sampleId && !this.buffers.has(pad.sampleId) && this.getBuffer) {
        try { this.buffers.set(pad.sampleId, await this.getBuffer(pad.sampleId)); } catch (e) { console.warn(e); }
      }
    }
  }

  /** pitch = GM drum note (36 kick, 38 snare, ...) or a pad index 0..8 from on-screen pads. */
  startVoice(when, pitch, vel) {
    const pad = pitch < DRUM_PADS.length ? DRUM_PADS[pitch] : padByNote(pitch);
    if (!pad) return null;
    const cfg = this.p.pads[pad.id] || DRUM_DEFAULTS.pads[pad.id];
    const ctx = this.ctx;
    const out = ctx.createGain();
    const panner = ctx.createStereoPanner(); panner.pan.value = cfg.pan || 0;
    out.gain.value = cfg.level * (0.2 + 0.8 * vel) * this.p.gain;
    out.connect(panner); panner.connect(this.out);
    if (pad.id === 'hatC' || pad.id === 'hatO') { for (const h of this.openHats) h.kill(when); this.openHats.clear(); }
    const srcs = [];
    const buf = cfg.sampleId && this.buffers.get(cfg.sampleId);
    let len;
    if (buf) {
      const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = Math.pow(2, cfg.tune / 12);
      s.connect(out); s.start(when); srcs.push(s); len = buf.duration / s.playbackRate.value;
    } else {
      len = this._synth(pad.id, cfg, when, out, srcs);
    }
    let ended = false;
    const v = {
      pitch, alive: t => !ended && t < when + len,
      release() {}, // drums are one-shots
      kill: t => { t = Math.max(t, ctx.currentTime); out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(0, t + 0.01); srcs.forEach(s => { try { s.stop(t + 0.015); } catch (e) {} }); },
      onEnd: null,
    };
    srcs[0].onended = () => { if (ended) return; ended = true; try { panner.disconnect(); } catch (e) {} this.openHats.delete(v); v.onEnd && v.onEnd(); };
    srcs.forEach(s => { try { s.stop(when + len + 0.05); } catch (e) {} });
    this._addVoice(v, when);
    if (pad.id === 'hatO') this.openHats.add(v);
    return v;
  }
  noteOff() {} // one-shots ignore note-off
  playNote(when, pitch, vel) { this.startVoice(when, pitch, vel); }

  _synth(id, c, t, out, srcs) {
    const ctx = this.ctx, st = this.p.style, tune = Math.pow(2, c.tune / 12), dec = Math.max(0.1, c.decay), tone = c.tone;
    const nb = noiseBuffers(ctx);
    const noise = (filterType, freq, q, a, d, gain = 1, which = st === '8bit' ? 'lfsr' : 'white') => {
      const s = ctx.createBufferSource(); s.buffer = nb[which]; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + a); g.gain.setTargetAtTime(0, t + a, d / 4);
      s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); srcs.push(s);
      return a + d * 1.4;
    };
    const tonal = (type, f0, f1, pitchTime, d, gain = 1) => {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + pitchTime);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.002); g.gain.setTargetAtTime(0, t + 0.002, d / 4);
      o.connect(g); g.connect(out); o.start(t); srcs.push(o);
      return d * 1.4;
    };
    const sq = st === '8bit' ? 'square' : null;
    switch (id) {
      case 'kick': {
        const f = (st === 'orch' ? 70 : 48) * tune, d = (st === 'orch' ? 1.4 : st === 'acoustic' ? 0.35 : 0.5) * dec;
        let l = tonal(sq ? 'triangle' : 'sine', f * (2 + tone * 4), f, st === 'orch' ? 0.25 : 0.05 + 0.05 * (1 - tone), d, 1);
        if (st !== 'orch') noise('highpass', 2000 + tone * 4000, 0.7, 0.001, 0.015, 0.5 * tone + 0.1);
        if (st === 'acoustic') noise('lowpass', 900, 1, 0.002, 0.09 * dec, 0.4);
        return l;
      }
      case 'snare': {
        const d = (st === 'orch' ? 0.45 : st === 'acoustic' ? 0.28 : 0.2) * dec;
        tonal(sq || 'triangle', 220 * tune, 170 * tune, 0.04, d * 0.5, st === 'orch' ? 0.25 : 0.6);
        return noise('highpass', 1200 + tone * 4000, 0.8, 0.001, d, st === 'orch' ? 1 : 0.85);
      }
      case 'clap': {
        if (st === 'orch') return tonal('sine', 950 * tune, 900 * tune, 0.01, 0.08 * dec, 1); // woodblock-ish
        let l = 0;
        for (const [k, dt] of [[0, 0], [1, 0.011], [2, 0.022]]) {
          const s = ctx.createBufferSource(); s.buffer = nb.white;
          const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = (1000 + tone * 1000) * tune; f.Q.value = 1.4;
          const g = ctx.createGain(); const tt = t + dt;
          g.gain.setValueAtTime(0, t); g.gain.setValueAtTime(0.9, tt); g.gain.setTargetAtTime(0, tt, k === 2 ? 0.05 * dec : 0.006);
          s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); srcs.push(s);
          l = Math.max(l, dt + (k === 2 ? 0.3 * dec : 0.04));
        }
        return l;
      }
      case 'hatC':
        if (st === 'orch') return tonal('sine', 2600 * tune, 2600 * tune, 0.01, 1.2 * dec, 0.5); // triangle (the instrument)
        return noise('highpass', (6000 + tone * 4000) * tune, 0.9, 0.001, 0.05 * dec, 0.9);
      case 'hatO':
        if (st === 'orch') return noise('bandpass', 5000 * tune, 1.2, 0.03, 0.18 * dec, 0.8); // shaker
        return noise('highpass', (6000 + tone * 4000) * tune, 0.9, 0.001, 0.38 * dec, 0.8);
      case 'tomL': case 'tomH': {
        const base = (id === 'tomL' ? 95 : 165) * tune * (st === 'orch' ? 0.8 : 1);
        const l = tonal(sq || 'sine', base * (1.6 + tone), base, 0.08, (st === 'orch' ? 0.9 : 0.45) * dec, 1);
        noise('lowpass', 1500, 1, 0.001, 0.03, 0.2);
        return l;
      }
      case 'rim':
        if (st === 'orch') return tonal('sine', 1700 * tune, 1650 * tune, 0.01, 0.05 * dec, 0.9); // claves
        tonal(sq || 'triangle', 1700 * tune, 1600 * tune, 0.005, 0.03 * dec, 0.6);
        return tonal('square', 480 * tune, 450 * tune, 0.005, 0.04 * dec, 0.25);
      case 'cymbal': {
        const d = (st === 'orch' ? 3 : 1.6) * dec;
        noise('highpass', (4500 + tone * 3000) * tune, 0.7, 0.002, d, 0.7);
        return noise('bandpass', 8500 * tune, 0.8, 0.002, d * 0.8, 0.35);
      }
    }
    return 0.1;
  }
}

/** A new drum track instrument with patterns A–D. */
export function newDrumInstrument(kit) {
  return {
    kind: 'drums', preset: kit ? kit.name : 'Electronic kit',
    params: JSON.parse(JSON.stringify(kit ? kit.params : DRUM_DEFAULTS)), macros: {},
    swing: 0,
    patterns: { A: emptyPattern(16), B: emptyPattern(16), C: emptyPattern(16), D: emptyPattern(16) },
  };
}
