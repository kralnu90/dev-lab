// The painting screen: the canvas view (zoom, pan, pinch), tools (brush, eraser, fill, eyedropper),
// size and opacity sliders, colour, layers, undo/redo and autosave.
import { h, toast, menuSheet, promptSheet, confirmSheet, sheet, pickFiles } from '../../tileset-creator/js/ui.js';
import { History } from '../../tileset-creator/js/history.js';
import { savePainting, deletePainting } from './storage.js';
import { BRUSHES, brushById, SIZE_MIN, SIZE_MAX, PAPERS, fitView, zoomAt, toPainting, addRecent, newLayer, maxLayersFor } from './model.js';
import { Painter } from './painter.js';
import { openColor } from './color.js';
import { layersPanel } from './layers.js';
import { openExport, canvasToBlob } from './export.js';
import { openHowTo } from './menus.js';

const decode = blob => createImageBitmap(blob).catch(() => null);

export async function openEditor(root, doc, { onHome, settings }) {
  const painter = new Painter(doc);
  await painter.load(decode);
  const hist = new History(80);
  let destroyed = false, saveTimer = 0, saving = Promise.resolve(), dirty = false;
  let tool = settings.get('tool', 'brush');               // brush | eraser | fill | pick
  let brushId = settings.get('brush', 'pencil'), eraserId = settings.get('eraser', 'eraser');
  let color = settings.get('color', '#1b1b1f'), recent = settings.get('recent', []);
  const brushState = id => { const b = brushById(id), st = settings.get('b:' + id, null); return { size: st?.size ?? b.size, opacity: st?.opacity ?? 1 }; };
  const curBrushId = () => (tool === 'eraser' ? eraserId : brushId);

  /* ---------- layout ---------- */
  const view = h('canvas', { class: 'art-view', tabindex: 0, 'aria-label': 'Painting. Draw with the mouse, a finger or a pen.' });
  const host = h('div', { class: 'art-host' }, view);
  const zoomPill = h('button', { class: 'zoom-pill art-zoom', 'aria-label': 'Fit the painting to the screen', title: 'Fit (0)' }, '100%');
  host.append(h('div', { class: 'map-hud' }, zoomPill));
  const saveState = h('span', { class: 'save-state', 'aria-live': 'polite' });
  const undoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', disabled: true }, '↶');
  const redoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', disabled: true }, '↷');
  const nameEl = h('span', { class: 'pname' }, doc.name);
  const subEl = h('span', { class: 'plevel' }, '');
  const sizeIn = h('input', { type: 'range', class: 'slider', min: 0, max: 1000, step: 1, 'aria-label': 'Brush size' });
  const sizeVal = h('span', { class: 'val' });
  const opIn = h('input', { type: 'range', class: 'slider', min: 1, max: 100, step: 1, 'aria-label': 'Brush opacity' });
  const opVal = h('span', { class: 'val' });
  const toolBtn = (id, icon, label) => h('button', { class: 'tool', dataset: { tool: id }, 'aria-label': label, 'aria-pressed': 'false' }, h('span', { class: 'ti' }, icon), h('span', { class: 'tl' }, label));
  const brushTool = toolBtn('brush', '🖌️', 'Brush'), eraserTool = toolBtn('eraser', '🧽', 'Eraser'), fillTool = toolBtn('fill', '🪣', 'Fill'), pickTool = toolBtn('pick', '💧', 'Pick');
  const swatch = h('span', { class: 'color-dot' });
  const colorTool = h('button', { class: 'tool', 'aria-label': 'Colour', title: 'Colour' }, h('span', { class: 'ti' }, swatch), h('span', { class: 'tl' }, 'Colour'));
  const layersTool = h('button', { class: 'tool layers-tool', 'aria-label': 'Layers', title: 'Layers' }, h('span', { class: 'ti' }, '📚'), h('span', { class: 'tl' }, 'Layers'));
  const ed = { doc, painter, structural, pixel, touch, redraw: () => requestRender(), refresh: () => panel.update(), setActive, importPicture };
  const panel = layersPanel(ed);
  const dock = h('aside', { class: 'art-dock' }, panel);
  const shell = h('div', { class: 'editor art-editor' },
    h('header', { class: 'ts-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Home', title: 'Home', onclick: async () => { await flush(); onHome(); } }, '←'),
      h('button', { class: 'proj-btn', 'aria-label': 'Painting menu', onclick: () => paintingMenu() }, h('span', { class: 'pnames' }, nameEl, subEl), h('span', { class: 'caret' }, '▾')),
      saveState,
      h('div', { class: 'top-right' }, undoBtn, redoBtn,
        h('button', { class: 'icon-btn export-btn', 'aria-label': 'Export', title: 'Export', onclick: () => openExport(painter, doc, settings, { onFlush: flush }) }, '⤓', h('span', { class: 'lbl' }, ' Export')))),
    h('div', { class: 'ed-body' }, host, dock),
    h('div', { class: 'ed-bottom' },
      h('div', { class: 'quick-bar' },
        h('label', { class: 'qb' }, h('span', {}, 'Size'), sizeIn, sizeVal),
        h('label', { class: 'qb' }, h('span', {}, 'Opacity'), opIn, opVal)),
      h('div', { class: 'toolbar' }, brushTool, eraserTool, fillTool, pickTool, colorTool, layersTool)));
  root.replaceChildren(shell);

  /* ---------- size / opacity sliders (size on a curve: fine control for small brushes) ---------- */
  const toSlider = s => Math.round(1000 * Math.pow((s - SIZE_MIN) / (SIZE_MAX - SIZE_MIN), 1 / 3));
  const fromSlider = v => Math.max(SIZE_MIN, Math.round((SIZE_MIN + (SIZE_MAX - SIZE_MIN) * Math.pow(v / 1000, 3)) * 10) / 10);
  function syncSliders() {
    const disabled = tool === 'fill' || tool === 'pick';
    const st = brushState(curBrushId());
    sizeIn.value = toSlider(st.size); sizeVal.textContent = Math.round(st.size) + ' px';
    opIn.value = Math.round(st.opacity * 100); opVal.textContent = Math.round(st.opacity * 100) + '%';
    if (tool === 'fill') { const o = settings.get('fillOpacity', 1); opIn.value = Math.round(o * 100); opVal.textContent = opIn.value + '%'; }
    sizeIn.disabled = disabled; opIn.disabled = tool === 'pick' || (tool === 'eraser' && false);
  }
  const saveBrush = (id, patch) => settings.set('b:' + id, { ...brushState(id), ...patch });
  sizeIn.oninput = () => { const v = fromSlider(+sizeIn.value); saveBrush(curBrushId(), { size: v }); sizeVal.textContent = Math.round(v) + ' px'; showCursorPreview(); };
  opIn.oninput = () => {
    const v = +opIn.value / 100;
    if (tool === 'fill') settings.set('fillOpacity', v); else saveBrush(curBrushId(), { opacity: v });
    opVal.textContent = opIn.value + '%';
  };

  /* ---------- tools ---------- */
  function setTool(t) {
    tool = t; settings.set('tool', t);
    [brushTool, eraserTool, fillTool, pickTool].forEach(b => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const b = brushById(brushId), e = brushById(eraserId);
    brushTool.querySelector('.ti').textContent = b.icon; brushTool.querySelector('.tl').textContent = b.label;
    eraserTool.querySelector('.ti').textContent = e.icon;
    subEl.textContent = { brush: b.label, eraser: e.label, fill: 'Fill', pick: 'Eyedropper' }[t];
    view.style.cursor = t === 'pick' ? 'copy' : t === 'fill' ? 'cell' : 'crosshair';
    syncSliders();
  }
  brushTool.onclick = () => (tool === 'brush' ? chooseBrush(false) : setTool('brush'));
  eraserTool.onclick = () => (tool === 'eraser' ? chooseBrush(true) : setTool('eraser'));
  fillTool.onclick = () => setTool('fill');
  pickTool.onclick = () => setTool('pick');
  colorTool.onclick = () => openColor(color, { recent, onChange: c => setColor(c, false) });
  layersTool.onclick = () => {
    if (shell.classList.contains('wide')) { dock.classList.toggle('hidden'); fitSoon(); return; }
    const s = sheet({ title: 'Layers', className: 'layers-sheet', onClose: () => { s.body.replaceChildren(); dock.append(panel); } });
    s.body.append(panel); panel.update();
  };
  function chooseBrush(erasers) {
    const s = sheet({ title: erasers ? 'Eraser' : 'Brushes' });
    const list = BRUSHES.filter(b => !!b.erase === erasers);
    s.body.append(h('div', { class: 'grid brush-grid' }, ...list.map(b => {
      const on = b.id === (erasers ? eraserId : brushId);
      return h('button', { class: 'tile' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { s.close(); if (erasers) { eraserId = b.id; settings.set('eraser', b.id); } else { brushId = b.id; settings.set('brush', b.id); } setTool(erasers ? 'eraser' : 'brush'); } },
        h('span', { class: 'ico' }, b.icon), h('span', { class: 'lbl' }, b.label), h('span', { class: 'sub' }, brushHint(b)), brushPreview(b));
    })), h('p', { class: 'hint' }, 'Each brush remembers its own size and opacity.'));
  }
  const brushHint = b => ({ pencil: 'Grainy, light lines', ink: 'Smooth, tapered lines', marker: 'Flat, see-through', paint: 'Builds up as you go over', airbrush: 'Soft spray', eraser: 'Clean edges', 'soft-eraser': 'Fades things out' }[b.id] || '');
  function brushPreview(b) {
    const c = h('canvas', { class: 'brush-prev', width: 160, height: 40 });
    const tmp = new Painter({ w: 160, h: 40, paper: null, layers: [{ id: 'p', visible: true, opacity: 1, blend: 'source-over' }], active: 'p' });
    tmp.canvasOf('p');
    tmp.begin({ x: 10, y: 28, p: 0.2 }, { brush: { ...b, smoothing: 0 }, size: Math.min(14, b.size), opacity: 1, color: '#eceef6' }, 'pen');
    for (let i = 1; i <= 20; i++) { const u = i / 20; tmp.move({ x: 10 + 140 * u, y: 20 - Math.sin(u * Math.PI * 2) * 10, p: Math.sin(u * Math.PI) }); }
    tmp.end();
    c.getContext('2d').drawImage(tmp.canvasOf('p'), 0, 0);
    return c;
  }
  function setColor(c, remember = true) {
    color = c; settings.set('color', c);
    swatch.style.background = c;
    if (remember) { recent = addRecent(recent, c); settings.set('recent', recent); }
  }

  /* ---------- view ---------- */
  let vw = 0, vh = 0, dpr = 1, v = { zoom: 1, x: 0, y: 0 }, renderQueued = false, cursor = null;
  const vg = view.getContext('2d');
  function resize() {
    const r = host.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    vw = Math.max(1, r.width); vh = Math.max(1, r.height);
    view.width = Math.round(vw * dpr); view.height = Math.round(vh * dpr);
    view.style.width = vw + 'px'; view.style.height = vh + 'px';
    requestRender();
  }
  function fit() { v = fitView(doc.w, doc.h, vw, vh); requestRender(); }
  const fitSoon = () => requestAnimationFrame(() => { resize(); fit(); });
  function requestRender() { if (!renderQueued) { renderQueued = true; requestAnimationFrame(render); } }
  let checker = null;
  function render() {
    renderQueued = false;
    if (destroyed) return;
    const g = vg;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#26283a'; g.fillRect(0, 0, vw, vh);
    const x = v.x, y = v.y, w = doc.w * v.zoom, hh = doc.h * v.zoom;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 18; g.fillStyle = '#fff';
    if (!doc.paper) {
      if (!checker) { checker = document.createElement('canvas'); checker.width = checker.height = 16; const cg = checker.getContext('2d'); cg.fillStyle = '#c8c8c8'; cg.fillRect(0, 0, 16, 16); cg.fillStyle = '#ffffff'; cg.fillRect(0, 0, 8, 8); cg.fillRect(8, 8, 8, 8); }
      g.fillStyle = g.createPattern(checker, 'repeat');
    }
    g.fillRect(x, y, w, hh);
    g.restore();
    g.imageSmoothingEnabled = v.zoom < 2;
    g.imageSmoothingQuality = 'high';
    g.drawImage(painter.comp, x, y, w, hh);
    // Brush outline under a mouse or pen.
    if (cursor && settings.get('cursor', true) && (tool === 'brush' || tool === 'eraser')) {
      const r = Math.max(1.5, brushState(curBrushId()).size * v.zoom / 2);
      g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(cursor.x, cursor.y, r, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(cursor.x, cursor.y, r + 1, 0, Math.PI * 2); g.stroke();
    }
    zoomPill.textContent = Math.round(v.zoom * 100) + '%';
  }
  let previewTimer = 0;
  function showCursorPreview() { cursor = { x: vw / 2, y: vh / 2 }; requestRender(); clearTimeout(previewTimer); previewTimer = setTimeout(() => { cursor = null; requestRender(); }, 700); }
  painter.onChange = () => requestRender();
  zoomPill.onclick = fit;
  const ro = new ResizeObserver(() => { const keep = vw; resize(); if (!keep) fit(); });
  ro.observe(host);
  const mq = matchMedia('(min-width: 1000px)');
  const onWide = () => { shell.classList.toggle('wide', mq.matches); if (!mq.matches && !dock.contains(panel)) { /* panel is in a sheet */ } fitSoon(); };
  mq.addEventListener('change', onWide); onWide();

  /* ---------- pointer input ---------- */
  const pointers = new Map();
  let mode = null, gesture = null, spaceDown = false, strokeId = null, prevTool = null, tapUndo = null;
  const local = e => { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const paintPt = e => { const l = local(e), p = toPainting(v, l.x, l.y); return { x: p.x, y: p.y, p: e.pointerType === 'pen' && settings.get('pressure', true) ? (e.pressure || 0.5) : 1 }; };
  const settingsFor = () => {
    const b = brushById(curBrushId()), st = brushState(curBrushId());
    return { brush: { ...b, smoothing: Math.min(0.9, (b.smoothing || 0) + settings.get('steady', 0)) }, size: st.size, opacity: st.opacity, color };
  };
  function startGesture() {
    const pts = [...pointers.values()];
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }, dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    gesture = { mid, dist, v: { ...v } };
  }
  view.addEventListener('pointerdown', e => {
    view.focus({ preventScroll: true });
    const l = local(e);
    pointers.set(e.pointerId, { ...l, type: e.pointerType, t: performance.now() });
    try { view.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
    if (pointers.size === 2 && [...pointers.values()].every(p => p.type === 'touch')) {
      // Two fingers: zoom / move. A stroke just started by the first finger is dropped.
      if (mode === 'paint') { painter.cancel(); }
      mode = 'gesture'; startGesture();
      tapUndo = { t: performance.now(), moved: false };
      return;
    }
    if (pointers.size > 1) return;
    if (e.button === 1 || spaceDown) { mode = 'pan'; gesture = { start: l, v: { ...v } }; view.style.cursor = 'grabbing'; return; }
    if (e.button > 0) return;
    let t = tool;
    if (e.altKey && (t === 'brush' || t === 'fill')) t = 'pick';
    if (t === 'pick') { mode = 'pick'; pickAt(e); return; }
    if (t === 'fill') { mode = 'fill'; return; }
    const lay = painter.layer();
    if (!lay.visible) { toast('This layer is hidden: show it (👁) to paint on it', { type: 'warn' }); return; }
    if (lay.locked) { toast('This layer is locked: unlock it in Layers to paint on it', { type: 'warn' }); return; }
    if (painter.begin(paintPt(e), settingsFor(), e.pointerType)) { mode = 'paint'; strokeId = e.pointerId; }
  });
  view.addEventListener('pointermove', e => {
    const l = local(e);
    if (e.pointerType !== 'touch') { cursor = l; requestRender(); }
    const pt = pointers.get(e.pointerId);
    if (!pt) return;
    pt.x = l.x; pt.y = l.y;
    if (mode === 'gesture' && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }, dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      if (Math.abs(dist - gesture.dist) > 8 || Math.hypot(mid.x - gesture.mid.x, mid.y - gesture.mid.y) > 8) tapUndo && (tapUndo.moved = true);
      const z = zoomAt(gesture.v, dist / gesture.dist, gesture.mid.x, gesture.mid.y);
      v = { zoom: z.zoom, x: z.x + (mid.x - gesture.mid.x), y: z.y + (mid.y - gesture.mid.y) };
      requestRender();
    } else if (mode === 'pan') {
      v = { ...gesture.v, x: gesture.v.x + l.x - gesture.start.x, y: gesture.v.y + l.y - gesture.start.y }; requestRender();
    } else if (mode === 'paint' && e.pointerId === strokeId) {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of (evs.length ? evs : [e])) painter.move(paintPt(ev));
    } else if (mode === 'pick') pickAt(e);
  });
  const endPointer = (e, cancelled) => {
    const had = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (!had) return;
    if (mode === 'gesture') {
      if (pointers.size === 0) {
        if (!cancelled && tapUndo && !tapUndo.moved && performance.now() - tapUndo.t < 300 && settings.get('tapUndo', true)) { const en = hist.undo(); if (en) toast('Undone: ' + en.label, { ms: 1200 }); }
        mode = null; gesture = null; tapUndo = null;
      }
      return;
    }
    if (mode === 'paint' && e.pointerId === strokeId) {
      strokeId = null; mode = null;
      if (cancelled) { painter.cancel(); return; }
      const en = painter.end();
      if (en) pixel(en);
      return;
    }
    if (mode === 'fill' && !cancelled) {
      const p = paintPt(e);
      if (p.x >= 0 && p.y >= 0 && p.x < doc.w && p.y < doc.h) {
        const lay = painter.layer();
        if (lay.locked || !lay.visible) toast(lay.locked ? 'This layer is locked' : 'This layer is hidden', { type: 'warn' });
        else { const en = painter.fill(p.x, p.y, color, { sampleAll: settings.get('fillAll', true), opacity: settings.get('fillOpacity', 1), tolerance: 40 }); if (en) { pixel(en); setColor(color); } }
      }
    }
    if (mode === 'pick') { setColor(color); if (prevTool) { setTool(prevTool); prevTool = null; } }
    if (mode === 'pan') view.style.cursor = '';
    mode = null;
  };
  view.addEventListener('pointerup', e => endPointer(e, false));
  view.addEventListener('pointercancel', e => endPointer(e, true));
  view.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { cursor = null; requestRender(); } });
  view.addEventListener('wheel', e => {
    e.preventDefault();
    const l = local(e);
    if (e.shiftKey && !e.ctrlKey) { v = { ...v, x: v.x - e.deltaY, y: v.y }; requestRender(); return; }
    v = zoomAt(v, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), l.x, l.y); requestRender();
  }, { passive: false });
  view.addEventListener('contextmenu', e => e.preventDefault());
  function pickAt(e) {
    const p = paintPt(e);
    const c = painter.pick(p.x, p.y, { sampleAll: true });
    if (c) { color = c; swatch.style.background = c; settings.set('color', c); }
  }

  /* ---------- history ---------- */
  hist.onChange = () => { undoBtn.disabled = !hist.canUndo; redoBtn.disabled = !hist.canRedo; };
  undoBtn.onclick = () => { const en = hist.undo(); if (en) toast('Undone: ' + en.label, { ms: 1200 }); };
  redoBtn.onclick = () => { const en = hist.redo(); if (en) toast('Redone: ' + en.label, { ms: 1200 }); };
  function pixel(entry) {
    hist.push({ label: entry.label, undo: () => { entry.undo(); afterChange(); }, redo: () => { entry.redo(); afterChange(); } });
    afterChange();
  }
  /** A change to the layer list or a layer's settings (with an optional pixel change done with it). */
  function structural(label, fn, px = null) {
    const snap = () => ({ layers: doc.layers.map(l => ({ ...l })), active: doc.active });
    const before = snap();
    fn();
    const after = snap();
    const apply = s => { doc.layers.splice(0, doc.layers.length, ...s.layers.map(l => ({ ...l }))); doc.active = s.active; painter.rebuild(); afterChange(); };
    hist.push({ label, undo: () => { apply(before); px && px.undo(); afterChange(); }, redo: () => { px && px.redo(); apply(after); } });
    painter.rebuild(); afterChange();
  }
  function setActive(id) { doc.active = id; painter.rebuild(); panel.update(); touch(); }
  function afterChange() { panel.update(); requestRender(); touch(); }

  /* ---------- saving ---------- */
  function touch() {
    dirty = true; doc.modified = Date.now(); saveState.textContent = '…';
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 1200);
  }
  function save() {
    clearTimeout(saveTimer);
    if (!dirty) return saving;
    dirty = false;
    saving = saving.then(async () => {
      try {
        // Only layers that changed are turned back into PNGs (that is the slow part for big paintings).
        const ids = [...painter.dirtyLayers]; painter.dirtyLayers.clear();
        for (const id of ids) { const l = doc.layers.find(x => x.id === id); if (l) l.data = painter.isEmpty(id) ? null : await painter.layerBlob(id); }
        const k = Math.min(1, 320 / Math.max(doc.w, doc.h));
        const thumb = await canvasToBlob(painter.flatten(k), 'image/jpeg', 0.82);
        await savePainting(doc, thumb);
        if (!dirty) saveState.textContent = '✓ Saved';
      } catch (e) { console.error(e); dirty = true; saveState.textContent = '⚠ Not saved'; toast('Could not save: ' + (e.message || e) + '. Your device may be out of space.', { type: 'error', ms: 7000 }); }
    });
    return saving;
  }
  const flush = () => save();

  /* ---------- menus ---------- */
  function paintingMenu() {
    menuSheet(doc.name, [
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename painting', value: doc.name }); if (n) { doc.name = n.slice(0, 60); nameEl.textContent = doc.name; touch(); } } },
      { icon: '🖼️', label: 'Add a picture as a new layer', hint: 'A photo, reference or sketch to paint over', action: importPicture },
      { icon: '📄', label: 'Paper', hint: doc.paper ? doc.paper : 'See-through', action: choosePaper },
      { icon: '🔍', label: 'Fit to screen', action: fit },
      { icon: '❓', label: 'How to use', action: openHowTo },
      { separator: true },
      { icon: '🗑️', label: 'Delete this painting', danger: true, action: async () => {
        if (!(await confirmSheet({ title: `Delete "${doc.name}"?`, message: 'It is removed from this device with all its layers. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
        clearTimeout(saveTimer); dirty = false; await saving; await deletePainting(doc.id); onHome();
      } },
    ]);
  }
  function choosePaper() {
    const s = sheet({ title: 'Paper' });
    s.body.append(h('div', { class: 'paper-row' }, ...[...PAPERS, null].map(c => h('button', { class: 'paper-sw' + (c === null ? ' clear' : ''), 'aria-checked': String(c === doc.paper), role: 'radio', 'aria-label': c === null ? 'See-through (no paper)' : 'Paper ' + c, style: c ? { background: c } : null,
      onclick: () => { s.close(); const old = doc.paper; doc.paper = c; painter.rebuild(); requestRender(); touch(); hist.push({ label: 'Paper', undo: () => { doc.paper = old; painter.rebuild(); afterChange(); }, redo: () => { doc.paper = c; painter.rebuild(); afterChange(); } }); } }))),
      h('p', { class: 'hint' }, 'The paper sits under every layer. See-through paper exports as a PNG with a transparent background.'));
  }
  async function importPicture() {
    const [f] = await pickFiles({ accept: 'image/*' });
    if (!f) return;
    let img;
    try { img = await createImageBitmap(f); } catch (e) { toast(`${f.name}: this browser can't read that picture`, { type: 'error' }); return; }
    if (doc.layers.length >= maxLayersFor(doc.w, doc.h)) { toast('No room for another layer: merge or delete one first', { type: 'warn' }); return; }
    const l = newLayer(f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Picture');
    const i = doc.layers.findIndex(x => x.id === doc.active) + 1;
    // Draw the picture first (on the new layer's canvas), then add the layer as one undo step.
    const c = painter.canvasOf(l.id), g = c.getContext('2d');
    const k = Math.min(1, doc.w / img.width, doc.h / img.height), w = img.width * k, hh = img.height * k;
    g.imageSmoothingQuality = 'high'; g.drawImage(img, (doc.w - w) / 2, (doc.h - hh) / 2, w, hh);
    painter.dirtyLayers.add(l.id);
    structural('Add picture', () => { doc.layers.splice(i, 0, l); doc.active = l.id; });
    toast('Picture added on its own layer: lower its opacity to paint over it', { ms: 4000 });
  }

  /* ---------- keys ---------- */
  function onKey(e) {
    if (destroyed || document.querySelector('.ts-overlay')) return;
    const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range';
    const mod = e.ctrlKey || e.metaKey;
    if (inField) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redoBtn : undoBtn).click(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redoBtn.click(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); flush(); return; }
    if (mod || e.altKey) return;
    if (e.key === ' ') { e.preventDefault(); if (!spaceDown) { spaceDown = true; view.style.cursor = 'grab'; } return; }
    const k = e.key.toLowerCase();
    if (k === 'b') setTool('brush'); else if (k === 'e') setTool('eraser'); else if (k === 'g') setTool('fill');
    else if (k === 'i') setTool('pick');
    else if (e.key === '[' || e.key === ']') {
      const st = brushState(curBrushId()), f = e.key === ']' ? 1.15 : 1 / 1.15;
      saveBrush(curBrushId(), { size: Math.max(SIZE_MIN, Math.min(SIZE_MAX, Math.round(st.size * f * 10) / 10)) }); syncSliders(); showCursorPreview();
    } else if (e.key === '0') fit();
    else if (e.key === '+' || e.key === '=') { v = zoomAt(v, 1.25, vw / 2, vh / 2); requestRender(); }
    else if (e.key === '-') { v = zoomAt(v, 0.8, vw / 2, vh / 2); requestRender(); }
    else return;
    e.preventDefault();
  }
  const onKeyUp = e => { if (e.key === ' ') { spaceDown = false; view.style.cursor = ''; setTool(tool); } };
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKeyUp);
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flush);

  setColor(color, false);
  setTool(tool);
  resize(); fit();

  return {
    doc, painter, history: hist, settings,
    get tool() { return tool; }, get view() { return { ...v }; }, get color() { return color; },
    setTool, setColor, save: flush, fit,
    destroy() {
      destroyed = true; ro.disconnect(); mq.removeEventListener('change', onWide);
      document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush);
    },
  };
}
