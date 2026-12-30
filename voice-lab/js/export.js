// Turning approved lines into files: WAV (or Ogg Opus where the browser can really make it), the zip, the manifest,
// Audio Lab's Library and Sound Lab. Uses the same render call as the preview.
import { render } from './render.js';
import { manifestRow, manifestCsv, slug, lineCode } from './model.js';
import { encodeWAV } from '../../audio-lab/js/util/wav.js';
import { makeZip } from '../../audio-lab/js/util/zip.js';
import { compressedSupport, encodeOggOpus } from '../../audio-lab/js/util/compress.js';

export const HANDOFF_TO_SOUND = 'kdl:handoff:sound-lab', HANDOFF_MAX = 3 * 1024 * 1024, SOUND_LAB_MAX_SEC = 30;
export const oggSupported = async stereo => { try { return (await compressedSupport(stereo ? 2 : 1)).webcodecs; } catch (e) { return false; } };

/** Render one item from exportList(). → { item, result, row } */
export async function renderItem(p, item, customs, onProgress) {
  const r = await render({ take: item.take.id, voice: item.voice, edit: item.take.edit, format: p.format, onProgress });
  return { item, result: r, row: manifestRow(p, item, { duration: r.channels[0].length / r.sampleRate, lufs: r.lufs, peakDb: r.peakDb }, customs) };
}
/** One after another, so memory stays small. each(done, i) gets every finished line. */
export async function renderAll(p, items, customs, { onProgress = () => {}, stopped = () => false, each }) {
  for (let i = 0; i < items.length; i++) {
    if (stopped()) throw Object.assign(new Error('Stopped'), { cancelled: true });
    onProgress(i / items.length, items[i].file);
    const d = await renderItem(p, items[i], customs, f => onProgress((i + f * 0.95) / items.length, items[i].file));
    await each(d, i);
  }
  onProgress(1, '');
}
export async function fileOf(d, fmt) {
  const { channels, sampleRate } = d.result;
  if (fmt !== 'ogg') return { name: d.row.filename, blob: new Blob([encodeWAV(channels, sampleRate, 16)], { type: 'audio/wav' }) };
  const o = await encodeOggOpus(channels, sampleRate, { bitrate: channels.length > 1 ? 128000 : 80000, comments: [`TITLE=${lineCode(d.item.line)}`, `ARTIST=${d.item.character.name}`] });
  return { name: d.row.filename.replace(/\.wav$/, '.ogg'), blob: o.blob };
}
export const manifestAsset = (p, rows) => KDL.makeAsset('voice-lines', p.name, { format: { sampleRate: p.format.rate, channels: p.format.stereo ? 2 : 1, bitDepth: 16 }, lines: rows }, { tool: 'voice-lab' });
/** A zip of every item plus manifest.csv and manifest.json. */
export async function buildZip(p, items, customs, { fmt = 'wav', onProgress, stopped } = {}) {
  const files = [], rows = [];
  await renderAll(p, items, customs, { onProgress, stopped, each: async d => { const f = await fileOf(d, fmt); d.row.filename = f.name; files.push({ name: f.name, data: f.blob }); rows.push(d.row); } });
  files.push({ name: 'manifest.csv', data: manifestCsv(rows) }, { name: 'manifest.json', data: JSON.stringify(manifestAsset(p, rows), null, 2) });
  return makeZip(files);
}
export const zipName = (p, scope, who) => `${slug(p.name, 'project')}_${scope === 'all' ? 'approved-lines' : slug(who, 'voice')}.zip`;

/**
 * Puts finished lines in Audio Lab's Library (the lab's shared sound shelf: Storyboard reads it too). Each line keeps
 * one entry, so exporting again after a tweak updates it instead of piling up copies.
 */
export async function saveToLibrary(p, items, customs, opts) {
  const [{ db }, { computePeaks }] = await Promise.all([import('../../audio-lab/js/storage/db.js'), import('../../audio-lab/js/engine/analysis.js')]);
  let fresh = 0;
  await renderAll(p, items, customs, { ...opts, each: async d => {
    const { channels, sampleRate } = d.result, id = `voice-lab-${d.item.line.id}`, old = await db.get('samples', id), now = Date.now(); if (!old) fresh++;
    await db.put('samples', { id, name: d.row.filename.replace(/\.wav$/, ''), blob: new Blob([encodeWAV(channels, sampleRate, 16)], { type: 'audio/wav' }), mime: 'audio/wav', duration: channels[0].length / sampleRate, sampleRate, channels: channels.length,
      bpm: null, bpmSource: null, tags: old ? old.tags : ['voice', slug(d.item.character.name, 'voice')], favourite: old ? !!old.favourite : false,
      licence: { source: 'Own recording', author: '', licence: 'Own recording', url: '', notes: d.item.take.source === 'actor' ? 'Recorded by a voice actor, finished in Kralnu Voice Lab.' : 'Your own voice, made in Kralnu Voice Lab.' },
      peaks: computePeaks({ numberOfChannels: channels.length, length: channels[0].length, sampleRate, getChannelData: c => channels[c] }), origin: 'voice-lab', created: old ? old.created : now, modified: now, voiceLab: d.row });
  } });
  return { added: fresh, updated: items.length - fresh };
}

const toB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
/** One line → Sound Lab, through the lab's usual handoff. */
export async function sendToSoundLab(p, item, customs, onProgress) {
  const d = await renderItem(p, item, customs, onProgress), { channels, sampleRate } = d.result, sec = channels[0].length / sampleRate;
  if (sec > SOUND_LAB_MAX_SEC) throw new Error(`Sound Lab takes sounds up to ${SOUND_LAB_MAX_SEC} seconds. This line is ${Math.round(sec)} seconds.`);
  const audio = toB64(new Uint8Array(encodeWAV(channels, sampleRate, 16)));
  if (audio.length > HANDOFF_MAX) throw new Error('That line is too long to send this way. Download the WAV and import it in Sound Lab instead.');
  const asset = KDL.makeAsset('sample', d.row.filename.replace(/\.wav$/, ''), { audio, mime: 'audio/wav', durationSec: sec, sampleRate, channels: channels.length, licence: { source: 'Own recording', author: '', licence: 'Own recording', url: '', notes: '' }, tags: ['voice'], voice: d.row }, { tool: 'voice-lab' });
  localStorage.setItem(HANDOFF_TO_SOUND, JSON.stringify({ asset, sent: new Date().toISOString() }));
  return asset;
}
