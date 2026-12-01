// The single source of the app version (kept in step with package.json and
// version.json by scripts/bump-version.mjs).
export const VERSION = '0.7.1';

// True in the copy built into Kralnu Dev Lab (scripts/build-lab.mjs sets KDL_LAB=1).
// There the Android app is the Dev Lab APK, so updates come from dev-lab's releases.
declare const __DEV_LAB__: boolean | undefined;
export const IN_DEV_LAB = typeof __DEV_LAB__ !== 'undefined' && !!__DEV_LAB__;

export const REPO = IN_DEV_LAB ? 'kralnu90/dev-lab' : 'kralnu90/pixel-editor';
export const VERSION_URL = `https://raw.githubusercontent.com/${REPO}/main/version.json`;
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
