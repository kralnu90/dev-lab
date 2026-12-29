// The microphone. It is only switched on when you press Record, and switched off again the moment you stop.
// Records raw samples through the lab's recorder worklet (nothing lost to compression); browsers without
// AudioWorklet use MediaRecorder instead.
import { audioContext, decodeFile } from './audio.js';

export const MAX_RECORD_SEC = 300;
const WORKLET = new URL('../../audio-lab/js/engine/worklets/recorder.js', import.meta.url).href;
const loaded = new WeakMap();

/** What went wrong, in plain words: { title, text, code }. */
export function explainMicError(e) {
  const n = e && e.name;
  if (e && e.code === 'insecure') return { code: 'insecure', title: 'The microphone needs a secure page', text: 'Browsers only allow recording on https pages (or in the Dev Lab app). Open the lab at its https address.' };
  if (e && e.code === 'unsupported') return { code: 'unsupported', title: 'This browser can\'t record', text: 'Try a recent Chrome, Edge, Firefox or Safari.' };
  if (n === 'NotAllowedError' || n === 'SecurityError') return { code: 'denied', title: 'The microphone is blocked', text: KDL.NATIVE ? 'Allow it in Android: Settings → Apps → Kralnu Dev Lab → Permissions → Microphone. Then press Record again.' : 'Allow it for this page: tap the icon beside the address bar → Permissions → Microphone → Allow. Then press Record again.' };
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return { code: 'none', title: 'No microphone found', text: 'Plug one in, or pick a different one in Recording options.' };
  if (n === 'NotReadableError' || n === 'AbortError') return { code: 'busy', title: 'The microphone is busy', text: 'Another app is using it. Close that app (or end the call) and try again.' };
  return { code: 'other', title: 'The microphone didn\'t start', text: (e && e.message) || 'Try again.' };
}
export function micProblem() {
  if (!window.isSecureContext) return Object.assign(new Error('insecure'), { code: 'insecure' });
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !(window.AudioWorkletNode || window.MediaRecorder)) return Object.assign(new Error('unsupported'), { code: 'unsupported' });
  return null;
}
export async function micPermission() { try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch (e) { return 'unknown'; } }
export async function inputDevices() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` })); } catch (e) { return []; }
}

/**
 * Open the microphone. opts: { deviceId, callCleanup, onLevel(peak 0..1), onLost() }
 * Returns { begin(), stop() → { channels: [mono], rate, clipped }, close() }.
 */
export async function openMic({ deviceId, callCleanup = false, onLevel, onLost } = {}) {
  const bad = micProblem(); if (bad) throw bad;
  const ctx = audioContext(), audio = { echoCancellation: callCleanup, noiseSuppression: callCleanup, autoGainControl: callCleanup, channelCount: { ideal: 1 } };
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...audio, deviceId: { exact: deviceId } } : audio }); }
  catch (e) { // the chosen mic was unplugged: use the default one
    if (!deviceId || (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError')) throw e;
    stream = await navigator.mediaDevices.getUserMedia({ audio });
  }
  let closed = false, on = false, chunks = [], done = null, node = null, meter = 0, rec = null, parts = [];
  const src = ctx.createMediaStreamSource(stream), nodes = [src];
  const close = () => { if (closed) return; closed = true; cancelAnimationFrame(meter); nodes.forEach(n => { try { n.disconnect(); } catch (e) { /* ignore */ } }); stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); };
  stream.getTracks().forEach(t => { t.onended = () => { if (!closed && onLost) onLost(); }; });
  try {
    if (ctx.audioWorklet && window.AudioWorkletNode) {
      if (!loaded.has(ctx)) { const p = ctx.audioWorklet.addModule(WORKLET); loaded.set(ctx, p); p.catch(() => loaded.delete(ctx)); }
      await loaded.get(ctx);
      node = new AudioWorkletNode(ctx, 'kdl-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
      const sink = ctx.createGain(); sink.gain.value = 0; // never plays the mic back: no feedback
      src.connect(node); node.connect(sink); sink.connect(ctx.destination); nodes.push(node, sink);
      node.port.onmessage = e => { const d = e.data; if (d.peak != null) { onLevel && onLevel(d.peak); } else if (d.data) chunks.push(d.data[0]); else if (d.done && done) done(); };
    } else {
      const an = ctx.createAnalyser(); an.fftSize = 1024; src.connect(an); nodes.push(an); const buf = new Float32Array(1024);
      const look = () => { an.getFloatTimeDomainData(buf); let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v)); onLevel && onLevel(p); meter = requestAnimationFrame(look); }; look();
      rec = new MediaRecorder(stream); rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    }
  } catch (e) { close(); throw e; }
  return {
    close,
    begin() { on = true; chunks = []; parts = []; if (node) node.port.postMessage('start'); else rec.start(); },
    async stop() {
      if (!on) { close(); return null; } on = false;
      let x, rate = ctx.sampleRate;
      if (node) {
        await new Promise(r => { done = r; node.port.postMessage('stop'); setTimeout(r, 1000); });
        x = new Float32Array(chunks.reduce((n, c) => n + c.length, 0)); let o = 0; for (const c of chunks) { x.set(c, o); o += c.length; }
      } else {
        await new Promise(r => { rec.onstop = r; if (rec.state === 'inactive') r(); else rec.stop(); });
        const d = await decodeFile(new Blob(parts, { type: rec.mimeType })); x = d.channels[0]; rate = d.rate;
      }
      close();
      let clipped = 0; for (let i = 2; i < x.length; i++) if (Math.abs(x[i]) > 0.985 && Math.abs(x[i - 1]) > 0.985 && Math.abs(x[i - 2]) > 0.985) clipped++;
      return { channels: [x], rate, clipped };
    },
  };
}
