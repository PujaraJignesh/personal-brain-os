const CACHE_VERSION = "v93";
const CACHE_NAME = `pbos-shell-${CACHE_VERSION}`;
const SHELL_ASSETS = [
  "./",
  "./index.html",
  `./styles.css?v=${CACHE_VERSION.slice(1)}`,
  `./app.js?v=${CACHE_VERSION.slice(1)}`,
  `./adapters/storage.js?v=${CACHE_VERSION.slice(1)}`,
  "./adapters/storage.js",
  `./adapters/local_demo.js?v=${CACHE_VERSION.slice(1)}`,
  `./adapters/google_sheets.js?v=${CACHE_VERSION.slice(1)}`,
  `./domain/notices.js?v=${CACHE_VERSION.slice(1)}`,
  `./domain/holdings.js?v=${CACHE_VERSION.slice(1)}`,
  `./domain/importers.js?v=${CACHE_VERSION.slice(1)}`,
  `./domain/predictions.js?v=${CACHE_VERSION.slice(1)}`,
  `./domain/extras.js?v=${CACHE_VERSION.slice(1)}`,
  `./domain/ux.js?v=${CACHE_VERSION.slice(1)}`,
  "./manifest.json",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("pbos-shell-") && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Never intercept or cache external APIs (Google Sheets/Drive/OAuth, CDNs, fonts)
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate" || url.pathname.endsWith("/index.html") || url.pathname === "/") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(req, copy));
      }
      return res;
    }))
  );
});
