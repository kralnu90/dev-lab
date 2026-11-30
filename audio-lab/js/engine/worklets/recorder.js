// Recorder (AudioWorklet): passes audio through and, while armed, posts batches of samples with the
// audio-clock time of their first frame, so recordings line up exactly with the song.
class KdlRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false; this.buf = null; this.fill = 0; this.t0 = 0; this.size = 4096; this.peak = 0; this.n = 0;
    this.port.onmessage = e => {
      if (e.data === 'start') { this.on = true; this.fill = 0; this.buf = null; }
      else if (e.data === 'stop') { this.flush(); this.on = false; this.port.postMessage({ done: true }); }
    };
  }
  flush() {
    if (this.buf && this.fill) this.port.postMessage({ t: this.t0, data: this.buf.map(c => c.slice(0, this.fill)) });
    this.buf = null; this.fill = 0;
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    for (let c = 0; c < out.length; c++) out[c].set(inp[c] || inp[0] || new Float32Array(128));
    const frames = (inp[0] || []).length || 128;
    // level meter (about 30 times a second)
    for (const ch of inp) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > this.peak) this.peak = a; }
    if (++this.n >= Math.round(sampleRate / 128 / 30)) { this.port.postMessage({ peak: this.peak }); this.peak = 0; this.n = 0; }
    if (!this.on) return true;
    const nCh = Math.max(1, inp.length);
    if (!this.buf) { this.buf = Array.from({ length: nCh }, () => new Float32Array(this.size)); this.fill = 0; this.t0 = currentTime; }
    for (let c = 0; c < nCh; c++) this.buf[c].set(inp[c] || inp[0] || new Float32Array(frames), this.fill);
    this.fill += frames;
    if (this.fill + 128 > this.size) this.flush();
    return true;
  }
}
registerProcessor('kdl-recorder', KdlRecorder);
