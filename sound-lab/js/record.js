// Microphone recording: countdown, level meter, up to 30 seconds, then preview and keep. Captures raw
// audio through Audio Lab's recorder worklet (so nothing is lost to compression), and on Keep trims
// the silence before and after and turns a mono microphone into a mono sample.
import { h, sheet, toggle, row } from '../../tileset-creator/js/ui.js';
import { audioContext, play, stop } from './audio.js';
import { detectSound, collapseMono, MAX_SAMPLE_SEC, peaksFor } from './sample.js';
import { newSample } from './model.js';

let workletReady = null;
async function ensureWorklet(ctx) {
  if (!ctx.audioWorklet) throw new Error('This browser cannot record here (no AudioWorklet). Try Chrome, Edge, Firefox or a recent Safari.');
  if (!workletReady) workletReady = ctx.audioWorklet.addModule('../audio-lab/js/engine/worklets/recorder.js').catch(e => { workletReady = null; throw e; });
  return workletReady;
}

/** onKeep(sound) is called with the new sample sound. */
export function openRecorder({ onKeep, settings }) {
  let stream = null, node = null, src = null, sink = null, chunks = [], timer = 0, cd = 0, startT = 0, result = null, closed = false, micP = null;
  // One shared attempt to open the microphone (opening it twice would ask twice and record nothing).
  const ensureMic = () => micP || (micP = openMic().catch(e => { micP = null; throw e; }));
  const s = sheet({ title: 'Record', className: 'rec-sheet', onClose: () => { closed = true; cleanup(); stop(); } });
  const meter = h('div', { class: 'meter' }, h('div', { class: 'meter-fill' }));
  const time = h('div', { class: 'rec-time' }, '0.0 s');
  const big = h('button', { class: 'rec-btn', 'aria-label': 'Start recording' }, '●');
  const status = h('p', { class: 'hint center rec-status' }, 'Tap ● to record. Get close to the microphone.');
  const preview = h('canvas', { class: 'rec-wave hidden', width: 600, height: 80 });
  const after = h('div', { class: 'btn-row hidden' });
  let countdown = settings.get('countdown', true);
  s.body.append(meter, time, h('div', { class: 'center' }, big), status, preview, after,
    row('3-2-1 countdown', toggle(countdown, v => { countdown = v; settings.set('countdown', v); }), 'Time to get ready before it starts'),
    h('p', { class: 'hint' }, 'The silence before and after is trimmed for you, and you can trim more in the editor. Your browser will ask for permission the first time.'));

  async function openMic() {
    const ctx = audioContext();
    await ensureWorklet(ctx);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser has no microphone access (it needs a secure https page).');
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
    if (closed) { cleanup(); return null; }
    src = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, 'kdl-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    sink = ctx.createGain(); sink.gain.value = 0; // keeps the worklet running without playing the mic back
    src.connect(node); node.connect(sink); sink.connect(ctx.destination);
    node.port.onmessage = e => {
      const d = e.data;
      if (d.peak != null) meter.firstChild.style.width = Math.min(100, Math.round(Math.sqrt(d.peak) * 100)) + '%';
      else if (d.data) chunks.push(d.data);
      else if (d.done) finish(ctx.sampleRate);
    };
    return ctx;
  }

  async function start() {
    big.disabled = true;
    try { if (!(await ensureMic())) return; }
    catch (e) {
      big.disabled = false;
      status.textContent = e.name === 'NotAllowedError' ? 'Microphone permission was refused. Allow it in your browser settings, then try again.' : (e.message || String(e));
      return;
    }
    preview.classList.add('hidden'); after.classList.add('hidden'); result = null; chunks = [];
    let n = countdown ? 3 : 0;
    const go = () => {
      if (closed) return;
      if (n > 0) { status.textContent = `Starting in ${n}…`; time.textContent = String(n); n--; cd = setTimeout(go, 1000); return; }
      node.port.postMessage('start');
      startT = performance.now();
      big.disabled = false; big.textContent = '■'; big.classList.add('on'); big.setAttribute('aria-label', 'Stop recording');
      status.textContent = 'Recording… tap ■ to stop';
      timer = setInterval(() => {
        const t = (performance.now() - startT) / 1000;
        time.textContent = `${t.toFixed(1)} s`;
        if (t >= MAX_SAMPLE_SEC) stopRec();
      }, 100);
    };
    go();
  }
  function stopRec() {
    clearInterval(timer);
    big.disabled = true;
    node.port.postMessage('stop');
  }
  function finish(sampleRate) {
    big.disabled = false; big.textContent = '●'; big.classList.remove('on'); big.setAttribute('aria-label', 'Record again');
    const nCh = chunks.length ? chunks[0].length : 1, len = chunks.reduce((a, c) => a + c[0].length, 0);
    if (!len) { status.textContent = 'Nothing was recorded. Try again.'; return; }
    let channels = Array.from({ length: nCh }, () => new Float32Array(len));
    let o = 0;
    for (const c of chunks) { for (let k = 0; k < nCh; k++) channels[k].set(c[k], o); o += c[0].length; }
    channels = collapseMono(channels);
    const found = detectSound(channels, sampleRate);
    if (!found) { status.textContent = 'That was silent: is the right microphone selected? Try again.'; return; }
    result = { channels, sampleRate, found };
    status.textContent = `Got ${(found.end - found.start).toFixed(2)} s of sound.`;
    drawPreview();
    after.replaceChildren(
      h('button', { class: 'btn ghost', onclick: () => play({ channels: channels.map(c => c.slice(Math.round(found.start * sampleRate), Math.round(found.end * sampleRate))), sampleRate }) }, '▶ Listen'),
      h('button', { class: 'btn', onclick: keep }, 'Keep'));
    after.classList.remove('hidden');
  }
  function drawPreview() {
    const { channels, sampleRate, found } = result, g = preview.getContext('2d'), w = preview.width, hh = preview.height;
    const pk = peaksFor(channels, w), total = channels[0].length / sampleRate;
    g.clearRect(0, 0, w, hh);
    for (let x = 0; x < w; x++) {
      const t = x / w * total;
      g.fillStyle = t < found.start || t > found.end ? 'rgba(124,92,255,.35)' : '#2fd3a0';
      g.fillRect(x, hh / 2 - pk[x * 2 + 1] * hh / 2, 1, Math.max(1, (pk[x * 2 + 1] - pk[x * 2]) * hh / 2));
    }
    preview.classList.remove('hidden');
  }
  function keep() {
    const { channels, sampleRate, found } = result;
    const snd = newSample(channels, sampleRate, { name: 'Recording', source: 'mic' });
    const total = channels[0].length / sampleRate;
    snd.sample.edits.trimStart = found.start; snd.sample.edits.trimEnd = Math.max(0, total - found.end);
    s.close();
    onKeep(snd);
  }
  function cleanup() {
    clearTimeout(cd); clearInterval(timer);
    try { node && node.port.postMessage('stop'); } catch (e) { /* ignore */ }
    try { src && src.disconnect(); node && node.disconnect(); sink && sink.disconnect(); } catch (e) { /* ignore */ }
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = node = src = sink = null;
  }
  big.onclick = () => { if (big.classList.contains('on')) stopRec(); else start(); };
  // Open the microphone straight away so the level meter shows it is working.
  ensureMic().catch(e => { status.textContent = e.name === 'NotAllowedError' ? 'Microphone permission was refused. Allow it in your browser settings, then tap ●.' : (e.message || String(e)); });
  return { close: () => s.close(), sheet: s };
}
