// Effect units: EQ, compressor, reverb, delay, chorus, flanger, phaser, distortion, bitcrusher,
// filter (with tempo-synced wobble), tremolo/auto-pan, gate and limiter. Each has a parameter schema
// (for the UI), presets and a bypass (on/off). "Make it sound like…" presets chain several effects.
//
// An effect def in a project: { id, type, on, params }. A unit: { input, output, set(params, env, skip),
// audioParams: { id: { param, map } } for automation, reduction() for meters, dispose() }.

import { getIR, SPACES } from './reverb-ir.js';
import { hasWorklets } from './mixer.js';
import { uid } from '../util/format.js';

export const SYNC = [['1/16', 0.25], ['1/8', 0.5], ['1/8 dotted', 0.75], ['1/4', 1], ['1/4 dotted', 1.5], ['1/2', 2], ['1 bar', 4], ['2 bars', 8]];
const syncBeats = id => (SYNC.find(s => s[0] === id) || SYNC[3])[1];
const dbg = db => Math.pow(10, db / 20);
const lfoHz = (p, env, syncKey = 'sync', rateKey = 'rate') => p[syncKey] && p[syncKey] !== 'free' ? env.bpm / 60 / syncBeats(p[syncKey]) : p[rateKey];
const smooth = (param, v, ctx) => param.setTargetAtTime(v, ctx.currentTime, 0.01);

/** Common dry/wet wrapper. wetIn → (your chain) → wetOut. */
function wetDry(ctx) {
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), wetIn = ctx.createGain();
  input.connect(dry); dry.connect(output); input.connect(wetIn); wet.connect(output);
  return { input, output, dry, wet, wetIn, mix(m) { smooth(dry.gain, Math.cos(m * Math.PI / 2), ctx); smooth(wet.gain, Math.sin(m * Math.PI / 2), ctx); } };
}
const S = (id, label, type, a, b, extra = {}) => ({ id, label, type, min: a, max: b, ...extra });
const SEL = (id, label, options, extra = {}) => ({ id, label, type: 'select', options, ...extra });
const syncOpts = withFree => (withFree ? [['free', 'Free (Hz)']] : []).concat(SYNC.map(([k]) => [k, k]));

export const FX = {
  eq: {
    label: 'EQ', icon: '🎚️', desc: 'Shape the tone: more or less bass, middle and treble.',
    params: [
      S('g1', 'Low (bass)', 'lin', -15, 15, { unit: 'dB', beginner: true, auto: true }), S('g3', 'Mid', 'lin', -15, 15, { unit: 'dB', beginner: true, auto: true }), S('g5', 'High (treble)', 'lin', -15, 15, { unit: 'dB', beginner: true, auto: true }),
      S('g2', 'Low-mid', 'lin', -15, 15, { unit: 'dB', auto: true }), S('g4', 'High-mid', 'lin', -15, 15, { unit: 'dB', auto: true }),
      S('f1', 'Low freq', 'log', 30, 500, { unit: 'Hz' }), S('f2', 'Low-mid freq', 'log', 100, 2000, { unit: 'Hz' }), S('f3', 'Mid freq', 'log', 300, 5000, { unit: 'Hz' }),
      S('f4', 'High-mid freq', 'log', 1000, 10000, { unit: 'Hz' }), S('f5', 'High freq', 'log', 2000, 16000, { unit: 'Hz' }),
      S('q2', 'Low-mid width (Q)', 'log', 0.3, 10), S('q3', 'Mid width (Q)', 'log', 0.3, 10), S('q4', 'High-mid width (Q)', 'log', 0.3, 10),
    ],
    defaults: { g1: 0, g2: 0, g3: 0, g4: 0, g5: 0, f1: 120, f2: 400, f3: 1000, f4: 3000, f5: 8000, q2: 1, q3: 0.8, q4: 1 },
    presets: { 'More bass': { g1: 6 }, 'Less mud': { g2: -5, f2: 300 }, 'Bright & clear': { g5: 5, g4: 2 }, 'Warm': { g1: 3, g5: -4 }, 'Phone speaker check': { g1: -15, g5: -6 } },
    create(ctx) {
      const types = ['lowshelf', 'peaking', 'peaking', 'peaking', 'highshelf'];
      const bands = types.map(t => { const b = ctx.createBiquadFilter(); b.type = t; return b; });
      bands.reduce((a, b) => { a.connect(b); return b; });
      return {
        input: bands[0], output: bands[4],
        set(p, env, skip) { bands.forEach((b, i) => { const k = i + 1; if (!skip.has('g' + k)) smooth(b.gain, p['g' + k], ctx); smooth(b.frequency, p['f' + k], ctx); if (p['q' + k]) smooth(b.Q, p['q' + k], ctx); }); },
        audioParams: Object.fromEntries(bands.map((b, i) => ['g' + (i + 1), { param: b.gain, map: v => v }])),
      };
    },
  },
  compressor: {
    label: 'Compressor', icon: '🗜️', desc: 'Evens out loud and quiet parts so it sounds punchier and more solid.',
    params: [
      S('threshold', 'Threshold', 'lin', -60, 0, { unit: 'dB', beginner: true }), S('ratio', 'Ratio', 'log', 1, 20, { unit: ':1', beginner: true }),
      S('attack', 'Attack', 'log', 0.001, 0.3, { unit: 's' }), S('release', 'Release', 'log', 0.02, 1, { unit: 's' }),
      S('makeup', 'Make-up gain', 'lin', 0, 24, { unit: 'dB', beginner: true, auto: true }), S('knee', 'Knee', 'lin', 0, 30, { unit: 'dB' }),
    ],
    defaults: { threshold: -18, ratio: 4, attack: 0.01, release: 0.2, makeup: 4, knee: 6 },
    presets: { 'Gentle glue': { threshold: -14, ratio: 2, makeup: 2 }, 'Punchy drums': { threshold: -20, ratio: 4, attack: 0.02, release: 0.1, makeup: 5 }, 'Vocal level': { threshold: -24, ratio: 3, attack: 0.005, release: 0.15, makeup: 6 }, 'Squash': { threshold: -35, ratio: 12, attack: 0.002, makeup: 12 } },
    create(ctx) {
      const comp = ctx.createDynamicsCompressor(), mk = ctx.createGain();
      comp.connect(mk);
      return {
        input: comp, output: mk,
        set(p, env, skip) { smooth(comp.threshold, p.threshold, ctx); smooth(comp.ratio, p.ratio, ctx); comp.attack.value = p.attack; comp.release.value = p.release; comp.knee.value = p.knee; if (!skip.has('makeup')) smooth(mk.gain, dbg(p.makeup), ctx); },
        audioParams: { makeup: { param: mk.gain, map: dbg } },
        reduction: () => comp.reduction,
      };
    },
  },
  reverb: {
    label: 'Reverb', icon: '⛪', desc: 'Puts the sound in a space: a room, hall, cave, cathedral or forest.',
    params: [
      SEL('space', 'Space', Object.entries(SPACES).map(([k, v]) => [k, v.label]), { beginner: true }),
      S('mix', 'Amount (wet)', 'lin', 0, 1, { unit: '%', beginner: true, auto: true }),
      S('predelay', 'Pre-delay', 'lin', 0, 0.2, { unit: 's' }), S('tone', 'Tone (darker ↔ brighter)', 'log', 800, 18000, { unit: 'Hz', auto: true }),
    ],
    defaults: { space: 'hall', mix: 0.3, predelay: 0.01, tone: 9000 },
    presets: { 'Small room': { space: 'room', mix: 0.2 }, 'Big hall': { space: 'hall', mix: 0.35 }, 'Cave': { space: 'cave', mix: 0.45, tone: 4000 }, 'Cathedral': { space: 'cathedral', mix: 0.4 }, 'Forest': { space: 'forest', mix: 0.3, tone: 6000 }, 'Send (100% wet)': { mix: 1 } },
    create(ctx) {
      const w = wetDry(ctx), pre = ctx.createDelay(0.5), conv = ctx.createConvolver(), lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      w.wetIn.connect(pre); pre.connect(conv); conv.connect(lp); lp.connect(w.wet);
      let space = null;
      return {
        input: w.input, output: w.output,
        set(p, env, skip) { if (p.space !== space) { space = p.space; conv.buffer = getIR(ctx, p.space); } pre.delayTime.value = p.predelay; if (!skip.has('tone')) smooth(lp.frequency, p.tone, ctx); if (!skip.has('mix')) w.mix(p.mix); },
        audioParams: { mix: { param: w.wet.gain, map: v => Math.sin(v * Math.PI / 2) }, tone: { param: lp.frequency, map: v => v } },
      };
    },
  },
  delay: {
    label: 'Delay', icon: '🔁', desc: 'Echoes in time with the song.',
    params: [
      SEL('sync', 'Time', syncOpts(true), { beginner: true }), S('time', 'Free time', 'log', 0.01, 2, { unit: 's' }),
      S('feedback', 'Repeats', 'lin', 0, 0.92, { unit: '%', beginner: true, auto: true }), { id: 'pingpong', label: 'Ping-pong (left/right)', type: 'bool', beginner: true },
      S('tone', 'Tone (darker repeats)', 'log', 500, 18000, { unit: 'Hz' }), S('mix', 'Amount (wet)', 'lin', 0, 1, { unit: '%', beginner: true, auto: true }),
    ],
    defaults: { sync: '1/8 dotted', time: 0.3, feedback: 0.35, pingpong: true, tone: 6000, mix: 0.25 },
    presets: { 'Slap-back': { sync: 'free', time: 0.09, feedback: 0.1, pingpong: false, mix: 0.25 }, 'Dotted eighth': { sync: '1/8 dotted', feedback: 0.4 }, 'Big ping-pong': { sync: '1/4', feedback: 0.55, pingpong: true, mix: 0.35 }, 'Dub echo': { sync: '1/4 dotted', feedback: 0.7, tone: 1800, mix: 0.35 }, 'Send (100% wet)': { mix: 1 } },
    create(ctx) {
      const w = wetDry(ctx);
      const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
      const dL = ctx.createDelay(4), dR = ctx.createDelay(4), fbL = ctx.createGain(), fbR = ctx.createGain(), lpL = ctx.createBiquadFilter(), lpR = ctx.createBiquadFilter();
      const mono = ctx.createGain();
      lpL.type = lpR.type = 'lowpass';
      w.wetIn.connect(mono); mono.channelCount = 1; mono.channelCountMode = 'explicit';
      let pp = null;
      const wire = pingpong => {
        [mono, dL, dR, lpL, lpR, fbL, fbR].forEach(n => { try { n.disconnect(); } catch (e) {} });
        dL.connect(lpL); dR.connect(lpR);
        lpL.connect(merge, 0, 0); lpR.connect(merge, 0, 1);
        if (pingpong) { mono.connect(dL); lpL.connect(fbL); fbL.connect(dR); lpR.connect(fbR); fbR.connect(dL); }
        else { mono.connect(dL); mono.connect(dR); lpL.connect(fbL); fbL.connect(dL); lpR.connect(fbR); fbR.connect(dR); }
      };
      merge.connect(w.wet);
      return {
        input: w.input, output: w.output,
        set(p, env, skip) {
          if (p.pingpong !== pp) { pp = p.pingpong; wire(pp); }
          const t = p.sync && p.sync !== 'free' ? syncBeats(p.sync) * 60 / env.bpm : p.time;
          smooth(dL.delayTime, Math.min(3.9, t), ctx); smooth(dR.delayTime, Math.min(3.9, t), ctx);
          if (!skip.has('feedback')) { smooth(fbL.gain, p.feedback, ctx); smooth(fbR.gain, p.feedback, ctx); }
          smooth(lpL.frequency, p.tone, ctx); smooth(lpR.frequency, p.tone, ctx);
          if (!skip.has('mix')) w.mix(p.mix);
        },
        audioParams: { feedback: { param: fbL.gain, map: v => v, also: fbR.gain }, mix: { param: w.wet.gain, map: v => Math.sin(v * Math.PI / 2) } },
      };
    },
  },
  chorus: modFx('chorus', 'Chorus', '🌊', 'Thickens a sound, like several players at once.', 0.018, 0.004),
  flanger: modFx('flanger', 'Flanger', '✈️', 'A sweeping jet-plane whoosh.', 0.0025, 0.002),
  phaser: {
    label: 'Phaser', icon: '🌀', desc: 'A swirling, spacey sweep.',
    params: [S('rate', 'Speed', 'log', 0.05, 8, { unit: 'Hz', beginner: true, auto: true }), S('depth', 'Depth', 'lin', 0, 1, { unit: '%', beginner: true }), S('feedback', 'Intensity', 'lin', 0, 0.85, { unit: '%' }), S('mix', 'Amount', 'lin', 0, 1, { unit: '%', beginner: true, auto: true })],
    defaults: { rate: 0.4, depth: 0.7, feedback: 0.4, mix: 0.5 },
    presets: { 'Slow swirl': { rate: 0.2, depth: 0.8 }, 'Fast': { rate: 3, depth: 0.5 }, 'Deep': { rate: 0.5, depth: 1, feedback: 0.7 } },
    create(ctx) {
      const w = wetDry(ctx), stages = [], lfo = ctx.createOscillator(), depth = ctx.createGain(), fb = ctx.createGain();
      let prev = w.wetIn;
      for (let i = 0; i < 6; i++) { const a = ctx.createBiquadFilter(); a.type = 'allpass'; a.frequency.value = 400 + i * 350; a.Q.value = 0.7; prev.connect(a); prev = a; stages.push(a); depth.connect(a.detune); }
      prev.connect(w.wet); prev.connect(fb); fb.connect(stages[0]);
      lfo.connect(depth); lfo.start();
      return {
        input: w.input, output: w.output,
        set(p, env, skip) { if (!skip.has('rate')) smooth(lfo.frequency, p.rate, ctx); smooth(depth.gain, p.depth * 2000, ctx); smooth(fb.gain, p.feedback, ctx); if (!skip.has('mix')) w.mix(p.mix); },
        audioParams: { rate: { param: lfo.frequency, map: v => v }, mix: { param: w.wet.gain, map: v => Math.sin(v * Math.PI / 2) } },
        dispose() { try { lfo.stop(); } catch (e) {} },
      };
    },
  },
  distortion: {
    label: 'Distortion', icon: '🔥', desc: 'Grit and crunch, from warm overdrive to fuzz.',
    params: [SEL('mode', 'Type', [['soft', 'Warm overdrive'], ['hard', 'Distortion'], ['fuzz', 'Fuzz']], { beginner: true }), S('drive', 'Drive', 'lin', 0, 1, { unit: '%', beginner: true, auto: true }), S('tone', 'Tone', 'log', 800, 16000, { unit: 'Hz', auto: true }), S('mix', 'Amount', 'lin', 0, 1, { unit: '%' }), S('output', 'Output level', 'lin', -24, 6, { unit: 'dB', beginner: true })],
    defaults: { mode: 'soft', drive: 0.4, tone: 6000, mix: 1, output: -4 },
    presets: { 'Warm': { mode: 'soft', drive: 0.25 }, 'Crunch': { mode: 'hard', drive: 0.5, tone: 5000, output: -8 }, 'Fuzz': { mode: 'fuzz', drive: 0.8, tone: 3500, output: -10 } },
    create(ctx) {
      const w = wetDry(ctx), pre = ctx.createGain(), sh = ctx.createWaveShaper(), lp = ctx.createBiquadFilter(), out = ctx.createGain();
      sh.oversample = '4x'; lp.type = 'lowpass';
      w.wetIn.connect(pre); pre.connect(sh); sh.connect(lp); lp.connect(w.wet); w.output.connect(out);
      let key = '';
      return {
        input: w.input, output: out,
        set(p, env, skip) {
          const k = p.mode;
          if (k !== key) {
            key = k;
            const n = 2048, c = new Float32Array(n);
            for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = k === 'soft' ? Math.tanh(x * 2) / Math.tanh(2) : k === 'hard' ? Math.max(-0.8, Math.min(0.8, x * 1.5)) / 0.8 : Math.sign(x) * (1 - Math.exp(-Math.abs(x) * 6)); }
            sh.curve = c;
          }
          if (!skip.has('drive')) smooth(pre.gain, 1 + p.drive * 30, ctx);
          if (!skip.has('tone')) smooth(lp.frequency, p.tone, ctx);
          w.mix(p.mix); smooth(out.gain, dbg(p.output), ctx);
        },
        audioParams: { drive: { param: pre.gain, map: v => 1 + v * 30 }, tone: { param: lp.frequency, map: v => v } },
      };
    },
  },
  bitcrusher: {
    label: 'Bitcrusher', icon: '👾', desc: 'Lo-fi, retro console crunch.',
    params: [S('bits', 'Bits (lower = crunchier)', 'int', 1, 16, { beginner: true }), S('rate', 'Sample-rate reduce', 'int', 1, 32, { beginner: true }), S('mix', 'Amount', 'lin', 0, 1, { unit: '%', beginner: true, auto: true })],
    defaults: { bits: 6, rate: 4, mix: 1 },
    presets: { 'NES-ish': { bits: 5, rate: 3 }, 'Game Boy-ish': { bits: 4, rate: 5 }, 'Subtle lo-fi': { bits: 10, rate: 2, mix: 0.5 } },
    create(ctx) {
      if (!hasWorklets(ctx)) { const g = ctx.createGain(); return { input: g, output: g, set() {}, audioParams: {}, unsupported: true }; }
      const node = new AudioWorkletNode(ctx, 'kdl-bitcrush', { outputChannelCount: [2] });
      return {
        input: node, output: node,
        set(p, env, skip) { node.parameters.get('bits').value = p.bits; node.parameters.get('rate').value = p.rate; if (!skip.has('mix')) node.parameters.get('mix').value = p.mix; },
        audioParams: { mix: { param: node.parameters.get('mix'), map: v => v } },
      };
    },
  },
  filter: {
    label: 'Filter', icon: '🎛️', desc: 'Cuts high or low sounds. Add wobble for dubstep-style movement, or automate the cutoff for sweeps.',
    params: [
      SEL('type', 'Type', [['lowpass', 'Low-pass (muffle)'], ['highpass', 'High-pass (thin out)'], ['bandpass', 'Band-pass (radio)']], { beginner: true }),
      S('cutoff', 'Cutoff', 'log', 30, 20000, { unit: 'Hz', beginner: true, auto: true }), S('q', 'Resonance', 'log', 0.3, 20, { beginner: true }),
      SEL('sync', 'Wobble speed', [['off', 'No wobble']].concat(syncOpts(true)), { beginner: true }), S('rate', 'Free wobble speed', 'log', 0.05, 15, { unit: 'Hz' }),
      S('depth', 'Wobble depth', 'lin', 0, 1, { unit: '%', auto: true }),
    ],
    defaults: { type: 'lowpass', cutoff: 2000, q: 1, sync: 'off', rate: 2, depth: 0.5 },
    presets: { 'Muffled': { type: 'lowpass', cutoff: 600, q: 1 }, 'Thin': { type: 'highpass', cutoff: 800 }, 'Wobble 1/8': { type: 'lowpass', cutoff: 800, q: 8, sync: '1/8', depth: 0.7 }, 'Slow sweep': { type: 'lowpass', cutoff: 1200, q: 4, sync: '2 bars', depth: 0.8 } },
    create(ctx) {
      const f = ctx.createBiquadFilter(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.connect(depth); depth.connect(f.detune); lfo.start();
      return {
        input: f, output: f,
        set(p, env, skip) {
          f.type = p.type; if (!skip.has('cutoff')) smooth(f.frequency, p.cutoff, ctx); smooth(f.Q, p.q, ctx);
          const on = p.sync && p.sync !== 'off';
          smooth(lfo.frequency, on ? lfoHz(p, env) : 0.0001, ctx);
          if (!skip.has('depth')) smooth(depth.gain, on ? p.depth * 3600 : 0, ctx);
        },
        audioParams: { cutoff: { param: f.frequency, map: v => v, log: true }, depth: { param: depth.gain, map: v => v * 3600 } },
        dispose() { try { lfo.stop(); } catch (e) {} },
      };
    },
  },
  tremolo: {
    label: 'Tremolo / Auto-pan', icon: '〰️', desc: 'Pulses the volume, or swings the sound left and right, in time.',
    params: [SEL('mode', 'Mode', [['tremolo', 'Tremolo (volume)'], ['autopan', 'Auto-pan (left/right)']], { beginner: true }), SEL('sync', 'Speed', syncOpts(true), { beginner: true }), S('rate', 'Free speed', 'log', 0.1, 20, { unit: 'Hz' }), S('depth', 'Depth', 'lin', 0, 1, { unit: '%', beginner: true, auto: true })],
    defaults: { mode: 'tremolo', sync: '1/8', rate: 5, depth: 0.6 },
    presets: { 'Pulse 1/8': { mode: 'tremolo', sync: '1/8', depth: 0.7 }, 'Slow pan': { mode: 'autopan', sync: '1 bar', depth: 0.8 }, 'Helicopter': { mode: 'tremolo', sync: 'free', rate: 12, depth: 1 } },
    create(ctx) {
      const input = ctx.createGain(), amp = ctx.createGain(), pan = ctx.createStereoPanner(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      input.connect(amp); amp.connect(pan); lfo.connect(depth); lfo.start();
      let mode = null;
      return {
        input, output: pan,
        set(p, env, skip) {
          if (p.mode !== mode) { mode = p.mode; try { depth.disconnect(); } catch (e) {} depth.connect(mode === 'tremolo' ? amp.gain : pan.pan); amp.gain.value = 1; pan.pan.value = 0; }
          smooth(lfo.frequency, lfoHz(p, env), ctx);
          if (!skip.has('depth')) smooth(depth.gain, mode === 'tremolo' ? p.depth * 0.5 : p.depth, ctx);
          if (mode === 'tremolo') amp.gain.value = 1 - p.depth * 0.5;
        },
        audioParams: { depth: { param: depth.gain, map: v => v * 0.5 } },
        dispose() { try { lfo.stop(); } catch (e) {} },
      };
    },
  },
  gate: {
    label: 'Gate', icon: '🚪', desc: 'Silences the gaps: cuts hiss, room noise or drum spill when the sound is quiet.',
    params: [
      S('threshold', 'Threshold (opens above)', 'lin', -80, 0, { unit: 'dB', beginner: true, auto: true }),
      S('release', 'Release (fade when closing)', 'log', 0.005, 2, { unit: 's', beginner: true }),
      S('hold', 'Hold open', 'log', 0.001, 1, { unit: 's' }), S('attack', 'Attack (opening speed)', 'log', 0.0002, 0.1, { unit: 's' }),
      S('range', 'Closed level', 'lin', -80, 0, { unit: 'dB' }),
    ],
    defaults: { threshold: -40, release: 0.12, hold: 0.05, attack: 0.002, range: -80 },
    presets: { 'Clean up a recording': { threshold: -45, release: 0.15, hold: 0.08 }, 'Tight drums': { threshold: -30, release: 0.05, hold: 0.02 }, 'Gentle (reduce, not mute)': { threshold: -40, range: -12, release: 0.2 }, 'Choppy trance gate': { threshold: -20, release: 0.01, hold: 0.001, attack: 0.0005 } },
    create(ctx) {
      if (!hasWorklets(ctx)) { const g = ctx.createGain(); return { input: g, output: g, set() {}, audioParams: {}, unsupported: true }; }
      const node = new AudioWorkletNode(ctx, 'kdl-gate', { outputChannelCount: [2] });
      let open = 1;
      node.port.onmessage = e => { open = e.data; };
      const P = id => node.parameters.get(id);
      return {
        input: node, output: node,
        set(p, env, skip) { if (!skip.has('threshold')) P('threshold').value = p.threshold; P('release').value = p.release; P('hold').value = p.hold; P('attack').value = p.attack; P('range').value = p.range; },
        audioParams: { threshold: { param: P('threshold'), map: v => v } },
        reduction: () => 20 * Math.log10(Math.max(1e-4, open)),
      };
    },
  },
  limiter: {
    label: 'Limiter', icon: '🛡️', desc: 'A ceiling the sound can never go above.',
    params: [S('ceiling', 'Ceiling', 'lin', -12, 0, { unit: 'dB', beginner: true }), S('gain', 'Input gain (louder)', 'lin', 0, 18, { unit: 'dB', beginner: true, auto: true })],
    defaults: { ceiling: -1, gain: 0 },
    presets: { 'Safety': { ceiling: -1, gain: 0 }, 'Louder': { ceiling: -1, gain: 6 } },
    create(ctx) {
      const g = ctx.createGain();
      if (!hasWorklets(ctx)) { const c = ctx.createDynamicsCompressor(); c.ratio.value = 20; c.knee.value = 0; c.attack.value = 0.001; g.connect(c); return { input: g, output: c, set(p, env, skip) { c.threshold.value = p.ceiling; if (!skip.has('gain')) smooth(g.gain, dbg(p.gain), ctx); }, audioParams: { gain: { param: g.gain, map: dbg } } }; }
      const node = new AudioWorkletNode(ctx, 'kdl-limiter', { outputChannelCount: [2] });
      g.connect(node);
      return { input: g, output: node, set(p, env, skip) { node.parameters.get('ceiling').value = dbg(p.ceiling); if (!skip.has('gain')) smooth(g.gain, dbg(p.gain), ctx); }, audioParams: { gain: { param: g.gain, map: dbg } } };
    },
  },
};

function modFx(id, label, icon, desc, base, swing) {
  const flanger = id === 'flanger';
  return {
    label, icon, desc,
    params: [S('rate', 'Speed', 'log', 0.05, 8, { unit: 'Hz', beginner: true, auto: true }), S('depth', 'Depth', 'lin', 0, 1, { unit: '%', beginner: true, auto: true })]
      .concat(flanger ? [S('feedback', 'Intensity', 'lin', -0.9, 0.9)] : []).concat([S('mix', 'Amount', 'lin', 0, 1, { unit: '%', beginner: true, auto: true })]),
    defaults: flanger ? { rate: 0.25, depth: 0.7, feedback: 0.5, mix: 0.5 } : { rate: 0.8, depth: 0.5, mix: 0.45 },
    presets: flanger ? { 'Jet': { rate: 0.15, depth: 0.9, feedback: 0.7 }, 'Subtle': { rate: 0.3, depth: 0.4, feedback: 0.2, mix: 0.3 } }
      : { 'Subtle': { rate: 0.5, depth: 0.3, mix: 0.3 }, 'Lush': { rate: 0.9, depth: 0.7, mix: 0.5 }, 'Wobbly tape': { rate: 4, depth: 0.25, mix: 0.6 } },
    create(ctx) {
      const w = wetDry(ctx), split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
      const dl = ctx.createDelay(0.1), dr = ctx.createDelay(0.1), lfo = ctx.createOscillator(), gl = ctx.createGain(), gr = ctx.createGain(), fb = ctx.createGain();
      dl.delayTime.value = base; dr.delayTime.value = base;
      w.wetIn.connect(split); split.connect(dl, 0); split.connect(dr, 1);
      dl.connect(merge, 0, 0); dr.connect(merge, 0, 1); merge.connect(w.wet);
      lfo.connect(gl); lfo.connect(gr); gl.connect(dl.delayTime); gr.connect(dr.delayTime);
      if (flanger) { dl.connect(fb); fb.connect(dl); dr.connect(fb); fb.connect(dr); }
      lfo.start();
      return {
        input: w.input, output: w.output,
        set(p, env, skip) {
          if (!skip.has('rate')) smooth(lfo.frequency, p.rate, ctx);
          if (!skip.has('depth')) { smooth(gl.gain, p.depth * swing, ctx); smooth(gr.gain, -p.depth * swing, ctx); }
          if (flanger) smooth(fb.gain, p.feedback * 0.5, ctx);
          if (!skip.has('mix')) w.mix(p.mix);
        },
        audioParams: { rate: { param: lfo.frequency, map: v => v }, depth: { param: gl.gain, map: v => v * swing }, mix: { param: w.wet.gain, map: v => Math.sin(v * Math.PI / 2) } },
        dispose() { try { lfo.stop(); } catch (e) {} },
      };
    },
  };
}

/** "Make it sound like…" chains. */
export const SOUNDS_LIKE = [
  { id: 'underwater', name: 'Underwater', icon: '🐟', chain: [['filter', { type: 'lowpass', cutoff: 450, q: 3, sync: '1 bar', depth: 0.25 }], ['chorus', { rate: 0.3, depth: 0.8, mix: 0.5 }], ['reverb', { space: 'room', mix: 0.35, tone: 1500 }]] },
  { id: 'radio', name: 'Radio', icon: '📻', chain: [['filter', { type: 'bandpass', cutoff: 1600, q: 0.9 }], ['distortion', { mode: 'soft', drive: 0.35, output: -2 }], ['compressor', { threshold: -24, ratio: 6, makeup: 6 }]] },
  { id: 'telephone', name: 'Telephone', icon: '☎️', chain: [['filter', { type: 'highpass', cutoff: 400, q: 0.7 }], ['filter', { type: 'lowpass', cutoff: 3200, q: 0.9 }], ['distortion', { mode: 'hard', drive: 0.15, output: -3 }]] },
  { id: 'cassette', name: 'Old Cassette', icon: '📼', chain: [['eq', { g1: 2, g5: -8 }], ['chorus', { rate: 0.6, depth: 0.2, mix: 0.7 }], ['bitcrusher', { bits: 12, rate: 2, mix: 0.4 }]] },
  { id: 'faraway', name: 'Far Away', icon: '🏔️', chain: [['eq', { g1: -8, g5: -10 }], ['reverb', { space: 'hall', mix: 0.7, predelay: 0.06, tone: 3000 }]] },
  { id: 'cave', name: 'Inside a Cave', icon: '🕳️', chain: [['reverb', { space: 'cave', mix: 0.5, tone: 4000 }], ['delay', { sync: '1/4', feedback: 0.3, tone: 2500, mix: 0.15, pingpong: false }]] },
  { id: 'console', name: 'Retro Console', icon: '🕹️', chain: [['bitcrusher', { bits: 5, rate: 4, mix: 1 }], ['filter', { type: 'lowpass', cutoff: 7000, q: 0.7 }]] },
];

export function newFx(type, params = {}) {
  return { id: uid(), type, on: true, params: { ...FX[type].defaults, ...params } };
}

/**
 * A chain of insert effects. sync(defs, env, skipFor(fxId) → Set of automated param ids).
 */
export class FxChain {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.units = new Map(); // fxId -> { type, unit, key }
    this.order = '';
    this.input.connect(this.output);
  }
  sync(defs, env, skipFor = () => new Set()) {
    defs = defs || [];
    const seen = new Set();
    for (const d of defs) {
      if (!FX[d.type]) continue;
      seen.add(d.id);
      let u = this.units.get(d.id);
      if (!u || u.type !== d.type) { if (u) this._dispose(u); u = { type: d.type, unit: FX[d.type].create(this.ctx), key: '' }; this.units.set(d.id, u); }
      const p = { ...FX[d.type].defaults, ...d.params };
      const key = JSON.stringify(p) + env.bpm;
      const skip = skipFor(d.id);
      if (key !== u.key || skip.size) { u.key = key; u.unit.set(p, env, skip); }
    }
    for (const [id, u] of this.units) if (!seen.has(id)) { this._dispose(u); this.units.delete(id); }
    const order = defs.filter(d => d.on !== false && this.units.has(d.id)).map(d => d.id).join(',');
    if (order !== this.order) {
      this.order = order;
      try { this.input.disconnect(); } catch (e) {}
      for (const u of this.units.values()) try { u.unit.output.disconnect(); } catch (e) {}
      let prev = this.input;
      for (const id of order ? order.split(',') : []) { const u = this.units.get(id).unit; prev.connect(u.input); prev = u.output; }
      prev.connect(this.output);
    }
  }
  unit(id) { const u = this.units.get(id); return u ? u.unit : null; }
  _dispose(u) { try { u.unit.output.disconnect(); } catch (e) {} if (u.unit.dispose) u.unit.dispose(); }
  dispose() { for (const u of this.units.values()) this._dispose(u); this.units.clear(); }
}
