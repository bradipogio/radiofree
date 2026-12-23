const CACHE_NAME = "le-mie-radio-static-v20";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./style.css?v=20261223-2",
  "./live-audio.js?v=20261223-2",
  "./equalizer.js?v=20261223-2",
  "./app.js?v=20261223-2",
  "./manifest.webmanifest?v=4",
  "./icons/radio-32.png?v=3",
  "./icons/radio-180.png?v=3",
  "./icons/icon-192.png?v=3",
  "./icons/icon-512.png?v=3"
];
const APP_ASSET_URLS = APP_ASSETS.map(function (asset) {
  return new URL(asset, self.location).href;
});

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) {
        return cache.addAll(APP_ASSETS);
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (cacheNames) {
        return Promise.all(cacheNames.map(function (cacheName) {
          if (cacheName.startsWith("le-mie-radio-") && cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
          return Promise.resolve();
        }));
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", function (event) {
  const request = event.request;

  if (request.method !== "GET") {
    return;
  }

  const requestUrl = new URL(request.url);

  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  if (request.destination === "audio" || request.headers.get("range")) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(function () {
        return caches.match("./index.html");
      })
    );
    return;
  }

  if (APP_ASSET_URLS.indexOf(request.url) === -1) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then(function (networkResponse) {
        if (networkResponse.ok) {
          const responseCopy = networkResponse.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, responseCopy);
          });
        }

        return networkResponse;
      })
      .catch(function () {
        return caches.match(request);
      })
  );
});
