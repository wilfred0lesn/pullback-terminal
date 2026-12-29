"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { buildReport, classifyInput, dkTime, EMPTY, fifoCsv, logCsv, mergeStates, readState, symbol, yearCsv, type Row, type TaxState } from "@/lib/crypto/tax";
import { syncAll } from "@/lib/crypto/tax-sync";
import { cls, day, dayYear, tone } from "@/lib/format";
import { Area, Pick, Tal } from "../timeluck/bits";

// ── Lager: kun i denne browser (localStorage). Ingen database. ──────────────
const KEY = "crypto-tax-v1";
let mem: TaxState | null = null;
const subs = new Set<() => void>();
function load(): TaxState {
  if (!mem) {
    try {
      mem = readState(window.localStorage.getItem(KEY) ?? "") ?? EMPTY;
    } catch {
      mem = EMPTY;
    }
  }
  return mem;
}
function subscribe(cb: () => void) {
  subs.add(cb);
  const other = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    mem = null;
    cb();
  };
  window.addEventListener("storage", other);
  return () => {
    subs.delete(cb);
    window.removeEventListener("storage", other);
  };
}
/** false: kunne ikke gemmes (fx fuldt lager). Ændringen gælder så kun, til siden lukkes. */
function save(s: TaxState): boolean {
  mem = s;
  subs.forEach((f) => f());
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

function download(name: string, body: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const kr = (x: number | null, d = 0) => (x === null ? "missing" : `${x < 0 ? "−" : ""}${Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })} DKK`);
/** Dansk tid, fx "20 Dec 2026 20:15" */
const when = (t: number) => `${dayYear(dkTime(t).slice(0, 10))} ${dkTime(t).slice(11, 16)}`;
/** I tabellen står året allerede i overskriften */
const shortWhen = (t: number) => `${day(dkTime(t).slice(0, 10), false)} ${dkTime(t).slice(11, 16)}`;
const short = (a: string) => `${a.slice(0, 5)}…${a.slice(-4)}`;

function what(r: Row): string {
  const e = r.e;
  if (!e) return "";
  if (e.kind === "perp") return `${e.side > 0 ? "Buy" : "Sell"} ${e.sz} ${e.coin} perp`;
  if (e.kind === "funding") return `Funding ${e.coin}`;
  const side = (l: { a: string; q: number }[]) => l.map((x) => `${x.q.toLocaleString("en-US", { maximumSignificantDigits: 6 })} ${symbol(x.a)}`).join(" + ");
  return e.kind === "swap" ? `${side(e.out)} → ${side(e.in)}` : side([...e.out, ...e.in]) || "Fee";
}
const TYPE: Record<string, string> = {
  SWAP: "Swap",
  PERP_OPEN: "Perp opened",
  PERP_CLOSE: "Perp closed",
  PERP_LIQUIDATION: "Liquidated",
};

interface Provider {
  connect(): Promise<{ publicKey: { toString(): string } }>;
}
interface EvmProvider {
  request(a: { method: string }): Promise<unknown>;
}

export function TaxPanel() {
  const s = useSyncExternalStore(subscribe, load, () => EMPTY);
  const [now, setNow] = useState(() => Date.now());
  const r = useMemo(() => buildReport(s, now), [s, now]);
  const [pickedYear, setYear] = useState<number | null>(null);
  const year = pickedYear ?? r.years[0];
  const [input, setInput] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const stop = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const sum = r.sum(year);
  const real = r.rows.filter((x) => TYPE[x.type]);
  const latest = real.filter((x) => x.year === year).slice(-12).reverse();

  const put = (next: TaxState) => {
    if (!save(next)) setMsg("The browser could not save the log (is its storage full?). Save a backup before you close the page.");
  };
  const addAddress = (raw: string) => {
    const c = classifyInput(raw);
    setInput("");
    if (c.kind === "secret") return setMsg("STOP: This looks like a seed phrase or a private key. It was NOT saved. Paste only your public address, and consider moving your money if you have shared it anywhere.");
    if (c.kind === "bad") return setMsg("This is not a valid address. Use a Solana address or a 0x address.");
    if (s.addrs.some((x) => x.a === c.address)) return setMsg("The address is already added.");
    put({ ...s, addrs: [...s.addrs, { a: c.address, k: c.kind }] });
    setMsg(c.kind === "sol" ? "Solana address added. Press Load trades." : "0x address added (perps on Hyperliquid). Press Load trades.");
  };
  const fromPhantom = async () => {
    const w = window as unknown as { phantom?: { solana?: Provider; ethereum?: EvmProvider } };
    if (!w.phantom?.solana) return setMsg("Phantom was not found in this browser. Copy the address from Phantom and paste it instead.");
    try {
      addAddress((await w.phantom.solana.connect()).publicKey.toString());
      const evm = (await w.phantom.ethereum?.request({ method: "eth_requestAccounts" }).catch(() => null)) as string[] | null;
      if (evm?.[0]) addAddress(evm[0]);
    } catch {
      setMsg("Phantom refused the connection.");
    }
  };
  const remove = (a: string) => {
    if (!window.confirm(`Remove ${short(a)} and all its trades from the log?`)) return;
    put({ ...s, addrs: s.addrs.filter((x) => x.a !== a), entries: s.entries.filter((e) => e.addr !== a), scans: Object.fromEntries(Object.entries(s.scans).filter(([k]) => k !== a)), cut: s.cut.filter((x) => x !== a) });
  };
  const sync = async () => {
    if (busy) return stop.current?.abort();
    const ac = new AbortController();
    stop.current = ac;
    setMsg("");
    setBusy("Starting");
    try {
      await syncAll(load(), { step: setBusy, save: put, signal: ac.signal });
      setNow(Date.now());
    } catch (e) {
      setMsg(ac.signal.aborted ? "Stopped. What was loaded is saved, and it continues from there next time." : `Loading stopped: ${(e as Error).message}. What was loaded is saved. Try again shortly.`);
    } finally {
      setBusy("");
      stop.current = null;
    }
  };
  const restore = async (f: File | undefined) => {
    if (!f) return;
    const b = f.size < 20_000_000 ? readState(await f.text()) : null;
    if (!b) return setMsg("The file is not a backup from the tax log.");
    put(mergeStates(load(), b));
    setMsg(`Backup loaded: ${b.entries.length} events merged in.`);
  };
  const cut = s.addrs.some((a) => s.cut.includes(a.a));
  const base = `crypto-tax-${year}`;

  return (
    <Area title="Tax" aside="real trades" className="col-7 ct-tax" label="Tax log for real trades">
      <p className="note">
        Only your real trades from Phantom: swaps on Solana and perps on Hyperliquid. Paper trades and the robots are not included. The log is saved only in this browser, and nothing is sent to a database.
      </p>

      <form
        className="ct-add"
        onSubmit={(e) => {
          e.preventDefault();
          addAddress(input);
        }}
      >
        <label htmlFor="tx-addr">Public address (Solana or 0x)</label>
        <div className="tools">
          <input id="tx-addr" className="inp" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Paste address" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
          <button type="submit" className="btn" disabled={!input.trim()}>Add</button>
          <button type="button" className="btn" onClick={() => void fromPhantom()}>Get from Phantom</button>
        </div>
      </form>
      {s.addrs.length > 0 && (
        <ul className="ct-addrs">
          {s.addrs.map((a) => (
            <li key={a.a}>
              <span>{a.k === "sol" ? "Solana" : "Hyperliquid"}</span>
              <code title={a.a}>{short(a.a)}</code>
              <button type="button" className="btn sm" onClick={() => remove(a.a)} aria-label={`Remove ${a.a}`}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <p className="ct-warn">Never type your seed phrase or private key here. The page only needs the public address and cannot trade or move money.</p>

      <div className="tools">
        <button type="button" className="btn pri" onClick={() => void sync()} disabled={!s.addrs.length}>{busy ? "Stop" : "Load trades"}</button>
        <span role="status" className="note">{busy || (s.syncedAt ? `Last loaded ${when(s.syncedAt)}` : "")}</span>
      </div>
      {msg && <p className={cls("ct-msg", msg.startsWith("STOP") && "is-stop")} role="alert">{msg}</p>}

      {r.years.length > 1 && <Pick<number> label="Income year (indkomstår)" value={year} options={r.years.slice(0, 6).map((y) => [y, String(y)])} onChange={setYear} />}
      <div className="tal-row ct-in">
        <Tal k="Gains, box 20 (rubrik 20)" v={kr(sum.gains)} s="tokens, gains only" />
        <Tal k="Losses, box 58 (rubrik 58)" v={kr(sum.losses)} s="tokens, losses only" />
        <Tal k="Box 346 or 434 (rubrik 346/434)" v={kr(sum.fc)} s={sum.running ? "perps and USDC, year still running" : "perps and USDC, net"} />
        <Tal k="Needs review" v={String(sum.review)} s={sum.unknown ? `${sum.unknown} ${sum.unknown === 1 ? "sale" : "sales"} without a cost price` : `${sum.trades} ${sum.trades === 1 ? "trade" : "trades"} in ${year}`} />
      </div>

      <div className="tools">
        <button type="button" className="btn" disabled={!s.entries.length} onClick={() => download(`${base}-trade-log.csv`, logCsv(r, year))}>Download trade log (CSV)</button>
        <button type="button" className="btn" disabled={!s.entries.length} onClick={() => download(`${base}-year-summary.csv`, yearCsv(r, year, Date.now(), cut))}>Download year summary (CSV)</button>
        <button type="button" className="btn" disabled={!r.matches.length} onClick={() => download(`${base}-fifo.csv`, fifoCsv(r, year))}>Download FIFO (CSV)</button>
      </div>

      {latest.length ? (
        <table className="tbl static ct-in ct-real">
          <caption>Latest real trades in {year}</caption>
          <thead>
            <tr><th>Time</th><th className="l">Trade</th><th>Value</th><th>Result</th></tr>
          </thead>
          <tbody>
            {latest.map((x) => (
              <tr key={x.id}>
                <td>{shortWhen(x.t)}</td>
                <td className="l ct-what"><b className="white">{TYPE[x.type]}</b> {what(x)}{x.review && <em className="chip">review</em>}{x.review && x.notes.length > 0 && <small>{x.notes.join(". ")}</small>}</td>
                <td data-k="Value">{kr(x.dkk)}</td>
                <td data-k="Result" className={x.type === "PERP_OPEN" || x.pnlDkk === null ? undefined : tone(x.pnlDkk)}>{x.type === "PERP_OPEN" ? "–" : x.pnlDkk === null ? "missing" : kr(x.pnlDkk, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty ct-in">{real.length ? `No real trades in ${year}.` : "No real trades yet. Add your public address and press Load trades."}</p>
      )}

      <details className="ct-more">
        <summary>How it is calculated, and what is uncertain</summary>
        <ul>
          <li>Tokens (SOL, memecoins): FIFO per token. Gains and losses are added up separately and may not be offset against each other.</li>
          <li>Perps and USDC/USDT are financial contracts (finansielle kontrakter): one net number, with open positions valued at the price on 31 Dec. Whether it goes in box 346 or 434 (rubrik 346 or 434) is not settled. Ask the Danish Tax Agency (Skattestyrelsen), and enter the amount in one place only.</li>
          <li>DKK: the Danish central bank&apos;s (Nationalbanken) daily USD rate, otherwise the latest bank day before. If a swap is not against USDC, the SOL price from Coinbase is used. If the value cannot be found, it says &quot;missing&quot;, and the number is not included.</li>
          <li>Transfers in have no known cost price (købspris). Find it yourself, for example at the exchange where you bought. Without documentation, the tax authority (SKAT) can set the cost price to 0.</li>
          <li>Hyperliquid shows only your latest 10,000 fills, so load regularly. What has been loaded stays here. {cut && <b>Old trades may be missing for one of your addresses.</b>}</li>
          <li>Solana: only transactions that include the wallet address itself. Tokens sent directly to a token account may be missing. Fees in SOL are taken from the holdings. Whether that is itself a sale is not settled.</li>
          <li>USDC held on Hyperliquid as collateral is not adjusted for exchange rates here.</li>
        </ul>
        <p>This is a basis for your tax return, not tax advice. Check the numbers before you report them. The deadline for crypto is 1 May.</p>
      </details>

      <div className="tools">
        <button type="button" className="btn sm" disabled={!s.entries.length} onClick={() => download(`crypto-tax-backup-${dkTime(Date.now()).slice(0, 10)}.json`, JSON.stringify(s), "application/json")}>Save backup</button>
        <button type="button" className="btn sm" onClick={() => file.current?.click()}>Load backup</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void restore(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
        <span className="note">{s.entries.length} events saved in the browser</span>
      </div>
    </Area>
  );
}
