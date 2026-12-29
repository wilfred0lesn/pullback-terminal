"use client";

// Kontoen i tegningshovedet. Menuen har alt, der hører til kontoen og til data: skift konto, opdater, profil og log ud.
import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardResponse } from "@/lib/dashboard-types";
import { ago, cls, day, signedUsd, sizeLabel, stamp, tone, usd } from "@/lib/format";
import { Avatar } from "../avatar";
import { remember } from "./memory";
import { SheetLink } from "./SheetLink";
import type { AccountRow, BlockInfo } from "./types";

type Off = { state: "idle" | "busy" | "none" } | { state: "ok"; rows: AccountRow[] };

/** Uden for Terminal kendes kontiene ikke, før menuen åbnes. Så hentes de én gang. */
async function loadAccounts(): Promise<AccountRow[] | null> {
  const j = (await fetch("/api/dashboard", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)) as DashboardResponse | null;
  if (!j?.ok || j.dashboard.accounts.state !== "ok") return null;
  return j.dashboard.accounts.data.map((a) => {
    const b = a.buffer.state === "ok" ? a.buffer.data : null;
    return { id: a.id, name: a.name, kind: [b && sizeLabel(b.acctSize), a.phase, a.accType].filter(Boolean).join(" · "), balance: b?.balanceUsd ?? null, pnl: b ? b.balanceUsd - b.acctSize : null, buffer: null };
  });
}

export function AccountMenu({ info, now, go }: { info: BlockInfo; now: number | null; go?: (href: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const [off, setOff] = useState<Off>({ state: "idle" });
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const rows = info.accounts ?? (off.state === "ok" ? off.rows : null);
  const active = rows?.find((a) => a.id === info.activeId);
  const p = info.prices;

  const close = useCallback((back = false) => {
    setOpen(false);
    if (back) btn.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        return close(true);
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const all = [...(root.current?.querySelectorAll<HTMLElement>(".am-pop :is(button, a):not(:disabled)") ?? [])];
      const k = all.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      all[(k + (e.key === "ArrowDown" ? 1 : all.length - 1) + (k < 0 && e.key === "ArrowUp" ? 1 : 0)) % all.length]?.focus();
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", key, true);
    };
  }, [open, close]);

  const toggle = () => {
    setOpen((o) => !o);
    if (info.accounts || off.state !== "idle") return;
    setOff({ state: "busy" });
    void loadAccounts().then((r) => {
      setOff(r ? { state: "ok", rows: r } : { state: "none" });
      if (r) remember({ accounts: r });
    });
  };
  const act = (f?: () => void) => () => {
    close();
    f?.();
  };

  return (
    <div className="tb-c tb-acct" ref={root}>
      <button ref={btn} type="button" aria-expanded={open} aria-haspopup="true" onClick={toggle}>
        <span className="tb-k">Account</span>
        <b className="tb-v">
          {active?.name ?? "Choose account"}
          {!!rows?.some((a) => a.alerts) && <i className="tb-wait" aria-label="A trade must be closed" />}
          <svg className="caret" width="8" height="5" viewBox="0 0 8 5" aria-hidden>
            <path d="M0 5 4 0l4 5" />
          </svg>
        </b>
      </button>
      {open && (
        <div className="am-pop" role="group" aria-label="Account and data">
          {rows ? (
            <div role="group" aria-label="Choose account">
              {rows.map((a) => (
                <button key={a.id} type="button" className={cls("am-row", a.id === info.activeId && "on")} aria-pressed={a.id === info.activeId} onClick={act(() => info.onAccount?.(a.id))}>
                  <b>
                    {a.name}
                    {!!a.alerts && <em className="act">Close {a.alerts}</em>}
                  </b>
                  <span className="n">{a.balance == null ? "" : usd(a.balance)}</span>
                  <span className={cls("n", tone(a.pnl))}>{a.pnl == null ? "" : signedUsd(a.pnl, 0)}</span>
                  <small>{a.kind}</small>
                  <small className="n">{a.buffer == null ? "" : `buffer ${usd(a.buffer, 0)}`}</small>
                  <small className="n">{a.open ?? ""}</small>
                </button>
              ))}
            </div>
          ) : (
            <p className="am-note">{off.state === "none" ? "The accounts could not be loaded. They are on the Terminal sheet." : "Loading accounts…"}</p>
          )}
          {info.onNewAccount && (
            <button type="button" className="am-item" onClick={act(info.onNewAccount)}>
              New account
            </button>
          )}
          {p && (
            <dl className="am-data">
              <dt>Prices loaded</dt>
              <dd>{p.refreshing ? "loading now…" : p.asof ? `${stamp(p.asof)}${now ? `, ${ago(p.asof, now)} ago` : ""}` : "not known"}</dd>
              {p.close && (
                <>
                  <dt>Latest daily close</dt>
                  <dd>{day(p.close)}</dd>
                </>
              )}
              {p.source && (
                <>
                  <dt>Source</dt>
                  <dd>{p.source}</dd>
                </>
              )}
              {p.local && (
                <>
                  <dt>Mode</dt>
                  <dd className="white">local, does not refresh by itself</dd>
                </>
              )}
              {p.text && <dd className="am-warn">{p.text}</dd>}
            </dl>
          )}
          {info.onRefresh && (
            <button type="button" className="am-item" onClick={act(info.onRefresh)} disabled={p?.refreshing}>
              Refresh prices
            </button>
          )}
          {info.user?.role === "owner" && info.onInvite && (
            <button type="button" className="am-item" onClick={act(info.onInvite)}>
              Invite a user
            </button>
          )}
          {info.onProfile ? (
            <button type="button" className="am-item" onClick={act(info.onProfile)}>
              Profile
              {info.user && (
                <span className="am-me">
                  {info.user.name}
                  <Avatar name={info.user.name} src={info.user.avatar} size={20} />
                </span>
              )}
            </button>
          ) : (
            !info.user && (
              <SheetLink className="am-item" href="/?profil=1" go={go} onDone={close}>
                Profile
              </SheetLink>
            )
          )}
          <button type="button" className="am-item" onClick={act(info.onLogout)}>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
