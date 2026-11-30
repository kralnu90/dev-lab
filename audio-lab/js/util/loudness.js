// Loudness measurement following ITU-R BS.1770 / EBU R128 (the "LUFS" numbers games and streaming use).
// K-weighting filter → mean square over 400 ms blocks (momentary), 3 s (short-term), and gated integrated loudness.
// Pure JS so it is unit-tested; the live meter worklet uses the same maths.

export function kWeightingCoefs(fs) {
  // stage 1: high shelf (+4 dB above ~1.7 kHz, models the head)
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan(Math.PI * f0 / fs);
  const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = { b0: (Vh + Vb * K / Q + K * K) / a0, b1: 2 * (K * K - Vh) / a0, b2: (Vh - Vb * K / Q + K * K) / a0, a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q + K * K) / a0 };
  // stage 2: high pass (~38 Hz)
  f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan(Math.PI * f0 / fs);
  a0 = 1 + K / Q + K * K;
  const hp = { b0: 1, b1: -2, b2: 1, a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, hp];
}

function filterInPlace(x, c) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const y = c.b0 * xi + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y;
  }
}

const toLufs = ms => ms > 0 ? -0.691 + 10 * Math.log10(ms) : -Infinity;

/**
 * Measure loudness of audio. channels: Float32Array[]. Returns
 * { integrated, shortTermMax, momentaryMax, truePeakDb (sample peak approximation) }.
 */
export function measureLoudness(channels, fs) {
  const coefs = kWeightingCoefs(fs);
  const n = channels[0].length;
  const hop = Math.round(fs * 0.1), block = hop * 4; // 400 ms blocks, 100 ms hop
  // squared K-weighted signal summed over channels, accumulated per 100 ms hop
  const hops = Math.floor(n / hop);
  const hopEnergy = new Float64Array(hops);
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < n; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; }
    const z = Float32Array.from(ch);
    filterInPlace(z, coefs[0]); filterInPlace(z, coefs[1]);
    for (let h = 0; h < hops; h++) { let s = 0; const o = h * hop; for (let i = 0; i < hop; i++) s += z[o + i] * z[o + i]; hopEnergy[h] += s; }
  }
  const blockMs = [];
  for (let h = 0; h + 4 <= hops; h++) blockMs.push((hopEnergy[h] + hopEnergy[h + 1] + hopEnergy[h + 2] + hopEnergy[h + 3]) / block);
  if (!blockMs.length && hops) { let s = 0; for (const e of hopEnergy) s += e; blockMs.push(s / (hops * hop)); }
  let momentaryMax = -Infinity; for (const m of blockMs) momentaryMax = Math.max(momentaryMax, toLufs(m));
  let shortTermMax = -Infinity;
  for (let h = 0; h + 30 <= hops; h += 1) { let s = 0; for (let k = 0; k < 30; k++) s += hopEnergy[h + k]; shortTermMax = Math.max(shortTermMax, toLufs(s / (30 * hop))); }
  if (shortTermMax === -Infinity) shortTermMax = momentaryMax;
  return { integrated: gatedIntegrated(blockMs), shortTermMax, momentaryMax, truePeakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity };
}

/** Gated integrated loudness from 400 ms block mean-squares (absolute gate -70 LUFS, relative gate -10 LU). */
export function gatedIntegrated(blockMs) {
  const abs = blockMs.filter(m => toLufs(m) > -70);
  if (!abs.length) return -Infinity;
  const rel = toLufs(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const gated = abs.filter(m => toLufs(m) > rel);
  if (!gated.length) return -Infinity;
  return toLufs(gated.reduce((a, b) => a + b, 0) / gated.length);
}

/** Loudness targets for games, in plain English. */
export const LOUDNESS_TARGETS = [
  { id: 'music', label: 'Music', lufs: -15, hint: 'Background music: around −16 to −14 LUFS, so effects can sit on top.' },
  { id: 'sfx', label: 'Sound effects', lufs: -12, hint: 'SFX are usually a little louder than music so they cut through.' },
  { id: 'ui', label: 'UI sounds', lufs: -18, hint: 'Clicks and menu sounds: quieter so they never get annoying.' },
];
