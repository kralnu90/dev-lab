// Settings, About/Credits, Help, Tempo panels, plus the honest "coming soon" Keys and Record views.

import { h, sheet, toast, twoTap } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { db } from '../storage/db.js';
import { trashFiles } from '../storage/projects.js';
import { openWhereToFind } from './library.js';

export const SHORTCUTS = [
  ['Space', 'Play / stop'], ['Home', 'Back to start'], ['L', 'Loop on/off'], ['M', 'Metronome on/off'],
  ['Ctrl/Cmd + Z', 'Undo'], ['Shift + Ctrl/Cmd + Z', 'Redo'], ['Ctrl/Cmd + D', 'Duplicate selected clips'],
  ['Delete / Backspace', 'Delete selected clips'], ['S', 'Split clip at playhead'], ['+ / −', 'Zoom in / out'],
  ['Shift + click', 'Select several clips'], ['Ctrl + mouse wheel', 'Zoom the timeline'],
  ['R', 'Record notes (in Keys; with count-in)'], ['Q', 'Quantise (in Keys)'],
  ['A W S E D F T G Y H U J K', 'Piano keys (in Keys) – drum pads on drum tracks'], ['Z / X', 'Octave down / up (in Keys)'],
  ['A', 'Add the picked block at the playhead (in Blocks)'], ['Arrows', 'Nudge selected notes (Shift + ↑↓ = octave)'], ['Ctrl/Cmd + C / V / A', 'Copy / paste / select all notes (in Keys)'],
];

const HELP = {
  library: {
    title: 'Library help',
    tips: [
      'Tap a sound to hear it. Tap again to stop. The ★ marks favourites.',
      'Import WAV, MP3, OGG, FLAC or M4A files with Import, or drag them onto the page on a computer.',
      'Fill in where each sound came from when you import. The Credits button then writes your game credits for you.',
      'Green badge = free to use (CC0 or your own). Yellow = needs credit (CC-BY). Red = check the licence before using it.',
      'Tap + on a sound to drop it on the selected track at the playhead.',
    ],
  },
  blocks: {
    title: 'Blocks help',
    tips: [
      'Tap a block to hear it, then tap a lane to drop it in. Or drag it onto one. While the song plays, a block you tap joins in, in time, so you can hear how it fits before you use it.',
      '1 2 4 8 sets how many bars a block lasts when you drop it. Beats, basses, chords and leads can be any length; effects and vocals play once.',
      'Tap a block on a lane to make it longer or shorter, copy it or delete it. Hold it for a moment, then drag, to move it. Dropping it on another block pushes that one aside.',
      'Everything follows the same four chords, one a bar, so bass, chords and leads fit wherever you put them. 🎼 changes the key and BPM the speed: the blocks are remade to match.',
      'Tap a lane\'s number to mute it; hold it for more. Tap the bar numbers to jump there, or drag along them to loop a few bars.',
      'Risers and Snare Build always finish at the end of their block, so end them where the drop starts. 1, 2, 3, Let\'s Go! says "go" on the second bar.',
      'It is a normal song underneath: open Arrange to split and fade, the Mixer for levels, and Export when you are happy. The blocks are free to use in your games, no credit needed.',
    ],
  },
  arrange: {
    title: 'Arrange help',
    tips: [
      'Tap 🎵 Add sound (or + on a track) to place a sound at the playhead. On instrument tracks + adds an empty clip; double-tap it to edit the notes in Keys. Drag clips to move them, even onto another track of the same kind.',
      'Drag a clip\'s left or right edge to trim it. Drag the small squares at the top corners to fade in or out.',
      'Drag across the top strip of the ruler to set a loop region; tap it to turn looping on or off. Tap the lower ruler to move the playhead.',
      'Long-press a clip (or right-click) for more: split, repeat, loop, reverse. Pinch, or use − / +, to zoom.',
      'Snap keeps clips on the beat. Turn it off for free placement.',
    ],
  },
  mixer: {
    title: 'Mixer help',
    tips: [
      'Each track has a volume fader (in dB), pan (left/right), Mute (M) and Solo (S). Solo plays only the soloed tracks.',
      'Aim for the master meter to peak around −6 to −3 dB. Red at the top means a clip was too loud.',
      'The master limiter is on by default. It catches loud peaks so exports never distort.',
      'Double-tap a fader or pan control to reset it.',
      'FX on each strip adds effects (EQ, compressor, reverb, delay, filter…) or a whole "Make it sound like…" chain, and sends to the shared Reverb and Delay buses.',
      '📈 draws automation: a filter sweep, a fade, a pan move. The master strip shows loudness in LUFS (tap it for an explanation). ⤵ Bounce renders tracks to a new sample.',
    ],
  },
  keys: {
    title: 'Keys help',
    tips: [
      'Pick a track at the top left, then play the piano (or tap the drum pads). Press ● Record (in the strip above the keys, or the ● at the top, or R) to record onto that track from the playhead: you get a count-in, then play along with the metronome. If looping is on it keeps going round. The button counts your notes; Stop ends the take and one Undo takes the whole take away.',
      'Each take: ＋ Add keeps what is there and adds to it; ↺ Replace wipes the old notes as the playhead passes, from the first note you play. Tap the chip to switch, and to turn on "Tidy the timing" (snaps what you play to the grid when you stop) or change the count-in.',
      '⏺ Capture: no need to press Record. Just play; if you like what you played, tap Capture and it goes onto the track: where you played it in the song if the song was playing, or from the playhead if it was stopped. It keeps the last phrase (until a 4-second pause); the number shows how many notes.',
      'The keyboard can be hidden, small or big: tap 🎹 to switch, or drag the grip (≡) to any height. Edit and Play remember their own sizes, so you can keep the piano roll big for editing and the keys big for playing. On a phone the keys start hidden in Edit.',
      'Scale lock (🔒) greys out notes outside the key and moves wrong notes to the nearest good one. Pentatonic scales sound good whatever you play.',
      '🎼 Chords shows a row of chord buttons for your key. Tap one to play it, or pick a progression like "Heroic" and tap ＋ Insert to write four bars for you.',
      'In the piano roll: tap to add a note, drag to move, drag its right end to make it longer, double-tap to delete. Use two fingers to scroll and pinch to zoom. ⇥ Quantise tidies the timing.',
      '👣 Step lets you enter notes one at a time without playing in time. 🔀 Arp turns held chords into arpeggios. Tap the instrument button to change sound, presets and the simple knobs. On a phone held upright, chords, arpeggiator, step input, MIDI and help are under ⋯.',
    ],
  },
  record: {
    title: 'Record help',
    tips: [
      '⚡ Quick sample: press ●, make the sound, press ■. Audio Lab trims the silence and sets the level. Name it and it goes into your Library (licence "Own recording").',
      '🎞 Onto a track: records at the playhead after a count-in, with the song playing. Turn looping on to punch in on the loop region: every pass becomes a take, and you pick the best in Arrange.',
      'Watch the input meter: it should move well but never light the red clip light. Lower the input gain if it does.',
      'Calibrate latency once (⚙ Input settings) so recordings line up with the beat. Bluetooth headphones add a big delay; wired is better.',
      'Recordings stay on this device. Nothing is uploaded.',
    ],
  },
  game: {
    title: 'Game audio help',
    tips: [
      'Adaptive layers: put each track in a layer (Calm, Tension, Combat…) or leave it "Always on". Press ▶ Play loop and move Intensity to hear how the game would blend them.',
      'Stack mode adds layers as things get tense; Crossfade plays one at a time. Export the layer set to get one WAV per layer, all the same length, plus a JSON for your game code.',
      'Stems: one file per track or group bus. Batch export: every marker region as its own file (great for a set of jingles).',
      '🎲 Variations makes several slightly different copies of a sound effect. 🌲 Ambience builds a long seamless background loop with random birds, drips or thunder.',
      '📱 Phone speaker check lets you hear the mix like a small phone speaker. 🧊 Freeze heavy tracks if playback stutters on your phone.',
    ],
  },
};

export function openHelp(viewId) {
  const hlp = HELP[viewId] || HELP.arrange;
  const s = sheet({
    title: hlp.title,
    body: [
      h('ol', { class: 'help-list' }, hlp.tips.map(t => h('li', {}, t))),
      h('div', { class: 'btn-row left' },
        h('button', { class: 'btn ghost', onclick: () => openWhereToFind() }, '🔎 Where to find CC0 sounds'),
        h('button', { class: 'btn ghost', onclick: () => { s.close(); svc.startTutorial && svc.startTutorial(); } }, '🎓 Tutorial')),
      h('h3', {}, 'Keyboard shortcuts'),
      h('table', { class: 'shortcuts' }, SHORTCUTS.map(([k, v]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, v)))),
    ],
  });
}

export function openSettings() {
  const S = svc.settings;
  const lab = window.KDL ? KDL.getSettings() : { previewVolume: 0.8 };
  const range = (label, value, onInput, hint) => {
    const inp = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value, 'aria-label': label });
    inp.oninput = () => onInput(+inp.value);
    return h('div', { class: 'row' }, h('label', {}, label, hint ? h('small', { class: 'dim block' }, hint) : null), inp);
  };
  const select = (label, value, options, onChange) => {
    const sel = h('select', { class: 'field compact', 'aria-label': label }, options.map(([v, l]) => h('option', { value: v }, l)));
    sel.value = value; sel.onchange = () => onChange(sel.value);
    return h('div', { class: 'row' }, h('label', {}, label), sel);
  };
  const toggle = (label, value, onChange, hint) => {
    const c = h('input', { type: 'checkbox', checked: value });
    c.onchange = () => onChange(c.checked);
    return h('div', { class: 'row' }, h('label', {}, label, hint ? h('small', { class: 'dim block' }, hint) : null), c);
  };
  const apply = () => { svc.saveSettings(); engine.setVolumes({ master: S.masterVolume, metronome: S.metronomeVolume, preview: (window.KDL ? KDL.getSettings().previewVolume : 0.8) }); };
  const resetBtn = h('button', { class: 'btn danger' });
  twoTap(resetBtn, 'Reset', 'Tap again to erase', async () => {
    try {
      svc.transport.stop();
      await db.clearAll();
      await trashFiles(); // the Linux app's project files go to the lab's .trash folder
      KDL.store('audio-lab').clearAll();
      toast('Audio Lab data erased. Reloading…');
      setTimeout(() => location.reload(), 600);
    } catch (e) { toast('Reset failed: ' + e.message, { type: 'error' }); }
  });
  sheet({
    title: 'Settings',
    body: [
      range('Master volume', S.masterVolume, v => { S.masterVolume = v; apply(); }, 'How loud Audio Lab plays on this device. Does not change exports.'),
      range('Metronome volume', S.metronomeVolume, v => { S.metronomeVolume = v; apply(); }),
      select('Metronome sound', S.metronomeSound, [['beep', 'Beep'], ['wood', 'Woodblock'], ['tick', 'Tick']], v => { S.metronomeSound = v; apply(); }),
      select('Count-in before recording', String((S.keys || {}).countIn ?? 1), [['0', 'None'], ['1', '1 bar'], ['2', '2 bars']], v => { S.keys = { ...(S.keys || {}), countIn: +v }; apply(); }),
      toggle('Metronome while recording', S.recMetronome !== false, v => { S.recMetronome = v; apply(); }),
      select('Piano octaves on screen', String((S.keys || {}).octaves ?? 'auto'), [['auto', 'Auto (fit the screen)'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']], v => { S.keys = { ...(S.keys || {}), octaves: v }; apply(); dispatchEvent(new Event('resize')); }),
      select('Piano size', (S.keys || {}).pianoSize || 'm', [['s', 'Small'], ['m', 'Medium'], ['big', 'Large']], v => { S.keys = { ...(S.keys || {}), pianoSize: v }; apply(); dispatchEvent(new Event('resize')); }),
      range('Preview volume', lab.previewVolume, v => { const l = KDL.getSettings(); l.previewVolume = v; KDL.saveSettings(l); apply(); }, 'Shared with the whole lab'),
      toggle('Sync previews to song tempo', !!S.syncPreview, v => { S.syncPreview = v; apply(); }, 'Loops with a known BPM play at the song\'s speed (pitch changes too)'),
      select('Mode', S.mode, [['beginner', 'Beginner'], ['advanced', 'Advanced']], v => { S.mode = v; apply(); app.emit('selection'); }),
      h('div', { class: 'row' }, h('label', {}, 'Latency offset & input device', h('small', { class: 'dim block' }, `Set in Record → ⚙ Input settings. Now: ${S.latencyMs != null ? S.latencyMs + ' ms (measured)' : 'not calibrated'}.`))),
      h('div', { class: 'row' }, h('label', {}, 'Theme', h('small', { class: 'dim block' }, 'Follows the Dev Lab theme.'))),
      h('div', { class: 'row' }, h('label', {}, 'Reset Audio Lab data', h('small', { class: 'dim block' }, 'Deletes every song, sound and setting in Audio Lab on this device. Export anything you want to keep first.')), resetBtn),
    ],
  });
}

export function openAbout() {
  sheet({
    title: 'About Audio Lab',
    body: [
      h('p', {}, h('strong', {}, 'Audio Lab'), ` v${window.KDL ? KDL.VERSION : ''} · part of the Kralnu Dev Lab`),
      h('p', {}, 'Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.'),
      h('p', {}, h('strong', {}, 'Kralnu Games'), h('br'), h('a', { href: 'https://kralnugames.com', target: '_blank', rel: 'noopener' }, 'kralnugames.com'), h('br'), 'hello@kralnugames.com'),
      h('h3', {}, 'Sounds and libraries'),
      h('p', {}, 'Starter pack: every sound is synthesised from scratch by Audio Lab itself (Kralnu original, CC0).'),
      h('p', {}, 'Blocks: made by Audio Lab\'s own synths. The drum hits and vocals are CC0 (public domain) sounds from the Stargate DAW sample pack, by Fugue State Audio, the Stargate DAW team and microlag. No credit is needed when you use them, but thank you!'),
      h('p', {}, 'Third-party code: none. Audio Lab uses only the browser\'s built-in Web Audio API.'),
      h('h3', {}, 'Privacy'),
      h('p', {}, 'Your songs, sounds and recordings stay on this device. Audio Lab never uploads anything.'),
      h('p', {}, 'Free forever, no ads. If you enjoy it you can ', h('a', { href: 'https://ko-fi.com/kralnu90', target: '_blank', rel: 'noopener' }, 'support Kralnu Games on Ko-fi'), '.'),
    ],
  });
}

/** Tempo & time signature panel with tap tempo. */
export function openTempo() {
  const p = app.project;
  const bpm = h('input', { class: 'field big-num', type: 'number', min: 20, max: 300, step: 0.1, value: p.bpm, 'aria-label': 'BPM' });
  const sig = h('select', { class: 'field compact', 'aria-label': 'Time signature' }, [[2, 4], [3, 4], [4, 4], [5, 4], [6, 8], [7, 8]].map(([a, b]) => h('option', { value: a + '/' + b }, a + '/' + b)));
  sig.value = p.timeSig.join('/');
  const taps = [];
  const tapBtn = h('button', { class: 'btn big tap', onclick: () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps.length = 0;
    taps.push(now); if (taps.length > 8) taps.shift();
    if (taps.length >= 2) {
      const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
      bpm.value = Math.round(60000 / avg * 10) / 10; commit();
    }
    tapBtn.textContent = taps.length < 2 ? 'Keep tapping…' : `TAP (${taps.length})`;
  } }, 'TAP');
  const commit = () => {
    const v = Math.min(300, Math.max(20, parseFloat(bpm.value) || p.bpm));
    const [a, b] = sig.value.split('/').map(Number);
    app.edit('Tempo', q => { q.bpm = v; q.timeSig = [a, b]; });
  };
  bpm.onchange = commit; sig.onchange = commit;
  const nudge = d => { bpm.value = Math.min(300, Math.max(20, (parseFloat(bpm.value) || p.bpm) + d)); commit(); };
  sheet({
    title: 'Tempo',
    body: [
      h('div', { class: 'tempo-row' },
        h('button', { class: 'btn ghost', onclick: () => nudge(-1) }, '−'), bpm, h('button', { class: 'btn ghost', onclick: () => nudge(1) }, '+'), h('span', {}, 'BPM')),
      tapBtn,
      h('p', { class: 'small' }, 'Tap the button in time with the music to find its tempo. Between 20 and 300 BPM.'),
      h('div', { class: 'row' }, h('label', {}, 'Time signature'), sig),
      h('p', { class: 'small' }, 'Changing tempo keeps clips on the same bars and beats. Audio is not time-stretched, so long loops recorded at another tempo will drift. Use a clip\'s Speed (Advanced mode) or the "Sync previews" setting to match. Blocks are the exception: they are remade at the new tempo.'),
      h('p', { class: 'small dim' }, `Handy: at ${p.bpm} BPM one beat lasts ${(60000 / p.bpm).toFixed(0)} ms, an eighth note ${(30000 / p.bpm).toFixed(0)} ms.`),
    ],
  });
}

/** Honest placeholder views for features arriving in later phases. */
export function createComingView(id, icon, title, phase, items) {
  const el = h('section', { class: 'view coming-view', 'aria-label': title },
    h('div', { class: 'coming' },
      h('div', { class: 'big' }, icon),
      h('h2', {}, title),
      h('span', { class: 'badge' }, `Arrives in ${phase}`),
      h('p', {}, 'This part of Audio Lab is not built yet. Here is what it will do:'),
      h('ul', {}, items.map(i => h('li', {}, i))),
      h('p', { class: 'small dim' }, 'Meanwhile you can import sounds in the Library, arrange them, mix and export.')));
  return { id, el, show() {} };
}
