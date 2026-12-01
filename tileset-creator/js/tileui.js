// Sheets for terrains (list + slot editor), animated tiles and tile properties.
// ctx (from the editor): { p, sheetT, state, panelBase, terrainEdit(label, fn), tileMetaEdit(label, fn),
//                          useTerrain(tr), addStarterTerrains(), confirmDelete }
import { h, sheet, toast, promptSheet, confirmSheet, segmented, numberField, toggle, row } from './ui.js';
import { TilePanel } from './tilepanel.js';
import { tileCanvas, ctx2d } from './render.js';
import { layoutCols, parseProp, animFrame } from './model.js';
import { newTerrain, masksFor, slotCount, assignInOrder, tileFor, FULL, N, NE, E, SE, S, SW, W, NW } from './terrain.js';

/* ---------- terrains ---------- */

/** Small picture of a mask: a 3×3 grid, terrain cells filled. */
function maskIcon(mask, kind, size = 30) {
  const c = h('canvas', { width: size, height: size, class: 'mask-ico' }), g = ctx2d(c), k = size / 3;
  const on = kind === 'sides'
    ? [0, mask & 1, 0, mask & 8, 1, mask & 2, 0, mask & 4, 0]
    : [mask & NW, mask & N, mask & NE, mask & W, 1, mask & E, mask & SW, mask & S, mask & SE];
  g.fillStyle = '#1b1d28'; g.fillRect(0, 0, size, size);
  on.forEach((v, i) => { if (v) { g.fillStyle = i === 4 ? '#7c5cff' : '#5d48c4'; g.fillRect((i % 3) * k + 1, Math.floor(i / 3) * k + 1, k - 2, k - 2); } });
  return c;
}

export function openTerrains(ctx) {
  const { p } = ctx;
  const s = sheet({ title: 'Terrains', className: 'terrains-sheet' });
  const render = () => {
    const list = h('div', { class: 'terrain-list' });
    if (!p.terrains.length) list.append(h('p', {}, 'A terrain is a set of tiles that fit together. Paint with it and every cell picks the right edge or corner by itself.'));
    for (const tr of p.terrains) {
      const ft = tileFor(tr, FULL(tr.kind));
      const n = slotCount(tr), total = masksFor(tr.kind).length;
      list.append(h('div', { class: 'terrain-row' + (ctx.state.terrain === tr.id ? ' on' : '') },
        h('span', { class: 'tr-thumb' }, ft >= 0 && p.tiles[ft] ? tileCanvas(p.tiles[ft].px, p.tileW, p.tileH) : '🌿'),
        h('button', { class: 'tr-name', onclick: () => { s.close(); ctx.useTerrain(tr); } },
          h('b', {}, tr.name), h('small', {}, `${tr.kind === 'sides' ? 'Sides (16)' : 'Sides + corners (47)'} · ${n}/${total} tiles set${n < total ? ' (missing ones use the closest match)' : ''}`)),
        h('button', { class: 'icon-btn', 'aria-label': 'Edit ' + tr.name, onclick: () => openTerrainEditor(ctx, tr, render) }, '✏️')));
    }
    s.body.replaceChildren(list,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn ghost', onclick: () => { ctx.addStarterTerrains(); render(); } }, '🌱 Starter terrains'),
        h('button', { class: 'btn', onclick: async () => {
          const name = await promptSheet({ title: 'New terrain', label: 'Name (e.g. Grass, Cave wall, Water)', value: 'Terrain ' + (p.terrains.length + 1), okLabel: 'Next', maxlength: 40 });
          if (!name) return;
          const tr = newTerrain(name, 'blob');
          ctx.terrainEdit('New terrain', () => { p.terrains.push(tr); });
          render(); openTerrainEditor(ctx, tr, render);
        } }, '＋ New terrain')),
      h('p', { class: 'hint' }, 'Tap a terrain to paint with it (🌿 Terrain tool). Off the edge of the map counts as terrain, so ground runs cleanly to the border.'));
  };
  render();
  return s;
}

export function openTerrainEditor(ctx, tr0, onDone) {
  const { p } = ctx;
  const findTr = () => p.terrains.find(t => t.id === tr0.id) || tr0; // undo replaces the objects
  let slot = masksFor(tr0.kind)[0], variant = false;
  const st = { sel: null };
  const s = sheet({ title: tr0.name, wide: true, className: 'terrain-editor', onClose: () => { panel.destroy(); onDone && onDone(); } });
  const slotsEl = h('div', { class: 'slot-grid' });
  const kindSeg = segmented([{ value: 'blob', label: 'Sides + corners (47)' }, { value: 'sides', label: 'Sides only (16)' }], tr0.kind, async v => {
    const tr = findTr();
    if (v === tr.kind) return;
    if (slotCount(tr) && !(await confirmSheet({ title: 'Change the terrain type?', message: 'The tiles you set will be cleared (you can undo).', confirmLabel: 'Change' }))) { kindSeg.querySelector(`[data-v="${tr.kind}"]`).click(); return; }
    ctx.terrainEdit('Terrain type', () => { const t = findTr(); t.kind = v; t.masks = {}; });
    slot = masksFor(v)[0]; drawSlots();
  }, 'Terrain type');

  function drawSlots() {
    const tr = findTr();
    slotsEl.replaceChildren(...masksFor(tr.kind).map(m => {
      const list = tr.masks[m] || [];
      const t = list[0];
      return h('button', { class: 'slot' + (m === slot ? ' on' : '') + (list.length ? ' set' : ''), title: list.length ? `${list.length} tile${list.length > 1 ? 's' : ''}` : 'Empty', onclick: () => { slot = m; drawSlots(); } },
        maskIcon(m, tr.kind),
        t != null && p.tiles[t] ? tileCanvas(p.tiles[t].px, p.tileW, p.tileH) : h('span', { class: 'slot-empty' }, '·'),
        list.length > 1 ? h('span', { class: 'slot-n' }, list.length) : null);
    }));
  }
  const panelOpts = {
    ...ctx.panelBase, state: st, pickerOnly: true,
    info: () => `Pick the tile for the highlighted slot (the diagram shows which neighbours are ${findTr().name}). Drag over a block laid out in slot order to fill every slot at once.`,
    onPick(stamp, sel) {
      const tr = findTr(), order = masksFor(tr.kind);
      st.sel = sel;
      if (stamp.w * stamp.h > 1) {
        const tiles = stamp.cells.map(v => (v >= 0 ? v & 0xFFFFFF : -1));
        ctx.terrainEdit('Fill terrain slots', () => { assignInOrder(findTr(), tiles); });
        toast(`Filled ${slotCount(findTr())} slots in order`, { type: 'ok' });
      } else {
        const t = stamp.cells[0] & 0xFFFFFF;
        if (stamp.cells[0] < 0) return;
        ctx.terrainEdit('Terrain tile', () => {
          const tt = findTr();
          tt.masks[slot] = variant && tt.masks[slot] ? [...new Set([...tt.masks[slot], t])] : [t];
        });
        if (!variant) { const i = order.indexOf(slot); const next = order.slice(i + 1).find(m => !findTr().masks[m]); if (next != null) slot = next; }
      }
      drawSlots(); panel.draw();
    },
  };
  const pickerHost = h('div', { class: 'picker-host' });
  // "Sits on": a transition terrain (Sand on Grass). Never offer itself or a terrain that sits on it (no loops).
  const baseSel = h('select', { class: 'field', 'aria-label': 'Sits on' });
  const fillBase = () => {
    const tr = findTr(), above = new Set([tr.id]);
    let grew = true;
    while (grew) { grew = false; for (const t of p.terrains) if (t.base && above.has(t.base) && !above.has(t.id)) { above.add(t.id); grew = true; } }
    baseSel.replaceChildren(h('option', { value: '' }, 'Nothing (transparent edges)'), ...p.terrains.filter(t => !above.has(t.id)).map(t => h('option', { value: t.id }, t.name)));
    baseSel.value = tr.base || '';
  };
  baseSel.onchange = () => { const v = baseSel.value || null; ctx.terrainEdit('Terrain sits on', () => { findTr().base = v; }); };
  fillBase();
  s.body.append(
    h('div', { class: 'tr-head' },
      h('button', { class: 'btn ghost small', onclick: async () => { const n = await promptSheet({ title: 'Rename terrain', value: findTr().name, maxlength: 40 }); if (n) { ctx.terrainEdit('Rename terrain', () => { findTr().name = n; }); s.setTitle(n); } } }, '✏️ Rename'),
      kindSeg),
    row('Sits on', baseSel, 'For transitions like sand on grass: erasing puts this back, and its edges never fight yours'),
    slotsEl,
    row('Add as a variant', toggle(variant, v => { variant = v; }), 'Several tiles in one slot: cells pick between them for a natural look'),
    h('div', { class: 'btn-row tight' },
      h('button', { class: 'btn ghost small', onclick: () => { ctx.terrainEdit('Clear slot', () => { delete findTr().masks[slot]; }); drawSlots(); } }, 'Clear slot'),
      h('button', { class: 'btn danger small', onclick: async () => {
        if (!(await confirmSheet({ title: `Delete "${findTr().name}"?`, message: 'The terrain is removed; tiles on the map stay as they are. You can undo.', confirmLabel: 'Delete', danger: true }))) return;
        ctx.terrainEdit('Delete terrain', () => { p.terrains = p.terrains.filter(t => t.id !== tr0.id); });
        if (ctx.state.terrain === tr0.id) ctx.state.terrain = null;
        s.close();
      } }, 'Delete terrain')),
    pickerHost);
  const panel = new TilePanel(pickerHost, panelOpts);
  drawSlots();
}

/* ---------- animated tiles ---------- */

/** frames: [tile] to create a new animation on frames[0], or null to edit the existing one on `base`. */
export function openAnimEditor(ctx, base, frames = null) {
  const { p, sheetT } = ctx;
  if (frames) ctx.tileMetaEdit('Animate tiles', () => { p.tiles[base].anim = frames.map(t => ({ tile: t, ms: 120 })); });
  const s = sheet({ title: `Animated tile ${base + 1}`, className: 'anim-sheet', onClose: () => cancelAnimationFrame(raf) });
  const prev = h('canvas', { class: 'anim-prev', width: 96, height: 96 * p.tileH / p.tileW });
  const list = h('div', { class: 'frame-list' });
  let raf = 0; const t0 = performance.now();
  const tick = () => {
    const g = ctx2d(prev); g.clearRect(0, 0, prev.width, prev.height);
    if (p.tiles[base] && p.tiles[base].anim) sheetT.draw(g, animFrame(p.tiles, base, performance.now() - t0), 0, 0, prev.width, prev.height);
    raf = requestAnimationFrame(tick);
  };
  const render = () => {
    const a = p.tiles[base].anim || [];
    list.replaceChildren(...a.map((f, k) => h('div', { class: 'frame-row' },
      h('span', { class: 'fr-n' }, k + 1),
      p.tiles[f.tile] ? tileCanvas(p.tiles[f.tile].px, p.tileW, p.tileH) : '?',
      h('label', { class: 'fr-ms' }, numberField(f.ms, { min: 10, max: 60000, aria: `Frame ${k + 1} milliseconds` }, v => { ctx.tileMetaEdit('Frame time', () => { p.tiles[base].anim[k].ms = v; }); }), 'ms'),
      h('button', { class: 'icon-btn', 'aria-label': `Remove frame ${k + 1}`, disabled: a.length <= 2, onclick: () => { ctx.tileMetaEdit('Remove frame', () => { p.tiles[base].anim.splice(k, 1); }); render(); } }, '✕'))));
  };
  const all = numberField(120, { min: 10, max: 60000, aria: 'Milliseconds for every frame' });
  s.body.append(
    h('div', { class: 'anim-top' }, prev, h('p', { class: 'hint' }, 'Wherever this tile is on the map it plays these frames (in the editor, in Tiled, and in the JSON export). Turn playback off in ☰ if it distracts you.')),
    list,
    row('Same time for every frame', h('span', { class: 'pair' }, all, 'ms', h('button', { class: 'btn small ghost', onclick: () => { const v = +all.value; ctx.tileMetaEdit('Frame times', () => { for (const f of p.tiles[base].anim) f.ms = v; }); render(); } }, 'Apply'))),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn danger small', onclick: () => { ctx.tileMetaEdit('Remove animation', () => { delete p.tiles[base].anim; }); s.close(); toast('Animation removed'); } }, 'Remove animation'),
      h('button', { class: 'btn', onclick: () => s.close() }, 'Done')));
  render(); tick();
  return s;
}

/* ---------- tile properties ---------- */

export function openPropsEditor(ctx, index) {
  const { p } = ctx;
  const s = sheet({ title: `Tile ${index + 1} properties` });
  const rows = Object.entries(p.tiles[index].props || {}).map(([k, v]) => ({ k, v: String(v) }));
  const list = h('div', { class: 'prop-list' });
  const render = () => {
    list.replaceChildren(...rows.map((r, i) => {
      const k = h('input', { class: 'field', value: r.k, placeholder: 'name', maxlength: 40, 'aria-label': 'Property name' });
      const v = h('input', { class: 'field', value: r.v, placeholder: 'value', maxlength: 200, 'aria-label': 'Property value' });
      k.oninput = () => { r.k = k.value; }; v.oninput = () => { r.v = v.value; };
      return h('div', { class: 'prop-row' }, k, v, h('button', { class: 'icon-btn', 'aria-label': 'Remove', onclick: () => { rows.splice(i, 1); render(); } }, '✕'));
    }));
    if (!rows.length) list.append(h('p', { class: 'hint' }, 'No properties yet. Examples: damage = 2, sound = splash, slippery = true.'));
  };
  s.body.append(list,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn ghost', onclick: () => { rows.push({ k: '', v: '' }); render(); setTimeout(() => list.querySelector('.prop-row:last-child input')?.focus(), 30); } }, '＋ Add property'),
      h('button', { class: 'btn', onclick: () => {
        const props = {};
        for (const r of rows) {
          const k = r.k.trim();
          if (!k) continue;
          if (!/^[\w.-]{1,40}$/.test(k)) { toast(`"${k}": use letters, numbers, _ . or - only`, { type: 'warn' }); return; }
          props[k] = parseProp(r.v);
        }
        ctx.tileMetaEdit('Tile properties', () => { if (Object.keys(props).length) p.tiles[index].props = props; else delete p.tiles[index].props; });
        s.close(); toast('Properties saved', { type: 'ok' });
      } }, 'Save')),
    h('p', { class: 'hint' }, 'Numbers and true/false are saved as numbers and booleans. Collision is set in the 🧱 Collision mode, not here.'));
  render();
  return s;
}

export const selTiles = (p, sel) => {
  if (!sel) return [];
  const cols = layoutCols(p), out = [];
  for (let y = sel.y0; y <= sel.y1; y++) for (let x = sel.x0; x <= sel.x1; x++) { const i = y * cols + x; if (i < p.tiles.length) out.push(i); }
  return out;
};
