// Pixel Art has no version of its own any more: it shows the Kralnu Dev Lab's version (dev-lab/version.json,
// put in at build time by vite.config.ts). Its history from before it joined the lab is in changelog.ts.
declare const __LAB_VERSION__: string | undefined;
export const VERSION = typeof __LAB_VERSION__ === 'string' ? __LAB_VERSION__ : '0.0.0';

// True in the copy built into Kralnu Dev Lab (scripts/build-lab.mjs sets KDL_LAB=1).
// There the Android app is the Dev Lab APK, so updates come from dev-lab's releases.
declare const __DEV_LAB__: boolean | undefined;
export const IN_DEV_LAB = typeof __DEV_LAB__ !== 'undefined' && !!__DEV_LAB__;

// Updates come from the Dev Lab's releases (Pixel Art's old standalone repo is archived).
export const REPO = 'kralnu90/dev-lab';
export const VERSION_URL = `https://raw.githubusercontent.com/${REPO}/main/version.json`;
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
