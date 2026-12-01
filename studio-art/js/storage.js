// Paintings live in IndexedDB (database `kralnu-studio-art`): each layer is a PNG Blob inside the painting.
// A `meta` store keeps the home list fast (name, size, layer count, a small picture).
// Settings live in localStorage via KDL.store('studio-art').
import { normalizePainting } from './model.js';

const DB = 'kralnu-studio-art';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('paintings')) d.createObjectStore('paintings', { keyPath: 'id' });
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

export const metaOf = (p, thumb) => ({ id: p.id, name: p.name, w: p.w, h: p.h, layers: p.layers.length, modified: p.modified, created: p.created, thumb });

export async function listPaintings() {
  const all = (await run('meta', 'readonly', s => s.getAll())) || [];
  return all.sort((a, b) => b.modified - a.modified);
}
export async function loadPainting(id) {
  const rec = await run('paintings', 'readonly', s => s.get(id));
  return rec ? normalizePainting(rec) : null;
}
/** thumb: a small picture Blob for the home card (kept from before when undefined). */
export async function savePainting(p, thumb) {
  if (thumb === undefined) { const old = await run('meta', 'readonly', s => s.get(p.id)); thumb = old ? old.thumb : null; }
  const rec = { id: p.id, name: p.name, w: p.w, h: p.h, paper: p.paper, active: p.active, created: p.created, modified: p.modified, ref: p.ref || null,
    layers: p.layers.map(l => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend, locked: l.locked, alphaLock: l.alphaLock, data: l.data })) };
  await run(['paintings', 'meta'], 'readwrite', (ps, ms) => { ps.put(rec); ms.put(metaOf(p, thumb)); });
}
export async function deletePainting(id) { await run(['paintings', 'meta'], 'readwrite', (ps, ms) => { ps.delete(id); ms.delete(id); }); }
export async function clearAll() { await run(['paintings', 'meta'], 'readwrite', (ps, ms) => { ps.clear(); ms.clear(); }); }
export function requestPersistence() { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ } }
