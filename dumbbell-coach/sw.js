// Offline cache for Dumbbell Coach. Bump VERSION when any file changes.
const VERSION = "dbcoach-v6";
const FILES = ["./", "./index.html", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./bg.jpg"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))); self.clients.claim(); });
// Network first so updates arrive when online; cache when offline.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  // Bypass the browser's HTTP cache (GitHub Pages caches files for 10 minutes) so updates show on the next open.
  const url = new URL(e.request.url);
  const req = url.origin === location.origin ? new Request(url.href, { cache: "no-cache" }) : e.request;
  e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request.url, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("./index.html"))));
});
