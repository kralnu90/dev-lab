// Keeps one live instrument instance per instrument track, connected to that track's mixer strip.

import { createInstrument, effectiveParams } from '../instruments/index.js';

export class InstrumentHost {
  constructor(ctx, graph, getBuffer) {
    this.ctx = ctx; this.graph = graph; this.getBuffer = getBuffer;
    this.map = new Map(); // trackId -> { inst, kind, key }
  }

  sync(project) {
    const seen = new Set();
    for (const t of project.tracks) {
      if (t.type !== 'instrument' || !t.instrument || (t.frozen && t.frozen.sampleId)) continue; // frozen tracks play audio instead
      seen.add(t.id);
      const def = t.instrument;
      const key = JSON.stringify([def.kind, def.params, def.macros]);
      let rec = this.map.get(t.id);
      const dest = this.graph.input(t.id);
      if (!dest) continue;
      if (!rec || rec.kind !== def.kind || rec.dest !== dest) {
        if (rec) rec.inst.dispose();
        rec = { inst: createInstrument(this.ctx, dest, def, this.getBuffer), kind: def.kind, key, dest };
        this.map.set(t.id, rec);
        rec.ready = rec.inst.prepare();
      } else if (rec.key !== key) {
        rec.key = key;
        rec.inst.setParams(effectiveParams(def));
        rec.ready = rec.inst.prepare();
      }
    }
    for (const [id, rec] of this.map) if (!seen.has(id)) { rec.inst.dispose(); this.map.delete(id); }
  }

  get(trackId) { const r = this.map.get(trackId); return r ? r.inst : null; }
  async prepareAll() { await Promise.all([...this.map.values()].map(r => r.ready)); }
  allOff(when) { for (const r of this.map.values()) r.inst.allOff(when); }
  get voiceCount() { let n = 0; for (const r of this.map.values()) n += r.inst.voiceCount; return n; }
}
