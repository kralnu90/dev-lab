// Export: PNG / JPG of the finished picture, every layer as a PNG (zip), and the editable Studio Art file.
import { h, sheet, toggle, row, toast, downloadBlob, segmented } from '../../tileset-creator/js/ui.js';
import { makeZip } from '../../audio-lab/js/util/zip.js';
import { toAssetData, fromAsset, fileBase, FILE_EXT } from './model.js';
import { psdBlob, openSendToPixelArt } from './lab-io.js';
import { openAnimExport } from './animation.js';

export const canvasToBlob = (c, type = 'image/png', q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not make the picture'))), type, q));
const blobToDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const dataURLToBlob = async url => (await fetch(url)).blob();

export async function paintingFile(p) {
  const asset = KDL.makeAsset('painting', p.name, await toAssetData(p, blobToDataURL), { tool: 'studio-art', app: `Kralnu Dev Lab Studio Art v${KDL.VERSION}` });
  return { blob: new Blob([JSON.stringify(asset)], { type: 'application/json' }), name: fileBase(p.name) + FILE_EXT };
}
export async function importPaintingFile(file) { return fromAsset(JSON.parse(await file.text()), dataURLToBlob); }

/** Every layer as a numbered PNG (bottom first), plus the finished picture. */
export async function zipLayers(painter, doc) {
  const pad = String(doc.layers.length).length, files = [];
  for (let i = 0; i < doc.layers.length; i++) {
    const l = doc.layers[i];
    files.push({ name: `layers/${String(i + 1).padStart(pad, '0')}-${fileBase(l.name)}${l.visible ? '' : '-hidden'}.png`, data: await painter.layerBlob(l.id) });
  }
  files.push({ name: `${fileBase(doc.name)}.png`, data: await canvasToBlob(painter.flatten()) });
  files.push({ name: 'README.txt', data: `${doc.name} – ${doc.w} × ${doc.h}, ${doc.layers.length} layers (bottom first in layers/).\nLayer settings: ${doc.layers.map((l, i) => `${i + 1}. ${l.name} (${Math.round(l.opacity * 100)}%, ${l.blend === 'source-over' ? 'normal' : l.blend}${l.visible ? '' : ', hidden'})`).join('; ')}\nPaper: ${doc.paper || 'none (see-through)'}\nMade with Kralnu Dev Lab – Studio Art v${KDL.VERSION}. Made by you: no licence needed.\n` });
  return makeZip(files);
}

export function openExport(painter, doc, settings, { onFlush } = {}) {
  const s = sheet({ title: 'Export' });
  let fmt = settings.get('exportFmt', 'png'), paper = settings.get('exportPaper', true), scale = settings.get('exportScale', 1);
  const busy = async (btn, fn) => { btn.disabled = true; try { await onFlush?.(); await fn(); } catch (e) { console.error(e); toast('Export failed: ' + (e.message || e), { type: 'error', ms: 6000 }); } finally { btn.disabled = false; } };
  const main = h('button', { class: 'btn wide export-main' }, '🖼️ Save the picture');
  const sizeHint = h('p', { class: 'hint' });
  const updateHint = () => { sizeHint.textContent = `${Math.round(doc.w * scale)} × ${Math.round(doc.h * scale)} pixels${fmt === 'jpg' ? ' · JPG has no see-through parts (paper is always included)' : ''}${doc.anim && doc.anim.on ? ' · the frame you are on' : ''}`; };
  main.onclick = () => busy(main, async () => {
    const c = painter.flatten(scale, { paper: paper || fmt === 'jpg' });
    if (fmt === 'jpg' && !doc.paper) { const g = c.getContext('2d'); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
    const blob = await canvasToBlob(c, fmt === 'jpg' ? 'image/jpeg' : 'image/png', 0.92);
    downloadBlob(blob, `${fileBase(doc.name)}.${fmt}`);
    toast('Picture saved', { type: 'ok' });
  });
  const zipBtn = h('button', { class: 'btn ghost' }, '📚 Layers as PNGs');
  zipBtn.onclick = () => busy(zipBtn, async () => { downloadBlob(await zipLayers(painter, doc), `${fileBase(doc.name)}-layers.zip`); toast('Every layer saved', { type: 'ok' }); });
  const psdBtn = h('button', { class: 'btn ghost' }, '🗂️ PSD (layers)');
  psdBtn.onclick = () => busy(psdBtn, async () => { downloadBlob(await psdBlob(painter, doc), `${fileBase(doc.name)}.psd`); toast('PSD saved: Photoshop, Krita, GIMP and Photopea open it with every layer', { type: 'ok', ms: 4500 }); });
  const pxBtn = h('button', { class: 'btn ghost' }, '🎨 Send to Pixel Art');
  pxBtn.onclick = async () => { await onFlush?.(); s.close(); openSendToPixelArt(painter, doc, settings); };
  const tplBtn = h('button', { class: 'btn ghost', style: { gridColumn: '1 / -1' } }, '⭐ Practice template');
  tplBtn.onclick = () => busy(tplBtn, async () => { const m = await import('./practice-mine.js'); s.close(); await m.openFromPainting(doc, l => painter.canvasOf(l.id)); });
  const fileBtn = h('button', { class: 'btn ghost' }, '💾 Studio Art file');
  fileBtn.onclick = () => busy(fileBtn, async () => { const f = await paintingFile(doc); downloadBlob(f.blob, f.name); toast('Saved: open it with Home → Import', { type: 'ok' }); });
  const animOn = doc.anim && doc.anim.on;
  const animBtn = animOn ? h('button', { class: 'btn wide ghost' }, '🎬 Animation: GIF, sprite sheet, frames, video') : null;
  if (animBtn) animBtn.onclick = async () => { await onFlush?.(); s.close(); openAnimExport(painter, doc, settings, { onFlush }); };
  s.body.append(
    animBtn || '',
    main,
    row('Format', segmented([{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }], fmt, v => { fmt = v; settings.set('exportFmt', v); updateHint(); }, 'Format'), 'PNG keeps every detail; JPG is smaller'),
    row('Size', segmented([{ value: 0.25, label: '¼' }, { value: 0.5, label: '½' }, { value: 1, label: 'Full' }, { value: 2, label: '2×' }], scale, v => { scale = v; settings.set('exportScale', v); updateHint(); }, 'Size')),
    row('Include the paper', toggle(paper, v => { paper = v; settings.set('exportPaper', v); }), 'Off: a PNG with a see-through background'),
    sizeHint,
    h('div', { class: 'export-grid' }, psdBtn, zipBtn, pxBtn, fileBtn, tplBtn),
    h('p', { class: 'hint' }, 'PSD keeps the layers, their opacity and blend modes for other art programs. The Studio Art file keeps everything editable here: open it with Home → Import on any device. Storyboard can use your paintings directly (Add a picture → 🖌️ Painting). ⭐ Practice template saves a layer (your outline) to Practice → My templates.'));
  updateHint();
  return s;
}
