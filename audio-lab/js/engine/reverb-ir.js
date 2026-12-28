// Procedurally generated reverb impulse responses (no downloads): Room, Hall, Cave, Cathedral, Forest.
// Each is decaying stereo noise whose brightness fades over time, plus space-specific early reflections.

export const SPACES = {
  room: { label: 'Room', decay: 0.7, pre: 0.006, bright: 7000, darkEnd: 1500, early: [[0.011, 0.5], [0.017, 0.4], [0.023, 0.3], [0.031, 0.25]] },
  hall: { label: 'Hall', decay: 2.4, pre: 0.02, bright: 6000, darkEnd: 1200, early: [[0.023, 0.35], [0.037, 0.3], [0.051, 0.25], [0.067, 0.2]] },
  cave: { label: 'Cave', decay: 4.0, pre: 0.03, bright: 2600, darkEnd: 500, echoes: [0.09, 0.17, 0.26], early: [[0.045, 0.45], [0.09, 0.5], [0.17, 0.35], [0.26, 0.25]] },
  cathedral: { label: 'Cathedral', decay: 6.0, pre: 0.04, bright: 8000, darkEnd: 1800, early: [[0.035, 0.3], [0.061, 0.3], [0.09, 0.25], [0.12, 0.2]] },
  forest: { label: 'Forest', decay: 1.3, pre: 0.015, bright: 3800, darkEnd: 900, sparse: true, early: [[0.06, 0.25], [0.11, 0.2], [0.19, 0.15], [0.29, 0.1]] },
};

const cache = new Map(); // 'hall|44100' → AudioBuffer. Buffers aren't tied to one context, so playback, exports and blocks share them

/** Raw IR channels (pure, testable). */
export function makeIRChannels(type, sr, seed = 1) {
  const sp = SPACES[type] || SPACES.hall;
  const len = Math.round((sp.decay * 1.25 + sp.pre) * sr);
  let s = seed * 2654435761 >>> 0;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
  return [0, 1].map(ch => {
    const o = new Float32Array(len);
    let lp = 0;
    for (let i = Math.round(sp.pre * sr); i < len; i++) {
      const t = i / sr - sp.pre;
      const env = Math.exp(-6.9 * t / sp.decay);
      const fc = sp.darkEnd + (sp.bright - sp.darkEnd) * Math.exp(-3 * t / sp.decay);
      const a = Math.exp(-2 * Math.PI * fc / sr);
      let x = rand();
      if (sp.sparse && Math.abs(x) < 0.93) x *= 0.15; // leafy, uneven reflections
      lp = lp * a + x * (1 - a);
      o[i] = lp * env * (sp.sparse ? 2 : 1.4);
    }
    for (const [t, g] of sp.early) { const i = Math.round((t + (ch ? 0.0031 : 0)) * sr); if (i < len) o[i] += g * (ch ? 0.9 : 1); }
    if (sp.echoes) for (const t of sp.echoes) for (let k = 1; k < 6; k++) { const i = Math.round((t * k + ch * 0.004) * sr); if (i < len) o[i] += 0.35 * Math.pow(0.55, k); }
    return o;
  });
}

export function getIR(ctx, type) {
  const key = type + '|' + ctx.sampleRate;
  if (cache.has(key)) return cache.get(key);
  const chans = makeIRChannels(type, ctx.sampleRate, type.length);
  const b = ctx.createBuffer(2, chans[0].length, ctx.sampleRate);
  chans.forEach((c, i) => b.copyToChannel(c, i));
  cache.set(key, b);
  return b;
}
