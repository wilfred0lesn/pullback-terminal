// /lab-ui · offline app-shell. Adskilt fra /sw.js (notifikationer, scope "/"): denne styrer kun /lab-ui.
// Gemmer sidens HTML (indeholder kun syntetiske data) og Nexts statiske filer. Svar fra /api gemmes ALDRIG.

const CACHE = "lab-ui-v1";
const SHELL = "/lab-ui";
const isStatic = (u) => u.origin === self.location.origin && u.pathname.startsWith("/_next/static/");

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith("lab-ui-") && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

// Login-redirects og fejl må ikke blive til "siden"
async function saveShell(res) {
  if (res.ok && !res.redirected) await (await caches.open(CACHE)).put(SHELL, res);
}

self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "shell" || !Array.isArray(event.data.urls)) return;
  event.waitUntil(
    (async () => {
      const c = await caches.open(CACHE);
      const want = event.data.urls.slice(0, 200).map((u) => new URL(u, self.location.origin)).filter(isStatic);
      const keep = new Set(want.map((u) => u.href));
      // Filer fra tidligere udgivelser ryddes, så cachen ikke vokser
      for (const r of await c.keys()) if (isStatic(new URL(r.url)) && !keep.has(r.url)) await c.delete(r);
      await Promise.all([...keep].map(async (u) => (await c.match(u)) || c.add(u).catch(() => {})));
      await saveShell(await fetch(SHELL)).catch(() => {});
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate" && url.origin === self.location.origin && url.pathname === SHELL) {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch (e) {
          const hit = await caches.match(SHELL);
          if (hit) return hit;
          throw e;
        }
      })(),
    );
  } else if (isStatic(url)) {
    event.respondWith(
      (async () => {
        const c = await caches.open(CACHE);
        const hit = await c.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) event.waitUntil(c.put(request, res.clone()));
        return res;
      })(),
    );
  }
});
