// Interactive tutorial: a small coach card that walks through the whole flow and ticks steps off by itself
// when it sees you do them: 4-bar beat → bassline with the chord helper → record a sample → mix → export a loop.
// Progress is remembered between visits.

import { h, toast } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { samples } from '../storage/samples.js';
import { builtInPresets, instrumentFromPreset } from '../instruments/index.js';
import { newTrack, newNoteClip } from '../storage/projects.js';
import * as T from '../engine/timeline.js';

const drumHits = (t, c) => { const pat = t.instrument.patterns && t.instrument.patterns[c.pattern]; if (!pat || !pat.cells) return 0; let n = 0; for (const row of Object.values(pat.cells)) for (const cell of row || []) if (cell && cell.v > 0) n++; return n; };

export const STEPS = [
  {
    id: 'beat', title: '1. Make a 4-bar beat',
    text: 'Open a drum track in Keys and tap squares in the grid: kicks on 1 and 3, snares on 2 and 4, hats in between. Press ▶ to hear it loop.',
    show: () => {
      const p = app.project;
      let t = p.tracks.find(x => x.type === 'instrument' && x.instrument.kind === 'drums');
      if (!t) {
        const preset = builtInPresets().drums[0]; if (!preset) return;
        const nt = newTrack(p, 'instrument', 'Drums', instrumentFromPreset(preset));
        nt.clips.push(newNoteClip(nt, 0, T.beatsPerBar(p) * 4));
        app.edit('Tutorial: drum track', q => { q.tracks.push(nt); if (!(q.loop.end > q.loop.start)) { q.loop.start = 0; q.loop.end = T.beatsPerBar(q) * 4; } q.loop.on = true; });
        t = nt;
      }
      app.selectTrack(t.id);
      svc.showView('keys');
    },
    done: () => app.project.tracks.some(t => t.type === 'instrument' && t.instrument.kind === 'drums' && t.clips.some(c => c.kind === 'pattern' && c.length >= T.beatsPerBar(app.project) * 4 - 1e-6 && drumHits(t, c) >= 4)),
  },
  {
    id: 'bass', title: '2. Add a bassline with the chord helper',
    text: 'Pick (or add) a bass track in Keys, tap 🎼 Chords, choose a progression like "Heroic" and tap ＋ Insert. Or play your own notes with scale lock on.',
    show: () => {
      const p = app.project;
      let t = p.tracks.find(x => x.type === 'instrument' && x.instrument.kind !== 'drums');
      if (!t) {
        const preset = builtInPresets().synth.find(x => x.category === 'Bass') || builtInPresets().synth[0]; if (!preset) return;
        const nt = newTrack(p, 'instrument', 'Bass', instrumentFromPreset(preset));
        app.edit('Tutorial: bass track', q => { q.tracks.push(nt); });
        t = nt;
      }
      app.selectTrack(t.id);
      try { const k = svc.settings.keys || {}; svc.settings.keys = { ...k, chords: true }; svc.saveSettings(); } catch (e) {}
      svc.showView('keys');
      svc.refreshView && svc.refreshView(); // Keys may already be open: redraw so the chord row appears
    },
    event: 'progression',
    done: () => app.project.tracks.some(t => t.type === 'instrument' && t.instrument.kind !== 'drums' && t.clips.reduce((n, c) => n + (c.notes ? c.notes.length : 0), 0) >= 4),
  },
  {
    id: 'record', title: '3. Record a sample',
    text: 'In Record, choose ⚡ Quick sample, press ●, make a sound (a clap, a "whoosh", a door), press ■ and save it. It lands in your Library.',
    show: () => svc.showView('record'),
    skippable: 'No microphone? Skip this step',
    done: st => samples.all().some(s => (s.origin === 'recording' || (s.licence && s.licence.licence === 'Own recording')) && s.created >= (st.started || 0)),
  },
  {
    id: 'mix', title: '4. Mix it',
    text: 'In the Mixer, drag a fader to balance the tracks, and tap FX on a track to add an effect (try Reverb or "Make it sound like…").',
    show: () => svc.showView('mixer'),
    event: 'mix',
  },
  {
    id: 'export', title: '5. Export a loop',
    text: 'Tap ⤓ Export, choose Mix → Loop region and export. You get a seamless WAV plus a JSON with the loop points for your game. 🎉',
    show: () => {
      const p = app.project;
      if (!(p.loop.end > p.loop.start)) app.edit('Tutorial: loop region', q => { q.loop.start = 0; q.loop.end = T.beatsPerBar(q) * 4; q.loop.on = true; }, 'loop');
      svc.settings.exportPrefs = { ...(svc.settings.exportPrefs || {}), what: 'mix', range: 'loop' }; svc.saveSettings();
      svc.openExport({ what: 'mix' });
    },
    event: 'export-loop',
  },
];

export function createTutorial() {
  const state = () => { svc.settings.tutorial = Object.assign({ active: false, step: 0, done: [], started: 0, finished: false }, svc.settings.tutorial || {}); return svc.settings.tutorial; };
  const save = () => svc.saveSettings();
  let card = null;

  function mark(id) {
    const st = state();
    if (!st.active || st.done.includes(id)) return;
    const cur = STEPS[st.step];
    if (!cur || cur.id !== id) return; // only the current step counts, so it teaches in order
    st.done.push(id);
    st.step = STEPS.findIndex(x => !st.done.includes(x.id));
    if (st.step < 0) { st.step = STEPS.length; st.finished = true; }
    save();
    toast(st.finished ? '🎓 Tutorial complete! You made a beat, a bassline, a sample, a mix and a game-ready loop.' : `✓ ${cur.title.replace(/^\d+\. /, '')}: done!`, { type: 'ok', ms: 4000 });
    render();
  }
  function check() {
    const st = state(); if (!st.active) return;
    const cur = STEPS[st.step];
    if (cur && cur.done && cur.done(st)) mark(cur.id);
  }

  function render() {
    const st = state();
    if (!st.active) { if (card) { card.remove(); card = null; } return; }
    if (!card) { card = h('div', { class: 'coach', role: 'region', 'aria-label': 'Tutorial' }); document.body.append(card); }
    const cur = STEPS[st.step];
    const dots = h('div', { class: 'coach-dots' }, STEPS.map((x, i) => h('span', { class: 'cd' + (st.done.includes(x.id) ? ' done' : i === st.step ? ' cur' : ''), title: x.title })));
    if (st.collapsed) {
      card.className = 'coach collapsed';
      card.replaceChildren(h('button', { class: 'coach-mini', onclick: () => { st.collapsed = false; save(); render(); } }, '🎓 ', cur ? `Step ${st.step + 1}/${STEPS.length}` : 'Done'));
      return;
    }
    card.className = 'coach';
    card.replaceChildren(
      h('div', { class: 'coach-head' }, h('strong', {}, '🎓 Tutorial'), dots,
        h('button', { class: 'icon-btn', 'aria-label': 'Make small', onclick: () => { st.collapsed = true; save(); render(); } }, '▁'),
        h('button', { class: 'icon-btn', 'aria-label': 'Close tutorial', onclick: () => stop() }, '✕')),
      cur ? h('div', {},
        h('div', { class: 'coach-title' }, cur.title),
        h('p', { class: 'small' }, cur.text),
        h('div', { class: 'btn-row left' },
          h('button', { class: 'btn small', onclick: () => { cur.show(); setTimeout(check, 300); } }, '👉 Show me'),
          h('button', { class: 'btn ghost small', onclick: () => { st.done.push(cur.id); st.step = STEPS.findIndex(x => !st.done.includes(x.id)); if (st.step < 0) { st.step = STEPS.length; st.finished = true; } save(); render(); } }, cur.skippable || 'Skip step')))
        : h('div', {}, h('p', {}, 'All done! 🎉 You can replay the tutorial any time from Help.'), h('div', { class: 'btn-row left' }, h('button', { class: 'btn small', onclick: () => stop() }, 'Close'), h('button', { class: 'btn ghost small', onclick: () => start(true) }, 'Start again'))));
  }

  function start(fresh = false) {
    const st = state();
    if (fresh || st.finished || !st.active) Object.assign(st, { active: true, step: 0, done: [], started: Date.now(), finished: false, collapsed: false });
    st.active = true; st.collapsed = false;
    save(); render(); check();
  }
  function stop() { const st = state(); st.active = false; save(); render(); }

  // watch what happens in the app
  app.on('project', d => { if (d && d.kind === 'mix' && !d.live) mark('mix'); check(); });
  app.on('history', () => setTimeout(check, 50));
  samples.onChange(() => check());
  svc.on('progression', () => mark('bass'));
  svc.on('export', e => { if (e && e.loop) mark('export'); });

  return { start, stop, render, check, get active() { return state().active; } };
}
