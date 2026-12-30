// Projects, characters, lines and takes: the shapes, script reading, file names and the manifest. No browser APIs.
//
// project = { id, name, created, modified, nextLine, format: { rate, stereo }, characters: [character], lines: [line] }
// character = { id, name, icon, color, notes, presetId, voice }          voice: see params.js
// line = { id, num, characterId, text, notes, approved, chosen (take id), voice + presetId (null = the character's),
//          sent: [names it had in actor packs, see actor.js], takes: [take] }      notes are direction: never spoken or exported
// take = { id, n, duration, sampleRate, size, created, source: 'mic' | 'file' | 'actor', name, edit: { start, end, fadeIn, fadeOut }, peaks }
// The sound itself (a WAV of the untouched recording) lives in the `takes` store under the take's id.
import { cleanVoice, sameVoice, PARAMS } from './params.js';
import { PRESET_BY_ID, isOlder } from './presets.js';

export const uid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
export const COLORS = ['#7c5cff', '#2fd3a0', '#ffb547', '#ff6b8b', '#4fb3ff', '#c38bff', '#9be15d', '#ff8f4f'];
export const ICONS = ['🎭', '👩', '🧔', '🧙‍♀️', '🧝', '🛡️', '👺', '👹', '😈', '👻', '🤖', '🐉', '🍺', '📖', '👑', '🗡️', '🐺', '🌙'];
export const NO_EDIT = Object.freeze({ start: 0, end: null, fadeIn: 0, fadeOut: 0 });
const str = (v, max) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const num = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);

export function newProject(name = 'My game') {
  const now = Date.now();
  return { id: uid(), name: str(name, 60) || 'My game', created: now, modified: now, nextLine: 1, format: { rate: 44100, stereo: false }, characters: [], lines: [] };
}
export function newCharacter(project, name, presetId = 'natural', voice) {
  const p = PRESET_BY_ID[presetId], n = project.characters.length;
  return { id: uid(), name: str(name, 40).trim() || `Character ${n + 1}`, icon: (p && presetId !== 'natural' && p.icon) || ICONS[0], color: COLORS[n % COLORS.length], notes: '', presetId, voice: cleanVoice(voice || (p && p.voice)) };
}
export function newLine(project, characterId, text, notes = '') {
  return { id: uid(), num: project.nextLine++, characterId, text: str(text, 2000), notes: str(notes, 500), approved: false, chosen: null, voice: null, presetId: null, sent: [], takes: [] };
}

/** Whatever was saved or imported → a complete, safe project. */
export function normalizeProject(raw) {
  const p = raw && typeof raw === 'object' ? raw : {}, out = newProject(p.name || 'Untitled');
  if (p.id) out.id = String(p.id);
  out.created = num(p.created, out.created); out.modified = num(p.modified, out.modified);
  out.format = { rate: p.format && p.format.rate === 48000 ? 48000 : 44100, stereo: !!(p.format && p.format.stereo) };
  out.characters = (Array.isArray(p.characters) ? p.characters : []).filter(c => c && c.id).map((c, i) => ({
    id: String(c.id), name: str(c.name, 40) || `Character ${i + 1}`, icon: str(c.icon, 12) || ICONS[0], color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : COLORS[i % COLORS.length],
    notes: str(c.notes, 500), presetId: str(c.presetId, 60) || 'natural', voice: cleanVoice(c.voice) }));
  if (!out.characters.length) out.characters.push(newCharacter(out, 'Narrator', 'natural'));
  const known = new Set(out.characters.map(c => c.id)); let top = 0; const used = new Set();
  out.lines = (Array.isArray(p.lines) ? p.lines : []).filter(l => l && l.id).map(l => {
    let n = Math.round(num(l.num, 0)); if (n < 1 || used.has(n)) n = Math.max(0, top, ...used) + 1; used.add(n); top = Math.max(top, n);
    const takes = (Array.isArray(l.takes) ? l.takes : []).filter(t => t && t.id).map((t, i) => normalizeTake(t, i));
    const chosen = takes.some(t => t.id === l.chosen) ? l.chosen : takes.length ? takes[takes.length - 1].id : null;
    return { id: String(l.id), num: n, characterId: known.has(l.characterId) ? l.characterId : out.characters[0].id, text: str(l.text, 2000), notes: str(l.notes, 500), approved: !!l.approved && !!chosen, chosen, voice: l.voice ? cleanVoice(l.voice) : null, presetId: l.voice && l.presetId ? str(l.presetId, 60) : null, sent: (Array.isArray(l.sent) ? l.sent : []).filter(n => typeof n === 'string').slice(-10).map(n => n.slice(0, 60)), takes };
  });
  out.nextLine = Math.max(top + 1, Math.round(num(p.nextLine, 1)));
  return out;
}
export function normalizeTake(t, i = 0) {
  const e = t.edit || {}, d = Math.max(0, num(t.duration, 0)), start = Math.min(d, Math.max(0, num(e.start, 0))), end = e.end == null ? null : Math.min(d, Math.max(start, num(e.end, d)));
  const fade = v => Math.min(500, Math.max(0, Math.round(num(v, 0))));
  return { id: String(t.id), n: Math.max(1, Math.round(num(t.n, i + 1))), duration: d, sampleRate: num(t.sampleRate, 44100), size: Math.max(0, num(t.size, 0)), created: num(t.created, Date.now()), source: ['file', 'actor'].includes(t.source) ? t.source : 'mic', name: str(t.name, 200), edit: { start, end, fadeIn: fade(e.fadeIn), fadeOut: fade(e.fadeOut) }, peaks: Array.isArray(t.peaks) ? t.peaks.map(v => num(v, 0)) : [] };
}

/* ---------- lookups ---------- */
export const characterOf = (p, line) => p.characters.find(c => c.id === line.characterId) || p.characters[0];
export const takeOf = line => line.takes.find(t => t.id === line.chosen) || null;
export const voiceOf = (p, line) => cleanVoice(line.voice || characterOf(p, line).voice);
export const presetIdOf = (p, line) => (line.voice && line.presetId) || characterOf(p, line).presetId;
export const statusOf = line => (line.approved && takeOf(line) ? 'approved' : line.takes.length ? 'recorded' : 'todo');
export const STATUS = { todo: { icon: '○', label: 'Not recorded' }, recorded: { icon: '●', label: 'Recorded' }, approved: { icon: '✓', label: 'Approved' } };
export const lineCode = line => 'l' + String(line.num).padStart(3, '0');
export function counts(p, characterId = null) {
  const o = { total: 0, todo: 0, recorded: 0, approved: 0 };
  for (const l of p.lines) if (!characterId || l.characterId === characterId) { o.total++; o[statusOf(l)]++; }
  return o;
}
export const bytesOf = p => p.lines.reduce((n, l) => n + l.takes.reduce((m, t) => m + t.size, 0), 0);
/** Which preset a voice is (id), whether it has been changed, or is the preset as it was before (older). customs: [{ id, name, voice }] */
export function presetState(presetId, voice, customs = []) {
  const p = PRESET_BY_ID[presetId] || customs.find(c => c.id === presetId);
  if (!p) return { id: null, name: 'Custom voice', icon: '🎛️', modified: false, older: false };
  const older = isOlder(p, voice);
  return { id: p.id, name: p.name, icon: p.icon || '🎛️', older, modified: !older && !sameVoice(p.voice, voice) };
}
/** A take gets the next free number, even if earlier ones were deleted. */
export const nextTakeNumber = line => line.takes.reduce((m, t) => Math.max(m, t.n), 0) + 1;

/* ---------- reading a script ---------- */

const titleCase = s => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-'.(])(\p{L})/gu, (m, a, b) => (a === "'" ? m : a + b.toUpperCase())) : s);
/** Is "Something:" at the start of a line a character's name, or just someone talking? */
function looksLikeName(s, known) {
  if (known.has(s.toLowerCase())) return true;
  if (s.length > 32 || /[.!?,;"“”…]/.test(s.replace(/\b(Mr|Mrs|Ms|Dr|St)\./gi, '$1')) || !/^[\p{L}\d]/u.test(s)) return false;
  const words = s.split(/\s+/); if (words.length > 4) return false;
  return s === s.toUpperCase() || words.every(w => /^[\p{Lu}\d#&(]/u.test(w) || /^(of|the|de|von|van|la|le|and)$/.test(w));
}
/**
 * One line of text = one line of dialogue. "NAME: words" goes to that character (new ones are listed in `created`);
 * "NAME (whispering): words" also keeps the direction as a note; "NAME:" alone makes the lines under it theirs;
 * anything else goes to `current`.
 * @param opts { characters: [{ id, name }], currentName, ignore: Set of lower-case names that are not characters }
 * @returns { lines: [{ name, text, notes }], created: [name] }
 */
export function parseScript(text, { characters = [], currentName = '', ignore = new Set() } = {}) {
  const known = new Map(characters.map(c => [c.name.toLowerCase(), c.name])), created = [], lines = [];
  let under = currentName;
  for (const raw of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    const s = raw.replace(/^\s*(?:[-*•–—]\s+|\d+[.)]\s+)?/, '').trim();
    if (!s) continue;
    const m = /^([^:：]{1,60}?)\s*(?:[([]([^)\]]{1,80})[)\]])?\s*[:：]\s*(.*)$/.exec(s);
    if (m && !/^\/\//.test(m[3]) && !(/\d$/.test(m[1]) && /^\d\d/.test(m[3]))) {
      const tag = m[1].replace(/^[*_]+|[*_]+$/g, '').trim(), low = tag.toLowerCase();
      if (tag && !ignore.has(low) && looksLikeName(tag, known)) {
        let name = known.get(low);
        if (!name) { name = titleCase(tag).slice(0, 40); known.set(low, name); created.push(name); }
        const body = m[3].replace(/^[*_]+\s*/, '').trim();
        if (body) lines.push({ name, text: body.slice(0, 2000), notes: m[2] || '' }); else under = name;
        continue;
      }
    }
    lines.push({ name: under, text: s.slice(0, 2000), notes: '' });
  }
  return { lines, created };
}
/** Adds a parsed script to the project. `currentId` gets the untagged lines. Returns { added, created: [character] }. */
export function addScript(p, parsed, currentId) {
  const created = [], find = n => p.characters.find(c => c.name.toLowerCase() === n.toLowerCase());
  for (const n of parsed.created) if (!find(n)) { const c = newCharacter(p, n, 'natural'); p.characters.push(c); created.push(c); }
  for (const l of parsed.lines) { const c = (l.name && find(l.name)) || p.characters.find(x => x.id === currentId) || p.characters[0]; p.lines.push(newLine(p, c.id, l.text, l.notes)); }
  return { added: parsed.lines.length, created };
}

/* ---------- export names and the manifest ---------- */

/** Lower-case a-z 0-9 and dashes only; accents dropped. (Underscores separate the four parts, so they become dashes here.) */
export function slug(s, fallback = 'untitled', max = 40) {
  const t = String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');
  return t || fallback;
}
/** crystal-circuit_guard_l007_t2.wav */
export const fileName = (p, line, take, ext = 'wav') => `${slug(p.name, 'project')}_${slug(characterOf(p, line).name, 'voice')}_${lineCode(line)}_t${take.n}.${ext}`;

/** What to export: [{ line, take, character, voice, file }] for { kind: 'all' } (approved), { kind: 'character', id }, { kind: 'line', id }. */
export function exportList(p, scope) {
  const pick = scope.kind === 'line' ? p.lines.filter(l => l.id === scope.id) : scope.kind === 'character' ? p.lines.filter(l => l.characterId === scope.id) : p.lines.filter(l => statusOf(l) === 'approved');
  return pick.filter(takeOf).map(line => { const take = takeOf(line); return { line, take, character: characterOf(p, line), voice: voiceOf(p, line), file: fileName(p, line, take) }; });
}
/** One manifest row per file. `done`: { duration, lufs, peakDb } of the finished audio. */
export function manifestRow(p, item, done, customs = []) {
  const { line, take, character, voice, file } = item, ps = presetState(presetIdOf(p, line), voice, customs);
  return { filename: file, project: p.name, character: character.name, lineId: lineCode(line), text: line.text, take: take.n, durationSec: +done.duration.toFixed(3), preset: ps.name + (ps.modified ? ' (modified)' : ''),
    approved: statusOf(line) === 'approved', loudnessLufs: Number.isFinite(done.lufs) ? +done.lufs.toFixed(1) : null, peakDbfs: Number.isFinite(done.peakDb) ? +done.peakDb.toFixed(2) : null,
    edit: { ...take.edit }, settings: cleanVoice(voice) };
}
const csvCell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function manifestCsv(rows) {
  const keys = [...PARAMS.map(q => q.key), 'shadowDir', 'cleanup', 'trimSilence', 'normalize'];
  const head = ['filename', 'project', 'character', 'line_id', 'text', 'take', 'duration_sec', 'preset', 'approved', 'loudness_lufs', 'peak_dbfs', 'trim_start_sec', 'trim_end_sec', 'fade_in_ms', 'fade_out_ms', ...keys];
  const body = rows.map(r => [r.filename, r.project, r.character, r.lineId, r.text, r.take, r.durationSec, r.preset, r.approved ? 'yes' : 'no', r.loudnessLufs, r.peakDbfs, r.edit.start, r.edit.end, r.edit.fadeIn, r.edit.fadeOut, ...keys.map(k => r.settings[k])]);
  return '\ufeff' + [head, ...body].map(l => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
