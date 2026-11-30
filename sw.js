// Kralnu Dev Lab service worker. Bump CACHE with every release (matches VERSION in shared/lab.js).
const CACHE = 'kdl-v0.2.0';
const TOOLS = ['pixel-art', 'studio-art', 'tileset-creator', 'sound-lab', 'audio-lab', 'storyboard'];
// Every Audio Lab file (ES modules, worklet, worker, starter pack) so it works offline after the first visit.
// tests/unit.test.mjs checks this list stays complete.
const AUDIO_LAB = [
  './audio-lab/css/audio-lab.css',
  './audio-lab/js/engine/analysis.js',
  './audio-lab/js/engine/audio.js',
  './audio-lab/js/engine/clipplayer.js',
  './audio-lab/js/engine/mixer.js',
  './audio-lab/js/engine/render.js',
  './audio-lab/js/engine/timeline.js',
  './audio-lab/js/engine/transport.js',
  './audio-lab/js/engine/worklets/limiter.js',
  './audio-lab/js/main.js',
  './audio-lab/js/services.js',
  './audio-lab/js/state.js',
  './audio-lab/js/storage/db.js',
  './audio-lab/js/storage/projects.js',
  './audio-lab/js/storage/samples.js',
  './audio-lab/js/ui.js',
  './audio-lab/js/util/credits.js',
  './audio-lab/js/util/format.js',
  './audio-lab/js/util/undo.js',
  './audio-lab/js/util/wav.js',
  './audio-lab/js/views/arrange.js',
  './audio-lab/js/views/export.js',
  './audio-lab/js/views/library.js',
  './audio-lab/js/views/mixer.js',
  './audio-lab/js/views/panels.js',
  './audio-lab/js/views/projects.js',
  './audio-lab/starter-pack/generate.js',
  './audio-lab/starter-pack/licences.json',
  './audio-lab/starter-pack/worker.js',
];
const ASSETS = [
  './', './index.html', './manifest.json',
  './shared/lab.css', './shared/lab.js',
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
