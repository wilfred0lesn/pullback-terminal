// Røgtest i en rigtig (headless) Chrome via DevTools-protokollen:
// registrér en manuel handel → se den som åben position → slet den igen.
// Efterlader ingen data. Kør mod en lokal dev-server:
//   TERMINAL_PASSCODE= npx next dev -p 3111   og derefter   node scripts/e2e-smoke.mjs

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const OUT = join(ROOT, ".data");
mkdirSync(OUT, { recursive: true });
const URL_APP = process.env.APP_URL ?? "http://localhost:3111/";
// Bladet Alt har alle paneler, og et link med ?v= springer velkomsten over. Valget huskes i en cookie, så "/" bagefter viser det samme blad.
const START = new URL("/?v=alt", URL_APP).href;
const PORT = 9333;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
// Chrome-profilen lægges uden for projektet (den indeholder symlinks, som bryder Turbopack-builds)
const PROFILE = mkdtempSync(join(tmpdir(), "qs-e2e-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Favoritter (aktiesiden) gemmes i snapshots-rækken eq_fav:owner. Testen må kun røre den række, og kun så meget:
// fandtes den ikke før testen, slettes den bagefter; fandtes den, fjernes kun testens eget symbol igen.
const FAV_ROW = "eq_fav:owner";
function dbEnv() {
  const file = join(ROOT, ".env.local");
  if (!existsSync(file)) return null;
  const env = Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]),
  );
  return env.SUPABASE_URL && env.SUPABASE_SECRET_KEY ? { url: env.SUPABASE_URL, key: env.SUPABASE_SECRET_KEY } : null;
}
async function favRow(method) {
  const db = dbEnv();
  if (!db) return null; // lokal tilstand uden database: listen ligger i serverens hukommelse
  const res = await fetch(`${db.url}/rest/v1/snapshots?id=eq.${encodeURIComponent(FAV_ROW)}${method === "GET" ? "&select=id" : ""}`, {
    method,
    headers: { apikey: db.key, Authorization: `Bearer ${db.key}` },
  });
  if (!res.ok) throw new Error(`snapshots ${method}: ${res.status}`);
  return method === "GET" ? (await res.json()).length > 0 : true;
}
let favCleanup = null;
/** Løkkevagt: sideindlæsninger og /api-kald, mens en måling kører (null = måler ikke) */
let netLog = null;

const chrome = spawn(
  CHROME,
  ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "--window-size=1680,1100", "about:blank"],
  { stdio: "ignore" },
);

let ws;
let seq = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
const evalJs = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const waitFor = async (expression, what, timeout = 20000) => {
  const t0 = Date.now();
  for (;;) {
    if (await evalJs(expression)) return;
    if (Date.now() - t0 > timeout) throw new Error(`timeout: ${what}`);
    await sleep(250);
  }
};
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(OUT, name), Buffer.from(r.data, "base64"));
};
// Hjælpere der kører inde i siden
const HELPERS = `
  window.__btn = (text) => [...document.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g,' ').includes(text));
  window.__set = (label, value) => {
    const lab = [...document.querySelectorAll('.modal label')].find(l => l.textContent.includes(label));
    const el = lab && lab.querySelector('input,select');
    if (!el) return false;
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    return true;
  };
  window.__risk = (label) => {
    const k = [...document.querySelectorAll('#sec-risk .rows .k')].find(x => x.textContent.trim().startsWith(label));
    return (k?.nextElementSibling?.textContent ?? '').replace(/\\s+/g,' ').trim();
  };
  window.__text = (sel) => (document.querySelector(sel)?.textContent ?? '').replace(/\\s+/g,' ');
  true;
`;

const steps = [];
const ok = (name, detail = "") => {
  steps.push(name);
  console.log(`✔ ${name}${detail ? " — " + detail : ""}`);
};

try {
  // Vent på at Chrome lytter
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(START)}`, { method: "PUT" });
      if (res.ok) target = await res.json();
    } catch {
      await sleep(250);
    }
  }
  if (!target) throw new Error("Chrome startede ikke");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  const errors = [];
  const swRegs = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result);
    } else if (m.method === "Network.requestWillBeSent" && netLog) {
      netLog.api.push(new URL(m.params.request.url).pathname);
    } else if (m.method === "Page.frameNavigated" && !m.params.frame.parentId && netLog) {
      netLog.loads.push(m.params.frame.url);
    } else if (m.method === "Runtime.exceptionThrown") {
      errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      // Fejl inde i den indlejrede YouTube-afspiller (reklamer, sporing) er ikke terminalens
      if (!/youtube|ytimg|ggpht|googlevideo|doubleclick|google\.com|gstatic/.test(m.params.entry.url ?? "")) errors.push(`${m.params.entry.text} [${m.params.entry.url ?? ""}]`);
    } else if (m.method === "ServiceWorker.workerRegistrationUpdated") {
      swRegs.push(...m.params.registrations);
    }
  };
  // Tillad udklipsholder, så kopiér-knappen kan testes
  try {
    await send("Browser.grantPermissions", { origin: new URL(URL_APP).origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  } catch {}
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");

  await waitFor(`!!document.querySelector('#sec-scan') && !!document.querySelector('#sec-risk .rows')`, "terminalen indlæses", 60000);
  await evalJs(HELPERS);
  await waitFor(`document.querySelectorAll('#sec-scan tbody tr').length >= 10`, "scanner-rækker");
  ok("terminalen indlæst", await evalJs(`__text('#sec-scan .panel-h .m')`));
  const before = await evalJs(`__text('#sec-risk .rows')`);

  // 1) Registrér manuel handel
  await evalJs(`__btn('+ Manual').click(); true`);
  await waitFor(`!!document.querySelector('.modal')`, "handelsdialog åbner");
  await evalJs(`__set('Pair', 'EURUSD') && __set('Lots', '0.01') && __set('Your entry price', '1.10300') && __set('Stop loss', '1.09000') && __set('Note', 'smoke test')`);
  await sleep(300);
  const risk = await evalJs(`[...document.querySelectorAll('.modal label')].find(l => l.textContent.includes('Risk to the stop')).querySelector('input').value`);
  await shot("e2e-1-dialog.png");
  if (risk !== "$13.00") throw new Error(`forventede risiko $13.00 (0.01 lot × 130 pips), fik ${risk}`);
  ok("risiko beregnet i dialogen", risk);
  await evalJs(`__btn('Save trade').click(); true`);
  await waitFor(`!document.querySelector('.modal') && __risk('Open trades').startsWith('1 /')`, "handlen gemmes");
  await sleep(400);
  await shot("e2e-2-aaben.png");
  const posRow = await evalJs(`[...document.querySelectorAll('#sec-pos .pa-pos li')].map(r => r.textContent.replace(/\\s+/g,' ')).find(t => t.includes('EURUSD') && t.includes('1.09000'))`);
  if (!posRow) throw new Error("åben position vises ikke");
  ok("åben position vises", posRow);
  const after = await evalJs(`__text('#sec-risk .rows')`);
  if (!after.includes("$13.00")) throw new Error("åben risiko $13.00 mangler i risikopanelet");
  if (after === before) throw new Error("risikopanelet ændrede sig ikke");
  ok("bufferen trækker åben risiko fra", after.match(/Risk per trade[^$]*\$[0-9.,]+/)?.[0] ?? "");

  // 2) Åbn luk-dialogen og slet (ændrer ikke balancen)
  await evalJs(`[...document.querySelectorAll('#sec-pos .pa-pos li')].find(r => r.textContent.includes('1.09000')).querySelector('.btn').click(); true`);
  await waitFor(`!!document.querySelector('.modal')`, "luk-dialog åbner");
  await sleep(300);
  await shot("e2e-3-luk.png");
  await evalJs(`__btn('Delete (registered by mistake)').click(); true`);
  await waitFor(`!document.querySelector('.modal') && __risk('Open trades').startsWith('0 /')`, "handlen slettes");
  const restored = await evalJs(`__text('#sec-risk .rows')`);
  if (restored !== before) throw new Error("risikopanelet er ikke tilbage ved udgangspunktet");
  ok("handel slettet, risiko tilbage ved udgangspunktet");

  // 3) Hjælp-dialog og kommandolinje
  await evalJs(`document.querySelector('.cb-keys button').click(); true`);
  await waitFor(`(document.querySelector('.modal-h h2')?.textContent ?? '').includes('daily routine')`, "hjælp åbner");
  await shot("e2e-4-hjaelp.png");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await waitFor(`!document.querySelector('.modal')`, "ESC lukker hjælp");
  await evalJs(`(() => { const i = document.querySelector('.cmd input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'gbpjpy'); i.dispatchEvent(new Event('input',{bubbles:true})); i.form.requestSubmit(); return true; })()`);
  await waitFor(`document.querySelector('#sec-chart .tab.on')?.textContent.includes('GBPJPY') && __text('.cb-msg').includes('GBPJPY')`, "kommandolinjen skifter par");
  await sleep(1200);
  await shot("e2e-5-gbpjpy.png");
  ok("hjælp, ESC og kommandolinje virker", await evalJs(`__text('.cb-msg')`));

  // 4) Ny 100k-konto: større risiko og lots, derefter arkivér og tilbage til 10k
  const kpiBefore = await evalJs(`__text('#sec-risk .rows')`);
  await evalJs(`document.querySelector('.tb-acct > button').click(); true`);
  await waitFor(`!!document.querySelector('.am-pop')`, "kontovælger åbner");
  await evalJs(`[...document.querySelectorAll('.am-pop .am-item')].find(b => b.textContent.includes('New account')).click(); true`);
  await waitFor(`document.querySelector('.modal-h h2')?.textContent === 'New account'`, "ny konto-dialog");
  await evalJs(`[...document.querySelectorAll('.modal .pick button')].find(b => b.textContent.trim() === '100k').click(); true`);
  await evalJs(`__set('Account name', 'E2E-test')`);
  await waitFor(`(document.querySelector('.modal .preview')?.textContent ?? '').includes('$2,200.00')`, "forhåndsvisning: $2.200 risiko på 100k (2,2 %)");
  const preview = await evalJs(`__text('.modal .preview')`);
  await shot("e2e-6-ny-konto.png");
  ok("forhåndsvisning af 100k", preview.slice(0, 140));
  await evalJs(`__btn('Create account').click(); true`);
  await waitFor(`!document.querySelector('.modal') && __text('.tb-acct > button').includes('E2E-test')`, "skifter til den nye konto");
  const kpi100 = await evalJs(`__text('#sec-risk .rows')`);
  if (!preview.includes("stress 4.8% in one day")) throw new Error("forhåndsvisningen viser ikke stress-tabet: " + preview);
  if (!kpi100.includes("$2,200.00")) throw new Error("risiko pr. handel på 100k er ikke $2,200.00: " + kpi100);
  if (!(await evalJs(`__risk('Open trades')`)).startsWith("0 / 1")) throw new Error("maks åbne handler på 100k med 2,2 % er ikke 1: " + kpi100);
  const scanLots = await evalJs(`[...document.querySelectorAll('#sec-scan tbody tr')][0].textContent.replace(/\\s+/g,' ')`);
  await sleep(500);
  await shot("e2e-7-100k.png");
  ok("100k-konto oprettet og valgt", (kpi100.match(/Risk per trade[^$]*\$[0-9,.]+/) ?? [""])[0] + " · scanner: " + scanLots.slice(0, 90));
  // 4b) Fasevælger: Challenge → Verification → Funded på testkontoen (din egen konto røres ikke)
  const phaseOn = () => evalJs(`__text('#sec-risk .pa-ph .on')`);
  if (!(await phaseOn()).includes("Challenge")) throw new Error("ny konto starter ikke i Challenge: " + (await phaseOn()));
  const pickPhase = async (name, expectRisk, expectTarget) => {
    await evalJs(`document.querySelector('#sec-risk .pa-ph').click(); true`);
    await waitFor(`(document.querySelector('.modal-h h2')?.textContent ?? '').includes('Phase · E2E-test')`, "fasedialog åbner");
    await evalJs(`[...document.querySelectorAll('.modal .phase-steps button')].find(b => b.textContent.includes(${JSON.stringify(name)})).click(); true`);
    await waitFor(`__text('.modal .preview').includes(${JSON.stringify(expectRisk)})`, `forhåndsvisning af ${name}: ${expectRisk}`);
    const pv = await evalJs(`__text('.modal .preview')`);
    if (!pv.includes(expectTarget)) throw new Error(`fasedialogen viser ikke "${expectTarget}" for ${name}: ${pv}`);
    if (!pv.includes("$100,000.00")) throw new Error(`ny fase starter ikke på $100,000.00: ${pv}`);
    return pv;
  };
  await pickPhase("Verification", "$3,000.00", "$105,000");
  await shot("e2e-7b-fase.png");
  await evalJs(`__btn('Save phase').click(); true`);
  await waitFor(`!document.querySelector('.modal') && __text('#sec-risk .pa-ph .on').includes('Verification')`, "Verification gemt");
  await waitFor(`__risk('Risk per trade').includes('$3,000.00')`, "risiko 3 % i Verification");
  const pvFunded = await pickPhase("Funded", "$2,200.00", "no target");
  await evalJs(`__btn('Save phase').click(); true`);
  await waitFor(`!document.querySelector('.modal') && __text('#sec-risk .pa-ph .on').includes('Funded')`, "Funded gemt");
  await waitFor(`__risk('Risk per trade').includes('$2,200.00')`, "risiko 2,2 % som funded");
  const done2 = await evalJs(`document.querySelectorAll('#sec-risk .pa-ph .done').length`);
  if (done2 !== 2) throw new Error(`forventede 2 afsluttede faser i risikopanelet, fik ${done2}`);
  ok("fasevælger: Challenge → Verification → Funded", `3 % → 2,2 % · ${pvFunded.slice(0, 70)}`);

  await evalJs(`document.querySelector('.tb-acct > button').click(); true`);
  await waitFor(`document.querySelectorAll('.am-pop .am-row').length >= 2`, "begge konti i vælgeren");
  ok("vælgeren viser begge konti", await evalJs(`[...document.querySelectorAll('.am-pop .am-row')].map(r => r.textContent.replace(/\\s+/g,' ').slice(0, 40)).join(' | ')`));
  await evalJs(`document.querySelector('.tb-acct > button').click(); true`);
  await evalJs(`[...document.querySelectorAll('#sec-risk button')].find(b => b.textContent === 'Settings').click(); true`);
  await waitFor(`!!__btn('Archive account')`, "indstillinger med arkivér");
  await evalJs(`__btn('Archive account').click(); true`);
  await waitFor(`!!__btn('Confirm: archive')`, "bekræft-knap");
  await evalJs(`__btn('Confirm: archive').click(); true`);
  await waitFor(`!document.querySelector('.modal') && !__text('.tb-acct > button').includes('E2E-test')`, "arkiveret og tilbage på 10k");
  const kpiBack = await evalJs(`__text('#sec-risk .rows')`);
  if (kpiBack !== kpiBefore) throw new Error("KPI'er er ikke tilbage ved udgangspunktet: " + kpiBack);
  ok("konto arkiveret, tilbage på den oprindelige konto", (kpiBack.match(/Risk per trade[^$]*\$[0-9,.]+/) ?? [""])[0]);

  // 5) Pine-scripts: kopiér-knap giver et gyldigt script med samme version som vinduet
  await evalJs(`(() => { const i = document.querySelector('.cmd input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'pine'); i.dispatchEvent(new Event('input',{bubbles:true})); i.form.requestSubmit(); return true; })()`);
  await waitFor(`[...document.querySelectorAll('.modal button')].filter(b => b.textContent.includes('Copy script')).length === 2`, "to kopiér-knapper", 20000);
  const modalTitle = await evalJs(`document.querySelector('.modal-h h2').textContent`);
  const version = (modalTitle.match(/v\d+\.\d+-[a-z0-9]+/) ?? [""])[0];
  await evalJs(`[...document.querySelectorAll('.modal button')].filter(b => b.textContent.includes('Copy script'))[1].click(); true`);
  await waitFor(`!![...document.querySelectorAll('.modal button')].some(b => b.textContent.trim() === 'Copied') || !!document.querySelector('.modal .err')`, "kopiering", 10000);
  const clip = await evalJs(`navigator.clipboard.readText().catch(e => 'FEJL ' + e.message)`);
  await shot("e2e-8-pine.png");
  if (!clip.startsWith("//@version=6")) throw new Error("udklipsholderen indeholder ikke et Pine-script: " + clip.slice(0, 80));
  if (!version || !clip.includes(version)) throw new Error(`versionen ${version} findes ikke i det kopierede script`);
  const reqs = (clip.match(/request\.security\(/g) ?? []).length;
  if (reqs !== 20) throw new Error(`scanneren har ${reqs} par, forventede 20`);
  ok("Pine-scanner kopieret", `${version} · ${clip.split("\n").length} linjer · ${reqs} par`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await waitFor(`!document.querySelector('.modal')`, "ESC lukker Pine-vinduet");
  const rows = await evalJs(`document.querySelectorAll('#sec-scan tbody tr').length`);
  if (rows < 21) throw new Error(`scanneren viser ${rows} rækker, forventede 20 par + portefølje`);
  ok("scanner viser 20 par", `${rows} rækker`);

  // 6) Funktionsskærme i Bloomberg-stil
  const typeCmd = (text, submit = true) =>
    evalJs(`(() => { const i = document.querySelector('.cmd input'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i, ${JSON.stringify(text)}); i.dispatchEvent(new Event('input',{bubbles:true})); ${submit ? "i.form.requestSubmit();" : ""} return true; })()`);
  const esc = async () => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await waitFor(`!document.querySelector('.modal')`, "ESC lukker vinduet");
  };
  const openFn = async (text, titlePart) => {
    await typeCmd(text);
    await waitFor(`(document.querySelector('.modal-h h2')?.textContent ?? '').includes(${JSON.stringify(titlePart)})`, `${text} åbner ${titlePart}`);
    await sleep(350);
  };
  await evalJs(`window.scrollTo(0, 0); true`);
  await sleep(400); // forslagslisten lukker, når siden ruller — vent til rulningen er færdig
  await typeCmd("ec", false);
  await waitFor(`[...document.querySelectorAll('#cmd-sug li')].some(li => li.textContent.includes('ECO'))`, "forslag mens man skriver");
  await sleep(200);
  if (!(await evalJs(`(() => { const u = document.querySelector('#cmd-sug'); if (!u) return false; const r = u.getBoundingClientRect(); return r.height > 10 && document.elementFromPoint(r.left + 20, r.top + 8)?.closest('#cmd-sug') === u; })()`))) throw new Error("forslagslisten er ikke synlig");
  await shot("e2e-9-forslag.png");
  ok("kommandolinjen foreslår funktioner", await evalJs(`[...document.querySelectorAll('#cmd-sug li b')].map(b => b.textContent).join(' ')`));
  await typeCmd("", false);

  await openFn("fxc", "FXC · cross rates");
  const fx = await evalJs(`(() => { const t = document.querySelector('table.fx'); const head = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim()); const row = [...t.querySelectorAll('tbody tr')].find(r => r.querySelector('th').textContent === 'EUR'); const cell = row.children[head.indexOf('JPY')]; return { rows: t.querySelectorAll('tbody tr').length, btns: t.querySelectorAll('td button').length, eurjpy: Number(cell.querySelector('.rate').textContent) }; })()`);
  // parseFloat: når markedet er åbent, står der en live-prik efter kursen
  const scanEurJpy = parseFloat(await evalJs(`[...document.querySelectorAll('#sec-scan tbody tr')].find(r => r.textContent.startsWith('EURJPY')).children[1].textContent`));
  if (fx.rows !== 8 || fx.btns !== 56) throw new Error(`FXC har ${fx.rows} rækker og ${fx.btns} felter, forventede 8 og 56`);
  if (!(Math.abs(fx.eurjpy - scanEurJpy) < 0.02)) throw new Error(`FXC EUR/JPY ${fx.eurjpy} matcher ikke scannerens ${scanEurJpy}`);
  await shot("e2e-10-fxc.png");
  await evalJs(`[...document.querySelectorAll('.modal .seg button')].find(b => b.textContent === '1M').click(); true`);
  await evalJs(`[...document.querySelectorAll('.modal .seg button')].find(b => b.textContent === 'Ranked').click(); true`);
  await waitFor(`document.querySelectorAll('.modal .scr-vec polygon.dw-arrow').length === 8`, "WCRS viser 8 valutaer");
  await sleep(250);
  await shot("e2e-11-wcrs.png");
  await esc();
  ok("FXC og WCRS", `8 × 8 matrix · EUR/JPY ${fx.eurjpy} = scanner ${scanEurJpy}`);

  await openFn("corr", "CORR · correlation matrix");
  const cc = await evalJs(`document.querySelectorAll('.corr-grid .cc').length`);
  if (cc !== 400) throw new Error(`CORR har ${cc} felter, forventede 400`);
  await shot("e2e-12-corr.png");
  await esc();

  await evalJs(`(() => { window.__csv = null; const orig = URL.createObjectURL; URL.createObjectURL = (b) => { b.text().then(t => { window.__csv = t; }); return orig.call(URL, b); }; return true; })()`);
  await openFn("eurusd hp", "HP · price history · EURUSD");
  const hpRowsN = await evalJs(`document.querySelectorAll('.modal .scr-scroll tbody tr').length`);
  if (hpRowsN !== 63) throw new Error(`HP viser ${hpRowsN} dage, forventede 63`);
  await evalJs(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.includes('CSV')).click(); true`);
  await waitFor(`typeof window.__csv === 'string'`, "CSV dannes");
  const csv = await evalJs(`window.__csv`);
  const csvLines = csv.trim().split("\r\n");
  if (!csvLines[0].includes("Date;Open;High;Low;Close") || csvLines.length < 200) throw new Error(`HP-CSV ser forkert ud: ${csvLines[0]} (${csvLines.length} linjer)`);
  if (!/^\d{4}-\d{2}-\d{2};\d+,\d+;/.test(csvLines[1])) throw new Error(`HP-CSV bruger ikke komma som decimaltegn: ${csvLines[1]}`);
  await shot("e2e-13-hp.png");
  await esc();
  ok("CORR og HP", `400 felter · ${hpRowsN} dage · CSV ${csvLines.length - 1} rækker`);

  await openFn("btst", "BTST · the model's trades");
  const bt = await evalJs(`({ rows: document.querySelectorAll('.modal .scr-scroll tbody tr').length, stat: Number(document.querySelector('.modal .stat .v').textContent) })`);
  if (bt.rows !== bt.stat || bt.rows < 100) throw new Error(`BTST viser ${bt.rows} rækker, men statistikken siger ${bt.stat}`);
  await shot("e2e-14-btst.png");
  await evalJs(`(() => { const s = document.querySelector('.modal select[aria-label="Pair"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'EURUSD'); s.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  await waitFor(`document.querySelectorAll('.modal .scr-scroll tbody tr').length < ${bt.rows}`, "BTST filtrerer på par");
  const btEur = await evalJs(`document.querySelectorAll('.modal .scr-scroll tbody tr').length`);
  await esc();
  await openFn("port", "PORT · your result against the model");
  await shot("e2e-15-port.png");
  await esc();
  ok("BTST og PORT", `${bt.rows} modelhandler · EURUSD ${btEur}`);

  await openFn("eco", "ECO · economic calendar");
  const eco = await evalJs(`({ rows: document.querySelectorAll('.modal .tbl.eco tbody tr:not(.dayrow)').length, days: document.querySelectorAll('.modal .tbl.eco tr.dayrow').length })`);
  if (eco.rows < 5 || eco.days < 2) throw new Error(`ECO viser ${eco.rows} nøgletal over ${eco.days} dage`);
  await shot("e2e-16-eco.png");
  await esc();
  await evalJs(`document.getElementById('sec-mkt').scrollIntoView({ block: 'center' }); true`);
  await sleep(500);
  const mkt = await evalJs(`({ eco: document.querySelectorAll('#sec-mkt tbody tr').length, fns: document.querySelectorAll('.fnlist button').length, codes: [...document.querySelectorAll('.fnlist button')].map(b => b.textContent) })`);
  // Panelets faste koder (PANEL_FNS i screens.tsx) — tjek at de kendte koder er der, ikke et bestemt antal
  const PANEL_CODES = ["FXC", "WCRS", "ECO", "TOP", "TV", "IMAP", "EQS", "SECT", "MOV", "CORR", "HP", "BTST", "PORT", "PHASE", "BLP", "ALRT"];
  const missingFns = PANEL_CODES.filter((c) => !mkt.codes.some((t) => t.startsWith(c)));
  if (missingFns.length || mkt.fns !== PANEL_CODES.length) throw new Error(`funktionspanelet viser ${mkt.fns} koder; mangler: ${missingFns.join(", ") || "ingen"}`);
  await shot("e2e-17-marked.png");
  ok("ECO og funktionspanelet", `${eco.rows} nøgletal over ${eco.days} dage · panel ${mkt.eco} rækker · ${mkt.fns} funktioner`);

  // 6b) Nyheder (TOP) og live-TV (TV)
  await typeCmd("top");
  await waitFor(`document.querySelectorAll('#sec-news .news li').length >= 10`, "overskrifter hentes", 30000);
  await waitFor(`(() => { const r = document.getElementById('sec-news').getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight * 0.6; })()`, "TOP ruller til nyhedsboksen", 8000);
  await sleep(400);
  const nw = await evalJs(`(() => {
    const n = document.getElementById('sec-news').getBoundingClientRect(), t = document.getElementById('sec-tv').getBoundingClientRect();
    const links = [...document.querySelectorAll('#sec-news .news a')];
    return { n: links.length, nw: Math.round(n.width), tw: Math.round(t.width), sameRow: Math.abs(n.top - t.top) < 2, inView: n.top < innerHeight && n.bottom > 0,
      safe: links.every(a => a.href.startsWith('https://') && a.target === '_blank' && a.rel.includes('noopener')),
      srcs: [...new Set([...document.querySelectorAll('#sec-news .news .src')].map(x => x.textContent))].join(' ') };
  })()`);
  if (!nw.inView) throw new Error("TOP rullede ikke til nyhedsboksen");
  if (!nw.sameRow || !(nw.nw > nw.tw * 1.2)) throw new Error(`nyheder (${nw.nw}px) og TV (${nw.tw}px) står ikke side om side i forholdet 7:5`);
  if (!nw.safe) throw new Error("et nyhedslink er ikke https eller åbner ikke i ny fane med noopener");
  await shot("e2e-17b-nyheder.png");
  await evalJs(`[...document.querySelectorAll('#sec-news .news-bar button')].find(b => b.textContent === 'BBG').click(); true`);
  await waitFor(`(() => { const s = [...document.querySelectorAll('#sec-news .news .src')].map(x => x.textContent); return s.length > 0 && s.every(x => x === 'BBG'); })()`, "filter på Bloomberg");
  const bbgN = await evalJs(`document.querySelectorAll('#sec-news .news li').length`);
  await evalJs(`[...document.querySelectorAll('#sec-news .news-bar button')].find(b => b.textContent === 'All').click(); true`);
  ok("nyheder: overskrifter, kilder og filter", `${nw.n} overskrifter · kilder ${nw.srcs} · Bloomberg ${bbgN}`);

  if (await evalJs(`!!document.querySelector('#sec-tv iframe')`)) throw new Error("TV-afspilleren hentes, før der er trykket start");
  await evalJs(`(() => { const i = document.querySelector('#sec-tv .tv-custom input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i, 'https://example.com/watch?v=dQw4w9WgXcQ'); i.dispatchEvent(new Event('input',{bubbles:true})); i.form.requestSubmit(); return true; })()`);
  await waitFor(`__text('#sec-tv').includes('That does not look like a YouTube link')`, "fremmed link afvises");
  if (await evalJs(`!!document.querySelector('#sec-tv iframe')`)) throw new Error("et fremmed link blev indlejret");
  await evalJs(`[...document.querySelectorAll('#sec-tv button')].find(b => b.textContent.trim().startsWith('Start ')).click(); true`);
  await waitFor(`!!document.querySelector('#sec-tv iframe')`, "TV starter");
  const tvSrc = await evalJs(`document.querySelector('#sec-tv iframe').src`);
  if (!tvSrc.startsWith("https://www.youtube-nocookie.com/embed/live_stream?channel=UCIALMKvObZNtJ6AmdCLP7Lg&")) throw new Error("TV peger ikke på Bloombergs livekanal: " + tvSrc);
  await sleep(2500);
  await shot("e2e-17c-tv.png");
  await evalJs(`[...document.querySelectorAll('#sec-tv button')].find(b => b.textContent.trim() === 'Stop').click(); true`);
  await waitFor(`!document.querySelector('#sec-tv iframe')`, "TV stopper");
  ok("live-TV: start, stop og kun YouTube-links", "Bloomberg TV via youtube-nocookie");

  // 6c) Launchpad (BLP): egne skærmbilleder, skillelinjer, valg af bokse, nyt vindue
  await evalJs(`window.scrollTo(0, 0); true`);
  await typeCmd("blp 1");
  await waitFor(`document.querySelectorAll('.pad .tile').length === 4 && document.querySelectorAll('.pad .tile .tg-draw svg').length >= 4`, "skærmbillede 1 med fire charts");
  await sleep(900);
  const pad1 = await evalJs(`(() => { const tiles = [...document.querySelectorAll('.pad .tile')]; return { url: location.pathname + location.search, title: document.title,
    tabs: tiles.map(t => Math.round(t.querySelector('.pa-tabs')?.getBoundingClientRect().height ?? 0)), on: tiles.map(t => t.querySelector('.tab.on')?.textContent.trim().slice(0, 6)),
    h: tiles.map(t => Math.round(t.querySelector('.tg-draw')?.getBoundingClientRect().height ?? 0)), noScroll: document.documentElement.scrollHeight <= innerHeight + 1 }; })()`);
  if (pad1.url !== "/?ws=1") throw new Error("adressen følger ikke skærmbilledet: " + pad1.url);
  if (pad1.tabs.some((h) => h < 12)) throw new Error("par-fanerne er klemt væk i chart-felterne: " + pad1.tabs.join(","));
  if (pad1.h.some((h) => h < 110)) throw new Error("et chart-felt er for lavt: " + pad1.h.join(","));
  if (new Set(pad1.on).size !== 4) throw new Error("de fire charts viser ikke fire forskellige par: " + pad1.on.join(","));
  if (!pad1.noScroll) throw new Error("Launchpad fylder mere end vinduet");
  await shot("e2e-17d-pad1.png");
  // Træk den lodrette skillelinje 200 px mod højre
  const colsOf = () => evalJs(`[...document.querySelectorAll('.pad .tile')].slice(0, 2).map(t => Math.round(t.getBoundingClientRect().width))`);
  const w0 = await colsOf();
  const sp = await evalJs(`(() => { const r = document.querySelector('.pad .split.col').getBoundingClientRect(); const t = document.querySelector('.pad .tile').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 3, gap: Math.round(r.left + r.width / 2 - t.right) }; })()`);
  if (Math.abs(sp.gap) > 2) throw new Error(`skillelinjen ligger ikke på hårstregen mellem felterne (${sp.gap}px fra feltets kant)`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: sp.x, y: sp.y, button: "none" });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: sp.x, y: sp.y, button: "left", buttons: 1, clickCount: 1 });
  for (let k = 1; k <= 10; k++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: sp.x + k * 20, y: sp.y, button: "left", buttons: 1 });
  const wDrag = await colsOf();
  if (await evalJs(`!!localStorage.getItem('qs_pad_1')`)) throw new Error("layoutet gemmes for hvert museryk i stedet for, når musen slippes");
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: sp.x + 200, y: sp.y, button: "left", buttons: 0, clickCount: 1 });
  await waitFor(`!!localStorage.getItem('qs_pad_1')`, "layoutet gemmes, når musen slippes");
  const w1 = await colsOf();
  if (!(Math.abs(w1[0] - w0[0] - 200) <= 3 && Math.abs(w0[1] - w1[1] - 200) <= 3)) throw new Error(`træk på 200 px gav ${w0.join("/")} → ${w1.join("/")}`);
  if (Math.abs(wDrag[0] - w1[0]) > 3) throw new Error("felterne fulgte ikke musen under trækket");
  // Tastatur: pil til venstre flytter skillelinjen 2 %
  await evalJs(`document.querySelector('.pad .split.col').focus(); true`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
  await sleep(200);
  const w2 = await colsOf();
  if (!(w2[0] < w1[0] - 10)) throw new Error(`piletasten flyttede ikke skillelinjen: ${w1[0]} → ${w2[0]}`);
  // Genindlæs: skærmbilledet og størrelserne huskes
  await send("Page.reload");
  await sleep(500);
  await waitFor(`document.readyState === 'complete' && document.querySelectorAll('.pad .tile').length === 4`, "skærmbillede 1 åbner direkte efter genindlæsning", 60000);
  await evalJs(HELPERS);
  await sleep(600);
  const w3 = await colsOf();
  if (Math.abs(w3[0] - w2[0]) > 2) throw new Error(`størrelserne blev ikke husket efter genindlæsning: ${w2.join("/")} → ${w3.join("/")}`);
  ok("Launchpad: fire charts, træk i skillelinje, huskes efter genindlæsning", `${w0.join("/")} → ${w1.join("/")} px · faner ${pad1.on.join(" ")}`);

  // Flere felter, valg af boks og par, kompakt, nyt vindue, nulstil
  await evalJs(`document.querySelector('.padbar button[aria-label="More columns"]').click(); true`);
  await waitFor(`document.querySelectorAll('.pad .tile').length === 6`, "2 × 3 felter");
  await evalJs(`__btn('Choose panels').click(); true`);
  await waitFor(`document.querySelectorAll('.pad .tile-edit').length === 6`, "redigering viser en vælger i hvert felt");
  const setSel = (label, value) => evalJs(`(() => { const s = document.querySelector('.pad select[aria-label=${JSON.stringify(label)}]'); if (!s) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  await setSel("Panel in field 3", "news");
  await setSel("Panel in field 6", "tv");
  await setSel("Pair in field 1", "GBPJPY");
  await waitFor(`!!document.querySelectorAll('.pad .tile')[2].querySelector('.news-bar') && !!document.querySelectorAll('.pad .tile')[5].querySelector('.tv-box') && (document.querySelectorAll('.pad .tile')[0].querySelector('.tab.on')?.textContent ?? '').includes('GBPJPY')`, "felterne skifter boks og par");
  await evalJs(`__btn('Done').click(); true`);
  await waitFor(`document.querySelectorAll('.pad .tile-edit').length === 0`, "redigering afsluttes");
  // Et klik på en par-fane i et chart-felt skifter kun det felt
  await evalJs(`[...document.querySelectorAll('.pad .tile')[1].querySelectorAll('.tab')].find(b => b.textContent.includes('AUDUSD')).click(); true`);
  await waitFor(`(document.querySelectorAll('.pad .tile')[1].querySelector('.tab.on')?.textContent ?? '').includes('AUDUSD')`, "par-fane skifter feltets par");
  if (!(await evalJs(`(document.querySelectorAll('.pad .tile')[0].querySelector('.tab.on')?.textContent ?? '').includes('GBPJPY')`))) throw new Error("et klik i ét chart-felt ændrede et andet felt");
  await waitFor(`document.querySelectorAll('.pad .tile')[2].querySelectorAll('.news li').length >= 10`, "nyheder i et felt", 30000);
  await sleep(500);
  await shot("e2e-17e-pad-blandet.png");
  if (!(await evalJs(`!!document.querySelector('.facts')`))) throw new Error("kontoens tal mangler øverst på skærmbilledet");
  await evalJs(`__btn('Compact').click(); true`);
  await waitFor(`!!document.querySelector('.own.compact') && !document.querySelector('.facts')`, "Compact skjuler kontoens tal");
  await evalJs(`__btn('Compact').click(); true`);
  await waitFor(`!document.querySelector('.own.compact') && !!document.querySelector('.facts')`, "kontoens tal er tilbage");
  await evalJs(`window.__open = null; window.open = (...a) => { window.__open = a; return {}; }; true`);
  await evalJs(`__btn('New window').click(); true`);
  const opened = await evalJs(`window.__open`);
  if (!opened || opened[0] !== "/?ws=1" || !String(opened[2]).includes("popup")) throw new Error("New window åbner ikke skærmbilledet som eget vindue: " + JSON.stringify(opened));
  await evalJs(`window.__fs = 0; document.documentElement.requestFullscreen = () => { window.__fs++; return Promise.resolve(); }; true`);
  await evalJs(`__btn('Full screen').click(); true`);
  if ((await evalJs(`window.__fs`)) !== 1) throw new Error("Full screen beder ikke browseren om fuld skærm");
  await evalJs(`__btn('Reset').click(); true`);
  await waitFor(`document.querySelectorAll('.pad .tile').length === 4 && document.querySelectorAll('.pad .tile .pa-tabs').length === 4`, "nulstil giver startopsætningen");
  const w4 = await colsOf();
  if (Math.abs(w4[0] - w4[1]) > 2) throw new Error("nulstil udlignede ikke felterne: " + w4.join("/"));
  // Skærmbillede 3 (marked og nyheder) åbnes direkte fra adressen, som et nyt vindue gør
  await send("Page.navigate", { url: new URL("/?ws=3", URL_APP).href });
  await sleep(500);
  await waitFor(`document.readyState === 'complete' && document.querySelectorAll('.pad .tile').length === 6`, "skærmbillede 3 åbner fra adressen", 60000);
  await evalJs(HELPERS);
  await waitFor(`document.querySelectorAll('.pad .news li').length >= 10 && !!document.querySelector('.pad table.fx')`, "skærmbillede 3 viser nyheder og krydskurser", 30000);
  const pad3 = await evalJs(`({ compact: !!document.querySelector('.own.compact'), title: document.title, tv: !!document.querySelector('.pad .tv-box'), noScroll: document.documentElement.scrollHeight <= innerHeight + 1 })`);
  if (!pad3.compact || !pad3.tv || !pad3.noScroll || pad3.title !== "Pullback Terminal · Screen 3") throw new Error("skærmbillede 3 er ikke som forventet: " + JSON.stringify(pad3));
  await sleep(500);
  await shot("e2e-17f-pad3.png");
  // Telefonbredde: felterne stables i fuld bredde, og siden ruller i stedet for at klemme dem
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(800);
  const phone = await evalJs(`(() => { const t = [...document.querySelectorAll('.pad .tile')].map(x => x.getBoundingClientRect()); return { minW: Math.round(Math.min(...t.map(r => r.width))), minH: Math.round(Math.min(...t.map(r => r.height))), stacked: t.every((r, i) => i === 0 || r.top >= t[i - 1].bottom - 1), scrolls: document.documentElement.scrollHeight > innerHeight * 2, wide: document.documentElement.scrollWidth <= innerWidth + 1, splits: [...document.querySelectorAll('.pad .split')].filter(x => getComputedStyle(x).display !== 'none').length }; })()`);
  await shot("e2e-17g-pad3-telefon.png");
  await send("Emulation.clearDeviceMetricsOverride");
  await sleep(500);
  if (!(phone.minW >= 360 && phone.minH >= 320 && phone.stacked && phone.scrolls && phone.wide && phone.splits === 0)) throw new Error("Launchpad på telefonbredde: " + JSON.stringify(phone));
  await evalJs(`[...document.querySelectorAll('.padbar button')].find(b => b.textContent.trim() === 'Standard').click(); true`);
  await waitFor(`!document.querySelector('.pad') && !!document.getElementById('sec-scan') && location.pathname + location.search === '/'`, "tilbage til standardvisningen");
  await evalJs(`['qs_pad_1','qs_pad_2','qs_pad_3','qs_pad_4'].forEach(k => localStorage.removeItem(k)); true`);
  ok("Launchpad: vælg bokse og par, kompakt, nyt vindue, nulstil, direkte adresse", `${pad3.title} · 6 felter`);

  // 7) ALRT: skærmen åbner, og service workeren viser en besked, når der kommer et push
  await evalJs(`window.scrollTo(0, 0); true`);
  await openFn("alrt", "ALRT · notifications");
  await waitFor(`!!document.querySelector('.alrt .scr-msg')`, "ALRT viser en forhåndsvisning");
  const alrtPreview = await evalJs(`document.querySelector('.alrt .scr-msg').textContent`);
  await shot("e2e-18-alrt.png");
  await esc();
  await send("Browser.grantPermissions", { origin: new URL(URL_APP).origin, permissions: ["notifications"] }).catch(() => {});
  await send("ServiceWorker.enable");
  await evalJs(`navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready).then(() => true)`);
  await waitFor(`navigator.serviceWorker.getRegistration('/').then(r => !!(r && r.active && r.active.state === 'activated'))`, "service worker aktiv", 20000);
  const reg = swRegs.filter((r) => !r.isDeleted && r.scopeURL.startsWith(new URL(URL_APP).origin)).pop();
  if (!reg) throw new Error("fandt ikke service workerens registrering");
  const payload = { title: "FTMO-QS · 1 action", body: "Buy EURUSD · 0.05 lots · stop 1.08500", tag: "e2e", url: "/" };
  await send("ServiceWorker.deliverPushMessage", { origin: new URL(URL_APP).origin, registrationId: reg.registrationId, data: JSON.stringify(payload) });
  await waitFor(`navigator.serviceWorker.getRegistration('/').then(r => r.getNotifications()).then(n => n.length > 0)`, "besked vises efter push", 15000);
  const shown = await evalJs(`navigator.serviceWorker.getRegistration('/').then(r => r.getNotifications()).then(n => n.map(x => ({ title: x.title, body: x.body, tag: x.tag, url: x.data && x.data.url })))`);
  if (shown[0].title !== payload.title || shown[0].body !== payload.body || shown[0].url !== "/") throw new Error("beskeden blev ikke vist som sendt: " + JSON.stringify(shown));
  // Et ondsindet link i beskeden må ikke kunne føre væk fra terminalen
  await send("ServiceWorker.deliverPushMessage", { origin: new URL(URL_APP).origin, registrationId: reg.registrationId, data: JSON.stringify({ title: "x", body: "y", tag: "e2e2", url: "https://example.com/" }) });
  await waitFor(`navigator.serviceWorker.getRegistration('/').then(r => r.getNotifications()).then(n => n.some(x => x.tag === 'e2e2'))`, "anden besked", 15000);
  const evil = await evalJs(`navigator.serviceWorker.getRegistration('/').then(r => r.getNotifications()).then(n => n.find(x => x.tag === 'e2e2').data.url)`);
  if (evil !== "/") throw new Error("service workeren accepterede et eksternt link: " + evil);
  await evalJs(`navigator.serviceWorker.getRegistration('/').then(async r => { (await r.getNotifications()).forEach(n => n.close()); await r.unregister(); return true; })`);
  ok("ALRT: service worker viser beskeden", `${shown[0].title} · forhåndsvisning: ${alrtPreview.slice(0, 60)}`);

  // 7b) Quants FX-skærme (kun info): FWD, PASS (+ Kelly), VOL og usikkerhed i BTST (F5)
  await openFn("FWD", "FWD · does the model still work?");
  await waitFor(`!!document.querySelector('.modal .st-fwd .sa-stats > div') && !!document.querySelector('.modal .st-fwd-exec')`, "FWD viser monitor og konto-panel");
  const fwdStatus = await evalJs(`document.querySelector('.modal .st-fwd .sa-stats dd b').textContent`);
  await shot("e2e-18b-fwd.png");
  await esc();
  await openFn("KELLY", "PASS · chance to pass");
  await waitFor(`!!document.querySelector('.modal .st-kelly')`, "Kelly-referencen vises straks");
  await evalJs(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === 'Calculate').click(); true`);
  await waitFor(`document.querySelectorAll('.modal .st-pass-sens .sa-stats > div').length >= 3`, "pass-følsomheden beregnes", 60000);
  const passTxt = await evalJs(`[...document.querySelectorAll('.modal .st-pass-sens .sa-stats dd b')].map(b => b.textContent).join(' / ')`);
  await shot("e2e-18c-pass.png");
  await esc();
  await openFn("VOL", "VOL · volatility per pair");
  await waitFor(`!!document.querySelector('.modal .qs-vol') || !!document.querySelector('.modal [role=alert]')`, "VOL svarer", 30000);
  if (!(await evalJs(`!!document.querySelector('.modal .qs-vol')`))) throw new Error("VOL: " + (await evalJs(`document.querySelector('.modal [role=alert]').innerText`)));
  const volRows = await evalJs(`document.querySelectorAll('.modal .qs-vol tbody tr').length`);
  await shot("e2e-18d-vol.png");
  await esc();
  await openFn("BTST", "BTST · the model's trades");
  await waitFor(`document.querySelectorAll('.modal .stat .unc').length >= 3`, "BTST viser intervaller ved Won, Average R og Profit factor");
  const btUnc = await evalJs(`[...document.querySelectorAll('.modal .stat')].slice(1, 4).map(s => s.innerText.replace(/\s+/g, ' ')).join(' | ')`);
  await esc();
  if (!(await evalJs(`!![...document.querySelectorAll('#sec-mc button')].find(b => b.textContent.includes('Sensitivity'))`))) throw new Error("Monte Carlo-panelet mangler linket til PASS");
  ok("FWD, PASS/KELLY, VOL og intervaller i BTST", `FWD ${fwdStatus} · P(pass) ${passTxt} · VOL ${volRows} par · ${btUnc}`);

  // 8) Skriv hvor som helst: kommandolinjen får fokus og forslag uden klik; Esc rydder; genveje og Cmd+tast stjæles ikke
  const key = async (k, modifiers = 0) => {
    const vk = { Escape: 27, Enter: 13 }[k] ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k === "Enter" ? "Enter" : undefined, text: modifiers ? undefined : k === "Enter" ? "\r" : k.length === 1 ? k : undefined, modifiers, windowsVirtualKeyCode: vk });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, modifiers, windowsVirtualKeyCode: vk });
  };
  const CMD = `document.querySelector('.cmd input')`;
  await evalJs(`window.scrollTo(0, 0); document.activeElement?.blur(); true`);
  for (const ch of "fx") await key(ch);
  await waitFor(`document.activeElement === ${CMD} && ${CMD}.value === 'fx' && document.querySelectorAll('#cmd-sug li').length > 0`, "skriv hvor som helst: fokus, begge tegn og forslag");
  await key("Escape");
  await waitFor(`document.activeElement !== ${CMD} && ${CMD}.value === ''`, "Esc rydder og slipper linjen");
  await key("c", 4); // Cmd+C
  await sleep(150);
  if (await evalJs(`document.activeElement === ${CMD} || ${CMD}.value !== ''`)) throw new Error("Cmd+C blev fanget af kommandolinjen");
  await key("?"); // eksisterende genvej: hjælp
  await waitFor(`!!document.querySelector('.modal')`, "?-genvejen åbner stadig hjælpen");
  await key("x");
  await sleep(150);
  if (await evalJs(`${CMD}.value !== ''`)) throw new Error("tastetryk blev fanget, mens en dialog var åben");
  await esc();
  ok("skriv hvor som helst: fokus + forslag uden klik, Esc, Cmd+C og ?-genvej urørt");

  // 9) Aktiesiden: AKT åbner /aktier (separat fra FX), visningerne, en aktie med Quants analyser, favoritter og tilbage
  for (const ch of "akt") await key(ch);
  await key("Enter");
  await waitFor(`location.pathname === '/aktier' && (document.querySelector('.tb-menu [aria-current]')?.textContent ?? '').includes('Stocks')`, "AKT åbner /aktier", 30000);
  await evalJs(HELPERS);
  await waitFor(`!!document.querySelector('.eq-map, .eq-cell') || __text('#st-main').includes('No data')`, "varmekortet (eller tom-tilstand) vises", 60000);
  const eqHasData = await evalJs(`!!document.querySelector('.eq-cell')`);
  await shot("e2e-19-aktier-imap.png");
  if (eqHasData) {
    for (const [code, sel] of [["Screener", "th"], ["Sectors", "td"], ["Movers", "button"]]) {
      await evalJs(`[...document.querySelectorAll('.parts .part')].find(b => b.textContent.trim() === ${JSON.stringify(code)}).click(); true`);
      await waitFor(`__text('#st-main .panel-h').includes(${JSON.stringify(code)}) && document.querySelectorAll('#st-main .panel-b ${sel}').length > 0`, `${code}-visningen`);
    }
    // Enter vælger øverste forslag: "msf" er ingen kode, så MSFT køres
    for (const ch of "msf") await key(ch);
    await key("Enter");
    await waitFor(`location.search === '?s=MSFT' && __text('#st-main .panel-h').includes('MSFT')`, "Enter vælger øverste forslag (MSFT)");
    await waitFor(`document.querySelectorAll('#st-ana .st-a').length >= 5 && !document.querySelector('#st-ana .st-spin')`, "Quants analysepaneler for MSFT", 60000);
    const ana = await evalJs(`[...document.querySelectorAll('#st-ana .st-a')].map(p => p.querySelector('.t').textContent)`);
    await shot("e2e-20-aktier-des.png");
    ok("aktiesiden: AKT, IMAP/EQS/SECT/MOV, Enter → øverste forslag, DES med analyser", `${ana.length} paneler: ${ana.slice(0, 3).join(", ")} …`);

    // Favoritter: tilføj et symbol, der ikke er på listen, og fjern det igen (rører kun rækken eq_fav:owner)
    await waitFor(`!document.querySelector('#st-watch .st-spin')`, "favoritter indlæst");
    const favState = await evalJs(`({ have: [...document.querySelectorAll('#st-watch .st-watch b')].map(b => b.textContent), count: parseInt(__text('#st-watch .panel-h .m'), 10) })`);
    if (favState.count < 20) {
      const pick = ["KO", "PEP", "WMT", "COST", "DIS", "V", "MA", "HD"].find((x) => !favState.have.includes(x));
      const existed = await favRow("GET");
      favCleanup = { pick, existed };
      await evalJs(`(() => { const i = document.querySelector('.st-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i, ${JSON.stringify(pick)}); i.dispatchEvent(new Event('input',{bubbles:true})); return 1 })()`);
      await waitFor(`document.querySelector('.st-hits li b')?.textContent === ${JSON.stringify(pick)}`, "søgning i universet");
      await evalJs(`document.querySelector('.st-search form').requestSubmit(); true`);
      await waitFor(`[...document.querySelectorAll('#st-watch .st-watch b')].some(b => b.textContent === ${JSON.stringify(pick)})`, `${pick} tilføjet`);
      await evalJs(`[...document.querySelectorAll('.st-x')].find(b => b.getAttribute('aria-label') === 'Remove ' + ${JSON.stringify(pick)}).click(); true`);
      await waitFor(`![...document.querySelectorAll('#st-watch .st-watch b')].some(b => b.textContent === ${JSON.stringify(pick)})`, `${pick} fjernet`);
      // SPY er låst
      if (await evalJs(`!!document.querySelector('.st-x[aria-label="Remove SPY"]')`)) throw new Error("SPY kan fjernes");
      ok("favoritter: søg, tilføj og fjern (SPY låst)", pick);
    } else {
      ok("favoritter: listen er fuld (20) — tilføj/fjern sprunget over for ikke at røre brugerens liste");
    }
  } else {
    ok("aktiesiden: ingen aktiedata endnu — kun tom-tilstanden er tjekket");
  }
  await evalJs(`[...document.querySelectorAll('.tb-menu .tb-s')].find(a => a.textContent.includes('Terminal')).click(); true`);
  await waitFor(`location.pathname === '/' && (!!document.querySelector('.tg-list') || !!document.querySelector('#sec-scan'))`, "fanen fører tilbage til FX", 60000);
  await evalJs(HELPERS);
  ok("fanerne skifter mellem FX-terminalen og aktiesiden");

  // 10) Løkkevagt: en åben fane må ikke genindlæse sig selv eller hente igen og igen (det ville ramme databasen fra hver fane).
  // Dev-tilstand monterer effekter to gange, derfor tillades 2 kald pr. rute; produktion laver 1.
  await send("Network.enable");
  for (const [path, maxApi] of [["/aktier?s=AAPL", 6], ["/", 6]]) {
    netLog = { loads: [], api: [] };
    await send("Page.navigate", { url: new URL(path, URL_APP).href });
    await sleep(15000);
    const { loads, api } = netLog;
    netLog = null;
    const apiCalls = api.filter((p) => p.startsWith("/api/"));
    const byRoute = apiCalls.reduce((m, p) => ((m[p] = (m[p] ?? 0) + 1), m), {});
    if (loads.length !== 1) throw new Error(`${path}: ${loads.length} sideindlæsninger på 15 s (forventet 1)`);
    if (apiCalls.length > maxApi || Object.values(byRoute).some((n) => n > 2)) throw new Error(`${path}: for mange API-kald på 15 s: ${JSON.stringify(byRoute)}`);
    ok(`løkkevagt ${path}: 1 sideindlæsning og ${apiCalls.length} API-kald på 15 s`, JSON.stringify(byRoute));
  }
  await send("Network.disable");
  await evalJs(HELPERS);

  const real = errors.filter((e) => !/favicon|Download the React DevTools/.test(e));
  if (real.length) throw new Error(`fejl i browserkonsollen: ${real.slice(0, 3).join(" | ")}`);
  ok("ingen fejl i browserkonsollen");
  console.log(`\nALLE ${steps.length} TRIN BESTÅET`);
} catch (e) {
  console.error(`\n✘ FEJL: ${e.message}`);
  try {
    await shot("e2e-fejl.png");
  } catch {}
  process.exitCode = 1;
} finally {
  // Ryd op i favoritterne, også hvis testen fejlede midtvejs
  if (favCleanup) {
    try {
      await fetch(new URL(`/api/equity/watchlist?sym=${favCleanup.pick}`, URL_APP), { method: "DELETE" }).catch(() => {});
      if (!favCleanup.existed) await favRow("DELETE");
    } catch (e) {
      console.error(`✘ oprydning af ${FAV_ROW} fejlede: ${e.message}`);
      process.exitCode = 1;
    }
  }
  try {
    ws?.close();
  } catch {}
  chrome.kill();
  await sleep(300);
  rmSync(PROFILE, { recursive: true, force: true });
}
