// Home: Continue, your projects, Test my voice.
import { h, toast, menuSheet, promptSheet, confirmSheet, tileBtn, pickFiles } from '../../../tileset-creator/js/ui.js';
import { settings, go, place, createProject, closeProject, openStorage, PRIVACY } from '../app.js';
import * as store from '../storage.js';
import { newCharacter } from '../model.js';
import { openSettings, openMore, openHowTo } from '../menus.js';
import { plural, backup } from './common.js';

const when = t => { const d = (Date.now() - t) / 864e5; return d < 1 && new Date(t).getDate() === new Date().getDate() ? 'today ' + new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d < 2 ? 'yesterday' : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }); };
const openAt = id => { const p = place(null, id); go(`p/${id}/${p.tab || 'script'}`); };

export async function newProjectAsk() {
  const name = await promptSheet({ title: 'New project', label: 'One project is one game\'s worth of dialogue', value: '', okLabel: 'Create' }); if (name == null) return;
  const p = await createProject(name || 'My game', x => { x.characters.push(newCharacter(x, 'Narrator', 'natural')); }); go(`p/${p.id}/script`);
}
async function importProject(refresh) {
  const [f] = await pickFiles({ accept: '.kdlvoice,.kdlpack,.zip,application/zip' }); if (!f) return; const t = toast('Unpacking…', { ms: 120000 });
  try { const r = await store.importProject(await f.arrayBuffer()); toast(`"${r.project.name}" is back${r.missing ? `, but ${plural(r.missing, 'take')} had no sound in the file` : ''}`, { type: r.missing ? 'warn' : 'ok', ms: 6000, action: { label: 'Open', fn: () => openAt(r.project.id) } }); refresh(); }
  catch (e) { toast(e.message, { type: 'error', ms: 7000 }); } finally { t.remove(); }
}

export async function homeView(root) {
  await closeProject();
  if (store.filesAvailable) { const r = await store.syncFiles(); if (r.imported && !r.told) { r.told = true; setTimeout(() => toast(`${plural(r.imported, 'project')} brought in from your Kralnu Dev Lab folder`), 300); } }
  const list = await store.listProjects(), refresh = () => homeView(root), last = list.find(m => m.id === settings.get('lastProject', null)) || list[0];
  const install = tileBtn('📲', 'Install', () => { KDL.promptInstall().then(r => { if (r === 'unavailable') toast(KDL.installHelp(), { ms: 7000 }); }); }, { class: 'tile hidden' });
  const unsub = KDL.onInstallChange(can => install.classList.toggle('hidden', !can));
  const head = h('header', { class: 'home-head' }, h('a', { class: 'icon-btn', href: '../', 'aria-label': 'Back to the Dev Lab', title: 'Back to the Dev Lab' }, '←'), h('div', {}, h('h1', {}, '🎙️ Voice Lab'), h('small', {}, 'Record your voice. Become the whole cast.')));
  const tiles = (...more) => h('div', { class: 'grid home-tiles' }, ...more, tileBtn('⚙️', 'Settings', () => openSettings()), tileBtn('☰', 'More', () => openMore()), install);
  const privacy = h('p', { class: 'privacy' }, '🔒 ' + PRIVACY);
  if (!list.length) {
    root.replaceChildren(h('div', { class: 'home' }, head,
      h('section', { class: 'welcome' }, h('ol', {}, h('li', {}, 'Read your characters\' lines yourself.'), h('li', {}, 'Turn each one into someone else.'), h('li', {}, 'Export clean, neatly named files for your game.')),
        h('button', { class: 'primary-btn', onclick: () => go('test') }, h('span', { class: 'pico', 'aria-hidden': 'true' }, '🎤'), h('span', {}, h('b', {}, 'Test my voice'), h('small', {}, 'One recording, six characters, under a minute'))),
        h('button', { class: 'btn ghost wide big', onclick: newProjectAsk }, '📁 Start a project')),
      tiles(tileBtn('📂', 'Import project', () => importProject(refresh)), tileBtn('❓', 'How to Use', openHowTo)), privacy));
  } else root.replaceChildren(h('div', { class: 'home' }, head,
    h('button', { class: 'primary-btn', onclick: () => openAt(last.id) }, h('span', { class: 'pico', 'aria-hidden': 'true' }, '🎙️'), h('span', {}, h('b', {}, 'Continue'), h('small', {}, `${last.name} · ${last.approved} of ${plural(last.lines, 'line')} approved`))),
    tiles(tileBtn('＋', 'New project', newProjectAsk), tileBtn('🎤', 'Test my voice', () => go('test')), tileBtn('📂', 'Import project', () => importProject(refresh))),
    h('h2', { class: 'section-title' }, `Your projects (${list.length})`),
    h('div', { class: 'proj-list' }, ...list.map(m => h('article', { class: 'proj-card' },
      h('button', { class: 'pj-open', 'aria-label': `Open ${m.name}`, onclick: () => openAt(m.id) }, h('b', {}, m.name), h('span', { class: 'pj-cast', 'aria-hidden': 'true' }, m.characters.slice(0, 8).map(c => c.icon).join(' ')),
        h('small', {}, `${plural(m.characters.length, 'character')} · ${plural(m.lines, 'line')} · ${m.approved} approved`), h('small', {}, `Edited ${when(m.modified)} · ${store.sizeText(m.bytes || 0)}`)),
      h('button', { class: 'icon-btn', 'aria-label': `Options for ${m.name}`, onclick: () => menuSheet(m.name, [
        { icon: '📂', label: 'Open', action: () => openAt(m.id) },
        { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename project', value: m.name }); if (!n) return; const p = await store.loadProject(m.id); p.name = n; await store.saveProject(p); refresh(); } },
        { icon: '⧉', label: 'Duplicate', hint: 'With its own copy of every take', action: async () => { try { await store.duplicateProject(m.id); refresh(); toast('Duplicated', { type: 'ok' }); } catch (e) { toast(e.message, { type: 'error', ms: 6000 }); } } },
        { icon: '💾', label: 'Back up to a file', action: () => backup(m.id) },
        { icon: '🗑️', label: 'Delete', danger: true, action: async () => {
          if (!(await confirmSheet({ title: `Delete "${m.name}"?`, message: `${plural(m.lines, 'line')} and every recording in it go from this device.`, confirmLabel: 'Delete project', danger: true }))) return;
          const back = await store.deleteProject(m.id); refresh(); toast('Project deleted', { ms: 10000, action: { label: 'Undo', fn: async () => { await back(); refresh(); } } });
        } }]) }, '⋯')))),
    h('button', { class: 'chip storage-chip', onclick: openStorage }, `💽 ${store.sizeText(list.reduce((n, m) => n + (m.bytes || 0), 0))} of recordings · manage`), privacy));
  store.usage().then(u => { const c = root.querySelector('.storage-chip'); if (c && u.low) { c.textContent = `⚠ Device nearly full · recordings use ${store.sizeText(u.used)}`; c.classList.add('on'); } });
  return { destroy: unsub };
}
