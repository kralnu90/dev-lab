// Shared services, filled in by main.js at start-up (avoids circular imports between views).
const bus = new Map();
export const svc = {
  transport: null,     // Transport
  settings: null,      // Audio Lab settings object (see main.js)
  saveSettings: null,  // () => void
  showView: null,      // (id) => void
  openExport: null,    // (opts?: { what: 'mix'|'stems'|'layers'|'regions' }) => void
  openProjects: null,  // () => void
  openHelp: null,      // (viewId) => void
  importFiles: null,   // (File[]) => Promise
  openSong: null,      // (project) => Promise: save the open song and switch to this one
  addSampleToArrangement: null, // (sampleId, trackId?) => void
  startTutorial: null, // () => void
  loadMeter: null,     // { read(project) } CPU/voices estimate (after the audio engine starts)
  updatePhoneButtons: null,
  /** Tiny event bus for app-wide moments (export done, sample recorded…), used by the tutorial. */
  on(evt, fn) { if (!bus.has(evt)) bus.set(evt, new Set()); bus.get(evt).add(fn); return () => bus.get(evt).delete(fn); },
  emit(evt, data) { for (const fn of bus.get(evt) || []) { try { fn(data); } catch (e) { console.warn(e); } } },
};
