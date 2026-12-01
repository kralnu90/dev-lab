// The board editor: the panel grid (add, reorder, duplicate, delete) and the panel view (sketch + details).
// Board changes (adding, moving, deleting panels, changing the shape) have their own undo; drawing has an
// undo history per panel for as long as the board is open. Everything autosaves.
import { h, toast, menuSheet, promptSheet, confirmSheet, sheet, segmented, pickFiles } from '../../tileset-creator/js/ui.js';
import { History } from '../../tileset-creator/js/history.js';
import { saveBoard, deleteBoard } from './storage.js';
import { SHOTS, MOVES, TRANSITIONS, PAPERS, ASPECTS, DUR_MIN, DUR_MAX, MAX_PANELS, MAX_LINES, aspectOf, newPanel, clonePanel, snapshotPanels,
  movePanel, insertPanel, removePanel, totalDuration, fmtTime, panelSummary, speakers, readingTime, cleanDuration } from './model.js';
import { panelCanvas, panelImages, bitmapOf, coverOf, fitPicture, refitLayer } from './render.js';
import { Sketch, TOOLS, COLORS, SIZES, isDark } from './sketch.js';
import { openPlayer } from './play.js';
import { openExport } from './export.js';
import { openHowTo } from './menus.js';

export function openBoard(root, board, { onHome, settings }) {
  const boardHist = new History(60);
  const inkHist = new Map(); // panel id → History of strokes
  let mode = 'board', cur = 0, destroyed = false;
  let saveTimer = 0, saving = Promise.resolve(), dirty = false;
  let sketch = null, sketchAspect = null;
  const saveState = h('span', { class: 'save-state', 'aria-live': 'polite' }, '');
  const view = h('div', { class: 'editor sb-editor' });
  root.replaceChildren(view);

  /* ---------- saving ---------- */
  function touch() {
    dirty = true; board.modified = Date.now();
    saveState.textContent = '…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
  }
  function save() {
    clearTimeout(saveTimer);
    if (!dirty) return saving;
    dirty = false;
    saving = saving.then(async () => {
      try { await saveBoard(board, await coverOf(board)); if (!dirty) saveState.textContent = '✓ Saved'; }
      catch (e) { console.error(e); dirty = true; saveState.textContent = '⚠ Not saved'; toast('Could not save: ' + (e.message || e) + '. Your device may be out of space.', { type: 'error', ms: 7000 }); }
    });
    return saving;
  }
  const flush = async () => { await inkPending; await save(); };

  /* ---------- board-level undo ---------- */
  function structural(label, fn) {
    const before = { panels: snapshotPanels(board.panels), aspect: board.aspect, cur };
    fn();
    const after = { panels: snapshotPanels(board.panels), aspect: board.aspect, cur };
    const apply = s => { board.panels = snapshotPanels(s.panels); if (board.aspect !== s.aspect) { board.aspect = s.aspect; inkHist.clear(); } cur = Math.min(s.cur, board.panels.length - 1); touch(); render(); };
    boardHist.push({ label, undo: () => apply(before), redo: () => apply(after) });
    touch();
  }
  const undoBoard = () => { const e = boardHist.undo(); if (e) toast('Undone: ' + e.label, { ms: 1500 }); };
  const redoBoard = () => { const e = boardHist.redo(); if (e) toast('Redone: ' + e.label, { ms: 1500 }); };

  const addPanel = (at = board.panels.length, from = null) => {
    if (board.panels.length >= MAX_PANELS) { toast(`A board can have up to ${MAX_PANELS} panels`, { type: 'warn' }); return false; }
    const p = from ? clonePanel(from, { newId: true }) : newPanel({ duration: settings.get('defaultDuration', 3), paper: board.panels[Math.max(0, at - 1)]?.paper || PAPERS[0] });
    structural(from ? 'Duplicate panel' : 'Add panel', () => { board.panels = insertPanel(board.panels, at, p); cur = at; });
    return true;
  };
  const deletePanel = async i => {
    const p = board.panels[i];
    const hasStuff = p.ink || p.bg || p.action.trim() || p.dialogue.length;
    if (hasStuff && board.panels.length > 1 && !(await confirmSheet({ title: `Delete panel ${i + 1}?`, message: 'You can undo this with ↶ on the board.', confirmLabel: 'Delete', danger: true }))) return;
    structural('Delete panel', () => { board.panels = removePanel(board.panels, i); cur = Math.min(i, board.panels.length - 1); });
    inkHist.delete(p.id);
    if (mode === 'panel') showPanel(cur); else render();
  };

  /* ---------- board view ---------- */
  function renderBoard() {
    mode = 'board';
    document.body.classList.remove('in-panel');
    const undoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', disabled: !boardHist.canUndo, onclick: undoBoard }, '↶');
    const redoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', disabled: !boardHist.canRedo, onclick: redoBoard }, '↷');
    boardHist.onChange = () => { undoBtn.disabled = !boardHist.canUndo; redoBtn.disabled = !boardHist.canRedo; };
    const grid = h('div', { class: 'panel-grid', style: { '--ar': aspectOf(board.aspect).w / aspectOf(board.aspect).h } });
    board.panels.forEach((p, i) => grid.append(panelCard(p, i)));
    if (board.panels.length < MAX_PANELS) grid.append(h('button', { class: 'pcard add-card', 'aria-label': 'Add a panel', onclick: () => { if (addPanel()) showPanel(cur); } }, h('span', { class: 'add-plus' }, '＋'), h('span', {}, 'Add panel')));
    enableDrag(grid);
    view.replaceChildren(
      h('header', { class: 'ts-top' },
        h('button', { class: 'icon-btn', 'aria-label': 'Home', title: 'Home', onclick: async () => { await flush(); onHome(); } }, '←'),
        h('button', { class: 'proj-btn', 'aria-label': 'Board menu', onclick: boardMenu }, h('span', { class: 'pnames' }, h('span', { class: 'pname' }, board.name), h('span', { class: 'plevel' }, `${board.panels.length} panel${board.panels.length === 1 ? '' : 's'} · ${fmtTime(totalDuration(board))} · ${board.aspect}`)), h('span', { class: 'caret' }, '▾')),
        saveState,
        h('div', { class: 'top-right' }, undoBtn, redoBtn,
          h('button', { class: 'icon-btn play-top', 'aria-label': 'Play', title: 'Play the animatic', onclick: () => play(0) }, '▶'),
          h('button', { class: 'icon-btn export-btn', 'aria-label': 'Export', title: 'Export', onclick: () => openExport(board, settings, { onFlush: flush }) }, '⤓', h('span', { class: 'lbl' }, ' Export')))),
      h('div', { class: 'board-body' }, grid,
        h('p', { class: 'hint center' }, 'Tap a panel to draw and write. Press and hold (or drag with a mouse) to move it.')));
  }

  function panelCard(p, i) {
    const thumb = h('canvas', { class: 'pc-thumb', width: 320, height: Math.round(320 * aspectOf(board.aspect).h / aspectOf(board.aspect).w) });
    panelCanvas(p, board.aspect, 320).then(c => { thumb.width = c.width; thumb.height = c.height; thumb.getContext('2d').drawImage(c, 0, 0); });
    const sum = panelSummary(p);
    const shot = SHOTS.find(s => s.id === p.shot);
    const move = MOVES.find(m => m.id === p.move);
    return h('div', { class: 'pcard', dataset: { i: String(i) } },
      h('button', { class: 'pc-main', 'aria-label': `Panel ${i + 1}${sum.text && !sum.dim ? ': ' + sum.text.slice(0, 60) : ''}`, onclick: e => { if (grid_dragged()) { e.preventDefault(); return; } showPanel(i); } },
        h('span', { class: 'pc-frame' }, thumb, h('span', { class: 'pc-num' }, String(i + 1)), p.transition !== 'cut' ? h('span', { class: 'pc-trans', title: TRANSITIONS.find(t => t.id === p.transition).label }, p.transition === 'fade' ? 'Fade' : 'From black') : null),
        h('span', { class: 'pc-meta' }, [shot && shot.short, fmtTime(p.duration), p.move !== 'static' && move.icon].filter(Boolean).join(' · ')),
        h('span', { class: 'pc-text' + (sum.dim ? ' dim' : '') }, sum.text || ' ')),
      h('button', { class: 'icon-btn pc-more', 'aria-label': `Options for panel ${i + 1}`, onclick: () => panelMenu(i) }, '⋯'));
  }

  function panelMenu(i) {
    menuSheet(`Panel ${i + 1}`, [
      { icon: '✏️', label: 'Open', action: () => showPanel(i) },
      { icon: '▶', label: 'Play from here', action: () => play(i) },
      { icon: '⧉', label: 'Duplicate', action: () => { addPanel(i + 1, board.panels[i]); render(); } },
      { icon: '＋', label: 'Add a panel after this one', action: () => { addPanel(i + 1); render(); } },
      { icon: '⬅️', label: 'Move earlier', disabled: i === 0, action: () => { structural('Move panel', () => { board.panels = movePanel(board.panels, i, i - 1); }); render(); } },
      { icon: '➡️', label: 'Move later', disabled: i === board.panels.length - 1, action: () => { structural('Move panel', () => { board.panels = movePanel(board.panels, i, i + 1); }); render(); } },
      { icon: '🗑️', label: 'Delete', danger: true, action: () => deletePanel(i) },
    ]);
  }

  function boardMenu() {
    menuSheet(board.name, [
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename storyboard', value: board.name }); if (!n) return; board.name = n.slice(0, 60); touch(); render(); } },
      { icon: '🖼️', label: 'Screen shape', hint: `Now ${aspectOf(board.aspect).label}`, action: chooseShape },
      { icon: '▶', label: 'Play from the start', action: () => play(0) },
      { icon: '❓', label: 'How to use', action: openHowTo },
      { separator: true },
      { icon: '🗑️', label: 'Delete this storyboard', danger: true, action: async () => {
        if (!(await confirmSheet({ title: `Delete "${board.name}"?`, message: 'It is removed from this device with all its panels. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
        clearTimeout(saveTimer); dirty = false; await saving; await deleteBoard(board.id); onHome();
      } },
    ]);
  }

  function chooseShape() {
    const s = sheet({ title: 'Screen shape' });
    s.body.append(
      h('p', {}, 'Drawings and pictures are redrawn to fit the new shape, whole and centred (nothing is cut off). You can undo this.'),
      h('div', { class: 'grid two' }, ...ASPECTS.map(a => h('button', { class: 'tile' + (a.id === board.aspect ? ' on' : ''), 'aria-pressed': String(a.id === board.aspect), onclick: async () => {
        s.close();
        if (a.id === board.aspect) return;
        toast('Changing the shape…', { ms: 1500 });
        const refit = await Promise.all(board.panels.map(async p => ({ ink: await refitLayer(p.ink, a.id), bg: await refitLayer(p.bg, a.id) })));
        structural('Change shape', () => { board.aspect = a.id; board.panels = board.panels.map((p, k) => ({ ...clonePanel(p), ...refit[k] })); });
        inkHist.clear(); sketch && sketch.destroy(); sketch = null;
        render();
      } }, h('span', { class: 'ico shape-ico', style: { aspectRatio: `${a.w} / ${a.h}` } }), h('span', { class: 'lbl' }, a.label), h('span', { class: 'sub' }, a.sub)))));
  }

  /* drag to reorder: mouse drags straight away, touch after a short press */
  let dragged = false;
  const grid_dragged = () => { const d = dragged; dragged = false; return d; };
  function enableDrag(grid) {
    let st = null;
    const cards = () => [...grid.querySelectorAll('.pcard:not(.add-card)')];
    const targetIndex = (x, y) => {
      const cs = cards(); let best = st.from, bd = Infinity;
      cs.forEach((c, k) => { const r = c.getBoundingClientRect(); const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)); if (d < bd) { bd = d; best = k; } });
      return best;
    };
    const startDrag = () => {
      st.active = true; dragged = true;
      const r = st.card.getBoundingClientRect();
      st.ghost = st.card.cloneNode(true); st.ghost.classList.add('drag-ghost');
      Object.assign(st.ghost.style, { width: r.width + 'px', left: r.left + 'px', top: r.top + 'px' });
      st.dx = st.x - r.left; st.dy = st.y - r.top;
      document.body.append(st.ghost);
      st.card.classList.add('dragging');
      navigator.vibrate && navigator.vibrate(15);
    };
    grid.addEventListener('pointerdown', e => {
      const card = e.target.closest('.pcard:not(.add-card)');
      if (!card || e.target.closest('.pc-more') || e.button > 0) return;
      st = { card, from: +card.dataset.i, x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse', active: false };
      if (st.touch) st.timer = setTimeout(() => { if (st && !st.active) startDrag(); }, 380);
    });
    grid.addEventListener('pointermove', e => {
      if (!st || e.pointerId !== st.id) return;
      const moved = Math.hypot(e.clientX - st.x, e.clientY - st.y);
      if (!st.active) {
        if (st.touch) { if (moved > 10) { clearTimeout(st.timer); st = null; } return; } // a scroll, not a drag
        if (moved < 6) return;
        st.x = e.clientX; st.y = e.clientY; startDrag();
        try { grid.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      st.ghost.style.left = e.clientX - st.dx + 'px'; st.ghost.style.top = e.clientY - st.dy + 'px';
      const to = targetIndex(e.clientX, e.clientY);
      cards().forEach((c, k) => { c.classList.toggle('drop-before', k === to && to < st.from); c.classList.toggle('drop-after', k === to && to > st.from); });
      st.to = to;
      // Scroll the board when dragging near the top or bottom edge.
      const body = grid.parentElement, br = body.getBoundingClientRect();
      if (e.clientY < br.top + 40) body.scrollTop -= 12; else if (e.clientY > br.bottom - 40) body.scrollTop += 12;
    });
    const end = e => {
      if (!st || (e && e.pointerId !== st.id)) return;
      clearTimeout(st.timer);
      const s = st; st = null;
      if (!s.active) return;
      s.ghost.remove();
      if (s.to != null && s.to !== s.from) { structural('Move panel', () => { board.panels = movePanel(board.panels, s.from, s.to); }); }
      render();
      setTimeout(() => { dragged = false; }, 50);
    };
    grid.addEventListener('pointerup', end);
    grid.addEventListener('pointercancel', e => { if (st && st.active) end(e); else if (st) { clearTimeout(st.timer); st = null; } });
    // Once a touch drag has started, stop the page scrolling under the finger.
    grid.addEventListener('touchmove', e => { if (st && st.active) e.preventDefault(); }, { passive: false });
    grid.addEventListener('contextmenu', e => { if (st) e.preventDefault(); });
  }

  /* ---------- panel view ---------- */
  let inkPending = Promise.resolve();

  function histFor(p) {
    let hh = inkHist.get(p.id);
    if (!hh) { hh = new History(40); inkHist.set(p.id, hh); }
    return hh;
  }

  function ensureSketch() {
    if (sketch && sketchAspect === board.aspect) return sketch;
    sketch && sketch.destroy();
    const a = aspectOf(board.aspect);
    sketch = new Sketch(document.createElement('div'), a.w, a.h);
    sketchAspect = board.aspect;
    sketch.tool = settings.get('tool', 'pen'); sketch.color = settings.get('color', COLORS[0]); sketch.size = settings.get('size', 4);
    sketch.onStroke = entry => {
      const p = board.panels[cur];
      const hh = histFor(p);
      hh.push({ label: entry.label, undo: () => { entry.undo(); storeInk(p); }, redo: () => { entry.redo(); storeInk(p); } });
      storeInk(p);
    };
    return sketch;
  }
  function storeInk(p) {
    const sk = sketch;
    inkPending = inkPending.then(async () => {
      const blank = sk.isBlank();
      p.ink = blank ? null : await sk.inkBlob();
      touch();
    }).catch(e => console.error(e));
    return inkPending;
  }

  async function showPanel(i) {
    await inkPending;
    cur = Math.max(0, Math.min(board.panels.length - 1, i));
    mode = 'panel';
    document.body.classList.add('in-panel');
    const p = board.panels[cur];
    const sk = ensureSketch();
    sk.pressure = settings.get('pressure', true);
    const [imgs, onionC] = await Promise.all([panelImages(p), settings.get('onion', false) && cur > 0 ? panelCanvas(board.panels[cur - 1], board.aspect) : null]);
    if (destroyed || board.panels[cur] !== p || mode !== 'panel') return;
    sk.setBackground(p.paper, imgs.bg); sk.loadInk(imgs.ink); sk.setOnion(onionC);
    renderPanelView(p);
  }

  function renderPanelView(p) {
    const i = cur, hh = histFor(p);
    const undoBtn = h('button', { class: 'tool', 'aria-label': 'Undo drawing', title: 'Undo (Ctrl+Z)', disabled: !hh.canUndo, onclick: () => hh.undo() }, h('span', { class: 'ti' }, '↶'), h('span', { class: 'tl' }, 'Undo'));
    const redoBtn = h('button', { class: 'tool', 'aria-label': 'Redo drawing', title: 'Redo (Ctrl+Shift+Z)', disabled: !hh.canRedo, onclick: () => hh.redo() }, h('span', { class: 'ti' }, '↷'), h('span', { class: 'tl' }, 'Redo'));
    hh.onChange = () => { undoBtn.disabled = !hh.canUndo; redoBtn.disabled = !hh.canRedo; };
    const toolBtns = Object.entries(TOOLS).map(([id, t]) => h('button', { class: 'tool' + (sketch.tool === id ? ' on' : ''), 'aria-pressed': String(sketch.tool === id), dataset: { tool: id }, onclick: () => setTool(id) }, h('span', { class: 'ti' }, t.icon), h('span', { class: 'tl' }, t.label)));
    const swatch = h('span', { class: 'swatch-dot', style: { background: sketch.color, width: Math.min(24, 6 + sketch.size) + 'px', height: Math.min(24, 6 + sketch.size) + 'px' } });
    const colorBtn = h('button', { class: 'tool', 'aria-label': 'Colour and size', onclick: openColors }, h('span', { class: 'ti swatch-wrap' }, swatch), h('span', { class: 'tl' }, 'Colour'));
    function setTool(id) {
      sketch.tool = id; settings.set('tool', id);
      toolBtns.forEach(b => { const on = b.dataset.tool === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    }
    function openColors() {
      const s = sheet({ title: 'Colour and size' });
      const sw = COLORS.map(c => h('button', { class: 'color-sw' + (c === sketch.color ? ' on' : ''), style: { background: c }, 'aria-label': 'Colour ' + c, 'aria-pressed': String(c === sketch.color), onclick: () => { sketch.color = c; settings.set('color', c); if (sketch.tool === 'eraser') setTool('pen'); refresh(); } }));
      const custom = h('input', { type: 'color', class: 'color-custom', value: sketch.color, 'aria-label': 'Any colour' });
      custom.oninput = () => { sketch.color = custom.value; settings.set('color', custom.value); refresh(); };
      const sizes = SIZES.map(z => h('button', { class: 'size-sw' + (z === sketch.size ? ' on' : ''), 'aria-label': 'Size ' + z, 'aria-pressed': String(z === sketch.size), onclick: () => { sketch.size = z; settings.set('size', z); refresh(); } }, h('span', { style: { width: Math.min(30, z) + 'px', height: Math.min(30, z) + 'px' } })));
      function refresh() {
        sw.forEach((b, k) => { const on = COLORS[k] === sketch.color; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        sizes.forEach((b, k) => { const on = SIZES[k] === sketch.size; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        swatch.style.background = sketch.color; swatch.style.width = swatch.style.height = Math.min(24, 6 + sketch.size) + 'px';
      }
      s.body.append(h('div', { class: 'color-grid' }, ...sw, custom), h('h3', {}, 'Size'), h('div', { class: 'size-row' }, ...sizes),
        h('p', { class: 'hint' }, 'Pen lines follow pen pressure; Marker is see-through and twice as wide; Eraser uses the size too.'));
    }

    // Details
    const shotSel = h('select', { class: 'field sel', 'aria-label': 'Shot type' }, ...SHOTS.map(s => h('option', { value: s.id, selected: s.id === p.shot }, s.label)));
    shotSel.onchange = () => { p.shot = shotSel.value; touch(); updateTitle(); };
    const moveSel = h('select', { class: 'field sel', 'aria-label': 'Camera move' }, ...MOVES.map(m => h('option', { value: m.id, selected: m.id === p.move }, `${m.icon} ${m.label}`)));
    moveSel.onchange = () => { p.move = moveSel.value; touch(); };
    const durIn = h('input', { class: 'field num', type: 'number', min: DUR_MIN, max: DUR_MAX, step: 0.5, value: p.duration, 'aria-label': 'Time (seconds)' });
    const setDur = v => { p.duration = cleanDuration(v, p.duration); durIn.value = p.duration; touch(); updateReading(); };
    durIn.onchange = () => setDur(+durIn.value);
    const transSeg = segmented(TRANSITIONS.map(t => ({ value: t.id, label: t.label })), p.transition, v => { p.transition = v; touch(); }, 'How this panel starts');
    const action = h('textarea', { class: 'field ta', rows: 3, maxlength: 2000, placeholder: p.prompt || 'What happens in this panel?', 'aria-label': 'Action' });
    action.value = p.action;
    action.oninput = () => { p.action = action.value; touch(); };
    const notes = h('textarea', { class: 'field ta', rows: 2, maxlength: 2000, placeholder: 'Sound, music, effects, reminders …', 'aria-label': 'Notes' });
    notes.value = p.notes;
    notes.oninput = () => { p.notes = notes.value; touch(); };

    const listId = 'sb-speakers';
    const datalist = h('datalist', { id: listId }, ...speakers(board).map(n => h('option', { value: n })));
    const lines = h('div', { class: 'lines' });
    const reading = h('p', { class: 'hint reading' });
    function updateReading() {
      const need = readingTime(p);
      reading.replaceChildren();
      if (need > p.duration) reading.append(`These lines need about ${fmtTime(need)} to read. `, h('button', { class: 'btn ghost small', onclick: () => setDur(need) }, `Use ${fmtTime(need)}`));
    }
    function drawLines() {
      lines.replaceChildren(...p.dialogue.map((l, k) => {
        const who = h('input', { class: 'field who', type: 'text', maxlength: 40, value: l.who, placeholder: 'Who', list: listId, 'aria-label': `Line ${k + 1}: who says it` });
        who.oninput = () => { l.who = who.value; touch(); };
        who.onchange = () => { l.who = who.value.trim(); who.value = l.who; touch(); };
        const say = h('textarea', { class: 'field say', rows: 1, maxlength: 400, placeholder: 'What they say', 'aria-label': `Line ${k + 1}: what they say` });
        say.value = l.line;
        say.oninput = () => { l.line = say.value; touch(); updateReading(); };
        return h('div', { class: 'line-row' }, who, say, h('button', { class: 'icon-btn small-btn', 'aria-label': `Remove line ${k + 1}`, onclick: () => { p.dialogue.splice(k, 1); touch(); drawLines(); updateReading(); } }, '✕'));
      }));
      addLine.disabled = p.dialogue.length >= MAX_LINES;
    }
    const addLine = h('button', { class: 'btn ghost small', onclick: () => {
      const prev = p.dialogue[p.dialogue.length - 1];
      // Conversations alternate: suggest the other speaker from the last two lines.
      const names = speakers(board);
      const who = prev ? (names.find(n => n !== prev.who) || '') : (names[0] || '');
      p.dialogue.push({ who, line: '' }); touch(); drawLines();
      const rows = lines.querySelectorAll('.say'); rows[rows.length - 1]?.focus();
    } }, '＋ Add line');
    drawLines(); updateReading();

    const title = h('span', { class: 'pname' });
    const sub = h('span', { class: 'plevel' });
    function updateTitle() {
      title.textContent = `Panel ${cur + 1} of ${board.panels.length}`;
      const s = SHOTS.find(x => x.id === p.shot);
      sub.textContent = s && s.id ? s.label : '';
    }
    updateTitle();

    const host = h('div', { class: 'sketch-host' + (isDark(p.paper) ? ' dark' : '') });
    host.append(sketch.wrap);
    const prevBtn = h('button', { class: 'icon-btn', 'aria-label': 'Previous panel', title: 'Previous panel ([)', disabled: cur === 0, onclick: () => showPanel(cur - 1) }, '◀');
    const nextBtn = h('button', { class: 'icon-btn', 'aria-label': cur === board.panels.length - 1 ? 'Add the next panel' : 'Next panel', title: 'Next panel (])', onclick: () => { if (cur === board.panels.length - 1) { if (!addPanel()) return; } showPanel(cur + 1); } }, cur === board.panels.length - 1 ? '＋' : '▶');

    view.replaceChildren(
      h('header', { class: 'ts-top' },
        h('button', { class: 'icon-btn', 'aria-label': 'Back to the board', title: 'Back to the board', onclick: async () => { await inkPending; render(); } }, '←'),
        h('div', { class: 'proj-btn static' }, h('span', { class: 'pnames' }, title, sub)),
        saveState,
        h('div', { class: 'top-right' }, prevBtn, nextBtn,
          h('button', { class: 'icon-btn', 'aria-label': 'Panel menu', onclick: () => panelViewMenu(p) }, '⋯'))),
      h('div', { class: 'pv-body' },
        h('div', { class: 'pv-left' }, host,
          h('div', { class: 'toolbar sk-tools' }, ...toolBtns, colorBtn, undoBtn, redoBtn)),
        h('div', { class: 'pv-right' },
          h('div', { class: 'card' },
            h('div', { class: 'two-col' },
              h('label', { class: 'fld' }, h('span', {}, '🎥 Shot'), shotSel),
              h('label', { class: 'fld' }, h('span', {}, '🎬 Camera'), moveSel)),
            h('div', { class: 'fld-row' },
              h('span', { class: 'fld-lbl' }, '⏱ Time'),
              h('div', { class: 'bpm' },
                h('button', { class: 'icon-btn small-btn', 'aria-label': 'Shorter', onclick: () => setDur(p.duration - 0.5) }, '−'),
                durIn, h('span', { class: 'dim' }, 's'),
                h('button', { class: 'icon-btn small-btn', 'aria-label': 'Longer', onclick: () => setDur(p.duration + 0.5) }, '+'))),
            h('div', { class: 'fld-row' }, h('span', { class: 'fld-lbl' }, 'Starts with'), transSeg)),
          h('div', { class: 'card' }, h('h3', {}, '📝 Action'), action),
          h('div', { class: 'card' }, h('h3', {}, '💬 Dialogue'), datalist, lines, h('div', { class: 'btn-row left' }, addLine), reading),
          h('details', { class: 'card adv-card', open: !!p.notes || undefined }, h('summary', {}, '🗒️ Notes'), notes))));

  }

  function panelViewMenu(p) {
    const i = cur;
    menuSheet(`Panel ${i + 1}`, [
      { icon: '📷', label: p.bg ? 'Replace the picture' : 'Add a picture', hint: 'Under your drawing: a photo, screenshot or sprite', action: () => addPicture(p) },
      p.bg ? { icon: '🚫', label: 'Remove the picture', action: () => { const old = p.bg; p.bg = null; touch(); showPanel(cur); toast('Picture removed', { action: { label: 'Undo', fn: () => { p.bg = old; touch(); showPanel(cur); } } }); } } : null,
      { icon: '📄', label: 'Paper colour', action: () => choosePaper(p) },
      { icon: '👻', label: settings.get('onion', false) ? 'Hide the previous panel' : 'Show the previous panel', hint: 'Faintly behind this one (onion skin)', disabled: i === 0, action: () => { settings.set('onion', !settings.get('onion', false)); showPanel(cur); } },
      { icon: '🧽', label: 'Clear the drawing', disabled: !p.ink, action: () => { const e = sketch.clear(); if (!e) return; const hh = histFor(p); hh.push({ label: e.label, undo: () => { e.undo(); storeInk(p); }, redo: () => { e.redo(); storeInk(p); } }); storeInk(p); } },
      { separator: true },
      { icon: '▶', label: 'Play from here', action: () => play(i) },
      { icon: '⧉', label: 'Duplicate this panel', action: async () => { await inkPending; if (addPanel(i + 1, board.panels[i])) showPanel(i + 1); } },
      { icon: '＋', label: 'Add a panel after this one', action: async () => { await inkPending; if (addPanel(i + 1)) showPanel(i + 1); } },
      { icon: '🗑️', label: 'Delete this panel', danger: true, action: async () => { await inkPending; deletePanel(i); } },
    ]);
  }

  async function addPicture(p) {
    const [f] = await pickFiles({ accept: 'image/*' });
    if (!f) return;
    let bmp;
    try { bmp = await createImageBitmap(f); } catch (e) { toast(`${f.name}: this browser can't read that picture`, { type: 'error' }); return; }
    const a = aspectOf(board.aspect);
    const sameShape = Math.abs(bmp.width / bmp.height - a.w / a.h) < 0.02;
    const apply = async mode => { p.bg = await fitPicture(bmp, board.aspect, mode); touch(); showPanel(cur); };
    if (sameShape) return apply('cover');
    menuSheet('Fit the picture', [
      { icon: '⬛', label: 'Fill the panel', hint: 'Edges that do not fit are cut off', action: () => apply('cover') },
      { icon: '🔲', label: 'Show all of it', hint: 'Paper shows around it', action: () => apply('contain') },
    ]);
  }

  function choosePaper(p) {
    const s = sheet({ title: 'Paper colour' });
    s.body.append(h('div', { class: 'color-grid' }, ...PAPERS.map(c => h('button', { class: 'color-sw paper' + (c === p.paper ? ' on' : ''), style: { background: c }, 'aria-label': 'Paper ' + c, onclick: () => { p.paper = c; touch(); s.close(); showPanel(cur); } }))),
      h('label', { class: 'row' }, h('span', {}, 'Use for every panel'), h('button', { class: 'btn ghost small', onclick: () => { board.panels.forEach(q => { q.paper = p.paper; }); touch(); toast('Every panel now uses this paper', { type: 'ok' }); s.close(); } }, 'Apply to all')));
  }

  /* ---------- play ---------- */
  async function play(from) {
    await inkPending;
    openPlayer(board, { start: from, settings, onClose: idx => { if (mode === 'board') { render(); const c = view.querySelectorAll('.pcard')[idx]; c && c.scrollIntoView({ block: 'nearest' }); } } });
  }

  /* ---------- keys ---------- */
  function onKey(e) {
    if (destroyed || document.querySelector('.ts-overlay') || document.body.classList.contains('playing')) return;
    const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !inField) {
      e.preventDefault();
      if (mode === 'panel') { const hh = histFor(board.panels[cur]); e.shiftKey ? hh.redo() : hh.undo(); }
      else e.shiftKey ? redoBoard() : undoBoard();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y' && !inField) { e.preventDefault(); mode === 'panel' ? histFor(board.panels[cur]).redo() : redoBoard(); return; }
    if (inField || mod || e.altKey) return;
    if (mode === 'panel') {
      const k = e.key.toLowerCase();
      const tool = { p: 'pen', m: 'marker', e: 'eraser' }[k];
      if (tool) { e.preventDefault(); view.querySelector(`.tool[data-tool="${tool}"]`)?.click(); }
      else if (e.key === '[' && cur > 0) { e.preventDefault(); showPanel(cur - 1); }
      else if (e.key === ']' && cur < board.panels.length - 1) { e.preventDefault(); showPanel(cur + 1); }
      else if (e.key === 'Escape') { e.preventDefault(); inkPending.then(render); }
    }
  }
  document.addEventListener('keydown', onKey);
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flush);

  function render() { if (destroyed) return; renderBoard(); }
  render();

  return {
    board, settings,
    get mode() { return mode; }, get cur() { return cur; }, get sketch() { return sketch; },
    showPanel, render, save: flush, play,
    undoBoard, redoBoard, history: boardHist, inkHistory: () => histFor(board.panels[cur]),
    destroy() {
      destroyed = true;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      sketch && sketch.destroy();
      document.body.classList.remove('in-panel');
    },
  };
}
