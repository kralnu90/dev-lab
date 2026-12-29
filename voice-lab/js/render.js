// The page's side of the worker: "render this take with this voice". A new job in the same group replaces the
// one before it (so dragging a slider only ever finishes the latest). Without module workers it runs on the page.
import { getTake } from './storage.js';
import { parseWAV } from '../../audio-lab/js/util/wav.js';

let worker = null, dead = false, nextId = 1;
const jobs = new Map(), groups = new Map(), sources = new Map(); // sources: take id → { channels, rate } not (yet) in storage

/** A take that is only in memory for now (just recorded, or the voice test). */
export function holdSource(id, channels, rate) { sources.set(id, { channels, rate }); }
export function dropSource(id) { sources.delete(id); if (worker) worker.postMessage({ forget: id }); }
/** The untouched recording: { channels, rate }. */
export async function sourceOf(id) {
  const held = sources.get(id); if (held) return held;
  const blob = await getTake(id); if (!blob) throw new Error('That recording is missing from this device.');
  const w = parseWAV(await blob.arrayBuffer());
  return { channels: w.channels, rate: w.sampleRate };
}

function start() {
  if (worker || dead) return worker;
  try {
    worker = new Worker(new URL('./dsp/worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => {
      const m = e.data, j = jobs.get(m.id); if (!j) return;
      if (m.progress != null) { j.onProgress && j.onProgress(m.progress); return; }
      if (m.need) { sourceOf(j.msg.take).then(s => { if (jobs.has(m.id)) worker.postMessage({ ...j.msg, channels: s.channels, rate: s.rate }); }, err => { jobs.delete(m.id); j.reject(err); }); return; }
      jobs.delete(m.id);
      if (m.error) j.reject(Object.assign(new Error(m.error), { cancelled: m.error === 'cancelled' })); else j.resolve(m.result);
    };
    worker.onerror = e => { // the worker could not load or crashed: carry on here instead
      e.preventDefault && e.preventDefault(); console.warn('Voice worker stopped, rendering on the page instead', e.message || '');
      dead = true; worker.terminate(); worker = null;
      for (const [id, j] of [...jobs]) { jobs.delete(id); onPage(j.msg, j).then(j.resolve, j.reject); }
    };
  } catch (e) { dead = true; worker = null; }
  return worker;
}
let here = null;
async function onPage(msg, j) {
  const { prepare, renderVoice } = await import('./dsp/chain.js'), key = `${msg.take}@${msg.sr}`;
  const step = async f => { j.onProgress && j.onProgress(f); await new Promise(r => setTimeout(r)); if (j.cancelled) throw Object.assign(new Error('cancelled'), { cancelled: true }); };
  if (!here || here.key !== key) { const s = await sourceOf(msg.take); here = { key, p: await prepare(s.channels, s.rate, msg.sr, step) }; }
  if (msg.measure) return (await import('./dsp/measure.js')).measureVoice(here.p.a);
  return renderVoice(here.p, msg.voice, msg.edit, { stereo: msg.stereo, step });
}

/**
 * @param job { take: id, voice, edit, format: { rate, stereo }, group, onProgress }
 * @returns the renderVoice result (see dsp/chain.js). Rejects with `.cancelled` when a newer job replaced it.
 */
export function render({ take, voice, edit, format = {}, group = null, onProgress, measure = false }) {
  const id = nextId++, msg = { measure, id, take, voice: { ...voice }, edit: { ...edit }, sr: format.rate || 44100, stereo: !!format.stereo };
  if (group) cancel(group);
  return new Promise((resolve, reject) => {
    const j = { msg, resolve, reject, onProgress, cancelled: false };
    if (group) groups.set(group, id);
    if (start()) { jobs.set(id, j); worker.postMessage(msg); }
    else { groups.set(group || id, id); onPage(msg, j).then(resolve, reject); pageJobs.set(id, j); }
  });
}
const pageJobs = new Map();
export function cancel(group) {
  const id = groups.get(group); if (!id) return; groups.delete(group);
  if (jobs.has(id) && worker) worker.postMessage({ cancel: id });
  const j = pageJobs.get(id) || jobs.get(id); if (j) j.cancelled = true; pageJobs.delete(id);
}
/** How high and how big the speaker's voice is (dsp/measure.js): { hz, throat, voiced, ok }. */
export const measureTake = take => render({ take, voice: {}, edit: {}, measure: true });
