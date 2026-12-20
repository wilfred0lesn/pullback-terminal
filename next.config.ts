import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// Fuld CSP kører i første omgang kun som Report-Only (bryder intet, men viser overtrædelser i konsollen).
// Ingen nonce endnu: Next.js indsætter inline-scripts til hydrering, og React-stilattributter kræver 'unsafe-inline'.
// React bruger eval i udvikling (fejlstakke), aldrig i produktion.
const cspReportOnly = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  // Kraken og Hyperliquid: åbne markedsdata til papirhandel på /crypto, direkte fra browseren
  "connect-src 'self' https://api.kraken.com wss://ws.kraken.com https://api.hyperliquid.xyz wss://api.hyperliquid.xyz",
  // Nyheds-TV (kun efter klik på START), se src/lib/data/news.ts tvEmbedUrl
  "frame-src https://www.youtube-nocookie.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// Håndhæves allerede nu: kan ikke bryde noget, siden siden aldrig indlejres, bruger <object> eller <base>
const cspEnforced = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      // Sikkerheds-headers på alle svar. Står først, så /sw.js-blokken nedenfor vinder for sin egen CSP
      // (ved samme nøgle på samme sti gælder den sidste).
      {
        source: "/(.*)",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Content-Security-Policy", value: cspEnforced },
          { key: "Content-Security-Policy-Report-Only", value: cspReportOnly },
        ],
      },
      // Service worker til notifikationer (ALRT): må aldrig caches, og må kun køre egen kode
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
