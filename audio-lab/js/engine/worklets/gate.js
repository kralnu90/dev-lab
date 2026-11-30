// Noise gate (AudioWorklet): silences the signal when it drops below a threshold.
// Linked stereo detection with a peak follower, hold time, and smooth attack/release so it doesn't click.
// Posts the current gain (0..1) about 30 times a second so the UI can show whether the gate is open.
class KdlGate extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -40, minValue: -90, maxValue: 0, automationRate: 'k-rate' }, // dBFS
      { name: 'attack', defaultValue: 0.002, minValue: 0.0001, maxValue: 0.2, automationRate: 'k-rate' }, // s
      { name: 'hold', defaultValue: 0.05, minValue: 0, maxValue: 2, automationRate: 'k-rate' },          // s
      { name: 'release', defaultValue: 0.12, minValue: 0.005, maxValue: 3, automationRate: 'k-rate' },   // s
      { name: 'range', defaultValue: -80, minValue: -80, maxValue: 0, automationRate: 'k-rate' },        // dB when closed
    ];
  }
  constructor() {
    super();
    this.env = 0; this.gain = 0; this.holdLeft = 0; this.n = 0;
    this.port.onmessage = () => {};
  }
  process(inputs, outputs, params) {
    const input = inputs[0], output = outputs[0];
    const nCh = output.length, frames = output[0].length;
    const thr = Math.pow(10, params.threshold[0] / 20);
    const thrClose = thr * 0.7; // a little hysteresis stops chattering
    const floor = params.range[0] <= -79.9 ? 0 : Math.pow(10, params.range[0] / 20);
    const att = 1 - Math.exp(-1 / (Math.max(0.0001, params.attack[0]) * sampleRate));
    const rel = 1 - Math.exp(-1 / (Math.max(0.005, params.release[0]) * sampleRate));
    const envRel = Math.exp(-1 / (0.01 * sampleRate));
    const holdFrames = params.hold[0] * sampleRate;
    let env = this.env, gain = this.gain, holdLeft = this.holdLeft;
    for (let i = 0; i < frames; i++) {
      let pk = 0;
      for (let c = 0; c < nCh; c++) { const ch = input[c] || input[0]; if (ch) { const a = Math.abs(ch[i]); if (a > pk) pk = a; } }
      env = pk > env ? pk : env * envRel;
      let target;
      if (env >= thr) { target = 1; holdLeft = holdFrames; }
      else if (holdLeft > 0) { target = 1; holdLeft--; if (env < thrClose) holdLeft--; }
      else target = env >= thrClose && gain > 0.5 ? 1 : floor;
      gain += (target - gain) * (target > gain ? att : rel);
      for (let c = 0; c < nCh; c++) { const ch = input[c] || input[0]; output[c][i] = ch ? ch[i] * gain : 0; }
    }
    this.env = env; this.gain = gain; this.holdLeft = Math.max(0, holdLeft);
    if (++this.n % 12 === 0) this.port.postMessage(gain);
    return true;
  }
}
registerProcessor('kdl-gate', KdlGate);
