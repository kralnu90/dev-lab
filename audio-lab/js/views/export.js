// Export panel. What: the mix, stems (each track or group bus), the adaptive layer set, or every marker region
// (batch). Range: whole song or loop region (sample-accurate loop). Format: WAV (own encoder, 16/24-bit,
// 44.1/48 kHz) or compressed Opus/Ogg (browser-dependent). Every export can add a Kralnu asset JSON.

import { h, sheet, toast, downloadBlob } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { renderProject, peakOf, softLimitInPlace } from '../engine/render.js';
import * as T from '../engine/timeline.js';
import { encodeWAV } from '../util/wav.js';
import { buildCredits } from '../util/credits.js';
import { samples } from '../storage/samples.js';
import { fmtTime, slug, gainToDb } from '../util/format.js';
import { LOUDNESS_TARGETS, measureLoudness } from '../util/loudness.js';
import { adaptiveOf, tracksByLayer, layerSetJSON } from '../engine/layers.js';
import { makeZip } from '../util/zip.js';
import { compressedSupport, encodeOggOpus, encodeWithRecorder } from '../util/compress.js';

const WHAT = [['mix', 'Mix'], ['stems', 'Stems'], ['layers', 'Layer set'], ['regions', 'Marker regions']];

/** Regions between markers (each runs to the next marker or the song end), plus the loop region. */
export function markerRegions(p) {
  const end = T.songEndBeat(p), ms = [...p.markers].sort((a, b) => a.beat - b.beat).filter(m => m.beat < end);
  const out = ms.map((m, i) => ({ id: 'm' + i, name: m.name || `Region ${i + 1}`, from: m.beat, to: i + 1 < ms.length ? ms[i + 1].beat : end, loop: false }));
  if (p.loop.end > p.loop.start) out.push({ id: 'loop', name: 'Loop region', from: p.loop.start, to: p.loop.end, loop: true });
  return out.filter(r => r.to - r.from > 1e-6);
}

/** The stem groups: [{ id, name, trackIds, layer? }]. */
export function stemGroups(p, by = 'tracks') {
  const hasContent = t => t.clips.length > 0 || T.isFrozen(t);
  if (by === 'groups') {
    const out = [];
    for (const b of p.buses || []) { const ids = p.tracks.filter(t => t.output === b.id && hasContent(t)).map(t => t.id); if (ids.length) out.push({ id: b.id, name: b.name, trackIds: ids }); }
    const rest = p.tracks.filter(t => !(t.output && t.output !== 'master' && (p.buses || []).some(b => b.id === t.output)) && hasContent(t)).map(t => t.id);
    if (rest.length) out.push({ id: 'ungrouped', name: out.length ? 'Other tracks' : 'All tracks', trackIds: rest });
    return out;
  }
  if (by === 'layers') {
    const { layers } = adaptiveOf(p), map = tracksByLayer(p), out = [];
    if (map.always.length) out.push({ id: 'always', name: 'Base', trackIds: map.always, layer: null });
    for (const l of layers) if (map[l.id].length) out.push({ id: l.id, name: l.name, trackIds: map[l.id], layer: l.name });
    return out;
  }
  return p.tracks.filter(hasContent).map(t => ({ id: t.id, name: t.name, trackIds: [t.id], muted: t.mute }));
}

export function openExport(opts = {}) {
  const p = app.project;
  const prefs = Object.assign({ what: 'mix', range: 'song', bits: 16, rate: 44100, channels: 'stereo', fade: true, level: 'off', json: true, format: 'wav', kbps: 128, stemsBy: 'tracks', zip: true }, svc.settings.exportPrefs || {});
  if (prefs.normalize && !prefs.level) prefs.level = 'peak';
  if (opts.what) prefs.what = opts.what;
  if (!WHAT.some(([v]) => v === prefs.what)) prefs.what = 'mix';
  const hasLoop = p.loop.end > p.loop.start;
  if (prefs.range === 'loop' && !hasLoop) prefs.range = 'song';
  if (opts.what === 'layers' && hasLoop) prefs.range = 'loop';
  let support = null;
  compressedSupport(2).then(s => { support = s; update(); });
  const regionPick = new Map(), stemPick = new Map();

  const radio = (options, value, onChange) => h('div', { class: 'seg' }, options.map(([v, l, disabled]) => {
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
  levelSel.onchange = () => { prefs.level = levelSel.value; update(); };
  const result = h('div', { class: 'export-result' });
  const go = h('button', { class: 'btn big', onclick: () => run() });
  const fadeRow = check('Add a short fade-out at the end', 'fade', 'Off automatically for loops so they repeat seamlessly');
  const whatBox = h('div', {}), rangeBox = h('div', {}), fmtBox = h('div', {}), levelHint = h('small', { class: 'dim block' });
  const zipRow = check('Download as one .zip', 'zip', 'One tap instead of many downloads (recommended)');

  const range = () => prefs.range === 'loop' && hasLoop ? { from: p.loop.start, to: p.loop.end, loop: true, tag: 'loop' } : { from: 0, to: T.songEndBeat(p), loop: false, tag: 'song' };
  const ext = () => prefs.format === 'ogg' ? 'ogg' : 'wav';
  const base = () => `${slug(p.name)}_${range().tag}_${Math.round(p.bpm)}bpm`;

  function renderWhat() {
    const kids = [];
    if (prefs.what === 'stems') {
      const hasGroups = (p.buses || []).some(b => p.tracks.some(t => t.output === b.id));
      kids.push(h('p', { class: 'small' }, 'Stems are separate files (melody, drums, bass…) that line up exactly, so a game or video editor can fade them independently. They add up to your mix.'),
        h('div', { class: 'row' }, h('label', {}, 'One file per'), radio([['tracks', 'Track'], ['groups', 'Group bus', !hasGroups]], prefs.stemsBy, v => { prefs.stemsBy = v; renderWhat(); })));
      if (prefs.stemsBy === 'tracks') {
        const gs = stemGroups(p, 'tracks');
        kids.push(h('div', { class: 'bounce-list' }, gs.map(g => {
          if (!stemPick.has(g.id)) stemPick.set(g.id, !g.muted);
          const c = h('input', { type: 'checkbox', checked: stemPick.get(g.id) }); c.onchange = () => { stemPick.set(g.id, c.checked); update(); };
          return h('label', { class: 'check-row' }, c, h('span', {}, g.name));
        })));
      } else kids.push(h('p', { class: 'small dim' }, stemGroups(p, 'groups').map(g => `${g.name}: ${g.trackIds.length} track${g.trackIds.length === 1 ? '' : 's'}`).join(' · ')));
    } else if (prefs.what === 'layers') {
      const gs = stemGroups(p, 'layers'), { mode } = adaptiveOf(p);
      kids.push(h('p', { class: 'small' }, 'The adaptive layer set: one file per layer (plus the always-on base), all exactly the same length, and a JSON telling the game how to blend them.'),
        gs.some(g => g.layer) ? h('ul', { class: 'help-list' }, gs.map(g => h('li', {}, h('strong', {}, g.name), `: ${g.trackIds.map(id => (p.tracks.find(t => t.id === id) || {}).name).join(', ')}`)))
          : h('p', { class: 'warn small' }, 'No tracks are in a layer yet. Set them up in the 🎮 Game view first.'),
        h('p', { class: 'small dim' }, `Blend mode: ${mode === 'stack' ? 'stack (layers add up)' : 'crossfade (one at a time)'}. Change it in the Game view.`));
    } else if (prefs.what === 'regions') {
      const rs = markerRegions(p);
      if (!rs.length) kids.push(h('p', { class: 'warn small' }, 'No regions yet. In Arrange, add markers (⚑) where each jingle starts: each marker region runs to the next marker. A loop region also counts.'));
      else kids.push(h('p', { class: 'small' }, 'Each region becomes its own file, e.g. a set of jingles (Victory, Game Over, Level Up) made in one song.'),
        h('div', { class: 'bounce-list' }, rs.map(r => {
          if (!regionPick.has(r.id)) regionPick.set(r.id, true);
          const c = h('input', { type: 'checkbox', checked: regionPick.get(r.id) }); c.onchange = () => { regionPick.set(r.id, c.checked); update(); };
          return h('label', { class: 'check-row' }, c, h('span', {}, r.name, h('small', {}, ` bars ${+(r.from / T.beatsPerBar(p) + 1).toFixed(2)}–${+(r.to / T.beatsPerBar(p) + 1).toFixed(2)} · ${fmtTime(T.beatToSec(p, r.to - r.from), 1)}${r.loop ? ' · seamless loop' : ''}`)));
        })));
    }
    whatBox.replaceChildren(...kids);
    rangeBox.replaceChildren(...(prefs.what === 'regions' ? [] : [h('h3', {}, 'Range'), radio([['song', 'Whole song'], ['loop', 'Loop region', !hasLoop]], prefs.range, v => { prefs.range = v; }),
      hasLoop ? null : h('p', { class: 'small' }, 'Tip: drag across the top strip of the Arrange ruler to set a loop region, then export a game-ready loop.')].filter(Boolean)));
    update();
  }
  function renderFormat() {
    const wav = prefs.format === 'wav';
    fmtBox.replaceChildren(
      radio([['wav', 'WAV'], ['ogg', 'Compressed (Opus)']], prefs.format, v => { prefs.format = v; renderFormat(); }),
      wav ? h('div', { class: 'export-grid' },
        radio([[16, '16-bit'], [24, '24-bit']], prefs.bits, v => { prefs.bits = +v; }),
        radio([[44100, '44.1 kHz'], [48000, '48 kHz']], prefs.rate, v => { prefs.rate = +v; }),
        radio([['stereo', 'Stereo'], ['mono', 'Mono']], prefs.channels, v => { prefs.channels = v; }))
        : h('div', { class: 'export-grid' },
          radio([[96, '96 kbps'], [128, '128 kbps'], [192, '192 kbps']], prefs.kbps, v => { prefs.kbps = +v; }),
          radio([['stereo', 'Stereo'], ['mono', 'Mono']], prefs.channels, v => { prefs.channels = v; })),
      h('p', { class: 'small' }, wav ? '16-bit / 44.1 kHz is perfect for games. Mono halves the file size and is fine for most sound effects.'
        : 'About 10× smaller than WAV. Browser-dependent: '
          + (!support ? 'checking what this browser can do…' : support.webcodecs ? 'this browser encodes Opus in an .ogg file faster than real time, with the exact length.' : support.recorder ? `this browser can only record it in real time (as .${support.recorder.ext}); the length may be off by a few milliseconds.` : 'this browser cannot make compressed files. Use WAV.')
          + ' For perfectly seamless loops, WAV is safest; Ogg loop points are written as LOOPSTART/LOOPLENGTH tags.'));
    update();
  }
  function update() {
    const r = range();
    const sec = T.beatToSec(p, r.to - r.from);
    const n = fileCount();
    const multi = prefs.what !== 'mix';
    const label = prefs.what === 'mix' ? `⤓ Export ${ext().toUpperCase()}` : `⤓ Export ${n} file${n === 1 ? '' : 's'}`;
    if (!go.disabled) go.textContent = label;
    go.dataset.label = label;
    const anySolo = p.tracks.some(t => t.solo), muted = p.tracks.filter(t => t.mute).length;
    const est = Math.round(sec * prefs.rate * (prefs.channels === 'stereo' ? 2 : 1) * prefs.bits / 8 / 1024) * (prefs.format === 'ogg' ? 0.09 : 1) * Math.max(1, n);
    info.replaceChildren(...[
      prefs.what === 'regions' ? null : h('div', {}, h('strong', {}, prefs.what === 'mix' ? `${base()}.${ext()}` : `${base()}_${prefs.what}${multi && prefs.zip ? '.zip' : ''}`)),
      prefs.what === 'regions' ? null : h('div', { class: 'dim small' }, `${fmtTime(sec, 2)} · ${+((r.to - r.from) / T.beatsPerBar(p)).toFixed(2)} bars at ${p.bpm} BPM · about ${est > 1024 ? (est / 1024).toFixed(1) + ' MB' : Math.round(est) + ' KB'}${n > 1 ? ' in total' : ''}`),
      r.loop && prefs.what !== 'regions' ? h('div', { class: 'dim small' }, `Loop-ready: exactly ${Math.round(sec * (prefs.format === 'ogg' ? 48000 : prefs.rate))} samples long, effect tails wrap round to the start, loop points saved in the file and the JSON.`) : null,
      prefs.what === 'mix' && (anySolo || muted) ? h('div', { class: 'warn small' }, `Note: ${anySolo ? 'solo is on' : `${muted} muted track(s)`} – the export matches what you hear.`) : null,
      prefs.what === 'mix' && !p.master.limiter.on ? h('div', { class: 'warn small' }, 'The master limiter is off, so loud parts could clip.') : null,
      prefs.format === 'ogg' && support && !support.any ? h('div', { class: 'warn small' }, 'Compressed export is not available in this browser.') : null].filter(Boolean)); // (empty lines would show up as the word "null")
    fadeRow.classList.toggle('disabled', r.loop || prefs.what === 'stems' || prefs.what === 'layers');
    zipRow.classList.toggle('hidden', !multi);
    levelHint.textContent = prefs.what === 'stems' || prefs.what === 'layers'
      ? 'Stems/layers keep their balance: the level is worked out from the full mix and the same gain goes on every file, capped so they never clip when played together. The master limiter is left out so they add up exactly.'
      : 'Normalise to a game loudness target (LUFS), or just raise the peak. The limiter keeps it from clipping.';
    go.disabled = n === 0 || (prefs.format === 'ogg' && support && !support.any);
  }
  function fileCount() {
    if (prefs.what === 'mix') return 1;
    if (prefs.what === 'regions') return markerRegions(p).filter(r => regionPick.get(r.id) !== false).length;
    if (prefs.what === 'layers') return stemGroups(p, 'layers').some(g => g.layer) ? stemGroups(p, 'layers').length : 0;
    return prefs.stemsBy === 'groups' ? stemGroups(p, 'groups').length : stemGroups(p, 'tracks').filter(g => stemPick.get(g.id) !== false).length;
  }

  /* ---------- rendering ---------- */
  const targetLufs = () => (LOUDNESS_TARGETS.find(t => t.id === prefs.level) || {}).lufs ?? null;
  const rate = () => prefs.format === 'ogg' ? 48000 : prefs.rate;
  async function encode(out, name, loop, setStatus) {
    if (prefs.format !== 'ogg') {
      return { name: `${name}.wav`, blob: new Blob([encodeWAV(out.channels, out.sampleRate, prefs.bits, loop ? { loopStart: 0, loopEnd: out.length } : {})], { type: 'audio/wav' }) };
    }
    const comments = ['TITLE=' + name, 'ENCODER=Kralnu Audio Lab'].concat(loop ? ['LOOPSTART=0', 'LOOPLENGTH=' + out.length] : []);
    if (support.webcodecs) { const r = await encodeOggOpus(out.channels, out.sampleRate, { bitrate: prefs.kbps * 1000, comments }); return { name: `${name}.${r.ext}`, blob: r.blob }; }
    await engine.unlock();
    const r = await encodeWithRecorder(engine.ctx, out.channels, out.sampleRate, support.recorder, { bitrate: prefs.kbps * 1000, onProgress: f => setStatus(`Recording ${name} in real time… ${Math.round(f * 100)}%`) });
    return { name: `${name}.${r.ext}`, blob: r.blob };
  }
  async function renderMix(from, to, loop) {
    return renderProject(p, {
      fromBeat: from, toBeat: to, sampleRate: rate(), loop,
      tailSec: loop ? 2 : 0, fadeOutSec: prefs.fade && !loop ? 0.05 : 0,
      normalizePeakDb: prefs.level === 'peak' ? -1 : null, mono: prefs.channels === 'mono', normalizeLufs: targetLufs(),
    });
  }
  /** Render groups of tracks with the same gain on all, the same length, and the master limiter off. */
  async function renderGroups(groups, r, setStatus) {
    const common = { fromBeat: r.from, toBeat: r.to, sampleRate: rate(), loop: r.loop, tailSec: r.loop ? 2 : 3, fadeOutSec: 0, mono: prefs.channels === 'mono', limiter: false };
    const outs = [];
    for (let i = 0; i < groups.length; i++) { setStatus(`Rendering ${groups[i].name} (${i + 1}/${groups.length})…`); outs.push(await renderProject(p, { ...common, trackIds: groups[i].trackIds })); }
    const len = Math.max(...outs.map(o => o.length));
    for (const o of outs) if (o.length < len) { o.channels = o.channels.map(c => { const x = new Float32Array(len); x.set(c); return x; }); o.length = len; }
    // the sum = what the game hears when everything plays at full volume
    const sum = outs[0].channels.map((_, c) => { const x = new Float32Array(len); for (const o of outs) { const ch = o.channels[c]; for (let k = 0; k < len; k++) x[k] += ch[k]; } return x; });
    let g = 1;
    const sumPeak = peakOf(sum);
    if (prefs.level === 'peak' && sumPeak > 1e-6) g = Math.pow(10, -1 / 20) / sumPeak;
    else if (targetLufs() != null) { const L = measureLoudness(sum, rate()).integrated; if (Number.isFinite(L)) g = Math.pow(10, (targetLufs() - L) / 20); }
    const ceiling = Math.pow(10, -1 / 20);
    let capped = false;
    if (sumPeak * g > ceiling && prefs.level !== 'off') { g = ceiling / sumPeak; capped = true; }
    if (g !== 1) for (const o of outs) for (const ch of o.channels) for (let k = 0; k < len; k++) ch[k] *= g;
    for (const o of outs) { const pk = peakOf(o.channels); if (pk > 1) softLimitInPlace(o.channels, 0.999, rate(), r.loop); o.peak = peakOf(o.channels); }
    for (const ch of sum) for (let k = 0; k < len; k++) ch[k] *= g;
    return { outs, gainDb: 20 * Math.log10(g), capped, sumLufs: measureLoudness(sum, rate()).integrated, sum: { channels: sum, sampleRate: rate(), length: len } };
  }

  async function run() {
    svc.settings.exportPrefs = { ...prefs }; svc.saveSettings();
    if (prefs.format === 'ogg' && !support) support = await compressedSupport(2);
    go.disabled = true; go.textContent = 'Rendering…';
    const status = h('div', { class: 'dim' }, 'Rendering faster than real time…');
    result.replaceChildren(status);
    const setStatus = t => { status.textContent = t; };
    const files = [], audition = [];
    let asset = null, summary = '';
    try {
      await engine.init();
      const t0 = performance.now();
      const r = range();
      if (prefs.what === 'mix') {
        const out = await renderMix(r.from, r.to, r.loop);
        const f = await encode(out, base(), r.loop, setStatus);
        files.push(f); audition.push({ name: 'Mix', out, loop: r.loop });
        const lufs = measureLoudness(out.channels, out.sampleRate).integrated;
        summary = `Peak ${out.peak > 0 ? gainToDb(out.peak).toFixed(1) + ' dBFS' : 'silent'} ${out.peak <= 1 ? '· no clipping' : '· ⚠ clipped'} · loudness ${Number.isFinite(lufs) ? lufs.toFixed(1) + ' LUFS' : '–'}`;
        if (prefs.json) asset = trackAsset(p, r, out, f.name, { loudnessLufs: Number.isFinite(lufs) ? +lufs.toFixed(2) : null });
        if (out.peak === 0) toast('The export is silent. Are all tracks muted, or is the range empty?', { type: 'warn', ms: 6000 });
      } else if (prefs.what === 'regions') {
        const rs = markerRegions(p).filter(x => regionPick.get(x.id) !== false);
        const list = [];
        for (let i = 0; i < rs.length; i++) {
          const x = rs[i]; setStatus(`Rendering ${x.name} (${i + 1}/${rs.length})…`);
          const out = await renderMix(x.from, x.to, x.loop);
          const f = await encode(out, `${slug(p.name)}_${slug(x.name)}_${Math.round(p.bpm)}bpm`, x.loop, setStatus);
          files.push(f); audition.push({ name: x.name, out, loop: x.loop });
          list.push({ name: x.name, file: f.name, startBeat: x.from, endBeat: x.to, durationSec: +(out.length / out.sampleRate).toFixed(6), lengthSamples: out.length, loop: x.loop ? { startSample: 0, endSample: out.length } : null });
        }
        summary = `${rs.length} region${rs.length === 1 ? '' : 's'}`;
        if (prefs.json) asset = setAsset(p, 'regions', { regions: list });
      } else {
        const groups = prefs.what === 'layers' ? stemGroups(p, 'layers') : prefs.stemsBy === 'groups' ? stemGroups(p, 'groups') : stemGroups(p, 'tracks').filter(g => stemPick.get(g.id) !== false);
        const res = await renderGroups(groups, r, setStatus);
        const names = {}, list = [];
        for (let i = 0; i < groups.length; i++) {
          const g = groups[i], out = res.outs[i];
          setStatus(`Encoding ${g.name}…`);
          const f = await encode(out, `${base()}_${slug(g.name)}`, r.loop, setStatus);
          files.push(f); audition.push({ name: g.name, out, loop: r.loop, stem: true });
          names[g.id] = f.name;
          list.push({ name: g.name, file: f.name, trackIds: g.trackIds, tracks: g.trackIds.map(id => (p.tracks.find(t => t.id === id) || {}).name), layer: g.layer ?? null, peakDbfs: out.peak > 0 ? +gainToDb(out.peak).toFixed(2) : null });
        }
        const len = res.outs[0].length;
        summary = `${groups.length} files, all exactly ${len} samples long${res.gainDb ? ` · ${res.gainDb > 0 ? '+' : ''}${res.gainDb.toFixed(1)} dB on every file` : ''}${res.capped ? ' (capped so they never clip together)' : ''} · together: ${Number.isFinite(res.sumLufs) ? res.sumLufs.toFixed(1) + ' LUFS' : '–'}`;
        audition.unshift({ name: 'All together', out: res.sum, loop: r.loop, all: true });
        if (prefs.json) {
          const common = { range: { kind: r.tag, startBeat: r.from, endBeat: r.to }, lengthSamples: len, durationSec: +(len / rate()).toFixed(6), loop: r.loop ? { startSample: 0, endSample: len, startSec: 0, endSec: +(len / rate()).toFixed(6), seamless: true } : null, gainDb: +res.gainDb.toFixed(2) };
          asset = prefs.what === 'layers'
            ? setAsset(p, 'layers', { ...common, layers: layerSetJSON(p, names), stems: list })
            : setAsset(p, 'stems', { ...common, stems: list, by: prefs.stemsBy });
        }
      }
      const jsonName = `${prefs.what === 'mix' ? base() : prefs.what === 'regions' ? slug(p.name) + '_regions' : base() + '_' + prefs.what}.json`;
      if (asset) files.push({ name: jsonName, blob: new Blob([JSON.stringify(asset, null, 2)], { type: 'application/json' }) });
      const ms = performance.now() - t0;
      let downloads = files;
      if (prefs.what !== 'mix' && prefs.zip) {
        setStatus('Packing the zip…');
        const zipName = `${prefs.what === 'regions' ? slug(p.name) + '_regions' : base() + '_' + prefs.what}.zip`;
        downloads = [{ name: zipName, blob: await makeZip(files.map(f => ({ name: f.name, data: f.blob }))) }];
      }
      downloads.forEach((f, i) => setTimeout(() => downloadBlob(f.blob, f.name), i * 400));
      svc.emit && svc.emit('export', { what: prefs.what, loop: range().loop, files: files.length });
      result.replaceChildren(h('div', { class: 'ok-box' },
        h('div', {}, `✅ Exported ${downloads.length === 1 ? downloads[0].name : files.length + ' files'}${asset && downloads.length > 1 ? ' (incl. JSON)' : asset && prefs.what === 'mix' ? ' + .json' : ''}`),
        h('div', { class: 'small dim' }, `${summary} · rendered in ${(ms / 1000).toFixed(1)} s`),
        h('div', { class: 'btn-row left' },
          ...audition.slice(0, 12).map(a => h('button', { class: 'btn ghost small', onclick: () => auditionOut(a.out, a.loop) }, `${a.loop ? '🔁' : '▶'} ${a.name}`)),
          h('button', { class: 'btn ghost small', onclick: () => engine.stopPreview() }, '■'),
          h('button', { class: 'btn ghost small', onclick: () => downloads.forEach((f, i) => setTimeout(() => downloadBlob(f.blob, f.name), i * 400)) }, '⤓ Download again'))));
    } catch (e) {
      console.error(e);
      result.replaceChildren(h('div', { class: 'warn' }, 'Export failed: ' + (e.message || e)));
    } finally {
      go.disabled = false; go.textContent = go.dataset.label || '⤓ Export';
      update();
    }
  }

  const s = sheet({
    title: 'Export', wide: true,
    onClose: () => engine.stopPreview(),
    body: [
      h('h3', {}, 'What to export'),
      radio(WHAT, prefs.what, v => { prefs.what = v; if (v === 'layers' && hasLoop) prefs.range = 'loop'; renderWhat(); }),
      whatBox, rangeBox,
      h('h3', {}, 'Format'), fmtBox,
      h('h3', {}, 'Options'),
      fadeRow,
      h('div', { class: 'row' }, h('label', {}, 'Level', levelHint), levelSel),
      check('Also save a Kralnu asset JSON', 'json', 'BPM, key, length, loop points, layers and credits for your game code'),
      zipRow,
      info, go, result,
    ],
  });
  renderWhat(); renderFormat();
  return s;
}

function creditsFor(p) {
  const used = new Set(); for (const t of p.tracks) for (const c of t.clips) if (c.sampleId) used.add(c.sampleId);
  const c = buildCredits([...used].map(id => samples.get(id)).filter(Boolean), `Audio credits – ${p.name}`);
  return { text: c.text, markdown: c.markdown, count: c.count };
}

function trackAsset(p, r, out, fileName, extra = {}) {
  const sec = out.length / out.sampleRate;
  const data = {
    file: fileName, format: { container: fileName.split('.').pop(), sampleRate: out.sampleRate, channels: out.channels.length },
    bpm: p.bpm, timeSignature: p.timeSig, key: p.key,
    durationSec: +sec.toFixed(6), lengthSamples: out.length,
    range: { kind: r.tag, startBeat: r.from, endBeat: r.to },
    loop: r.loop ? { startSample: 0, endSample: out.length, startSec: 0, endSec: +sec.toFixed(6), seamless: true } : null,
    markers: p.markers.filter(m => m.beat >= r.from && m.beat <= r.to).map(m => ({ name: m.name, beat: m.beat - r.from, sec: +T.beatToSec(p, m.beat - r.from).toFixed(6) })),
    layers: [],
    peakDbfs: out.peak > 0 ? +gainToDb(out.peak).toFixed(2) : null,
    ...extra,
    credits: creditsFor(p),
    project: { id: p.id, name: p.name },
  };
  return window.KDL ? KDL.makeAsset('track', p.name, data, { tool: 'audio-lab' }) : { kdl: 1, type: 'track', name: p.name, tool: 'audio-lab', data };
}
function setAsset(p, kind, extra) {
  const data = { kind, bpm: p.bpm, timeSignature: p.timeSig, key: p.key, ...extra, credits: creditsFor(p), project: { id: p.id, name: p.name } };
  if (kind === 'layers') data.layers = extra.layers; // { mode, layers: [...], base, howToBlend }
  return window.KDL ? KDL.makeAsset('track', p.name, data, { tool: 'audio-lab' }) : { kdl: 1, type: 'track', name: p.name, tool: 'audio-lab', data };
}

/** Play a rendered result through the preview channel. */
async function auditionOut(out, loop = false) {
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
