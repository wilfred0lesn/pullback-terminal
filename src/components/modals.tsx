"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { NewAccountInput } from "@/app/actions";
import { closeStart, settingsPatch, settingsText } from "./calc/forms";
import { parseMoney, parseNumber } from "./calc/parse";
import { StrokeKey } from "./sheet/StrokeKey";
import { CLOSE_REASONS, codeText, exitReason } from "./storedText";
import { bare, whyOf } from "./terminal/model";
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
import { cls, isNum, lots as fmtLots, num, pct, px, rMult, short, signedUsd, sizeLabel, usd } from "@/lib/format";
import { FN_GROUPS, FUNCTIONS } from "@/lib/functions";
import { simulateChallenge } from "@/lib/quant/montecarlo";
import { riskBudget, sizeLots } from "@/lib/quant/sizing";
import type { Snapshot } from "@/lib/snapshot";
import { execAdvice } from "@/lib/time";

export function Modal(props: { title: string; onClose: () => void; wide?: boolean; size?: "wide" | "xl"; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return props.onClose();
      if (e.key !== "Tab" || !box.current) return;
      // Tab bliver i dialogen
      const all = [...box.current.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex='0']")].filter((x) => !x.matches(":disabled") && x.checkVisibility());
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      if (all.length && (document.activeElement === edge || !box.current.contains(document.activeElement))) {
        e.preventDefault();
        (e.shiftKey ? all[all.length - 1] : all[0]).focus();
      }
    };
    window.addEventListener("keydown", onKey);
    (box.current?.querySelector<HTMLElement>(".modal-b :is(input, select, button.pri)") ?? box.current?.querySelector<HTMLElement>(".modal-h button"))?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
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
          <h2>{props.title}</h2>
          <button type="button" onClick={props.onClose}>
            Close <kbd>Esc</kbd>
          </button>
        </div>
        <div className="modal-b">{props.children}</div>
      </div>
    </div>
  );
}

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

  const l = parseNumber(lotsStr);
  const e = parseNumber(entry);
  const st = parseNumber(stop);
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
    <Modal title={t ? `Register ${t.side > 0 ? "buy" : "sell"} ${t.s.sym}` : "Register a manual trade"} onClose={props.onClose}>
      <div className="form">
        {props.accounts.length > 1 && (
          <label className="full">
            Account
            <select className="inp" value={acc.id} onChange={(ev) => pickAccount(ev.target.value)}>
              {props.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {usd(a.settings.balance, 0)}
                  {a.lots !== null ? ` · ${fmtLots(a.lots)} lots` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Pair
          <select className="inp" value={symbol} disabled={!!t} onChange={(ev) => setSymbol(ev.target.value)}>
            {props.snap.syms.map((x) => (
              <option key={x.sym} value={x.sym}>
                {x.sym}
              </option>
            ))}
          </select>
        </label>
        <label>
          Direction
          <select className="inp" value={side} disabled={!!t} onChange={(ev) => setSide(Number(ev.target.value) > 0 ? 1 : -1)}>
            <option value={1}>Buy</option>
            <option value={-1}>Sell</option>
          </select>
        </label>
        <label>
          Lots (as in MT5)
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
          Your entry price from MT5
          <input
            className="inp"
            inputMode="decimal"
            value={entry}
            placeholder={feedPx !== null ? `feed ${feedPx.toFixed(digits)}` : ""}
            onChange={(ev) => setEntry(ev.target.value)}
          />
        </label>
        <label>
          Stop loss
          <input className="inp" inputMode="decimal" value={stop} onChange={(ev) => setStop(ev.target.value)} />
        </label>
        <label>
          Risk to the stop
          <input className="inp" readOnly value={Number.isFinite(risk) ? usd(risk) : "–"} style={{ color: over ? "var(--amber)" : undefined }} />
        </label>
        <label className="full">
          Note (optional)
          <input className="inp" value={note} maxLength={200} onChange={(ev) => setNote(ev.target.value)} />
        </label>
      </div>
      {!entry && <div className="note">Type the price from MT5 (Positions → the trade), not the feed&apos;s price.</div>}
      {advice && <div className="note warn">{advice}</div>}
      {wrongSide && <div className="err">The stop is on the wrong side of the entry for a {side > 0 ? "buy" : "sell"}.</div>}
      {over && !wrongSide && (
        <div className="note warn">
          The risk ({usd(risk)}) is over the budget for {acc.name} ({usd(acc.budgetUsd)}). Use fewer lots if the price has moved away from the signal.
        </div>
      )}
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        <button className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button
          className="btn pri"
          disabled={!valid || props.busy}
          onClick={() =>
            props.onSubmit({ accountId: acc.id, symbol, side, lots: l, entryPx: e, stopPx: st, signalDate: t?.s.day ?? null, note })
          }
        >
          {props.busy ? "Saving…" : "Save trade"}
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
  const [start] = useState(() => closeStart(p));
  const { stopHit, px: startPx } = start;
  const usdPer = p.s?.usdPerUnit ?? NaN;
  const est = (exit: number) => (exit - p.t.entry_px) * p.t.side * p.t.lots * props.account.lotUnits * usdPer;
  const [exit, setExit] = useState(startPx.toFixed(digits));
  const [pnl, setPnl] = useState(Number.isFinite(est(startPx)) ? est(startPx).toFixed(2) : "");
  const [pnlTouched, setPnlTouched] = useState(false);
  const [reason, setReason] = useState<string>(start.reason);
  const [apply, setApply] = useState(true);
  const [note, setNote] = useState("");
  const [advice] = useState(() => (stopHit ? null : execAdvice(Date.now())));

  const ex = parseNumber(exit);
  const pl = parseMoney(pnl);
  const valid = ex > 0 && Number.isFinite(pl);

  return (
    <Modal title={`Close ${p.t.side > 0 ? "buy" : "sell"} in ${p.t.symbol}, ${fmtLots(p.t.lots)} lots`} onClose={props.onClose}>
      <div className="note" style={{ marginTop: 0, marginBottom: 10 }}>
        {props.accountName ? `Account ${props.accountName} · ` : ""}Entry {px(p.t.entry_px, digits)} ·{" "}
        {bare(p) ? <b className="pa-alarm">no stop</b> : `stop ${px(p.t.stop_px, digits)} · risk ${usd(p.t.risk_usd)}`}. {whyOf(p)}
      </div>
      {advice && (
        <div className="note warn" style={{ marginTop: 0, marginBottom: 10 }}>
          Not closed in MT5 yet? {advice}
        </div>
      )}
      <div className="form">
        <label>
          Exit price
          <input
            className="inp"
            inputMode="decimal"
            value={exit}
            onChange={(ev) => {
              setExit(ev.target.value);
              const v = parseNumber(ev.target.value);
              if (!pnlTouched && v > 0 && Number.isFinite(est(v))) setPnl(est(v).toFixed(2));
            }}
          />
        </label>
        <label>
          Result in $ (from MT5, incl. commission and swap)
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
          Reason
          <select className="inp" value={reason} onChange={(ev) => setReason(ev.target.value)}>
            {CLOSE_REASONS.map((r) => (
              <option key={r} value={r}>
                {exitReason(r)}
              </option>
            ))}
          </select>
        </label>
        <label>
          R multiple
          <input
            className="inp"
            readOnly
            value={valid && !bare(p) && p.t.risk_usd > 0 ? `${pl / p.t.risk_usd >= 0 ? "+" : ""}${num(pl / p.t.risk_usd)} R` : "–"}
          />
        </label>
        <label className="full">
          Note (optional)
          <input className="inp" value={note} maxLength={200} onChange={(ev) => setNote(ev.target.value)} />
        </label>
        <label className="full check">
          <input type="checkbox" checked={apply} onChange={(ev) => setApply(ev.target.checked)} />
          <span>
            Add the result to the balance: {usd(props.account.balance)} → {valid ? usd(props.account.balance + pl) : "–"}{" "}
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
          title="Remove the trade without changing the balance"
        >
          Delete (registered by mistake)
        </button>
        <button className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button
          className="btn pri"
          disabled={!valid || props.busy}
          onClick={() => props.onSubmit({ exitPx: ex, pnlUsd: pl, reason, note, applyToBalance: apply })}
        >
          {props.busy ? "Saving…" : "Save the close"}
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
  const [first] = useState(() => settingsText(a));
  const [f, setF] = useState({
    ...first,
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
  const capNum = parseNumber(f.capPct);
  const openNum = parseNumber(f.maxOpen);
  const dayNum = parseNumber(f.dayLossPct);
  const dayRisk = capNum * openNum;
  const patch = settingsPatch(first, f);
  const submit = () => patch && props.onSubmit({ ...patch, phase: f.phase, accType: f.accType, stressCap: f.stressCap === "1" }, name);
  const gapLossPct = capNum * STRESS_STOP_R;
  const gapOff = f.stressCap === "0";
  return (
    <Modal title={props.focusBalance ? `Update balance · ${props.name}` : `Account · ${props.name}`} onClose={props.onClose}>
      <div className="form">
        {field("balance", "Your balance now in $, from MT5", true)}
        {!props.focusBalance && (
          <>
            <label className="full">
              Account name
              <input className="inp" value={name} maxLength={40} onChange={(ev) => setName(ev.target.value)} />
            </label>
            <label>
              Phase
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
              Account type
              <select className="inp" value={f.accType} onChange={set("accType")}>
                <option value="">not known</option>
                <option value="Swing">Swing</option>
                <option value="Normal">Normal</option>
              </select>
            </label>
            {field("acctSize", "Account size ($)")}
            {field("targetPct", "Profit target (%), 0 = funded")}
            {field("maxLossPct", "Max loss (%)")}
            {field("dayLossPct", "Max daily loss (%)")}
            {field("safetyUsd", "Safety margin above the floor ($)")}
            {field("kCush", "Risk per trade (% of buffer)")}
            {field("capPct", "Cap per trade (% of account)")}
            {field("maxOpen", "Max open trades")}
            {field("lotStep", "Lot step")}
            <label>
              Gap protection
              <select className="inp" value={f.stressCap} onChange={set("stressCap")}>
                <option value="1">On</option>
                <option value="0">Off</option>
              </select>
              {gapOff ? "The cap decides" : "Withstands a 1 R gap, at most 2.2% per trade"}
            </label>
          </>
        )}
      </div>
      {!props.focusBalance && gapOff && isNum(gapLossPct) && (
        <div className="note warn">
          Gap protection is off. If a stop is filled 1 R past the stop price, the trade costs up to {num(gapLossPct, 1)}% of the account
          {gapLossPct > dayNum ? `, and that is over the daily loss limit of ${f.dayLossPct}%, so the account is lost` : ""}. The worst stop in 13 years of backtest was less than 0.1 R past the stop.
        </div>
      )}
      {!props.focusBalance && isNum(dayRisk) && dayRisk > dayNum - 0.5 && (
        <div className="note warn">
          {num(openNum, 0)} trades × {num(capNum, 1)}% = {num(dayRisk, 1)}% on a bad day. That is too close to the daily loss limit of{" "}
          {f.dayLossPct}%. Lower the cap or the number of open trades.
        </div>
      )}
      {confirmArchive && (
        <div className="note warn">
          The account and its journal are hidden. Use this when a challenge is passed, lost or sold. The account must not have open trades.
        </div>
      )}
      {!patch && <div className="err">{props.focusBalance ? "Type the balance as a number." : "One of the fields is not a number."}</div>}
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        {!props.focusBalance && props.canArchive && (
          <button
            className="btn danger"
            style={{ marginRight: "auto" }}
            disabled={props.busy}
            onClick={() => (confirmArchive ? props.onArchive() : setConfirmArchive(true))}
          >
            {confirmArchive ? "Confirm: archive" : "Archive account"}
          </button>
        )}
        <button className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button className="btn pri" disabled={!patch || props.busy} onClick={submit}>
          {props.busy ? "Saving…" : "Save"}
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

  const acctSize = customStr.trim() ? parseMoney(customStr) : size;
  const balance = balStr.trim() ? parseMoney(balStr) : acctSize;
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
    <Modal title="New account" wide onClose={props.onClose}>
      <div className="form">
        <div className="field full">
          Account size
          <div className="pick" role="group" aria-label="Account size">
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
              placeholder="other amount"
              aria-label="Other amount in dollars"
              value={customStr}
              onChange={(ev) => setCustomStr(ev.target.value)}
            />
          </div>
        </div>
        <div className="field full">
          Phase
          <div className="pick" role="group" aria-label="Phase">
            {PHASES.map((p) => (
              <button key={p.id} type="button" className={cls(phase === p.id && "on")} onClick={() => setPhase(p.id)}>
                {p.id}
                <small>{p.targetPct > 0 ? p.short : "No target"}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          Account type at FTMO
          <div className="pick" role="group" aria-label="Account type">
            {["Swing", "Normal"].map((x) => (
              <button key={x} type="button" className={cls(accType === x && "on")} onClick={() => setAccType(x)}>
                {x}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          Cap per trade
          <div className="pick" role="group" aria-label="Risk cap">
            {CAPS.map((c) => (
              <button key={c} type="button" className={cls(cap === c && "on")} onClick={() => setCap(c)}>
                {short(c * 100)}%
                <small>{gapSafe(c, 5) ? `max ${newAccountSettings({ acctSize: 10000, phase: "Challenge", accType: "", capPct: c }).maxOpen} open` : "no gap protection"}</small>
              </button>
            ))}
          </div>
        </div>
        <label>
          Account name
          <input className="inp" value={name} maxLength={40} placeholder={finalName} onChange={(ev) => setName(ev.target.value)} />
        </label>
        <label>
          Starting balance, only if the account is already running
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
            <span className="k">Risk per trade</span>
            <span className="v amber b">
              {usd(preview.budget.riskUsd)} <span className="dim">({short(cap * 100)}% of the account)</span>
            </span>
            {preview.eur && (
              <>
                <span className="k">EURUSD signal today</span>
                <span className="v">
                  {preview.eurLots?.ok ? `${fmtLots(preview.eurLots.lots)} lots` : "too small"}{" "}
                  <span className="dim">stop {num(preview.eur.stopDistNext / preview.eur.pip, 0)} pips</span>
                </span>
              </>
            )}
            <span className="k">Max open trades</span>
            <span className="v">
              {preview.st.maxOpen}{" "}
              <span className={preview.st.maxOpen * cap * 100 * STRESS_STOP_R > preview.st.dayLossPct ? "dn" : "dim"}>
                stress {num(preview.st.maxOpen * cap * 100 * STRESS_STOP_R, 1)}% in one day (limit {preview.st.dayLossPct}%)
              </span>
            </span>
            <span className="k">Floor / target</span>
            <span className="v">
              {usd(preview.budget.hardFloor, 0)} / {isNum(preview.budget.passLevel) ? usd(preview.budget.passLevel, 0) : "no target"}
            </span>
            <hr />
            {phase === "Funded" ? (
              <>
                <span className="k">Chance to lose the account within 5 years</span>
                <span className="v b cyan">
                  {pct(preview.cur.pDead * 100, 0)}
                </span>
              </>
            ) : (
              <>
                <span className="k">Chance to pass {phase === "Challenge" ? "phase 1" : "phase 2"} within 5 years</span>
                <span className="v b">
                  {pct(preview.cur.pPass * 100, 0)}{" "}
                  <span className="dim">{isNum(preview.cur.medYearsToPass) ? `median ${num(preview.cur.medYearsToPass, 1)} years` : ""}</span>
                </span>
              </>
            )}
            {preview.p2 && (
              <>
                <span className="k">Chance to pass both phases, up to 5 years each</span>
                <span className="v b cyan">
                  {pct(preview.cur.pPass * preview.p2.pPass * 100, 0)}
                </span>
              </>
            )}
          </div>
          <div className="note">
            Monte Carlo with {edge === "tv" ? `TradingView's edge (${rMult(TV_REFERENCE.expR, 3)})` : "the terminal's own data"} · 1,500 paths. Change the assumption in the Monte Carlo panel.
          </div>
        </div>
      ) : (
        <div className="err">Choose a size between $1,000 and $2,000,000, and a starting balance above the floor (90%).</div>
      )}
      {!gapSafe(cap, 5) && (
        <div className="note warn">
          {short(cap * 100)}% has no gap protection: if a stop is filled 1 R past the stop price, it costs {num(cap * 100 * STRESS_STOP_R, 1)}% and with it the account. In return it goes faster. Use it in Challenge and Verification, not on a funded account.
        </div>
      )}
      <div className="note">
        The strategy holds trades over the weekend. Choose Swing at FTMO if the normal account does not allow that in the phase you trade. Check the rules on ftmo.com.
      </div>
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        <button className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button className="btn pri" disabled={!preview || props.busy} onClick={submit}>
          {props.busy ? "Creating…" : "Create account"}
        </button>
      </div>
    </Modal>
  );
}

// ── Hjælp ─────────────────────────────────────────────────────────────────
export function HelpModal({ snap, onClose }: { snap: Snapshot; onClose: () => void }) {
  const p = snap.params;
  return (
    <Modal title="Help · daily routine" wide onClose={onClose}>
      <div className="help">
        <h4>Daily routine</h4>
        <ol>
          <li>
            Open the terminal once a day: after 00:10 Copenhagen time or the next morning. The daily bar closes at 17:00 New York (normally 23:00 Copenhagen time).
          </li>
          <li>
            If the first step says <code>Buy</code> or <code>Sell</code>, place the order in MT5 with exactly the lots and stop loss shown. Then press{" "}
            <code>Register</code> and correct the entry price to your actual fill.
          </li>
          <li>
            If it says <code>Close</code>, close the position in MT5 and register the result. The balance, and so the lots on the next signal, is updated automatically.
          </li>
          <li>
            If it says <code>Nothing to do today</code>, you do not have to do anything.
          </li>
        </ol>
        <h4>Several accounts</h4>
        <p>
          Change account and create new ones under the account name in the title block (bottom right, at the top on the phone). Each signal shows the lots for all accounts. Register the trade on each account you open it on. Buffer, risk and max open trades are calculated per account. Archive an account under <code>Settings</code> when it is passed or lost.
        </p>
        <h4>Avoid the rollover</h4>
        <p>
          Between about 23:00 and 00:10 Copenhagen time the spread is very wide. Wait until it is normal again before you place an order.
        </p>
        <h4>The strategy</h4>
        <ul>
          <li>
            Trend: average of tanh(vol-scaled log return) over {p.lb1}/{p.lb2}/{p.lb3} days. Above +{p.regimeThr} = uptrend, below −
            {p.regimeThr} = downtrend.
          </li>
          <li>
            Pullback: z = (close − SMA{p.meanLen}) / ATR{p.atrLen}. Buy when z &lt; −{p.zIn} in an uptrend, sell when z &gt; +{p.zIn} in a downtrend.
          </li>
          <li>
            Exit: the close crosses SMA{p.exitLen}, time stop after {p.maxBars} bars, or a disaster stop {p.stopAtr} × ATR from the signal&apos;s close.
          </li>
          <li>There is no fixed take profit. The PASS level is the price where the account reaches the target with the lots shown.</li>
        </ul>
        <h4>Risk (CPPI)</h4>
        <p>
          Buffer = balance − (floor + safety margin) − risk in open trades. Each new trade risks a quarter of the buffer, but at most the cap (e.g. 2% of the account). The risk shrinks automatically as you get closer to the floor, and the portfolio survives even extreme gaps without breaking an FTMO rule.
        </p>
        <h4>Functions (type the code + Enter)</h4>
        <p>
          As on a Bloomberg terminal: type a code in the command line and press Enter. A pair before the code chooses the pair, for example{" "}
          <code>EURUSD HP</code>. Suggestions are shown while you type. Arrow down and Enter chooses one.
        </p>
        <div className="fnhelp">
          {FN_GROUPS.map(([g, name]) => (
            <div key={g}>
              <div className="sub-h">{name}</div>
              {FUNCTIONS.filter((f) => f.group === g).map((f) => (
                <div key={f.code} className="row">
                  <code>{codeText(f.code)}</code>
                  <span>{f.desc}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <h4>Key</h4>
        <StrokeKey />
        <h4>Keys</h4>
        <ul>
          <li>
            <code>EURUSD</code> + Enter: show the pair in the chart. <code>[</code> and <code>]</code> step between pairs.
          </li>
          <li>
            <code>/</code> puts the cursor in the command line, <code>1</code>–<code>5</code> changes sheet, <code>6</code> opens the sheet list, and <code>Esc</code> closes a window.
          </li>
          <li>
            In the command line <code>1</code>–<code>20</code> choose a pair by its number.
          </li>
        </ul>
        <h4>Data</h4>
        <p>
          Hourly bars are combined into daily bars with the close at 17:00 New York, the same cut as OANDA on TradingView and FTMO&apos;s MT5 server. Bad ticks and the spread spikes of the rollover hour are filtered out.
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
    <Modal title={`Phase · ${props.name}`} wide onClose={props.onClose}>
      <div className="pick phase-steps" role="group" aria-label="Phase">
        {PHASES.map((p, i) => (
          <button key={p.id} type="button" className={cls(phase === p.id && "on")} aria-pressed={phase === p.id} onClick={() => setPhase(p.id)}>
            {p.id}
            {p.id === a.phase && <i> · now</i>}
            <small>{p.targetPct > 0 ? `Phase ${i + 1}, target +${p.targetPct}%` : "No target, payout"}</small>
          </button>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={isFresh} onChange={(e) => setFresh(e.target.checked)} />
        <span>
          New account from FTMO: start the balance again at {usd(a.acctSize, 0)}
          <small>Turn on when you have passed a phase and got a new account. Turn off if you are only correcting the phase on the same account.</small>
        </span>
      </label>
      <label className="check">
        <input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} />
        <span>
          Use the recommended risk rules for the phase ({rec.label})
          <small>
            Cap {short(rec.capPct * 100)}% · {num(rec.kCush * 100, 0)}% of the buffer · max {rec.maxOpen} open · gap protection {rec.stressCap ? "on" : "off"}
          </small>
        </span>
      </label>
      <div className="preview">
        <div className="rows">
          <span className="k">Phase</span>
          <span className="v white b">
            {a.phase} → {ph.id}
          </span>
          <span className="k">Balance</span>
          <span className="v">{usd(after.balance)}</span>
          <span className="k">Floor / target</span>
          <span className="v">
            {usd(budget.hardFloor, 0)} / {isNum(budget.passLevel) ? usd(budget.passLevel, 0) : "no target"}
          </span>
          <span className="k">Risk per trade</span>
          <span className="v amber b">{usd(budget.riskUsd)}</span>
        </div>
      </div>
      {phase === "Funded" ? (
        <div className="note">On a funded account a broken limit costs the account and the payouts. That is why the risk is low, with gap protection.</div>
      ) : (
        <div className="note">
          In Challenge and Verification a broken limit only costs the fee, so the rules are set to reach the target faster. If less than a third of the buffer is left, 67% of the buffer is used per trade, otherwise the account cannot reach the target.
        </div>
      )}
      {props.error && <div className="err">{props.error}</div>}
      <div className="modal-f">
        <button className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button className="btn pri" disabled={props.busy || same} onClick={() => props.onSubmit(patch, ph.id)}>
          {props.busy ? "Saving…" : same ? "No change" : "Save phase"}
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
        kind: "strategy · one chart",
        desc: "Signal, stop, lots for your account, FTMO simulator and model statistics with costs and swap for the pair on your Daily chart.",
        code: mod.strategyScript(props.input),
      },
      {
        id: "scanner",
        title: "FTMO-QS Scanner",
        kind: `indicator · ${props.input.symbols.length} pairs`,
        desc: "One table with all pairs, lots for your account, backtest with costs and swap, and one combined alert.",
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
      props.onCopied(`${title} ${version} copied. Paste it into TradingView's Pine Editor`);
    } catch {
      setFailed(id);
    }
  };

  return (
    <Modal title={`Pine scripts · ${version}`} wide onClose={props.onClose}>
      <div className="note" style={{ marginTop: 0 }}>
        The scripts are built the moment you open this window, from the terminal&apos;s current model, pairs, costs and your account (
        {usd(props.input.account.balance)}). Copy again when the model or the balance changes. The version at the top of the script shows which one you have. The text inside the scripts is Danish.
      </div>
      {!mod && <div className="dim" style={{ marginTop: 10 }}>Building scripts…</div>}
      {scripts.map((s, i) => (
        <div key={s.id} className="pine-block">
          <div className="pine-head">
            <div>
              <div className="white b">{s.title}</div>
              <div className="dim" style={{ fontSize: 12 }}>
                {s.kind} · {s.code.split("\n").length} lines
              </div>
            </div>
            <button className={cls("btn", copied !== s.id && !i && "pri")} onClick={() => copy(s.id, s.title, s.code)}>
              {copied === s.id ? "Copied" : "Copy script"}
            </button>
          </div>
          <div className="note" style={{ marginTop: 4 }}>{s.desc}</div>
          {failed === s.id && <div className="err">Could not copy automatically. Select the text below and copy it yourself (⌘C).</div>}
          <pre className="pine-code" tabIndex={0} aria-label={`${s.title} source code`}>
            {s.code}
          </pre>
        </div>
      ))}
      <div className="help" style={{ marginTop: 12 }}>
        <h4>How to put it into TradingView</h4>
        <ol>
          <li>Press Copy script.</li>
          <li>
            Open a Daily chart (1D) of a currency pair, for example <code>OANDA:EURUSD</code>; the scripts stop with an error on other timeframes, and the scanner also on anything but currency pairs. Then open <code>Pine Editor</code> at the bottom of TradingView. If you already have the script, open it; otherwise choose a new empty indicator or strategy.
          </li>
          <li>
            Select all (⌘A), paste (⌘V) and press <code>Save</code>.
          </li>
          <li>
            If the old script is on the chart, remove it and add it again (or Settings → Defaults → Reset settings), so the new default values are used.
          </li>
          <li>Create your alerts again afterwards. Existing alerts keep running the old version, with the settings from when they were made, until you delete them and create them again.</li>
        </ol>
      </div>
    </Modal>
  );
}
