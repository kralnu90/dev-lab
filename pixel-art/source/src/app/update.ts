import { Capacitor } from '@capacitor/core';
import { VERSION, VERSION_URL } from './version';

/** Compare dotted versions. Returns >0 if a is newer than b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Returns the newer version string if one is published, else null. Never throws. */
export async function checkForUpdate(): Promise<string | null> {
  // On the web the Dev Lab's service worker and launcher handle updates; the
  // release check below is for the Android APK only.
  if (!Capacitor.isNativePlatform()) return null;
  if (!navigator.onLine) return null;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(VERSION_URL + '?t=' + Date.now(), { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!res.ok) return null;
    const j = await res.json();
    return typeof j.version === 'string' && compareVersions(j.version, VERSION) > 0 ? j.version : null;
  } catch {
    return null;
  }
}
