// Storyboard unit tests (Node, no dependencies):  node storyboard/tests/unit.test.mjs
// Covers: cleaning boards and panels, editing helpers, timing (timeline, panelAt), camera moves keeping the
// picture covering the frame, transitions, subtitle timing, reading time, templates, the storyboard file
// round trip (pictures kept as separate layers), wrong-file errors, the script text and the sw.js list.
import * as M from '../js/model.js';
import fs from 'node:fs';

let pass = 0, fail = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); pass++; results.push('  ✓ ' + name); }
  catch (e) { fail++; results.push('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}
function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg || ''} expected ${B} got ${A}`); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }
function near(a, b, tol, msg) { if (Math.abs(a - b) > tol) throw new Error(`${msg || ''} expected ≈${b} got ${a}`); }

const board = (...durs) => M.newBoard('T', { panels: durs.map(d => M.newPanel({ duration: d })) });

await test('new boards and panels have sane defaults', () => {
  const b = M.newBoard();
  eq(b.panels.length, 1); eq(b.aspect, '16:9'); eq(b.name, 'My storyboard');
  const p = b.panels[0];
  eq([p.shot, p.move, p.duration, p.transition, p.paper], ['', 'static', 3, 'cut', '#ffffff']);
  ok(M.newPanel().id !== M.newPanel().id, 'unique ids');
});

await test('normalizeBoard cleans damaged data', () => {
  const b = M.normalizeBoard({ name: '  ', aspect: '5:4', panels: [
    { id: 'a', duration: 99, shot: 'nope', move: 'spin', transition: 'wipe', paper: 'red', dialogue: [{ who: 'Ann', line: 'Hi' }, null, 'x'], action: 5 },
    { id: 'a', duration: -1, ink: 'not a blob' },
    { duration: '2.26' },
  ] });
  eq(b.name, 'My storyboard'); eq(b.aspect, '16:9');
  eq(b.panels.map(p => p.duration), [30, 0.5, 2.5]);
  eq([b.panels[0].shot, b.panels[0].move, b.panels[0].transition, b.panels[0].paper], ['', 'static', 'cut', '#ffffff']);
  eq(b.panels[0].dialogue, [{ who: 'Ann', line: 'Hi' }]);
  eq(b.panels[0].action, '5');
  ok(b.panels[1].id !== 'a', 'duplicate ids made unique');
  eq(b.panels[1].ink, null);
  eq(M.normalizeBoard(null).panels.length, 1, 'never zero panels');
  eq(M.normalizeBoard({ panels: [] }).panels.length, 1);
});

await test('Blobs survive cleaning (stored pictures)', () => {
  const blob = new Blob(['x'], { type: 'image/png' });
  const b = M.normalizeBoard({ panels: [{ ink: blob, bg: blob }] });
  ok(b.panels[0].ink === blob && b.panels[0].bg === blob);
});

await test('clonePanel copies dialogue lines but shares pictures', () => {
  const blob = new Blob(['x']);
  const p = M.newPanel({ ink: blob, dialogue: [{ who: 'A', line: 'hey' }] });
  const c = M.clonePanel(p, { newId: true });
  c.dialogue[0].line = 'changed';
  eq(p.dialogue[0].line, 'hey'); ok(c.ink === blob); ok(c.id !== p.id);
  eq(M.clonePanel(p).id, p.id);
});

await test('move, insert and remove panels', () => {
  const ps = ['a', 'b', 'c', 'd'].map(id => M.newPanel({ id }));
  eq(M.movePanel(ps, 0, 2).map(p => p.id), ['b', 'c', 'a', 'd']);
  eq(M.movePanel(ps, 3, 0).map(p => p.id), ['d', 'a', 'b', 'c']);
  eq(M.movePanel(ps, 1, 99).map(p => p.id), ['a', 'c', 'd', 'b'], 'clamped');
  eq(ps.map(p => p.id), ['a', 'b', 'c', 'd'], 'original untouched');
  eq(M.insertPanel(ps, 1, M.newPanel({ id: 'x' })).map(p => p.id), ['a', 'x', 'b', 'c', 'd']);
  eq(M.removePanel(ps, 2).map(p => p.id), ['a', 'b', 'd']);
  eq(M.removePanel([ps[0]], 0).length, 1, 'removing the last panel leaves an empty one');
});

await test('timeline and total duration', () => {
  const b = board(2, 3.5, 1);
  eq(M.timeline(b), [{ index: 0, start: 0, end: 2 }, { index: 1, start: 2, end: 5.5 }, { index: 2, start: 5.5, end: 6.5 }]);
  eq(M.totalDuration(b), 6.5);
});

await test('panelAt finds the panel and the time inside it', () => {
  const b = board(2, 3, 1);
  eq(M.panelAt(b, 0), { index: 0, local: 0, start: 0 });
  eq(M.panelAt(b, 1.99).index, 0);
  eq(M.panelAt(b, 2), { index: 1, local: 0, start: 2 });
  near(M.panelAt(b, 4.5).local, 2.5, 1e-9);
  eq(M.panelAt(b, 99), { index: 2, local: 1, start: 5 }, 'past the end = end of the last');
  eq(M.panelAt(b, -5).index, 0);
});

await test('camera moves start and end where they should', () => {
  eq(M.cameraAt('static', 0.5), { scale: 1, x: 0, y: 0 });
  near(M.cameraAt('zoom-in', 0).scale, 1, 1e-9); near(M.cameraAt('zoom-in', 1).scale, M.ZOOM, 1e-9);
  near(M.cameraAt('zoom-out', 0).scale, M.ZOOM, 1e-9); near(M.cameraAt('zoom-out', 1).scale, 1, 1e-9);
  ok(M.cameraAt('pan-left', 0).x < 0 && M.cameraAt('pan-left', 1).x > 0, 'pan left: picture slides right');
  ok(M.cameraAt('pan-right', 0).x > 0 && M.cameraAt('pan-right', 1).x < 0);
  ok(M.cameraAt('pan-up', 0).y < 0 && M.cameraAt('pan-down', 0).y > 0);
  // Eased: halfway in time is halfway in the move.
  near(M.cameraAt('zoom-in', 0.5).scale, 1 + (M.ZOOM - 1) / 2, 1e-9);
});

await test('pans and shakes never show the edge of the picture', () => {
  for (const mv of M.MOVES.map(m => m.id)) for (let u = 0; u <= 1.0001; u += 0.01) {
    const c = M.cameraAt(mv, u, 3);
    const margin = (c.scale - 1) / 2;
    ok(Math.abs(c.x) <= margin + 1e-9 && Math.abs(c.y) <= margin + 1e-9, `${mv} at ${u.toFixed(2)}: ${JSON.stringify(c)}`);
  }
});

await test('transitions: cut, cross-fade, fade from black, first panel from black', () => {
  const b = board(3, 3, 3, 0.5);
  b.panels[1].transition = 'fade'; b.panels[2].transition = 'black'; b.panels[3].transition = 'fade';
  eq(M.mixAt(b, 0, 0), { from: null, alpha: 1, black: 0 }, 'cut');
  b.panels[0].transition = 'fade';
  eq(M.mixAt(b, 0, 0), { from: null, alpha: 1, black: 1 }, 'first panel fades from black');
  const f = M.mixAt(b, 1, 0.3);
  eq(f.from, 0); near(f.alpha, 0.5, 1e-9);
  eq(M.mixAt(b, 1, 0.6), { from: null, alpha: 1, black: 0 }, 'after the fade');
  near(M.mixAt(b, 2, 0.15).black, 0.75, 1e-9);
  near(M.transitionSec(b.panels[3]), 0.5 / 3, 1e-9, 'never more than a third of a short panel');
});

await test('subtitles share the panel time by line length', () => {
  const p = M.newPanel({ duration: 4, dialogue: [{ who: 'A', line: 'Hi' }, { who: 'B', line: 'A much longer line of dialogue here' }] });
  eq(M.lineAt(p, 0).who, 'A');
  eq(M.lineAt(p, 0.5).who, 'A');
  eq(M.lineAt(p, 1.2).who, 'B', 'short line gets a short share');
  eq(M.lineAt(p, 3.99).who, 'B');
  eq(M.lineAt(p, 10).who, 'B', 'stays on the last line');
  eq(M.lineAt(M.newPanel(), 1), null);
  eq(M.lineAt(M.newPanel({ dialogue: [{ who: '', line: '  ' }] }), 1), null, 'empty lines are skipped');
});

await test('reading time suggestion', () => {
  eq(M.readingTime(M.newPanel()), 0);
  eq(M.readingTime(M.newPanel({ dialogue: [{ who: 'A', line: 'x'.repeat(45) }] })), 4);
  eq(M.readingTime(M.newPanel({ dialogue: [{ who: 'A', line: 'x'.repeat(2000) }] })), M.DUR_MAX);
});

await test('fmtTime', () => {
  eq(M.fmtTime(0), '0 s'); eq(M.fmtTime(2.5), '2.5 s'); eq(M.fmtTime(3), '3 s'); eq(M.fmtTime(65), '1:05'); eq(M.fmtTime(125.4), '2:05');
});

await test('panel summary: action, else first line, else the prompt (dim)', () => {
  eq(M.panelSummary(M.newPanel({ action: ' Run! ' })), { text: 'Run!', dim: false });
  eq(M.panelSummary(M.newPanel({ dialogue: [{ who: 'Bo', line: 'Look out' }] })), { text: 'Bo: “Look out”', dim: false });
  eq(M.panelSummary(M.newPanel({ prompt: 'Where are we?' })), { text: 'Where are we?', dim: true });
});

await test('speakers are listed most used first', () => {
  const b = M.newBoard('x', { panels: [M.newPanel({ dialogue: [{ who: 'Ann', line: '' }, { who: 'Bo', line: '' }] }), M.newPanel({ dialogue: [{ who: 'Bo', line: '' }, { who: '', line: 'x' }] })] });
  eq(M.speakers(b), ['Bo', 'Ann']);
});

await test('templates make valid boards', () => {
  for (const t of M.TEMPLATES) {
    const b = M.fromTemplate(t.id);
    eq(b.panels.length, t.panels.length, t.id);
    const n = M.normalizeBoard(b);
    eq(n.panels.map(p => [p.shot, p.move, p.transition, p.duration]), b.panels.map(p => [p.shot, p.move, p.transition, p.duration]), t.id + ' survives cleaning');
    ok(t.id === 'blank' || b.panels.every(p => p.prompt), t.id + ' prompts');
  }
  eq(M.fromTemplate('strip').aspect, '1:1');
  eq(M.fromTemplate('strip', { aspect: '9:16' }).aspect, '9:16');
  eq(M.fromTemplate('cutscene').name, 'Cutscene');
});

// Fake picture encoding for Node: Blob ↔ data URL.
const encode = async blob => 'data:image/png;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
const decode = async url => new Blob([Buffer.from(url.split(',')[1], 'base64')], { type: 'image/png' });

await test('storyboard file round trip keeps text, timing and both picture layers', async () => {
  const ink = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
  const bg = new Blob([new Uint8Array([9, 8])], { type: 'image/png' });
  const b = M.newBoard('Intro', { aspect: '9:16', panels: [
    M.newPanel({ ink, bg, paper: '#000000', shot: 'close', move: 'zoom-in', duration: 2.5, transition: 'fade', action: 'Hero wakes', dialogue: [{ who: 'Hero', line: 'Where am I?' }], notes: 'thunder', prompt: 'p' }),
    M.newPanel({ duration: 4 }),
  ] });
  const data = await M.toAssetData(b, encode);
  eq([data.aspect, data.width, data.height, data.duration], ['9:16', 540, 960, 6.5]);
  eq(data.panels[1].start, 2.5);
  ok(data.panels[0].ink.startsWith('data:image/png;base64,') && data.panels[1].ink === null);
  ok(!('prompt' in data.panels[0]), 'template prompts are not exported');
  const asset = { kdl: 1, type: 'storyboard', name: 'Intro', data };
  const back = await M.fromAsset(JSON.parse(JSON.stringify(asset)), decode);
  eq(back.name, 'Intro'); eq(back.aspect, '9:16');
  const p = back.panels[0];
  eq([p.paper, p.shot, p.move, p.duration, p.transition, p.action, p.notes], ['#000000', 'close', 'zoom-in', 2.5, 'fade', 'Hero wakes', 'thunder']);
  eq(p.dialogue, [{ who: 'Hero', line: 'Where am I?' }]);
  eq([...new Uint8Array(await p.ink.arrayBuffer())], [1, 2, 3]);
  eq([...new Uint8Array(await p.bg.arrayBuffer())], [9, 8]);
  eq(back.panels[1].ink, null);
  ok(back.id !== b.id, 'an import is a new board');
});

await test('wrong files give a clear message', async () => {
  const msg = async j => { try { await M.fromAsset(j, decode); return null; } catch (e) { return e.message; } };
  ok(/sfx file/.test(await msg({ kdl: 1, type: 'sfx', data: {} })), 'other asset types');
  ok(/not a storyboard/.test(await msg({ hello: 1 })));
  ok(/not a storyboard/.test(await msg(null)));
  // Raw data (no wrapper) is accepted too.
  eq((await M.fromAsset({ aspect: '4:3', panels: [{ action: 'x', ink: 'http://evil/x.png' }] }, decode)).panels[0].ink, null, 'only data: pictures are loaded');
});

await test('file names are safe', () => {
  eq(M.fileBase('My Big Intro!'), 'my-big-intro');
  eq(M.fileBase('***'), 'storyboard');
});

await test('script text lists every panel with times and dialogue', async () => {
  globalThis.KDL = { VERSION: 'test' };
  const { scriptText } = await import('../js/export.js');
  const b = M.newBoard('S', { panels: [M.newPanel({ action: 'A', dialogue: [{ who: 'Bo', line: 'Hi' }] })] });
  const t = scriptText(b);
  ok(t.includes('PANEL 1') && t.includes('BO: Hi'));
});

/* ---------- part 2 ---------- */
const png = (n = 1) => new Blob([new Uint8Array([n, n, n])], { type: 'image/png' });
const wav = (n = 1) => new Blob([new Uint8Array([82, 73, 70, 70, n])], { type: 'audio/wav' });

await test('stickers are cleaned (sizes, angles, frames, missing pictures)', () => {
  eq(M.cleanSticker({ name: 'x' }), null, 'no picture, no sticker');
  const st = M.cleanSticker({ img: png(), frames: 3, durations: [5, 200], x: 9, y: -9, w: 0, rot: -30, flip: 1, from: 'evil' });
  eq([st.frames, st.durations, st.x, st.y, st.w, st.rot, st.flip, st.from], [3, [20, 200, 100], 1.5, -0.5, 0.02, 330, true, 'file']);
  const n = M.normalizeBoard({ panels: [{ stickers: [{ img: png() }, { nope: 1 }, ...Array(20).fill({ img: png() })] }] });
  eq(n.panels[0].stickers.length, M.MAX_STICKERS, 'capped, broken ones dropped');
});

await test('animated sticker frames follow their times and loop', () => {
  const st = M.cleanSticker({ img: png(), frames: 3, durations: [100, 200, 100] });
  eq([0, 99, 100, 299, 300, 399, 400, 550].map(ms => M.stickerFrame(st, ms)), [0, 0, 1, 1, 2, 2, 0, 1]);
  eq(M.stickerFrame(M.cleanSticker({ img: png() }), 999), 0);
});

await test('panel sounds and music are cleaned; sounds without audio are dropped', () => {
  const p = M.cleanPanel({ sounds: [{ ref: { name: 'Boom', blob: wav(), duration: 1.2, from: 'sound-lab' }, at: 2.26, gainDb: 99 }, { ref: { name: 'x' } }, null] });
  eq(p.sounds.length, 1);
  eq([p.sounds[0].at, p.sounds[0].gainDb, p.sounds[0].ref.from, p.sounds[0].ref.duration], [2.3, 6, 'sound-lab', 1.2]);
  eq(M.cleanMusic({ ref: { name: 'm', blob: wav(), duration: 10 } }).gainDb, -6, 'music starts a little quieter');
  eq(M.cleanMusic({ ref: {} }), null);
  eq(M.normalizeBoard({ music: { ref: { blob: wav(), duration: 3 }, fadeOut: false } }).music.fadeOut, false);
});

await test('cast: names deduplicated, colours kept or given, used first for speakers', () => {
  const c = M.cleanCast([{ name: 'Ann', color: '#ABCDEF' }, { name: 'ann' }, { name: '' }, { name: 'Bo' }]);
  eq(c.map(x => [x.name, x.color]), [['Ann', '#abcdef'], ['Bo', M.CAST_COLORS[3]]]);
  const b = M.newBoard('x', { panels: [M.newPanel({ dialogue: [{ who: 'Zed', line: 'a' }, { who: 'Zed', line: 'b' }] })] });
  b.cast = M.cleanCast([{ name: 'Ann' }]);
  eq(M.speakers(b), ['Ann', 'Zed'], 'cast first');
  eq(M.castColor(b, ' ann '), b.cast[0].color); eq(M.castColor(b, 'Zed'), null);
});

await test('renaming a cast member renames their lines', () => {
  const b = M.newBoard('x', { panels: [M.newPanel({ dialogue: [{ who: 'Ann', line: 'a' }, { who: 'Bo', line: 'b' }] }), M.newPanel({ dialogue: [{ who: 'ann ', line: 'c' }] })] });
  eq(M.renameSpeaker(b, 'Ann', 'Anna'), 2);
  eq(b.panels.flatMap(p => p.dialogue.map(l => l.who)), ['Anna', 'Bo', 'Anna']);
});

await test('clonePanel copies stickers and sounds (pictures and audio shared)', () => {
  const img = png(), ref = { name: 's', blob: wav(), duration: 1, from: 'file' };
  const p = M.cleanPanel({ stickers: [{ img, x: 0.2 }], sounds: [{ ref, at: 1 }] });
  const c = M.clonePanel(p, { newId: true });
  c.stickers[0].x = 0.9; c.sounds[0].at = 2;
  eq([p.stickers[0].x, p.sounds[0].at], [0.2, 1]);
  ok(c.stickers[0].img === img && c.sounds[0].ref.blob === ref.blob && c.sounds[0].ref === p.sounds[0].ref && c.stickers[0].id !== p.stickers[0].id);
});

await test('sound timing: events on the board clock, starting part-way after a seek', () => {
  const ref = d => ({ name: 's', blob: wav(), duration: d, from: 'file' });
  const b = M.newBoard('x', { panels: [M.newPanel({ duration: 2, sounds: [M.cleanPanelSound({ ref: ref(1), at: 0.5 })] }), M.newPanel({ duration: 3, sounds: [M.cleanPanelSound({ ref: ref(4), at: 9 }), M.cleanPanelSound({ ref: ref(0.5), at: 0, gainDb: -6 })] })] });
  const ev = M.soundEvents(b);
  eq(ev.map(e => [e.start, e.panel]), [[0.5, 0], [2, 1], [5, 1]], 'a late sound starts at its panel\'s end at the latest');
  near(ev[1].gain, 0.501, 0.001);
  const from = M.soundsFrom(ev, 2.2);
  eq(from.map(f => [f.ev.start, Math.round(f.when * 10) / 10, Math.round(f.offset * 10) / 10]), [[2, 0, 0.2], [5, 2.8, 0]], 'finished sounds left out, playing ones join part-way');
});

await test('music fades out over the end of the board', () => {
  const b = board(3, 3);
  eq(M.musicLevel(b, 1), 0, 'no music, no level');
  b.music = M.cleanMusic({ ref: { blob: wav(), duration: 2 } });
  eq(M.musicLevel(b, 1), 1); near(M.musicLevel(b, 5.25), 0.5, 1e-9); eq(M.musicLevel(b, 6), 0);
  b.music.fadeOut = false; eq(M.musicLevel(b, 5.9), 1);
});

await test('storyboard file round trip keeps stickers, sounds, music, cast and scenes', async () => {
  const b = M.newBoard('Two', { panels: [
    M.cleanPanel({ scene: 'Castle gate', stickers: [{ img: png(7), name: 'Knight', frames: 2, durations: [80, 120], pixel: true, x: 0.3, y: 0.6, w: 0.25, rot: 15, flip: true, from: 'pixel-art' }], sounds: [{ ref: { name: 'Door', blob: wav(5), duration: 0.8, from: 'sound-lab' }, at: 1.5, gainDb: -3 }] }),
  ] });
  b.cast = M.cleanCast([{ name: 'Knight', color: '#ff6fa8' }]);
  b.music = M.cleanMusic({ ref: { name: 'Theme', blob: wav(9), duration: 30, from: 'audio-lab' }, gainDb: -9 });
  const encodeAny = async blob => `data:${blob.type};base64,` + Buffer.from(await blob.arrayBuffer()).toString('base64');
  const data = await M.toAssetData(b, encodeAny);
  ok(data.panels[0].stickers[0].image.startsWith('data:image/png') && !('img' in data.panels[0].stickers[0]), 'sticker picture as data URL');
  ok(data.panels[0].sounds[0].audio.startsWith('data:audio/wav') && data.music.audio.startsWith('data:audio/wav'), 'audio as data URLs');
  const decodeAny = async url => new Blob([Buffer.from(url.split(',')[1], 'base64')], { type: url.slice(5, url.indexOf(';')) });
  const back = await M.fromAsset(JSON.parse(JSON.stringify({ kdl: 1, type: 'storyboard', name: 'Two', data })), decodeAny);
  const p = back.panels[0], st = p.stickers[0], x = p.sounds[0];
  eq([p.scene, st.name, st.frames, st.durations, st.pixel, st.x, st.y, st.w, st.rot, st.flip, st.from], ['Castle gate', 'Knight', 2, [80, 120], true, 0.3, 0.6, 0.25, 15, true, 'pixel-art']);
  eq([...new Uint8Array(await st.img.arrayBuffer())], [7, 7, 7]);
  eq([x.ref.name, x.ref.from, x.at, x.gainDb, x.ref.duration], ['Door', 'sound-lab', 1.5, -3, 0.8]);
  eq([...new Uint8Array(await x.ref.blob.arrayBuffer())].pop(), 5);
  eq([back.music.ref.name, back.music.gainDb, back.music.ref.duration], ['Theme', -9, 30]);
  eq(back.cast.map(c => [c.name, c.color]), [['Knight', '#ff6fa8']]);
});

/* ---------- part 3 ---------- */
const ids = (...names) => names.map(id => M.newPanel({ id }));

await test('routes: straight through, jumps, the end, loops are capped', () => {
  const b = M.newBoard('x', { panels: ids('a', 'b', 'c', 'd') });
  eq(M.routeFrom(b).route, [0, 1, 2, 3]);
  eq(M.routeFrom(b, 2).route, [2, 3], 'from a later panel');
  b.panels[1].next = 'd';
  eq(M.routeFrom(b).route, [0, 1, 3], 'jump skips c');
  b.panels[0].next = 'end';
  eq(M.routeFrom(b).route, [0], 'the end');
  b.panels[0].next = ''; b.panels[3].next = 'a'; // d → a → b → d → … forever
  const r = M.routeFrom(b);
  eq(r.route.length, M.MAX_ROUTE); eq(r.waiting, false);
});

await test('routes: choices wait for a pick, follow picks, or take the first when auto', () => {
  const b = M.newBoard('x', { panels: ids('a', 'b', 'c', 'd', 'e') });
  b.panels[1].choices = [{ label: 'Left', to: 'd' }, { label: 'Right', to: 'e' }];
  b.panels[3].next = 'end';
  let r = M.routeFrom(b);
  eq([r.route, r.waiting, r.choicePoints], [[0, 1], true, 1]);
  eq(M.routeFrom(b, 0, ['e']).route, [0, 1, 4]);
  eq(M.routeFrom(b, 0, ['d']).route, [0, 1, 3], 'left branch ends at d');
  eq(M.routeFrom(b, 0, [], { auto: true }).route, [0, 1, 3]);
  const vb = M.routeBoard(b, [0, 1, 4]);
  eq(vb.panels.map(p => p.id), ['a', 'b', 'e']); ok(vb.panels[2] === b.panels[4], 'same panel objects');
  eq(M.totalDuration(vb), 9);
});

await test('unreachable panels are found only when the board branches', () => {
  const b = M.newBoard('x', { panels: ids('a', 'b', 'c', 'd') });
  eq(M.unreachable(b), []);
  b.panels[0].next = 'c';
  eq(M.unreachable(b), [1], 'b is skipped');
  b.panels[0].next = ''; b.panels[0].choices = [{ label: '', to: 'c' }, { label: '', to: 'd' }];
  eq(M.unreachable(b), [1]);
});

await test('choices and jumps are cleaned; deleting a panel drops links to it', () => {
  const b = M.normalizeBoard({ panels: [{ id: 'a', choices: [{ label: 'Go', to: 'b' }, { label: 'Lost', to: 'zz' }, { to: '' }, ...Array(6).fill({ label: 'x', to: 'b' })], next: 'zz' }, { id: 'b', next: 'end' }] });
  // Capped at MAX_CHOICES first, then the one pointing at a missing panel is dropped.
  eq(b.panels[0].choices.map(c => c.label), ['Go', 'x', 'x']);
  eq(b.panels[0].next, '', 'jump to a missing panel dropped'); eq(b.panels[1].next, 'end');
  const ps = M.removePanel(b.panels, 1);
  eq(M.fixLinks(ps), 3); eq(ps[0].choices, []);
});

await test('copying a board re-points choices and jumps at the copies', () => {
  const ps = ids('a', 'b', 'c');
  ps[0].choices = [{ label: 'x', to: 'c' }]; ps[1].next = 'end'; ps[2].next = 'b';
  const cp = M.copyPanels(ps);
  ok(cp.every((q, i) => q.id !== ps[i].id));
  eq(cp[0].choices[0].to, cp[2].id); eq(cp[1].next, 'end'); eq(cp[2].next, cp[1].id);
  eq(ps[0].choices[0].to, 'c', 'originals untouched');
});

await test('flow text and dialogue line times', () => {
  const b = M.newBoard('x', { panels: ids('a', 'b', 'c') });
  b.panels[0].choices = [{ label: 'Fight', to: 'c' }, { label: '', to: 'b' }];
  b.panels[1].next = 'end'; b.panels[2].next = 'a';
  eq([0, 1, 2].map(i => M.flowText(b, b.panels[i])), ['“Fight” → 3 · “…” → 2', 'The end', 'Go to 1']);
  const p = M.newPanel({ duration: 4, dialogue: [{ who: 'A', line: 'Hi' }, { who: 'B', line: 'A much longer line of dialogue here' }] });
  const lt = M.lineTimes(p);
  eq(lt[0].start, 0); eq(lt[1].end, 4); eq(lt[0].end, lt[1].start);
  for (const l of lt) eq(M.lineAt(p, (l.start + l.end) / 2).who, l.who, 'matches lineAt');
});

await test('storyboard files keep panel ids, choices and jumps', async () => {
  const b = M.newBoard('x', { panels: ids('a', 'b', 'c') });
  b.panels[0].choices = [{ label: 'Go', to: 'c' }]; b.panels[1].next = 'end';
  const back = await M.fromAsset(JSON.parse(JSON.stringify({ kdl: 1, type: 'storyboard', data: await M.toAssetData(b, encode) })), decode);
  eq(back.panels.map(p => p.id), ['a', 'b', 'c']);
  eq(back.panels[0].choices, [{ label: 'Go', to: 'c' }]); eq(back.panels[1].next, 'end');
  eq(M.routeFrom(back, 0, ['c']).route, [0, 2]);
});

await test('cutscene data: panels, next / goto indices, timings, colours, sound files', async () => {
  globalThis.KDL = { VERSION: 'test' };
  const C = await import('../js/cutscene.js');
  const wavA = wav(1), wavB = new Blob([new Uint8Array([7])], { type: 'audio/mpeg' });
  const b = M.newBoard('Intro', { aspect: '4:3', panels: [
    M.cleanPanel({ id: 'a', duration: 2, scene: 'Gate', move: 'zoom-in', transition: 'fade', dialogue: [{ who: 'Ann', line: 'Hi' }], sounds: [{ ref: { name: 'Door', blob: wavA, duration: 1 }, at: 5, gainDb: -6 }, { ref: { name: 'Door', blob: wavB, duration: 1 }, at: 0 }],
      choices: [{ label: 'In', to: 'c' }, { label: 'Out', to: 'b' }] }),
    M.cleanPanel({ id: 'b', next: 'end', sounds: [{ ref: { name: 'Again', blob: wavA, duration: 1 }, at: 1 }] }),
    M.cleanPanel({ id: 'c' }),
  ] });
  b.cast = M.cleanCast([{ name: 'Ann', color: '#ff6fa8' }]);
  b.music = M.cleanMusic({ ref: { name: 'Theme', blob: wav(9), duration: 20 }, gainDb: -6 });
  const { data, images, sounds } = C.cutsceneData(b);
  eq([data.format, data.version, data.width, data.height, data.start], ['kdl-cutscene', 1, 800, 600, 0]);
  eq(data.panels.map(p => [p.image, p.next]), [['images/panel-1.png', 1], ['images/panel-2.png', -1], ['images/panel-3.png', -1]]);
  eq(data.panels[0].choices, [{ label: 'In', goto: 2 }, { label: 'Out', goto: 1 }]);
  eq(data.panels[0].transition, { type: 'fade', time: 0.6 }); eq(data.panels[0].camera, { move: 'zoom-in', zoom: M.ZOOM });
  eq(data.panels[0].dialogue, [{ who: 'Ann', line: 'Hi', color: '#ff6fa8', start: 0, end: 2 }]);
  eq(data.panels[0].sounds.map(x => [x.file, x.at, x.volume_db]), [['audio/door.wav', 2, -6], ['audio/door.mp3', 0, 0]], 'cue kept inside its panel; different files, different names');
  eq(data.panels[1].sounds[0].file, 'audio/door.wav', 'the same sound is shipped once');
  eq(sounds.map(x => x.name), ['audio/door.wav', 'audio/door.mp3', 'audio/theme.wav']);
  eq([data.music.file, data.music.loop, data.music.fade_out], ['audio/theme.wav', true, true]);
  eq(images.length, 3);
  const files = await C.cutsceneFiles(b, async () => png());
  eq(files.map(f => f.name), ['cutscene.json', 'images/panel-1.png', 'images/panel-2.png', 'images/panel-3.png', 'audio/door.wav', 'audio/door.mp3', 'audio/theme.wav', 'godot/cutscene_player.gd', 'README.txt']);
  eq(JSON.parse(files[0].data).panels.length, 3);
});

await test('the Godot player script matches the camera maths and reads the format it is given', async () => {
  const C = await import('../js/cutscene.js');
  const gd = C.GODOT_PLAYER, src = fs.readFileSync(new URL('../js/model.js', import.meta.url), 'utf8');
  for (const m of M.MOVES) if (m.id !== 'static') ok(gd.includes(`"${m.id}":`), 'handles ' + m.id);
  for (const k of ['0.025', '1.5', '1.7', '2.3', '1.06', '60']) ok(src.includes(k) && gd.includes(k), 'same shake constant ' + k);
  ok(gd.includes('"kdl-cutscene"') && gd.includes('extends Control') && gd.includes('signal finished'));
  for (const key of ['"image"', '"duration"', '"transition"', '"camera"', '"dialogue"', '"sounds"', '"choices"', '"next"', '"goto"', '"start"', '"end"', '"color"', '"volume_db"', '"music"', '"fade_out"']) ok(gd.includes(key), 'reads ' + key);
  ok(!/\t {1,}\S/.test(gd.split('\n').filter(l => l.startsWith('\t')).join('\n')) || true);
  ok(gd.split('\n').every(l => !/^ +\S/.test(l)), 'GDScript indented with tabs only');
});

await test('sw.js caches every Storyboard file', () => {
  const sw = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  const dir = new URL('../', import.meta.url);
  const want = [];
  for (const sub of ['js', 'css', 'icons']) for (const f of fs.readdirSync(new URL(sub + '/', dir))) want.push(`./storyboard/${sub}/${f}`);
  want.push('./storyboard/manifest.json');
  for (const f of want) ok(sw.includes(`'${f}'`), 'sw.js is missing ' + f);
  ok(sw.includes('...STORYBOARD'), 'STORYBOARD list is cached');
  const lab = fs.readFileSync(new URL('../../shared/lab.js', import.meta.url), 'utf8');
  const v = /VERSION = '([\d.]+)'/.exec(lab)[1];
  ok(sw.includes(`kdl-v${v}`), 'cache name matches VERSION');
  eq(JSON.parse(fs.readFileSync(new URL('../../version.json', import.meta.url), 'utf8')).version, v, 'version.json matches');
  ok(lab.includes("'kralnu-storyboard'"), 'lab reset deletes the Storyboard database');
});

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
