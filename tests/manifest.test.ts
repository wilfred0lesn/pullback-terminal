// Desktop-app (PWA): manifestets felter, og at alt hvad installationen henter, er offentligt i proxy'en.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import manifest from "../src/app/manifest";

const ROOT = join(import.meta.dirname, "..");
const m = manifest();
const APP_SHORTCUTS = (m.shortcuts ?? []).map((s) => ({ name: s.name, url: s.url }));

test("manifest: identitet, scope og visning til desktop-app", () => {
  assert.equal(m.id, "/");
  assert.equal(m.start_url, "/");
  assert.equal(m.scope, "/");
  assert.equal(m.display, "standalone");
  assert.ok(Array.isArray(m.display_override) && m.display_override.at(-1) === "standalone", "standalone som sidste fallback");
  const modes = [m.launch_handler?.client_mode].flat();
  assert.equal(modes[0], "navigate-existing", "genveje skal skifte side i det åbne vindue");
  // Eksisterende felter er bevaret
  assert.equal(m.name, "FTMO-QS Terminal");
  assert.equal(m.short_name, "FTMO-QS");
  assert.equal(m.theme_color, "#000000");
  assert.equal(m.background_color, "#000000");
  assert.ok(m.icons?.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));
  assert.ok(m.icons?.some((i) => i.sizes === "192x192"));
});

test("manifest: Dock-genveje til de fire sider, alle inden for scope og med eksisterende side", () => {
  assert.deepEqual(m.shortcuts?.map((s) => [s.name, s.url]), [
    ["FX-TERMINAL", "/"],
    ["AKTIER", "/aktier"],
    ["MIN KANT", "/kant"],
    ["LAB", "/lab"],
  ]);
  for (const s of APP_SHORTCUTS) {
    assert.ok(s.url.startsWith("/") && !s.url.startsWith("//"), s.url);
    const page = s.url === "/" ? "src/app/page.tsx" : `src/app${s.url}/page.tsx`;
    assert.ok(existsSync(join(ROOT, page)), `${page} findes`);
  }
});

test("manifest: alle ikoner findes i public/", () => {
  const srcs = new Set([...(m.icons ?? []), ...(m.shortcuts ?? []).flatMap((s) => s.icons ?? [])].map((i) => i.src));
  for (const src of srcs) assert.ok(existsSync(join(ROOT, "public", src)), `public${src}`);
  assert.ok(existsSync(join(ROOT, "src/app/apple-icon.png")), "apple-icon (Safari → Føj til Dock)");
});

test("manifest: installationens filer kræver ikke login (proxy-matcheren springer dem over)", () => {
  const src = readFileSync(join(ROOT, "src/proxy.ts"), "utf8");
  const mm = /matcher:\s*\[\s*"((?:[^"\\]|\\.)*)"/.exec(src);
  assert.ok(mm, "matcher fundet i proxy.ts");
  const require = createRequire(import.meta.url);
  const { getMiddlewareMatchers } = require("next/dist/build/analysis/get-page-static-info");
  const { getMiddlewareRouteMatcher } = require("next/dist/shared/lib/router/utils/middleware-route-matcher");
  const runs = getMiddlewareRouteMatcher(getMiddlewareMatchers(JSON.parse(`"${mm[1]}"`) as string, {})) as (p: string, req: unknown, q: unknown) => boolean;
  const icons = [...(m.icons ?? []), ...(m.shortcuts ?? []).flatMap((s) => s.icons ?? [])].map((i) => i.src);
  for (const p of ["/manifest.webmanifest", "/sw.js", "/apple-icon.png", "/favicon.ico", "/icons/qs-badge.png", ...icons]) {
    assert.equal(runs(p, { headers: {} }, {}), false, `${p} skal være offentlig`);
  }
  // Genvejenes sider er stadig beskyttede
  for (const s of APP_SHORTCUTS) assert.equal(runs(s.url, { headers: {} }, {}), true, `${s.url} skal kræve login`);
});
