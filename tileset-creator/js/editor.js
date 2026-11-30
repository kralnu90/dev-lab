// The editor screen: map canvas, tools, tile tray / dock, layers, map size, undo and autosave.
import { h, sheet, toast, menuSheet, promptSheet, confirmSheet, row, toggle, segmented, numberField, closeAllSheets, anySheetOpen, topSheet } from './ui.js';
import * as M from './model.js';
import { TileSheet, LayerCache, thumbnail, tileCanvas } from './render.js';
import { MapView } from './mapview.js';
import { TilePanel } from './tilepanel.js';
import { History } from './history.js';
import { openAddTiles } from './importer.js';
import { openExport } from './export.js';
import { starterTiles } from './starter.js';
import { saveProject } from './storage.js';
import { openHowTo, openSettings } from './menus.js';

const TOOLS = [
  { id: 'brush', icon: '🖌️', label: 'Brush', key: 'b', hint: 'Paint the selected tile or stamp' },
  { id: 'erase', icon: '🧽', label: 'Erase', key: 'e', hint: 'Clear cells on this layer' },
  { id: 'fill', icon: '🪣', label: 'Fill', key: 'f', hint: 'Fill an area of the same tile' },
  { id: 'rect', icon: '▭', label: 'Box', key: 'r', hint: 'Drag a box and fill it' },
  { id: 'pick', icon: '💧', label: 'Pick', key: 'i', hint: 'Tap a cell to paint with its tile, drag to copy an area' },
];
const WIDE = '(min-width: 900px)';

export function openEditor(root, p, { onHome, version, settings }) {
  const st = {
    tool: 'brush', stamp: p.tiles.length ? M.stamp1(0) : null, sel: p.tiles.length ? { x0: 0, y0: 0, x1: 0, y1: 0 } : null,
    layer: p.map.layers.length - 1,
    showGrid: settings.get('showGrid', true), showCollision: false, focusLayer: settings.get('focusLayer', false),
    bg: settings.get('bg', 'checker'),
    recent: [],
  };
  const sheetT = new TileSheet(); sheetT.rebuild(p);
  const cache = new LayerCache();
  const history = new History(100);
  let saveTimer = 0, lastThumb = 0, thumbData = '', saving = null, destroyed = false, dirty = false;

  /* ---------- DOM ---------- */
  const nameBtn = h('button', { class: 'proj-btn', title: 'Rename', onclick: rename }, h('span', { class: 'pname' }, p.name), h('span', { class: 'save-state', title: 'Saved' }, '✓'));
  const undoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', disabled: true, onclick: () => undo() }, '↶');
  const redoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', disabled: true, onclick: () => redo() }, '↷');
  const top = h('header', { class: 'ts-top' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', title: 'Back to your maps', onclick: () => close() }, '←'),
    nameBtn,
    h('div', { class: 'top-right' }, undoBtn, redoBtn,
      h('button', { class: 'icon-btn export-btn', title: 'Export', onclick: () => openExport(p, sheetT, version) }, '⤓', h('span', { class: 'lbl' }, ' Export')),
      h('button', { class: 'icon-btn', 'aria-label': 'Map menu', title: 'Map menu', onclick: mapMenu }, '☰')));
  const mapHost = h('div', { class: 'map-host' });
  const zoomLbl = h('button', { class: 'zoom-pill', title: 'Fit the map to the screen (0)', onclick: () => view.fit() }, '100%');
  const cellLbl = h('span', { class: 'cell-pill' });
  mapHost.append(h('div', { class: 'map-hud' }, zoomLbl, cellLbl));
  const dock = h('aside', { class: 'dock', 'aria-label': 'Tileset' });
  const layerChip = h('button', { class: 'chip layer-chip', title: 'Layers', onclick: openLayers });
  const trayList = h('div', { class: 'tray-list', role: 'listbox', 'aria-label': 'Recent tiles' });
  const tray = h('div', { class: 'tray' }, layerChip, trayList,
    h('button', { class: 'chip tiles-chip', title: 'All tiles', onclick: () => openTilesSheet() }, '▦ Tiles'));
  const toolBtns = TOOLS.map(t => h('button', { class: 'tool', dataset: { tool: t.id }, title: `${t.label} (${t.key.toUpperCase()}): ${t.hint}`, 'aria-label': t.label, onclick: () => setTool(t.id) },
    h('span', { class: 'ti' }, t.icon), h('span', { class: 'tl' }, t.label)));
  const toolbar = h('nav', { class: 'toolbar', 'aria-label': 'Tools' }, ...toolBtns);
  const el = h('div', { class: 'editor' }, top, h('div', { class: 'ed-body' }, mapHost, dock), h('div', { class: 'ed-bottom' }, tray, toolbar));
  root.replaceChildren(el);

  /* ---------- map view ---------- */
  // (the view calls onViewChange while it is being built, so `view` must exist before then)
  let view = null;
  view = new MapView(mapHost, {
    getProject: () => p, sheet: sheetT, cache, state: st,
    onDown, onMove, onUp, onCancel,
    onHover: c => { cellLbl.textContent = c && M.inMap(p.map, c.x, c.y) ? `${c.x}, ${c.y}` : ''; },
    onUndo: () => undo(), onRedo: () => redo(),
    onViewChange: () => { if (!view) return; zoomLbl.textContent = Math.round(view.zoom * 100) + '%'; scheduleSave(false); },
  });

  /* ---------- tile panel (dock on wide screens, sheet on phones) ---------- */
  let panel = null, panelSheet = null;
  const panelOpts = {
    getProject: () => p, sheet: sheetT, state: st,
    onPick(stamp, sel) {
      st.stamp = stamp; st.sel = sel;
      if (st.tool === 'erase' || st.tool === 'pick') setTool('brush');
      if (stamp.w === 1 && stamp.h === 1 && stamp.cells[0] >= 0) pushRecent(stamp.cells[0]);
      refreshTray(); panel && panel.draw(); view.requestDraw();
      if (panelSheet) panelSheet.close();
    },
    onCollision(list, value) {
      const before = list.map(i => p.tiles[i].collision);
      const apply = vals => { list.forEach((i, k) => { if (p.tiles[i]) p.tiles[i].collision = Array.isArray(vals) ? vals[k] : vals; }); view.refreshCollision(); panel && panel.draw(); changed(); };
      apply(value);
      history.push({ label: 'Collision', undo: () => apply(before), redo: () => apply(value) });
      if (!st.showCollision) { st.showCollision = true; view.refreshCollision(); toast('Collision view is on (☰ to hide it)'); }
    },
    onCols(n) { structural('Tileset columns', () => { p.tileCols = n; st.sel = null; }); },
    onAddTiles: () => openAddTiles(p, applyImport),
    onStarter: addStarter,
    onRemoveUnused: removeUnused,
    onDeleteSelected: deleteSelected,
  };
  const wideMq = matchMedia(WIDE);
  function mountPanel() {
    if (panel) { panel.destroy(); panel = null; }
    if (wideMq.matches) { panel = new TilePanel(dock, panelOpts); el.classList.add('wide'); }
    else el.classList.remove('wide');
  }
  function openTilesSheet() {
    if (wideMq.matches) return;
    panelSheet = sheet({ title: 'Tiles', className: 'tiles-sheet', onClose: () => { if (panel && !wideMq.matches) { panel.destroy(); panel = null; } panelSheet = null; } });
    panel = new TilePanel(panelSheet.body, panelOpts);
  }
  wideMq.addEventListener('change', onMq);
  function onMq() { if (panelSheet) panelSheet.close(); mountPanel(); }
  mountPanel();

  /* ---------- tray ---------- */
  function pushRecent(t) { st.recent = [t, ...st.recent.filter(x => x !== t)].slice(0, 16); }
  function resetRecent() { st.recent = [...Array(Math.min(16, p.tiles.length)).keys()]; }
  function refreshTray() {
    const L = p.map.layers[st.layer];
    layerChip.textContent = '';
    layerChip.append(h('span', { class: 'lc-ico' }, L.visible ? '◧' : '◌'), h('span', { class: 'lc-name' }, L.name));
    trayList.replaceChildren(
      h('button', { class: 'tray-tile empty' + (isEmptyStamp() ? ' on' : ''), title: 'Empty (erase)', onclick: () => panelOpts.onPick({ w: 1, h: 1, cells: [-1] }, null) }, '✕'),
      ...st.recent.filter(t => t < p.tiles.length).map(t => {
        const c = tileCanvas(p.tiles[t].px, p.tileW, p.tileH);
        const on = st.stamp && st.stamp.w === 1 && st.stamp.h === 1 && st.stamp.cells[0] === t;
        const cols = M.layoutCols(p);
        return h('button', { class: 'tray-tile' + (on ? ' on' : ''), role: 'option', 'aria-selected': String(!!on), title: `Tile ${t + 1}`, onclick: () => panelOpts.onPick(M.stamp1(t), { x0: t % cols, y0: Math.floor(t / cols), x1: t % cols, y1: Math.floor(t / cols) }) }, c);
      }),
      st.stamp && (st.stamp.w > 1 || st.stamp.h > 1) ? h('span', { class: 'stamp-pill' }, `Stamp ${st.stamp.w}×${st.stamp.h}`) : null);
  }
  const isEmptyStamp = () => st.stamp && st.stamp.w === 1 && st.stamp.h === 1 && st.stamp.cells[0] === -1;

  function setTool(id) {
    st.tool = id;
    toolBtns.forEach(b => b.classList.toggle('on', b.dataset.tool === id));
    view.preview = null; view.requestDraw();
  }

  /* ---------- painting ---------- */
  let stroke = null; // { ch, layer, start, last, placed:Set }
  function layerReady() {
    const L = p.map.layers[st.layer];
    if (!L.visible) { toast(`"${L.name}" is hidden. Show it to draw on it.`, { type: 'warn' }); return null; }
    return L;
  }
  function needTile() {
    if (st.stamp) return true;
    toast(p.tiles.length ? 'Pick a tile first (▦ Tiles)' : 'Add some tiles first', { type: 'warn', action: p.tiles.length ? null : { label: 'Add tiles', fn: () => openAddTiles(p, applyImport) } });
    return false;
  }
  function touched(L, list) { cache.dirtyCells(L.id, p.map.w, list); view.refreshCollision(); }

  function onDown(c) {
    stroke = null;
    const tool = st.tool;
    if (tool === 'pick') { stroke = { kind: 'pick', start: c }; view.preview = { kind: 'rect', x0: c.x, y0: c.y, x1: c.x, y1: c.y, color: '#5ad1ff' }; view.requestDraw(); return; }
    if ((tool === 'brush' || tool === 'rect' || tool === 'fill') && !needTile()) return;
    const L = layerReady(); if (!L) return;
    stroke = { kind: tool, ch: M.changes(p.map, L), layer: L, start: c, last: c, placed: new Set() };
    if (tool === 'brush' || tool === 'erase') paintAt(c);
    if (tool === 'rect') { view.preview = { kind: 'rect', x0: c.x, y0: c.y, x1: c.x, y1: c.y, stamp: st.stamp }; view.requestDraw(); }
  }
  function paintAt(c) {
    const s = stroke, stamp = s.kind === 'erase' ? M.stamp1(M.EMPTY) : st.stamp;
    for (const [x, y] of M.lineCells(s.last.x, s.last.y, c.x, c.y)) {
      // Stamps repeat on a grid anchored at where the stroke began, so big stamps tile seamlessly.
      const px = s.start.x + Math.floor((x - s.start.x) / stamp.w) * stamp.w;
      const py = s.start.y + Math.floor((y - s.start.y) / stamp.h) * stamp.h;
      const key = px + ',' + py;
      if (s.placed.has(key)) continue;
      s.placed.add(key);
      M.placeStamp(s.ch, stamp, px, py);
      const idx = [];
      for (let yy = 0; yy < stamp.h; yy++) for (let xx = 0; xx < stamp.w; xx++) if (M.inMap(p.map, px + xx, py + yy)) idx.push((py + yy) * p.map.w + px + xx);
      touched(s.layer, idx);
    }
    s.last = c;
    view.requestDraw();
  }
  function onMove(c) {
    const s = stroke; if (!s) return;
    if (s.kind === 'brush' || s.kind === 'erase') { if (c.x !== s.last.x || c.y !== s.last.y) paintAt(c); }
    else if (s.kind === 'rect' || s.kind === 'pick') {
      if (view.preview.x1 !== c.x || view.preview.y1 !== c.y) {
        view.preview.x1 = Math.max(0, Math.min(p.map.w - 1, c.x)); view.preview.y1 = Math.max(0, Math.min(p.map.h - 1, c.y));
        view.requestDraw();
      }
    }
  }
  function onUp(c) {
    const s = stroke; stroke = null;
    if (!s) return;
    if (s.kind === 'pick') { view.preview = null; pickFrom(s.start, c); return; }
    if (s.kind === 'rect') {
      const pv = view.preview; view.preview = null;
      const x0 = Math.max(0, Math.min(p.map.w - 1, pv.x0)), y0 = Math.max(0, Math.min(p.map.h - 1, pv.y0));
      M.fillRect(s.ch, st.stamp, x0, y0, pv.x1, pv.y1);
    }
    if (s.kind === 'fill') M.floodFill(s.ch, p.map, s.layer, st.stamp, c.x, c.y);
    commitStroke(s);
  }
  function onCancel() {
    const s = stroke; stroke = null; view.preview = null;
    if (!s || !s.ch) return;
    const list = s.ch.list();
    M.applyCellList(s.layer, list, 'undo');
    touched(s.layer, list.map(x => x.i)); view.requestDraw();
  }
  function commitStroke(s) {
    const list = s.ch.list();
    if (!list.length) { view.requestDraw(); return; }
    const L = s.layer, idx = list.map(x => x.i);
    touched(L, idx);
    const label = TOOLS.find(t => t.id === s.kind).label;
    history.push({ label, undo: () => { M.applyCellList(L, list, 'undo'); touched(L, idx); view.requestDraw(); }, redo: () => { M.applyCellList(L, list, 'redo'); touched(L, idx); view.requestDraw(); } });
    changed();
    view.requestDraw();
  }
  function pickFrom(a, b) {
    const L = p.map.layers[st.layer];
    if (a.x === b.x && a.y === b.y) {
      if (!M.inMap(p.map, a.x, a.y)) return;
      let t = M.getCell(p.map, L, a.x, a.y);
      if (t === M.EMPTY) for (let i = p.map.layers.length - 1; i >= 0; i--) { const l = p.map.layers[i]; if (l.visible && M.getCell(p.map, l, a.x, a.y) !== M.EMPTY) { t = M.getCell(p.map, l, a.x, a.y); break; } }
      const cols = M.layoutCols(p);
      panelOpts.onPick(M.stamp1(t), t >= 0 ? { x0: t % cols, y0: Math.floor(t / cols), x1: t % cols, y1: Math.floor(t / cols) } : null);
    } else {
      const clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
      const stamp = M.stampFromMap(p.map, L, clamp(a.x, p.map.w), clamp(a.y, p.map.h), clamp(b.x, p.map.w), clamp(b.y, p.map.h));
      panelOpts.onPick(stamp, null);
      toast(`Copied ${stamp.w} × ${stamp.h} cells from "${L.name}" as a stamp`);
    }
    setTool('brush');
  }

  /* ---------- structural edits (snapshot undo) ---------- */
  function snap() {
    return {
      w: p.map.w, h: p.map.h, nextLayerId: p.map.nextLayerId, tileCols: p.tileCols, tileW: p.tileW, tileH: p.tileH,
      tiles: p.tiles.map(t => ({ t, c: t.collision })),
      layers: p.map.layers.map(l => ({ l, data: l.data.slice(), name: l.name })),
      layer: st.layer,
    };
  }
  function restore(s) {
    Object.assign(p.map, { w: s.w, h: s.h, nextLayerId: s.nextLayerId });
    Object.assign(p, { tileCols: s.tileCols, tileW: s.tileW, tileH: s.tileH });
    p.tiles = s.tiles.map(x => { x.t.collision = x.c; return x.t; });
    p.map.layers = s.layers.map(x => { x.l.data = x.data.slice(); x.l.name = x.name; return x.l; });
    st.layer = Math.min(s.layer, p.map.layers.length - 1);
    fullRefresh();
  }
  function structural(label, fn, { tilesChanged = false } = {}) {
    const before = snap();
    const r = fn();
    if (r === false) return false;
    const after = snap();
    history.push({ label, undo: () => restore(before), redo: () => restore(after) });
    if (tilesChanged) { st.sel = null; resetRecent(); }
    fullRefresh();
    changed();
    return true;
  }
  function fullRefresh() {
    sheetT.rebuild(p); cache.clear(); view.refreshCollision();
    if (st.stamp && st.stamp.cells.some(t => t >= p.tiles.length)) { st.stamp = p.tiles.length ? M.stamp1(0) : null; st.sel = null; }
    st.layer = Math.max(0, Math.min(st.layer, p.map.layers.length - 1));
    refreshTray(); panel && panel.layout(); view.requestDraw();
  }

  function applyImport(r) {
    const wasEmpty = p.tiles.length === 0;
    const sizeChanged = wasEmpty && (r.tileW !== p.tileW || r.tileH !== p.tileH);
    const first = p.tiles.length;
    structural('Add tiles', () => {
      if (wasEmpty) { p.tileW = r.tileW; p.tileH = r.tileH; }
      p.tileCols = r.cols;
      for (const px of r.add) p.tiles.push(M.newTile(p.tileW, p.tileH, px));
      if (r.place) {
        const L = p.map.layers[st.layer];
        if (p.map.w < r.srcCols || p.map.h < r.srcRows) M.resizeMap(p, Math.max(p.map.w, r.srcCols), Math.max(p.map.h, r.srcRows), 0);
        for (let y = 0; y < r.srcRows; y++) for (let x = 0; x < r.srcCols; x++) {
          const t = r.srcIndex[y * r.srcCols + x];
          if (t >= 0 && M.inMap(p.map, x, y)) L.data[y * p.map.w + x] = t;
        }
        if (!L.visible) L.visible = true;
      }
    }, { tilesChanged: true });
    // Select the first new real tile.
    const firstReal = p.tiles.findIndex((t, i) => i >= first && !M.isEmptyPixels(t.px));
    if (firstReal >= 0) { const cols = M.layoutCols(p); st.stamp = M.stamp1(firstReal); st.sel = { x0: firstReal % cols, y0: Math.floor(firstReal / cols), x1: firstReal % cols, y1: Math.floor(firstReal / cols) }; pushRecent(firstReal); }
    st.recent = [...new Set([...st.recent, ...[...Array(Math.min(16, p.tiles.length - first)).keys()].map(k => first + k).filter(i => !M.isEmptyPixels(p.tiles[i].px))])].slice(0, 16);
    if (sizeChanged || r.place) view.fit();
    refreshTray(); panel && panel.layout();
    toast(`Added ${r.add.length} tile${r.add.length === 1 ? '' : 's'}`, { type: 'ok' });
    if (!wideMq.matches && !panelSheet) openTilesSheet();
  }

  function addStarter() {
    const list = starterTiles(p.tileW, p.tileH);
    const first = p.tiles.length;
    structural('Starter tiles', () => {
      const cols = M.layoutCols(p);
      while (p.tiles.length % cols !== 0) p.tiles.push(M.newTile(p.tileW, p.tileH));
      for (const t of list) { const nt = M.newTile(p.tileW, p.tileH, t.px); nt.collision = t.collision; p.tiles.push(nt); }
    }, { tilesChanged: true });
    const firstReal = p.tiles.findIndex((t, i) => i >= first && !M.isEmptyPixels(t.px));
    if (firstReal >= 0) panelOpts.onPick(M.stamp1(firstReal), null);
    st.recent = list.map((_, k) => p.tiles.length - list.length + k);
    refreshTray();
    toast('Added 12 starter tiles (grass, dirt, stone, brick, water, gem …)', { type: 'ok' });
  }

  function removeUnused() {
    const use = M.tileUsage(p), idx = [];
    use.forEach((n, i) => { if (!n) idx.push(i); });
    if (!idx.length) { toast('Every tile is used on the map'); return; }
    structural('Remove unused tiles', () => { M.removeTiles(p, idx); }, { tilesChanged: true });
    toast(`Removed ${idx.length} unused tile${idx.length === 1 ? '' : 's'} (Undo brings them back)`, { type: 'ok' });
  }

  async function deleteSelected() {
    const s = st.sel; if (!s) return;
    const cols = M.layoutCols(p), idx = [];
    for (let y = s.y0; y <= s.y1; y++) for (let x = s.x0; x <= s.x1; x++) { const i = y * cols + x; if (i < p.tiles.length) idx.push(i); }
    const use = M.tileUsage(p), used = idx.reduce((a, i) => a + use[i], 0);
    if (used && !(await confirmSheet({ title: `Delete ${idx.length} tile${idx.length === 1 ? '' : 's'}?`, message: `They are used in ${used} cell${used === 1 ? '' : 's'} on the map; those cells will be cleared. You can undo this.`, confirmLabel: 'Delete', danger: true }))) return;
    structural('Delete tiles', () => { M.removeTiles(p, idx); }, { tilesChanged: true });
  }

  /* ---------- layers ---------- */
  function openLayers() {
    const s = sheet({ title: 'Layers', className: 'layers-sheet' });
    const render = () => {
      const list = h('div', { class: 'layer-list' });
      // top layer first, like every paint program
      for (let i = p.map.layers.length - 1; i >= 0; i--) {
        const L = p.map.layers[i];
        const opacity = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: L.opacity, 'aria-label': 'Opacity', class: 'op' });
        opacity.oninput = () => { L.opacity = +opacity.value; view.requestDraw(); changed(); };
        list.append(h('div', { class: 'layer-row' + (i === st.layer ? ' on' : '') },
          h('button', { class: 'icon-btn eye', 'aria-label': L.visible ? 'Hide layer' : 'Show layer', 'aria-pressed': String(L.visible), onclick: () => { L.visible = !L.visible; view.refreshCollision(); refreshTray(); changed(); render(); } }, L.visible ? '👁️' : '🚫'),
          h('button', { class: 'layer-name', onclick: () => { st.layer = i; refreshTray(); view.requestDraw(); render(); } }, h('b', {}, L.name), h('small', {}, i === st.layer ? 'Drawing here' : 'Tap to draw here')),
          opacity,
          h('button', { class: 'icon-btn', 'aria-label': 'Layer options', onclick: () => layerMenu(i, render) }, '⋯')));
      }
      s.body.replaceChildren(list,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn ghost', disabled: p.map.layers.length >= M.MAX_LAYERS, onclick: () => {
            structural('Add layer', () => { M.addLayer(p, `Layer ${p.map.nextLayerId}`, st.layer + 1); st.layer = st.layer + 1; }); render();
          } }, '＋ Add layer')),
        row('Highlight drawing layer', toggle(st.focusLayer, v => { st.focusLayer = v; settings.set('focusLayer', v); view.requestDraw(); }), 'Fades the other layers'));
    };
    render();
  }
  function layerMenu(i, render) {
    const L = p.map.layers[i];
    menuSheet(L.name, [
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename layer', value: L.name, maxlength: 40 }); if (n) { L.name = n; changed(); refreshTray(); render(); } } },
      { icon: '⬆️', label: 'Move up', disabled: i >= p.map.layers.length - 1, action: () => { structural('Move layer', () => { M.moveLayer(p, i, i + 1); if (st.layer === i) st.layer = i + 1; else if (st.layer === i + 1) st.layer = i; }); render(); } },
      { icon: '⬇️', label: 'Move down', disabled: i <= 0, action: () => { structural('Move layer', () => { M.moveLayer(p, i, i - 1); if (st.layer === i) st.layer = i - 1; else if (st.layer === i - 1) st.layer = i; }); render(); } },
      { icon: '⧉', label: 'Duplicate', disabled: p.map.layers.length >= M.MAX_LAYERS, action: () => { structural('Duplicate layer', () => { M.duplicateLayer(p, i); st.layer = i + 1; }); render(); } },
      { icon: '🧹', label: 'Clear layer', action: () => { structural('Clear layer', () => { L.data.fill(M.EMPTY); }); render(); } },
      { icon: '🗑️', label: 'Delete layer', danger: true, disabled: p.map.layers.length <= 1, action: () => { structural('Delete layer', () => { M.removeLayer(p, i); if (st.layer >= i) st.layer = Math.max(0, st.layer - 1); }); render(); } },
    ]);
  }

  /* ---------- map size ---------- */
  function openMapSize() {
    let w = p.map.w, hh = p.map.h, anchor = 0;
    const s = sheet({ title: 'Map size' });
    const wF = numberField(w, { min: 1, max: M.MAX_MAP, aria: 'Width in tiles' }, v => { w = v; info(); });
    const hF = numberField(hh, { min: 1, max: M.MAX_MAP, aria: 'Height in tiles' }, v => { hh = v; info(); });
    const infoEl = h('p', { class: 'hint' });
    const info = () => { infoEl.textContent = `${w} × ${hh} tiles = ${w * p.tileW} × ${hh * p.tileH} pixels.` + ((w < p.map.w || hh < p.map.h) ? ' Shrinking cuts off cells (you can undo).' : ''); };
    const grid = h('div', { class: 'anchor-grid', role: 'radiogroup', 'aria-label': 'Anchor' });
    const names = ['top left', 'top', 'top right', 'left', 'centre', 'right', 'bottom left', 'bottom', 'bottom right'];
    for (let i = 0; i < 9; i++) grid.append(h('button', { role: 'radio', 'aria-label': names[i], 'aria-checked': String(i === anchor), onclick: e => { anchor = i; [...grid.children].forEach((b, k) => b.setAttribute('aria-checked', String(k === i))); void e; } }, ''));
    const presets = [[20, 15, 'Screen 20×15'], [30, 17, 'Wide 30×17'], [40, 23, '40×23'], [64, 64, '64×64'], [128, 32, 'Long level 128×32']];
    s.body.append(
      row('Width × height (tiles)', h('span', { class: 'pair' }, wF, '×', hF)),
      h('div', { class: 'preset-row' }, ...presets.map(([pw, ph, l]) => h('button', { class: 'chip', onclick: () => { w = pw; hh = ph; wF.value = pw; hF.value = ph; info(); } }, l))),
      h('h3', {}, 'Keep the map anchored to'), grid, infoEl,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Cancel'),
        h('button', { class: 'btn', onclick: () => { s.close(); if (w === p.map.w && hh === p.map.h) return; structural('Map size', () => { M.resizeMap(p, w, hh, anchor); }); view.fit(); } }, 'Apply')));
    info();
  }

  /* ---------- menus ---------- */
  function mapMenu() {
    menuSheet('Map', [
      { icon: '🗂️', label: 'Layers', hint: `${p.map.layers.length} · drawing on "${p.map.layers[st.layer].name}"`, action: openLayers },
      { icon: '📐', label: 'Map size', hint: `${p.map.w} × ${p.map.h} tiles of ${p.tileW} × ${p.tileH} px`, action: openMapSize },
      { icon: st.showGrid ? '☑️' : '⬜', label: 'Show grid', hint: 'G', action: () => toggleGrid() },
      { icon: st.showCollision ? '☑️' : '⬜', label: 'Show collision', hint: 'C · red = solid, blue = platform', action: () => toggleCollision() },
      { icon: '🔍', label: 'Fit map to screen', hint: '0', action: () => view.fit() },
      { separator: true },
      { icon: '❓', label: 'How to use', action: openHowTo },
      { icon: '⚙️', label: 'Settings', action: () => openSettings(settings, () => { st.bg = settings.get('bg', 'checker'); view.requestDraw(); }) },
    ]);
  }
  function toggleGrid() { st.showGrid = !st.showGrid; settings.set('showGrid', st.showGrid); view.requestDraw(); }
  function toggleCollision() { st.showCollision = !st.showCollision; view.refreshCollision(); }
  async function rename() {
    const n = await promptSheet({ title: 'Rename map', value: p.name });
    if (n) { p.name = n.slice(0, 60); nameBtn.querySelector('.pname').textContent = p.name; changed(); }
  }

  /* ---------- undo ---------- */
  function undo() { const e = history.undo(); if (e) toast('Undid ' + e.label.toLowerCase(), { ms: 1200 }); changed(); }
  function redo() { const e = history.redo(); if (e) toast('Redid ' + e.label.toLowerCase(), { ms: 1200 }); changed(); }
  history.onChange = () => { undoBtn.disabled = !history.canUndo; redoBtn.disabled = !history.canRedo; };

  /* ---------- keyboard ---------- */
  function onKey(e) {
    if (destroyed || e.target.closest && e.target.closest('input, textarea, select')) return;
    if (anySheetOpen()) { if (e.key === 'Escape') topSheet().close(); return; }
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === 's') { e.preventDefault(); save(true).then(() => toast('Saved', { ms: 1000 })); return; }
    if (mod || e.altKey) return;
    const t = TOOLS.find(x => x.key === k);
    if (t) { setTool(t.id); return; }
    if (k === 'g') toggleGrid();
    else if (k === 'c') toggleCollision();
    else if (k === '0') view.fit();
    else if (k === '+' || k === '=') view.zoomStep(1);
    else if (k === '-') view.zoomStep(-1);
    else if (k === 'l') openLayers();
    else if (k === 't') wideMq.matches ? null : openTilesSheet();
    else if (k === 'escape') { stroke && onCancel(); }
  }
  window.addEventListener('keydown', onKey);

  /* ---------- saving ---------- */
  const saveState = nameBtn.querySelector('.save-state');
  function changed() { dirty = true; p.modified = Date.now(); scheduleSave(true); }
  function scheduleSave(content) {
    if (content) { saveState.textContent = '•'; saveState.title = 'Saving…'; }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(false), content ? 700 : 2000);
  }
  async function save(forceThumb) {
    clearTimeout(saveTimer);
    if (saving) await saving;
    const now = Date.now();
    if (forceThumb || dirty && now - lastThumb > 5000) { thumbData = thumbnail(p, sheetT); lastThumb = now; }
    saving = saveProject(p, thumbData).then(() => {
      dirty = false; saveState.textContent = '✓'; saveState.title = 'Saved on this device';
    }).catch(e => {
      console.error(e); saveState.textContent = '!'; saveState.title = 'Not saved';
      toast('Could not save: ' + (e && e.name === 'QuotaExceededError' ? 'this device is out of space' : (e.message || e)), { type: 'error', ms: 6000 });
    }).finally(() => { saving = null; });
    return saving;
  }
  const onHide = () => { if (document.visibilityState === 'hidden') save(true); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onHide);

  async function close() {
    closeAllSheets();
    await save(true);
    destroy();
    onHome();
  }
  function destroy() {
    if (destroyed) return; destroyed = true;
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onHide);
    wideMq.removeEventListener('change', onMq);
    clearTimeout(saveTimer);
    panel && panel.destroy();
    view.destroy();
  }

  /* ---------- start ---------- */
  resetRecent(); setTool('brush'); refreshTray();
  zoomLbl.textContent = Math.round(view.zoom * 100) + '%';
  thumbData = thumbnail(p, sheetT); lastThumb = Date.now();
  if (!p.tiles.length) setTimeout(() => openAddTiles(p, applyImport), 300);

  // Exposed for tests and the app shell.
  return { project: p, state: st, view, history, save, close, destroy, applyImport, addStarter, setTool, undo, redo, openLayers, openMapSize };
}
