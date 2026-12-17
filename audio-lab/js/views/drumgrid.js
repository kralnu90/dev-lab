// Drum machine step grid: pads × steps (16/32/64). Tap cells to toggle; Velocity and Chance modes set
// per-step velocity and probability. Patterns A–D, swing, per-pad sound settings and sample swap.

import { h, sheet, menuSheet, toast } from '../ui.js';
import { DRUM_PADS, emptyPattern } from '../engine/notes.js';
import { samples } from '../storage/samples.js';

const VEL_STEPS = [0.35, 0.6, 0.85, 1];
const PROB_STEPS = [1, 0.75, 0.5, 0.25];

/**
 * opts: { getTrack(), getClip(), edit(label, fn(track, clip)), audition(padIndex, vel), getStep() → current step index or null }
 */
const SHORT = { kick: 'Kick', snare: 'Snare', clap: 'Clap', hatC: 'Hat', hatO: 'Open', tomL: 'Tom L', tomH: 'Tom H', rim: 'Rim', cymbal: 'Cym' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createDrumGrid(opts) {
  let mode = 'toggle';
  const grid = h('div', { class: 'dg-grid' });
  const patBtns = h('div', { class: 'seg dg-pats' });
  const stepsSel = h('select', { class: 'field compact', 'aria-label': 'Steps' }, [16, 32, 64].map(n => h('option', { value: n }, n + ' steps')));
  const swing = h('input', { type: 'range', min: 0, max: 0.75, step: 0.01, 'aria-label': 'Swing' });
  const swingLbl = h('span', { class: 'small dim' });
  const modeSeg = h('div', { class: 'seg' }, [['toggle', 'On/off'], ['vel', 'Velocity'], ['prob', 'Chance']].map(([v, l]) =>
    h('button', { class: 'seg-btn' + (v === mode ? ' on' : ''), dataset: { mode: v }, onclick: e => { mode = v; modeSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('on', b.dataset.mode === v)); } }, l)));
  const el = h('div', { class: 'dg' },
    h('div', { class: 'dg-bar' },
      h('span', { class: 'small dim' }, 'Pattern'), patBtns, stepsSel,
      h('label', { class: 'dg-swing' }, h('span', { class: 'small' }, 'Swing'), swing, swingLbl),
      modeSeg,
      h('button', { class: 'chip', onclick: () => patMenu() }, '⋯ Pattern')),
    h('div', { class: 'dg-scroll' }, grid),
    h('div', { class: 'dg-help small dim' }, 'Tap a square to add a hit. Velocity mode: tap to change how hard. Chance mode: tap to make a hit sometimes skip. Tap a pad name to hear it; long-press it for its sound settings.'));

  stepsSel.onchange = () => opts.edit('Pattern length', (t, c) => {
    const pat = t.instrument.patterns[c.pattern], n = +stepsSel.value;
    for (const p of DRUM_PADS) { const row = pat.cells[p.id] || []; pat.cells[p.id] = Array.from({ length: n }, (_, i) => row[i % pat.steps] ? { ...row[i % pat.steps] } : null); }
    pat.steps = n;
    c.length = Math.max(c.length, n * (pat.stepLen || 0.25));
  });
  swing.addEventListener('input', () => { swingLbl.textContent = Math.round(swing.value * 100) + '%'; opts.begin('Swing'); opts.live(t => { t.instrument.swing = +swing.value; }); });
  swing.addEventListener('change', () => opts.end());

  function patMenu() {
    const t = opts.getTrack(), c = opts.getClip(); if (!t || !c) return;
    const names = Object.keys(t.instrument.patterns);
    menuSheet('Pattern ' + c.pattern, [
      { icon: '🧹', label: 'Clear this pattern', action: () => opts.edit('Clear pattern', (tt, cc) => { const n = tt.instrument.patterns[cc.pattern].steps; tt.instrument.patterns[cc.pattern] = emptyPattern(n); }) },
      ...names.filter(n => n !== c.pattern).map(n => ({ icon: '⧉', label: `Copy this pattern to ${n}`, action: () => opts.edit('Copy pattern', (tt, cc) => { tt.instrument.patterns[n] = JSON.parse(JSON.stringify(tt.instrument.patterns[cc.pattern])); }) })),
      { icon: '✨', label: 'Make unique (copy to a new pattern for this clip)', action: () => opts.edit('Make unique', (tt, cc) => {
        const all = Object.keys(tt.instrument.patterns);
        const next = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find(x => !all.includes(x));
        if (!next) return;
        tt.instrument.patterns[next] = JSON.parse(JSON.stringify(tt.instrument.patterns[cc.pattern]));
        cc.pattern = next;
      }) },
    ]);
  }

  function padSettings(pad) {
    const t = opts.getTrack(); if (!t) return;
    const cfg = Object.assign({ tune: 0, decay: 1, tone: 0.5, level: 1, pan: 0, sampleId: null }, (t.instrument.params.pads || {})[pad.id] || {});
    const row = (label, key, min, max, step, fmt) => {
      const out = h('span', { class: 'val small' }, fmt(cfg[key]));
      const inp = h('input', { type: 'range', min, max, step, value: cfg[key], 'aria-label': label });
      inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); opts.begin('Pad sound'); opts.live(tt => { const pp = (tt.instrument.params.pads = tt.instrument.params.pads || {}); pp[pad.id] = { ...cfg, ...(pp[pad.id] || {}), [key]: +inp.value }; }); });
      inp.addEventListener('change', () => { opts.end(); opts.audition(DRUM_PADS.indexOf(pad), 0.9); });
      return h('div', { class: 'row' }, h('label', {}, label), inp, out);
    };
    const smpSel = h('select', { class: 'field compact' }, h('option', { value: '' }, 'Built-in synth sound'),
      ...samples.all().sort((a, b) => a.name.localeCompare(b.name)).map(s => h('option', { value: s.id }, s.name)));
    smpSel.value = cfg.sampleId || '';
    smpSel.onchange = () => opts.edit('Pad sample', tt => { const pp = (tt.instrument.params.pads = tt.instrument.params.pads || {}); pp[pad.id] = { ...cfg, ...(pp[pad.id] || {}), sampleId: smpSel.value || null }; });
    sheet({
      title: pad.name + ' pad',
      body: [
        row('Tune', 'tune', -12, 12, 1, v => (v > 0 ? '+' : '') + v + ' st'),
        row('Length', 'decay', 0.2, 3, 0.05, v => '×' + (+v).toFixed(2)),
        row('Tone', 'tone', 0, 1, 0.01, v => Math.round(v * 100) + '%'),
        row('Level', 'level', 0, 1.5, 0.01, v => Math.round(v * 100) + '%'),
        row('Pan', 'pan', -1, 1, 0.05, v => Math.abs(v) < 0.03 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100)),
        h('div', { class: 'row' }, h('label', {}, 'Sound', h('small', { class: 'dim block' }, 'Swap the synth sound for any Library sample')), smpSel),
        h('div', { class: 'btn-row left' }, h('button', { class: 'btn ghost', onclick: () => opts.audition(DRUM_PADS.indexOf(pad), 0.9) }, '▶ Hear it')),
      ],
    });
  }

  function cellTap(pad, i) {
    opts.edit('Drum step', (t, c) => {
      const pat = t.instrument.patterns[c.pattern];
      const row = pat.cells[pad.id] || (pat.cells[pad.id] = new Array(pat.steps).fill(null));
      const cur = row[i];
      if (mode === 'toggle') row[i] = cur ? null : { v: 0.85, p: 1 };
      else if (mode === 'vel') { const k = cur ? (VEL_STEPS.indexOf(cur.v) + 1) % VEL_STEPS.length : 2; row[i] = { v: VEL_STEPS[k < 0 ? 0 : k], p: cur ? cur.p : 1 }; }
      else { const k = cur ? (PROB_STEPS.indexOf(cur.p ?? 1) + 1) % PROB_STEPS.length : 0; row[i] = { v: cur ? cur.v : 0.85, p: PROB_STEPS[k < 0 ? 0 : k] }; }
      if (row[i]) setTimeout(() => opts.audition(DRUM_PADS.indexOf(pad), row[i].v), 0);
    });
  }

  let cells = [];
  function render() {
    const t = opts.getTrack(), c = opts.getClip();
    if (!t || !c || c.kind !== 'pattern') { grid.replaceChildren(h('div', { class: 'dim pad' }, 'No pattern here yet. Tap ＋ New clip, or press record and play the pads.')); patBtns.replaceChildren(); return; }
    const pat = t.instrument.patterns[c.pattern];
    patBtns.replaceChildren(...Object.keys(t.instrument.patterns).map(n => h('button', {
      class: 'seg-btn' + (n === c.pattern ? ' on' : ''), title: `Play pattern ${n} in this clip`,
      onclick: () => opts.edit('Choose pattern', (tt, cc) => { cc.pattern = n; }),
    }, n)));
    stepsSel.value = String(pat.steps);
    swing.value = t.instrument.swing || 0; swingLbl.textContent = Math.round((t.instrument.swing || 0) * 100) + '%';
    // Phones: short pad names and narrower steps, so a 16-step bar fits without scrolling sideways.
    // Tablets: rows grow to fill the space (up to a comfortable size).
    const w = el.clientWidth || innerWidth, narrow = w < 640;
    grid.style.gridTemplateColumns = narrow ? `52px repeat(${pat.steps}, minmax(${pat.steps > 16 ? 18 : 14}px, 1fr))` : `92px repeat(${pat.steps}, minmax(26px, 1fr))`;
    grid.classList.toggle('narrow', narrow);
    const scrollEl = grid.parentElement;
    const room = scrollEl ? scrollEl.clientHeight - 12 : 0;
    grid.style.gridAutoRows = room > 0 ? `${Math.round(clamp((room - 3 * (DRUM_PADS.length - 1)) / DRUM_PADS.length, narrow ? 30 : 34, 64))}px` : '';
    cells = [];
    const kids = [];
    DRUM_PADS.forEach((pad, pi) => {
      const lbl = h('button', { class: 'dg-pad', title: pad.name, 'aria-label': pad.name, onclick: () => opts.audition(pi, 0.9) }, narrow ? (SHORT[pad.id] || pad.name) : pad.name);
      lbl.addEventListener('contextmenu', e => { e.preventDefault(); padSettings(pad); });
      let lp; lbl.addEventListener('pointerdown', () => { lp = setTimeout(() => { lbl._lp = true; padSettings(pad); }, 500); });
      lbl.addEventListener('pointerup', () => clearTimeout(lp)); lbl.addEventListener('pointerleave', () => clearTimeout(lp));
      lbl.addEventListener('click', e => { if (lbl._lp) { e.stopImmediatePropagation(); lbl._lp = false; } }, true);
      kids.push(lbl);
      const row = pat.cells[pad.id] || [];
      for (let i = 0; i < pat.steps; i++) {
        const cell = row[i];
        const b = h('button', { class: 'dg-cell' + (cell ? ' on' : '') + (Math.floor(i / 4) % 2 ? ' alt' : ''), 'aria-label': `${pad.name} step ${i + 1}`, 'aria-pressed': !!cell, onclick: () => cellTap(pad, i) },
          cell ? h('span', { class: 'dg-fill', style: { height: Math.round(cell.v * 100) + '%', opacity: 0.35 + 0.65 * (cell.p ?? 1) } }) : null,
          cell && (cell.p ?? 1) < 1 ? h('span', { class: 'dg-prob' }, Math.round(cell.p * 100) + '%') : null);
        cells.push({ b, i });
        kids.push(b);
      }
    });
    grid.replaceChildren(...kids);
  }

  let lastStep = -1;
  function frame() {
    const s = opts.getStep();
    if (s === lastStep) return;
    lastStep = s;
    for (const c of cells) c.b.classList.toggle('now', c.i === s);
  }

  return { el, render, frame };
}
