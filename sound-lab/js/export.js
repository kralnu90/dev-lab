// Export: WAV, sound file (.json `sfx` asset), a zip of the whole library, and "Send to Audio Lab".
import { h, sheet, toast, segmented, toggle, row, downloadBlob } from '../../tileset-creator/js/ui.js';
import { soundToWav, toAssetData, slug, HANDOFF_TO_AUDIO, isSynth } from './model.js';
import { makeZip } from '../../audio-lab/js/util/zip.js';

const HANDOFF_MAX = 3 * 1024 * 1024; // same limit Audio Lab uses (base64 characters)

export const wavName = (s, rate) => `${slug(s.name)}${rate !== 44100 ? `-${Math.round(rate / 1000)}k` : ''}.wav`;
export function makeAsset(s, opts) {
  return KDL.makeAsset('sfx', s.name, toAssetData(s, opts), { tool: 'sound-lab' });
}

/** Leave the sound for Audio Lab (picked up when Audio Lab opens or comes back to the front). */
export function sendToAudioLab(sounds, storage = localStorage) {
  const list = [].concat(sounds);
  // Synths go with their settings (Audio Lab renders them with the same shared renderer) and audio,
  // so the result is identical even if renderers ever diverge.
  const assets = list.map(s => makeAsset(s, { withAudio: true }));
  const msg = JSON.stringify(assets.length === 1 ? { asset: assets[0], sent: new Date().toISOString() } : { assets, sent: new Date().toISOString() });
  if (msg.length > HANDOFF_MAX) throw new Error('That is too much audio to send in one go (about 15 seconds of stereo). Export a WAV and import it in Audio Lab instead.');
  storage.setItem(HANDOFF_TO_AUDIO, msg);
  return assets;
}

export async function zipLibrary(sounds, settings) {
  const rate = settings.get('exportRate', 44100), normalize = settings.get('normalize', false);
  const used = new Set(), files = [];
  const unique = name => { let n = name, k = 2; while (used.has(n)) n = name.replace(/(\.\w+)$/, `-${k++}$1`); used.add(n); return n; };
  for (const s of sounds) {
    const base = unique(wavName(s, rate)).replace(/\.wav$/, '');
    files.push({ name: `${base}.wav`, data: soundToWav(s, { sampleRate: rate, normalize }) });
    files.push({ name: `${base}.json`, data: JSON.stringify(makeAsset(s, { withAudio: false, sampleRate: rate }), null, 2) });
  }
  files.push({ name: 'README.txt', data: `Sounds made with Kralnu Dev Lab – Sound Lab v${KDL.VERSION}\n\nEach sound is a .wav (ready for any game engine) and a .json (open it in Sound Lab or Audio Lab to keep editing).\nMade by you: no licence needed.\n` });
  return makeZip(files);
}

export function openExport(s, settings, { onSaved } = {}) {
  let rate = settings.get('exportRate', 44100), normalize = settings.get('normalize', false);
  const sh = sheet({ title: 'Export' });
  const wavBtn = h('button', { class: 'btn wide export-main' }, '⬇ Download WAV');
  wavBtn.onclick = () => { downloadBlob(new Blob([soundToWav(s, { sampleRate: rate, normalize })], { type: 'audio/wav' }), wavName(s, rate)); toast('WAV saved', { type: 'ok' }); };
  const jsonBtn = h('button', { class: 'btn ghost' }, '💾 Sound file (.json)');
  jsonBtn.onclick = () => downloadBlob(new Blob([JSON.stringify(makeAsset(s, { withAudio: true, sampleRate: rate }), null, 2)], { type: 'application/json' }), `${slug(s.name)}.json`);
  const sendBtn = h('button', { class: 'btn ghost' }, '🎚️ Send to Audio Lab');
  sendBtn.onclick = () => {
    try {
      sendToAudioLab(s);
      sh.body.querySelector('.sent-note')?.remove();
      sendBtn.after(h('p', { class: 'sent-note hint' }, 'Sent! It will be in Audio Lab\'s Library next time you open it. ', h('a', { href: '../audio-lab/' }, 'Open Audio Lab →')));
      onSaved && onSaved();
    } catch (e) { toast(e.message, { type: 'warn', ms: 6000 }); }
  };
  sh.body.append(
    wavBtn,
    row('Sample rate', segmented([{ value: 44100, label: '44.1 kHz' }, { value: 22050, label: '22 kHz' }], rate, v => { rate = v; settings.set('exportRate', v); }, 'Sample rate'), '22 kHz files are half the size; fine for retro sounds'),
    row('Normalise', toggle(normalize, v => { normalize = v; settings.set('normalize', v); }), 'Make the loudest point just under full volume (-1 dB)'),
    h('div', { class: 'export-grid' }, jsonBtn, sendBtn),
    h('p', { class: 'hint' }, isSynth(s)
      ? 'The .json keeps the settings, so the sound stays editable in Sound Lab and Audio Lab; it also has the audio inside for other tools.'
      : 'The .json has the audio and your edits inside, so you can open it again in Sound Lab.'));
}
