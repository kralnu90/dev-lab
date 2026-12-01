// Kralnu Dev Lab shared helper: render a Sound Lab style SFX from synth parameters to audio.
// ES module, no dependencies. Used by Audio Lab to import Sound Lab `sfx` assets that carry parameters
// instead of audio, and meant to be Sound Lab's own renderer once Sound Lab is built.
// Parameter shape (all optional, defaults below) is documented in shared/ASSET-FORMAT.md.

export const SFX_DEFAULTS = {
  wave: 'square',      // 'square' | 'saw' | 'triangle' | 'sine' | 'noise'
  freq: 440,           // start pitch (Hz)
  freqEnd: null,       // pitch at the end of the sound (Hz); null = no slide
  slideCurve: 1,       // 1 = straight slide, >1 = slow then fast, <1 = fast then slow
  duty: 0.5,           // square wave pulse width (0.05..0.95)
  attack: 0.005, sustain: 0.08, decay: 0.2, // envelope (seconds)
  punch: 0,            // 0..1 extra loudness at the start of the sustain
  vibratoDepth: 0,     // semitones
  vibratoRate: 6,      // Hz
  arpAt: 0,            // seconds after start to jump pitch (0 = off)
  arpSemitones: 0,     // the jump (e.g. 12 for a coin "bling")
  lowpass: 20000, highpass: 0, // filters (Hz)
  crush: 0,            // 0..1 bit/sample-rate crunch
  volume: 0.8,
  // Added with Sound Lab (all off by default, so older sounds render exactly as before):
  repeat: 0,           // seconds: restart the pitch slide and arpeggio this often (0 = off), e.g. power-ups
  tremoloDepth: 0,     // 0..1 volume wobble
  tremoloRate: 8,      // Hz
};

/** → Float32Array (mono) at sampleRate. Deterministic (seeded noise). */
export function renderSfx(params, sampleRate = 44100) {
  const p = Object.assign({}, SFX_DEFAULTS, params || {});
  const sr = sampleRate, total = Math.max(0.01, p.attack + p.sustain + p.decay);
  const n = Math.round(total * sr), out = new Float32Array(n);
  let phase = 0, seed = 22222, noiseVal = 0, lastNoisePhase = 0;
  let lp = 0, hpIn = 0, hpOut = 0;
  const lpA = 1 - Math.exp(-2 * Math.PI * Math.min(p.lowpass, sr * 0.45) / sr);
  const hpA = p.highpass > 0 ? Math.exp(-2 * Math.PI * p.highpass / sr) : 0;
  const crushStep = p.crush > 0 ? Math.max(1, Math.round(1 + p.crush * 16)) : 1, levels = p.crush > 0 ? Math.pow(2, Math.round(16 - p.crush * 13)) : 0;
  let hold = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, x = t / total;
    // With `repeat`, pitch movement restarts every `repeat` seconds; without it tp/xp are just t/x.
    const tp = p.repeat > 0 ? t % p.repeat : t, xp = p.repeat > 0 ? tp / p.repeat : x;
    let f = p.freqEnd != null ? p.freq * Math.pow(p.freqEnd / p.freq, Math.pow(xp, p.slideCurve)) : p.freq;
    if (p.arpAt > 0 && tp >= p.arpAt) f *= Math.pow(2, p.arpSemitones / 12);
    if (p.vibratoDepth > 0) f *= Math.pow(2, p.vibratoDepth * Math.sin(2 * Math.PI * p.vibratoRate * t) / 12);
    phase += Math.max(1, Math.min(sr / 2, f)) / sr;
    const ph = phase % 1;
    let s;
    switch (p.wave) {
      case 'sine': s = Math.sin(2 * Math.PI * ph); break;
      case 'triangle': s = 1 - 4 * Math.abs(ph - 0.5); break;
      case 'saw': s = 2 * ph - 1; break;
      case 'noise': if (Math.floor(phase * 2) !== lastNoisePhase) { lastNoisePhase = Math.floor(phase * 2); seed = (seed * 1103515245 + 12345) >>> 0; noiseVal = seed / 2147483648 - 1; } s = noiseVal; break;
      default: s = ph < p.duty ? 0.8 : -0.8;
    }
    let env;
    if (t < p.attack) env = t / Math.max(1e-4, p.attack);
    else if (t < p.attack + p.sustain) env = 1 + p.punch * (1 - (t - p.attack) / Math.max(1e-4, p.sustain));
    else env = Math.max(0, 1 - (t - p.attack - p.sustain) / Math.max(1e-4, p.decay));
    s *= env;
    if (p.tremoloDepth > 0) s *= 1 - p.tremoloDepth * 0.5 * (1 - Math.cos(2 * Math.PI * p.tremoloRate * t));
    lp += (s - lp) * lpA; s = lp;
    if (hpA) { const y = hpA * (hpOut + s - hpIn); hpIn = s; hpOut = y; s = y; }
    if (crushStep > 1 || levels) { if (i % crushStep === 0) hold = levels ? Math.round(s * levels) / levels : s; s = hold; }
    out[i] = s * p.volume * 0.7;
  }
  return out;
}
