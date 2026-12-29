"use client";

// /lab: LAB som egen skærm. Rød funktionsbjælke med nummererede menuer, gule felter, grå faner (1–6) og
// to 3D-overflader. Kun information: LAB ændrer aldrig signal, parametre eller sizing.

import { dialogOpen } from "@/lib/dialog";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clock, cls, dayYear } from "@/lib/format";
import { isAbort, politeFetch } from "@/lib/politeFetch";
import { toCsv } from "@/lib/screens";
import { CommandLine } from "../CommandLine";
import { Mt5Live } from "../labui/Mt5Live";
import { ScreenTabs } from "../stocks/ScreenTabs";
import { download } from "../stocks/AnalysisViews";
import { useTypeToCommand } from "../useTypeToCommand";
import { LAB_TABS, parseLabCmd, suggestLab, type LabCmd, type LabTab } from "./commands";
import { downloadLabCsv, LabCards, useLabStatus } from "./LabCards";
import { ForloebTab, ProtokolTab, Runde4Tab, sealsOf, SurfaceTab, TidTab, type SurfaceKind, type SurfaceSettings } from "./LabTabs";
import { sortCandidates, STATUS_LABEL, statusCounts, UNIT_LABEL } from "./logic";
import type { ProtocolText, Round4Summary } from "./round4";
import type { SurfaceActions } from "./surface/Surface3D";
import { surfaceLoadFrom, type SurfaceLoad } from "./surfaceData";
import type { LabCandidate } from "./types";

/** Hent overfladen første gang, den skal vises (ingen polling). mock = testdata (kun udvikling). */
function useSurface(enabled: boolean, mock: boolean) {
  const [tries, setTries] = useState(0);
  const [res, setRes] = useState<{ key: number; load: SurfaceLoad } | null>(null);
  const [waitKey, setWaitKey] = useState<number | null>(null);
  const want = enabled || res !== null;
  useEffect(() => {
    if (!want) return;
    let live = true;
    const ac = new AbortController();
    const done = (load: SurfaceLoad) => live && setRes({ key: tries, load });
    if (mock && process.env.NODE_ENV !== "production") {
      void import("./surfaceMock").then((m) => done({ state: "ok", data: m.makeSurfaceMock() }));
    } else {
      politeFetch("/api/lab/surface", { cache: "no-store" }, { signal: ac.signal, onWait: () => setWaitKey(tries) })
        .then(async (r) => done(surfaceLoadFrom(r.status, await r.json().catch(() => null))))
        .catch((e) => !isAbort(e) && done({ state: "error", error: "Ingen forbindelse til serveren." }));
    }
    return () => {
      live = false;
      ac.abort();
    };
    // want forbliver sand, når der er et svar, så senere faneskift genbruger svaret (nyt kald kun ved PRØV IGEN)
  }, [want, tries, mock]);
  const load = res && res.key === tries ? res.load : null;
  return { load, busy: !load && waitKey === tries, retry: () => setTries((n) => n + 1) };
}

interface MenuItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  checked?: boolean;
}

function Menu(props: { n: number; label: string; items: MenuItem[]; open: boolean; onOpen: (open: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!props.open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) props.onOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])')?.focus();
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [props]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const all = [...(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])') ?? [])];
    const k = all.indexOf(document.activeElement as HTMLElement);
    all[(k + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
    e.preventDefault();
  };
  return (
    <div className="lab-menu" ref={ref}>
      <button className={cls("fn", props.open && "on")} aria-haspopup="menu" aria-expanded={props.open} onClick={() => props.onOpen(!props.open)}>
        <b>{props.n})</b>
        {props.label} ▾
      </button>
      {props.open && (
        <div className="lab-menu-list" role="menu" aria-label={props.label} onKeyDown={onKey}>
          {props.items.map((it) => (
            <button
              key={it.label}
              role={it.checked === undefined ? "menuitem" : "menuitemradio"}
              aria-checked={it.checked}
              disabled={it.disabled}
              onClick={() => {
                props.onOpen(false);
                it.onClick();
              }}
            >
              <span className="lab-menu-c">{it.checked ? "●" : ""}</span>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const isDigit = (k: string) => /^[1-6]$/.test(k);

export default function LabTerminal(props: { mock: boolean; initialTab: LabTab; round4: Round4Summary | null; protocol: ProtocolText[] }) {
  const router = useRouter();
  const status = useLabStatus(props.mock);
  const [tab, setTabState] = useState<LabTab>(props.initialTab);
  const [kind, setKind] = useState<SurfaceKind>("sharpe");
  const [settings, setSettings] = useState<SurfaceSettings>({ persp: true, plane: true });
  const [menu, setMenu] = useState<number | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; warn: boolean } | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const cmdRef = useRef<HTMLInputElement>(null);
  const actions = useRef<SurfaceActions | null>(null);
  const onActions = useCallback((a: SurfaceActions | null) => {
    actions.current = a;
  }, []);
  const surface = useSurface((tab === "overflade" && kind === "sharpe") || tab === "forloeb", props.mock);
  useTypeToCommand(cmdRef, isDigit);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t0 = window.setTimeout(tick, 0);
    const t = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(t);
    };
  }, []);

  const flash = useCallback((text: string, warn = false) => {
    setMsg({ text, warn });
    window.setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 5000);
  }, []);

  const load = status.load;
  const candidates: LabCandidate[] = useMemo(() => (load && (load.state === "ok" || load.state === "mock") ? sortCandidates(load.candidates) : []), [load]);
  const asOf = load && (load.state === "ok" || load.state === "mock") ? load.asOf : null;
  const mockData = load?.state === "mock";
  const selected = candidates.find((c) => c.id === selId) ?? candidates.find((c) => c.status === "skygge") ?? candidates[0] ?? null;
  const counts = statusCounts(candidates);

  const setTab = useCallback((t: LabTab) => {
    setTabState(t);
    const u = new URL(window.location.href);
    if (t === "oversigt") u.searchParams.delete("tab");
    else u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u);
  }, []);

  // Tasterne 1–6 skifter fane, når man ikke skriver i et felt
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !isDigit(e.key) || dialogOpen()) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const t = LAB_TABS.find((x) => x.n === Number(e.key));
      if (t) {
        e.preventDefault();
        setTab(t.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setTab]);

  const csvCandidates = () => (candidates.length ? downloadLabCsv(candidates) : flash("Der er ingen kandidater at hente.", true));
  const copyImage = async () => {
    if (tab !== "overflade" || !actions.current) return flash("Åbn fanen 3D-overflade først.", true);
    flash(await actions.current.copy());
  };
  const csvSurface = () => {
    if (kind === "sharpe") {
      const s = surface.load;
      if (s?.state !== "ok") return flash("Sharpe-overfladen er ikke udgivet endnu.", true);
      download("lab-sharpe-overflade.csv", toCsv(["Strøm", "Familie", "Navn", ...s.data.months], s.data.streams.map((x, j) => [x.id, x.family, x.label, ...s.data.sharpe12[j]])));
    } else setTab("overflade");
  };

  const run = (c: LabCmd) => {
    switch (c.kind) {
      case "tab":
        return setTab(c.tab);
      case "surface":
        setKind(c.surface);
        return setTab("overflade");
      case "csv":
        return csvCandidates();
      case "go":
        return router.push(c.href);
      case "unknown":
        return flash(`Ukendt kommando: ${c.text}. Prøv OVERSIGT, OVERFLADE, FORLØB, TID, RUNDE4, PROTOKOL, CSV eller FX.`, true);
    }
  };
  const runCmd = (raw: string) => {
    const c = parseLabCmd(raw);
    if (c) run(c);
  };
  const accepts = (raw: string) => {
    const c = parseLabCmd(raw);
    return !!c && c.kind !== "unknown";
  };

  const open = (n: number) => (o: boolean) => setMenu(o ? n : null);

  return (
    <div className="term labp fx2 p2">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">QS</div>
          <div>
            <div className="brand-name">FTMO-QS · LAB</div>
            <div className="brand-sub">KANDIDATER I SKYGGEDRIFT</div>
          </div>
        </div>
        <ScreenTabs active="lab" />
        <div className="kpis">
          <div className="kpi">
            <span className="kpi-l">KANDIDATER</span>
            <span className="kpi-v">{load ? candidates.length : "–"}</span>
          </div>
          <div className="kpi">
            <span className="kpi-l">I SKYGGE</span>
            <span className="kpi-v">{load ? counts.skygge : "–"}</span>
          </div>
          <div className="kpi">
            <span className="kpi-l">AFVIST</span>
            <span className="kpi-v">{load ? counts.afvist : "–"}</span>
          </div>
          <div className="kpi opt">
            <span className="kpi-l">STATUS PR.</span>
            <span className="kpi-v">{asOf ? dayYear(asOf.slice(0, 10)) : "–"}</span>
          </div>
        </div>
        <div className="clocks">
          <div className="clock clock-main">
            <span className="kpi-l">KBH</span>
            <span className="kpi-v">{now ? clock(now, "Europe/Copenhagen") : "--:--:--"}</span>
          </div>
        </div>
      </header>

      <Mt5Live />

      <nav className="fnbar lab-fnbar" aria-label="LAB-menuer">
        <Menu
          n={90}
          label="KANDIDATER"
          open={menu === 90}
          onOpen={open(90)}
          items={
            candidates.length
              ? candidates.map((c) => ({ label: `${c.id} · ${STATUS_LABEL[c.status]}`, checked: c.id === selected?.id, onClick: () => setSelId(c.id) }))
              : [{ label: "Ingen kandidater endnu", onClick: () => undefined, disabled: true }]
          }
        />
        <Menu
          n={91}
          label="HANDLINGER"
          open={menu === 91}
          onOpen={open(91)}
          items={[
            { label: "Hent kandidater som CSV", onClick: csvCandidates, disabled: !candidates.length },
            { label: "Hent overfladen som CSV", onClick: csvSurface },
            { label: "Kopiér billede af overfladen", onClick: () => void copyImage(), disabled: tab !== "overflade" },
          ]}
        />
        <Menu
          n={92}
          label="VISNINGER"
          open={menu === 92}
          onOpen={open(92)}
          items={[
            ...LAB_TABS.map((t) => ({ label: `${t.n}) ${t.label}`, checked: tab === t.id, onClick: () => setTab(t.id) })),
            { label: "Overflade: rullende Sharpe", checked: kind === "sharpe", onClick: () => (setKind("sharpe"), setTab("overflade")) },
            { label: "Overflade: år til afgørelse", checked: kind === "tid", onClick: () => (setKind("tid"), setTab("overflade")) },
          ]}
        />
        <Menu
          n={93}
          label="INDSTILLINGER"
          open={menu === 93}
          onOpen={open(93)}
          items={[
            { label: "Perspektiv", checked: settings.persp, onClick: () => setSettings((s) => ({ ...s, persp: !s.persp })) },
            { label: "Nulplan (Sharpe 0)", checked: settings.plane, onClick: () => setSettings((s) => ({ ...s, plane: !s.plane })) },
          ]}
        />
        <CommandLine
          syms={[]}
          onRun={runCmd}
          inputRef={cmdRef}
          suggestFn={(r) => suggestLab(r)}
          accepts={accepts}
          placeholder="OVERFLADE · FORLØB · TID · RUNDE4 · PROTOKOL · CSV · FX"
        />
      </nav>

      <div className="lab-fields">
        <label className="lab-field">
          <span>KANDIDAT</span>
          <select className="lab-yel" value={selected?.id ?? ""} onChange={(e) => setSelId(e.target.value)} disabled={!candidates.length}>
            {!candidates.length && <option value="">–</option>}
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id} · {STATUS_LABEL[c.status]}
              </option>
            ))}
          </select>
        </label>
        <div className="lab-field">
          <span>PR.</span>
          <span className="lab-yel">{asOf ? dayYear(asOf.slice(0, 10)) : "–"}</span>
        </div>
        <div className="lab-field">
          <span>ENHED</span>
          <span className="lab-yel">{selected ? (selected.unit === "R" ? "R pr. handel" : `${UNIT_LABEL[selected.unit]} ved 10 % vol`) : "–"}</span>
        </div>
        {tab === "overflade" && (
          <label className="lab-field">
            <span>OVERFLADE</span>
            <select className="lab-yel" value={kind} onChange={(e) => setKind(e.target.value as SurfaceKind)}>
              <option value="sharpe">Sharpe-overflade (23 strømme + C1)</option>
              <option value="tid">Beslutningstids-overflade</option>
            </select>
          </label>
        )}
      </div>

      <div role="tablist" aria-label="LAB-visninger" className="lab-tabs">
        {LAB_TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={cls("lab-tab", tab === t.id && "on")} onClick={() => setTab(t.id)}>
            <b>{t.n})</b> {t.label}
          </button>
        ))}
      </div>

      <div className={cls("banner", msg?.warn || props.mock ? "warn" : "idle")} role="status">
        <span className="tag">{props.mock ? "TESTDATA" : "LAB · KUN INFORMATION"}</span>
        <span className="grow">
          {msg?.text ??
            (props.mock
              ? "Lokale testdata (kun udvikling): kandidater og Sharpe-overflade er opdigtede."
              : "Kun information: LAB ændrer aldrig signal, parametre eller sizing. Status sættes af Quant mod de forseglede regler.")}
        </span>
      </div>

      <main className="lab-main" role="tabpanel" aria-label={LAB_TABS.find((t) => t.id === tab)?.label}>
        {!load && tab !== "runde4" && tab !== "protokol" && tab !== "overflade" ? (
          <div className="empty st-fill" role="status">
            <span className="st-spin" aria-hidden />
            {status.busy ? "Serveren har travlt. Vent et øjeblik…" : "Henter kandidater…"}
          </div>
        ) : load?.state === "error" && (tab === "oversigt" || tab === "forloeb" || tab === "tid") ? (
          <div className="empty st-fill" role="alert">
            <div className="dn">{load.error}</div>
            <button className="btn sm" onClick={status.retry}>
              PRØV IGEN
            </button>
          </div>
        ) : tab === "oversigt" ? (
          load?.state === "none" ? (
            <div className="st-insuf">
              <div className="big-idle">INGEN LAB-STATUS ENDNU</div>
              <div className="dim">Quant udgiver kandidaternes status, når de er forseglet. Indtil da er der intet at vise.</div>
            </div>
          ) : (
            <LabCards candidates={candidates} bad={load?.state === "ok" ? load.bad : 0} asOf={asOf} mock={mockData} />
          )
        ) : tab === "overflade" ? (
          <SurfaceTab
            kind={kind}
            surface={surface.load}
            surfaceBusy={surface.busy}
            onRetry={surface.retry}
            candidates={candidates}
            selected={selected}
            settings={settings}
            onActions={onActions}
            mock={props.mock}
          />
        ) : tab === "forloeb" ? (
          <ForloebTab c={selected} surface={surface.load} surfaceBusy={surface.busy} />
        ) : tab === "tid" ? (
          <TidTab candidates={candidates} />
        ) : tab === "runde4" ? (
          <Runde4Tab r4={props.round4} candidates={candidates} />
        ) : (
          <ProtokolTab seals={sealsOf(props.round4, candidates)} texts={props.protocol} />
        )}
      </main>
    </div>
  );
}
