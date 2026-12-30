// Voice Lab's saves, all on this device: IndexedDB `kralnu-voice-lab`.
//   projects  the script, cast and settings (small)        meta     the home-screen cards
//   takes     { id, projectId, blob }: the untouched recordings (big)      presets  your own voices
// Settings and "where you were" live in localStorage through KDL.store('voice-lab').
import { normalizeProject, normalizeTake, uid, bytesOf, counts } from './model.js';
import { cleanVoice } from './params.js';
import { mirror, packRecord, unpackRecord } from '../../shared/labfiles.js';

const DB = 'kralnu-voice-lab';
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('meta', { keyPath: 'id' }); d.createObjectStore('presets', { keyPath: 'id' });
        d.createObjectStore('takes', { keyPath: 'id' }).createIndex('projectId', 'projectId');
      };
      req.onsuccess = () => { const d = req.result; d.onversionchange = () => { d.close(); dbp = null; }; resolve(d); };
      req.onerror = () => { dbp = null; reject(req.error); };
    });
  }
  return dbp;
}
export const isQuota = e => !!e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''));
const friendly = e => (isQuota(e) ? Object.assign(new Error('This device is out of space for Voice Lab. Delete some old takes (⋯ → Storage) and try again.'), { quota: true }) : e || new Error('Save cancelled'));
function run(stores, mode, fn) {
  return db().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode); let result;
    let r; try { r = fn(...[].concat(stores).map(s => t.objectStore(s))); } catch (e) { t.abort(); reject(friendly(e)); return; } // nothing half done
    if (r && 'onsuccess' in r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(friendly(t.error)); t.onabort = () => reject(friendly(t.error));
  }));
}

export const metaOf = p => { const c = counts(p); return { id: p.id, name: p.name, created: p.created, modified: p.modified, characters: p.characters.map(x => ({ icon: x.icon, name: x.name })), lines: c.total, approved: c.approved, recorded: c.recorded, bytes: bytesOf(p) }; };
export async function listProjects() { return ((await run('meta', 'readonly', s => s.getAll())) || []).sort((a, b) => b.modified - a.modified); }
export async function loadProject(id) { const r = await run('projects', 'readonly', s => s.get(id)); return r ? normalizeProject(r) : null; }
export async function saveProject(p, { touch = true } = {}) {
  if (touch) p.modified = Date.now();
  const rec = JSON.parse(JSON.stringify(p));
  await run(['projects', 'meta'], 'readwrite', (ps, ms) => { ps.put(rec); ms.put(metaOf(p)); });
  files.saved({ id: p.id, name: p.name, modified: p.modified });
  return p;
}
/** Deletes a project and its takes. Returns a function that puts everything back. */
export async function deleteProject(id) {
  const rec = await run('projects', 'readonly', s => s.get(id)), takes = await takesOfProject(id);
  await run(['projects', 'meta', 'takes'], 'readwrite', (ps, ms, ts) => { ps.delete(id); ms.delete(id); takes.forEach(t => ts.delete(t.id)); });
  files.deleted(id);
  return async () => { if (takes.length) await run('takes', 'readwrite', ts => { takes.forEach(t => ts.put(t)); }); if (rec) await saveProject(normalizeProject(rec), { touch: false }); };
}
export const takesOfProject = id => run('takes', 'readonly', s => s.index('projectId').getAll(id)).then(r => r || []);

/** Saves a recording. The take's details go in the project; this is only the sound. */
export const putTake = (projectId, id, blob) => run('takes', 'readwrite', s => s.put({ id, projectId, blob }));
/** Several at once: all are saved, or none. */
export const putTakes = (projectId, list) => run('takes', 'readwrite', s => { for (const { id, blob } of list) s.put({ id, projectId, blob }); });
export async function getTake(id) { const r = await run('takes', 'readonly', s => s.get(id)); return r ? r.blob : null; }
/** Deletes recordings; returns a function that puts them back. */
export async function deleteTakes(ids) {
  const kept = (await Promise.all(ids.map(id => run('takes', 'readonly', s => s.get(id))))).filter(Boolean);
  await run('takes', 'readwrite', s => { ids.forEach(id => s.delete(id)); });
  return () => run('takes', 'readwrite', s => { kept.forEach(r => s.put(r)); });
}

/** The same project again, with its own copy of every take. */
export async function copyProject(p, takes, name) {
  const map = new Map(), n = normalizeProject(JSON.parse(JSON.stringify(p))), now = Date.now();
  n.id = uid(); n.name = name.slice(0, 60); n.created = now;
  for (const l of n.lines) { for (const t of l.takes) { const old = t.id; t.id = uid(); map.set(old, t.id); } l.chosen = map.get(l.chosen) || null; }
  for (const t of takes) if (map.has(t.id) && t.blob) await putTake(n.id, map.get(t.id), t.blob);
  await saveProject(n);
  return n;
}
export async function duplicateProject(id) { const p = await loadProject(id); return p && copyProject(p, await takesOfProject(id), p.name + ' copy'); }

/* ---------- your own voices ---------- */
const cleanPreset = p => ({ id: String(p.id || uid()), name: String(p.name || 'My voice').slice(0, 40), icon: String(p.icon || '🎛️').slice(0, 12), created: +p.created || Date.now(), voice: cleanVoice(p.voice) });
export async function listPresets() { return ((await run('presets', 'readonly', s => s.getAll())) || []).map(cleanPreset).sort((a, b) => a.created - b.created); }
export async function savePreset(p) { const c = cleanPreset(p); await run('presets', 'readwrite', s => s.put(c)); return c; }
export const deletePreset = id => run('presets', 'readwrite', s => s.delete(id));
export const presetsFile = list => ({ kdl: 1, type: 'voice-presets', name: list.length === 1 ? list[0].name : 'Voice Lab presets', id: uid(), created: new Date().toISOString(), tool: 'voice-lab', data: { presets: list.map(p => ({ name: p.name, icon: p.icon, voice: cleanVoice(p.voice) })) } });
/** Presets out of a file made by presetsFile. Always new copies. */
export function readPresets(json) {
  const list = json && json.type === 'voice-presets' && json.data && Array.isArray(json.data.presets) ? json.data.presets : null;
  if (!list || !list.length) throw new Error('That file has no Voice Lab presets in it.');
  return list.slice(0, 200).map((p, i) => cleanPreset({ name: p.name, icon: p.icon, voice: p.voice, created: Date.now() + i }));
}

/* ---------- space ---------- */
export async function usage() {
  const used = (await listProjects()).reduce((n, m) => n + (m.bytes || 0), 0); let free = null, quota = null;
  try { const e = await navigator.storage.estimate(); quota = e.quota || null; free = quota ? Math.max(0, quota - (e.usage || 0)) : null; } catch (e) { /* not supported */ }
  return { used, free, quota, low: free != null && (free < 150e6 || free / quota < 0.1) };
}
export const sizeText = b => (b < 1e6 ? `${Math.max(0, Math.round(b / 1e3))} KB` : b < 1e9 ? `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB` : `${(b / 1e9).toFixed(1)} GB`);
export function requestPersistence() { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ } }
export async function clearAll() { await run(['projects', 'meta', 'takes', 'presets'], 'readwrite', (...s) => { s.forEach(x => x.clear()); }); await files.trashAll(); }

/* ---------- backup files (.kdlvoice) and the Linux app's real files (.kdlpack): the same zip inside ---------- */
const bundle = async id => {
  const p = await loadProject(id); if (!p) throw new Error('That project is gone.');
  return { project: p, takes: (await takesOfProject(id)).map(t => ({ id: t.id, blob: t.blob })), presets: await listPresets() };
};
export async function backupProject(id) {
  const b = await bundle(id);
  return { name: b.project.name, blob: new Blob([await packRecord(b, { tool: 'voice-lab', kind: 'voice-project', id, name: b.project.name, modified: b.project.modified })], { type: 'application/zip' }) };
}
async function openBundle(bytes) {
  let r; try { r = await unpackRecord(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); } catch (e) { throw new Error('That is not a Voice Lab project file (or it is damaged).'); }
  if (r.about.tool !== 'voice-lab' || !r.record || !r.record.project) throw new Error('That is not a Voice Lab project file.');
  return { project: normalizeProject(r.record.project), takes: (r.record.takes || []).filter(t => t && t.id && t.blob), presets: r.record.presets || [] };
}
/** Always comes in as a new project, so nothing here is overwritten. Your own voices it brings are added if missing. */
export async function importProject(bytes) {
  const b = await openBundle(bytes), have = await listPresets(), names = (await listProjects()).map(m => m.name);
  for (const p of b.presets) if (p && !have.some(h => h.id === p.id)) await savePreset(p);
  const n = await copyProject(b.project, b.takes, names.includes(b.project.name) ? b.project.name + ' (imported)' : b.project.name);
  return { project: n, missing: b.project.lines.reduce((m, l) => m + l.takes.filter(t => !b.takes.some(x => x.id === t.id)).length, 0) };
}

const files = mirror({
  tool: 'Voice Lab', ext: 'kdlpack', delay: 5000, // recordings are big: wait for a pause
  encode: async x => { const b = x.project ? x : await bundle(x.id); return packRecord({ project: b.project, takes: b.takes, presets: b.presets }, { tool: 'voice-lab', kind: 'voice-project', id: b.project.id, name: b.project.name, modified: b.project.modified }); },
  decode: async bytes => { const b = await openBundle(bytes); return { id: b.project.id, name: b.project.name, modified: b.project.modified, ...b }; },
});
export const filesAvailable = files.available;
let synced = null;
/** Linux app, once per visit: projects copied into or changed in ~/Kralnu Dev Lab/Voice Lab come in, the rest go out. */
export function syncFiles() {
  if (!synced) synced = files.reconcile({
    list: listProjects,
    load: async id => { const p = await loadProject(id); return p && { id, name: p.name, modified: p.modified }; },
    store: async x => {
      for (const t of x.takes) await putTake(x.project.id, t.id, t.blob);
      await run(['projects', 'meta'], 'readwrite', (ps, ms) => { ps.put(JSON.parse(JSON.stringify(x.project))); ms.put(metaOf(x.project)); });
    },
  }).catch(e => { console.warn('Voice Lab files:', e); return { imported: 0, written: 0, failed: 1 }; });
  return synced;
}
export const flushFiles = () => files.flush();
export { normalizeTake };
