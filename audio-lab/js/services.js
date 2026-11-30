// Shared services, filled in by main.js at start-up (avoids circular imports between views).
export const svc = {
  transport: null,     // Transport
  settings: null,      // Audio Lab settings object (see main.js)
  saveSettings: null,  // () => void
  showView: null,      // (id) => void
  openExport: null,    // () => void
  openProjects: null,  // () => void
  openHelp: null,      // (viewId) => void
  importFiles: null,   // (File[]) => Promise
  addSampleToArrangement: null, // (sampleId, trackId?) => void
};
