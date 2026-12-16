// Paintings live in IndexedDB (database `kralnu-studio-art`): each layer is a PNG Blob inside the painting.
// A `meta` store keeps the home list fast (name, size, layer count, a small picture).
// Settings live in localStorage via KDL.store('studio-art').
import { normalizePainting } from './model.js';
import { dbFiles } from '../../shared/labfiles.js';

const DB = 'kralnu-studio-art';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 3);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('paintings')) d.createObjectStore('paintings', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'id' });
        // v2 (part 3): timelapse frames, one record per frame: { pid, n, blob }.
        if (!d.objectStoreNames.contains('timelapse')) d.createObjectStore('timelapse', { keyPath: ['pid', 'n'] });
        // v3 (v0.25): your own practice templates: { id, name, notes, palette, kind, w, h, outline (PNG Blob), px?, thumb, … }.
        if (!d.objectStoreNames.contains('templates')) d.createObjectStore('templates', { keyPath: 'id' });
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
  const rec = { id: p.id, name: p.name, w: p.w, h: p.h, paper: p.paper, active: p.active, created: p.created, modified: p.modified, ref: p.ref || null, thumbs: p.thumbs || null, persp: p.persp || null, anim: p.anim || null,
    layers: p.layers.map(l => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend, locked: l.locked, alphaLock: l.alphaLock, data: l.data })) };
  const meta = metaOf(p, thumb);
  await run(['paintings', 'meta'], 'readwrite', (ps, ms) => { ps.put(rec); ms.put(meta); });
  files.saved(rec, meta);
}

// Linux app: every painting is also a file in ~/Kralnu Dev Lab/Studio Art/ (shared/labfiles.js): a .kdlpack (a
// plain zip) with the painting (layers as PNGs inside) and its home-card details. Timelapse frames and your own
// practice templates stay in the app only.
const files = dbFiles({ tool: 'Studio Art', slug: 'studio-art', kind: 'painting', run, store: 'paintings', metaFor: rec => metaOf({ ...rec, layers: rec.layers || [] }, null) });
/** Once per visit: paintings copied into or changed in the folder come in; paintings not in the folder go out. */
export const syncFiles = () => files.sync();
export const filesAvailable = files.available;
const frameRange = pid => IDBKeyRange.bound([pid, 0], [pid, Infinity]);
export async function deletePainting(id) { await run(['paintings', 'meta', 'timelapse'], 'readwrite', (ps, ms, ts) => { ps.delete(id); ms.delete(id); ts.delete(frameRange(id)); }); files.deleted(id); }
export async function clearAll() { await run(['paintings', 'meta', 'timelapse', 'templates'], 'readwrite', (ps, ms, ts, tt) => { ps.clear(); ms.clear(); ts.clear(); tt.clear(); }); await files.trashAll(); }

/* ---------- your own practice templates ---------- */
export async function listTemplateRecs() { return ((await run('templates', 'readonly', s => s.getAll())) || []).sort((a, b) => (b.created || 0) - (a.created || 0)); }
export async function getTemplateRec(id) { return (await run('templates', 'readonly', s => s.get(id))) || null; }
export async function putTemplateRec(rec) { await run('templates', 'readwrite', s => { s.put(rec); }); }
export async function deleteTemplateRec(id) { await run('templates', 'readwrite', s => { s.delete(id); }); }

/* ---------- timelapse frames ---------- */
/** The frame numbers saved for a painting, oldest first. */
export async function frameKeys(pid) { return ((await run('timelapse', 'readonly', s => s.getAllKeys(frameRange(pid)))) || []).map(k => k[1]); }
export async function addFrame(pid, n, blob) { await run('timelapse', 'readwrite', s => { s.put({ pid, n, blob }); }); }
export async function getFrames(pid) { return ((await run('timelapse', 'readonly', s => s.getAll(frameRange(pid)))) || []).map(r => r.blob); }
export async function deleteFrames(pid, ns) { await run('timelapse', 'readwrite', s => { for (const n of ns) s.delete([pid, n]); }); }
export async function clearFrames(pid) { await run('timelapse', 'readwrite', s => { s.delete(frameRange(pid)); }); }
export function requestPersistence() { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ } }
