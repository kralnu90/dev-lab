// Compressed export (browser-dependent). Best path: WebCodecs AudioEncoder (Opus) + Audio Lab's own Ogg writer,
// which is faster than real time and gives an exact length. Fallback: MediaRecorder, which has to play the
// audio in real time and picks its own container (WebM/Ogg/MP4 depending on the browser).

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; t[i] = r >>> 0; }
  return t;
})();
/** Ogg's CRC-32 (polynomial 0x04c11db7, not reflected, initial value 0). */
export function oggCrc(bytes) {
  let c = 0;
  for (let i = 0; i < bytes.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ bytes[i]) & 0xFF]) >>> 0;
  return c >>> 0;
}

function page(packets, { granule, serial, seq, bos = false, eos = false }) {
  const lacing = [];
  for (const p of packets) { let n = p.length; while (n >= 255) { lacing.push(255); n -= 255; } lacing.push(n); }
  const bodyLen = packets.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(27 + lacing.length + bodyLen);
  const dv = new DataView(out.buffer);
  out.set([0x4f, 0x67, 0x67, 0x53]); // "OggS"
  out[4] = 0; out[5] = (bos ? 2 : 0) | (eos ? 4 : 0);
  dv.setBigInt64(6, BigInt(granule), true);
  dv.setUint32(14, serial, true); dv.setUint32(18, seq, true); dv.setUint32(22, 0, true);
  out[26] = lacing.length; out.set(lacing, 27);
  let o = 27 + lacing.length;
  for (const p of packets) { out.set(p, o); o += p.length; }
  dv.setUint32(22, oggCrc(out), true);
  return out;
}

const ascii = s => new TextEncoder().encode(s);
export function opusHead(channels, preSkip, inputRate) {
  const b = new Uint8Array(19), dv = new DataView(b.buffer);
  b.set(ascii('OpusHead')); b[8] = 1; b[9] = channels;
  dv.setUint16(10, preSkip, true); dv.setUint32(12, inputRate, true); dv.setInt16(16, 0, true); b[18] = 0;
  return b;
}
export function opusTags(comments = []) {
  const vendor = ascii('Kralnu Audio Lab'), cs = comments.map(ascii);
  const b = new Uint8Array(8 + 4 + vendor.length + 4 + cs.reduce((n, c) => n + 4 + c.length, 0)), dv = new DataView(b.buffer);
  b.set(ascii('OpusTags')); dv.setUint32(8, vendor.length, true); b.set(vendor, 12);
  let o = 12 + vendor.length; dv.setUint32(o, cs.length, true); o += 4;
  for (const c of cs) { dv.setUint32(o, c.length, true); b.set(c, o + 4); o += 4 + c.length; }
  return b;
}

/**
 * Wrap Opus packets in an Ogg file. packets: [{ data: Uint8Array, samples (48 kHz) }].
 * totalSamples = real audio length at 48 kHz, so players trim the padding at the end exactly.
 */
export function oggOpusFile(packets, { channels, preSkip = 312, inputRate = 48000, totalSamples, comments = [] }) {
  const serial = 0x4b444c31; // "KDL1"
  const pages = [page([opusHead(channels, preSkip, inputRate)], { granule: 0, serial, seq: 0, bos: true }), page([opusTags(comments)], { granule: 0, serial, seq: 1 })];
  let seq = 2, gran = 0, batch = [], segs = 0, bytes = 0;
  const end = totalSamples != null ? preSkip + totalSamples : null;
  for (let i = 0; i < packets.length; i++) {
    const p = packets[i], ns = Math.floor(p.data.length / 255) + 1;
    if (batch.length && (segs + ns > 255 || bytes > 6000)) { pages.push(page(batch, { granule: gran, serial, seq: seq++ })); batch = []; segs = 0; bytes = 0; }
    batch.push(p.data); segs += ns; bytes += p.data.length; gran += p.samples;
    if (i === packets.length - 1) pages.push(page(batch, { granule: end != null ? Math.min(gran, end) : gran, serial, seq: seq++, eos: true }));
  }
  return new Blob(pages, { type: 'audio/ogg; codecs=opus' });
}

/** Parse Ogg pages (for tests): [{ granule, seq, flags, packets: [Uint8Array], crcOk }]. */
export function readOgg(u8) {
  const out = [], dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = 0, carry = [];
  while (p + 27 <= u8.length) {
    if (u8[p] !== 0x4f || u8[p + 1] !== 0x67) break;
    const nseg = u8[p + 26], lacing = u8.subarray(p + 27, p + 27 + nseg);
    let len = 0; for (const l of lacing) len += l;
    const pageBytes = u8.slice(p, p + 27 + nseg + len);
    const stored = new DataView(pageBytes.buffer).getUint32(22, true);
    new DataView(pageBytes.buffer).setUint32(22, 0, true);
    const packets = [];
    let o = p + 27 + nseg, cur = 0;
    for (const l of lacing) { carry.push(u8.subarray(o + cur, o + cur + l)); cur += l; if (l < 255) { const n = carry.reduce((a, c) => a + c.length, 0), pk = new Uint8Array(n); let q = 0; for (const c of carry) { pk.set(c, q); q += c.length; } packets.push(pk); carry = []; } }
    out.push({ granule: Number(dv.getBigInt64(p + 6, true)), seq: dv.getUint32(p + 18, true), flags: u8[p + 5], packets, crcOk: oggCrc(pageBytes) === stored });
    p += 27 + nseg + len;
  }
  return out;
}

/* ---------- capability checks ---------- */
const RECORDER_TYPES = [['audio/ogg;codecs=opus', 'ogg'], ['audio/webm;codecs=opus', 'webm'], ['audio/mp4;codecs=mp4a.40.2', 'm4a'], ['audio/mp4', 'm4a'], ['audio/webm', 'webm']];
export async function compressedSupport(channels = 2) {
  let webcodecs = false;
  try {
    if (typeof AudioEncoder !== 'undefined') {
      const r = await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: channels, bitrate: 128000 });
      webcodecs = !!r.supported;
    }
  } catch (e) { webcodecs = false; }
  const rec = typeof MediaRecorder !== 'undefined' ? RECORDER_TYPES.find(([m]) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) : null;
  return { webcodecs, recorder: rec ? { mime: rec[0], ext: rec[1] } : null, any: webcodecs || !!rec };
}

/** Linear-phase-ish resample (windowed sinc, 16 taps) for getting audio to 48 kHz for Opus. */
export function resample(ch, from, to) {
  if (from === to) return ch;
  const ratio = from / to, n = Math.round(ch.length / ratio), out = new Float32Array(n), A = 8, fc = Math.min(1, to / from);
  for (let i = 0; i < n; i++) {
    const x = i * ratio, x0 = Math.floor(x);
    let s = 0, w = 0;
    for (let k = x0 - A + 1; k <= x0 + A; k++) {
      if (k < 0 || k >= ch.length) continue;
      const d = x - k, t = d * fc;
      const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const win = 0.5 + 0.5 * Math.cos(Math.PI * d / A);
      const c = sinc * win; s += ch[k] * c; w += c;
    }
    out[i] = w ? s / w : 0;
  }
  return out;
}

/** Opus in Ogg via WebCodecs. channels: Float32Array[] at sampleRate. Returns { blob, ext, mime, exact: true }. */
export async function encodeOggOpus(channels, sampleRate, { bitrate = 128000, comments = [], onProgress } = {}) {
  const chans = channels.map(c => resample(c, sampleRate, 48000));
  const n = chans[0].length, nCh = chans.length;
  const packets = [];
  let preSkip = 312, err = null;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
      packets.push({ data: d, samples: Math.round((chunk.duration || 20000) * 48 / 1000) });
      const desc = meta && meta.decoderConfig && meta.decoderConfig.description;
      if (desc && desc.byteLength >= 12) { const u = new Uint8Array(desc instanceof ArrayBuffer ? desc : desc.buffer); if (String.fromCharCode(...u.subarray(0, 8)) === 'OpusHead') preSkip = u[10] | (u[11] << 8); }
    },
    error: e => { err = e; },
  });
  enc.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: nCh, bitrate });
  const block = 48000; // feed one second at a time
  for (let o = 0; o < n; o += block) {
    const len = Math.min(block, n - o), buf = new Float32Array(len * nCh);
    for (let c = 0; c < nCh; c++) buf.set(chans[c].subarray(o, o + len), c * len);
    enc.encode(new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: len, numberOfChannels: nCh, timestamp: Math.round(o / 48 * 1000), data: buf }));
    if (onProgress) onProgress(o / n);
    if (enc.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 0));
  }
  await enc.flush(); enc.close();
  if (err) throw err;
  if (!packets.length) throw new Error('The encoder produced no audio.');
  return { blob: oggOpusFile(packets, { channels: nCh, preSkip, inputRate: sampleRate, totalSamples: n, comments }), ext: 'ogg', mime: 'audio/ogg', exact: true };
}

/** Fallback: record the audio through MediaRecorder (plays silently in real time). */
export async function encodeWithRecorder(ctx, channels, sampleRate, { mime, ext }, { onProgress, bitrate = 128000 } = {}) {
  const b = ctx.createBuffer(channels.length, channels[0].length, sampleRate);
  channels.forEach((c, i) => b.copyToChannel(c, i));
  const dest = ctx.createMediaStreamDestination();
  const src = ctx.createBufferSource(); src.buffer = b; src.connect(dest);
  const rec = new MediaRecorder(dest.stream, { mimeType: mime, audioBitsPerSecond: bitrate });
  const parts = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
  const done = new Promise(r => { rec.onstop = r; });
  rec.start(250);
  src.start();
  const dur = b.duration, t0 = performance.now();
  const timer = setInterval(() => onProgress && onProgress(Math.min(1, (performance.now() - t0) / 1000 / dur)), 250);
  await new Promise(r => { src.onended = r; });
  await new Promise(r => setTimeout(r, 150));
  rec.stop(); await done; clearInterval(timer);
  try { src.disconnect(); } catch (e) {}
  return { blob: new Blob(parts, { type: mime.split(';')[0] }), ext, mime: mime.split(';')[0], exact: false };
}
