// Send to actor and Import actor takes: the two sheets on the Script screen.
import { h, sheet, toast, pickFiles, downloadBlob } from '../../../tileset-creator/js/ui.js';
import { app, changed, flush, secs, put, readTake, addActorTakes, refreshScreen, pgo } from '../app.js';
import { characterOf, lineCode, nextTakeNumber, statusOf } from '../model.js';
import { MAX_TAKE_SEC } from '../dsp/chain.js';
import { actorName, packData, buildPack, packName, markSent, readPack, matchNames, openZip, PACK_VERSION } from '../actor.js';
import { plural, charChip } from './common.js';

export function openSend() {
  const p = app.project, d = packData(p), s = sheet({ title: 'Send to actor' }), noted = d.lines.filter(l => l.notes).length + d.characters.filter(c => c.notes).length;
  const go = h('button', { class: 'btn wide big', onclick: async () => {
    go.disabled = true;
    try { const z = await buildPack(d); if (markSent(p)) { changed(); await flush(); } downloadBlob(z, packName(p)); s.close(); toast(`Saved ${packName(p)}. Send it to your actor however you usually talk.`, { type: 'ok', ms: 7000 }); }
    catch (e) { toast('That did not work: ' + e.message, { type: 'error', ms: 7000 }); go.disabled = false; }
  } }, '📤 Download actor pack');
  s.body.append(
    h('p', {}, `One ZIP with the whole script: ${plural(d.lines.length, 'line')} for ${plural(d.characters.length, 'character')}, and the file name to use for each.`),
    h('ul', { class: 'file-list' }, ...d.characters.map(c => { const l = d.lines.filter(x => x.characterId === c.id); return h('li', {}, h('b', {}, `${c.name}: ${plural(l.length, 'line')}`), h('code', {}, l[0].file + (l.length > 1 ? ` … ${l[l.length - 1].file}` : ''))); })),
    h('p', { class: 'hint' }, noted ? '🎬 Your notes on lines and characters go in too, so the actor sees your direction.' : '🎬 No notes yet. Add some to a line or a character and the actor sees them too.'),
    go, h('p', { class: 'hint' }, 'Nothing is uploaded: the ZIP is saved on this device and you pass it on yourself. When the recordings come back, use Import actor takes.'));
}

const SCRIPT_FILE = /^script(\s*\(\d+\))?\.(txt|html|json)$/i, JUNK = /(^|\/)(__MACOSX\/|\._|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i;
const baseName = n => n.split(/[\\/]/).pop();

export async function openImport() {
  const p = app.project, files = await pickFiles({ multiple: true }); // any file type: some phones hide ZIPs otherwise
  if (!files.length || app.project !== p) return;
  let open = true; const s = sheet({ title: 'Import actor takes', wide: true, onClose: () => { open = false; } });
  const bar = h('i', {}), txt = h('span', {}, 'Opening…'); put(s.body, h('div', { role: 'status' }, h('div', { class: 'progress' }, bar), h('div', { class: 'ep-row' }, txt)));
  const found = [], unread = [], packs = [], notes = []; let left = 0; // found: { name, get() → File }

  const add = async (name, get) => {
    if (JUNK.test(name)) return; const base = baseName(name);
    if (SCRIPT_FILE.test(base)) {
      left++; if (!/json$/i.test(base)) return;
      try { const k = readPack(JSON.parse((await (await get()).text()).replace(/^\ufeff/, ''))); if (!k) throw new Error(); packs.push(k); if (k.version !== PACK_VERSION) notes.push(`${base} was made by a different version of Voice Lab, so files are matched by name only.`); }
      catch (e) { notes.push(`${base} could not be read, so there is no check that it belongs to this project. Files are matched by name only.`); }
    } else found.push({ name: base, get });
  };
  for (const f of files) {
    if (!/\.zip$/i.test(f.name) && !/zip/.test(f.type)) { await add(f.name, async () => f); continue; }
    try { for (const z of await openZip(f)) await add(z.name, async () => new File([await z.read()], baseName(z.name))); }
    catch (e) { unread.push({ name: f.name, why: e.message }); }
  }
  if (!open) return;
  const other = packs.filter(k => k.projectId !== p.id);
  if (other.length) {
    const yes = await new Promise(res => { const old = s.close; s.close = () => { old(); res(false); };
      put(s.body, h('div', { class: 'card warn-card', role: 'alert' }, h('h3', {}, '⚠ This is for a different project'), h('p', {}, `These recordings came with a script for "${other[0].projectName}". You have "${p.name}" open.`), h('p', {}, 'If you carry on, files are matched by name only, so lines with the same name here could get the wrong recordings. You still see every match before anything is added.')),
        h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => res(true) }, 'Continue anyway'), h('button', { class: 'btn', onclick: () => s.close() }, 'Cancel'))); });
    if (!yes || !open) return;
    put(s.body, h('div', { role: 'status' }, h('div', { class: 'progress' }, bar), h('div', { class: 'ep-row' }, txt)));
  }

  const hits = matchNames(p, found.map(f => f.name), packs), good = [], strays = [];
  for (let i = 0; i < found.length; i++) {
    const f = found[i], m = hits[i]; if (!m.line) { strays.push(f.name); continue; }
    txt.textContent = `Reading ${i + 1} of ${found.length} · ${f.name}`; bar.style.width = Math.round(i / found.length * 100) + '%';
    try { good.push({ ...m, name: f.name, ...(await readTake(await f.get(), f.name)) }); } catch (e) { unread.push({ name: f.name, why: e.why || e.message }); }
    if (!open) return;
  }
  report();

  function report() {
    const order = new Map(p.lines.map((l, i) => [l, i])), next = new Map(); good.sort((a, b) => order.get(a.line) - order.get(b.line) || a.copy - b.copy);
    for (const g of good) { g.n = next.get(g.line) || nextTakeNumber(g.line); next.set(g.line, g.n + 1); }
    const missing = p.lines.filter(l => !l.takes.length && !next.has(l)), list = (cls, title, items) => (items.length ? h('section', { class: 'card ' + cls }, h('h3', {}, title), h('ul', { class: 'match-list' }, ...items)) : null);
    const btn = h('button', { class: 'btn wide big', onclick: async () => {
      btn.disabled = true; btn.textContent = 'Adding…';
      try {
        const kept = await addActorTakes(p, good); s.close(); refreshScreen();
        toast(`Added ${plural(good.length, 'take')} to ${plural(next.size, 'line')}.${kept ? ` ${plural(kept, 'approved line')} kept the take you approved.` : ''}`, { type: 'ok', ms: 8000, action: { label: '🎙️ Listen', fn: () => pgo(`record/${good[0].line.id}`) } });
      } catch (e) { toast(`Nothing was added. ${e.message}`, { type: 'error', ms: 9000 }); btn.disabled = false; btn.textContent = label; }
    } }), label = `Add ${plural(good.length, 'take')}`; btn.textContent = label;
    put(s.body,
      h('p', { class: 'match-sum' }, h('b', {}, `${good.length} matched`), ` · ${strays.length} without a line · ${unread.length} can't be read · ${missing.length} of ${plural(p.lines.length, 'line')} still without a take`),
      ...notes.map(n => h('p', { class: 'warn-text' }, '⚠ ' + n)),
      good.length ? [btn, h('p', { class: 'hint center' }, 'Nothing is added until you press this. Existing takes and approvals stay.')] : h('p', { class: 'warn-text' }, `Nothing to add. File names should look like ${p.lines.length ? actorName(p, p.lines[0]) : 'narrator_01'}.`),
      list('warn-card', `⚠ Can't be read (${unread.length})`, unread.map(u => h('li', {}, h('code', {}, u.name), h('small', {}, u.why)))),
      list('warn-card', `⚠ No line with this name (${strays.length})`, [...strays.map(n => h('li', {}, h('code', {}, n))), strays.length ? h('li', {}, h('small', {}, 'Rename the file and import it again, or open the line in Record and use Import a file.')) : null].filter(Boolean)),
      list('', `✓ Matched (${good.length})`, good.map(g => h('li', { dataset: { line: g.line.id } }, h('span', { class: 'lc-top' }, charChip(characterOf(p, g.line)), h('small', {}, lineCode(g.line))), h('span', { class: 'm-text' }, g.line.text || '(no words yet)'), h('code', {}, '← ' + g.name),
        h('small', {}, `Take ${g.n} · ${secs(g.duration)}${g.cut ? ` · longer than ${MAX_TAKE_SEC / 60} minutes: only the first ${MAX_TAKE_SEC / 60} are kept` : ''}${statusOf(g.line) === 'approved' ? ' · approved line: keeps its approved take' : ''}`)))),
      list('', `○ Still without a take (${missing.length})`, missing.map(l => h('li', {}, h('code', {}, actorName(p, l)), h('small', {}, l.text)))),
      left ? h('p', { class: 'hint' }, `Also in there, and not recordings: ${plural(left, 'script file')} from the pack.`) : null);
  }
}
