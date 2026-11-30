// Microphone / line-in: open with clean settings (no echo cancellation, noise suppression or auto gain by
// default), input gain, level meter, monitoring, sample-accurate capture through the recorder worklet,
// and a round-trip latency calibration (play clicks, record them back, measure the delay).

import { engine } from './audio.js';
import { hasWorklets } from './mixer.js';

export const mic = {
  stream: null, source: null, gain: null, node: null, monitor: null,
  peak: 0, clipped: false, chunks: [], recording: false, _done: null,
  get open() { return !!this.stream; },

  async start(opts = {}) {
    await engine.unlock();
    const ctx = engine.ctx;
    if (!hasWorklets(ctx)) throw new Error('This browser cannot record in Audio Lab (no AudioWorklet).');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser has no microphone access (it needs a secure https page).');
    this.stop();
    const constraints = {
      audio: {
        deviceId: opts.deviceId ? { exact: opts.deviceId } : undefined,
        echoCancellation: !!opts.echoCancellation, noiseSuppression: !!opts.noiseSuppression, autoGainControl: !!opts.autoGainControl,
        channelCount: { ideal: 2 },
      },
    };
    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.source = ctx.createMediaStreamSource(this.stream);
    this.gain = ctx.createGain();
    this.node = new AudioWorkletNode(ctx, 'kdl-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    this.monitor = ctx.createGain();
    this.monitor.gain.value = opts.monitor ? 1 : 0;
    this.source.connect(this.gain); this.gain.connect(this.node); this.node.connect(this.monitor); this.monitor.connect(ctx.destination);
    this.setGain(opts.gainDb || 0);
    this.node.port.onmessage = e => {
      const d = e.data;
      if (d.peak != null) { this.peak = Math.max(d.peak, this.peak * 0.85); if (d.peak >= 0.99) this.clipped = true; }
      else if (d.data) this.chunks.push(d);
      else if (d.done && this._done) { const f = this._done; this._done = null; f(); }
    };
    const track = this.stream.getAudioTracks()[0];
    return { label: track ? track.label : 'Microphone', settings: track && track.getSettings ? track.getSettings() : {} };
  },
  stop() {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    for (const n of [this.source, this.gain, this.node, this.monitor]) if (n) try { n.disconnect(); } catch (e) {}
    this.stream = this.source = this.gain = this.node = this.monitor = null;
    this.recording = false;
  },
  setGain(db) { if (this.gain) this.gain.gain.setTargetAtTime(Math.pow(10, db / 20), engine.ctx.currentTime, 0.02); },
  setMonitor(on) { if (this.monitor) this.monitor.gain.setTargetAtTime(on ? 1 : 0, engine.ctx.currentTime, 0.02); },

  async devices() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch (e) { return []; }
  },

  /** Begin capturing. */
  record() { this.chunks = []; this.recording = true; this.node.port.postMessage('start'); },
  /** Stop capturing. Resolves { channels, t0, sampleRate } where t0 is the audio-clock time of sample 0. */
  async finish() {
    if (!this.node) return null;
    await new Promise(res => { this._done = res; this.node.port.postMessage('stop'); setTimeout(res, 1000); });
    this.recording = false;
    const chunks = this.chunks; this.chunks = [];
    if (!chunks.length) return { channels: [new Float32Array(0)], t0: 0, sampleRate: engine.ctx.sampleRate };
    const nCh = Math.max(...chunks.map(c => c.data.length));
    const len = chunks.reduce((n, c) => n + c.data[0].length, 0);
    const channels = Array.from({ length: nCh }, () => new Float32Array(len));
    let o = 0;
    for (const c of chunks) { for (let ch = 0; ch < nCh; ch++) channels[ch].set(c.data[ch] || c.data[0], o); o += c.data[0].length; }
    return { channels, t0: chunks[0].t, sampleRate: engine.ctx.sampleRate };
  },
};

/** Default round-trip latency guess when not calibrated (seconds). */
export function estimatedLatency() {
  const c = engine.ctx;
  return c ? (c.outputLatency || 0) + (c.baseLatency || 0) + 0.012 : 0.05;
}

/**
 * Round-trip latency calibration: plays 6 clicks through the speakers while recording, then finds each
 * click in the recording. Returns { ok, latency (s), spread (s) } or { ok:false, reason }.
 */
export async function calibrateLatency() {
  const ctx = engine.ctx;
  const start = ctx.currentTime + 0.4, gap = 0.45, N = 6;
  const g = ctx.createGain(); g.connect(ctx.destination);
  for (let k = 0; k < N; k++) {
    const t = start + k * gap, o = ctx.createOscillator(), e = ctx.createGain();
    o.type = 'square'; o.frequency.value = 1500;
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.9, t + 0.0005); e.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    o.connect(e); e.connect(g); o.start(t); o.stop(t + 0.04);
  }
  mic.record();
  await new Promise(r => setTimeout(r, (0.4 + N * gap + 0.4) * 1000));
  const rec = await mic.finish();
  g.disconnect();
  if (!rec || !rec.channels[0].length) return { ok: false, reason: 'Nothing was recorded.' };
  const x = rec.channels[0], sr = rec.sampleRate;
  let noise = 0; const nn = Math.min(x.length, Math.round(0.3 * sr)); for (let i = 0; i < nn; i++) noise = Math.max(noise, Math.abs(x[i]));
  const offsets = [];
  for (let k = 0; k < N; k++) {
    const c = start + k * gap;
    const a = Math.max(0, Math.round((c - rec.t0) * sr)), b = Math.min(x.length, Math.round((c + gap - 0.05 - rec.t0) * sr));
    let pk = 0; for (let i = a; i < b; i++) pk = Math.max(pk, Math.abs(x[i]));
    if (pk < Math.max(0.02, noise * 4)) continue;
    const thr = Math.max(noise * 3, pk * 0.35);
    for (let i = a; i < b; i++) if (Math.abs(x[i]) > thr) { offsets.push((rec.t0 + i / sr) - c); break; }
  }
  if (offsets.length < 3) return { ok: false, reason: "Couldn't hear the clicks. Turn the volume up, use the phone's speaker rather than headphones, and keep quiet for 3 seconds." };
  offsets.sort((p, q) => p - q);
  const med = offsets[Math.floor(offsets.length / 2)];
  return { ok: true, latency: Math.max(0, med), spread: offsets[offsets.length - 1] - offsets[0], heard: offsets.length };
}
