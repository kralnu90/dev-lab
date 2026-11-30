// CPU / voices indicator. Browsers don't tell web pages how busy the audio thread is (Chrome has an
// experimental `renderCapacity` API, used when present), so Audio Lab estimates it from what is running:
// sounding voices, mixer strips and effects, each weighted by roughly how heavy it is on a phone.

export const FX_COST = { reverb: 6, delay: 1.5, chorus: 1, flanger: 1, phaser: 2, eq: 1, compressor: 1.5, distortion: 2.5, bitcrusher: 1, filter: 0.6, tremolo: 0.5, limiter: 1.2, gate: 1 };
export const INSTRUMENT_COST = { synth: 0.6, fm: 0.3, sampler: 0.2, drums: 0.3 }; // per voice
/** Budget calibrated so 12 tracks with 2 effects each plus ~24 voices sits around 70%. */
export const BUDGET = 110;

/** Pure: { units, percent, parts: [{ id, name, units }] } for a project and live voice counts. */
export function estimateLoad(project, voicesByTrack = {}, clipVoices = 0) {
  const parts = [];
  const fxUnits = list => (list || []).filter(f => f.on !== false).reduce((n, f) => n + (FX_COST[f.type] || 1), 0);
  for (const t of project.tracks) {
    const frozen = !!(t.frozen && t.frozen.sampleId);
    let u = 0.8 + (frozen ? 0.2 : fxUnits(t.fx));
    const v = voicesByTrack[t.id] || 0;
    if (t.type === 'instrument' && !frozen) u += v * (INSTRUMENT_COST[t.instrument && t.instrument.kind] || 0.5) + 0.3;
    parts.push({ id: t.id, name: t.name, units: +u.toFixed(2), frozen, kind: t.type === 'instrument' ? t.instrument.kind : 'audio' });
  }
  for (const b of project.buses || []) parts.push({ id: b.id, name: b.name + ' bus', units: +(0.8 + fxUnits(b.fx)).toFixed(2), bus: true });
  const master = 3 + fxUnits(project.master.fx);
  const units = parts.reduce((n, p) => n + p.units, 0) + master + clipVoices * 0.15;
  return { units: +units.toFixed(1), percent: Math.min(100, Math.round(units / BUDGET * 100)), parts: parts.sort((a, b) => b.units - a.units) };
}

/** Live readings: voices per track and, where the browser offers it, measured audio-thread load. */
export function createLoadMeter(engine, transport) {
  let measured = null, cap = null;
  try {
    if (engine.ctx && 'renderCapacity' in engine.ctx && engine.ctx.renderCapacity) {
      cap = engine.ctx.renderCapacity;
      cap.addEventListener('update', e => { measured = { average: e.averageLoad, peak: e.peakLoad, underruns: e.underrunRatio }; });
      cap.start({ updateInterval: 1 });
    }
  } catch (e) { cap = null; }
  return {
    read(project) {
      const byTrack = {};
      let voices = 0;
      if (engine.instruments) for (const [id, r] of engine.instruments.map) { const n = r.inst.voiceCount; byTrack[id] = n; voices += n; }
      const clips = transport ? transport.instances.size : 0;
      const est = estimateLoad(project, byTrack, clips);
      return { ...est, voices, clips, measured };
    },
    stop() { try { cap && cap.stop(); } catch (e) {} },
  };
}
