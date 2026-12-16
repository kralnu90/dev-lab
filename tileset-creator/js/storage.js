// Projects live in IndexedDB (database `kralnu-tileset-creator`): tiles and map layers are typed
// arrays, which IndexedDB stores directly. A separate `meta` store keeps the list screen fast.
// Settings live in localStorage via KDL.store('tileset-creator').
import { normalizeProject } from './model.js';
import { dbFiles } from '../../shared/labfiles.js';

const DB = 'kralnu-tileset-creator';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbp = null; reject(req.error); };
      req.onblocked = () => console.warn('Tileset Creator database is open in another tab');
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

export function metaOf(p, thumb) {
  return { id: p.id, name: p.name, modified: p.modified, created: p.created, tileW: p.tileW, tileH: p.tileH, mapW: p.map.w, mapH: p.map.h, tiles: p.tiles.length, layers: p.map.layers.length, levels: p.levels.length, thumb: thumb || '' };
}

export async function listProjects() {
  const all = (await run('meta', 'readonly', s => s.getAll())) || [];
  return all.sort((a, b) => b.modified - a.modified);
}

export async function loadProject(id) {
  const rec = await run('projects', 'readonly', s => s.get(id));
  return rec ? normalizeProject(rec) : null;
}

export async function saveProject(p, thumb) {
  const meta = metaOf(p, thumb);
  await run(['projects', 'meta'], 'readwrite', (ps, ms) => { ps.put(p); ms.put(meta); });
  files.saved(p, meta);
  return meta;
}

export async function deleteProject(id) {
  await run(['projects', 'meta'], 'readwrite', (ps, ms) => { ps.delete(id); ms.delete(id); });
  files.deleted(id);
}

export async function clearAll() {
  await run(['projects', 'meta'], 'readwrite', (ps, ms) => { ps.clear(); ms.clear(); });
  await files.trashAll();
}

/** Ask the browser not to evict our data under storage pressure (best effort). */
export function requestPersistence() {
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ }
}

// Linux app: every map is also a file in ~/Kralnu Dev Lab/Tileset Creator/ (shared/labfiles.js): a .kdlpack (a plain zip).
const files = dbFiles({ tool: 'Tileset Creator', slug: 'tileset-creator', kind: 'map', run, store: 'projects', metaFor: rec => metaOf(normalizeProject(rec), '') });
/** Once per visit: maps copied into or changed in the folder come in; maps not in the folder go out. */
export const syncFiles = () => files.sync();
export const filesAvailable = files.available;
