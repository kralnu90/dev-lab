// Export: print / PDF, contact sheet picture, every panel as PNG (zip), and the editable storyboard file.
import { h, sheet, segmented, toggle, row, toast, downloadBlob } from '../../tileset-creator/js/ui.js';
import { makeZip } from '../../audio-lab/js/util/zip.js';
import { toAssetData, fromAsset, fileBase, FILE_EXT, flowText, SHOTS, MOVES, TRANSITIONS, aspectOf, fmtTime, timeline, totalDuration } from './model.js';
import { panelCanvas, canvasToBlob, blobToDataURL, dataURLToBlob, makeCanvas } from './render.js';
import { cutsceneFiles } from './cutscene.js';
import { recordVideo, canRecordVideo, videoFormat } from './video.js';
import { hasBranches } from './model.js';

/** The game cutscene zip: cutscene.json, panel pictures, sounds, Godot player, README. */
export async function cutsceneZip(b) {
  return makeZip(await cutsceneFiles(b, async p => canvasToBlob(await panelCanvas(p, b.aspect))));
}

/** Record the video with a progress sheet (Cancel stops it). */
export function openVideo(b, settings) {
  const fmt = canRecordVideo() ? videoFormat() : null;
  const s = sheet({ title: 'Video' });
  if (!fmt) {
    s.body.append(h('p', {}, 'This browser can\'t record video. Chrome, Edge and recent Safari can.'));
    return;
  }
  let subs = settings.get('videoSubs', 'dialogue');
  const total = totalDuration(b);
  const go = h('button', { class: 'btn wide export-main' }, `🎞️ Record the video (${fmtTime(total)}${hasBranches(b) ? '+' : ''})`);
  const bar = h('div', { class: 'meter' }, h('div', { class: 'meter-fill' }));
  const status = h('p', { class: 'hint' }, '');
  const cancel = h('button', { class: 'btn ghost hidden' }, 'Cancel');
  let ctl = null;
  cancel.onclick = () => ctl && ctl.abort();
  go.onclick = async () => {
    go.disabled = true; cancel.classList.remove('hidden'); bar.classList.add('on');
    ctl = new AbortController();
    status.textContent = 'Recording… keep this tab open (it plays through once in real time).';
    try {
      const r = await recordVideo(b, { subs, vols: { musicVol: settings.get('musicVol', 0.7), sfxVol: settings.get('sfxVol', 0.9) }, signal: ctl.signal,
        onProgress: u => { bar.firstChild.style.width = Math.round(u * 100) + '%'; } });
      if (!r) { status.textContent = 'Cancelled.'; return; }
      downloadBlob(r.blob, `${fileBase(b.name)}.${r.ext}`);
      status.textContent = `Saved: ${fileBase(b.name)}.${r.ext} (${(r.blob.size / 1048576).toFixed(1)} MB)`;
      toast('Video saved', { type: 'ok' });
    } catch (e) { console.error(e); status.textContent = ''; toast('Video failed: ' + (e.message || e), { type: 'error', ms: 7000 }); }
    finally { go.disabled = false; cancel.classList.add('hidden'); ctl = null; }
  };
  s.body.append(
    h('p', {}, `The animatic as a ${fmt.ext.toUpperCase()} video (720p): pictures, camera moves, fades, sounds and music.`),
    row('Subtitles', segmented([{ value: 'dialogue', label: 'Dialogue' }, { value: 'all', label: '+ Action' }, { value: 'off', label: 'Off' }], subs, v => { subs = v; settings.set('videoSubs', v); }, 'Subtitles in the video'), 'Written into the picture, with scene titles'),
    go, bar, status, h('div', { class: 'btn-row' }, cancel),
    hasBranches(b) ? h('p', { class: 'hint' }, '🔀 This board has choices: the video follows the first choice each time. Use ▶ Play to try the others.') : null);
  return s;
}

const shotLabel = id => (SHOTS.find(s => s.id === id) || SHOTS[0]).label;
const moveLabel = id => (MOVES.find(s => s.id === id) || MOVES[0]).label;
const transLabel = id => (TRANSITIONS.find(s => s.id === id) || TRANSITIONS[0]).label;

/** The editable storyboard file (a shared `storyboard` asset). */
export async function boardFile(b) {
  const data = await toAssetData(b, blobToDataURL);
  const asset = KDL.makeAsset('storyboard', b.name, data, { tool: 'storyboard', app: `Kralnu Dev Lab Storyboard v${KDL.VERSION}` });
  return { blob: new Blob([JSON.stringify(asset)], { type: 'application/json' }), name: fileBase(b.name) + FILE_EXT };
}
export async function importBoardFile(file) {
  return fromAsset(JSON.parse(await file.text()), dataURLToBlob);
}

/** Every panel as a numbered PNG, plus a text file of the script. */
export async function zipPanels(b) {
  const files = [];
  const pad = String(b.panels.length).length;
  for (let i = 0; i < b.panels.length; i++) {
    const c = await panelCanvas(b.panels[i], b.aspect);
    files.push({ name: `${fileBase(b.name)}-${String(i + 1).padStart(pad, '0')}.png`, data: await canvasToBlob(c) });
  }
  files.push({ name: 'script.txt', data: scriptText(b) });
  // Every sound used, once each, so the board can be rebuilt in a game engine or video editor.
  const seen = new Set();
  const ext = blob => ({ 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac', 'audio/webm': 'webm' }[blob.type] || 'wav');
  const refs = [...(b.music ? [b.music.ref] : []), ...b.panels.flatMap(p => (p.sounds || []).map(x => x.ref))];
  for (const r of refs) { if (seen.has(r.blob)) continue; seen.add(r.blob); files.push({ name: `sounds/${fileBase(r.name)}.${ext(r.blob)}`, data: r.blob }); }
  return makeZip(files);
}

/** The board as plain text: panel by panel, with times, shots, action and dialogue. */
export function scriptText(b) {
  const tl = timeline(b);
  const out = [`${b.name}`, `${b.panels.length} panels · ${fmtTime(totalDuration(b))} · ${b.aspect}`];
  if (b.cast && b.cast.length) out.push(`Cast: ${b.cast.map(c => c.name).join(', ')}`);
  if (b.music) out.push(`Music: ${b.music.ref.name}`);
  out.push('');
  b.panels.forEach((p, i) => {
    if (p.scene && p.scene.trim()) out.push(`=== ${p.scene.trim().toUpperCase()} ===`, '');
    out.push(`PANEL ${i + 1}  (${fmtTime(tl[i].start)} – ${fmtTime(tl[i].end)})`);
    const bits = [p.shot && shotLabel(p.shot), p.move !== 'static' && moveLabel(p.move), p.transition !== 'cut' && transLabel(p.transition)].filter(Boolean);
    if (bits.length) out.push(bits.join(' · '));
    if (p.action.trim()) out.push(p.action.trim());
    for (const l of p.dialogue) if (l.line.trim()) out.push(`    ${(l.who || '?').toUpperCase()}: ${l.line.trim()}`);
    for (const x of p.sounds || []) out.push(`  [Sound: ${x.ref.name} at ${fmtTime(x.at)}]`);
    if (p.choices.length || p.next) out.push(`  >> ${flowText(b, p)}`);
    if (p.notes.trim()) out.push(`  Notes: ${p.notes.trim()}`);
    out.push('');
  });
  out.push(`Made with Kralnu Dev Lab – Storyboard v${typeof KDL !== 'undefined' ? KDL.VERSION : ''}`);
  return out.join('\n');
}

/** One picture of the whole board: numbered panels in a grid with their first line of text. */
export async function contactSheet(b, { cols } = {}) {
  const a = aspectOf(b.aspect);
  const n = b.panels.length;
  cols = cols || (a.w >= a.h ? Math.min(4, Math.max(2, Math.ceil(Math.sqrt(n)))) : Math.min(6, Math.max(3, Math.ceil(Math.sqrt(n * 1.6)))));
  const pw = a.w >= a.h ? 360 : 220, ph = Math.round(pw * a.h / a.w);
  const gap = 18, textH = 54, head = 70;
  const rows = Math.ceil(n / cols);
  const W = gap + cols * (pw + gap), H = head + rows * (ph + textH + gap) + 30;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#f7f5ef'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1b1b1f'; g.font = 'bold 28px system-ui, sans-serif'; g.textBaseline = 'top';
  g.fillText(b.name, gap, 18);
  g.font = '15px system-ui, sans-serif'; g.fillStyle = '#5b5f6e';
  g.fillText(`${n} panels · ${fmtTime(totalDuration(b))}`, gap, 50);
  for (let i = 0; i < n; i++) {
    const p = b.panels[i];
    const x = gap + (i % cols) * (pw + gap), y = head + Math.floor(i / cols) * (ph + textH + gap);
    g.drawImage(await panelCanvas(p, b.aspect, pw * 2), x, y, pw, ph);
    g.strokeStyle = '#1b1b1f'; g.lineWidth = 2; g.strokeRect(x, y, pw, ph);
    g.fillStyle = '#1b1b1f'; g.fillRect(x, y, 34, 24);
    g.fillStyle = '#fff'; g.font = 'bold 14px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(String(i + 1), x + 17, y + 5); g.textAlign = 'left';
    g.fillStyle = '#5b5f6e'; g.font = '12px system-ui, sans-serif';
    g.fillText([p.shot && (SHOTS.find(s => s.id === p.shot) || {}).short, fmtTime(p.duration), p.move !== 'static' && moveLabel(p.move)].filter(Boolean).join(' · '), x, y + ph + 6);
    const first = p.action.trim() || (p.dialogue.find(l => l.line.trim()) ? (q => (q.who ? q.who + ': ' : '') + q.line.trim())(p.dialogue.find(l => l.line.trim())) : '');
    g.fillStyle = '#1b1b1f'; g.font = '14px system-ui, sans-serif';
    wrapText(g, first, x, y + ph + 22, pw, 16, 2);
  }
  g.fillStyle = '#9aa0b8'; g.font = '12px system-ui, sans-serif';
  g.fillText('Made with Kralnu Dev Lab – Storyboard', gap, H - 22);
  return canvasToBlob(c);
}

function wrapText(g, text, x, y, maxW, lineH, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  let line = '', n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + ' ' + words[i] : words[i];
    if (g.measureText(test).width > maxW && line) {
      if (n === maxLines - 1) { g.fillText(fit(g, line + ' ' + words.slice(i).join(' '), maxW), x, y + n * lineH); return; }
      g.fillText(line, x, y + n * lineH); n++; line = words[i];
    } else line = test;
  }
  if (line) g.fillText(fit(g, line, maxW), x, y + n * lineH);
}
function fit(g, s, maxW) { if (g.measureText(s).width <= maxW) return s; while (s.length > 1 && g.measureText(s + '…').width > maxW) s = s.slice(0, -1); return s + '…'; }

/* ---------- print / PDF ---------- */

/** Builds the print pages (kept out of sight on screen; print CSS shows only these). Returns the element. */
export async function buildPrint(b, { perPage = 4, withText = true } = {}) {
  document.querySelector('.print-root')?.remove();
  const a = aspectOf(b.aspect);
  const tall = a.h > a.w;
  // Columns per page: tall panels sit side by side; wide ones stack.
  const cols = tall ? { 2: 2, 4: 2, 6: 3 }[perPage] : { 2: 1, 4: 2, 6: 2 }[perPage];
  const tl = timeline(b);
  const root = h('div', { class: 'print-root', 'aria-hidden': 'true' });
  const pages = Math.ceil(b.panels.length / perPage);
  for (let pg = 0; pg < pages; pg++) {
    const grid = h('div', { class: 'pr-grid', style: { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } });
    for (let i = pg * perPage; i < Math.min(b.panels.length, (pg + 1) * perPage); i++) {
      const p = b.panels[i];
      const url = await blobToDataURL(await canvasToBlob(await panelCanvas(p, b.aspect, Math.min(a.w, 960)), 'image/jpeg', 0.9));
      const meta = [p.shot && shotLabel(p.shot), p.move !== 'static' && moveLabel(p.move), p.transition !== 'cut' && transLabel(p.transition), fmtTime(p.duration)].filter(Boolean).join(' · ');
      if (p.scene && p.scene.trim()) grid.append(h('div', { class: 'pr-scene', style: { gridColumn: '1 / -1' } }, '🎬 ' + p.scene.trim()));
      grid.append(h('div', { class: 'pr-panel' },
        h('div', { class: 'pr-pic' }, h('img', { src: url, alt: `Panel ${i + 1}` }), h('span', { class: 'pr-n' }, String(i + 1))),
        h('div', { class: 'pr-meta' }, h('b', {}, `Panel ${i + 1}`), ` · ${fmtTime(tl[i].start)} · ${meta}`),
        withText && p.action.trim() ? h('p', { class: 'pr-action' }, p.action.trim()) : null,
        withText ? p.dialogue.filter(l => l.line.trim()).map(l => h('p', { class: 'pr-line' }, h('b', {}, (l.who || '?').toUpperCase() + ': '), l.line.trim())) : null,
        withText && (p.choices.length || p.next) ? h('p', { class: 'pr-flow' }, '🔀 ' + flowText(b, p)) : null,
        withText && p.sounds && p.sounds.length ? h('p', { class: 'pr-notes' }, '🔊 ' + p.sounds.map(x => `${x.ref.name} (${fmtTime(x.at)})`).join(', ')) : null,
        withText && p.notes.trim() ? h('p', { class: 'pr-notes' }, p.notes.trim()) : null));
    }
    root.append(h('section', { class: 'pr-page' },
      h('header', { class: 'pr-head' }, h('b', {}, b.name), h('span', {}, `Page ${pg + 1} of ${pages} · ${b.panels.length} panels · ${fmtTime(totalDuration(b))}${b.music ? ' · 🎵 ' + b.music.ref.name : ''}`)),
      grid,
      h('footer', { class: 'pr-foot' }, 'Made with Kralnu Dev Lab – Storyboard')));
  }
  document.body.append(root);
  await Promise.all([...root.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
  return root;
}

export function openExport(b, settings, { onFlush } = {}) {
  const s = sheet({ title: 'Export' });
  let perPage = settings.get('printPer', 4), withText = settings.get('printText', true);
  const busy = async (btn, fn) => {
    btn.disabled = true;
    try { await onFlush?.(); await fn(); } catch (e) { console.error(e); toast('Export failed: ' + (e.message || e), { type: 'error', ms: 6000 }); }
    finally { btn.disabled = false; }
  };
  const printBtn = h('button', { class: 'btn wide export-main' }, '🖨️ Print or save as PDF');
  printBtn.onclick = () => busy(printBtn, async () => {
    await buildPrint(b, { perPage, withText });
    const done = () => { document.querySelector('.print-root')?.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  });
  const sheetBtn = h('button', { class: 'btn ghost' }, '🖼️ Contact sheet');
  sheetBtn.onclick = () => busy(sheetBtn, async () => { downloadBlob(await contactSheet(b), fileBase(b.name) + '-sheet.png'); toast('Contact sheet saved', { type: 'ok' }); });
  const zipBtn = h('button', { class: 'btn ghost' }, '📦 Panels, script, sounds');
  zipBtn.onclick = () => busy(zipBtn, async () => { downloadBlob(await zipPanels(b), fileBase(b.name) + '-panels.zip'); toast('Every panel saved, plus the script and the sounds', { type: 'ok' }); });
  const fileBtn = h('button', { class: 'btn ghost' }, '💾 Storyboard file');
  const videoBtn = h('button', { class: 'btn ghost' }, '🎞️ Video');
  videoBtn.onclick = async () => { await onFlush?.(); openVideo(b, settings); };
  const gameBtn = h('button', { class: 'btn ghost' }, '🎮 Game cutscene');
  gameBtn.onclick = () => busy(gameBtn, async () => { downloadBlob(await cutsceneZip(b), fileBase(b.name) + '-cutscene.zip'); toast('Cutscene saved: see README.txt inside for Godot', { type: 'ok', ms: 5000 }); });
  fileBtn.onclick = () => busy(fileBtn, async () => { const f = await boardFile(b); downloadBlob(f.blob, f.name); toast('Saved: open it with Home → Import', { type: 'ok' }); });
  s.body.append(
    printBtn,
    row('Panels per page', segmented([{ value: 2, label: '2' }, { value: 4, label: '4' }, { value: 6, label: '6' }], perPage, v => { perPage = v; settings.set('printPer', v); }, 'Panels per page')),
    row('Include the text', toggle(withText, v => { withText = v; settings.set('printText', v); }), 'Action, dialogue and notes under each panel'),
    h('p', { class: 'hint' }, 'To make a PDF, choose "Save as PDF" as the printer.'),
    h('div', { class: 'export-grid' }, videoBtn, gameBtn, sheetBtn, zipBtn, fileBtn),
    h('p', { class: 'hint' }, 'Game cutscene: pictures, sounds and a cutscene.json your game can play, with a ready-made Godot 4 player (see README.txt inside). The storyboard file keeps everything editable: open it with Home → Import on any device.'));
  return s;
}
