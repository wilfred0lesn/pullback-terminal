"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { NewAccountInput } from "@/app/actions";
import {
  ACCOUNT_SIZES,
  gapSafe,
  newAccountSettings,
  phasePatch,
  PHASES,
  recommendedRules,
  STRESS_STOP_R,
  SYMBOLS,
  TV_REFERENCE,
  type AccountSettings,
  type Phase,
} from "@/lib/config";
import { mcPool, type OpenPosition, type Ticket } from "@/lib/derive";
import { cls, isNum, lots as fmtLots, num, pct, px, short, signedUsd, sizeLabel, usd } from "@/lib/format";
import { FUNCTIONS } from "@/lib/functions";
import { simulateChallenge } from "@/lib/quant/montecarlo";
import { riskBudget, sizeLots } from "@/lib/quant/sizing";
import type { Snapshot } from "@/lib/snapshot";
import { execAdvice } from "@/lib/time";

export function Modal(props: { title: string; onClose: () => void; wide?: boolean; size?: "wide" | "xl"; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    box.current?.querySelector<HTMLElement>("input, select, button.pri")?.focus();
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      className="modal-bg"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div ref={box} className={cls("modal", (props.size ?? (props.wide ? "wide" : null)) ?? undefined)} role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="modal-h">
          <span>{props.title}</span>
          <button onClick={props.onClose} aria-label="Luk">
            ESC ×
          </button>
        </div>
        <div className="modal-b">{props.children}</div>
      </div>
    </div>
  );
}

const parse = (s: string) => Number(s.replace(",", "."));

// ── Registrér åbnet handel ────────────────────────────────────────────────
export interface OpenForm {
  accountId: string;
  symbol: string;
  side: 1 | -1;
  lots: number;
  entryPx: number;
  stopPx: number;
  signalDate: string | null;
  note: string;
}

export interface TradeAccountOption {
  id: string;
  name: string;
  settings: AccountSettings;
  /** Anbefalede lots for signalet på denne konto (null ved manuel handel) */
  lots: number | null;
  budgetUsd: number;
}

export function TradeModal(props: {
  snap: Snapshot;
  ticket: Ticket | null;
  accounts: TradeAccountOption[];
  initialAccountId: string;
  busy: boolean;
  error: string | null;
  onSubmit: (f: OpenForm) => void;
  onClose: () => void;
}) {
  const t = props.ticket;
  const [accountId, setAccountId] = useState(props.initialAccountId);
  const acc = props.accounts.find((a) => a.id === accountId) ?? props.accounts[0];
  const [symbol, setSymbol] = useState(t?.s.sym ?? props.snap.syms[0]?.sym ?? SYMBOLS[0].sym);
  const [side, setSide] = useState<1 | -1>(t?.side ?? 1);
  const s = props.snap.syms.find((x) => x.sym === symbol);
  const digits = s?.digits ?? 5;
  const [lotsStr, setLots] = useState(acc.lots !== null ? acc.lots.toFixed(2) : "0.01");
  const [lotsTouched, setLotsTouched] = useState(false);
  // Feltet starter tomt: kursfeedet er en mellemkurs, ikke din fill. CADJPY 2. dec. 2026 blev gemt til feedets
  // 112.669, mens MT5 fyldte 112.692 — det skævvrider risiko, R og sammenligningen med modellen.
  const [entry, setEntry] = useState("");
  const feedPx = t ? t.nowPx : s ? (s.live?.c ?? s.close) : null;
  const [advice] = useState(() => execAdvice(Date.now()));
  const [stop, setStop] = useState(t ? t.stop.toFixed(digits) : "");
  const [note, setNote] = useState("");

  const l = parse(lotsStr);
  const e = parse(entry);
  const st = parse(stop);
  const risk = s && l > 0 && e > 0 && st > 0 ? l * Math.abs(e - st) * s.usdPerUnit * acc.settings.lotUnits : NaN;
  const wrongSide = e > 0 && st > 0 && (side > 0 ? st >= e : st <= e);
  const over = Number.isFinite(risk) && risk > acc.budgetUsd * 1.05 + 0.5;
  const valid = l > 0 && e > 0 && st > 0 && !wrongSide;

  const pickAccount = (id: string) => {
    setAccountId(id);
    const next = props.accounts.find((a) => a.id === id);
    if (!lotsTouched && next && next.lots !== null) setLots(next.lots.toFixed(2));
  };

  return (
    <Modal title={t ? `REGISTRÉR ${t.side > 0 ? "KØB" : "SALG"} ${t.s.sym}` : "REGISTRÉR MANUEL HANDEL"} onClose={props.onClose}>
      <div className="form">
        {props.accounts.length > 1 && (
          <label className="full">
            KONTO
            <select className="inp" value={acc.id} onChange={(ev) => pickAccount(ev.target.value)}>
              {props.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {usd(a.settings.balance, 0)}
                  {a.lots !== null ? ` · ${fmtLots(a.lots)} lot` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          PAR
          <select className="inp" value={symbol} disabled={!!t} onChange={(ev) => setSymbol(ev.target.value)}>
            {props.snap.syms.map((x) => (
              <option key={x.sym} value={x.sym}>
                {x.sym}
              </option>
            ))}
          </select>
        </label>
        <label>
          RETNING
          <select className="inp" value={side} disabled={!!t} onChange={(ev) => setSide(Number(ev.target.value) > 0 ? 1 : -1)}>
            <option value={1}>▲ LONG (køb)</option>
            <option value={-1}>▼ SHORT (sælg)</option>
          </select>
        </label>
        <label>
          LOTS (som i MT5)
          <input
            className="inp"
            inputMode="decimal"
            value={lotsStr}
            onChange={(ev) => {
              setLotsTouched(true);
              setLots(ev.target.value);
            }}
          />
        </label>
        <label>
          DIN ENTRYKURS FRA MT5
          <input
            className="inp"
            inputMode="decimal"
            value={entry}
            placeholder={feedPx !== null ? `feed ${feedPx.toFixed(digits)}` : ""}
            onChange={(ev) => setEntry(ev.target.value)}
          />
        </label>
        <label>
          STOP LOSS
          <input className="inp" inputMode="decimal" value={stop} onChange={(ev) => setStop(ev.target.value)} />
        </label>
        <label>
          RISIKO TIL STOP
          <input className="inp" readOnly value={Number.isFinite(risk) ? usd(risk) : "–"} style={{ color: over ? "var(--amber)" : undefined }} />
        </label>
        <label className="full">
          NOTE (valgfri)
          <input className="inp" value={note} maxLength={200} onChange={(ev) => setNote(ev.target.value)} />
        </label>
      </div>
      {!entry && <div className="note">Skriv kursen fra MT5 (Positions → handlen), ikke feedets kurs.</div>}
      {advice && <div className="note warn">{advice}</div>}
      {wrongSide && <div className="err">Stop ligger på den forkerte side af entry for en {side > 0 ? "long" : "short"}.</div>}
      {over && !wrongSide && (
        <div className="note warn">
          Risikoen ({usd(risk)}) er over budgettet for {acc.name} ({usd(acc.budgetUsd)}). Brug færre lots, hvis kursen er løbet fra signalet.
        </div>
      )}
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        <button className="btn" onClick={props.onClose}>
          ANNULLÉR
        </button>
        <button
          className="btn pri"
          disabled={!valid || props.busy}
          onClick={() =>
            props.onSubmit({ accountId: acc.id, symbol, side, lots: l, entryPx: e, stopPx: st, signalDate: t?.s.day ?? null, note })
          }
        >
          {props.busy ? "GEMMER…" : "GEM HANDEL"}
        </button>
      </div>
    </Modal>
  );
}

// ── Registrér lukning ─────────────────────────────────────────────────────
export interface CloseForm {
  exitPx: number;
  pnlUsd: number;
  reason: string;
  note: string;
  applyToBalance: boolean;
}

export function CloseModal(props: {
  p: OpenPosition;
  account: AccountSettings;
  accountName?: string;
  busy: boolean;
  error: string | null;
  onSubmit: (f: CloseForm) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { p } = props;
  const digits = p.s?.digits ?? 5;
  const stopHit = p.status === "stop";
  const startPx = stopHit ? p.t.stop_px : (p.nowPx ?? p.t.entry_px);
  const usdPer = p.s?.usdPerUnit ?? NaN;
  const est = (exit: number) => (exit - p.t.entry_px) * p.t.side * p.t.lots * props.account.lotUnits * usdPer;
  const [exit, setExit] = useState(startPx.toFixed(digits));
  const [pnl, setPnl] = useState(Number.isFinite(est(startPx)) ? est(startPx).toFixed(2) : "");
  const [pnlTouched, setPnlTouched] = useState(false);
  const [reason, setReason] = useState(
    stopHit ? "Stop-loss" : p.status === "exit" ? (p.why.startsWith("Tidsstop") ? "Tidsstop" : "Model-exit") : "Manuel",
  );
  const [apply, setApply] = useState(true);
  const [note, setNote] = useState("");
  const [advice] = useState(() => (stopHit ? null : execAdvice(Date.now())));

  const ex = parse(exit);
  const pl = parse(pnl);
  const valid = ex > 0 && Number.isFinite(pl);

  return (
    <Modal title={`LUK ${p.t.side > 0 ? "LONG" : "SHORT"} ${p.t.symbol} · ${fmtLots(p.t.lots)} LOT`} onClose={props.onClose}>
      <div className="note" style={{ marginTop: 0, marginBottom: 10 }}>
        {props.accountName ? `Konto ${props.accountName} · ` : ""}Entry {px(p.t.entry_px, digits)} · stop {px(p.t.stop_px, digits)} · risiko{" "}
        {usd(p.t.risk_usd)}. {p.why}
      </div>
      {advice && (
        <div className="note warn" style={{ marginTop: 0, marginBottom: 10 }}>
          Har du ikke lukket i MT5 endnu? {advice}
        </div>
      )}
      <div className="form">
        <label>
          EXITKURS
          <input
            className="inp"
            inputMode="decimal"
            value={exit}
            onChange={(ev) => {
              setExit(ev.target.value);
              const v = parse(ev.target.value);
              if (!pnlTouched && v > 0 && Number.isFinite(est(v))) setPnl(est(v).toFixed(2));
            }}
          />
        </label>
        <label>
          RESULTAT I $ (fra MT5, inkl. kommission/swap)
          <input
            className="inp"
            inputMode="decimal"
            value={pnl}
            onChange={(ev) => {
              setPnlTouched(true);
              setPnl(ev.target.value);
            }}
          />
        </label>
        <label>
          ÅRSAG
          <select className="inp" value={reason} onChange={(ev) => setReason(ev.target.value)}>
            {["Model-exit", "Tidsstop", "Stop-loss", "PASS", "Manuel"].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label>
          R-MULTIPEL
          <input
            className="inp"
            readOnly
            value={valid && p.t.risk_usd > 0 ? `${pl / p.t.risk_usd >= 0 ? "+" : ""}${num(pl / p.t.risk_usd)}R` : "–"}
          />
        </label>
        <label className="full">
          NOTE (valgfri)
          <input className="inp" value={note} maxLength={200} onChange={(ev) => setNote(ev.target.value)} />
        </label>
        <label className="full check">
          <input type="checkbox" checked={apply} onChange={(ev) => setApply(ev.target.checked)} />
          <span>
            Læg resultatet til balancen: {usd(props.account.balance)} → {valid ? usd(props.account.balance + pl) : "–"}{" "}
            {valid && <span className={pl >= 0 ? "up" : "dn"}>({signedUsd(pl)})</span>}
          </span>
        </label>
      </div>
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        <button
          className="btn danger"
          style={{ marginRight: "auto" }}
          disabled={props.busy}
          onClick={props.onDelete}
          title="Fjern handlen uden at ændre balancen"
        >
          SLET (FEJLREGISTRERET)
        </button>
        <button className="btn" onClick={props.onClose}>
          ANNULLÉR
        </button>
        <button
          className="btn pri"
          disabled={!valid || props.busy}
          onClick={() => props.onSubmit({ exitPx: ex, pnlUsd: pl, reason, note, applyToBalance: apply })}
        >
          {props.busy ? "GEMMER…" : "GEM LUKNING"}
        </button>
      </div>
    </Modal>
  );
}

// ── Balance / indstillinger ───────────────────────────────────────────────
export function SettingsModal(props: {
  name: string;
  account: AccountSettings;
  focusBalance: boolean;
  canArchive: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: (patch: Partial<AccountSettings>, name: string) => void;
  onArchive: () => void;
  onClose: () => void;
}) {
  const a = props.account;
  const [name, setName] = useState(props.name);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [balance0] = useState(() => a.balance.toFixed(2));
  const [f, setF] = useState({
    balance: balance0,
    acctSize: String(a.acctSize),
    targetPct: String(a.targetPct),
    maxLossPct: String(a.maxLossPct),
    dayLossPct: String(a.dayLossPct),
    safetyUsd: String(a.safetyUsd),
    kCush: String(Math.round(a.kCush * 1000) / 10),
    capPct: String(Math.round(a.capPct * 10000) / 100),
    lotStep: String(a.lotStep),
    maxOpen: String(a.maxOpen),
    phase: a.phase,
    accType: a.accType,
    stressCap: a.stressCap === false ? "0" : "1",
  });
  const set = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF((p) => ({ ...p, [k]: ev.target.value }));
  const field = (k: keyof typeof f, label: string, full = false) => (
    <label className={full ? "full" : undefined}>
      {label}
      <input className="inp" inputMode="decimal" value={f[k]} onChange={set(k)} />
    </label>
  );
  const phases = PHASES.some((p) => p.id === f.phase) ? PHASES : [...PHASES, { id: f.phase, label: f.phase, short: f.phase, targetPct: a.targetPct }];
  const capNum = parse(f.capPct);
  const openNum = parse(f.maxOpen);
  const dayRisk = capNum * openNum;
  const submit = () =>
    props.onSubmit(
      {
        // Kun hvis feltet er rettet: MT5 kan have ændret balancen, mens dialogen var åben
        ...(f.balance === balance0 ? {} : { balance: parse(f.balance) }),
        acctSize: parse(f.acctSize),
        targetPct: parse(f.targetPct),
        maxLossPct: parse(f.maxLossPct),
        dayLossPct: parse(f.dayLossPct),
        safetyUsd: parse(f.safetyUsd),
        kCush: parse(f.kCush) / 100,
        capPct: capNum / 100,
        lotStep: parse(f.lotStep),
        maxOpen: Math.round(openNum),
        phase: f.phase,
        accType: f.accType,
        stressCap: f.stressCap === "1",
      },
      name,
    );
  const gapLossPct = capNum * STRESS_STOP_R;
  const gapOff = f.stressCap === "0";
  return (
    <Modal title={props.focusBalance ? `OPDATÉR BALANCE · ${props.name}` : `KONTO · ${props.name}`} onClose={props.onClose}>
      <div className="form">
        {field("balance", "DIN BALANCE NU ($) — fra MT5", true)}
        {!props.focusBalance && (
          <>
            <label className="full">
              KONTONAVN
              <input className="inp" value={name} maxLength={40} onChange={(ev) => setName(ev.target.value)} />
            </label>
            <label>
              FASE
              <select
                className="inp"
                value={f.phase}
                onChange={(ev) => {
                  const v = ev.target.value;
                  const ph = PHASES.find((x) => x.id === v);
                  setF((p) => ({ ...p, phase: v, targetPct: ph ? String(ph.targetPct) : p.targetPct }));
                }}
              >
                {phases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              KONTOTYPE
              <select className="inp" value={f.accType} onChange={set("accType")}>
                <option value="">ukendt</option>
                <option value="Swing">Swing</option>
                <option value="Normal">Normal</option>
              </select>
            </label>
            {field("acctSize", "KONTOSTØRRELSE ($)")}
            {field("targetPct", "PROFIT TARGET (%) — 0 = funded")}
            {field("maxLossPct", "MAX LOSS (%)")}
            {field("dayLossPct", "MAX DAILY LOSS (%)")}
            {field("safetyUsd", "SIKKERHEDSMARGIN OVER GULV ($)")}
            {field("kCush", "RISIKO PR. HANDEL (% AF BUFFER)")}
            {field("capPct", "LOFT PR. HANDEL (% AF KONTO)")}
            {field("maxOpen", "MAKS ÅBNE HANDLER")}
            {field("lotStep", "LOT-STEP")}
            <label>
              GAP-SIKRING
              <select className="inp" value={f.stressCap} onChange={set("stressCap")}>
                <option value="1">til · tåler 1R gap (højst 2,2 %)</option>
                <option value="0">fra · loftet bestemmer</option>
              </select>
            </label>
          </>
        )}
      </div>
      {!props.focusBalance && gapOff && isNum(gapLossPct) && (
        <div className="note warn">
          Gap-sikringen er slået fra. Fyldes et stop 1R forbi stopkursen, koster handlen op til {num(gapLossPct, 1)} % af kontoen
          {gapLossPct > parse(f.dayLossPct) ? `, og det er over det daglige tabsloft på ${f.dayLossPct} % — så er kontoen tabt` : ""}. Det værste
          stop i 13 års backtest lå under 0,1R forbi stoppet.
        </div>
      )}
      {!props.focusBalance && isNum(dayRisk) && dayRisk > parse(f.dayLossPct) - 0.5 && (
        <div className="note warn">
          {num(openNum, 0)} handler × {num(capNum, 1)} % = {num(dayRisk, 1)} % på en dårlig dag. Det er for tæt på det daglige tabsloft på{" "}
          {f.dayLossPct} %. Sænk loftet eller antallet af åbne handler.
        </div>
      )}
      {confirmArchive && (
        <div className="note warn">
          Kontoen og dens journal skjules. Brug det, når en challenge er bestået, tabt eller solgt. Kontoen må ikke have åbne handler.
        </div>
      )}
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        {!props.focusBalance && props.canArchive && (
          <button
            className="btn danger"
            style={{ marginRight: "auto" }}
            disabled={props.busy}
            onClick={() => (confirmArchive ? props.onArchive() : setConfirmArchive(true))}
          >
            {confirmArchive ? "BEKRÆFT: ARKIVÉR" : "ARKIVÉR KONTO"}
          </button>
        )}
        <button className="btn" onClick={props.onClose}>
          ANNULLÉR
        </button>
        <button className="btn pri" disabled={props.busy} onClick={submit}>
          {props.busy ? "GEMMER…" : "GEM"}
        </button>
      </div>
    </Modal>
  );
}

// ── Ny konto ──────────────────────────────────────────────────────────────
const CAPS = [0.01, 0.015, 0.022, 0.03];

function uniqueName(base: string, taken: string[]): string {
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  for (let i = 2; i < 100; i++) if (!lower.has(`${base} #${i}`.toLowerCase())) return `${base} #${i}`;
  return base;
}

export function NewAccountModal(props: {
  snap: Snapshot;
  edge: "own" | "tv";
  existingNames: string[];
  busy: boolean;
  error: string | null;
  onSubmit: (inp: NewAccountInput) => void;
  onClose: () => void;
}) {
  const [size, setSize] = useState(100000);
  const [customStr, setCustomStr] = useState("");
  const [phase, setPhase] = useState<Phase>("Challenge");
  const [accType, setAccType] = useState("Swing");
  const [cap, setCap] = useState(0.022);
  const [name, setName] = useState("");
  const [balStr, setBalStr] = useState("");

  const acctSize = customStr.trim() ? parse(customStr) : size;
  const balance = balStr.trim() ? parse(balStr) : acctSize;
  const validSize = isNum(acctSize) && acctSize >= 1000 && acctSize <= 2_000_000;
  const validBal = validSize && isNum(balance) && balance > acctSize * 0.9 && balance <= acctSize * 2;
  const finalName = name.trim() || uniqueName(`FTMO ${sizeLabel(acctSize)}`, props.existingNames);

  const { snap, edge } = props;
  const preview = useMemo(() => {
    if (!validBal) return null;
    const st = newAccountSettings({ acctSize, phase, accType, capPct: cap, balance });
    const budget = riskBudget(st, 0);
    const eur = snap.syms.find((x) => x.sym === "EURUSD") ?? null;
    const eurLots = eur ? sizeLots(budget.riskUsd, eur.stopDistNext, eur.usdPerUnit, st) : null;
    const own = snap.portfolio.all.expR;
    const shift = edge === "tv" && isNum(own) ? TV_REFERENCE.expR - own : 0;
    const pool = mcPool(snap, st, shift);
    const base = {
      acctSize,
      maxLossPct: st.maxLossPct,
      safetyUsd: st.safetyUsd,
      kCush: st.kCush,
      capPct: st.capPct,
      lotStep: st.lotStep,
      samples: pool.samples,
      tradesPerYear: pool.tradesPerYear,
      horizon: Math.round(5 * pool.tradesPerYear),
      paths: 1500,
      block: 8,
      keep: 0,
    };
    const cur = simulateChallenge({ ...base, balance, targetPct: st.targetPct > 0 ? st.targetPct : 1e6, seed: 7 });
    const p2 = phase === "Challenge" ? simulateChallenge({ ...base, balance: acctSize, targetPct: 5, seed: 8 }) : null;
    return { st, budget, eur, eurLots, cur, p2 };
  }, [validBal, acctSize, phase, accType, cap, balance, snap, edge]);

  const submit = () => props.onSubmit({ name: finalName, acctSize, phase, accType, capPct: cap, balance });

  return (
    <Modal title="NY KONTO" wide onClose={props.onClose}>
      <div className="form">
        <div className="field full">
          KONTOSTØRRELSE
          <div className="pick" role="group" aria-label="Kontostørrelse">
            {ACCOUNT_SIZES.map((n) => (
              <button
                key={n}
                type="button"
                className={cls(!customStr.trim() && size === n && "on")}
                onClick={() => {
                  setSize(n);
                  setCustomStr("");
                }}
              >
                {sizeLabel(n)}
              </button>
            ))}
            <input
              className="inp"
              style={{ width: 130 }}
              inputMode="decimal"
              placeholder="andet beløb"
              aria-label="Andet beløb i dollar"
              value={customStr}
              onChange={(ev) => setCustomStr(ev.target.value)}
            />
          </div>
        </div>
        <div className="field full">
          FASE
          <div className="pick" role="group" aria-label="Fase">
            {PHASES.map((p) => (
              <button key={p.id} type="button" className={cls(phase === p.id && "on")} onClick={() => setPhase(p.id)}>
                {p.id}
                <small>{p.short}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          KONTOTYPE HOS FTMO
          <div className="pick" role="group" aria-label="Kontotype">
            {["Swing", "Normal"].map((x) => (
              <button key={x} type="button" className={cls(accType === x && "on")} onClick={() => setAccType(x)}>
                {x}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          LOFT PR. HANDEL
          <div className="pick" role="group" aria-label="Risiko-loft">
            {CAPS.map((c) => (
              <button key={c} type="button" className={cls(cap === c && "on")} onClick={() => setCap(c)}>
                {short(c * 100)} %
                <small>{gapSafe(c, 5) ? `maks ${newAccountSettings({ acctSize: 10000, phase: "Challenge", accType: "", capPct: c }).maxOpen} åbne` : "uden gap-sikring"}</small>
              </button>
            ))}
          </div>
        </div>
        <label>
          KONTONAVN
          <input className="inp" value={name} maxLength={40} placeholder={finalName} onChange={(ev) => setName(ev.target.value)} />
        </label>
        <label>
          STARTBALANCE — kun hvis kontoen er i gang
          <input
            className="inp"
            inputMode="decimal"
            value={balStr}
            placeholder={isNum(acctSize) ? acctSize.toFixed(2) : ""}
            onChange={(ev) => setBalStr(ev.target.value)}
          />
        </label>
      </div>

      {preview ? (
        <div className="preview">
          <div className="rows">
            <span className="k">Risiko pr. handel</span>
            <span className="v amber b">
              {usd(preview.budget.riskUsd)} <span className="dim">({short(cap * 100)}% af konto)</span>
            </span>
            {preview.eur && (
              <>
                <span className="k">EURUSD-signal i dag</span>
                <span className="v">
                  {preview.eurLots?.ok ? `${fmtLots(preview.eurLots.lots)} lot` : "for lille"}{" "}
                  <span className="dim">stop {num(preview.eur.stopDistNext / preview.eur.pip, 0)} pips</span>
                </span>
              </>
            )}
            <span className="k">Maks åbne handler</span>
            <span className="v">
              {preview.st.maxOpen}{" "}
              <span className={preview.st.maxOpen * cap * 100 * STRESS_STOP_R > preview.st.dayLossPct ? "dn" : "dim"}>
                stress {num(preview.st.maxOpen * cap * 100 * STRESS_STOP_R, 1)} % på en dag (loft {preview.st.dayLossPct} %)
              </span>
            </span>
            <span className="k">Gulv / target</span>
            <span className="v">
              {usd(preview.budget.hardFloor, 0)} / {isNum(preview.budget.passLevel) ? usd(preview.budget.passLevel, 0) : "intet target"}
            </span>
            <hr />
            {phase === "Funded" ? (
              <>
                <span className="k">P(miste kontoen inden 5 år)</span>
                <span className="v b cyan">
                  {pct(preview.cur.pDead * 100, 0)}
                </span>
              </>
            ) : (
              <>
                <span className="k">P(bestå {phase === "Challenge" ? "fase 1" : "fase 2"} inden 5 år)</span>
                <span className="v b">
                  {pct(preview.cur.pPass * 100, 0)}{" "}
                  <span className="dim">{isNum(preview.cur.medYearsToPass) ? `median ${num(preview.cur.medYearsToPass, 1)} år` : ""}</span>
                </span>
              </>
            )}
            {preview.p2 && (
              <>
                <span className="k">P(funded · begge faser)</span>
                <span className="v b cyan">
                  {pct(preview.cur.pPass * preview.p2.pPass * 100, 0)}
                </span>
              </>
            )}
          </div>
          <div className="note">
            Monte Carlo med {edge === "tv" ? `TradingViews edge (+${TV_REFERENCE.expR.toFixed(3)}R)` : "terminalens egne data"} · 1.500 stier.
            Skift antagelse i Monte Carlo-panelet.
          </div>
        </div>
      ) : (
        <div className="err">Vælg en størrelse mellem $1.000 og $2.000.000, og en startbalance over gulvet (90 %).</div>
      )}
      {!gapSafe(cap, 5) && (
        <div className="note warn">
          {short(cap * 100)} % er uden gap-sikring: fyldes et stop 1R forbi stopkursen, koster det {num(cap * 100 * STRESS_STOP_R, 1)} % og dermed
          kontoen. Til gengæld går det hurtigere. Brug det i Challenge og Verification, ikke på en funded konto.
        </div>
      )}
      <div className="note">
        Strategien holder handler over weekenden. Vælg Swing hos FTMO, hvis den normale konto ikke tillader det i den fase, du
        handler — tjek reglerne på ftmo.com.
      </div>
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        <button className="btn" onClick={props.onClose}>
          ANNULLÉR
        </button>
        <button className="btn pri" disabled={!preview || props.busy} onClick={submit}>
          {props.busy ? "OPRETTER…" : "OPRET KONTO"}
        </button>
      </div>
    </Modal>
  );
}

// ── Hjælp ─────────────────────────────────────────────────────────────────
export function HelpModal({ snap, onClose }: { snap: Snapshot; onClose: () => void }) {
  const p = snap.params;
  return (
    <Modal title="HJÆLP · DAGLIG RUTINE" wide onClose={onClose}>
      <div className="help">
        <h4>DAGLIG RUTINE</h4>
        <ol>
          <li>
            Åbn terminalen én gang om dagen: efter kl. 00:10 dansk tid eller næste morgen. Dagsbaren lukker 17:00 New York (normalt
            23:00 dansk tid).
          </li>
          <li>
            Står der en ordre under <code>HANDLINGER</code>, åbner du den i MT5 med præcis de viste lots og stop loss. Tryk derefter{" "}
            <code>REGISTRÉR</code> og ret entrykursen til din faktiske fyldning.
          </li>
          <li>
            Står der <code>✕ LUK</code>, lukker du positionen i MT5 og registrerer resultatet. Balancen og dermed lots på næste signal
            opdateres automatisk.
          </li>
          <li>
            Står der <code>AFVENT</code>, skal du ikke gøre noget.
          </li>
        </ol>
        <h4>FLERE KONTI</h4>
        <p>
          Skift konto og opret nye under <code>KONTO ▾</code> øverst. Hvert signal viser lots for alle konti; registrér handlen på hver
          konto, du åbner den på. Buffer, risiko og maks åbne handler regnes pr. konto. Arkivér en konto under <code>INDSTIL</code>, når
          den er bestået eller tabt.
        </p>
        <h4>UNDGÅ ROLLOVER</h4>
        <p>
          Mellem ca. 23:00 og 00:10 dansk tid er spreadet meget bredt. Vent til det er normalt igen, før du lægger en ordre.
        </p>
        <h4>STRATEGIEN</h4>
        <ul>
          <li>
            Trend: gennemsnit af tanh(vol-skaleret log-afkast) over {p.lb1}/{p.lb2}/{p.lb3} dage. Over +{p.regimeThr} = optrend, under −
            {p.regimeThr} = nedtrend.
          </li>
          <li>
            Pullback: z = (close − SMA{p.meanLen}) / ATR{p.atrLen}. Køb når z &lt; −{p.zIn} i optrend, sælg når z &gt; +{p.zIn} i
            nedtrend.
          </li>
          <li>
            Exit: close krydser SMA{p.exitLen}, tidsstop efter {p.maxBars} bars, eller katastrofe-stop {p.stopAtr} × ATR fra signalets
            close.
          </li>
          <li>Der er ingen fast take profit. PASS-niveauet er kursen, hvor kontoen rammer target med de viste lots.</li>
        </ul>
        <h4>RISIKO (CPPI)</h4>
        <p>
          Buffer = balance − (gulv + sikkerhedsmargin) − risiko i åbne handler. Hver ny handel risikerer en fjerdedel af bufferen, dog
          højst loftet (fx 2 % af kontoen). Risikoen skrumper automatisk, når du nærmer dig gulvet, og porteføljen overlever selv ekstreme
          gaps uden FTMO-brud.
        </p>
        <h4>FUNKTIONER (SKRIV KODEN + ENTER)</h4>
        <p>
          Som på en Bloomberg-terminal: skriv en kode i kommandolinjen og tryk Enter. Et par foran koden vælger parret, fx{" "}
          <code>EURUSD HP</code>. Forslag vises, mens du skriver; pil ned og Enter vælger.
        </p>
        <div className="fnhelp">
          {(["MARKED", "AKTIER", "ANALYSE", "KONTO", "SYSTEM"] as const).map((g) => (
            <div key={g}>
              <div className="sub-h">{g}</div>
              {FUNCTIONS.filter((f) => f.group === g).map((f) => (
                <div key={f.code} className="row">
                  <code>{f.code}</code>
                  <span>{f.desc}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <h4>TASTER</h4>
        <ul>
          <li>
            <code>EURUSD</code> + Enter: vis parret i chartet. <code>[</code> og <code>]</code> bladrer mellem par.
          </li>
          <li>
            <code>/</code> fokuserer kommandolinjen, <code>1</code>–<code>8</code> hopper til panelerne, <code>ESC</code> lukker et vindue.
          </li>
        </ul>
        <h4>DATA</h4>
        <p>
          Timebars samles til dagsbars med close 17:00 New York, samme snit som OANDA på TradingView og FTMOs MT5-server. Fejlticks og
          rollover-timens spread-spikes filtreres fra.
        </p>
      </div>
    </Modal>
  );
}

// ── Skift fase (Challenge → Verification → Funded) ──────────────────────────
export function PhaseModal(props: {
  name: string;
  account: AccountSettings;
  busy: boolean;
  error: string | null;
  onSubmit: (patch: Partial<AccountSettings>, label: string) => void;
  onClose: () => void;
}) {
  const a = props.account;
  const order = PHASES.map((p) => p.id as string);
  const cur = order.indexOf(a.phase);
  // Forslag: næste fase, hvis kontoen har nået sit target; ellers den nuværende
  const reached = a.targetPct > 0 && a.balance >= a.acctSize * (1 + a.targetPct / 100);
  const [phase, setPhase] = useState<Phase>(PHASES[Math.min(PHASES.length - 1, Math.max(0, reached ? cur + 1 : cur))].id);
  const forward = order.indexOf(phase) > cur;
  const [fresh, setFresh] = useState<boolean | null>(null);
  const [rules, setRules] = useState(true);
  const isFresh = fresh ?? forward;
  const rec = recommendedRules({ ...a, balance: isFresh ? a.acctSize : a.balance }, phase);
  const patch = phasePatch(a, phase, { fresh: isFresh, rules });
  const after = { ...a, ...patch };
  const budget = riskBudget(after, 0);
  const ph = PHASES.find((p) => p.id === phase) ?? PHASES[0];
  const same = phase === a.phase && !isFresh && (!rules || (a.capPct === rec.capPct && Math.abs(a.kCush - rec.kCush) < 1e-9 && a.stressCap === rec.stressCap && a.maxOpen === rec.maxOpen));
  return (
    <Modal title={`FASE · ${props.name}`} wide onClose={props.onClose}>
      <div className="phase-steps big" role="group" aria-label="Fase">
        {PHASES.map((p, i) => (
          <button key={p.id} type="button" className={cls(phase === p.id && "on", p.id === a.phase && "cur")} aria-pressed={phase === p.id} onClick={() => setPhase(p.id)}>
            <b>{i + 1}</b>
            <span>
              {p.id.toUpperCase()}
              <small>{p.targetPct > 0 ? `mål +${p.targetPct} %` : "ingen mål · udbetaling"}</small>
            </span>
            {p.id === a.phase && <i>NU</i>}
          </button>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={isFresh} onChange={(e) => setFresh(e.target.checked)} />
        <span>
          Ny konto fra FTMO: start balancen forfra på {usd(a.acctSize, 0)}
          <small>Slå til, når du har bestået en fase og fået en ny konto. Slå fra, hvis du bare retter fasen på den samme konto.</small>
        </span>
      </label>
      <label className="check">
        <input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} />
        <span>
          Brug de anbefalede risikoregler for fasen ({rec.label})
          <small>
            Loft {short(rec.capPct * 100)} % · {num(rec.kCush * 100, 0)} % af bufferen · maks {rec.maxOpen} åben · gap-sikring {rec.stressCap ? "til" : "fra"}
          </small>
        </span>
      </label>
      <div className="preview">
        <div className="rows">
          <span className="k">Fase</span>
          <span className="v white b">
            {a.phase} → {ph.id}
          </span>
          <span className="k">Balance</span>
          <span className="v">{usd(after.balance)}</span>
          <span className="k">Gulv / target</span>
          <span className="v">
            {usd(budget.hardFloor, 0)} / {isNum(budget.passLevel) ? usd(budget.passLevel, 0) : "intet target"}
          </span>
          <span className="k">Risiko pr. handel</span>
          <span className="v amber b">{usd(budget.riskUsd)}</span>
        </div>
      </div>
      {phase === "Funded" ? (
        <div className="note">På en funded konto koster et brud kontoen og udbetalingerne. Derfor den lave risiko med gap-sikring.</div>
      ) : (
        <div className="note">
          I Challenge og Verification koster et brud kun gebyret, så reglerne er sat til at nå target hurtigere. Er der under en tredjedel af
          bufferen tilbage, bruges 67 % af bufferen pr. handel, ellers kan kontoen ikke nå target.
        </div>
      )}
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        <button className="btn" onClick={props.onClose}>
          ANNULLÉR
        </button>
        <button className="btn pri" disabled={props.busy || same} onClick={() => props.onSubmit(patch, ph.id)}>
          {props.busy ? "GEMMER…" : same ? "INGEN ÆNDRING" : "GEM FASE"}
        </button>
      </div>
    </Modal>
  );
}

// ── Pine-scripts (genereres ved hver åbning → altid seneste version) ──────────
type PineModule = typeof import("@/lib/pine");

export function PineModal(props: { input: import("@/lib/pine").PineInput; onCopied: (msg: string) => void; onClose: () => void }) {
  const [mod, setMod] = useState<PineModule | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    import("@/lib/pine").then((m) => {
      if (alive) setMod(m);
    });
    return () => {
      alive = false;
    };
  }, []);
  const scripts = useMemo(() => {
    if (!mod) return [];
    return [
      {
        id: "strategy",
        title: "FTMO-QS",
        kind: "strategi · ét chart",
        desc: "Signal, stop, lots til din konto og FTMO-simulator på det chart, du står på.",
        code: mod.strategyScript(props.input),
      },
      {
        id: "scanner",
        title: "FTMO-QS Scanner",
        kind: `indikator · ${props.input.symbols.length} par`,
        desc: "Én tabel med alle par, lots til din konto, backtest med omkostninger og swap, og én samlet alert.",
        code: mod.scannerScript(props.input),
      },
    ];
  }, [mod, props.input]);
  const version = mod ? mod.pineVersion(props.input) : "…";

  const copy = async (id: string, title: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(id);
      setFailed(null);
      props.onCopied(`${title} ${version} kopieret — sæt ind i TradingViews Pine Editor`);
    } catch {
      setFailed(id);
    }
  };

  return (
    <Modal title={`PINE-SCRIPTS · ${version}`} wide onClose={props.onClose}>
      <div className="note" style={{ marginTop: 0 }}>
        Scriptene bygges i det øjeblik, du åbner dette vindue, ud fra terminalens aktuelle model, par, omkostninger og din konto (
        {usd(props.input.account.balance)}). Kopiér igen, når modellen eller balancen ændres — versionen øverst i scriptet viser, hvilken du har.
      </div>
      {!mod && <div className="dim" style={{ marginTop: 10 }}>Bygger scripts…</div>}
      {scripts.map((s) => (
        <div key={s.id} className="pine-block">
          <div className="pine-head">
            <div>
              <div className="white b">{s.title}</div>
              <div className="dim" style={{ fontSize: 10.5 }}>
                {s.kind} · {s.code.split("\n").length} linjer
              </div>
            </div>
            <button className={cls("btn", copied === s.id ? "" : "pri")} onClick={() => copy(s.id, s.title, s.code)}>
              {copied === s.id ? "✓ KOPIERET" : "KOPIÉR SCRIPT"}
            </button>
          </div>
          <div className="note" style={{ marginTop: 4 }}>{s.desc}</div>
          {failed === s.id && <div className="err">Kunne ikke kopiere automatisk. Markér teksten herunder og kopiér manuelt (⌘C).</div>}
          <pre className="pine-code" tabIndex={0} aria-label={`${s.title} kildekode`}>
            {s.code}
          </pre>
        </div>
      ))}
      <div className="help" style={{ marginTop: 12 }}>
        <h4>SÅDAN SÆTTER DU DET IND I TRADINGVIEW</h4>
        <ol>
          <li>Tryk KOPIÉR SCRIPT.</li>
          <li>
            Åbn <code>Pine Editor</code> nederst i TradingView. Har du scriptet i forvejen, så åbn det; ellers vælg en ny tom indikator eller strategi.
          </li>
          <li>
            Markér alt (⌘A), sæt ind (⌘V) og tryk <code>Save</code>.
          </li>
          <li>
            Har du det gamle script på chartet, så fjern det og tilføj det igen (eller Indstillinger → Defaults → Reset settings), så de nye
            standardværdier bruges.
          </li>
          <li>Opret alerts igen bagefter — en alert husker indstillingerne fra da den blev oprettet.</li>
        </ol>
      </div>
    </Modal>
  );
}
