import { Editor, ToolId } from '../editor/editor';
import type { SelMode, DitherPattern } from '../core/selmask';
import { CanvasView } from '../editor/view';
import { Sprite, playOrder } from '../core/sprite';
import { makeThumb } from './thumbs';
import { toCss, toHex, isEmptySlot } from '../core/color';
import { emptySlot } from '../core/palettes';
import { simpleCommand } from '../core/history';
import { h, iconBtn, openPanel, toast, promptDialog, toggleRow, tileBtn, onLongPress, esc, confirmDialog } from './dom';
import { icon, IconName } from './icons';
import { openPalettePanel, pickColor, setPalette } from './palettePanel';
import { ProjectMeta, saveProject, newId } from '../app/storage';
import { createReferenceController } from './referencePanel';
import { openSnapshotsPanel } from './snapshotsPanel';
import { openPublishPanel } from './publishPanel';
import { exportAseprite } from '../core/exports';
import { shareFile } from '../app/platform';
import { settings, saveSettings } from '../app/settings';
import { blip } from '../app/sound';
import { openSettingsPanel, openHowTo } from './menus';
import { createTimeline } from './timeline';
import { openCheckPanel, applyMarks } from './checkPanel';
import { openRecolorBar, RecolorBar } from './recolorBar';
import { openExportPanel } from './exportPanel';
import { openYardPanel } from './yardPanel';
import { TILESET_HANDOFF_KEY } from '../app/handoff';
import * as labclip from '../../../../shared/labclip.js';

interface Group { id: string; label: string; tools: ToolId[]; }

const GROUPS: Group[] = [
  { id: 'draw', label: 'Draw', tools: ['pencil', 'eraser', 'shade', 'dither'] },
  { id: 'shape', label: 'Shapes', tools: ['line', 'rect', 'ellipse'] },
  { id: 'fill', label: 'Fill', tools: ['fill', 'replace', 'picker'] },
  { id: 'select', label: 'Select', tools: ['select', 'lasso', 'wand'] },
];

const TOOL_INFO: Record<ToolId, { name: string; icon: IconName }> = {
  pencil: { name: 'Pencil', icon: 'pencil' },
  eraser: { name: 'Eraser', icon: 'eraser' },
  shade: { name: 'Shade', icon: 'shade' },
  dither: { name: 'Dither', icon: 'dither' },
  replace: { name: 'Replace', icon: 'replace' },
  lasso: { name: 'Lasso', icon: 'lasso' },
  wand: { name: 'Wand', icon: 'wand' },
  line: { name: 'Line', icon: 'line' },
  rect: { name: 'Rectangle', icon: 'rect' },
  ellipse: { name: 'Ellipse', icon: 'ellipse' },
  fill: { name: 'Fill', icon: 'bucket' },
  picker: { name: 'Eyedropper', icon: 'picker' },
  select: { name: 'Select', icon: 'select' },
};

export { makeThumb } from './thumbs';

export interface EditorScreen { el: HTMLElement; destroy(): Promise<void>; handleBack(): boolean; }

export function openEditor(root: HTMLElement, meta: ProjectMeta, sprite: Sprite, goHome: () => void, openProject: (id: string) => void): EditorScreen {
  const st = settings();
  const ed = new Editor(sprite);
  ed.opts.pixelPerfect = st.pixelPerfect;
  ed.opts.shadeDarker = !!st.shadeDarker;
  ed.opts.shadeByOrder = !!st.shadeByOrder;
  const lastTool: Record<string, ToolId> = { draw: 'pencil', shape: 'line', fill: 'fill', select: 'select' };

  // ---------------------------------------------------------------- layout
  const nameBtn = h('button', { class: 'doc-name', onclick: () => rename() });
  const zoomLabel = h('span', { class: 'zoom-label' });
  const undoBtn = iconBtn('undo', 'Undo', () => doUndo());
  const redoBtn = iconBtn('redo', 'Redo', () => doRedo());
  const top = h('header', { class: 'topbar' },
    iconBtn('back', 'Home', () => goHome(), 'home-btn'),
    nameBtn,
    h('div', { class: 'spacer' }),
    zoomLabel, undoBtn, redoBtn,
    iconBtn('eye', 'View and input', () => openViewPopover(), 'mode-btn'),
    iconBtn('dots', 'Sprite menu', () => openSpriteMenu()));

  const stage = h('div', { class: 'stage' });
  const status = h('div', { class: 'status' });
  const fitBtn = iconBtn('fit', 'Zoom to fit', () => view.fit(), 'fit-btn');
  // Cursor mode: hold to paint at the crosshair; drag the button to move it while painting.
  const drawBtn = h('button', { class: 'draw-btn', 'aria-label': 'Draw at cursor', html: `${icon('pencil')}<span>Draw</span>`, style: { display: 'none' } });
  let drawBtnPtr = -1, dbx = 0, dby = 0;
  drawBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    try { drawBtn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    drawBtnPtr = e.pointerId; dbx = e.clientX; dby = e.clientY;
    drawBtn.classList.add('down');
    view.cursorDown();
  });
  drawBtn.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drawBtnPtr) return;
    view.moveCursorBy(e.clientX - dbx, e.clientY - dby);
    dbx = e.clientX; dby = e.clientY;
  });
  const drawBtnUp = (e: PointerEvent) => {
    if (e.pointerId !== drawBtnPtr) return;
    drawBtnPtr = -1;
    drawBtn.classList.remove('down');
    view.cursorUp();
  };
  drawBtn.addEventListener('pointerup', drawBtnUp);
  drawBtn.addEventListener('pointercancel', drawBtnUp);
  drawBtn.addEventListener('contextmenu', (e) => e.preventDefault());
  const doneBtn = h('button', { class: 'btn btn-primary done-btn', style: { display: 'none' }, onclick: () => refCtl.endAdjust() }, 'Done moving reference');
  stage.append(status, fitBtn, drawBtn, doneBtn);

  const colorBtn = h('button', { class: 'cur-color', 'aria-label': 'Palette', onclick: () => { blip('tap'); openPalettePanel(ed, () => openRecolor()); } });
  onLongPress(colorBtn, async () => {
    const c = await pickColor(ed.color, 'Current colour', ed.sprite.palette);
    if (c != null) ed.setColor(c);
  });
  const swatches = h('div', { class: 'swatches' });
  const pal = h('div', { class: 'palbar' }, colorBtn, swatches);

  const toolbar = h('nav', { class: 'toolbar' });
  const el = h('div', { class: `editor ${st.leftHanded ? 'left-handed' : ''}` }, top, stage, pal, toolbar);
  root.replaceChildren(el);

  const view = new CanvasView(stage, ed, {
    onUndoGesture: () => doUndo(true),
    onRedoGesture: () => doRedo(true),
    onCursor: (x, y, inside) => { status.textContent = inside ? `${x}, ${y}` : ''; },
    onZoom: (s) => { zoomLabel.textContent = `${Math.round(s * 100)}%`; },
    onBeforeDraw: () => {
      if (playing) { stopPlayback(); return false; }
      if (recolorBar) { blip('error'); toast('Apply or cancel the recolour first', 1600); return false; }
      if (ed.blockedByHiddenLayer) { blip('error'); toast(`"${ed.layer.name}" is hidden – show it to draw`, 1800); return false; }
      return true;
    },
    onHoldPick: (c) => { blip('tap'); toast(`Picked ${toHex(c).toUpperCase()}`, 1200); },
    onPenSeen: async () => {
      if (view.stylusMode || settings().stylusOffered) return;
      saveSettings({ stylusOffered: true });
      if (await confirmDialog('Stylus detected', 'Turn on stylus mode? The pen draws and your fingers only move and zoom, so a resting hand won\'t leave marks. You can change this any time with the eye button at the top.', 'Turn on')) setInputMode('stylus', true);
    },
    onReferenceMoved: () => refCtl.persist(),
  });
  view.showGrid = st.showGrid;
  view.stylusMode = st.stylusMode;

  // ---------------------------------------------------------------- reference image
  const refCtl = createReferenceController(meta.id, view, () => ({ w: ed.w, h: ed.h }));
  refCtl.onAdjustChange = (on) => { doneBtn.style.display = on ? '' : 'none'; };
  refCtl.load();

  // ---------------------------------------------------------------- view & input modes
  function setInputMode(which: 'stylus' | 'cursor', on: boolean) {
    if (which === 'stylus') { view.stylusMode = on; saveSettings({ stylusMode: on }); }
    else {
      view.cursorMode = on;
      saveSettings({ cursorMode: on });
      drawBtn.style.display = on ? '' : 'none';
    }
    toast(which === 'stylus' ? (on ? 'Stylus mode: pen draws, fingers move' : 'Stylus mode off') : (on ? 'Cursor mode: drag to aim, hold Draw to paint' : 'Cursor mode off'), 2000);
  }
  const setTileMode = (on: boolean) => {
    view.tileMode = on;
    ed.opts.wrap = on;
    view.fit();
  };
  const openViewPopover = () => {
    const anchor = top.querySelector<HTMLElement>('.mode-btn')!;
    placePopover(h('div', { class: 'popover popover-wide' },
      h('p', { class: 'pop-title' }, 'View'),
      toggleRow('Pixel grid', view.showGrid, (v) => { view.showGrid = v; saveSettings({ showGrid: v }); view.invalidate(); }),
      toggleRow('Tile mode', view.tileMode, (v) => setTileMode(v), 'Live 3×3 repeat; drawing wraps at the edges'),
      toggleRow('Hold to pick a colour', view.holdPick, (v) => { view.holdPick = v; saveSettings({ holdPick: v }); }, 'Touch and hold the drawing (finger or pen) to take its colour'),
      toggleRow('1× preview', view.preview1x, (v) => { view.preview1x = v; saveSettings({ preview1x: v }); view.invalidate(); }, 'Actual size (1× and 2×) in the corner'),
      toggleRow('Greyscale check', view.greyscale, (v) => { view.greyscale = v; view.invalidate(); }, 'See your values: light and dark only. Your colours aren\'t changed'),
      h('button', { class: 'btn wide', style: { marginTop: '4px' }, onclick: () => { closePopover(); openCheckPanel(ed, view); } }, 'Check my pixels…'),
      h('button', { class: 'btn wide', style: { marginTop: '4px' }, onclick: () => { closePopover(); refCtl.openPanel(); } }, view.reference ? 'Reference image…' : 'Add a reference image…'),
      h('p', { class: 'pop-title', style: { marginTop: '12px' } }, 'Input'),
      toggleRow('Stylus mode', view.stylusMode, (v) => setInputMode('stylus', v), 'Pen draws, fingers move and zoom'),
      toggleRow('Cursor mode', view.cursorMode, (v) => setInputMode('cursor', v), 'Precise finger drawing with a crosshair')), anchor);
  };
  if (st.cursorMode) { view.cursorMode = true; drawBtn.style.display = ''; }
  view.preview1x = !!st.preview1x;
  view.holdPick = st.holdPick !== false;
  // End-to-end tests (…/pixel-art/?e2e) reach the editor and view directly.
  if (/[?&]e2e\b/.test(location.search)) (globalThis as unknown as { __pixelEditor: unknown }).__pixelEditor = { ed, view };
  view.onion = { ...st.onion };

  // ---------------------------------------------------------------- playback
  let playing = false;
  let playTimer = 0;
  let playStartFrame = ed.frameId;
  /** Which tag the play button plays (by name, so it survives undo); null = every frame. */
  let playTagName: string | null = null;
  let playSeq: number[] = [], playPos = 0, playOnce = false;
  const currentPlayTag = () => ed.tags.find((t) => t.name === playTagName) ?? null;
  const tick = () => {
    playTimer = window.setTimeout(() => {
      playPos++;
      if (playPos >= playSeq.length) {
        if (playOnce) { stopPlayback(false); return; }
        playPos = 0;
      }
      const f = ed.sprite.frames[playSeq[playPos]];
      if (!f) { stopPlayback(); return; }
      ed.setFrame(f.id);
      tick();
    }, ed.frame.duration);
  };
  const startPlayback = (tagName: string | null = playTagName) => {
    playTagName = tagName;
    const tag = currentPlayTag();
    if (!tag) playTagName = null;
    playSeq = playOrder(ed.sprite, tag);
    if (playSeq.length < 2 && !(tag && playSeq.length === 1)) { toast(tag ? 'That tag has no frames' : 'Add a second frame to play an animation'); return; }
    closePopover();
    playing = true;
    view.playing = true;
    playStartFrame = ed.frameId;
    playPos = 0;
    playOnce = tag?.play === 'once';
    ed.setFrame(ed.sprite.frames[playSeq[0]].id);
    timeline.refresh();
    tick();
  };
  /** Stop playing; back to the frame you were on (a "once" tag that finished stays on its last frame). */
  function stopPlayback(goBack = true) {
    if (!playing) return;
    clearTimeout(playTimer);
    playing = false;
    view.playing = false;
    if (goBack && ed.sprite.frames.some((f) => f.id === playStartFrame)) ed.setFrame(playStartFrame);
    view.invalidate();
    timeline.refresh();
  }

  const timeline = createTimeline(ed, {
    isPlaying: () => playing,
    togglePlay: () => (playing ? stopPlayback() : startPlayback()),
    playTag: () => currentPlayTag(),
    play: (name) => { stopPlayback(); startPlayback(name); },
    onion: () => view.onion,
    setOnion: (o) => { view.onion = o; saveSettings({ onion: o }); view.invalidate(); timeline.refresh(); },
    placePopover: (pop, anchor) => placePopover(pop, anchor),
    closePopover: () => closePopover(),
  });
  el.insertBefore(timeline.el, pal);

  // ---------------------------------------------------------------- toolbar
  let popover: HTMLElement | null = null;
  const closePopover = () => { popover?.remove(); popover = null; };

  const renderToolbar = () => {
    const btns = GROUPS.map((g) => {
      const active = g.tools.includes(ed.tool);
      const t = active ? ed.tool : lastTool[g.id];
      const name = t === 'shade' ? (ed.opts.shadeDarker ? 'Darken' : 'Lighten') : TOOL_INFO[t].name;
      const b = h('button', {
        class: `tool ${active ? 'on' : ''}`, 'aria-label': name,
        html: `${icon(TOOL_INFO[t].icon)}<span>${name}</span>${g.tools.length > 1 || g.id !== 'fill' ? '<i class="more-dot"></i>' : ''}`,
        onclick: () => {
          blip('tap');
          if (!active) { ed.setTool(lastTool[g.id]); closePopover(); }
          else openGroupPopover(g, b);
        },
      });
      onLongPress(b, () => { if (!g.tools.includes(ed.tool)) ed.setTool(lastTool[g.id]); openGroupPopover(g, b); });
      return b;
    });
    const mirrorOn = ed.opts.mirrorX || ed.opts.mirrorY;
    const mb = h('button', {
      class: `tool ${mirrorOn ? 'on-alt' : ''}`, 'aria-label': 'Mirror',
      html: `${icon('mirror')}<span>Mirror${mirrorOn ? ' ' + [ed.opts.mirrorX ? 'X' : '', ed.opts.mirrorY ? 'Y' : ''].join('') : ''}</span><i class="more-dot"></i>`,
      onclick: () => { blip('tap'); openMirrorPopover(mb); },
    });
    toolbar.replaceChildren(...btns, mb);
  };

  const placePopover = (pop: HTMLElement, anchor: HTMLElement) => {
    closePopover();
    // The toolbar re-renders when the tool changes; never anchor to a button
    // that has been replaced (it would measure as 0,0 and land top-left).
    if (!anchor.isConnected) return;
    popover = pop;
    document.body.appendChild(pop);
    const a = anchor.getBoundingClientRect(), r = pop.getBoundingClientRect();
    const landscape = el.classList.contains('is-landscape') && !!anchor.closest('.toolbar');
    let x: number, y: number;
    if (landscape) {
      x = st.leftHanded ? a.left - r.width - 8 : a.right + 8;
      y = Math.min(window.innerHeight - r.height - 8, Math.max(8, a.top));
    } else {
      x = Math.min(window.innerWidth - r.width - 8, Math.max(8, a.left + a.width / 2 - r.width / 2));
      y = a.top - r.height - 8;
    }
    pop.style.left = `${x}px`;
    pop.style.top = `${Math.max(8, y)}px`;
    setTimeout(() => document.addEventListener('pointerdown', outside, { capture: true }), 0);
    function outside(e: Event) {
      if (popover && !popover.contains(e.target as Node) && !anchor.contains(e.target as Node)) {
        // A tap on the canvas only closes the popover; it must not draw.
        if ((e.target as HTMLElement).classList?.contains('view-canvas')) { e.stopPropagation(); e.preventDefault(); }
        closePopover();
        document.removeEventListener('pointerdown', outside, { capture: true });
      } else if (!popover) document.removeEventListener('pointerdown', outside, { capture: true });
    }
  };

  const openGroupPopover = (g: Group, anchor: HTMLElement) => {
    const pop = h('div', { class: 'popover' });
    const toolsRow = h('div', { class: 'pop-tools' }, ...g.tools.map((t) => h('button', {
      class: `pop-tool ${ed.tool === t ? 'on' : ''}`,
      html: `${icon(TOOL_INFO[t].icon)}<span>${TOOL_INFO[t].name}</span>`,
      onclick: () => { blip('tap'); closePopover(); ed.setTool(t); },
    })));
    if (g.tools.length > 1 && g.id !== 'select') pop.append(toolsRow); // the Select menu builds its own
    if (g.id === 'draw' && ed.tool === 'shade') {
      pop.append(
        toggleRow('Darken', ed.opts.shadeDarker, (v) => { ed.opts.shadeDarker = v; saveSettings({ shadeDarker: v }); renderToolbar(); }, 'Off: each pixel you brush steps one palette colour lighter. On: one darker.'),
        toggleRow('Follow palette order', ed.opts.shadeByOrder, (v) => { ed.opts.shadeByOrder = v; saveSettings({ shadeByOrder: v }); }, 'Step to the swatch right next to it, so your ramps go exactly the way you laid them out'),
        h('p', { class: 'hint' }, 'Each pixel moves once per stroke; brush again for another step. It stays in the same colour family. Make a ramp in Palette → Mix if a colour has nowhere to go.'));
    } else if (g.id === 'draw' && ed.tool !== 'dither') {
      pop.append(toggleRow('Pixel-perfect', ed.opts.pixelPerfect, (v) => { ed.opts.pixelPerfect = v; saveSettings({ pixelPerfect: v }); }, 'Removes doubled corner pixels'));
    } else if (g.id === 'shape') {
      pop.append(toggleRow('Filled', ed.opts.filled, (v) => { ed.opts.filled = v; }, 'Rectangle and ellipse'));
    } else if (g.id === 'select') {
      buildSelectPopover(pop, 'main');
    } else if (g.id === 'fill' && ed.tool === 'replace') {
      pop.append(
        toggleRow('All layers', ed.opts.replaceAllLayers, (v) => { ed.opts.replaceAllLayers = v; }),
        toggleRow('All frames', ed.opts.replaceAllFrames, (v) => { ed.opts.replaceAllFrames = v; }),
        h('p', { class: 'hint' }, 'Tap a pixel: every pixel of that colour (inside the selection, if there is one) becomes your current colour. One undo puts it back.'));
    } else if (g.id === 'fill') {
      pop.append(h('p', { class: 'hint' }, ed.tool === 'fill' ? 'Fills touching pixels of the same colour.' : 'Tap the canvas to pick a colour.'));
    }
    if (g.id === 'draw' && ed.tool === 'dither') buildDitherOptions(pop);
    placePopover(pop, anchor);
  };

  /** A row of choices where one is on. */
  const seg = <T extends string>(items: [T, string, IconName?][], value: T, pick: (v: T) => void) => h('div', { class: 'pop-tools seg' },
    ...items.map(([v, label, ic]) => h('button', {
      class: `pop-tool ${v === value ? 'on' : ''}`, html: ic ? `${icon(ic)}<span>${label}</span>` : `<span>${label}</span>`,
      onclick: () => { blip('tap'); pick(v); },
    })));

  const buildDitherOptions = (pop: HTMLElement) => {
    const render = () => {
      pop.querySelector('.dither-opts')?.remove();
      const pal = ed.sprite.palette.filter((c) => c >>> 24);
      const box = h('div', { class: 'dither-opts' },
        h('p', { class: 'pop-title' }, 'Pattern'),
        seg<DitherPattern>([['light', '25%'], ['checker', '50%'], ['heavy', '75%']], ed.opts.dither, (v) => { ed.opts.dither = v; render(); }),
        h('div', { class: 'stepper' }, h('span', {}, 'Brush size'),
          h('button', { class: 'btn btn-small', onclick: () => { ed.opts.ditherSize = Math.max(1, ed.opts.ditherSize - 1); render(); } }, '−'),
          h('b', { class: 'num' }, String(ed.opts.ditherSize)),
          h('button', { class: 'btn btn-small', onclick: () => { ed.opts.ditherSize = Math.min(4, ed.opts.ditherSize + 1); render(); } }, '+')),
        h('p', { class: 'pop-title' }, 'Gaps'),
        h('div', { class: 'dither-back' },
          h('button', { class: `dither-none ${ed.opts.ditherBack ? '' : 'on'}`, onclick: () => { ed.opts.ditherBack = 0; render(); } }, 'Leave'),
          ...pal.map((c) => h('button', { class: `swatch ${ed.opts.ditherBack === c ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c), 'aria-label': `Gaps ${toHex(c)}`, onclick: () => { ed.opts.ditherBack = c; render(); } }))),
        h('p', { class: 'hint' }, 'Paints your colour in the pattern. The gaps stay as they are, or take the colour you pick here. The pattern lines up across strokes, so you can brush in bits.'));
      pop.append(box);
    };
    render();
  };

  // ---------------------------------------------------------------- copy & paste (the Dev Lab clipboard)
  // Copy here, paste in Studio Art, Tileset Creator or Storyboard (and the other way round).
  let clipMeta: labclip.ClipMeta | null = null;
  labclip.peek().then((m) => { clipMeta = m; }).catch(() => {});
  const stopClipWatch = labclip.onChange((m) => { clipMeta = m; });
  const copyToLab = async (cut = false): Promise<boolean> => {
    const got = ed.copyPixels();
    if (!got) { blip('error'); toast(ed.selection ? 'Nothing drawn in the selection on this layer' : 'Nothing drawn on this layer'); return false; }
    const canvas = labclip.canvasFromRGBA(new Uint8ClampedArray(got.buf.buffer), got.w, got.h);
    const r = await labclip.copyPicture(canvas, { from: 'Pixel Art', name: ed.sprite.name, pixel: true });
    if (!r.ok) { blip('error'); toast(r.reason); return false; }
    if (cut) ed.clearSelection();
    blip('tap'); toast(`${cut ? 'Cut' : 'Copied'} ${got.w} × ${got.h}: paste it in any Dev Lab tool`);
    return true;
  };
  const pasteFromLab = async (e?: ClipboardEvent | null) => {
    const pic = await labclip.pictureToPaste(e ?? null);
    if (!pic) { toast('Nothing to paste yet: copy something in any Dev Lab tool first'); return; }
    const data = labclip.rgbaOf(pic.canvas).data;
    stopPlayback();
    ed.setTool('select');
    const shrink = ed.pastePixels(new Uint32Array(data.buffer.slice(0)), pic.w, pic.h);
    blip('tap');
    toast(shrink < 1 ? `Pasted, shrunk to fit (${Math.round(shrink * 100)}%). Drag it into place` : 'Pasted. Drag it into place, then pick a tool to put it down');
  };

  /** The Select group's menu: tools and mode, then Edit / Turn & size / Outline pages. */
  const buildSelectPopover = (pop: HTMLElement, page: 'main' | 'edit' | 'turn' | 'outline') => {
    const go = (p: typeof page) => { blip('tap'); pop.replaceChildren(); buildSelectPopover(pop, p); };
    const act = (ic: IconName, label: string, fn: () => void, keep = false) => h('button', { class: 'pop-tool', html: `${icon(ic)}<span>${label}</span>`, onclick: () => { blip('tap'); fn(); if (!keep) closePopover(); } });
    const back = () => h('button', { class: 'pop-back', onclick: () => go('main') }, '‹ Back');
    if (page === 'main') {
      pop.append(h('div', { class: 'pop-tools' }, ...(['select', 'lasso', 'wand'] as ToolId[]).map((t) => h('button', {
        class: `pop-tool ${ed.tool === t ? 'on' : ''}`, html: `${icon(TOOL_INFO[t].icon)}<span>${TOOL_INFO[t].name}</span>`,
        onclick: () => { blip('tap'); ed.setTool(t); pop.replaceChildren(); buildSelectPopover(pop, 'main'); },
      }))),
      seg<SelMode>([['new', 'New'], ['add', 'Add'], ['subtract', 'Take away']], ed.opts.selMode, (v) => { ed.opts.selMode = v; pop.replaceChildren(); buildSelectPopover(pop, 'main'); }));
      if (ed.tool === 'wand') pop.append(toggleRow('Touching only', ed.opts.wandContiguous, (v) => { ed.opts.wandContiguous = v; }, 'Off: that colour everywhere on the layer'));
      pop.append(
        h('div', { class: 'pop-tools' },
          act('duplicate', ed.selection ? 'Copy' : 'Copy layer', () => { void copyToLab(); }),
          ...(ed.selection ? [act('trash', 'Cut', () => { void copyToLab(true); })] : []),
          act('import', clipMeta ? `Paste ${clipMeta.w}×${clipMeta.h}` : 'Paste', () => { void pasteFromLab(); })),
        h('div', { class: 'pop-tools' },
          h('button', { class: 'pop-tool', html: `${icon('sparkle')}<span>Edit…</span>`, onclick: () => go('edit') }),
          h('button', { class: 'pop-tool', html: `${icon('redo')}<span>Turn & size…</span>`, onclick: () => go('turn') })),
        h('p', { class: 'hint' }, ed.tool === 'wand' ? 'Tap a colour to select it.' : ed.tool === 'lasso' ? 'Draw round what you want. Drag inside the selection to move it.' : 'Drag to select. Drag inside the selection to move it.'));
    } else if (page === 'edit') {
      pop.append(back(),
        h('div', { class: 'pop-tools' },
          act('select', 'All', () => ed.selectAll()),
          act('close', 'Deselect', () => ed.deselect()),
          act('filmAdd', 'Invert', () => ed.invertSelection())),
        h('div', { class: 'pop-tools' },
          act('trash', 'Clear', () => ed.clearSelection()),
          act('palette', 'Recolour', () => openRecolor()),
          h('button', { class: 'pop-tool', html: `${icon('rect')}<span>Outline…</span>`, onclick: () => go('outline') })));
    } else if (page === 'turn') {
      const what = ed.selection ? 'the selection' : 'the whole layer';
      pop.append(back(),
        h('div', { class: 'pop-tools' },
          act('undo', 'Left 90°', () => ed.transformSelection('ccw'), true),
          act('redo', 'Right 90°', () => ed.transformSelection('cw'), true),
          act('flipH', 'Flip H', () => ed.transformSelection('flipH'), true),
          act('flipV', 'Flip V', () => ed.transformSelection('flipV'), true)),
        h('div', { class: 'pop-tools' },
          act('zoomOut', 'Half', () => ed.transformSelection({ scale: 0.5 }), true),
          act('zoomIn', 'Double', () => ed.transformSelection({ scale: 2 }), true),
          act('duplicate', '180°', () => ed.transformSelection('180'), true)),
        h('p', { class: 'hint' }, `Works on ${what}. Pixels stay crisp, and stay picked up so you can drag them into place. Anything pushed off the edge comes back if you turn it back before putting it down.`));
    } else {
      const o = outlineOpts;
      pop.append(back(),
        h('p', { class: 'pop-title' }, 'Outline in your current colour'),
        seg<'outside' | 'inside'>([['outside', 'Outside'], ['inside', 'Inside']], o.inside ? 'inside' : 'outside', (v) => { o.inside = v === 'inside'; pop.replaceChildren(); buildSelectPopover(pop, 'outline'); }),
        toggleRow('Corners', o.corners, (v) => { o.corners = v; }, 'Fill the diagonal corners too (a solid outline)'),
        toggleRow('All frames', o.allFrames, (v) => { o.allFrames = v; }),
        h('button', { class: 'btn btn-primary wide', onclick: () => {
          const n = ed.outline(o);
          blip(n ? 'ok' : 'error');
          toast(n ? `Outlined: ${n} pixel${n === 1 ? '' : 's'}` : 'Nothing to outline here');
          closePopover();
        } }, 'Add outline'),
        h('p', { class: 'hint' }, `Around everything on "${ed.layer.name}"${ed.selection ? ', inside the selection' : ''}. Outside goes on the empty pixels next to your shapes; Inside paints their edge.`));
    }
  };
  const outlineOpts = { inside: false, corners: false, allFrames: false };

  const openMirrorPopover = (anchor: HTMLElement) => {
    const pop = h('div', { class: 'popover' },
      toggleRow('Mirror X', ed.opts.mirrorX, (v) => { ed.opts.mirrorX = v; renderToolbar(); view.invalidate(); }, 'Left ↔ right'),
      toggleRow('Mirror Y', ed.opts.mirrorY, (v) => { ed.opts.mirrorY = v; renderToolbar(); view.invalidate(); }, 'Top ↕ bottom'));
    placePopover(pop, anchor);
  };

  // ---------------------------------------------------------------- palette bar
  const renderPalette = () => {
    colorBtn.style.setProperty('--c', toCss(ed.color));
    colorBtn.title = toHex(ed.color);
    const sp = ed.sprite;
    swatches.replaceChildren(...sp.palette.map((c, i) => {
      if (isEmptySlot(c)) {
        // Empty slot: tap to pick a colour for it.
        return h('button', { class: 'swatch empty', 'aria-label': 'Empty slot – add a colour', html: icon('plus'), onclick: async () => {
          blip('tap');
          const n = await pickColor(ed.color, 'New colour', sp.palette);
          if (n == null) return;
          const cols = sp.palette.slice(); cols[i] = n;
          setPalette(ed, cols, sp.paletteName);
          ed.setColor(n);
        } });
      }
      const b = h('button', {
        class: `swatch ${c === ed.color ? 'on' : ''}`, style: { background: toCss(c) }, 'aria-label': toHex(c),
        onclick: () => ed.setColor(c),
      });
      // Hold to remove the colour, leaving an empty slot in its place.
      onLongPress(b, () => {
        if (sp.palette.filter((x) => !isEmptySlot(x)).length <= 1) { toast('A palette needs at least one colour'); return; }
        setPalette(ed, emptySlot(sp.palette, i), sp.paletteName);
        blip('tap');
        toast('Colour removed – tap + to add one, or undo', 2200);
      });
      return b;
    }));
  };

  // ---------------------------------------------------------------- actions
  const renderHistory = () => {
    undoBtn.disabled = !ed.history.canUndo;
    redoBtn.disabled = !ed.history.canRedo;
  };
  const doUndo = (gesture = false) => {
    stopPlayback();
    recolorBar?.cancel();
    const c = ed.undo();
    blip(c ? 'undo' : 'error');
    if (gesture) toast(c ? `Undo: ${c.label}` : 'Nothing to undo', 900);
  };
  const doRedo = (gesture = false) => {
    stopPlayback();
    recolorBar?.cancel();
    const c = ed.redo();
    blip(c ? 'redo' : 'error');
    if (gesture) toast(c ? `Redo: ${c.label}` : 'Nothing to redo', 900);
  };

  const rename = async () => {
    const n = await promptDialog('Rename sprite', 'Name', ed.sprite.name, 'Rename');
    if (!n || n === ed.sprite.name) return;
    const before = ed.sprite.name;
    const apply = (v: string) => { ed.sprite.name = v; meta.name = v; nameBtn.textContent = v; ed.emit('doc'); };
    apply(n);
    ed.record(simpleCommand('Rename', () => apply(before), () => apply(n)));
  };

  /** Save, then open Tileset Creator, which picks this sprite up and offers to make tiles from it. */
  const sendToTiles = async () => {
    await saveNow();
    try {
      localStorage.setItem(TILESET_HANDOFF_KEY, JSON.stringify({ kind: 'kdl-handoff', from: 'pixel-art', format: 'pixel-art-project', id: meta.id, name: ed.sprite.name, at: Date.now() }));
    } catch { toast('Could not hand the sprite over (storage is full or blocked)'); return; }
    location.href = '../tileset-creator/';
  };

  let recolorBar: RecolorBar | null = null;
  const openRecolor = () => {
    if (recolorBar) return;
    stopPlayback();
    closePopover();
    saveNow();
    recolorBar = openRecolorBar(stage, ed, () => { recolorBar = null; });
  };

  const openSpriteMenu = () => {
    openPanel('Sprite', (body, p) => {
      body.append(h('div', { class: 'tile-grid' },
        tileBtn('star', 'Publish', () => { p.close(); saveNow().then(() => openPublishPanel(ed, meta.id)); }),
        tileBtn('share', 'Export', () => { p.close(); openExportPanel(ed, meta.id, sendToTiles, () => openYardPanel(meta.id, ed.sprite.name, saveNow)); }),
        tileBtn('import', 'Send to PC', () => { p.close(); sendToPc(); }),
        tileBtn('clock', 'Snapshots', () => { p.close(); openSnapshots(); }),
        tileBtn('pencil', 'Rename', () => { p.close(); rename(); }),
        tileBtn('gear', 'Settings', () => openSettingsPanel(() => applySettings())),
      ), h('button', { class: 'link-btn', onclick: () => openHowTo() }, 'How to use'),
      h('p', { class: 'hint center' }, `${sprite.width}×${sprite.height} px · ${esc(sprite.paletteName)} palette · ${ed.history.size} history steps`));
    });
  };

  /** Share the .aseprite file via Android's share sheet (pick Bluetooth to send it to the laptop). */
  const sendToPc = async () => {
    try {
      toast('Pick Bluetooth (or any app) in the list', 2500);
      const f = exportAseprite(ed.sprite);
      await shareFile(f.name, f.data, f.mime, 'Send to PC');
    } catch { toast('Sharing cancelled'); }
  };

  const openSnapshots = () => openSnapshotsPanel({
    projectId: meta.id,
    sprite: () => ed.sprite,
    thumb: () => makeThumb(ed.sprite, ed.sprite.frames[0].id),
    restore: async (sp) => {
      await saveNow();
      sp.name = ed.sprite.name;
      meta.updatedAt = Date.now();
      meta.frames = sp.frames.length;
      meta.width = sp.width; meta.height = sp.height;
      meta.thumb = makeThumb(sp, sp.frames[0].id);
      await saveProject(meta, sp);
      openProject(meta.id);
    },
    openCopy: async (sp, name) => {
      await saveNow();
      sp.name = name;
      const now = Date.now();
      const m: ProjectMeta = { id: newId(), name, width: sp.width, height: sp.height, frames: sp.frames.length, createdAt: now, updatedAt: now, thumb: makeThumb(sp, sp.frames[0].id) };
      await saveProject(m, sp);
      openProject(m.id);
    },
  });

  const applySettings = () => {
    const s = settings();
    el.classList.toggle('left-handed', s.leftHanded);
    view.showGrid = s.showGrid;
    ed.opts.pixelPerfect = s.pixelPerfect;
    view.invalidate();
  };

  // ---------------------------------------------------------------- orientation
  const mq = window.matchMedia('(orientation: landscape)');
  const applyOrientation = () => { el.classList.toggle('is-landscape', mq.matches); closePopover(); };
  mq.addEventListener('change', applyOrientation);
  applyOrientation();

  // ---------------------------------------------------------------- saving
  let saveTimer = 0;
  let saving: Promise<void> = Promise.resolve();
  let dirty = false;
  const saveNow = () => {
    clearTimeout(saveTimer);
    // Never save a recolour preview. The bar opens with nothing unsaved, so there's
    // nothing to lose by waiting – unless the app is going away: then cancel it.
    if (ed.previewing) { if (document.visibilityState === 'hidden') recolorBar?.cancel(); else return saving; }
    if (!dirty) return saving;
    dirty = false;
    meta.updatedAt = Date.now();
    meta.name = ed.sprite.name;
    meta.width = ed.sprite.width;
    meta.height = ed.sprite.height;
    meta.frames = ed.sprite.frames.length;
    meta.thumb = makeThumb(ed.sprite, ed.sprite.frames[0].id);
    saving = saving.then(() => saveProject(meta, ed.sprite)).catch((e) => { console.error(e); toast('Could not save!', 3000); dirty = true; });
    return saving;
  };
  const scheduleSave = () => { dirty = true; clearTimeout(saveTimer); saveTimer = window.setTimeout(saveNow, 800); };
  const onHide = () => { if (document.visibilityState === 'hidden') saveNow(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', saveNow);

  // ---------------------------------------------------------------- keyboard (desktop / BT keyboard)
  const keys: Record<string, ToolId> = { b: 'pencil', e: 'eraser', s: 'shade', d: 'dither', r: 'replace', q: 'lasso', w: 'wand', l: 'line', u: 'rect', o: 'ellipse', g: 'fill', i: 'picker', m: 'select' };
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if ((e.ctrlKey || e.metaKey) && (k === 'c' || k === 'x')) { e.preventDefault(); void copyToLab(k === 'x'); }
    else if ((e.ctrlKey || e.metaKey) && k === 'v') { /* the paste event below does it (it can carry a picture from another app) */ }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doRedo(); }
    else if (!e.ctrlKey && !e.metaKey && keys[k]) ed.setTool(keys[k]);
    else if (k === 'escape') ed.deselect();
    else if (k === 'delete' || k === 'backspace') ed.clearSelection();
    else if (k === '+' || k === '=') view.zoomBy(1.25);
    else if (k === '-') view.zoomBy(0.8);
    else if (k === ',' || k === '.') {
      stopPlayback();
      const fr = ed.sprite.frames, n = fr.length;
      ed.setFrame(fr[(ed.frameIndex + (k === '.' ? 1 : n - 1)) % n].id);
    }
    else if (k === 'enter') playing ? stopPlayback() : startPlayback();
  };
  window.addEventListener('keydown', onKey);
  const onPaste = (e: ClipboardEvent) => {
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea')) return;
    e.preventDefault(); void pasteFromLab(e);
  };
  window.addEventListener('paste', onPaste);

  // ---------------------------------------------------------------- wiring
  ed.on((what) => {
    if (what === 'replace-none') { blip('error'); toast('Tap a pixel of the colour to replace (not your current colour)'); }
    if (what === 'too-big') { blip('error'); toast('That would be bigger than 1024 pixels'); }
    if (what === 'tool') {
      const g = GROUPS.find((gr) => gr.tools.includes(ed.tool));
      if (g) lastTool[g.id] = ed.tool;
      renderToolbar();
    }
    if (what === 'color' || what === 'palette') renderPalette();
    if (what === 'history') renderHistory();
    // Checker circles describe the drawing as it was: clear them once it changes.
    if (view.checkMarks.length && (what === 'pixels' || what === 'doc' || what === 'frame' || what === 'layer' || what === 'history')) applyMarks(view, null);
    if (what === 'pixels' && ed.isStroking) return;
    if (what === 'pixels' || what === 'doc' || what === 'palette' || what === 'history') scheduleSave();
  });

  nameBtn.textContent = ed.sprite.name;
  renderToolbar();
  renderPalette();
  renderHistory();

  if (!st.seenHelp) {
    saveSettings({ seenHelp: true });
    setTimeout(() => toast('Tip: two-finger tap = undo, three-finger tap = redo', 3500), 600);
  }

  return {
    el,
    async destroy() {
      stopPlayback();
      timeline.destroy();
      closePopover();
      recolorBar?.cancel();
      await saveNow();
      view.destroy();
      mq.removeEventListener('change', applyOrientation);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', saveNow);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
      stopClipWatch();
    },
    handleBack() {
      if (popover) { closePopover(); return true; }
      if (recolorBar) { recolorBar.cancel(); return true; }
      if (view.adjustReference) { refCtl.endAdjust(); return true; }
      return false;
    },
  };
}
