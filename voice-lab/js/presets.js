// The built-in voices. Each is a starting point for a typical adult male speaking voice (about 85 to 140 Hz).
// Values not listed are the defaults in params.js. Tuned against measurements (see NOTES.md, session 43); the last
// word is Kris's ears.
import { cleanVoice, sameVoice } from './params.js';
import { clamp } from './dsp/util.js';

export const TIPS = {
  female: 'Speak softer and a little higher in your throat, not falsetto. Smile slightly, lighten the chest, let the tool do the rest. Shouting breaks the illusion: record the line calm and add energy with speed and brightness.',
  deep: 'Slow down, speak from the chest, leave gaps. Growl quietly: the Roughness slider adds the rest without wrecking your throat.',
  goblin: 'Nasal and quick beats high and squeaky. Grin while you say it.',
  general: 'Same distance from the mic every take. Quiet room, soft furnishings: a phone on a cushion beats a fancy mic in a tiled kitchen.',
  hero: 'Stand up, chin level, talk to someone across the room. Keen, not shouty.',
  flat: 'Say it flat and even, one word at a time, with clean consonants. The tool does the rest.',
};

/* ---------- Fit to my voice ----------
 * The six women below aim at a place, not a distance: `fit.hz` is where the pitch should land and `fit.throat` how
 * small the throat should sound (1 = a typical man, real women are about 1.03 to 1.12; see dsp/measure.js). The
 * target sits past the real women's on purpose: a man's voice keeps other manly traits that have to be outweighed,
 * and a deep one more so, so up to 0.08 is added, all of it at 95 Hz and none from 120 Hz up.
 * Without a measured voice the plain settings are used. Everyone else in the list is the same with or without. */
let mine = null, before = [];
const goodFit = m => (m && m.hz > 40 && m.hz < 500 && m.throat > 0.7 && m.throat < 1.4 ? { hz: +m.hz, throat: +m.throat } : null);
/** The measured voice ({ hz, throat }) or null; `past` = earlier measurements, so voices made with them are still recognised. */
export const setFit = (m, past = []) => { mine = goodFit(m); before = past.map(goodFit).filter(Boolean); };
export const getFit = () => mine;
export function fitVoice(base, fit, m) {
  if (!fit || !m) return base;
  const already = m.hz > 160 && m.throat > 1.02; // this is a woman's voice: only a touch of character is needed
  const throat = 0.985 + 0.6 * (m.throat - 0.985); // a short recording measures this to about 4%: lean towards a typical man
  const pitch = 12 * Math.log2(fit.hz / m.hz), size = already ? 5 : ((fit.throat + 0.08 * clamp((120 - m.hz) / 25, 0, 1)) / throat - 1) * 100;
  return Object.freeze(cleanVoice({ ...base, pitch: clamp(pitch, already ? -1 : 0, 12), size: clamp(size, 0, 40) }));
}

/** `voice` is the one to use (fitted if it can be), `base` the plain one, `was` earlier releases' settings. */
const P = (id, icon, name, about, tip, voice, fit = null, was = []) => { const base = Object.freeze(cleanVoice(voice)); let key = null, made = base;
  return { id, icon, name, about, tip, fit, base, was: was.map(w => cleanVoice({ ...voice, ...w })), get voice() { if (!fit || !mine) return base; const k = `${mine.hz}/${mine.throat}`; if (k !== key) { key = k; made = fitVoice(base, fit, mine); } return made; } }; };

export const PRESETS = [
  P('natural', '🎙️', 'Natural', 'Your own voice, tidied up', 'general', {}),
  P('female-lead', '👩', 'Female Lead', 'Clear, confident heroine', 'female', { pitch: 6, size: 30, speed: 102, melody: 115, warmth: -5, brightness: 2, mid: 1.5, air: 14, deess: 50, comp: 40 }, { hz: 172, throat: 1.22 }, [{ pitch: 4, size: 18 }]),
  P('female-soft', '🌸', 'Female Soft', 'Gentle healer or companion', 'female', { pitch: 5, size: 31, speed: 98, melody: 110, warmth: -3, brightness: 1, air: 30, space: 6, reverbSize: 25, deess: 55, comp: 45 }, { hz: 164, throat: 1.23 }, [{ pitch: 3, size: 22 }]),
  P('villainess', '🥀', 'Villainess', 'Low, slow and in control', 'female', { pitch: 2, size: 12, speed: 94, melody: 125, warmth: -2, brightness: 3, mid: 2, rough: 6, air: 10, space: 16, reverbSize: 45, deess: 45, comp: 45 }, { hz: 152, throat: 1.22 }),
  P('elder-woman', '👵', 'Elder Woman', 'Wise, thin and a little worn', 'female', { pitch: 3, size: 8, speed: 92, melody: 120, warmth: -6, brightness: 1, mid: 2, nasal: 14, rough: 18, air: 6, comp: 35 }, { hz: 160, throat: 1.2 }),
  P('elf', '🧝', 'Elf', 'Light, bright, faintly magical', 'female', { pitch: 3, size: 15, speed: 100, melody: 110, warmth: -4, brightness: 4, air: 14, chorus: 14, space: 14, reverbSize: 50, deess: 50 }, { hz: 178, throat: 1.23 }),
  P('witch', '🧙‍♀️', 'Witch', 'Nasal, cracked, up to something', 'goblin', { pitch: 2, size: 10, speed: 95, melody: 155, warmth: -4, brightness: 2, mid: 2, nasal: 48, rough: 30, space: 8, reverbSize: 40, comp: 25 }, { hz: 160, throat: 1.22 }),
  P('young-hero', '🦸', 'Young Hero', 'Keen and bright, clearly an adult', 'hero', { pitch: 2, size: 10, speed: 104, melody: 110, warmth: -2, brightness: 3, mid: 1.5, comp: 45 }),
  P('knight', '🛡️', 'Knight', 'Helmet on, visor down', 'deep', { pitch: -1, size: -5, speed: 100, radio: 34, space: 34, reverbSize: 4, echo: 0, warmth: 1, mid: 2, comp: 60 }),
  P('tavern-keeper', '🍺', 'Tavern Keeper', 'Warm, chesty and friendly', 'deep', { pitch: -2, size: -8, speed: 98, melody: 110, warmth: 5, brightness: -1, rough: 6, space: 5, reverbSize: 30, comp: 45 }),
  P('deep-narrator', '📖', 'Deep Narrator', 'Weight and authority', 'deep', { pitch: -4, size: -12, speed: 94, warmth: 4, brightness: 2, mid: 1, space: 7, reverbSize: 22, comp: 50, deess: 45 }),
  P('dwarf-smith', '⚒️', 'Dwarf Smith', 'Gravel and a barrel chest', 'deep', { pitch: -5, size: -18, speed: 96, melody: 115, warmth: 4, brightness: 3, mid: 2.5, rough: 38, space: 6, reverbSize: 28, comp: 50 }),
  P('goblin', '👺', 'Goblin', 'Nasal, scratchy, quick', 'goblin', { pitch: 6, size: 25, speed: 108, melody: 145, warmth: -6, brightness: 2, mid: 2, nasal: 42, rough: 26, comp: 45 }),
  P('orc', '👹', 'Orc / Brute', 'All growl, no neck', 'deep', { pitch: -7, size: -25, speed: 92, warmth: 3, brightness: 5, mid: 4, rough: 58, shadow: 26, space: 8, reverbSize: 35, comp: 55 }),
  P('demon', '😈', 'Demon', 'Two voices, one very large room', 'deep', { pitch: -8, size: -20, speed: 90, melody: 90, warmth: 3, brightness: 4, mid: 3, rough: 20, shadow: 30, chorus: 16, space: 20, reverbSize: 62, comp: 50 }),
  P('ghost', '👻', 'Ghost', 'Thin, distant, not quite there', 'female', { pitch: 3, size: 10, speed: 92, melody: 85, warmth: -8, brightness: 1, air: 26, chorus: 24, shadow: 6, shadowDir: 'up', space: 28, reverbSize: 64, echo: 12, echoTime: 420, deess: 60 }),
  P('robot', '🤖', 'Robot', 'One note, all metal', 'flat', { melody: 0, robot: 62, radio: 26, brightness: 2, comp: 70 }),
  P('radio', '📻', 'Radio Operator', 'Come in, over', 'flat', { radio: 100, rough: 6, comp: 70 }),
];
export const PRESET_BY_ID = Object.fromEntries(PRESETS.map(p => [p.id, p]));
/** Is this exactly the preset, but from before it was fitted (or from an earlier release or measurement)? */
export const isOlder = (p, voice) => !!p && !!p.fit && !sameVoice(p.voice, voice) && [p.base, ...p.was, ...before.map(m => fitVoice(p.base, p.fit, m))].some(v => sameVoice(v, voice));
export const tipFor = id => TIPS[(PRESET_BY_ID[id] || {}).tip || 'general'];
/** The five voices "Test my voice" plays back, after Natural. */
export const TEST_PRESETS = ['natural', 'female-lead', 'female-soft', 'villainess', 'deep-narrator', 'goblin'];
