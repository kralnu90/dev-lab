// Ambience builder: a long background bed = a looping base (wind, cave hum…) plus random one-shots
// (birds, drips, distant thunder) scattered at a set density, rendered as a seamless loop.

import { h, sheet, toast, downloadBlob } from '../ui.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { samples, saveChannels, sampleKind } from '../storage/samples.js';
import { planAmbience, renderAmbience, fitLength } from '../engine/gametools.js';
import { encodeWAV } from '../util/wav.js';
import { buildCredits, licenceLevel } from '../util/credits.js';
import { slug, fmtTime, uid } from '../util/format.js';

const PRESETS = {
  forest: { name: 'Forest day', base: 'starter-wind-bed', baseGainDb: -8, layers: [['starter-bird-chirp', 10, [-16, -6], 0.9, 3], ['starter-creak', 1.5, [-22, -14], 0.7, 2]] },
  cave: { name: 'Dripping cave', base: 'starter-cave-bed', baseGainDb: -4, layers: [['starter-water-drip', 18, [-20, -8], 0.8, 4]] },
  storm: { name: 'Distant storm', base: 'starter-wind-bed', baseGainDb: -3, layers: [['starter-thunder', 2, [-12, -4], 0.6, 2], ['starter-water-drip', 30, [-28, -18], 1, 5]] },
};

export function openAmbience() {
  const all = samples.all().filter(s => s.origin !== 'freeze' && s.origin !== 'take' && s.origin !== 'block');
  const beds = all.filter(s => ['ambience', 'loop', 'long'].includes(sampleKind(s)));
  const shots = all.filter(s => s.duration <= 8);
  const o = { name: 'Ambience', lengthSec: 30, fit: true, base: null, baseGainDb: -6, layers: [], seed: 7 };
  let result = null;

  const bedSel = h('select', { class: 'field', 'aria-label': 'Base bed' }, h('option', { value: '' }, '(no base: one-shots only)'), beds.map(s => h('option', { value: s.id }, `${s.name} (${fmtTime(s.duration, 1)})`)));
  bedSel.onchange = () => { o.base = bedSel.value || null; result = null; renderAll(); };
  const lenIn = h('input', { type: 'range', min: 8, max: 180, step: 1, value: o.lengthSec, 'aria-label': 'Length' });
  const lenOut = h('span', { class: 'val small' });
  lenIn.addEventListener('input', () => { o.lengthSec = +lenIn.value; result = null; updateLen(); });
  const fit = h('input', { type: 'checkbox', checked: o.fit });
  fit.onchange = () => { o.fit = fit.checked; result = null; updateLen(); };
  const bedGain = h('input', { type: 'range', min: -30, max: 0, step: 1, value: o.baseGainDb, 'aria-label': 'Base volume' });
  bedGain.addEventListener('input', () => { o.baseGainDb = +bedGain.value; result = null; });
  const layersEl = h('div', { class: 'amb-layers' });
  const info = h('div', { class: 'small dim' });
  const build = h('button', { class: 'btn', onclick: () => run() }, '🌲 Build ambience');
  const resultEl = h('div', {});

  const s = sheet({ title: '🌲 Ambience builder', wide: true, onClose: () => engine.stopPreview(), body: [
    h('p', { class: 'small' }, 'Makes a long background loop for a level: a base bed underneath, with random one-shots sprinkled on top so it never sounds like an obvious short loop.'),
    h('div', { class: 'btn-row left' }, h('span', { class: 'small' }, 'Start from:'), Object.entries(PRESETS).map(([k, p]) => h('button', { class: 'chip', onclick: () => usePreset(k) }, p.name))),
    h('h3', {}, 'Base bed'),
    h('div', { class: 'row' }, h('label', {}, 'Bed'), bedSel),
    h('div', { class: 'row' }, h('label', {}, 'Bed volume'), bedGain),
    h('h3', {}, 'Random one-shots'),
    layersEl,
    h('button', { class: 'chip', onclick: () => { o.layers.push({ id: uid(), sampleId: (shots[0] || {}).id, density: 6, volume: [-18, -8], pan: 0.7, pitch: 2 }); renderLayers(); } }, '＋ Add a one-shot'),
    h('h3', {}, 'Length'),
    h('div', { class: 'row' }, h('label', {}, 'About'), lenIn, lenOut),
    h('label', { class: 'check-row' }, fit, h('span', {}, 'Fit the length to whole repeats of the bed', h('small', {}, 'Keeps the bed seamless. Off: the end is crossfaded into the start instead.'))),
    info, build, resultEl,
  ] });

  function updateLen() {
    const b = o.base && samples.get(o.base);
    const L = o.fit && b ? fitLength(o.lengthSec, b.duration) : o.lengthSec;
    lenOut.textContent = fmtTime(L, 1);
    const per = o.layers.map(l => `${(samples.get(l.sampleId) || {}).name || '?'} ≈ ${Math.round(l.density * L / 60)}×`).join(', ');
    info.textContent = per ? `In ${fmtTime(L, 0)}: ${per}.` : 'Add one-shots for variety (or build just the bed).';
    return L;
  }
  function usePreset(k) {
    const p = PRESETS[k];
    o.name = p.name;
    o.base = samples.has(p.base) ? p.base : null; bedSel.value = o.base || '';
    o.baseGainDb = p.baseGainDb; bedGain.value = p.baseGainDb;
    o.layers = p.layers.filter(([id]) => samples.has(id)).map(([sampleId, density, volume, pan, pitch]) => ({ id: uid(), sampleId, density, volume, pan, pitch }));
    if (o.layers.length < p.layers.length) toast('Some preset sounds are missing from your Library (they come with the starter pack).', { type: 'warn' });
    result = null; renderAll();
  }
  function renderLayers() {
    layersEl.replaceChildren(...(o.layers.length ? o.layers.map(l => {
      const sel = h('select', { class: 'field compact', 'aria-label': 'One-shot sound' }, shots.map(x => h('option', { value: x.id }, x.name)));
      sel.value = l.sampleId || ''; sel.onchange = () => { l.sampleId = sel.value; result = null; updateLen(); };
      const rng = (label, val, min, max, step, set, fmt) => { const out = h('span', { class: 'val small' }, fmt(val)); const r = h('input', { type: 'range', min, max, step, value: val, 'aria-label': label }); r.addEventListener('input', () => { set(+r.value); out.textContent = fmt(+r.value); result = null; updateLen(); }); return h('label', { class: 'amb-ctl' }, h('small', {}, label), r, out); };
      return h('div', { class: 'amb-layer' },
        h('div', { class: 'row' }, sel, h('button', { class: 'icon-btn', 'aria-label': 'Hear it', onclick: () => l.sampleId && engine.previewSample(l.sampleId) }, '▶'), h('button', { class: 'icon-btn', 'aria-label': 'Remove', onclick: () => { o.layers = o.layers.filter(x => x !== l); result = null; renderLayers(); updateLen(); } }, '✕')),
        h('div', { class: 'amb-ctls' },
          rng('How often (per minute)', l.density, 0.5, 60, 0.5, v => { l.density = v; }, v => `${v}/min`),
          rng('Loudest', l.volume[1], -36, 0, 1, v => { l.volume = [Math.min(l.volume[0], v), v]; }, v => `${v} dB`),
          rng('Quietest', l.volume[0], -48, 0, 1, v => { l.volume = [v, Math.max(l.volume[1], v)]; }, v => `${v} dB`),
          rng('Left/right spread', l.pan, 0, 1, 0.05, v => { l.pan = v; }, v => Math.round(v * 100) + '%'),
          rng('Pitch spread', l.pitch, 0, 7, 0.5, v => { l.pitch = v; }, v => `± ${v} st`)));
    }) : [h('p', { class: 'dim small' }, 'No one-shots yet. Try a preset above, or add one.')]));
  }
  function renderAll() { renderLayers(); updateLen(); }

  async function data(id) {
    const buf = await engine.getBuffer(id);
    return { channels: Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c)), sampleRate: buf.sampleRate };
  }
  async function run() {
    if (!o.base && !o.layers.length) { toast('Pick a base bed or add at least one one-shot.'); return; }
    build.disabled = true; build.textContent = 'Building…';
    try {
      await engine.init();
      const L = updateLen();
      const layers = o.layers.filter(l => l.sampleId && samples.has(l.sampleId));
      const shotData = await Promise.all(layers.map(l => data(l.sampleId)));
      const events = planAmbience(L, layers.map((l, i) => ({ ...l, duration: shotData[i].channels[0].length / shotData[i].sampleRate })), o.seed);
      const base = o.base ? await data(o.base) : null;
      result = await renderAmbience({ base, baseGainDb: o.baseGainDb, shots: shotData, events, lengthSec: L, sampleRate: 44100, fitted: o.fit });
      result.events = events.length; result.sources = [o.base, ...layers.map(l => l.sampleId)].filter(Boolean);
      resultEl.replaceChildren(h('div', { class: 'ok-box' },
        h('div', {}, `✅ ${fmtTime(L, 1)} seamless loop with ${events.length} one-shot hits (sounds that ring past the end carry on at the start)`),
        h('div', { class: 'btn-row left' },
          h('button', { class: 'btn ghost', onclick: () => listen(true) }, '🔁 Listen looped'),
          h('button', { class: 'btn ghost', onclick: () => { o.seed++; run(); } }, '↻ Shuffle the hits'),
          h('button', { class: 'btn', onclick: () => save() }, '＋ Save to Library'),
          h('button', { class: 'btn ghost', onclick: () => download() }, '⤓ WAV + JSON'))));
    } catch (e) { console.error(e); toast('Could not build it: ' + (e.message || e), { type: 'error' }); }
    finally { build.disabled = false; build.textContent = '🌲 Build ambience'; }
  }
  async function listen(loop) {
    await engine.unlock(); engine.stopPreview();
    const ctx = engine.ctx, b = ctx.createBuffer(2, result.channels[0].length, result.sampleRate);
    result.channels.forEach((c, i) => b.copyToChannel(c, i));
    const node = ctx.createBufferSource(); node.buffer = b; node.loop = loop; node.connect(engine.previewGain); node.start();
    engine.preview = { src: node, id: 'ambience' };
  }
  function licence() {
    const src = result.sources.map(id => samples.get(id)).filter(Boolean), need = src.filter(x => licenceLevel(x.licence) !== 'ok');
    if (!need.length) return { source: 'Audio Lab ambience builder', author: '', licence: 'Own work', url: '', notes: 'Built from own/CC0 sounds.' };
    return { source: 'Audio Lab ambience builder', author: [...new Set(need.map(x => x.licence.author).filter(Boolean))].join(', '), licence: need.some(x => licenceLevel(x.licence) === 'check') ? 'Other' : 'CC-BY', url: '', notes: buildCredits(src, 'Contains').text };
  }
  async function save() {
    const rec = await saveChannels(result.channels, result.sampleRate, { name: o.name, tags: ['ambience', 'loop'], licence: licence(), origin: 'ambience' });
    toast(`"${rec.name}" saved to the Library`, { type: 'ok', action: { label: 'Show', fn: () => { s.close(); svc.showView('library'); } } });
  }
  function download() {
    const n = result.channels[0].length, name = slug(o.name), wavName = `${name}_ambience_loop.wav`;
    downloadBlob(new Blob([encodeWAV(result.channels, result.sampleRate, 16, { loopStart: 0, loopEnd: n })], { type: 'audio/wav' }), wavName);
    const lic = licence();
    const asset = (window.KDL ? KDL.makeAsset : (t, nm, d) => ({ kdl: 1, type: t, name: nm, data: d }))('track', o.name, {
      file: wavName, kind: 'ambience', durationSec: +(n / result.sampleRate).toFixed(6), lengthSamples: n,
      loop: { startSample: 0, endSample: n, startSec: 0, endSec: +(n / result.sampleRate).toFixed(6), seamless: true },
      credits: lic.licence === 'Own work' ? null : lic.notes,
    }, { tool: 'audio-lab' });
    setTimeout(() => downloadBlob(new Blob([JSON.stringify(asset, null, 2)], { type: 'application/json' }), `${name}_ambience_loop.json`), 400);
  }

  if (samples.has(PRESETS.forest.base)) usePreset('forest'); else renderAll();
  return s;
}
