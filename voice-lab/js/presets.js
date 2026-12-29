// The built-in voices. Each is a starting point for a typical adult male speaking voice (about 85 to 140 Hz).
// Values not listed are the defaults in params.js. Tuned against measurements (see NOTES.md, session 43); the last
// word is Kris's ears.
import { cleanVoice } from './params.js';

export const TIPS = {
  female: 'Speak softer and a little higher in your throat, not falsetto. Smile slightly, lighten the chest, let the tool do the rest. Shouting breaks the illusion: record the line calm and add energy with speed and brightness.',
  deep: 'Slow down, speak from the chest, leave gaps. Growl quietly: the Roughness slider adds the rest without wrecking your throat.',
  goblin: 'Nasal and quick beats high and squeaky. Grin while you say it.',
  general: 'Same distance from the mic every take. Quiet room, soft furnishings: a phone on a cushion beats a fancy mic in a tiled kitchen.',
  hero: 'Stand up, chin level, talk to someone across the room. Keen, not shouty.',
  flat: 'Say it flat and even, one word at a time, with clean consonants. The tool does the rest.',
};

const P = (id, icon, name, about, tip, voice) => ({ id, icon, name, about, tip, voice: Object.freeze(cleanVoice(voice)) });

export const PRESETS = [
  P('natural', '🎙️', 'Natural', 'Your own voice, tidied up', 'general', {}),
  P('female-lead', '👩', 'Female Lead', 'Clear, confident heroine', 'female', { pitch: 4, size: 18, speed: 102, melody: 115, warmth: -5, brightness: 2, mid: 1.5, air: 14, deess: 50, comp: 40 }),
  P('female-soft', '🌸', 'Female Soft', 'Gentle healer or companion', 'female', { pitch: 3, size: 22, speed: 98, melody: 110, warmth: -3, brightness: 1, air: 30, space: 6, reverbSize: 25, deess: 55, comp: 45 }),
  P('villainess', '🥀', 'Villainess', 'Low, slow and in control', 'female', { pitch: 2, size: 12, speed: 94, melody: 125, warmth: -2, brightness: 3, mid: 2, rough: 6, air: 10, space: 16, reverbSize: 45, deess: 45, comp: 45 }),
  P('elder-woman', '👵', 'Elder Woman', 'Wise, thin and a little worn', 'female', { pitch: 3, size: 8, speed: 92, melody: 120, warmth: -6, brightness: 1, mid: 2, nasal: 14, rough: 18, air: 6, comp: 35 }),
  P('elf', '🧝', 'Elf', 'Light, bright, faintly magical', 'female', { pitch: 3, size: 15, speed: 100, melody: 110, warmth: -4, brightness: 4, air: 14, chorus: 14, space: 14, reverbSize: 50, deess: 50 }),
  P('witch', '🧙‍♀️', 'Witch', 'Nasal, cracked, up to something', 'goblin', { pitch: 2, size: 10, speed: 95, melody: 155, warmth: -4, brightness: 2, mid: 2, nasal: 48, rough: 30, space: 8, reverbSize: 40, comp: 25 }),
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
export const tipFor = id => TIPS[(PRESET_BY_ID[id] || {}).tip || 'general'];
/** The five voices "Test my voice" plays back, after Natural. */
export const TEST_PRESETS = ['natural', 'female-lead', 'female-soft', 'villainess', 'deep-narrator', 'goblin'];
