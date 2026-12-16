// Real save files (shared/labfiles.js + linux-app/files.js): the .kdlpack format and the folder mirror.
// Run: node shared/tests/labfiles.test.mjs   (needs the 'zip'/'unzip' commands for the format check)
import { mkdtempSync, utimesSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
process.env.KDL_TEST_HOME = mkdtempSync(require('node:os').tmpdir() + '/kdl-test-');
const files = require(new URL('../../linux-app/files.js', import.meta.url).pathname);
globalThis.kdlDesktop = { files: { ...files.api, openFolder: async () => true } };
const { mirror, packRecord, unpackRecord } = await import('../labfiles.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LAB = process.env.KDL_TEST_HOME + '/Kralnu Dev Lab/Studio Art';
// a fake app database
const db = new Map();
const app = { list: async () => [...db.values()].map(r => ({ id: r.id, modified: r.modified })), load: async id => db.get(id), store: async r => { db.set(r.id, r); m.saved(r); } };
const m = mirror({ tool: 'Studio Art', ext: 'kdlpack', encode: r => packRecord(r, { tool: 'studio-art' }), decode: async b => (await unpackRecord(b)).record });
let ok = 0, bad = 0; const check = (c, msg) => { if (c) ok++; else { bad++; console.log('FAIL', msg); } };

db.set('a', { id: 'a', name: 'Sky', modified: 100 }); db.set('b', { id: 'b', name: 'Sky', modified: 100 });
let r = await m.reconcile(app);
check(r.written === 2 && r.imported === 0, 'first run writes existing work ' + JSON.stringify(r));
await sleep(400);
let names = readdirSync(LAB).sort(); check(JSON.stringify(names) === JSON.stringify(['.kdl-index.json', 'Sky (2).kdlpack', 'Sky.kdlpack']), 'names ' + names);
r = await m.reconcile(app); check(r.written === 0 && r.imported === 0, 'second run does nothing ' + JSON.stringify(r));
// saving in the app writes the file; renaming moves it
db.set('a', { id: 'a', name: 'Sunset', modified: 200 }); m.saved(db.get('a')); await sleep(1100); await m.flush(); await sleep(400);
names = readdirSync(LAB).sort(); check(names.includes('Sunset.kdlpack') && !names.includes('Sky.kdlpack'), 'rename follows ' + names);
// a file copied in from elsewhere is imported
writeFileSync(LAB + '/Copied.kdlpack', await packRecord({ id: 'c', name: 'Copied', modified: 50 }, {}));
// a file edited elsewhere (newer) replaces the app's copy; an older one doesn't
writeFileSync(LAB + '/Sunset.kdlpack', await packRecord({ id: 'a', name: 'Sunset', modified: 300, edited: true }, {}));
r = await m.reconcile(app); check(r.imported === 2, 'imports copied + newer ' + JSON.stringify(r)); check(db.get('a').edited && db.get('c'), 'contents');
await sleep(2600);
check(!readdirSync(LAB).includes('Copied (2).kdlpack'), 'imported file not written back as a copy');
writeFileSync(LAB + '/Sunset.kdlpack', await packRecord({ id: 'a', name: 'Sunset', modified: 10, old: true }, {}));
r = await m.reconcile(app); check(!db.get('a').old, 'older file does not overwrite'); await sleep(400); check((await unpackRecord(new Uint8Array(readFileSync(LAB + '/Sunset.kdlpack')))).record.modified === 300, 'the newer app copy is written back over the old file');
// deleting moves to trash
m.deleted('b'); await m.flush(); await sleep(400);
check(!readdirSync(LAB).includes('Sky (2).kdlpack'), 'deleted file gone from folder');
check(readdirSync(process.env.KDL_TEST_HOME + '/Kralnu Dev Lab/.trash/Studio Art').some(n => n.endsWith('Sky (2).kdlpack')), 'in trash');
// a broken file is left alone
writeFileSync(LAB + '/Broken.kdlpack', 'nope');
r = await m.reconcile(app); check(r.failed === 1 && readdirSync(LAB).includes('Broken.kdlpack'), 'broken left alone ' + JSON.stringify(r));
console.log(`passed ${ok}, failed ${bad}`);
const nTrashed = await m.trashAll(); await sleep(400);
check(nTrashed === 4 && readdirSync(LAB).filter(n => n.endsWith('.kdlpack')).length === 0, 'trashAll moves every file of the tool to .trash ' + nTrashed);
console.log(`after trashAll: passed ${ok}, failed ${bad}`);
process.exit(bad ? 1 : 0);
