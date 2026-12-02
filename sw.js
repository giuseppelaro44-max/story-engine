const CACHE = 'se-v3';

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './config.js',
  './css/base.css',
  './css/components.css',
  './css/screens.css',
  './css/panels.css',
  './icons/icon.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/app.js',
  './js/i18n.js',
  './js/settings.js',
  './js/storage.js',
  './js/state.js',
  './js/backup.js',
  './js/platform.js',
  './js/utils.js',
  './js/providers/registry.js',
  './js/providers/text/aihorde.js',
  './js/providers/text/openaiCompat.js',
  './js/providers/text/pollinations.js',
  './js/providers/image/aihorde.js',
  './js/providers/image/pollinations.js',
  './js/engine/prompts.js',
  './js/engine/promptBuilder.js',
  './js/engine/jsonParser.js',
  './js/engine/summarizer.js',
  './js/engine/turnManager.js',
  './js/ui/components.js',
  './js/ui/home.js',
  './js/ui/characters.js',
  './js/ui/newStory.js',
  './js/ui/settingsScreen.js',
  './js/ui/game.js',
  './js/ui/turnView.js',
  './js/ui/imagePanel.js',
  './js/ui/directivesDrawer.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.hostname === 'gen.pollinations.ai' || url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
