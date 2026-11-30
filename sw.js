// Kralnu Dev Lab service worker. Bump CACHE with every release (matches VERSION in shared/lab.js).
const CACHE = 'kdl-v0.5.0';
const TOOLS = ['pixel-art', 'studio-art', 'tileset-creator', 'sound-lab', 'audio-lab', 'storyboard'];
// Every Audio Lab file (ES modules, worklet, worker, starter pack) so it works offline after the first visit.
// tests/unit.test.mjs checks this list stays complete.
const AUDIO_LAB = [
  './audio-lab/css/audio-lab.css',
  './audio-lab/icons/icon-192.png',
  './audio-lab/icons/icon-512.png',
  './audio-lab/icons/icon-maskable-512.png',
  './audio-lab/js/engine/analysis.js',
  './audio-lab/js/engine/audio.js',
  './audio-lab/js/engine/automation.js',
  './audio-lab/js/engine/clipplayer.js',
  './audio-lab/js/engine/comp.js',
  './audio-lab/js/engine/effects.js',
  './audio-lab/js/engine/freeze.js',
  './audio-lab/js/engine/gametools.js',
  './audio-lab/js/engine/instruments-host.js',
  './audio-lab/js/engine/layers.js',
  './audio-lab/js/engine/load.js',
  './audio-lab/js/engine/mic.js',
  './audio-lab/js/engine/mixer.js',
  './audio-lab/js/engine/notes.js',
  './audio-lab/js/engine/render.js',
  './audio-lab/js/engine/reverb-ir.js',
  './audio-lab/js/engine/timeline.js',
  './audio-lab/js/engine/transport.js',
  './audio-lab/js/engine/worklets/bitcrush.js',
  './audio-lab/js/engine/worklets/gate.js',
  './audio-lab/js/engine/worklets/limiter.js',
  './audio-lab/js/engine/worklets/loudness.js',
  './audio-lab/js/engine/worklets/recorder.js',
  './audio-lab/js/instruments/base.js',
  './audio-lab/js/instruments/drums.js',
  './audio-lab/js/instruments/fm.js',
  './audio-lab/js/instruments/index.js',
  './audio-lab/js/instruments/sampler.js',
  './audio-lab/js/instruments/synth.js',
  './audio-lab/js/main.js',
  './audio-lab/js/services.js',
  './audio-lab/js/state.js',
  './audio-lab/js/storage/db.js',
  './audio-lab/js/storage/handoff.js',
  './audio-lab/js/storage/projects.js',
  './audio-lab/js/storage/samples.js',
  './audio-lab/js/storage/templates.js',
  './audio-lab/js/ui.js',
  './audio-lab/js/util/compress.js',
  './audio-lab/js/util/credits.js',
  './audio-lab/js/util/dsp.js',
  './audio-lab/js/util/format.js',
  './audio-lab/js/util/loudness.js',
  './audio-lab/js/util/music.js',
  './audio-lab/js/util/pitch.js',
  './audio-lab/js/util/undo.js',
  './audio-lab/js/util/wav.js',
  './audio-lab/js/util/zip.js',
  './audio-lab/js/views/ambience.js',
  './audio-lab/js/views/arrange.js',
  './audio-lab/js/views/automation.js',
  './audio-lab/js/views/bounce.js',
  './audio-lab/js/views/comp.js',
  './audio-lab/js/views/drumgrid.js',
  './audio-lab/js/views/editor.js',
  './audio-lab/js/views/export.js',
  './audio-lab/js/views/fx-rack.js',
  './audio-lab/js/views/game.js',
  './audio-lab/js/views/instrument-panel.js',
  './audio-lab/js/views/keyboard.js',
  './audio-lab/js/views/keys.js',
  './audio-lab/js/views/library.js',
  './audio-lab/js/views/load.js',
  './audio-lab/js/views/mixer.js',
  './audio-lab/js/views/panels.js',
  './audio-lab/js/views/pianoroll.js',
  './audio-lab/js/views/projects.js',
  './audio-lab/js/views/recorder.js',
  './audio-lab/js/views/scope.js',
  './audio-lab/js/views/tuner.js',
  './audio-lab/js/views/tutorial.js',
  './audio-lab/js/views/variations.js',
  './audio-lab/manifest.json',
  './audio-lab/presets/drums.json',
  './audio-lab/presets/fm.json',
  './audio-lab/presets/sampler.json',
  './audio-lab/presets/synth.json',
  './audio-lab/starter-pack/generate.js',
  './audio-lab/starter-pack/licences.json',
  './audio-lab/starter-pack/worker.js',
];
const ASSETS = [
  './', './index.html', './manifest.json',
  './shared/lab.css', './shared/lab.js',
  './shared/sfx-render.js',
  './icons/icon-192.png', './icons/icon-512.png',
  ...TOOLS.map(t => './' + t + '/'),
  ...AUDIO_LAB,
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('version.json')) return; // always go to network for update checks
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }))
  );
});
