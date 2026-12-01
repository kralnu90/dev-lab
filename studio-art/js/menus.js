// Settings, How to use, More (What's New, Credits, Review, Support, Get Latest Version).
import { h, sheet, tileBtn, row, toggle, segmented, confirmSheet, toast } from '../../tileset-creator/js/ui.js';
import { clearAll } from './storage.js';

export const CHANGES = [
  ['0.17.0', 'More ways to paint (part 2 of 3): ⬚ selections (rectangle and lasso) that keep painting and fills inside, with move, resize, turn and flip, copy, cut, paste and delete; Fill & shapes: lines, rectangles and ellipses (outline or filled, with snapping) and gradients beside the bucket; 🪞 symmetry; new Smudge, Charcoal and Calligraphy brushes and settings for every brush; 🎚️ colour adjustments; turn the canvas with two fingers, flip the view to check your drawing; a floating reference picture to pick colours from; press and hold to pick a colour.'],
  ['0.16.0', 'First version (part 1 of 3): paint and draw with layers. Seven brushes (pencil, ink pen, marker, paint, airbrush, eraser, soft eraser) that follow pen pressure and steady your lines, a colour wheel with your recent colours, eyedropper and paint bucket. Up to 30 layers with opacity, blend modes (multiply, screen, overlay …), hide, lock and "paint inside" (alpha lock), merge and reorder. Pinch or scroll to zoom, two fingers to move, two-finger tap to undo. Saves as you go; export PNG or JPG, every layer as PNGs, or an editable Studio Art file.'],
];

export function openHowTo() {
  const step = (ico, title, text) => h('div', { class: 'howto-row' }, h('span', { class: 'ico' }, ico), h('div', {}, h('b', {}, title), h('p', {}, text)));
  const s = sheet({ title: 'How to use', wide: true });
  s.body.append(
    step('🖼️', 'Start a painting', 'Home → New: pick a size (wide, tall, square, small or an A4 page, or type your own) and a paper colour. Home → Import opens a photo or picture as a new painting with a layer on top to draw on.'),
    step('🖌️', 'Brushes', 'Tap 🖌️ to paint; tap it again to choose a brush: Pencil, Ink pen, Marker (never darker than its opacity in one stroke), Paint, Airbrush, Charcoal (rough), Calligraphy (thick and thin) and Smudge (drags paint along), and erasers. ⚙️ Settings in that list change a brush\'s hardness, flow, spacing, steadying and pressure. Each brush remembers its size, opacity and settings.'),
    step('🎨', 'Colour', 'Tap the colour circle: drag in the square for lightness and strength, the bar for the colour, or tap a swatch or one of your recent colours. To pick a colour from the painting, press and hold on it, hold Alt, press I, or use 💧 in the colour panel.'),
    step('🪣', 'Fill & shapes', 'Bucket fills an area of similar colour (it looks at every layer, so keep line art on one layer and fill on the layer under it). Gradient: drag from where the colour is strongest. Line, Rectangle, Ellipse: drag to draw, outline or filled; 🧲 Snap (or Shift) makes straight angles, squares and circles. The size slider sets the line width.'),
    step('⬚', 'Select and move', 'Select: drag a rectangle, or Lasso around any shape. Painting, fills and adjustments then only happen inside it. Drag inside the selection to move it; ✥ Transform shows handles: corners resize, the dot on top turns, plus flip and 90° buttons. ✓ Done (or tap outside) puts it down. Copy, Cut and Paste (onto a new layer), Delete, Invert. Tap the painting to clear the selection.'),
    step('🪞', 'Symmetry and view', 'Menu → Symmetry mirrors everything you paint left–right, top–bottom or four ways. Turn the canvas with two fingers (or Alt + scroll) and flip the view (H) to spot mistakes; tap ⟳ or ⇋ on the canvas to put it back.'),
    step('🎚️', 'Adjust and reference', 'Menu → Adjust colours changes the colour, strength, brightness and contrast of a layer (or of the selection). Menu → Reference picture floats a picture over the canvas: drag it, resize it from its corner, tap it to pick colours.'),
    step('📚', 'Layers', 'Paint on separate layers so you can change one part without touching the rest. Tap a layer to paint on it, 👁 to hide it. Each layer has opacity, a blend mode (Multiply for shadows, Screen and Glow for light), Lock and "Paint inside" (only paint where the layer already has paint).'),
    step('🔍', 'Moving around', 'Pinch or scroll to zoom, drag with two fingers (or hold Space, or the middle mouse button) to move. Tap the zoom number to fit the painting to the screen. Two-finger tap = undo.'),
    step('📦', 'Save and share', 'Everything saves on this device as you go. ⤓ Export: PNG or JPG, every layer as its own PNG (zip), or a Studio Art file to open on another device.'),
    h('p', { class: 'hint' }, 'Keyboard: B brush · E eraser · S select · U fill & shapes · G bucket · I eyedropper · H flip view · [ ] size · 0 fit · Space + drag to move · Ctrl+A / D select all / none · Ctrl+C X V · Ctrl+T transform · Enter / Esc finish / cancel · Delete clears the selection · Ctrl+Z / Ctrl+Shift+Z undo and redo.'));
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
    row('Two-finger tap undoes', toggle(settings.get('tapUndo', true), v => { settings.set('tapUndo', v); onChange(); })),
    row('Turn with two fingers', toggle(settings.get('rotate', true), v => { settings.set('rotate', v); onChange(); }), 'Off: two fingers only zoom and move'),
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
