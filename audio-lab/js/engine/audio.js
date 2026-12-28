// The live audio engine: one AudioContext, the mix graph, sample buffer cache,
// preview player and monitor volume. The AudioContext is created/resumed on the first user gesture.

import { MixGraph, loadWorklets } from './mixer.js';
import { db } from '../storage/db.js';
import { InstrumentHost } from './instruments-host.js';
import { automatedKeys } from './automation.js';

const listeners = new Set();

export const engine = {
  ctx: null,
  graph: null,
  instruments: null, // InstrumentHost
  monitor: null,      // master monitoring volume (Settings) - does NOT affect exports
  metroGain: null,
  previewGain: null,
  worklet: false,
  ready: null,
  buffers: new Map(), // key -> Promise<AudioBuffer>
  preview: null,
  beforeRender: null, // async (project) => void: anything that has to be ready before an offline render (blocks)

  get state() { return this.ctx ? this.ctx.state : 'none'; },
  onState(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  /** Create the context (once). Safe to call many times. */
  init() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('This browser does not support Web Audio.');
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.worklet = await loadWorklets(ctx);
      this.graph = new MixGraph(ctx, { worklet: this.worklet, meters: true });
      this.monitor = ctx.createGain();
      this.phone = makePhoneSpeaker(ctx);
      this.graph.output.connect(this.phone.input);
      this.phone.output.connect(this.monitor);
      this.monitor.connect(ctx.destination);
      this.metroGain = ctx.createGain();
      this.metroGain.connect(ctx.destination);
      this.previewGain = ctx.createGain();
      this.previewGain.connect(ctx.destination);
      this.instruments = new InstrumentHost(ctx, this.graph, id => this.getBuffer(id));
      ctx.onstatechange = () => listeners.forEach(f => f(ctx.state));
      listeners.forEach(f => f(ctx.state));
      return ctx;
    })();
    this.ready.catch(() => { this.ready = null; });
    return this.ready;
  },

  /** Bring mixer, effects and instruments in line with the project (automation-aware). */
  syncProject(project, immediate = false) {
    if (!this.graph) return;
    this.graph.sync(project, immediate, automatedKeys(project));
    this.instruments.sync(project);
  },

  /** Call from a user gesture (tap/click/key). */
  async unlock() {
    await this.init();
    if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch (e) {} }
    return this.ctx.state === 'running';
  },

  /** "Phone speaker" check: hear the mix through a small-speaker simulation (monitoring only, never exported). */
  phoneSpeaker: false,
  setPhoneSpeaker(on) {
    this.phoneSpeaker = !!on;
    if (this.phone) this.phone.set(this.phoneSpeaker);
    listeners.forEach(f => f(this.ctx ? this.ctx.state : 'none'));
  },

  setVolumes({ master = 1, metronome = 0.7, preview = 0.8 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.monitor.gain.setTargetAtTime(master, t, 0.02);
    this.metroGain.gain.setTargetAtTime(metronome, t, 0.02);
    this.previewGain.gain.setTargetAtTime(preview, t, 0.02);
  },

  /** Decoded AudioBuffer for a sample id (cached). reverse=true gives a reversed copy. */
  getBuffer(sampleId, reverse = false) {
    const key = sampleId + (reverse ? '|rev' : '');
    if (this.buffers.has(key)) return this.buffers.get(key);
    let p;
    if (reverse) {
      p = this.getBuffer(sampleId).then(b => {
        const r = new AudioBuffer({ length: b.length, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
        for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c).slice(); d.reverse(); r.copyToChannel(d, c); }
        return r;
      });
    } else {
      p = (async () => {
        await this.init();
        const rec = await db.get('samples', sampleId);
        if (!rec) throw new Error('Sample missing: ' + sampleId);
        const ab = await rec.blob.arrayBuffer();
        return await decode(this.ctx, ab);
      })();
    }
    this.buffers.set(key, p);
    p.then(b => this.resolved.set(key, b), () => this.buffers.delete(key));
    return p;
  },
  resolved: new Map(), // key -> AudioBuffer, for synchronous use by the scheduler

  /** Store a buffer we already have (e.g. just decoded during import). */
  cacheBuffer(sampleId, buffer) { this.buffers.set(sampleId, Promise.resolve(buffer)); this.resolved.set(sampleId, buffer); },
  forgetBuffer(sampleId) {
    for (const k of [sampleId, sampleId + '|rev']) { this.buffers.delete(k); this.resolved.delete(k); }
  },

  /** Audition a sample through the preview channel. Returns a stop function. */
  async previewSample(sampleId, { rate = 1, onEnd } = {}) {
    this.stopPreview();
    await this.unlock();
    const buf = await this.getBuffer(sampleId);
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = rate;
    src.connect(this.previewGain);
    src.start();
    const p = { src, id: sampleId };
    src.onended = () => { if (this.preview === p) this.preview = null; try { src.disconnect(); } catch (e) {} onEnd && onEnd(); };
    this.preview = p;
    return () => this.stopPreview();
  },
  stopPreview() {
    if (this.preview) { try { this.preview.src.stop(); } catch (e) {} this.preview = null; }
  },
};

/**
 * Small phone speaker simulation: mono, almost no bass (tiny speakers can't move air below ~400 Hz),
 * a boxy mid boost, rolled-off highs and a little crunch when pushed. Switch crossfades so it never clicks.
 */
function makePhoneSpeaker(ctx) {
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = 'explicit';
  const hp1 = ctx.createBiquadFilter(), hp2 = ctx.createBiquadFilter(), peak = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), sh = ctx.createWaveShaper(), trim = ctx.createGain();
  hp1.type = hp2.type = 'highpass'; hp1.frequency.value = hp2.frequency.value = 420; hp1.Q.value = 0.9; hp2.Q.value = 0.6;
  peak.type = 'peaking'; peak.frequency.value = 2200; peak.Q.value = 1.1; peak.gain.value = 5;
  lp.type = 'lowpass'; lp.frequency.value = 7500; lp.Q.value = 0.7;
  const n = 1024, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; curve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6); }
  sh.curve = curve; trim.gain.value = 0.9;
  input.connect(dry); dry.connect(output);
  input.connect(mono); mono.connect(hp1); hp1.connect(hp2); hp2.connect(peak); peak.connect(lp); lp.connect(sh); sh.connect(trim); trim.connect(wet); wet.connect(output);
  wet.gain.value = 0;
  return {
    input, output,
    set(on) { const t = ctx.currentTime; dry.gain.setTargetAtTime(on ? 0 : 1, t, 0.02); wet.gain.setTargetAtTime(on ? 1 : 0, t, 0.02); },
  };
}

/** decodeAudioData with old-Safari callback fallback. */
export function decode(ctx, arrayBuffer) {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(arrayBuffer, resolve, e => reject(e || new Error('Could not decode audio')));
    if (p && p.then) p.then(resolve, reject);
  });
}
