// Home: Continue (big), New, Import, Settings, More, Install; then your boards.
import { h, toast, menuSheet, promptSheet, confirmSheet, tileBtn, pickFiles, downloadBlob, sheet, segmented } from '../../tileset-creator/js/ui.js';
import { listBoards, loadBoard, saveBoard, deleteBoard, syncFiles, filesAvailable } from './storage.js';
import { TEMPLATES, ASPECTS, fromTemplate, newBoard, newPanel, copyPanels, uid, fmtTime, aspectOf } from './model.js';
import { coverOf, fitPicture } from './render.js';
import { openSettings, openMore } from './menus.js';
import { boardFile, importBoardFile } from './export.js';

export async function renderHome(root, { open, settings }) {
  // Linux app: bring in boards from the Kralnu Dev Lab folder first (only waits on the first visit).
  if (filesAvailable) { const r = await syncFiles(); if (r.imported && !r.told) { r.told = true; setTimeout(() => toast(`${r.imported} board${r.imported === 1 ? '' : 's'} brought in from your Kralnu Dev Lab folder`), 300); } }
  const boards = await listBoards();
  const lastId = settings.get('lastBoardId', null);
  const last = boards.find(m => m.id === lastId) || boards[0];
  const refresh = () => renderHome(root, { open, settings });
  const urls = [];
  const coverImg = (m, cls) => {
    if (!m.cover) return h('span', { class: cls + ' pico' }, '🎬');
    const u = URL.createObjectURL(m.cover); urls.push(u);
    return h('img', { class: cls, src: u, alt: '' });
  };

  const create = async (template, aspect) => {
    const b = fromTemplate(template, { aspect });
    const d = settings.get('defaultDuration', 3);
    if (template === 'blank') b.panels.forEach(p => { p.duration = d; });
    await saveBoard(b, await coverOf(b));
    open(b.id);
  };
  const chooseNew = () => {
    let aspect = settings.get('aspect', '16:9');
    const sh = sheet({ title: 'New storyboard' });
    const shapeHint = h('p', { class: 'hint' }, aspectOf(aspect).sub);
    const tpl = t => h('button', { class: 'tile', onclick: () => { sh.close(); create(t.id, t.aspect && t.id === 'strip' && aspect === '16:9' ? t.aspect : aspect); } },
      h('span', { class: 'ico' }, t.icon), h('span', { class: 'lbl' }, t.label), h('span', { class: 'sub' }, t.sub));
    sh.body.append(
      h('h3', {}, 'Screen shape'),
      segmented(ASPECTS.map(a => ({ value: a.id, label: a.label })), aspect, v => { aspect = v; settings.set('aspect', v); shapeHint.textContent = aspectOf(v).sub; }, 'Screen shape'),
      shapeHint,
      h('h3', {}, 'Start from'),
      h('div', { class: 'grid two' }, ...TEMPLATES.map(tpl)),
      h('p', { class: 'hint' }, 'The comic strip starter uses square panels unless you picked another shape. You can change the shape later from the board menu.'));
  };

  const primary = last
    ? h('button', { class: 'primary-btn', onclick: () => open(last.id) }, coverImg(last, 'pcover'), h('span', {}, h('b', {}, 'Continue'), h('small', {}, last.name)))
    : h('button', { class: 'primary-btn', onclick: chooseNew }, h('span', { class: 'pico' }, '🎬'), h('span', {}, h('b', {}, 'New storyboard'), h('small', {}, 'Plan a cutscene, an intro or a comic')));

  const installBtn = tileBtn('📲', 'Install', () => { KDL.promptInstall().then(r => { if (r === 'unavailable') toast(KDL.installHelp(), { ms: 7000 }); }); }, { class: 'tile hidden' });
  const unsub = KDL.onInstallChange(can => installBtn.classList.toggle('hidden', !can));

  root.replaceChildren(h('div', { class: 'home' },
    h('header', { class: 'home-head' },
      h('a', { class: 'icon-btn', href: '../', 'aria-label': 'Back to the Dev Lab', title: 'Back to the Dev Lab' }, '←'),
      h('div', {}, h('h1', {}, '🎬 Storyboard'), h('small', {}, 'Scenes and cutscenes · Kralnu Dev Lab'))),
    primary,
    h('div', { class: 'grid home-tiles' },
      tileBtn('＋', 'New', chooseNew),
      tileBtn('📂', 'Import', () => importFiles(open, refresh, settings)),
      tileBtn('⚙️', 'Settings', () => openSettings(settings)),
      tileBtn('☰', 'More', () => openMore()),
      installBtn),
    boards.length
      ? h('h2', { class: 'section-title' }, `Your storyboards (${boards.length})`)
      : h('p', { class: 'hint center' }, 'Your storyboards will appear here. Everything is saved on this device.'),
    h('div', { class: 'project-grid board-grid' }, ...boards.map(m => boardCard(m, open, refresh, coverImg)))));
  root._cleanup && root._cleanup();
  root._cleanup = () => { unsub(); urls.forEach(u => URL.revokeObjectURL(u)); };
}

function boardCard(m, open, refresh, coverImg) {
  return h('div', { class: 'project-card' },
    h('button', { class: 'pc-open', onclick: () => open(m.id), 'aria-label': `Open ${m.name}` },
      h('span', { class: 'pc-pic', style: { aspectRatio: m.aspect.replace(':', ' / ') } }, coverImg(m, 'pc-img')),
      h('span', { class: 'pc-name' }, m.name),
      h('small', {}, `${m.panels} panel${m.panels === 1 ? '' : 's'} · ${fmtTime(m.duration)} · ${m.aspect}`)),
    h('button', { class: 'icon-btn pc-more', 'aria-label': `Options for ${m.name}`, onclick: () => menuSheet(m.name, [
      { icon: '📂', label: 'Open', action: () => open(m.id) },
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename storyboard', value: m.name }); if (!n) return; const b = await loadBoard(m.id); b.name = n; b.modified = Date.now(); await saveBoard(b); refresh(); } },
      { icon: '⧉', label: 'Duplicate', action: async () => { const b = await loadBoard(m.id); const c = { ...b, id: uid(), name: (b.name + ' copy').slice(0, 60), panels: copyPanels(b.panels), created: Date.now(), modified: Date.now() }; await saveBoard(c, m.cover); refresh(); } },
      { icon: '💾', label: 'Download storyboard file', hint: 'Open it here again on any device', action: async () => { try { const b = await loadBoard(m.id); const f = await boardFile(b); downloadBlob(f.blob, f.name); } catch (e) { toast(e.message, { type: 'error' }); } } },
      { icon: '🗑️', label: 'Delete', danger: true, action: async () => { if (!(await confirmSheet({ title: `Delete "${m.name}"?`, message: 'It is removed from this device with all its panels. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return; await deleteBoard(m.id); refresh(); } },
    ]) }, '⋯'));
}

/** Import storyboard files, or pictures (they become one new board, one panel each, in name order). */
async function importFiles(open, refresh, settings) {
  const files = await pickFiles({ accept: '.json,application/json,image/*', multiple: true });
  if (!files.length) return;
  const pics = files.filter(f => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const docs = files.filter(f => !f.type.startsWith('image/'));
  let lastId = null, n = 0;
  for (const f of docs) {
    try { const b = await importBoardFile(f); await saveBoard(b, await coverOf(b)); lastId = b.id; n++; }
    catch (e) { toast(`${f.name}: ${e instanceof SyntaxError ? 'not a storyboard file' : e.message}`, { type: 'error', ms: 6000 }); }
  }
  if (pics.length) {
    try {
      const aspect = settings.get('aspect', '16:9');
      const d = settings.get('defaultDuration', 3);
      const panels = [];
      for (const f of pics.slice(0, 200)) {
        try { panels.push(newPanel({ bg: await fitPicture(f, aspect, 'contain'), paper: '#000000', duration: d, notes: f.name })); }
        catch (e) { toast(`${f.name}: this browser can't read that picture`, { type: 'warn', ms: 5000 }); }
      }
      if (panels.length) {
        const b = newBoard(pics.length === 1 ? pics[0].name.replace(/\.[^.]+$/, '') : 'Imported pictures', { aspect, panels });
        await saveBoard(b, await coverOf(b)); lastId = b.id; n++;
        toast(`${panels.length} picture${panels.length === 1 ? '' : 's'} → a new board, one panel each`, { type: 'ok' });
      }
    } catch (e) { toast('Import failed: ' + e.message, { type: 'error' }); }
  }
  if (n === 1 && lastId) open(lastId);
  else if (n > 1) { toast(`Imported ${n} storyboards`, { type: 'ok' }); refresh(); }
}
