import { Sprite } from '../core/sprite';
import { writeAseprite, readAseprite } from '../core/aseprite';
import { h, openPanel, promptDialog, confirmDialog, toast } from './dom';
import { icon } from './icons';
import { listSnapshots, saveSnapshot, loadSnapshot, deleteSnapshot, newId, SnapshotRecord, SnapshotMeta } from '../app/storage';
import { blip } from '../app/sound';

export async function createSnapshot(projectId: string, sprite: Sprite, name: string, thumb: string): Promise<SnapshotRecord> {
  const ase = writeAseprite(sprite);
  const rec: SnapshotRecord = {
    id: newId(), projectId, name, createdAt: Date.now(), thumb,
    width: sprite.width, height: sprite.height, frames: sprite.frames.length, bytes: ase.length,
    ase, paletteName: sprite.paletteName, grid: sprite.grid ? { ...sprite.grid } : null,
  };
  await saveSnapshot(rec);
  return rec;
}

export async function spriteFromSnapshot(id: string, name: string): Promise<Sprite | null> {
  const rec = await loadSnapshot(id);
  if (!rec) return null;
  const sp = readAseprite(rec.ase, name).sprite;
  sp.paletteName = rec.paletteName;
  sp.grid = rec.grid;
  return sp;
}

const when = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const kb = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

export interface SnapshotDeps {
  projectId: string;
  sprite: () => Sprite;
  thumb: () => string;
  /** Replace the open sprite with this one (after saving a safety snapshot). */
  restore: (sp: Sprite) => Promise<void>;
  /** Save as a new project and open it. */
  openCopy: (sp: Sprite, name: string) => Promise<void>;
}

export function openSnapshotsPanel(d: SnapshotDeps) {
  openPanel('Snapshots', (body, panel) => {
    const list = h('div', { class: 'snap-list' });
    const render = async () => {
      const snaps = await listSnapshots(d.projectId);
      list.replaceChildren(...(snaps.length ? snaps.map((s) => row(s)) : [h('p', { class: 'hint' }, 'No snapshots yet. Save one before a big change so you can roll back.')]));
    };
    const row = (s: SnapshotMeta) => {
      const actions = h('div', { class: 'snap-actions' },
        h('button', { class: 'btn btn-small btn-primary', onclick: async () => {
          if (!(await confirmDialog('Restore snapshot?', `Replace the current sprite with "${s.name}"? The current version is saved as a "Before restore" snapshot first, so nothing is lost.`, 'Restore'))) return;
          const sp = await spriteFromSnapshot(s.id, d.sprite().name);
          if (!sp) return;
          await createSnapshot(d.projectId, d.sprite(), `Before restore · ${when(Date.now())}`, d.thumb());
          panel.close();
          await d.restore(sp);
          toast(`Restored "${s.name}"`);
        } }, 'Restore'),
        h('button', { class: 'btn btn-small', 'aria-label': 'Open as copy', html: icon('duplicate'), onclick: async () => {
          const name = `${d.sprite().name} (${s.name})`;
          const sp = await spriteFromSnapshot(s.id, name);
          if (!sp) return;
          panel.close();
          await d.openCopy(sp, name);
        } }),
        h('button', { class: 'btn btn-small', 'aria-label': 'Delete snapshot', html: icon('trash'), onclick: async () => {
          if (!(await confirmDialog('Delete snapshot?', `Delete "${s.name}"?`, 'Delete', true))) return;
          await deleteSnapshot(s.id); render();
        } }));
      return h('div', { class: 'snap-row' },
        h('div', { class: 'thumb-box' }, h('img', { src: s.thumb, alt: '', class: 'layer-thumb' })),
        h('div', { class: 'layer-meta' }, h('b', {}, s.name), h('small', {}, `${when(s.createdAt)} · ${s.frames} frame${s.frames > 1 ? 's' : ''} · ${kb(s.bytes)}`)),
        actions);
    };
    body.append(
      h('button', { class: 'btn btn-primary wide', onclick: async () => {
        const name = await promptDialog('Save snapshot', 'Snapshot name', `Snapshot ${when(Date.now())}`, 'Save');
        if (!name) return;
        await createSnapshot(d.projectId, d.sprite(), name, d.thumb());
        blip('ok'); toast('Snapshot saved'); render();
      } }, 'Save snapshot'),
      h('h3', {}, 'Saved versions'),
      list,
      h('p', { class: 'hint' }, 'Snapshots are stored as .aseprite files on this device. Duplicate = open as a separate sprite.'),
    );
    render();
  }, { wide: true });
}
