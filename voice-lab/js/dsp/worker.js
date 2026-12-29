// Voice rendering off the main thread, so the screen never freezes. One job at a time; a job can be cancelled
// between stages. Keeps the last few recordings (already analysed) so moving a slider only redoes what changed.
import { prepare, renderVoice } from './chain.js';
import { measureVoice } from './measure.js';

const KEEP_SAMPLES = 25e6; // about 9 minutes of recordings held ready
const ready = new Map(), cancelled = new Set();
let chain = Promise.resolve();
const channel = new MessageChannel(), waiting = [];
channel.port1.onmessage = () => { const f = waiting.shift(); if (f) f(); };
const breathe = () => new Promise(r => { waiting.push(r); channel.port2.postMessage(0); }); // lets "cancel" messages in

async function run(m) {
  const stop = () => { if (cancelled.has(m.id)) throw new Error('cancelled'); };
  const stage = (a, b) => async f => { self.postMessage({ id: m.id, progress: a + (b - a) * f }); await breathe(); stop(); };
  stop();
  const key = `${m.take}@${m.sr}`;
  let p = ready.get(key);
  if (!p) {
    if (!m.channels) { self.postMessage({ id: m.id, need: true }); return; }
    p = await prepare(m.channels, m.rate, m.sr, stage(0, 0.6));
  }
  ready.delete(key); ready.set(key, p); // most recently used last
  let total = 0; for (const [k, v] of [...ready].reverse()) { total += v.a.x.length; if (total > KEEP_SAMPLES && k !== key) ready.delete(k); }
  if (m.measure) { self.postMessage({ id: m.id, result: measureVoice(p.a) }); return; }
  const r = await renderVoice(p, m.voice, m.edit, { stereo: m.stereo, step: stage(m.channels ? 0.6 : 0, 1) });
  self.postMessage({ id: m.id, result: r }, r.channels.map(c => c.buffer));
}
self.onmessage = e => {
  const m = e.data;
  if (m.cancel) { cancelled.add(m.cancel); return; }
  if (m.forget) { for (const k of [...ready.keys()]) if (k.startsWith(m.forget + '@')) ready.delete(k); return; }
  chain = chain.then(() => run(m)).catch(err => self.postMessage({ id: m.id, error: err && err.message || String(err) })).then(() => { cancelled.delete(m.id); });
};
self.postMessage({ hello: true });
