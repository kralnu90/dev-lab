// The painting screen: the canvas view (zoom, pan, pinch, turn, flip), tools (brush, eraser, select, fill &
// shapes, eyedropper), the options bar, size and opacity sliders, colour, layers, undo/redo and autosave.
import { h, toast, menuSheet, promptSheet, confirmSheet, sheet, pickFiles, segmented, row, toggle } from '../../tileset-creator/js/ui.js';
import { History } from '../../tileset-creator/js/history.js';
import { savePainting, deletePainting } from './storage.js';
import { BRUSHES, brushById, brushWith, SIZE_MIN, SIZE_MAX, PAPERS, SYMMETRY, fitView, zoomAt, toPainting, toScreen, gestureView, rotateAt, flipAt,
  addRecent, newLayer, newPainting, maxLayersFor, snapShape, shapePoints, transformCorners } from './model.js';
import { GUIDES, guideLines, thumbFrames } from './formats.js';
import { pickFromLab, placement } from './lab-io.js';
import { TimelapseRecorder, openTimelapse } from './timelapse.js';
import { Painter } from './painter.js';
import { openColor } from './color.js';
import { layersPanel } from './layers.js';
import { openExport, canvasToBlob } from './export.js';
import { openHowTo } from './menus.js';
import { openBrushSettings, openAdjust, ReferencePanel } from './extras.js';

const decode = blob => createImageBitmap(blob).catch(() => null);
const SHAPE_MODES = [
  { id: 'bucket', icon: '🪣', label: 'Bucket' }, { id: 'gradient', icon: '🌈', label: 'Gradient' },
  { id: 'line', icon: '／', label: 'Line' }, { id: 'rect', icon: '▭', label: 'Rectangle' }, { id: 'ellipse', icon: '◯', label: 'Ellipse' },
];
let clipboard = null; // { canvas, box } – shared between paintings while the app is open

export async function openEditor(root, doc, { onHome, onOpen, settings }) {
  const painter = new Painter(doc);
  await painter.load(decode);
  const hist = new History(80);
  const rec = new TimelapseRecorder(painter, doc, settings);
  let grey = false, squint = false, guide = settings.get('guide', 'off');
  let destroyed = false, saveTimer = 0, saving = Promise.resolve(), dirty = false;
  let tool = settings.get('tool', 'brush');               // brush | eraser | select | shape | pick
  if (tool === 'fill') tool = 'shape';                    // part 1's bucket now lives under Fill & shapes
  let brushId = settings.get('brush', 'pencil'), eraserId = settings.get('eraser', 'eraser');
  let color = settings.get('color', '#1b1b1f'), recent = settings.get('recent', []);
  let selMode = settings.get('selMode', 'rect'), shapeMode = settings.get('shapeMode', 'bucket');
  let shapeFill = settings.get('shapeFill', false), snap = settings.get('snap', false), gradKind = settings.get('gradKind', 'linear');
  painter.symmetry = settings.get('symmetry', 'off');
  const brushState = id => { const b = brushById(id), st = settings.get('b:' + id, null); return { size: st?.size ?? b.size, opacity: st?.opacity ?? 1 }; };
  const shapeState = () => ({ size: settings.get('shapeSize', 8), opacity: settings.get('shapeOpacity', 1) });
  const curBrushId = () => (tool === 'eraser' ? eraserId : brushId);

  /* ---------- layout ---------- */
  const view = h('canvas', { class: 'art-view', tabindex: 0, 'aria-label': 'Painting. Draw with the mouse, a finger or a pen.' });
  const host = h('div', { class: 'art-host' }, view);
  const zoomPill = h('button', { class: 'zoom-pill art-zoom', 'aria-label': 'Fit the painting to the screen', title: 'Fit (0)' }, '100%');
  const rotPill = h('button', { class: 'zoom-pill art-zoom hidden', 'aria-label': 'Straighten the view', title: 'Straighten' }, '');
  const flipPill = h('button', { class: 'zoom-pill art-zoom hidden', 'aria-label': 'Unflip the view', title: 'The view is mirrored: tap to unflip' }, '⇋ Flipped');
  const symPill = h('button', { class: 'zoom-pill art-zoom hidden', 'aria-label': 'Symmetry settings', title: 'Symmetry' }, '');
  const checkPill = h('button', { class: 'zoom-pill art-zoom hidden', 'aria-label': 'Turn the check off', title: 'Back to full colour' }, '');
  host.append(h('div', { class: 'map-hud art-hud' }, zoomPill, rotPill, flipPill, symPill, checkPill));
  const saveState = h('span', { class: 'save-state', 'aria-live': 'polite' });
  const undoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', disabled: true }, '↶');
  const redoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', disabled: true }, '↷');
  const nameEl = h('span', { class: 'pname' }, doc.name);
  const subEl = h('span', { class: 'plevel' }, '');
  const sizeIn = h('input', { type: 'range', class: 'slider', min: 0, max: 1000, step: 1, 'aria-label': 'Brush size' });
  const sizeVal = h('span', { class: 'val' });
  const opIn = h('input', { type: 'range', class: 'slider', min: 1, max: 100, step: 1, 'aria-label': 'Brush opacity' });
  const opVal = h('span', { class: 'val' });
  const quick = h('div', { class: 'quick-bar' }, h('label', { class: 'qb' }, h('span', {}, 'Size'), sizeIn, sizeVal), h('label', { class: 'qb' }, h('span', {}, 'Opacity'), opIn, opVal));
  const opts = h('div', { class: 'opts art-opts' });
  const toolBtn = (id, icon, label) => h('button', { class: 'tool', dataset: { tool: id }, 'aria-label': label, 'aria-pressed': 'false' }, h('span', { class: 'ti' }, icon), h('span', { class: 'tl' }, label));
  const brushTool = toolBtn('brush', '🖌️', 'Brush'), eraserTool = toolBtn('eraser', '🧽', 'Eraser'), selectTool = toolBtn('select', '⬚', 'Select'), shapeTool = toolBtn('shape', '🪣', 'Fill & shapes');
  const swatch = h('span', { class: 'color-dot' });
  const colorTool = h('button', { class: 'tool', 'aria-label': 'Colour', title: 'Colour (hold on the painting to pick one)' }, h('span', { class: 'ti' }, swatch), h('span', { class: 'tl' }, 'Colour'));
  const layersTool = h('button', { class: 'tool layers-tool', 'aria-label': 'Layers', title: 'Layers' }, h('span', { class: 'ti' }, '📚'), h('span', { class: 'tl' }, 'Layers'));
  const ed = { doc, painter, structural, pixel, touch, redraw: () => requestRender(), refresh: () => panel.update(), setActive, importPicture };
  const panel = layersPanel(ed);
  const dock = h('aside', { class: 'art-dock' }, panel);
  const shell = h('div', { class: 'editor art-editor' },
    h('header', { class: 'ts-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Home', title: 'Home', onclick: async () => { finishFloating(); await flush(); onHome(); } }, '←'),
      h('button', { class: 'proj-btn', 'aria-label': 'Painting menu', onclick: () => paintingMenu() }, h('span', { class: 'pnames' }, nameEl, subEl), h('span', { class: 'caret' }, '▾')),
      saveState,
      h('div', { class: 'top-right' }, undoBtn, redoBtn,
        h('button', { class: 'icon-btn export-btn', 'aria-label': 'Export', title: 'Export', onclick: () => { finishFloating(); openExport(painter, doc, settings, { onFlush: flush }); } }, '⤓', h('span', { class: 'lbl' }, ' Export')))),
    h('div', { class: 'ed-body' }, host, dock),
    h('div', { class: 'ed-bottom' }, opts, quick,
      h('div', { class: 'toolbar' }, brushTool, eraserTool, selectTool, shapeTool, colorTool, layersTool)));
  root.replaceChildren(shell);

  /* ---------- size / opacity sliders (size on a curve: fine control for small brushes) ---------- */
  const toSlider = s => Math.round(1000 * Math.pow((s - SIZE_MIN) / (SIZE_MAX - SIZE_MIN), 1 / 3));
  const fromSlider = v => Math.max(SIZE_MIN, Math.round((SIZE_MIN + (SIZE_MAX - SIZE_MIN) * Math.pow(v / 1000, 3)) * 10) / 10);
  const sizeNow = () => (tool === 'shape' ? shapeState() : brushState(curBrushId()));
  function syncSliders() {
    quick.classList.toggle('hidden', tool === 'select' || tool === 'pick');
    const st = sizeNow();
    const showSize = tool !== 'shape' || ['line', 'rect', 'ellipse'].includes(shapeMode);
    sizeIn.disabled = !showSize || (tool === 'shape' && shapeFill && shapeMode !== 'line');
    sizeIn.value = toSlider(st.size); sizeVal.textContent = Math.round(st.size) + ' px';
    opIn.value = Math.round(st.opacity * 100); opVal.textContent = Math.round(st.opacity * 100) + '%';
  }
  const saveBrush = (id, patch) => settings.set('b:' + id, { ...brushState(id), ...patch });
  sizeIn.oninput = () => {
    const v = fromSlider(+sizeIn.value);
    if (tool === 'shape') settings.set('shapeSize', v); else saveBrush(curBrushId(), { size: v });
    sizeVal.textContent = Math.round(v) + ' px'; showCursorPreview();
  };
  opIn.oninput = () => {
    const v = +opIn.value / 100;
    if (tool === 'shape') settings.set('shapeOpacity', v); else saveBrush(curBrushId(), { opacity: v });
    opVal.textContent = opIn.value + '%';
  };

  /* ---------- tools ---------- */
  function setTool(t) {
    if (t !== tool) finishFloating();
    tool = t; if (t !== 'pick') settings.set('tool', t);
    [brushTool, eraserTool, selectTool, shapeTool].forEach(b => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const b = brushById(brushId), e = brushById(eraserId), sm = SHAPE_MODES.find(m => m.id === shapeMode);
    brushTool.querySelector('.ti').textContent = b.icon; brushTool.querySelector('.tl').textContent = b.label;
    eraserTool.querySelector('.ti').textContent = e.icon;
    shapeTool.querySelector('.ti').textContent = sm.icon;
    subEl.textContent = { brush: b.label, eraser: e.label, select: selMode === 'rect' ? 'Select (rectangle)' : 'Select (lasso)', shape: sm.label, pick: 'Eyedropper' }[t];
    view.style.cursor = t === 'pick' ? 'copy' : t === 'shape' && shapeMode === 'bucket' ? 'cell' : 'crosshair';
    syncSliders(); renderOpts(); requestRender();
  }
  brushTool.onclick = () => (tool === 'brush' ? chooseBrush(false) : setTool('brush'));
  eraserTool.onclick = () => (tool === 'eraser' ? chooseBrush(true) : setTool('eraser'));
  selectTool.onclick = () => setTool('select');
  shapeTool.onclick = () => setTool('shape');
  colorTool.onclick = () => {
    const s = openColor(color, { recent, onChange: c => setColor(c, false) });
    s.body.prepend(h('button', { class: 'btn ghost wide pick-btn', onclick: () => { s.close(); prevTool = tool === 'pick' ? prevTool : tool; setTool('pick'); toast('Tap the painting to pick a colour', { ms: 2500 }); } }, '💧 Pick a colour from the painting'));
  };
  layersTool.onclick = () => {
    if (shell.classList.contains('wide')) { dock.classList.toggle('hidden'); fitSoon(); return; }
    const s = sheet({ title: 'Layers', className: 'layers-sheet', onClose: () => { s.body.replaceChildren(); dock.append(panel); } });
    s.body.append(panel); panel.update();
  };
  function chooseBrush(erasers) {
    const s = sheet({ title: erasers ? 'Eraser' : 'Brushes' });
    const list = BRUSHES.filter(b => !!b.erase === erasers);
    const cur = erasers ? eraserId : brushId;
    s.body.append(h('div', { class: 'grid brush-grid' }, ...list.map(b => {
      const on = b.id === cur;
      return h('button', { class: 'tile' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { s.close(); if (erasers) { eraserId = b.id; settings.set('eraser', b.id); } else { brushId = b.id; settings.set('brush', b.id); } setTool(erasers ? 'eraser' : 'brush'); } },
        h('span', { class: 'ico' }, b.icon), h('span', { class: 'lbl' }, b.label), h('span', { class: 'sub' }, brushHint(b)), brushPreview(brushWith(b.id, settings.get('bo:' + b.id, {}))));
    })),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => { s.close(); openBrushSettings(cur, settings, { makePreview: brushPreview }); } }, `⚙️ ${brushById(cur).label} settings`)),
    h('p', { class: 'hint' }, 'Each brush remembers its own size, opacity and settings.'));
  }
  const brushHint = b => ({ pencil: 'Grainy, light lines', ink: 'Smooth, tapered lines', marker: 'Flat, see-through', paint: 'Builds up as you go over', airbrush: 'Soft spray', charcoal: 'Rough, textured', calligraphy: 'Flat nib, thick and thin', smudge: 'Blends and drags paint', eraser: 'Clean edges', 'soft-eraser': 'Fades things out' }[b.id] || '');
  function brushPreview(b) {
    const c = h('canvas', { class: 'brush-prev', width: 160, height: 40 });
    const tmp = new Painter({ w: 160, h: 40, paper: null, layers: [{ id: 'p', visible: true, opacity: 1, blend: 'source-over' }], active: 'p' });
    const g = tmp.canvasOf('p').getContext('2d');
    if (b.smudge) { const gr = g.createLinearGradient(0, 0, 160, 0); gr.addColorStop(0, '#d9475a'); gr.addColorStop(0.5, '#ffd23f'); gr.addColorStop(1, '#2f8fd3'); g.fillStyle = gr; g.fillRect(0, 8, 160, 24); }
    tmp.begin({ x: 10, y: 28, p: 0.2 }, { brush: { ...b, smoothing: 0 }, size: Math.min(b.smudge ? 20 : 14, b.size), opacity: 1, color: b.erase ? '#000' : '#eceef6' }, 'pen');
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

  /* ---------- options bar ---------- */
  const chip = (label, on, fn, extra = {}) => h('button', { class: 'opt' + (on ? ' on' : ''), 'aria-pressed': on == null ? null : String(!!on), onclick: fn, ...extra }, label);
  function renderOpts() {
    const items = [];
    if (painter.floating) {
      items.push(h('span', { class: 'opt-hint' }, 'Drag to move · corners to resize · ⟳ to turn'),
        chip('⇋ Flip', null, () => setFloat({ sx: -painter.floating.t.sx }), { 'aria-label': 'Flip left–right' }),
        chip('⇅ Flip', null, () => setFloat({ sy: -painter.floating.t.sy }), { 'aria-label': 'Flip upside down' }),
        chip('⟳ 90°', null, () => setFloat({ rot: painter.floating.t.rot + Math.PI / 2 }), { 'aria-label': 'Turn 90 degrees' }),
        chip('✕ Cancel', null, cancelFloating), chip('✓ Done', null, finishFloating, { class: 'opt done' }));
    } else if (tool === 'select') {
      items.push(chip('▭ Rectangle', selMode === 'rect', () => { selMode = 'rect'; settings.set('selMode', 'rect'); setTool('select'); }),
        chip('➰ Lasso', selMode === 'lasso', () => { selMode = 'lasso'; settings.set('selMode', 'lasso'); setTool('select'); }));
      if (painter.sel) items.push(chip('✥ Transform', null, startTransform), chip('⧉ Copy', null, copy), chip('✂ Cut', null, cut), chip('🗑 Delete', null, clearSel), chip('⇄ Invert', null, () => { painter.invertSelection(); renderOpts(); requestRender(); }), chip('✕ Deselect', null, deselect));
      else items.push(chip('All', null, () => { painter.selectAll(); renderOpts(); requestRender(); }, { 'aria-label': 'Select all' }), chip('✥ Move layer', null, startTransform));
      if (clipboard) items.push(chip('📋 Paste', null, paste));
    } else if (tool === 'shape') {
      for (const m of SHAPE_MODES) items.push(chip(`${m.icon} ${m.label}`, shapeMode === m.id, () => { shapeMode = m.id; settings.set('shapeMode', m.id); setTool('shape'); }));
      if (['rect', 'ellipse'].includes(shapeMode)) items.push(chip(shapeFill ? '■ Filled' : '□ Outline', shapeFill, () => { shapeFill = !shapeFill; settings.set('shapeFill', shapeFill); syncSliders(); renderOpts(); }));
      if (['line', 'rect', 'ellipse'].includes(shapeMode)) items.push(chip('🧲 Snap', snap, () => { snap = !snap; settings.set('snap', snap); renderOpts(); }, { title: 'Straight angles, squares and circles (or hold Shift)' }));
      if (shapeMode === 'gradient') items.push(chip('Linear', gradKind === 'linear', () => { gradKind = 'linear'; settings.set('gradKind', gradKind); renderOpts(); }), chip('Radial', gradKind === 'radial', () => { gradKind = 'radial'; settings.set('gradKind', gradKind); renderOpts(); }), h('span', { class: 'opt-hint' }, 'Drag: colour → see-through'));
    } else if (painter.sel && (tool === 'brush' || tool === 'eraser')) {
      items.push(h('span', { class: 'opt-hint' }, 'Painting stays inside the selection'), chip('✕ Deselect', null, deselect));
    }
    opts.replaceChildren(...items);
  }

  /* ---------- view ---------- */
  let vw = 0, vh = 0, dpr = 1, v = { zoom: 1, x: 0, y: 0, rot: 0, flip: false, w: doc.w }, renderQueued = false, cursor = null, ants = 0;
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
  /** Put g into painting coordinates. */
  const toPaintSpace = g => { g.translate(v.x, v.y); g.rotate(v.rot); g.scale(v.zoom, v.zoom); if (v.flip) { g.translate(doc.w, 0); g.scale(-1, 1); } };
  let checker = null;
  function render() {
    renderQueued = false;
    if (destroyed) return;
    const g = vg;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#26283a'; g.fillRect(0, 0, vw, vh);
    g.save(); toPaintSpace(g);
    g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 18 * v.zoom; g.fillStyle = '#fff';
    if (!doc.paper) {
      if (!checker) { checker = document.createElement('canvas'); checker.width = checker.height = 16; const cg = checker.getContext('2d'); cg.fillStyle = '#c8c8c8'; cg.fillRect(0, 0, 16, 16); cg.fillStyle = '#ffffff'; cg.fillRect(0, 0, 8, 8); cg.fillRect(8, 8, 8, 8); }
      g.fillStyle = g.createPattern(checker, 'repeat');
    }
    g.fillRect(0, 0, doc.w, doc.h); g.restore();
    g.imageSmoothingEnabled = v.zoom < 2; g.imageSmoothingQuality = 'high';
    g.drawImage(painter.comp, 0, 0);
    const px = 1 / v.zoom; // one screen pixel in painting units
    // Thumbnail sheet boxes and composition guides (only on screen: never in the painting or exports).
    if (doc.thumbs) {
      g.save(); g.lineWidth = 1.5 * px; g.font = `bold ${Math.round(14 * px * 10) / 10}px system-ui, sans-serif`; g.textBaseline = 'top';
      for (const b of thumbFrames(doc.w, doc.h, doc.thumbs.cols, doc.thumbs.rows)) {
        g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeRect(b.x - px, b.y - px, b.w + 2 * px, b.h + 2 * px);
        g.strokeStyle = 'rgba(40,40,60,.75)'; g.strokeRect(b.x, b.y, b.w, b.h);
        g.fillStyle = 'rgba(124,92,255,.9)'; g.fillText(String(b.n), b.x + 5 * px, b.y + 4 * px);
      }
      g.restore();
    }
    if (guide !== 'off') {
      g.save(); g.lineWidth = px; g.setLineDash([8 * px, 5 * px]); g.strokeStyle = 'rgba(255,160,40,.9)'; g.beginPath();
      for (const l of guideLines(guide, doc.w, doc.h)) { g.moveTo(l.x1, l.y1); g.lineTo(l.x2, l.y2); }
      g.stroke(); g.restore();
    }
    // Symmetry guides.
    if (painter.symmetry !== 'off' && (tool === 'brush' || tool === 'eraser' || tool === 'shape')) {
      g.save(); g.setLineDash([6 * px, 6 * px]); g.lineWidth = px; g.strokeStyle = 'rgba(124,92,255,.8)'; g.beginPath();
      if (painter.symmetry !== 'horizontal') { g.moveTo(doc.w / 2, 0); g.lineTo(doc.w / 2, doc.h); }
      if (painter.symmetry !== 'vertical') { g.moveTo(0, doc.h / 2); g.lineTo(doc.w, doc.h / 2); }
      g.stroke(); g.restore();
    }
    // Selection: marching ants.
    const antsPath = polys => { g.beginPath(); for (const poly of polys) { poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); } };
    if (painter.sel && !painter.floating) {
      g.save(); antsPath(painter.sel.polys); g.lineWidth = px; g.setLineDash([5 * px, 5 * px]);
      g.strokeStyle = '#000'; g.lineDashOffset = -ants * px; g.stroke(); g.strokeStyle = '#fff'; g.lineDashOffset = -ants * px + 5 * px; g.stroke(); g.restore();
    }
    if (selDraft) { g.save(); antsPath([selDraft]); g.lineWidth = 1.5 * px; g.setLineDash([4 * px, 4 * px]); g.strokeStyle = '#7c5cff'; g.stroke(); g.restore(); }
    // Transform box and handles.
    if (painter.floating) {
      const c = transformCorners(painter.floating.box, painter.floating.t);
      g.save(); g.lineWidth = 1.5 * px; g.strokeStyle = '#7c5cff'; g.setLineDash([]); antsPath([c]); g.stroke();
      const rh = rotHandle(c);
      g.beginPath(); g.moveTo((c[0].x + c[1].x) / 2, (c[0].y + c[1].y) / 2); g.lineTo(rh.x, rh.y); g.stroke();
      g.fillStyle = '#fff';
      for (const p of c) { g.beginPath(); g.arc(p.x, p.y, 7 * px, 0, Math.PI * 2); g.fill(); g.stroke(); }
      g.fillStyle = '#7c5cff'; g.beginPath(); g.arc(rh.x, rh.y, 8 * px, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    g.restore();
    // Brush outline under a mouse or pen (screen space).
    if (cursor && settings.get('cursor', true) && (tool === 'brush' || tool === 'eraser' || (tool === 'shape' && ['line', 'rect', 'ellipse'].includes(shapeMode) && !shapeFill))) {
      const r = Math.max(1.5, sizeNow().size * v.zoom / 2);
      g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(cursor.x, cursor.y, r, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(cursor.x, cursor.y, r + 1, 0, Math.PI * 2); g.stroke();
    }
    zoomPill.textContent = Math.round(v.zoom * 100) + '%';
    const deg = Math.round(v.rot * 180 / Math.PI);
    rotPill.classList.toggle('hidden', !deg); rotPill.textContent = `⟳ ${deg}°`;
    flipPill.classList.toggle('hidden', !v.flip);
    symPill.classList.toggle('hidden', painter.symmetry === 'off'); symPill.textContent = '🪞 ' + SYMMETRY.find(s => s.id === painter.symmetry).label;
    checkPill.classList.toggle('hidden', !grey && !squint); checkPill.textContent = [grey && '◐ Greyscale', squint && '◌ Squint'].filter(Boolean).join(' · ');
  }
  function setChecks(gr, sq) {
    grey = gr; squint = sq;
    view.style.filter = [grey && 'grayscale(1)', squint && 'blur(4px)'].filter(Boolean).join(' ');
    requestRender();
  }
  checkPill.onclick = () => setChecks(false, false);
  // Marching ants move while something is selected.
  const antsTimer = setInterval(() => { if (painter.sel && !painter.floating && !document.hidden) { ants = (ants + 1) % 10; requestRender(); } }, 120);
  /** The rotate handle: a little above the middle of the top edge (in painting units). */
  const rotHandle = c => { const mx = (c[0].x + c[1].x) / 2, my = (c[0].y + c[1].y) / 2, dx = c[0].x - c[3].x, dy = c[0].y - c[3].y, L = Math.hypot(dx, dy) || 1; /* outwards from the top edge */ const d = 34 / v.zoom; return { x: mx + dx / L * d, y: my + dy / L * d }; };
  let previewTimer = 0;
  function showCursorPreview() { cursor = { x: vw / 2, y: vh / 2 }; requestRender(); clearTimeout(previewTimer); previewTimer = setTimeout(() => { cursor = null; requestRender(); }, 700); }
  painter.onChange = () => requestRender();
  zoomPill.onclick = fit;
  rotPill.onclick = () => { v = rotateAt(v, -v.rot, vw / 2, vh / 2); requestRender(); };
  flipPill.onclick = () => { v = flipAt(v, vw / 2, vh / 2); requestRender(); };
  symPill.onclick = () => chooseSymmetry();
  const ro = new ResizeObserver(() => { const keep = vw; resize(); if (!keep) fit(); });
  ro.observe(host);
  const mq = matchMedia('(min-width: 1000px)');
  const onWide = () => { shell.classList.toggle('wide', mq.matches); fitSoon(); };
  mq.addEventListener('change', onWide); onWide();

  /* ---------- pointer input ---------- */
  const pointers = new Map();
  let mode = null, gesture = null, spaceDown = false, strokeId = null, prevTool = null, tapUndo = null, holdTimer = 0, downAt = null;
  let selDraft = null, shapeStart = null, tf = null;
  const local = e => { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const paintPt = e => { const l = local(e), p = toPainting(v, l.x, l.y); return { x: p.x, y: p.y, p: e.pointerType === 'pen' && settings.get('pressure', true) ? (e.pressure || 0.5) : 1 }; };
  const settingsFor = () => {
    const b = brushWith(curBrushId(), settings.get('bo:' + curBrushId(), {})), st = brushState(curBrushId());
    return { brush: { ...b, smoothing: Math.min(0.9, (b.smoothing || 0) + settings.get('steady', 0)) }, size: st.size, opacity: st.opacity, color };
  };
  const twoFingers = () => { const pts = [...pointers.values()]; return { mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }, dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, ang: Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) }; };
  const insideSel = p => { if (!painter.sel) return false; const x = Math.floor(p.x), y = Math.floor(p.y); if (x < 0 || y < 0 || x >= doc.w || y >= doc.h) return false; return painter.sel.mask.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data[3] > 0; };
  /** What a pointer hits on the transform box (screen space): 'rotate', 'corner' with index, 'inside' or null. */
  function hitTransform(l) {
    const c = transformCorners(painter.floating.box, painter.floating.t).map(p => toScreen(v, p.x, p.y));
    const rh = toScreen(v, ...Object.values(rotHandle(transformCorners(painter.floating.box, painter.floating.t))));
    if (Math.hypot(l.x - rh.x, l.y - rh.y) < 22) return { kind: 'rotate' };
    for (let i = 0; i < 4; i++) if (Math.hypot(l.x - c[i].x, l.y - c[i].y) < 22) return { kind: 'corner', i };
    // inside the (turned) quad?
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++) if ((c[i].y > l.y) !== (c[j].y > l.y) && l.x < (c[j].x - c[i].x) * (l.y - c[i].y) / (c[j].y - c[i].y) + c[i].x) inside = !inside;
    return inside ? { kind: 'inside' } : null;
  }

  view.addEventListener('pointerdown', e => {
    view.focus({ preventScroll: true });
    const l = local(e);
    pointers.set(e.pointerId, { ...l, type: e.pointerType, t: performance.now() });
    try { view.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
    if (pointers.size === 2 && [...pointers.values()].every(p => p.type === 'touch')) {
      // Two fingers: zoom / move / turn. A stroke just started by the first finger is dropped.
      clearTimeout(holdTimer);
      if (mode === 'paint') painter.cancel();
      if (mode === 'shape') painter.cancel();
      selDraft = null; shapeStart = null;
      mode = 'gesture'; const f = twoFingers(); gesture = { ...f, v: { ...v } };
      tapUndo = { t: performance.now(), moved: false };
      return;
    }
    if (pointers.size > 1) return;
    if (e.button === 1 || spaceDown) { mode = 'pan'; gesture = { start: l, v: { ...v } }; view.style.cursor = 'grabbing'; return; }
    if (e.button > 0) return;
    const p = paintPt(e);
    downAt = { ...l, t: performance.now() };
    // Moving / scaling / turning lifted pixels.
    if (painter.floating) {
      const hit = hitTransform(l);
      if (!hit) { finishFloating(); return; }
      const f = painter.floating, b = f.box, c = { x: b.x + b.w / 2 + f.t.dx, y: b.y + b.h / 2 + f.t.dy };
      tf = { hit, start: p, t0: { ...f.t }, c, d0: Math.hypot(p.x - c.x, p.y - c.y) || 1, a0: Math.atan2(p.y - c.y, p.x - c.x) };
      mode = 'transform'; return;
    }
    let t = tool;
    if (e.altKey && (t === 'brush' || t === 'shape')) t = 'pick';
    if (t === 'pick') { mode = 'pick'; pickAt(e); return; }
    if (t === 'select') {
      // Dragging inside a selection moves it (a tap without moving clears it, like a tap anywhere else).
      if (insideSel(p)) { mode = 'maybeMove'; shapeStart = p; return; }
      mode = 'select'; selDraft = selMode === 'rect' ? [p, p, p, p] : [p]; shapeStart = p; return;
    }
    const lay = painter.layer();
    if (t !== 'pick' && !lay.visible) { toast('This layer is hidden: show it (👁) to paint on it', { type: 'warn' }); return; }
    if (t !== 'pick' && lay.locked) { toast('This layer is locked: unlock it in Layers to paint on it', { type: 'warn' }); return; }
    if (t === 'shape') {
      if (shapeMode === 'bucket') { mode = 'fill'; return; }
      const st = shapeState();
      if (painter.beginBuffer(st.opacity, { label: SHAPE_MODES.find(m => m.id === shapeMode).label })) { mode = 'shape'; shapeStart = p; }
      return;
    }
    if (painter.begin(p, settingsFor(), e.pointerType)) {
      mode = 'paint'; strokeId = e.pointerId;
      // Touch and hold (without moving) picks a colour instead.
      if (e.pointerType !== 'mouse') holdTimer = setTimeout(() => {
        if (mode === 'paint' && downAt && pointers.size === 1) { painter.cancel(); mode = 'pick'; prevTool = null; pickAt(e, local(e)); navigator.vibrate && navigator.vibrate(10); toast('Picked a colour', { ms: 1000 }); }
      }, 480);
    }
  });
  view.addEventListener('pointermove', e => {
    const l = local(e);
    if (e.pointerType !== 'touch') { cursor = l; requestRender(); }
    const pt = pointers.get(e.pointerId);
    if (!pt) return;
    pt.x = l.x; pt.y = l.y;
    if (downAt && Math.hypot(l.x - downAt.x, l.y - downAt.y) > 8) { clearTimeout(holdTimer); }
    if (mode === 'gesture' && pointers.size >= 2) {
      const f = twoFingers();
      if (Math.abs(f.dist - gesture.dist) > 8 || Math.hypot(f.mid.x - gesture.mid.x, f.mid.y - gesture.mid.y) > 8 || Math.abs(f.ang - gesture.ang) > 0.08) tapUndo && (tapUndo.moved = true);
      let da = f.ang - gesture.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      v = gestureView(gesture.v, gesture.mid, f.mid, f.dist / gesture.dist, settings.get('rotate', true) && Math.abs(da) > 0.12 ? da : 0);
      requestRender();
    } else if (mode === 'pan') {
      v = { ...gesture.v, x: gesture.v.x + l.x - gesture.start.x, y: gesture.v.y + l.y - gesture.start.y }; requestRender();
    } else if (mode === 'paint' && e.pointerId === strokeId) {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of (evs.length ? evs : [e])) painter.move(paintPt(ev));
    } else if (mode === 'pick') pickAt(e);
    else if (mode === 'select') {
      const p = paintPt(e);
      if (selMode === 'rect') { const a = shapeStart, b = e.shiftKey ? snapShape('rect', a, p) : p; selDraft = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]; }
      else { const last = selDraft[selDraft.length - 1]; if (Math.hypot(p.x - last.x, p.y - last.y) * v.zoom > 3) selDraft.push(p); }
      requestRender();
    } else if (mode === 'shape') drawShape(shapeStart, paintPt(e), e.shiftKey);
    else if (mode === 'transform') dragTransform(paintPt(e), e.shiftKey);
    else if (mode === 'maybeMove' && downAt && Math.hypot(l.x - downAt.x, l.y - downAt.y) > 4) {
      if (startTransform()) { const f = painter.floating; tf = { hit: { kind: 'inside' }, start: shapeStart, t0: { ...f.t } }; mode = 'transform'; dragTransform(paintPt(e)); }
      else mode = null;
    }
  });
  const endPointer = (e, cancelled) => {
    const had = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    clearTimeout(holdTimer);
    if (!had) return;
    if (mode === 'gesture') {
      if (pointers.size === 0) {
        if (!cancelled && tapUndo && !tapUndo.moved && performance.now() - tapUndo.t < 300 && settings.get('tapUndo', true)) { const en = hist.undo(); if (en) toast('Undone: ' + en.label, { ms: 1200 }); }
        mode = null; gesture = null; tapUndo = null;
      }
      return;
    }
    const m = mode; mode = null; downAt = null;
    if (m === 'paint' && e.pointerId === strokeId) {
      strokeId = null;
      if (cancelled) { painter.cancel(); return; }
      const en = painter.end();
      if (en) { pixel(en); setColor(color); }
      return;
    }
    if (m === 'fill' && !cancelled) {
      const p = paintPt(e);
      if (p.x >= 0 && p.y >= 0 && p.x < doc.w && p.y < doc.h) {
        const en = painter.fill(p.x, p.y, color, { sampleAll: settings.get('fillAll', true), opacity: shapeState().opacity, tolerance: 40 });
        if (en) { pixel(en); setColor(color); }
      }
    }
    if (m === 'shape') {
      if (cancelled) { painter.cancel(); shapeStart = null; return; }
      drawShape(shapeStart, paintPt(e), e.shiftKey);
      const en = painter.commitBuffer(); shapeStart = null;
      if (en) { pixel(en); setColor(color); }
    }
    if (m === 'select') {
      const d = selDraft; selDraft = null;
      if (cancelled) { requestRender(); return; }
      const box = d && d.length > 2 ? d.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }) : null;
      if (!box || (box.x1 - box.x0) * v.zoom < 4 || (box.y1 - box.y0) * v.zoom < 4) { if (painter.sel) deselect(); else requestRender(); return; } // a tap clears the selection
      setSelection([d]);
    }
    if (m === 'transform') { tf = null; renderOpts(); }
    if (m === 'maybeMove' && !cancelled) deselect();
    if (m === 'pick') { setColor(color); if (prevTool) { setTool(prevTool); prevTool = null; } }
    if (m === 'pan') view.style.cursor = '';
  };
  view.addEventListener('pointerup', e => endPointer(e, false));
  view.addEventListener('pointercancel', e => endPointer(e, true));
  view.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { cursor = null; requestRender(); } });
  view.addEventListener('wheel', e => {
    e.preventDefault();
    const l = local(e);
    if (e.shiftKey && !e.ctrlKey) { v = { ...v, x: v.x - e.deltaY }; requestRender(); return; }
    if (e.altKey) { v = rotateAt(v, e.deltaY * 0.003, l.x, l.y); requestRender(); return; }
    v = zoomAt(v, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), l.x, l.y); requestRender();
  }, { passive: false });
  view.addEventListener('contextmenu', e => e.preventDefault());
  function pickAt(e, at) {
    const l = at || local(e), p = toPainting(v, l.x, l.y);
    const c = painter.pick(p.x, p.y, { sampleAll: true });
    if (c) { color = c; swatch.style.background = c; settings.set('color', c); }
  }

  /* ---------- shapes and gradients ---------- */
  function drawShape(a, b, shift) {
    if (!a) return;
    const st = shapeState();
    if (shapeMode === 'gradient') {
      painter.drawBuffer(g => {
        const grad = gradKind === 'linear' ? g.createLinearGradient(a.x, a.y, b.x, b.y) : g.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)));
        grad.addColorStop(0, color); grad.addColorStop(1, color + '00');
        g.fillStyle = grad; g.fillRect(0, 0, doc.w, doc.h);
      });
      return;
    }
    if (snap || shift) b = snapShape(shapeMode, a, b);
    const pts = shapePoints(shapeMode, a, b);
    const pad = st.size + 4, xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const box = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };
    painter.drawBuffer(g => {
      g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      if (shapeFill && shapeMode !== 'line') { g.closePath(); g.fillStyle = color; g.fill(); }
      else { g.lineWidth = st.size; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = color; g.stroke(); }
    }, box);
  }

  /* ---------- selections and transform ---------- */
  function setSelection(polys) { painter.setSelection(polys); renderOpts(); requestRender(); }
  function deselect() { finishFloating(); painter.setSelection(null); renderOpts(); requestRender(); }
  function startTransform() {
    const l = painter.layer();
    if (l.locked || !l.visible) { toast(l.locked ? 'This layer is locked' : 'This layer is hidden', { type: 'warn' }); return false; }
    if (!painter.floating && !painter.lift()) return false;
    renderOpts(); requestRender();
    return true;
  }
  function setFloat(t) { painter.setTransform(t); renderOpts(); requestRender(); }
  function dragTransform(p, shift) {
    const f = painter.floating; if (!f || !tf) return;
    if (tf.hit.kind === 'inside') painter.setTransform({ dx: tf.t0.dx + p.x - tf.start.x, dy: tf.t0.dy + p.y - tf.start.y });
    else if (tf.hit.kind === 'corner') { const k = Math.max(0.02, Math.hypot(p.x - tf.c.x, p.y - tf.c.y) / tf.d0); painter.setTransform({ sx: tf.t0.sx * k, sy: tf.t0.sy * k }); }
    else if (tf.hit.kind === 'rotate') {
      let r = tf.t0.rot + Math.atan2(p.y - tf.c.y, p.x - tf.c.x) - tf.a0;
      if (shift || snap) r = Math.round(r / (Math.PI / 12)) * (Math.PI / 12);
      painter.setTransform({ rot: r });
    }
    requestRender();
  }
  function finishFloating() {
    if (!painter.floating) return;
    const moved = JSON.stringify(painter.floating.t) !== JSON.stringify({ dx: 0, dy: 0, sx: 1, sy: 1, rot: 0 });
    const label = painter.floating.pasted ? 'Paste' : 'Transform';
    const en = painter.commitFloating(label);
    if (en && (moved || label === 'Paste')) pixel(en);
    renderOpts(); requestRender();
  }
  function cancelFloating() {
    const pasted = painter.floating && painter.floating.pasted;
    painter.cancelFloating();
    if (pasted) hist.undo(); // take the empty pasted layer away again
    renderOpts(); requestRender();
  }
  function copy() { clipboard = painter.copySelection(); toast('Copied', { ms: 1200 }); renderOpts(); }
  function cut() { copy(); clearSel('Cut'); }
  function clearSel(label = 'Delete') { const en = painter.clearSelected(); if (en) { en.label = label; pixel(en); } }
  function paste() {
    if (!clipboard) return;
    if (doc.layers.length >= maxLayersFor(doc.w, doc.h)) { toast('No room for another layer: merge or delete one first', { type: 'warn' }); return; }
    finishFloating();
    const l = newLayer('Pasted');
    const i = doc.layers.findIndex(x => x.id === doc.active) + 1;
    structural('New layer', () => { doc.layers.splice(i, 0, l); doc.active = l.id; });
    painter.setSelection(null);
    const box = { ...clipboard.box };
    if (box.x + box.w > doc.w || box.y + box.h > doc.h) { box.x = Math.max(0, Math.round((doc.w - box.w) / 2)); box.y = Math.max(0, Math.round((doc.h - box.h) / 2)); }
    painter.float(clipboard.canvas, box);
    painter.floating.pasted = true;
    if (tool !== 'select') setTool('select'); else renderOpts();
    requestRender();
  }

  /* ---------- history ---------- */
  hist.onChange = () => { undoBtn.disabled = !hist.canUndo; redoBtn.disabled = !hist.canRedo; };
  undoBtn.onclick = () => { if (painter.floating) { cancelFloating(); return; } const en = hist.undo(); if (en) toast('Undone: ' + en.label, { ms: 1200 }); };
  redoBtn.onclick = () => { const en = hist.redo(); if (en) toast('Redone: ' + en.label, { ms: 1200 }); };
  function pixel(entry) {
    hist.push({ label: entry.label, undo: () => { entry.undo(); afterChange(); }, redo: () => { entry.redo(); afterChange(); } });
    afterChange();
  }
  /** A change to the layer list or a layer's settings (with an optional pixel change done with it). */
  function structural(label, fn, px = null) {
    finishFloating();
    const snap = () => ({ layers: doc.layers.map(l => ({ ...l })), active: doc.active });
    const before = snap();
    fn();
    const after = snap();
    const apply = s => { doc.layers.splice(0, doc.layers.length, ...s.layers.map(l => ({ ...l }))); doc.active = s.active; painter.rebuild(); afterChange(); };
    hist.push({ label, undo: () => { apply(before); px && px.undo(); afterChange(); }, redo: () => { px && px.redo(); apply(after); } });
    painter.rebuild(); afterChange();
  }
  function setActive(id) { finishFloating(); doc.active = id; painter.rebuild(); panel.update(); touch(); }
  function afterChange() { panel.update(); requestRender(); touch(); rec.changed(); }

  /* ---------- saving ---------- */
  function touch() {
    dirty = true; doc.modified = Date.now(); saveState.textContent = '…';
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 1200);
  }
  function save() {
    clearTimeout(saveTimer);
    if (!dirty) return saving;
    if (painter.floating || painter.stroke || painter.adj) { saveTimer = setTimeout(save, 800); return saving; } // wait until it lands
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
  const flush = () => { finishFloating(); rec.flush(); return save(); };

  /* ---------- menus ---------- */
  let refPanel = null;
  async function showReference(blob) {
    if (!refPanel) refPanel = new ReferencePanel(host, { settings, onPick: c => { setColor(c); toast('Colour picked from the reference', { ms: 1200 }); }, onClose: () => { refPanel.remove(); refPanel = null; doc.ref = null; touch(); } });
    await refPanel.show(blob);
  }
  function paintingMenu() {
    finishFloating();
    menuSheet(doc.name, [
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename painting', value: doc.name }); if (n) { doc.name = n.slice(0, 60); nameEl.textContent = doc.name; touch(); } } },
      { icon: '🎚️', label: 'Adjust colours', hint: 'Hue, strength, brightness, contrast of this layer', action: () => openAdjust(painter, { onApply: en => pixel(en) }) },
      { icon: '📥', label: 'Add a picture', hint: 'A file, a Pixel Art sprite, a level, or a reference to look at', action: addMenu },
      { icon: '📐', label: 'Guides and checks', hint: 'Symmetry, thirds, greyscale, squint, flip the view', action: openChecks },
      { icon: '🔲', label: 'Thumbnail sheet', hint: doc.thumbs ? `${doc.thumbs.cols} × ${doc.thumbs.rows} boxes` : 'Lots of small boxes for quick ideas', action: openThumbs },
      { icon: '🎞️', label: 'Timelapse', hint: rec.on ? 'Watch this painting being made, save it as a video' : 'Recording is off', action: () => { openTimelapse(rec, settings); } },
      { icon: '📄', label: 'Paper', hint: doc.paper ? doc.paper : 'See-through', action: choosePaper },
      { icon: '❓', label: 'How to use', action: openHowTo },
      { separator: true },
      { icon: '🗑️', label: 'Delete this painting', danger: true, action: async () => {
        if (!(await confirmSheet({ title: `Delete "${doc.name}"?`, message: 'It is removed from this device with all its layers and its timelapse. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
        clearTimeout(saveTimer); dirty = false; rec.destroy(); await saving; await rec.busy; await deletePainting(doc.id); onHome();
      } },
    ]);
  }
  function addMenu() {
    menuSheet('Add a picture', [
      { icon: '📂', label: 'From a file', hint: 'A photo or sketch on a new layer, to paint over', action: importPicture },
      { icon: '🎨', label: 'From the lab', hint: 'A Pixel Art sprite or a Tileset Creator level on a new layer', action: addFromLab },
      { icon: '🖼️', label: doc.ref ? 'Change the reference picture' : 'Reference picture', hint: 'Floats beside your painting to look at and pick colours from; never exported', action: pickReference },
    ]);
  }
  function openChecks() {
    const s = sheet({ title: 'Guides and checks' });
    s.body.append(
      h('h3', {}, 'Guides'),
      row('Symmetry', segmented(SYMMETRY.map(x => ({ value: x.id, label: x.label })), painter.symmetry, val => { painter.symmetry = val; settings.set('symmetry', val); requestRender(); }, 'Symmetry'), 'Mirror what you paint'),
      row('Composition', segmented(GUIDES.map(x => ({ value: x.id, label: x.label })), guide, val => { guide = val; settings.set('guide', val); requestRender(); }, 'Composition guide'), 'Lines to place the important parts on'),
      h('h3', {}, 'Checks'),
      h('p', { class: 'hint' }, 'These only change what you see, never the painting.'),
      row('Greyscale', toggle(grey, val => setChecks(val, squint)), 'Are the lights and darks clear without colour?'),
      row('Squint', toggle(squint, val => setChecks(grey, val)), 'Blurs the view: do the big shapes still read?'),
      row('Flip the view', toggle(v.flip, () => { v = flipAt(v, vw / 2, vh / 2); requestRender(); }), 'Fresh eyes: mistakes jump out when mirrored'));
  }
  function openThumbs() {
    const s = sheet({ title: 'Thumbnail sheet' });
    const layouts = [{ value: '2x2', label: '2 × 2' }, { value: '3x2', label: '3 × 2' }, { value: '3x3', label: '3 × 3' }, { value: '4x3', label: '4 × 3' }, { value: '4x4', label: '4 × 4' }];
    let pick = doc.thumbs ? `${doc.thumbs.cols}x${doc.thumbs.rows}` : '3x2';
    if (!layouts.some(l => l.value === pick)) pick = '3x2';
    const make = h('button', { class: 'btn wide' }, doc.thumbs ? '🔲 Change the boxes' : '🔲 Make the boxes');
    make.onclick = () => { const [c, r] = pick.split('x').map(Number); setThumbs({ cols: c, rows: r }); s.close(); toast('Paint stays inside the boxes: tap the painting to paint anywhere again', { ms: 4000 }); };
    s.body.append(
      h('p', {}, 'Small, quick sketches to try lots of ideas before painting one big. The boxes have your painting\'s shape; painting stays inside them.'),
      row('Boxes', segmented(layouts, pick, val => { pick = val; }, 'Boxes')), make);
    if (doc.thumbs) {
      const n = doc.thumbs.cols * doc.thumbs.rows;
      s.body.append(
        h('h3', {}, 'Paint one big'),
        h('p', { class: 'hint' }, 'Starts a new painting with that thumbnail filling it (faded, on its own layer) and a fresh layer on top.'),
        h('div', { class: 'thumb-nums' }, ...Array.from({ length: n }, (_, i) => h('button', { class: 'btn ghost', 'aria-label': `Paint thumbnail ${i + 1} big`, onclick: () => { s.close(); thumbToPainting(i); } }, String(i + 1)))),
        h('button', { class: 'btn ghost', onclick: () => { setThumbs(null); s.close(); } }, 'Remove the boxes'));
    }
  }
  function setThumbs(t) {
    const old = doc.thumbs || null;
    const apply = x => { doc.thumbs = x; if (x) setSelection(thumbFrames(doc.w, doc.h, x.cols, x.rows).map(b => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }])); else deselect(); afterChange(); };
    apply(t);
    hist.push({ label: t ? 'Thumbnail boxes' : 'Remove the boxes', undo: () => apply(old), redo: () => apply(t) });
  }
  async function thumbToPainting(i) {
    const b = thumbFrames(doc.w, doc.h, doc.thumbs.cols, doc.thumbs.rows)[i];
    if (!b) return;
    await flush();
    const p = newPainting({ name: `${doc.name} – idea ${i + 1}`.slice(0, 60), w: doc.w, h: doc.h, paper: doc.paper });
    const c = document.createElement('canvas'); c.width = doc.w; c.height = doc.h;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(painter.flatten(1, { paper: false }), b.x, b.y, b.w, b.h, 0, 0, doc.w, doc.h);
    const thumb = newLayer(`Thumbnail ${i + 1}`, { opacity: 0.5, data: await canvasToBlob(c) });
    p.layers.unshift(thumb);
    await savePainting(p, null);
    if (onOpen) onOpen(p.id); else toast('New painting made: find it on the home screen', { type: 'ok' });
  }
  async function addFromLab() {
    const r = await pickFromLab({ settings });
    if (!r) return;
    if (doc.layers.length >= maxLayersFor(doc.w, doc.h)) { toast('No room for another layer: merge or delete one first', { type: 'warn' }); return; }
    const l = newLayer(r.name.slice(0, 40) || 'Picture');
    const at = placement(r.img.width, r.img.height, doc.w, doc.h, r.kind);
    const c = painter.canvasOf(l.id), g = c.getContext('2d');
    g.imageSmoothingEnabled = at.k < 1; g.imageSmoothingQuality = 'high';
    g.drawImage(r.img, at.x, at.y, at.w, at.h);
    painter.dirtyLayers.add(l.id);
    const i = doc.layers.findIndex(x => x.id === doc.active) + 1;
    structural(r.kind === 'level' ? 'Add level' : 'Add sprite', () => { doc.layers.splice(i, 0, l); doc.active = l.id; });
    toast(at.k >= 1 ? `Added at ${at.k}× with crisp pixels: Select → Transform to move it` : 'Added on its own layer', { ms: 4000 });
  }
  function chooseSymmetry() {
    const s = sheet({ title: 'Symmetry' });
    s.body.append(h('p', {}, 'Everything you paint is mirrored across the middle of the painting (shown as a dotted line).'),
      segmented(SYMMETRY.map(x => ({ value: x.id, label: x.label })), painter.symmetry, val => { painter.symmetry = val; settings.set('symmetry', val); requestRender(); }, 'Symmetry'),
      h('p', { class: 'hint' }, 'Works with every brush, the eraser and shapes (not the bucket, gradients or smudge).'));
  }
  async function pickReference() {
    const [f] = await pickFiles({ accept: 'image/*' });
    if (!f) return;
    try { await createImageBitmap(f); } catch (e) { toast(`${f.name}: this browser can't read that picture`, { type: 'error' }); return; }
    doc.ref = new Blob([f], { type: f.type || 'image/png' }); touch();
    await showReference(doc.ref);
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
    const k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); (e.shiftKey ? redoBtn : undoBtn).click(); return; }
    if (mod && k === 'y') { e.preventDefault(); redoBtn.click(); return; }
    if (mod && k === 's') { e.preventDefault(); flush(); return; }
    if (mod && k === 'a') { e.preventDefault(); setTool('select'); painter.selectAll(); renderOpts(); requestRender(); return; }
    if (mod && k === 'd') { e.preventDefault(); deselect(); return; }
    if (mod && k === 'c') { e.preventDefault(); copy(); return; }
    if (mod && k === 'x') { e.preventDefault(); cut(); return; }
    if (mod && k === 'v') { e.preventDefault(); paste(); return; }
    if (mod && k === 't') { e.preventDefault(); setTool('select'); startTransform(); return; }
    if (mod || e.altKey) return;
    if (e.key === 'Enter' && painter.floating) { e.preventDefault(); finishFloating(); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (painter.floating) cancelFloating(); else if (painter.sel) deselect(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && painter.sel) { e.preventDefault(); clearSel(); return; }
    if (e.key === ' ') { e.preventDefault(); if (!spaceDown) { spaceDown = true; view.style.cursor = 'grab'; } return; }
    if (k === 'b') setTool('brush'); else if (k === 'e') setTool('eraser'); else if (k === 's') setTool('select');
    else if (k === 'g') { shapeMode = 'bucket'; settings.set('shapeMode', 'bucket'); setTool('shape'); }
    else if (k === 'u') setTool('shape');
    else if (k === 'i') { prevTool = tool === 'pick' ? prevTool : tool; setTool('pick'); }
    else if (k === 'h') { v = flipAt(v, vw / 2, vh / 2); requestRender(); }
    else if (e.key === '[' || e.key === ']') {
      const st = sizeNow(), f = e.key === ']' ? 1.15 : 1 / 1.15, nv = Math.max(SIZE_MIN, Math.min(SIZE_MAX, Math.round(st.size * f * 10) / 10));
      if (tool === 'shape') settings.set('shapeSize', nv); else saveBrush(curBrushId(), { size: nv });
      syncSliders(); showCursorPreview();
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
  if (doc.ref) showReference(doc.ref).catch(() => {});

  return {
    doc, painter, history: hist, settings,
    get tool() { return tool; }, get view() { return { ...v }; }, get color() { return color; }, get clipboard() { return clipboard; },
    setTool, setColor, save: flush, fit, finishFloating, deselect, timelapse: rec, setChecks, get checks() { return { grey, squint, guide }; },
    destroy() {
      rec.destroy();
      destroyed = true; ro.disconnect(); mq.removeEventListener('change', onWide); clearInterval(antsTimer);
      document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush);
    },
  };
}
