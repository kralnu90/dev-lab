import { h, openPanel, tileBtn, toggleRow, confirmDialog, toast } from './dom';
import { icon } from './icons';
import { markSvg } from '../brand/mark';
import { settings, saveSettings, resetSettings, clearLocalData } from '../app/settings';
import { clearAllProjects } from '../app/storage';
import { openExternal, isNative } from '../app/platform';
import { checkForUpdate, startAppUpdate } from '../app/update';
import { VERSION, RELEASES_URL } from '../app/version';
import { CHANGELOG } from '../app/changelog';
import { blip } from '../app/sound';
import { openGithubSetup, tokenStatusText } from './githubSetup';
import { openDrivePanel, driveStatusText } from './drivePanel';

export function openSettingsPanel(onChange: () => void = () => {}) {
  openPanel('Settings', (body) => {
    const s = settings();
    const vol = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(s.sfxVolume * 100), class: 'range' }) as HTMLInputElement;
    vol.oninput = () => saveSettings({ sfxVolume: +vol.value / 100 });
    vol.onchange = () => blip('tap');
    body.append(
      h('h3', {}, 'Sound'),
      toggleRow('UI sounds', s.uiSounds, (v) => saveSettings({ uiSounds: v })),
      h('label', { class: 'field' }, h('span', {}, 'Sound volume'), vol),
      h('p', { class: 'hint' }, 'No music in a drawing tool – just small clicks you can turn off.'),
      h('h3', {}, 'Drawing'),
      toggleRow('Pixel grid', s.showGrid, (v) => { saveSettings({ showGrid: v }); onChange(); }, 'Shown when zoomed in'),
      toggleRow('Pixel-perfect pencil', s.pixelPerfect, (v) => { saveSettings({ pixelPerfect: v }); onChange(); }, 'Default for new strokes'),
      toggleRow('Left-handed layout', s.leftHanded, (v) => { saveSettings({ leftHanded: v }); onChange(); }, 'Tools on the right in landscape'),
      h('p', { class: 'hint' }, 'Stylus mode, cursor mode and tile mode live under the eye button at the top of the editor.'),
      h('h3', {}, 'Sync & publishing'),
      h('button', { class: 'export-row', onclick: () => openDrivePanel() }, h('span', { html: icon('import') }),
        h('span', { class: 'export-meta' }, h('b', {}, 'Google Drive'), h('small', {}, driveStatusText()))),
      h('button', { class: 'export-row', onclick: () => openGithubSetup() }, h('span', { html: icon('star') }),
        h('span', { class: 'export-meta' }, h('b', {}, 'GitHub publishing'), h('small', {}, tokenStatusText()))),
      h('h3', {}, 'Data'),
      h('button', { class: 'btn btn-danger wide', onclick: async () => {
        if (!(await confirmDialog('Reset all data?', 'This deletes every sprite, custom palette and setting stored on this device. It cannot be undone.', 'Delete everything', true))) return;
        if (!(await confirmDialog('Are you sure?', 'Last chance: all local sprites will be gone.', 'Yes, reset', true))) return;
        await clearAllProjects();
        clearLocalData();
        resetSettings();
        location.reload();
      } }, 'Reset save data'),
    );
  });
}

export function openHowTo() {
  const row = (ic: Parameters<typeof icon>[0], title: string, text: string) =>
    h('div', { class: 'howto-row', html: `${icon(ic)}<div><b>${title}</b><small>${text}</small></div>` });
  openPanel('How to use', (body) => {
    body.append(
      row('pencil', 'Draw', 'One finger draws with the current tool.'),
      row('fit', 'Zoom & move', 'Pinch with two fingers to zoom, drag with two fingers to pan.'),
      row('undo', 'Undo', 'Tap the canvas with two fingers at once.'),
      row('redo', 'Redo', 'Tap the canvas with three fingers at once.'),
      row('tiles', 'Tool groups', 'Tap a tool to use it. Tap it again (or long-press) for related tools and options.'),
      row('mirror', 'Mirror', 'Draw on both sides at once. The pink dashed line shows the mirror axis.'),
      row('shade', 'Shade brush', 'Draw group: each pixel you brush steps one palette colour lighter (or darker). Tap the tool again for Darken and Follow palette order.'),
      row('dither', 'Dither brush', 'Draw group: 25%, 50% or 75% patterns in your colour; the gaps stay or take a second colour.'),
      row('replace', 'Replace colour', 'Fill group: tap a colour and every pixel of it becomes your current colour.'),
      row('pencil', 'Pick a colour', 'Touch and hold the drawing (finger or pen) to take its colour. Turn it off in the eye menu.'),
      row('select', 'Select & move', 'Select group: box, lasso or magic wand, with New, Add and Take away. Drag inside the selection to move it. Edit… has Invert, Clear, Recolour and Outline; Turn & size… rotates, flips, halves and doubles.'),
      row('palette', 'Recolour', 'Palette → Recolour the drawing (or Select → Edit…): turn the hue to change a colour with the shading kept, with a live preview.'),
      row('eye', 'Check my pixels', 'Eye menu: circles stray pixels, doubled corners and lumpy curves, lists near-identical colours. Greyscale check and 1× preview are there too.'),
      row('layers', 'Layers', 'Tap the layer button on the timeline to add, hide, reorder, rename, fade or merge layers (Merge down joins a layer with the one under it; Merge visible joins every showing layer).'),
      row('filmAdd', 'Frames', 'Tap + on the timeline to add a frame. Tap the current frame again for duplicate, duration, delete and move.'),
      row('onion', 'Onion skin', 'Shows nearby frames faintly while you draw. Red = before, blue = after.'),
      row('play', 'Play', 'Plays the animation using each frame\'s duration. Tap the canvas or Stop to end. Hold ▶ to play just one tag.'),
      row('tag', 'Animation tags', 'Frame menu → Tags: name a run of frames ("walk", "idle") and choose Loop, Once or Ping-pong. They show as coloured bars on the timeline and go into .aseprite, sheet JSON and Godot exports.'),
      row('palette', 'Colours', 'Tap a swatch to use it. Tap the big colour square for the palette manager; long-press it for a colour picker.'),
      row('palette', 'Palette Lab', 'Home → Palette Lab: make and edit your own palettes. They sync through Google Drive to your other devices and to Aseprite on the laptop (as .gpl files). Load one in any sprite from Palette → Palettes.'),
      row('palette', 'Swap colours', 'Hold a colour in the palette bar to remove it, leaving a + slot. Tap the + to pick a new colour for that spot. Undo brings the old one back.'),
      row('palette', 'Colour wheel', 'Palette → Wheel: your palette as dots on a colour wheel. Tap a dot to use it, or drag on the wheel for a new colour.'),
      row('palette', 'Mix colours', 'Palette → Mix: blend two colours, or make a ramp of even steps between them for shading. Type a hex code under A or B to enter an exact colour. Add the results to your palette.'),
      row('eye', 'View & input', 'The eye button at the top: pixel grid, tile mode, reference image, stylus mode and cursor mode.'),
      row('pencil', 'Stylus mode', 'The pen draws; one finger moves the canvas, two fingers zoom. Your hand can rest on the screen.'),
      row('select', 'Cursor mode', 'Drag a finger anywhere to move the crosshair. Hold Draw to paint; slide the Draw button to paint while moving.'),
      row('clock', 'Snapshots', 'Sprite menu → Snapshots: save a named version before big changes and restore it later.'),
      row('import', 'Google Drive', 'Settings → Google Drive. Sprites always save on the device first, then sync with Pixel Projects on Drive when online. Edits on two devices keep both copies. In the Linux app, sprites also save as .aseprite files in ~/Kralnu Dev Lab/Pixel Art, and your phone\'s sprites come in from ~/KralnuDrive by themselves.'),
      row('star', 'Publish', 'Sprite menu → Publish: pushes the sheet/PNG/JSON (and optionally the .aseprite) to your GitHub asset repo in one commit. Works offline: it sends when you\'re back online.'),
      row('share', 'Export', 'Sprite menu (⋮) → Export: .aseprite for Aseprite, PNG, GIF, a sprite sheet + JSON, or Godot (sheet + SpriteFrames .tres with one animation per tag). Send to Tileset Creator opens your sprite there, ready to cut into tiles.'),
      row('import', 'Open Aseprite files', 'New sprite → Open an .aseprite file.'),
      row('check', 'Saving', 'Your sprite saves automatically on this device as you draw.'),
    );
  });
}

export function openWhatsNew() {
  openPanel("What's New", (body) => {
    for (const v of CHANGELOG) {
      body.append(h('h3', {}, `v${v.version} · ${v.date}`), h('ul', { class: 'changes' }, ...v.items.map((i) => h('li', {}, i))));
    }
  });
}

export function openCredits() {
  openPanel('Credits', (body) => {
    body.append(
      h('div', { class: 'credits-head', html: `${markSvg(72, true)}<div><b>Pixel Art</b><small>Kralnu Dev Lab v${VERSION}</small></div>` }),
      h('p', {}, 'Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.'),
      h('p', {}, h('b', {}, 'Kralnu Games'), h('br'), 'kralnugames.com', h('br'), 'hello@kralnugames.com'),
      h('h3', {}, 'Palettes'),
      h('ul', { class: 'changes' },
        h('li', {}, 'PICO-8 palette – from the PICO-8 fantasy console by Lexaloffle Games.'),
        h('li', {}, 'DB16 and DB32 – by DawnBringer, shared freely for pixel artists.'),
        h('li', {}, 'Game Boy – four classic green tones in the style of the original handheld.')),
      h('h3', {}, 'Open-source software'),
      h('ul', { class: 'changes' },
        h('li', {}, 'Capacitor (MIT licence) – Ionic.'),
        h('li', {}, 'fflate (MIT licence) – compression for .aseprite and PNG files.'),
        h('li', {}, 'capacitor-secure-storage by Aparajita Fishman (MIT licence) – encrypted token storage.'),
        h('li', {}, 'Capgo Social Login (MPL-2.0 licence) – Google sign-in for Drive.')),
      h('p', { class: 'hint' }, 'All icons, artwork and code in this app are original. Aseprite is a separate product by Igara Studio; this app only reads and writes its public file format.'),
    );
  });
}

export function openMorePanel(onUpdateFound: (v: string) => void) {
  openPanel('More', (body, p) => {
    body.append(h('div', { class: 'tile-grid' },
      tileBtn('help', 'How to use', () => openHowTo()),
      tileBtn('sparkle', "What's New", () => openWhatsNew()),
      tileBtn('star', 'Credits', () => openCredits()),
      tileBtn('mail', 'Review', () => openExternal('mailto:hello@kralnugames.com?subject=' + encodeURIComponent(`Pixel Art (Kralnu Dev Lab v${VERSION}) feedback`))),
      tileBtn('heart', 'Support', () => openSupport()),
      tileBtn('import', 'Get Latest Version', async () => {
        if (!isNative()) {
          // Web (Dev Lab): ask the lab's service worker for a fresh copy, then reload.
          toast('Checking for updates…');
          try { const r = await navigator.serviceWorker?.getRegistration(); await r?.update(); } catch { /* offline */ }
          location.reload();
          return;
        }
        toast('Checking for updates…');
        const v = await checkForUpdate();
        if (v) { onUpdateFound(v); p.close(); startAppUpdate(() => openExternal(RELEASES_URL)); }
        else toast(navigator.onLine ? `You have the latest version (v${VERSION})` : 'You are offline', 2500);
      }),
    ));
  });
}

function openSupport() {
  openPanel('Support', (body) => {
    body.append(
      h('p', {}, 'Enjoying Pixel Art? You can support Kralnu Games on Ko-fi.'),
      h('button', { class: 'btn btn-primary wide', onclick: () => openExternal('https://ko-fi.com/kralnu90') }, 'Open Ko-fi'),
    );
  });
}
