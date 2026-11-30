// Take comping: build one performance from the best parts of several takes.
// segments: [{ from, to, take }] in samples, covering [0, length). Boundaries get short equal-power crossfades.

/** Normalise a segment list: sorted, merged where neighbours use the same take, covering [0, len). */
export function tidySegments(segs, len) {
  const s = segs.filter(x => x.to > x.from).map(x => ({ from: Math.max(0, Math.round(x.from)), to: Math.min(len, Math.round(x.to)), take: x.take })).sort((a, b) => a.from - b.from);
  const out = [];
  for (const x of s) {
    const last = out[out.length - 1];
    if (last && last.take === x.take && x.from <= last.to) last.to = Math.max(last.to, x.to);
    else out.push({ ...x });
  }
  if (out.length) { out[0].from = 0; out[out.length - 1].to = len; for (let i = 1; i < out.length; i++) out[i].from = out[i - 1].to; }
  return out;
}

/** Paint take `take` over [from, to) on top of the existing comp. */
export function paintSegment(segs, from, to, take, len) {
  from = Math.max(0, Math.min(len, Math.round(from))); to = Math.max(0, Math.min(len, Math.round(to)));
  if (to < from) [from, to] = [to, from];
  if (to - from < 1) return tidySegments(segs, len);
  const out = [];
  for (const s of segs) {
    if (s.to <= from || s.from >= to) { out.push({ ...s }); continue; }
    if (s.from < from) out.push({ from: s.from, to: from, take: s.take });
    if (s.to > to) out.push({ from: to, to: s.to, take: s.take });
  }
  out.push({ from, to, take });
  return tidySegments(out, len);
}

/** takes: [Float32Array[] channels] (same length). Returns channels of the comp. */
export function renderComp(takes, segs, xfade = 441) {
  const nCh = Math.max(...takes.map(t => t.length)), len = takes[0][0].length;
  const out = Array.from({ length: nCh }, () => new Float32Array(len));
  const half = Math.max(1, Math.floor(xfade / 2));
  segs.forEach((s, k) => {
    const src = takes[s.take]; if (!src) return;
    const a = s.from, b = s.to, fadeIn = k > 0, fadeOut = k < segs.length - 1;
    const lo = fadeIn ? Math.max(0, a - half) : a, hi = fadeOut ? Math.min(len, b + half) : b;
    for (let i = lo; i < hi; i++) {
      let w = 1;
      if (fadeIn && i < a + half) w *= Math.sin(((i - (a - half)) / (2 * half)) * Math.PI / 2) ** 2;
      if (fadeOut && i >= b - half) w *= Math.cos(((i - (b - half)) / (2 * half)) * Math.PI / 2) ** 2;
      for (let c = 0; c < nCh; c++) out[c][i] += (src[c] || src[0])[i] * w;
    }
  });
  return out;
}
