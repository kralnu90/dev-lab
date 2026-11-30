// Kralnu Dev Lab service worker. Bump CACHE with every release (matches VERSION in shared/lab.js).
const CACHE = 'kdl-v0.1.0';
const TOOLS = ['pixel-art', 'studio-art', 'tileset-creator', 'sound-lab', 'audio-lab', 'storyboard'];
const ASSETS = [
  './', './index.html', './manifest.json',
  './shared/lab.css', './shared/lab.js',
  './icons/icon-192.png', './icons/icon-512.png',
  ...TOOLS.map(t => './' + t + '/'),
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
