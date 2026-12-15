// Recolour bar: shift the hue (and strength and lightness) of the drawing with
// a live preview on the canvas. Docked at the bottom of the canvas so you can
// see what you're changing; Apply makes it one undo step.
import { Editor } from '../editor/editor';
import { Recolor, recolorer, isIdentity } from '../core/recolor';
import { toCss } from '../core/color';
import { h, toggleRow, toast } from './dom';
import { blip } from '../app/sound';

export interface RecolorBar { cancel(): void; }

const state = { allLayers: false, allFrames: true, palette: true, onlyLike: false };

export function openRecolorBar(stage: HTMLElement, ed: Editor, onClose: () => void): RecolorBar {
  const r: Recolor = { hue: 0, sat: 0, light: 0, only: null };
  let closed = false;
  const pick = ed.color;

  const targets = () => ed.recolorTargets(state.allLayers, state.allFrames);
  const refresh = () => {
    r.only = state.onlyLike ? { pick, range: 35 } : null;
    ed.previewPixels(recolorer(r));
  };
  const restart = () => { ed.beginPreview(targets()); refresh(); };

  const slider = (label: string, key: 'hue' | 'sat' | 'light', min: number, max: number, scale: number, bg: string) => {
    const out = h('b', { class: 'num' });
    const input = h('input', { type: 'range', min, max, step: 1, value: 0, class: 'cp-range', 'aria-label': label, style: { background: bg } }) as HTMLInputElement;
    const show = () => { const v = +input.value; out.textContent = key === 'hue' ? `${v > 0 ? '+' : ''}${v}°` : `${v > 0 ? '+' : ''}${v}`; };
    input.oninput = () => { r[key] = +input.value / scale; show(); refresh(); };
    show();
    return { el: h('label', { class: 'cp-label recolor-slider' }, h('span', {}, label, ' ', out), input), reset: () => { input.value = '0'; r[key] = 0; show(); } };
  };
  const hue = slider('Hue', 'hue', -180, 180, 1,
    'linear-gradient(90deg,#3cf,#36f,#c3f,#f3c,#f33,#fc3,#3f6,#3cf)');
  const sat = slider('Strength', 'sat', -100, 100, 100, 'linear-gradient(90deg,#888,#c55,#f22)');
  const light = slider('Lightness', 'light', -100, 100, 100, 'linear-gradient(90deg,#000,#888,#fff)');

  const sel = ed.selection;
  const where = h('p', { class: 'hint' });
  const updateWhere = () => {
    where.textContent = `${sel ? 'Inside the selection, on ' : 'On '}${state.allLayers ? 'every layer' : `"${ed.layer.name}"`}, ${state.allFrames ? 'every frame' : 'this frame'}. Tip: turn the Hue to recolour (a green slime becomes red, blue…) while the shading stays the same.`;
  };
  updateWhere();

  const close = () => {
    if (closed) return;
    closed = true;
    ed.endPreview();
    bar.remove();
    onClose();
  };
  const apply = () => {
    if (isIdentity(r)) { close(); return; }
    const fn = recolorer(r);
    // Only the swatches whose colours are in the pixels being recoloured.
    const used = ed.colorsIn(targets());
    const palFn = (c: number) => (used.has(c) ? fn(c) : c);
    const n = ed.mapPixels('Recolour', targets(), fn, state.palette ? palFn : undefined);
    blip(n ? 'ok' : 'error');
    toast(n ? `Recoloured ${n} pixel${n === 1 ? '' : 's'}${state.palette ? ' and the matching swatches' : ''}` : 'Nothing to recolour here');
    close();
  };

  const bar = h('div', { class: 'recolor-bar', role: 'dialog', 'aria-label': 'Recolour' },
    h('div', { class: 'recolor-head' }, h('b', {}, 'Recolour'),
      h('button', { class: 'btn btn-small', onclick: () => { blip('tap'); hue.reset(); sat.reset(); light.reset(); refresh(); } }, 'Reset')),
    hue.el, sat.el, light.el,
    h('details', { class: 'recolor-more' }, h('summary', {}, 'Which pixels'),
      toggleRow('Only colours like this', state.onlyLike, (v) => { state.onlyLike = v; refresh(); },
        'Just the colours close in hue to your current colour') ,
      h('span', { class: 'recolor-pick', style: { background: toCss(pick) } }),
      toggleRow('All layers', state.allLayers, (v) => { state.allLayers = v; updateWhere(); restart(); }),
      toggleRow('All frames', state.allFrames, (v) => { state.allFrames = v; updateWhere(); restart(); }),
      toggleRow('Palette too', state.palette, (v) => { state.palette = v; }, 'Recolour the swatches used in these pixels, so you can keep drawing in the new colours'),
      where),
    h('div', { class: 'row-btns' },
      h('button', { class: 'btn', onclick: () => { blip('tap'); close(); } }, 'Cancel'),
      h('button', { class: 'btn btn-primary', onclick: apply }, 'Apply')));
  stage.appendChild(bar);
  restart();
  return { cancel: close };
}
