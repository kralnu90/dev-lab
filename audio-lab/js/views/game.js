// Game view: adaptive music layers with a live blend preview, and the game audio toolbox
// (stems, layer set, batch regions, variations, ambience, phone speaker check, Sound Lab import, tuner,
// spectrum, CPU & freeze, tutorial).

import { h, toast, promptSheet, menuSheet, pickFiles } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { adaptiveOf, layerGains, tracksByLayer, LAYER_COLOURS } from '../engine/layers.js';
import { KINDS } from '../instruments/index.js';
import { uid } from '../util/format.js';
import { openVariations } from './variations.js';
import { openAmbience } from './ambience.js';
import { openTuner } from './tuner.js';
import { openScope } from './scope.js';
import { openLoad } from './load.js';
import { importAssetFile } from '../storage/handoff.js';

export function createGameView() {
  const body = h('div', { class: 'game-body' });
  const el = h('section', { class: 'view game-view', 'aria-label': 'Game audio' },
    h('div', { class: 'toolbar' },
      h('span', { class: 'toolbar-title' }, 'Game audio'),
      h('span', { class: 'dim small hide-narrow' }, 'Adaptive layers · stems · variations · ambience'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'tool-btn' + (engine.phoneSpeaker ? ' on' : ''), id: 'phoneBtnGame', onclick: () => togglePhone(), title: 'Hear the mix through a small phone speaker simulation' }, h('span', { class: 'ti' }, '📱'), h('span', {}, 'Phone speaker')),
      h('button', { class: 'tool-btn icon-only', onclick: () => svc.openHelp('game'), 'aria-label': 'Help' }, '?')),
    h('div', { class: 'game-scroll' }, body));

  let intensity = 0, manual = null; // manual: per-layer volumes when the user drags a layer slider
  const st = () => app.project;

  function editAdaptive(label, fn) { app.edit(label, p => { p.adaptive = adaptiveOf(p); fn(p.adaptive, p); }, 'mix'); }

  /** Push the preview blend to the live mixer (never saved, never exported). */
  function applyBlend() {
    const g = engine.graph; if (!g) return;
    const p = st(), { layers, mode } = adaptiveOf(p);
    const gains = manual || layerGains(intensity, layers.length, mode);
    const byId = Object.fromEntries(layers.map((l, i) => [l.id, gains[i]]));
    for (const t of p.tracks) g.setLayerGain(t.id, t.layer && byId[t.layer] != null ? byId[t.layer] : 1);
    body.querySelectorAll('.layer-meter').forEach(m => { const v = byId[m.dataset.id] ?? 0; m.style.setProperty('--v', v); m.querySelector('.lv').textContent = Math.round(v * 100) + '%'; });
    body.querySelectorAll('.layer-slider').forEach(r => { const i = layers.findIndex(l => l.id === r.dataset.id); if (document.activeElement !== r) r.value = gains[i] ?? 0; });
  }

  function layersCard() {
    const p = st(), { layers, mode } = adaptiveOf(p), by = tracksByLayer(p);
    const assigned = layers.filter(l => by[l.id].length).length;
    const opts = [['', 'Always on']].concat(layers.map(l => [l.id, l.name]));
    const rows = p.tracks.map(t => {
      const sel = h('select', { class: 'field compact', 'aria-label': `Layer for ${t.name}` }, opts.map(([v, l]) => h('option', { value: v }, l)));
      sel.value = t.layer || '';
      sel.onchange = () => app.edit('Track layer', q => { const x = q.tracks.find(y => y.id === t.id); x.layer = sel.value || null; }, 'mix');
      const lay = layers.find(l => l.id === t.layer);
      return h('div', { class: 'layer-track', style: { '--tc': t.color } },
        h('span', { class: 'lt-name' }, t.type === 'instrument' ? KINDS[t.instrument.kind].icon + ' ' : '🎵 ', t.name),
        h('span', { class: 'lt-dot', style: { background: lay ? lay.color : 'transparent' } }), sel);
    });
    const modeSeg = h('div', { class: 'seg' }, [['stack', 'Stack (add layers)'], ['crossfade', 'Crossfade (one at a time)']].map(([v, l]) =>
      h('button', { class: 'seg-btn' + (mode === v ? ' on' : ''), onclick: () => editAdaptive('Layer mode', a => { a.mode = v; }) }, l)));
    const inten = h('input', { type: 'range', min: 0, max: 1, step: 0.005, value: intensity, class: 'intensity', 'aria-label': 'Intensity' });
    const intenLbl = h('span', { class: 'int-lbl' });
    const label = () => { const i = Math.min(layers.length - 1, Math.round(intensity * (layers.length - 1))); intenLbl.textContent = layers[i] ? layers[i].name : ''; };
    inten.addEventListener('input', () => { intensity = +inten.value; manual = null; label(); applyBlend(); });
    label();
    const sliders = h('div', { class: 'layer-sliders' }, layers.map((l, i) => {
      const r = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: 0, class: 'layer-slider', dataset: { id: l.id }, 'aria-label': `${l.name} volume` });
      r.addEventListener('input', () => { manual = manual || layerGains(intensity, layers.length, mode); manual[i] = +r.value; applyBlend(); });
      return h('div', { class: 'layer-col', style: { '--lc': l.color } },
        h('div', { class: 'layer-meter', dataset: { id: l.id } }, h('div', { class: 'lf' }), h('span', { class: 'lv' }, '0%')),
        r,
        h('button', { class: 'layer-name', onclick: () => layerMenu(l) }, l.name, h('small', {}, ` ${by[l.id].length} track${by[l.id].length === 1 ? '' : 's'}`)));
    }));
    const quick = h('div', { class: 'btn-row left' }, layers.map((l, i) => h('button', { class: 'chip', onclick: () => { intensity = layers.length > 1 ? i / (layers.length - 1) : 0; manual = null; inten.value = intensity; label(); applyBlend(); } }, l.name)),
      layers.length < 6 ? h('button', { class: 'chip', onclick: () => addLayer() }, '＋ Layer') : null);
    return h('div', { class: 'card layers-card' },
      h('h3', {}, '🎚️ Adaptive music layers'),
      h('p', { class: 'small' }, 'Split your song into layers the game can fade in and out, e.g. Calm (always), Tension (when enemies are near), Combat (in a fight). All layers play in sync; the game just changes their volumes.'),
      h('div', { class: 'layer-grid' },
        h('div', { class: 'layer-tracks' }, h('h4', {}, '1. Put each track in a layer'), rows.length ? rows : h('p', { class: 'dim small' }, 'No tracks yet. Start from the "Adaptive Battle" template, or add tracks in Arrange.')),
        h('div', { class: 'layer-preview' },
          h('h4', {}, '2. Preview the blend'),
          h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => playLoop() }, svc.transport.playing ? '■ Stop' : '▶ Play loop'), h('label', { class: 'int-wrap' }, h('span', { class: 'small' }, 'Intensity'), inten, intenLbl)),
          quick, sliders, modeSeg,
          h('p', { class: 'small dim' }, mode === 'stack' ? 'Stack: the first layer always plays, the others fade in as intensity rises.' : 'Crossfade: one layer at a time, blending between neighbours.'),
          h('p', { class: 'small dim' }, 'This blend is only a preview. Leaving this view puts every track back to full volume; exports always contain the full layers.'))),
      h('div', { class: 'btn-row left' },
        h('button', { class: 'btn', disabled: !assigned, onclick: () => svc.openExport({ what: 'layers' }) }, '⤓ Export layer set + JSON'),
        !assigned ? h('span', { class: 'small dim' }, 'Put at least one track in a layer first.') : h('span', { class: 'small dim' }, `${assigned} layer${assigned === 1 ? '' : 's'}${by.always.length ? ' + always-on base' : ''} · one WAV each, same length, loop points in the JSON`)));
  }

  async function addLayer() {
    const n = await promptSheet({ title: 'New layer', value: 'Boss' });
    if (!n) return;
    editAdaptive('Add layer', a => { a.layers = a.layers.concat([{ id: 'l-' + uid().slice(0, 6), name: n.trim().slice(0, 24), color: LAYER_COLOURS[a.layers.length % LAYER_COLOURS.length] }]); });
  }
  function layerMenu(l) {
    const { layers } = adaptiveOf(st()), i = layers.findIndex(x => x.id === l.id);
    menuSheet(`Layer: ${l.name}`, [
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename layer', value: l.name }); if (n) editAdaptive('Rename layer', a => { a.layers.find(x => x.id === l.id).name = n.trim().slice(0, 24); }); } },
      i > 0 ? { icon: '⬆', label: 'Move earlier (calmer)', action: () => editAdaptive('Reorder layers', a => { const L = a.layers; [L[i - 1], L[i]] = [L[i], L[i - 1]]; }) } : null,
      i < layers.length - 1 ? { icon: '⬇', label: 'Move later (more intense)', action: () => editAdaptive('Reorder layers', a => { const L = a.layers; [L[i + 1], L[i]] = [L[i], L[i + 1]]; }) } : null,
      layers.length > 1 ? { icon: '🗑', label: 'Remove layer', hint: 'its tracks become "always on"', danger: true, action: () => editAdaptive('Remove layer', (a, p) => { a.layers = a.layers.filter(x => x.id !== l.id); for (const t of p.tracks) if (t.layer === l.id) t.layer = null; }) } : null,
    ]);
  }

  function playLoop() {
    const t = svc.transport, p = st();
    if (t.playing) { t.stop(); return; }
    if (p.loop.end > p.loop.start && !p.loop.on) app.edit('Loop on', q => { q.loop.on = true; }, 'loop');
    t.play(p.loop.end > p.loop.start ? p.loop.start * 60 / p.bpm : undefined).then(() => applyBlend());
  }

  const tool = (icon, title, desc, fn, extra) => h('button', { class: 'tool-card', onclick: fn }, h('span', { class: 'tc-ico' }, icon), h('strong', {}, title), h('small', {}, desc), extra || null);
  function toolsCard() {
    return h('div', { class: 'card' },
      h('h3', {}, '🧰 Game audio tools'),
      h('div', { class: 'tool-grid' },
        tool('📦', 'Stems', 'Each track (or group bus) as its own WAV, all the same length, in one zip.', () => svc.openExport({ what: 'stems' })),
        tool('🗂️', 'Batch export regions', 'Every marker region (and the loop) as separate files: a set of jingles in one go.', () => svc.openExport({ what: 'regions' })),
        tool('🎲', 'Variation generator', 'Make several slightly different copies of a sound effect so repeats don\'t get boring.', () => openVariations()),
        tool('🌲', 'Ambience builder', 'A looping background bed plus random birds, drips or thunder at the density you choose.', () => openAmbience()),
        tool('📱', 'Phone speaker check', 'Hear your mix the way a small phone speaker plays it.', () => togglePhone(), h('span', { class: 'tc-state', id: 'phoneState' }, engine.phoneSpeaker ? 'On' : 'Off')),
        tool('🔊', 'Import from Sound Lab', 'Pick a Sound Lab .json sound effect. Sounds sent from Sound Lab arrive automatically.', () => importSoundLab()),
        tool('🎯', 'Tuner', 'Tune a guitar, ukulele or your voice with the microphone.', () => openTuner()),
        tool('📊', 'Spectrum & scope', 'See the frequencies and waveform of the master or any track.', () => openScope()),
        tool('🧊', 'CPU & freeze', 'See what\'s using the most power and freeze heavy tracks to audio.', () => openLoad()),
        tool('🎓', 'Tutorial', 'Step by step: beat → bassline → record → mix → export a loop.', () => svc.startTutorial && svc.startTutorial())));
  }

  async function importSoundLab() {
    const files = await pickFiles({ accept: '.json,application/json', multiple: true });
    for (const f of files || []) {
      try { const rec = await importAssetFile(f); toast(`Imported "${rec.name}" into the Library`, { type: 'ok', action: { label: 'Show', fn: () => svc.showView('library') } }); }
      catch (e) { toast(e.message || String(e), { type: 'warn', ms: 6000 }); }
    }
  }

  function togglePhone() {
    engine.init().then(() => {
      engine.setPhoneSpeaker(!engine.phoneSpeaker);
      toast(engine.phoneSpeaker ? '📱 Phone speaker check on: bass and sparkle drop away like on a phone. Monitoring only, exports are not affected.' : 'Phone speaker check off', { ms: 3500 });
      svc.updatePhoneButtons && svc.updatePhoneButtons();
    });
  }

  function render() { body.replaceChildren(layersCard(), toolsCard()); applyBlend(); }

  app.on('project', d => { if (el.isConnected && !(d && d.live)) render(); });
  svc.transport.on(() => { if (el.isConnected) { const b = body.querySelector('.layer-preview .btn.small'); if (b) b.textContent = svc.transport.playing ? '■ Stop' : '▶ Play loop'; } });

  return {
    id: 'game', el,
    show() { render(); },
    hide() { if (engine.graph) engine.graph.clearLayerGains(); },
  };
}
