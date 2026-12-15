// Small persistent settings in localStorage (always wrapped in try/catch).

export interface Settings {
  uiSounds: boolean;
  sfxVolume: number; // 0-1
  showGrid: boolean;
  pixelPerfect: boolean;
  leftHanded: boolean;
  lastProjectId: string | null;
  seenHelp: boolean;
  onion: { enabled: boolean; prev: number; next: number; opacity: number; tint: boolean };
  timelineOpen: boolean;
  exportScale: number;
  sheetLayout: 'row' | 'grid';
  stylusMode: boolean;
  cursorMode: boolean;
  stylusOffered: boolean;
  /** Shading brush steps darker instead of lighter. */
  shadeDarker: boolean;
  /** Shading brush follows palette order. */
  shadeByOrder: boolean;
  /** Small actual-size preview in the corner of the canvas. */
  preview1x: boolean;
  /** Touch and hold the canvas to pick a colour. */
  holdPick: boolean;
}

// Inside the Kralnu Dev Lab every tool's localStorage keys share the prefix
// 'kdl:<tool>:' (same as KDL.store('pixel-art')) so tools never clash and the
// lab's Reset can find them. Older standalone builds used 'kpl.'.
export const LS_PREFIX = 'kdl:pixel-art:';
const OLD_PREFIX = 'kpl.';

/** One-time copy of keys saved by the standalone app (kpl.*) to the lab prefix. */
function migrateOldKeys() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(OLD_PREFIX)) continue;
      const nk = LS_PREFIX + k.slice(OLD_PREFIX.length);
      if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k)!);
    }
  } catch { /* storage blocked */ }
}

/** Remove only this tool's keys (never localStorage.clear(): other lab tools live there too). */
export function clearLocalData() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(LS_PREFIX)) localStorage.removeItem(k);
  } catch { /* ignore */ }
}

const KEY = LS_PREFIX + 'settings.v1';

const DEFAULTS: Settings = {
  uiSounds: true,
  sfxVolume: 0.4,
  showGrid: true,
  pixelPerfect: true,
  leftHanded: false,
  lastProjectId: null,
  seenHelp: false,
  onion: { enabled: false, prev: 1, next: 1, opacity: 0.35, tint: true },
  timelineOpen: true,
  exportScale: 1,
  sheetLayout: 'row',
  stylusMode: false,
  cursorMode: false,
  stylusOffered: false,
  shadeDarker: false,
  shadeByOrder: false,
  preview1x: false,
  holdPick: true,
};

let cache: Settings | null = null;

export function settings(): Settings {
  if (cache) return cache;
  migrateOldKeys();
  let stored: Partial<Settings> = {};
  try { stored = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }
  cache = { ...DEFAULTS, ...stored };
  return cache;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  cache = { ...settings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* storage full or blocked */ }
  return cache;
}

export function resetSettings() {
  cache = { ...DEFAULTS };
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function localGet<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}

export function localSet(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}
