// Two-way sync of custom palettes with "Pixel Projects/palettes" on Drive.
// Every palette is one GIMP .gpl file, which Aseprite on the laptop can load
// and save too. Pure logic over a Drive-like client, so it's fully testable.
//
// Rules (per palette, comparing with what we saw at the last sync):
// - changed here only      → upload (and rename the file if the name changed)
// - changed on Drive only  → download
// - changed in both places → keep Drive's version, and save ours as a
//                            "Name (device conflict)" copy. Nothing is lost.
// - gone from Drive        → remove here, unless it was changed here (then re-upload)
// - deleted here           → move the Drive file to Drive's trash (if unchanged there)
// - new on Drive           → import (e.g. a palette saved by Aseprite)

import { DriveFile } from './drive';
import { parseGpl, serializeGpl } from '../../core/palettes';
import { slugify } from '../../core/exports';
import { StoredPalette, PaletteTombstone, newPaletteId } from '../paletteStore';

export interface PaletteDrive {
  list(folderId: string): Promise<DriveFile[]>;
  download(id: string): Promise<Uint8Array>;
  create(name: string, folderId: string, data: Uint8Array, mime?: string): Promise<DriveFile>;
  update(id: string, data: Uint8Array, mime?: string): Promise<DriveFile>;
  rename(id: string, name: string): Promise<DriveFile>;
  trash(id: string): Promise<void>;
}

export interface PaletteSyncReport { uploaded: string[]; downloaded: string[]; added: string[]; removed: string[]; conflicts: string[]; trashed: string[]; }

const MIME = 'text/plain';
const enc = (p: { name: string; colors: number[] }) => new TextEncoder().encode(serializeGpl(p));
const isGpl = (f: DriveFile) => /\.gpl$/i.test(f.name);
const baseName = (fileName: string) => fileName.replace(/\.gpl$/i, '');
const sameColors = (a: number[], b: number[]) => a.length === b.length && a.every((c, i) => c === b[i]);

export function paletteFileName(name: string, taken: Set<string>): string {
  const slug = slugify(name) === 'sprite' && !/sprite/i.test(name) ? 'palette' : slugify(name);
  let fn = `${slug}.gpl`;
  for (let n = 2; taken.has(fn.toLowerCase()); n++) fn = `${slug}-${n}.gpl`;
  return fn;
}

export async function syncPalettes(
  drive: PaletteDrive, folderId: string, local: StoredPalette[], tombstones: PaletteTombstone[], deviceName: string, now = Date.now(),
): Promise<{ palettes: StoredPalette[]; report: PaletteSyncReport }> {
  const report: PaletteSyncReport = { uploaded: [], downloaded: [], added: [], removed: [], conflicts: [], trashed: [] };
  const remote = (await drive.list(folderId)).filter(isGpl);
  const byId = new Map(remote.map((f) => [f.id, f]));
  const taken = new Set(remote.map((f) => f.name.toLowerCase()));

  const fetchPalette = async (f: DriveFile) => parseGpl(new TextDecoder().decode(await drive.download(f.id)), baseName(f.name));
  const upload = async (p: StoredPalette): Promise<StoredPalette> => {
    const fn = paletteFileName(p.name, taken);
    taken.add(fn.toLowerCase());
    const f = await drive.create(fn, folderId, enc(p), MIME);
    return { ...p, driveId: f.id, driveMd5: f.md5Checksum, syncedAt: p.updatedAt };
  };

  // 1. Deletions made here.
  for (const t of tombstones) {
    const f = byId.get(t.driveId);
    if (!f) continue; // already gone
    if (f.md5Checksum === t.driveMd5) { await drive.trash(f.id); byId.delete(f.id); report.trashed.push(baseName(f.name)); }
    // Changed on Drive since: keep it; it comes back here as a new palette below.
  }

  const out: StoredPalette[] = [];
  const unlinked: StoredPalette[] = [];
  // 2. Palettes already linked to a Drive file.
  for (const p of local) {
    if (!p.driveId) { unlinked.push(p); continue; }
    const dirty = !p.syncedAt || p.updatedAt > p.syncedAt;
    const f = byId.get(p.driveId);
    byId.delete(p.driveId);
    if (!f) {
      if (dirty) { out.push(await upload({ ...p, driveId: undefined })); report.uploaded.push(p.name); }
      else report.removed.push(p.name);
      continue;
    }
    const remoteChanged = f.md5Checksum !== p.driveMd5;
    if (!dirty && !remoteChanged) { out.push(p); continue; }
    if (dirty && !remoteChanged && !p.colors.length) { out.push(p); continue; } // emptied: wait for a colour
    if (dirty && !remoteChanged) {
      let meta = await drive.update(f.id, enc(p), MIME);
      const wanted = paletteFileName(p.name, new Set([...taken].filter((n) => n !== f.name.toLowerCase())));
      if (wanted.toLowerCase() !== f.name.toLowerCase()) {
        meta = { ...meta, ...(await drive.rename(f.id, wanted)) };
        taken.delete(f.name.toLowerCase()); taken.add(wanted.toLowerCase());
      }
      out.push({ ...p, driveMd5: meta.md5Checksum, syncedAt: p.updatedAt });
      report.uploaded.push(p.name);
      continue;
    }
    // Drive changed (maybe both).
    let pal;
    try { pal = await fetchPalette(f); } catch { out.push(p); continue; } // unreadable file: leave ours alone
    out.push({ ...p, name: pal.name, colors: pal.colors, updatedAt: now, driveMd5: f.md5Checksum, syncedAt: now });
    if (dirty && !(pal.name === p.name && sameColors(pal.colors, p.colors))) {
      const copy = await upload({ id: newPaletteId(), name: `${p.name} (${deviceName} conflict)`, colors: p.colors, updatedAt: now });
      out.push(copy);
      report.conflicts.push(p.name);
    } else report.downloaded.push(pal.name);
  }

  // 3. Palettes made here that Drive hasn't seen. A Drive file with the same
  //    file name and the same colours is the same palette (e.g. from an older version).
  for (const p of unlinked) {
    if (!p.colors.length) { out.push(p); continue; } // nothing to share until it has a colour
    const fn = paletteFileName(p.name, new Set()).toLowerCase();
    const match = [...byId.values()].find((f) => f.name.toLowerCase() === fn);
    if (match) {
      try {
        const pal = await fetchPalette(match);
        if (sameColors(pal.colors, p.colors)) {
          byId.delete(match.id);
          out.push({ ...p, driveId: match.id, driveMd5: match.md5Checksum, syncedAt: p.updatedAt });
          continue;
        }
      } catch { /* treat as different */ }
    }
    out.push(await upload(p));
    report.uploaded.push(p.name);
  }

  // 4. New on Drive (another device, or Aseprite on the laptop).
  for (const f of byId.values()) {
    try {
      const pal = await fetchPalette(f);
      out.push({ id: newPaletteId(), name: pal.name, colors: pal.colors, updatedAt: now, syncedAt: now, driveId: f.id, driveMd5: f.md5Checksum });
      report.added.push(pal.name);
    } catch { /* not a palette we can read; leave it */ }
  }
  return { palettes: out, report };
}

export function summarizePalettes(r: PaletteSyncReport): string {
  const parts: string[] = [];
  const n = (k: string[], label: string) => { if (k.length) parts.push(`${k.length} ${label}`); };
  n(r.added, 'new'); n(r.downloaded, 'updated'); n(r.uploaded, 'uploaded'); n(r.removed, 'removed'); n(r.trashed, 'moved to Drive trash');
  if (r.conflicts.length) parts.push(`${r.conflicts.length} conflict${r.conflicts.length > 1 ? 's' : ''} (both kept)`);
  return parts.length ? `palettes: ${parts.join(', ')}` : '';
}
