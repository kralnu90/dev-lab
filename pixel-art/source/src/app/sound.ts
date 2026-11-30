import { settings } from './settings';

// Tiny synthesised UI blips (no audio files needed).
let ac: AudioContext | null = null;

export function blip(kind: 'tap' | 'ok' | 'undo' | 'redo' | 'error' = 'tap') {
  const s = settings();
  if (!s.uiSounds || s.sfxVolume <= 0) return;
  try {
    ac ??= new AudioContext();
    const now = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    const [f0, f1, dur, type] = ({
      tap: [660, 660, 0.04, 'square'],
      ok: [520, 880, 0.09, 'square'],
      undo: [600, 380, 0.07, 'triangle'],
      redo: [380, 600, 0.07, 'triangle'],
      error: [200, 140, 0.15, 'sawtooth'],
    } as const)[kind];
    o.type = type;
    o.frequency.setValueAtTime(f0, now);
    o.frequency.linearRampToValueAtTime(f1, now + dur);
    g.gain.setValueAtTime(0.12 * s.sfxVolume, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(ac.destination);
    o.start(now);
    o.stop(now + dur + 0.02);
  } catch { /* audio unavailable */ }
}
