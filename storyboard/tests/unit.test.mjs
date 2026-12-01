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
