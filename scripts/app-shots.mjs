// Visuel kontrol af hele appen i headless Chrome: skærmbilleder, konsolfejl og vandret overløb på alle sider.
//   npx tsx scripts/app-shots-data.ts                                  (syntetiske dagsbars i .data)
//   npx next dev -p 3177                                               (uden .env: lokal tilstand, ingen database)
//   APP_URL=http://localhost:3177 node scripts/app-shots.mjs [navnefilter]
// Billeder lægges i .probe/app (gitignored).

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "..", ".probe", "app");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.APP_URL ?? "http://localhost:3177";
const PORT = 9400 + (process.pid % 400);
const profile = mkdtempSync(join(tmpdir(), "appshots-"));
const chrome = spawn(
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--hide-scrollbars", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "about:blank"],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const issues = [];
// Hård grænse, så en hængende fane aldrig holder scriptet (eller Chrome) i live
setTimeout(() => {
  chrome.kill();
  console.log(`FEJL: over 75 s\n${issues.join("\n")}`);
  process.exit(1);
}, 75_000).unref();

async function open(url) {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const root = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => (root.onopen = r));
  const id = await new Promise((r) => {
    root.onmessage = (e) => r(JSON.parse(e.data).result.targetId);
    root.send(JSON.stringify({ id: 1, method: "Target.createTarget", params: { url, newWindow: true } }));
  });
  root.close();
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/devtools/page/${id}`);
  await new Promise((r) => (ws.onopen = r));
  return ws;
}

async function shot(name, path, { w = 1440, h = 1000, mobile = false, act, full = false } = {}) {
  const ws = await open("about:blank");
  let seq = 0;
  const wait = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) return wait.get(m.id)?.(m);
    if (m.method === "Runtime.exceptionThrown") issues.push(`${name}: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`.slice(0, 400));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") issues.push(`${name}: ${m.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 300)}`);
  };
  const send = (method, params = {}) => new Promise((r) => (wait.set(++seq, (m) => r(m.result ?? m)), ws.send(JSON.stringify({ id: seq, method, params }))));
  const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  await Promise.all([send("Page.enable"), send("Runtime.enable")]);
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send("Page.navigate", { url: BASE + path });
  for (let i = 0; i < 80 && !(await js("!!document.querySelector('.term,.ob:not(.ob-boot),.boot-box input') && document.readyState === 'complete'")); i++) await sleep(250);
  await sleep(1500);
  if (act) {
    await js(act);
    await sleep(900);
  }
  // innerWidth vokser med indholdet i mobilvisning, så der måles mod den ønskede bredde. body klipper, så også elementer
  // uden for skærmen, der ikke ligger i en rulbar boks, tæller som overløb.
  const over = await js(`Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll("body *")].filter((e) => {
    for (let p = e.parentElement; p && p !== document.body && !p.classList.contains("term"); p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return false;
    return e.getBoundingClientRect().width > 0;
  }).map((e) => Math.floor(e.getBoundingClientRect().right))) - ${w}`);
  if (over > 0) issues.push(`${name}: ${over}px vandret overløb`);
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: full });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.data, "base64"));
  void send("Page.close");
}

/** Kører en kommando i terminalens kommandolinje (fx CORR, SET, HJÆLP) */
const cmd = (c) => `(() => { const i = document.querySelector('.cmd input'); i.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(c)});
  i.dispatchEvent(new Event('input', { bubbles: true }));
  setTimeout(() => i.form.requestSubmit(), 150); })()`;
const phone = { w: 390, h: 844, mobile: true };
/** Starter en blindtest, og svarer skiftevis på alle 12 kort og venter på afsløringen */
const blindStart = "document.querySelector('.bl-go').click()";
const blindPlay = `(async () => { const nap = (ms) => new Promise((r) => setTimeout(r, ms)); ${blindStart}; await nap(300);
  for (let i = 0; i < 12; i++) { document.querySelectorAll('.bl-ans button')[i % 3 ? 1 : 0].click(); await nap(400); }
  await nap(3500); })()`;
const jobs = [
  ["fx", "/", { h: 1000 }],
  ["fx-mid", "/", { h: 1000, act: "scrollTo(0, 900)" }],
  ["fx-low", "/", { h: 1000, act: "scrollTo(0, 1900)" }],
  ["fx-wide", "/", { w: 1920, h: 1080 }],
  ["fx-tablet", "/", { w: 1024, h: 900 }],
  ["fx-mock", "/?mock=1", {}],
  ["fx-ws", "/?ws=1", {}],
  ["modal-corr", "/", { act: cmd("CORR") }],
  ["modal-port", "/", { act: cmd("PORT") }],
  ["modal-wcrs", "/", { act: cmd("WCRS") }],
  ["modal-btst", "/", { act: cmd("BTST") }],
  ["modal-help", "/", { act: "[...document.querySelectorAll('.fn')].find((b) => b.textContent.includes('HJÆLP')).click()" }],
  ["blind", "/blind", {}],
  ["blind-play", "/blind", { act: blindStart }],
  ["blind-report", "/blind", { act: blindPlay, full: true }],
  ["m-blind", "/blind", { ...phone, w: 393 }],
  ["m-blind-play", "/blind", { ...phone, w: 393, act: blindStart }],
  ["m-blind-report", "/blind", { ...phone, w: 393, act: blindPlay, full: true }],
  ["lot", "/beregner", {}],
  ["modal-lot", "/", { act: cmd("CADJPY LOT") }],
  ["m-lot", "/beregner", phone],
  ["m-modal-lot", "/", { ...phone, act: cmd("LOT") }],
  ["tokens", "/tokens", { full: true }],
  ["m-tokens", "/tokens", phone],
  ["aktier", "/aktier", {}],
  ["kant", "/kant", {}],
  ["lab", "/lab?mock=1", {}],
  ["lab-surface", "/lab?mock=1&tab=overflade", {}],
  ["login", "/login", {}],
  ["register", "/register", {}],
  ["cockpit", "/lab-ui", {}],
  ["m-fx", "/", phone],
  ["m-fx-mid", "/", { ...phone, act: "scrollTo(0, 1500)" }],
  ["m-fx-360", "/", { ...phone, w: 360 }],
  ["m-aktier", "/aktier", phone],
  ["m-kant", "/kant", phone],
  ["m-lab", "/lab?mock=1", phone],
  ["m-login", "/login", phone],
  ["m-cockpit", "/lab-ui", phone],
].filter(([n]) => !process.argv[2] || new RegExp(process.argv[2]).test(n));

try {
  for (let i = 0; i < 40; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) break;
    await sleep(150);
  }
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const t0 = Date.now();
      const late = sleep(20_000).then(() => Promise.reject(new Error("hang: over 20 s")));
      await Promise.race([shot(...j), late]).catch((e) => issues.push(`${j[0]}: ${e.message}`));
      late.catch(() => {});
      console.log(`${j[0]} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker));
} finally {
  chrome.kill();
  await new Promise((r) => (chrome.exitCode === null ? chrome.once("exit", r) : r()));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
console.log(issues.length ? `FEJL:\n${[...new Set(issues)].join("\n")}` : "OK: ingen fejl");
process.exit(issues.length ? 1 : 0);
