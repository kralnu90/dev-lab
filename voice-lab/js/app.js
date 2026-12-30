// What every screen shares: the open project, autosave, takes, your own voices, and moving between screens.
import { h, toast, sheet, confirmSheet } from '../../tileset-creator/js/ui.js';
import * as store from './storage.js';
import { newProject, newLine, uid, nextTakeNumber, takeOf, characterOf, lineCode } from './model.js';
import { encodeWAV } from '../../audio-lab/js/util/wav.js';
import { peaksOf, decodeFile, stopAll } from './audio.js';
import { dropSource } from './render.js';
import { setFit } from './presets.js';
import { MAX_TAKE_SEC } from './dsp/chain.js';

export const settings = KDL.store('voice-lab');
/** "Fit to my voice": remember this measurement (null = stop fitting) and aim the female voices with it. */
export function useFit(m) {
  const old = settings.get('fit', null), past = settings.get('fitPast', []), now = m ? { hz: m.hz, throat: m.throat } : null;
  if (old && (!now || old.hz !== now.hz || old.throat !== now.throat)) { past.unshift(old); past.length = Math.min(past.length, 8); settings.set('fitPast', past); }
  settings.set('fit', now); setFit(now, past);
}
setFit(settings.get('fit', null), settings.get('fitPast', []));
export const PRIVACY = 'Your recordings never leave this device. No uploads, no accounts, no tracking.';
export const app = { project: null, customs: [], onSave: null };

/** Fill an element, skipping anything missing. */
export const put = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));

/* ---------- moving about: every screen has an address, and the last one is where you come back to ---------- */
export const go = (path, { replace = false } = {}) => { const u = '#/' + path; if (replace) { history.replaceState(null, '', u); window.dispatchEvent(new HashChangeEvent('hashchange')); } else if (location.hash === u) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = u; };
export const pgo = (rest, o) => go(`p/${app.project.id}/${rest}`, o);
/** Per project: which character you are working on and which line you were at. */
export const place = (patch, id = app.project.id) => { const all = settings.get('places', {}), p = { who: '', status: '', line: null, ...all[id], ...patch }; if (patch) { all[id] = p; settings.set('places', all); } return p; };

/* ---------- autosave ---------- */
let timer = 0, writing = Promise.resolve(), dirty = false;
/** Call after any change to app.project. Writes shortly after; flush() writes now. */
export function changed() { dirty = true; app.onSave && app.onSave('saving'); clearTimeout(timer); timer = setTimeout(flush, 350); }
export function flush() {
  clearTimeout(timer); const p = app.project;
  if (dirty && p) { dirty = false; writing = writing.catch(() => {}).then(() => store.saveProject(p)).then(() => { app.onSave && app.onSave(dirty ? 'saving' : 'saved'); }, e => { dirty = true; app.onSave && app.onSave('error'); toast(e.message || 'Could not save', { type: 'error', ms: 7000 }); }); }
  return writing;
}
export async function openProject(id) {
  if (app.project && app.project.id === id) return app.project;
  await flush(); app.project = await store.loadProject(id); return app.project;
}
export async function closeProject() { await flush(); app.project = null; }
export async function createProject(name, setup) { const p = newProject(name); setup && setup(p); await flush(); await store.saveProject(p); app.project = p; return p; }
export async function loadCustoms() { app.customs = await store.listPresets(); return app.customs; }

/* ---------- lines ---------- */
export const linesOf = (who = place().who) => app.project.lines.filter(l => !who || l.characterId === who);
export const lineById = id => app.project.lines.find(l => l.id === id) || null;
/** The line a screen should show: the one asked for, or where you were, or the first. */
export function currentLine(id) {
  const p = place(); let l = lineById(id) || lineById(p.line);
  if (id && l && l.id === id && p.who && l.characterId !== p.who) place({ who: '' });
  if (!l || (place().who && l.characterId !== place().who)) l = linesOf()[0] || null;
  if (l && l.id !== p.line) place({ line: l.id });
  return l;
}
export function addLine(text, characterId, notes) { const l = newLine(app.project, characterId, text, notes); app.project.lines.push(l); changed(); return l; }

/* ---------- takes ---------- */
export const secs = d => (d < 60 ? `${d.toFixed(1)} s` : `${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}`);
/** Stores a recording on a line and makes it the chosen take. The recording itself is never changed after this. */
export async function addTake(line, { channels, rate }, { source = 'mic', name = '' } = {}) {
  const x = channels[0], id = uid(), blob = new Blob([encodeWAV([x], rate, 16)], { type: 'audio/wav' });
  await store.putTake(app.project.id, id, blob);
  const take = store.normalizeTake({ id, n: nextTakeNumber(line), duration: x.length / rate, sampleRate: rate, size: blob.size, created: Date.now(), source, name, peaks: peaksOf(x) });
  line.takes.push(take); line.chosen = id; line.approved = false; changed(); await flush();
  warnSpace(); return take;
}
/** Takes a take off a line. Returns the undo. */
export async function removeTake(line, take) {
  const before = { takes: [...line.takes], chosen: line.chosen, approved: line.approved }, back = await store.deleteTakes([take.id]);
  line.takes = line.takes.filter(t => t !== take); dropSource(take.id);
  if (line.chosen === take.id) { line.chosen = line.takes.length ? line.takes[line.takes.length - 1].id : null; line.approved = false; }
  changed();
  return async () => { await back(); Object.assign(line, before); changed(); };
}
export async function deleteTakeAsk(line, take, done) {
  if (!(await confirmSheet({ title: `Delete Take ${take.n}?`, message: `${secs(take.duration)} of your recording goes from this device. The line and your other takes stay.`, confirmLabel: 'Delete take', danger: true }))) return;
  const undo = await removeTake(line, take); done();
  toast(`Take ${take.n} deleted`, { ms: 8000, action: { label: 'Undo', fn: async () => { await undo(); done(); } } });
}
/** A sound file → { channels, rate, sec, cut }: mono, at most MAX_TAKE_SEC. */
async function openAudio(f) {
  const a = await decodeFile(f), sec = a.channels[0].length / a.rate, cut = sec > MAX_TAKE_SEC;
  if (sec < 0.05) throw Object.assign(new Error(`${f.name} has no sound in it.`), { why: 'has no sound in it' });
  if (cut) a.channels = [a.channels[0].slice(0, Math.round(MAX_TAKE_SEC * a.rate))];
  return { ...a, sec, cut };
}
/** A returned recording, ready to become a take: { blob, duration, sampleRate, peaks, cut }. */
export async function readTake(f, name) {
  const { channels: [x], rate, cut } = await openAudio(f);
  return { blob: new Blob([encodeWAV([x], rate, 16)], { type: 'audio/wav' }), duration: x.length / rate, sampleRate: rate, peaks: peaksOf(x), cut, name };
}
/**
 * Adds an actor's recordings, all or none: [{ line, name, blob, duration, sampleRate, peaks }]. The newest is chosen, as
 * when recording, except on approved lines: those keep the take that was approved. Returns how many lines did.
 */
export async function addActorTakes(p, list) {
  if (app.project !== p) throw new Error('That project is no longer open.');
  const made = list.map(g => ({ ...g, id: uid() })), kept = new Set(), now = Date.now();
  await store.putTakes(p.id, made);
  for (const g of made) {
    const l = g.line; l.takes.push(store.normalizeTake({ id: g.id, n: nextTakeNumber(l), duration: g.duration, sampleRate: g.sampleRate, size: g.blob.size, created: now, source: 'actor', name: g.name, peaks: g.peaks }));
    if (l.approved && takeOf(l)) kept.add(l); else l.chosen = g.id;
  }
  changed(); await flush(); warnSpace(); return kept.size;
}
/** Imports audio files: onto `line`, or (several files) one new line each. Returns the last line touched. */
export async function importAudio(files, line, characterId) {
  let last = null, n = 0;
  for (const f of files) {
    const busy = toast(`Reading ${f.name}…`, { ms: 60000 });
    try {
      const a = await openAudio(f), { sec } = a;
      if (a.cut) toast(`${f.name} is ${secs(sec)} long. The first ${MAX_TAKE_SEC / 60} minutes were kept.`, { type: 'warn', ms: 8000 });
      else if (sec > 120) toast(`${f.name} is ${secs(sec)} long. It works, but changes take a moment to render: one file per line is quicker.`, { type: 'warn', ms: 8000 });
      const l = line && files.length === 1 ? line : addLine(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported line', characterId || (line && line.characterId) || app.project.characters[0].id);
      await addTake(l, a, { source: 'file', name: f.name.slice(0, 80) }); last = l; n++;
    } catch (e) { toast(e.message, { type: 'error', ms: 7000 }); } finally { busy.remove(); }
  }
  if (n) toast(n === 1 ? `Imported onto ${lineCode(last)}` : `Imported ${n} files, one line each`, { type: 'ok' });
  return last;
}
export const AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.ogg,.oga,.opus,.m4a,.aac,.flac,.webm';
export const isAudioFile = f => /^audio\//.test(f.type) || f.type === 'video/webm' || /\.(wav|mp3|ogg|oga|opus|m4a|aac|flac|webm)$/i.test(f.name);
/** Drag and drop onto an element. */
export function dropZone(el, onFiles) {
  let depth = 0; const has = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  el.addEventListener('dragenter', e => { if (has(e)) { e.preventDefault(); depth++; el.classList.add('dropping'); } });
  el.addEventListener('dragover', e => { if (has(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  el.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.classList.remove('dropping'); } });
  el.addEventListener('drop', e => { if (!has(e)) return; e.preventDefault(); depth = 0; el.classList.remove('dropping'); const f = [...e.dataTransfer.files].filter(isAudioFile); if (f.length) onFiles(f); else toast('Drop an audio file: WAV, MP3, OGG, M4A or WebM.', { type: 'warn' }); });
}

/* ---------- space on the device ---------- */
let warned = false;
export async function warnSpace() {
  if (warned) return; const u = await store.usage(); if (!u.low) return; warned = true;
  toast(`This device is getting full (${store.sizeText(u.free)} left for the lab).`, { type: 'warn', ms: 9000, action: { label: 'Free some', fn: () => openStorage() } });
}
/** What Voice Lab is using, and one-tap clearing of the takes you did not choose. */
export async function openStorage() {
  const s = sheet({ title: 'Storage' });
  const fill = async () => {
    await flush(); const u = await store.usage(), list = await store.listProjects(), rows = [];
    for (const m of list) {
      const p = app.project && app.project.id === m.id ? app.project : await store.loadProject(m.id); if (!p) continue;
      const spare = p.lines.flatMap(l => l.takes.filter(t => t.id !== l.chosen && takeOf(l)).map(t => ({ l, t }))), size = spare.reduce((n, x) => n + x.t.size, 0);
      rows.push(h('div', { class: 'row' }, h('label', {}, p.name, h('small', { class: 'hint' }, `${store.sizeText(m.bytes || 0)} · ${spare.length ? `${spare.length} old take${spare.length === 1 ? '' : 's'} not chosen (${store.sizeText(size)})` : 'no spare takes'}`)),
        spare.length ? h('button', { class: 'btn ghost small', onclick: async () => {
          if (!(await confirmSheet({ title: `Delete ${spare.length} old take${spare.length === 1 ? '' : 's'}?`, message: `Every take you did NOT choose in "${p.name}" is deleted, freeing ${store.sizeText(size)}. Chosen takes stay.`, confirmLabel: 'Delete old takes', danger: true }))) return;
          const back = await store.deleteTakes(spare.map(x => x.t.id)), before = p.lines.map(l => [l, [...l.takes]]);
          for (const l of p.lines) if (takeOf(l)) l.takes = l.takes.filter(t => t.id === l.chosen);
          await store.saveProject(p); fill(); refreshScreen();
          toast(`Freed ${store.sizeText(size)}`, { type: 'ok', ms: 9000, action: { label: 'Undo', fn: async () => { await back(); before.forEach(([l, t]) => { l.takes = t; }); await store.saveProject(p); fill(); refreshScreen(); } } });
        } }, '🧹 Clear') : null));
    }
    put(s.body, h('p', { class: 'big-num' }, store.sizeText(u.used)), h('p', { class: 'hint' }, `used by your recordings${u.free != null ? `, about ${store.sizeText(u.free)} still free for the lab` : ''}. A minute of talking is about 6 MB.`),
      u.low ? h('p', { class: 'warn-text' }, '⚠ Getting full. Clear old takes below, or back up a project and delete it.') : null, ...(rows.length ? rows : [h('p', { class: 'hint' }, 'No projects yet.')]));
  };
  s.body.append(h('p', { class: 'hint' }, 'Adding it up…')); await fill();
}
export const refreshScreen = () => { stopAll(); window.dispatchEvent(new Event('vl:refresh')); };

/** Change lines or characters with a way back: runs fn, then shows a toast with Undo. */
export async function undoable(message, fn, { takeIds = [] } = {}) {
  const p = app.project, before = JSON.stringify(p), back = takeIds.length ? await store.deleteTakes(takeIds) : null;
  takeIds.forEach(dropSource); fn(); changed(); refreshScreen();
  toast(message, { ms: 9000, action: { label: 'Undo', fn: async () => {
    if (back) await back(); const old = JSON.parse(before);
    if (app.project && app.project.id === p.id) { Object.keys(old).forEach(k => { app.project[k] = old[k]; }); changed(); } else await store.saveProject(old);
    refreshScreen();
  } } });
}
export { characterOf };
