"use client";

import { useState } from "react";
import { DEFAULT_ACCOUNT, LIVE_SYMBOLS, STRESS_STOP_R, SYMBOL_MAP, type AccountSettings } from "@/lib/config";
import { cls, lots, pct, px, short, stamp, usd } from "@/lib/format";
import { calcLots, usdPerUnitFromPrice, type CalcQuote } from "@/lib/lotcalc";
import { Side } from "../drawing";
import { Tal } from "../timeluck/bits";
import { LotDrawing } from "./LotDrawing";
import { parseMoney, parseNumber } from "./parse";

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
/** Et beløb som tekst til et felt: hele dollars eller to decimaler, aldrig tre, som kunne ligne tusinder */
const moneyText = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2));

/** Risiko og lots før en ordre. Regner kun i browseren og gemmer intet. */
export function LotCalculator({ quotes, account = FRESH, riskUsd, sym: initialSym }: LotCalculatorProps) {
  const [sym, setSym] = useState(initialSym && initialSym in SYMBOL_MAP ? initialSym : "EURUSD");
  const [side, setSide] = useState<1 | -1>(1);
  // null = følg den foreslåede værdi; tekst = brugeren har selv skrevet
  const [entryStr, setEntry] = useState<string | null>(null);
  const [pipsStr, setPips] = useState<string | null>(null);
  const [rateStr, setRate] = useState<string | null>(null);
  const [balance, setBalance] = useState(moneyText(account.balance));
  const [size, setSize] = useState(moneyText(account.acctSize));
  const [risk, setRisk] = useState(() => (riskUsd !== undefined ? riskUsd : account.acctSize * 0.005).toFixed(2));
  const [dayPct, setDayPct] = useState(account.dayLossPct);
  const [lost, setLost] = useState("0");

  const spec = SYMBOL_MAP[sym];
  const q = quotes.find((x) => x.sym === sym);
  const entryTxt = entryStr ?? (q ? px(q.px, spec.digits) : "");
  const entry = parseNumber(entryTxt);
  const pipsTxt = pipsStr ?? (q?.stopDist ? px(q.stopDist / spec.pip, 1) : "");
  const derived = usdPerUnitFromPrice(sym, entry);
  const auto = Number.isFinite(derived) ? derived : q?.usdPerUnit;
  const needRate = auto === undefined && !(spec.base === "USD" || spec.quote === "USD");
  const acctSize = parseMoney(size);

  const r = calcLots({
    sym,
    side,
    entry,
    stopPips: parseNumber(pipsTxt),
    riskUsd: parseMoney(risk),
    usdPerUnit: auto ?? parseNumber(rateStr ?? ""),
    balance: parseMoney(balance),
    acctSize,
    dayLossPct: dayPct,
    maxLossPct: account.maxLossPct,
    lostToday: parseMoney(lost),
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

  const say = r && {
    ok: "Within both loss limits, even with a 1 R gap.",
    gap: "Warning: The stop stays within the limit, but a 1 R gap past the stop can break it.",
    breach: "STOP: This trade can break a loss limit. Lower the risk or do not trade.",
    "too-small": `The smallest lot (${lots(account.lotStep)}) risks more than your amount at this stop distance.`,
  }[r.status];

  return (
    <div className="lotc-wrap">
    <div className="lotc">
      <div className="lotc-f form">
        <label>
          Pair
          <select className="inp" value={sym} onChange={(e) => pick(e.target.value)}>
            {LIVE_SYMBOLS.map((s) => (
              <option key={s.sym}>{s.sym}</option>
            ))}
          </select>
        </label>
        <div className="field">
          Direction
          <div className="seg">
            <button type="button" className={cls(side === 1 && "on")} aria-pressed={side === 1} onClick={() => setSide(1)}>
              <Side side={1} label={false} /> Buy
            </button>
            <button type="button" className={cls(side === -1 && "on")} aria-pressed={side === -1} onClick={() => setSide(-1)}>
              <Side side={-1} label={false} /> Sell
            </button>
          </div>
        </div>
        {field("Entry", entryTxt, setEntry)}
        {field("Stop (pips)", pipsTxt, setPips)}
        {needRate && <div className="full">{field(`Dollars for 1 ${spec.quote}`, rateStr ?? "", setRate)}</div>}
        {field("Risk ($)", risk, setRisk)}
        <div className="field">
          Risk as % of account
          <div className="seg">
            {[0.25, 0.5, 1].map((p) => (
              <button key={p} type="button" disabled={!(acctSize > 0)} onClick={() => setRisk(px((acctSize * p) / 100, 2))}>
                {short(p)}%
              </button>
            ))}
          </div>
        </div>
        {field("Balance ($)", balance, setBalance)}
        {field("Account size ($)", size, setSize)}
        {field("Lost today, incl. open ($)", lost, setLost)}
        <div className="field">
          Daily loss limit
          <div className="seg">
            {dayOptions.map((p) => (
              <button key={p} type="button" className={cls(dayPct === p && "on")} aria-pressed={dayPct === p} onClick={() => setDayPct(p)}>
                {short(p)}%
              </button>
            ))}
          </div>
        </div>
        <p className="note full">
          {q ? `Price from ${stamp(q.asof)}. Check it against MT5 before you order.` : "No saved price. Type price and stop from MT5."} Swap and commission are not in the risk at the stop.
        </p>
      </div>

      <div className="lotc-r">
        <div className="lotc-top" aria-live="polite">
          {r ? (
            <>
              <p className="lotc-main">
                <b>{lots(r.lots)} lots</b>
                <span>
                  in MT5. {side > 0 ? "Buy" : "Sell"} {sym}, stop {px(r.stopPx, spec.digits)}
                </span>
              </p>
              <p className={cls("lotc-say", r.status !== "ok" && "is-warn")} role="status">
                {say}
              </p>
            </>
          ) : (
            <p className="lotc-say">Fill in every field with numbers above 0 to see the lots.</p>
          )}
        </div>
        <LotDrawing sym={sym} digits={spec.digits} pip={spec.pip} side={side} entry={entry} stopPips={parseNumber(pipsTxt)} r={r} />
        {r && (
          <div className="tal-row">
            <Tal k="Risk at the stop" v={usd(r.riskUsd)} s={`${pct(r.riskPct, 2)} of the account`} />
            <Tal k="Value per pip" v={usd(r.pipUsd)} />
            <Tal k="Loss in a gap" v={usd(r.gapLoss)} s={`${short(STRESS_STOP_R)} R`} />
            <Tal k="Room today" v={usd(r.dayRoom)} s={`limit ${short(dayPct)}%`} />
            <Tal k="Room in total" v={usd(r.totalRoom)} s={`limit ${short(account.maxLossPct)}%`} />
          </div>
        )}
      </div>
    </div>
    </div>
  );
}
