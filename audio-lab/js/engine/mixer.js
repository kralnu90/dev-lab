// Mixer graph, shared by live playback and offline export so they always sound the same.
// track:  input → FX → pan → fader → mute → layer (live blend preview) → post → [meter] → master in
// master: master in → fader → limiter → out → [meters L/R]

import { dbToGain } from '../util/format.js';
import { FxChain } from './effects.js';

export const LIMITER_URL = new URL('./worklets/limiter.js', import.meta.url).href;
export const BITCRUSH_URL = new URL('./worklets/bitcrush.js', import.meta.url).href;
const MORE_WORKLETS = ['loudness.js', 'recorder.js', 'gate.js'].map(f => new URL('./worklets/' + f, import.meta.url).href);
const workletCtxs = new WeakSet();

/** Load the worklets (limiter, bitcrusher) into a context. Returns true if available. */
export async function loadWorklets(ctx) {
  if (!ctx.audioWorklet) return false;
  try {
    await ctx.audioWorklet.addModule(LIMITER_URL);
    await ctx.audioWorklet.addModule(BITCRUSH_URL);
    for (const u of MORE_WORKLETS) await ctx.audioWorklet.addModule(u);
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
  /**
   * track/bus strip: input → insert FX → pan → fader → mute → post ─→ master (or a group bus)
   *                                                              └→ send gains → return buses
   * master: in → insert FX → fader → limiter → output (→ meters, loudness)
   */
  constructor(ctx, { worklet = false, meters = false } = {}) {
    this.ctx = ctx;
    this.meters = meters;
    this.strips = new Map();
    this.masterIn = ctx.createGain();
    this.masterChain = new FxChain(ctx);
    this.masterFader = ctx.createGain();
    this.limiter = makeLimiter(ctx, worklet);
    this.output = ctx.createGain();
    this.masterIn.connect(this.masterChain.input);
    this.masterChain.output.connect(this.masterFader);
    this.masterFader.connect(this.limiter.input);
    this.limiter.output.connect(this.output);
    this.masterStrip = { fader: this.masterFader, chain: this.masterChain };
    this.loudness = { m: -Infinity, s: -Infinity, i: -Infinity };
    if (meters) {
      const split = ctx.createChannelSplitter(2);
      this.output.connect(split);
      this.masterMeters = [0, 1].map(i => {
        const a = ctx.createAnalyser(); a.fftSize = 2048; split.connect(a, i); return a;
      });
      if (worklet) {
        try {
          this.loudNode = new AudioWorkletNode(ctx, 'kdl-loudness', { numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
          this.output.connect(this.loudNode);
          this.loudNode.port.onmessage = e => { this.loudness = e.data; };
        } catch (e) { console.warn('loudness meter unavailable', e); }
      }
    }
    this.layerGains = new Map(); // live-only blend for the adaptive layer preview (never saved, never exported)
    this.gainReduction = 1;
    if (this.limiter.node) this.limiter.node.port.onmessage = e => { this.gainReduction = e.data; };
  }

  resetLoudness() { if (this.loudNode) this.loudNode.port.postMessage('reset'); this.loudness = { m: -Infinity, s: -Infinity, i: -Infinity }; }

  _makeStrip(id, isBus) {
    const ctx = this.ctx;
    const s = { id, isBus, input: ctx.createGain(), chain: new FxChain(ctx), pan: ctx.createStereoPanner(), fader: ctx.createGain(), mute: ctx.createGain(), layer: ctx.createGain(), post: ctx.createGain(), sends: new Map(), dest: null };
    s.input.connect(s.chain.input); s.chain.output.connect(s.pan); s.pan.connect(s.fader); s.fader.connect(s.mute); s.mute.connect(s.layer); s.layer.connect(s.post);
    if (this.layerGains.has(id)) s.layer.gain.value = this.layerGains.get(id);
    if (this.meters) { s.meter = ctx.createAnalyser(); s.meter.fftSize = 1024; s.post.connect(s.meter); }
    this.strips.set(id, s);
    return s;
  }
  _route(s, destNode) {
    if (s.dest === destNode) return;
    if (s.dest) try { s.post.disconnect(s.dest); } catch (e) {}
    s.post.connect(destNode); s.dest = destNode;
  }
  _remove(id) {
    const s = this.strips.get(id);
    if (!s) return;
    try { s.post.disconnect(); } catch (e) {}
    if (this.taps) for (const k of [...this.taps.keys()]) if (k.startsWith(id + ':')) this.taps.delete(k);
    for (const g of s.sends.values()) try { g.disconnect(); } catch (e) {}
    s.chain.dispose();
    this.strips.delete(id);
  }

  /** Bring the graph in line with the project's mixer settings. `automated` = keys the automation owns. */
  sync(project, immediate = false, automated = new Set()) {
    const ctx = this.ctx, now = ctx.currentTime;
    const set = (param, v) => { if (immediate) param.value = v; else param.setTargetAtTime(v, now, 0.015); };
    const env = { bpm: project.bpm };
    const skipFor = ownerId => fxId => {
      const out = new Set();
      for (const k of automated) { const pre = ownerId + '|fx:' + fxId + ':'; if (k.startsWith(pre)) out.add(k.slice(pre.length)); }
      return out;
    };
    const buses = project.buses || [];
    const anySolo = project.tracks.some(t => t.solo);
    const seen = new Set();
    const apply = (o, isBus) => {
      seen.add(o.id);
      const s = this.strips.get(o.id) || this._makeStrip(o.id, isBus);
      const frozen = !isBus && o.frozen && o.frozen.sampleId; // effects and pan are baked into the frozen audio
      s.chain.sync(frozen ? [] : o.fx, env, skipFor(o.id));
      if (!automated.has(o.id + '|volume')) set(s.fader.gain, dbToGain(o.volumeDb));
      if (frozen) set(s.pan.pan, 0);
      else if (!automated.has(o.id + '|pan')) set(s.pan.pan, o.pan || 0);
      const audible = !o.mute && (isBus || !anySolo || o.solo);
      set(s.mute.gain, audible ? 1 : 0);
      return s;
    };
    // buses first so tracks can route/send to them
    for (const b of buses) this._route(apply(b, true), this.masterIn);
    for (const t of project.tracks) {
      const s = apply(t, false);
      const group = t.output && t.output !== 'master' && this.strips.get(t.output);
      this._route(s, group && group.isBus ? group.input : this.masterIn);
      const sends = t.sends || {};
      for (const [busId, g] of s.sends) if (!(busId in sends) || !this.strips.get(busId)) { try { g.disconnect(); } catch (e) {} s.sends.delete(busId); }
      for (const [busId, lvl] of Object.entries(sends)) {
        const bus = this.strips.get(busId); if (!bus || !bus.isBus) continue;
        let g = s.sends.get(busId);
        if (!g) { g = ctx.createGain(); g.gain.value = 0; s.post.connect(g); g.connect(bus.input); s.sends.set(busId, g); }
        set(g.gain, lvl);
      }
    }
    for (const id of [...this.strips.keys()]) if (!seen.has(id)) this._remove(id);
    this.masterChain.sync(project.master.fx, env, skipFor('master'));
    if (!automated.has('master|volume')) set(this.masterFader.gain, dbToGain(project.master.volumeDb));
    this.limiter.set(project.master.limiter.on, project.master.limiter.ceilingDb);
  }

  /** Adaptive layer preview: scale a strip after its fader (live only). */
  setLayerGain(id, g, ramp = 0.06) {
    this.layerGains.set(id, g);
    const s = this.strips.get(id);
    if (!s) return;
    const prm = s.layer.gain, t = this.ctx.currentTime;
    prm.cancelScheduledValues(t);
    prm.setValueAtTime(prm.value, t);
    prm.linearRampToValueAtTime(g, t + ramp);
  }
  clearLayerGains() { for (const id of [...this.layerGains.keys()]) this.setLayerGain(id, 1, 0.03); this.layerGains.clear(); }

  /** An analyser on a strip's output (or the master when id = 'master'), created on demand. */
  tap(id = 'master', fftSize = 4096) {
    this.taps = this.taps || new Map();
    const key = id + ':' + fftSize;
    if (this.taps.has(key)) return this.taps.get(key);
    const src = id === 'master' ? this.output : (this.strips.get(id) || {}).post;
    if (!src) return null;
    const a = this.ctx.createAnalyser(); a.fftSize = fftSize; a.smoothingTimeConstant = 0.75;
    src.connect(a);
    this.taps.set(key, a);
    return a;
  }

  input(trackId) {
    const s = this.strips.get(trackId);
    return s ? s.input : null;
  }
  /** Effect unit (for meters like compressor gain reduction). */
  fxUnit(ownerId, fxId) { const s = ownerId === 'master' ? this.masterStrip : this.strips.get(ownerId); return s && s.chain ? s.chain.unit(fxId) : null; }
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
