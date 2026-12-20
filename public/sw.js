// FTMO-QS Terminal · service worker til notifikationer (ALRT).
// Gør kun to ting: viser en besked, når serveren sender en, og åbner terminalen ved klik.

// Kun stier på vores egen side: URL'en tolkes først (så fx "/\\evil.example" afsløres) og origin sammenlignes.
function sameOriginPath(u) {
  if (typeof u !== "string" || u.length > 500) return "/";
  try {
    const r = new URL(u, self.location.origin);
    return r.origin === self.location.origin ? r.pathname + r.search + r.hash : "/";
  } catch {
    return "/";
  }
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title.slice(0, 80) : "FTMO-QS Terminal";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body.slice(0, 600) : "",
      tag: typeof data.tag === "string" ? data.tag.slice(0, 60) : "ftmo-qs",
      renotify: true,
      icon: "/icons/qs-dots-192.png",
      badge: "/icons/qs-badge.png",
      // Kun stier på vores egen side accepteres som mål for klikket
      data: { url: sameOriginPath(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(sameOriginPath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if (new URL(c.url).origin === self.location.origin && "focus" in c) return c.focus();
      return self.clients.openWindow(url);
    }),
  );
});
