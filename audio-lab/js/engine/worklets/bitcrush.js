// Bitcrusher (AudioWorklet): reduces bit depth and sample rate for retro console sounds.
// bits: 1..16 (16 = clean). rate: hold each sample this many frames (1 = clean).
class KdlBitcrush extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'bits', defaultValue: 8, minValue: 1, maxValue: 16, automationRate: 'k-rate' },
      { name: 'rate', defaultValue: 1, minValue: 1, maxValue: 64, automationRate: 'k-rate' },
      { name: 'mix', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor() { super(); this.hold = [0, 0]; this.count = 0; }
  process(inputs, outputs, params) {
    const input = inputs[0], output = outputs[0];
    const bits = params.bits[0], rate = Math.max(1, Math.round(params.rate[0])), mix = params.mix[0];
    const levels = Math.pow(2, bits - 1);
    for (let ch = 0; ch < output.length; ch++) {
      const inp = input[ch] || input[0], out = output[ch];
      if (!inp) { out.fill(0); continue; }
      let count = this.count, hold = this.hold[ch] || 0;
      for (let i = 0; i < out.length; i++) {
        if (count % rate === 0) hold = Math.round(inp[i] * levels) / levels;
        count++;
        out[i] = hold * mix + inp[i] * (1 - mix);
      }
      this.hold[ch] = hold;
      if (ch === output.length - 1) this.count = count % 65536;
    }
    return true;
  }
}
registerProcessor('kdl-bitcrush', KdlBitcrush);
