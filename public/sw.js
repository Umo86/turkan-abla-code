// Turkan Abla service worker.
// Strategy: never cache anything dynamic (API calls, auth, Stripe, Firebase) -
// prices, availability and bookings must always come from the network. Static
// assets (hashed Next.js chunks, images, icons) are cache-first since they're
// content-addressed and safe to reuse. Page navigations are network-first with
// a cached-copy/offline-page fallback, so the app still opens without a signal.

const VERSION = "v1";
const STATIC_CACHE = `turkan-abla-static-${VERSION}`;
const PAGE_CACHE = `turkan-abla-pages-${VERSION}`;
const PRECACHE_URLS = [
  "/offline.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== PAGE_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

function isApiOrDynamic(url) {
  return (
    url.pathname.startsWith("/api/") ||
    url.origin !== self.location.origin
  );
}

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    /\.(?:png|jpg|jpeg|webp|svg|gif|ico|woff2?|css)$/.test(url.pathname)
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // never intercept writes (bookings, payments, etc.)

  const url = new URL(request.url);
  if (isApiOrDynamic(url)) return; // always hit the network directly

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(PAGE_CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(async () => (await caches.match(request)) || caches.match("/offline.html"))
    );
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
            return response;
          })
      )
    );
  }
});
