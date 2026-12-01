// The tileset panel: shows every tile in the layout the export uses. Pick mode: tap a tile, or drag
// a rectangle to paint with a multi-tile stamp. Collision mode: tap (or drag over) tiles to cycle
// none → solid → platform. Two fingers (or the mouse wheel) scroll a big tileset.
import { h, segmented, numberField, menuSheet } from './ui.js';
import { layoutCols, stampFromTileset, cycleCollision, tileUsage, MAX_COLS } from './model.js';
import { ctx2d } from './render.js';

export class TilePanel {
  /**
   * opts: getProject(), sheet, state, onPick(stamp, sel), onCollision(indexes, value), onCols(n), onAddTiles(), onStarter(),
   *       onStarterTerrains(), onRemoveUnused(), onDeleteSelected(), onAnimate(), onProps()
   *       pickerOnly: just the tile grid (used inside the terrain and animation editors); selKey: which state field holds the selection
   */
  constructor(host, opts) {
    this.o = opts; this.host = host;
    this.mode = 'pick';
    this.cell = 32;
    this.modeSeg = segmented([{ value: 'pick', label: '🖌️ Pick' }, { value: 'collision', label: '🧱 Collision' }], this.mode, v => { this.mode = v; this.info(); this.draw(); }, 'Panel mode');
    this.colsField = numberField(layoutCols(opts.getProject()), { min: 1, max: MAX_COLS, aria: 'Tileset columns' }, v => opts.onCols(v));
    this.emptyBtn = h('button', { class: 'chip empty-chip', title: 'Paint with nothing (erases, also works with Fill and Rectangle)', onclick: () => opts.onPick({ w: 1, h: 1, cells: [-1] }, null) }, '✕ Empty');
    this.canvas = h('canvas', { class: 'tp-canvas', 'aria-label': 'Tileset' });
    this.scroller = h('div', { class: 'tp-scroll' }, this.canvas);
    this.infoEl = h('div', { class: 'tp-info' });
    this.selKey = opts.selKey || 'sel';
    this.el = opts.pickerOnly
      ? h('div', { class: 'tile-panel picker' }, this.scroller, this.infoEl)
      : h('div', { class: 'tile-panel' },
        h('div', { class: 'tp-bar' }, this.modeSeg, this.emptyBtn),
        this.scroller,
        this.infoEl,
        h('div', { class: 'tp-actions' },
          h('button', { class: 'btn small', onclick: () => opts.onAddTiles() }, '＋ Add tiles'),
          h('label', { class: 'cols-lbl' }, 'Columns', this.colsField),
          h('button', { class: 'icon-btn', 'aria-label': 'More tile actions', title: 'More tile actions', onclick: () => this.more() }, '⋯')));
    host.append(this.el);
    this._bind();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.scroller);
    this.layout();
  }
  destroy() { this.ro.disconnect(); this.el.remove(); }

  more() {
    const p = this.o.getProject(), sel = this.o.state.sel, cols = layoutCols(p);
    const selCount = sel ? (sel.x1 - sel.x0 + 1) * (sel.y1 - sel.y0 + 1) : 0;
    const one = sel && selCount === 1 ? sel.y0 * cols + sel.x0 : -1;
    const animated = one >= 0 && p.tiles[one] && p.tiles[one].anim;
    menuSheet('Tiles', [
      { icon: '▶️', label: animated ? 'Edit animation' : 'Animate selected tiles', hint: animated ? 'Frames and speed' : selCount > 1 ? `${selCount} tiles become one animated tile` : 'Select 2 or more tiles first (drag), in frame order', action: () => this.o.onAnimate(), disabled: !animated && selCount < 2 },
      { icon: '🏷️', label: 'Tile properties', hint: one >= 0 ? 'Your own values, e.g. damage = 2' : 'Select one tile first', action: () => this.o.onProps(), disabled: one < 0 || one >= p.tiles.length },
      { separator: true },
      { icon: '🌱', label: 'Add starter tiles', hint: '12 simple tiles drawn to your tile size', action: () => this.o.onStarter() },
      { icon: '🌿', label: 'Add starter terrains', hint: 'Grass (47 tiles) and Water (16) ready for the Terrain brush', action: () => this.o.onStarterTerrains() },
      { icon: '🧹', label: 'Remove unused tiles', hint: 'Tiles that are not on the map anywhere', action: () => this.o.onRemoveUnused(), disabled: !p.tiles.length },
      { icon: '🗑️', label: 'Delete selected tiles', hint: sel ? 'Cells using them become empty' : 'Select tiles first', action: () => this.o.onDeleteSelected(), danger: true, disabled: !sel },
    ]);
  }

  layout() {
    const p = this.o.getProject(), cols = layoutCols(p);
    const avail = Math.max(120, this.scroller.clientWidth - 2);
    // Big enough to tap (≥ 28 px on touch screens), small enough to see the sheet.
    const min = matchMedia('(pointer: coarse)').matches ? 28 : 16;
    this.cell = Math.max(min, Math.min(64, Math.floor(avail / cols)));
    this.colsField.value = cols;
    this.draw();
  }

  draw() {
    const p = this.o.getProject(), sheet = this.o.sheet, cols = layoutCols(p), n = p.tiles.length;
    const rows = Math.max(1, Math.ceil(n / cols)), cs = this.cell, dpr = Math.min(3, devicePixelRatio || 1);
    const w = cols * cs, hgt = rows * cs;
    const c = this.canvas;
    c.width = Math.round(w * dpr); c.height = Math.round(hgt * dpr);
    c.style.width = w + 'px'; c.style.height = hgt + 'px';
    const g = ctx2d(c);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = false;
    // checkerboard behind tiles
    for (let i = 0; i < rows * cols; i++) {
      const x = (i % cols) * cs, y = Math.floor(i / cols) * cs;
      g.fillStyle = i < n ? '#2b2d3a' : '#181a24';
      g.fillRect(x, y, cs, cs);
      if (i < n) { g.fillStyle = '#353849'; g.fillRect(x, y, cs / 2, cs / 2); g.fillRect(x + cs / 2, y + cs / 2, cs / 2, cs / 2); }
    }
    for (let i = 0; i < n; i++) {
      const x = (i % cols) * cs, y = Math.floor(i / cols) * cs;
      // keep the tile's aspect ratio inside the square cell
      const k = Math.min(cs / p.tileW, cs / p.tileH), dw = p.tileW * k, dh = p.tileH * k;
      sheet.draw(g, i, x + (cs - dw) / 2, y + (cs - dh) / 2, dw, dh);
      if (p.tiles[i].anim) { // small ▶ badge on animated tiles
        g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(x + cs - 13, y + 1, 12, 11);
        g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(x + cs - 10, y + 3); g.lineTo(x + cs - 4, y + 6.5); g.lineTo(x + cs - 10, y + 10); g.fill();
      }
      if (this.mode === 'collision') {
        const col = p.tiles[i].collision;
        if (col === 'solid') { g.fillStyle = 'rgba(255,70,90,.45)'; g.fillRect(x, y, cs, cs); }
        if (col === 'platform') { g.fillStyle = 'rgba(80,200,255,.85)'; g.fillRect(x, y, cs, Math.max(3, cs * 0.18)); }
      }
    }
    // grid lines
    g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= cols; x++) { g.moveTo(x * cs + 0.5, 0); g.lineTo(x * cs + 0.5, hgt); }
    for (let y = 0; y <= rows; y++) { g.moveTo(0, y * cs + 0.5); g.lineTo(w, y * cs + 0.5); }
    g.stroke();
    // selection
    const s = this._drag || this.o.state[this.selKey];
    if (s) {
      const xa = Math.min(s.x0, s.x1), ya = Math.min(s.y0, s.y1), xb = Math.max(s.x0, s.x1), yb = Math.max(s.y0, s.y1);
      g.strokeStyle = '#ffd23f'; g.lineWidth = 3;
      g.strokeRect(xa * cs + 1.5, ya * cs + 1.5, (xb - xa + 1) * cs - 3, (yb - ya + 1) * cs - 3);
    }
    this.emptyBtn.classList.toggle('on', !!(this.o.state.stamp && this.o.state.stamp.w === 1 && this.o.state.stamp.h === 1 && this.o.state.stamp.cells[0] === -1));
    this.info();
  }

  info() {
    const p = this.o.getProject(), s = this.o.state[this.selKey], n = p.tiles.length;
    if (this.o.info) { this.infoEl.textContent = this.o.info(); return; }
    if (!n) { this.infoEl.textContent = 'No tiles yet. Tap ＋ Add tiles to import an image or a Pixel Art sprite, or ⋯ for starter tiles.'; return; }
    if (this.mode === 'collision') { this.infoEl.textContent = 'Tap tiles to switch: none → solid (red) → platform (blue top). Drag to set many.'; return; }
    if (!s) { this.infoEl.textContent = `${n} tiles · tap one to paint with it, drag to pick a group`; return; }
    const cols = layoutCols(p);
    const w = Math.abs(s.x1 - s.x0) + 1, hh = Math.abs(s.y1 - s.y0) + 1;
    if (w * hh === 1) {
      const i = s.y0 * cols + s.x0, used = tileUsage(p)[i] || 0;
      const t = p.tiles[i], extra = [t && t.anim ? `▶ ${t.anim.length} frames` : '', t && t.props ? `${Object.keys(t.props).length} propert${Object.keys(t.props).length === 1 ? 'y' : 'ies'}` : ''].filter(Boolean);
      this.infoEl.textContent = i < n ? [`Tile ${i + 1} of ${n}`, `on the map ${used}×`, `collision: ${t.collision}`, ...extra].join(' · ') : 'Empty slot';
    } else this.infoEl.textContent = `Stamp ${w} × ${hh} tiles`;
  }

  cellAt(e) {
    const r = this.canvas.getBoundingClientRect(), p = this.o.getProject(), cols = layoutCols(p);
    const x = Math.max(0, Math.min(cols - 1, Math.floor((e.clientX - r.left) / this.cell)));
    const rows = Math.max(1, Math.ceil(p.tiles.length / cols));
    const y = Math.max(0, Math.min(rows - 1, Math.floor((e.clientY - r.top) / this.cell)));
    return { x, y };
  }

  _bind() {
    const c = this.canvas, ptrs = new Map();
    let twoFinger = null;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size >= 2) { this._drag = null; twoFinger = { ...[...ptrs.values()][0], sl: this.scroller.scrollLeft, st: this.scroller.scrollTop }; this.draw(); return; }
      if (e.button !== 0 || !this.o.getProject().tiles.length) return;
      const cell = this.cellAt(e);
      this._drag = { x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y };
      this.draw();
    });
    c.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (twoFinger) {
        const a = [...ptrs.values()][0];
        this.scroller.scrollLeft = twoFinger.sl - (a.x - twoFinger.x); this.scroller.scrollTop = twoFinger.st - (a.y - twoFinger.y);
        return;
      }
      if (!this._drag) return;
      const cell = this.cellAt(e);
      if (cell.x !== this._drag.x1 || cell.y !== this._drag.y1) { this._drag.x1 = cell.x; this._drag.y1 = cell.y; this.draw(); }
    });
    const end = (e, cancel) => {
      ptrs.delete(e.pointerId);
      if (twoFinger) { if (!ptrs.size) twoFinger = null; return; }
      const d = this._drag; this._drag = null;
      if (!d || cancel) { this.draw(); return; }
      this.commit(d);
    };
    c.addEventListener('pointerup', e => end(e, false));
    c.addEventListener('pointercancel', e => end(e, true));
  }

  commit(d) {
    const p = this.o.getProject(), cols = layoutCols(p), n = p.tiles.length;
    if (this.mode === 'collision') {
      const xa = Math.min(d.x0, d.x1), ya = Math.min(d.y0, d.y1), xb = Math.max(d.x0, d.x1), yb = Math.max(d.y0, d.y1);
      const first = d.y0 * cols + d.x0;
      if (first >= n) { this.draw(); return; }
      const value = cycleCollision(p.tiles[first].collision);
      const list = [];
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) { const i = y * cols + x; if (i < n) list.push(i); }
      this.o.onCollision(list, value);
      return;
    }
    const stamp = stampFromTileset(cols, n, d.x0, d.y0, d.x1, d.y1);
    if (stamp.cells.every(t => t < 0)) { this.draw(); return; }
    this.o.onPick(stamp, { x0: Math.min(d.x0, d.x1), y0: Math.min(d.y0, d.y1), x1: Math.max(d.x0, d.x1), y1: Math.max(d.y0, d.y1) });
  }
}
