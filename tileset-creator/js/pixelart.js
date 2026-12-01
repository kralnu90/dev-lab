// Read sprites straight from Pixel Art (same site, so same IndexedDB). Read-only: we never write to
// Pixel Art's database, and we never create it if Pixel Art hasn't been opened yet.
const DB = 'kralnu-pixel-labs';

function openExisting() {
  return new Promise(resolve => {
    let req;
    try { req = indexedDB.open(DB); } catch (e) { resolve(null); return; }
    let created = false;
    // No version given: if the database doesn't exist the browser would create it. Cancel that.
    req.onupgradeneeded = () => { created = true; req.transaction.abort(); };
    req.onsuccess = () => {
      const d = req.result;
      if (created || !d.objectStoreNames.contains('projects')) { d.close(); resolve(null); return; }
      resolve(d);
    };
    req.onerror = e => { e.preventDefault && e.preventDefault(); resolve(null); };
  });
}

/** [{ id, name, width, height, frames, thumb, updatedAt }] newest first; [] if Pixel Art has none. */
export async function listSprites() {
  const d = await openExisting();
  if (!d) return [];
  try {
    const all = await new Promise((resolve, reject) => {
      const r = d.transaction('projects', 'readonly').objectStore('projects').getAll();
      r.onsuccess = () => resolve(r.result || []); r.onerror = () => reject(r.error);
    });
    return all.map(({ sprite, ...meta }) => ({ ...meta, grid: sprite && sprite.grid })).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch (e) { return []; } finally { d.close(); }
}

/** The full sprite document ({ width, height, layers, frames, cels: Map, grid }) or null. */
export async function loadSprite(id) {
  const d = await openExisting();
  if (!d) return null;
  try {
    const rec = await new Promise((resolve, reject) => {
      const r = d.transaction('projects', 'readonly').objectStore('projects').get(id);
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    return rec ? rec.sprite : null;
  } catch (e) { return null; } finally { d.close(); }
}
