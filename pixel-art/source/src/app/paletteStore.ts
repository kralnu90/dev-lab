// Custom palettes ("My palettes"), shared by the Palette Lab, the editor's
// palette panel and Drive sync. Kept in localStorage: palettes are tiny.
//
// Each palette remembers which Drive file it's linked to and the md5 of that
// file when we last saw it, so sync can tell local edits, remote edits and
// deletions apart.

import { localGet, localSet } from './settings';
import { isEmptySlot, RGBA } from '../core/color';

export interface StoredPalette {
  id: string;
  name: string;
  colors: RGBA[];
  /** Last local change (ms). */
  updatedAt: number;
  driveId?: string;
  driveMd5?: string;
  /** updatedAt at the moment this palette last matched Drive. */
  syncedAt?: number;
}

/** A palette deleted on this device that still has a Drive file to trash. */
export interface PaletteTombstone { driveId: string; driveMd5?: string; }

const KEY = 'kdl:pixel-art:customPalettes.v1';
const TOMB_KEY = 'kdl:pixel-art:paletteTombstones.v1';

const listeners = new Set<() => void>();
export const onPalettesChanged = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const changed = () => listeners.forEach((fn) => fn());

export const newPaletteId = () => 'pal-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
let lastStamp = 0;
/** Strictly increasing timestamps, so two quick edits never share one. */
const stamp = () => (lastStamp = Math.max(Date.now(), lastStamp + 1));

export function listPalettes(): StoredPalette[] {
  // Older versions stored just { name, colors }.
  const raw = localGet<Partial<StoredPalette>[]>(KEY, []);
  let migrated = false;
  const list = raw.filter((p) => p && Array.isArray(p.colors)).map((p) => {
    if (!p.id || !p.updatedAt) migrated = true;
    return { ...p, id: p.id || newPaletteId(), name: p.name || 'Palette', colors: p.colors!, updatedAt: p.updatedAt || 1 } as StoredPalette;
  });
  if (migrated) localSet(KEY, list);
  return list;
}

export function writePalettes(list: StoredPalette[], notify = true) {
  localSet(KEY, list);
  if (notify) changed();
}

export const getPalette = (id: string) => listPalettes().find((p) => p.id === id) ?? null;

/** Gaps (empty slots) don't belong in a saved palette. */
const clean = (colors: RGBA[]) => colors.filter((c) => !isEmptySlot(c));

export function createPalette(name: string, colors: RGBA[]): StoredPalette {
  const p: StoredPalette = { id: newPaletteId(), name: name.trim() || 'Palette', colors: clean(colors), updatedAt: stamp() };
  writePalettes([p, ...listPalettes()]);
  return p;
}

export function updatePalette(id: string, patch: { name?: string; colors?: RGBA[] }): StoredPalette | null {
  const list = listPalettes();
  const i = list.findIndex((p) => p.id === id);
  if (i < 0) return null;
  const p = { ...list[i], updatedAt: stamp() };
  if (patch.name != null) p.name = patch.name.trim() || p.name;
  if (patch.colors) p.colors = clean(patch.colors);
  list[i] = p;
  writePalettes(list);
  return p;
}

export function deletePalette(id: string) {
  const list = listPalettes();
  const p = list.find((x) => x.id === id);
  if (!p) return;
  if (p.driveId) setTombstones([...paletteTombstones(), { driveId: p.driveId, driveMd5: p.driveMd5 }]);
  writePalettes(list.filter((x) => x.id !== id));
}

/** Save under a name: replaces a palette with the same name, else creates one. */
export function savePaletteByName(name: string, colors: RGBA[]): StoredPalette {
  const existing = listPalettes().find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  return existing ? updatePalette(existing.id, { name, colors })! : createPalette(name, colors);
}

export const paletteTombstones = () => localGet<PaletteTombstone[]>(TOMB_KEY, []);
export const setTombstones = (t: PaletteTombstone[]) => localSet(TOMB_KEY, t);

/**
 * Store what a sync produced, without losing edits made while it ran.
 * `snapshot`/`usedTombs` are what the sync started from; `result` is its output.
 */
export function applySyncResult(snapshot: StoredPalette[], usedTombs: PaletteTombstone[], result: StoredPalette[]) {
  const current = listPalettes();
  const curById = new Map(current.map((p) => [p.id, p]));
  const snapById = new Map(snapshot.map((p) => [p.id, p]));
  const resultIds = new Set(result.map((p) => p.id));
  const extraTombs: PaletteTombstone[] = [];
  const out: StoredPalette[] = [];
  // Palettes created on this device while the sync ran go first, as new ones do.
  for (const c of current) if (!snapById.has(c.id) && !resultIds.has(c.id)) out.push(c);
  for (const r of result) {
    const snap = snapById.get(r.id), cur = curById.get(r.id);
    if (snap && !cur) { // deleted while syncing
      if (r.driveId) extraTombs.push({ driveId: r.driveId, driveMd5: r.driveMd5 });
      continue;
    }
    if (snap && cur && cur.updatedAt !== snap.updatedAt) { // edited while syncing: keep the edit, still marked unsynced
      out.push({ ...cur, driveId: r.driveId, driveMd5: r.driveMd5, syncedAt: r.syncedAt });
      continue;
    }
    out.push(r);
  }
  const used = new Set(usedTombs.map((t) => t.driveId));
  setTombstones([...paletteTombstones().filter((t) => !used.has(t.driveId)), ...extraTombs]);
  writePalettes(out);
}
