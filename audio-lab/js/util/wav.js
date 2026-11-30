// WAV (RIFF PCM) encoder and a small parser used by tests and imports.
// Works in browsers and in Node (no DOM use).

/**
 * Encode PCM audio as a WAV file.
 * @param {Float32Array[]} channels  one Float32Array per channel (all the same length)
 * @param {number} sampleRate
 * @param {number} bitDepth  16 or 24
 * @param {object} [opts]  { loopStart, loopEnd } in samples → writes a 'smpl' chunk so game engines
 *                         and samplers can read the loop points.
 * @returns {ArrayBuffer}
 */
export function encodeWAV(channels, sampleRate, bitDepth = 16, opts = {}) {
  if (bitDepth !== 16 && bitDepth !== 24) throw new Error('bitDepth must be 16 or 24');
  const numCh = channels.length;
  const len = channels[0].length;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = len * blockAlign;
  const hasLoop = Number.isFinite(opts.loopStart) && Number.isFinite(opts.loopEnd) && opts.loopEnd > opts.loopStart;
  const smplSize = hasLoop ? 36 + 24 : 0; // smpl header + one loop
  const total = 44 + dataSize + (hasLoop ? 8 + smplSize : 0);
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  let p = 0;
  const str = s => { for (let i = 0; i < s.length; i++) v.setUint8(p++, s.charCodeAt(i)); };
  const u32 = n => { v.setUint32(p, n, true); p += 4; };
  const u16 = n => { v.setUint16(p, n, true); p += 2; };

  str('RIFF'); u32(total - 8); str('WAVE');
  str('fmt '); u32(16); u16(1); u16(numCh); u32(sampleRate); u32(sampleRate * blockAlign); u16(blockAlign); u16(bitDepth);
  str('data'); u32(dataSize);

  if (bitDepth === 16) {
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        let s = channels[c][i];
        s = s > 1 ? 1 : s < -1 ? -1 : (s || 0);
        v.setInt16(p, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
        p += 2;
      }
    }
  } else {
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        let s = channels[c][i];
        s = s > 1 ? 1 : s < -1 ? -1 : (s || 0);
        let n = s < 0 ? Math.round(s * 0x800000) : Math.round(s * 0x7fffff);
        if (n < 0) n += 0x1000000;
        v.setUint8(p++, n & 0xff); v.setUint8(p++, (n >> 8) & 0xff); v.setUint8(p++, (n >> 16) & 0xff);
      }
    }
  }

  if (hasLoop) {
    str('smpl'); u32(smplSize);
    u32(0); u32(0);                                 // manufacturer, product
    u32(Math.round(1e9 / sampleRate));              // sample period (ns)
    u32(60); u32(0);                                // MIDI unity note, pitch fraction
    u32(0); u32(0);                                 // SMPTE format, offset
    u32(1); u32(0);                                 // number of loops, sampler data
    u32(0); u32(0);                                 // cue id, type (0 = forward)
    u32(opts.loopStart); u32(opts.loopEnd - 1);     // start, end (inclusive)
    u32(0); u32(0);                                 // fraction, play count (0 = infinite)
  }
  return buf;
}

/** Parse a PCM WAV (16/24/32-bit int or 32-bit float). Returns { sampleRate, bitDepth, channels: Float32Array[], loop } */
export function parseWAV(arrayBuffer) {
  const v = new DataView(arrayBuffer);
  const tag = o => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let p = 12, fmt = null, data = null, loop = null;
  while (p + 8 <= v.byteLength) {
    const id = tag(p), size = v.getUint32(p + 4, true), body = p + 8;
    if (id === 'fmt ') {
      fmt = { format: v.getUint16(body, true), channels: v.getUint16(body + 2, true),
        sampleRate: v.getUint32(body + 4, true), bitDepth: v.getUint16(body + 14, true) };
    } else if (id === 'data') {
      data = { offset: body, size: Math.min(size, v.byteLength - body) };
    } else if (id === 'smpl' && size >= 60 && v.getUint32(body + 28, true) > 0) {
      loop = { start: v.getUint32(body + 44, true), end: v.getUint32(body + 48, true) + 1 };
    }
    p = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV is missing fmt or data');
  const bps = fmt.bitDepth / 8, n = Math.floor(data.size / (bps * fmt.channels));
  const channels = Array.from({ length: fmt.channels }, () => new Float32Array(n));
  let q = data.offset;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < fmt.channels; c++) {
      let s;
      if (fmt.format === 3 && fmt.bitDepth === 32) s = v.getFloat32(q, true);
      else if (fmt.bitDepth === 16) s = v.getInt16(q, true) / 0x8000;
      else if (fmt.bitDepth === 24) { let x = v.getUint8(q) | (v.getUint8(q + 1) << 8) | (v.getUint8(q + 2) << 16); if (x & 0x800000) x -= 0x1000000; s = x / 0x800000; }
      else if (fmt.bitDepth === 32) s = v.getInt32(q, true) / 0x80000000;
      else if (fmt.bitDepth === 8) s = (v.getUint8(q) - 128) / 128;
      else throw new Error('Unsupported bit depth ' + fmt.bitDepth);
      channels[c][i] = s; q += bps;
    }
  }
  return { sampleRate: fmt.sampleRate, bitDepth: fmt.bitDepth, channels, loop };
}
