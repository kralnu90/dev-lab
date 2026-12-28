// Bringing in work from the other lab tools (same site, so the same IndexedDB). Read-only: Storyboard never
// writes to another tool's database, and never creates one that tool hasn't made yet. Everything brought in
// is copied into the board, so changing or deleting the original later doesn't break the storyboard.
import { normalizeSound, soundToWav, durationSec } from '../../sound-lab/js/model.js';
import { listSprites, loadSprite } from '../../tileset-creator/js/pixelart.js';
import { compositeSpriteFrame } from '../../tileset-creator/js/slice.js';
import { normalizeProject } from '../../tileset-creator/js/model.js';
import { TileSheet, renderMap } from '../../tileset-creator/js/render.js';
import { makeCanvas, canvasToBlob } from './render.js';

export { listSprites };

/** Open another tool's database only if it already exists and has `store`; null otherwise. */
export function openExisting(name, store) {
  return new Promise(resolve => {
    let req;
    try { req = indexedDB.open(name); } catch (e) { resolve(null); return; }
    let created = false;
    req.onupgradeneeded = () => { created = true; req.transaction.abort(); }; // it didn't exist: don't create it
    req.onsuccess = () => {
      const d = req.result;
      if (created || !d.objectStoreNames.contains(store)) { d.close(); resolve(null); return; }
      resolve(d);
    };
    req.onerror = e => { e.preventDefault && e.preventDefault(); resolve(null); };
    req.onblocked = () => resolve(null);
  });
}

async function readAll(dbName, store, key) {
  const d = await openExisting(dbName, store);
  if (!d) return key === undefined ? [] : null;
  try {
    return await new Promise((resolve, reject) => {
      const os = d.transaction(store, 'readonly').objectStore(store);
      const r = key === undefined ? os.getAll() : os.get(key);
      r.onsuccess = () => resolve(r.result ?? (key === undefined ? [] : null)); r.onerror = () => reject(r.error);
    });
  } catch (e) { console.warn(e); return key === undefined ? [] : null; } finally { d.close(); }
}

/* ---------- sounds ---------- */

/** Sound Lab's library: [{ id, name, kind, duration }] newest first. */
export async function listSoundLab() {
  const all = await readAll('kralnu-sound-lab', 'meta');
  return all.sort((a, b) => (b.modified || 0) - (a.modified || 0)).map(m => ({ id: m.id, name: m.name, kind: m.kind, duration: m.duration || 0 }));
}
/** A Sound Lab sound rendered to a WAV copy: { name, blob, duration, from }. */
export async function soundLabRef(id) {
  const rec = await readAll('kralnu-sound-lab', 'sounds', id);
  if (!rec) throw new Error('That sound is no longer in Sound Lab');
  const s = normalizeSound(rec);
  return { name: s.name, blob: new Blob([soundToWav(s)], { type: 'audio/wav' }), duration: durationSec(s), from: 'sound-lab' };
}

/** Audio Lab's library (samples, recordings and bounced songs): [{ id, name, duration, tags }]. */
export async function listAudioLab() {
  const all = await readAll('kdl-audio-lab', 'samples');
  // origin 'block': the building blocks of a Blocks tune, not finished sounds
  return all.filter(s => s && s.blob && s.origin !== 'block').sort((a, b) => (b.modified || 0) - (a.modified || 0)).map(s => ({ id: s.id, name: s.name, duration: s.duration || 0, tags: s.tags || [] }));
}
export async function audioLabRef(id) {
  const rec = await readAll('kdl-audio-lab', 'samples', id);
  if (!rec || !rec.blob) throw new Error('That sound is no longer in Audio Lab');
  const blob = rec.blob.type ? rec.blob : new Blob([rec.blob], { type: rec.mime || 'audio/wav' });
  return { name: rec.name || 'Sound', blob, duration: rec.duration || await audioDuration(blob), from: 'audio-lab' };
}

/** An audio file the browser can play (WAV, MP3, OGG, M4A …), kept as it is. */
export async function fileSoundRef(file) {
  const duration = await audioDuration(file).catch(() => { throw new Error(`${file.name}: this browser can't play that audio file`); });
  const type = file.type && file.type.startsWith('audio/') ? file.type : guessAudioType(file.name);
  return { name: file.name.replace(/\.[^.]+$/, '').slice(0, 60), blob: new Blob([file], { type }), duration, from: 'file' };
}
const guessAudioType = n => ({ mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', webm: 'audio/webm' }[(/\.(\w+)$/.exec(n) || [])[1]?.toLowerCase()] || 'audio/wav');

export async function decodeAudio(blob) {
  const off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
  return off.decodeAudioData(await blob.arrayBuffer());
}
export async function audioDuration(blob) { return (await decodeAudio(blob)).duration; }

/* ---------- pictures ---------- */

/** A Pixel Art sprite as a sticker: every frame side by side (or one chosen frame), with frame times. */
export async function spriteSticker(id, { frame = 'all' } = {}) {
  const doc = await loadSprite(id);
  if (!doc) throw new Error('That sprite is no longer in Pixel Art');
  const list = frame === 'all' ? doc.frames : [doc.frames[Math.max(0, Math.min(doc.frames.length - 1, frame))]];
  const c = makeCanvas(doc.width * list.length, doc.height), g = c.getContext('2d');
  list.forEach((f, i) => g.putImageData(new ImageData(compositeSpriteFrame(doc, f.id), doc.width, doc.height), i * doc.width, 0));
  return { img: await canvasToBlob(c), frames: list.length, durations: list.map(f => f.duration || 100), pixel: true, fw: doc.width, fh: doc.height, from: 'pixel-art' };
}

/** Tileset Creator projects: [{ id, name, levels, thumb, tileW, tileH, mapW, mapH }]. */
export async function listTilesetProjects() {
  const all = await readAll('kralnu-tileset-creator', 'meta');
  return all.sort((a, b) => (b.modified || 0) - (a.modified || 0));
}
/** The level names of a project. */
export async function tilesetLevels(id) {
  const rec = await readAll('kralnu-tileset-creator', 'projects', id);
  if (!rec) throw new Error('That map is no longer in the Tileset Creator');
  const p = normalizeProject(rec);
  return { project: p, levels: p.levels.map((l, i) => ({ index: i, name: l.name, w: l.w, h: l.h })) };
}
/** A level drawn as a picture (visible layers, at 1 tile pixel = 1 picture pixel). */
export async function levelPicture(project, index) {
  const sheet = new TileSheet(); sheet.rebuild(project);
  const map = project.levels[index] || project.levels[0];
  const c = renderMap(project, sheet, { map });
  return { img: await canvasToBlob(c), w: c.width, h: c.height };
}

/* ---------- Studio Art paintings ---------- */

/** Studio Art's paintings: [{ id, name, w, h, layers, thumb (Blob) }] newest first. */
export async function listPaintings() {
  const all = await readAll('kralnu-studio-art', 'meta');
  return all.sort((a, b) => (b.modified || 0) - (a.modified || 0));
}
/** A painting as one picture (visible layers with their opacity and blend modes, on its paper),
 *  at most `maxSide` px. { img: Blob, w, h, clear (true when it has see-through parts) }. */
export async function paintingPicture(id, { maxSide = 1920 } = {}) {
  const rec = await readAll('kralnu-studio-art', 'paintings', id);
  if (!rec) throw new Error('That painting is no longer in Studio Art');
  const k = Math.min(1, maxSide / Math.max(rec.w, rec.h));
  const c = makeCanvas(Math.max(1, Math.round(rec.w * k)), Math.max(1, Math.round(rec.h * k))), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  if (rec.paper) { g.fillStyle = rec.paper; g.fillRect(0, 0, c.width, c.height); }
  for (const l of rec.layers || []) {
    if (!l.visible || !l.data) continue;
    let bmp; try { bmp = await createImageBitmap(l.data); } catch (e) { continue; }
    g.save(); g.globalAlpha = Math.max(0, Math.min(1, l.opacity ?? 1)); g.globalCompositeOperation = l.blend || 'source-over';
    g.drawImage(bmp, 0, 0, c.width, c.height); g.restore();
    bmp.close && bmp.close();
  }
  const clear = !rec.paper;
  return { img: await canvasToBlob(c, clear ? 'image/png' : 'image/jpeg', 0.9), w: c.width, h: c.height, clear };
}
