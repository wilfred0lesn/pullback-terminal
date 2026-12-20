// Visuel kontrol af /lab-ui i headless Chrome: skærmbilleder, konsolfejl, vandret overløb og (mod en build) offline.
//   npx next dev -p 3177   →   APP_URL=http://localhost:3177 node scripts/labui-shots.mjs [--offline | --live]
// Billeder lægges i .probe/ (gitignored). --live trykker på HENT LIVE (kalder serverens API); ellers hentes ingen live data.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "..", ".probe");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.APP_URL ?? "http://localhost:3177";
const PORT = 9400 + (process.pid % 400);
const profile = mkdtempSync(join(tmpdir(), "labui-"));
const chrome = spawn(
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "about:blank"],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const issues = [];
// Hård grænse, så en hængende fane aldrig holder scriptet (eller Chrome) i live
setTimeout(() => {
  chrome.kill();
  console.log(`FEJL: over 60 s\n${issues.join("\n")}`);
  process.exit(1);
}, 60_000).unref();

/** Eget vindue pr. opgave: skjulte faner får ingen animation frames, og så hydrerer siden aldrig */
async function tab() {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const root = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => (root.onopen = r));
  const id = await new Promise((r) => {
    root.onmessage = (e) => r(JSON.parse(e.data).result.targetId);
    root.send(JSON.stringify({ id: 1, method: "Target.createTarget", params: { url: "about:blank", newWindow: true } }));
  });
  root.close();
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/devtools/page/${id}`);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const wait = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) return wait.get(m.id)?.(m);
    if (m.method === "Runtime.exceptionThrown") issues.push(`exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") issues.push(`console: ${m.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 400)}`);
  };
  const send = (method, params = {}) => new Promise((r) => (wait.set(++seq, (m) => r(m.result ?? m)), ws.send(JSON.stringify({ id: seq, method, params }))));
  await Promise.all([send("Page.enable"), send("Runtime.enable"), send("Network.enable")]);
  const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const until = async (expr, what) => {
    for (let i = 0; i < 48; i++) {
      if (await js(expr)) return;
      await sleep(250);
    }
    throw new Error(`timeout: ${what}`);
  };
  return { send, js, until };
}

async function shot(name, path, { w, h, mobile = false, act }) {
  const t = await tab();
  await t.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await t.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148" });
  await t.send("Page.navigate", { url: BASE + path });
  await t.until("!!document.querySelector('.ob-dots')", name);
  // React har overtaget siden, når knapperne har deres interne props
  await t.until("Object.keys(document.querySelector('.ob button')).some((k) => k.startsWith('__reactProps'))", `${name}: hydrering`);
  await sleep(1200);
  if (act) {
    await t.js(act);
    await sleep(900);
  }
  const over = await t.js("document.documentElement.scrollWidth - innerWidth");
  if (over > 0) issues.push(`${name}: ${over}px vandret overløb`);
  const r = await t.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.data, "base64"));
  void t.send("Page.close"); // svarer ikke altid, før fanen er væk
}

const nav = (n) => `document.querySelectorAll('.ob-app > nav button')[${n}].click()`;
const phone = { w: 390, h: 844, mobile: true };

try {
  for (let i = 0; i < 40; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) break;
    await sleep(150);
  }
  if (process.argv.includes("--offline")) {
    const t = await tab();
    await t.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await t.send("Page.navigate", { url: `${BASE}/lab-ui` });
    await t.until("!!document.querySelector('.ob-chart canvas')", "online");
    console.log(await t.js("[...document.querySelectorAll('link[rel=manifest],meta[name=viewport],meta[name=theme-color],meta[name*=web-app]')].map((e) => `${e.name || e.rel}: ${e.content || e.href}`).join('\\n')"));
    if (!(await t.js("fetch(document.querySelector('link[rel=manifest]').href).then((r) => r.json()).then((m) => m.scope === '/lab-ui')"))) issues.push("manifest kan ikke hentes");
    // I udvikling registrerer siden ikke selv workeren; gør det samme som useOfflineShell()
    await t.js(`navigator.serviceWorker.register('/lab-ui-sw.js', { scope: '/lab-ui' }).then(() => navigator.serviceWorker.ready).then((r) =>
      r.active.postMessage({ type: 'shell', urls: performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('/_next/static/')) }))`);
    await t.until("caches.open('lab-ui-v1').then(async c => !!(await c.match('/lab-ui')) && (await c.keys()).length > 3)", "shell i cachen");
    const keys = await t.js("caches.open('lab-ui-v1').then(c => c.keys()).then(k => k.map(r => new URL(r.url).pathname))");
    if (keys.some((k) => k.startsWith("/api"))) issues.push("API-svar i cachen");
    await t.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await t.send("Page.reload");
    await sleep(1500);
    await t.until("!!navigator.serviceWorker.controller && !!document.querySelector('.ob-dots') && getComputedStyle(document.querySelector('.ob')).backgroundColor === 'rgb(0, 0, 0)'", "offline");
    // Mod next dev forbliver siden ikke-interaktiv offline; det kan kun afgøres mod en produktionsserver
    const interactive = await t.js("!!document.querySelector('.ob-chart canvas')");
    console.log(`offline: HTML og CSS vises fra cachen (${keys.length} filer), navigator.onLine=${await t.js("navigator.onLine")}, interaktiv=${interactive}`);
  } else {
    const jobs = [
      ...(process.argv.includes("--live") ? [["live", "/lab-ui?mt5=live", { w: 1440, h: 900, act: "document.querySelector('.ob-src button').click()" }]] : []),
      ["desk", "/lab-ui", { w: 1440, h: 1640 }],
      ["desk-live", "/lab-ui?mt5=live", { w: 1920, h: 1080 }],
      ["desk-phone", "/lab-ui?view=mobile", { w: 1280, h: 940 }],
      ["m-status", "/lab-ui?mt5=live", phone],
      ["m-offline", "/lab-ui?mt5=offline", { ...phone, w: 360, h: 740 }],
      ["m-pairs", "/lab-ui", { ...phone, act: nav(1) }],
      ["m-swipe", "/lab-ui", { ...phone, act: `${nav(1)}; setTimeout(() => document.querySelector('.ob-deck').scrollBy(310, 0), 200)` }],
      ["m-corr", "/lab-ui", { ...phone, act: nav(2) }],
      ["m-bus", "/lab-ui?mt5=stale", { ...phone, act: nav(3) }],
    ];
    // Fire ad gangen: hurtigt uden at presse maskinen. Én fejl stopper ikke de andre.
    const worker = async () => {
      for (let j = jobs.shift(); j; j = jobs.shift()) await shot(...j).catch((e) => issues.push(e.message));
    };
    await Promise.all([1, 2, 3, 4].map(worker));
  }
} catch (e) {
  issues.push(e.message);
} finally {
  chrome.kill();
  await new Promise((r) => (chrome.exitCode === null ? chrome.once("exit", r) : r()));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
console.log(issues.length ? `FEJL:\n${[...new Set(issues)].join("\n")}` : "OK: ingen fejl");
process.exit(issues.length ? 1 : 0);
