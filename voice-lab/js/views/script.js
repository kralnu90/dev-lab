// Script: paste it, tidy it, see how far along you are.
import { h, sheet, toast, menuSheet, confirmSheet, row, toggle } from '../../../tileset-creator/js/ui.js';
import { app, place, pgo, changed, linesOf, addLine, undoable, refreshScreen } from '../app.js';
import { characterOf, statusOf, STATUS, counts, lineCode, parseScript, addScript, takeOf } from '../model.js';
import { openSend, openImport } from './actor.js';
import { projectShell, statusBadge, charChip, charSelect, empty, plural } from './common.js';

const SAMPLE = 'GUARD: Halt! Nobody passes after dark.\nMIRA (tired): I have walked for three days. Please.\nGUARD: Then one more night won\'t hurt you.\nMIRA: You have no idea what is following me.';

export function scriptView(root) {
  const p = app.project, at = place(), body = h('div', { class: 'script-body' });
  if (at.who && !p.characters.some(c => c.id === at.who)) { at.who = ''; place({ who: '' }); }
  projectShell(root, 'script', body);
  if (!p.lines.length) {
    body.append(empty('📝', 'What do they say?', 'Paste a script: one line of text is one line of dialogue. Start a line with GUARD: and it goes to the Guard.',
      h('button', { class: 'btn big', onclick: () => openPaste() }, '📋 Paste a script'), h('button', { class: 'btn ghost', onclick: () => openEditLine(null) }, '＋ Write one line')));
    return {};
  }
  const listEl = h('div', { class: 'line-list' }), k = counts(p), pct = Math.round(k.approved / k.total * 100);
  const next = p.lines.find(l => statusOf(l) === 'todo'), waiting = p.lines.find(l => statusOf(l) === 'recorded');
  const step = next ? h('button', { class: 'btn wide big', onclick: () => { place({ who: '', line: next.id }); pgo(`record/${next.id}`); } }, `🎙️ ${k.recorded + k.approved ? 'Carry on recording' : 'Start recording'}`)
    : waiting ? h('button', { class: 'btn wide big', onclick: () => { place({ who: '', line: waiting.id }); pgo(`voice/${waiting.id}`); } }, `🎛️ Tweak and approve (${k.recorded} waiting)`)
      : h('button', { class: 'btn wide big', onclick: () => pgo('export') }, '📦 All approved: export');
  const fill = () => {
    const shown = linesOf(at.who).filter(l => !at.status || statusOf(l) === at.status);
    listEl.replaceChildren(...(shown.length ? shown.map(l => lineCard(l, shown)) : [h('p', { class: 'hint center' }, 'No lines match. ', h('button', { class: 'chip', onclick: () => { place({ who: '', status: '' }); refreshScreen(); } }, 'Show all'))]));
  };
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Status' }, ...[['', 'All', k.total], ...Object.entries(STATUS).map(([id, s]) => [id, `${s.icon} ${s.label}`, k[id]])].map(([id, label, n]) =>
    h('button', { class: 'chip' + (at.status === id ? ' on' : ''), 'aria-pressed': String(at.status === id), onclick: e => { at.status = id; place({ status: id }); [...chips.children].forEach(b => { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); fill(); } }, `${label} ${n}`)));
  body.append(
    h('section', { class: 'progress-card' }, h('b', {}, `${k.approved} of ${plural(k.total, 'line')} approved`), h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Lines approved' }, h('i', { style: { width: pct + '%' } }), h('i', { class: 'part', style: { width: Math.round(k.recorded / k.total * 100) + '%' } })), h('small', { class: 'hint' }, `${k.recorded} recorded and waiting · ${k.todo} to record`)),
    step,
    h('div', { class: 'two' }, h('button', { class: 'btn ghost', onclick: () => openPaste() }, '📋 Paste more'), h('button', { class: 'btn ghost', onclick: () => openEditLine(null) }, '＋ Add line')),
    h('div', { class: 'two' }, h('button', { class: 'btn ghost', onclick: openSend }, '📤 Send to actor'), h('button', { class: 'btn ghost', onclick: openImport }, '📥 Import actor takes')),
    charSelect(at.who, v => { at.who = v; place({ who: v }); fill(); }, { all: '👥 Every character', aria: 'Show lines for' }), chips, listEl);
  fill();

  function lineCard(l, shown) {
    const c = characterOf(p, l), s = statusOf(l), i = shown.indexOf(l);
    const card = h('article', { class: 'line-card', style: { borderLeftColor: c.color }, dataset: { id: l.id } },
      h('button', { class: 'drag', 'aria-label': `Drag to reorder ${lineCode(l)}`, tabindex: -1 }, '⠿'),
      h('button', { class: 'lc-main', 'aria-label': `Edit ${lineCode(l)}: ${l.text}`, onclick: () => openEditLine(l) },
        h('span', { class: 'lc-top' }, charChip(c), h('small', {}, lineCode(l)), statusBadge(l)), h('span', { class: 'lc-text' }, l.text || '(no words yet)'),
        l.notes ? h('small', { class: 'hint' }, '🎬 ' + l.notes) : null, l.takes.length > 1 ? h('small', { class: 'hint' }, plural(l.takes.length, 'take')) : null),
      h('div', { class: 'lc-side' },
        h('button', { class: 'icon-btn', 'aria-label': s === 'todo' ? `Record ${lineCode(l)}` : `Voice editor for ${lineCode(l)}`, onclick: () => { place({ line: l.id }); pgo(`${s === 'todo' ? 'record' : 'voice'}/${l.id}`); } }, s === 'todo' ? '🎙️' : '🎛️'),
        h('button', { class: 'icon-btn', 'aria-label': `Options for ${lineCode(l)}`, onclick: () => menuSheet(`${lineCode(l)} · ${c.name}`, [
          { icon: '✏️', label: 'Edit', action: () => openEditLine(l) },
          takeOf(l) ? { icon: l.approved ? '↩' : '✓', label: l.approved ? 'Take back approval' : 'Approve', action: () => { l.approved = !l.approved; changed(); refreshScreen(); } } : null,
          { icon: '🎙️', label: 'Record', action: () => pgo(`record/${l.id}`) },
          { icon: '↑', label: 'Move up', disabled: i === 0, action: () => move(l, shown[i - 1], false) },
          { icon: '↓', label: 'Move down', disabled: i === shown.length - 1, action: () => move(l, shown[i + 1], true) },
          { icon: '🗑️', label: 'Delete', danger: true, action: () => deleteLine(l) }]) }, '⋯')));
    dragging(card, l); return card;
  }
  function move(l, target, after) { if (!target) return; const a = p.lines; a.splice(a.indexOf(l), 1); a.splice(a.indexOf(target) + (after ? 1 : 0), 0, l); changed(); fill(); }
  function dragging(card, l) {
    const grip = card.querySelector('.drag');
    grip.addEventListener('pointerdown', e => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId); card.classList.add('dragging'); const scroller = body.parentElement; let moved = false;
      const mv = ev => {
        const box = scroller.getBoundingClientRect(); if (ev.clientY < box.top + 60) scroller.scrollTop -= 12; else if (ev.clientY > box.bottom - 60) scroller.scrollTop += 12;
        const prev = card.previousElementSibling, nxt = card.nextElementSibling, mid = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
        if (prev && ev.clientY < mid(prev)) { prev.before(card); moved = true; } else if (nxt && ev.clientY > mid(nxt)) { nxt.after(card); moved = true; }
      };
      const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); card.classList.remove('dragging'); if (!moved) return;
        const prev = card.previousElementSibling, nxt = card.nextElementSibling, byId = el => el && p.lines.find(x => x.id === el.dataset.id); if (prev) move(l, byId(prev), true); else move(l, byId(nxt), false); };
      grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
  }
  return {};
}

export async function deleteLine(l, done) {
  if (!(await confirmSheet({ title: `Delete ${lineCode(l)}?`, message: l.takes.length ? `The line and its ${plural(l.takes.length, 'take')} go from this device.` : 'The line is removed from the script.', confirmLabel: 'Delete line', danger: true }))) return;
  done && done();
  await undoable('Line deleted', () => { app.project.lines = app.project.lines.filter(x => x.id !== l.id); }, { takeIds: l.takes.map(t => t.id) });
}

/** Add (line = null) or edit a line. */
export function openEditLine(line, onSaved) {
  const p = app.project, s = sheet({ title: line ? `Edit ${lineCode(line)}` : 'New line' });
  let who = line ? line.characterId : place().who || p.characters[p.characters.length - 1].id, ok = line && line.approved;
  const text = h('textarea', { class: 'field', rows: 4, maxlength: 2000, 'aria-label': 'Words', placeholder: 'What do they say?' }), notes = h('input', { class: 'field', maxlength: 500, 'aria-label': 'Notes', placeholder: 'softer, out of breath, turning away…' });
  text.value = line ? line.text : ''; notes.value = line ? line.notes : '';
  const save = again => {
    const t = text.value.replace(/\s*\n\s*/g, ' ').trim(); if (!t) { toast('Write the words first', { type: 'warn' }); text.focus(); return; }
    if (line) { if (line.characterId !== who) { line.characterId = who; line.voice = null; line.presetId = null; } line.text = t; line.notes = notes.value.trim(); line.approved = !!ok && !!takeOf(line); changed(); }
    else addLine(t, who, notes.value.trim());
    if (again) { text.value = ''; notes.value = ''; text.focus(); toast('Added', { type: 'ok', ms: 1200 }); dirty = true; return; }
    dirty = false; s.close(); if (onSaved) onSaved(); else refreshScreen();
  };
  let dirty = false; const close = s.close; s.close = () => { close(); if (dirty) refreshScreen(); };
  s.body.append(h('label', { class: 'field-label' }, 'Character'), charSelect(who, v => { who = v; }), h('label', { class: 'field-label' }, 'Words'), text, h('label', { class: 'field-label' }, 'Delivery notes (never spoken or exported; an actor sees them)'), notes);
  if (line && takeOf(line)) s.body.append(row('Approved', toggle(ok, v => { ok = v; }), 'Ready to export'));
  s.body.append(h('div', { class: 'btn-row' }, line ? h('button', { class: 'btn ghost danger-text', onclick: () => deleteLine(line, () => s.close()) }, '🗑️ Delete') : h('button', { class: 'btn ghost', onclick: () => save(true) }, 'Add another'), h('button', { class: 'btn', onclick: () => save(false) }, line ? 'Save' : 'Add line')));
  if (!line) setTimeout(() => text.focus(), 60);
}

/** Paste a script: shows who gets what before anything is added. */
export function openPaste() {
  const p = app.project, s = sheet({ title: 'Paste a script', wide: true }), ignore = new Set();
  let who = place().who || p.characters[0].id, parsed = { lines: [], created: [] };
  const box = h('textarea', { class: 'field script-box', rows: 9, 'aria-label': 'Script', placeholder: SAMPLE, spellcheck: 'true' }), out = h('div', { class: 'parse-out' });
  const add = h('button', { class: 'btn', disabled: true, onclick: () => { const r = addScript(p, parsed, who); changed(); s.close(); place({ who: '', status: '' }); refreshScreen(); toast(`Added ${plural(r.added, 'line')}${r.created.length ? ` and ${plural(r.created.length, 'new character')}` : ''}`, { type: 'ok', ms: 6000, action: r.created.length ? { label: '🎭 Cast them', fn: () => pgo('cast') } : null }); } }, 'Add');
  const read = () => {
    const cur = p.characters.find(c => c.id === who); parsed = parseScript(box.value, { characters: p.characters, currentName: cur.name, ignore });
    add.disabled = !parsed.lines.length; add.textContent = parsed.lines.length ? `Add ${plural(parsed.lines.length, 'line')}` : 'Add';
    const by = new Map(); for (const l of parsed.lines) by.set(l.name, (by.get(l.name) || 0) + 1);
    out.replaceChildren(...(parsed.lines.length ? [h('div', { class: 'chips' }, ...[...by].map(([n, k]) => { const isNew = parsed.created.includes(n); return h('span', { class: 'chip still' }, `${n}: ${k}`, isNew ? h('b', { class: 'new' }, ' new') : null, isNew ? h('button', { class: 'chip-x', 'aria-label': `${n} is not a character`, title: 'Not a character', onclick: () => { ignore.add(n.toLowerCase()); read(); } }, '✕') : null); }), ignore.size ? h('button', { class: 'chip', onclick: () => { ignore.clear(); read(); } }, '↶ Bring names back') : null),
      h('div', { class: 'parse-list' }, ...parsed.lines.slice(0, 60).map(l => h('p', {}, h('b', {}, l.name + ': '), l.text)), parsed.lines.length > 60 ? h('p', { class: 'hint' }, `…and ${parsed.lines.length - 60} more`) : null)] : []));
  };
  box.addEventListener('input', read);
  s.body.append(h('p', { class: 'hint' }, 'One line of text is one line of dialogue. NAME: at the start picks the character, NAME (whispering): adds a note, NAME: alone covers the lines under it.'), box,
    h('label', { class: 'field-label' }, 'Lines without a name go to'), charSelect(who, v => { who = v; read(); }), out,
    h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => { box.value = SAMPLE; read(); } }, 'Try the example'), add));
  setTimeout(() => box.focus(), 60);
}
