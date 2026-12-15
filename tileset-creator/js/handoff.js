// Pixel Art → Tileset Creator. Pixel Art's "Send to Tileset Creator" saves the sprite and leaves a note in
// localStorage under `kdl:handoff:tileset-creator`: { kind: 'kdl-handoff', from: 'pixel-art',
// format: 'pixel-art-project', id, name }. The sprite itself stays in Pixel Art's database; we read it from
// there (pixelart.js), the same way "Add tiles → From Pixel Art" does. Picked up on start, when the app comes
// back to the front, and on the storage event (another tab). The contract is in shared/ASSET-FORMAT.md.
export const HANDOFF_KEY = 'kdl:handoff:tileset-creator';

/** Read (and remove) a waiting note: { id, name } or null. Notes older than 10 minutes are dropped. */
export function takeHandoff(storage = localStorage, now = Date.now()) {
  let raw = null;
  try { raw = storage.getItem(HANDOFF_KEY); } catch (e) { return null; }
  if (!raw) return null;
  try { storage.removeItem(HANDOFF_KEY); } catch (e) { /* ignore */ }
  try {
    const m = JSON.parse(raw);
    if (!m || m.kind !== 'kdl-handoff' || m.from !== 'pixel-art' || m.format !== 'pixel-art-project' || typeof m.id !== 'string') return null;
    if (typeof m.at === 'number' && now - m.at > 10 * 60 * 1000) return null;
    return { id: m.id, name: String(m.name || 'Sprite').slice(0, 60) };
  } catch (e) { return null; }
}
