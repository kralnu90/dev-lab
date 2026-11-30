// Mixer graph, shared by live playback and offline export so they always sound the same.
// track:  input → pan → fader → mute → [meter] → master in
// master: master in → fader → limiter → out → [meters L/R]

import { dbToGain } from '../util/format.js';

export const LIMITER_URL = new URL('./worklets/limiter.js', import.meta.url).href;
export const BITCRUSH_URL = new URL('./worklets/bitcrush.js', import.meta.url).href;
const workletCtxs = new WeakSet();

/** Load the worklets (limiter, bitcrusher) into a context. Returns true if available. */
export async function loadWorklets(ctx) {
  if (!ctx.audioWorklet) return false;
  try {
    await ctx.audioWorklet.addModule(LIMITER_URL);
    await ctx.audioWorklet.addModule(BITCRUSH_URL);
    workletCtxs.add(ctx);
    return true;
  } catch (e) { console.warn('Worklets unavailable, using fallbacks', e); return false; }
}
export const hasWorklets = ctx => workletCtxs.has(ctx);

export function limiterLatencySamples(sampleRate, worklet) {
  return worklet ? Math.max(2, Math.round(0.005 * sampleRate)) - 1 : 0;
}

function makeLimiter(ctx, worklet) {
  if (worklet) {
    const node = new AudioWorkletNode(ctx, 'kdl-limiter', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    });
    return {
      input: node, output: node, kind: 'worklet', node,
      set(on, ceilingDb) {
        node.parameters.get('bypass').value = on ? 0 : 1;
        node.parameters.get('ceiling').value = dbToGain(ceilingDb);
      },
    };
  }
  // Fallback for browsers without AudioWorklet: fast compressor + hard clip. Not a true brickwall.
  const comp = ctx.createDynamicsCompressor();
  comp.knee.value = 0; comp.ratio.value = 20; comp.attack.value = 0.001; comp.release.value = 0.1;
  const clip = ctx.createWaveShaper();
  const pass = ctx.createGain();
  comp.connect(clip);
  return {
    input: pass, output: clip, kind: 'fallback',
    set(on, ceilingDb) {
      const c = dbToGain(ceilingDb);
      comp.threshold.value = on ? ceilingDb - 1 : 0;
      const n = 2049, curve = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = on ? Math.max(-c, Math.min(c, x)) : x; }
      clip.curve = curve;
      try { pass.disconnect(); } catch (e) {}
      pass.connect(comp);
    },
  };
}

export class MixGraph {
  constructor(ctx, { worklet = false, meters = false } = {}) {
    this.ctx = ctx;
    this.meters = meters;
    this.strips = new Map();
    this.masterIn = ctx.createGain();
    this.masterFader = ctx.createGain();
    this.limiter = makeLimiter(ctx, worklet);
    this.output = ctx.createGain();
    this.masterIn.connect(this.masterFader);
    this.masterFader.connect(this.limiter.input);
    this.limiter.output.connect(this.output);
    if (meters) {
      const split = ctx.createChannelSplitter(2);
      this.output.connect(split);
      this.masterMeters = [0, 1].map(i => {
        const a = ctx.createAnalyser(); a.fftSize = 2048; split.connect(a, i); return a;
      });
    }
    this.gainReduction = 1;
    if (this.limiter.node) this.limiter.node.port.onmessage = e => { this.gainReduction = e.data; };
  }

  _makeStrip(id) {
    const ctx = this.ctx;
    const s = { id, input: ctx.createGain(), pan: ctx.createStereoPanner(), fader: ctx.createGain(), mute: ctx.createGain() };
    s.input.connect(s.pan); s.pan.connect(s.fader); s.fader.connect(s.mute); s.mute.connect(this.masterIn);
    if (this.meters) { s.meter = ctx.createAnalyser(); s.meter.fftSize = 1024; s.mute.connect(s.meter); }
    this.strips.set(id, s);
    return s;
  }

  /** Bring the graph in line with the project's mixer settings. */
  sync(project, immediate = false) {
    const ctx = this.ctx, now = ctx.currentTime;
    const set = (param, v) => {
      if (immediate) param.value = v;
      else param.setTargetAtTime(v, now, 0.015);
    };
    const anySolo = project.tracks.some(t => t.solo);
    const seen = new Set();
    for (const t of project.tracks) {
      seen.add(t.id);
      const s = this.strips.get(t.id) || this._makeStrip(t.id);
      set(s.fader.gain, dbToGain(t.volumeDb));
      set(s.pan.pan, t.pan);
      const audible = !t.mute && (!anySolo || t.solo);
      set(s.mute.gain, audible ? 1 : 0);
    }
    for (const [id, s] of this.strips) {
      if (!seen.has(id)) {
        try { s.mute.disconnect(); } catch (e) {}
        this.strips.delete(id);
      }
    }
    set(this.masterFader.gain, dbToGain(project.master.volumeDb));
    this.limiter.set(project.master.limiter.on, project.master.limiter.ceilingDb);
  }

  input(trackId) {
    const s = this.strips.get(trackId);
    return s ? s.input : null;
  }
}

/** Peak and RMS (linear) of an analyser's current block. */
const scratch = new Map();
export function readMeter(analyser) {
  let buf = scratch.get(analyser.fftSize);
  if (!buf) { buf = new Float32Array(analyser.fftSize); scratch.set(analyser.fftSize, buf); }
  analyser.getFloatTimeDomainData(buf);
  let peak = 0, sum = 0;
  for (let i = 0; i < buf.length; i++) { const x = buf[i]; const a = x < 0 ? -x : x; if (a > peak) peak = a; sum += x * x; }
  return { peak, rms: Math.sqrt(sum / buf.length) };
}
