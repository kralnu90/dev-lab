// Offline-first sync between the device and the "Pixel Projects" folder on
// Google Drive. The device copy is always saved first; sync runs when online.
//
// Rules
//  - Only changed files move (compared by Drive's md5 and local save time).
//  - Changed on Drive only    -> download.
//  - Changed on device only   -> upload.
//  - Changed on BOTH          -> keep both: Drive's version replaces the
//    project, and the device's version becomes a new project
//    "name (phone conflict)" that is uploaded as its own file.
//  - New file on Drive (e.g. saved by Aseprite on the laptop) -> new project.
//  - Deleted in the app       -> moved to Drive's trash (recoverable).
//  - Missing on Drive         -> uploaded again (never lose work).
//  - The sprite open in the editor is skipped until you leave it.

import { DriveClient, DriveFile, DriveError } from './drive';
import type { Sprite } from '../../core/sprite';
import { slugify } from '../../core/exports';

export interface LocalProject { id: string; name: string; updatedAt: number; }

export interface SyncState {
  fileId: string;
  fileName: string;
  md5: string;
  /** Local `updatedAt` at the last successful sync. */
  syncedUpdatedAt: number;
}

export interface LocalStore {
  list(): Promise<LocalProject[]>;
  loadSprite(id: string): Promise<Sprite | null>;
  /** Replace a project's sprite (from Drive). Returns its new updatedAt. */
  replaceSprite(id: string, sprite: Sprite): Promise<number>;
  /** Create a new local project. Returns its id and updatedAt. */
  createProject(sprite: Sprite): Promise<{ id: string; updatedAt: number }>;
  getState(id: string): SyncState | undefined;
  setState(id: string, s: SyncState): void;
  deleteState(id: string): void;
  allStates(): Record<string, SyncState>;
  takeTombstones(): string[];
  putTombstones(fileIds: string[]): void;
  isOpen(id: string): boolean;
}

export interface SyncDeps {
  drive: DriveClient;
  store: LocalStore;
  projectsFolderId: string;
  deviceName: string;
  encode(sp: Sprite): Uint8Array;
  decode(bytes: Uint8Array, name: string): Sprite;
}

export interface SyncReport {
  uploaded: string[];
  downloaded: string[];
  added: string[];
  conflicts: string[];
  trashed: string[];
  skippedOpen: string[];
  bytesDown: number;
  bytesUp: number;
}

const isAse = (n: string) => /\.(aseprite|ase)$/i.test(n);
const baseName = (n: string) => n.replace(/\.(aseprite|ase)$/i, '');

function uniqueName(want: string, taken: Set<string>): string {
  if (!taken.has(want.toLowerCase())) return want;
  const b = baseName(want);
  for (let i = 2; ; i++) {
    const n = `${b}-${i}.aseprite`;
    if (!taken.has(n.toLowerCase())) return n;
  }
}

export async function syncProjects(d: SyncDeps): Promise<SyncReport> {
  const { drive, store } = d;
  const report: SyncReport = { uploaded: [], downloaded: [], added: [], conflicts: [], trashed: [], skippedOpen: [], bytesDown: 0, bytesUp: 0 };
  const down0 = drive.bytesDown, up0 = drive.bytesUp;

  const remote = (await drive.list(d.projectsFolderId)).filter((f) => isAse(f.name));
  const byId = new Map(remote.map((f) => [f.id, f]));
  const taken = new Set(remote.map((f) => f.name.toLowerCase()));
  const handled = new Set<string>();

  // 1. Deletions made in the app -> Drive trash.
  const tombs = store.takeTombstones();
  const keep: string[] = [];
  for (const fileId of tombs) {
    if (!byId.has(fileId)) continue;
    try {
      await drive.trash(fileId);
      report.trashed.push(byId.get(fileId)!.name);
      handled.add(fileId);
    } catch (e) {
      if (e instanceof DriveError && e.offline) { keep.push(fileId); continue; }
      if (!(e instanceof DriveError && e.status === 404)) keep.push(fileId);
    }
  }
  if (keep.length) store.putTombstones(keep);
  for (const id of tombs) handled.add(id);

  const record = (projectId: string, f: DriveFile, updatedAt: number) =>
    store.setState(projectId, { fileId: f.id, fileName: f.name, md5: f.md5Checksum ?? '', syncedUpdatedAt: updatedAt });

  const uploadNew = async (projectId: string, sprite: Sprite, updatedAt: number, fileName?: string) => {
    const name = uniqueName(fileName ?? `${slugify(sprite.name)}.aseprite`, taken);
    taken.add(name.toLowerCase());
    const f = await drive.create(name, d.projectsFolderId, d.encode(sprite));
    handled.add(f.id);
    record(projectId, f, updatedAt);
    report.uploaded.push(name);
  };

  // 2. Local projects.
  for (const p of await store.list()) {
    const st = store.getState(p.id);
    if (st) handled.add(st.fileId);
    if (store.isOpen(p.id)) { report.skippedOpen.push(p.name); continue; }

    if (!st) {
      const sp = await store.loadSprite(p.id);
      if (sp) await uploadNew(p.id, sp, p.updatedAt);
      continue;
    }
    const r = byId.get(st.fileId);
    const localChanged = p.updatedAt > st.syncedUpdatedAt;
    if (!r) {
      // Gone from Drive (deleted on another device?): upload again rather than lose it.
      const sp = await store.loadSprite(p.id);
      if (sp) await uploadNew(p.id, sp, p.updatedAt, st.fileName);
      continue;
    }
    const remoteChanged = (r.md5Checksum ?? '') !== st.md5;
    if (!localChanged && !remoteChanged) continue;

    if (remoteChanged && !localChanged) {
      const sp = d.decode(await drive.download(r.id), p.name);
      const t = await store.replaceSprite(p.id, sp);
      record(p.id, r, t);
      report.downloaded.push(r.name);
    } else if (localChanged && !remoteChanged) {
      const sp = await store.loadSprite(p.id);
      if (!sp) continue;
      const f = await drive.update(r.id, d.encode(sp));
      record(p.id, { ...r, ...f }, p.updatedAt);
      report.uploaded.push(r.name);
    } else {
      // Changed in both places: keep both copies, overwrite nothing.
      const mine = await store.loadSprite(p.id);
      const theirs = d.decode(await drive.download(r.id), p.name);
      const t = await store.replaceSprite(p.id, theirs);
      record(p.id, r, t);
      if (mine) {
        mine.name = `${p.name} (${d.deviceName} conflict)`;
        const created = await store.createProject(mine);
        await uploadNew(created.id, mine, created.updatedAt, `${baseName(r.name)} (${d.deviceName} conflict).aseprite`);
      }
      report.conflicts.push(r.name);
    }
  }

  // 3. New files on Drive (another device, or Aseprite on the laptop via rclone).
  const mapped = new Set(Object.values(store.allStates()).map((s) => s.fileId));
  for (const f of remote) {
    if (handled.has(f.id) || mapped.has(f.id)) continue;
    const sp = d.decode(await drive.download(f.id), baseName(f.name));
    const created = await store.createProject(sp);
    record(created.id, f, created.updatedAt);
    report.added.push(f.name);
  }

  report.bytesDown = drive.bytesDown - down0;
  report.bytesUp = drive.bytesUp - up0;
  return report;
}
