// Palette presets for the colour picker: shading ramps (shadows lean cool, lights lean warm), game-style sets
// and moody scene palettes. All hand-picked or generated here. The chosen palette is remembered in settings.
import { hsvToHex } from './model.js';

/** A 5-step ramp for a hue: darks shift towards blue/purple and lose a little saturation, lights shift towards yellow. */
export function ramp(hue, sat = 0.75, steps = 5) {
  const out = [];
  const towards = (h, target, k) => { let d = ((target - h + 540) % 360) - 180; return (h + d * k + 360) % 360; };
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);                      // 0 = darkest, 1 = lightest
    const h = t < 0.5 ? towards(hue, 250, (0.5 - t) * 0.5) : towards(hue, 55, (t - 0.5) * 0.4);
    const s = sat * (t < 0.5 ? 0.85 + t * 0.3 : 1 - (t - 0.5) * 0.9);
    const v = 0.22 + t * 0.76;
    out.push(hsvToHex(h, Math.max(0, Math.min(1, s)), Math.min(1, v)));
  }
  return out;
}

const RAMP_HUES = [[0, 0.78, 'Red'], [24, 0.8, 'Orange'], [48, 0.75, 'Yellow'], [110, 0.6, 'Green'], [172, 0.6, 'Teal'], [212, 0.7, 'Blue'], [272, 0.55, 'Purple'], [22, 0.45, 'Skin'], [30, 0.12, 'Warm grey']];

export const PALETTES = [
  { id: 'basic', label: 'Basic', note: 'The everyday set.', colors: ['#000000', '#3a3a40', '#7d7f87', '#c4c6cc', '#ffffff', '#5b3a29', '#a8714a', '#f2c6a0', '#2f5d3a', '#6fa356', '#2f6fb3', '#9cc9f0', '#b3242f', '#ff8a3d', '#ffd23f', '#7c5cff'] },
  { id: 'ramps', label: 'Shading ramps', note: 'Each row goes dark to light. Shadows lean cooler (bluer), lights lean warmer (yellower): that\'s why shading with them never looks muddy.', cols: 5, colors: RAMP_HUES.flatMap(([h, s]) => ramp(h, s)), rows: RAMP_HUES.map(r => r[2]) },
  { id: 'handheld', label: 'Handheld green', note: 'Four greens, like an old handheld console screen. A great challenge: shade anything with just 4 colours.', colors: ['#0f2a12', '#2f5a2a', '#7aa02a', '#c4d86a'] },
  { id: 'retro16', label: 'Retro 16', note: 'A bright, all-round 16-colour set for pixel art.', colors: ['#16171f', '#3b2b4a', '#7a3b5c', '#c4504f', '#ee8f4a', '#f6d36b', '#9bd65d', '#3f9e5a', '#26616b', '#2b3f80', '#4a7fd8', '#7ed0f0', '#f2f0e6', '#a3adbd', '#626b80', '#383d52'] },
  { id: 'dungeon', label: 'Dungeon', note: 'Cold stone, warm torchlight, a splash of blood red and magic blue.', colors: ['#0e0d14', '#231f2e', '#3a3346', '#5a5266', '#857b8c', '#b3a9a8', '#4a2f24', '#7a4a2c', '#b8742f', '#e0a64a', '#2d4a3a', '#4f7a52', '#7a1f2b', '#b8323a', '#3c5a8a', '#9ad0e8'] },
  { id: 'forest', label: 'Forest', note: 'Greens from deep shade to sunlit leaves, bark browns and a few flower accents.', colors: ['#10180f', '#1f3320', '#2f5230', '#467a3c', '#6fa84a', '#a8d06a', '#e3f0a0', '#3a2a1c', '#5e4129', '#8a6238', '#b88c55', '#5a6e7a', '#8fa8b0', '#d9c8a0', '#c25a3a', '#f0b45a'] },
  { id: 'sunset', label: 'Sunset', note: 'Purple sky down to glowing orange: try a silhouette scene against it.', colors: ['#1b1235', '#3a1c52', '#6a2463', '#a32f63', '#d9485b', '#f2705a', '#f79c5c', '#fbc66a', '#fde8a0', '#2c2a4a', '#4b3f72', '#7d5f9c', '#2a1a2a', '#4a2a3a', '#ffd9b0', '#fff4e0'] },
  { id: 'ocean', label: 'Ocean', note: 'Deep water to shallow turquoise, with sand and a coral accent.', colors: ['#08142a', '#0d2a4a', '#124a72', '#1a6f9a', '#2c9ac0', '#5cc4dc', '#9ae6ee', '#e0fbfa', '#0a3a3a', '#13625a', '#2a9478', '#60c49a', '#f2e2b8', '#d4b483', '#ff8a5c', '#ffffff'] },
  { id: 'skin', label: 'Skin tones', note: 'Light to deep skin tones, each with a shadow colour that leans red-purple rather than grey.', cols: 4, colors: ['#ffe8d6', '#f6c9a8', '#d99a7a', '#b06a5a', '#f2cba0', '#d9a070', '#b0744e', '#7a4a3a', '#c88a5a', '#a0663e', '#7a4a2c', '#4a2a22', '#8a5a3a', '#6a4028', '#4a2a1c', '#2a1814'] },
  { id: 'metal', label: 'Metal and stone', note: 'Steel, gold and copper ramps plus stone greys: for swords, armour, coins and castles.', cols: 6, colors: ['#0f1014', '#2a2d36', '#4a4f5c', '#717888', '#a0a8b8', '#e4eaf4', '#2a1a08', '#6a4810', '#b07c1a', '#e0b23a', '#f8dc80', '#fff6d0', '#2a120a', '#6a2e18', '#a85a30', '#d88a58', '#f4c09a', '#fff0e0'] },
  { id: 'candy', label: 'Pastel candy', note: 'Soft and cute: for cosy games, slimes and sweets.', colors: ['#2b2140', '#5a4a7a', '#8e7ab5', '#c4a8e8', '#f2d4ff', '#ff9ec4', '#ffc4d8', '#ffe0b8', '#fff6c4', '#c8f0c0', '#9ee6d8', '#a8d8ff', '#7aa8f0', '#ffffff', '#f0e6ff', '#e0d0f0'] },
];
export const paletteById = id => PALETTES.find(p => p.id === id) || PALETTES[0];
