// Pieces used on more than one screen: the project frame with its tabs, the line stepper, waveforms, sliders, voices.
import { h, sheet, toast, menuSheet, promptSheet, confirmSheet, pickFiles, downloadBlob } from '../../../tileset-creator/js/ui.js';
import { app, pgo, go, place, linesOf, secs, changed, loadCustoms, refreshScreen, put } from '../app.js';
import * as store from '../storage.js';
import { characterOf, lineCode, statusOf, STATUS, counts, takeOf, slug, uid } from '../model.js';
import { BY_KEY, formatParam } from '../params.js';
import { PRESETS, PRESET_BY_ID } from '../presets.js';
import { openMore, openSettings } from '../menus.js';

export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const TABS = [['script', '📝', 'Script'], ['cast', '🎭', 'Cast'], ['record', '🎙️', 'Record'], ['voice', '🎛️', 'Voice'], ['export', '📦', 'Export']];

/** The frame round every project screen. */
export function projectShell(root, tab, body, { cls = '' } = {}) {
  const p = app.project, state = h('span', { class: 'save-state', role: 'status' }, '');
  app.onSave = s => { state.textContent = s === 'saving' ? '…' : s === 'error' ? '⚠ not saved' : '✓ saved'; };
  const main = h('main', { class: 'vl-main ' + cls }, body);
  root.replaceChildren(h('div', { class: 'editor' },
    h('header', { class: 'ts-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Back to your projects', onclick: () => go('') }, '←'),
      h('button', { class: 'proj-btn', 'aria-label': `Project ${p.name}: options`, onclick: projectMenu }, h('span', { class: 'pnames' }, h('span', { class: 'pname' }, p.name), h('span', { class: 'plevel' }, `${counts(p).approved} of ${plural(counts(p).total, 'line')} approved`)), h('span', { class: 'dim', 'aria-hidden': 'true' }, '▾')),
      state,
      h('div', { class: 'top-right' }, h('button', { class: 'icon-btn', 'aria-label': 'Settings', onclick: () => openSettings() }, '⚙️'), h('button', { class: 'icon-btn', 'aria-label': 'More', onclick: () => openMore() }, '☰'))),
    main,
    h('nav', { class: 'toolbar vl-tabs', 'aria-label': 'Project' }, ...TABS.map(([id, ico, label]) => h('button', { class: 'tool' + (id === tab ? ' on' : ''), 'aria-current': id === tab ? 'page' : null, onclick: () => pgo(id) }, h('span', { class: 'ti' }, ico), h('span', { class: 'tl' }, label))))));
  return main;
}
function projectMenu() {
  const p = app.project;
  menuSheet(p.name, [
    { icon: '✏️', label: 'Rename', hint: 'The name also starts every exported file name', action: async () => { const n = await promptSheet({ title: 'Rename project', value: p.name }); if (n) { p.name = n; changed(); refreshScreen(); } } },
    { icon: '💾', label: 'Back up this project', hint: 'Script, voices and every take in one file', action: () => backup(p.id) },
    { icon: '📚', label: 'All projects', action: () => go('') }]);
}
export async function backup(id) {
  const t = toast('Packing the project…', { ms: 120000 });
  try { const b = await store.backupProject(id); downloadBlob(b.blob, `${slug(b.name, 'project')}.kdlvoice`); toast(`Backed up (${store.sizeText(b.blob.size)}). Bring it back with Import project.`, { type: 'ok', ms: 5000 }); }
  catch (e) { toast('Backup failed: ' + e.message, { type: 'error', ms: 7000 }); } finally { t.remove(); }
}

export const statusBadge = line => { const s = statusOf(line), i = STATUS[s]; return h('span', { class: 'status ' + s }, h('span', { 'aria-hidden': 'true' }, i.icon), ' ', i.label); };
export const charChip = (c, extra = {}) => h('span', { class: 'char-chip', style: { borderColor: c.color }, ...extra }, h('span', { 'aria-hidden': 'true' }, c.icon), ' ', c.name);
export function charSelect(value, onchange, { all = '', aria = 'Character' } = {}) {
  const s = h('select', { class: 'field', 'aria-label': aria }, all ? h('option', { value: '' }, all) : null, ...app.project.characters.map(c => h('option', { value: c.id }, `${c.icon} ${c.name}`)));
  s.value = value || ''; s.onchange = () => onchange(s.value); return s;
}

/** ‹ 3 of 12 · Guard › : step through lines, or tap the middle to pick one. */
export function lineStepper(line, tab) {
  const list = linesOf(), i = list.indexOf(line), c = characterOf(app.project, line), to = l => { place({ line: l.id }); pgo(`${tab}/${l.id}`); };
  return h('div', { class: 'stepper' },
    h('button', { class: 'icon-btn', 'aria-label': 'Previous line', disabled: i <= 0, onclick: () => to(list[i - 1]) }, '‹'),
    h('button', { class: 'step-mid', 'aria-label': `Line ${i + 1} of ${list.length}. Pick another line`, onclick: () => pickLine(tab) }, h('span', {}, charChip(c)), h('small', {}, `Line ${i + 1} of ${list.length} · ${lineCode(line)} ▾`)),
    h('button', { class: 'icon-btn', 'aria-label': 'Next line', disabled: i < 0 || i >= list.length - 1, onclick: () => to(list[i + 1]) }, '›'));
}
export function pickLine(tab, { onlyTakes = false, title = 'Pick a line', onPick } = {}) {
  const s = sheet({ title, wide: true }), listEl = h('div', { class: 'pick-list tall' });
  const fill = () => listEl.replaceChildren(...linesOf().filter(l => !onlyTakes || takeOf(l)).map(l => h('button', { class: 'pick-item', onclick: () => { s.close(); if (onPick) onPick(l); else { place({ line: l.id }); pgo(`${tab}/${l.id}`); } } }, h('span', { class: 'pick-top' }, charChip(characterOf(app.project, l)), statusBadge(l)), h('span', { class: 'pick-text' }, l.text || '(no words yet)'))));
  s.body.append(h('div', { class: 'filter-row' }, charSelect(place().who, v => { place({ who: v }); fill(); }, { all: '👥 Everyone', aria: 'Show lines for' })), listEl); fill();
}

/* ---------- waveforms ---------- */
export function miniWave(peaks, cls = 'mini-wave') {
  const c = h('canvas', { class: cls, width: 160, height: 40, 'aria-hidden': 'true' }), g = c.getContext('2d'), n = (peaks || []).length / 2; g.fillStyle = '#2fd3a0';
  const top = Math.max(0.05, ...(peaks || []).map(Math.abs));
  for (let i = 0; i < n; i++) { const lo = peaks[i * 2] / top, hi = peaks[i * 2 + 1] / top; g.fillRect(i * 160 / n, 20 - hi * 18, Math.max(1, 160 / n - 0.4), Math.max(1, (hi - lo) * 18)); }
  return c;
}

/* ---------- a slider with its name, value and hint ---------- */
export function paramSlider(key, value, { onInput, onChange }) {
  const p = BY_KEY[key], out = h('output', { class: 'val' }, formatParam(key, value));
  const i = h('input', { type: 'range', class: 'slider' + (p.centre ? ' centre' : ''), min: p.min, max: p.max, step: p.step, 'aria-label': p.label, dataset: { key } });
  i.value = value;
  const paint = () => { const v = +i.value; out.textContent = formatParam(key, v); i.setAttribute('aria-valuetext', out.textContent); row.classList.toggle('moved', v !== p.def); };
  const snap = () => { // sticks gently to the middle
    const v = +i.value; if (p.centre && v !== p.def && Math.abs(v - p.def) <= (p.max - p.min) * 0.012) i.value = p.def; };
  i.addEventListener('input', () => { if (!keyed) snap(); paint(); onInput && onInput(key, +i.value); });
  i.addEventListener('change', () => { paint(); onChange && onChange(key, +i.value); });
  let keyed = false; i.addEventListener('keydown', () => { keyed = true; }); i.addEventListener('pointerdown', () => { keyed = false; });
  const step = d => { const v = Math.min(p.max, Math.max(p.min, +(+i.value + d * p.step).toFixed(2))); i.value = v; paint(); onChange && onChange(key, v); };
  const row = h('div', { class: 'prow' },
    h('div', { class: 'phead' }, h('span', { class: 'plabel' }, p.label), out,
      h('button', { class: 'nudge', 'aria-label': `${p.label} down a little`, onclick: () => step(-1) }, '−'), h('button', { class: 'nudge', 'aria-label': `${p.label} up a little`, onclick: () => step(1) }, '＋')),
    h('div', { class: 'ptrack' }, i),
    p.lo ? h('div', { class: 'pends', 'aria-hidden': 'true' }, h('span', {}, p.lo), h('span', {}, p.hi)) : null,
    h('small', { class: 'hint' }, p.hint));
  paint();
  return { el: row, set(v) { i.value = v; paint(); } };
}

/* ---------- voices to pick from ---------- */
export const voiceOptions = () => [...PRESETS, ...app.customs.map(c => ({ ...c, about: 'Your own voice', custom: true }))];
export const voiceById = id => PRESET_BY_ID[id] || app.customs.find(c => c.id === id) || null;

/** Your own voices: rename, duplicate, delete, export and import. */
export function openMyVoices(onChange = () => {}) {
  const s = sheet({ title: 'My voices', wide: true, onClose: () => onChange() });
  const save = (list, name) => downloadBlob(new Blob([JSON.stringify(store.presetsFile(list), null, 2)], { type: 'application/json' }), name + '.json');
  const fill = async () => {
    await loadCustoms();
    put(s.body, h('p', { class: 'hint' }, 'Voices you saved from the voice editor. They work in every project.'),
      h('div', { class: 'pick-list tall' }, ...app.customs.map(c => h('div', { class: 'voice-row' }, h('span', { class: 'vr-ico' }, c.icon), h('b', { class: 'grow' }, c.name),
        h('button', { class: 'icon-btn', 'aria-label': `Options for ${c.name}`, onclick: () => menuSheet(c.name, [
          { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename voice', value: c.name, maxlength: 40 }); if (n) { await store.savePreset({ ...c, name: n }); fill(); } } },
          { icon: '⧉', label: 'Duplicate', action: async () => { await store.savePreset({ ...c, id: uid(), name: (c.name + ' copy').slice(0, 40), created: Date.now() }); fill(); } },
          { icon: '⬇', label: 'Export as a file', action: () => save([c], slug(c.name, 'voice')) },
          { icon: '🗑️', label: 'Delete', danger: true, action: async () => {
            if (!(await confirmSheet({ title: `Delete "${c.name}"?`, message: 'Characters already using it keep their sound.', confirmLabel: 'Delete', danger: true }))) return;
            await store.deletePreset(c.id); fill(); toast('Voice deleted', { ms: 8000, action: { label: 'Undo', fn: async () => { await store.savePreset(c); fill(); } } });
          } }]) }, '⋯')))),
      app.customs.length ? null : h('p', { class: 'hint center' }, 'None yet. In the voice editor, use "Save as my own voice".'),
      h('div', { class: 'btn-row' }, app.customs.length ? h('button', { class: 'btn ghost', onclick: () => save(app.customs, 'voice-lab-voices') }, '⬇ Export all') : null,
        h('button', { class: 'btn', onclick: async () => {
          const [f] = await pickFiles({ accept: '.json,application/json' }); if (!f) return;
          try { let j; try { j = JSON.parse(await f.text()); } catch (e) { throw new Error('That is not a voice file.'); } const list = store.readPresets(j); for (const v of list) await store.savePreset(v); toast(`Brought in ${plural(list.length, 'voice')}`, { type: 'ok' }); fill(); }
          catch (e) { toast(e.message, { type: 'error', ms: 6000 }); }
        } }, '📂 Import voices')));
  };
  fill();
}

/** A friendly "nothing here yet" with the next step. */
export const empty = (icon, title, text, ...buttons) => h('div', { class: 'empty' }, h('div', { class: 'empty-ico', 'aria-hidden': 'true' }, icon), h('h2', {}, title), h('p', {}, text), h('div', { class: 'btn-row centre' }, ...buttons));
export { secs };
