// Adaptive music layers: tracks are tagged with a layer (e.g. Calm, Tension, Combat). A game fades the layers
// in and out as the action changes; the Game view previews that with an "intensity" slider. Pure maths here.

export const DEFAULT_LAYERS = [
  { id: 'calm', name: 'Calm', color: '#2fd3a0' },
  { id: 'tension', name: 'Tension', color: '#ffb547' },
  { id: 'combat', name: 'Combat', color: '#ff6b8b' },
];
export const LAYER_COLOURS = ['#2fd3a0', '#ffb547', '#ff6b8b', '#4fb3ff', '#c38bff', '#9be15d'];

export function adaptiveOf(project) {
  const a = project.adaptive || {};
  return { layers: Array.isArray(a.layers) && a.layers.length ? a.layers : DEFAULT_LAYERS.map(l => ({ ...l })), mode: a.mode === 'crossfade' ? 'crossfade' : 'stack' };
}

/**
 * Layer volumes (0..1) for an intensity 0..1, the way a game would blend them.
 *  stack:     layer k fades in over its share of the range and stays (calm → +tension → +combat).
 *  crossfade: only the nearest layer plays, with equal-power crossfades between neighbours.
 * The first layer is always fully on in stack mode (it's the base).
 */
export function layerGains(intensity, count, mode = 'stack') {
  const x = Math.max(0, Math.min(1, intensity));
  if (count <= 0) return [];
  if (count === 1) return [1];
  const g = new Array(count).fill(0);
  if (mode === 'crossfade') {
    const pos = x * (count - 1), i = Math.min(count - 2, Math.floor(pos)), f = pos - i;
    g[i] = Math.cos(f * Math.PI / 2); g[i + 1] = Math.sin(f * Math.PI / 2);
    return g.map(v => +v.toFixed(6));
  }
  g[0] = 1;
  const step = 1 / (count - 1);
  for (let k = 1; k < count; k++) {
    const a = (k - 1) * step, f = Math.max(0, Math.min(1, (x - a) / step));
    g[k] = Math.sin(f * Math.PI / 2); // equal-power fade in
  }
  return g.map(v => +v.toFixed(6));
}

/** Tracks per layer: { [layerId]: [trackId] }, plus `always` for tracks not in a layer. */
export function tracksByLayer(project) {
  const { layers } = adaptiveOf(project), out = { always: [] };
  for (const l of layers) out[l.id] = [];
  for (const t of project.tracks) (t.layer && out[t.layer] ? out[t.layer] : out.always).push(t.id);
  return out;
}

/** Game-side description of a layer set (goes in the export JSON). */
export function layerSetJSON(project, files, extra = {}) {
  const { layers, mode } = adaptiveOf(project), by = tracksByLayer(project);
  return {
    mode,
    layers: layers.filter(l => by[l.id].length).map((l, i) => ({ id: l.id, name: l.name, order: i, file: files[l.id] || null, trackIds: by[l.id], tracks: by[l.id].map(id => (project.tracks.find(t => t.id === id) || {}).name) })),
    base: by.always.length ? { file: files.always || null, trackIds: by.always, tracks: by.always.map(id => (project.tracks.find(t => t.id === id) || {}).name), note: 'Always playing (not part of any layer)' } : null,
    howToBlend: mode === 'stack'
      ? 'Start every file at the same moment and loop them together. Keep the first layer at full volume and fade the others in as intensity rises (equal-power fades sound smoothest).'
      : 'Start every file at the same moment and loop them together. Only one layer is loud at a time: crossfade between neighbours as intensity changes.',
    ...extra,
  };
}
