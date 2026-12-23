// Offline cache for Dumbbell Coach. Bump VERSION when any file changes.
const VERSION = "dbcoach-v7", POSE = "dbcoach-pose-1";
const FILES = ["./", "./index.html", "./camera.js", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./bg.jpg"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
// Only clear this app's old caches. Workout Tracker shares the same address and keeps its own.
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("dbcoach-") && k !== VERSION && k !== POSE).map(k => caches.delete(k))))); self.clients.claim(); });
// Network first so updates arrive when online; cache when offline.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  // Body-tracking files are large and never change: download once, then use the saved copy. Bump POSE to replace them.
  if (new URL(e.request.url).pathname.includes("/dumbbell-coach/pose/")) {
    e.respondWith(caches.open(POSE).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.status === 200) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("./index.html"))));
});
