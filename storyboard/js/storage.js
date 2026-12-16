// Boards live in IndexedDB (database `kralnu-storyboard`): pictures are stored as PNG Blobs inside the board.
// A `meta` store keeps the home list fast (name, counts and a small cover picture, no full pictures loaded).
// Settings live in localStorage via KDL.store('storyboard').
import { normalizeBoard, totalDuration } from './model.js';
import { dbFiles } from '../../shared/labfiles.js';

const DB = 'kralnu-storyboard';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('boards')) d.createObjectStore('boards', { keyPath: 'id' });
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
    t.onabort = () => reject(t.error || new Error('Save cancelled (the device may be out of space)'));
  }));
}

export function metaOf(b, cover = null) {
  return { id: b.id, name: b.name, aspect: b.aspect, panels: b.panels.length, duration: totalDuration(b), modified: b.modified, created: b.created, cover };
}

export async function listBoards() {
  const all = (await run('meta', 'readonly', s => s.getAll())) || [];
  return all.sort((a, b) => b.modified - a.modified);
}
export async function loadBoard(id) {
  const rec = await run('boards', 'readonly', s => s.get(id));
  return rec ? normalizeBoard(rec) : null;
}
/** Save a board; `cover` is a small Blob picture for the home card (kept from before when not given). */
export async function saveBoard(b, cover) {
  if (cover === undefined) { const old = await run('meta', 'readonly', s => s.get(b.id)); cover = old ? old.cover : null; }
  const meta = metaOf(b, cover);
  // Store plain objects (the editor may hold extra runtime fields on panels).
  const rec = { id: b.id, name: b.name, aspect: b.aspect, created: b.created, modified: b.modified, cast: b.cast || [], music: b.music || null,
    panels: b.panels.map(p => ({ id: p.id, ink: p.ink, bg: p.bg, paper: p.paper, shot: p.shot, move: p.move, duration: p.duration, transition: p.transition, action: p.action, dialogue: p.dialogue, notes: p.notes, prompt: p.prompt, sounds: p.sounds || [], stickers: p.stickers || [], scene: p.scene || '', choices: p.choices || [], next: p.next || '' })) };
  await run(['boards', 'meta'], 'readwrite', (bs, ms) => { bs.put(rec); ms.put(meta); });
  files.saved(rec, meta);
  return meta;
}
export async function deleteBoard(id) { await run(['boards', 'meta'], 'readwrite', (bs, ms) => { bs.delete(id); ms.delete(id); }); files.deleted(id); }
export async function clearAll() { await run(['boards', 'meta'], 'readwrite', (bs, ms) => { bs.clear(); ms.clear(); }); await files.trashAll(); }
export function requestPersistence() { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ } }

// Linux app: every board is also a file in ~/Kralnu Dev Lab/Storyboard/ (shared/labfiles.js): a .kdlpack (a plain zip).
const files = dbFiles({ tool: 'Storyboard', slug: 'storyboard', kind: 'board', run, store: 'boards', metaFor: rec => metaOf(normalizeBoard(rec), null) });
/** Once per visit: boards copied into or changed in the folder come in; boards not in the folder go out. */
export const syncFiles = () => files.sync();
export const filesAvailable = files.available;
