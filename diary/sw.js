/* オフライン用の Service Worker（アプリ本体ファイルのみキャッシュ。日記データは IndexedDB 側） */
var CACHE = 'diary-app-v1';
var FILES = ['./', 'index.html', 'style.css', 'core.js', 'storage.js', 'app.js', 'manifest.webmanifest', 'icon.svg'];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// ネット優先・失敗したらキャッシュ（更新がすぐ反映され、オフラインでも開ける）
self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request).then(function (res) {
      var copy = res.clone();
      if (res.ok) caches.open(CACHE).then(function (c) { c.put(event.request, copy); });
      return res;
    }).catch(function () {
      return caches.match(event.request).then(function (hit) { return hit || caches.match('index.html'); });
    })
  );
});
