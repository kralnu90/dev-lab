// Tiny promise-based IndexedDB wrapper (no library).
// Stores: samples (audio blobs + metadata), projects, recordings, presets.

const DB_NAME = 'kdl-audio-lab';
const DB_VERSION = 1;
export const STORES = ['samples', 'projects', 'recordings', 'presets'];

let dbPromise = null;

export class StorageError extends Error {
  constructor(message, cause) { super(message); this.cause = cause; this.isQuota = isQuotaError(cause); }
}

export function isQuotaError(e) {
  return !!e && (e.name === 'QuotaExceededError' || e.code === 22 || /quota/i.test(e.message || ''));
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) { reject(new StorageError('This browser has no IndexedDB, so Audio Lab cannot save.')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(new StorageError('Could not open storage.', req.error));
    req.onblocked = () => reject(new StorageError('Storage is blocked by another Audio Lab tab. Close other tabs and reload.'));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

function run(store, mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    let tx;
    try { tx = db.transaction(store, mode); } catch (e) { reject(new StorageError('Storage error.', e)); return; }
    const os = tx.objectStore(store);
    let result;
    try {
      const req = fn(os);
      if (req) req.onsuccess = () => { result = req.result; };
    } catch (e) { reject(new StorageError('Storage error.', e)); return; }
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => {
      const err = tx.error || (tx.error === null ? new Error('aborted') : tx.error);
      reject(new StorageError(isQuotaError(err)
        ? 'Your device storage is full. Delete some samples or projects (or export them first) and try again.'
        : 'Saving failed: ' + (err && err.message || 'unknown error'), err));
    };
  }));
}

export const db = {
  get: (store, id) => run(store, 'readonly', os => os.get(id)),
  getAll: (store) => run(store, 'readonly', os => os.getAll()),
  put: (store, value) => run(store, 'readwrite', os => os.put(value)),
  delete: (store, id) => run(store, 'readwrite', os => os.delete(id)),
  clear: (store) => run(store, 'readwrite', os => os.clear()),
  async clearAll() { for (const s of STORES) await db.clear(s); },
};

/** Storage used / available, plus whether storage is persistent. */
export async function storageInfo() {
  const out = { usage: NaN, quota: NaN, persisted: false };
  try {
    if (navigator.storage && navigator.storage.estimate) Object.assign(out, await navigator.storage.estimate());
    if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted();
  } catch (e) { /* ignore */ }
  return out;
}

export async function requestPersist() {
  try { return !!(navigator.storage && navigator.storage.persist && await navigator.storage.persist()); }
  catch (e) { return false; }
}
