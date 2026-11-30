// Project manager: New, Open, Duplicate, Rename, Delete, Export/Import .kdlaudio, storage info.

import { h, sheet, toast, menuSheet, promptSheet, confirmSheet, pickFiles, downloadBlob } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { projects, newProject, exportKdlaudio, importKdlaudio } from '../storage/projects.js';
import { storageInfo, requestPersist } from '../storage/db.js';
import { fmtBytes, slug } from '../util/format.js';

/** `actions` = { open(project), saveNow() } supplied by main.js */
export function openProjects(actions) {
  const list = h('div', { class: 'proj-list' });
  const storage = h('div', { class: 'storage-box' });
  const s = sheet({
    title: 'Projects', wide: true,
    body: [
      h('div', { class: 'btn-row left' },
        h('button', { class: 'btn', onclick: () => createNew() }, '＋ New song'),
        h('button', { class: 'btn ghost', onclick: () => { s.close(); svc.openTemplates(); } }, '📄 From a template'),
        h('button', { class: 'btn ghost', onclick: () => importFile() }, '⬆ Import .kdlaudio')),
      list, storage,
    ],
  });

  async function refresh() {
    await actions.saveNow();
    const items = await projects.list();
    list.replaceChildren(...items.map(it => {
      const cur = app.project && app.project.id === it.id;
      return h('div', { class: 'proj-row' + (cur ? ' current' : '') },
        h('button', { class: 'proj-open', onclick: () => open(it.id) },
          h('div', { class: 'proj-name' }, it.name, cur ? h('span', { class: 'tag' }, 'open') : null),
          h('div', { class: 'dim small' }, `${it.tracks} tracks · ${it.clips} clips · ${it.bpm} BPM · edited ${new Date(it.modified).toLocaleString()}`)),
        h('button', { class: 'mini-btn', 'aria-label': 'Project menu', onclick: () => rowMenu(it) }, '⋯'));
    }));
    const info = await storageInfo();
    storage.replaceChildren(
      h('div', {}, `Storage used: ${fmtBytes(info.usage)}${Number.isFinite(info.quota) ? ` of about ${fmtBytes(info.quota)} available` : ''}`),
      h('div', { class: 'small dim' }, info.persisted ? '🔒 Protected: the browser will not clear Audio Lab data on its own.' : 'Not protected yet: the browser may clear data if the device runs low on space.'),
      info.persisted ? null : h('button', { class: 'btn ghost small', onclick: async () => { const ok = await requestPersist(); toast(ok ? 'Storage protected' : 'The browser said no. Installing the lab to your home screen usually helps.', { type: ok ? 'ok' : 'warn', ms: 5000 }); refresh(); } }, '🔒 Protect my data'),
      h('p', { class: 'small dim' }, 'Everything stays on this device. Export a .kdlaudio file to back up a song or move it to another device.'));
  }

  async function open(id) {
    const p = await projects.load(id);
    if (!p) { toast('Could not open that project', { type: 'error' }); return; }
    await actions.open(p);
    s.close();
  }
  async function createNew() {
    const name = await promptSheet({ title: 'New song', label: 'Name', value: 'My Song', okLabel: 'Create' });
    if (!name) return;
    const p = newProject(name);
    await projects.save(p);
    await actions.open(p);
    s.close();
  }
  async function importFile() {
    const [f] = await pickFiles({ accept: '.kdlaudio,application/json', multiple: false });
    if (!f) return;
    try {
      const r = await importKdlaudio(f);
      toast(`Imported "${r.project.name}"${r.samplesAdded ? ` with ${r.samplesAdded} new sound(s)` : ''}`, { type: 'ok' });
      refresh();
    } catch (e) { toast(e.message || 'Import failed', { type: 'error', ms: 6000 }); }
  }
  function rowMenu(it) {
    menuSheet(it.name, [
      { icon: '📂', label: 'Open', action: () => open(it.id) },
      { icon: '✏️', label: 'Rename', action: async () => {
        const n = await promptSheet({ title: 'Rename song', value: it.name });
        if (!n) return;
        if (app.project.id === it.id) app.edit('Rename song', p => { p.name = n; }, 'meta');
        else { const p = await projects.load(it.id); p.name = n; await projects.save(p); }
        refresh();
      } },
      { icon: '⧉', label: 'Duplicate', action: async () => { await projects.duplicate(it.id); refresh(); } },
      { icon: '📦', label: 'Export as .kdlaudio', hint: 'one file with all its sounds', action: async () => {
        const p = app.project.id === it.id ? app.project : await projects.load(it.id);
        const t = toast('Packing…', { ms: 30000 });
        try { downloadBlob(await exportKdlaudio(p), `${slug(p.name)}.kdlaudio`); } catch (e) { toast('Export failed: ' + e.message, { type: 'error' }); } finally { t.remove(); }
      } },
      { separator: true },
      { icon: '🗑', label: 'Delete', danger: true, action: async () => {
        if (!(await confirmSheet({ title: `Delete "${it.name}"?`, message: 'This cannot be undone. Sounds stay in your library.', confirmLabel: 'Delete song', danger: true }))) return;
        await projects.remove(it.id);
        if (app.project.id === it.id) {
          const rest = await projects.list();
          const next = rest.length ? await projects.load(rest[0].id) : newProject('My Song');
          if (!rest.length) await projects.save(next);
          await actions.open(next, { skipSave: true });
        }
        refresh();
      } },
    ]);
  }
  refresh().catch(e => toast(e.message, { type: 'error' }));
}
