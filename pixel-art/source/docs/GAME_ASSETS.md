# Using exported sprites in HTML/JS games

**Export → Sprite sheet + JSON** gives two files:

- `hero-walk-sheet.png` – every frame side by side (or in a grid)
- `hero-walk-sheet.json` – where each frame is and how long it shows

The JSON uses the same "array" layout as Aseprite's own sheet export:

```json
{
  "frames": [
    { "filename": "hero-walk-0", "frame": { "x": 0, "y": 0, "w": 16, "h": 16 }, "duration": 100, ... },
    { "filename": "hero-walk-1", "frame": { "x": 16, "y": 0, "w": 16, "h": 16 }, "duration": 100, ... }
  ],
  "meta": { "image": "hero-walk-sheet.png", "size": { "w": 32, "h": 16 }, "scale": "1", ... }
}
```

## Minimal loader

```js
async function loadSprite(base) {            // e.g. 'sprites/hero-walk-sheet'
  const data = await (await fetch(`${base}.json`)).json();
  const img = new Image();
  img.src = `${base}.png`;
  await img.decode();
  return { img, frames: data.frames, i: 0, t: 0 };
}

function updateSprite(s, dtMs) {
  s.t += dtMs;
  while (s.t >= s.frames[s.i].duration) {
    s.t -= s.frames[s.i].duration;
    s.i = (s.i + 1) % s.frames.length;
  }
}

function drawSprite(ctx, s, x, y, scale = 1) {
  const f = s.frames[s.i].frame;
  ctx.imageSmoothingEnabled = false;           // keep pixels crisp
  ctx.drawImage(s.img, f.x, f.y, f.w, f.h, Math.round(x), Math.round(y), f.w * scale, f.h * scale);
}
```

## File names

| File | Name |
|---|---|
| Source | `hero-walk.aseprite` |
| Still (current frame) | `hero-walk.png` |
| Animation | `hero-walk.gif` |
| Sheet | `hero-walk-sheet.png` + `hero-walk-sheet.json` |
| Scaled | `@2x`, `@4x`, `@8x` before the extension, e.g. `hero-walk-sheet@2x.png` |

Names are the sprite name in lowercase with dashes, so "Hero Walk" becomes
`hero-walk`.
