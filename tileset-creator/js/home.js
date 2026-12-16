// Home screen: Continue (big), New map, Open file, Settings, More, Install; then your maps.
import { h, sheet, toast, menuSheet, promptSheet, confirmSheet, row, numberField, segmented, toggle, tileBtn, pickFiles } from './ui.js';
import { listProjects, loadProject, saveProject, deleteProject, syncFiles, filesAvailable } from './storage.js';
import { createProject, projectFromFile, cloneProject, uid, MAX_MAP, MAX_TILE } from './model.js';
import { addStarterContent } from './starter.js';
import { openSettings, openMore } from './menus.js';
import { TileSheet, thumbnail } from './render.js';

export async function renderHome(root, { open, version, settings }) {
  // Linux app: bring in maps from the Kralnu Dev Lab folder first (only waits on the first visit).
  if (filesAvailable) { const r = await syncFiles(); if (r.imported && !r.told) { r.told = true; setTimeout(() => toast(`${r.imported} map${r.imported === 1 ? '' : 's'} brought in from your Kralnu Dev Lab folder`), 300); } }
  const projects = await listProjects();
  const lastId = settings.get('lastProjectId', null);
  const last = projects.find(m => m.id === lastId) || projects[0];

  const primary = last
    ? h('button', { class: 'primary-btn', onclick: () => open(last.id) },
      last.thumb ? h('img', { src: last.thumb, alt: '' }) : h('span', { class: 'pico' }, '🗺️'),
      h('span', {}, h('b', {}, 'Continue'), h('small', {}, last.name)))
    : h('button', { class: 'primary-btn', onclick: () => newMap(open) }, h('span', { class: 'pico' }, '＋'), h('span', {}, h('b', {}, 'New map'), h('small', {}, 'Start with tiles and paint a level')));

  const installBtn = tileBtn('📲', 'Install', () => {
    KDL.promptInstall().then(r => { if (r === 'unavailable') toast(KDL.installHelp(), { ms: 7000 }); });
  }, { class: 'tile hidden' });
  const unsub = KDL.onInstallChange(can => installBtn.classList.toggle('hidden', !can));

  const grid = h('div', { class: 'project-grid' });
  for (const m of projects) grid.append(projectCard(m, open, () => renderHome(root, { open, version, settings })));

  root.replaceChildren(h('div', { class: 'home' },
    h('header', { class: 'home-head' },
      h('a', { class: 'icon-btn', href: '../', 'aria-label': 'Back to the Dev Lab', title: 'Back to the Dev Lab' }, '←'),
      h('div', {}, h('h1', {}, '🧱 Tileset Creator'), h('small', {}, 'Tiles, tilemaps and collision · Kralnu Dev Lab'))),
    primary,
    h('div', { class: 'grid home-tiles' },
      last ? tileBtn('＋', 'New map', () => newMap(open)) : null,
      tileBtn('📂', 'Open file', () => openFile(open)),
      tileBtn('⚙️', 'Settings', () => openSettings(settings)),
      tileBtn('☰', 'More', () => openMore(version)),
      installBtn),
    projects.length ? h('h2', { class: 'section-title' }, `Your maps (${projects.length})`) : h('p', { class: 'hint center' }, 'Your maps will appear here. Everything is saved on this device.'),
    grid));
  root._unsub && root._unsub();
  root._unsub = unsub;
}

function projectCard(m, open, refresh) {
  const card = h('div', { class: 'project-card' },
    h('button', { class: 'pc-open', onclick: () => open(m.id), 'aria-label': `Open ${m.name}` },
      m.thumb ? h('img', { src: m.thumb, alt: '' }) : h('span', { class: 'pico' }, '🗺️'),
      h('span', { class: 'pc-name' }, m.name),
      h('small', {}, `${m.levels > 1 ? `${m.levels} levels` : `${m.mapW}×${m.mapH}`} · ${m.tiles} tiles · ${new Date(m.modified).toLocaleDateString()}`)),
    h('button', { class: 'icon-btn pc-more', 'aria-label': `Options for ${m.name}`, onclick: () => menuSheet(m.name, [
      { icon: '📂', label: 'Open', action: () => open(m.id) },
      { icon: '✏️', label: 'Rename', action: async () => {
        const n = await promptSheet({ title: 'Rename map', value: m.name }); if (!n) return;
        const p = await loadProject(m.id); if (!p) return;
        p.name = n; p.modified = Date.now(); await saveProject(p, m.thumb); refresh();
      } },
      { icon: '⧉', label: 'Duplicate', action: async () => {
        const p = await loadProject(m.id); if (!p) return;
        const q = cloneProject(p); q.id = uid(); q.name = (p.name + ' copy').slice(0, 60); q.created = q.modified = Date.now();
        await saveProject(q, m.thumb); toast('Duplicated'); refresh();
      } },
      { icon: '🗑️', label: 'Delete', danger: true, action: async () => {
        if (!(await confirmSheet({ title: `Delete "${m.name}"?`, message: 'The map and its tiles are removed from this device. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
        await deleteProject(m.id); refresh();
      } },
    ]) }, '⋯'));
  return card;
}

function newMap(open) {
  let name = 'My map', tw = 16, th = 16, mw = 20, mh = 15, starter = true;
  const s = sheet({ title: 'New map' });
  const nameIn = h('input', { class: 'field', value: name, maxlength: 60, 'aria-label': 'Name' });
  nameIn.oninput = () => { name = nameIn.value; };
  const twF = numberField(tw, { min: 1, max: MAX_TILE, aria: 'Tile width' }, v => { tw = v; });
  const thF = numberField(th, { min: 1, max: MAX_TILE, aria: 'Tile height' }, v => { th = v; });
  const mwF = numberField(mw, { min: 1, max: MAX_MAP, aria: 'Map width' }, v => { mw = v; });
  const mhF = numberField(mh, { min: 1, max: MAX_MAP, aria: 'Map height' }, v => { mh = v; });
  const sizeSeg = segmented([8, 16, 32].map(v => ({ value: v, label: `${v}×${v}` })), 16, v => { tw = th = v; twF.value = v; thF.value = v; }, 'Tile size');
  const mapSeg = segmented([{ value: '20x15', label: 'Screen' }, { value: '40x23', label: 'Big' }, { value: '128x32', label: 'Long level' }, { value: '64x64', label: 'World' }], '20x15', v => { [mw, mh] = v.split('x').map(Number); mwF.value = mw; mhF.value = mh; }, 'Map size');
  s.body.append(
    h('label', { class: 'field-label' }, 'Name'), nameIn,
    h('h3', {}, 'Tile size (pixels)'), sizeSeg,
    h('details', { class: 'adv' }, h('summary', {}, 'Custom tile size'), row('Width × height', h('span', { class: 'pair' }, twF, '×', thF))),
    h('p', { class: 'hint' }, 'If you import tiles next, their size can still be changed in the import step.'),
    h('h3', {}, 'Map size (tiles)'), mapSeg,
    h('details', { class: 'adv' }, h('summary', {}, 'Custom map size'), row('Width × height', h('span', { class: 'pair' }, mwF, '×', mhF))),
    row('Start with starter tiles', toggle(starter, v => { starter = v; }), '12 simple tiles plus Grass, Water and Sand-on-grass terrains to try things out. Off: import your own next'),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Cancel'),
      h('button', { class: 'btn', onclick: async () => {
        const p = createProject({ name: name.trim() || 'My map', tileW: tw, tileH: th, mapW: mw, mapH: mh });
        if (starter) addStarterContent(p, { tiles: true, terrains: true });
        const sh = new TileSheet(); sh.rebuild(p);
        await saveProject(p, thumbnail(p, sh));
        s.close(); open(p.id);
      } }, 'Create')));
  setTimeout(() => { nameIn.focus(); nameIn.select(); }, 50);
}

async function openFile(open) {
  const [file] = await pickFiles({ accept: '.kdltiles,application/json' });
  if (!file) return;
  try {
    const p = projectFromFile(JSON.parse(await file.text()));
    const sh = new TileSheet(); sh.rebuild(p);
    await saveProject(p, thumbnail(p, sh));
    toast(`Opened "${p.name}"`, { type: 'ok' });
    open(p.id);
  } catch (e) {
    toast(e instanceof SyntaxError ? 'That file is damaged or not a project file' : (e.message || 'Could not open that file'), { type: 'error', ms: 5000 });
  }
}
