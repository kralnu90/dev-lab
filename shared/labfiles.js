// Real save files (Linux app). Every tool keeps its work in the app as before (IndexedDB) and, in the Linux
// app, also as normal files in ~/Kralnu Dev Lab/<Tool>/: one file per project, written a moment after each
// save, so the work is on disk, in plain view, and ready for the Google sync to come.
//
//   const files = mirror({ tool: 'Studio Art', ext: 'kdlpack', idOf, nameOf, modifiedOf,
//                          encode: async rec => bytes, decode: async bytes => rec });
//   files.saved(rec)    after the tool saves a project (debounced per project)
//   files.deleted(id)   after the tool deletes one (the file goes to ~/Kralnu Dev Lab/.trash/)
//   files.reconcile({ list, load, store })   on start: files that are new or newer on disk come into the app
//                       (a project copied in, or edited elsewhere); projects not on disk yet are written out.
//
// On the website and in the Android app `available` is false and every call does nothing.
// The .kdlpack format (packRecord/unpackRecord) is an ordinary zip: kdlpack.json (what it is), record.json
// (the project, with pictures and sounds pointed at) and the pictures and sounds as files in media/.
// Nothing here ever deletes a file outright, and a file that can't be read is left alone.

const bridge = () => (globalThis.kdlDesktop && globalThis.kdlDesktop.files) || null;
export const available = !!bridge();

/** Where the files are: { lab, drive, labExists, driveExists } (null off the Linux app). */
export async function info() { const b = bridge(); return b ? b.info() : null; }
/** Opens ~/Kralnu Dev Lab/<sub> in the Files app. */
export async function openFolder(sub = '') { const b = bridge(); if (b) await b.openFolder(sub); }
/** Low-level access for tools with their own needs (Pixel Art's Drive import). */
export function raw() { return bridge(); }

/** The tool folders inside ~/Kralnu Dev Lab. */
export const TOOL_FOLDERS = ['Studio Art', 'Pixel Art', 'Tileset Creator', 'Sound Lab', 'Audio Lab', 'Storyboard', 'Voice Lab'];

/**
 * The launcher's "Reset all lab data": every save file (and each tool's link file) moves to ~/Kralnu Dev Lab/.trash,
 * so the tools start empty and nothing is brought back in. Returns how many files moved.
 */
export async function trashEverything() {
  const b = bridge();
  if (!b) return 0;
  let n = 0;
  for (const t of TOOL_FOLDERS) {
    for (const f of await b.list('lab', t).catch(() => [])) if (await b.trash('lab', `${t}/${f.name}`).catch(() => false)) n++;
    await b.trash('lab', `${t}/.kdl-index.json`).catch(() => false);
  }
  return n;
}

// ---------------------------------------------------------------- names

/** A file name that's safe on every system, from a project name. */
export function safeName(name, fallback = 'Untitled') {
  const s = String(name || '').normalize('NFC')
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '');
  return (s || fallback).slice(0, 80);
}

/** `base.ext`, or `base (2).ext`… so it doesn't clash with names in `taken` (a Set of lower-case names). */
export function uniqueName(base, ext, taken) {
  let n = `${base}.${ext}`, k = 2;
  while (taken.has(n.toLowerCase())) n = `${base} (${k++}).${ext}`;
  return n;
}

// ---------------------------------------------------------------- the mirror

/**
 * opts: { tool, ext, encode(rec) → bytes, decode(bytes, fileName, { id, mtime }) → rec | null, idOf?, nameOf?,
 *         modifiedOf?, delay? }. `id` is the project the file was last linked to (null for a file new to us), for
 *         formats like .aseprite that can't hold one; `mtime` is when the file last changed.
 */
export function mirror(opts) {
  const { tool, ext, encode, decode } = opts;
  const delay = opts.delay || 700; // ms after the last save before the file is written
  const idOf = opts.idOf || (r => r.id), nameOf = opts.nameOf || (r => r.name), modifiedOf = opts.modifiedOf || (r => r.modified || 0);
  const INDEX = `${tool}/.kdl-index.json`;
  const off = { available: false, saved() {}, deleted() {}, async reconcile() { return { imported: 0, written: 0 }; }, flush: async () => {}, trashAll: async () => 0 };
  const b = bridge();
  if (!b) return off;

  // index: id → { file, mtime, size, modified } (what we last wrote or read for that project).
  let index = null, chain = Promise.resolve();
  const timers = new Map(), pending = new Map(), quiet = new Set();
  const serial = fn => (chain = chain.then(fn, fn)); // one file job at a time

  async function loadIndex() {
    if (index) return index;
    try { index = JSON.parse(new TextDecoder().decode(await b.read('lab', INDEX))).files || {}; } catch { index = {}; }
    return index;
  }
  // Written straight after every file change (inside the same job), so closing the app a moment after a save
  // can't leave a file the index doesn't know (it would come back in as a copy).
  const writeIndex = () => b.write('lab', INDEX, new TextEncoder().encode(JSON.stringify({ kdlIndex: 1, tool, files: index }, null, 1)));
  const warn = e => console.warn(`[${tool} files]`, e && e.message || e);
  const taken = (except) => new Set(Object.entries(index).filter(([id]) => id !== except).map(([, v]) => v.file.toLowerCase()));

  async function write(rec) {
    await loadIndex();
    const id = String(idOf(rec));
    const bytes = await encode(rec);
    const want = uniqueName(safeName(nameOf(rec)), ext, taken(id));
    const old = index[id];
    let file = old && old.file;
    if (!file || safeName(nameOf(rec)) !== file.replace(new RegExp(`( \\(\\d+\\))?\\.${ext}$`), '')) {
      // New, or renamed in the app: the file follows the name.
      if (file && file !== want) await b.move('lab', `${tool}/${file}`, `${tool}/${want}`).catch(() => false);
      file = want;
    }
    const st = await b.write('lab', `${tool}/${file}`, bytes);
    index[id] = { file, mtime: st.mtime, size: st.size, modified: modifiedOf(rec) };
    await writeIndex();
  }

  const m = {
    available: true,
    tool,
    /** The tool just saved `rec`: write its file shortly (the latest version wins). */
    saved(rec) {
      const id = String(idOf(rec));
      if (quiet.has(id)) return; // it was just read from disk
      pending.set(id, rec);
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => {
        timers.delete(id);
        const r = pending.get(id); pending.delete(id);
        serial(() => write(r)).catch(warn);
      }, delay));
    },
    /** The tool deleted project `id`: its file goes to the lab's .trash folder. */
    deleted(id) {
      id = String(id);
      clearTimeout(timers.get(id)); timers.delete(id); pending.delete(id);
      serial(async () => {
        await loadIndex();
        const e = index[id];
        if (!e) return;
        await b.trash('lab', `${tool}/${e.file}`).catch(() => false);
        delete index[id];
        await writeIndex();
      }).catch(warn);
    },
    /**
     * "Reset save data": every file of this tool goes to the lab's .trash folder (so it isn't brought straight back
     * in on the next start). Returns how many files moved.
     */
    async trashAll() {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear(); pending.clear();
      return serial(async () => {
        await loadIndex();
        let n = 0;
        for (const f of await b.list('lab', tool)) if (f.name.toLowerCase().endsWith(`.${ext}`) && await b.trash('lab', `${tool}/${f.name}`).catch(() => false)) n++;
        index = {};
        await writeIndex();
        return n;
      });
    },
    /** Write out anything waiting (e.g. before closing). */
    async flush() {
      for (const [id, t] of timers) { clearTimeout(t); timers.delete(id); const r = pending.get(id); pending.delete(id); if (r) serial(() => write(r)).catch(warn); }
      await chain;
    },
    /**
     * Bring the app and the folder together:
     *   list()  → [{ id, modified }] of the projects in the app
     *   load(id) → the full project, store(rec) → save it into the app (it won't be written straight back)
     * Returns { imported, written, failed }.
     */
    async reconcile({ list, load, store }) {
      return serial(async () => {
        await loadIndex();
        const inApp = new Map((await list()).map(r => [String(r.id), r.modified || 0]));
        const onDisk = await b.list('lab', tool);
        const byFile = new Map(Object.entries(index).map(([id, e]) => [e.file, id]));
        let imported = 0, written = 0, failed = 0;
        const seen = new Set();
        for (const f of onDisk) {
          if (!f.name.toLowerCase().endsWith(`.${ext}`)) continue;
          const knownId = byFile.get(f.name);
          const e = knownId && index[knownId];
          if (e && e.mtime === f.mtime && e.size === f.size && inApp.has(knownId)) { seen.add(knownId); continue; } // unchanged
          let rec;
          try { rec = await decode(await b.read('lab', `${tool}/${f.name}`), f.name, { id: knownId || null, mtime: f.mtime }); } catch (err) { failed++; warn(`${f.name}: ${err.message || err}`); continue; }
          if (!rec) continue;
          const id = String(idOf(rec));
          seen.add(id);
          if (!inApp.has(id) || modifiedOf(rec) > inApp.get(id)) {
            quiet.add(id);
            try { await store(rec); imported++; inApp.set(id, modifiedOf(rec)); } finally { setTimeout(() => quiet.delete(id), 2000); }
          }
          index[id] = { file: f.name, mtime: f.mtime, size: f.size, modified: modifiedOf(rec) }; // if the app's copy is newer, the loop below writes it out
        }
        // Projects in the app with no file yet, or saved since their file was written.
        const names = new Set(onDisk.map(f => f.name));
        for (const [id, modified] of inApp) {
          const e = index[id];
          if (e && names.has(e.file) && (e.modified || 0) >= modified) continue;
          const rec = await load(id);
          if (!rec) continue;
          try { await write(rec); written++; } catch (err) { failed++; warn(err); }
        }
        await writeIndex();
        return { imported, written, failed };
      });
    },
  };
  return m;
}

// ---------------------------------------------------------------- the usual tool database

/**
 * The common case: a tool whose IndexedDB has a project store and a `meta` store (the home-card details), both
 * keyed by id, reached through the tool's own `run(stores, mode, fn)`. Each project becomes `<name>.kdlpack`
 * holding { rec, meta }.
 *   const files = dbFiles({ tool: 'Sound Lab', slug: 'sound-lab', kind: 'sound', run, store: 'sounds', metaFor })
 *   files.saved(rec, meta) · files.deleted(id) · await files.sync() (once per visit) · await files.trashAll()
 * `metaFor(rec)` rebuilds the meta when a file has none.
 */
export function dbFiles({ tool, slug, kind, run, store, metaStore = 'meta', metaFor }) {
  const m = mirror({
    tool, ext: 'kdlpack',
    encode: x => packRecord({ rec: x.rec, meta: x.meta }, { tool: slug, kind, id: x.id, name: x.name, modified: x.modified }),
    decode: async bytes => {
      const { about, record } = await unpackRecord(bytes);
      if (about.tool !== slug || !record.rec || record.rec.id == null) throw new Error(`not a ${tool} file`);
      const rec = record.rec;
      return { id: rec.id, name: rec.name, modified: rec.modified || 0, rec, meta: record.meta || await metaFor(rec) };
    },
  });
  let synced = null;
  const wrap = (rec, meta) => ({ id: rec.id, name: rec.name, modified: rec.modified || 0, rec, meta });
  return {
    available: m.available,
    saved(rec, meta) { m.saved(wrap(rec, meta)); },
    deleted(id) { m.deleted(id); },
    trashAll: () => m.trashAll(),
    flush: () => m.flush(),
    /** Once per visit: { imported, written, failed }. */
    sync() {
      if (!synced) synced = m.reconcile({
        list: async () => (await run(metaStore, 'readonly', s => s.getAll())) || [],
        load: async id => {
          const [rec, meta] = await Promise.all([run(store, 'readonly', s => s.get(id)), run(metaStore, 'readonly', s => s.get(id))]);
          return rec ? wrap(rec, meta || await metaFor(rec)) : null;
        },
        store: async x => { await run([store, metaStore], 'readwrite', (ps, ms) => { ps.put(x.rec); ms.put(x.meta); }); },
      }).catch(e => { console.warn(`${tool} files:`, e); return { imported: 0, written: 0, failed: 1 }; });
      return synced;
    },
  };
}

// ---------------------------------------------------------------- .kdlpack (a plain zip)

/**
 * Pack a project record (anything IndexedDB can hold: objects, arrays, Blobs, ArrayBuffers, typed arrays,
 * Dates, Maps, Sets) into a zip. `about` goes into kdlpack.json.
 */
export async function packRecord(rec, about = {}) {
  const files = [];
  let n = 0;
  const media = (bytes, ext) => { const name = `media/${++n}.${ext}`; files.push({ name, bytes }); return name; };
  const extFor = type => ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'video/webm': 'webm', 'application/json': 'json' })[type] || 'bin';
  async function walk(v) {
    if (v === null || typeof v !== 'object') return typeof v === 'number' && !Number.isFinite(v) ? { $num: String(v) } : v;
    if (typeof Blob !== 'undefined' && v instanceof Blob) return { $blob: media(new Uint8Array(await v.arrayBuffer()), extFor(v.type)), type: v.type };
    if (v instanceof ArrayBuffer) return { $bytes: media(new Uint8Array(v), 'bin'), ctor: 'ArrayBuffer' };
    if (ArrayBuffer.isView(v)) return { $bytes: media(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice(), 'bin'), ctor: v.constructor.name };
    if (v instanceof Date) return { $date: v.toISOString() };
    if (v instanceof Map) return { $map: await Promise.all([...v].map(async ([k, x]) => [await walk(k), await walk(x)])) };
    if (v instanceof Set) return { $set: await Promise.all([...v].map(walk)) };
    if (Array.isArray(v)) return Promise.all(v.map(walk));
    const o = {};
    for (const k of Object.keys(v)) {
      if (v[k] === undefined || typeof v[k] === 'function') continue;
      o[k.startsWith('$') ? `$${k}` : k] = await walk(v[k]);
    }
    return o;
  }
  const record = await walk(rec);
  const enc = new TextEncoder();
  return zip([
    { name: 'kdlpack.json', bytes: enc.encode(JSON.stringify({ kdlpack: 1, saved: new Date().toISOString(), ...about }, null, 1)) },
    { name: 'record.json', bytes: enc.encode(JSON.stringify(record)) },
    ...files,
  ]);
}

export async function unpackRecord(bytes) {
  const entries = unzip(bytes);
  const get = name => { const e = entries.get(name); if (!e) throw new Error(`missing ${name}`); return e; };
  const about = JSON.parse(new TextDecoder().decode(get('kdlpack.json')));
  if (!about || about.kdlpack !== 1) throw new Error('not a Kralnu Dev Lab file');
  const CTORS = { Uint8Array, Uint8ClampedArray, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array };
  function walk(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(walk);
    if ('$blob' in v) return new Blob([get(v.$blob)], { type: v.type || '' });
    if ('$bytes' in v) {
      const u = get(v.$bytes).slice();
      if (v.ctor === 'ArrayBuffer') return u.buffer;
      const C = CTORS[v.ctor] || Uint8Array;
      return new C(u.buffer, 0, u.byteLength / (C.BYTES_PER_ELEMENT || 1));
    }
    if ('$date' in v) return new Date(v.$date);
    if ('$num' in v) return Number(v.$num);
    if ('$map' in v) return new Map(v.$map.map(([k, x]) => [walk(k), walk(x)]));
    if ('$set' in v) return new Set(v.$set.map(walk));
    const o = {};
    for (const k of Object.keys(v)) o[k.startsWith('$$') ? k.slice(1) : k] = walk(v[k]);
    return o;
  }
  return { about, record: walk(JSON.parse(new TextDecoder().decode(get('record.json')))) };
}

// ---------------------------------------------------------------- a small zip (stored, no compression)

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(u) { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** [{ name, bytes }] → zip bytes (files stored as they are: pictures and sounds are compressed already). */
export function zip(files) {
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = f.bytes, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

/** zip bytes → Map(name → bytes). Only stored (uncompressed) files, which is what zip() makes. */
export function unzip(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  const count = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder(), out = new Map();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('broken zip file');
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = dec.decode(u.subarray(p + 46, p + 46 + nl));
    if (method !== 0) throw new Error(`${name} is compressed (not made by the lab)`);
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    const data = u.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`${name} is damaged`);
    out.set(name, data);
    p += 46 + nl + xl + cl;
  }
  return out;
}
