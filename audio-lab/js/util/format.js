// Small formatting and maths helpers (plain English where it reaches the UI).

export const uid = () => (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

export const dbToGain = db => db <= -60 ? 0 : Math.pow(10, db / 20);
export const gainToDb = g => g <= 0.001 ? -60 : 20 * Math.log10(g);

export function fmtDb(db) {
  if (db <= -60) return '-∞ dB';
  return (db > 0 ? '+' : '') + db.toFixed(1) + ' dB';
}

/** 75.3 → "1:15.3" */
export function fmtTime(sec, decimals = 1) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  const sStr = s.toFixed(decimals).padStart(decimals ? decimals + 3 : 2, '0');
  return m + ':' + sStr;
}

/** beat (0-based) → "3.2.1" bars.beats.sixteenths (1-based) */
export function fmtBBT(beat, beatsPerBar = 4) {
  if (beat < 0) beat = 0;
  const bar = Math.floor(beat / beatsPerBar);
  const b = Math.floor(beat - bar * beatsPerBar);
  const six = Math.floor((beat - Math.floor(beat)) * 4);
  return (bar + 1) + '.' + (b + 1) + '.' + (six + 1);
}

export function fmtBytes(n) {
  if (!Number.isFinite(n)) return '?';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1024 ** 3) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 ** 3).toFixed(2) + ' GB';
}

/** Safe file name: "My Song!" → "my-song" */
export function slug(s) {
  return String(s || 'untitled').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled';
}

export function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const deepClone = o => JSON.parse(JSON.stringify(o));

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

/** Note: seconds per beat at a tempo. 120 BPM → 0.5 s. */
export const secPerBeat = bpm => 60 / bpm;
