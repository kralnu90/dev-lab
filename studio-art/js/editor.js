// The painting screen: the canvas view (zoom, pan, pinch, turn, flip), tools (brush, eraser, select, fill &
// shapes, eyedropper), the options bar, size and opacity sliders, colour, layers, undo/redo and autosave.
import { h, toast, menuSheet, promptSheet, confirmSheet, sheet, pickFiles, segmented, row, toggle } from '../../tileset-creator/js/ui.js';
import { History } from '../../tileset-creator/js/history.js';
import { savePainting, deletePainting } from './storage.js';
import { BRUSHES, BRUSH_CATS, brushById, brushWith, SIZE_MIN, SIZE_MAX, PAPERS, SYMMETRY, fitView, zoomAt, toPainting, toScreen, gestureView, rotateAt, flipAt,
  addRecent, newLayer, newPainting, maxLayersFor, snapShape, shapePoints, transformCorners, ZOOM_MIN, ZOOM_MAX } from './model.js';
import { PERSPECTIVES, defaultPersp, cleanPersp, lineFamilies, chooseLine, projectToLine, perspLines, perspBounds } from './assist.js';
import { BACKGROUNDS, BG_PREFIX, bgById, drawBackground, backgroundTiles, bgIsOverlay } from './backgrounds.js';
import { FILTERS, openFilter, openText } from './filters.js';
import { createTimeline, startAnimation, openAnimExport } from './animation.js';
import { GUIDES, guideLines, thumbFrames } from './formats.js';
import { pickFromLab, placement } from './lab-io.js';
import { TimelapseRecorder, openTimelapse } from './timelapse.js';
import { Painter } from './painter.js';
import * as labclip from '../../shared/labclip.js';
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
const SEL_MODES = [
  { id: 'rect', icon: '▭', label: 'Rectangle' }, { id: 'ellipse', icon: '◯', label: 'Ellipse' }, { id: 'lasso', icon: '➰', label: 'Lasso' },
  { id: 'poly', icon: '⬠', label: 'Polygon' }, { id: 'wand', icon: '🪄', label: 'Magic wand' }, { id: 'colour', icon: '🎯', label: 'Same colour' },
];
const SEL_OPS = [{ id: 'new', label: 'New', title: 'Replace the selection' }, { id: 'add', label: '＋', title: 'Add to the selection' }, { id: 'subtract', label: '−', title: 'Take away from the selection' }, { id: 'intersect', label: '∩', title: 'Keep only the overlap' }];
let clipboard = null; // { canvas, box, time } – shared between paintings while the app is open (pastes back in the same place)

export async function openEditor(root, doc, { onHome, onOpen, settings }) {
  const painter = new Painter(doc);
  await painter.load(decode);
  const hist = new History(80);
  const rec = new TimelapseRecorder(painter, doc, settings);
  let grey = false, squint = false, guide = settings.get('guide', 'off');
  let clipMeta = null; // what's on the Dev Lab clipboard (shared/labclip.js), for the Paste button
  let destroyed = false, saveTimer = 0, saving = Promise.resolve(), dirty = false;
  let tool = settings.get('tool', 'brush');               // brush | eraser | select | shape | pick
  if (tool === 'fill') tool = 'shape';                    // part 1's bucket now lives under Fill & shapes
  let brushId = settings.get('brush', 'pencil'), eraserId = settings.get('eraser', 'eraser');
  let color = settings.get('color', '#1b1b1f'), recent = settings.get('recent', []);
  let selMode = settings.get('selMode', 'rect'), shapeMode = settings.get('shapeMode', 'bucket');
  let shapeFill = settings.get('shapeFill', false), snap = settings.get('snap', false), gradKind = settings.get('gradKind', 'linear');
  painter.symmetry = settings.get('symmetry', 'off');
  if (!SEL_MODES.some(m => m.id === selMode)) selMode = 'rect';
  let selOp = 'new', wandTol = settings.get('wandTol', 32), wandAll = settings.get('wandAll', true);
  let perspEdit = false, perspDrag = null, assist = null, quickTimer = 0, playImg = null;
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
  const ed = { doc, painter, structural, pixel, touch, redraw: () => requestRender(), refresh: () => panel.update(), setActive, importPicture, settings,
    afterChange: () => afterChange(), setPlayImage: c => { playImg = c; requestRender(); }, flush: () => flush(), afterAnimToggle: () => { renderOpts(); fitSoon(); } };
  const panel = layersPanel(ed);
  ed.panel = panel;
  const timeline = createTimeline(ed);
  const timelineHost = timeline.el;
  const dock = h('aside', { class: 'art-dock' }, panel);
  const shell = h('div', { class: 'editor art-editor' },
    h('header', { class: 'ts-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Home', title: 'Home', onclick: async () => { finishFloating(); await flush(); onHome(); } }, '←'),
      h('button', { class: 'proj-btn', 'aria-label': 'Painting menu', onclick: () => paintingMenu() }, h('span', { class: 'pnames' }, nameEl, subEl), h('span', { class: 'caret' }, '▾')),
      saveState,
      h('div', { class: 'top-right' }, undoBtn, redoBtn,
        h('button', { class: 'icon-btn export-btn', 'aria-label': 'Export', title: 'Export', onclick: () => { finishFloating(); openExport(painter, doc, settings, { onFlush: flush }); } }, '⤓', h('span', { class: 'lbl' }, ' Export')))),
    h('div', { class: 'ed-body' }, host, dock),
    h('div', { class: 'ed-bottom' }, timelineHost, opts, quick,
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
    subEl.textContent = { brush: b.label, eraser: e.label, select: `Select (${SEL_MODES.find(m => m.id === selMode).label.toLowerCase()})`, shape: sm.label, pick: 'Eyedropper' }[t];
    view.style.cursor = t === 'pick' ? 'copy' : t === 'shape' && shapeMode === 'bucket' ? 'cell' : 'crosshair';
    if (t !== 'select' && selDraft && selMode === 'poly') selDraft = null;
    syncSliders(); renderOpts(); requestRender();
  }
  brushTool.onclick = () => (tool === 'brush' ? chooseBrush(false) : setTool('brush'));
  eraserTool.onclick = () => (tool === 'eraser' ? chooseBrush(true) : setTool('eraser'));
  selectTool.onclick = () => setTool('select');
  shapeTool.onclick = () => setTool('shape');
  colorTool.onclick = () => {
    const s = openColor(color, { recent, settings, onChange: c => setColor(c, false) });
    s.body.prepend(h('button', { class: 'btn ghost wide pick-btn', onclick: () => { s.close(); prevTool = tool === 'pick' ? prevTool : tool; setTool('pick'); toast('Tap the painting to pick a colour', { ms: 2500 }); } }, '💧 Pick a colour from the painting'));
  };
  layersTool.onclick = () => {
    if (shell.classList.contains('wide')) { dock.classList.toggle('hidden'); fitSoon(); return; }
    const s = sheet({ title: 'Layers', className: 'layers-sheet', onClose: () => { s.body.replaceChildren(); dock.append(panel); } });
    s.body.append(panel); panel.update();
  };
  function chooseBrush(erasers) {
    const s = sheet({ title: erasers ? 'Eraser' : 'Brushes', wide: !erasers });
    const cur = erasers ? eraserId : brushId;
    const tile = b => {
      const on = b.id === cur;
      return h('button', { class: 'tile' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { s.close(); if (erasers) { eraserId = b.id; settings.set('eraser', b.id); } else { brushId = b.id; settings.set('brush', b.id); } setTool(erasers ? 'eraser' : 'brush'); } },
        h('span', { class: 'ico' }, b.icon), h('span', { class: 'lbl' }, b.label), h('span', { class: 'sub' }, brushHint(b)), brushPreview(brushWith(b.id, settings.get('bo:' + b.id, {}))));
    };
    const cats = BRUSH_CATS.filter(c => (c.id === 'erase') === erasers);
    const sections = cats.map(c => h('section', { class: 'brush-sec', id: 'bcat-' + c.id }, cats.length > 1 ? h('h3', {}, `${c.icon} ${c.label}`) : null,
      h('div', { class: 'grid brush-grid' }, ...BRUSHES.filter(b => b.cat === c.id).map(tile))));
    // Jump chips to each group (the list is long: grouped, not one big grid).
    const jump = cats.length > 1 ? h('div', { class: 'opts brush-jump' }, ...cats.map(c => h('button', { class: 'opt' + (brushById(cur).cat === c.id ? ' on' : ''), onclick: () => s.body.querySelector('#bcat-' + c.id).scrollIntoView({ behavior: 'smooth', block: 'start' }) }, `${c.icon} ${c.label}`))) : null;
    s.body.append(jump || '', ...sections,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => { s.close(); openBrushSettings(cur, settings, { makePreview: brushPreview }); } }, `⚙️ ${brushById(cur).label} settings`)),
      h('p', { class: 'hint' }, 'Each brush remembers its own size, opacity and settings.'));
    const sel = s.body.querySelector('.tile.on');
    if (sel && !erasers) requestAnimationFrame(() => sel.scrollIntoView({ block: 'center' }));
  }
  const brushHint = b => ({ pencil: 'Grainy, light lines', ink: 'Smooth, tapered lines', marker: 'Flat, see-through', paint: 'Builds up as you go over', airbrush: 'Soft spray', charcoal: 'Rough, textured', calligraphy: 'Flat nib, thick and thin', smudge: 'Blends and drags paint', eraser: 'Clean edges', 'soft-eraser': 'Fades things out',
    mech: 'Thin, even sketch lines', crayon: 'Waxy and bumpy', pastel: 'Soft, chalky colour', fineliner: 'Same width all the way', gpen: 'Comic inking: thin to bold', brushpen: 'Bouncy, juicy lines', oil: 'Bristle streaks', gouache: 'Flat, matte, opaque', watercolour: 'Wet edges, see-through', wash: 'Big soft wet wash', blender: 'Gentle blend', spray: 'Spray-can speckles', stipple: 'Dots for shading', splatter: 'Ink splats', hatch: 'Parallel line shading', noise: 'Grainy soft shading', fur: 'Strands that follow the stroke', foliage: 'Scattered leaves', grass: 'Blades pointing up', clouds: 'Puffy soft shapes', stars: 'Twinkles and sparkles', glow: 'Adds light', neon: 'Glowing tube', 'texture-eraser': 'Breaks up edges', 'shade-light': 'Lights up what\'s painted', 'shade-dark': 'Shades what\'s painted' }[b.id] || '');
  function brushPreview(b) {
    const c = h('canvas', { class: 'brush-prev', width: 160, height: 40 });
    const tmp = new Painter({ w: 160, h: 40, paper: null, layers: [{ id: 'p', visible: true, opacity: 1, blend: 'source-over' }], active: 'p' });
    const g = tmp.canvasOf('p').getContext('2d');
    if (b.smudge || b.shade) { const gr = g.createLinearGradient(0, 0, 160, 0); gr.addColorStop(0, '#d9475a'); gr.addColorStop(0.5, '#ffd23f'); gr.addColorStop(1, '#2f8fd3'); g.fillStyle = gr; g.fillRect(0, 8, 160, 24); }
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
    } else if (perspEdit) {
      items.push(h('span', { class: 'opt-hint' }, 'Drag the round handles to move the vanishing points'),
        chip('⤢ Show all', null, fitPersp, { title: 'Zoom out to see every point' }),
        chip('↺ Reset', null, () => setPersp(defaultPersp(doc.persp.kind, doc.w, doc.h))),
        chip('✓ Done', null, () => { perspEdit = false; renderOpts(); requestRender(); }, { class: 'opt done' }));
    } else if (tool === 'select') {
      for (const m of SEL_MODES) items.push(chip(`${m.icon} ${m.label}`, selMode === m.id, () => { selMode = m.id; settings.set('selMode', m.id); selDraft = null; setTool('select'); }));
      const ops = segmented(SEL_OPS.map(o => ({ value: o.id, label: o.label })), selOp, v => { selOp = v; }, 'How a new selection combines');
      [...ops.children].forEach((btn, i) => { btn.title = SEL_OPS[i].title; btn.setAttribute('aria-label', SEL_OPS[i].title); });
      items.push(ops);
      if (selMode === 'wand' || selMode === 'colour') items.push(chip(`Tolerance ${wandTol}`, null, chooseTolerance, { title: 'How alike colours must be' }), chip(wandAll ? '👁 Everything' : '📄 This layer', wandAll, () => { wandAll = !wandAll; settings.set('wandAll', wandAll); renderOpts(); }, { title: 'Look at the whole picture or only the layer you paint on' }));
      if (selMode === 'poly' && selDraft) items.push(chip('✓ Close shape', null, closePoly, { class: 'opt done' }), chip('✕', null, () => { selDraft = null; renderOpts(); requestRender(); }, { 'aria-label': 'Cancel the shape' }));
      if (painter.sel) items.push(chip('✥ Transform', null, startTransform), chip('⧉ Copy', null, copy), chip('✂ Cut', null, cut), chip('🗑 Delete', null, clearSel), chip('⇄ Invert', null, () => { painter.invertSelection(); renderOpts(); requestRender(); }), chip('◌ Edges', null, openEdges, { title: 'Feather, grow or shrink' }), chip('✕ Deselect', null, deselect));
      else items.push(chip('All', null, () => { painter.selectAll(); renderOpts(); requestRender(); }, { 'aria-label': 'Select all' }), chip('✥ Move layer', null, startTransform));
      if (clipboard || clipMeta) items.push(chip('📋 Paste', null, () => paste(), { title: clipMeta && (!clipboard || clipMeta.time > clipboard.time) ? 'Paste ' + labclip.describe(clipMeta) : 'Paste' }));
    } else if (tool === 'shape') {
      for (const m of SHAPE_MODES) items.push(chip(`${m.icon} ${m.label}`, shapeMode === m.id, () => { shapeMode = m.id; settings.set('shapeMode', m.id); setTool('shape'); }));
      if (['rect', 'ellipse'].includes(shapeMode)) items.push(chip(shapeFill ? '■ Filled' : '□ Outline', shapeFill, () => { shapeFill = !shapeFill; settings.set('shapeFill', shapeFill); syncSliders(); renderOpts(); }));
      if (['line', 'rect', 'ellipse'].includes(shapeMode)) items.push(chip('🧲 Snap', snap, () => { snap = !snap; settings.set('snap', snap); renderOpts(); }, { title: 'Straight angles, squares and circles (or hold Shift)' }));
      if (shapeMode === 'gradient') items.push(chip('Linear', gradKind === 'linear', () => { gradKind = 'linear'; settings.set('gradKind', gradKind); renderOpts(); }), chip('Radial', gradKind === 'radial', () => { gradKind = 'radial'; settings.set('gradKind', gradKind); renderOpts(); }), h('span', { class: 'opt-hint' }, 'Drag: colour → see-through'));
    } else if (painter.sel && (tool === 'brush' || tool === 'eraser')) {
      items.push(h('span', { class: 'opt-hint' }, 'Painting stays inside the selection'), chip('✕ Deselect', null, deselect));
    }
    const lay = painter.layer();
    if (lay && !painter.floating && !perspEdit && (tool === 'brush' || tool === 'shape')) {
      items.push(chip(lay.alphaLock ? '◩ Alpha lock: on' : '◩ Alpha lock', lay.alphaLock, toggleAlphaLock, { title: 'Only paint where this layer already has paint (/)' }));
    }
    if (doc.persp && !perspEdit && !painter.floating && (tool === 'brush' || tool === 'eraser' || (tool === 'shape' && shapeMode === 'line'))) {
      items.push(chip(`📏 ${PERSPECTIVES.find(p => p.id === doc.persp.kind).label}: ${doc.persp.snap ? 'snapping' : 'guide only'}`, doc.persp.snap, () => { doc.persp.snap = !doc.persp.snap; touch(); renderOpts(); }, { title: 'Lines follow the perspective' }),
        chip('✥ Move points', null, () => { perspEdit = true; fitPersp(); renderOpts(); }));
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
    if (playImg) { g.imageSmoothingEnabled = true; g.drawImage(playImg, 0, 0, doc.w, doc.h); }
    else g.drawImage(painter.comp, 0, 0);
    const px = 1 / v.zoom; // one screen pixel in painting units
    // Perspective guides: lines over the painting, vanishing points as handles (anywhere, even off the painting).
    if (doc.persp && !playImg) {
      const pl = perspLines(doc.persp, doc.w, doc.h);
      if (perspEdit) {
        // while moving the points, show the rays beyond the painting too (faint) so you can see them meet
        g.save(); g.lineWidth = px; g.strokeStyle = 'rgba(40,150,255,.16)'; g.beginPath();
        for (const l of pl) if (l.kind !== 'grid') { g.moveTo(l.x1, l.y1); g.lineTo(l.x2, l.y2); }
        g.stroke(); g.restore();
      }
      g.save(); g.beginPath(); g.rect(0, 0, doc.w, doc.h); g.clip(); g.lineWidth = px;
      for (const kind of ['grid', 'ray', 'horizon']) {
        g.beginPath();
        for (const l of pl) if (l.kind === kind) { g.moveTo(l.x1, l.y1); g.lineTo(l.x2, l.y2); }
        g.strokeStyle = kind === 'horizon' ? 'rgba(255,90,90,.85)' : kind === 'ray' ? 'rgba(40,150,255,.42)' : 'rgba(40,150,255,.25)';
        g.lineWidth = (kind === 'horizon' ? 1.6 : 1) * px; g.stroke();
      }
      g.restore();
      if (perspEdit || tool === 'brush' || tool === 'eraser' || tool === 'shape') doc.persp.vps.forEach((p, i) => {
        g.save(); g.lineWidth = 2 * px; g.fillStyle = perspEdit ? '#ff8a3d' : 'rgba(255,138,61,.6)'; g.strokeStyle = '#fff';
        g.beginPath(); g.arc(p.x, p.y, (perspEdit ? 11 : 6) * px, 0, Math.PI * 2); g.fill(); g.stroke();
        if (perspEdit) { g.fillStyle = '#fff'; g.font = `bold ${12 * px}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), p.x, p.y); }
        g.restore();
      });
    }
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
      const o = painter.sel.outline;
      g.save(); g.lineWidth = px; g.setLineDash([5 * px, 5 * px]);
      g.strokeStyle = '#000'; g.lineDashOffset = -ants * px; g.stroke(o); g.strokeStyle = '#fff'; g.lineDashOffset = -ants * px + 5 * px; g.stroke(o); g.restore();
    }
    if (selDraft) {
      g.save(); g.lineWidth = 1.5 * px; g.setLineDash([4 * px, 4 * px]); g.strokeStyle = '#7c5cff';
      if (selMode === 'poly') {
        g.beginPath(); selDraft.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
        g.setLineDash([]); g.fillStyle = '#fff';
        for (const [i, p] of selDraft.slice(0, -1).entries()) { g.beginPath(); g.arc(p.x, p.y, (i ? 3.5 : 6) * px, 0, Math.PI * 2); g.fill(); g.stroke(); }
      } else { antsPath([selDraft]); g.stroke(); }
      g.restore();
    }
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
  let selDraft = null, shapeStart = null, tf = null, lastPaint = null, quickAt = null, polyTap = null;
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
    if (timeline.playing) { timeline.stop(); return; }
    if (e.button === 1 || spaceDown) { mode = 'pan'; gesture = { start: l, v: { ...v } }; view.style.cursor = 'grabbing'; return; }
    if (e.button > 0) return;
    const p = paintPt(e);
    downAt = { ...l, t: performance.now() };
    // Moving vanishing points (or dragging the view around between them).
    if (perspEdit && doc.persp) {
      let best = -1, bd = 34;
      doc.persp.vps.forEach((q, i) => { const sp = toScreen(v, q.x, q.y), d = Math.hypot(sp.x - l.x, sp.y - l.y); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) { mode = 'persp'; perspDrag = { i: best }; } else { mode = 'pan'; gesture = { start: l, v: { ...v } }; }
      return;
    }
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
      if (insideSel(p) && selOp === 'new' && !selDraft) { mode = 'maybeMove'; shapeStart = p; return; }
      if (selMode === 'poly') { polyDown(p, l); return; }
      if (selMode === 'wand' || selMode === 'colour') { mode = 'wand'; return; }
      mode = 'select'; selDraft = selMode === 'lasso' ? [p] : [p, p, p, p]; shapeStart = p; return;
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
      mode = 'paint'; strokeId = e.pointerId; lastPaint = p;
      assist = doc.persp && doc.persp.snap && !painter.stroke.smudge ? { a: p, line: null, fams: lineFamilies(doc.persp) } : null;
      // Touch and hold (without moving) picks a colour instead.
      if (e.pointerType !== 'mouse') holdTimer = setTimeout(() => {
        if (mode === 'paint' && downAt && pointers.size === 1) { painter.cancel(); mode = 'pick'; prevTool = null; pickAt(e, local(e)); navigator.vibrate && navigator.vibrate(10); toast('Picked a colour', { ms: 1000 }); }
      }, 480);
    }
  });
  view.addEventListener('pointermove', e => {
    const l = local(e);
    if (e.pointerType !== 'touch') { cursor = l; requestRender(); }
    if (tool === 'select' && selMode === 'poly' && selDraft && (mode === 'poly' || !pointers.size)) { selDraft[selDraft.length - 1] = paintPt(e); requestRender(); }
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
      for (const ev of (evs.length ? evs : [e])) {
        let q = paintPt(ev);
        if (assist) {
          // Perspective: once the stroke shows which way it is going, it locks onto that guide line.
          if (!assist.line) { const s0 = toScreen(v, assist.a.x, assist.a.y), s1 = local(ev); if (Math.hypot(s1.x - s0.x, s1.y - s0.y) < 12) continue; assist.line = chooseLine(assist.fams, assist.a, q); }
          if (assist.line) q = projectToLine(assist.line, q);
        }
        lastPaint = q;
        if (painter.stroke && painter.stroke.straight) painter.straighten(q); else painter.move(q);
      }
      // QuickLine: stop and hold still for a moment at the end of a stroke and it snaps straight.
      if (settings.get('quickLine', true) && !(assist && assist.line) && painter.stroke && !painter.stroke.smudge && !painter.stroke.straight && downAt && Math.hypot(l.x - downAt.x, l.y - downAt.y) > 16) {
        if (!quickAt || Math.hypot(l.x - quickAt.x, l.y - quickAt.y) > 4) {
          quickAt = { ...l }; clearTimeout(quickTimer);
          quickTimer = setTimeout(() => { if (mode === 'paint' && painter.stroke && !painter.stroke.straight && painter.straighten(lastPaint)) { toast('Straight line: keep holding and move to aim it', { ms: 1400 }); navigator.vibrate && navigator.vibrate(8); } }, 650);
        }
      }
    } else if (mode === 'persp' && perspDrag) {
      const q = paintPt(e); doc.persp.vps[perspDrag.i] = { x: q.x, y: q.y }; requestRender();
    } else if (mode === 'pick') pickAt(e);
    else if (mode === 'select') {
      const p = paintPt(e);
      if (selMode === 'rect') { const a = shapeStart, b = e.shiftKey ? snapShape('rect', a, p) : p; selDraft = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]; }
      else if (selMode === 'ellipse') { const a = shapeStart, b = e.shiftKey ? snapShape('ellipse', a, p) : p; selDraft = shapePoints('ellipse', a, b).slice(0, -1); }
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
    clearTimeout(quickTimer); quickAt = null; assist = null;
    if (m === 'persp') { perspDrag = null; touch(); return; }
    if (m === 'poly') return;
    if (m === 'wand' && !cancelled) { wandAt(paintPt(e)); return; }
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
      if (!box || (box.x1 - box.x0) * v.zoom < 4 || (box.y1 - box.y0) * v.zoom < 4) { if (painter.sel && selOp === 'new') deselect(); else requestRender(); return; } // a tap clears the selection
      setSelection([d], selOp);
    }
    if (m === 'transform') { tf = null; renderOpts(); }
    if (m === 'maybeMove' && !cancelled) {
      // a tap inside the selection: the wand picks again there, the polygon starts a new shape, others clear it
      if (selMode === 'wand' || selMode === 'colour') { wandAt(paintPt(e)); return; }
      deselect();
      if (selMode === 'poly') { polyDown(paintPt(e), local(e)); mode = null; }
    }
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
    else if (shapeMode === 'line' && doc.persp && doc.persp.snap) { const line = chooseLine(lineFamilies(doc.persp), a, b); if (line) b = projectToLine(line, b); }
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
  function setSelection(polys, op = 'new') { painter.setSelection(polys, op); renderOpts(); requestRender(); }
  /** Polygon lasso: each tap adds a corner; tap the first corner, double-tap, Enter or ✓ Close shape to finish. */
  function polyDown(p, l) {
    mode = 'poly';
    const now = performance.now();
    if (!selDraft) { selDraft = [p, { ...p }]; polyTap = { ...l, t: now }; renderOpts(); requestRender(); return; }
    const first = toScreen(v, selDraft[0].x, selDraft[0].y);
    const dbl = polyTap && now - polyTap.t < 380 && Math.hypot(l.x - polyTap.x, l.y - polyTap.y) < 8;
    polyTap = { ...l, t: now };
    if ((Math.hypot(l.x - first.x, l.y - first.y) < 16 && selDraft.length > 3) || dbl) { closePoly(); return; }
    selDraft[selDraft.length - 1] = p; selDraft.push({ ...p });
    requestRender();
  }
  function closePoly() {
    const pts = selDraft ? selDraft.slice(0, -1) : [];
    selDraft = null; mode = null;
    if (pts.length >= 3) setSelection([pts], selOp); else { toast('A shape needs at least three corners', { ms: 1500 }); renderOpts(); requestRender(); }
  }
  /** Magic wand / same colour at painting point p (combined with the selection by the current mode). */
  function wandAt(p) {
    if (p.x >= 0 && p.y >= 0 && p.x < doc.w && p.y < doc.h) {
      const mask = painter.wandMask(p.x, p.y, { tolerance: wandTol, sampleAll: wandAll, contiguous: selMode === 'wand' });
      if (mask) painter.setSelectionMask(mask, selOp);
      if (!painter.sel) toast('Nothing like that colour there', { ms: 1500 });
    } else if (selOp === 'new') painter.setSelection(null);
    renderOpts(); requestRender();
  }
  function chooseTolerance() {
    const s = sheet({ title: 'Tolerance' });
    const r = h('input', { type: 'range', class: 'slider', min: 0, max: 160, step: 1, value: wandTol, 'aria-label': 'Tolerance' }), val = h('span', { class: 'val' }, String(wandTol));
    r.oninput = () => { wandTol = +r.value; val.textContent = r.value; settings.set('wandTol', wandTol); renderOpts(); };
    s.body.append(h('p', {}, 'How alike a colour must be to the one you tap to be selected. Low: only that exact colour. High: similar colours too.'), h('div', { class: 'bs-row' }, h('span', { class: 'bs-lbl' }, 'Tolerance'), r, val));
  }
  function openEdges() {
    if (!painter.sel) return;
    const s = sheet({ title: 'Selection edges' });
    let n = settings.get('edgePx', 8);
    const r = h('input', { type: 'range', class: 'slider', min: 1, max: 100, step: 1, value: n, 'aria-label': 'Pixels' }), val = h('span', { class: 'val' }, n + ' px');
    r.oninput = () => { n = +r.value; val.textContent = n + ' px'; settings.set('edgePx', n); };
    const go = fn => () => { s.close(); fn(); renderOpts(); requestRender(); };
    s.body.append(h('div', { class: 'bs-row' }, h('span', { class: 'bs-lbl' }, 'How much'), r, val),
      h('div', { class: 'export-grid' },
        h('button', { class: 'btn ghost', onclick: go(() => painter.featherSelection(n)) }, '🌫️ Feather (soft edge)'),
        h('button', { class: 'btn ghost', onclick: go(() => painter.growSelection(n)) }, '➕ Grow'),
        h('button', { class: 'btn ghost', onclick: go(() => { if (!painter.growSelection(-n)) toast('Shrunk to nothing: the selection is gone', { ms: 2000 }); }) }, '➖ Shrink')),
      h('p', { class: 'hint' }, 'Feather fades painting, fills and moves out at the edge instead of stopping hard.'));
  }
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
    // (pasted pictures and text always land, even when not moved)
    const label = painter.floating.pasted ? painter.floating.label || 'Paste' : 'Transform';
    const pasted = painter.floating.pasted;
    const en = painter.commitFloating(label);
    if (en && (moved || pasted)) pixel(en);
    renderOpts(); requestRender();
  }
  function cancelFloating() {
    const pasted = painter.floating && painter.floating.pasted;
    painter.cancelFloating();
    if (pasted) hist.undo(); // take the empty pasted layer away again
    renderOpts(); requestRender();
  }
  // Copy goes to the Dev Lab clipboard too, so it pastes into Pixel Art, Tileset Creator or Storyboard.
  function copy() {
    clipboard = { ...painter.copySelection(), time: Date.now() };
    const mine = clipboard;
    labclip.copyPicture(clipboard.canvas, { from: 'Studio Art', name: doc.name || '' }).then(r => {
      if (r.ok) mine.time = r.meta.time; // the same copy: paste it back in its own place
      toast(r.ok ? 'Copied: paste it here or in any Dev Lab tool' : 'Copied (here only: ' + r.reason + ')', { ms: 1800 });
    }).catch(() => toast('Copied', { ms: 1200 }));
    renderOpts();
  }
  function cut() { copy(); clearSel('Cut'); }
  function clearSel(label = 'Delete') { const en = painter.clearSelected(); if (en) { en.label = label; pixel(en); } }
  /** Paste: the newest copy, from this painting or any Dev Lab tool (or another app with Ctrl+V). */
  async function paste(e) {
    const outside = e ? await labclip.pictureFromPasteEvent(e) : null;
    const meta = outside || await labclip.peek();
    if (!outside && clipboard && (!meta || meta.time <= clipboard.time)) return pasteHere();
    const pic = outside || await labclip.readPicture();
    if (!pic) { if (clipboard) pasteHere(); else toast('Nothing to paste yet: copy something in any Dev Lab tool first'); return; }
    // Pixel art comes in big and crisp (whole-number scale, no blur); anything else as it is.
    const c = pic.pixel ? labclip.scaleCrisp(pic.canvas, labclip.crispFactor(pic.w, pic.h, doc.w, doc.h)) : pic.canvas;
    if (placeFloating(c, pic.from ? `Pasted from ${pic.from}` : 'Pasted', 'Paste')) {
      toast(`Pasted ${labclip.describe(pic)}: move or resize it, then ✓ Done`, { ms: 2500 });
    }
  }
  function pasteHere() {
    if (!clipboard) return;
    if (doc.layers.length >= maxLayersFor(doc.w, doc.h)) { toast('No room for another layer: merge or delete one first', { type: 'warn' }); return; }
    finishFloating();
    const l = newLayer('Pasted');
    const i = doc.layers.findIndex(x => x.id === doc.active) + 1;
    structural('New layer', () => { doc.layers.splice(i, 0, l); doc.active = l.id; });
    if (tool !== 'select') setTool('select'); // switch first: switching tools lands anything floating
    painter.setSelection(null);
    const box = { ...clipboard.box };
    if (box.x + box.w > doc.w || box.y + box.h > doc.h) { box.x = Math.max(0, Math.round((doc.w - box.w) / 2)); box.y = Math.max(0, Math.round((doc.h - box.h) / 2)); }
    painter.float(clipboard.canvas, box);
    painter.floating.pasted = true;
    renderOpts();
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
  /** Alpha lock ("paint inside") on the active layer: undoable, like the switch in Layers. */
  function toggleAlphaLock() {
    const l = painter.layer(); if (!l) return;
    structural(l.alphaLock ? 'Alpha lock off' : 'Alpha lock on', () => { l.alphaLock = !l.alphaLock; });
    toast(l.alphaLock ? `Alpha lock on: painting stays on what "${l.name}" already has` : 'Alpha lock off', { ms: 1800 });
    renderOpts();
  }
  function setActive(id) { finishFloating(); doc.active = id; painter.rebuild(); timeline.apply(); panel.update(); renderOpts(); touch(); }
  function afterChange() { timeline.apply(); panel.update(); syncAlphaChip(); requestRender(); touch(); rec.changed(); }
  let alphaShown = null;
  function syncAlphaChip() { const l = painter.layer(), v = l ? l.id + ':' + l.alphaLock : ''; if (v !== alphaShown) { alphaShown = v; renderOpts(); } }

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
      { icon: '🎚️', label: 'Adjust colours and filters', hint: 'Hue, brightness, contrast · blur, sharpen, noise, posterise, pixelate, invert', action: adjustMenu },
      { icon: '📥', label: 'Add a picture or text', hint: 'A file, a Pixel Art sprite, a level, a reference to look at, or words', action: addMenu },
      { icon: '📐', label: 'Guides and checks', hint: 'Perspective, symmetry, thirds, greyscale, squint, flip the view', action: openChecks },
      { icon: '🎬', label: 'Animation', hint: doc.anim && doc.anim.on ? 'On: each layer is a frame' : 'Turn layers into frames: flip book, onion skins, GIF and sprite sheets', action: toggleAnimation },
      { icon: '🔲', label: 'Thumbnail sheet', hint: doc.thumbs ? `${doc.thumbs.cols} × ${doc.thumbs.rows} boxes` : 'Lots of small boxes for quick ideas', action: openThumbs },
      { icon: '🎞️', label: 'Timelapse', hint: rec.on ? 'Watch this painting being made, save it as a video' : 'Recording is off', action: () => { openTimelapse(rec, settings); } },
      { icon: '📄', label: 'Paper and background', hint: (doc.paper ? doc.paper : 'See-through') + ' · textures, skies, grids, comic pages', action: choosePaper },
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
      { icon: '🔤', label: 'Text', hint: 'Words in a font, with an outline if you like (T)', action: openTextTool },
    ]);
  }
  function adjustMenu() {
    menuSheet('Adjust colours and filters', [
      { icon: '🎚️', label: 'Adjust colours', hint: 'Hue, strength, brightness, contrast of this layer', action: () => openAdjust(painter, { onApply: en => pixel(en) }) },
      { separator: true },
      ...FILTERS.map(f => ({ icon: f.icon, label: f.label, hint: f.hint, action: () => openFilter(painter, f.id, { onApply: en => pixel(en) }) })),
    ]);
  }
  function openTextTool() {
    finishFloating();
    openText({ color, settings, maxSize: Math.max(64, Math.round(Math.min(doc.w, doc.h) / 2)), onPlace: (canvas, text) => placeFloating(canvas, ('Text: ' + text.replace(/\s+/g, ' ')).slice(0, 40), 'Text') });
  }
  /** A picture on a new layer, floating (ready to move, resize, turn); Cancel takes it and the layer away. */
  function placeFloating(canvas, name, label = 'Paste') {
    if (doc.layers.length >= maxLayersFor(doc.w, doc.h)) { toast('No room for another layer: merge or delete one first', { type: 'warn' }); return false; }
    finishFloating();
    const l = newLayer(name);
    const i = doc.layers.findIndex(x => x.id === doc.active) + 1;
    structural('New layer', () => { doc.layers.splice(i, 0, l); doc.active = l.id; });
    if (tool !== 'select') setTool('select'); // (switching tools lands anything floating, so switch first)
    painter.setSelection(null);
    const k = Math.min(1, (doc.w * 0.9) / canvas.width, (doc.h * 0.9) / canvas.height);
    let c = canvas;
    if (k < 1) { c = document.createElement('canvas'); c.width = Math.max(1, Math.round(canvas.width * k)); c.height = Math.max(1, Math.round(canvas.height * k)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, c.width, c.height); }
    painter.float(c, { x: Math.round((doc.w - c.width) / 2), y: Math.round((doc.h - c.height) / 2), w: c.width, h: c.height });
    painter.floating.pasted = true; painter.floating.label = label;
    renderOpts();
    requestRender();
    return true;
  }
  function toggleAnimation() {
    if (doc.anim && doc.anim.on) { timeline.openSettings(); return; }
    finishFloating();
    const first = !doc.anim;
    startAnimation(doc); touch(); timeline.apply(); renderOpts(); fitSoon();
    if (first) toast(doc.layers.length > 1 ? 'Animation on: each layer is now a frame (bottom first). ⚙️ in the timeline: background that stays, speed, onion skins' : 'Animation on: draw frame 1, then ＋ for the next frame', { ms: 6000 });
  }
  function fitPersp() {
    const b = perspBounds(doc.persp, doc.w, doc.h);
    const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.min((vw - 48) / b.w, (vh - 48) / b.h)));
    v = { ...v, zoom: z, rot: 0, flip: false, x: (vw - b.w * z) / 2 - b.x * z, y: (vh - b.h * z) / 2 - b.y * z };
    requestRender();
  }
  function setPersp(p) {
    doc.persp = p ? cleanPersp(p, doc.w, doc.h) : null;
    if (!doc.persp) perspEdit = false;
    touch(); renderOpts(); requestRender();
  }
  /** Background presets go on a locked layer at the bottom (replacing an earlier preset layer). */
  function applyBackground(id) {
    const b = bgById(id); if (!b) return;
    finishFloating();
    const name = (BG_PREFIX + b.label).slice(0, 40);
    const old = doc.layers[0] && doc.layers[0].name.startsWith(BG_PREFIX) ? doc.layers[0] : null;
    if (old) {
      const px = painter.paintLayer(old.id, g => { g.clearRect(0, 0, doc.w, doc.h); drawBackground(g, id, doc.w, doc.h); });
      structural('Background', () => { old.name = name; old.visible = true; }, px);
    } else {
      if (doc.layers.length >= maxLayersFor(doc.w, doc.h)) { toast('No room for a background layer: merge or delete one first', { type: 'warn' }); return; }
      const l = newLayer(name, { locked: true });
      drawBackground(painter.canvasOf(l.id).getContext('2d'), id, doc.w, doc.h);
      painter.dirtyLayers.add(l.id);
      structural('Background', () => { doc.layers.unshift(l); if (doc.anim && doc.anim.on) doc.anim.bg = true; });
    }
    toast(bgIsOverlay(id) ? 'Guide added on a locked layer at the bottom (hide it before exporting if you like)' : 'Background added on a locked layer at the bottom', { ms: 3500 });
  }
  function openChecks() {
    const s = sheet({ title: 'Guides and checks' });
    s.body.append(
      h('h3', {}, 'Guides'),
      row('Perspective', segmented(PERSPECTIVES.map(x => ({ value: x.id, label: x.label })), doc.persp ? doc.persp.kind : 'off', val => {
        setPersp(val === 'off' ? null : (doc.persp && doc.persp.kind === val ? doc.persp : defaultPersp(val, doc.w, doc.h)));
        if (val !== 'off') toast('Strokes snap to the perspective. "✥ Move points" in the bar above the sliders moves the vanishing points', { ms: 4500 });
      }, 'Perspective'), 'Guide lines to vanishing points; strokes and lines snap to them'),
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
    const s = sheet({ title: 'Paper and background', wide: true });
    s.body.append(h('div', { class: 'paper-row' }, ...[...PAPERS, null].map(c => h('button', { class: 'paper-sw' + (c === null ? ' clear' : ''), 'aria-checked': String(c === doc.paper), role: 'radio', 'aria-label': c === null ? 'See-through (no paper)' : 'Paper ' + c, style: c ? { background: c } : null,
      onclick: () => { s.close(); const old = doc.paper; doc.paper = c; painter.rebuild(); requestRender(); touch(); hist.push({ label: 'Paper', undo: () => { doc.paper = old; painter.rebuild(); afterChange(); }, redo: () => { doc.paper = c; painter.rebuild(); afterChange(); } }); } }))),
      h('p', { class: 'hint' }, 'The paper sits under every layer. See-through paper exports as a PNG with a transparent background.'),
      h('h3', {}, 'Backgrounds'),
      h('p', { class: 'hint' }, 'A texture, sky or guide sheet on a locked layer at the bottom: hide it, fade it, or unlock it to paint on it. Undo takes it away.'),
      backgroundTiles(id => { s.close(); applyBackground(id); }, { paper: doc.paper }));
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
    if (mod && k === 'v') return; // the paste event does it (it can bring a picture from another app too)
    if (mod && k === 't') { e.preventDefault(); setTool('select'); startTransform(); return; }
    if (mod || e.altKey) return;
    if (e.key === 'Enter' && painter.floating) { e.preventDefault(); finishFloating(); return; }
    if (e.key === 'Enter' && selDraft && selMode === 'poly') { e.preventDefault(); closePoly(); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (timeline.playing) timeline.stop(); else if (perspEdit) { perspEdit = false; renderOpts(); requestRender(); } else if (selDraft) { selDraft = null; renderOpts(); requestRender(); } else if (painter.floating) cancelFloating(); else if (painter.sel) deselect(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && painter.sel) { e.preventDefault(); clearSel(); return; }
    if (e.key === ' ') { e.preventDefault(); if (!spaceDown) { spaceDown = true; view.style.cursor = 'grab'; } return; }
    if (k === 'b') setTool('brush'); else if (k === 'e') setTool('eraser'); else if (k === 's') setTool('select');
    else if (k === 'g') { shapeMode = 'bucket'; settings.set('shapeMode', 'bucket'); setTool('shape'); }
    else if (k === 'u') setTool('shape');
    else if (k === 'i') { prevTool = tool === 'pick' ? prevTool : tool; setTool('pick'); }
    else if (k === 'h') { v = flipAt(v, vw / 2, vh / 2); requestRender(); }
    else if ((e.key === ',' || e.key === '.') && doc.anim && doc.anim.on) timeline.step(e.key === ',' ? -1 : 1);
    else if (k === 'p' && doc.anim && doc.anim.on) (timeline.playing ? timeline.stop() : timeline.play());
    else if (k === 't') openTextTool();
    else if (e.key === '/') toggleAlphaLock();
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
  // Ctrl+V: the paste event (not the key), so a screenshot copied in another app can come in too.
  const onPaste = e => { if (e.target && e.target.closest && e.target.closest('input, textarea, [contenteditable]')) return; e.preventDefault(); paste(e); };
  document.addEventListener('paste', onPaste);
  labclip.peek().then(m => { clipMeta = m; if (m && !destroyed) renderOpts(); }).catch(() => {});
  const stopClipWatch = labclip.onChange(m => { clipMeta = m; if (!destroyed) renderOpts(); });
  document.addEventListener('keyup', onKeyUp);
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flush);

  setColor(color, false);
  setTool(tool);
  resize(); fit();
  timeline.apply();
  if (doc.ref) showReference(doc.ref).catch(() => {});
  // A background chosen on the New painting screen.
  const nb = settings.get('newBg', null);
  if (nb && nb.pid === doc.id) { settings.remove('newBg'); if (bgById(nb.id)) applyBackground(nb.id); }

  return {
    doc, painter, history: hist, settings,
    get tool() { return tool; }, get view() { return { ...v }; }, get color() { return color; }, get clipboard() { return clipboard; },
    setTool, setColor, save: flush, fit, finishFloating, deselect, timelapse: rec, setChecks, get checks() { return { grey, squint, guide }; },
    // Used by Art School lessons (js/course.js) to set things up for the learner.
    host, setActive, structural,
    setBrush(id, o = {}) {
      const b = brushById(id); if (!b || b.id !== id) return;
      if (b.erase) { eraserId = id; settings.set('eraser', id); } else { brushId = id; settings.set('brush', id); }
      const patch = {}; if (o.size != null) patch.size = o.size; if (o.opacity != null) patch.opacity = o.opacity;
      if (Object.keys(patch).length) saveBrush(id, patch);
      setTool(b.erase ? 'eraser' : 'brush');
    },
    setShapeMode(m, o = {}) {
      if (!SHAPE_MODES.some(x => x.id === m)) return;
      shapeMode = m; settings.set('shapeMode', m);
      if (o.fill != null) { shapeFill = !!o.fill; settings.set('shapeFill', shapeFill); }
      setTool('shape');
    },
    setSymmetry(s) { if (!SYMMETRY.some(x => x.id === s)) return; painter.symmetry = s; settings.set('symmetry', s); requestRender(); },
    setGuide(g) { if (!GUIDES.some(x => x.id === g)) return; guide = g; settings.set('guide', g); requestRender(); },
    flipView() { v = flipAt(v, vw / 2, vh / 2); requestRender(); }, get flipped() { return !!v.flip; },
    openLayers: () => layersTool.click(), openColour: () => colorTool.click(),
    timeline, setPersp, applyBackground, toggleAlphaLock, placeFloating, toggleAnimation, openTextTool, closePoly,
    get selMode() { return selMode; }, setSelMode(m) { selMode = m; settings.set('selMode', m); selDraft = null; setTool('select'); }, setSelOp(o) { selOp = o; renderOpts(); },
    get perspEdit() { return perspEdit; }, setPerspEdit(on) { perspEdit = !!on; if (on) fitPersp(); renderOpts(); requestRender(); },
    get playing() { return timeline.playing; }, get selDraft() { return selDraft; },
    destroy() {
      rec.destroy(); timeline.stop(); clearTimeout(quickTimer);
      destroyed = true; ro.disconnect(); mq.removeEventListener('change', onWide); clearInterval(antsTimer);
      document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('paste', onPaste); stopClipWatch();
      document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush);
    },
  };
}
