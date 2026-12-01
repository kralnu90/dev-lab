// Effects and layering for Sound Lab. Pure DSP on Float32Array channels (no Web Audio), so what you
// hear is exactly what gets exported, and Node can test it.
//
// Chain: drive → echo → reverb → safety limiter. Echo and reverb add a tail, so the sound gets longer.

export const FX_DEFAULTS = {
  drive: { on: false, amount: 0.4 },               // 0..1 soft distortion
  echo: { on: false, time: 0.18, feedback: 0.35, mix: 0.4 },
  reverb: { on: false, size: 0.5, mix: 0.3 },      // size 0..1 (small room … hall)
};
export const FX_PARAMS = {
  drive: [{ key: 'amount', label: 'Amount', min: 0, max: 1, digits: 2 }],
  echo: [{ key: 'time', label: 'Delay', min: 0.02, max: 0.8, digits: 3, unit: 's' }, { key: 'feedback', label: 'Repeats', min: 0, max: 0.85, digits: 2 }, { key: 'mix', label: 'Mix', min: 0, max: 1, digits: 2 }],
  reverb: [{ key: 'size', label: 'Size', min: 0, max: 1, digits: 2 }, { key: 'mix', label: 'Mix', min: 0, max: 1, digits: 2 }],
};
export const MAX_TAIL = 4;

export function cleanFx(raw) {
  const out = {};
  for (const [name, def] of Object.entries(FX_DEFAULTS)) {
    const r = raw && raw[name] && typeof raw[name] === 'object' ? raw[name] : {};
    const fx = { ...def, on: !!r.on };
    for (const p of FX_PARAMS[name]) if (typeof r[p.key] === 'number' && Number.isFinite(r[p.key])) fx[p.key] = Math.max(p.min, Math.min(p.max, r[p.key]));
    out[name] = fx;
  }
  return out;
}
export const anyFx = fx => !!fx && Object.values(fx).some(f => f && f.on);

/** Seconds of tail the effects add. */
export function fxTail(fx) {
  let t = 0;
  if (fx && fx.echo && fx.echo.on) t += echoTail(fx.echo);
  if (fx && fx.reverb && fx.reverb.on) t += reverbTail(fx.reverb);
  return t;
}
/** Echo rings until the repeats fall below -60 dB (capped). */
function echoTail(f) {
  if (!(f.mix > 0)) return 0;
  const repeats = f.feedback < 0.001 ? 1 : Math.ceil(Math.log(0.001) / Math.log(f.feedback));
  return Math.min(MAX_TAIL, f.time * (repeats + 1));
}
const reverbTail = f => (f.mix > 0 ? 0.4 + f.size * 2.6 : 0); // seconds until about -60 dB

/** Soft clipping. amount 0 = clean, 1 = heavily crushed but still about the same loudness. */
export function drive(channels, amount) {
  const k = 1 + amount * 24, norm = Math.tanh(k);
  return channels.map(c => c.map(v => Math.tanh(v * k) / norm * (1 - amount * 0.35)));
}

/** Feedback delay. Output is longer by `tail` seconds. */
export function echo(channels, sr, { time, feedback, mix }, tail) {
  const d = Math.max(1, Math.round(time * sr)), n = channels[0].length + Math.round(tail * sr);
  return channels.map(c => {
    const wet = new Float32Array(n), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i < c.length ? c[i] : 0;
      // wet[i] holds the delayed signal: first repeat at d, then each repeat fed back
      const back = i >= d ? (i - d < c.length ? c[i - d] : 0) + feedback * wet[i - d] : 0;
      wet[i] = back;
      out[i] = x + mix * back;
    }
    return out;
  });
}

/**
 * Small algorithmic reverb (four combs + two all-passes per side, with different lengths left and
 * right for width). Always returns stereo.
 */
export function reverb(channels, sr, { size, mix }, tail) {
  const n = channels[0].length + Math.round(tail * sr);
  const mono = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < c.length; i++) mono[i] += c[i] / channels.length;
  const scale = sr / 44100;
  const fb = 0.72 + size * 0.24, damp = 0.25;
  const side = spread => {
    const combs = [1116, 1188, 1277, 1356].map(l => ({ buf: new Float32Array(Math.round((l + spread) * scale * (0.6 + size * 0.6))), i: 0, store: 0 }));
    const alls = [556, 441].map(l => ({ buf: new Float32Array(Math.round((l + spread) * scale)), i: 0 }));
    const out = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const x = mono[k] * 0.12;
      let y = 0;
      for (const cb of combs) {
        const o = cb.buf[cb.i];
        cb.store = o * (1 - damp) + cb.store * damp;
        cb.buf[cb.i] = x + cb.store * fb;
        cb.i = (cb.i + 1) % cb.buf.length;
        y += o;
      }
      for (const ap of alls) {
        const o = ap.buf[ap.i];
        ap.buf[ap.i] = y + o * 0.5;
        ap.i = (ap.i + 1) % ap.buf.length;
        y = o - y;
      }
      out[k] = y;
    }
    return out;
  };
  const wetL = side(0), wetR = side(23);
  const dry = c => k => (k < c.length ? c[k] : 0);
  const dl = dry(channels[0]), dr = dry(channels[1] || channels[0]);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let k = 0; k < n; k++) { L[k] = dl(k) * (1 - mix * 0.5) + wetL[k] * mix; R[k] = dr(k) * (1 - mix * 0.5) + wetR[k] * mix; }
  return [L, R];
}

/** Keep the peak under 0.99 (layers and effects can add up past full scale). */
export function limit(channels, ceiling = 0.99) {
  let pk = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) pk = Math.max(pk, Math.abs(c[i]));
  if (pk <= ceiling) return channels;
  const k = ceiling / pk;
  return channels.map(c => c.map(v => v * k));
}

export function applyFx(channels, sr, fx) {
  let out = channels;
  if (fx.drive.on) out = drive(out, fx.drive.amount);
  if (fx.echo.on) out = echo(out, sr, fx.echo, echoTail(fx.echo));
  if (fx.reverb.on) out = reverb(out, sr, fx.reverb, reverbTail(fx.reverb));
  return out;
}

/** Mix layers: [{ channels, sampleRate (all the same), offset (s), gain (linear) }] → channels. Mono + stereo → stereo. */
export function mixLayers(layers, sr) {
  const nCh = Math.max(...layers.map(l => l.channels.length));
  const n = Math.max(...layers.map(l => Math.round(l.offset * sr) + l.channels[0].length));
  const out = Array.from({ length: nCh }, () => new Float32Array(n));
  for (const l of layers) {
    const o = Math.round(l.offset * sr);
    for (let c = 0; c < nCh; c++) {
      const src = l.channels[c] || l.channels[0], dst = out[c];
      for (let i = 0; i < src.length; i++) dst[o + i] += src[i] * l.gain;
    }
  }
  return out;
}
