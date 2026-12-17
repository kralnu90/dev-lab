// Keys view: play and write music on instrument tracks.
// On-screen piano / drum pads, computer keyboard, Web MIDI, live recording with count-in (loop: add or replace),
// ⏺ Capture (keep what you just played without recording), step input, scale lock, chord helper with
// progressions, arpeggiator, piano roll / drum grid, quantise. The keyboard panel can be hidden, small or big
// (or dragged to any height) separately in Edit and Play, so phones keep room for the notes.

import { h, sheet, toast, menuSheet, promptSheet } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import * as T from '../engine/timeline.js';
import { DRUM_PADS, padByNote, contentLength } from '../engine/notes.js';
import { newTrack, newNoteClip } from '../storage/projects.js';
import { KINDS, builtInPresets, instrumentFromPreset } from '../instruments/index.js';
import { unfreezeTrack } from './load.js';
import { createKeyboard } from './keyboard.js';
import { createPianoRoll } from './pianoroll.js';
import { createDrumGrid } from './drumgrid.js';
import { openInstrumentPanel } from './instrument-panel.js';
import { SCALES, ROOTS, snapToScale, diatonicChords, PROGRESSIONS, quantize, humanize, NOTE_LENGTHS, arpSequence, noteName } from '../util/music.js';
import { uid, clamp } from '../util/format.js';

const PC_MAP = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12 };
const PC_DRUMS = { a: 0, s: 1, d: 2, f: 3, g: 4, h: 5, j: 6, k: 7, l: 8 };

const put = (el, ...items) => el.replaceChildren(...items.flat().filter(x => x != null && x !== false));

export function createKeysView() {
  const S = () => svc.settings;
  const P = () => app.project;
  const st = {
    trackId: null, split: null, tool: 'draw', held: new Map(), arpHeld: new Set(), step: null, stepTimer: null,
    rec: null, midi: null, sustain: false, sustained: new Set(), pcDown: new Map(),
    cap: [], capOpen: new Map(), // ⏺ Capture: what was played lately while not recording
  };
  const ks = () => Object.assign({ scaleLock: true, chords: false, arp: { on: false, mode: 'up', rate: 0.25, octaves: 1, gate: 0.8 },
    noteLen: 0.25, snap: true, octave: 48, octaves: 'auto', countIn: 1, pianoSize: 'm', progression: 'heroic',
    kb: {}, take: 'add', recTidy: false }, S().keys || {});
  const saveKs = patch => { S().keys = { ...ks(), ...patch }; svc.saveSettings(); };

  /* ---------- track & clip helpers ---------- */
  const instTracks = () => P().tracks.filter(t => t.type === 'instrument');
  function track() {
    let t = app.track(st.trackId);
    if (!t || t.type !== 'instrument') {
      const sel = app.track(app.selection.trackId);
      t = sel && sel.type === 'instrument' ? sel : instTracks()[0];
      st.trackId = t ? t.id : null;
    }
    return t || null;
  }
  const isDrums = () => { const t = track(); return !!(t && t.instrument.kind === 'drums'); };
  const inst = () => { const t = track(); return t && engine.instruments ? engine.instruments.get(t.id) : null; };
  const beatNow = () => svc.transport.positionBeat;
  function currentClip() {
    const t = track(); if (!t) return null;
    const selId = [...app.selection.clips].find(id => t.clips.some(c => c.id === id));
    if (selId) return t.clips.find(c => c.id === selId);
    const b = beatNow();
    return t.clips.find(c => b >= c.start - 1e-6 && b < c.start + c.length - 1e-6) || null;
  }
  const findClip = (p, id) => { for (const t of p.tracks) { const c = t.clips.find(x => x.id === id); if (c) return { t, c }; } return null; };
  function contentBeat(clip, songBeat) {
    if (!clip || songBeat < clip.start || songBeat >= clip.start + clip.length) return null;
    let c = songBeat - clip.start + (clip.offset || 0);
    const L = contentLength(track(), clip);
    if (clip.loop !== false || clip.kind === 'pattern') c = ((c % L) + L) % L;
    return c;
  }

  /** Make a clip at the playhead's bar (or the loop region) and select it. Returns the clip id. */
  function createClipHere(inGesture = false, at = null) {
    const t = track(); if (!t) return null;
    const p = P(), bpb = T.beatsPerBar(p), b = at == null ? beatNow() : at;
    const loop = p.loop;
    let start = Math.floor(b / bpb) * bpb, len = bpb * 4;
    if (loop.on && loop.end > loop.start && b >= loop.start && b < loop.end) { start = loop.start; len = loop.end - loop.start; }
    // don't overlap the next clip
    const next = t.clips.filter(c => c.start > start).sort((a, c) => a.start - c.start)[0];
    if (next) len = Math.max(1, Math.min(len, next.start - start));
    const clip = newNoteClip(t, start, len);
    const fn = q => { q.tracks.find(x => x.id === t.id).clips.push(clip); };
    if (inGesture) app.live(fn, 'notes'); else app.edit('New clip', fn);
    app.selection.clips.clear(); app.selection.clips.add(clip.id); app.selection.trackId = t.id;
    return clip.id;
  }

  /* ---------- sound: press / release ---------- */
  function play(pitch, vel) { const i = inst(); if (i) { engine.unlock(); i.noteOn(pitch, vel); } }
  function stop(pitch) { const i = inst(); if (i) i.noteOff(pitch); }

  /** A key/pad went down. `pitch` is a MIDI note, or a pad index on drum tracks. */
  function press(src, pitch, vel = 0.8) {
    if (!track()) { toast('Add an instrument track first (＋ Instrument)'); return; }
    const k = ks();
    let played = pitch;
    if (isDrums()) { played = pitch < DRUM_PADS.length ? pitch : (padByNote(pitch) ? DRUM_PADS.indexOf(padByNote(pitch)) : ((pitch - 36) % 9 + 9) % 9); }
    else if (k.scaleLock) played = snapToScale(pitch, P().key);
    st.held.set(src + ':' + pitch, played);
    lightKey(played, true);
    if (st.step != null && !isDrums()) { stepAdd(played, vel); play(played, vel); return; }
    if (k.arp.on && !isDrums()) { st.arpHeld.add(played); arpStart(); return; }
    play(played, vel);
    if (st.rec) { recNoteOn(played, vel); if (!isDrums()) roll.ensurePitch(played); }
    else capDown(played, vel);
  }
  function releaseKey(src, pitch) {
    const key = src + ':' + pitch;
    if (!st.held.has(key)) return;
    const played = st.held.get(key);
    st.held.delete(key);
    if ([...st.held.values()].includes(played)) return; // still held by another finger/key
    lightKey(played, false);
    if (ks().arp.on && !isDrums() && st.step == null) { st.arpHeld.delete(played); return; }
    if (st.sustain && src === 'midi') { st.sustained.add(played); return; }
    stop(played);
    if (st.rec) recNoteOff(played);
    else capUp(played);
  }
  function lightKey(p, on) { if (isDrums()) { const b = padsEl.querySelector(`[data-pad="${p}"]`); if (b) b.classList.toggle('on', on); } else keyboard.light(p, on); }

  /* ---------- live recording (with count-in, loop overdub) ---------- */
  async function toggleRecord() {
    if (st.rec) { if (st.rec.live) svc.transport.stop(); return; }
    const t = track();
    if (!t) { toast('Add an instrument track first (＋ Instrument)'); return; }
    if (st.step != null) setStep(false);
    const k = ks();
    let clipId = currentClip() && currentClip().id;
    app.begin('Record notes');
    if (!clipId) clipId = createClipHere(true);
    st.rec = { clipId, pending: new Map(), count: 0, metroWas: svc.transport.metronome, trackId: t.id,
      ids: new Set(), replace: k.take === 'replace', wipeFrom: null };
    svc.transport.holdOpen = true;
    renderStrip(); renderBottom(); // the button shows Count-in…; a hidden keyboard comes up small while recording
    if (!svc.transport.metronome && S().recMetronome !== false) svc.transport.setMetronome(true);
    const fromSec = svc.transport.positionSec;
    if (svc.transport.playing) svc.transport.stop();
    await svc.transport.play(fromSec, { countInBars: k.countIn });
    if (!st.rec) return;
    if (!svc.transport.playing) { finishRecord(); return; }
    st.rec.live = true; // from now on, the transport stopping ends the take
    renderBar();
    toast(k.countIn ? `Count-in: ${k.countIn} bar${k.countIn > 1 ? 's' : ''}, then play!` : 'Recording…', { ms: 1800 });
  }
  function recBeat() {
    const tr = svc.transport;
    if (tr.countingIn) {
      const left = (tr.countInEnd - engine.ctx.currentTime) / T.spb(P());
      return left < 0.3 ? T.secToBeat(P(), tr.playFrom) : null; // a little early on the first beat is fine
    }
    return beatNow();
  }
  function recNoteOn(pitch, vel) {
    const b = recBeat();
    if (b == null) return;
    // Replace: from the first note you play, what was there is wiped as the playhead passes (see frame()).
    if (st.rec.replace && st.rec.wipeFrom == null) { st.rec.wipeFrom = b; wipe(b - 0.02, b + 0.02); }
    st.rec.pending.set(pitch, { beat: b, vel });
    if (isDrums()) { commitNote(pitch, b, 0.25, vel); st.rec.pending.delete(pitch); }
  }
  function recNoteOff(pitch) {
    const n = st.rec && st.rec.pending.get(pitch);
    if (!n) return;
    st.rec.pending.delete(pitch);
    let len = beatNow() - n.beat;
    const l = P().loop;
    if (len < 0 && l.on) len += l.end - l.start; // wrapped round the loop
    commitNote(pitch, n.beat, Math.max(0.05, len), n.vel);
  }
  function commitNote(pitch, beat, len, vel) {
    if (!st.rec) return;
    const key = writeNote(st.rec.clipId, pitch, beat, len, vel);
    if (key) st.rec.ids.add(key);
    st.rec.count++;
  }
  /**
   * Write one played note into clip `id` at song beat `beat` (a step on a drum pattern). Returns the new
   * note's id (or "pad:step" for drums), so a take knows which notes are its own.
   */
  function writeNote(id, pitch, beat, len, vel) {
    let key = null;
    app.live(p => {
      const f = findClip(p, id); if (!f) return;
      const { t, c } = f;
      const bpb = T.beatsPerBar(p);
      if (c.kind === 'pattern') {
        const pat = t.instrument.patterns[c.pattern];
        const sl = pat.stepLen || 0.25;
        let cb = beat - c.start + (c.offset || 0);
        const L = pat.steps * sl;
        cb = ((cb % L) + L) % L;
        const step = Math.round(cb / sl) % pat.steps;
        const padId = DRUM_PADS[pitch < DRUM_PADS.length ? pitch : 0].id;
        (pat.cells[padId] = pat.cells[padId] || new Array(pat.steps).fill(null))[step] = { v: Math.max(0.3, vel), p: 1 };
        key = padId + ':' + step;
      } else {
        if (beat + len > c.start + c.length && !(p.loop.on && c.start === p.loop.start && c.length === p.loop.end - p.loop.start)) {
          c.length = Math.ceil((beat + len - c.start) / bpb) * bpb;
          c.contentLength = Math.max(c.contentLength || 0, c.length);
        }
        let cb = beat - c.start + (c.offset || 0);
        const L = c.contentLength || c.length;
        if (c.loop !== false) cb = ((cb % L) + L) % L;
        key = uid();
        c.notes.push({ id: key, pitch, start: Math.max(0, cb), length: Math.min(len, L), velocity: vel });
      }
    }, 'notes');
    return key;
  }
  /** Replace takes: remove what was in the clip between song beats a and b (not this take's own notes). */
  function wipe(a, b) {
    if (!st.rec || b <= a) return;
    const id = st.rec.clipId, mine = st.rec.ids;
    app.live(p => {
      const f = findClip(p, id); if (!f) return;
      const { t, c } = f;
      const span = (L) => {
        let x = a - c.start + (c.offset || 0), y = b - c.start + (c.offset || 0);
        if (c.loop !== false || c.kind === 'pattern') { x = ((x % L) + L) % L; y = x + (b - a); }
        return [x, y, L];
      };
      const inSpan = (v, [x, y, L]) => (v >= x && v < y) || (y > L && v < y - L);
      if (c.kind === 'pattern') {
        const pat = t.instrument.patterns[c.pattern], sl = pat.stepLen || 0.25, sp = span(pat.steps * sl);
        for (const [padId, row] of Object.entries(pat.cells)) {
          for (let i = 0; i < row.length; i++) if (row[i] && inSpan(i * sl, sp) && !mine.has(padId + ':' + i)) row[i] = null;
        }
      } else {
        const sp = span(c.contentLength || c.length);
        c.notes = c.notes.filter(n => mine.has(n.id) || !inSpan(n.start, sp));
      }
    }, 'notes');
  }
  function finishRecord() {
    if (!st.rec) return;
    for (const [pitch] of st.rec.pending) recNoteOff(pitch);
    const n = st.rec.count, ids = st.rec.ids, clipId = st.rec.clipId;
    svc.transport.holdOpen = false;
    if (!st.rec.metroWas && svc.transport.metronome) svc.transport.setMetronome(false);
    const tidy = ks().recTidy && !isDrums() && n;
    if (tidy) { // "Tidy the timing" is part of the same undo step as the take
      const grid = ks().noteLen;
      app.live(p => { const f = findClip(p, clipId); if (!f) return; const q = new Map(quantize(f.c.notes.filter(x => ids.has(x.id)), grid, { strength: 1, lengths: false }).map(x => [x.id, x])); f.c.notes = f.c.notes.map(x => q.get(x.id) || x); }, 'notes');
    }
    st.rec = null;
    app.end('notes');
    renderBar(); renderBottom();
    if (n) toast(`Recorded ${n} note${n > 1 ? 's' : ''}.${tidy ? ' Timing tidied.' : isDrums() ? '' : ' Tap Quantise to tidy the timing.'} Undo takes the whole take away.`, { ms: 3500 });
    else toast('Nothing was played, so nothing changed.', { ms: 2000 });
  }

  /* ---------- ⏺ Capture: keep what you just played (no need to have pressed record) ---------- */
  // Every note played while not recording goes in a short memory: its time, and its song beat when the song
  // was playing. Capture writes the last phrase (notes with less than 4 s of quiet between them) to the track.
  const CAP_GAP = 4, CAP_MAX = 400;
  const capNow = () => (engine.ctx ? engine.ctx.currentTime : performance.now() / 1000);
  function capDown(pitch, vel) {
    if (st.step != null || (ks().arp.on && !isDrums())) return;
    const tr = svc.transport, playing = tr.playing && !tr.countingIn;
    const n = { pitch, vel, t: capNow(), beat: playing ? beatNow() : null, end: null, endBeat: null, drums: isDrums(), trackId: track()?.id };
    const last = st.cap[st.cap.length - 1];
    if (last && (last.trackId !== n.trackId || n.t - Math.max(last.end ?? last.t, last.t) > CAP_GAP + 30)) st.cap = []; // another track, or long ago
    st.cap.push(n); if (st.cap.length > CAP_MAX) st.cap.shift();
    st.capOpen.set(pitch, n);
    if (n.drums) { n.end = n.t + 0.1; st.capOpen.delete(pitch); }
    renderStrip();
  }
  function capUp(pitch) {
    const n = st.capOpen.get(pitch); if (!n) return;
    st.capOpen.delete(pitch);
    n.end = capNow();
    if (n.beat != null && svc.transport.playing) { let e = beatNow(); if (e < n.beat && P().loop.on) e += P().loop.end - P().loop.start; n.endBeat = e; }
  }
  /** The last phrase: notes since the last gap of CAP_GAP seconds, on the current track. */
  function capPhrase() {
    const t = track(); if (!t) return [];
    const ns = st.cap.filter(n => n.trackId === t.id);
    let i = ns.length - 1;
    while (i > 0 && ns[i].t - Math.max(...ns.slice(0, i).map(x => x.end ?? x.t)) < CAP_GAP) i--;
    return ns.slice(Math.max(0, i));
  }
  function capture() {
    const t = track(); if (!t) { toast('Add an instrument track first (＋ Instrument)'); return; }
    const ns = capPhrase();
    if (!ns.length) { toast('Play something first: Capture keeps what you just played, even without recording.', { ms: 3000 }); return; }
    for (const n of ns) if (n.end == null) n.end = capNow();
    const p = P(), bpb = T.beatsPerBar(p), bps = T.spb(p) ? 1 / T.spb(p) : p.bpm / 60;
    const inTime = ns.every(n => n.beat != null);
    let beats;
    if (inTime) beats = ns.map(n => ({ n, b: n.beat, len: n.endBeat != null ? Math.max(0.05, n.endBeat - n.beat) : Math.max(0.05, (n.end - n.t) * bps) }));
    else {
      // Played with the song stopped: start at the playhead's bar, first note on its first beat.
      const base = Math.floor(beatNow() / bpb) * bpb, t0 = ns[0].t;
      beats = ns.map(n => ({ n, b: base + (n.t - t0) * bps, len: Math.max(0.05, (n.end - n.t) * bps) }));
    }
    const first = Math.min(...beats.map(x => x.b));
    app.begin('Capture');
    let clip = t.clips.find(c => first >= c.start - 1e-6 && first < c.start + c.length - 1e-6);
    let clipId = clip ? clip.id : createClipHere(true, first);
    // A fresh clip grows to fit everything played (up to the next clip on the track).
    if (!clip) {
      const end = Math.max(...beats.map(x => x.b + x.len));
      app.live(q => {
        const f = findClip(q, clipId); if (!f) return;
        const nextStart = Math.min(...f.t.clips.filter(c => c.start > f.c.start).map(c => c.start), Infinity);
        const want = Math.ceil((end - f.c.start) / bpb) * bpb;
        f.c.length = Math.max(f.c.length, Math.min(want, nextStart - f.c.start));
        if (f.c.kind !== 'pattern') f.c.contentLength = Math.max(f.c.contentLength || 0, want);
      }, 'notes');
    }
    let wrote = 0;
    for (const x of beats) if (writeNote(clipId, x.n.pitch, x.b, x.len, x.n.vel)) wrote++;
    app.end('notes');
    st.cap = [];
    app.selection.clips.clear(); app.selection.clips.add(clipId);
    renderAll();
    requestAnimationFrame(() => { if (!isDrums()) { roll.centreOnNotes(ks().octave + 12); const c = currentClip(); if (c) roll.scrollToBeat(contentBeat(c, first) ?? 0); } });
    toast(`Captured ${wrote} note${wrote === 1 ? '' : 's'}${inTime ? ' where you played them' : ` at bar ${Math.floor(first / bpb) + 1}`}. Undo takes them away.`, { ms: 3200 });
  }

  /* ---------- step input ---------- */
  function setStep(on) {
    if (on) {
      if (isDrums()) { toast('Step input is for melodies. On drum tracks just tap the grid.'); return; }
      let clip = currentClip();
      if (!clip) { createClipHere(); clip = currentClip(); }
      const cb = contentBeat(clip, beatNow());
      st.step = cb == null ? 0 : Math.floor(cb / ks().noteLen) * ks().noteLen;
    } else st.step = null;
    renderBar(); roll.markDirty();
  }
  function stepAdd(pitch, vel) {
    let clip = currentClip();
    if (!clip) { createClipHere(); clip = currentClip(); }
    const id = clip.id, at = st.step, len = ks().noteLen;
    app.edit('Step note', p => {
      const f = findClip(p, id); if (!f) return;
      const c = f.c;
      c.notes.push({ id: uid(), pitch, start: at, length: len * 0.95, velocity: vel });
      if (at + len > (c.contentLength || c.length)) { const bpb = T.beatsPerBar(p); c.contentLength = Math.ceil((at + len) / bpb) * bpb; c.length = Math.max(c.length, c.contentLength); }
    }, 'notes');
    clearTimeout(st.stepTimer); // notes pressed together (within 120 ms) make a chord on the same step
    st.stepTimer = setTimeout(() => { if (st.step != null) { st.step = at + len; roll.markDirty(); } }, 120);
    setTimeout(() => stop(pitch), 200);
  }
  function stepRest() { if (st.step != null) { st.step += ks().noteLen; roll.markDirty(); } }
  function stepBack() {
    if (st.step == null) return;
    const clip = currentClip(); if (!clip) return;
    const prev = Math.max(0, st.step - ks().noteLen), id = clip.id;
    app.edit('Step back', p => { const f = findClip(p, id); if (f) f.c.notes = f.c.notes.filter(n => Math.abs(n.start - prev) > 1e-6); }, 'notes');
    st.step = prev; roll.markDirty();
  }

  /* ---------- arpeggiator ---------- */
  let arpTimer = null, arpState = null;
  function arpStart() {
    if (arpTimer) return;
    arpState = { idx: 0, nextBeat: null, nextTime: null };
    arpTimer = setInterval(arpTick, 25);
    arpTick();
  }
  function arpTick() {
    if (!st.arpHeld.size || !ks().arp.on) { clearInterval(arpTimer); arpTimer = null; return; }
    const i = inst(); if (!i || !engine.ctx) return;
    const a = ks().arp, p = P(), spbS = T.spb(p), ctx = engine.ctx;
    const now = ctx.currentTime, horizon = now + 0.1;
    const seq = arpSequence([...st.arpHeld], a.mode, a.octaves);
    if (!seq.length) return;
    const pick = () => a.mode === 'random' ? seq[Math.floor(Math.random() * seq.length)] : seq[arpState.idx++ % seq.length];
    const tr = svc.transport;
    if (tr.playing && !tr.countingIn) {
      const raw = tr._rawPos() / spbS;
      if (arpState.nextBeat == null || arpState.nextBeat - raw > a.rate * 2 || arpState.nextBeat < raw - a.rate) arpState.nextBeat = Math.ceil(raw / a.rate - 1e-6) * a.rate;
      while (now + (arpState.nextBeat - raw) * spbS < horizon) {
        const when = now + (arpState.nextBeat - raw) * spbS, pitch = pick();
        i.playNote(Math.max(now, when), pitch, 0.75, a.gate * a.rate * spbS);
        flash(pitch, when - now, a.gate * a.rate * spbS);
        if (st.rec) commitNote(pitch, arpState.nextBeat, a.gate * a.rate, 0.75);
        arpState.nextBeat += a.rate;
      }
    } else {
      if (arpState.nextTime == null || arpState.nextTime < now - 0.05) arpState.nextTime = now + 0.01;
      while (arpState.nextTime < horizon) {
        const pitch = pick();
        i.playNote(arpState.nextTime, pitch, 0.75, a.gate * a.rate * spbS);
        flash(pitch, arpState.nextTime - now, a.gate * a.rate * spbS);
        arpState.nextTime += a.rate * spbS;
      }
    }
  }
  function flash(pitch, delay, dur) { setTimeout(() => { keyboard.light(pitch, true); setTimeout(() => { if (![...st.held.values()].includes(pitch)) keyboard.light(pitch, false); }, dur * 1000); }, Math.max(0, delay * 1000)); }

  /* ---------- MIDI ---------- */
  async function enableMidi() {
    if (!navigator.requestMIDIAccess) { toast('This browser has no Web MIDI. Chrome on Android and desktop supports USB/Bluetooth MIDI keyboards.', { type: 'warn', ms: 6000 }); return; }
    try {
      const access = await navigator.requestMIDIAccess();
      st.midi = access;
      const hook = () => {
        const names = [];
        access.inputs.forEach(inp => { inp.onmidimessage = onMidi; names.push(inp.name); });
        st.midiNames = names;
        renderBar();
        toast(names.length ? `MIDI connected: ${names.join(', ')}` : 'MIDI is on, but no keyboard is plugged in yet.', { ms: 3500 });
      };
      access.onstatechange = e => { if (e.port.type === 'input') hook(); };
      hook();
    } catch (e) { toast('MIDI permission was refused.', { type: 'warn' }); }
  }
  function onMidi(e) {
    const [s, d1, d2] = e.data, cmd = s & 0xf0;
    if (cmd === 0x90 && d2 > 0) press('midi', d1, d2 / 127);
    else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) releaseKey('midi', d1);
    else if (cmd === 0xb0 && d1 === 64) {
      st.sustain = d2 >= 64;
      if (!st.sustain) { for (const p of st.sustained) { stop(p); if (st.rec) recNoteOff(p); } st.sustained.clear(); }
    }
  }

  /* ---------- DOM ---------- */
  const keyboard = createKeyboard({
    onDown: (p, v) => press('ui', p, v), onUp: p => releaseKey('ui', p),
    getKey: () => P().key, isLocked: () => ks().scaleLock, showPcKeys: matchMedia('(pointer: fine)').matches,
  });
  const padsEl = h('div', { class: 'dpads' });
  const chordsEl = h('div', { class: 'chord-row' });
  const roll = createPianoRoll({
    getClip: () => { const c = currentClip(); return c && c.kind === 'notes' ? c : null; },
    getKey: () => P().key, isLocked: () => ks().scaleLock,
    grid: () => ks().noteLen, snap: () => ks().snap, noteLength: () => ks().noteLen, velocity: () => 0.8,
    beatsPerBar: () => T.beatsPerBar(P()), tool: () => st.tool, color: () => (track() ? track().color : '#7c5cff'),
    begin: label => app.begin(label),
    live: fn => { const id = currentClip()?.id; app.live(p => { const f = findClip(p, id); if (f) fn(f.c); }, 'notes'); },
    end: () => app.end('notes'),
    edit: (label, fn) => { const id = currentClip()?.id; app.edit(label, p => { const f = findClip(p, id); if (f) fn(f.c); }, 'notes'); },
    audition: (p, v) => play(p, v), auditionOff: p => stop(p),
    getPlayBeat: () => contentBeat(currentClip(), beatNow()),
    getStepCursor: () => st.step,
    isLive: () => svc.transport.playing,
    emptyMessage: () => track() ? h('div', {}, h('p', {}, 'No clip at the playhead on this track.'), h('button', { class: 'btn', onclick: () => { createClipHere(); renderAll(); } }, '＋ New clip here')) : h('p', {}, 'Add an instrument track to start.'),
  });
  const drumGrid = createDrumGrid({
    getTrack: () => track(), getClip: () => { const c = currentClip(); return c && c.kind === 'pattern' ? c : null; },
    edit: (label, fn) => { const id = currentClip()?.id; app.edit(label, p => { const f = findClip(p, id); if (f) fn(f.t, f.c); }, 'notes'); },
    begin: label => app.begin(label),
    live: fn => { const tid = track()?.id; app.live(p => { const t = p.tracks.find(x => x.id === tid); if (t) fn(t); }, 'notes'); },
    end: () => app.end('notes'),
    audition: (i, v) => { const x = inst(); if (x) { engine.unlock(); x.playNote(engine.ctx.currentTime, i, v, 0.1); } },
    getStep: () => {
      const c = currentClip(); if (!c || c.kind !== 'pattern' || !svc.transport.playing) return null;
      const cb = contentBeat(c, beatNow()); if (cb == null) return null;
      const pat = track().instrument.patterns[c.pattern];
      return Math.floor(cb / (pat.stepLen || 0.25));
    },
  });

  const bar = h('div', { class: 'toolbar keys-bar' });
  const sub = h('div', { class: 'toolbar keys-sub' });
  const main = h('div', { class: 'keys-main' });
  const bottom = h('div', { class: 'keys-bottom' });
  const strip = h('div', { class: 'kb-strip', role: 'toolbar', 'aria-label': 'Record and keyboard size' });
  const el = h('section', { class: 'view keys-view', 'aria-label': 'Keys' }, bar, sub, main, strip, bottom);

  /* ---------- keyboard panel size: hidden / small / big, or dragged; one setting for Edit, one for Play ---------- */
  const SIZES = ['hidden', 'slim', 'full'];
  const SIZE_LABEL = { hidden: 'Hidden', slim: 'Small', full: 'Big' };
  const smallScreen = () => Math.min(innerWidth, innerHeight) < 600;
  function kbSize(mode = splitMode()) {
    let v = (ks().kb || {})[mode];
    if (v == null) v = mode === 'play' ? 'full' : (smallScreen() ? 'hidden' : 'slim');
    // Recording with the keyboard hidden (and no MIDI keyboard): show a small one so there's something to play.
    if (v === 'hidden' && st.rec && !st.midi) return 'slim';
    return v;
  }
  function setKbSize(v, mode = splitMode()) { saveKs({ kb: { ...(ks().kb || {}), [mode]: v } }); renderStrip(); renderBottom(); }
  /** Room the panel may use: the view's height minus the toolbars and the strip, keeping ~90 px for the notes. */
  // Short screens (phones held sideways) keep 120 px for the notes so you can see what you record.
  const notesRoom = () => (innerHeight < 500 ? 120 : 110);
  function kbRoom() {
    const total = el.clientHeight || innerHeight * 0.6;
    return Math.max(56, total - bar.offsetHeight - sub.offsetHeight - strip.offsetHeight - notesRoom());
  }
  function kbPx(size = kbSize()) {
    const room = kbRoom();
    if (size === 'hidden') return 0;
    if (typeof size === 'number') return clamp(size, 48, room);
    if (size === 'slim') return clamp(Math.round(room * 0.24), 52, Math.min(110, room));
    return clamp(Math.round(room * 0.62), Math.min(110, room), Math.min(360, room));
  }
  // Drag the grip up or down for any height in between (it's remembered for Edit and Play separately).
  function gripDrag(e) {
    e.preventDefault();
    const y0 = e.clientY, h0 = bottom.offsetHeight ? kbPx() : 0;
    const g = e.currentTarget; try { g.setPointerCapture(e.pointerId); } catch (err) {}
    let moved = false;
    const mv = ev => { const px = clamp(h0 + (y0 - ev.clientY), 0, kbRoom()); if (Math.abs(ev.clientY - y0) > 4) moved = true; if (moved) { bottom.style.setProperty('--kb-h', Math.round(px) + 'px'); bottom.classList.toggle('kb-hidden', px < 40); } };
    const upf = ev => {
      g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', upf); g.removeEventListener('pointercancel', upf);
      if (!moved) { cycleSize(); return; }
      const px = clamp(h0 + (y0 - ev.clientY), 0, kbRoom());
      setKbSize(px < 40 ? 'hidden' : Math.round(px));
    };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', upf); g.addEventListener('pointercancel', upf);
  }
  function cycleSize() {
    const cur = kbSize(), i = typeof cur === 'number' ? (cur < kbPx('slim') + 10 ? 0 : 1) : SIZES.indexOf(cur);
    setKbSize(SIZES[(i + 1) % SIZES.length]);
  }

  /** The strip between the notes and the keyboard: ● Record, how takes work, ⏺ Capture, keyboard size. */
  function renderStrip() {
    const t = track();
    if (!t) { put(strip); strip.classList.add('hidden'); return; }
    strip.classList.remove('hidden');
    const k = ks(), size = kbSize(), recording = !!st.rec;
    const tiny = (el.clientWidth || innerWidth) < 400; // small phones: icons only on the smaller buttons
    const grip = h('button', { class: 'kb-grip', title: 'Drag to resize the keyboard (tap: hidden → small → big)', 'aria-label': 'Keyboard size: ' + (typeof size === 'number' ? 'custom' : SIZE_LABEL[size]) + '. Drag to resize, tap to change' }, h('span', { class: 'grip-bar' }));
    grip.addEventListener('pointerdown', gripDrag);
    const cnt = recording ? st.rec.count : 0;
    const rec = h('button', { class: 'big-rec' + (recording ? ' on' : ''), title: 'Record onto this track from the playhead (R)', onclick: () => toggleRecord() },
      h('span', { class: 'dot' }, recording ? '■' : '●'), h('span', { class: 'rec-lbl' }, recLabel()));
    const take = h('button', { class: 'chip take-chip' + (k.take === 'replace' ? ' warn' : ''), title: 'How recording works: add to what is there, or replace it', 'aria-label': 'Recording: ' + (k.take === 'replace' ? 'replace' : 'add') + '. Options', onclick: () => takeMenu() },
      k.take === 'replace' ? (tiny ? '↺' : '↺ Replace') : (tiny ? '＋' : '＋ Add'), h('span', { class: 'caret' }, '▾'));
    const nCap = recording ? 0 : capPhrase().length;
    const cap = h('button', { class: 'chip cap-chip' + (nCap ? ' has' : ''), disabled: recording, title: 'Keep what you just played, without having pressed Record', 'aria-label': 'Capture what you just played' + (nCap ? ` (${nCap} notes)` : ''), onclick: () => capture() },
      tiny ? '⏺' : '⏺ Capture', nCap ? h('span', { class: 'badge' }, String(nCap)) : null);
    const narrow = (el.clientWidth || innerWidth) < 480;
    const sizeBtn = h('button', { class: 'chip size-chip', title: 'Keyboard: hidden, small or big', onclick: () => cycleSize(), 'aria-label': 'Keyboard size: ' + (typeof size === 'number' ? 'custom' : SIZE_LABEL[size]) },
      '🎹', narrow ? null : ' ' + (typeof size === 'number' ? 'Custom' : SIZE_LABEL[size]));
    put(strip, grip, rec, take, cap, h('div', { class: 'spacer' }), sizeBtn);
  }
  function recLabel() {
    if (!st.rec) return 'Record';
    const n = st.rec.count;
    return svc.transport.countingIn ? 'Count-in…' : `Stop · ${n} note${n === 1 ? '' : 's'}`;
  }
  function takeMenu() {
    const k = ks();
    const seg = h('div', { class: 'seg' }, [['add', '＋ Add'], ['replace', '↺ Replace']].map(([v, l]) =>
      h('button', { class: 'seg-btn' + (k.take === v ? ' on' : ''), onclick: () => { saveKs({ take: v }); s.close(); renderStrip(); } }, l)));
    const tidy = h('input', { type: 'checkbox', checked: !!k.recTidy });
    tidy.onchange = () => { saveKs({ recTidy: tidy.checked }); renderStrip(); };
    const count = h('select', { class: 'field compact' }, [[0, 'None'], [1, '1 bar'], [2, '2 bars']].map(([v, l]) => h('option', { value: v }, l)));
    count.value = String(k.countIn);
    count.onchange = () => saveKs({ countIn: +count.value });
    const s = sheet({ title: 'Recording', body: [
      h('p', { class: 'small' }, '● Record starts at the playhead after a count-in, on the track you have picked, and makes a clip if there isn\'t one. With the loop on it keeps going round, so you can build a part up pass by pass. Stop (or ■) ends the take; Undo takes the whole take away.'),
      h('div', { class: 'row' }, h('label', {}, 'Each take', h('small', { class: 'dim block' }, 'Add keeps what is there. Replace wipes the old notes as the playhead passes, from the first note you play.')), seg),
      h('div', { class: 'row' }, h('label', {}, 'Tidy the timing', h('small', { class: 'dim block' }, 'Snap what you play to the note-length grid when you stop')), tidy),
      h('div', { class: 'row' }, h('label', {}, 'Count-in'), count),
      h('p', { class: 'small dim' }, '⏺ Capture: no need to press Record. Just play; if you like it, tap Capture and the last thing you played (until a 4-second pause) goes onto the track, where you played it in the song, or from the playhead if the song was stopped.'),
    ] });
  }

  function renderBar() {
    const t = track(), k = ks();
    const sel = h('select', { class: 'field compact track-sel', 'aria-label': 'Instrument track' },
      ...instTracks().map(x => h('option', { value: x.id }, `${KINDS[x.instrument.kind].icon} ${x.name}`)),
      h('option', { value: '__new' }, '＋ New instrument track…'));
    if (t) sel.value = t.id; else sel.value = '__new';
    sel.onchange = () => { if (sel.value === '__new') { newInstrumentTrack(); sel.value = t ? t.id : '__new'; } else { st.trackId = sel.value; app.selectTrack(sel.value); app.selection.clips.clear(); renderAll(); } };
    // Narrow screens (phones held upright): Sound as an icon, a short key name, and the rest under ⋯ More.
    const narrow = (el.clientWidth || innerWidth) < 640;
    const keyLabel = narrow ? P().key.root + ((SCALES[P().key.scale] || SCALES.major).label.startsWith('Minor') ? 'm' : '') : `${P().key.root} ${(SCALES[P().key.scale] || SCALES.major).label.split(' (')[0]}`;
    const scaleBtn = h('button', { class: 'tool-btn toggle' + (k.scaleLock ? ' on' : ''), title: 'Key and scale lock: only notes in the key', onclick: () => scaleMenu() },
      h('span', { class: 'ti' }, k.scaleLock ? '🔒' : '🔓'), h('span', {}, keyLabel));
    const soundBtn = t ? h('button', { class: 'tool-btn primary' + (narrow ? ' icon-only' : ''), onclick: () => openInstrumentPanel(t.id), title: 'Sound and presets: ' + (t.instrument.preset || 'Sound'), 'aria-label': 'Sound: ' + (t.instrument.preset || 'Sound') }, h('span', { class: 'ti' }, KINDS[t.instrument.kind].icon), narrow ? null : h('span', {}, t.instrument.preset || 'Sound')) : h('button', { class: 'tool-btn primary', onclick: () => newInstrumentTrack() }, h('span', { class: 'ti' }, '＋'), h('span', {}, 'Instrument'));
    const frozen = t && t.frozen && t.frozen.sampleId ? h('button', { class: 'tool-btn frozen-btn', title: 'This track is frozen (playing as audio). Tap to unfreeze it so you can play and edit.', onclick: () => { unfreezeTrack(t.id); renderAll(); } }, h('span', { class: 'ti' }, '🧊'), h('span', {}, 'Unfreeze')) : null;
    if (narrow) {
      put(bar, sel, soundBtn, frozen, isDrums() ? null : scaleBtn, h('div', { class: 'spacer' }),
        h('button', { class: 'tool-btn icon-only', onclick: () => moreMenu(), 'aria-label': 'More: chords, arpeggiator, step input, MIDI, help', title: 'More' }, '⋯'));
      renderSub(); renderStrip();
      return;
    }
    put(bar, 
      sel,
      soundBtn,
      frozen,
      isDrums() ? null : scaleBtn,
      isDrums() ? null : h('button', { class: 'tool-btn toggle' + (k.chords ? ' on' : ''), onclick: () => { saveKs({ chords: !k.chords }); renderAll(); }, title: 'Chord helper' }, h('span', { class: 'ti' }, '🎼'), h('span', {}, 'Chords')),
      isDrums() ? null : h('button', { class: 'tool-btn toggle' + (k.arp.on ? ' on' : ''), onclick: () => arpMenu(), title: 'Arpeggiator' }, h('span', { class: 'ti' }, '🔀'), h('span', {}, 'Arp')),
      isDrums() ? null : h('button', { class: 'tool-btn toggle' + (st.step != null ? ' on' : ''), onclick: () => setStep(st.step == null), title: 'Step input: one note at a time' }, h('span', { class: 'ti' }, '👣'), h('span', {}, 'Step')),
      h('button', { class: 'tool-btn icon-only' + (st.midi ? ' on' : ''), onclick: () => enableMidi(), title: st.midiNames && st.midiNames.length ? 'MIDI: ' + st.midiNames.join(', ') : 'Connect a MIDI keyboard', 'aria-label': 'MIDI' }, 'MIDI'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'tool-btn icon-only', onclick: () => svc.openHelp('keys'), 'aria-label': 'Help' }, '?'));
    renderSub(); renderStrip();
  }
  function moreMenu() {
    const k = ks();
    menuSheet('Keys', [
      isDrums() ? null : { icon: '🎼', label: k.chords ? 'Hide the chord pads' : 'Chord pads', hint: 'one tap plays a whole chord in your key', action: () => { saveKs({ chords: !k.chords }); renderAll(); } },
      isDrums() ? null : { icon: '🔀', label: 'Arpeggiator' + (k.arp.on ? ' (on)' : ''), hint: 'hold a chord, it plays the notes in turn', action: () => arpMenu() },
      isDrums() ? null : { icon: '👣', label: st.step != null ? 'Stop step input' : 'Step input', hint: 'enter notes one at a time, no timing needed', action: () => setStep(st.step == null) },
      { icon: '🎚️', label: 'Recording options', hint: 'add or replace, tidy the timing, count-in', action: () => takeMenu() },
      { icon: '🎹', label: st.midi ? 'MIDI: ' + ((st.midiNames || []).join(', ') || 'on, nothing plugged in') : 'Connect a MIDI keyboard', action: () => enableMidi() },
      { icon: '❓', label: 'Help', action: () => svc.openHelp('keys') },
    ].filter(Boolean));
  }

  function renderSub() {
    const t = track(), k = ks(), c = currentClip();
    const split = splitMode();
    const splitSeg = h('div', { class: 'seg' }, [['edit', '📝 Edit'], ['play', '🎹 Play']].map(([v, l]) =>
      h('button', { class: 'seg-btn' + (split === v ? ' on' : ''), onclick: () => { st.split = v; renderAll(); } }, l)));
    if (!t) { put(sub, splitSeg); return; }
    if (isDrums()) {
      put(sub, splitSeg, c ? null : h('button', { class: 'chip', onclick: () => { createClipHere(); renderAll(); } }, '＋ New clip'));
      return;
    }
    const lenSel = h('select', { class: 'field compact', 'aria-label': 'Note length', title: 'Note length and grid' }, NOTE_LENGTHS.map(n => h('option', { value: n.beats }, n.label)));
    lenSel.value = String(NOTE_LENGTHS.find(n => Math.abs(n.beats - k.noteLen) < 1e-3)?.beats ?? 0.25);
    lenSel.onchange = () => { saveKs({ noteLen: +lenSel.value }); roll.markDirty(); };
    const clipLen = h('select', { class: 'field compact', 'aria-label': 'Clip length', title: 'Clip loop length' }, [1, 2, 4, 8, 16].map(n => h('option', { value: n }, n + (n === 1 ? ' bar' : ' bars'))));
    if (c) clipLen.value = String(Math.round((c.contentLength || c.length) / T.beatsPerBar(P())));
    clipLen.onchange = () => { const id = c.id, bars = +clipLen.value; app.edit('Clip length', p => { const f = findClip(p, id); const L = bars * T.beatsPerBar(p); f.c.contentLength = L; if (f.c.length < L || f.c.loop === false) f.c.length = L; }); };
    put(sub, 
      splitSeg,
      split === 'edit' ? h('div', { class: 'seg' }, [['draw', '✏️'], ['select', '⬚']].map(([v, l]) => h('button', { class: 'seg-btn' + (st.tool === v ? ' on' : ''), title: v === 'draw' ? 'Draw notes' : 'Box select', onclick: () => { st.tool = v; renderSub(); } }, l))) : null,
      lenSel,
      h('button', { class: 'chip' + (k.snap ? ' on' : ''), onclick: () => { saveKs({ snap: !k.snap }); renderSub(); }, title: 'Snap notes to the grid' }, '🧲'),
      c ? clipLen : h('button', { class: 'chip', onclick: () => { createClipHere(); renderAll(); } }, '＋ New clip'),
      c ? h('button', { class: 'chip', onclick: () => quantiseDialog(), title: 'Quantise (Q)' }, '⇥ Quantise') : null,
      c ? h('button', { class: 'chip', onclick: () => copyNotes(), title: 'Copy (Ctrl+C)' }, '⧉') : null,
      c ? h('button', { class: 'chip', onclick: () => pasteNotes(), title: 'Paste (Ctrl+V)' }, '📋') : null,
      c ? h('button', { class: 'chip', onclick: () => duplicateNotes(), title: 'Duplicate selected notes (Ctrl+D)' }, '⧉→') : null,
      c ? h('button', { class: 'chip danger', onclick: () => deleteNotes(), title: 'Delete selected notes' }, '🗑') : null,
      st.step != null ? h('button', { class: 'chip on', onclick: () => stepRest() }, 'Rest ▸') : null,
      st.step != null ? h('button', { class: 'chip', onclick: () => stepBack() }, '⌫ Back') : null,
      h('div', { class: 'zoom-grp' }, h('button', { class: 'chip', onclick: () => roll.zoom(1 / 1.3), 'aria-label': 'Zoom out' }, '−'), h('button', { class: 'chip', onclick: () => roll.zoom(1.3), 'aria-label': 'Zoom in' }, '+')));
  }

  function splitMode() { return st.split || (innerHeight < 500 && st.rec ? 'play' : 'edit'); }

  function renderBottom() {
    const k = ks();
    const split = splitMode();
    const px = track() ? kbPx() : 0;
    bottom.className = 'keys-bottom sized' + (split === 'play' ? ' mode-play' : ' mode-edit') + (px ? '' : ' kb-hidden');
    el.classList.toggle('play-mode', split === 'play');
    bottom.style.setProperty('--kb-h', px + 'px');
    // The notes area changed height: keep your notes in view.
    if (px !== lastKbPx) { lastKbPx = px; if (!isDrums() && track()) requestAnimationFrame(() => roll.centreOnNotes(ks().octave + 12)); }
    if (!px) { put(bottom); return; }
    const oct = h('div', { class: 'oct' },
      h('button', { class: 'chip', onclick: () => shiftOct(-12), 'aria-label': 'Octave down', title: 'Octave down (Z)' }, '◀'),
      h('span', { class: 'small' }, isDrums() ? 'Pads' : noteName(k.octave)),
      h('button', { class: 'chip', onclick: () => shiftOct(12), 'aria-label': 'Octave up', title: 'Octave up (X)' }, '▶'));
    if (isDrums()) {
      put(padsEl, ...DRUM_PADS.map((p, i) => {
        const b = h('button', { class: 'dpad', dataset: { pad: i } }, p.name, h('small', { class: 'dim' }, matchMedia('(pointer: fine)').matches ? ' ' + Object.keys(PC_DRUMS)[i].toUpperCase() : ''));
        b.addEventListener('pointerdown', e => { e.preventDefault(); const r = b.getBoundingClientRect(); press('ui', i, clamp(0.4 + (e.clientY - r.top) / r.height * 0.6, 0.3, 1)); });
        const up = () => releaseKey('ui', i);
        b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
        return b;
      }));
      put(bottom, padsEl);
      return;
    }
    const kids = [];
    if (k.chords) kids.push(renderChords());
    const width = Math.max(320, (main.clientWidth || innerWidth) - 60);
    const octs = k.octaves === 'auto' ? clamp(Math.floor(width / (7 * 40)), 1, 4) : +k.octaves;
    keyboard.set(k.octave, octs, k.octave);
    kids.push(h('div', { class: 'piano-row' }, oct, keyboard.el));
    put(bottom, ...kids);
  }
  function shiftOct(d) { saveKs({ octave: clamp(ks().octave + d, 24, 84) }); keyboard.releaseAll(); renderBottom(); }

  function renderChords() {
    const k = ks();
    const chords = diatonicChords(P().key, { base: k.octave + 12 >= 60 ? 60 : 48 });
    const progSel = h('select', { class: 'field compact', 'aria-label': 'Progression' }, PROGRESSIONS.map(pr => h('option', { value: pr.id }, `${pr.name} (${pr.mood})`)));
    progSel.value = k.progression;
    progSel.onchange = () => saveKs({ progression: progSel.value });
    const pads = chords.map(c => {
      const b = h('button', { class: 'cpad' }, h('strong', {}, c.label), h('small', {}, c.name));
      b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) {} b.classList.add('on'); c.notes.forEach(n => press('chord', n, 0.72)); });
      const up = () => { b.classList.remove('on'); c.notes.forEach(n => releaseKey('chord', n)); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
      return b;
    });
    return h('div', { class: 'chord-row' }, ...pads,
      h('div', { class: 'prog' }, progSel, h('button', { class: 'chip', onclick: () => insertProgression(progSel.value), title: 'Write this progression as a 4-bar clip at the playhead' }, '＋ Insert')));
  }

  function insertProgression(pid) {
    const t = track(); if (!t || isDrums()) return;
    const pr = PROGRESSIONS.find(x => x.id === pid);
    const p = P(), bpb = T.beatsPerBar(p), start = Math.floor(beatNow() / bpb) * bpb;
    const ch = diatonicChords(p.key, { base: 48 });
    const notes = pr.degrees.flatMap((d, i) => ch[d].notes.map(pitch => ({ id: uid(), pitch, start: i * bpb, length: bpb * 0.95, velocity: 0.7 })));
    const clip = { id: uid(), kind: 'notes', start, length: bpb * 4, offset: 0, loop: true, contentLength: bpb * 4, notes };
    app.edit('Insert progression', q => { const tt = q.tracks.find(x => x.id === t.id); tt.clips = tt.clips.filter(c => c.start + c.length <= start || c.start >= start + bpb * 4); tt.clips.push(clip); });
    app.selectClips([clip.id]);
    svc.emit('progression', { trackId: t.id, name: pr.name });
    toast(`"${pr.name}" added at bar ${start / bpb + 1}. It suits ${pr.scale} keys best.`, { ms: 3000 });
  }

  function renderMain() {
    if (!track()) {
      put(main, h('div', { class: 'empty' }, h('div', { class: 'big' }, '🎹'),
        h('p', {}, 'Instrument tracks play synths, drums and samplers.'),
        h('button', { class: 'btn', onclick: () => newInstrumentTrack() }, '＋ Add an instrument track'), ' ',
        h('button', { class: 'btn ghost', onclick: () => svc.openTemplates() }, '📄 Start from a template')));
      return;
    }
    if (isDrums()) { put(main, drumGrid.el); drumGrid.render(); }
    else { if (main.firstChild !== roll.el) { put(main, roll.el); requestAnimationFrame(() => roll.centreOnNotes(ks().octave + 12)); } roll.refresh(); }
  }

  function renderAll() { renderBar(); renderMain(); renderBottom(); }

  /* ---------- menus & dialogs ---------- */
  function scaleMenu() {
    const k = ks();
    const root = h('select', { class: 'field compact', 'aria-label': 'Key' }, ROOTS.map(r => h('option', { value: r }, r)));
    root.value = P().key.root;
    const scale = h('select', { class: 'field compact', 'aria-label': 'Scale' }, Object.entries(SCALES).map(([id, s]) => h('option', { value: id }, s.label)));
    scale.value = P().key.scale;
    const lock = h('input', { type: 'checkbox', checked: k.scaleLock });
    const apply = () => { app.edit('Key', p => { p.key = { root: root.value, scale: scale.value }; }, 'meta'); saveKs({ scaleLock: lock.checked }); renderAll(); };
    root.onchange = scale.onchange = lock.onchange = apply;
    sheet({ title: 'Key & scale lock', body: [
      h('div', { class: 'row' }, h('label', {}, 'Key'), root),
      h('div', { class: 'row' }, h('label', {}, 'Scale'), scale),
      h('div', { class: 'row' }, h('label', {}, 'Scale lock', h('small', { class: 'dim block' }, 'Greys out notes that are not in the scale and moves them to the nearest one that is, so nothing sounds wrong.')), lock),
      h('p', { class: 'small' }, 'Not sure? Major sounds happy, minor sounds sad or serious, and the pentatonic scales sound good whatever you play.'),
    ] });
  }
  function arpMenu() {
    const a = ks().arp;
    const on = h('input', { type: 'checkbox', checked: a.on });
    const mode = h('select', { class: 'field compact' }, [['up', 'Up'], ['down', 'Down'], ['updown', 'Up & down'], ['random', 'Random']].map(([v, l]) => h('option', { value: v }, l)));
    mode.value = a.mode;
    const rate = h('select', { class: 'field compact' }, [[1, '1/4'], [0.5, '1/8'], [0.25, '1/16'], [0.125, '1/32'], [1 / 3, '1/8 triplet'], [1 / 6, '1/16 triplet']].map(([v, l]) => h('option', { value: v }, l)));
    rate.value = String(a.rate);
    const octs = h('select', { class: 'field compact' }, [1, 2, 3].map(v => h('option', { value: v }, v + ' octave' + (v > 1 ? 's' : ''))));
    octs.value = String(a.octaves);
    const gate = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: a.gate });
    const apply = () => { saveKs({ arp: { on: on.checked, mode: mode.value, rate: +rate.value, octaves: +octs.value, gate: +gate.value } }); if (!on.checked) { st.arpHeld.clear(); } renderBar(); };
    [on, mode, rate, octs, gate].forEach(x => x.onchange = apply);
    sheet({ title: 'Arpeggiator', body: [
      h('p', { class: 'small' }, 'Hold a chord and the arpeggiator plays its notes one after another, in time with the song. Great for chiptune and harp sounds. Recording captures the arpeggiated notes.'),
      h('div', { class: 'row' }, h('label', {}, 'On'), on),
      h('div', { class: 'row' }, h('label', {}, 'Direction'), mode),
      h('div', { class: 'row' }, h('label', {}, 'Speed'), rate),
      h('div', { class: 'row' }, h('label', {}, 'Range'), octs),
      h('div', { class: 'row' }, h('label', {}, 'Note length'), gate),
    ] });
  }
  function quantiseDialog() {
    const c = currentClip(); if (!c || c.kind !== 'notes') return;
    const grid = h('select', { class: 'field compact' }, NOTE_LENGTHS.filter(n => n.beats <= 1).map(n => h('option', { value: n.beats }, n.label)));
    grid.value = String(NOTE_LENGTHS.find(n => Math.abs(n.beats - ks().noteLen) < 1e-3 && n.beats <= 1)?.beats ?? 0.25);
    const strength = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: S().qStrength ?? 1 });
    const lengths = h('input', { type: 'checkbox', checked: !!S().qLengths });
    const human = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: S().qHuman ?? 0 });
    const sel = roll.selection;
    const s = sheet({ title: 'Quantise', body: [
      h('p', { class: 'small' }, `Moves ${sel.size ? 'the selected notes' : 'all notes in this clip'} onto the beat grid so the timing is tidy.`),
      h('div', { class: 'row' }, h('label', {}, 'Grid'), grid),
      h('div', { class: 'row' }, h('label', {}, 'Strength', h('small', { class: 'dim block' }, 'Less than 100% keeps some of your feel')), strength),
      h('div', { class: 'row' }, h('label', {}, 'Also tidy note lengths'), lengths),
      h('div', { class: 'row' }, h('label', {}, 'Humanise', h('small', { class: 'dim block' }, 'Tiny random timing and loudness changes so it sounds less robotic')), human),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: () => {
        S().qStrength = +strength.value; S().qLengths = lengths.checked; S().qHuman = +human.value; svc.saveSettings();
        doQuantise(+grid.value, +strength.value, lengths.checked, +human.value); s.close();
      } }, 'Quantise')),
    ] });
  }
  function doQuantise(grid = ks().noteLen, strength = S().qStrength ?? 1, lengths = !!S().qLengths, human = S().qHuman ?? 0) {
    const c = currentClip(); if (!c || c.kind !== 'notes') { toast('Open a note clip to quantise'); return; }
    const sel = new Set(roll.selection);
    app.edit('Quantise', p => {
      const f = findClip(p, c.id);
      const pick = n => !sel.size || sel.has(n.id);
      let q = quantize(f.c.notes.filter(pick), grid, { strength, lengths });
      if (human > 0) q = humanize(q, human);
      const map = new Map(q.map(n => [n.id, n]));
      f.c.notes = f.c.notes.map(n => map.get(n.id) || n);
    }, 'notes');
    toast('Quantised', { ms: 1200 });
  }
  let clipboard = null;
  function copyNotes() {
    const c = currentClip(); if (!c || c.kind !== 'notes') return;
    const sel = roll.selection;
    const ns = c.notes.filter(n => !sel.size || sel.has(n.id));
    if (!ns.length) return;
    const min = Math.min(...ns.map(n => n.start));
    clipboard = ns.map(n => ({ ...n, start: n.start - min }));
    toast(`Copied ${ns.length} note${ns.length > 1 ? 's' : ''}`, { ms: 1200 });
  }
  function pasteNotes() {
    const c = currentClip(); if (!c || !clipboard) { toast('Nothing to paste'); return; }
    let at = contentBeat(c, beatNow()); if (at == null) at = 0;
    at = Math.floor(at / ks().noteLen) * ks().noteLen;
    const ids = [];
    app.edit('Paste notes', p => { const f = findClip(p, c.id); for (const n of clipboard) { const id = uid(); ids.push(id); f.c.notes.push({ ...n, id, start: n.start + at }); } }, 'notes');
    roll.setSelection(ids);
  }
  function duplicateNotes() {
    const c = currentClip(); if (!c || c.kind !== 'notes') return;
    const sel = roll.selection;
    const ns = c.notes.filter(n => sel.size ? sel.has(n.id) : true);
    if (!ns.length) return;
    const span = Math.max(...ns.map(n => n.start + n.length)) - Math.min(...ns.map(n => n.start));
    const shift = Math.ceil(span / ks().noteLen - 1e-6) * ks().noteLen;
    const ids = [];
    app.edit('Duplicate notes', p => { const f = findClip(p, c.id); for (const n of ns) { const id = uid(); ids.push(id); f.c.notes.push({ ...n, id, start: n.start + shift }); } }, 'notes');
    roll.setSelection(ids);
  }
  function deleteNotes() {
    const c = currentClip(); if (!c || c.kind !== 'notes') return false;
    const sel = new Set(roll.selection);
    if (!sel.size) { toast('Select notes first (tap one, or use ⬚ to box-select)'); return false; }
    app.edit('Delete notes', p => { const f = findClip(p, c.id); f.c.notes = f.c.notes.filter(n => !sel.has(n.id)); }, 'notes');
    roll.clearSelection();
    return true;
  }
  function nudge(dBeat, dPitch) {
    const c = currentClip(); if (!c || c.kind !== 'notes' || !roll.selection.size) return false;
    const sel = new Set(roll.selection);
    app.edit('Nudge notes', p => { const f = findClip(p, c.id); for (const n of f.c.notes) if (sel.has(n.id)) { n.start = Math.max(0, n.start + dBeat); n.pitch = clamp(n.pitch + dPitch, 21, 108); } }, 'notes');
    return true;
  }

  function newInstrumentTrack() {
    const presets = builtInPresets();
    const make = (kind, preset) => {
      const instr = preset ? instrumentFromPreset(preset) : null;
      if (!instr) return;
      let id;
      app.edit('Add instrument track', p => {
        const name = kind === 'drums' ? 'Drums' : (preset.name.split(' ')[0] === 'Chip' ? 'Chip ' : '') + (preset.category === 'Bass' ? 'Bass' : preset.category === 'Lead' || preset.category === 'Chiptune' ? 'Lead' : preset.category);
        const t = newTrack(p, 'instrument', name, instr); id = t.id;
        p.tracks.push(t);
      });
      st.trackId = id; app.selectTrack(id); app.selection.clips.clear();
      renderAll();
    };
    menuSheet('New instrument track', [
      { icon: '🎛️', label: 'Synth: bass', action: () => make('synth', presets.synth.find(p => p.category === 'Bass')) },
      { icon: '🎛️', label: 'Synth: lead', action: () => make('synth', presets.synth.find(p => p.category === 'Lead')) },
      { icon: '🎛️', label: 'Synth: pad', action: () => make('synth', presets.synth.find(p => p.category === 'Pad')) },
      { icon: '🎛️', label: 'Synth: keys', action: () => make('synth', presets.synth.find(p => p.category === 'Keys')) },
      { icon: '👾', label: 'Chiptune lead', action: () => make('synth', presets.synth.find(p => p.name === 'Chip Lead')) },
      { icon: '🥁', label: 'Drum machine', action: () => make('drums', presets.drums[0]) },
      { icon: '🎚️', label: 'Sampler', hint: 'plays a Library sound across the keys', action: () => make('sampler', presets.sampler[0]) },
      { icon: '🔔', label: 'FM synth: bells & electric piano', hint: 'bright, clangy, metallic sounds', action: () => make('fm', (presets.fm || [])[0]) },
    ]);
  }

  /* ---------- computer keyboard ---------- */
  function onKey(e, down) {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if (!down) return false;
      const k = e.key.toLowerCase();
      if (k === 'c') { copyNotes(); return true; }
      if (k === 'v') { pasteNotes(); return true; }
      if (k === 'd') { duplicateNotes(); return true; }
      if (k === 'a') { roll.selectAll(); return true; }
      return false;
    }
    const k = e.key.toLowerCase();
    const map = isDrums() ? PC_DRUMS : PC_MAP;
    if (k in map) {
      if (e.repeat) return true;
      const pitch = isDrums() ? map[k] : ks().octave + map[k];
      if (down) { st.pcDown.set(k, pitch); press('pc', pitch, 0.8); }
      else if (st.pcDown.has(k)) { releaseKey('pc', st.pcDown.get(k)); st.pcDown.delete(k); }
      return true;
    }
    if (!down) return false;
    if (k === 'z' && !isDrums()) { shiftOct(-12); return true; }
    if (k === 'x' && !isDrums()) { shiftOct(12); return true; }
    if (k === 'r') { toggleRecord(); return true; }
    if (k === 'q') { doQuantise(); return true; }
    if (k === 'delete' || k === 'backspace') { if (st.step != null) { stepBack(); return true; } return deleteNotes(); }
    if (k === 'arrowleft') return nudge(-ks().noteLen, 0);
    if (k === 'arrowright') return nudge(ks().noteLen, 0);
    if (k === 'arrowup') return nudge(0, e.shiftKey ? 12 : 1);
    if (k === 'arrowdown') return nudge(0, e.shiftKey ? -12 : -1);
    if (k === 'escape' && st.step != null) { setStep(false); return true; }
    return false;
  }

  /* ---------- events ---------- */
  svc.transport.on(() => { if (st.rec && st.rec.live && !svc.transport.playing) finishRecord(); });
  let renderQueued = false;
  app.on('project', d => {
    if (!el.isConnected) return;
    if (d && d.live && d.kind === 'notes') { roll.markDirty(); return; }
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; if (!el.isConnected) return; renderBar(); renderMain(); if (d && (d.kind === 'meta' || d.kind === 'load' || d.kind === 'undo')) renderBottom(); });
  });
  app.on('selection', () => {
    const sel = app.track(app.selection.trackId);
    if (sel && sel.type === 'instrument' && !st.rec) st.trackId = sel.id; // follow the track selected anywhere (Arrange, tutorial…)
    if (el.isConnected && !st.rec) { renderBar(); renderMain(); }
  });
  window.addEventListener('resize', () => { if (el.isConnected) { renderBar(); renderBottom(); if (isDrums()) drumGrid.render(); } });
  let lastClipId = null, frameN = 0, lastKbPx = -1;

  return {
    id: 'keys', el,
    show() { renderAll(); },
    hide() { keyboard.releaseAll(); for (const [key, pch] of [...st.held]) releaseKey(key.split(':')[0], +key.split(':')[1]); st.arpHeld.clear(); if (st.step != null) setStep(false); },
    frame() {
      if (!el.isConnected) return;
      const c = currentClip(), id = c ? c.id : null;
      if (id !== lastClipId) { lastClipId = id; renderSub(); renderMain(); if (!isDrums()) requestAnimationFrame(() => roll.centreOnNotes(ks().octave + 12)); }
      const tr = svc.transport;
      // Replace takes: wipe the old notes the playhead has just passed (round the loop too).
      if (st.rec && st.rec.live && st.rec.wipeFrom != null && tr.playing && !tr.countingIn) {
        const b = beatNow(), last = st.rec.wipeAt ?? st.rec.wipeFrom, l = P().loop;
        if (b >= last) wipe(last, b);
        else if (l.on) { wipe(last, l.end); wipe(l.start, b); }
        st.rec.wipeAt = b;
      }
      if (st.rec && !(frameN++ % 6)) { const l = strip.querySelector('.rec-lbl'); if (l && l.textContent !== recLabel()) l.textContent = recLabel(); } // count-in / note count (in place: no rebuild under a finger)
      if (isDrums()) drumGrid.frame();
      else { if (tr.playing && c) roll.follow(contentBeat(c, beatNow())); roll.frame(); }
    },
    onKey, toggleRecord,
    get recording() { return !!st.rec; },
    // for tests
    _press: (p, v) => press('test', p, v), _release: p => releaseKey('test', p), _quantise: doQuantise,
  };
}
