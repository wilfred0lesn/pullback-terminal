import type { MetadataRoute } from "next";

// Gør terminalen installerbar: på iPhone (hjemmeskærm; kræves for notifikationer i ALRT) og som desktop-app på Mac
// (Chrome → "Installer", Safari → Arkiv → "Føj til Dock"). Alle stier her skal kunne hentes uden login (src/proxy.ts).

/** Genveje i Dock-/højrekliksmenuen. Siderne selv kræver login; uden session sender proxy'en til /login i samme vindue. */
const APP_SHORTCUTS = [
  { name: "FX-TERMINAL", url: "/" },
  { name: "AKTIER", url: "/aktier" },
  { name: "MIN KANT", url: "/kant" },
  { name: "LAB", url: "/lab" },
] as const;

export default function manifest(): MetadataRoute.Manifest {
  return {
    // Fast identitet, så en senere ændring af start_url ikke giver en ny app
    id: "/",
    name: "FTMO-QS Terminal",
    short_name: "FTMO-QS",
    description: "Swing-terminal: signaler, lots og risiko for FTMO-kontoen.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // "window-controls-overlay" først kræver titlebar-CSS i layoutet (Frontend); indtil da almindelig titellinje
    display_override: ["standalone"],
    // En genvej genbruger det åbne vindue og går til sin side i stedet for at åbne et nyt vindue.
    // ("focus-existing" ville kun fokusere uden at skifte side, så genvejene ville ikke virke uden launchQueue-kode.)
    // Et klik på Dock-ikonet for en kørende app aktiverer bare vinduet (macOS) og skifter ikke side.
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: "/icons/qs-dots-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/qs-dots-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/qs-dots-mask.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: APP_SHORTCUTS.map((s) => ({
      name: s.name,
      short_name: s.name,
      url: s.url,
      icons: [{ src: "/icons/qs-dots-192.png", sizes: "192x192", type: "image/png" }],
    })),
  };
}
