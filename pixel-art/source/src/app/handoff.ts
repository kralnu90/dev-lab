// Pictures sent from other Kralnu Dev Lab tools (web only). Studio Art's "Send to Pixel Art" leaves an
// .aseprite file (base64) in localStorage under `kdl:handoff:pixel-art`; Pixel Art offers to open it as a
// new sprite the next time it starts, or straight away if it is already open in another tab.
// The contract is documented in shared/ASSET-FORMAT.md of the lab.
import { readAseprite } from '../core/aseprite';
import { Sprite } from '../core/sprite';

export const HANDOFF_KEY = 'kdl:handoff:pixel-art';
/** Pixel Art → Tileset Creator: { kind: 'kdl-handoff', from: 'pixel-art', format: 'pixel-art-project', id, name }. The sprite stays in Pixel Art's database; Tileset Creator reads it from there. */
export const TILESET_HANDOFF_KEY = 'kdl:handoff:tileset-creator';

/** auto: open it straight away without asking (the daily challenge: you asked for it a moment ago in Studio Art). */
export interface Handoff { name: string; from: string; sprite: Sprite; warnings: string[]; auto: boolean; }

const FROM: Record<string, string> = { 'studio-art': 'Studio Art' };

/** Read (and remove) a waiting handoff. Returns null when there is none or it can't be read. */
export function takeHandoff(storage: Storage = localStorage): Handoff | null {
  let raw: string | null = null;
  try { raw = storage.getItem(HANDOFF_KEY); } catch { return null; }
  if (!raw) return null;
  try { storage.removeItem(HANDOFF_KEY); } catch { /* ignore */ }
  try {
    const msg = JSON.parse(raw);
    if (!msg || msg.kind !== 'kdl-handoff' || msg.format !== 'aseprite' || typeof msg.data !== 'string') return null;
    const bin = atob(msg.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const name = String(msg.name || 'Picture').slice(0, 60);
    const { sprite, warnings } = readAseprite(bytes, name);
    return { name, from: FROM[msg.from] ?? 'another lab tool', sprite, warnings, auto: msg.auto === true };
  } catch {
    return null;
  }
}
