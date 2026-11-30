// Record view: microphone / line-in recording.
// Quick sample capture (record → auto-trim → normalise → name → Library) and recording onto an audio track
// at the playhead (count-in, song playing or not, punch in/out on the loop region with one take per pass),
// input meter with clip warning, input gain, device choice, clean-recording toggles, monitoring, latency
// calibration. Recordings stay on this device.

import { h, toast, drawPeaks } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { mic, calibrateLatency, estimatedLatency } from '../engine/mic.js';
import * as T from '../engine/timeline.js';
import { saveChannels, samples } from '../storage/samples.js';
import { newTrack } from '../storage/projects.js';
import { autoTrim, normalizePeak, toMono, peakOf } from '../util/dsp.js';
import { computePeaks } from '../engine/analysis.js';
import { uid, fmtTime, clamp } from '../util/format.js';
import { openEditor } from './editor.js';

const OWN = { source: 'Own recording', author: '', licence: 'Own recording', url: '', notes: 'Recorded in Audio Lab.' };

export function createRecorderView() {
  const S = () => svc.settings;
  const rs = () => Object.assign({ mode: 'quick', deviceId: '', echoCancellation: false, noiseSuppression: false, autoGainControl: false, gainDb: 0, monitor: false, playSong: true, trim: true, normalise: true }, S().rec || {});
  const save = patch => { S().rec = { ...rs(), ...patch }; svc.saveSettings(); };
  const st = { busy: false, recording: false, started: 0, result: null, devices: [], trackId: null };
  const el = h('section', { class: 'view rec-view', 'aria-label': 'Record' });
  const meterFill = h('div', { class: 'in-fill' }), clipLight = h('div', { class: 'in-clip', title: 'Too loud! Turn the input gain down' });
  const timer = h('div', { class: 'rec-timer' }, '0:00.0');

  const latency = () => (S().latencyMs != null ? S().latencyMs / 1000 : estimatedLatency());

  async function allow() {
    try {
      st.busy = true; render();
      const r = rs();
      const info = await mic.start(r);
      st.devices = await mic.devices();
      st.label = info.label;
      const out = engine.ctx.outputLatency || 0;
      if (out > 0.12) toast('Your audio output has a big delay (Bluetooth headphones?). Recording will still line up after you calibrate latency, but wired headphones feel much better.', { type: 'warn', ms: 8000 });
    } catch (e) {
      const msg = e && e.name === 'NotAllowedError' ? 'Microphone permission was refused. You can allow it in the browser\'s site settings (the padlock icon by the address).' : (e.message || String(e));
      toast(msg, { type: 'error', ms: 8000 });
    } finally { st.busy = false; render(); }
  }
  async function reopen() { if (!mic.open) return; const r = rs(); try { await mic.start(r); } catch (e) { toast(e.message, { type: 'error' }); } render(); }

  /* ---------- quick sample ---------- */
  async function quickToggle() {
    if (!st.recording) {
      st.result = null; mic.clipped = false;
      mic.record(); st.recording = true; st.started = performance.now(); render(); return;
    }
    st.recording = false;
    const rec = await mic.finish();
    let ch = rec.channels;
    if (!ch[0].length) { toast('Nothing was recorded'); render(); return; }
    // most phone mics are mono duplicated to two channels: store one channel
    if (ch.length > 1) { let diff = 0; for (let i = 0; i < ch[0].length; i += 7) diff = Math.max(diff, Math.abs(ch[0][i] - ch[1][i])); if (diff < 1e-3) ch = toMono(ch); }
    const raw = ch;
    const r = rs();
    if (r.trim) { const t = autoTrim(ch, rec.sampleRate, -45); if (t.empty) toast('That was very quiet: nothing was louder than the silence threshold, so nothing was trimmed.', { type: 'warn' }); else ch = t.channels; }
    if (r.normalise) ch = normalizePeak(ch, -1);
    st.result = { channels: ch, raw, sampleRate: rec.sampleRate, name: `Recording ${samples.all().filter(s => s.origin === 'recording').length + 1}` };
    render();
  }
  async function saveQuick(openInEditor) {
    const r = st.result; if (!r) return;
    const name = (el.querySelector('.rec-name') || {}).value || r.name;
    const tags = ((el.querySelector('.rec-tags') || {}).value || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
    try {
      const rec = await saveChannels(r.channels, r.sampleRate, { name, tags: tags.length ? tags : ['recording'], licence: { ...OWN }, origin: 'recording' });
      st.result = null; render();
      toast(`"${rec.name}" saved to your Library`, { type: 'ok', action: { label: 'Show', fn: () => svc.showView('library') } });
      if (openInEditor) openEditor(rec.id);
    } catch (e) { toast(e.isQuota ? e.message : 'Save failed: ' + (e.message || e), { type: 'error', ms: 8000 }); }
  }

  /* ---------- record onto a track ---------- */
  const audioTracks = () => app.project.tracks.filter(t => t.type === 'audio');
  function targetTrack() {
    let t = app.track(st.trackId);
    if (!t || t.type !== 'audio') { const sel = app.track(app.selection.trackId); t = sel && sel.type === 'audio' ? sel : audioTracks()[0]; }
    st.trackId = t ? t.id : null;
    return t;
  }
  async function trackToggle() {
    const tr = svc.transport;
    if (st.recording) { tr.stop(); return; }
    if (!targetTrack()) app.edit('Add audio track', p => { const t = newTrack(p, 'audio', 'Recording'); p.tracks.push(t); st.trackId = t.id; });
    const p = app.project, loop = tr.loopRange(p);
    const punch = !!loop;
    const from = punch ? loop.start : tr.positionSec;
    mic.clipped = false;
    if (tr.playing) tr.stop();
    tr.anchorLog = [];
    tr.holdOpen = true;
    const muteAll = !rs().playSong;
    st.mutedSong = muteAll;
    if (muteAll) engine.monitor.gain.setTargetAtTime(0, engine.ctx.currentTime, 0.01);
    if (!tr.metronome) { tr.setMetronome(true); st.metroWas = false; } else st.metroWas = true;
    mic.record();
    st.recording = true; st.started = performance.now(); st.punch = punch; st.from = from;
    render();
    await tr.play(from, { countInBars: (S().keys || {}).countIn ?? 1 });
    st.live = true;
  }
  async function finishTrackRecording() {
    if (!st.recording || !st.live) return;
    st.recording = false; st.live = false;
    const tr = svc.transport;
    tr.holdOpen = false;
    if (!st.metroWas) tr.setMetronome(false);
    if (st.mutedSong) engine.setVolumes({ master: S().masterVolume, metronome: S().metronomeVolume, preview: KDL.getSettings().previewVolume });
    const rec = await mic.finish();
    render();
    if (!rec || !rec.channels[0].length) { toast('Nothing was recorded'); return; }
    let ch = rec.channels;
    if (ch.length > 1) { let diff = 0; for (let i = 0; i < ch[0].length; i += 7) diff = Math.max(diff, Math.abs(ch[0][i] - ch[1][i])); if (diff < 1e-3) ch = toMono(ch); }
    const sr = rec.sampleRate, lat = latency();
    const log = tr.anchorLog.slice();
    if (!log.length) { toast('Recording stopped before the song started.'); return; }
    // segments of the recording between transport jumps (loop wraps), corrected for latency
    const idx = t => Math.round((t + lat - rec.t0) * sr);
    const segs = [];
    for (let k = 0; k < log.length; k++) {
      const a = Math.max(0, idx(log[k].ctx)), b = Math.min(ch[0].length, k + 1 < log.length ? idx(log[k + 1].ctx) : ch[0].length);
      if (b - a > sr * 0.05) segs.push({ song: log[k].song, a, b });
    }
    if (!segs.length) { toast('Too short to keep.'); return; }
    const p = app.project, trackId = targetTrack().id;
    const name = targetTrack().name;
    const loop = st.punch ? tr.loopRange(p) : null;
    const takes = [];
    let clipStartSec, clipLenSec;
    if (loop) {
      const L = Math.round((loop.end - loop.start) * sr);
      for (const sgm of segs) {
        const offsetIn = Math.round((sgm.song - loop.start) * sr); // first pass may start late
        if (sgm.b - sgm.a < L * 0.5 && segs.length > 1) continue; // drop the unfinished last pass
        const take = ch.map(c => { const o = new Float32Array(L); o.set(c.subarray(sgm.a, Math.min(sgm.b, sgm.a + L - offsetIn)), Math.max(0, offsetIn)); return o; });
        takes.push(take);
      }
      clipStartSec = loop.start; clipLenSec = loop.end - loop.start;
    } else {
      const sgm = segs[0];
      takes.push(ch.map(c => c.slice(sgm.a, sgm.b)));
      clipStartSec = sgm.song; clipLenSec = (sgm.b - sgm.a) / sr;
    }
    if (!takes.length) { toast('No complete pass to keep. Let it play through the loop at least once.'); return; }
    if (takes.every(t => peakOf(t) < 0.003)) toast('The recording is almost silent. Check the input meter moves when you make a sound.', { type: 'warn', ms: 6000 });
    const ids = [];
    for (let i = 0; i < takes.length; i++) {
      const r = await saveChannels(takes[i], sr, { name: `${name} take ${i + 1}`, tags: ['take'], licence: { ...OWN }, origin: 'take' });
      ids.push(r.id);
    }
    const spb = T.spb(p);
    const clip = { id: uid(), sampleId: ids[ids.length - 1], takes: ids, start: clipStartSec / spb, length: clipLenSec / spb, offset: 0, phase: 0, gainDb: 0, fadeIn: 0, fadeOut: 0, rate: 1, loop: false, reverse: false, name: `${name} (take ${ids.length})` };
    app.edit('Record audio', q => {
      const t = q.tracks.find(x => x.id === trackId);
      if (loop) t.clips = t.clips.filter(c => c.start + c.length <= clip.start + 1e-6 || c.start >= clip.start + clip.length - 1e-6); // punch replaces the loop region
      t.clips.push(clip);
    });
    app.selectClips([clip.id]);
    toast(takes.length > 1 ? `Kept ${takes.length} takes. Pick the best one in Arrange (select the clip → Takes).` : 'Recorded onto ' + name, { type: 'ok', ms: 5000 });
  }

  /* ---------- latency ---------- */
  async function calibrate() {
    if (!mic.open) { toast('Allow the microphone first'); return; }
    st.busy = true; render();
    toast('Calibrating: you will hear 6 clicks. Keep quiet and use the speaker, not headphones.', { ms: 4000 });
    try {
      const r = await calibrateLatency();
      if (r.ok) {
        S().latencyMs = Math.round(r.latency * 1000); svc.saveSettings();
        toast(`Latency measured: ${S().latencyMs} ms${r.latency > 0.15 ? ' (that is high: Bluetooth? Wired headphones are better for recording)' : ''}.`, { type: r.latency > 0.15 ? 'warn' : 'ok', ms: 6000 });
      } else toast(r.reason, { type: 'warn', ms: 7000 });
    } catch (e) { toast(e.message || 'Calibration failed', { type: 'error' }); }
    finally { st.busy = false; render(); }
  }

  /* ---------- rendering ---------- */
  function render() {
    const r = rs();
    if (!mic.open) {
      el.replaceChildren(h('div', { class: 'rec-intro' },
        h('div', { class: 'big-emoji' }, '🎙️'), h('h2', {}, 'Record sounds and music'),
        h('p', {}, 'Record your voice, an instrument, or foley like footsteps, doors and grunts. To do that, Audio Lab needs to use your microphone.'),
        h('p', { class: 'small' }, '🔒 Recordings stay on this device. Audio Lab never uploads anything.'),
        h('button', { class: 'btn big', disabled: st.busy, onclick: allow }, st.busy ? 'Asking…' : '🎙 Allow the microphone'),
        h('p', { class: 'small dim' }, 'Tip: wired headphones stop the song leaking into your recording.')));
      return;
    }
    const devSel = h('select', { class: 'field compact', 'aria-label': 'Input device' }, h('option', { value: '' }, 'Default microphone'), ...st.devices.map(d => h('option', { value: d.deviceId }, d.label || 'Microphone')));
    devSel.value = r.deviceId; devSel.onchange = () => { save({ deviceId: devSel.value }); reopen(); };
    const gain = h('input', { type: 'range', min: -24, max: 24, step: 0.5, value: r.gainDb, 'aria-label': 'Input gain' });
    const gainLbl = h('span', { class: 'val small' }, (r.gainDb > 0 ? '+' : '') + r.gainDb + ' dB');
    gain.oninput = () => { mic.setGain(+gain.value); gainLbl.textContent = (gain.value > 0 ? '+' : '') + gain.value + ' dB'; };
    gain.onchange = () => save({ gainDb: +gain.value });
    const tog = (key, label, hint, after) => { const c = h('input', { type: 'checkbox', checked: !!r[key] }); c.onchange = () => { save({ [key]: c.checked }); after && after(c.checked); }; return h('label', { class: 'check-row' }, c, h('span', {}, label, hint ? h('small', {}, hint) : null)); };
    const modeSeg = h('div', { class: 'seg' }, [['quick', '⚡ Quick sample'], ['track', '🎞 Onto a track']].map(([v, l]) => h('button', { class: 'seg-btn' + (r.mode === v ? ' on' : ''), disabled: st.recording, onclick: () => { save({ mode: v }); render(); } }, l)));
    const big = h('button', { class: 'rec-big' + (st.recording ? ' on' : ''), disabled: st.busy, 'aria-label': st.recording ? 'Stop recording' : 'Record', onclick: () => r.mode === 'quick' ? quickToggle() : trackToggle() }, st.recording ? '■' : '●');
    const latLbl = S().latencyMs != null ? `${S().latencyMs} ms (measured)` : `~${Math.round(estimatedLatency() * 1000)} ms (estimate)`;
    const latSlider = h('input', { type: 'range', min: 0, max: 400, step: 1, value: S().latencyMs ?? Math.round(estimatedLatency() * 1000), 'aria-label': 'Latency offset' });
    const latOut = h('span', { class: 'val small' }, latLbl);
    latSlider.oninput = () => { latOut.textContent = latSlider.value + ' ms (manual)'; };
    latSlider.onchange = () => { S().latencyMs = +latSlider.value; svc.saveSettings(); };

    const main = [];
    if (r.mode === 'quick') {
      main.push(h('p', { class: 'small' }, 'Press ●, make your sound, press ■. Audio Lab trims the silence, sets the level and lets you name it. It goes straight into your Library, ready to use or slice.'));
      if (st.result) {
        const cv = h('canvas', { class: 'rec-wave' });
        const res = st.result;
        main.push(h('div', { class: 'rec-result' }, cv,
          h('div', { class: 'small dim' }, `${fmtTime(res.channels[0].length / res.sampleRate, 2)} · ${res.channels.length > 1 ? 'stereo' : 'mono'}`),
          h('label', { class: 'form-row' }, h('span', {}, 'Name'), h('input', { class: 'field rec-name', value: res.name })),
          h('label', { class: 'form-row' }, h('span', {}, 'Tags'), h('input', { class: 'field rec-tags', placeholder: 'e.g. foley, footsteps' })),
          h('div', { class: 'btn-row left' },
            h('button', { class: 'btn ghost', onclick: () => playBuffer(res) }, '▶ Listen'),
            h('button', { class: 'btn', onclick: () => saveQuick(false) }, '💾 Save to Library'),
            h('button', { class: 'btn ghost', onclick: () => saveQuick(true) }, '✂ Save & edit'),
            h('button', { class: 'btn ghost', onclick: () => { st.result = null; render(); } }, '🗑 Discard'))));
        requestAnimationFrame(() => drawPeaks(cv, computePeaks({ numberOfChannels: res.channels.length, length: res.channels[0].length, sampleRate: res.sampleRate, getChannelData: c => res.channels[c] }), '#2fd3a0'));
      }
      main.push(tog('trim', 'Auto-trim silence', 'Cuts the quiet bits at the start and end'), tog('normalise', 'Normalise', 'Sets the loudest point to −1 dB'));
    } else {
      const t = targetTrack();
      const tSel = h('select', { class: 'field compact', 'aria-label': 'Record onto track' }, ...audioTracks().map(x => h('option', { value: x.id }, x.name)), h('option', { value: '__new' }, '＋ New audio track'));
      tSel.value = t ? t.id : '__new';
      tSel.onchange = () => { if (tSel.value === '__new') app.edit('Add audio track', p => { const nt = newTrack(p, 'audio', 'Recording'); p.tracks.push(nt); st.trackId = nt.id; }); else st.trackId = tSel.value; render(); };
      const loop = svc.transport.loopRange(app.project);
      main.push(
        h('div', { class: 'row' }, h('label', {}, 'Record onto'), tSel),
        tog('playSong', 'Play the song while recording', 'Turn off to record on your own (the metronome still plays)'),
        h('p', { class: 'small' }, loop
          ? `Punch in/out: looping is on, so recording happens inside the loop region (bar ${Math.floor(app.project.loop.start / T.beatsPerBar(app.project)) + 1}–${Math.floor(app.project.loop.end / T.beatsPerBar(app.project)) + 1}). Every pass becomes a take. Pick the best one afterwards.`
          : 'Recording starts at the playhead after the count-in. Turn looping on to punch in on a loop region and record several takes.'));
    }
    el.replaceChildren(h('div', { class: 'rec-wrap' },
      h('div', { class: 'rec-top' }, modeSeg, h('div', { class: 'spacer' }), h('button', { class: 'tool-btn icon-only', onclick: () => svc.openHelp('record'), 'aria-label': 'Help' }, '?')),
      h('div', { class: 'rec-meter' }, h('span', { class: 'small' }, 'Input'), h('div', { class: 'in-bar' }, meterFill), clipLight),
      h('div', { class: 'rec-center' }, big, timer),
      ...main,
      h('details', { class: 'rec-settings' }, h('summary', {}, '⚙ Input settings & latency'),
        h('div', { class: 'row' }, h('label', {}, 'Input'), devSel),
        h('div', { class: 'row' }, h('label', {}, 'Input gain'), gain, gainLbl),
        tog('monitor', 'Hear yourself (monitoring)', 'Use headphones, or you will get loud feedback', on => mic.setMonitor(on)),
        tog('echoCancellation', 'Echo cancellation', 'Off = cleaner recordings. On if you can\'t use headphones.', reopen),
        tog('noiseSuppression', 'Noise suppression', 'Off = natural sound. On to reduce hiss and hum.', reopen),
        tog('autoGainControl', 'Automatic level', 'Off = steady level. On lets the device adjust loudness.', reopen),
        h('div', { class: 'row' }, h('label', {}, 'Latency offset', h('small', { class: 'dim block' }, 'How late recordings arrive. Calibrate once per device/headphones.')), latSlider, latOut),
        h('div', { class: 'btn-row left' }, h('button', { class: 'btn ghost', disabled: st.busy || st.recording, onclick: calibrate }, '🎯 Calibrate latency')),
        h('p', { class: 'small dim' }, 'Bluetooth headphones add a lot of delay (often 150–300 ms). Calibrate with them on, or use wired ones for recording.')),
      h('p', { class: 'small dim' }, '🔒 Recordings are saved only on this device.')));
  }

  function playBuffer(res) {
    engine.stopPreview();
    const b = engine.ctx.createBuffer(res.channels.length, res.channels[0].length, res.sampleRate);
    res.channels.forEach((c, i) => b.copyToChannel(c, i));
    const src = engine.ctx.createBufferSource(); src.buffer = b; src.connect(engine.previewGain); src.start();
    engine.preview = { src, id: 'rec' };
  }

  svc.transport.on(() => { if (st.recording && st.live && !svc.transport.playing) finishTrackRecording(); });

  return {
    id: 'record', el,
    show() { render(); },
    hide() {},
    frame(now) {
      if (!el.isConnected || !mic.open) return;
      meterFill.style.transform = `scaleX(${clamp((20 * Math.log10(Math.max(1e-4, mic.peak)) + 60) / 60, 0, 1)})`;
      clipLight.classList.toggle('on', mic.clipped);
      if (st.recording) timer.textContent = fmtTime((performance.now() - st.started) / 1000, 1);
    },
    get recording() { return st.recording; },
    toggle() { if (!mic.open) return allow(); return rs().mode === 'quick' ? quickToggle() : trackToggle(); },
  };
}
