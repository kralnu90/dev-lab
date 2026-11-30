// Sample Library storage: import, starter pack, metadata edits. Audio blobs live in IndexedDB.

import { db } from './db.js';
import { engine, decode } from '../engine/audio.js';
import { computePeaks, estimateBPM } from '../engine/analysis.js';
import { encodeWAV } from '../util/wav.js';
import { uid } from '../util/format.js';

export const LICENCES = ['CC0', 'CC-BY', 'Own work', 'Own recording', 'Other'];
export const SOURCES = ['Freesound', 'Kenney', 'OpenGameArt', 'Own recording', 'Sound Lab', 'Other'];

const library = new Map();
const listeners = new Set();
let loaded = null;

export const samples = {
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  _emit() { listeners.forEach(f => f()); },
  all() { return [...library.values()]; },
  get(id) { return library.get(id); },
  has(id) { return library.has(id); },

  load() {
    if (!loaded) loaded = db.getAll('samples').then(list => { library.clear(); for (const s of list) library.set(s.id, s); this._emit(); return this.all(); });
    loaded.catch(() => { loaded = null; });
    return loaded;
  },

  async put(rec) { await db.put('samples', rec); library.set(rec.id, rec); this._emit(); return rec; },
  async update(id, patch) {
    const rec = library.get(id); if (!rec) return null;
    const next = { ...rec, ...patch, modified: Date.now() };
    return this.put(next);
  },
  async remove(id) { await db.delete('samples', id); library.delete(id); engine.forgetBuffer(id); this._emit(); },
  async clearAll() { library.clear(); loaded = null; this._emit(); },
};

export function sampleKind(s) {
  if ((s.tags || []).includes('ambience')) return 'ambience';
  if ((s.tags || []).includes('loop') || (s.bpm && s.duration >= 1.5)) return 'loop';
  if (s.duration < 2) return 'one-shot';
  return 'long';
}

const stripExt = n => n.replace(/\.[a-z0-9]{2,5}$/i, '');

/**
 * Decode picked/dropped files. Returns { ok: [draft], failed: [{name, reason}] }.
 * A draft holds the decoded buffer and analysis, ready for the licence form.
 */
export async function decodeFiles(files, onProgress) {
  await engine.init();
  const ok = [], failed = [];
  let i = 0;
  for (const file of files) {
    onProgress && onProgress(++i, files.length, file.name);
    try {
      if (file.size > 200 * 1024 * 1024) throw new Error('File is over 200 MB');
      const ab = await file.arrayBuffer();
      const buffer = await decode(engine.ctx, ab);
      const bpm = estimateBPM(buffer);
      ok.push({
        file, buffer, name: stripExt(file.name), mime: file.type || guessMime(file.name),
        duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels,
        bpm: bpm ? bpm.bpm : null, bpmConfidence: bpm ? bpm.confidence : 0,
        peaks: computePeaks(buffer), tags: [],
      });
    } catch (e) {
      failed.push({ name: file.name, reason: /decode|unable|EncodingError/i.test(String(e && (e.name + e.message))) || e instanceof DOMException
        ? 'this browser cannot decode this format' : (e.message || 'could not read file') });
    }
  }
  return { ok, failed };
}

function guessMime(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return { wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm' }[ext] || 'application/octet-stream';
}

/** Save decoded drafts with licence info. Stores the ORIGINAL file (smaller than WAV for MP3/OGG). */
export async function saveDrafts(drafts, licence) {
  const saved = [];
  for (const d of drafts) {
    const rec = {
      id: uid(), name: d.name || 'Sample', blob: d.file, mime: d.mime,
      duration: d.duration, sampleRate: d.sampleRate, channels: d.channels,
      bpm: d.bpm, bpmSource: d.bpm ? 'estimate' : null,
      tags: d.tags || [], favourite: false,
      licence: { ...licence, ...(d.licence || {}) },
      peaks: d.peaks, origin: 'import', created: Date.now(), modified: Date.now(),
    };
    await samples.put(rec);
    engine.cacheBuffer(rec.id, d.buffer);
    saved.push(rec);
  }
  return saved;
}

/** Create a sample from raw channels (starter pack, bounce, recordings). */
export async function saveChannels(channels, sampleRate, meta) {
  const wav = encodeWAV(channels, sampleRate, 16);
  const len = channels[0].length;
  const peaks = computePeaks({ numberOfChannels: channels.length, length: len, sampleRate, getChannelData: c => channels[c] });
  const rec = {
    id: meta.id || uid(), name: meta.name, blob: new Blob([wav], { type: 'audio/wav' }), mime: 'audio/wav',
    duration: len / sampleRate, sampleRate, channels: channels.length,
    bpm: meta.bpm ?? null, bpmSource: meta.bpm ? (meta.bpmSource || 'known') : null,
    tags: meta.tags || [], favourite: false, licence: meta.licence, peaks,
    origin: meta.origin || 'generated', created: Date.now(), modified: Date.now(),
  };
  return samples.put(rec);
}

/** Generate the starter pack (in a worker when possible so the UI stays smooth). */
/** sinceVersion: only add sounds introduced after that starter-pack version (so deleted old ones stay deleted). */
export async function installStarterPack(onProgress, sinceVersion = 0) {
  const { CATALOGUE, STARTER_LICENCE } = await import('../../starter-pack/generate.js');
  const todo = CATALOGUE.filter(e => (e.since || 1) > sinceVersion && !samples.has('starter-' + e.id));
  if (!todo.length) return 0;
  const results = await renderInWorker(todo.map(e => e.id), onProgress).catch(async () => {
    const { renderStarter } = await import('../../starter-pack/generate.js');
    const out = {};
    let i = 0;
    for (const e of todo) { out[e.id] = renderStarter(e); onProgress && onProgress(++i, todo.length); await new Promise(r => setTimeout(r)); }
    return out;
  });
  for (const e of todo) {
    const r = results[e.id];
    await saveChannels(r.channels, r.sampleRate, {
      id: 'starter-' + e.id, name: e.name, tags: [...e.tags, 'starter'], bpm: e.bpm || null, bpmSource: 'known',
      licence: { ...STARTER_LICENCE }, origin: 'starter',
    });
  }
  return todo.length;
}

function renderInWorker(ids, onProgress) {
  return new Promise((resolve, reject) => {
    let w;
    try { w = new Worker(new URL('../../starter-pack/worker.js', import.meta.url), { type: 'module' }); }
    catch (e) { reject(e); return; }
    const out = {};
    let done = 0;
    const timer = setTimeout(() => { w.terminate(); reject(new Error('worker timeout')); }, 60000);
    w.onmessage = e => {
      if (e.data.error) { clearTimeout(timer); w.terminate(); reject(new Error(e.data.error)); return; }
      out[e.data.id] = e.data.result;
      onProgress && onProgress(++done, ids.length);
      if (done === ids.length) { clearTimeout(timer); w.terminate(); resolve(out); }
    };
    w.onerror = e => { clearTimeout(timer); w.terminate(); reject(e); };
    w.postMessage(ids);
  });
}

/** Which projects use a sample (for delete warnings). */
export function usage(sampleId, projects) {
  return projects.filter(p => p.tracks && p.tracks.some(t => t.clips.some(c => c.sampleId === sampleId)));
}
