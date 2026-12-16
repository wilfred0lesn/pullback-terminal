// FTMO-QS Terminal · service worker til notifikationer (ALRT).
// Gør kun to ting: viser en besked, når serveren sender en, og åbner terminalen ved klik.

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
      icon: "/icons/qs-192.png",
      badge: "/icons/qs-badge.png",
      // Kun stier på vores egen side accepteres som mål for klikket
      data: { url: typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if (new URL(c.url).origin === self.location.origin && "focus" in c) return c.focus();
      return self.clients.openWindow(url);
    }),
  );
});
