const CACHE_NAME = "meeting-transcriber-offline-v1.3.1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./app.js",
  "./offline-db.js",
  "./transcript-engine.js",
  "./whisper-worker.js",
  "./manifest.webmanifest",
  "./icons/icon16.png",
  "./icons/icon48.png",
  "./icons/icon128.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);

  // Cache-first for app shell; network-first with cache fallback for model/CDN assets
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
  }
});
