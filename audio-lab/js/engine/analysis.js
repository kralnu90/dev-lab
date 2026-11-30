// Sample analysis: waveform peaks (for thumbnails, computed once and stored) and a best-effort BPM estimate.
// Works on {numberOfChannels, length, sampleRate, getChannelData} so it runs on AudioBuffers or plain objects.

export function monoMix(buf) {
  const n = buf.length, ch = buf.numberOfChannels;
  if (ch === 1) return buf.getChannelData(0);
  const out = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / ch; }
  return out;
}

/** Min/max peaks as Int8 pairs. ~170 pairs per second, capped at 40k pairs. */
export function computePeaks(buf) {
  const n = buf.length;
  const spp = Math.max(256, Math.ceil(n / 40000));
  const count = Math.max(1, Math.ceil(n / spp));
  const data = new Int8Array(count * 2);
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < count; i++) {
    let mn = 0, mx = 0;
    const a = i * spp, b = Math.min(n, a + spp);
    for (const d of chans) for (let j = a; j < b; j++) { const x = d[j]; if (x < mn) mn = x; else if (x > mx) mx = x; }
    data[i * 2] = Math.max(-127, Math.round(mn * 127));
    data[i * 2 + 1] = Math.min(127, Math.round(mx * 127));
  }
  return { spp, sampleRate: buf.sampleRate, data };
}

/**
 * Estimate tempo from onset autocorrelation. Returns { bpm, confidence } or null.
 * This is an ESTIMATE: it works well on drum loops, poorly on ambient or one-shot sounds.
 */
export function estimateBPM(buf) {
  const sr = buf.sampleRate, dur = buf.length / sr;
  if (dur < 1.5) return null;
  const x = monoMix(buf);
  const hopRate = 200, hop = Math.round(sr / hopRate);
  const frames = Math.floor(x.length / hop);
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0; const a = f * hop;
    for (let j = 0; j < hop; j++) { const v = x[a + j]; s += v * v; }
    env[f] = Math.sqrt(s / hop);
  }
  const onset = new Float32Array(frames);
  for (let f = 1; f < frames; f++) onset[f] = Math.max(0, env[f] - env[f - 1]);
  let mean = 0; for (const v of onset) mean += v; mean /= frames || 1;
  for (let f = 0; f < frames; f++) onset[f] = Math.max(0, onset[f] - mean);

  const minLag = Math.floor(hopRate * 60 / 200), maxLag = Math.min(Math.ceil(hopRate * 60 / 60), frames - 1);
  if (maxLag <= minLag) return null;
  let zero = 0; for (const v of onset) zero += v * v;
  if (zero <= 1e-12) return null;
  const ac = new Float32Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0; for (let f = lag; f < frames; f++) s += onset[f] * onset[f - lag];
    ac[lag] = s / (frames - lag);
  }
  // prefer tempos in 80..160 slightly (perceptual weighting)
  let best = -1, bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = 60 * hopRate / lag;
    const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    const score = ac[lag] * w;
    if (score > bestScore) { bestScore = score; best = lag; }
  }
  // parabolic refinement
  const y0 = ac[best - 1], y1 = ac[best], y2 = ac[best + 1];
  const d = (y0 - 2 * y1 + y2) !== 0 ? 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) : 0;
  let bpm = 60 * hopRate / (best + Math.max(-0.5, Math.min(0.5, d)));
  while (bpm < 70) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  const confidence = Math.max(0, Math.min(1, ac[best] / (zero / frames)));
  // Loops are usually a whole number of bars: snap if the length agrees within 3%.
  const beats = dur * bpm / 60;
  for (const mult of [4, 2, 1]) {
    const rounded = Math.round(beats / mult) * mult;
    if (rounded >= mult && Math.abs(beats - rounded) / rounded < 0.03) { bpm = rounded * 60 / dur; break; }
  }
  if (confidence < 0.15) return null;
  return { bpm: Math.round(bpm * 10) / 10, confidence: Math.round(confidence * 100) / 100 };
}
