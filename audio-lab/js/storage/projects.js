// Projects: create, normalise, list, save, duplicate, and .kdlaudio export/import
// (.kdlaudio = one JSON file holding the project plus every sample it uses as base64).

import { db } from './db.js';
import { samples } from './samples.js';
import { uid } from '../util/format.js';

export const PROJECT_FORMAT = 1;
export const TRACK_COLOURS = ['#7c5cff', '#2fd3a0', '#ffb547', '#ff6b8b', '#4fb3ff', '#c38bff', '#9be15d', '#ff8f4f'];

export function newTrack(project, type = 'audio', name, instrument) {
  const n = project ? project.tracks.length : 0;
  const t = {
    id: uid(), type, name: name || `${type === 'audio' ? 'Audio' : 'Track'} ${n + 1}`,
    color: TRACK_COLOURS[n % TRACK_COLOURS.length],
    volumeDb: 0, pan: 0, mute: false, solo: false, clips: [],
    fx: [], sends: {}, automation: [], output: 'master', layer: null, frozen: null,
  };
  if (type === 'instrument') t.instrument = instrument;
  return t;
}

/** A new empty note clip (or pattern clip for drum tracks). */
export function newNoteClip(track, start, length = 4) {
  if (track.instrument && track.instrument.kind === 'drums') return { id: uid(), kind: 'pattern', pattern: 'A', start, length };
  return { id: uid(), kind: 'notes', start, length, offset: 0, loop: true, contentLength: length, notes: [] };
}

export function newProject(name = 'My Song') {
  const p = {
    kind: 'audio-lab-project', format: PROJECT_FORMAT,
    id: uid(), name, created: Date.now(), modified: Date.now(),
    bpm: 120, timeSig: [4, 4], key: { root: 'C', scale: 'major' },
    tracks: [],
    master: { volumeDb: 0, limiter: { on: true, ceilingDb: -1 }, fx: [], automation: [] },
    buses: [],
    adaptive: { layers: [{ id: 'calm', name: 'Calm', color: '#2fd3a0' }, { id: 'tension', name: 'Tension', color: '#ffb547' }, { id: 'combat', name: 'Combat', color: '#ff6b8b' }], mode: 'stack' },
    loop: { on: false, start: 0, end: 16 },
    markers: [],
    playhead: 0,
    view: { pxPerBeat: 40, scrollX: 0, snap: true, grid: 'auto' },
  };
  for (let i = 0; i < 3; i++) p.tracks.push(newTrack(p));
  return p;
}

/** Fill in anything missing (older saves, imports). Never throws on odd data. */
export function normalizeProject(p) {
  const d = newProject(p && p.name || 'Untitled');
  const out = { ...d, ...p };
  out.master = { ...d.master, ...(p.master || {}), limiter: { ...d.master.limiter, ...((p.master || {}).limiter || {}) } };
  out.loop = { ...d.loop, ...(p.loop || {}) };
  out.view = { ...d.view, ...(p.view || {}) };
  out.key = { ...d.key, ...(p.key || {}) };
  out.markers = Array.isArray(p.markers) ? p.markers : [];
  out.buses = (Array.isArray(p.buses) ? p.buses : []).map(b => ({ volumeDb: 0, pan: 0, mute: false, solo: false, fx: [], automation: [], ...b }));
  out.master.fx = out.master.fx || []; out.master.automation = out.master.automation || [];
  out.adaptive = { ...d.adaptive, ...(p.adaptive || {}) };
  if (!Array.isArray(out.adaptive.layers) || !out.adaptive.layers.length) out.adaptive.layers = d.adaptive.layers;
  out.tracks = (Array.isArray(p.tracks) ? p.tracks : []).map((t, i) => ({
    ...newTrack(null, t.type || 'audio'), color: TRACK_COLOURS[i % TRACK_COLOURS.length], fx: [], sends: {}, automation: [], output: 'master', layer: null, frozen: null, ...t,
    clips: (t.clips || []).map(c => (t.type === 'instrument'
      ? { offset: 0, loop: true, ...c, ...(c.kind === 'notes' ? { notes: c.notes || [], contentLength: c.contentLength || c.length } : {}) }
      : { gainDb: 0, fadeIn: 0, fadeOut: 0, rate: 1, offset: 0, phase: 0, loop: false, reverse: false, ...c })),
  }));
  out.bpm = Math.min(300, Math.max(20, +out.bpm || 120));
  return out;
}

export const projects = {
  async list() {
    const all = await db.getAll('projects');
    return all.map(p => ({ id: p.id, name: p.name, modified: p.modified, created: p.created, bpm: p.bpm,
      tracks: p.tracks.length, clips: p.tracks.reduce((n, t) => n + t.clips.length, 0) }))
      .sort((a, b) => b.modified - a.modified);
  },
  async all() { return db.getAll('projects'); },
  async load(id) { const p = await db.get('projects', id); return p ? normalizeProject(p) : null; },
  async save(p) { p.modified = Date.now(); await db.put('projects', JSON.parse(JSON.stringify(p))); return p; },
  async remove(id) { await db.delete('projects', id); },
  async duplicate(id) {
    const p = await this.load(id);
    if (!p) return null;
    const copy = { ...JSON.parse(JSON.stringify(p)), id: uid(), name: p.name + ' (copy)', created: Date.now() };
    await this.save(copy);
    return copy;
  },
};

/* ---------- .kdlaudio ---------- */

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
function base64ToBlob(b64, type) {
  const bin = atob(b64), n = bin.length, bytes = new Uint8Array(n);
  for (let i = 0; i < n; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function exportKdlaudio(project) {
  const ids = new Set();
  for (const t of project.tracks) for (const c of t.clips) if (c.sampleId) ids.add(c.sampleId);
  const list = [];
  for (const id of ids) {
    const s = samples.get(id);
    if (!s) continue;
    const { blob, ...meta } = s;
    list.push({ ...meta, peaks: s.peaks ? { ...s.peaks, data: Array.from(s.peaks.data) } : null, data: await blobToBase64(blob) });
  }
  // frozen renders are temporary and not included: tracks come back unfrozen (their real clips and instruments are kept)
  const proj = { ...project, tracks: project.tracks.map(t => ({ ...t, frozen: null })) };
  const file = { kdlaudio: 1, kdl: 1, type: 'project', tool: 'audio-lab', exported: new Date().toISOString(), project: proj, samples: list };
  return new Blob([JSON.stringify(file)], { type: 'application/json' });
}

/** Import a .kdlaudio file. Returns the saved project (always a new copy, so nothing is overwritten). */
export async function importKdlaudio(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { throw new Error('That file is not a valid .kdlaudio project.'); }
  if (!data || !data.kdlaudio || !data.project) throw new Error('That file is not an Audio Lab project.');
  let added = 0;
  for (const s of data.samples || []) {
    if (samples.has(s.id)) continue; // same sample already in the library
    const { data: b64, ...meta } = s;
    const rec = { ...meta, blob: base64ToBlob(b64, meta.mime || 'audio/wav') };
    if (rec.peaks && Array.isArray(rec.peaks.data)) rec.peaks.data = Int8Array.from(rec.peaks.data);
    await samples.put(rec);
    added++;
  }
  const p = normalizeProject(data.project);
  p.id = uid();
  const existing = await projects.list();
  if (existing.some(e => e.name === p.name)) p.name += ' (imported)';
  await projects.save(p);
  return { project: p, samplesAdded: added };
}
