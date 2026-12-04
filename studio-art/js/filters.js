// Filters (v0.19): blur, sharpen, noise, posterise, pixelate and invert on the active layer (inside the
// selection if there is one), with a live preview; and the text tool, which makes a picture of your words
// that lands on a new layer as a floating piece you can move, resize and turn.
import { h, sheet, toast, segmented, row } from '../../tileset-creator/js/ui.js';

export const FILTERS = [
  { id: 'blur', label: 'Blur', icon: '🌫️', min: 0.5, max: 60, step: 0.5, start: 4, unit: 'px', hint: 'Soft focus, distance, glow underlays' },
  { id: 'sharpen', label: 'Sharpen', icon: '🔪', min: 5, max: 200, step: 5, start: 60, unit: '%', hint: 'Crisper edges' },
  { id: 'noise', label: 'Noise', icon: '📺', min: 1, max: 100, step: 1, start: 12, unit: '%', hint: 'Grain that breaks up flat colour' },
  { id: 'posterise', label: 'Posterise', icon: '🪧', min: 2, max: 16, step: 1, start: 5, unit: ' levels', hint: 'Fewer shades: poster and cel looks' },
  { id: 'pixelate', label: 'Pixelate', icon: '👾', min: 2, max: 64, step: 1, start: 8, unit: 'px', hint: 'Big square blocks' },
  { id: 'invert', label: 'Invert', icon: '🔄', min: 0, max: 0, step: 1, start: 0, unit: '', hint: 'Swap every colour for its opposite' },
];

export function openFilter(painter, kind, { onApply } = {}) {
  const f = FILTERS.find(x => x.id === kind) || FILTERS[0];
  const lay = painter.layer();
  if (!lay || lay.locked) { toast(lay && lay.locked ? 'This layer is locked' : 'No layer to change', { type: 'warn' }); return null; }
  if (!lay.visible) { toast('This layer is hidden: show it first', { type: 'warn' }); return null; }
  painter.startAdjust();
  let amount = f.start, applied = false, queued = false;
  const preview = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (painter.adj) painter.previewFilter(f.id, amount); }); };
  const s = sheet({ title: `${f.icon} ${f.label}`, onClose: () => { if (!applied) painter.cancelAdjust(); } });
  const val = h('span', { class: 'val' }, amount + f.unit);
  const r = h('input', { type: 'range', class: 'slider', min: f.min, max: f.max, step: f.step, value: amount, 'aria-label': f.label + ' amount' });
  r.oninput = () => { amount = +r.value; val.textContent = amount + f.unit; preview(); };
  s.body.append(
    h('p', { class: 'hint' }, `${f.hint}. Changes "${lay.name}"${painter.sel ? ', inside the selection' : ''}.`),
    f.max ? h('div', { class: 'bs-row' }, h('span', { class: 'bs-lbl' }, 'Amount'), r, val) : null,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Cancel'),
      h('button', { class: 'btn', onclick: () => { applied = true; painter.previewFilter(f.id, amount); const e = painter.commitAdjust(f.label); s.close(); if (e) onApply && onApply(e); } }, 'Apply')));
  preview();
  return s;
}

/* ---------- text ---------- */
export const FONTS = [
  { id: 'sans', label: 'Clean', css: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  { id: 'serif', label: 'Book', css: 'Georgia, "Times New Roman", serif' },
  { id: 'round', label: 'Rounded', css: '"Trebuchet MS", "Arial Rounded MT Bold", Verdana, sans-serif' },
  { id: 'mono', label: 'Typewriter', css: '"Courier New", ui-monospace, monospace' },
  { id: 'comic', label: 'Comic', css: '"Comic Sans MS", "Comic Neue", "Chalkboard SE", cursive' },
  { id: 'impact', label: 'Poster', css: 'Impact, "Arial Black", "Franklin Gothic Bold", sans-serif' },
];

/** Draw the text into a canvas cut to fit it (with room for the outline). */
export function renderText({ text, font = 'sans', size = 64, bold = false, italic = false, align = 'left', color = '#000000', outline = 0, outlineColor = '#ffffff', lineGap = 1.2 }) {
  const css = (FONTS.find(f => f.id === font) || FONTS[0]).css;
  const spec = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${Math.round(size)}px ${css}`;
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const probe = document.createElement('canvas').getContext('2d'); probe.font = spec;
  const widths = lines.map(l => probe.measureText(l || ' ').width);
  const pad = Math.ceil(outline + size * 0.25), lh = size * lineGap;
  const W = Math.max(1, Math.ceil(Math.max(...widths) + pad * 2)), H = Math.max(1, Math.ceil(lh * lines.length + pad * 2));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.font = spec; g.textBaseline = 'middle'; g.lineJoin = 'round';
  lines.forEach((l, i) => {
    const x = align === 'center' ? (W - widths[i]) / 2 : align === 'right' ? W - pad - widths[i] : pad, y = pad + lh * (i + 0.5);
    if (outline > 0) { g.strokeStyle = outlineColor; g.lineWidth = outline * 2; g.strokeText(l, x, y); }
    g.fillStyle = color; g.fillText(l, x, y);
  });
  return c;
}

/** The text tool panel. onPlace(canvas, text) puts it on the painting. */
export function openText({ color, settings, maxSize = 400, onPlace }) {
  const st = { text: '', font: settings.get('txtFont', 'sans'), size: settings.get('txtSize', 72), bold: settings.get('txtBold', false), italic: false, align: settings.get('txtAlign', 'left'), outline: settings.get('txtOutline', 0), outlineColor: settings.get('txtOutlineColor', '#ffffff') };
  const s = sheet({ title: '🔤 Add text' });
  const area = h('textarea', { class: 'field txt-area', rows: 3, placeholder: 'Type your words…', 'aria-label': 'Text', maxlength: 500 });
  const prev = h('div', { class: 'txt-prev' });
  const draw = () => {
    const c = renderText({ ...st, text: st.text || 'Your words', size: Math.min(st.size, 96), outline: st.outline * Math.min(1, 96 / st.size), color });
    c.classList.add('txt-canvas'); prev.replaceChildren(c);
  };
  area.oninput = () => { st.text = area.value; draw(); };
  const size = h('input', { type: 'range', class: 'slider', min: 8, max: maxSize, step: 1, value: st.size, 'aria-label': 'Text size' });
  const sizeVal = h('span', { class: 'val' }, st.size + ' px');
  size.oninput = () => { st.size = +size.value; sizeVal.textContent = st.size + ' px'; settings.set('txtSize', st.size); draw(); };
  const ol = h('input', { type: 'range', class: 'slider', min: 0, max: 30, step: 1, value: st.outline, 'aria-label': 'Outline width' });
  const olVal = h('span', { class: 'val' }, st.outline + ' px');
  ol.oninput = () => { st.outline = +ol.value; olVal.textContent = st.outline + ' px'; settings.set('txtOutline', st.outline); draw(); };
  const place = h('button', { class: 'btn wide' }, '✓ Put it on the painting');
  place.onclick = () => {
    if (!st.text.trim()) { toast('Type something first', { type: 'warn' }); area.focus(); return; }
    s.close(); onPlace(renderText({ ...st, color }), st.text);
  };
  s.body.append(area, prev,
    row('Font', segmented(FONTS.map(f => ({ value: f.id, label: f.label })), st.font, v => { st.font = v; settings.set('txtFont', v); draw(); }, 'Font')),
    h('div', { class: 'bs-row' }, h('span', { class: 'bs-lbl' }, 'Size'), size, sizeVal),
    row('Style', h('span', { class: 'ly-flags' },
      h('button', { class: 'chip' + (st.bold ? ' on' : ''), 'aria-pressed': String(st.bold), onclick: e => { st.bold = !st.bold; settings.set('txtBold', st.bold); e.currentTarget.classList.toggle('on', st.bold); e.currentTarget.setAttribute('aria-pressed', String(st.bold)); draw(); } }, 'B Bold'),
      h('button', { class: 'chip', 'aria-pressed': 'false', onclick: e => { st.italic = !st.italic; e.currentTarget.classList.toggle('on', st.italic); e.currentTarget.setAttribute('aria-pressed', String(st.italic)); draw(); } }, 'I Italic'))),
    row('Line up', segmented([{ value: 'left', label: 'Left' }, { value: 'center', label: 'Middle' }, { value: 'right', label: 'Right' }], st.align, v => { st.align = v; settings.set('txtAlign', v); draw(); }, 'Text alignment')),
    h('div', { class: 'bs-row' }, h('span', { class: 'bs-lbl' }, 'Outline', h('small', {}, 'Comic and sticker lettering')), ol, olVal),
    row('Outline colour', segmented([{ value: '#ffffff', label: 'White' }, { value: '#000000', label: 'Black' }], st.outlineColor, v => { st.outlineColor = v; settings.set('txtOutlineColor', v); draw(); }, 'Outline colour')),
    h('p', { class: 'hint' }, 'Uses your current colour. It lands on a new layer, ready to move, resize and turn; it becomes paint when you tap ✓ Done.'),
    place);
  draw();
  setTimeout(() => area.focus(), 50);
  return s;
}
