// Blocks view: stack ready-made blocks on lanes. Tap a block to hear it, tap a lane to drop it in.
// A song's lanes are normal audio tracks marked `blocks: true`, so the Mixer, Arrange, Game layers and Export all work on them.

import { h, sheet, toast, menuSheet, longPress, confirmSheet, promptSheet } from '../ui.js';
import { app } from '../state.js';
import { svc } from '../services.js';
import { engine } from '../engine/audio.js';
import { samples } from '../storage/samples.js';
import { projects } from '../storage/projects.js';
import { newBlocksSong, addLanes, demoSong } from '../storage/templates.js';
import { PACKS, blockDef, packOf, getBlock, saveBlock, readyBlock, warmPack, onBlockReady, onMaking, makingBlocks } from '../engine/blocks.js';
import { BAR, CATS, catOf, keyName, blockKey, passBeats, renderId, newBlockClip, roomAt, clearRange, freeLane, maxLength, isLane, EDGE_OUT } from '../util/blocks-core.js';
import { measureLoudness } from '../util/loudness.js';
import { ROOTS } from '../util/music.js';
import { debounce, uid, clamp } from '../util/format.js';
import * as T from '../engine/timeline.js';

const PACK = PACKS[0];                // one pack so far; more would get a picker in the tray
const ZOOMS = [38, 56, 88];           // width of a bar
const HEAD_W = 46, RULER_H = 28;
const LENGTHS = [1, 2, 4, 8];
const MIN_BARS = 32, SPARE_BARS = 8;
const OWN_COLOR = '#ffd54a';

export function createBlocksView() {
  const P = () => app.project;
  const lanes = () => P().tracks.filter(isLane);
  const prefs = () => (svc.settings.blocks = { len: 4, cat: 'drums', zoom: 1, own: [], ...(svc.settings.blocks || {}) });
  const setPref = patch => { svc.settings.blocks = { ...prefs(), ...patch }; svc.saveSettings(); };
  const st = { brush: null, sel: null, drag: null, follow: true, auto: false, laneH: 46, els: new Map(), waves: new Map(), aud: null, warm: '' };

  /* ---------- DOM ---------- */
  const bar = h('div', { class: 'toolbar bk-bar' });
  const corner = h('div', { class: 'bk-corner' });
  const nums = h('div', { class: 'bk-nums' }), loopBand = h('div', { class: 'bk-loop' }), rulerPh = h('div', { class: 'bk-ph top' });
  const ruler = h('div', { class: 'bk-ruler', 'aria-hidden': 'true' }, loopBand, nums, rulerPh);
  const heads = h('div', { class: 'bk-heads' });
  const drop = h('div', { class: 'bk-drop hidden' }), ph = h('div', { class: 'bk-ph' }), clipLayer = h('div', { class: 'bk-clips' });
  const hint = h('div', { class: 'bk-hint hidden' });
  const area = h('div', { class: 'bk-lanes' }, clipLayer, drop, ph);
  const canvas = h('div', { class: 'bk-canvas' }, corner, ruler, heads, area);
  const scroll = h('div', { class: 'bk-scroll' }, canvas);
  const making = h('div', { class: 'bk-making hidden', role: 'status' });
  const tabs = h('div', { class: 'bk-tabs', role: 'tablist', 'aria-label': 'Kinds of block' });
  const pads = h('div', { class: 'bk-pads' });
  const tray = h('div', { class: 'bk-tray' }, tabs, pads);
  const body = h('div', { class: 'bk-body' }, h('div', { class: 'bk-stage' }, scroll, hint, making), tray);
  const intro = h('div', { class: 'bk-intro hidden' });
  const el = h('section', { class: 'view blocks-view', 'aria-label': 'Blocks' }, bar, body, intro);

  /* ---------- sizes ---------- */
  const barW = () => ZOOMS[prefs().zoom] || ZOOMS[1];
  const laneH = () => st.laneH;
  /** Lanes grow to fill a tall screen, but never get too thin to tap. */
  const fitLanes = () => clamp(Math.floor((scroll.clientHeight - RULER_H) / Math.max(8, lanes().length)), innerHeight < 500 ? 38 : 46, 76);
  const totalBars = () => Math.max(MIN_BARS, Math.ceil(T.contentEndBeat(P()) / BAR) + SPARE_BARS);
  const px = beats => beats / BAR * barW();

  /** Where a pointer is on the lanes: { lane, beat } or null when it is somewhere else. */
  function cellAt(x, y, clampIn = false) {
    const s = scroll.getBoundingClientRect(), a = area.getBoundingClientRect();
    if (!clampIn && (x < s.left + HEAD_W || x > s.right || y < s.top + RULER_H || y > s.bottom)) return null;
    const lane = Math.floor((y - a.top) / laneH()), b = Math.floor((x - a.left) / barW());
    if (lane < 0 || lane >= lanes().length || b < 0) return null;
    return { lane, beat: b * BAR };
  }

  /* ---------- waveforms: one picture per block, shared by the tray and every copy on the lanes ---------- */
  function paintWave(name, key, peaks) {
    if (!peaks || st.waves.get(name) === key) return;
    st.waves.set(name, key);
    const c = document.createElement('canvas'); c.width = 260; c.height = 40;
    const g = c.getContext('2d'), n = peaks.data.length / 2;
    let top = 1; for (let i = 0; i < peaks.data.length; i++) top = Math.max(top, Math.abs(peaks.data[i]));
    g.fillStyle = 'rgba(18,19,26,.42)';
    for (let x = 0; x < c.width; x++) {
      let lo = 0, hi = 0;
      for (let i = Math.floor(n * x / c.width); i < Math.max(n * (x + 1) / c.width, Math.floor(n * x / c.width) + 1) && i < n; i++) { lo = Math.min(lo, peaks.data[i * 2]); hi = Math.max(hi, peaks.data[i * 2 + 1]); }
      g.fillRect(x, 20 - hi / top * 18, 1, Math.max(1, (hi - lo) / top * 18));
    }
    el.style.setProperty(name, `url(${c.toDataURL()})`);
  }
  const waveName = def => '--w-' + def.ref.replace('/', '-');
  function paintBlock(def) {
    const id = renderId(def, P()), got = readyBlock(def, P()) || samples.get(id);
    if (got) paintWave(waveName(def), id, got.peaks);
  }
  const ownWave = id => '--w-own-' + String(id).replace(/[^\w-]/g, '');

  /* ---------- drawing ---------- */
  function infoOf(c) {
    const def = c.block && blockDef(c.block);
    if (def) return { def, name: def.name, color: catOf(def.cat).color, wave: waveName(def), pass: passBeats(def) };
    const s = samples.get(c.sampleId);
    if (s) paintWave(ownWave(s.id), s.id, s.peaks);
    return { name: c.name || (s ? s.name : 'Missing sound'), color: c.own ? OWN_COLOR : '#aab0c6', wave: ownWave(c.sampleId), pass: s ? s.duration / T.spb(P()) / (c.rate || 1) : c.length };
  }

  function drawGrid() {
    const L = lanes(), n = totalBars(), w = barW(), lh = st.laneH = fitLanes();
    canvas.style.setProperty('--bar', w + 'px'); canvas.style.setProperty('--lane', lh + 'px');
    canvas.style.width = HEAD_W + n * w + 'px';
    area.style.height = L.length * lh + 'px';
    const every = w < 44 ? 4 : w < 70 ? 2 : 1;
    if (st.numKey !== n + '|' + w) {
      st.numKey = n + '|' + w;
      nums.replaceChildren(...Array.from({ length: n }, (_, i) => (i % every === 0 || i === 0 ? h('span', { style: { left: i * w + 'px' }, class: i % 4 === 0 ? 'main' : '' }, String(i + 1)) : null)).filter(Boolean));
    }
    const l = P().loop, on = l.on && l.end > l.start;
    loopBand.classList.toggle('hidden', !on);
    if (on) Object.assign(loopBand.style, { left: px(l.start) + 'px', width: px(l.end - l.start) + 'px' });

    const headKey = L.map(t => [t.id, t.name, t.mute, t.solo, lh].join()).join('|');
    if (st.headKey !== headKey) {
      st.headKey = headKey;
      heads.replaceChildren(...L.map((t, i) => {
        const b = h('button', { class: 'bk-head' + (t.mute ? ' mute' : '') + (t.solo ? ' solo' : ''), 'aria-pressed': !t.mute, 'aria-label': `${t.name}: ${t.mute ? 'off, tap to turn on' : 'on, tap to mute'}`, title: `${t.name}: tap to mute, hold for more`, onclick: () => toggleMute(t.id) },
          h('span', { class: 'n' }, t.name.replace(/^Lane /, '').slice(0, 3)), h('span', { class: 'i' }, t.mute ? '🔇' : t.solo ? '⭐' : '🔊'));
        longPress(b, () => laneMenu(t.id));
        return b;
      }));
    }

    const seen = new Set();
    L.forEach((t, li) => {
      for (const c of t.clips) {
        seen.add(c.id);
        let e = st.els.get(c.id);
        if (!e) { e = { el: h('div', { class: 'bk-clip', role: 'button', tabindex: 0, dataset: { id: c.id } }, h('span', { class: 'nm' }), h('i', { class: 'edge' })), key: '' }; st.els.set(c.id, e); clipLayer.append(e.el); }
        const selected = st.sel === c.id;
        e.el.classList.toggle('sel', selected);
        const x = infoOf(c), key = [c.start, c.length, c.block, c.sampleId, li, w, lh, x.name, t.mute].join('|');
        if (e.key === key) continue;
        e.key = key;
        const passPx = Math.max(2, px(x.pass)), off = c.loop ? -px(((c.start % x.pass) + x.pass) % x.pass) : x.def && x.def.ends ? px(c.length) - passPx : 0;
        Object.assign(e.el.style, { left: px(c.start) + 'px', width: Math.max(8, px(c.length) - 2) + 'px', top: li * lh + 2 + 'px', height: lh - 4 + 'px', backgroundImage: `repeating-linear-gradient(90deg, rgba(18,19,26,.55) 0 1.5px, transparent 1.5px ${passPx}px), var(${x.wave}, none)`, backgroundSize: `100% 100%, ${passPx}px 100%`, backgroundPosition: `0 0, ${off}px 0`, backgroundRepeat: `no-repeat, ${c.loop ? 'repeat-x' : 'no-repeat'}` });
        e.el.style.setProperty('--c', x.color);
        e.el.classList.toggle('mute', !!t.mute);
        e.el.firstChild.textContent = x.name;
        const a = Math.floor(c.start / BAR) + 1, z = Math.ceil((c.start + c.length) / BAR);
        e.el.setAttribute('aria-label', `${x.name}, ${t.name}, ${a === z ? 'bar ' + a : `bars ${a} to ${z}`}`);
      }
    });
    for (const [id, e] of st.els) if (!seen.has(id)) { e.el.remove(); st.els.delete(id); if (st.sel === id) st.sel = null; }
    const empty = !L.some(t => t.clips.length);
    hint.classList.toggle('hidden', !empty);
    if (empty) hint.replaceChildren(h('strong', {}, st.brush ? 'Now tap a lane to drop it in' : 'Tap a block to hear it'), h('span', {}, st.brush ? 'or drag it onto one' : 'then tap a lane to drop it in'));
  }

  const selected = () => (st.sel ? app.findClip(st.sel) : null);
  function drawBar() {
    const f = selected(), held = bar.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
    if (held) requestAnimationFrame(() => { const b = [...bar.querySelectorAll('button')].find(x => x.getAttribute('aria-label') === held); if (b) b.focus(); }); // keep the keyboard's place
    bar.classList.toggle('picked', !!f);
    if (f) {
      const x = infoOf(f.clip), bars = f.clip.length / BAR;
      bar.replaceChildren(
        h('span', { class: 'bk-name' }, h('i'), h('b', {}, x.name), h('small', {}, `${+bars.toFixed(2)} bar${bars === 1 ? '' : 's'}`)),
        btn('−', 'Shorter', () => stepLength(-1)), btn('+', 'Longer', () => stepLength(1)), btn('⧉', 'Copy it to the bars after', repeatSel), btn('🗑', 'Delete', deleteSelection), btn('✓', 'Done', () => select(null)));
      bar.firstChild.style.setProperty('--c', x.color);
      return;
    }
    const k = blockKey(P().key), len = prefs().len;
    bar.replaceChildren(
      h('button', { class: 'tool-btn bk-key', title: 'Change the key', 'aria-label': `Key: ${keyName(P().key)}. Change it`, onclick: openKey }, '🎼 ' + k.root + (k.mode === 'minor' ? 'm' : '')),
      h('div', { class: 'bk-len', role: 'group', 'aria-label': 'How many bars a block lasts' },
        h('div', { class: 'seg' }, LENGTHS.map(n => h('button', { class: 'seg-btn' + (n === len ? ' on' : ''), 'aria-pressed': n === len, title: `Drop blocks in ${n} bar${n > 1 ? 's' : ''} long`, onclick: () => { setPref({ len: n }); drawBar(); } }, String(n)))), h('small', {}, 'bars')),
      h('div', { class: 'spacer' }),
      btn('🔍', 'Zoom', cycleZoom), btn('⋯', 'More', openMore));
  }
  const btn = (icon, label, onclick) => h('button', { class: 'tool-btn icon-only', title: label, 'aria-label': label, onclick }, icon);

  function drawTray() {
    const cat = prefs().cat;
    tabs.replaceChildren(...CATS.map(c => { const b = h('button', { class: 'bk-tab' + (c.id === cat ? ' on' : ''), role: 'tab', 'aria-selected': c.id === cat, onclick: () => { setPref({ cat: c.id }); drawTray(); pads.scrollTo(0, 0); warm(); } }, h('span', { class: 'i' }, c.icon), h('span', { class: 'n' }, c.name)); b.style.setProperty('--c', c.color); return b; }));
    const list = PACK.blocks.filter(b => b.cat === cat).map(def => ({ ref: def.ref, def, name: def.name, note: `${def.bars} bar${def.bars > 1 ? 's' : ''}`, wave: waveName(def) }));
    const own = cat === 'vocals' ? prefs().own.map(id => samples.get(id)).filter(Boolean).map(s => { paintWave(ownWave(s.id), s.id, s.peaks); return { ref: 'own:' + s.id, own: s.id, name: s.name, note: `${s.duration.toFixed(1)} s`, wave: ownWave(s.id) }; }) : [];
    const items = [...own, ...list];
    pads.style.setProperty('--c', catOf(cat).color);
    pads.classList.toggle('many', items.length + (cat === 'vocals' ? 1 : 0) > 6);
    pads.replaceChildren(...(cat === 'vocals' ? [h('button', { class: 'bk-pad add', onclick: addOwn }, h('b', {}, '＋ Your own'), h('small', {}, 'mic or Library'))] : []), ...items.map(it => {
      const b = h('button', { class: 'bk-pad', dataset: { ref: it.ref }, 'aria-label': `${it.name}, ${it.note}` }, h('b', {}, h('span', {}, it.name)), h('small', {}, it.note));
      b.style.setProperty('--w', `var(${it.wave}, none)`);
      b._item = it;
      if (it.own) longPress(b, () => menuSheet(it.name, [{ icon: '✕', label: 'Take it off this list', hint: 'the sound stays in your Library', action: () => { setPref({ own: prefs().own.filter(x => x !== it.own) }); drawTray(); } }]));
      return b;
    }));
    markPads();
  }
  function markPads() {
    for (const b of pads.children) {
      const it = b._item; if (!it) continue;
      b.classList.toggle('on', !!st.brush && st.brush.ref === it.ref);
      b.classList.toggle('playing', !!st.aud && st.aud.ref === it.ref);
      b.classList.toggle('wait', !!it.def && !readyBlock(it.def, P()) && !samples.has(renderId(it.def, P())));
      b.setAttribute('aria-pressed', !!st.brush && st.brush.ref === it.ref);
    }
  }

  function drawIntro() {
    const p = P(), has = p.tracks.some(t => t.clips.length), four = p.timeSig[0] === 4;
    intro.replaceChildren(h('div', { class: 'bk-card' },
      h('div', { class: 'bk-logo', 'aria-hidden': 'true' }, ...[[0, 'drums', 6], [0, 'bass', 3], [1, 'chords', 4], [1, 'leads', 5], [2, 'fx', 2], [2, 'vocals', 3], [2, 'drums', 4]].map(([, c, w]) => { const i = h('i'); i.style.cssText = `--c:${catOf(c).color};flex:${w}`; return i; })),
      h('h2', {}, 'Build a tune out of blocks'),
      h('p', {}, 'Stack beats, basses, chords, leads and vocals. Every block is made in your song’s tempo and key, so anything goes with anything.'),
      h('button', { class: 'btn big', onclick: startSong }, '🧩 Start a tune'),
      h('button', { class: 'btn ghost big', onclick: openDemo }, '▶ Open the demo tune'),
      has ? (four ? h('button', { class: 'btn ghost big', onclick: useThisSong }, `＋ Add blocks to “${p.name}”`) : h('p', { class: 'small dim' }, `“${p.name}” is in ${p.timeSig.join('/')}. Blocks are made in 4/4, so start a new tune for them.`)) : null));
  }

  function draw() {
    const on = lanes().length > 0;
    bar.classList.toggle('hidden', !on); body.classList.toggle('hidden', !on); intro.classList.toggle('hidden', on);
    if (!on) { stopAudition(); drawIntro(); return; }
    drawGrid(); drawBar(); markPads();
  }
  const drawMaking = n => { making.classList.toggle('hidden', !n); if (n) making.textContent = `Making ${n} block${n > 1 ? 's' : ''}…`; };

  /** Have the whole pack ready at this tempo and key, once the song's own blocks are done. */
  const warm = debounce(() => {
    if (!el.isConnected || !lanes().length) return;
    if (makingBlocks()) { warm(); return; }
    const key = `${P().bpm}|${keyName(P().key)}|${prefs().cat}`; // the open tab first
    if (st.warm !== key) { st.warm = key; warmPack(PACK, P(), prefs().cat); }
  }, 400);

  /* ---------- hearing a block ---------- */
  function stopAudition() {
    const a = st.aud; if (!a) return;
    st.aud = null;
    if (a.src) try { const t = engine.ctx.currentTime; a.g.gain.setTargetAtTime(0, t, 0.008); a.src.stop(t + 0.05); } catch (e) {}
    markPads();
  }
  /** Stopped: plays it once. While the song plays: joins in at the right place and carries on round until you stop it. */
  async function audition(it) {
    stopAudition(); engine.stopPreview();
    const a = st.aud = { ref: it.ref }; markPads();
    try {
      await engine.unlock();
      const buffer = it.def ? (await getBlock(it.def, P(), true)).buffer : await engine.getBuffer(it.own);
      if (st.aud !== a) return; // tapped something else meanwhile
      const live = svc.transport.playing && !!it.def && it.def.loop;
      Object.assign(a, { buffer, live, turn: buffer.duration });
      startSource(a, live);
    } catch (e) { if (st.aud === a) { st.aud = null; markPads(); toast('Could not play that block: ' + (e.message || e), { type: 'error' }); } }
  }
  function startSource(a, live) {
    const ctx = engine.ctx, when = ctx.currentTime + 0.03, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = a.buffer; src.connect(g); g.connect(engine.previewGain);
    g.gain.setValueAtTime(live ? 0 : 1, when); if (live) g.gain.linearRampToValueAtTime(1, when + 0.012);
    const off = live ? ((svc.transport._posAt(when) % a.turn) + a.turn) % a.turn : 0;
    src.loop = live; src.start(when, off);
    if (!live) src.onended = () => { if (st.aud === a && a.src === src) { st.aud = null; markPads(); } };
    Object.assign(a, { src, g, when, off });
  }
  function keepInStep() {
    const a = st.aud; if (!a || !a.src || !a.live) return;
    if (!svc.transport.playing) { stopAudition(); return; }
    // A loop region that isn't a whole number of passes jumps the song: jump with it.
    const now = engine.ctx.currentTime; if (now < a.when + 0.1) return;
    const gap = Math.abs((((now - a.when + a.off) - svc.transport._posAt(now)) % a.turn + a.turn * 1.5) % a.turn - a.turn / 2);
    if (gap > 0.04) { const { src, g } = a; try { g.gain.setTargetAtTime(0, now, 0.006); src.stop(now + 0.04); } catch (e) {} startSource(a, true); }
  }

  /* ---------- changing the song ---------- */
  const laneTrack = (p, i) => p.tracks.filter(isLane)[i];
  const naturalBeats = it => (it.def ? (it.def.loop ? prefs().len * BAR : passBeats(it.def)) : Math.max(BAR, Math.ceil(samples.get(it.own).duration / T.spb(P()) / BAR - 0.05) * BAR));

  /** Drop a block in. `over`: whatever is under it makes way (dragging); otherwise it is cut to the space there is. */
  async function place(it, lane, start, over = false) {
    const p = P(), t = laneTrack(p, lane); if (!t) return;
    const want = naturalBeats(it), room = over ? want : Math.min(want, roomAt(t.clips, start));
    if (!(room > 0)) return;
    stopAudition();
    const ghost = h('div', { class: 'bk-ghost' }); // shows at once, even if the sound is still being made
    Object.assign(ghost.style, { left: px(start) + 'px', width: px(room) - 2 + 'px', top: lane * laneH() + 2 + 'px', height: laneH() - 4 + 'px' });
    ghost.style.setProperty('--c', it.def ? catOf(it.def.cat).color : OWN_COLOR);
    clipLayer.append(ghost);
    try { if (it.def) await saveBlock(it.def, p); else await engine.getBuffer(it.own); }
    catch (e) { toast('Could not make that block: ' + (e.message || e), { type: 'error' }); return; }
    finally { ghost.remove(); }
    if (app.project !== p || !p.tracks.includes(t)) return;
    const gain = it.own ? await ownGain(it.own) : 0;
    app.edit('Place ' + it.name, () => {
      const len = over ? want : Math.min(want, roomAt(t.clips, start)); // another block may have landed meanwhile
      if (!(len > 0)) return;
      if (over) t.clips = clearRange(t.clips, start, start + len, uid);
      t.clips.push(it.def ? newBlockClip(it.def, p, start, len, uid())
        : { id: uid(), sampleId: it.own, own: true, name: it.name, start, length: len, offset: 0, phase: 0, gainDb: gain, fadeIn: 0, fadeOut: EDGE_OUT, rate: 1, loop: false, reverse: false });
    }, 'blocks');
  }
  /** Bring someone's own recording to about the level of the pack's vocals. */
  async function ownGain(id) {
    try { const b = await engine.getBuffer(id), l = measureLoudness(Array.from({ length: Math.max(2, b.numberOfChannels) }, (_, c) => b.getChannelData(Math.min(c, b.numberOfChannels - 1))), b.sampleRate).integrated; return Number.isFinite(l) ? +clamp(-20 - l, -18, 12).toFixed(1) : 0; } catch (e) { return 0; }
  }
  function moveClip(id, lane, start) {
    const f = app.findClip(id), to = laneTrack(P(), lane); if (!f || !to || (f.track === to && f.clip.start === start)) return;
    app.edit('Move ' + infoOf(f.clip).name, () => {
      f.track.clips = f.track.clips.filter(c => c.id !== id);
      to.clips = clearRange(to.clips, start, start + f.clip.length, uid);
      to.clips.push({ ...f.clip, start });
    }, 'blocks');
  }
  /** Keyboard: put the picked block at the playhead, on the first lane with room. */
  function addAtPlayhead() {
    if (!st.brush) { toast('Pick a block first.', { ms: 1800 }); return; }
    const start = Math.floor(svc.transport.positionBeat / BAR + 1e-6) * BAR, i = freeLane(lanes(), start, start + naturalBeats(st.brush));
    if (i < 0) { toast('No lane has room there. Add one under ⋯.', { ms: 2200 }); return; }
    place(st.brush, i, start);
  }
  function setLength(id, beats) {
    const f = app.findClip(id); if (!f) return;
    const def = f.clip.block && blockDef(f.clip.block), room = roomAt(f.track.clips, f.clip.start, new Set([id]));
    const len = clamp(beats, BAR, Math.max(BAR, Math.min(maxLength(f.clip, def), room)));
    if (Math.abs(len - f.clip.length) < 1e-6) return false;
    app.edit(len > f.clip.length ? 'Longer block' : 'Shorter block', () => { f.clip.length = len; }, 'blocks');
    return true;
  }
  function stepLength(dir) {
    const f = selected(); if (!f) return;
    const b = Math.round(f.clip.length / BAR), next = dir > 0 ? (b < 4 ? b + 1 : (Math.floor(b / 4) + 1) * 4) : b <= 4 ? b - 1 : (Math.ceil(b / 4) - 1) * 4;
    if (next < 1) { toast('One bar is as short as a block goes. 🗑 deletes it.', { ms: 2200 }); return; }
    if (setLength(st.sel, next * BAR) === false) toast(f.clip.loop ? 'There’s another block right after it.' : 'That one plays once, so it can’t be longer.', { ms: 2200 });
  }
  function repeatSel() {
    const f = selected(); if (!f) return;
    const start = f.clip.start + f.clip.length, room = roomAt(f.track.clips, start);
    if (room < BAR) { toast('There’s another block right after it.', { ms: 2200 }); return; }
    const c = { ...JSON.parse(JSON.stringify(f.clip)), id: uid(), start, length: Math.min(f.clip.length, room) };
    app.edit('Copy ' + infoOf(f.clip).name, () => { f.track.clips.push(c); }, 'blocks');
    select(c.id); reveal(c);
  }
  function deleteSelection() {
    const f = selected(); if (!f) return false;
    st.sel = null;
    app.edit('Delete ' + infoOf(f.clip).name, () => { f.track.clips = f.track.clips.filter(c => c.id !== f.clip.id); }, 'blocks');
    return true;
  }
  function select(id) { st.sel = id; drawGrid(); drawBar(); }
  function reveal(c) {
    const x = px(c.start + c.length), view = scroll.clientWidth - HEAD_W;
    if (x > scroll.scrollLeft + view) scrollTo(x - view + barW());
  }
  const scrollTo = x => { st.auto = true; scroll.scrollLeft = Math.max(0, x); };
  function toggleMute(id) { if (app.track(id)) app.edit('Mute lane', p => { const t = p.tracks.find(x => x.id === id); t.mute = !t.mute; }, 'mix'); }

  /* ---------- lanes: tap, hold, drag ---------- */
  area.addEventListener('click', e => {
    if (st.justDragged) { st.justDragged = false; return; }
    const c = e.target.closest('.bk-clip');
    if (c) { select(st.sel === c.dataset.id ? null : c.dataset.id); return; }
    const at = cellAt(e.clientX, e.clientY); if (!at) return;
    if (st.sel) { select(null); return; } // first tap just lets go of the picked block
    if (!st.brush) { toast('Pick a block first, then tap a lane.', { ms: 2200 }); return; }
    place(st.brush, at.lane, at.beat);
  });
  clipLayer.addEventListener('contextmenu', e => e.preventDefault());
  clipLayer.addEventListener('keydown', e => { const c = e.key === 'Enter' && e.target.closest('.bk-clip'); if (c) { e.preventDefault(); select(st.sel === c.dataset.id ? null : c.dataset.id); } });

  // Moving a block: with a finger, hold it a moment (or tap it first) so a quick swipe still scrolls.
  area.addEventListener('pointerdown', e => {
    const c = e.target.closest('.bk-clip'); if (!c || e.button > 0) return;
    const f = app.findClip(c.dataset.id); if (!f) return;
    const at = cellAt(e.clientX, e.clientY, true); if (!at) return;
    const d = { kind: e.target.classList.contains('edge') && st.sel === f.clip.id ? 'size' : 'move', id: f.clip.id, el: c, x: e.clientX, y: e.clientY, grab: at.beat - Math.floor(f.clip.start / BAR) * BAR, len: f.clip.length, color: infoOf(f.clip).color, pid: e.pointerId, ready: e.pointerType === 'mouse' || st.sel === f.clip.id };
    st.press = d;
    if (!d.ready) d.timer = setTimeout(() => { if (st.press === d) { d.ready = true; begin(d); if (navigator.vibrate) try { navigator.vibrate(12); } catch (err) {} } }, 230);
  });
  function begin(d) { d.on = true; st.drag = d; stopAudition(); d.el.classList.add('lift'); try { d.el.setPointerCapture(d.pid); } catch (e) {} aim(d, d.x, d.y); }
  const move = e => {
    const d = st.press; if (!d || e.pointerId !== d.pid || (d.kind === 'new' && !d.on)) return;
    if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return; if (!d.ready) { clearTimeout(d.timer); st.press = null; return; } begin(d); }
    d.x = e.clientX; d.y = e.clientY; aim(d, d.x, d.y); nudge();
  };
  function aim(d, x, y) {
    if (d.kind === 'size') {
      const f = app.findClip(d.id); if (!f) return;
      const a = area.getBoundingClientRect(), def = f.clip.block && blockDef(f.clip.block), endBeat = Math.max(1, Math.round((x - a.left) / barW())) * BAR;
      d.to = clamp(endBeat - f.clip.start, BAR, Math.max(BAR, Math.min(maxLength(f.clip, def), roomAt(f.track.clips, f.clip.start, new Set([d.id])))));
      showDrop(lanes().indexOf(f.track), f.clip.start, d.to);
      return;
    }
    const at = cellAt(x, y);
    d.at = at && (d.kind === 'new' ? at : { lane: at.lane, beat: Math.max(0, at.beat - d.grab) });
    if (d.at) showDrop(d.at.lane, d.at.beat, d.len); else drop.classList.add('hidden');
  }
  function showDrop(lane, start, len) {
    drop.classList.remove('hidden');
    Object.assign(drop.style, { left: px(start) + 'px', width: px(len) - 2 + 'px', top: lane * laneH() + 2 + 'px', height: laneH() - 4 + 'px' });
    drop.style.setProperty('--c', st.drag ? st.drag.color : '#fff');
  }
  // Resting near an edge scrolls the lanes along under the finger (just passing through, as when coming up from the tray, doesn't).
  function nudge() {
    if (st.nudging) return;
    const step = () => {
      const d = st.drag; st.nudging = false; if (!d) return;
      const s = scroll.getBoundingClientRect(), Z = 34, inside = d.y > s.top && d.y < s.bottom + 10;
      const vx = !inside ? 0 : d.x > s.right - Z ? 9 : d.x < s.left + HEAD_W + Z && scroll.scrollLeft > 0 ? -9 : 0, vy = !inside ? 0 : d.y > s.bottom - 18 ? 5 : d.y < s.top + RULER_H + 12 && scroll.scrollTop > 0 ? -5 : 0;
      if (!vx && !vy) { d.edge = 0; return; }
      d.edge = d.edge || performance.now();
      if (performance.now() - d.edge > 380) { st.auto = true; scroll.scrollLeft += vx; scroll.scrollTop += vy; aim(d, d.x, d.y); }
      st.nudging = true; requestAnimationFrame(step);
    };
    st.nudging = true; requestAnimationFrame(step);
  }
  const finish = (e, cancelled) => {
    const d = st.press; if (!d || (e && e.pointerId !== d.pid)) return;
    clearTimeout(d.timer); st.press = null; st.drag = null; drop.classList.add('hidden');
    if (d.el) d.el.classList.remove('lift');
    if (d.chip) d.chip.remove();
    if (!d.on) return;
    st.justDragged = true; setTimeout(() => { st.justDragged = false; }, 60); // swallow the click that follows
    if (cancelled) return;
    if (d.kind === 'size') { if (d.to) setLength(d.id, d.to); }
    else if (d.kind === 'new') { if (d.at) place(d.item, d.at.lane, d.at.beat, true); }
    else if (d.at) moveClip(d.id, d.at.lane, d.at.beat);
  };
  for (const n of [area, pads]) { n.addEventListener('pointermove', move); n.addEventListener('pointerup', e => finish(e)); n.addEventListener('pointercancel', e => finish(e, true)); }
  // Once a block is picked up, the finger moves the block and not the page.
  for (const n of [scroll, pads]) n.addEventListener('touchmove', e => { if (st.drag && e.cancelable) e.preventDefault(); }, { passive: false });

  /* ---------- the tray: tap to hear and pick, drag onto a lane ---------- */
  pads.addEventListener('click', e => {
    if (st.justDragged) { st.justDragged = false; return; }
    const b = e.target.closest('.bk-pad'), it = b && b._item; if (!it || b._longPressed) return;
    if (st.aud && st.aud.ref === it.ref) { stopAudition(); return; }
    st.brush = it; if (st.sel) select(null);
    audition(it); drawGrid();
  });
  pads.addEventListener('pointerdown', e => {
    const b = e.target.closest('.bk-pad'), it = b && b._item; if (!it || e.button > 0) return;
    st.press = { kind: 'new', item: it, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pid: e.pointerId, pad: b, len: naturalBeats(it), color: it.def ? catOf(it.def.cat).color : OWN_COLOR };
  });
  pads.addEventListener('pointermove', e => {
    const d = st.press; if (!d || d.kind !== 'new' || d.on || e.pointerId !== d.pid) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    // The tray itself scrolls sideways (or up and down when it is at the side); pulling towards the lanes picks a block up.
    const side = getComputedStyle(body).flexDirection === 'row', out = side ? -dx : -dy, along = Math.abs(side ? dy : dx);
    if (e.pointerType === 'mouse' ? Math.hypot(dx, dy) < 8 : out < 9 || out < along) return;
    d.on = true; st.drag = d; stopAudition();
    try { d.pad.setPointerCapture(d.pid); } catch (err) {}
    d.chip = h('div', { class: 'bk-chip' }, d.item.name); d.chip.style.setProperty('--c', d.color);
    document.body.append(d.chip);
  }, true);
  pads.addEventListener('pointermove', e => { const d = st.drag; if (d && d.chip) d.chip.style.transform = `translate(${e.clientX}px, ${e.clientY - 34}px) translate(-50%, -50%)`; });

  /* ---------- ruler: tap to move the playhead, drag to loop some bars ---------- */
  let rd = null;
  const rulerBar = e => (e.clientX - ruler.getBoundingClientRect().left) / barW();
  ruler.addEventListener('pointerdown', e => { rd = { from: rulerBar(e), x: e.clientX }; ruler.setPointerCapture(e.pointerId); });
  ruler.addEventListener('pointermove', e => {
    if (!rd || (!rd.on && Math.abs(e.clientX - rd.x) < 10)) return;
    if (!rd.on) { rd.on = true; app.begin('Loop bars'); }
    const a = Math.max(0, Math.floor(Math.min(rd.from, rulerBar(e)))), z = Math.max(a + 1, Math.ceil(Math.max(rd.from, rulerBar(e))));
    app.live(p => { p.loop = { on: true, start: a * BAR, end: z * BAR }; }, 'loop');
  });
  const rulerEnd = e => {
    if (!rd) return;
    if (rd.on) { app.end('loop'); const l = P().loop; toast(`Looping bars ${l.start / BAR + 1} to ${l.end / BAR}. 🔁 turns it off.`, { ms: 2600 }); }
    else if (e.type === 'pointerup') { st.follow = true; svc.transport.seek(T.beatToSec(P(), Math.max(0, Math.floor(rd.from)) * BAR)); }
    rd = null;
  };
  ruler.addEventListener('pointerup', rulerEnd); ruler.addEventListener('pointercancel', rulerEnd);
  scroll.addEventListener('scroll', () => { if (!st.auto) st.follow = false; st.auto = false; }, { passive: true });

  /* ---------- panels ---------- */
  function cycleZoom() {
    const mid = (scroll.scrollLeft + (scroll.clientWidth - HEAD_W) / 2) / barW();
    setPref({ zoom: (prefs().zoom + 1) % ZOOMS.length });
    drawGrid(); scrollTo(mid * barW() - (scroll.clientWidth - HEAD_W) / 2);
  }
  function openKey() {
    const set = (root, mode) => { app.edit('Key', p => { p.key = { root, scale: mode }; }, 'meta'); render(); };
    const grid = h('div', { class: 'bk-keys' }), seg = h('div', { class: 'seg' });
    const render = () => {
      const k = blockKey(P().key);
      grid.replaceChildren(...ROOTS.map(r => h('button', { class: 'chip' + (r === k.root ? ' on' : ''), 'aria-pressed': r === k.root, onclick: () => set(r, k.mode) }, r)));
      seg.replaceChildren(...[['minor', 'Minor: moody'], ['major', 'Major: happy']].map(([m, l]) => h('button', { class: 'seg-btn' + (m === k.mode ? ' on' : ''), 'aria-pressed': m === k.mode, onclick: () => set(k.root, m) }, l)));
    };
    render();
    sheet({ title: 'Key', body: [h('p', {}, 'Every bass, chord and lead is remade in the key you pick, so it all still fits together. Speed is the BPM button at the top.'), seg, grid] });
  }
  function openMore() {
    menuSheet('Blocks', [
      { icon: '＋', label: 'Add a lane', action: () => { app.edit('Add lane', p => addLanes(p, 1), 'arrange'); requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; }); } },
      { icon: '🧩', label: 'New blocks tune', action: startSong },
      { icon: '▶', label: 'Open the demo tune', hint: 'a ready-made one to pull apart', action: openDemo },
      { icon: '🎞️', label: 'Fine-tune in Arrange', hint: 'split, fade and mix like any other song', action: () => svc.showView('arrange') },
      { icon: '🧹', label: 'Clear every lane', disabled: !lanes().some(t => t.clips.length), danger: true, action: async () => { if (await confirmSheet({ title: 'Clear every lane?', message: 'Takes all the blocks off. Undo brings them back.', confirmLabel: 'Clear', danger: true })) app.edit('Clear lanes', p => { for (const t of p.tracks) if (isLane(t)) t.clips = []; }, 'blocks'); } },
      { icon: '❓', label: 'Help', action: () => svc.openHelp('blocks') },
    ]);
  }
  function laneMenu(id) {
    const t = app.track(id); if (!t) return;
    const edit = (label, fn, kind) => app.edit(label, p => fn(p.tracks.find(x => x.id === id), p), kind);
    menuSheet(t.name, [
      { icon: t.mute ? '🔊' : '🔇', label: t.mute ? 'Turn it on' : 'Mute', action: () => toggleMute(id) },
      { icon: '⭐', label: t.solo ? 'Stop playing it alone' : 'Play it alone', action: () => edit('Solo lane', x => { x.solo = !x.solo; }, 'mix') },
      { icon: '🎚️', label: 'Volume and effects', hint: 'in the Mixer', action: () => { app.selectTrack(id); svc.showView('mixer'); } },
      { icon: '✏️', label: 'Rename', action: async () => { const n = await promptSheet({ title: 'Rename lane', value: t.name }); if (n) edit('Rename lane', x => { x.name = n; }, 'meta'); } },
      { separator: true },
      { icon: '🧹', label: 'Clear this lane', disabled: !t.clips.length, danger: true, action: () => edit('Clear lane', x => { x.clips = []; }, 'blocks') },
      { icon: '🗑', label: 'Delete this lane', disabled: lanes().length < 2, danger: true, action: () => edit('Delete lane', (x, p) => { p.tracks.splice(p.tracks.indexOf(x), 1); }, 'arrange') },
    ]);
  }

  const openSong = async p => { st.sel = null; st.brush = null; try { await projects.save(p); } catch (e) { toast(e.message, { type: 'error' }); } await svc.openSong(p); scrollTo(0); };
  async function startSong() {
    const p = P();
    if (lanes().length || p.tracks.some(t => t.clips.length)) return openSong(newBlocksSong());
    // An untouched song: turn it into a blocks tune rather than leave an empty one behind.
    app.edit('Start a blocks tune', q => { const n = newBlocksSong(q.name); Object.assign(q, { bpm: n.bpm, key: n.key, timeSig: [4, 4], tracks: n.tracks, loop: n.loop }); }, 'arrange');
  }
  const openDemo = () => openSong(demoSong());
  function useThisSong() {
    app.edit('Add lanes for blocks', p => addLanes(p, 6), 'arrange');
    toast(`Blocks will be made at ${Math.round(P().bpm * 10) / 10} BPM in ${keyName(P().key)} to match.`, { ms: 4000 });
  }
  function addOwn() {
    stopAudition();
    const list = h('div', { class: 'pick-list' }), q = h('input', { class: 'field', type: 'search', placeholder: 'Search your Library…', 'aria-label': 'Search your Library' });
    const render = () => {
      const term = q.value.toLowerCase(), arr = samples.all().filter(s => !['block', 'freeze', 'take'].includes(s.origin) && !prefs().own.includes(s.id) && (!term || s.name.toLowerCase().includes(term))).sort((a, b) => (b.origin === 'recording') - (a.origin === 'recording') || (b.created || 0) - (a.created || 0));
      list.replaceChildren(...arr.map(s => h('button', { class: 'pick-item', onclick: () => { setPref({ own: [s.id, ...prefs().own] }); s1.close(); drawTray(); toast(`“${s.name}” is in Vocals now.`, { type: 'ok' }); } }, h('span', {}, (s.origin === 'recording' ? '🎙️ ' : '') + s.name), h('span', { class: 'dim small' }, `${s.duration.toFixed(1)} s`))), arr.length ? '' : h('p', { class: 'dim' }, 'Nothing here yet.'));
    };
    q.oninput = render;
    const s1 = sheet({ title: 'Add your own sound', body: [
      h('p', {}, 'Say something daft into the mic, or pick any sound from your Library.'),
      h('button', { class: 'btn big', onclick: () => { s1.close(); svc.showView('record'); toast('Record it, tap Save, then come back to Blocks and add it here.', { ms: 5000 }); } }, '🎙️ Record one'), h('h3', {}, 'From your Library'), q, list] });
    render();
  }

  /* ---------- every frame, and staying up to date ---------- */
  function frame() {
    if (!lanes().length) return;
    const x = px(svc.transport.positionBeat);
    ph.style.transform = rulerPh.style.transform = `translateX(${x}px)`;
    keepInStep();
    if (svc.transport.playing && st.follow && !st.drag) {
      const w = scroll.clientWidth - HEAD_W, s = scroll.scrollLeft;
      if (x > s + w * 0.88 || x < s - 2) scrollTo(x - w * 0.12);
    }
  }
  const shown = () => el.isConnected;
  app.on('project', d => {
    if (d && d.kind === 'load') { st.sel = null; st.brush = null; st.warm = ''; stopAudition(); }
    if (!shown()) return;
    draw();
    if (d && (d.kind === 'load' || d.kind === 'meta' || d.kind === 'arrange' || d.kind === 'undo')) { PACK.blocks.forEach(paintBlock); warm(); }
  });
  onBlockReady((id, def) => { if (shown() && def.pack === PACK.id) { paintBlock(def); markPads(); } });
  onMaking(n => { if (shown()) drawMaking(n); });
  samples.onChange(() => { if (shown() && lanes().length) { markPads(); if (prefs().cat === 'vocals') drawTray(); } });
  addEventListener('resize', () => { if (shown()) draw(); });

  return {
    id: 'blocks', el, frame, deleteSelection, repeatSel, addAtPlayhead,
    show() { st.headKey = st.numKey = ''; draw(); drawTray(); PACK.blocks.forEach(paintBlock); drawMaking(makingBlocks()); warm(); scrollTo(prefs().x || 0); },
    hide() { stopAudition(); setPref({ x: scroll.scrollLeft }); },
    onPlay() { st.follow = true; stopAudition(); },
    escape() { if (st.sel) { select(null); return true; } return false; },
    // for tests
    _place: place, _state: st,
  };
}
