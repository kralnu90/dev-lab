// "Check my pixels": runs the pixel checker on the frame you can see and
// circles what it finds on the canvas. It never changes the drawing.
import { Editor } from '../editor/editor';
import { CanvasView } from '../editor/view';
import { compositeFrame } from '../core/sprite';
import { checkPixels, CheckResult } from '../core/checker';
import { RGBA, toCss, toHex } from '../core/color';
import { h, openPanel, toggleRow, toast } from './dom';
import { blip } from '../app/sound';

export const MARK_COLOURS = { lone: '#ff5d8f', corners: '#ffc94d', lumps: '#4dd2ff' } as const;
type Kind = keyof typeof MARK_COLOURS;

const KINDS: { id: Kind; title: string; why: string }[] = [
  { id: 'lone', title: 'Lone pixels', why: 'A pixel floating on its own, or a one-pixel speck of another colour in the middle of a flat area. Often a stray tap – keep it if it\'s a sparkle or an eye.' },
  { id: 'corners', title: 'Doubled corners', why: 'An L-shaped elbow in a 1-pixel line. Stepping diagonally instead usually looks smoother. Pixel-perfect on the pencil stops these as you draw.' },
  { id: 'lumps', title: 'Lumpy curves', why: 'A run of pixels much longer or shorter than the runs either side (like 3-1-3). Curves look smoothest when runs grow or shrink steadily.' },
];

/** Remembered between checks in this session. */
const shown: Record<Kind, boolean> = { lone: true, corners: true, lumps: true };

export function runCheck(ed: Editor): CheckResult {
  const sp = ed.sprite;
  const buf = compositeFrame(sp, ed.frameId, new Uint32Array(sp.width * sp.height));
  return checkPixels(buf, sp.width, sp.height);
}

export function applyMarks(view: CanvasView, r: CheckResult | null) {
  view.checkMarks = [];
  if (r) for (const k of KINDS) if (shown[k.id]) for (const p of r[k.id]) view.checkMarks.push({ x: p.x, y: p.y, color: MARK_COLOURS[k.id] });
  view.invalidate();
}

export function openCheckPanel(ed: Editor, view: CanvasView) {
  openPanel('Check my pixels', (body) => {
    const render = () => {
      const r = runCheck(ed);
      applyMarks(view, r);
      const total = r.lone.length + r.corners.length + r.lumps.length;
      const rows = KINDS.map((k) => h('div', { class: 'check-row' },
        h('i', { class: 'check-dot', style: { borderColor: MARK_COLOURS[k.id] } }),
        h('div', { class: 'check-text' },
          toggleRow(`${k.title}: ${r[k.id].length}`, shown[k.id], (v) => { shown[k.id] = v; applyMarks(view, r); }),
          h('small', {}, k.why))));
      const keep = (c: RGBA, other: RGBA) => h('button', {
        class: 'btn btn-small check-keep', 'aria-label': `Keep ${toHex(c)}`,
        onclick: () => {
          const n = ed.replaceColor(other, c);
          blip(n ? 'ok' : 'error');
          toast(n ? `Swapped ${n} pixel${n === 1 ? '' : 's'} to ${toHex(c).toUpperCase()} (undo puts them back)` : 'Nothing to swap');
          render();
        },
      }, h('i', { class: 'swatch', style: { background: toCss(c) } }), h('span', {}, `Keep ${toHex(c).toUpperCase()}`));
      const close = r.close.length
        ? h('div', { class: 'check-close' }, ...r.close.map((p) => h('div', { class: 'check-pair' }, keep(p.a, p.b), keep(p.b, p.a))))
        : null;
      body.replaceChildren(
        h('p', { class: 'hint' }, total || r.close.length
          ? 'Checked this frame (all visible layers): one-pixel lines by colour, and the outside edge of solid shapes. The circles stay on the canvas until you draw or check again. Nothing is changed for you – every rule here is fine to break on purpose.'
          : 'Nothing to flag on this frame. Nice and clean!'),
        ...rows,
        h('h3', {}, `Close colours: ${r.close.length}`),
        h('p', { class: 'hint' }, r.close.length
          ? 'These pairs look almost the same, so they read as one colour. Tap the one to keep and the other is swapped for it in every layer and frame (one undo puts it back). The spare swatch stays in your palette.'
          : `No near-duplicates among the ${r.colors} colour${r.colors === 1 ? '' : 's'} in use.`),
        close ?? '',
        h('button', { class: 'btn wide', onclick: () => { blip('tap'); applyMarks(view, null); } }, 'Clear the circles'),
      );
    };
    render();
  });
}
