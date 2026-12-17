// Settings, How to use, More (What's New, Credits, Review, Support, Get Latest Version).
import { h, sheet, tileBtn, row, toggle, segmented, confirmSheet, toast } from '../../tileset-creator/js/ui.js';
import { clearAll } from './storage.js';
import { ASPECTS, DUR_MIN, DUR_MAX } from './model.js';

export const CHANGES = [
  ['0.31.0', '📋 Copy and paste between the Dev Lab tools: in a panel, Ctrl+V (or the panel menu → Paste as a sticker) adds what you copied in Pixel Art, Studio Art or Tileset Creator as a sticker; Ctrl+C (or the panel menu) copies the picked sticker, or the whole panel as a picture.'],
  ['0.18.0', 'Add a picture → 🖌️ Painting: use a Studio Art painting as a panel\'s background or as a sticker.'],
  ['0.15.0', 'Out to games and video (part 3 of 3): 🔀 story choices – a panel can end with up to 4 choices that jump to other panels, or jump somewhere itself, or end the story; ▶ Play stops and asks, and the board warns about panels nothing leads to. 🎞️ Video export of the animatic with its sounds, music and subtitles (MP4 or WebM, 720p). 🎮 Game cutscene export: a cutscene.json with every panel\'s picture, timing, camera move, dialogue times and colours, sound cues and choices, plus a ready-made Godot 4 player script. Storyboard is complete.'],
  ['0.14.0', 'Bring in the other tools (part 2 of 3): 🔊 sounds on any panel (from Sound Lab, Audio Lab or an audio file, each with its own start time and volume) and 🎵 music under the whole board, all playing in time in the animatic; 🖼️ stickers from Pixel Art (animated sprites move when you press Play), picture files or a Tileset Creator level, which you move, resize, flip, turn and layer with 🖐️ Move; a level as a panel\'s background; 👥 a cast list with a colour per character (their subtitles and names use it); 🎬 scene headings that group panels and show as title cards; separate music and sound volumes. The panel zip now includes the sounds.'],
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
    step('🖼️', 'Stickers and levels', 'In a panel, 🖼️ Stickers → Add: a character or prop from 🎨 Pixel Art (animated ones move when you press Play), a 🖌️ painting from Studio Art, a picture file, or a 🧱 level from the Tileset Creator (paintings and levels as a sticker, or as the whole background). Pick 🖐️ Move, then drag a sticker, pull its round handle to resize it, and use the buttons underneath to flip, turn, copy, bring it forward or delete it. Stickers sit under your drawing, so you can draw arrows and speech on top.'),
    step('🔊', 'Sounds and music', 'In a panel, 🔊 Sounds → Add: pick a sound from 🔊 Sound Lab, 🎚️ Audio Lab or a file, then set when it starts ("at" seconds into the panel) and how loud it is. Board menu (tap the name) → 🎵 Music adds one track under the whole board. Sounds are copied in, so the board keeps working even if you change the original.'),
    step('👥', 'Cast and scenes', 'Board menu → 👥 Cast: add your characters and give each a colour. Their names are offered when you write dialogue, and their subtitles use their colour. Type a 🎬 Scene heading on the first panel of a new scene: the board groups panels under it and Play shows it as a title card.'),
    step('🎥', 'Shot, camera and time', 'Each panel has a shot type (wide, close-up …), a camera move (zoom, pan, shake), how long it lasts and how it starts (cut, cross-fade or fade from black). Write what happens in Action and add lines of Dialogue with who says them.'),
    step('🔀', 'Story choices', 'In a panel, 🔀 What happens next: leave it on "Go on to the next panel", jump to another panel, make it "The end", or add up to 4 choices (each with its text and the panel it leads to). Play stops at a choice and asks; your game does the same with the cutscene export. Panels that nothing leads to are marked ⚠ Not reached on the board.'),
    step('▶', 'Play', 'Play shows the board as an animatic: each panel for its time, with the camera moves, fades and the dialogue as subtitles. Tap to pause, use ⏮ ⏭ or the bar to jump. Space and the arrow keys work too.'),
    step('📦', 'Share it', '⤓ Export: Print or save as PDF (2, 4 or 6 panels a page), 🎞️ a video of the animatic with sound, 🎮 a game cutscene (with a Godot 4 player), a contact sheet picture, every panel as a PNG with the script and sounds (zip), or a storyboard file you can open here again on any device.'),
    step('🎮', 'Use it in your game', 'Export → Game cutscene makes a zip: copy the folder into your Godot 4 project, add a Control node with godot/cutscene_player.gd and point it at cutscene.json. It shows the panels with their camera moves, subtitles, sounds, music and choices, and tells your game when it is finished. Other engines can read cutscene.json (README.txt explains it).'),
    h('p', { class: 'hint' }, 'Keyboard: Ctrl+Z / Ctrl+Shift+Z undo and redo · in a panel, V move, P pen, M marker, E eraser, Delete removes the picked sticker, [ and ] change panel · in Play, Space, arrows, M (mute) and 1–4 to pick a choice. Everything saves on this device as you go.'));
}

export function openSettings(settings, onChange = () => {}) {
  const s = sheet({ title: 'Settings' });
  const reset = h('button', { class: 'btn danger' }, 'Reset');
  reset.onclick = async () => {
    if (!(await confirmSheet({ title: 'Reset Storyboard?', message: 'This deletes every storyboard made in Storyboard on this device, and its settings. Other lab tools are not touched. It cannot be undone.', confirmLabel: 'Delete everything', danger: true }))) return;
    try { await clearAll(); settings.clearAll(); toast('Storyboard data deleted'); setTimeout(() => location.reload(), 600); }
    catch (e) { toast('Could not reset: ' + (e.message || e), { type: 'error' }); }
  };
  const vol = (key, d, label) => {
    const r = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: settings.get(key, d), 'aria-label': label });
    r.oninput = () => { settings.set(key, +r.value); onChange(); };
    return r;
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
    h('h3', {}, 'Sound'),
    row('Music volume', vol('musicVol', 0.7, 'Music volume')),
    row('Sounds volume', vol('sfxVol', 0.9, 'Sounds volume')),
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
