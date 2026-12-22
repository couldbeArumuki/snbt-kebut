const CACHE_NAME = 'snbt-kebut-cache-v60';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/boot.js',
  './js/app.js',
  './js/db/idb.js',
  './js/db/database.js',
  './js/state/settings.js',
  './js/domain/quizEngine.js',
  './js/domain/motivation.js',
  './js/services/haptics.js',
  './js/services/sound.js',
  './js/services/reminder.js',
  './js/services/geminiCoach.js',
  './js/services/backup.js',
  './js/services/pwaInstall.js',
  './js/services/perfMonitor.js',
  './js/services/firebaseClient.js',
  './js/ui/components.js',
  './js/ui/icons.js',
  './js/ui/splash.js',
  './js/ui/homeView.js',
  './js/ui/belajarView.js',
  './js/ui/onlineView.js',
  './js/ui/quizView.js',
  './js/ui/debriefView.js',
  './js/ui/materiPlayerView.js',
  './js/ui/statistikView.js',
  './js/ui/pengaturanView.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/brand-logo.jpg',
  './assets/icons/katkiel-pfp.png',
  './assets/icons/icon.svg',
  './assets/subtests.json',
  './assets/materi.json',
  './assets/questions/penalaran_umum.json',
  './assets/questions/pengetahuan_pemahaman_umum.json',
  './assets/questions/pemahaman_bacaan_menulis.json',
  './assets/questions/pengetahuan_kuantitatif.json',
  './assets/questions/literasi_ilmu_pengetahuan.json',
  './assets/questions/literasi_bahasa_indonesia.json',
  './assets/questions/literasi_bahasa_inggris.json',
  './assets/questions/penalaran_matematika.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Jangan cache request lintas origin (YouTube embed, Gemini API, dll) atau config Firebase
  if (url.origin !== self.location.origin || url.pathname.endsWith('/firebase-applet-config.json')) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(request).then((networkRes) => {
        if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
          const copy = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return networkRes;
      }).catch(() => {
        if (request.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
