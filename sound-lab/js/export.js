// Export: WAV, sound file (.json `sfx` asset), a zip of the whole library, and "Send to Audio Lab".
import { h, sheet, toast, segmented, toggle, row, downloadBlob } from '../../tileset-creator/js/ui.js';
import { soundToWav, toAssetData, slug, HANDOFF_TO_AUDIO, isSynth, makeVariations, renderSound, uid } from './model.js';
import { play, stop } from './audio.js';
import { saveSound } from './storage.js';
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
  const varBtn = h('button', { class: 'btn ghost' }, '🎲 Variation set');
  varBtn.onclick = () => openVariations(s, settings, { onSaved });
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
    h('div', { class: 'export-grid' }, jsonBtn, sendBtn, s.kind === 'loop' ? null : varBtn),
    h('p', { class: 'hint' }, s.kind === 'loop'
      ? 'Loop WAVs carry loop points, so game engines and samplers that read them repeat the loop seamlessly. The .json keeps the pattern, so you can edit it again.'
      : isSynth(s)
      ? 'The .json keeps the settings, so the sound stays editable in Sound Lab and Audio Lab; it also has the audio inside for other tools.'
      : 'The .json has the audio and your edits inside, so you can open it again in Sound Lab.'));
}

/** A variation set: several slightly different versions, played back to back, saved as a zip or to the library. */
export function openVariations(s, settings, { onSaved } = {}) {
  let count = settings.get('varCount', 5), amount = settings.get('varAmount', 0.5), seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0, list = [];
  const sh = sheet({ title: 'Variation set', onClose: () => stop() });
  const info = h('p', { class: 'hint' });
  const make = () => { list = makeVariations(s, { count, amount, seed }); info.textContent = `${list.length} versions of "${s.name}". In your game, pick one at random each time it plays.`; };
  const playAll = async btn => {
    btn.disabled = true;
    for (const v of list) {
      if (!sh.el.isConnected) break; // sheet closed: stop the playlist
      const a = renderSound(v);
      await new Promise(res => { play(a, { onEnd: res }); setTimeout(res, a.channels[0].length / a.sampleRate * 1000 + 400); });
      await new Promise(r => setTimeout(r, 150));
    }
    btn.disabled = false;
  };
  const playBtn = h('button', { class: 'btn ghost' }, '▶ Play them all');
  playBtn.onclick = () => playAll(playBtn);
  const zipBtn = h('button', { class: 'btn' }, '📦 Download zip');
  zipBtn.onclick = async () => {
    const rate = settings.get('exportRate', 44100), normalize = settings.get('normalize', false), base = slug(s.name);
    const names = list.map((_, i) => `${base}_var${String(i + 1).padStart(2, '0')}.wav`);
    const files = list.map((v, i) => ({ name: names[i], data: soundToWav(v, { sampleRate: rate, normalize }) }));
    // The shared "variation set" sfx asset (same shape Audio Lab's variation generator writes).
    files.push({ name: `${base}_variations.json`, data: JSON.stringify(KDL.makeAsset('sfx', `${s.name} variations`, { variations: names, source: s.name, count: names.length, howToUse: 'Pick one at random each time the sound plays.' }, { tool: 'sound-lab' }), null, 2) });
    downloadBlob(await makeZip(files), `${base}-variations.zip`);
    toast('Variation set saved', { type: 'ok' });
  };
  const saveBtn = h('button', { class: 'btn ghost' }, '＋ Add to my sounds');
  saveBtn.onclick = async () => {
    for (const v of list) { await saveSound({ ...v, id: uid(), created: Date.now(), modified: Date.now(), autoName: false, favourite: false }); }
    toast(`Added ${list.length} sounds to your library`, { type: 'ok' }); onSaved && onSaved();
  };
  sh.body.append(
    row('How many', segmented([3, 5, 8].map(n => ({ value: n, label: String(n) })), count, v => { count = v; settings.set('varCount', v); make(); }, 'How many')),
    row('How different', segmented([{ value: 0.25, label: 'Subtle' }, { value: 0.5, label: 'Medium' }, { value: 1, label: 'Wild' }], amount, v => { amount = v; settings.set('varAmount', v); make(); }, 'How different')),
    info,
    h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost small', onclick: () => { seed = (seed * 1103515245 + 12345) >>> 0; make(); toast('New set', { ms: 900 }); } }, '🎲 New set'), playBtn),
    h('div', { class: 'btn-row' }, saveBtn, zipBtn));
  make();
}
