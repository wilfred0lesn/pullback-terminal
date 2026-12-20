// Visuel kontrol af /lab-ui i headless Chrome: skærmbilleder, konsolfejl, vandret overløb og (mod en build) offline.
//   npx next dev -p 3177   →   APP_URL=http://localhost:3177 node scripts/labui-shots.mjs [--offline]
// Billeder lægges i .probe/ (gitignored). Kalder kun /lab-ui; ingen live data hentes.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "..", ".probe");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.APP_URL ?? "http://localhost:3177";
const PORT = 9377;
const profile = mkdtempSync(join(tmpdir(), "labui-"));
const chrome = spawn(
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "about:blank"],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const issues = [];

/** Én fane pr. opgave, så de kan køre samtidig */
async function tab() {
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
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
    for (let i = 0; i < 120; i++) {
      if (await js(expr)) return;
      await sleep(250);
    }
    throw new Error(`timeout: ${what}`);
  };
  return { send, js, until };
}

async function shot(name, path, { w, h, mobile = false, act, full = false }) {
  const t = await tab();
  await t.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await t.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148" });
  await t.send("Page.navigate", { url: BASE + path });
  await t.until("!!document.querySelector('.ob-dots')", name);
  await sleep(1200); // hydrering og første tik
  if (act) {
    await t.js(act);
    await sleep(900);
  }
  const over = await t.js("document.documentElement.scrollWidth - innerWidth");
  if (over > 0) issues.push(`${name}: ${over}px vandret overløb`);
  const r = await t.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: full });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.data, "base64"));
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
    await t.send("Page.navigate", { url: `${BASE}/lab-ui` });
    await t.until("!!document.querySelector('.ob-dots')", "online");
    await t.until("caches.open('lab-ui-v1').then(async c => !!(await c.match('/lab-ui')) && (await c.keys()).length > 3)", "shell i cachen");
    const keys = await t.js("caches.open('lab-ui-v1').then(c => c.keys()).then(k => k.map(r => new URL(r.url).pathname))");
    if (keys.some((k) => k.startsWith("/api"))) issues.push("API-svar i cachen");
    await t.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await t.send("Page.reload");
    await sleep(1500);
    await t.until("!!document.querySelector('.ob-dots') && !!document.querySelector('.ob-chart canvas')", "offline");
    console.log(`offline: siden virker, ${keys.length} filer i cachen, navigator.onLine=${await t.js("navigator.onLine")}`);
  } else {
    await Promise.all([
      shot("desk", "/lab-ui", { w: 1440, h: 1000, full: true }),
      shot("desk-live", "/lab-ui?mt5=live", { w: 1920, h: 1080 }),
      shot("desk-narrow", "/lab-ui?mt5=halted", { w: 1024, h: 900 }),
      shot("m-status", "/lab-ui?mt5=live", phone),
      shot("m-offline", "/lab-ui?mt5=offline", { ...phone, w: 360, h: 740 }),
      shot("m-pairs", "/lab-ui", { ...phone, act: nav(1) }),
      shot("m-corr", "/lab-ui", { ...phone, act: nav(2) }),
      shot("m-bus", "/lab-ui?mt5=stale", { ...phone, act: nav(3) }),
    ]);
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
