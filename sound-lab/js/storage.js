// Sounds live in IndexedDB (database `kralnu-sound-lab`): synth settings are tiny, samples keep their
// audio as Float32Arrays. A `meta` store keeps the library list fast (no audio loaded to list it).
// Settings live in localStorage via KDL.store('sound-lab').
import { normalizeSound, durationSec, renderSound } from './model.js';
import { peaksFor } from './sample.js';
import { dbFiles } from '../../shared/labfiles.js';

const DB = 'kralnu-sound-lab';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('sounds')) d.createObjectStore('sounds', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbp = null; reject(req.error); };
    });
  }
  return dbp;
}

function run(stores, mode, fn) {
  return db().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode);
    let result;
    const r = fn(...[].concat(stores).map(s => t.objectStore(s)));
    if (r && 'onsuccess' in r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Save cancelled'));
  }));
}

/** Library entry: name, kind, length and a tiny waveform for the card. */
export function metaOf(s) {
  const a = renderSound(s, 8000);
  return { id: s.id, name: s.name, kind: s.kind, category: s.category || null, source: s.source || null, duration: durationSec(s), modified: s.modified, created: s.created, favourite: !!s.favourite, peaks: Array.from(peaksFor(a.channels, 48), v => Math.round(v * 100) / 100) };
}

export async function listSounds() {
  const all = (await run('meta', 'readonly', s => s.getAll())) || [];
  return all.sort((a, b) => b.modified - a.modified);
}
export async function loadSound(id) {
  const rec = await run('sounds', 'readonly', s => s.get(id));
  return rec ? normalizeSound(rec) : null;
}
export async function loadAll() {
  const all = (await run('sounds', 'readonly', s => s.getAll())) || [];
  return all.map(normalizeSound);
}
export async function saveSound(s) {
  const meta = metaOf(s);
  await run(['sounds', 'meta'], 'readwrite', (ss, ms) => { ss.put(s); ms.put(meta); });
  files.saved(s, meta);
  return meta;
}
export async function deleteSound(id) { await run(['sounds', 'meta'], 'readwrite', (ss, ms) => { ss.delete(id); ms.delete(id); }); files.deleted(id); }
export async function clearAll() { await run(['sounds', 'meta'], 'readwrite', (ss, ms) => { ss.clear(); ms.clear(); }); await files.trashAll(); }
export function requestPersistence() { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ } }

// Linux app: every sound is also a file in ~/Kralnu Dev Lab/Sound Lab/ (shared/labfiles.js): a .kdlpack (a plain zip).
const files = dbFiles({ tool: 'Sound Lab', slug: 'sound-lab', kind: 'sound', run, store: 'sounds', metaFor: rec => metaOf(normalizeSound(rec)) });
/** Once per visit: sounds copied into or changed in the folder come in; sounds not in the folder go out. */
export const syncFiles = () => files.sync();
export const filesAvailable = files.available;
