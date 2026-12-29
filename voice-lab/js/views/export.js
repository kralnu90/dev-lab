// Export: choose what, see the exact file names, get a zip.
import { h, toast, row, segmented, downloadBlob } from '../../../tileset-creator/js/ui.js';
import { app, settings, currentLine, place, pgo, changed, secs, put } from '../app.js';
import { exportList, counts, takeOf, statusOf, lineCode as code } from '../model.js';
import { projectShell, empty, plural, charSelect, backup, pickLine } from './common.js';
import { buildZip, renderItem, fileOf, zipName, saveToLibrary, sendToSoundLab, oggSupported } from '../export.js';

export function exportView(root, { scope: asked } = {}) {
  const p = app.project, body = h('div', { class: 'export-body' }); projectShell(root, 'export', body);
  if (!p.lines.some(takeOf)) { body.append(empty('📦', 'Nothing to export yet', 'Record a line first. When you like how it sounds, approve it, and it lands here.', h('button', { class: 'btn big', onclick: () => pgo(p.lines.length ? 'record' : 'script') }, p.lines.length ? '🎙️ Record' : '📝 Write the script'))); return {}; }
  const k = counts(p), line = takeOf(currentLine() || {takes: []}) ? currentLine() : p.lines.find(takeOf);
  let scope = asked || (k.approved ? 'all' : 'line'), who = place().who || (line && line.characterId) || p.characters[0].id, one = line, fmt = 'wav', running = null, alive = true;
  const items = () => exportList(p, scope === 'line' ? { kind: 'line', id: one && one.id } : scope === 'character' ? { kind: 'character', id: who } : { kind: 'all' });
  const listEl = h('section', { class: 'card' }), actions = h('div', { class: 'export-actions' }), pickEl = h('div', {}), prog = h('div', { class: 'export-progress hidden', role: 'status' }), note = h('div', {});
  const ext = f => (fmt === 'ogg' ? f.replace(/\.wav$/, '.ogg') : f);

  /** Runs a job with a progress bar and a Stop button. */
  async function job(label, fn) {
    if (running) return; let stop = false; running = true; note.replaceChildren(); draw();
    const bar = h('i', {}), txt = h('span', {}, label); prog.replaceChildren(h('div', { class: 'progress' }, bar), h('div', { class: 'ep-row' }, txt, h('button', { class: 'btn ghost small', onclick: () => { stop = true; txt.textContent = 'Stopping…'; } }, 'Stop'))); prog.classList.remove('hidden');
    try { await fn({ onProgress: (f, name) => { bar.style.width = Math.round(f * 100) + '%'; if (!stop) txt.textContent = `${label} ${Math.round(f * 100)}%${name ? ' · ' + ext(name) : ''}`; }, stopped: () => stop || !alive }); }
    catch (e) { if (alive) toast(e.cancelled ? 'Stopped. Nothing was saved.' : 'That did not work: ' + e.message, { type: e.cancelled ? 'info' : 'error', ms: 7000 }); }
    finally { running = null; prog.classList.add('hidden'); if (alive) draw(); }
  }
  const single = it => job('Rendering', async o => { const d = await renderItem(p, it, app.customs, f => o.onProgress(f, it.file)); if (o.stopped()) throw Object.assign(new Error(), { cancelled: true }); const f = await fileOf(d, fmt); downloadBlob(f.blob, f.name); toast(`Saved ${f.name}`, { type: 'ok', ms: 5000 }); });
  const zip = its => job('Making the zip', async o => { const z = await buildZip(p, its, app.customs, { fmt, ...o }), name = zipName(p, scope, (p.characters.find(c => c.id === who) || {}).name); downloadBlob(z, name); toast(`Saved ${name}: ${plural(its.length, 'line')} and the manifest`, { type: 'ok', ms: 6000 }); });
  const library = its => job('Saving to the library', async o => { const r = await saveToLibrary(p, its, app.customs, o); note.replaceChildren(h('p', { class: 'card ok-card' }, `✓ ${r.added ? plural(r.added, 'line') + ' added' : ''}${r.added && r.updated ? ', ' : ''}${r.updated ? plural(r.updated, 'line') + ' updated' : ''} in Audio Lab's Library. Storyboard can use them from there too. `, h('a', { href: '../audio-lab/' }, 'Open Audio Lab →'))); });
  const sound = it => job('Sending', async o => { await sendToSoundLab(p, it, app.customs, f => o.onProgress(f, it.file)); note.replaceChildren(h('p', { class: 'card ok-card' }, '✓ Sent. It appears in Sound Lab the next time you open it. ', h('a', { href: '../sound-lab/' }, 'Open Sound Lab →'))); });

  function draw() {
    const its = items(), waiting = scope === 'character' ? its.filter(x => statusOf(x.line) !== 'approved').length : 0, total = its.reduce((n, x) => n + x.take.duration, 0), busy = !!running;
    pickEl.replaceChildren(...(scope === 'character' ? [charSelect(who, v => { who = v; draw(); })] : scope === 'line' ? [h('button', { class: 'pick-item', onclick: () => pickLine('export', { onlyTakes: true, onPick: l => { one = l; place({ line: l.id }); draw(); } }) }, h('b', {}, one ? code(one) + ' ' : ''), one ? one.text || '(no words)' : 'Pick a line', h('small', { class: 'hint' }, 'Tap to pick another'))] : []));
    put(listEl, h('h3', {}, its.length ? `${plural(its.length, 'file')}, about ${secs(total)} of recordings` : 'No files'),
      its.length ? h('ul', { class: 'file-list' }, ...its.slice(0, 200).map(x => h('li', {}, h('code', {}, ext(x.file)), h('small', {}, x.line.text.slice(0, 80))))) : h('p', { class: 'hint' }, scope === 'all' ? 'No approved lines yet. Approve them in the voice editor or on the Script screen.' : 'Nothing recorded for this choice yet.'),
      its.length > 200 ? h('p', { class: 'hint' }, `…and ${its.length - 200} more`) : null, waiting ? h('p', { class: 'warn-text' }, `⚠ ${waiting} of these ${waiting === 1 ? 'is' : 'are'} not approved yet`) : null);
    const solo = its.length === 1 && scope === 'line';
    actions.replaceChildren(
      solo ? h('button', { class: 'btn wide big', disabled: busy, onclick: () => single(its[0]) }, `⬇ Download ${fmt === 'ogg' ? 'Ogg' : 'WAV'}`) : h('button', { class: 'btn wide big', disabled: busy || !its.length, onclick: () => zip(its) }, `📦 Download ZIP${its.length ? ` (${plural(its.length, 'line')} + manifest)` : ''}`),
      h('div', { class: 'two' }, h('button', { class: 'btn ghost', disabled: busy || !its.length, onclick: () => library(its) }, '📚 Save to Dev Lab library'), solo ? h('button', { class: 'btn ghost', disabled: busy, onclick: () => sound(its[0]) }, '🔊 Send to Sound Lab') : h('button', { class: 'btn ghost', onclick: () => backup(p.id) }, '💾 Back up project')));
  }
  const fmtRow = h('div', {}), drawFmt = async () => { const ok = await oggSupported(p.format.stereo); if (!alive) return; if (!ok) fmt = 'wav'; else fmt = settings.get('fmt', 'wav');
    fmtRow.replaceChildren(ok ? row('File type', segmented([{ value: 'wav', label: 'WAV' }, { value: 'ogg', label: 'Ogg (Opus)' }], fmt, v => { fmt = v; settings.set('fmt', v); draw(); }, 'File type'), 'WAV works everywhere. Ogg files are about ten times smaller') : row('File type', h('b', {}, 'WAV, 16-bit'), 'Works in every game engine')); draw(); };
  body.append(
    h('section', { class: 'card' }, h('h3', {}, 'What to export'), segmented([{ value: 'all', label: `✓ Approved (${k.approved})` }, { value: 'character', label: 'Character' }, { value: 'line', label: 'One line' }], scope, v => { scope = v; draw(); }, 'What to export'), pickEl),
    actions, prog, note, listEl,
    h('section', { class: 'card' }, h('h3', {}, 'Format'), fmtRow,
      row('Sample rate', segmented([{ value: 44100, label: '44.1 kHz' }, { value: 48000, label: '48 kHz' }], p.format.rate, v => { p.format.rate = +v; changed(); draw(); }, 'Sample rate'), '44.1 is right for most games'),
      row('Channels', segmented([{ value: false, label: 'Mono' }, { value: true, label: 'Stereo' }], p.format.stereo, v => { p.format.stereo = v; changed(); drawFmt(); }, 'Channels'), 'Mono suits dialogue. Stereo lets rooms, echo and chorus spread out'),
      h('p', { class: 'hint' }, 'Lines with Normalise on all come out at the same measured loudness (−16 LUFS) and never go over −1 dB, so nothing jumps in volume from line to line.')));
  void drawFmt(); draw();
  return { destroy() { alive = false; } };
}
