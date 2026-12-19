// Service worker: makes the app work offline.
// Everything is served from the cache first (instant, offline-safe) and
// refreshed in the background, so a new deploy shows up on the next visit.
// Bump VERSION when the list of files changes.

const VERSION = "v1";
const CACHE = `sodoku-${VERSION}`;
const FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "src/app.js",
  "src/game.js",
  "src/store.js",
  "src/styles.css",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
  "puzzles/manifest.json",
  "puzzles/simple.json",
  "puzzles/easy.json",
  "puzzles/intermediate.json",
  "puzzles/expert.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("sodoku-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Navigations (any page URL) are answered with the app shell.
    const key = req.mode === "navigate" ? "./" : req;
    const cached = await cache.match(key, { ignoreSearch: true });
    const refresh = fetch(req).then((res) => {
      if (res.ok && res.type === "basic") cache.put(key, res.clone());
      return res;
    }).catch(() => null);
    if (cached) {
      event.waitUntil(refresh);
      return cached;
    }
    return (await refresh) || new Response("Offline", { status: 503 });
  })());
});
