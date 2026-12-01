// One-tap sound generators: each category picks random settings inside ranges that sound like that
// kind of effect. Seeded, so a seed always gives the same sound (handy for tests and "that one again").
import { PARAMS, byKey, cleanParams, fromSlider, toSlider, round } from './params.js';
import { renderSfx } from '../../shared/sfx-render.js';

export function rng(seed = Date.now()) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const helpers = r => ({
  range: (a, b) => a + (b - a) * r(),
  logr: (a, b) => a * Math.pow(b / a, r()),
  pick: (...xs) => xs[Math.floor(r() * xs.length)],
  chance: p => r() < p,
});

export const CATEGORIES = [
  // id 'coin' is the classic name for this sound; shown as Pickup (Kralnu games show money as K-Buks).
  { id: 'coin', icon: '✨', label: 'Pickup', hint: 'Coins, gems, points' },
  { id: 'jump', icon: '🦘', label: 'Jump' },
  { id: 'laser', icon: '🔫', label: 'Laser', hint: 'Shots, zaps' },
  { id: 'explosion', icon: '💥', label: 'Boom' },
  { id: 'powerup', icon: '⬆️', label: 'Power-up' },
  { id: 'hit', icon: '👊', label: 'Hit', hint: 'Punches, bumps' },
  { id: 'hurt', icon: '🤕', label: 'Hurt' },
  { id: 'blip', icon: '🖱️', label: 'Blip', hint: 'Menu clicks, text' },
  { id: 'random', icon: '🎲', label: 'Random' },
];

// Drum and bass sounds for loops (Phase 3). Not in the main grid; the loop editor offers them.
export const DRUMS = [
  { id: 'kick', icon: '🥁', label: 'Kick' },
  { id: 'snare', icon: '🪘', label: 'Snare' },
  { id: 'hat', icon: '🎩', label: 'Hi-hat' },
  { id: 'clap', icon: '👏', label: 'Clap' },
  { id: 'tom', icon: '🛢️', label: 'Tom' },
  { id: 'bass', icon: '🎸', label: 'Bass' },
];

const RECIPES = {
  kick: ({ range, logr }) => ({ wave: 'sine', freq: logr(110, 180), freqEnd: logr(38, 55), slideCurve: range(0.25, 0.45), attack: 0, sustain: range(0.02, 0.05), decay: range(0.18, 0.32), punch: range(0.5, 0.9), volume: 0.95 }),
  snare: ({ range, logr }) => ({ wave: 'noise', freq: logr(1500, 4000), attack: 0, sustain: range(0.01, 0.03), decay: range(0.09, 0.18), punch: range(0.3, 0.6), highpass: logr(500, 1400), lowpass: logr(5000, 11000), volume: 0.7 }),
  hat: ({ range, logr }) => ({ wave: 'noise', freq: logr(3000, 4000), attack: 0, sustain: range(0.002, 0.01), decay: range(0.025, 0.06), highpass: logr(4500, 7500), volume: 0.45 }),
  clap: ({ range, logr }) => ({ wave: 'noise', freq: logr(1500, 3500), attack: 0.002, sustain: range(0.02, 0.04), decay: range(0.1, 0.18), repeat: range(0.009, 0.014), tremoloDepth: range(0.3, 0.6), tremoloRate: 40, highpass: logr(700, 1200), lowpass: logr(3500, 6000), volume: 0.65 }),
  tom: ({ range, logr }) => { const f = logr(140, 260); return { wave: 'sine', freq: f, freqEnd: f * range(0.5, 0.65), slideCurve: range(0.4, 0.7), attack: 0, sustain: range(0.02, 0.05), decay: range(0.15, 0.3), punch: range(0.3, 0.6), volume: 0.85 }; },
  bass: ({ range, logr, pick }) => ({ wave: pick('square', 'triangle', 'saw'), freq: logr(50, 90), duty: range(0.3, 0.5), attack: 0.002, sustain: range(0.06, 0.12), decay: range(0.05, 0.12), lowpass: logr(700, 2000), volume: 0.75 }),
  coin: ({ range, logr, pick, chance }) => ({
    wave: pick('square', 'square', 'sine', 'triangle'), freq: logr(700, 1600), duty: range(0.3, 0.5),
    attack: 0, sustain: range(0.02, 0.08), decay: range(0.12, 0.35), punch: range(0.25, 0.6),
    arpAt: chance(0.85) ? range(0.03, 0.09) : 0, arpSemitones: pick(5, 7, 12, 12), volume: 0.7,
  }),
  jump: ({ range, logr, pick }) => {
    const f = logr(180, 480);
    return { wave: pick('square', 'square', 'triangle'), freq: f, freqEnd: f * range(1.6, 3.2), slideCurve: range(0.5, 1), duty: range(0.25, 0.55),
      attack: 0, sustain: range(0.05, 0.14), decay: range(0.08, 0.22), volume: 0.7 };
  },
  laser: ({ range, logr, pick, chance }) => ({
    wave: pick('square', 'saw', 'saw', 'sine'), freq: logr(700, 2400), freqEnd: logr(80, 380), slideCurve: range(0.35, 1),
    duty: range(0.1, 0.5), attack: 0, sustain: range(0.03, 0.15), decay: range(0.04, 0.2), punch: chance(0.4) ? range(0.1, 0.4) : 0,
    vibratoDepth: chance(0.25) ? range(0.2, 1) : 0, vibratoRate: range(10, 25), highpass: chance(0.4) ? logr(80, 600) : 0, volume: 0.65,
  }),
  explosion: ({ range, logr, chance }) => ({
    wave: 'noise', freq: logr(50, 260), freqEnd: chance(0.7) ? logr(18, 70) : null, slideCurve: range(0.4, 1.2),
    attack: 0, sustain: range(0.08, 0.3), decay: range(0.35, 1.1), punch: range(0.3, 0.8),
    lowpass: logr(700, 5000), crush: chance(0.35) ? range(0.05, 0.35) : 0, volume: 0.85,
  }),
  powerup: ({ range, logr, pick, chance }) => {
    const f = logr(250, 600);
    return { wave: pick('square', 'triangle', 'saw'), freq: f, freqEnd: f * range(1.8, 4), slideCurve: range(0.6, 1.4), duty: range(0.3, 0.5),
      attack: 0, sustain: range(0.2, 0.45), decay: range(0.1, 0.3), repeat: chance(0.7) ? range(0.06, 0.15) : 0,
      vibratoDepth: chance(0.3) ? range(0.1, 0.5) : 0, vibratoRate: range(5, 12), volume: 0.65 };
  },
  hit: ({ range, logr, pick }) => ({
    wave: pick('noise', 'noise', 'square', 'saw'), freq: logr(90, 420), freqEnd: logr(35, 150), slideCurve: range(0.4, 1),
    attack: 0, sustain: range(0.01, 0.05), decay: range(0.05, 0.18), punch: range(0.3, 0.7), lowpass: logr(1500, 9000), volume: 0.8,
  }),
  hurt: ({ range, logr, pick }) => {
    const f = logr(260, 650);
    return { wave: pick('saw', 'square', 'square'), freq: f, freqEnd: f * range(0.25, 0.5), slideCurve: range(0.6, 1.2), duty: range(0.2, 0.5),
      attack: 0, sustain: range(0.04, 0.12), decay: range(0.1, 0.25), punch: range(0, 0.3), crush: range(0.1, 0.45), volume: 0.7 };
  },
  blip: ({ range, logr, pick }) => ({
    wave: pick('square', 'square', 'sine', 'triangle'), freq: logr(380, 1300), duty: range(0.3, 0.5),
    attack: 0, sustain: range(0.01, 0.05), decay: range(0.02, 0.08), volume: 0.6,
  }),
  random: (h, r) => {
    const p = { wave: h.pick('square', 'triangle', 'sine', 'saw', 'noise') };
    for (const d of PARAMS) {
      if (d.key === 'volume') continue;
      if (d.off != null && !h.chance(0.3)) { p[d.key] = d.off; continue; }
      if (d.nullable && h.chance(0.4)) { p[d.key] = null; continue; }
      p[d.key] = fromSlider(d, r());
    }
    p.sustain = Math.min(p.sustain, 0.6); p.decay = Math.min(p.decay, 0.9); p.attack = Math.min(p.attack, 0.15);
    // Filters must leave a band open, or the sound comes out silent.
    p.lowpass = Math.max(p.lowpass, 900);
    if (p.highpass > p.lowpass * 0.4) p.highpass = 0;
    p.volume = 0.65;
    return p;
  },
};

/** New settings for a category. */
export function generate(category, seed = Date.now()) {
  const r = rng(seed);
  const recipe = RECIPES[category] || RECIPES.random;
  let p;
  for (let tries = 0; tries < 12; tries++) {
    p = cleanParams(recipe(helpers(r), r));
    for (const d of PARAMS) if (p[d.key] != null) p[d.key] = round(p[d.key], Math.max(3, d.digits));
    // Never hand out a (nearly) silent sound: listen to it at a low rate and try again if so.
    const a = renderSfx(p, 8000);
    let pk = 0; for (const v of a) pk = Math.max(pk, Math.abs(v));
    if (pk > 0.08) break;
  }
  return p;
}

/**
 * Small random changes to every setting (amount 0..1 of each slider's travel), same wave.
 * "Off" settings stay off, so a coin doesn't suddenly get vibrato.
 */
export function mutate(params, amount = 0.08, seed = Date.now()) {
  const r = rng(seed), p = { ...params };
  for (const d of PARAMS) {
    const v = p[d.key];
    if (v == null || (d.off != null && v === d.off) || d.key === 'volume') continue;
    const u = toSlider(d, v) + (r() * 2 - 1) * amount;
    p[d.key] = fromSlider(d, u);
    if (d.off != null && p[d.key] === d.off) p[d.key] = v; // don't switch it off by accident
  }
  return cleanParams(p);
}

/** Category names for automatic sound names ("Pickup 3"). */
export const labelOf = id => ([...CATEGORIES, ...DRUMS].find(c => c.id === id) || { label: 'Sound' }).label;
export { byKey };
