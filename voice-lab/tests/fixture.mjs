// Made-up speech for the tests (no recording of anyone): "vowels" = a buzzing voice through three resonances, an "s" =
// hiss, with pauses and a little room noise. Everything about it is known exactly, so results can be checked.
export function rng(seed = 1) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const bump = (f, c, w) => 1 / (1 + ((f - c) / w) ** 2);
/** One steady vowel. formants: [[Hz, width, level]] */
export function vowel({ sr = 44100, sec = 1, f0 = 120, glide = 0, formants = [[650, 70, 1], [1150, 90, 0.6], [2600, 140, 0.35], [3550, 180, 0.25]], amp = 0.25 } = {}) {
  const n = Math.round(sec * sr), x = new Float32Array(n), top = Math.floor(8000 / f0); let ph = 0;
  const lv = Array.from({ length: top + 1 }, (_, k) => (k ? formants.reduce((s, [c, w, a]) => s + a * bump(k * f0, c, w), 0.004) / Math.pow(k, 0.35) : 0));
  for (let i = 0; i < n; i++) { ph += 2 * Math.PI * (f0 * (1 + glide * (i / n - 0.5))) / sr; let v = 0; for (let k = 1; k <= top; k++) v += lv[k] * Math.sin(k * ph + k * k * 0.7); x[i] = v; }
  let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v)); const e = Math.round(sr * 0.015); for (let i = 0; i < n; i++) x[i] *= amp / pk * Math.min(1, i / e, (n - 1 - i) / e);
  return x;
}
export function hiss({ sr = 44100, sec = 0.12, amp = 0.06, seed = 3 } = {}) { const r = rng(seed), n = Math.round(sec * sr), x = new Float32Array(n), e = sr * 0.02; let p = 0; for (let i = 0; i < n; i++) { const w = r() * 2 - 1; x[i] = (w - p) * amp * 0.6 * Math.min(1, i / e, (n - 1 - i) / e); p = w; } return x; }
export const silence = (sec, sr = 44100) => new Float32Array(Math.round(sec * sr));
export function join(...parts) { const o = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; }
export function noise(x, amp = 0.0004, seed = 9) { const r = rng(seed), o = Float32Array.from(x); for (let i = 0; i < o.length; i++) o[i] += (r() * 2 - 1) * amp; return o; }
/** About 2.5 s of babble at a male pitch: hiss, vowels, pauses. */
export function babble({ sr = 44100, f0 = 118, amp = 0.25 } = {}) {
  return noise(join(silence(0.4, sr), hiss({ sr }), vowel({ sr, sec: 0.35, f0, glide: 0.15, amp }), vowel({ sr, sec: 0.3, f0: f0 * 0.95, glide: -0.1, amp, formants: [[300, 60, 1], [2200, 120, 0.5], [2900, 140, 0.3], [3650, 180, 0.25]] }), silence(0.12, sr), hiss({ sr, seed: 5 }), vowel({ sr, sec: 0.45, f0: f0 * 1.05, glide: -0.2, amp, formants: [[480, 70, 1], [900, 80, 0.7], [2500, 140, 0.3], [3500, 180, 0.25]] }), silence(0.5, sr)));
}
