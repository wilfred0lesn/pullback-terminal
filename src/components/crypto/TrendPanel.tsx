"use client";

import { useEffect, useState } from "react";
import { CLEAN_GOAL, closedDay, CORE, DAY, equity, MAX_LOSS, START, type TrendState } from "@/lib/crypto/trend-paper";
import { day, dayYear, num, signedUsd, usd } from "@/lib/format";
import { Side } from "../drawing";
import { Area, Tal } from "../timeluck/bits";

type Load = { s: TrendState | null; at: number } | { err: string } | null;

/** TREND på serveren: kun visning. Jobbet kører to gange i døgnet uden åben side. */
export function TrendPanel() {
  const [d, setD] = useState<Load>(null);
  useEffect(() => {
    let on = true;
    fetch("/api/crypto/trend")
      .then((r) => r.json() as Promise<{ ok: boolean; state?: TrendState | null; error?: string }>)
      .then((r) => on && setD(r.ok ? { s: r.state ?? null, at: Date.now() } : { err: r.error ?? "The account could not be loaded" }))
      .catch(() => on && setD({ err: "The account could not be loaded" }));
    return () => {
      on = false;
    };
  }, []);
  return (
    <Area title="Trend on the server" aside="paper" label="TREND on the server">
      {d === null ? <p className="note">Loading the account…</p> : "err" in d ? <p className="note" role="status">{d.err}</p> : d.s ? <Account s={d.s} at={d.at} /> : <p className="note">Has not run yet. The first run is shortly after midnight UTC.</p>}
      <p className="note">
        Runs every night, also when the page is closed. The price is from Coinbase, and each trade costs 0.3% as in the test. No wallet is connected, and nothing can be traded for real money. Stops at a fall of {100 * MAX_LOSS}% from the start.
      </p>
    </Area>
  );
}

function Account({ s, at }: { s: TrendState; at: number }) {
  const eq = equity(s, s.px);
  // Morgenforsøget er kl. 06 UTC: før kl. 08 er gårsdagen ikke misset endnu
  const late = s.day < closedDay(at - 8 * 36e5);
  const clean = late ? 0 : s.clean;
  return (
    <>
      <div className="tal-row ct-in">
        <Tal k="Account" v={usd(eq)} s={`${signedUsd(eq - START)} since start`} />
        <Tal k="Days without a miss" v={`${clean} of ${CLEAN_GOAL}`} s={late ? "latest run is missing" : `${s.missed} missed in total`} />
        <Tal k="Trades" v={String(s.fills.length)} s={`fees ${usd(s.fills.reduce((a, f) => a + f.cost, 0))}`} />
        <Tal k="Status" v={s.halted ? "Stopped" : late ? "Late" : "Running"} s={`day ${dayYear(s.day)}, opened ${dayYear(new Date(s.t0 - (s.t0 % DAY)).toISOString().slice(0, 10))}`} />
      </div>
      <table className="tbl static ct-in" aria-label="TREND, holdings">
        <thead>
          <tr><th>Holds</th><th>Value</th><th>Windows that say buy</th></tr>
        </thead>
        <tbody>
          {CORE.map((c) => (
            <tr key={c}><td className="white">{c}</td><td>{usd(s.qty[c] * s.px[c])}</td><td>{Math.round(9 * s.share[c])} of 9</td></tr>
          ))}
          <tr><td className="white">Cash</td><td>{usd(s.cash)}</td><td /></tr>
        </tbody>
      </table>
      {s.fills.length > 0 && (
        <ol className="ct-tape ct-in" aria-label="TREND, latest trades">
          {s.fills.slice(-12).reverse().map((f) => (
            <li key={`${f.t}${f.sym}`}>
              <span>{day(f.day, false)}</span>
              <span className="white"><Side side={f.usd} size={8} label={false} /> {f.usd > 0 ? "Buy" : "Sell"}</span>
              <span>{f.sym}</span>
              <span>{num(f.px)}</span>
              <b>{usd(Math.abs(f.usd))}</b>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
