// Settings, How to use, More (What's New, Credits, Review, Support, Get Latest Version).
import { h, sheet, tileBtn, row, toggle, segmented, confirmSheet, toast } from '../../tileset-creator/js/ui.js';
import { clearAll } from './storage.js';

export const CHANGES = [
  ['0.12.0', 'Simple loops (part 3 of 3): 🥁 a step sequencer made from your sounds or new drum sounds (kick, snare, hi-hat, clap, tom, bass), 8/16/32 steps, tempo, swing, accents, per-row pitch, volume and mute, effects that wrap round seamlessly, four starter patterns, and loop WAVs with loop points for game engines. Sound Lab is complete.'],
  ['0.11.0', 'Richer sounds (part 2 of 3): 🧱 layers (stack up to 4 sounds into one, each with its own start time and volume), ✨ effects (drive, echo, reverb), 🎙️ microphone recording with a countdown and automatic silence trimming, 🎲 variation sets (several slightly different versions in one zip, or added to your library), and ★ favourites, filters and search in your library.'],
  ['0.10.0', 'First version (part 1 of 3): one-tap sound effects (pickup, jump, laser, boom, power-up, hit, hurt, blip, random), mutate, every setting on a slider, waveform and auto-play, your own sound library, import audio files, WAV export (44.1 or 22 kHz, normalise), editable sound files, a zip of everything, and sending sounds to and from Audio Lab with trim, pitch, fades and reverse for recordings.'],
];

export function openHowTo() {
  const step = (ico, title, text) => h('div', { class: 'howto-row' }, h('span', { class: 'ico' }, ico), h('div', {}, h('b', {}, title), h('p', {}, text)));
  const s = sheet({ title: 'How to use', wide: true });
  s.body.append(
    step('✨', 'Make a sound in one tap', 'Tap a kind of sound (Pickup, Jump, Laser, Boom …). Every tap makes a new one. Keep tapping until one fits, then tweak it.'),
    step('🧬', 'Mutate', 'Mutate makes small random changes, so you can step towards a better version of the sound you have. Undo (↶) if you went too far.'),
    step('🎚️', 'Tweak it', 'Every setting is a slider: Pitch (start, slide, vibrato, a pitch jump, repeat), Shape (attack, hold, punch, fade out, tremolo) and Tone (muffle, thin, crunch, volume). With Auto-play on you hear each change.'),
    step('🧱', 'Layers', 'Open 🧱 Layers and tap ＋ Add layer to stack another sound on top: make a new one or pick one of yours. Set when each one starts and how loud it is, switch layers off, or play one alone with ▶. Up to 4 sounds in one.'),
    step('✨', 'Effects', 'In ✨ Effects switch on Drive (grit), Echo (repeats) or Reverb (a room or cave). Echo and reverb make the sound longer as they fade out.'),
    step('🎲', 'Variation sets', 'Export → Variation set makes 3, 5 or 8 slightly different versions. Play them, download them as a zip, or add them to your sounds. In a game, play a random one each time so it never sounds repetitive.'),
    step('🥁', 'Loops', 'Home → New → a starter pattern or an empty loop. Each row is a sound; tap a step for a hit, again for an accent (louder), again to clear. Set the tempo, 8/16/32 steps and swing. Tap a row name for its pitch, volume, mute, a new sound or a different one. The loop is seamless: sounds and echoes that ring past the end carry on at the start.'),
    step('🎙️', 'Your own recordings', 'Home → 🎙️ Record uses your microphone (silence before and after is trimmed for you); Home → Import opens WAV, MP3 or OGG files; Audio Lab\'s "Send to Sound Lab" sends one over. Drag the handles to trim, then change pitch, volume and fades, or reverse it. The original is never changed.'),
    step('📦', 'Use it in a game', '⤓ Export → Download WAV works in every game engine (loop WAVs include loop points). The .json sound file keeps the settings so you can edit it again later. Home → Export all makes one zip of your whole library.'),
    step('🔁', 'With Audio Lab', 'Export → Send to Audio Lab puts the sound in Audio Lab\'s Library, ready for songs, variations and ambience.'),
    h('p', { class: 'hint' }, 'Keyboard: Space plays · Ctrl+Z / Ctrl+Shift+Z undo and redo. Everything saves on this device as you go.'));
}

export function openSettings(settings, onChange = () => {}) {
  const s = sheet({ title: 'Settings' });
  const lab = KDL.getSettings();
  const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: lab.previewVolume, 'aria-label': 'Preview volume' });
  vol.oninput = () => { const st = KDL.getSettings(); st.previewVolume = +vol.value; KDL.saveSettings(st); };
  const reset = h('button', { class: 'btn danger' }, 'Reset');
  reset.onclick = async () => {
    if (!(await confirmSheet({ title: 'Reset Sound Lab?', message: 'This deletes every sound made in Sound Lab on this device, and its settings. Other lab tools are not touched. It cannot be undone.', confirmLabel: 'Delete everything', danger: true }))) return;
    try { await clearAll(); settings.clearAll(); toast('Sound Lab data deleted'); setTimeout(() => location.reload(), 600); }
    catch (e) { toast('Could not reset: ' + (e.message || e), { type: 'error' }); }
  };
  s.body.append(
    h('h3', {}, 'Sound'),
    row('Preview volume', vol, 'Shared with the whole lab'),
    row('Auto-play', toggle(settings.get('autoplay', true), v => { settings.set('autoplay', v); onChange(); }), 'Play the sound after every change'),
    h('h3', {}, 'Export'),
    row('Sample rate', segmented([{ value: 44100, label: '44.1 kHz' }, { value: 22050, label: '22 kHz' }], settings.get('exportRate', 44100), v => settings.set('exportRate', v), 'Default sample rate'), 'For WAV downloads and Export all'),
    row('Normalise', toggle(settings.get('normalize', false), v => settings.set('normalize', v)), 'Loudest point just under full volume'),
    h('h3', {}, 'Data'),
    row('Reset Sound Lab data', reset, 'Only this tool; asks first'));
}

export function openMore() {
  const s = sheet({ title: 'More' });
  s.body.append(h('div', { class: 'grid' },
    tileBtn('❓', 'How to Use', openHowTo),
    tileBtn('📰', "What's New", openWhatsNew),
    tileBtn('⭐', 'Credits', openCredits),
    h('a', { class: 'tile', href: 'mailto:hello@kralnugames.com?subject=' + encodeURIComponent(`Sound Lab v${KDL.VERSION} feedback`) }, h('span', { class: 'ico' }, '✉️'), h('span', { class: 'lbl' }, 'Review')),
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
    h('p', {}, 'No third-party code, sounds or fonts. Every sound is made by a synth written for the Dev Lab, so the sounds you make are yours to use anywhere, no credit needed.'));
}
function openSupport() {
  const s = sheet({ title: 'Support' });
  s.body.append(h('p', {}, 'Enjoying the Dev Lab? You can support Kralnu Games on Ko-fi.'),
    h('a', { class: 'btn', href: 'https://ko-fi.com/kralnu90', target: '_blank', rel: 'noopener' }, '☕ Open Ko-fi'));
}
