// Settings, How to use, More (What's New, Credits, Review, Support, Get Latest Version).
import { h, sheet, tileBtn, row, toggle, confirmSheet, toast } from '../../tileset-creator/js/ui.js';
import { clearAll, usage, sizeText } from './storage.js';
import { settings, go, PRIVACY, openStorage } from './app.js';
import { getFit } from './presets.js';

export const CHANGES = [
  ['0.38.0', 'Working with a voice actor: on the Script screen, Send to actor makes one ZIP with the script, your direction and the exact file name for every line. When the recordings come back, Import actor takes puts each one on its line, and shows you every match before anything is added. Your notes on a line are now direction only: they no longer appear in the manifest of an export.'],
  ['0.37.0', 'Fit to my voice: Test my voice now measures how deep your voice is and aims all six female voices at where a woman\'s voice really sits, instead of a fixed step up from yours. Much more convincing for deep voices. Characters you already made keep their sound until you tap "Use the new ones".'],
  ['0.36.0', 'First version: record your own voice line by line from a script, turn it into any of 18 game characters with real pitch, voice size and speed controls that work separately, compare with the original at any moment, and export evenly loud, tidily named WAVs with a manifest.'],
];

export function openHowTo() {
  const step = (ico, title, text) => h('div', { class: 'howto-row' }, h('span', { class: 'ico' }, ico), h('div', {}, h('b', {}, title), h('p', {}, text)));
  const s = sheet({ title: 'How to use', wide: true });
  s.body.append(
    step('📝', '1. Write or paste a script', 'One line of text is one line of dialogue. Start a line with GUARD: and it goes to the Guard (made for you if new).'),
    step('🎭', '2. Cast it', 'Give each character a voice, a colour and notes to yourself ("softer, smile, don\'t push").'),
    step('🎙️', '3. Record', 'Read the big words. Press ●, say it, press ■. Hear it back as you and as the character, then Keep & next line.'),
    step('🎛️', '4. Tweak the voice', 'Tap a voice card, then nudge the sliders. Hold ✋ to hear the original. Your recording is never changed: every setting is applied on top.'),
    step('📦', '5. Approve and export', 'Approve the lines you like, then download them all as one zip of evenly loud WAVs plus a list of what is what.'),
    step('📤', 'Using a voice actor', 'Script → Send to actor saves a ZIP to pass on. Their recordings come back in with Import actor takes, one by one or as a ZIP. If the actor already does the voice, cast that character as Natural.'),
    step('👩', 'Making a feminine voice', 'Start with Test my voice: it measures how deep your voice is and fits the female voices to you. Then speak softly and lightly, with a slight smile. If it turns into a cartoon, bring Pitch down before Voice size.'),
    step('📱', 'A good recording', 'Same distance from the mic every take. A quiet room with soft furnishings: a phone on a cushion beats a fancy mic in a tiled kitchen.'),
    h('p', { class: 'hint' }, 'Keyboard: Space plays or pauses · R records and stops · hold A for the original · ← → change line. Everything saves on this device as you go.'),
    h('p', { class: 'privacy' }, '🔒 ' + PRIVACY));
}

export function openSettings() {
  const s = sheet({ title: 'Settings' }), lab = KDL.getSettings();
  const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: lab.previewVolume, 'aria-label': 'Preview volume' });
  vol.oninput = () => { const st = KDL.getSettings(); st.previewVolume = +vol.value; KDL.saveSettings(st); };
  const used = h('small', { class: 'hint' }, 'How much your recordings use');
  usage().then(u => { used.textContent = `Recordings use ${sizeText(u.used)}${u.low ? ' · device nearly full' : ''}`; });
  s.body.append(
    h('h3', {}, 'Sound'),
    row('Preview volume', vol, 'Shared with the whole lab. Does not change exports'),
    row('Loop preview', toggle(settings.get('loop', true), v => settings.set('loop', v)), 'The voice editor plays round and round while you tweak'),
    h('h3', {}, 'Recording'),
    row('3-2-1 countdown', toggle(settings.get('countdown', true), v => settings.set('countdown', v)), 'A moment to breathe in before each take'),
    row('Phone call clean-up', toggle(settings.get('callCleanup', false), v => settings.set('callCleanup', v)), 'Your device\'s own noise and echo removal. Off gives the cleanest characters; on helps in a noisy room'),
    h('div', { class: 'row' }, h('label', {}, 'Fit to my voice', h('small', { class: 'hint' }, getFit() ? `On: your voice is about ${Math.round(getFit().hz)} Hz, and the female voices are fitted to it` : 'Not set: Test my voice measures yours and fits the female voices to it')), h('button', { class: 'btn ghost', onclick: () => { s.close(); go('test'); } }, getFit() ? 'Redo' : 'Measure')),
    h('h3', {}, 'Data'),
    h('div', { class: 'row' }, h('label', {}, 'Storage', used), h('button', { class: 'btn ghost', onclick: openStorage }, 'Open')),
    row('Reset Voice Lab data', h('button', { class: 'btn danger', onclick: async () => {
      if (!(await confirmSheet({ title: 'Reset Voice Lab?', message: 'This deletes every project, recording and saved voice in Voice Lab on this device, and its settings. Other lab tools are not touched. It cannot be undone.', confirmLabel: 'Delete everything', danger: true }))) return;
      try { await clearAll(); settings.clearAll(); toast('Voice Lab data deleted'); setTimeout(() => { location.hash = ''; location.reload(); }, 600); } catch (e) { toast('Could not reset: ' + (e.message || e), { type: 'error' }); }
    } }, 'Reset'), 'Only this tool; asks first'),
    h('p', { class: 'privacy' }, '🔒 ' + PRIVACY));
}

export function openMore() {
  const s = sheet({ title: 'More' });
  s.body.append(h('div', { class: 'grid' },
    tileBtn('❓', 'How to Use', openHowTo),
    tileBtn('📰', "What's New", openWhatsNew),
    tileBtn('⭐', 'Credits', openCredits),
    h('a', { class: 'tile', href: 'mailto:hello@kralnugames.com?subject=' + encodeURIComponent(`Voice Lab v${KDL.VERSION} feedback`) }, h('span', { class: 'ico' }, '✉️'), h('span', { class: 'lbl' }, 'Review')),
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
    h('p', { class: 'credit-brand' }, h('img', { src: '../icons/icon-192.png', alt: '', width: 48, height: 48, class: 'credit-logo' }), h('span', {}, h('span', { class: 'brand' }, 'KRALNU'), ' Games')),
    h('p', {}, 'Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic. Produced with Muse, an AI by Meta.'),
    h('p', {}, h('a', { href: 'https://kralnugames.com', target: '_blank', rel: 'noopener' }, 'kralnugames.com'), ' · ', h('a', { href: 'mailto:hello@kralnugames.com' }, 'hello@kralnugames.com')),
    h('h3', {}, 'Made with'),
    h('p', {}, 'No third-party code, sounds or fonts. The voice engine was written for the Dev Lab, and every recording is your own, so what you export is yours to use anywhere, no credit needed.'));
}
function openSupport() {
  const s = sheet({ title: 'Support' });
  s.body.append(h('p', {}, 'Enjoying the Dev Lab? You can support Kralnu Games on Ko-fi.'),
    h('a', { class: 'btn', href: 'https://ko-fi.com/kralnu90', target: '_blank', rel: 'noopener' }, '☕ Open Ko-fi'));
}
