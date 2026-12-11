// Settings, How to use, More (What's New, Credits, Review, Support, Get Latest Version).
import { h, sheet, tileBtn, row, toggle, segmented, confirmSheet, toast } from '../../tileset-creator/js/ui.js';
import { clearAll } from './storage.js';

export const CHANGES = [
  ['0.23.0', '🖍️ Practice library: ready-made line art to practise shading, shadows and colouring. 21 outlines in 3 groups: basic forms (sphere, cube, cylinder, cone, pyramid, ring, egg), objects (apple, potion bottle, mug, mushroom, treasure chest, sword, crystal) and characters (slime, ghost, chick, cat, frog, bat, little knight). Pick where the light comes from (top-left, top, top-right, left, right, or drag the sun anywhere round a full-circle dial, even from below like a campfire) and the page opens with the outline on a locked layer on top (paint and fill underneath without touching the lines), a ☀️ showing the light, and a hidden shading guide worked out for that light that you can peek at: highlight, light, halftone, core shadow, reflected light and cast shadow. A coach card walks you through flat colours, shadows, soft and hard edges, highlights, the cast shadow and a greyscale check, with suggested colours for every part. ☀️ Move the light at any time, or start the same shape again with the light from another side. 👾 Pixel versions too: pick 16 × 16, 32 × 32, 64 × 64 or 128 × 128 (faces and details drawn in from 64) and the outline opens in Pixel Art as a sprite with a clean one-pixel outline (the bucket fills each part without leaking), your colours in the palette and the shading guide on a hidden layer, or save it as an .aseprite file. Pixel Art in the Android app now accepts pictures sent from Studio Art.'],
  ['0.22.0', '🎓 Art School: a drawing course for complete beginners, right inside Studio Art. 17 lessons in 5 units (first marks, seeing shapes, light and shadow, colour, putting it together): confident lines, circles and ellipses, line weight, simple shapes and 3D forms, copying with a grid, values, shading a ball and boxes, the colour wheel, warm and cool colour, line art and flat colour, perspective, thumbnails, drawing a face, and your first finished painting. Each lesson opens a practice page with a faint blue guide and a coach card that walks you through it and picks the right tools for you. Plus a beginner\'s handbook, a daily 5-minute warm-up and a drawing idea for every day.'],
  ['0.20.1', '🎨 New colour picker, laid out like Pixel Art\'s: a colour wheel (hue round the edge, stronger colour outwards) with Brightness, Hue and Saturation sliders that show their colours, the colour you had beside the new one, a hex box, and your recent colours as dots on the wheel.'],
  ['0.20.0', 'Pro tools (website and Android app): ⬚ six ways to select (rectangle, ellipse, lasso, polygon, 🪄 magic wand, 🎯 same colour) that can add, take away or overlap, with feather, grow and shrink; 🖌️ 34 brushes in groups (new: fine lead, crayon, soft pastel, fineliner, comic G-pen, brush pen, oil bristles, gouache, watercolour with wet edges, wash, blender, spray can, stipple, splatter, hatching, grain shader, fur, leaves, grass, clouds, sparkles, soft glow, neon, rough eraser) and new brush settings (scatter, size, turn and colour wobble); 📄 backgrounds: canvas, watercolour and kraft paper, skies, grids, comic and manga pages, storyboard frames, screen tone; 📏 perspective guides (1, 2 and 3-point, isometric) that strokes and lines snap to; 🎬 animation: layers become frames with onion skins, holds, background that stays, playback, and export as GIF, sprite sheet, frames or video; 🎚️ filters: blur, sharpen, noise, posterise, pixelate, invert; 🔤 text; hold still at the end of a stroke to make it straight; ◩ Alpha lock (was "Paint inside") now has its own button above the sliders and the / key. On the website, updates now arrive properly (a banner asks you to reload).'],
  ['0.18.0', 'Studio Art and the lab (part 3 of 3): 🎨 bring a Pixel Art sprite or a Tileset Creator level in as a layer (with crisp pixels); send a painting to Pixel Art as pixel art (choose the size and colours) or save an .aseprite file; Storyboard can use your paintings as backgrounds and stickers; 🗂️ export a layered PSD for Photoshop, Krita, GIMP or Photopea; 🎞️ timelapse: watch your painting being made and save it as a video; 🔲 thumbnail sheets for quick ideas, and turn one into a full painting; 📐 composition guides (thirds, golden, centre, diagonals), greyscale and squint checks.'],
  ['0.17.0', 'More ways to paint (part 2 of 3): ⬚ selections (rectangle and lasso) that keep painting and fills inside, with move, resize, turn and flip, copy, cut, paste and delete; Fill & shapes: lines, rectangles and ellipses (outline or filled, with snapping) and gradients beside the bucket; 🪞 symmetry; new Smudge, Charcoal and Calligraphy brushes and settings for every brush; 🎚️ colour adjustments; turn the canvas with two fingers, flip the view to check your drawing; a floating reference picture to pick colours from; press and hold to pick a colour.'],
  ['0.16.0', 'First version (part 1 of 3): paint and draw with layers. Seven brushes (pencil, ink pen, marker, paint, airbrush, eraser, soft eraser) that follow pen pressure and steady your lines, a colour wheel with your recent colours, eyedropper and paint bucket. Up to 30 layers with opacity, blend modes (multiply, screen, overlay …), hide, lock and "paint inside" (alpha lock), merge and reorder. Pinch or scroll to zoom, two fingers to move, two-finger tap to undo. Saves as you go; export PNG or JPG, every layer as PNGs, or an editable Studio Art file.'],
];

export function openHowTo() {
  const step = (ico, title, text) => h('div', { class: 'howto-row' }, h('span', { class: 'ico' }, ico), h('div', {}, h('b', {}, title), h('p', {}, text)));
  const s = sheet({ title: 'How to use', wide: true });
  s.body.append(
    step('🖍️', 'Practice library', 'Home → 🖍️ Practice: ready-made outlines (basic forms, objects and characters) to practise shading and colouring on. Choose where the light comes from, then a shape. The outline is on a locked Line art layer on top, so the bucket fills right up to the lines and nothing you paint covers them. Paint on Colours (Alpha lock keeps shading inside your colours) and Cast shadow (Multiply). The coach\'s 👻 Shading guide button shows where each tone goes for that light; ☀️ Move the light opens a dial: drag the sun anywhere round the circle (light from below casts no ground shadow) and the guide and sun redraw. Style → Pixel 16, 32, 64 or 128 sends the outline to Pixel Art as a sprite instead (outline on the Sprite layer, shading guide on a hidden layer), or saves an .aseprite file.'),
    step('🎓', 'Art School', 'New to drawing? Home → 🎓 Art School is a step-by-step course: each lesson opens a practice page with a faint blue guide (a locked layer) and a coach card in the corner. Read a step, try it, then tap Next. The coach\'s buttons pick the right brush, colour or check for you, and 👀 Show me where makes the button you need glow. Tap ▾ to tuck the card away. Your progress is saved, and the handbook has tips, art words and drawing ideas.'),
    step('🖼️', 'Start a painting', 'Home → New: pick a size (wide, tall, square, small or an A4 page, or type your own) and a paper colour. Home → Import opens a photo or picture as a new painting with a layer on top to draw on. Menu → Add a picture puts one on a new layer of the painting you are in.'),
    step('🖌️', 'Brushes', 'Tap 🖌️ to paint; tap it again to choose from 34 brushes in groups: Sketch (pencils, charcoal, crayon, pastel), Ink (ink pen, fineliner, G-pen, brush pen, marker, calligraphy), Paint (paint, airbrush, oil, gouache, watercolour, wash, smudge, blender), Texture (spray, stipple, splatter, hatching, grain, fur) and Nature & FX (leaves, grass, clouds, sparkles, glow, neon), plus erasers. ⚙️ Settings change a brush\'s hardness, flow, spacing, steadying, pressure, scatter and wobble. Each brush remembers its size, opacity and settings. Hold still at the end of a stroke and it turns into a straight line (keep holding and move to aim it).'),
    step('🎨', 'Colour', 'Tap the colour circle: drag on the wheel (colour goes round, stronger towards the edge) or use the Brightness, Hue and Saturation sliders, type a hex code, or tap a swatch or a recent colour (recent colours are also dots on the wheel). Tap the left half of the colour bar to go back to the colour you had. To pick a colour from the painting, press and hold on it, hold Alt, press I, or use 💧 in the colour panel.'),
    step('🪣', 'Fill & shapes', 'Bucket fills an area of similar colour (it looks at every layer, so keep line art on one layer and fill on the layer under it). Gradient: drag from where the colour is strongest. Line, Rectangle, Ellipse: drag to draw, outline or filled; 🧲 Snap (or Shift) makes straight angles, squares and circles. The size slider sets the line width.'),
    step('⬚', 'Select and move', 'Select: drag a Rectangle or Ellipse, draw round a shape with the Lasso, tap corners with Polygon (tap the first corner, double-tap or Enter to close), tap a colour with the 🪄 Magic wand, or 🎯 Same colour for that colour everywhere (Tolerance: how alike). New / ＋ / − / ∩ replaces, adds to, takes away from or keeps the overlap with what is selected. ◌ Edges: feather (soft edge), grow, shrink. Painting, fills, filters and adjustments then only happen inside. Drag inside the selection to move it; ✥ Transform shows handles: corners resize, the dot on top turns, plus flip and 90° buttons. ✓ Done (or tap outside) puts it down. Copy, Cut and Paste (onto a new layer), Delete, Invert. Tap the painting to clear the selection.'),
    step('📏', 'Perspective', 'Menu → Guides and checks → Perspective: 1-point, 2-point, 3-point or isometric. Lines fan out from the vanishing points (orange dots) and your strokes and lines snap to them: start a stroke and it locks onto the guide it is heading along. ✥ Move points (above the sliders) drags the points, even off the painting; 📏 turns snapping off to use the lines just as a guide.'),
    step('🎬', 'Animation', 'Menu → Animation turns layers into frames, bottom first, with a timeline under the canvas. Draw a frame, tap ＋ for the next; onion skins show the frame before (red) and after (green). Tap a frame to draw on it, tap it again to copy, hold (show for longer), move or delete it. ⚙️: speed, onion skins, loop / ping-pong / once, and a bottom (background) or top layer that stays on every frame. ▶ plays it. ⤓ Export → Animation: GIF, sprite sheet (PNG + JSON for game engines), frames or video.'),
    step('🪞', 'Symmetry and view', 'Menu → Guides and checks → Symmetry mirrors everything you paint left–right, top–bottom or four ways. Turn the canvas with two fingers (or Alt + scroll) and flip the view (H) to spot mistakes; tap ⟳ or ⇋ on the canvas to put it back.'),
    step('🎚️', 'Adjust, filters, text and reference', 'Menu → Adjust colours and filters: colour, strength, brightness and contrast, or Blur, Sharpen, Noise, Posterise, Pixelate and Invert, on a layer (or the selection). Menu → Add a picture or text → Text: type, pick a font, size and outline; it lands ready to move, resize and turn. Reference picture floats a picture over the canvas: drag it, resize it from its corner, tap it to pick colours.'),
    step('📄', 'Paper and backgrounds', 'Menu → Paper and background: a paper colour, or a background on a locked layer at the bottom: canvas, watercolour or kraft paper, skies, lined, graph, dot or isometric grids, comic and manga pages, storyboard frames, screen tone, cinema bars. You can also pick one on the New painting screen.'),
    step('🎨', 'With the rest of the lab', 'Menu → Add a picture → From the lab brings in a Pixel Art sprite or a Tileset Creator level on a new layer, scaled up with crisp pixels, to paint a scene or key art around it. ⤓ Export → Send to Pixel Art turns the painting into pixel art (pick the size and the number of colours); Pixel Art asks to open it next time it starts. In Storyboard, Add a picture → 🖌️ Painting uses any of your paintings.'),
    step('🔲', 'Ideas first', 'Menu → Thumbnail sheet fills the painting with small boxes of the same shape: sketch lots of quick ideas, then "Paint one big" starts a new painting from your favourite. Menu → Guides and checks: thirds and other composition guides, Greyscale (are the lights and darks clear?) and Squint (do the big shapes read?). They only change what you see.'),
    step('🎞️', 'Timelapse', 'While you paint, a small picture is saved every couple of seconds. Menu → Timelapse plays it back and saves it as a video. Turn recording off there if you don\'t want it. It stays on this device (not in exported files).'),
    step('📚', 'Layers', 'Paint on separate layers so you can change one part without touching the rest. Tap a layer to paint on it, 👁 to hide it. Each layer has opacity, a blend mode (Multiply for shadows, Screen and Glow for light), Lock and ◩ Alpha lock: only paint where the layer already has paint, so you can shade or recolour inside your shapes without going over the edges. Turn it on in Layers, with ◩ in the bar above the sliders, or press /. Brushes, the bucket, shapes, gradients, smudge and filters all stay inside; the eraser still rubs out.'),
    step('🔍', 'Moving around', 'Pinch or scroll to zoom, drag with two fingers (or hold Space, or the middle mouse button) to move. Tap the zoom number to fit the painting to the screen. Two-finger tap = undo.'),
    step('📦', 'Save and share', 'Everything saves on this device as you go. ⤓ Export: PNG or JPG, a layered PSD, every layer as its own PNG (zip), pixel art for Pixel Art, or a Studio Art file to open on another device.'),
    h('p', { class: 'hint' }, 'Keyboard: B brush · E eraser · S select · U fill & shapes · G bucket · I eyedropper · T text · / alpha lock · H flip view · , . previous / next frame · P play · [ ] size · 0 fit · Space + drag to move · Ctrl+A / D select all / none · Ctrl+C X V · Ctrl+T transform · Enter / Esc finish / cancel (also closes a polygon) · Delete clears the selection · Ctrl+Z / Ctrl+Shift+Z undo and redo.'));
}

export function openSettings(settings, onChange = () => {}) {
  const s = sheet({ title: 'Settings' });
  const reset = h('button', { class: 'btn danger' }, 'Reset');
  reset.onclick = async () => {
    if (!(await confirmSheet({ title: 'Reset Studio Art?', message: 'This deletes every painting made in Studio Art on this device, and its settings. Other lab tools are not touched. It cannot be undone.', confirmLabel: 'Delete everything', danger: true }))) return;
    try { await clearAll(); settings.clearAll(); toast('Studio Art data deleted'); setTimeout(() => location.reload(), 600); }
    catch (e) { toast('Could not reset: ' + (e.message || e), { type: 'error' }); }
  };
  s.body.append(
    h('h3', {}, 'Drawing'),
    row('Pen pressure', toggle(settings.get('pressure', true), v => { settings.set('pressure', v); onChange(); }), 'Size and flow follow how hard you press (stylus only)'),
    row('Extra steadying', segmented([{ value: 0, label: 'Off' }, { value: 0.25, label: 'Some' }, { value: 0.5, label: 'Lots' }], settings.get('steady', 0), v => { settings.set('steady', v); onChange(); }, 'Extra steadying'), 'Added to each brush\'s own smoothing'),
    row('Hold to straighten', toggle(settings.get('quickLine', true), v => { settings.set('quickLine', v); onChange(); }), 'Hold still at the end of a stroke to make it a straight line'),
    row('Two-finger tap undoes', toggle(settings.get('tapUndo', true), v => { settings.set('tapUndo', v); onChange(); })),
    row('Turn with two fingers', toggle(settings.get('rotate', true), v => { settings.set('rotate', v); onChange(); }), 'Off: two fingers only zoom and move'),
    row('Record a timelapse', toggle(settings.get('timelapse', true), v => { settings.set('timelapse', v); onChange(); }), 'A small picture every couple of seconds while you paint'),
    row('Brush outline', toggle(settings.get('cursor', true), v => { settings.set('cursor', v); onChange(); }), 'Show the brush size under the mouse or pen'),
    h('h3', {}, 'Fill'),
    row('Look at every layer', toggle(settings.get('fillAll', true), v => { settings.set('fillAll', v); onChange(); }), 'Off: only the layer you paint on'),
    h('h3', {}, 'Data'),
    row('Reset Studio Art data', reset, 'Only this tool; asks first'));
}

export function openMore() {
  const s = sheet({ title: 'More' });
  s.body.append(h('div', { class: 'grid' },
    tileBtn('❓', 'How to Use', openHowTo),
    tileBtn('📰', "What's New", openWhatsNew),
    tileBtn('⭐', 'Credits', openCredits),
    h('a', { class: 'tile', href: 'mailto:hello@kralnugames.com?subject=' + encodeURIComponent(`Studio Art v${KDL.VERSION} feedback`) }, h('span', { class: 'ico' }, '✉️'), h('span', { class: 'lbl' }, 'Review')),
    tileBtn('☕', 'Support', openSupport),
    tileBtn('🔄', 'Get Latest Version', () => { toast('Getting the latest version…'); KDL.forceUpdate(); })));
}

function openWhatsNew() {
  const s = sheet({ title: "What's New" });
  s.body.append(h('p', { class: 'hint' }, `You have v${KDL.VERSION}.`), ...CHANGES.map(([v, t]) => h('p', {}, h('strong', {}, 'v' + v), ' – ' + t)));
}
function openCredits() {
  const s = sheet({ title: 'Credits' });
  s.body.append(
    h('p', { class: 'credit-brand' }, h('span', { class: 'brand' }, 'KRALNU'), ' Games'),
    h('p', {}, 'Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.'),
    h('p', {}, h('a', { href: 'https://kralnugames.com', target: '_blank', rel: 'noopener' }, 'kralnugames.com'), ' · ', h('a', { href: 'mailto:hello@kralnugames.com' }, 'hello@kralnugames.com')),
    h('h3', {}, 'Made with'),
    h('p', {}, 'No third-party code, brushes or fonts. Everything you paint is yours to use anywhere, no credit needed.'));
}
function openSupport() {
  const s = sheet({ title: 'Support' });
  s.body.append(h('p', {}, 'Enjoying the Dev Lab? You can support Kralnu Games on Ko-fi.'),
    h('a', { class: 'btn', href: 'https://ko-fi.com/kralnu90', target: '_blank', rel: 'noopener' }, '☕ Open Ko-fi'));
}
