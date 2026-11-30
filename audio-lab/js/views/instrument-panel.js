// Instrument panel: presets (built-in + yours), beginner macro knobs, Advanced controls for every setting,
// save as your own preset, change instrument type.

import { h, sheet, toast, promptSheet, menuSheet } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { db } from '../storage/db.js';
import { samples } from '../storage/samples.js';
import { KINDS, MACROS, builtInPresets, instrumentFromPreset, effectiveParams, deepMerge } from '../instruments/index.js';
import { noteName } from '../util/music.js';
import { uid } from '../util/format.js';

export async function userPresets(kind) {
  try { return (await db.getAll('presets')).filter(p => !kind || p.kind === kind).sort((a, b) => a.name.localeCompare(b.name)); }
  catch (e) { return []; }
}

const getPath = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setPath(o, path, v) { const ks = path.split('.'); let x = o; for (let i = 0; i < ks.length - 1; i++) x = x[ks[i]] = x[ks[i]] && typeof x[ks[i]] === 'object' ? x[ks[i]] : {}; x[ks[ks.length - 1]] = v; }

const WAVES = [['sine', 'Sine'], ['triangle', 'Triangle'], ['saw', 'Saw'], ['square', 'Square'], ['pulse', 'Pulse (chiptune)'], ['noise', 'Noise']];
const ENV = (pre, label) => [
  { group: label },
  [pre + '.a', 'Attack', 'log', 0.001, 4, 's'], [pre + '.d', 'Decay', 'log', 0.01, 6, 's'], [pre + '.s', 'Sustain', 'lin', 0, 1, '%'], [pre + '.r', 'Release', 'log', 0.005, 8, 's'],
];
const SCHEMA = {
  synth: [
    { group: 'Oscillator 1' }, ['osc1.wave', 'Wave', 'select', WAVES], ['osc1.octave', 'Octave', 'int', -2, 2], ['osc1.detune', 'Detune', 'lin', -50, 50, 'c'], ['osc1.pw', 'Pulse width', 'lin', 0.05, 0.95, '%'],
    { group: 'Oscillator 2' }, ['osc2.wave', 'Wave', 'select', WAVES], ['osc2.octave', 'Octave', 'int', -2, 2], ['osc2.detune', 'Detune', 'lin', -50, 50, 'c'], ['osc2.pw', 'Pulse width', 'lin', 0.05, 0.95, '%'],
    ['mix', 'Mix (1 ↔ 2)', 'lin', 0, 1, '%'],
    { group: 'Filter' }, ['filter.type', 'Type', 'select', [['lowpass', 'Low-pass'], ['highpass', 'High-pass'], ['bandpass', 'Band-pass']]],
    ['filter.cutoff', 'Cutoff', 'log', 30, 20000, 'Hz'], ['filter.q', 'Resonance', 'log', 0.3, 25, ''], ['filter.env', 'Envelope amount', 'lin', -4, 6, 'oct'], ['filter.keytrack', 'Key tracking', 'lin', 0, 1, '%'],
    ...ENV('ampEnv', 'Volume envelope'), ...ENV('filtEnv', 'Filter envelope'),
    { group: 'LFO (wobble)' }, ['lfo.target', 'Target', 'select', [['off', 'Off'], ['pitch', 'Pitch (vibrato)'], ['filter', 'Filter (wah)'], ['amp', 'Volume (tremolo)']]],
    ['lfo.wave', 'Shape', 'select', [['sine', 'Sine'], ['triangle', 'Triangle'], ['square', 'Square'], ['sawtooth', 'Saw']]], ['lfo.rate', 'Rate', 'log', 0.05, 20, 'Hz'], ['lfo.depth', 'Depth', 'lin', 0, 1, '%'],
    { group: 'Playing' }, ['mode', 'Mode', 'select', [['poly', 'Poly (chords)'], ['mono', 'Mono (one note)'], ['legato', 'Legato (smooth slides)']]],
    ['voices', 'Voices', 'int', 1, 16], ['glide', 'Glide', 'log', 0, 1, 's'],
    { group: 'Chiptune' }, ['crush.bits', 'Bitcrush (0 = off)', 'int', 0, 15], ['crush.rate', 'Sample-rate reduce', 'int', 1, 16],
    ['gain', 'Volume', 'lin', 0, 1, '%'],
  ],
  drums: [
    ['style', 'Kit style', 'select', [['analog', 'Electronic'], ['acoustic', 'Rock'], ['8bit', '8-bit'], ['orch', 'Orchestral']]],
    ['crush.bits', 'Bitcrush (0 = off)', 'int', 0, 15], ['crush.rate', 'Sample-rate reduce', 'int', 1, 16], ['gain', 'Volume', 'lin', 0, 1.5, '%'],
  ],
  fm: [
    { group: 'Carrier (the note you hear)' }, ['carrier.wave', 'Wave', 'select', [['sine', 'Sine'], ['triangle', 'Triangle']]], ['carrier.ratio', 'Ratio', 'log', 0.25, 8, 'x'], ['carrier.detune', 'Detune', 'lin', -50, 50, 'c'],
    { group: 'Modulator (adds the overtones)' }, ['mod.wave', 'Wave', 'select', [['sine', 'Sine'], ['triangle', 'Triangle'], ['square', 'Square'], ['saw', 'Saw']]],
    ['mod.ratio', 'Ratio (whole numbers = musical, in-between = bell/metal)', 'log', 0.125, 16, 'x'], ['mod.fixed', 'Fixed frequency (0 = follow the note)', 'lin', 0, 2000, 'Hz'],
    ['index', 'Depth (brightness)', 'lin', 0, 20, ''], ['velIndex', 'Harder playing = brighter', 'lin', 0, 1, '%'],
    ...ENV('indexEnv', 'Depth envelope'), ...ENV('ampEnv', 'Volume envelope'),
    { group: 'Tone & playing' }, ['tone', 'Tone filter', 'log', 300, 20000, 'Hz'], ['vibrato.rate', 'Vibrato speed', 'log', 0.1, 12, 'Hz'], ['vibrato.depth', 'Vibrato depth', 'lin', 0, 60, 'c'],
    ['mode', 'Mode', 'select', [['poly', 'Poly (chords)'], ['mono', 'Mono (one note)']]], ['voices', 'Voices', 'int', 1, 16], ['gain', 'Volume', 'lin', 0, 1, '%'],
  ],
  sampler: [
    ['mode', 'Mode', 'select', [['sustain', 'Sustain (hold to play)'], ['oneshot', 'One-shot (always plays to the end)']]],
    ['tune', 'Tune', 'int', -24, 24], ['cutoff', 'Brightness filter', 'log', 60, 20000, 'Hz'],
    ...ENV('ampEnv', 'Volume envelope'),
    { group: 'Loop' }, ['loop.on', 'Loop while held', 'bool'], ['loop.start', 'Loop start', 'lin', 0, 10, 's'], ['loop.end', 'Loop end (0 = end)', 'lin', 0, 10, 's'],
    ['voices', 'Voices', 'int', 1, 24], ['gain', 'Volume', 'lin', 0, 1.5, '%'],
  ],
};

/** Open the panel for an instrument track. */
export function openInstrumentPanel(trackId) {
  const track = () => app.track(trackId);
  if (!track() || track().type !== 'instrument') return;
  const body = h('div', { class: 'inst-panel' });
  let tab = 'sound';
  const s = sheet({ title: track().name, wide: true, body });
  const live = (label, fn) => { app.begin(label); app.live(p => { const t = p.tracks.find(x => x.id === trackId); if (t) fn(t.instrument); }, 'inst'); };
  const end = () => app.end('inst');

  async function render() {
    const t = track(); if (!t) { s.close(); return; }
    const inst = t.instrument, kind = inst.kind;
    const tabs = h('div', { class: 'seg' }, [['sound', '🎛 Sound'], ['presets', '📚 Presets']].map(([v, l]) =>
      h('button', { class: 'seg-btn' + (tab === v ? ' on' : ''), onclick: () => { tab = v; render(); } }, l)));
    const head = h('div', { class: 'inst-head' },
      h('div', {}, h('div', { class: 'inst-kind dim small' }, KINDS[kind].icon + ' ' + KINDS[kind].label), h('div', { class: 'inst-name' }, inst.preset || 'Custom')),
      tabs);
    body.replaceChildren(head, tab === 'sound' ? soundTab(inst, kind) : await presetsTab(inst, kind));
  }

  function soundTab(inst, kind) {
    const wrap = h('div', {});
    const macros = h('div', { class: 'macros' }, MACROS[kind].map(m => {
      const v = inst.macros && inst.macros[m.id] != null ? inst.macros[m.id] : 0.5;
      const inp = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: v, class: 'macro-range', 'aria-label': m.label });
      inp.addEventListener('input', () => live('Macro ' + m.label, i => { i.macros = { ...(i.macros || {}), [m.id]: +inp.value }; }));
      inp.addEventListener('change', end);
      inp.addEventListener('dblclick', () => { inp.value = 0.5; live('Macro ' + m.label, i => { i.macros = { ...(i.macros || {}), [m.id]: 0.5 }; }); end(); });
      return h('label', { class: 'macro' }, h('span', { class: 'macro-lbl' }, m.label), inp, h('span', { class: 'macro-hint dim' }, m.hint));
    }));
    wrap.append(h('p', { class: 'small' }, 'Start with these simple knobs. The middle is the preset\'s own sound; double-tap a knob to reset it.'), macros);
    const advOn = svc.settings.mode === 'advanced' || svc.settings.instAdvanced;
    const advBtn = h('button', { class: 'chip' + (advOn ? ' on' : ''), onclick: () => { svc.settings.instAdvanced = !advOn; svc.saveSettings(); render(); } }, advOn ? '▾ Advanced' : '▸ Advanced (every setting)');
    wrap.append(h('div', { class: 'btn-row left' }, advBtn,
      h('button', { class: 'chip', onclick: () => savePreset() }, '💾 Save as my preset'),
      h('button', { class: 'chip', onclick: () => changeKind() }, '🔁 Change instrument')));
    if (advOn) {
      if (kind === 'sampler') wrap.append(zonesEditor(inst));
      wrap.append(advanced(inst, kind));
      if (kind === 'drums') wrap.append(h('p', { class: 'small dim' }, 'Per-pad tune, length, tone, level, pan and sample swap: long-press a pad name in the drum grid.'));
    }
    return wrap;
  }

  function advanced(inst, kind) {
    const eff = deepMerge(KINDS[kind].defaults, inst.params || {});
    const out = h('div', { class: 'adv' });
    let box = out;
    for (const item of SCHEMA[kind]) {
      if (!Array.isArray(item)) { box = h('div', { class: 'adv-group' }, h('h4', {}, item.group)); out.append(box); continue; }
      const [path, label, type, a, b, unit] = item;
      const val = getPath(eff, path);
      let ctl, show;
      if (type === 'select') {
        ctl = h('select', { class: 'field compact', 'aria-label': label }, a.map(([v, l]) => h('option', { value: v }, l)));
        ctl.value = val;
        ctl.onchange = () => { live(label, i => { setPath(i.params = i.params || {}, path, ctl.value); }); end(); };
      } else if (type === 'bool') {
        ctl = h('input', { type: 'checkbox', checked: !!val, 'aria-label': label });
        ctl.onchange = () => { live(label, i => { setPath(i.params = i.params || {}, path, ctl.checked); }); end(); };
      } else {
        const isLog = type === 'log', lo = isLog ? Math.max(a, 0.0005) : a;
        const toPos = v => isLog ? Math.log(Math.max(v, lo) / lo) / Math.log(b / lo) : (v - a) / (b - a);
        const fromPos = q => type === 'int' ? Math.round(a + q * (b - a)) : isLog ? lo * Math.pow(b / lo, q) : a + q * (b - a);
        const fmt = v => unit === '%' ? Math.round((v - (a < 0 ? 0 : 0)) * 100) + '%' : unit === 's' ? (v < 1 ? Math.round(v * 1000) + ' ms' : v.toFixed(2) + ' s')
          : unit === 'Hz' ? (v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : Math.round(v) + ' Hz') : unit === 'c' ? Math.round(v) + ' cents' : unit === 'oct' ? (+v).toFixed(1) + ' oct' : String(type === 'int' ? v : (+v).toFixed(2));
        show = h('span', { class: 'val small' }, fmt(val));
        ctl = h('input', { type: 'range', min: 0, max: 1, step: type === 'int' ? 1 / (b - a) : 0.001, value: toPos(val), 'aria-label': label });
        ctl.addEventListener('input', () => { const v = fromPos(+ctl.value); show.textContent = fmt(v); live(label, i => { setPath(i.params = i.params || {}, path, v); }); });
        ctl.addEventListener('change', end);
      }
      box.append(h('div', { class: 'row' }, h('label', {}, label), ctl, show || ''));
    }
    return out;
  }

  function zonesEditor(inst) {
    const zones = (inst.params && inst.params.zones) || [];
    const list = h('div', { class: 'zones' });
    const sampleOpts = () => samples.all().sort((a, b) => a.name.localeCompare(b.name)).map(sm => h('option', { value: sm.id }, sm.name));
    zones.forEach((z, zi) => {
      const sel = h('select', { class: 'field compact' }, h('option', { value: '' }, '(choose a sound)'), ...sampleOpts());
      sel.value = z.sampleId || '';
      sel.onchange = () => { live('Sampler sound', i => { i.params.zones[zi].sampleId = sel.value || null; }); end(); };
      const num = (key, label) => {
        const inp = h('input', { class: 'field compact num', type: 'number', min: 0, max: 127, value: z[key], 'aria-label': label });
        inp.onchange = () => { live('Sampler zone', i => { i.params.zones[zi][key] = Math.max(0, Math.min(127, +inp.value || 0)); }); end(); render(); };
        return h('label', { class: 'small' }, label + ' ', inp, h('span', { class: 'dim' }, ' ' + noteName(z[key])));
      };
      list.append(h('div', { class: 'zone' }, sel, num('root', 'Root'), num('lo', 'From'), num('hi', 'To'),
        h('button', { class: 'mini-btn', 'aria-label': 'Remove zone', onclick: () => { live('Remove zone', i => { i.params.zones.splice(zi, 1); }); end(); render(); } }, '✕')));
    });
    return h('div', { class: 'adv-group' }, h('h4', {}, 'Sounds (key zones)'),
      h('p', { class: 'small dim' }, 'Each sound plays across its key range, pitched from its root note. Use several for a multi-sample instrument.'),
      list, h('button', { class: 'chip', onclick: () => { live('Add zone', i => { i.params = i.params || {}; i.params.zones = (i.params.zones || []).concat([{ sampleId: null, root: 60, lo: 0, hi: 127 }]); }); end(); render(); } }, '＋ Add a sound'));
  }

  async function presetsTab(inst, kind) {
    const mine = await userPresets(kind);
    const all = builtInPresets()[kind] || [];
    const cats = {};
    for (const p of all) (cats[p.category] = cats[p.category] || []).push(p);
    if (mine.length) cats['My presets'] = mine;
    const wrap = h('div', { class: 'preset-list' });
    for (const [cat, list] of Object.entries(cats)) {
      wrap.append(h('h4', {}, cat), h('div', { class: 'preset-grid' }, list.map(p => h('button', {
        class: 'preset' + (inst.preset === p.name ? ' on' : ''),
        onclick: () => applyPreset(p),
        oncontextmenu: e => { if (!p.builtIn) { e.preventDefault(); presetMenu(p); } },
      }, p.name, !p.builtIn ? h('small', { class: 'dim' }, ' ⋯') : null))));
    }
    return wrap;
  }

  function applyPreset(p) {
    app.edit('Preset ' + p.name, q => {
      const t = q.tracks.find(x => x.id === trackId);
      const fresh = instrumentFromPreset(p);
      if (t.instrument.kind === 'drums' && p.kind === 'drums') { t.instrument.params = fresh.params; t.instrument.preset = fresh.preset; t.instrument.macros = {}; }
      else t.instrument = fresh;
    }, 'inst');
    toast(`Loaded "${p.name}"`, { ms: 1200 });
    render();
  }
  function presetMenu(p) {
    menuSheet(p.name, [
      { icon: '✓', label: 'Use this preset', action: () => applyPreset(p) },
      { icon: '🗑', label: 'Delete my preset', danger: true, action: async () => { await db.delete('presets', p.id); render(); } },
    ]);
  }
  async function savePreset() {
    const t = track();
    const name = await promptSheet({ title: 'Save preset', label: 'Name', value: (t.instrument.preset || 'My sound') + ' (mine)' });
    if (!name) return;
    try {
      // bake the macros into the saved params so the preset sounds exactly like now
      const params = t.instrument.kind === 'drums' ? JSON.parse(JSON.stringify(t.instrument.params)) : effectiveParams(t.instrument);
      await db.put('presets', { id: uid(), kind: t.instrument.kind, name, category: 'My presets', params, created: Date.now() });
      app.edit('Rename preset', q => { const x = q.tracks.find(y => y.id === trackId); x.instrument.preset = name; if (x.instrument.kind !== 'drums') { x.instrument.params = params; x.instrument.macros = {}; } }, 'inst');
      toast('Preset saved', { type: 'ok' });
      render();
    } catch (e) { toast(e.message || 'Could not save', { type: 'error' }); }
  }
  function changeKind() {
    menuSheet('Change instrument', Object.entries(KINDS).map(([k, info]) => ({
      icon: info.icon, label: info.label, hint: k === 'drums' ? 'Step patterns; note clips become empty' : null,
      action: () => {
        const p = (builtInPresets()[k] || [])[0];
        if (!p) return;
        app.edit('Change instrument', q => {
          const t = q.tracks.find(x => x.id === trackId);
          t.instrument = instrumentFromPreset(p);
          // clips must match the instrument type
          t.clips = t.clips.map(c => k === 'drums'
            ? { id: c.id, kind: 'pattern', pattern: 'A', start: c.start, length: c.length }
            : (c.kind === 'pattern' ? { id: c.id, kind: 'notes', start: c.start, length: c.length, offset: 0, loop: true, contentLength: c.length, notes: [] } : c));
        }, 'arrange');
        tab = 'presets'; render();
      },
    })));
  }
  render();
  return s;
}
