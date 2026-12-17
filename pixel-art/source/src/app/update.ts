import { Capacitor } from '@capacitor/core';
import { VERSION, VERSION_URL, IN_DEV_LAB, REPO } from './version';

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
  if (IN_DEV_LAB) return checkDevLabRelease();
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

/** Inside the Dev Lab APK: compare the lab version bundled in the app with the latest dev-lab release. */
async function checkDevLabRelease(): Promise<string | null> {
  try {
    const local = await (await fetch('../version.json', { cache: 'no-store' })).json();
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { signal: ctl.signal, cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
    clearTimeout(t);
    if (!res.ok) return null;
    const j = await res.json();
    const latest = String(j.tag_name ?? '').replace(/^v/, '');
    const hasApk = Array.isArray(j.assets) && j.assets.some((a: { name?: string }) => /\.apk$/i.test(a.name ?? ''));
    return hasApk && typeof local.version === 'string' && compareVersions(latest, local.version) > 0 ? latest : null;
  } catch {
    return null;
  }
}

/**
 * The Update button in the app. Inside the Dev Lab apps the lab's main menu does the updating (it downloads the
 * new version and installs it), so Pixel Art goes there with ?update=1; elsewhere it opens the releases page.
 */
export function startAppUpdate(openReleases: () => void) {
  if (IN_DEV_LAB && Capacitor.isNativePlatform()) { location.href = '../index.html?update=1'; return; }
  openReleases();
}
