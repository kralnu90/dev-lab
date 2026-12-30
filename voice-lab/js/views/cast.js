// Cast: everyone in the project, their voice, their notes, how far along they are.
import { h, sheet, toast, menuSheet } from '../../../tileset-creator/js/ui.js';
import { app, pgo, place, changed, undoable, refreshScreen } from '../app.js';
import { counts, newCharacter, presetState, COLORS, ICONS, uid, takeOf } from '../model.js';
import { voiceSummary } from '../params.js';
import { projectShell, plural, voiceOptions, voiceById } from './common.js';

export function castView(root) {
  const p = app.project, body = h('div', { class: 'cast-body' });
  projectShell(root, 'cast', body);
  body.append(h('button', { class: 'btn wide big', onclick: () => openCharacter(null) }, '＋ New character'),
    h('div', { class: 'cast-grid' }, ...p.characters.map(c => {
      const k = counts(p, c.id), st = presetState(c.presetId, c.voice, app.customs);
      return h('article', { class: 'cast-card', style: { borderTopColor: c.color } },
        h('div', { class: 'cc-head' }, h('span', { class: 'cc-ico', style: { background: c.color + '33' }, 'aria-hidden': 'true' }, c.icon), h('div', { class: 'grow' }, h('h3', {}, c.name), h('small', {}, `${plural(k.total, 'line')} · ${k.approved} approved`)),
          h('button', { class: 'icon-btn', 'aria-label': `Options for ${c.name}`, onclick: () => menuSheet(c.name, [
            { icon: '✏️', label: 'Edit', action: () => openCharacter(c) },
            { icon: '⧉', label: 'Duplicate', hint: 'Same voice, no lines: Guard → Guard Captain', action: () => duplicate(c) },
            { icon: '📝', label: 'See their lines', action: () => { place({ who: c.id, status: '' }); pgo('script'); } },
            { icon: '🗑️', label: 'Delete', danger: true, disabled: p.characters.length < 2, hint: p.characters.length < 2 ? 'A project needs at least one' : null, action: () => remove(c) }]) }, '⋯')),
        h('p', { class: 'cc-voice' }, `${st.icon} ${st.name}`, st.modified || st.older ? h('b', { class: 'mod' }, st.older ? ' ● older settings' : ' ● modified') : null, h('small', {}, voiceSummary(c.voice))),
        c.notes ? h('p', { class: 'cc-notes' }, '🎬 ' + c.notes) : null,
        h('div', { class: 'two' }, h('button', { class: 'btn ghost', onclick: () => pgo(`voice-of/${c.id}`) }, '🎛️ Voice'), h('button', { class: 'btn ghost', disabled: !k.total, onclick: () => { place({ who: c.id }); pgo(k.todo ? 'record/' + p.lines.find(l => l.characterId === c.id && !l.takes.length).id : 'record'); } }, '🎙️ Record')));
    })));
  return {};
}
function duplicate(c) {
  const p = app.project, names = new Set(p.characters.map(x => x.name.toLowerCase())); let n = 2; while (names.has(`${c.name} ${n}`.toLowerCase())) n++;
  const d = { ...c, id: uid(), name: `${c.name} ${n}`.slice(0, 40), voice: { ...c.voice } }; p.characters.splice(p.characters.indexOf(c) + 1, 0, d); changed(); refreshScreen(); openCharacter(d);
}
function remove(c) {
  const p = app.project, lines = p.lines.filter(l => l.characterId === c.id), takes = lines.flatMap(l => l.takes.map(t => t.id)), others = p.characters.filter(x => x !== c), s = sheet({ title: `Delete ${c.name}?` });
  let to = others[0].id;
  const go = moveLines => { s.close(); if (place().who === c.id) place({ who: '' });
    undoable(`${c.name} deleted`, () => { if (moveLines) lines.forEach(l => { l.characterId = to; if (!l.voice) { l.voice = null; l.presetId = null; } }); else p.lines = p.lines.filter(l => l.characterId !== c.id); p.characters = p.characters.filter(x => x.id !== c.id); }, { takeIds: moveLines ? [] : takes }); };
  if (!lines.length) s.body.append(h('p', {}, 'They have no lines, so nothing else is lost.'), h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Cancel'), h('button', { class: 'btn danger', onclick: () => go(false) }, 'Delete')));
  else {
    const sel = h('select', { class: 'field', 'aria-label': 'Give the lines to' }, ...others.map(o => h('option', { value: o.id }, `${o.icon} ${o.name}`))); let was = (voiceById(d.presetId) || {}).icon, icons = null; const iconPick = () => pick(ICONS, 'icon', 'swatch ico', (b, v) => { b.textContent = v; });
  sel.onchange = () => { to = sel.value; };
    s.body.append(h('p', {}, `${c.name} has ${plural(lines.length, 'line')}${takes.length ? ` and ${plural(takes.length, 'take')}` : ''}. What should happen to them?`), h('label', { class: 'field-label' }, 'Give the lines to'), sel,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: () => s.close() }, 'Cancel'), h('button', { class: 'btn danger', onclick: () => go(false) }, 'Delete lines too'), h('button', { class: 'btn', onclick: () => go(true) }, 'Give lines away')));
  }
}

/** Make (c = null) or edit a character. `start`: { presetId, voice } for a new one. */
export function openCharacter(c, { start = null, onSaved = null } = {}) {
  const p = app.project, isNew = !c, d = c ? { ...c } : newCharacter(p, '', (start && start.presetId) || 'natural', start && start.voice);
  if (isNew) d.name = '';
  const s = sheet({ title: isNew ? 'New character' : `Edit ${c.name}`, wide: true });
  const name = h('input', { class: 'field', maxlength: 40, 'aria-label': 'Name', placeholder: 'Guard, Mira, Old Tom…' }), notes = h('textarea', { class: 'field', rows: 2, maxlength: 500, 'aria-label': 'Performance notes', placeholder: 'softer, smile, don\'t push' }); name.value = d.name; notes.value = d.notes;
  const pick = (list, key, cls, draw) => { const w = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': key === 'color' ? 'Colour' : 'Icon' }); const all = list.includes(d[key]) ? list : [d[key], ...list]; for (const v of all) { const b = h('button', { class: cls, role: 'radio', 'aria-checked': String(v === d[key]), 'aria-label': key === 'color' ? `Colour ${all.indexOf(v) + 1}` : v, onclick: () => { d[key] = v; [...w.children].forEach(x => x.setAttribute('aria-checked', String(x === b))); } }); draw(b, v); w.append(b); } return w; };
  const sel = h('select', { class: 'field', 'aria-label': 'Voice' }), st = () => presetState(d.presetId, d.voice, app.customs), desc = h('small', { class: 'hint' });
  const fillSel = () => { const x = st(); sel.replaceChildren(...(x.modified || x.older || !x.id ? [h('option', { value: '__own' }, `${x.icon} ${x.name}${x.modified ? ' (modified)' : x.older ? ' (older settings)' : ''}`)] : []), ...voiceOptions().map(v => h('option', { value: v.id }, `${v.icon} ${v.name}`))); sel.value = x.modified || x.older || !x.id ? '__own' : x.id; desc.textContent = voiceSummary(d.voice); };
  let was = (voiceById(d.presetId) || {}).icon, icons = null; const iconPick = () => pick(ICONS, 'icon', 'swatch ico', (b, v) => { b.textContent = v; });
  sel.onchange = () => { if (sel.value === '__own') return; const v = voiceById(sel.value); d.presetId = v.id; d.voice = { ...v.voice }; if (d.icon === was || d.icon === ICONS[0]) { d.icon = v.id === 'natural' ? ICONS[0] : v.icon; icons.replaceWith(icons = iconPick()); } was = d.icon; fillSel(); }; fillSel();
  const save = next => {
    d.name = name.value.trim(); if (!d.name) { toast('Give them a name first', { type: 'warn' }); name.focus(); return; }
    if (p.characters.some(x => x.id !== d.id && x.name.toLowerCase() === d.name.toLowerCase())) { toast('Someone already has that name', { type: 'warn' }); name.focus(); return; }
    d.notes = notes.value.trim(); if (isNew) p.characters.push(d); else Object.assign(c, d); changed(); s.close();
    if (onSaved) onSaved(d); else if (next) pgo(`voice-of/${d.id}`); else refreshScreen();
  };
  s.body.append(h('label', { class: 'field-label' }, 'Name'), name, h('label', { class: 'field-label' }, 'Voice'), sel, desc, h('label', { class: 'field-label' }, 'Performance notes (you see these while recording; an actor sees them too)'), notes,
    h('label', { class: 'field-label' }, 'Icon'), icons = iconPick(), h('label', { class: 'field-label' }, 'Colour'), pick(COLORS, 'color', 'swatch', (b, v) => { b.style.background = v; }),
    h('div', { class: 'btn-row' }, onSaved ? null : h('button', { class: 'btn ghost', onclick: () => save(true) }, '🎛️ Save and tune voice'), h('button', { class: 'btn', onclick: () => save(false) }, isNew ? 'Add character' : 'Save')));
  if (isNew) setTimeout(() => name.focus(), 60);
}
/** A recording to hear a character on: one of theirs, or anyone's. */
export function referenceLine(charId) { const has = app.project.lines.filter(takeOf); return has.find(l => l.characterId === charId) || has[0] || null; }
