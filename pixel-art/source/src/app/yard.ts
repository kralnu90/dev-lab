// The Yard on the Dev Lab's main menu: a list of sprite ids in localStorage. The sprite itself stays in this app's
// database and the Yard (shared/yard.js in the lab) reads it from there. Format: shared/ASSET-FORMAT.md, "The Yard".
export type YardMove = 'stay' | 'walk' | 'hop' | 'float';
export interface YardItem { id: string; name: string; move: YardMove; night: boolean; flip: boolean; x: number; z: number; }

export const YARD_KEY = 'kdl:yard:items';
export const YARD_MAX = 30;

export function yardItems(storage: Storage = localStorage): YardItem[] {
  try {
    const list = JSON.parse(storage.getItem(YARD_KEY) || '[]');
    return Array.isArray(list) ? list.filter((i) => i && typeof i.id === 'string') : [];
  } catch { return []; }
}

/** Add a sprite, or change how one that's already there behaves (it keeps its place). */
export function sendToYard(item: Pick<YardItem, 'id' | 'name' | 'move' | 'night'>, storage: Storage = localStorage): 'added' | 'updated' | 'full' | 'failed' {
  const list = yardItems(storage), at = list.findIndex((i) => i.id === item.id);
  if (at < 0 && list.length >= YARD_MAX) return 'full';
  if (at >= 0) list[at] = { ...list[at], ...item };
  else list.push({ ...item, flip: false, x: 0.2 + Math.random() * 0.6, z: 0.3 + Math.random() * 0.7 });
  try { storage.setItem(YARD_KEY, JSON.stringify(list)); } catch { return 'failed'; }
  return at >= 0 ? 'updated' : 'added';
}
