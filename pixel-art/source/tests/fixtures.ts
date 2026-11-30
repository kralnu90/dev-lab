import { createSprite, getCel, Sprite } from '../src/core/sprite';
import { PRESET_PALETTES } from '../src/core/palettes';

/**
 * Test sprite: 16×16, 2 layers ("Background" bottom, "Hero" top at 50%),
 * 3 frames (100, 200, 300 ms), PICO-8 palette.
 *  - Background: a dark-blue 16×4 floor strip in every frame.
 *  - Hero: a 4×4 red square that moves 3 px right each frame (x = 2, 5, 8).
 */
export function buildTestSprite(): Sprite {
  const pico = PRESET_PALETTES[0];
  const sp = createSprite({ name: 'kpl-test', width: 16, height: 16, palette: pico.colors, paletteName: 'PICO-8' });
  sp.layers[0].name = 'Background';
  sp.layers.push({ id: sp.nextId++, name: 'Hero', visible: true, opacity: 128 });
  sp.frames[0].duration = 100;
  sp.frames.push({ id: sp.nextId++, duration: 200 }, { id: sp.nextId++, duration: 300 });
  const floor = pico.colors[1], hero = pico.colors[8];
  sp.frames.forEach((f, i) => {
    const bg = getCel(sp, sp.layers[0].id, f.id);
    for (let y = 12; y < 16; y++) for (let x = 0; x < 16; x++) bg[y * 16 + x] = floor;
    const fg = getCel(sp, sp.layers[1].id, f.id);
    for (let y = 6; y < 10; y++) for (let x = 0; x < 4; x++) fg[y * 16 + 2 + i * 3 + x] = hero;
  });
  return sp;
}

