// Laver svarene og teksterne til testen af Stocks, Crypto, My Edge og Token Usage ud fra den rigtige TypeScript. Kør fra repoets rod:
//   npx tsx apple/Tests/gen-desk.ts          (--check: fejl, hvis serverens form eller tekster er ændret siden sidst)
// Alt er opdigtede kurser og handler med fast seed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classifyInput } from "../../src/lib/crypto/tax";
import { parseSolanaTx, unread } from "../../src/lib/crypto/tax-solana";
import { buildEquitySnapshot } from "../../src/lib/equity/build";
import { EQ_UNIVERSE } from "../../src/lib/equity/universe";
import { pos52, relVol, vsSma200 } from "../../src/lib/equity/view";
import { analyzeStock, pcaPanel, type AnalysisPanel, type EquityBars } from "../../src/lib/quant/equity";
import { currentReport, personalReport, type CurrentTradeRow, type PersonalTrade } from "../../src/lib/quant/personal";
import { compact, isoWeek, usageView, type TokenUsage, type UsageDay } from "../../src/lib/tokens/usage";

let seed = 20261222;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const bell = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
const r = (x: number, d: number) => Number(x.toFixed(d));

function series(sym: string, n: number, clustered: boolean, split = false): EquityBars {
  const b: EquityBars = { sym, d: [], o: [], h: [], l: [], c: [], v: [] };
  let p = 150, vol = 0.012, t = Date.parse("2021-11-01");
  for (let i = 0; i < n; i++) {
    do t += 864e5; while ([0, 6].includes(new Date(t).getUTCDay()));
    const e = vol * bell();
    if (clustered) vol = Math.sqrt(4e-6 + 0.1 * e * e + 0.87 * vol * vol);
    const o = p;
    p *= Math.exp(0.0004 + e);
    if (split && i === n - 200) p /= 4;
    b.d.push(new Date(t).toISOString().slice(0, 10));
    b.o.push(r(split && i === n - 200 ? p : o, 2)); b.c.push(r(p, 2)); b.h.push(r(Math.max(b.o[i], p) * 1.004, 2)); b.l.push(r(Math.min(b.o[i], p) * 0.996, 2)); b.v.push(Math.round(4e7 * (0.7 + rnd())));
  }
  return b;
}

function trades(n: number): PersonalTrade[] {
  let t = Date.parse("2026-08-03T08:00:00Z");
  return Array.from({ length: n }, (_, i) => {
    t += (10 + rnd() * 50) * 3600_000;
    const buy = rnd() < 0.5, dir = buy ? 1 : -1, openPrice = r(1.07 + rnd() * 0.03, 5), stop = 0.0015 + rnd() * 0.001, rr = rnd() < 0.46 ? 0.6 + rnd() * 2.2 : -1;
    const closePrice = r(openPrice + dir * stop * rr, 5), volume = i % 11 === 5 ? 0.01 : 0.3, sec = Math.round((0.5 + rnd() * 20) * 3600);
    return {
      ticket: String(81_000_000 + i * 7), symbol: i % 3 ? "EURUSD" : "GBPUSD", side: buy ? "buy" : "sell", volume, openTime: new Date(t).toISOString(), closeTime: new Date(t + sec * 1000).toISOString(), openPrice, closePrice,
      sl: i % 9 === 4 ? null : i % 13 === 6 ? r(openPrice + dir * 0.0002, 5) : r(openPrice - dir * stop, 5), tp: null, swap: 0, commission: r(-volume * 5, 2), profit: r((closePrice - openPrice) * dir * volume * 100000, 2), pips: null, durationSec: sec, mae: null, mfe: null,
    };
  });
}

const texts = new Set<string>();
function panelTexts(p: AnalysisPanel) {
  texts.add(p.title);
  if (p.note) texts.add(p.note);
  for (const v of p.views) {
    if (v.kind === "stats") for (const x of v.rows) { texts.add(x.label); if (x.hint) texts.add(x.hint); }
    if (v.kind === "line") { v.series.forEach((s) => texts.add(s.name)); if (v.unit) texts.add(v.unit); }
    if (v.kind === "scatter") { texts.add(v.xLabel); texts.add(v.yLabel); }
  }
}
/** Faste tekster i kildekoden. For få træf betyder, at koden er skrevet om, og mønsteret skal rettes. */
function scan(file: string, pattern: RegExp, least: number) {
  const hits = [...readFileSync(join(__dirname, "..", "..", file), "utf8").matchAll(pattern)].map((m) => m[1]);
  if (hits.length < least) throw new Error(`${file}: fandt ${hits.length} af mindst ${least}`);
  hits.forEach((h) => texts.add(h));
}

const spy = series("SPY", 1300, true), aapl = series("AAPL", 1300, true);
const full = analyzeStock(aapl, spy, { adjusted: "splits" }).panels;
const analysis = { ok: true, sym: "AAPL", asof: aapl.d.at(-1), n: 1300, analyses: full };
for (const b of [aapl, series("CALM", 900, false), series("FLAT", 700, false), series("SPLIT", 700, true, true), series("NEW", 100, true), series("MID", 300, true)])
  for (const bench of [spy, null]) analyzeStock(b, bench, { adjusted: "splits" }).panels.forEach(panelTexts);
const structure = pcaPanel([aapl, series("MSFT", 1300, true), series("JPM", 1300, true)]);
[structure, pcaPanel([aapl])].forEach(panelTexts);
scan("src/lib/quant/equity/index.ts", /note: "([^"]+)"/g, 3);
for (const f of ["equity/snapshot", "equity/analysis", "equity/bars", "equity/watchlist", "crypto/rates", "crypto/sol-price"]) scan(`src/app/api/${f}/route.ts`, /error: "([^"]+)"/g, 1);
scan("src/app/api/crypto/solana/route.ts", /"((?:The )?Solana [^"]+)"/g, 2);
scan("src/app/api/personal/route.ts", /fail\("([^"]+ could not be loaded)"/g, 1);
scan("src/lib/crypto/tax-server.ts", /error: "([^"]+)"/g, 1);
scan("src/lib/crypto/tax-solana.ts", /"((?:Transaktionen|The transaction) [^"]+)"/g, 2);

const account = { size: 10000, phase: 1 as const, dailyLossPct: 5, maxLossPct: 10 };
const list = trades(44), report = personalReport(list, account);
for (const x of [report, personalReport(list.slice(0, 9), null), personalReport(list.slice(0, 20), account)]) { x.summary.notes.forEach((n) => texts.add(n)); if (x.pass?.note) texts.add(x.pass.note); }

const bars = Object.fromEntries(["AAPL", "MSFT", "JPM", "XOM"].map((s) => { const b = series(s, 320, true); return [s, b.d.map((d, i) => ({ d, o: b.o[i], h: b.h[i], l: b.l[i], c: b.c[i], v: b.v[i] }))]; }));
const snapshot = buildEquitySnapshot({ universe: EQ_UNIVERSE.filter((u) => ["AAPL", "MSFT", "JPM", "XOM", "NVDA"].includes(u.sym)), series: bars, nowMs: Date.UTC(2026, 11, 22), source: "Test" } as Parameters<typeof buildEquitySnapshot>[0]);
const derived = Object.fromEntries(snapshot.rows.map((x) => [x.sym, [relVol(x), vsSma200(x), pos52(x)]]));

const usage: TokenUsage = { v: 1, asOf: Date.UTC(2027, 0, 5, 23, 30), days: ["2026-12-16", "2026-12-17", "2026-12-20", "2026-12-28", "2027-01-01", "2027-01-05"].map((d) => [d, ...[2e5, 9e5, 9e6, 3e8, 900].map((x) => Math.round(x * rnd()))] as UsageDay) };
const periods = [true, false].map((c) => { const v = usageView(usage, c); return { total: v.total, days: v.days.map((p) => [p.from, p.tokens, p.prev]), weeks: v.weeks.map((p) => [p.from, p.tokens, p.prev, isoWeek(p.from)]) }; });
const row = `5:[["$","$L9",null,{"owner":true,"usage":${JSON.stringify(usage)}}]]\n`, cut = 90;
const push = (s: string) => `<script>self.__next_f.push([1,${JSON.stringify(s)}])</script>`;
// Som Next lægger data ud: stykkerne deles et tilfældigt sted midt i teksten
const page = `<!DOCTYPE html><html><body><main>1.2M</main><script>(self.__next_f=self.__next_f||[]).push([0])</script>${push("1:\"$Sreact.fragment\"\n")}${push(row.slice(0, cut))}${push(row.slice(cut))}</body></html>`;

const sol = "11111111111111111111111111111112", mint = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const inputs = [sol, mint, ` ${mint} `, mint.slice(1), mint + "1", "0x" + "ab".repeat(20), "abc", "", "word ".repeat(12).trim(), "5".repeat(88), "0OIl" + mint.slice(4), "1".repeat(32), "1".repeat(33)];
const addresses = inputs.map((text) => { const c = classifyInput(text); return { text, kind: c.kind === "evm" ? "bad" : c.kind }; });
const wallet = { ok: true, top: "x", next: null, entries: [unread("sig1", sol, Date.UTC(2026, 11, 20), 1), { id: "sol:2", t: Date.UTC(2026, 11, 21), ord: 2, addr: sol, ref: "sig2", src: "sol", kind: "swap", out: [{ a: "SOL", q: 1.5 }], in: [{ a: mint, q: 1234.5678 }], fees: [{ a: "SOL", q: 0.000005 }] }] };
void parseSolanaTx;

/** Nuværende konti som accounts/trades-tabellerne giver dem. Laves til sidst, så de andre filers tilfældige tal er de samme. */
function rows(account_id: string, n: number, open: number): CurrentTradeRow[] {
  let t = Date.parse("2026-11-02T08:00:00Z");
  return Array.from({ length: n + open }, (_, i) => {
    t += (6 + rnd() * 30) * 3600_000;
    const side = rnd() < 0.5 ? 1 : -1, entry_px = r(1.07 + rnd() * 0.03, 5), stop = 0.002 + rnd() * 0.002, risk_usd = r(50 + rnd() * 60, 2), rr = rnd() < 0.5 ? 0.5 + rnd() * 2 : -1, done = i < n, pnl = r(risk_usd * rr, 2);
    return {
      id: `${account_id}-${i + 1}`, account_id, symbol: i % 4 ? "EURUSD" : "GBPAUD", side, lots: i % 12 === 7 ? 0.01 : 0.25, entry_px, stop_px: i % 10 === 3 ? entry_px : r(entry_px - side * stop, 5), risk_usd: i % 10 === 3 ? 0 : risk_usd,
      opened_at: new Date(t).toISOString(), status: done ? "closed" : "open", exit_px: done ? r(entry_px + side * stop * rr, 5) : null, closed_at: done ? new Date(t + (1 + rnd() * 20) * 3600_000).toISOString() : null, pnl_usd: done ? pnl : null, r_mult: done && i % 10 !== 3 ? pnl / risk_usd : null,
    };
  });
}
const acct = (id: string, name: string, phase: string, acctSize: number, balance: number) => ({ id, name, settings: { phase, acctSize, balance } });
const current = { accounts: currentReport([acct("a", "Test 10k", "Verification", 10000, 10240.5), acct("b", "Test 25k", "Challenge", 25000, 24890), acct("c", "Test new", "Challenge", 10000, 10000)], [...rows("a", 45, 1), ...rows("b", 6, 0), ...rows("c", 0, 1)], report.trades) };
for (const a of current.accounts) a.summary.notes.forEach((n) => texts.add(n));

const out = {
  "desk-analysis.json": analysis,
  "desk-watchlist.json": { ok: true, items: [{ sym: "SPY", benchmark: true }, { sym: "AAPL" }, { sym: "MSFT" }], structure },
  "desk-snapshot.json": { body: { ok: true, snapshot }, derived },
  "desk-personal.json": { ok: true, account, importedAt: "2026-11-17T09:12:00.000Z", count: list.length, report, current },
  "desk-crypto.json": { rates: { ok: true, source: "Danmarks Nationalbank", asOf: Date.UTC(2026, 11, 22), rates: [["2026-12-18", 6.41], ["2026-12-21", 6.4243]] }, sol: { ok: true, source: "Coinbase SOL-USD", prices: { "2026-12-22": [[1797897600, 60.5], [1797897900, 60.2]], "2026-12-21": [[1797811200, 59.42], [1797811500, 59.37]] } }, wallet, addresses },
  "desk-tokens.json": { page, periods, compact: [0, 999, 1000, 999_499, 1_234_567, 412_345_678, 2_345_678_901].map((n) => [String(n), compact(n)]) },
  "desk-texts.json": [...texts].sort(),
};
let stale = false;
for (const [name, value] of Object.entries(out)) {
  const file = join(__dirname, "fixtures", name), json = JSON.stringify(value) + "\n";
  if (process.argv.includes("--check")) stale ||= !existsSync(file) || readFileSync(file, "utf8") !== json;
  else writeFileSync(file, json);
}
if (stale) { console.error("Serverens svar eller tekster er ændret. Kør: npx tsx apple/Tests/gen-desk.ts"); process.exit(1); }
if (!process.argv.includes("--check")) console.log(`${texts.size} tekster`);
