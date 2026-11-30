// Brickwall look-ahead limiter (AudioWorklet).
// Method: per-sample required gain → sliding-window minimum over the look-ahead →
// release smoothing → box-filter average of the same length. With the signal delayed by
// (lookahead - 1) samples this mathematically guarantees no sample exceeds the ceiling,
// while gain changes stay smooth (no clicks). Latency: round(0.005 * sampleRate) - 1 samples,
// always applied (even when bypassed) so toggling never shifts timing.

class KdlLimiter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'ceiling', defaultValue: 0.891, minValue: 0.01, maxValue: 1, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.15, minValue: 0.01, maxValue: 2, automationRate: 'k-rate' },
      { name: 'bypass', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    const L = Math.max(2, Math.round(0.005 * sampleRate));
    this.L = L;
    this.delay = [new Float32Array(L), new Float32Array(L)];
    this.wi = 0;
    // monotonic deque for sliding minimum
    this.dqVal = new Float64Array(L + 1);
    this.dqIdx = new Float64Array(L + 1);
    this.dqHead = 0; this.dqLen = 0;
    this.box = new Float64Array(L).fill(1);
    this.bi = 0;
    this.g2 = 1;
    this.n = 0;
    this.reportMin = 1;
    this.reportCount = 0;
    this.reportEvery = Math.round(sampleRate / 30);
  }

  process(inputs, outputs, params) {
    const input = inputs[0] || [];
    const output = outputs[0];
    const frames = output[0].length;
    const nCh = output.length;
    const L = this.L, cap = L + 1;
    const ceiling = params.ceiling[0];
    const bypass = params.bypass[0] >= 0.5;
    const relCoef = 1 - Math.exp(-1 / (params.release[0] * sampleRate));
    const inL = input[0], inR = input[1] || input[0];
    const dl = this.delay[0], dr = this.delay[1];
    const dqVal = this.dqVal, dqIdx = this.dqIdx, box = this.box;

    let sum = 0;
    for (let k = 0; k < L; k++) sum += box[k];

    for (let i = 0; i < frames; i++) {
      const xl = inL ? inL[i] : 0, xr = inR ? inR[i] : 0;
      const peak = Math.max(Math.abs(xl), Math.abs(xr));
      const greq = bypass || peak <= ceiling ? 1 : ceiling / peak;
      const n = this.n++;

      // push to deque (keep increasing values)
      while (this.dqLen > 0) {
        const back = (this.dqHead + this.dqLen - 1) % cap;
        if (dqVal[back] >= greq) this.dqLen--; else break;
      }
      const slot = (this.dqHead + this.dqLen) % cap;
      dqVal[slot] = greq; dqIdx[slot] = n; this.dqLen++;
      while (dqIdx[this.dqHead] <= n - L) { this.dqHead = (this.dqHead + 1) % cap; this.dqLen--; }
      const g1 = dqVal[this.dqHead];

      const g2 = g1 < this.g2 ? g1 : this.g2 + (g1 - this.g2) * relCoef;
      this.g2 = g2;
      sum += g2 - box[this.bi]; box[this.bi] = g2; this.bi = (this.bi + 1) % L;
      const g = sum / L;

      const ri = (this.wi + 1) % L;
      let yl = dl[ri] * g, yr = dr[ri] * g;
      dl[this.wi] = xl; dr[this.wi] = xr; this.wi = ri;
      if (!bypass) {
        if (yl > ceiling) yl = ceiling; else if (yl < -ceiling) yl = -ceiling;
        if (yr > ceiling) yr = ceiling; else if (yr < -ceiling) yr = -ceiling;
      }
      output[0][i] = yl;
      if (nCh > 1) output[1][i] = yr;

      if (g < this.reportMin) this.reportMin = g;
      if (++this.reportCount >= this.reportEvery) {
        this.port.postMessage(this.reportMin);
        this.reportMin = 1; this.reportCount = 0;
      }
    }
    return true;
  }
}

registerProcessor('kdl-limiter', KdlLimiter);
