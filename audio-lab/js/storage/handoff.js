// Sound Lab ↔ Audio Lab handoff (contract in shared/ASSET-FORMAT.md).
// In: a Sound Lab `sfx` asset, either picked as a .json file or left in localStorage under
// `kdl:handoff:audio-lab` by Sound Lab's "Send to Audio Lab". Audio inside is imported as-is; synth parameters
// are rendered with the shared SFX renderer. Out: "Send to Sound Lab" leaves a `sample` asset under
// `kdl:handoff:sound-lab`.

import { engine, decode } from '../engine/audio.js';
import { saveChannels, samples } from './samples.js';
import { encodeWAV } from '../util/wav.js';
import { renderSfx } from '../../../shared/sfx-render.js';

export const HANDOFF_IN = 'kdl:handoff:audio-lab';
export const HANDOFF_OUT = 'kdl:handoff:sound-lab';
export const HANDOFF_MAX_BYTES = 3 * 1024 * 1024;
const SOUND_LAB_LICENCE = { source: 'Sound Lab', author: '', licence: 'Own work', url: '', notes: 'Made in Kralnu Sound Lab.' };

function b64ToBytes(b64) {
  const s = String(b64).replace(/^data:[^,]*,/, '');
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function bytesToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Is this a Sound Lab sfx asset we can import? Returns a reason string if not. */
export function checkSfxAsset(a) {
  if (!a || typeof a !== 'object') return 'Not a Kralnu asset.';
  if (a.type !== 'sfx') return `This is a "${a.type || 'unknown'}" asset, not a sound effect (sfx).`;
  const d = a.data || {};
  if (!d.audio && !d.params) return 'The sound effect has neither audio nor synth settings.';
  return null;
}

/** Import one sfx asset into the Library. Returns the sample record. */
export async function importSfxAsset(asset) {
  const why = checkSfxAsset(asset);
  if (why) throw new Error(why);
  const d = asset.data, name = asset.name || 'Sound Lab SFX';
  const meta = { name, tags: ['sfx', 'sound-lab'], licence: { ...SOUND_LAB_LICENCE }, origin: 'sound-lab' };
  if (d.audio) {
    await engine.init();
    const bytes = b64ToBytes(d.audio);
    const buf = await decode(engine.ctx, bytes.buffer);
    const ch = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c).slice());
    return saveChannels(ch, buf.sampleRate, meta);
  }
  const sr = 44100;
  return saveChannels([renderSfx(d.params, sr)], sr, { ...meta, notes: 'Rendered from Sound Lab synth settings' });
}

/** Pick up anything Sound Lab left for us. Returns the imported sample records. */
export async function checkHandoff(storage = globalThis.localStorage) {
  let raw = null;
  try { raw = storage && storage.getItem(HANDOFF_IN); } catch (e) { return []; }
  if (!raw) return [];
  try { storage.removeItem(HANDOFF_IN); } catch (e) {}
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { throw new Error('The sound sent from Sound Lab was damaged.'); }
  const assets = Array.isArray(msg.assets) ? msg.assets : [msg.asset].filter(Boolean);
  const out = [];
  for (const a of assets) out.push(await importSfxAsset(a));
  return out;
}

/** A .json file picked in the Library import. */
export async function importAssetFile(file) {
  let a;
  try { a = JSON.parse(await file.text()); } catch (e) { throw new Error(`${file.name} is not valid JSON.`); }
  return importSfxAsset(a);
}

/** Library sample → `sample` asset in localStorage for Sound Lab. */
export async function sendToSoundLab(sampleId, storage = globalThis.localStorage) {
  const s = samples.get(sampleId);
  if (!s) throw new Error('Sound not found.');
  await engine.init();
  const buf = await engine.getBuffer(sampleId);
  const wav = new Uint8Array(encodeWAV(Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c)), buf.sampleRate, 16));
  const b64 = bytesToB64(wav);
  if (b64.length > HANDOFF_MAX_BYTES) throw new Error('That sound is too long to send this way (the limit is about 15 seconds of stereo). Download it and open the file in Sound Lab instead.');
  const asset = (window.KDL ? KDL.makeAsset : (type, name, data) => ({ kdl: 1, type, name, data }))('sample', s.name,
    { audio: b64, mime: 'audio/wav', durationSec: s.duration, sampleRate: buf.sampleRate, channels: buf.numberOfChannels, licence: s.licence, tags: s.tags || [] }, { tool: 'audio-lab' });
  storage.setItem(HANDOFF_OUT, JSON.stringify({ asset, sent: new Date().toISOString() }));
  return asset;
}

export { bytesToB64, b64ToBytes };
