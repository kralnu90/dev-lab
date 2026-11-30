// Pitch detection for the tuner: the YIN method (difference function + cumulative mean normalisation),
// with parabolic interpolation for sub-sample accuracy. Pure functions, unit-tested.

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/**
 * @param {Float32Array} buf  mono audio (≥ 2048 samples recommended)
 * @returns {{ freq: number, clarity: number } | null}  null when there is no clear pitch (or it's too quiet)
 */
export function detectPitch(buf, sampleRate, { minHz = 40, maxHz = 1600, threshold = 0.12, minRms = 0.004 } = {}) {
  const n = buf.length;
  let rms = 0; for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / n);
  if (rms < minRms) return null;
  const maxLag = Math.min(Math.floor(sampleRate / minHz), Math.floor(n / 2));
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const W = n - maxLag;
  const d = new Float32Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + lag]; s += x * x; }
    d[lag] = s;
  }
  // cumulative mean normalised difference
  const cm = new Float32Array(maxLag + 1); cm[0] = 1;
  let run = 0;
  for (let lag = 1; lag <= maxLag; lag++) { run += d[lag]; cm[lag] = run > 0 ? d[lag] * lag / run : 1; }
  let tau = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (cm[lag] < threshold) { while (lag + 1 <= maxLag && cm[lag + 1] < cm[lag]) lag++; tau = lag; break; }
  }
  if (tau < 0) { // no dip under the threshold: take the global minimum if it's reasonably clear
    let best = minLag; for (let lag = minLag; lag <= maxLag; lag++) if (cm[lag] < cm[best]) best = lag;
    if (cm[best] > 0.35) return null;
    tau = best;
  }
  let t = tau;
  if (tau > 1 && tau < maxLag) {
    const a = cm[tau - 1], b = cm[tau], c = cm[tau + 1], den = a - 2 * b + c;
    if (den !== 0) t = tau + 0.5 * (a - c) / den;
  }
  return { freq: sampleRate / t, clarity: Math.max(0, Math.min(1, 1 - cm[tau])) };
}

/** Nearest note to a frequency: { name, octave, midi, cents (−50..50), target (Hz) }. */
export function noteFromFreq(freq, a4 = 440) {
  const m = 69 + 12 * Math.log2(freq / a4), midi = Math.round(m);
  return { name: NOTES[((midi % 12) + 12) % 12], octave: Math.floor(midi / 12) - 1, midi, cents: Math.round((m - midi) * 100), target: a4 * Math.pow(2, (midi - 69) / 12) };
}

export const midiToHz = (midi, a4 = 440) => a4 * Math.pow(2, (midi - 69) / 12);
export const noteLabel = midi => NOTES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
