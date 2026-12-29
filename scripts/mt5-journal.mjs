// MT5 → journal: registrerer selv handler, som MT5 har åbnet og lukket. Bruges af mt5-watch.mjs, ingen pakker.
// To kilder: servicen FTMO-QS-Journal (positioner, lukninger og balance) og, indtil den kører, åbninger fra MT5's egen log.
// Læser kun MT5's filer og skriver kun i journalens database. Kan ikke sende, ændre eller lukke en ordre.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Terminalens 20 par (LIVE_SYMBOLS i src/lib/config.ts, testen holder dem ens) */
export const PAIRS = (
  "EURUSD GBPUSD USDJPY AUDUSD USDCAD USDCHF NZDUSD EURJPY GBPJPY EURGBP " +
  "EURCHF EURAUD EURCAD GBPCHF GBPAUD AUDNZD AUDJPY CADJPY CHFJPY NZDJPY"
).split(" ");
const EA_MAGIC = 20261208;
const REASONS = { sl: "Stop-loss", tp: "Take profit", so: "Stop out", expert: "Model-exit", manual: "Manuel" };

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r2 = (x) => Math.round(x * 100) / 100;
const iso = (sec) => new Date(sec * 1000).toISOString();

/** Fast id pr. MT5-position, så samme handel aldrig kan komme ind to gange */
export function tradeId(login, positionId) {
  const h = createHash("sha256").update(`ftmo-qs:mt5:${login}:${positionId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Signaldagen: den seneste New York-dag, der var lukket kl. 17, da handlen blev åbnet */
export function signalDate(sec) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(sec * 1000))
      .map((x) => [x.type, x.value]),
  );
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day - (+p.hour < 17 ? 1 : 0)));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Servicens fil. null = ugyldig eller en anden konto */
export function parseExport(text, login) {
  let e;
  try {
    e = JSON.parse(text);
  } catch {
    return null;
  }
  if (!e || e.v !== 1 || e.login !== login || !fin(e.at) || !fin(e.balance) || !Array.isArray(e.positions) || !Array.isArray(e.closed)) return null;
  const base = (p) => p && Number.isSafeInteger(p.id) && p.id > 0 && typeof p.symbol === "string" && (p.side === 1 || p.side === -1) && fin(p.lots) && p.lots > 0 && fin(p.entry) && p.entry > 0 && fin(p.openedAt);
  const done = (p) => base(p) && fin(p.exit) && p.exit > 0 && fin(p.closedAt) && fin(p.pnlUsd);
  // Kurs og gevinst findes først fra version 1.10 af servicen
  const live = (Array.isArray(e.live) ? e.live : []).filter((p) => p && Number.isSafeInteger(p.id) && fin(p.px) && p.px > 0 && fin(p.pnlUsd));
  return { at: e.at, balance: e.balance, positions: e.positions.filter(base), closed: e.closed.filter(done), live };
}

/**
 * EA'ens åbninger fra terminalens log (kun tekst). day = "20261224"; logtiden er Mac'ens egen tid.
 * En handel tælles kun med, når EA'ens egen linje med samme par, lots og stop findes. Den giver også risikoen.
 */
export function parseLogOpens(terminalLog, eaLog, day, login) {
  const out = [];
  let ask = null;
  for (const line of terminalLog.split(/\r?\n/)) {
    const t = /\t(\d\d):(\d\d):(\d\d)\.\d+\tTrades\t'(\d+)': (.*)$/.exec(line);
    if (!t || Number(t[4]) !== login) continue;
    const m = /^market (buy|sell) ([\d.]+) (\w+)(.*)$/.exec(t[5]);
    if (m) {
      // "close #…" er en lukning, ikke en ny handel
      const sl = /\bsl: ([\d.]+)/.exec(m[4]);
      if (/\bclose\b/.test(m[4])) ask = null;
      else if (sl) ask = { side: m[1], lots: m[2], symbol: m[3], sl: sl[1] };
      continue;
    }
    const d = /^deal #\d+ (buy|sell) ([\d.]+) (\w+) at ([\d.]+) done \(based on order #(\d+)\)/.exec(t[5]);
    if (!d || !ask || d[1] !== ask.side || d[2] !== ask.lots || d[3] !== ask.symbol) continue;
    const ea = new RegExp(`FTMO-QS ${ask.side.toUpperCase()} ${ask.symbol} lots ${ask.lots} entry [\\d.]+ SL ${ask.sl} .*?risk \\$([\\d.]+) \\[AUTO\\]`.replace(/(\d)\.(\d)/g, "$1\\.$2")).exec(eaLog);
    if (ea) {
      const at = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8), +t[1], +t[2], +t[3]);
      out.push({
        id: Number(d[5]), symbol: ask.symbol, side: ask.side === "buy" ? 1 : -1, lots: Number(ask.lots), entry: Number(d[4]),
        sl: Number(ask.sl), riskUsd: Number(ea[1]), openedAt: Math.floor(at.getTime() / 1000), magic: EA_MAGIC,
      });
    }
    ask = null;
  }
  return out;
}

/** MT5's egen kurs og gevinst pr. journalrække: { at: ms, rows: [{ id, px, pnl }] }. null = intet at sende */
export function liveQuotes(exp, known, login) {
  if (!exp?.live.length) return null;
  return { at: exp.at * 1000, rows: exp.live.map((p) => ({ id: known[p.id] ?? tradeId(login, p.id), px: p.px, pnl: r2(p.pnlUsd) })) };
}

/** Læser servicens fil og de kendte rækker og giver liveQuotes. Fejler aldrig: uden tal bruger siden sin egen kurs. */
export function readLive({ mt5, env, stateFile }) {
  const login = Number(env.MT5_LOGIN);
  if (!login) return null;
  return attempt(() => {
    const known = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")).known : {};
    return liveQuotes(parseExport(readFileSync(join(mt5, "MQL5/Files/FTMO-QS-journal.json"), "latin1"), login), known, login);
  }, null);
}

/** Har brugeren selv registreret handlen i appen? Så bruges den række i stedet for en ny. */
function findManual(p, trades, taken) {
  const from = (p.openedAt - 600) * 1000;
  const to = ((p.closedAt ?? Infinity) + 86400) * 1000;
  return trades.find((t) => {
    const at = Date.parse(t.opened_at);
    return !taken.has(t.id) && t.symbol === p.symbol && Number(t.side) === p.side && Math.abs(Number(t.lots) - p.lots) < 0.005 && Math.abs(Number(t.entry_px) / p.entry - 1) < 0.002 && at >= from && at <= to;
  });
}

/**
 * Hvad mangler i journalen? Ren funktion. known = { positionsid: række-id } fra tidligere kørsler:
 * en kendt handel, der ikke længere er i journalen, har brugeren slettet, og den kommer ikke igen.
 * done = { positionsid: true } for lukninger, der er gjort færdige.
 */
export function plan({ exp, logOpens = [], trades, known, done = {}, login, accountId, since }) {
  const seen = new Set();
  const all = [];
  for (const p of [...(exp?.closed ?? []), ...(exp?.positions ?? []), ...logOpens]) {
    if (seen.has(p.id) || p.openedAt < since || !PAIRS.includes(p.symbol)) continue;
    seen.add(p.id);
    all.push(p);
  }
  all.sort((a, b) => a.openedAt - b.openedAt);
  const byId = new Map(trades.map((t) => [t.id, t]));
  const taken = new Set([...Object.values(known), ...all.map((p) => tradeId(login, p.id))]);
  const ops = [];
  for (const p of all) {
    const isClosed = p.closedAt !== undefined;
    let row = byId.get(known[p.id] ?? tradeId(login, p.id));
    if (!row) {
      if (known[p.id]) continue;
      row = findManual(p, trades, taken);
      if (row) taken.add(row.id);
    }
    // Rækken findes, men er ikke husket (selv skrevet ind, eller et afbrudt job): husk den, så en sletning respekteres
    if (row && !known[p.id]) ops.push({ kind: "link", pos: p.id, id: row.id });
    // MT5 kan mangle kursen lige efter start. Loggen har så EA'ens egen risiko.
    const riskUsd = p.riskUsd ?? logOpens.find((o) => o.id === p.id)?.riskUsd;
    const risk = fin(riskUsd) ? r2(riskUsd) : 0;
    let id = row?.id;
    if (!row) {
      const sl = p.sl > 0 ? p.sl : null;
      // Uden stop eller risiko ville appen regne forkert på en åben handel. Den kommer med, når begge er kendt, eller den lukkes.
      if ((sl === null || risk <= 0) && !isClosed) continue;
      id = tradeId(login, p.id);
      ops.push({
        kind: "insert",
        pos: p.id,
        row: {
          id, account_id: accountId, symbol: p.symbol, side: p.side, lots: r2(p.lots), entry_px: p.entry, stop_px: sl ?? p.entry,
          risk_usd: risk, signal_date: p.magic === EA_MAGIC ? signalDate(p.openedAt) : null, opened_at: iso(p.openedAt), note: `MT5 #${p.id}`,
        },
      });
    }
    const label = `${p.symbol} ${p.side > 0 ? "long" : "short"} lukket`;
    // Brugeren lukkede selv handlen i appen: resultatet beholdes, men balancen skal stadig passe med MT5
    if (isClosed && row?.status === "closed" && !done[p.id]) ops.push({ kind: "settle", pos: p.id, id, closedAt: p.closedAt, label });
    if (isClosed && (!row || row.status === "open")) {
      const base = row ? Number(row.risk_usd) : risk;
      const pnl = r2(p.pnlUsd);
      ops.push({
        kind: "close", pos: p.id, id, closedAt: p.closedAt, label,
        patch: { status: "closed", exit_px: p.exit, pnl_usd: pnl, r_mult: base > 0 ? pnl / base : null, exit_reason: REASONS[p.reason] ?? "MT5", closed_at: iso(p.closedAt) },
      });
    }
  }
  return ops;
}

/** Udfører planen. db(method, sti, body, prefer) → rækker. save(state) kaldes efter hvert trin, så et afbrudt job kan fortsætte. */
export async function applyOps({ ops, exp, state, db, save, accountId, log = console.log }) {
  for (const o of ops) {
    if (o.kind === "insert") {
      await db("POST", "trades?on_conflict=id", o.row, "resolution=ignore-duplicates,return=minimal");
      log(`journal: ${o.row.symbol} registreret (MT5 #${o.pos})`);
    }
    if (o.kind === "close" || o.kind === "settle") {
      // Balancen huskes som skyldig før lukningen: stopper jobbet midt i det hele, bliver den rettet næste gang
      state.balanceDue = { after: Math.max(state.balanceDue?.after ?? 0, o.closedAt), label: o.label };
      save(state);
    }
    if (o.kind === "close") {
      await db("PATCH", `trades?id=eq.${o.id}&status=eq.open`, o.patch, "return=minimal");
      log(`journal: ${o.label} (MT5 #${o.pos})`);
    }
    state.known[o.pos] = o.id ?? o.row.id;
    if (o.closedAt) state.done = { ...state.done, [o.pos]: true };
    save(state);
  }
  // Balancen tages direkte fra MT5, men først når eksporten er nyere end lukningen
  const due = state.balanceDue;
  if (!due || !exp || exp.at < due.after + 5) return;
  const [acc] = await db("GET", `accounts?id=eq.${accountId}&select=settings,updated_at`);
  if (!acc) throw new Error("kontoen findes ikke");
  const balance = r2(exp.balance);
  if (Math.abs(Number(acc.settings.balance) - balance) > 0.004) {
    const done = await db(
      "PATCH",
      `accounts?id=eq.${accountId}&updated_at=eq.${encodeURIComponent(acc.updated_at)}`,
      { settings: { ...acc.settings, balance }, updated_at: new Date().toISOString() },
      "return=representation",
    );
    // Nogen gemte kontoen imens: prøv igen næste gang i stedet for at overskrive
    if (!done.length) return;
    await db("POST", "balance_history", { account_id: accountId, balance, reason: due.label }, "return=minimal");
    log("journal: balancen er opdateret fra MT5");
  }
  delete state.balanceDue;
  save(state);
}

const attempt = (f, other) => {
  try {
    return f();
  } catch {
    return other;
  }
};

/** Hele kørslen. env skal have MT5_LOGIN, MT5_ACCOUNT_ID og MT5_SYNC_FROM (ÅÅÅÅ-MM-DD); ellers er journalen slået fra. */
export async function syncJournal({ mt5, env, stateFile, dry }) {
  const login = Number(env.MT5_LOGIN);
  const accountId = env.MT5_ACCOUNT_ID;
  const since = Date.parse(env.MT5_SYNC_FROM ?? "") / 1000;
  if (!login || !accountId || !fin(since)) return console.log("journal: ikke sat op");
  const exp = parseExport(attempt(() => readFileSync(join(mt5, "MQL5/Files/FTMO-QS-journal.json"), "latin1"), ""), login);
  const utf16 = (f) => new TextDecoder("utf-16le").decode(readFileSync(f));
  const eaLog = attempt(() => readFileSync(join(mt5, "MQL5/Files/FTMO-QS.log"), "latin1"), "");
  const days = attempt(() => readdirSync(join(mt5, "logs")).filter((f) => /^\d{8}\.log$/.test(f)).sort().slice(-5), []);
  const logOpens = days.flatMap((f) => parseLogOpens(attempt(() => utf16(join(mt5, "logs", f)), ""), eaLog, f.slice(0, 8), login));

  const db = async (method, path, body, prefer) => {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
      method,
      headers: { apikey: env.SUPABASE_SECRET_KEY, authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, "content-type": "application/json", ...(prefer ? { prefer } : {}) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`journal: databasen svarede ${r.status}`);
    const text = await r.text();
    return text ? JSON.parse(text) : [];
  };
  // Kun en manglende fil er en ny start. En ødelagt fil stopper journalen, så slettede handler ikke kommer igen.
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { known: {} };
  const save = (s) => {
    writeFileSync(`${stateFile}.tmp`, JSON.stringify(s));
    renameSync(`${stateFile}.tmp`, stateFile);
  };
  const trades = await db("GET", `trades?account_id=eq.${accountId}&opened_at=gte.${iso(since)}&select=id,symbol,side,lots,entry_px,risk_usd,status,opened_at&order=opened_at.desc&limit=1000`);
  const ops = plan({ exp, logOpens, trades, known: state.known, done: state.done, login, accountId, since });
  if (dry) return console.log("journal:", exp ? "service" : "kun log", JSON.stringify(ops, null, 1));
  await applyOps({ ops, exp, state, db, save, accountId });
}
