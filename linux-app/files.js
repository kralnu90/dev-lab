// Real save files for the Linux app. Every tool keeps its work in the app (IndexedDB, as on the website) and,
// in the Linux app, also as normal files in ~/Kralnu Dev Lab/<Tool>/ (see shared/labfiles.js). Pixel Art also
// reads sprites the phone uploaded to Google Drive through rclone at ~/KralnuDrive (read-only here).
//
// The pages can only reach these two folders, by a root name ('lab' or 'drive') and a path inside it; anything
// that would step outside (.., absolute paths, links pointing elsewhere) is refused. 'drive' is read-only.
// Deleting never removes a file: it moves into ~/Kralnu Dev Lab/.trash/<tool>/.
'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');

const MAX_BYTES = 512 * 1024 * 1024;

function roots() {
  const home = process.env.KDL_TEST_HOME || os.homedir();
  return {
    lab: process.env.KDL_LAB_DIR || path.join(home, 'Kralnu Dev Lab'),
    drive: process.env.KDL_DRIVE_DIR || path.join(home, 'KralnuDrive'),
  };
}

/** The absolute path for (root, rel), or throws when it isn't safely inside that root. */
async function resolve(root, rel, { forWrite = false } = {}) {
  const r = roots()[root];
  if (!r) throw new Error('unknown folder');
  if (forWrite && root !== 'lab') throw new Error('that folder is read-only');
  if (typeof rel !== 'string' || rel.length > 600 || rel.includes('\0') || path.isAbsolute(rel)) throw new Error('bad path');
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  if (parts.some(p => p === '..' || p === '.')) throw new Error('bad path');
  const abs = path.join(r, ...parts);
  if (abs !== r && !abs.startsWith(r + path.sep)) throw new Error('bad path');
  // Links must not lead outside the root either (check the nearest existing part of the path).
  const realRoot = await fs.realpath(r).catch(() => r);
  let probe = abs;
  for (;;) {
    try {
      const real = await fs.realpath(probe);
      if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new Error('bad path');
      break;
    } catch (e) {
      if (e.message === 'bad path') throw e;
      const up = path.dirname(probe);
      if (up === probe || probe === r) break;
      probe = up;
    }
  }
  return abs;
}

const api = {
  /** { lab, drive, labExists, driveExists } – where the folders are. */
  async info() {
    const r = roots();
    const exists = async p => !!(await fs.stat(p).catch(() => null));
    return { lab: r.lab, drive: r.drive, labExists: await exists(r.lab), driveExists: await exists(r.drive) };
  },
  /** Files (not folders) in a folder: [{ name, size, mtime }]; [] when the folder doesn't exist. */
  async list(root, rel) {
    const dir = await resolve(root, rel);
    let names;
    try { names = await fs.readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    const out = [];
    for (const d of names) {
      if (!d.isFile() || d.name.startsWith('.')) continue;
      const st = await fs.stat(path.join(dir, d.name)).catch(() => null);
      if (st) out.push({ name: d.name, size: st.size, mtime: Math.round(st.mtimeMs) });
    }
    return out;
  },
  async read(root, rel) {
    const file = await resolve(root, rel);
    const st = await fs.stat(file);
    if (st.size > MAX_BYTES) throw new Error('file too big');
    return new Uint8Array(await fs.readFile(file));
  },
  /** Write atomically (a temporary file, then rename), making folders as needed. Returns { mtime, size }. */
  async write(root, rel, bytes) {
    const file = await resolve(root, rel, { forWrite: true });
    if (!(bytes instanceof Uint8Array)) throw new Error('bytes expected');
    if (bytes.byteLength > MAX_BYTES) throw new Error('file too big');
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
    await fs.writeFile(tmp, bytes);
    await fs.rename(tmp, file);
    const st = await fs.stat(file);
    return { mtime: Math.round(st.mtimeMs), size: st.size };
  },
  /** Rename/move a file inside the lab folder (used when a project is renamed). False if `from` is gone. */
  async move(root, from, to) {
    const a = await resolve(root, from, { forWrite: true }), b = await resolve(root, to, { forWrite: true });
    if (!(await fs.stat(a).catch(() => null))) return false;
    await fs.mkdir(path.dirname(b), { recursive: true });
    await fs.rename(a, b);
    return true;
  },
  /** Move a file into ~/Kralnu Dev Lab/.trash/<first folder>/ (never deleted outright). */
  async trash(root, rel) {
    const file = await resolve(root, rel, { forWrite: true });
    if (!(await fs.stat(file).catch(() => null))) return false;
    const parts = rel.split(/[\\/]+/).filter(Boolean);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const dest = path.join(roots().lab, '.trash', parts.length > 1 ? parts[0] : '', `${stamp} ${parts[parts.length - 1]}`);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.rename(file, dest);
    return true;
  },
};

/** Wires the IPC handlers; `openFolder` opens a lab folder in the Files app. */
function register(ipcMain, shell) {
  const wrap = fn => async (e, ...args) => {
    try { return { ok: true, value: await fn(...args) }; } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
  };
  ipcMain.handle('kdl:files:info', wrap(() => api.info()));
  ipcMain.handle('kdl:files:list', wrap((root, rel) => api.list(root, rel)));
  ipcMain.handle('kdl:files:read', wrap((root, rel) => api.read(root, rel)));
  ipcMain.handle('kdl:files:write', wrap((root, rel, bytes) => api.write(root, rel, bytes)));
  ipcMain.handle('kdl:files:trash', wrap((root, rel) => api.trash(root, rel)));
  ipcMain.handle('kdl:files:move', wrap((root, from, to) => api.move(root, from, to)));
  ipcMain.handle('kdl:files:open', wrap(async rel => {
    const dir = await resolve('lab', rel || '', { forWrite: true });
    await fs.mkdir(dir, { recursive: true });
    const err = await shell.openPath(dir);
    if (err) throw new Error(err);
    return true;
  }));
}

module.exports = { register, api, resolve, roots };
