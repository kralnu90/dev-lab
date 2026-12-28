// Newest first. Entries from 0.25.0 on are Dev Lab versions; the ones below 1.0 are from before Pixel Art joined the
// lab, when it was its own app (Kralnu Pixel Labs).
export const CHANGELOG: { version: string; date: string; items: string[] }[] = [
  {
    version: '0.35.0',
    date: '2026-12-28',
    items: ['No Pixel Art changes (Audio Lab got 🧩 Blocks: build a tune by stacking ready-made loops).'],
  },
  {
    version: '0.34.0',
    date: '2026-12-17',
    items: ['No Pixel Art changes (Audio Lab\'s Keys got a phone and tablet layout, ● Record in a strip above the keys, Replace takes and ⏺ Capture).'],
  },
  {
    version: '0.33.0',
    date: '2026-12-17',
    items: ['No Pixel Art changes (Studio Art got Merge visible and a fairer Merge down).'],
  },
  {
    version: '0.32.0',
    date: '2026-12-17',
    items: ['Layers: Merge down (this layer into the one below) and Merge visible (every showing layer into one; hidden layers stay). Every frame, the picture stays exactly the same (layer opacity is blended in), and Undo splits them again.'],
  },
  {
    version: '0.31.0',
    date: '2026-12-17',
    items: [
      'Copy, Cut and Paste in the Select menu (Ctrl+C / X / V): copies the selection, or the whole layer, to the Dev Lab clipboard, so you can paste it into Studio Art, Tileset Creator or Storyboard.',
      'Paste brings in what you copied in any Dev Lab tool (or a picture from another app with Ctrl+V), in the middle and ready to drag; too big for the sprite, it\'s shrunk to fit.',
    ],
  },
  {
    version: '0.30.0',
    date: '2026-12-17',
    items: ['Export → Send to Yard: your sprite lives in the little pixel world on the Dev Lab\'s main menu. Choose whether it stays put, walks, hops or floats, or only comes out at night. A tag called "open" or "tap" plays when you tap it there.'],
  },
  {
    version: '0.29.1',
    date: '2026-12-17',
    items: ['No Pixel Art changes (the lab\'s main menu now says when it has been updated).'],
  },
  {
    version: '0.29.0',
    date: '2026-12-17',
    items: ['Android app: Update now downloads and installs the new version for you (through the Dev Lab\'s main menu), instead of opening the releases page.'],
  },
  {
    version: '0.28.1',
    date: '2026-12-17',
    items: ['No Pixel Art changes (lab fix: a false "could not load" box on the main menu).'],
  },
  {
    version: '0.28.0',
    date: '2026-12-16',
    items: [
      'Linux app: every sprite is also an .aseprite file in ~/Kralnu Dev Lab/Pixel Art, written a moment after each save and named after the sprite. Open them in Aseprite, back them up or copy them in; a file that\'s new or changed comes in when you open Pixel Art.',
      'Linux app: sprites from your phone (saved to Google Drive by the Android app, seen through ~/KralnuDrive) come in automatically and are saved on the laptop too. If a sprite changed on both, the phone\'s copy comes in as "(from phone)" so nothing is lost. The laptop only reads the Drive folder.',
      'Deleting a sprite (or Reset) moves its file to ~/Kralnu Dev Lab/.trash, never deletes it.',
    ],
  },
  {
    version: '0.27.1',
    date: '2026-12-16',
    items: ['Android app: Connect Google account (Settings → Google Drive) no longer fails with "you cannot use scopes without modifying the main activity".'],
  },
  {
    version: '0.27.0',
    date: '2026-12-15',
    items: [
      'Animation tags: frame menu → Tags. Name a run of frames ("walk", "idle"), choose Loop, Once or Ping-pong (and Backwards), pick a colour. Tags show as coloured bars on the timeline.',
      'Hold ▶ to choose what plays: all frames or one tag. The play button remembers it.',
      'Export → Godot: the sprite sheet plus a SpriteFrames .tres for an AnimatedSprite2D, with "default" and one animation per tag, keeping each frame\'s timing.',
      'Tags are saved in .aseprite files (and read from Aseprite\'s) and listed in the sprite sheet JSON like Aseprite does.',
      'Export → Send to Tileset Creator: opens your sprite there, ready to cut into tiles in a new map or one of yours.',
      'Touch and hold the drawing to pick its colour (finger or pen; turn it off in the eye menu).',
    ],
  },
  {
    version: '0.26.0',
    date: '2026-12-15',
    items: [
      'Shade brush (Draw group): each pixel you brush moves one step lighter along your palette, staying in its colour family. Tap the tool again to switch to Darken, or to Follow palette order so it steps through your ramps exactly as you laid them out. Each pixel moves once per stroke, so brush again for another step.',
      'Shade ramp maker in Palette → Mix: shadows and highlights around colour A, with hue shift (cool shadows, warm light) and contrast sliders. Add it to your palette, then shade with it.',
      'Check my pixels (👁 View menu): circles stray pixels, doubled corners and lumpy curves (on 1-pixel lines and around the edge of solid shapes) on the frame you\'re on, and lists colours that look almost the same: tap the one to keep and the other is swapped for it everywhere. Nothing else is changed for you.',
      'Greyscale check (👁 View menu): see the drawing as light and dark only, to check your values. Your colours aren\'t changed.',
      '1× preview (👁 View menu): your sprite at actual size (and 2×) in the corner while you draw.',
      'Dither brush (Draw group): paints 25%, 50% or 75% patterns in your colour at 1–4 px, with the gaps left alone or filled with a second colour. The pattern lines up across strokes.',
      'Replace colour (Fill group): tap a colour and every pixel of it becomes your current colour, on this layer or all layers, this frame or all frames, inside the selection if there is one.',
      'Lasso and Magic wand (Select group): select any shape, or tap a colour to select it (touching only, or everywhere). New, Add and Take away modes. Drag a shaped selection to move just that shape.',
      'Select → Edit: All, Deselect, Invert, Clear, Recolour and Outline (outside or inside your shapes, with or without corners, in your current colour).',
      'Select → Turn & size: turn left or right 90°, 180°, flip, half or double size, crisp, on the selection or the whole layer. Pixels stay picked up so you can drag them into place.',
      'Recolour (hue shift): from the Palette (🎨 Recolour the drawing) or the Select menu. Turn the Hue to make a green slime red or blue with the shading kept, plus Strength and Lightness, with a live preview on the canvas. Choose this layer or all, this frame or all, inside a selection, or only colours like your current one; the swatches you used change with it. Apply is one undo step.',
    ],
  },
  {
    version: '0.25.1',
    date: '2026-12-13',
    items: [
      'Pixel Art now goes by one name and one version number with the rest of Kralnu Dev Lab.',
      'It\'s built from its source code automatically and its own tests run every time it changes, so fixes are never patched in by hand.',
      'Older entries below are from when it was its own app, Kralnu Pixel Labs.',
    ],
  },
  {
    version: '0.7.1',
    date: '2026-12-01',
    items: [
      'Kralnu Dev Lab: a painting sent from Studio Art (Export → Send to Pixel Art) opens here as a new sprite. Pixel Art asks first.',
    ],
  },
  {
    version: '0.7.0',
    date: '2026-11-30',
    items: [
      'Palette Lab on the home screen: create, edit, rename, sort, duplicate and delete your own palettes.',
      'Type exact hex codes, use the colour wheel, and mix colours and ramps straight into a palette.',
      'Palettes sync both ways through Google Drive: new ones, edits, renames and deletions reach your other devices.',
      'They\'re saved as .gpl files, so Aseprite on the laptop can load and save them too.',
      'If a palette changed on two devices, both versions are kept.',
      'Every sprite can load them from Palette → Palettes → My palettes.',
    ],
  },
  {
    version: '0.6.3',
    date: '2026-11-30',
    items: [
      'Mixer: type a hex code for colour A or B (like #FF5D8F, FF5D8F or F58). The mix and ramp update as you type.',
    ],
  },
  {
    version: '0.6.2',
    date: '2026-11-29',
    items: [
      'Fixed: picking a tool from a tool menu (like Fill → Eyedropper) now closes the menu straight away, so your first tap on the canvas draws.',
      'Fixed: the tool menu no longer jumps to the top-left corner of the screen.',
    ],
  },
  {
    version: '0.6.1',
    date: '2026-11-29',
    items: [
      'Hold a colour in the palette bar to remove it. It leaves an empty + slot in its place.',
      'Tap a + slot to pick a new colour for it on the colour wheel.',
      'New colours fill empty slots first. Palette → Colours → Close gaps tidies them away.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-11-29',
    items: [
      'Colour wheel: see your whole palette on a wheel, tap a dot to use it, or drag to find a new colour.',
      'The colour picker now has a wheel too, with your palette colours shown as dots.',
      'Colour mixing: blend two colours, then use the result or add it to the palette.',
      'Ramps: make 3–12 even steps between two colours for shading, and add them all at once.',
      'Smooth mixing keeps blends bright instead of muddy (you can switch to plain RGB).',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11-28',
    items: [
      'Publish to GitHub: sends the sprite sheet, JSON, PNG (and optionally the .aseprite) to your asset repo as one commit, only the files that changed.',
      'Publishing works offline: it queues and sends when you\'re back online.',
      'GitHub token stored encrypted on the device, with a warning before it expires.',
      'Google Drive sync (needs a one-time setup): offline-first, keeps both copies when a sprite changed on two devices.',
      'Export → Drive · Game Assets for game-ready files.',
      'Snapshots and custom palettes are backed up to Drive too.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-28',
    items: [
      'Stylus mode: the pen draws, fingers only move and zoom, and a resting hand is ignored.',
      'Cursor mode: drag anywhere to aim a crosshair, hold the Draw button to paint precisely.',
      'Tile mode: live 3×3 repeat preview; drawing wraps around the edges for seamless tiles.',
      'Reference image: trace over a photo or sketch with adjustable opacity, size and position. Never exported.',
      'Snapshots: save named versions and roll back (a safety copy is kept automatically).',
      'Send to PC: share the .aseprite file (e.g. over Bluetooth) from the sprite menu.',
      'New eye button at the top for view and input options.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-11-28',
    items: [
      'Export real .aseprite files (layers, frames, durations, palette) that open in Aseprite.',
      'Open .aseprite and .ase files from Aseprite (New sprite → Open an .aseprite file).',
      'Export animated GIFs and game-ready sprite sheets with a JSON file.',
      'Export panel with sizes 1×–8× and one-row or grid sheet layouts.',
      'Tidy file names: name.aseprite, name.png, name.gif, name-sheet.png + name-sheet.json.',
      'Palette import now lets you pick .gpl files on Android.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-11-28',
    items: [
      'Layers: add, duplicate, delete, move up/down, hide, opacity and rename.',
      'Timeline with frame thumbnails: new, duplicate, delete and move frames.',
      'Per-frame duration (or set all frames at once).',
      'Onion skin: see 1–3 frames before/after, with optional red/blue tint.',
      'Play/stop animation preview. Tap the canvas to stop.',
      'Drawing on a hidden layer is blocked with a reminder.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-28',
    items: [
      'First build: core drawing and local saving.',
      'Pencil with pixel-perfect mode, eraser, fill, line, rectangle, ellipse, eyedropper, select/move.',
      'X/Y mirror drawing.',
      'Canvas sizes 8–256 with templates, pinch-zoom, two-finger pan, pixel grid.',
      'PICO-8, DB16, DB32 and Game Boy palettes, custom palettes, .gpl import/export.',
      'Undo/redo with big history; two-finger tap = undo, three-finger tap = redo.',
      'Projects save automatically on the device. PNG export.',
    ],
  },
];
