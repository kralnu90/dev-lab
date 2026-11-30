// Live loudness meter (AudioWorklet, ITU-R BS.1770 K-weighting). Posts momentary (400 ms), short-term (3 s)
// and integrated (gated) LUFS about 10 times a second. Send 'reset' to restart the integrated measurement.
class KdlLoudness extends AudioWorkletProcessor {
  constructor() {
    super();
    const fs = sampleRate;
    let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196, K = Math.tan(Math.PI * f0 / fs);
    const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    let a0 = 1 + K / Q + K * K;
    this.c1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
    f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan(Math.PI * f0 / fs); a0 = 1 + K / Q + K * K;
    this.c2 = [1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
    this.st = [new Float64Array(8), new Float64Array(8)];
    this.hop = Math.round(fs * 0.1); this.acc = 0; this.cnt = 0;
    this.hops = []; this.blocks = [];
    this.port.onmessage = e => { if (e.data === 'reset') { this.blocks = []; this.hops = []; } };
  }
  biq(x, c, s, o) { const y = c[0] * x + c[1] * s[o] + c[2] * s[o + 1] - c[3] * s[o + 2] - c[4] * s[o + 3]; s[o + 1] = s[o]; s[o] = x; s[o + 3] = s[o + 2]; s[o + 2] = y; return y; }
  process(inputs) {
    const inp = inputs[0];
    if (!inp || !inp.length) return true;
    const n = inp[0].length;
    for (let i = 0; i < n; i++) {
      let e = 0;
      for (let c = 0; c < Math.min(2, inp.length); c++) {
        const s = this.st[c];
        const y = this.biq(this.biq(inp[c][i], this.c1, s, 0), this.c2, s, 4);
        e += y * y;
      }
      this.acc += e;
      if (++this.cnt >= this.hop) {
        this.hops.push(this.acc / this.hop); this.acc = 0; this.cnt = 0;
        if (this.hops.length > 30) this.hops.shift();
        const L = v => v > 0 ? -0.691 + 10 * Math.log10(v) : -Infinity;
        const last = k => { const a = this.hops.slice(-k); return a.reduce((x, y) => x + y, 0) / a.length; };
        const mom = last(4);
        if (this.hops.length >= 4) this.blocks.push(mom);
        if (this.blocks.length > 6000) this.blocks.shift(); // last 10 minutes
        const abs = this.blocks.filter(v => L(v) > -70);
        let integ = -Infinity;
        if (abs.length) { const rel = L(abs.reduce((x, y) => x + y, 0) / abs.length) - 10; const g = abs.filter(v => L(v) > rel); if (g.length) integ = L(g.reduce((x, y) => x + y, 0) / g.length); }
        this.port.postMessage({ m: L(mom), s: L(last(30)), i: integ });
      }
    }
    return true;
  }
}
registerProcessor('kdl-loudness', KdlLoudness);
