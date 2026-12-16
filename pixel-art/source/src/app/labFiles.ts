// Linux app only: your sprites as real files.
//
//  • Every sprite is also ~/Kralnu Dev Lab/Pixel Art/<name>.aseprite, written a moment after each save, so you can
//    back them up, open them in Aseprite or copy them between computers. A file copied into that folder (or changed
//    by another program) comes into the app the next time the home screen opens.
//  • Sprites the phone saved to Google Drive (~/KralnuDrive/Pixel Projects/projects, the rclone mount) are brought
//    in too, and then live in the folder above like any other sprite. The laptop only reads the Drive folder: it
//    never writes to it.
// On the website and in the Android app none of this runs (`labFilesAvailable` is false).

import { mirror } from '../../../../shared/labfiles.js';
import type { LabFilesBridge } from '../../../../shared/labfiles.js';
import { raw } from '../../../../shared/labfiles.js';
import { listProjects, loadProject, saveProject, newId, ProjectMeta, setProjectHooks } from './storage';
import { writeAseprite, readAseprite } from '../core/aseprite';
import { Sprite, MAX_SIZE } from '../core/sprite';
import { makeThumb } from '../ui/thumbs';
import { localGet, localSet } from './settings';

interface Rec { meta: ProjectMeta; sprite: Sprite; }

const TOOL = 'Pixel Art';
const DRIVE_DIR = 'Pixel Projects/projects';
const DRIVE_SEEN = 'kpl.driveImports'; // Drive file name → { mtime, size, id, at }

function decodeSprite(bytes: Uint8Array, fileName: string): Sprite {
  const { sprite } = readAseprite(bytes, fileName.replace(/\.aseprite$/i, ''));
  if (sprite.width > MAX_SIZE || sprite.height > MAX_SIZE) throw new Error('too big');
  return sprite;
}

/** A project record for `sprite`, keeping what an .aseprite can't hold (palette name, tile grid) from `prev`. */
function recordFor(id: string, sprite: Sprite, prev: Rec | null, updatedAt: number): Rec {
  if (prev) {
    sprite.paletteName = prev.sprite.paletteName;
    if (prev.sprite.width === sprite.width && prev.sprite.height === sprite.height) sprite.grid = prev.sprite.grid;
    sprite.name = prev.meta.name;
  }
  const meta: ProjectMeta = {
    id, name: sprite.name, width: sprite.width, height: sprite.height, frames: sprite.frames.length,
    createdAt: prev?.meta.createdAt ?? updatedAt, updatedAt, thumb: makeThumb(sprite, sprite.frames[0].id),
  };
  return { meta, sprite };
}

const files = mirror<Rec>({
  tool: TOOL, ext: 'aseprite',
  encode: (r) => writeAseprite(r.sprite),
  // .aseprite files have no project id: a file we wrote keeps its link to the project, a new one gets a new id.
  decode: async (bytes, fileName, link) => {
    const sprite = decodeSprite(bytes, fileName);
    const id = link.id || newId();
    const prev = link.id ? await loadProject(link.id) : null;
    return recordFor(id, sprite, prev, link.mtime || Date.now());
  },
  idOf: (r) => r.meta.id,
  nameOf: (r) => r.meta.name,
  modifiedOf: (r) => r.meta.updatedAt,
});

export const labFilesAvailable = files.available;

if (files.available) {
  setProjectHooks({
    saved: (meta, sprite) => files.saved({ meta, sprite }),
    deleted: (id) => files.deleted(id),
    cleared: () => files.trashAll().then(() => {}),
  });
}

/** Sprites from the phone (via the Drive folder) that are new or changed since last time. */
async function importFromDrive(b: LabFilesBridge): Promise<{ added: number; updated: number; failed: number }> {
  const out = { added: 0, updated: 0, failed: 0 };
  let list;
  try { list = await b.list('drive', DRIVE_DIR); } catch { return out; } // not mounted: nothing to do
  const seen = localGet<Record<string, { mtime: number; size: number; id: string; at: number }>>(DRIVE_SEEN, {});
  const inApp = new Map((await listProjects()).map((p) => [p.id, p]));
  for (const f of list) {
    if (!/\.aseprite$/i.test(f.name)) continue;
    const s = seen[f.name];
    if (s && s.mtime === f.mtime && s.size === f.size) continue; // unchanged since we brought it in
    let sprite: Sprite;
    try { sprite = decodeSprite(await b.read('drive', `${DRIVE_DIR}/${f.name}`), f.name); }
    catch (e) { out.failed++; console.warn('[Pixel Art drive import]', f.name, e); continue; }
    const now = Date.now();
    const mine = s && inApp.get(s.id);
    if (mine && mine.updatedAt <= s.at) {
      // Changed on the phone, not touched here since: update our copy.
      const prev = await loadProject(s.id);
      const r = recordFor(s.id, sprite, prev, now);
      await saveProject(r.meta, r.sprite);
      seen[f.name] = { mtime: f.mtime, size: f.size, id: s.id, at: now };
      out.updated++;
    } else {
      // New from the phone, or changed in both places: bring it in as its own sprite so nothing is lost.
      if (mine) sprite.name = `${sprite.name} (from phone)`;
      const r = recordFor(newId(), sprite, null, now);
      await saveProject(r.meta, r.sprite);
      seen[f.name] = { mtime: f.mtime, size: f.size, id: r.meta.id, at: now };
      out.added++;
    }
  }
  localSet(DRIVE_SEEN, seen);
  return out;
}

let once: Promise<string | null> | null = null;
/**
 * Once per start (home screen): bring in sprites from the Kralnu Dev Lab folder and from the phone's Drive folder,
 * and write out any sprite that has no file yet. Returns a short message for a toast, or null.
 */
export function syncLabFiles(): Promise<string | null> {
  if (!files.available) return Promise.resolve(null);
  if (!once) once = (async () => {
    const parts: string[] = [];
    try {
      const r = await files.reconcile({
        list: async () => (await listProjects()).map((p) => ({ id: p.id, modified: p.updatedAt })),
        load: (id) => loadProject(id),
        store: async (r) => { await saveProject(r.meta, r.sprite); },
      });
      if (r.imported) parts.push(`${r.imported} from your Kralnu Dev Lab folder`);
      if (r.failed) parts.push(`${r.failed} file${r.failed === 1 ? '' : 's'} couldn't be read`);
    } catch (e) { console.warn('[Pixel Art files]', e); }
    const b = raw();
    if (b) {
      const d = await importFromDrive(b).catch((e) => { console.warn(e); return { added: 0, updated: 0, failed: 0 }; });
      if (d.added) parts.push(`${d.added} new from your phone`);
      if (d.updated) parts.push(`${d.updated} updated from your phone`);
    }
    return parts.length ? `Sprites: ${parts.join(', ')}` : null;
  })();
  return once;
}
