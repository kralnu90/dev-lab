import { Sprite } from '../core/sprite';

// Projects live in IndexedDB inside the app's private storage. The sprite is
// stored as-is (Maps and typed arrays survive structured clone).
// Phase 3 adds .aseprite as the file format used for Drive and export.

export interface ProjectMeta {
  id: string;
  name: string;
  width: number;
  height: number;
  frames: number;
  updatedAt: number;
  createdAt: number;
  thumb: string; // small PNG data URL
}

interface ProjectRecord extends ProjectMeta { sprite: Sprite; }

const DB = 'kralnu-pixel-labs';
const STORE = 'projects';
const REFS = 'refs';
const SNAPS = 'snapshots';
const QUEUE = 'publishQueue';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 3);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
        // v2: reference images (one per project) and snapshots.
        if (!d.objectStoreNames.contains(REFS)) d.createObjectStore(REFS, { keyPath: 'projectId' });
        if (!d.objectStoreNames.contains(SNAPS)) {
          const st = d.createObjectStore(SNAPS, { keyPath: 'id' });
          st.createIndex('projectId', 'projectId');
        }
        // v3: publishes waiting for a connection.
        if (!d.objectStoreNames.contains(QUEUE)) d.createObjectStore(QUEUE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void, store = STORE): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : (undefined as T));
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

// The Linux app's real files (app/labFiles.ts) hear about every save and delete through these.
interface ProjectHooks { saved(meta: ProjectMeta, sprite: Sprite): void; deleted(id: string): void; cleared(): Promise<void>; }
let hooks: ProjectHooks | null = null;
export const setProjectHooks = (h: ProjectHooks) => { hooks = h; };

export function newId(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Date.now().toString(36) + '-' + [...a].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
}

export async function listProjects(): Promise<ProjectMeta[]> {
  const all = await tx<ProjectRecord[]>('readonly', (s) => s.getAll());
  return all
    .map(({ sprite: _s, ...meta }) => meta)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadProject(id: string): Promise<{ meta: ProjectMeta; sprite: Sprite } | null> {
  const rec = await tx<ProjectRecord | undefined>('readonly', (s) => s.get(id));
  if (!rec) return null;
  const { sprite, ...meta } = rec;
  return { meta, sprite };
}

export async function saveProject(meta: ProjectMeta, sprite: Sprite): Promise<void> {
  await tx('readwrite', (s) => s.put({ ...meta, sprite }));
  hooks?.saved(meta, sprite);
}

export async function deleteProject(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
  await tx('readwrite', (s) => s.delete(id), REFS);
  for (const snap of await listSnapshots(id)) await deleteSnapshot(snap.id);
  hooks?.deleted(id);
}

export async function clearAllProjects(): Promise<void> {
  await tx('readwrite', (s) => s.clear());
  await tx('readwrite', (s) => s.clear(), REFS);
  await tx('readwrite', (s) => s.clear(), SNAPS);
  await tx('readwrite', (s) => s.clear(), QUEUE);
  await hooks?.cleared();
}

// ------------------------------------------------------------------ reference images
// Stored apart from the sprite, so they can never end up in an export,
// a Drive upload or a GitHub publish.

export interface RefRecord {
  projectId: string;
  blob: Blob;
  opacity: number;
  x: number;
  y: number;
  scale: number;
  onTop: boolean;
  visible: boolean;
}

export const loadReference = (projectId: string) => tx<RefRecord | undefined>('readonly', (s) => s.get(projectId), REFS);
export const saveReference = (r: RefRecord) => tx('readwrite', (s) => s.put(r), REFS).then(() => {});
export const deleteReference = (projectId: string) => tx('readwrite', (s) => s.delete(projectId), REFS).then(() => {});

// ------------------------------------------------------------------ snapshots

export interface SnapshotMeta {
  id: string;
  projectId: string;
  name: string;
  createdAt: number;
  thumb: string;
  width: number;
  height: number;
  frames: number;
  bytes: number;
}
/** A snapshot stores the sprite as real .aseprite bytes (ready for Drive later). */
export interface SnapshotRecord extends SnapshotMeta {
  ase: Uint8Array;
  /** Set once uploaded to the Drive "snapshots" folder. */
  driveFileId?: string;
  paletteName: string;
  grid: { w: number; h: number } | null;
}

export async function listSnapshots(projectId: string): Promise<SnapshotMeta[]> {
  const all = await tx<SnapshotRecord[]>('readonly', (s) => s.index('projectId').getAll(projectId), SNAPS);
  return all.map(({ ase: _a, paletteName: _p, grid: _g, ...m }) => m).sort((a, b) => b.createdAt - a.createdAt);
}
export const listAllSnapshots = () => tx<SnapshotRecord[]>('readonly', (s) => s.getAll(), SNAPS);
export const loadSnapshot = (id: string) => tx<SnapshotRecord | undefined>('readonly', (s) => s.get(id), SNAPS);
export const saveSnapshot = (r: SnapshotRecord) => tx('readwrite', (s) => s.put(r), SNAPS).then(() => {});
export const deleteSnapshot = (id: string) => tx('readwrite', (s) => s.delete(id), SNAPS).then(() => {});

// ------------------------------------------------------------------ publish queue

export interface QueuedPublish {
  id: string;
  createdAt: number;
  name: string;
  owner: string;
  repo: string;
  branch: string;
  message: string;
  files: { path: string; data: Uint8Array }[];
  lastError?: string;
}
export const listQueue = async () => (await tx<QueuedPublish[]>('readonly', (s) => s.getAll(), QUEUE)).sort((a, b) => a.createdAt - b.createdAt);
export const putQueued = (q: QueuedPublish) => tx('readwrite', (s) => s.put(q), QUEUE).then(() => {});
export const removeQueued = (id: string) => tx('readwrite', (s) => s.delete(id), QUEUE).then(() => {});

/** Ask the browser not to evict our storage under pressure. */
export function requestPersistence() {
  try { navigator.storage?.persist?.(); } catch { /* ignore */ }
}
