// Settings, How to use, More (What's New, Credits, Review, Support, Get Latest Version).
import { h, sheet, tileBtn, row, toggle, segmented, confirmSheet, toast } from '../../tileset-creator/js/ui.js';
import { clearAll } from './storage.js';
import { ASPECTS, DUR_MIN, DUR_MAX } from './model.js';

export const CHANGES = [
  ['0.13.0', 'First version (part 1 of 3): storyboards made of panels. Sketch on each panel (pen with pressure, marker, eraser, 12 colours, undo) over a picture of your own, with a faint copy of the previous panel to keep things lined up. Give each panel a shot type, a camera move, a time, a transition, the action and dialogue. ▶ Play shows the board as an animatic with camera moves, fades and subtitles. Print it or save it as a PDF, download a contact sheet or every panel as PNGs, and save editable storyboard files. Four starters: blank, cutscene, game intro and comic strip.'],
];

export function openHowTo() {
  const step = (ico, title, text) => h('div', { class: 'howto-row' }, h('span', { class: 'ico' }, ico), h('div', {}, h('b', {}, title), h('p', {}, text)));
  const s = sheet({ title: 'How to use', wide: true });
  s.body.append(
    step('🎬', 'Start a board', 'Home → New. Pick the shape of the screen your game uses (wide, classic, square or tall for phones) and a starter: Blank, Cutscene, Game intro or Comic strip. Starters come with prompts that tell you what each panel is for.'),
    step('🖼️', 'Panels', 'A board is a row of panels, like a comic. Tap a panel to open it. ＋ adds a panel. Press and hold a panel (or drag it on a computer) to move it. ⋯ on a panel duplicates, adds one after it, or deletes it.'),
    step('✏️', 'Sketch', 'Draw with Pen (it follows pen pressure), Marker (see-through, for shading) or Eraser. 🎨 picks the colour and size. Stick figures are fine: a storyboard is a plan, not the finished art. Two fingers never draw, so you can scroll safely.'),
    step('📷', 'Pictures', '⋯ → Add a picture puts a photo, screenshot or sprite under your drawing (small pixel art stays sharp). Your sketch stays on top and can be erased without touching the picture.'),
    step('👻', 'Onion skin', 'Shows the previous panel faintly behind this one, so characters and the horizon stay in the same place from shot to shot.'),
    step('🎥', 'Shot, camera and time', 'Each panel has a shot type (wide, close-up …), a camera move (zoom, pan, shake), how long it lasts and how it starts (cut, cross-fade or fade from black). Write what happens in Action and add lines of Dialogue with who says them.'),
    step('▶', 'Play', 'Play shows the board as an animatic: each panel for its time, with the camera moves, fades and the dialogue as subtitles. Tap to pause, use ⏮ ⏭ or the bar to jump. Space and the arrow keys work too.'),
    step('📦', 'Share it', '⤓ Export: Print or save as PDF (2, 4 or 6 panels a page), a contact sheet picture of the whole board, every panel as a PNG (zip), or a storyboard file you can open here again on any device.'),
    h('p', { class: 'hint' }, 'Keyboard: Ctrl+Z / Ctrl+Shift+Z undo and redo · in a panel, P pen, M marker, E eraser, [ and ] change panel. Everything saves on this device as you go.'));
}

export function openSettings(settings, onChange = () => {}) {
  const s = sheet({ title: 'Settings' });
  const reset = h('button', { class: 'btn danger' }, 'Reset');
  reset.onclick = async () => {
    if (!(await confirmSheet({ title: 'Reset Storyboard?', message: 'This deletes every storyboard made in Storyboard on this device, and its settings. Other lab tools are not touched. It cannot be undone.', confirmLabel: 'Delete everything', danger: true }))) return;
    try { await clearAll(); settings.clearAll(); toast('Storyboard data deleted'); setTimeout(() => location.reload(), 600); }
    catch (e) { toast('Could not reset: ' + (e.message || e), { type: 'error' }); }
  };
  const dur = h('input', { class: 'field num', type: 'number', min: DUR_MIN, max: DUR_MAX, step: 0.5, value: settings.get('defaultDuration', 3), 'aria-label': 'Time for new panels (seconds)' });
  dur.onchange = () => { const v = Math.round(Math.max(DUR_MIN, Math.min(DUR_MAX, +dur.value || 3)) * 2) / 2; dur.value = v; settings.set('defaultDuration', v); onChange(); };
  s.body.append(
    h('h3', {}, 'New boards'),
    row('Screen shape', segmented(ASPECTS.map(a => ({ value: a.id, label: a.id })), settings.get('aspect', '16:9'), v => { settings.set('aspect', v); onChange(); }, 'Screen shape for new boards')),
    row('Time for new panels', h('span', { class: 'pair' }, dur, 's')),
    h('h3', {}, 'Drawing'),
    row('Pen pressure', toggle(settings.get('pressure', true), v => { settings.set('pressure', v); onChange(); }), 'Lines get thicker the harder you press (stylus only)'),
    row('Onion skin', toggle(settings.get('onion', false), v => { settings.set('onion', v); onChange(); }), 'Show the previous panel faintly while drawing'),
    h('h3', {}, 'Play'),
    row('Subtitles', segmented([{ value: 'dialogue', label: 'Dialogue' }, { value: 'all', label: '+ Action' }, { value: 'off', label: 'Off' }], settings.get('subs', 'dialogue'), v => { settings.set('subs', v); onChange(); }, 'Subtitles')),
    h('h3', {}, 'Data'),
    row('Reset Storyboard data', reset, 'Only this tool; asks first'));
}

export function openMore() {
  const s = sheet({ title: 'More' });
  s.body.append(h('div', { class: 'grid' },
    tileBtn('❓', 'How to Use', openHowTo),
    tileBtn('📰', "What's New", openWhatsNew),
    tileBtn('⭐', 'Credits', openCredits),
    h('a', { class: 'tile', href: 'mailto:hello@kralnugames.com?subject=' + encodeURIComponent(`Storyboard v${KDL.VERSION} feedback`) }, h('span', { class: 'ico' }, '✉️'), h('span', { class: 'lbl' }, 'Review')),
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
    h('p', {}, 'No third-party code, pictures or fonts. Everything you draw and write is yours to use anywhere, no credit needed.'));
}
function openSupport() {
  const s = sheet({ title: 'Support' });
  s.body.append(h('p', {}, 'Enjoying the Dev Lab? You can support Kralnu Games on Ko-fi.'),
    h('a', { class: 'btn', href: 'https://ko-fi.com/kralnu90', target: '_blank', rel: 'noopener' }, '☕ Open Ko-fi'));
}
