// The layers panel: top layer first. Tap to paint on a layer, 👁 to hide it; the active layer shows its
// opacity, blend mode, lock and alpha lock ("paint inside"), plus new / copy / move / clear / delete, and
// Merge down / Merge visible underneath.
import { h, menuSheet, promptSheet, confirmSheet, toast } from '../../tileset-creator/js/ui.js';
import { BLENDS, newLayer, maxLayersFor, uid } from './model.js';

/**
 * ed: { doc, painter, structural(label, fn), pixel(entry), touch(), redraw(), refresh() }.
 * Returns an element; call .update() after outside changes.
 */
export function layersPanel(ed) {
  const el = h('div', { class: 'layers-panel' });
  const thumbs = new Map();
  function thumbOf(id) {
    let c = thumbs.get(id);
    if (!c) { c = h('canvas', { class: 'ly-thumb', width: 64, height: 64 }); thumbs.set(id, c); }
    const src = ed.painter.canvasOf(id), d = ed.doc;
    const k = Math.min(64 / d.w, 64 / d.h), w = Math.max(1, Math.round(d.w * k)), hh = Math.max(1, Math.round(d.h * k));
    c.width = w; c.height = hh;
    const g = c.getContext('2d'); g.clearRect(0, 0, w, hh); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, hh);
    return c;
  }
  const max = () => maxLayersFor(ed.doc.w, ed.doc.h);

  function update() {
    const d = ed.doc, act = d.layers.find(l => l.id === d.active);
    const rows = [...d.layers].reverse().map(l => {
      const on = l.id === d.active;
      return h('div', { class: 'ly-row' + (on ? ' on' : '') + (l.visible ? '' : ' hidden-layer'), dataset: { id: l.id } },
        h('button', { class: 'icon-btn ly-eye', 'aria-label': (l.visible ? 'Hide ' : 'Show ') + l.name, 'aria-pressed': String(!l.visible), onclick: () => ed.structural(l.visible ? 'Hide layer' : 'Show layer', () => { l.visible = !l.visible; }) }, l.visible ? '👁' : '◌'),
        h('button', { class: 'ly-main', 'aria-label': `Paint on ${l.name}`, 'aria-current': on ? 'true' : null, onclick: () => { if (!on) ed.setActive(l.id); else rename(l); } },
          h('span', { class: 'ly-pic' + (d.paper ? '' : ' clear') }, thumbOf(l.id)),
          h('span', { class: 'ly-text' }, h('b', {}, l.name), h('small', {}, [Math.round(l.opacity * 100) + '%', l.blend !== 'source-over' && BLENDS.find(b => b.id === l.blend).label, l.locked && '🔒', l.alphaLock && '◩ alpha lock'].filter(Boolean).join(' · ')))));
    });
    const opacity = h('input', { type: 'range', class: 'slider', min: 0, max: 100, step: 1, value: Math.round(act.opacity * 100), 'aria-label': 'Layer opacity' });
    let before = null;
    opacity.addEventListener('pointerdown', () => { before = act.opacity; });
    opacity.oninput = () => { act.opacity = +opacity.value / 100; ed.painter.rebuild(); ed.redraw(); opVal.textContent = opacity.value + '%'; };
    opacity.onchange = () => { const b = before ?? act.opacity; before = null; const a = act.opacity; act.opacity = b; ed.structural('Layer opacity', () => { act.opacity = a; }); };
    const opVal = h('span', { class: 'val' }, Math.round(act.opacity * 100) + '%');
    const blend = h('select', { class: 'field sel', 'aria-label': 'Blend mode' }, ...BLENDS.map(b => h('option', { value: b.id, selected: b.id === act.blend }, b.label)));
    blend.onchange = () => ed.structural('Blend mode', () => { act.blend = blend.value; });
    const flag = (key, icon, label, title) => h('button', { class: 'chip' + (act[key] ? ' on' : ''), 'aria-pressed': String(!!act[key]), title, onclick: () => ed.structural(label, () => { act[key] = !act[key]; }) }, icon + ' ' + label);
    const idx = d.layers.indexOf(act);
    el.replaceChildren(
      h('div', { class: 'ly-head' }, h('b', {}, `Layers (${d.layers.length}/${max()})`),
        h('button', { class: 'btn small', disabled: d.layers.length >= max(), onclick: () => add() }, '＋ New')),
      h('div', { class: 'ly-list' }, ...rows),
      h('div', { class: 'ly-props' },
        h('div', { class: 'ly-prop' }, h('span', {}, 'Opacity'), opacity, opVal),
        h('div', { class: 'ly-prop' }, h('span', {}, 'Blend'), blend),
        h('div', { class: 'ly-flags' }, flag('locked', '🔒', 'Lock', 'No painting on this layer at all'), flag('alphaLock', '◩', 'Alpha lock', 'Only paint where this layer already has paint (/)')),
        h('div', { class: 'ly-actions' },
          h('button', { class: 'icon-btn', title: 'Move up', 'aria-label': 'Move layer up', disabled: idx === d.layers.length - 1, onclick: () => move(1) }, '↑'),
          h('button', { class: 'icon-btn', title: 'Move down', 'aria-label': 'Move layer down', disabled: idx === 0, onclick: () => move(-1) }, '↓'),
          h('button', { class: 'icon-btn', title: 'Duplicate', 'aria-label': 'Duplicate layer', disabled: d.layers.length >= max(), onclick: duplicate }, '⧉'),
          h('button', { class: 'icon-btn', title: 'More', 'aria-label': 'More layer options', onclick: () => more(act) }, '⋯')),
        h('div', { class: 'ly-merge' },
          h('button', { class: 'btn small ghost', title: 'Join this layer with the one under it', 'aria-label': 'Merge down', disabled: idx === 0, onclick: mergeDown }, '⤓ Merge down'),
          h('button', { class: 'btn small ghost', title: 'Join every showing layer into one (hidden layers stay)', disabled: d.layers.filter(l => l.visible).length < 2, onclick: mergeVisible }, '⧈ Merge visible'))));
  }

  function add(at = ed.doc.layers.indexOf(ed.doc.layers.find(l => l.id === ed.doc.active)) + 1, layer = null) {
    const d = ed.doc;
    if (d.layers.length >= max()) { toast(`This painting can have up to ${max()} layers (its size uses a lot of memory)`, { type: 'warn', ms: 5000 }); return null; }
    const l = layer || newLayer(nextName());
    ed.structural('New layer', () => { d.layers.splice(at, 0, l); d.active = l.id; });
    return l;
  }
  function nextName() { let n = ed.doc.layers.length + 1; while (ed.doc.layers.some(l => l.name === 'Layer ' + n)) n++; return 'Layer ' + n; }
  function move(dir) {
    const d = ed.doc, i = d.layers.findIndex(l => l.id === d.active), j = i + dir;
    if (j < 0 || j >= d.layers.length) return;
    ed.structural('Move layer', () => { const [l] = d.layers.splice(i, 1); d.layers.splice(j, 0, l); });
  }
  function duplicate() {
    const d = ed.doc, src = d.layers.find(l => l.id === d.active);
    if (d.layers.length >= max()) return;
    const l = { ...src, id: uid(), name: (src.name + ' copy').slice(0, 40), data: null };
    const c = ed.painter.canvasOf(l.id);
    c.getContext('2d').drawImage(ed.painter.canvasOf(src.id), 0, 0);
    ed.painter.dirtyLayers.add(l.id);
    add(d.layers.indexOf(src) + 1, l);
  }
  function mergeDown() {
    const d = ed.doc, up = d.layers.find(l => l.id === d.active), i = d.layers.indexOf(up);
    if (i <= 0) return;
    const low = d.layers[i - 1];
    if (low.locked) { toast(`"${low.name}" is locked`, { type: 'warn' }); return; }
    if (up.locked) { toast(`"${up.name}" is locked`, { type: 'warn' }); return; }
    const r = ed.painter.mergeDown(up.id);
    const px = ed.painter.pixelEntry('Merge down', low.id, 0, 0, r.before, r.after);
    ed.structural('Merge down', () => { d.layers.splice(i, 1); d.active = low.id; low.opacity = 1; }, px);
    toast(`Merged "${up.name}" into "${low.name}"`, { ms: 1600 });
  }
  /** Every showing layer into one (the lowest showing layer); hidden layers stay as they are. */
  async function mergeVisible() {
    const d = ed.doc, vis = d.layers.filter(l => l.visible);
    if (vis.length < 2) { toast('Only one layer is showing: nothing to merge'); return; }
    const locked = vis.find(l => l.locked);
    if (locked) { toast(`"${locked.name}" is locked: unlock it (or hide it) first`, { type: 'warn', ms: 3000 }); return; }
    const hidden = d.layers.length - vis.length;
    const blended = vis.some(l => l.blend !== 'source-over');
    if (!(await confirmSheet({ title: 'Merge visible layers?', message: `Merge the ${vis.length} showing layers into one?${hidden ? ` The ${hidden} hidden layer${hidden === 1 ? ' stays' : 's stay'} as ${hidden === 1 ? 'it is' : 'they are'}.` : ''}${blended ? ' Layers with a blend mode (Multiply, Screen…) are mixed with the layers under them, but not with the paper, so where they sit on bare paper they can look a little different.' : ''} You can undo this.`, confirmLabel: 'Merge' }))) return;
    const r = ed.painter.mergeVisible();
    if (!r) return;
    const keep = d.layers.find(l => l.id === r.keep);
    const px = ed.painter.pixelEntry('Merge visible', r.keep, 0, 0, r.before, r.after);
    ed.structural('Merge visible', () => {
      const gone = new Set(r.merged);
      d.layers.splice(0, d.layers.length, ...d.layers.filter(l => !gone.has(l.id)));
      keep.opacity = 1; keep.blend = 'source-over';
      if (!hidden) keep.name = 'Merged';
      d.active = keep.id;
    }, px);
    toast(`Merged ${vis.length} layers into one`, { ms: 1600 });
  }
  async function rename(l) {
    const n = await promptSheet({ title: 'Rename layer', value: l.name, maxlength: 40 });
    if (n) ed.structural('Rename layer', () => { l.name = n.slice(0, 40); });
  }
  function more(l) {
    const d = ed.doc;
    menuSheet(l.name, [
      { icon: '✏️', label: 'Rename', action: () => rename(l) },
      { icon: '🧽', label: 'Clear this layer', disabled: l.locked, action: () => { ed.pixel(ed.painter.clearLayer(l.id)); } },
      { icon: '🖼️', label: 'Add a picture as a new layer', action: () => ed.importPicture() },
      { separator: true },
      { icon: '🗑️', label: 'Delete this layer', danger: true, disabled: d.layers.length <= 1, action: async () => {
        if (!ed.painter.isEmpty(l.id) && !(await confirmSheet({ title: `Delete "${l.name}"?`, message: 'You can undo this.', confirmLabel: 'Delete', danger: true }))) return;
        const i = d.layers.indexOf(l);
        ed.structural('Delete layer', () => { d.layers.splice(i, 1); d.active = d.layers[Math.max(0, i - 1)].id; });
      } },
    ]);
  }
  el.update = update;
  el.add = add;
  update();
  return el;
}
