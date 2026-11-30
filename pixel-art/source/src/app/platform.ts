import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Browser } from '@capacitor/browser';

export const isNative = () => Capacitor.isNativePlatform();

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Hand a file to the user. On Android this writes it to the app cache and
 * opens the share sheet (Save to Files, Drive, Bluetooth …). In a desktop
 * browser it downloads the file.
 */
export async function shareFile(name: string, data: Uint8Array | string, mime: string, title = name): Promise<void> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (isNative()) {
    const res = await Filesystem.writeFile({ path: `share/${name}`, data: toBase64(bytes), directory: Directory.Cache, recursive: true });
    await Share.share({ title, files: [res.uri], dialogTitle: title });
    return;
  }
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Share several files in one go (e.g. a sprite sheet and its JSON). */
export async function shareFiles(files: { name: string; data: Uint8Array; mime: string }[], title: string): Promise<void> {
  if (files.length === 1) return shareFile(files[0].name, files[0].data, files[0].mime, title);
  if (isNative()) {
    const uris: string[] = [];
    for (const f of files) {
      const res = await Filesystem.writeFile({ path: `share/${f.name}`, data: toBase64(f.data), directory: Directory.Cache, recursive: true });
      uris.push(res.uri);
    }
    await Share.share({ title, files: uris, dialogTitle: title });
    return;
  }
  for (const f of files) await shareFile(f.name, f.data, f.mime, title);
}

/**
 * Let the user pick a file. Resolves null if cancelled.
 * Pass '' to allow any file: Android's picker greys out files whose type it
 * doesn't recognise (e.g. .aseprite, .gpl), so we check the contents instead.
 */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.display = 'none';
    let done = false;
    input.onchange = () => { done = true; resolve(input.files?.[0] ?? null); input.remove(); };
    // If the picker is dismissed, focus returns without a change event.
    window.addEventListener('focus', () => setTimeout(() => { if (!done) { resolve(null); input.remove(); } }, 1000), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

export async function openExternal(url: string) {
  if (url.startsWith('mailto:')) { window.location.href = url; return; }
  if (isNative()) await Browser.open({ url });
  else window.open(url, '_blank', 'noopener');
}
