// Music theory helpers: notes, scales, scale lock, diatonic chords, progressions, quantise, humanise.
// Pure functions (no DOM / Web Audio) so they are unit-tested in Node.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const ROOTS = NOTE_NAMES;

export const midiToFreq = n => 440 * Math.pow(2, (n - 69) / 12);
export const noteName = n => NOTE_NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
export const isBlack = n => [1, 3, 6, 8, 10].includes(((n % 12) + 12) % 12);
export const rootIndex = root => Math.max(0, NOTE_NAMES.indexOf(root));

/** Scales as semitone offsets from the root. Labels are plain English. */
export const SCALES = {
  major: { label: 'Major (happy)', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Minor (sad / serious)', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonicMinor: { label: 'Harmonic minor (dramatic)', steps: [0, 2, 3, 5, 7, 8, 11] },
  dorian: { label: 'Dorian (adventurous)', steps: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'Phrygian (dark / desert)', steps: [0, 1, 3, 5, 7, 8, 10] },
  lydian: { label: 'Lydian (dreamy)', steps: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { label: 'Mixolydian (heroic rock)', steps: [0, 2, 4, 5, 7, 9, 10] },
  majorPentatonic: { label: 'Major pentatonic (can\'t go wrong)', steps: [0, 2, 4, 7, 9] },
  minorPentatonic: { label: 'Minor pentatonic (can\'t go wrong)', steps: [0, 3, 5, 7, 10] },
  blues: { label: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
  chromatic: { label: 'Chromatic (every note)', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
};

export function inScale(note, key) {
  const sc = SCALES[key.scale] || SCALES.major;
  const rel = (((note - rootIndex(key.root)) % 12) + 12) % 12;
  return sc.steps.includes(rel);
}

/** Nearest note in the scale (ties go up). */
export function snapToScale(note, key) {
  if (inScale(note, key)) return note;
  for (let d = 1; d < 12; d++) {
    if (inScale(note + d, key)) return note + d;
    if (inScale(note - d, key)) return note - d;
  }
  return note;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/**
 * Diatonic triads (or 7ths) on each degree of a 7-note scale. Pentatonic/blues/chromatic scales borrow
 * the chords of their parent major/minor scale so the helper always has 7 pads.
 * Returns [{ degree, label, name, notes:[midi...] }] around `baseOctave` (C4 = 60).
 */
export function diatonicChords(key, { sevenths = false, base = 60 } = {}) {
  let sc = SCALES[key.scale] || SCALES.major;
  if (sc.steps.length !== 7) sc = /minor|blues/i.test(key.scale) ? SCALES.minor : SCALES.major;
  const st = sc.steps, root = rootIndex(key.root);
  const start = base + root - (root > 5 ? 12 : 0);
  return st.map((_, deg) => {
    const pick = k => { const i = deg + k; return st[i % 7] + 12 * Math.floor(i / 7); };
    const iv = [pick(0), pick(2), pick(4)].concat(sevenths ? [pick(6)] : []);
    const notes = iv.map(x => start + x);
    const third = iv[1] - iv[0], fifth = iv[2] - iv[0];
    let quality = third === 4 ? (fifth === 8 ? 'aug' : 'maj') : (fifth === 6 ? 'dim' : 'min');
    let label = ROMAN[deg];
    if (quality === 'min' || quality === 'dim') label = label.toLowerCase();
    if (quality === 'dim') label += '°';
    if (quality === 'aug') label += '+';
    const rootName = NOTE_NAMES[(root + st[deg]) % 12];
    const name = rootName + (quality === 'min' ? 'm' : quality === 'dim' ? 'dim' : quality === 'aug' ? 'aug' : '') + (sevenths ? '7' : '');
    return { degree: deg, label, name, quality, notes };
  });
}

/** Preset progressions, as scale degrees (0 = I). Each step is one bar unless `beats` says otherwise. */
export const PROGRESSIONS = [
  { id: 'heroic', name: 'Heroic', mood: 'brave, uplifting', scale: 'major', degrees: [0, 4, 5, 3] },
  { id: 'sad', name: 'Sad', mood: 'gentle, sad', scale: 'minor', degrees: [0, 5, 2, 6] },
  { id: 'mysterious', name: 'Mysterious', mood: 'curious, unsettled', scale: 'minor', degrees: [0, 3, 5, 4] },
  { id: 'battle', name: 'Battle', mood: 'tense, driving', scale: 'minor', degrees: [0, 6, 5, 6] },
  { id: 'town', name: 'Cosy town', mood: 'warm, safe', scale: 'major', degrees: [0, 3, 0, 4] },
  { id: 'victory', name: 'Victory', mood: 'triumphant', scale: 'major', degrees: [3, 4, 0, 0] },
  { id: 'dreamy', name: 'Dreamy', mood: 'floaty, magical', scale: 'major', degrees: [0, 2, 3, 3] },
  { id: 'dungeon', name: 'Dungeon', mood: 'dark, creeping', scale: 'minor', degrees: [0, 0, 5, 4] },
];

/**
 * Quantise notes in place-safe way (returns new notes).
 * grid: beats (0.25 = 1/16). strength 0..1 (1 = fully on grid). lengths: also snap note lengths.
 */
export function quantize(notes, grid, { strength = 1, lengths = false } = {}) {
  return notes.map(n => {
    const target = Math.round(n.start / grid) * grid;
    const start = n.start + (target - n.start) * strength;
    let length = n.length;
    if (lengths) {
      const lt = Math.max(grid, Math.round(n.length / grid) * grid);
      length = n.length + (lt - n.length) * strength;
    }
    return { ...n, start: Math.max(0, start), length: Math.max(0.01, length) };
  });
}

/** Small random timing/velocity changes so quantised parts don't sound robotic. amount 0..1. rand injectable for tests. */
export function humanize(notes, amount = 0.3, rand = Math.random) {
  return notes.map(n => ({
    ...n,
    start: Math.max(0, n.start + (rand() * 2 - 1) * 0.03 * amount * 4 * 0.25),
    velocity: Math.min(1, Math.max(0.05, n.velocity + (rand() * 2 - 1) * 0.15 * amount)),
  }));
}

/** Note-length choices for drawing and step input, in beats. */
export const NOTE_LENGTHS = [
  { id: '1', label: '1/4', beats: 1 }, { id: '0.5', label: '1/8', beats: 0.5 }, { id: '0.25', label: '1/16', beats: 0.25 },
  { id: '0.125', label: '1/32', beats: 0.125 }, { id: '2', label: '1/2', beats: 2 }, { id: '4', label: '1 bar', beats: 4 },
  { id: '0.3333', label: '1/8 triplet', beats: 1 / 3 }, { id: '0.1667', label: '1/16 triplet', beats: 1 / 6 },
];

/** Arpeggiator note order. held: sorted midi notes. Returns the sequence for one cycle. */
export function arpSequence(held, mode = 'up', octaves = 1) {
  const base = [...new Set(held)].sort((a, b) => a - b);
  if (!base.length) return [];
  const all = [];
  for (let o = 0; o < octaves; o++) for (const n of base) all.push(n + 12 * o);
  if (mode === 'down') return all.reverse();
  if (mode === 'updown') return all.length > 1 ? all.concat(all.slice(1, -1).reverse()) : all;
  return all; // 'up' and 'random' (random picks from this list at play time)
}
