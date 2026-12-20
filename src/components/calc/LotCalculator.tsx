"use client";

import { useState } from "react";
import { DEFAULT_ACCOUNT, LIVE_SYMBOLS, SYMBOL_MAP, type AccountSettings } from "@/lib/config";
import { cls, lots, pct, px, stamp, usd } from "@/lib/format";
import { calcLots, usdPerUnitFromPrice, type CalcQuote } from "@/lib/lotcalc";

type CalcAccount = Pick<AccountSettings, "balance" | "acctSize" | "dayLossPct" | "maxLossPct" | "lotUnits" | "lotStep">;

export interface LotCalculatorProps {
  /** Tom liste = brugeren taster selv kursen */
  quotes: CalcQuote[];
  account?: CalcAccount;
  /** Terminalens eget risiko-budget for næste handel */
  riskUsd?: number;
  sym?: string;
}

const FRESH: CalcAccount = { ...DEFAULT_ACCOUNT, balance: 10000, acctSize: 10000 };
const parse = (s: string) => (s.trim() === "" ? NaN : Number(s.replace(",", ".")));

/** Risiko og lots før en ordre. Regner kun i browseren og gemmer intet. */
export function LotCalculator({ quotes, account = FRESH, riskUsd, sym: initialSym }: LotCalculatorProps) {
  const [sym, setSym] = useState(initialSym && initialSym in SYMBOL_MAP ? initialSym : "EURUSD");
  const [side, setSide] = useState<1 | -1>(1);
  // null = følg den foreslåede værdi; tekst = brugeren har selv skrevet
  const [entryStr, setEntry] = useState<string | null>(null);
  const [pipsStr, setPips] = useState<string | null>(null);
  const [rateStr, setRate] = useState<string | null>(null);
  const [balance, setBalance] = useState(String(account.balance));
  const [size, setSize] = useState(String(account.acctSize));
  const [risk, setRisk] = useState(() => (riskUsd !== undefined ? riskUsd : account.acctSize * 0.005).toFixed(2));
  const [dayPct, setDayPct] = useState(account.dayLossPct);
  const [lost, setLost] = useState("0");

  const spec = SYMBOL_MAP[sym];
  const q = quotes.find((x) => x.sym === sym);
  const entryTxt = entryStr ?? (q ? q.px.toFixed(spec.digits) : "");
  const entry = parse(entryTxt);
  const pipsTxt = pipsStr ?? (q?.stopDist ? (q.stopDist / spec.pip).toFixed(1) : "");
  const derived = usdPerUnitFromPrice(sym, entry);
  const auto = Number.isFinite(derived) ? derived : q?.usdPerUnit;
  const needRate = auto === undefined && !(spec.base === "USD" || spec.quote === "USD");
  const acctSize = parse(size);

  const r = calcLots({
    sym,
    side,
    entry,
    stopPips: parse(pipsTxt),
    riskUsd: parse(risk),
    usdPerUnit: auto ?? parse(rateStr ?? ""),
    balance: parse(balance),
    acctSize,
    dayLossPct: dayPct,
    maxLossPct: account.maxLossPct,
    lostToday: parse(lost),
    lotUnits: account.lotUnits,
    lotStep: account.lotStep,
  });
  const dayOptions = [...new Set([5, 3, account.dayLossPct])];

  const pick = (s: string) => {
    setSym(s);
    setEntry(null);
    setPips(null);
    setRate(null);
  };
  const field = (label: string, value: string, set: (v: string) => void) => (
    <label>
      {label}
      <input className="inp" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  );

  return (
    <div className="lotc">
      <div className="form">
        <label>
          PAR
          <select className="inp" value={sym} onChange={(e) => pick(e.target.value)}>
            {LIVE_SYMBOLS.map((s) => (
              <option key={s.sym}>{s.sym}</option>
            ))}
          </select>
        </label>
        <div className="field">
          RETNING
          <div className="seg">
            <button type="button" className={cls(side === 1 && "on")} aria-pressed={side === 1} onClick={() => setSide(1)}>
              LONG
            </button>
            <button type="button" className={cls(side === -1 && "on")} aria-pressed={side === -1} onClick={() => setSide(-1)}>
              SHORT
            </button>
          </div>
        </div>
        {field("ENTRY", entryTxt, setEntry)}
        {field("STOP (PIPS)", pipsTxt, setPips)}
        {needRate && <div className="full lotc-wide">{field(`USD FOR 1 ${spec.quote}`, rateStr ?? "", setRate)}</div>}
        {field("BALANCE ($)", balance, setBalance)}
        {field("KONTOSTØRRELSE ($)", size, setSize)}
        {field("RISIKO ($)", risk, setRisk)}
        <div className="field">
          RISIKO I % AF KONTOEN
          <div className="seg">
            {[0.25, 0.5, 1].map((p) => (
              <button key={p} type="button" disabled={!(acctSize > 0)} onClick={() => setRisk(((acctSize * p) / 100).toFixed(2))}>
                {p}%
              </button>
            ))}
          </div>
        </div>
        {field("TABT I DAG, INKL. ÅBNE ($)", lost, setLost)}
        <div className="field">
          DAGLIGT TABSLOFT
          <div className="seg">
            {dayOptions.map((p) => (
              <button key={p} type="button" className={cls(dayPct === p && "on")} aria-pressed={dayPct === p} onClick={() => setDayPct(p)}>
                {p}%
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="lotc-out" aria-live="polite">
        {r ? (
          <>
            <div className="lotc-main">
              <span className="kpi-l">LOTS I MT5</span>
              <b>{lots(r.lots)}</b>
              <span>
                {side > 0 ? "LONG" : "SHORT"} {sym} · SL {px(r.stopPx, spec.digits)}
              </span>
            </div>
            <dl>
              <dt>Risiko ved stop</dt>
              <dd>
                {usd(r.riskUsd)} · {pct(r.riskPct, 2)}
              </dd>
              <dt>Værdi pr. pip</dt>
              <dd>{usd(r.pipUsd)}</dd>
              <dt>Tab ved gap (2,2R)</dt>
              <dd>{usd(r.gapLoss)}</dd>
              <dt>Plads i dag</dt>
              <dd>{usd(r.dayRoom)}</dd>
              <dt>Plads i alt</dt>
              <dd>{usd(r.totalRoom)}</dd>
            </dl>
            <p className={cls("lotc-note", r.status)} role="status">
              {r.status === "ok" && "Inden for begge tabslofter, også ved et gap på 1R."}
              {r.status === "gap" && "ADVARSEL: Stoppet holder sig inden for loftet, men et gap på 1R ud over stoppet kan bryde det."}
              {r.status === "breach" && "STOP: Handlen kan bryde et tabsloft. Sæt risikoen ned, eller lad være med at handle."}
              {r.status === "too-small" && `Mindste lot (${account.lotStep}) risikerer mere end dit beløb ved denne stopafstand.`}
            </p>
          </>
        ) : (
          <p className="lotc-note">Udfyld alle felter med tal over 0 for at se lots.</p>
        )}
        <p className="lotc-src">
          {q ? `Kurs fra ${stamp(q.asof)}. Tjek den mod MT5 før ordren.` : "Ingen gemt kurs. Tast kurs og stop fra MT5."} Swap og kommission er ikke med i risikoen ved stop.
        </p>
      </div>
    </div>
  );
}
