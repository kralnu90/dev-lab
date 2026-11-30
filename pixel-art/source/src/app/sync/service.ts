import { DriveClient, DriveError } from './drive';
import { syncProjects, LocalStore, SyncState, SyncReport } from './engine';
import { googleToken } from './googleAuth';
import { localGet, localSet } from '../settings';
import { listProjects, loadProject, saveProject, newId, ProjectMeta, listAllSnapshots, saveSnapshot } from '../storage';
import { writeAseprite, readAseprite } from '../../core/aseprite';
import { Sprite, MAX_SIZE } from '../../core/sprite';
import { slugify } from '../../core/exports';
import { syncPalettes, summarizePalettes } from './palettes';
import { listPalettes, paletteTombstones, applySyncResult } from '../paletteStore';
import { isOnline } from '../publishQueue';
import { makeThumb } from '../../ui/thumbs';

// ------------------------------------------------------------------ config

export interface DriveConfig {
  /** "Web client ID" from your Google Cloud project (public, not a secret). */
  webClientId: string;
  connected: boolean;
  email: string | null;
  deviceName: string;
  folders: { root?: string; projects?: string; snapshots?: string; palettes?: string; templates?: string; assets?: string };
  lastSync: number | null;
  lastResult: string;
}

const CFG = 'kdl:pixel-art:drive.v1';
const STATES = 'kdl:pixel-art:drive.states.v1';
const TOMBS = 'kdl:pixel-art:drive.tombstones.v1';
const guessDevice = () => (Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone');
const DEFAULTS: DriveConfig = {
  webClientId: (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined) ?? '',
  connected: false, email: null, deviceName: '', folders: {}, lastSync: null, lastResult: '',
};

export function driveConfig(): DriveConfig {
  const c = { ...DEFAULTS, ...localGet<Partial<DriveConfig>>(CFG, {}) };
  if (!c.deviceName) c.deviceName = guessDevice();
  return c;
}
export const saveDriveConfig = (p: Partial<DriveConfig>) => localSet(CFG, { ...driveConfig(), ...p });

/** Remember that a synced project was deleted, so its Drive file goes to the trash. */
export function noteProjectDeleted(projectId: string) {
  const states = localGet<Record<string, SyncState>>(STATES, {});
  const st = states[projectId];
  if (!st) return;
  delete states[projectId];
  localSet(STATES, states);
  localSet(TOMBS, [...localGet<string[]>(TOMBS, []), st.fileId]);
}

// ------------------------------------------------------------------ local store adapter

let openProjectId: string | null = null;
export const setOpenProject = (id: string | null) => { openProjectId = id; };

function keepAppExtras(next: Sprite, prev: Sprite | null) {
  // .aseprite has no palette name; keep ours (and the tile grid) when the size didn't change.
  if (prev) {
    next.paletteName = prev.paletteName;
    if (prev.width === next.width && prev.height === next.height) next.grid = prev.grid;
  }
  return next;
}

const store: LocalStore = {
  async list() { return (await listProjects()).map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt })); },
  async loadSprite(id) { return (await loadProject(id))?.sprite ?? null; },
  async replaceSprite(id, sprite) {
    const rec = await loadProject(id);
    const now = Date.now();
    const sp = keepAppExtras(sprite, rec?.sprite ?? null);
    sp.name = rec?.meta.name ?? sp.name;
    const meta: ProjectMeta = { ...(rec?.meta ?? { id, createdAt: now, name: sp.name }), id, width: sp.width, height: sp.height, frames: sp.frames.length, updatedAt: now, thumb: makeThumb(sp, sp.frames[0].id) } as ProjectMeta;
    await saveProject(meta, sp);
    return now;
  },
  async createProject(sprite) {
    const now = Date.now();
    const meta: ProjectMeta = { id: newId(), name: sprite.name, width: sprite.width, height: sprite.height, frames: sprite.frames.length, createdAt: now, updatedAt: now, thumb: makeThumb(sprite, sprite.frames[0].id) };
    await saveProject(meta, sprite);
    return { id: meta.id, updatedAt: now };
  },
  getState: (id) => localGet<Record<string, SyncState>>(STATES, {})[id],
  setState(id, s) { const all = localGet<Record<string, SyncState>>(STATES, {}); all[id] = s; localSet(STATES, all); },
  deleteState(id) { const all = localGet<Record<string, SyncState>>(STATES, {}); delete all[id]; localSet(STATES, all); },
  allStates: () => localGet<Record<string, SyncState>>(STATES, {}),
  takeTombstones() { const t = localGet<string[]>(TOMBS, []); localSet(TOMBS, []); return t; },
  putTombstones(ids) { localSet(TOMBS, [...localGet<string[]>(TOMBS, []), ...ids]); },
  isOpen: (id) => id === openProjectId,
};

// ------------------------------------------------------------------ running a sync

export function driveClient(): DriveClient {
  const cfg = driveConfig();
  return new DriveClient((u, i) => fetch(u, i), (force) => googleToken(cfg.webClientId, force));
}

async function ensureFolders(drive: DriveClient) {
  const cfg = driveConfig();
  const f = { ...cfg.folders };
  // Re-check cached ids cheaply by looking the folders up again only when missing.
  if (!f.root || !f.projects || !f.snapshots || !f.palettes || !f.templates || !f.assets) {
    f.root = await drive.ensureFolder('Pixel Projects', 'root');
    f.projects = await drive.ensureFolder('projects', f.root);
    f.snapshots = await drive.ensureFolder('snapshots', f.root);
    f.palettes = await drive.ensureFolder('palettes', f.root);
    f.templates = await drive.ensureFolder('templates', f.root);
    f.assets = await drive.ensureFolder('Game Assets', 'root');
    saveDriveConfig({ folders: f });
  }
  return f as Required<DriveConfig['folders']>;
}

async function syncExtras(drive: DriveClient, folders: Required<DriveConfig['folders']>, deviceName: string): Promise<string> {
  // Snapshots: upload any not on Drive yet (backup).
  const projects = new Map((await listProjects()).map((p) => [p.id, p.name]));
  for (const s of await listAllSnapshots()) {
    if (s.driveFileId) continue;
    const name = `${slugify(projects.get(s.projectId) ?? 'sprite')} - ${slugify(s.name)}.aseprite`;
    const f = await drive.create(name, folders.snapshots, s.ase);
    await saveSnapshot({ ...s, driveFileId: f.id });
  }
  // Palettes: full two-way sync (see sync/palettes.ts).
  const snapshot = listPalettes(), tombs = paletteTombstones();
  const res = await syncPalettes(drive, folders.palettes, snapshot, tombs, deviceName);
  applySyncResult(snapshot, tombs, res.palettes);
  return summarizePalettes(res.report);
}

let running: Promise<SyncReport | null> | null = null;
const listeners = new Set<(state: SyncStatus) => void>();
export type SyncStatus = { busy: boolean; message: string };
export const onSyncStatus = (fn: (s: SyncStatus) => void) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (s: SyncStatus) => listeners.forEach((fn) => fn(s));

export function summarize(r: SyncReport): string {
  const parts: string[] = [];
  if (r.downloaded.length) parts.push(`${r.downloaded.length} updated`);
  if (r.added.length) parts.push(`${r.added.length} new`);
  if (r.uploaded.length) parts.push(`${r.uploaded.length} uploaded`);
  if (r.conflicts.length) parts.push(`${r.conflicts.length} conflict${r.conflicts.length > 1 ? 's' : ''} (both copies kept)`);
  if (r.trashed.length) parts.push(`${r.trashed.length} moved to Drive trash`);
  return parts.length ? parts.join(', ') : 'Everything up to date';
}

/** Run a sync if Drive is connected and we're online. Safe to call often. */
export function syncNow(): Promise<SyncReport | null> {
  if (running) return running;
  running = (async () => {
    const cfg = driveConfig();
    if (!cfg.connected || !cfg.webClientId) return null;
    if (!(await isOnline())) { emit({ busy: false, message: 'Offline – will sync when you\'re back online' }); return null; }
    emit({ busy: true, message: 'Syncing…' });
    try {
      const drive = driveClient();
      const folders = await ensureFolders(drive);
      const report = await syncProjects({
        drive, store, projectsFolderId: folders.projects, deviceName: cfg.deviceName,
        encode: (sp) => writeAseprite(sp),
        decode: (bytes, name) => {
          const { sprite } = readAseprite(bytes, name);
          if (sprite.width > MAX_SIZE || sprite.height > MAX_SIZE) throw new Error('too big');
          return sprite;
        },
      });
      const palMsg = await syncExtras(drive, folders, cfg.deviceName);
      const projMsg = summarize(report);
      const msg = palMsg ? (projMsg === 'Everything up to date' ? `Sprites up to date; ${palMsg}` : `${projMsg}; ${palMsg}`) : projMsg;
      saveDriveConfig({ lastSync: Date.now(), lastResult: msg });
      emit({ busy: false, message: msg });
      return report;
    } catch (e) {
      const offline = e instanceof DriveError && e.offline;
      // A folder may have been deleted on Drive: forget cached ids so they're re-created next time.
      if (e instanceof DriveError && e.status === 404) saveDriveConfig({ folders: {} });
      const msg = offline ? 'Connection dropped – will finish next time' : `Sync problem: ${(e as Error).message}`;
      saveDriveConfig({ lastResult: msg });
      emit({ busy: false, message: msg });
      return null;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Upload game-ready files to "Game Assets/<folder>" (create or replace by name). */
export async function uploadGameAssets(subfolder: string, files: { name: string; data: Uint8Array; mime: string }[]): Promise<number> {
  const drive = driveClient();
  const folders = await ensureFolders(drive);
  let parent = folders.assets;
  for (const part of subfolder.split('/').filter(Boolean)) parent = await drive.ensureFolder(part, parent);
  const existing = new Map((await drive.list(parent)).map((f) => [f.name, f]));
  for (const f of files) {
    const e = existing.get(f.name);
    if (e) await drive.update(e.id, f.data, f.mime);
    else await drive.create(f.name, parent, f.data, f.mime);
  }
  return files.length;
}
