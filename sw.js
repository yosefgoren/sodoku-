// Service worker: makes the app work offline without holding back updates.
//
// - App code, pages and puzzle data: network first, so a new deploy shows up on
//   the next load. If the network is slow (over 3 s) or offline, the cached copy is used.
// - Images (icons, character art, uploaded ad images): cache first, they rarely change.
// - The API and the admin page are never cached.
//
// Progress is in localStorage, which this file never touches.

const VERSION = "v4";
const CACHE = `sodoku-${VERSION}`;
const NETWORK_TIMEOUT_MS = 3000;
const PRECACHE = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "src/app.js",
  "src/game.js",
  "src/store.js",
  "src/styles.css",
  "src/ads.js",
  "src/ad-overlay.js",
  "src/ad-registry.js",
  "src/ad-rules.js",
  "src/coop.js",
  "src/coop-keys.js",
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
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((k) => k.startsWith("sodoku-") && k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    // Replacing an older version: reload open tabs once so none keeps running a
    // mix of old and new code. (Progress is saved on every move.)
    if (old.length) {
      const tabs = await self.clients.matchAll({ type: "window" });
      await Promise.all(tabs.map((t) => t.navigate(t.url).catch(() => {})));
    }
  })());
});

const isImage = (path) => /\.(png|jpe?g|webp|gif|svg)$/i.test(path) || path.startsWith("/media/");

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/admin")) return;

  // Top-level page loads all map to the app shell. (Ad iframes are navigations
  // too, but their destination is "iframe", so they're cached as themselves.)
  const key = req.mode === "navigate" && req.destination === "document" ? "./" : req;
  event.respondWith(isImage(url.pathname) ? cacheFirst(req, key) : networkFirst(req, key));
});

async function cacheFirst(req, key) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(key, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === "basic") cache.put(key, res.clone());
  return res;
}

async function networkFirst(req, key) {
  const cache = await caches.open(CACHE);
  const network = fetch(req, { cache: "no-cache" }).then((res) => {
    if (res.ok && res.type === "basic") cache.put(key, res.clone());
    return res;
  });
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
  } catch { /* offline: fall back to the cache */ }
  const hit = await cache.match(key, { ignoreSearch: true });
  if (hit) return hit;
  // Nothing cached: wait for the network after all.
  return network.catch(() => new Response("Offline", { status: 503 }));
}
