// Export panel: render to WAV (16/24-bit, 44.1/48 kHz, mono/stereo) with OfflineAudioContext,
// plus a Kralnu asset JSON (BPM, key, loop points, credits) for the game.

import { h, sheet, toast, downloadBlob } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { renderProject } from '../engine/render.js';
import * as T from '../engine/timeline.js';
import { encodeWAV } from '../util/wav.js';
import { buildCredits } from '../util/credits.js';
import { samples } from '../storage/samples.js';
import { fmtTime, slug, gainToDb } from '../util/format.js';
import { LOUDNESS_TARGETS, measureLoudness } from '../util/loudness.js';

export function openExport() {
  const p = app.project;
  const prefs = Object.assign({ range: 'song', bits: 16, rate: 44100, channels: 'stereo', fade: true, level: 'off', json: true }, svc.settings.exportPrefs || {});
  if (prefs.normalize && !prefs.level) prefs.level = 'peak';
  const hasLoop = p.loop.end > p.loop.start;
  if (prefs.range === 'loop' && !hasLoop) prefs.range = 'song';

  const radio = (name, options, value, onChange) => h('div', { class: 'seg' }, options.map(([v, l, disabled]) => {
    const b = h('button', { class: 'seg-btn' + (String(value) === String(v) ? ' on' : ''), disabled, onclick: () => { b.parentNode.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('on', x === b)); onChange(v); update(); } }, l);
    return b;
  }));
  const check = (label, key, hint) => {
    const c = h('input', { type: 'checkbox', checked: !!prefs[key] });
    c.onchange = () => { prefs[key] = c.checked; update(); };
    return h('label', { class: 'check-row' }, c, h('span', {}, label, hint ? h('small', {}, hint) : null));
  };
  const info = h('div', { class: 'export-info' });
  const levelSel = h('select', { class: 'field compact', 'aria-label': 'Level' },
    h('option', { value: 'off' }, 'As mixed'), h('option', { value: 'peak' }, 'Peak to −1 dB'),
    ...LOUDNESS_TARGETS.map(t => h('option', { value: t.id }, `${t.label} (${t.lufs} LUFS)`)));
  levelSel.value = prefs.level;
  levelSel.onchange = () => { prefs.level = levelSel.value; };
  const result = h('div', { class: 'export-result' });
  const go = h('button', { class: 'btn big', onclick: () => run() }, '⤓ Export WAV');
  const fadeRow = check('Add a short fade-out at the end', 'fade', 'Off automatically for loops so they repeat seamlessly');

  function range() {
    if (prefs.range === 'loop') return { from: p.loop.start, to: p.loop.end, loop: true, tag: 'loop' };
    return { from: 0, to: T.songEndBeat(p), loop: false, tag: 'song' };
  }
  function update() {
    const r = range();
    const sec = T.beatToSec(p, r.to - r.from);
    const bars = (r.to - r.from) / T.beatsPerBar(p);
    const anySolo = p.tracks.some(t => t.solo), muted = p.tracks.filter(t => t.mute).length;
    const est = Math.round(sec * prefs.rate * (prefs.channels === 'stereo' ? 2 : 1) * prefs.bits / 8 / 1024);
    info.replaceChildren(
      h('div', {}, h('strong', {}, filename('wav')), ''),
      h('div', { class: 'dim small' }, `${fmtTime(sec, 2)} · ${+bars.toFixed(2)} bars at ${p.bpm} BPM · about ${est > 1024 ? (est / 1024).toFixed(1) + ' MB' : est + ' KB'}`),
      r.loop ? h('div', { class: 'dim small' }, `Loop-ready: exactly ${Math.round(sec * prefs.rate)} samples long, effect tails wrap round to the start, loop points saved in the file and the JSON.`) : null,
      (anySolo || muted) ? h('div', { class: 'warn small' }, `Note: ${anySolo ? 'solo is on' : `${muted} muted track(s)`} – the export matches what you hear.`) : null,
      p.master.limiter.on ? null : h('div', { class: 'warn small' }, 'The master limiter is off, so loud parts could clip.'));
    fadeRow.classList.toggle('disabled', r.loop);
  }
  function filename(ext) {
    const r = range();
    return `${slug(p.name)}_${r.tag}_${Math.round(p.bpm)}bpm.${ext}`;
  }

  async function run() {
    svc.settings.exportPrefs = { ...prefs }; svc.saveSettings();
    const r = range();
    go.disabled = true; go.textContent = 'Rendering…';
    result.replaceChildren(h('div', { class: 'dim' }, 'Rendering faster than real time…'));
    try {
      await engine.init();
      const t0 = performance.now();
      const out = await renderProject(p, {
        fromBeat: r.from, toBeat: r.to, sampleRate: prefs.rate, loop: r.loop,
        tailSec: r.loop ? 2 : 0, fadeOutSec: prefs.fade && !r.loop ? 0.05 : 0,
        normalizePeakDb: prefs.level === 'peak' ? -1 : null, mono: prefs.channels === 'mono',
        normalizeLufs: (LOUDNESS_TARGETS.find(t => t.id === prefs.level) || {}).lufs ?? null,
      });
      const ms = performance.now() - t0;
      const wav = encodeWAV(out.channels, out.sampleRate, prefs.bits, r.loop ? { loopStart: 0, loopEnd: out.length } : {});
      const wavName = filename('wav');
      const blob = new Blob([wav], { type: 'audio/wav' });
      downloadBlob(blob, wavName);
      let asset = null;
      if (prefs.json) {
        asset = makeAssetJSON(p, r, out, prefs, wavName);
        setTimeout(() => downloadBlob(new Blob([JSON.stringify(asset, null, 2)], { type: 'application/json' }), filename('json')), 400);
      }
      const peakDb = gainToDb(out.peak);
      const lufs = measureLoudness(out.channels, out.sampleRate).integrated;
      result.replaceChildren(
        h('div', { class: 'ok-box' },
          h('div', {}, `✅ Exported ${wavName}${asset ? ' + .json' : ''}`),
          h('div', { class: 'small dim' }, `Peak ${out.peak > 0 ? peakDb.toFixed(1) + ' dBFS' : 'silent'} ${out.peak <= 1 ? '· no clipping' : '· ⚠ clipped'} · loudness ${Number.isFinite(lufs) ? lufs.toFixed(1) + ' LUFS' : '–'} · rendered in ${(ms / 1000).toFixed(1)} s`),
          h('div', { class: 'btn-row left' },
            h('button', { class: 'btn ghost', onclick: () => auditionBlob(out) }, '▶ Listen'),
            r.loop ? h('button', { class: 'btn ghost', onclick: () => auditionBlob(out, true) }, '🔁 Listen looped') : null,
            h('button', { class: 'btn ghost', onclick: () => downloadBlob(blob, wavName) }, '⤓ Download again'))));
      if (out.peak === 0) toast('The export is silent. Are all tracks muted, or is the range empty?', { type: 'warn', ms: 6000 });
    } catch (e) {
      console.error(e);
      result.replaceChildren(h('div', { class: 'warn' }, 'Export failed: ' + (e.message || e)));
    } finally {
      go.disabled = false; go.textContent = '⤓ Export WAV';
    }
  }

  const s = sheet({
    title: 'Export', wide: true,
    onClose: () => engine.stopPreview(),
    body: [
      h('h3', {}, 'What to export'),
      radio('range', [['song', 'Whole song'], ['loop', 'Loop region', !hasLoop]], prefs.range, v => { prefs.range = v; }),
      hasLoop ? null : h('p', { class: 'small' }, 'Tip: drag across the top strip of the Arrange ruler to set a loop region, then export a game-ready loop.'),
      h('h3', {}, 'Format'),
      h('div', { class: 'export-grid' },
        radio('bits', [[16, '16-bit'], [24, '24-bit']], prefs.bits, v => { prefs.bits = +v; }),
        radio('rate', [[44100, '44.1 kHz'], [48000, '48 kHz']], prefs.rate, v => { prefs.rate = +v; }),
        radio('ch', [['stereo', 'Stereo'], ['mono', 'Mono']], prefs.channels, v => { prefs.channels = v; })),
      h('p', { class: 'small' }, '16-bit / 44.1 kHz is perfect for games. Mono halves the file size and is fine for most sound effects. Compressed formats (OGG/Opus) are coming in Phase 4.'),
      h('h3', {}, 'Options'),
      fadeRow,
      h('div', { class: 'row' }, h('label', {}, 'Level', h('small', { class: 'dim block' }, 'Normalise to a game loudness target (LUFS), or just raise the peak. The limiter keeps it from clipping.')), levelSel),
      check('Also save a Kralnu asset JSON', 'json', 'BPM, key, length, loop points and credits for your game code'),
      info, go, result,
    ],
  });
  update();
  return s;
}

function makeAssetJSON(p, r, out, prefs, wavName) {
  const used = new Set(); for (const t of p.tracks) for (const c of t.clips) used.add(c.sampleId);
  const credits = buildCredits([...used].map(id => samples.get(id)).filter(Boolean), `Audio credits – ${p.name}`);
  const sec = out.length / out.sampleRate;
  const data = {
    file: wavName, format: { container: 'wav', bitDepth: prefs.bits, sampleRate: out.sampleRate, channels: out.channels.length },
    bpm: p.bpm, timeSignature: p.timeSig, key: p.key,
    durationSec: +sec.toFixed(6), lengthSamples: out.length,
    range: { kind: r.tag, startBeat: r.from, endBeat: r.to },
    loop: r.loop ? { startSample: 0, endSample: out.length, startSec: 0, endSec: +sec.toFixed(6), seamless: true } : null,
    markers: p.markers.filter(m => m.beat >= r.from && m.beat <= r.to).map(m => ({ name: m.name, beat: m.beat - r.from, sec: +T.beatToSec(p, m.beat - r.from).toFixed(6) })),
    layers: [],
    peakDbfs: out.peak > 0 ? +gainToDb(out.peak).toFixed(2) : null,
    loudnessLufs: (() => { const v = measureLoudness(out.channels, out.sampleRate).integrated; return Number.isFinite(v) ? +v.toFixed(2) : null; })(),
    credits: { text: credits.text, markdown: credits.markdown, count: credits.count },
    project: { id: p.id, name: p.name },
  };
  return window.KDL ? KDL.makeAsset('track', p.name, data, { tool: 'audio-lab' }) : { kdl: 1, type: 'track', name: p.name, tool: 'audio-lab', data };
}

/** Play a rendered result through the preview channel. */
async function auditionBlob(out, loop = false) {
  await engine.unlock();
  engine.stopPreview();
  const ctx = engine.ctx;
  const b = ctx.createBuffer(out.channels.length, out.length, out.sampleRate);
  out.channels.forEach((c, i) => b.copyToChannel(c, i));
  const src = ctx.createBufferSource();
  src.buffer = b; src.loop = loop;
  src.connect(engine.previewGain);
  src.start();
  engine.preview = { src, id: 'export' };
}
