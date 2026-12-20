"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { buildReport, classifyInput, dkTime, EMPTY, fifoCsv, logCsv, mergeStates, readState, symbol, yearCsv, type Row, type TaxState } from "@/lib/crypto/tax";
import { syncAll } from "@/lib/crypto/tax-sync";
import { cls } from "@/lib/format";
import { Cell, Pick } from "../timeluck/bits";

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

const kr = (x: number | null, d = 0) => (x === null ? "mangler" : `${x < 0 ? "−" : ""}${Math.abs(x).toLocaleString("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d })} kr.`);
const short = (a: string) => `${a.slice(0, 5)}…${a.slice(-4)}`;
const tone = (x: number | null) => (x === null || Math.abs(x) < 0.5 ? undefined : x > 0 ? "tl-pass" : "tl-dead");

function what(r: Row): string {
  const e = r.e;
  if (!e) return "";
  if (e.kind === "perp") return `${e.side > 0 ? "Køb" : "Salg"} ${e.sz} ${e.coin}-perp`;
  if (e.kind === "funding") return `Funding ${e.coin}`;
  const side = (l: { a: string; q: number }[]) => l.map((x) => `${x.q.toLocaleString("da-DK", { maximumSignificantDigits: 6 })} ${symbol(x.a)}`).join(" + ");
  return e.kind === "swap" ? `${side(e.out)} → ${side(e.in)}` : side([...e.out, ...e.in]) || "Gebyr";
}
const TYPE: Record<string, string> = {
  SWAP: "Bytte",
  PERP_OPEN: "Perp åbnet",
  PERP_CLOSE: "Perp lukket",
  PERP_LIQUIDATION: "Likvideret",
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
  const latest = real.slice(-12).reverse();

  const put = (next: TaxState) => {
    if (!save(next)) setMsg("Browseren kunne ikke gemme loggen (lageret er fuldt?). Hent en backup, før du lukker siden.");
  };
  const addAddress = (raw: string) => {
    const c = classifyInput(raw);
    setInput("");
    if (c.kind === "secret") return setMsg("STOP: Det ligner en seed phrase eller en privat nøgle. Den er IKKE gemt. Indsæt kun din offentlige adresse, og overvej at flytte dine penge, hvis du har delt den et sted.");
    if (c.kind === "bad") return setMsg("Det er ikke en gyldig adresse. Brug en Solana-adresse eller en 0x-adresse.");
    if (s.addrs.some((x) => x.a === c.address)) return setMsg("Adressen er allerede med.");
    put({ ...s, addrs: [...s.addrs, { a: c.address, k: c.kind }] });
    setMsg(c.kind === "sol" ? "Solana-adresse tilføjet. Tryk HENT HANDLER." : "0x-adresse tilføjet (perps på Hyperliquid). Tryk HENT HANDLER.");
  };
  const fromPhantom = async () => {
    const w = window as unknown as { phantom?: { solana?: Provider; ethereum?: EvmProvider } };
    if (!w.phantom?.solana) return setMsg("Phantom blev ikke fundet i denne browser. Kopiér adressen fra Phantom og indsæt den i stedet.");
    try {
      addAddress((await w.phantom.solana.connect()).publicKey.toString());
      const evm = (await w.phantom.ethereum?.request({ method: "eth_requestAccounts" }).catch(() => null)) as string[] | null;
      if (evm?.[0]) addAddress(evm[0]);
    } catch {
      setMsg("Phantom afviste forbindelsen.");
    }
  };
  const remove = (a: string) => {
    if (!window.confirm(`Fjern ${short(a)} og alle dens handler fra loggen?`)) return;
    put({ ...s, addrs: s.addrs.filter((x) => x.a !== a), entries: s.entries.filter((e) => e.addr !== a), scans: Object.fromEntries(Object.entries(s.scans).filter(([k]) => k !== a)), cut: s.cut.filter((x) => x !== a) });
  };
  const sync = async () => {
    if (busy) return stop.current?.abort();
    const ac = new AbortController();
    stop.current = ac;
    setMsg("");
    setBusy("Starter");
    try {
      await syncAll(load(), { step: setBusy, save: put, signal: ac.signal });
      setNow(Date.now());
    } catch (e) {
      setMsg(ac.signal.aborted ? "Stoppet. Det hentede er gemt, og næste gang fortsætter den." : `Hentningen stoppede: ${(e as Error).message}. Det hentede er gemt; prøv igen om lidt.`);
    } finally {
      setBusy("");
      stop.current = null;
    }
  };
  const restore = async (f: File | undefined) => {
    if (!f) return;
    const b = f.size < 20_000_000 ? readState(await f.text()) : null;
    if (!b) return setMsg("Filen er ikke en backup fra skatteloggen.");
    put(mergeStates(load(), b));
    setMsg(`Backup indlæst: ${b.entries.length} hændelser flettet ind.`);
  };
  const cut = s.addrs.some((a) => s.cut.includes(a.a));
  const base = `skat-krypto-${year}`;

  return (
    <section className="bl-dom tx" aria-label="Skattelog for ægte handler">
      <h2>SKAT · ÆGTE HANDLER</h2>
      <p className="bl-note">
        Kun dine rigtige handler fra Phantom: bytte på Solana og perps på Hyperliquid. Papirhandlerne og robotterne kommer ikke med. Loggen gemmes kun i denne browser, og intet bliver sendt til en database.
      </p>

      <form
        className="tx-add"
        onSubmit={(e) => {
          e.preventDefault();
          addAddress(input);
        }}
      >
        <label htmlFor="tx-addr">Offentlig adresse (Solana eller 0x)</label>
        <div className="bl-actions">
          <input id="tx-addr" className="tx-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Indsæt adresse" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
          <button type="submit" className="btn" disabled={!input.trim()}>TILFØJ</button>
          <button type="button" className="btn" onClick={() => void fromPhantom()}>HENT FRA PHANTOM</button>
        </div>
      </form>
      {s.addrs.length > 0 && (
        <ul className="tx-addrs">
          {s.addrs.map((a) => (
            <li key={a.a}>
              <span>{a.k === "sol" ? "Solana" : "Hyperliquid"}</span>
              <code title={a.a}>{short(a.a)}</code>
              <button type="button" className="btn sm" onClick={() => remove(a.a)} aria-label={`Fjern ${a.a}`}>FJERN</button>
            </li>
          ))}
        </ul>
      )}
      <p className="bl-note tx-warn">Skriv aldrig din seed phrase eller private nøgle her. Siden skal kun bruge den offentlige adresse og kan ikke handle eller flytte penge.</p>

      <div className="bl-actions">
        <button type="button" className="btn bl-go" onClick={() => void sync()} disabled={!s.addrs.length}>{busy ? "STOP" : "HENT HANDLER"}</button>
        <span role="status" className="tx-status">{busy || (s.syncedAt ? `Senest hentet ${dkTime(s.syncedAt).slice(0, 16)}` : "")}</span>
      </div>
      {msg && <p className={cls("bl-note", msg.startsWith("STOP") && "tx-alert")} role="alert">{msg}</p>}

      {r.years.length > 1 && <Pick<number> label="Indkomstår" value={year} options={r.years.slice(0, 6).map((y) => [y, String(y)])} onChange={setYear} />}
      <div className="bl-cells">
        <Cell k="RUBRIK 20 · GEVINST" v={kr(sum.gains)} s="tokens, kun gevinster" c={tone(sum.gains)} />
        <Cell k="RUBRIK 58 · TAB" v={kr(sum.losses)} s="tokens, kun tab" c={sum.losses > 0.5 ? "tl-dead" : undefined} />
        <Cell k="RUBRIK 346 ELLER 434" v={kr(sum.fc)} s={sum.running ? "perps og USDC, året kører" : "perps og USDC, netto"} c={tone(sum.fc)} />
        <Cell k="SKAL GENNEMGÅS" v={String(sum.review)} s={sum.unknown ? `${sum.unknown} salg uden købspris` : `${sum.trades} handler i ${year}`} c={sum.review ? "tl-dead" : undefined} />
      </div>

      <div className="bl-actions">
        <button type="button" className="btn" disabled={!s.entries.length} onClick={() => download(`${base}-handelslog.csv`, logCsv(r, year))}>HENT HANDELSLOG (CSV)</button>
        <button type="button" className="btn" disabled={!s.entries.length} onClick={() => download(`${base}-aarsoversigt.csv`, yearCsv(r, year, Date.now(), cut))}>HENT ÅRSOVERSIGT (CSV)</button>
        <button type="button" className="btn" disabled={!r.matches.length} onClick={() => download(`${base}-fifo.csv`, fifoCsv(r, year))}>HENT FIFO (CSV)</button>
      </div>

      {latest.length ? (
        <div className="tx-wrap">
          <table className="tx-table">
            <caption>Seneste ægte handler</caption>
            <thead>
              <tr><th>Tid</th><th>Handel</th><th>Værdi</th><th>Resultat</th></tr>
            </thead>
            <tbody>
              {latest.map((x) => (
                <tr key={x.id} className={cls(x.review && "tx-review")}>
                  <td>{dkTime(x.t).slice(2, 16)}</td>
                  <td><b>{TYPE[x.type]}</b> {what(x)}{x.review && <em title={x.notes.join(". ")}> · gennemgå</em>}</td>
                  <td>{kr(x.dkk)}</td>
                  <td className={cls("v", x.type === "PERP_OPEN" ? undefined : tone(x.pnlDkk))}>{x.type === "PERP_OPEN" ? "–" : x.pnlDkk === null ? "mangler" : kr(x.pnlDkk, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="tx-empty">Ingen ægte handler endnu. Tilføj din offentlige adresse og tryk HENT HANDLER.</p>
      )}

      <details className="tx-more">
        <summary>Sådan regnes det, og hvad der er usikkert</summary>
        <ul>
          <li>Tokens (SOL, memecoins): FIFO pr. token. Gevinster og tab lægges sammen hver for sig og må ikke trækkes fra hinanden.</li>
          <li>Perps og USDC/USDT er finansielle kontrakter: ét nettotal, hvor åbne positioner gøres op til kursen 31/12. Om det skal i rubrik 346 eller 434, er uafklaret. Spørg Skattestyrelsen, og skriv beløbet ét sted.</li>
          <li>Kroner: Nationalbankens dagskurs for USD, ellers seneste bankdag før. Byttes der ikke mod USDC, bruges SOL-kursen fra Coinbase. Kan værdien ikke findes, står der &quot;mangler&quot;, og tallet er ikke med.</li>
          <li>Overførsler ind har ingen kendt købspris. Find den selv, fx på børsen hvor du købte. Uden dokumentation kan SKAT sætte købsprisen til 0.</li>
          <li>Hyperliquid viser kun dine seneste 10.000 fills. Hent derfor jævnligt; det hentede bliver her. {cut && <b>Der kan mangle gamle handler på en af dine adresser.</b>}</li>
          <li>Solana: kun transaktioner, hvor wallet-adressen selv indgår. Tokens sendt direkte til en tokenkonto kan mangle. Gebyrer i SOL trækkes fra beholdningen; om det selv er et salg, er uafklaret.</li>
          <li>USDC, der ligger på Hyperliquid som sikkerhed, kursreguleres ikke her.</li>
        </ul>
        <p>Dette er et grundlag for din indberetning, ikke skatterådgivning. Tjek tallene, før du indberetter. Fristen for krypto er 1. maj.</p>
      </details>

      <div className="bl-actions">
        <button type="button" className="btn sm" disabled={!s.entries.length} onClick={() => download(`skat-krypto-backup-${dkTime(Date.now()).slice(0, 10)}.json`, JSON.stringify(s), "application/json")}>GEM BACKUP</button>
        <button type="button" className="btn sm" onClick={() => file.current?.click()}>INDLÆS BACKUP</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void restore(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
        <span className="tx-status">{s.entries.length} hændelser gemt i browseren</span>
      </div>
    </section>
  );
}
