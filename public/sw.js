// Letan Moris service worker: fast on weak signal, usable offline. Nothing is invented offline.
// - App code (/_next/static/, icons, fonts): cache first. These files never change once built.
// - Pages: show the saved copy at once if the network is slow (over 3 s), and refresh it in the background.
// - API: network first with a 6 s limit, then the last saved copy (the app labels it as saved / out of date).
const VERSION = "letan-v4";
const SHELL = ["/", "/rain", "/map", "/cyclone", "/marine", "/locations", "/about", "/lite", "/offline.html"];
const PAGE_WAIT_MS = 3000;
const API_WAIT_MS = 6000;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL).catch(() => {})));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// Saved copies carry the time they were saved, so the app can say "saved copy from 10:42" instead of
// presenting old data as new.
const save = (req, res) => {
  if (res && res.ok) {
    const copy = res.clone();
    copy.blob().then((body) => {
      const headers = new Headers(copy.headers);
      headers.set("x-letan-saved-at", new Date().toISOString());
      caches.open(VERSION).then((c) => c.put(req, new Response(body, { status: copy.status, statusText: copy.statusText, headers })));
    });
  }
  return res;
};

/** Network, but give up waiting after ms and use the saved copy if there is one (the network keeps going and updates the cache). */
function raceNetwork(req, ms, fallback) {
  const net = fetch(req).then((res) => save(req, res));
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => {
      if (!done && r) {
        done = true;
        resolve(r);
      }
    };
    const timer = setTimeout(async () => finish(await caches.match(req)), ms);
    net
      .then((res) => {
        clearTimeout(timer);
        finish(res);
      })
      .catch(async () => {
        clearTimeout(timer);
        finish((await caches.match(req)) || (await fallback()));
      });
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Built app files: content-hashed, safe to serve from cache straight away.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || /\.(woff2?|png|svg|ico)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => save(req, res))));
    return;
  }
  // Live-only answers (radar, alerts, community): never serve an old copy as if current.
  if (url.pathname.startsWith("/api/radar-now") || url.pathname.startsWith("/api/community") || url.pathname.startsWith("/api/social")) return;

  if (url.pathname.startsWith("/api/")) {
    e.respondWith(raceNetwork(req, API_WAIT_MS, async () => Response.error()));
    return;
  }
  if (req.mode === "navigate") {
    e.respondWith(raceNetwork(req, PAGE_WAIT_MS, async () => (await caches.match("/offline.html")) || Response.error()));
  }
});
