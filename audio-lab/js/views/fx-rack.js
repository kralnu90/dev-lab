// FX rack for a track, bus or the master: insert effects (add, bypass, reorder, remove, edit with presets),
// "Make it sound like…" chains, sends to the Reverb/Delay buses, output routing, and automation.

import { h, sheet, toast, menuSheet, promptSheet } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { FX, SOUNDS_LIKE, newFx } from '../engine/effects.js';
import { openAutomation } from './automation.js';
import { uid, fmtDb } from '../util/format.js';

/** Find a mixer "owner" (track, bus or master) in a project. */
export function ownerIn(p, id) {
  if (id === 'master') return p.master;
  return p.tracks.find(t => t.id === id) || (p.buses || []).find(b => b.id === id) || null;
}
export const ownerName = (p, id) => id === 'master' ? 'Master' : (ownerIn(p, id) || {}).name || '?';

export const RETURN_BUSES = [
  { id: 'bus-reverb', name: 'Reverb', fx: () => [newFx('reverb', { mix: 1, space: 'hall' })], color: '#4fb3ff' },
  { id: 'bus-delay', name: 'Delay', fx: () => [newFx('delay', { mix: 1 })], color: '#c38bff' },
];
/** Make sure a return bus exists (inside an edit). */
export function ensureBus(p, id) {
  let b = (p.buses || []).find(x => x.id === id);
  if (b) return b;
  const def = RETURN_BUSES.find(x => x.id === id);
  b = { id, name: def ? def.name : 'Bus', color: def ? def.color : '#9be15d', volumeDb: 0, pan: 0, mute: false, solo: false, fx: def ? def.fx() : [], automation: [] };
  (p.buses = p.buses || []).push(b);
  return b;
}

const fmtVal = (sp, v) => {
  if (sp.type === 'select') return (sp.options.find(o => o[0] === v) || [v, v])[1];
  if (sp.type === 'bool') return v ? 'On' : 'Off';
  if (sp.unit === '%') return Math.round(v * 100) + '%';
  if (sp.unit === 'Hz') return v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : Math.round(v) + ' Hz';
  if (sp.unit === 's') return v < 1 ? Math.round(v * 1000) + ' ms' : v.toFixed(2) + ' s';
  if (sp.unit === 'dB') return (v > 0 ? '+' : '') + (+v).toFixed(1) + ' dB';
  if (sp.unit === ':1') return (+v).toFixed(1) + ':1';
  return String(sp.type === 'int' ? Math.round(v) : (+v).toFixed(2));
};

export function openFxRack(ownerId) {
  const p0 = app.project;
  if (!ownerIn(p0, ownerId)) return;
  const body = h('div', { class: 'fx-rack' });
  const s = sheet({ title: 'Effects: ' + ownerName(p0, ownerId), wide: true, body });
  const edit = (label, fn, kind = 'mix') => app.edit(label, p => fn(ownerIn(p, ownerId), p), kind);
  const isTrack = () => app.project.tracks.some(t => t.id === ownerId);

  function render() {
    const o = ownerIn(app.project, ownerId);
    if (!o) { s.close(); return; }
    const fx = o.fx || [];
    const list = h('div', { class: 'fx-list' }, fx.length ? fx.map((f, i) => h('div', { class: 'fx-item' + (f.on === false ? ' off' : '') },
      h('button', { class: 'fx-power' + (f.on === false ? '' : ' on'), title: f.on === false ? 'Turn on' : 'Bypass (turn off)', 'aria-label': 'Bypass', onclick: () => { edit('Bypass effect', x => { x.fx[i].on = x.fx[i].on === false; }); render(); } }, '⏻'),
      h('button', { class: 'fx-name', onclick: () => openFxEditor(ownerId, f.id, render) }, h('span', {}, FX[f.type].icon + ' ' + (f.name || FX[f.type].label)), h('small', { class: 'dim' }, summary(f))),
      h('button', { class: 'mini-btn', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { edit('Reorder effects', x => { const [m] = x.fx.splice(i, 1); x.fx.splice(i - 1, 0, m); }); render(); } }, '↑'),
      h('button', { class: 'mini-btn', 'aria-label': 'Remove', onclick: () => { edit('Remove effect', x => { x.fx.splice(i, 1); }); render(); } }, '✕'))) : h('p', { class: 'dim small' }, 'No effects yet. Effects run from top to bottom.'));
    const kids = [
      list,
      h('div', { class: 'btn-row left' },
        h('button', { class: 'btn', onclick: () => addMenu() }, '＋ Add effect'),
        h('button', { class: 'btn ghost', onclick: () => soundsLikeMenu() }, '✨ Make it sound like…'),
        h('button', { class: 'btn ghost', onclick: () => openAutomation(ownerId) }, '📈 Automation')),
    ];
    if (isTrack()) {
      const sends = o.sends || {};
      kids.push(h('h3', {}, 'Sends'), h('p', { class: 'small' }, 'Send some of this track to a shared Reverb or Delay. Using one shared reverb for many tracks sounds more natural and saves battery compared with a reverb on every track.'));
      for (const rb of RETURN_BUSES) {
        const val = sends[rb.id] || 0;
        const out = h('span', { class: 'val small' }, Math.round(val * 100) + '%');
        const inp = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: val, 'aria-label': rb.name + ' send' });
        inp.addEventListener('input', () => { out.textContent = Math.round(inp.value * 100) + '%'; app.begin(rb.name + ' send'); app.live(p => { ensureBus(p, rb.id); const t = ownerIn(p, ownerId); t.sends = { ...(t.sends || {}), [rb.id]: +inp.value }; }, 'mix'); });
        inp.addEventListener('change', () => app.end('mix'));
        kids.push(h('div', { class: 'row' }, h('label', {}, rb.name + ' send'), inp, out));
      }
      const outSel = h('select', { class: 'field compact', 'aria-label': 'Output' }, h('option', { value: 'master' }, 'Master'),
        ...(app.project.buses || []).map(b => h('option', { value: b.id }, b.name + ' bus')));
      outSel.value = o.output || 'master';
      outSel.onchange = () => edit('Track output', x => { x.output = outSel.value; }, 'arrange');
      kids.push(h('div', { class: 'row' }, h('label', {}, 'Output', h('small', { class: 'dim block' }, 'Route into a group bus to control several tracks together')), outSel),
        h('button', { class: 'chip', onclick: async () => { const n = await promptSheet({ title: 'New group bus', value: 'Group' }); if (!n) return; const id = 'bus-' + uid().slice(0, 8); app.edit('New bus', p => { (p.buses = p.buses || []).push({ id, name: n, color: '#9be15d', volumeDb: 0, pan: 0, mute: false, solo: false, fx: [], automation: [] }); ownerIn(p, ownerId).output = id; }, 'arrange'); render(); } }, '＋ New group bus'));
    }
    body.replaceChildren(...kids);
  }

  function addMenu() {
    menuSheet('Add an effect', Object.entries(FX).map(([type, def]) => ({
      icon: def.icon, label: def.label, hint: def.desc,
      action: () => { const f = newFx(type); edit('Add ' + def.label, o => { o.fx = (o.fx || []).concat([f]); }); render(); openFxEditor(ownerId, f.id, render); },
    })));
  }
  function soundsLikeMenu() {
    menuSheet('Make it sound like…', SOUNDS_LIKE.map(sl => ({
      icon: sl.icon, label: sl.name, hint: sl.chain.map(([t]) => FX[t].label).join(' → '),
      action: () => { edit('Sound like ' + sl.name, o => { o.fx = (o.fx || []).concat(sl.chain.map(([t, prm]) => ({ ...newFx(t, prm), name: `${FX[t].label} (${sl.name})` }))); }); render(); toast(`Added "${sl.name}". Tap any effect to tweak it.`); },
    })));
  }
  render();
  return s;
}

function summary(f) {
  const def = FX[f.type], p = { ...def.defaults, ...f.params };
  return def.params.filter(x => x.beginner).slice(0, 3).map(x => fmtVal(x, p[x.id])).join(' · ');
}

/** Edit one effect: presets, beginner or all params, bypass, live meter for the compressor. */
export function openFxEditor(ownerId, fxId, onChange) {
  const body = h('div', { class: 'fx-editor' });
  const find = p => (ownerIn(p, ownerId).fx || []).find(f => f.id === fxId);
  const f0 = find(app.project); if (!f0) return;
  const def = FX[f0.type];
  let showAll = svc.settings.mode === 'advanced';
  let meterTimer = null;
  const s = sheet({ title: def.icon + ' ' + def.label, wide: true, body, onClose: () => { clearInterval(meterTimer); onChange && onChange(); } });
  function render() {
    const f = find(app.project); if (!f) { s.close(); return; }
    const p = { ...def.defaults, ...f.params };
    const unit = engine.graph && engine.graph.fxUnit(ownerId, fxId);
    const params = def.params.filter(x => showAll || x.beginner);
    const ctl = sp => {
      const v = p[sp.id];
      if (sp.type === 'select') { const sel = h('select', { class: 'field compact', 'aria-label': sp.label }, sp.options.map(([k, l]) => h('option', { value: k }, l))); sel.value = v; sel.onchange = () => app.edit(sp.label, q => { find(q).params[sp.id] = sel.value; }, 'mix'); return h('div', { class: 'row' }, h('label', {}, sp.label), sel); }
      if (sp.type === 'bool') { const c = h('input', { type: 'checkbox', checked: !!v, 'aria-label': sp.label }); c.onchange = () => app.edit(sp.label, q => { find(q).params[sp.id] = c.checked; }, 'mix'); return h('div', { class: 'row' }, h('label', {}, sp.label), c); }
      const isLog = sp.type === 'log', lo = sp.min, hi = sp.max;
      const toPos = x => isLog ? Math.log(x / lo) / Math.log(hi / lo) : (x - lo) / (hi - lo);
      const fromPos = q => { const x = isLog ? lo * Math.pow(hi / lo, q) : lo + q * (hi - lo); return sp.type === 'int' ? Math.round(x) : x; };
      const out = h('span', { class: 'val small' }, fmtVal(sp, v));
      const r = h('input', { type: 'range', min: 0, max: 1, step: 0.001, value: toPos(v), 'aria-label': sp.label });
      r.addEventListener('input', () => { const x = fromPos(+r.value); out.textContent = fmtVal(sp, x); app.begin(sp.label); app.live(q => { find(q).params[sp.id] = x; }, 'mix'); });
      r.addEventListener('change', () => app.end('mix'));
      r.addEventListener('dblclick', () => { app.edit(sp.label, q => { find(q).params[sp.id] = def.defaults[sp.id]; }, 'mix'); render(); });
      return h('div', { class: 'row' }, h('label', {}, sp.label, sp.auto ? h('small', { class: 'dim' }, ' · can automate') : null), r, out);
    };
    const isGate = f.type === 'gate', grScale = isGate ? 60 : 20;
    const gr = def.label === 'Compressor' || isGate ? h('div', { class: 'gr-row' }, h('span', { class: 'small' }, isGate ? 'Closed by' : 'Squashing'), h('div', { class: 'gr-bar' }, h('div', { class: 'gr-bar-fill' })), h('span', { class: 'small val gr-val' }, '0 dB')) : null;
    body.replaceChildren(...[
      h('p', { class: 'small' }, def.desc),
      unit && unit.unsupported ? h('p', { class: 'warn small' }, 'This browser cannot run this effect (it needs AudioWorklet), so it is bypassed.') : null,
      h('div', { class: 'btn-row left' },
        h('button', { class: 'chip' + (f.on === false ? '' : ' on'), onclick: () => { app.edit('Bypass effect', q => { find(q).on = find(q).on === false; }, 'mix'); render(); } }, f.on === false ? '⏻ Off (bypassed)' : '⏻ On'),
        ...Object.keys(def.presets).map(name => h('button', { class: 'chip', onclick: () => { app.edit('Effect preset ' + name, q => { find(q).params = { ...def.defaults, ...def.presets[name] }; }, 'mix'); render(); } }, name))),
      gr,
      ...params.map(ctl),
      h('div', { class: 'btn-row left' },
        h('button', { class: 'chip', onclick: () => { showAll = !showAll; render(); } }, showAll ? '▾ Fewer settings' : '▸ All settings'),
        h('button', { class: 'chip', onclick: () => { s.close(); openAutomation(ownerId); } }, '📈 Automate a setting')),
      h('p', { class: 'small dim' }, 'Double-tap a slider to reset it.'),
    ].filter(Boolean));
    clearInterval(meterTimer);
    if (gr) meterTimer = setInterval(() => {
      const u = engine.graph && engine.graph.fxUnit(ownerId, fxId);
      const red = u && u.reduction ? Math.abs(u.reduction()) : 0;
      const fill = body.querySelector('.gr-bar-fill'), val = body.querySelector('.gr-val');
      if (fill) fill.style.width = Math.min(100, red / grScale * 100) + '%';
      if (val) val.textContent = '−' + red.toFixed(1) + ' dB';
    }, 80);
  }
  render();
  return s;
}

export { fmtDb };
