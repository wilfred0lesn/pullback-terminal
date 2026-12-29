"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  archiveAccountAction,
  closeTradeAction,
  createAccountAction,
  deleteTradeAction,
  journalAction,
  openTradeAction,
  updateAccountAction,
  type ActionState,
  type NewAccountInput,
} from "@/app/actions";
import { COST_PIPS, LIVE_SYMBOLS, REALISM, SYMBOL_MAP, TV_REFERENCE, type AccountSettings } from "@/lib/config";
import { derive, livePx, mcPool, ticketText, type AccountView, type OpenPosition, type Ticket } from "@/lib/derive";
import { chance, ago, clock, cls, countdown, day, isNum, lots, px, signed, signedUsd, stamp, move, tone, usd } from "@/lib/format";
import { FUNCTIONS, parseCommand } from "@/lib/functions";
import { journalNews, journalStamp } from "@/lib/journalStamp";
import { quotesFromSnapshot, QUOTES_KEY } from "@/lib/lotcalc";
import { defaultLayout, parseLayout, setTile, type Layout, type Tile } from "@/lib/launchpad";
import type { TerminalData } from "@/lib/load";
import { simulateChallenge } from "@/lib/quant/montecarlo";
import type { Snapshot } from "@/lib/snapshot";
import type { Account, TradeRow } from "@/lib/store";
import { execWindow, sessionClock } from "@/lib/time";
import { useStored } from "@/lib/useStored";
import { accountCols } from "@/lib/compare";
import { linkable, parseView, VIEW_COOKIE, viewOf, VIEWS, type View } from "@/lib/views";
import { AccountSwitcher } from "./AccountSwitcher";
import { InviteModal, ProfileModal, UserChip, type MeInfo } from "./profile";
import { AlrtScreen } from "./AlrtScreen";
import { CommandLine } from "./CommandLine";
import { LotCalculator } from "./calc/LotCalculator";
import { Launchpad, LaunchBar } from "./Launchpad";
import { NextAction } from "./NextAction";
import { CommandPalette, type PaletteItem } from "./CommandPalette";
import type { DashboardResponse, DashboardV1 } from "./dashboardContract";
import { mockDashboard, type MockVariant } from "./dashboardMock";
import {
  CloseModal,
  HelpModal,
  Modal,
  NewAccountModal,
  PhaseModal,
  PineModal,
  SettingsModal,
  TradeModal,
  type CloseForm,
  type OpenForm,
  type TradeAccountOption,
} from "./modals";
import {
  ActionsPanel,
  ChartPanel,
  CorrPanel,
  DistPanel,
  EquityPanel,
  JournalPanel,
  LogPanel,
  MonteCarloPanel,
  PositionsPanel,
  RiskPanel,
  ScannerPanel,
  StrengthPanel,
  type ExitItem,
  type TicketGroup,
} from "./panels";
import { NewsPanel, TvPanel } from "./news";
import { FwdScreen, PassScreen, VolScreen } from "./quantScreens";
import { Mt5Live } from "./labui/Mt5Live";
import { AccountCards, AccountTable } from "./overview/Accounts";
import { CompareLinks } from "./overview/CompareLinks";
import { Num } from "./overview/Num";
import { PairCompare } from "./overview/Pairs";
import { Still } from "./overview/Still";
import { ScreenTabs } from "./stocks/ScreenTabs";
import { useTabVisible } from "./useTabVisible";
import { useTypeToCommand } from "./useTypeToCommand";
import { BtstScreen, CorrScreen, EcoPanel, EcoScreen, FunctionsPanel, FxcPanel, FxcScreen, HpScreen, PortScreen, RankPanel } from "./screens";

type ModalState =
  | { kind: "trade"; ticket: Ticket | null; accountId: string }
  | { kind: "close"; p: OpenPosition; accountId: string }
  | { kind: "settings"; balanceOnly: boolean }
  | { kind: "newAccount" }
  | { kind: "pine"; at: string }
  | { kind: "help" }
  | { kind: "fxc"; tab: "matrix" | "rank" }
  | { kind: "corr"; sym: string }
  | { kind: "hp"; sym: string }
  | { kind: "btst"; sym: string | null }
  | { kind: "port" }
  | { kind: "fwd" }
  | { kind: "pass" }
  | { kind: "vol" }
  | { kind: "eco" }
  | { kind: "lot"; sym: string }
  | { kind: "alrt" }
  | { kind: "phase" }
  | { kind: "profile" }
  | { kind: "invite" }
  | null;

const SECTIONS: [string, string, string][] = [
  ["1", "ORDRER", "sec-orders"],
  ["2", "CHART", "sec-chart"],
  ["3", "RISIKO", "sec-risk"],
  ["4", "SCAN", "sec-scan"],
  ["5", "MONTE CARLO", "sec-mc"],
  ["6", "BACKTEST", "sec-bt"],
  ["7", "JOURNAL", "sec-jrnl"],
  ["8", "MARKED", "sec-mkt"],
  ["9", "NYHEDER", "sec-news"],
];

const STALE_MS = 20 * 60 * 1000;
/** Taster der allerede er genveje i FX-terminalen (sektioner, skift par, hjælp, fokus) — alt andet går til kommandolinjen */
const FX_RESERVED = (k: string) => /^[1-9[\]?/]$/.test(k);

export default function Terminal({
  initial,
  initialAccountId,
  initialWs = 0,
  initialView = "overblik",
  me: meInitial,
  mock = null,
}: {
  /** Testdata til overblikkets serverfelter (kun ?mock=… i udvikling) */
  mock?: MockVariant | null;
  /** Hvem er logget ind (ejer eller inviteret bruger med profil) */
  me: MeInfo;
  initial: TerminalData & { snapshot: Snapshot };
  initialAccountId: string;
  /** Launchpad-skærmbillede fra adressen (?ws=1…4), 0 = standardvisningen */
  initialWs?: number;
  /** Sidst valgte visning (cookie) eller ?v=… */
  initialView?: View;
}) {
  const [snap, setSnap] = useState<Snapshot>(initial.snapshot);
  const [accounts, setAccounts] = useState<Account[]>(initial.accounts);
  const [trades, setTrades] = useState<TradeRow[]>(initial.trades);
  const [balances, setBalances] = useState(initial.balances);
  const [activeId, setActiveId] = useState(initialAccountId);
  const [me, setMe] = useState<MeInfo>(meInitial);
  const [sel, setSel] = useState<string>(() => {
    const act = initial.snapshot.syms.find((s) => s.sig !== 0 || s.pos !== 0);
    return (act ?? initial.snapshot.syms[0])?.sym ?? "EURUSD";
  });
  // Starter på snapshot-tiden, så server og klient renderer ens; tikker derefter hvert sekund
  const [now, setNow] = useState(initial.snapshot.asof);
  const [modal, setModal] = useState<ModalState>(null);
  const [palette, setPalette] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sysErr, setSysErr] = useState<string | null>(initial.system.last_error);
  const [mcYears, setMcYears] = useState(2);
  const [mcEdge, setMcEdge] = useState<"own" | "tv">("own");
  const cmdRef = useRef<HTMLInputElement>(null);
  // Skriv hvor som helst på siden → kommandolinjen får fokus og forslag
  useTypeToCommand(cmdRef, FX_RESERVED);
  // ── Launchpad: eget skærmbillede pr. vindue, gemt i browseren ─────────────
  const [ws, setWsState] = useState(initialWs);
  const [editing, setEditing] = useState(false);
  const [rawLayout, storeLayout] = useStored(`qs_pad_${ws}`, "");
  const layout = useMemo(() => parseLayout(rawLayout, ws), [rawLayout, ws]);
  const setLayout = useCallback((l: Layout) => storeLayout(JSON.stringify(l)), [storeLayout]);
  const setWs = useCallback((n: number) => {
    setWsState(n);
    setEditing(false);
    try {
      window.history.replaceState(null, "", n > 0 ? `/?ws=${n}` : "/");
    } catch {
      // adressen kan ikke ændres (indlejret visning): skærmbilledet skifter stadig
    }
  }, []);
  // Vinduets titel viser skærmbilledet, så flere vinduer kan kendes fra hinanden (også når adressen åbnes direkte)
  useEffect(() => {
    document.title = ws > 0 ? `FTMO-QS · Skærm ${ws}` : "FTMO-QS Terminal";
  }, [ws]);
  // ── Visninger ────────────────────────────────────────────────────────────
  const [screen, setScreen] = useState<View>(initialView);
  const setView = useCallback((v: View) => {
    setScreen(v);
    try {
      document.cookie = `${VIEW_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax`;
      // ?v= fra et link må ikke vinde over det nye valg ved næste genindlæsning
      const url = new URL(window.location.href);
      if (url.searchParams.has("v")) {
        url.searchParams.delete("v");
        window.history.replaceState(null, "", url);
      }
    } catch {
      // cookies eller adressen er låst: valget gælder kun denne visning
    }
  }, []);
  const popout = useCallback(() => {
    const w = window.open(`/?ws=${ws}`, `qs-ws-${ws}`, "popup=yes,width=1500,height=950");
    if (!w) setMsg("Browseren blokerede det nye vindue. Tillad pop op-vinduer for siden, og prøv igen.");
  }, [ws]);
  const live = initial.mode === "live";
  const router = useRouter();

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  const flash = useCallback((text: string) => {
    setMsg(text);
    window.setTimeout(() => setMsg((m) => (m === text ? null : m)), 6000);
  }, []);

  // ── Konti ────────────────────────────────────────────────────────────────
  const views = useMemo<AccountView[]>(
    () => accounts.map((a) => ({ a, d: derive(snap, a.settings, trades.filter((t) => t.account_id === a.id)) })),
    [snap, accounts, trades],
  );
  const view = views.find((v) => v.a.id === activeId) ?? views[0];
  const active = view.a;
  const account = active.settings;
  const d = view.d;
  const multi = views.length > 1;
  const funded = !(account.targetPct > 0);

  const switchAccount = useCallback((id: string) => {
    setActiveId(id);
    try {
      document.cookie = `qs_acct=${encodeURIComponent(id)}; path=/; max-age=31536000; samesite=lax`;
    } catch {
      // cookies eller adressen er låst: valget gælder kun denne visning
    }
  }, []);

  const nameOf = useCallback((id: string) => accounts.find((a) => a.id === id)?.name ?? "kontoen", [accounts]);

  // Samme signal på tværs af konti: én gruppe pr. par med lots for hver konto
  const groups = useMemo<TicketGroup[]>(
    () =>
      d.tickets.map((t) => ({
        sym: t.s.sym,
        t,
        rows: views
          .map((v) => ({ a: v.a, t: v.d.tickets.find((x) => x.s.sym === t.s.sym), full: v.d.slotsUsed >= v.a.settings.maxOpen }))
          .filter((r): r is { a: Account; t: Ticket; full: boolean } => !!r.t),
      })),
    [d, views],
  );
  const exits = useMemo<ExitItem[]>(() => views.flatMap((v) => v.d.exits.map((p) => ({ a: v.a, p }))), [views]);
  const soonExits = useMemo<ExitItem[]>(() => views.flatMap((v) => v.d.open.filter((p) => p.exitAtClose).map((p) => ({ a: v.a, p }))), [views]);
  const symList = useMemo(() => snap.syms.map((s) => s.sym), [snap.syms]);
  // Kurserne gemmes også i browseren, så /beregner kan bruge dem uden at hente noget
  const calcQuotes = useMemo(() => quotesFromSnapshot(snap), [snap]);
  useEffect(() => {
    try {
      window.localStorage.setItem(QUOTES_KEY, JSON.stringify(calcQuotes));
    } catch {
      // blokeret lager: /beregner beder så om kursen
    }
  }, [calcQuotes]);
  /** Valutaer i åbne handler (alle konti) og dagens signaler — fremhæves i kalenderen */
  const mine = useMemo(() => {
    const set = new Set<string>();
    const add = (sym: string) => {
      const sp = SYMBOL_MAP[sym];
      if (sp) set.add(sp.base).add(sp.quote);
    };
    for (const v of views) for (const p of v.d.open) add(p.t.symbol);
    for (const t of d.tickets) add(t.s.sym);
    return [...set].sort();
  }, [views, d]);

  const mcInput = useMemo(() => {
    const own = snap.portfolio.all.expR;
    const shift = mcEdge === "tv" && isNum(own) ? TV_REFERENCE.expR - own : 0;
    const pool = mcPool(snap, account, shift);
    return {
      balance: account.balance,
      acctSize: account.acctSize,
      // Funded: intet target, så simuleringen måler risikoen for at miste kontoen
      targetPct: account.targetPct > 0 ? account.targetPct : 1e6,
      maxLossPct: account.maxLossPct,
      safetyUsd: account.safetyUsd,
      kCush: account.kCush,
      capPct: account.capPct,
      lotStep: account.lotStep,
      samples: pool.samples,
      tradesPerYear: pool.tradesPerYear,
      horizon: Math.max(10, Math.round(mcYears * pool.tradesPerYear)),
      paths: 3000,
      block: 8,
      seed: 20261113,
      keep: 110,
    };
  }, [snap, account, mcYears, mcEdge]);
  const mc = useMemo(() => simulateChallenge(mcInput), [mcInput]);

  // ── Datasynk ─────────────────────────────────────────────────────────────
  /** Lægger serverens konti, handler og balancer ind i fanen. Lukker ikke dialoger og rydder ikke formularfejl. */
  const apply = useCallback(
    (r: ActionState): boolean => {
      if (!r.ok) {
        setFormErr(r.error ?? "Fejl");
        return false;
      }
      if (r.accounts) {
        setAccounts(r.accounts);
        const next = r.newAccountId ?? (r.accounts.some((a) => a.id === activeId) ? null : (r.accounts[0]?.id ?? null));
        if (next) switchAccount(next);
      }
      if (r.trades) setTrades(r.trades);
      if (r.balances) setBalances(r.balances);
      return true;
    },
    [activeId, switchAccount],
  );

  /** Brugerens egne ændringer: antal i gang, og en tæller der skifter, når en starter eller slutter */
  const mut = useRef({ active: 0, seq: 0 });
  // Seneste journal i en ref, så polling ikke starter forfra, hver gang den ændrer sig
  const latest = useRef({ accounts, trades, apply });
  useEffect(() => {
    latest.current = { accounts, trades, apply };
  }, [accounts, trades, apply]);
  /** Det stempelpar (server|fane), der stadig var forskelligt efter en hentning: hentes ikke igen */
  const settled = useRef("");

  /** Henter journalen, når den er ændret uden om fanen (fx af MT5). seq = mut-tælleren, da stemplet blev bestilt. */
  const syncJournal = useCallback(
    async (server: string | null, seq: number): Promise<boolean> => {
      const quiet = () => mut.current.active === 0 && mut.current.seq === seq;
      if (!server || !quiet()) return false;
      const local = journalStamp(latest.current.accounts, latest.current.trades);
      if (server === local || settled.current === `${server}|${local}`) return false;
      const r = await journalAction().catch(() => null);
      // Fejl, eller brugeren nåede at ændre noget imens: prøv igen ved næste tik
      if (!r?.ok || !r.accounts?.length || !r.trades || !quiet()) return false;
      const { accounts: acc, trades: before, apply: put } = latest.current;
      const fresh = journalStamp(r.accounts, r.trades);
      settled.current = `${server}|${fresh}`;
      if (fresh === journalStamp(acc, before)) return false;
      put(r);
      flash(journalNews(before, r.trades));
      return true;
    },
    [flash],
  );

  const pull = useCallback(async () => {
    const seq = mut.current.seq;
    try {
      const st = (await (await fetch("/api/state", { cache: "no-store" })).json()) as {
        ok: boolean;
        asof: number | null;
        refreshing: boolean;
        lastError: string | null;
        journal: string | null;
      };
      if (!st.ok) return;
      setRefreshing(st.refreshing);
      setSysErr(st.lastError);
      const synced = await syncJournal(st.journal, seq);
      if (st.asof && st.asof > snap.asof) {
        const r = (await (await fetch("/api/snapshot", { cache: "no-store" })).json()) as { ok: boolean; snapshot: Snapshot | null };
        if (r.ok && r.snapshot) {
          setSnap(r.snapshot);
          if (!synced) flash("Nye kurser indlæst");
        }
      }
    } catch {
      // netværksfejl: prøv igen ved næste tik
    }
  }, [snap.asof, flash, syncJournal]);

  const requestRefresh = useCallback(
    async (manual: boolean) => {
      if (!live) {
        if (manual) flash("Lokal tilstand: ingen live-opdatering");
        return;
      }
      try {
        const r = (await (await fetch("/api/refresh", { method: "POST" })).json()) as {
          ok: boolean;
          started?: boolean;
          reason?: string;
          error?: string;
        };
        if (r.started) {
          setRefreshing(true);
          if (manual) flash("Henter kurser… tager ca. 1 minut");
        } else if (manual) {
          flash(r.reason ?? r.error ?? "Kunne ikke starte opdatering");
        }
      } catch {
        if (manual) flash("Ingen forbindelse");
      }
    },
    [live, flash],
  );

  // Polling holder pause, mens fanen er skjult; når den bliver synlig igen, hentes der én gang med det samme
  const visible = useTabVisible();
  const wasHidden = useRef(false);
  useEffect(() => {
    if (!live) return;
    if (!visible) {
      wasHidden.current = true;
      return;
    }
    if (wasHidden.current) {
      wasHidden.current = false;
      void pull();
    }
    const id = setInterval(pull, refreshing ? 10000 : 30000);
    return () => clearInterval(id);
  }, [live, pull, refreshing, visible]);

  // Overblikkets serverfelter (HM-UI1): GET /api/dashboard. Kun læsning, ingen Twelve Data-kald. Hentes ved start,
  // når snapshot/konti/handler ændrer sig, og hvert 2. minut mens fanen er synlig. Med ?mock=… (kun udvikling) bruges testdata.
  const [apiDash, setApiDash] = useState<DashboardV1 | null>(null);
  useEffect(() => {
    if (mock || !visible) return;
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(load, ms);
    };
    async function load() {
      let wait = 120000;
      try {
        const r = await fetch("/api/dashboard", { cache: "no-store" });
        if (r.status === 429) {
          // Rate limit: behold sidste data, vent Retry-After (sekunder eller HTTP-dato), ingen fejlvisning
          const ra = r.headers.get("Retry-After");
          const secs = ra == null ? NaN : /^\d+$/.test(ra.trim()) ? Number(ra) : (Date.parse(ra) - Date.now()) / 1000;
          wait = Math.min(120000, Math.max(5000, Number.isFinite(secs) ? secs * 1000 : 5000));
        } else if (r.ok) {
          const j = (await r.json()) as DashboardResponse;
          if (!dead && j.ok) setApiDash(j.dashboard);
        }
      } catch {
        // Uden svar vises sidste data (eller "afventer data", hvis intet er hentet endnu)
      }
      if (!dead) schedule(wait);
    }
    void load();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [mock, visible, snap.asof, accounts, trades]);

  const lastAuto = useRef(0);
  useEffect(() => {
    if (!live || !visible || now === initial.snapshot.asof) return;
    const c = sessionClock(now);
    const age = now - snap.asof;
    const missingClose = c.lastClosed !== snap.lastClosed || snap.stale.length > 0;
    const need = age > STALE_MS && (missingClose || c.open);
    if (need && now - lastAuto.current > 5 * 60 * 1000) {
      lastAuto.current = now;
      void requestRefresh(false);
    }
  }, [live, visible, now, snap, requestRefresh, initial.snapshot.asof]);

  // ── Mutationer ───────────────────────────────────────────────────────────
  const run = useCallback(
    async (fn: () => Promise<ActionState>, done: string) => {
      setBusy(true);
      mut.current.active++;
      mut.current.seq++;
      try {
        if (apply(await fn())) {
          setFormErr(null);
          setModal(null);
          flash(done);
        }
      } catch {
        setFormErr("Ingen forbindelse til serveren");
      } finally {
        mut.current.active--;
        mut.current.seq++;
        setBusy(false);
      }
    },
    [apply, flash],
  );

  const submitOpen = (f: OpenForm) =>
    run(() => openTradeAction(f), multi ? `${f.symbol} registreret på ${nameOf(f.accountId)}` : `${f.symbol} registreret`);
  const submitClose = (p: OpenPosition, f: CloseForm) => run(() => closeTradeAction({ id: p.t.id, ...f }), `${p.t.symbol} lukket`);
  const submitSettings = (patch: Partial<AccountSettings>, name: string) =>
    run(() => updateAccountAction(active.id, patch, { name, reason: "manuel" }), "Konto opdateret");
  const submitNewAccount = (inp: NewAccountInput) => run(() => createAccountAction(inp), `Konto ${inp.name} oprettet`);
  const archiveActive = () => run(() => archiveAccountAction(active.id), `${active.name} arkiveret`);
  const removeTrade = (t: TradeRow) => run(() => deleteTradeAction(t.id), "Handel slettet");

  const openModal = (m: ModalState) => {
    setFormErr(null);
    setModal(m);
  };

  /** Konto-valg i handelsdialogen, med anbefalede lots for signalet på hver konto. */
  const tradeOptions = (ticket: Ticket | null): TradeAccountOption[] =>
    views.map((v) => {
      const tk = ticket ? v.d.tickets.find((x) => x.s.sym === ticket.s.sym) : undefined;
      return {
        id: v.a.id,
        name: v.a.name,
        settings: v.a.settings,
        lots: tk && tk.sizing.ok ? tk.sizing.lots : null,
        budgetUsd: v.d.budget.riskUsd,
      };
    });

  /** Viser panelet. Bor det i en anden visning, skiftes der først. */
  const goto = useCallback(
    (id: string) => {
      const show = () => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      if (document.getElementById(id)) return show();
      // Egne skærme har ikke alle paneler: tilbage til visningerne, hvor panelet bor
      if (ws > 0) setWs(0);
      setView(viewOf(id));
      window.setTimeout(show, 80);
    },
    [ws, setWs, setView],
  );
  const showView = useCallback(
    (v: View) => {
      if (ws > 0) setWs(0);
      setView(v);
      window.scrollTo({ top: 0 });
    },
    [ws, setWs, setView],
  );

  const select = useCallback(
    (sym: string, scroll = false) => {
      setSel(sym);
      // På egne skærme følger chart-felterne selv det valgte par
      if (scroll && ws === 0) goto("sec-chart");
    },
    [goto, ws],
  );

  const copyTicket = async (t: Ticket) => {
    try {
      await navigator.clipboard.writeText(ticketText(t));
      flash("Ordre kopieret til udklipsholder");
    } catch {
      flash("Kunne ikke kopiere");
    }
  };

  const logout = async () => {
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  };

  // ── Kommandolinje ────────────────────────────────────────────────────────
  /** Er teksten selv en kommando (funktion, par eller sektion)? Ellers vælger Enter det øverste forslag. */
  const cmdAccepts = (raw: string) => {
    const c = parseCommand(
      raw,
      snap.syms.map((s) => s.sym),
    );
    if (c.fn || c.sym) return true;
    const head = c.text.split(/\s+/)[0];
    return ["MC", "BT", "JRNL", "RISK"].includes(head) || SECTIONS.some(([n, name]) => head === n || name.startsWith(head));
  };
  const runCmd = (raw: string) => {
    const go = VIEWS.find(([id]) => raw === `vis:${id}`);
    if (go) return showView(go[0]);
    const c = parseCommand(
      raw,
      snap.syms.map((s) => s.sym),
    );
    if (!c.text) return;
    const head = c.text.split(/\s+/)[0];
    const sec = SECTIONS.find(
      ([n, name]) =>
        head === n ||
        name.startsWith(head) ||
        (head === "MC" && name.startsWith("MONTE")) ||
        (head === "BT" && name === "BACKTEST") ||
        (head === "JRNL" && name === "JOURNAL") ||
        (head === "RISK" && name === "RISIKO"),
    );
    if (c.fn) {
      // Par + funktion (EURUSD HP): parret bliver det valgte
      if (c.sym) setSel(c.sym);
      const sym = c.sym ?? sel;
      switch (c.fn.code) {
        case "FXC":
          return openModal({ kind: "fxc", tab: "matrix" });
        case "WCRS":
          return openModal({ kind: "fxc", tab: "rank" });
        case "ECO":
          return openModal({ kind: "eco" });
        // Aktier har deres egen side (/aktier); koderne åbner den rigtige visning dér
        case "AKT":
          return router.push("/aktier");
        case "KANT":
          return router.push("/kant");
        case "IMAP":
          return router.push("/aktier?v=map");
        case "EQS":
          return router.push("/aktier?v=screen");
        case "SECT":
          return router.push("/aktier?v=sectors");
        case "MOV":
          return router.push("/aktier?v=movers");
        case "DES": {
          // DES AAPL: tickeren er det første ord, der ikke er en funktion eller et valutapar
          const t = (c.args[0] ?? "").replace(/[^A-Z0-9.-]/g, "").slice(0, 12);
          return router.push(t ? `/aktier?s=${encodeURIComponent(t)}` : "/aktier?v=screen");
        }
        case "CORR":
          return openModal({ kind: "corr", sym });
        case "HP":
          return openModal({ kind: "hp", sym });
        case "GP":
          return goto("sec-chart");
        case "BTST":
          return openModal({ kind: "btst", sym: c.sym });
        case "PORT":
          return openModal({ kind: "port" });
        case "FWD":
          return openModal({ kind: "fwd" });
        case "PASS":
          return openModal({ kind: "pass" });
        case "VOL":
          return openModal({ kind: "vol" });
        case "LAB":
          return router.push("/lab");
        case "ALRT":
          return openModal({ kind: "alrt" });
        case "FASE":
          return openModal({ kind: "phase" });
        case "TOP":
        case "TV": {
          // I standardvisningen ligger boksene nederst; i Launchpad vælges de som felter
          if (ws > 0) setWs(0);
          const id = c.fn.code === "TV" ? "sec-tv" : "sec-news";
          window.setTimeout(() => goto(id), ws > 0 ? 80 : 0);
          return;
        }
        case "BLP": {
          const n = Math.round(Number(c.args[0]));
          return setWs(n >= 0 && n <= 4 && c.args.length ? n : ws > 0 ? ws : 1);
        }
        case "TOK":
          return router.push("/tokens");
        case "BLIND":
          return router.push("/blind");
        case "TID":
          return router.push("/tid");
        case "CRYPTO":
          return router.push("/crypto");
        case "HELD":
          return router.push("/held");
        case "LOT":
          return openModal({ kind: "lot", sym });
        case "PINE":
          return openModal({ kind: "pine", at: new Date().toISOString() });
        case "BAL": {
          const v = Number((c.args[0] ?? "").replace(",", "."));
          if (v > 0) void run(() => updateAccountAction(active.id, { balance: v }, { reason: "kommandolinje" }), `Balance på ${active.name} sat til ${usd(v)}`);
          else openModal({ kind: "settings", balanceOnly: true });
          return;
        }
        case "NY":
          return openModal({ kind: "newAccount" });
        case "SET":
          return openModal({ kind: "settings", balanceOnly: false });
        case "OPDATER":
          return void requestRefresh(true);
        case "HELP":
          return openModal({ kind: "help" });
        case "LOGUD":
          return void logout();
      }
    } else if (c.sym) {
      const s = snap.syms.find((x) => x.sym === c.sym);
      select(c.sym, true);
      if (s) flash(`${s.sym} · ${px(livePx(s), s.digits)}`);
    } else if (sec) {
      goto(sec[2]);
    } else {
      flash(`Ukendt kommando: ${c.text}. Skriv HJÆLP for alle funktioner.`);
    }
  };

  // En funktion fra adressen åbnes én gang. Kun visninger kan åbnes sådan, aldrig noget, der ændrer en konto.
  // Next gemmer siden, når man går til en anden, så adressen læses hver gang og ikke kun ved start.
  const params = useSearchParams();
  const linkView = params.get("v");
  const linkFn = params.get("fn");
  const openLink = useEffectEvent(() => {
    if (linkView) showView(parseView(linkView));
    if (!linkFn) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("fn");
    window.history.replaceState(null, "", url);
    const f = parseCommand(linkFn.slice(0, 12), []).fn;
    if (f && linkable(f.code)) runCmd(f.code);
  });
  useEffect(() => {
    if (!linkView && !linkFn) return;
    const id = window.setTimeout(openLink, 0);
    return () => window.clearTimeout(id);
  }, [linkView, linkFn]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      // Ctrl+K / ⌘K: hurtig-paletten (også mens man skriver i kommandolinjen)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k" && !modal) {
        e.preventDefault();
        setPalette((v) => !v);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || modal || palette) return;
      if (e.key === "/") {
        e.preventDefault();
        cmdRef.current?.focus();
      } else if (e.key === "[" || e.key === "]") {
        const i = snap.syms.findIndex((s) => s.sym === sel);
        const n = snap.syms.length;
        if (n) setSel(snap.syms[(i + (e.key === "]" ? 1 : n - 1)) % n].sym);
      } else if (e.key === "?") {
        setModal({ kind: "help" });
      } else {
        const sec = SECTIONS.find(([k]) => k === e.key);
        if (sec) goto(sec[2]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal, palette, snap.syms, sel, goto]);

  // ── Bokse (samme bokse i standardvisningen og i Launchpad) ──────────────
  const digitsOf = (sym: string) => snap.syms.find((s) => s.sym === sym)?.digits ?? 5;
  const W = {
    orders: () => (
      <ActionsPanel
        snap={snap}
        account={account}
        activeId={active.id}
        multi={multi}
        d={d}
        groups={groups}
        exits={exits}
        soonExits={soonExits}
        medBars={snap.portfolio.all.medBars}
        now={now}
        win={win}
        onTake={(t, accountId) => openModal({ kind: "trade", ticket: t, accountId })}
        onClose={(p, accountId) => openModal({ kind: "close", p, accountId })}
        onCopy={copyTicket}
        onSelect={(s) => select(s)}
      />
    ),
    pos: (id?: string) => (
      <PositionsPanel
        id={id}
        d={d}
        account={account}
        onClose={(p) => openModal({ kind: "close", p, accountId: active.id })}
        onManual={() => openModal({ kind: "trade", ticket: null, accountId: active.id })}
        onSelect={(s) => select(s)}
      />
    ),
    chart: (sym: string, onSelect: (s: string) => void, id: string | null) => <ChartPanel id={id} snap={snap} sel={sym} onSelect={onSelect} d={d} />,
    risk: () => (
      <RiskPanel
        name={active.name}
        account={account}
        d={d}
        mc={mc}
        simTrades={mcInput.horizon}
        simEdge={mcEdge}
        onSettings={() => openModal({ kind: "settings", balanceOnly: false })}
        onBalance={() => openModal({ kind: "settings", balanceOnly: true })}
        onPhase={() => openModal({ kind: "phase" })}
      />
    ),
    strength: () => <StrengthPanel snap={snap} />,
    scan: (onSelect: (s: string) => void) => <ScannerPanel snap={snap} account={account} d={d} sel={sel} onSelect={onSelect} />,
    mc: () => (
      <MonteCarloPanel
        mc={mc}
        account={account}
        funded={funded}
        tradesPerYear={mcInput.tradesPerYear}
        years={mcYears}
        setYears={setMcYears}
        edge={mcEdge}
        setEdge={setMcEdge}
        ownExpR={snap.portfolio.all.expR}
        onSens={() => openModal({ kind: "pass" })}
      />
    ),
    bt: () => <EquityPanel snap={snap} />,
    dist: () => <DistPanel snap={snap} />,
    journal: () => <JournalPanel d={d} balances={balances.filter((x) => x.account_id === active.id)} digitsOf={digitsOf} onDelete={removeTrade} />,
    log: () => <LogPanel snap={snap} />,
    corr: (onSelect: (s: string) => void) => <CorrPanel snap={snap} onSelect={onSelect} />,
    eco: () => <EcoPanel snap={snap} now={now} mine={mine} onOpen={() => openModal({ kind: "eco" })} />,
    rank: () => <RankPanel snap={snap} onOpen={() => openModal({ kind: "fxc", tab: "rank" })} />,
    fn: () => <FunctionsPanel onRun={runCmd} />,
  };

  /** Ét felt i Launchpad. Et chart-felt husker sit eget par; andre bokse følger terminalens valgte par. */
  const renderTile = (tile: Tile, i: number) => {
    switch (tile.w) {
      case "chart":
        return W.chart(tile.sym && symList.includes(tile.sym) ? tile.sym : sel, (s) => setLayout(setTile(layout, i, { sym: s })), null);
      case "scan":
        return W.scan((s) => select(s));
      case "corr":
        return W.corr((s) => select(s));
      case "news":
        return <NewsPanel mine={mine} />;
      case "tv":
        return <TvPanel storeKey={`qs_tv_${ws}_${i}`} />;
      case "fxc":
        return <FxcPanel snap={snap} onSelect={(s) => select(s)} onOpen={() => openModal({ kind: "fxc", tab: "matrix" })} />;
      default:
        return W[tile.w]();
    }
  };

  // ── Banner ───────────────────────────────────────────────────────────────
  const sc = sessionClock(now);
  const pending = groups.filter((g) => g.rows.some((r) => !r.t.taken));
  const hot = d.watch.filter((w) => w.hot);
  const missing = sc.lastClosed !== snap.lastClosed || snap.stale.length > 0;
  let bannerKind: "act" | "warn" | "idle" = "idle";
  let bannerTag = "AFVENT";
  let bannerText = `Ingen handlinger. Næste daglige close om ${countdown(sc.nextCloseMs - now)} (${clock(sc.nextCloseMs, "Europe/Copenhagen", false)} dansk tid).`;
  if (exits.length || pending.length) {
    bannerKind = "act";
    bannerTag = "HANDLING";
    bannerText = [
      ...exits.map(({ a, p }) => `✕ LUK ${p.t.side > 0 ? "LONG" : "SHORT"} ${p.t.symbol}${multi ? ` (${a.name})` : ""}`),
      ...pending.map((g) => {
        const head = `${g.t.side > 0 ? "▲ KØB" : "▼ SÆLG"} ${g.sym} · stop ${px(g.t.stop, g.t.s.digits)}`;
        const per = g.rows
          .filter((r) => !r.t.taken)
          .map((r) => `${multi ? `${r.a.name} ` : ""}${r.t.sizing.ok ? `${lots(r.t.sizing.lots)} lot` : "for lille"}`)
          .join(" / ");
        return `${head} · ${per}`;
      }),
    ].join("   ·   ");
  } else if (missing) {
    bannerKind = "warn";
    bannerTag = "DATA";
    bannerText = refreshing
      ? `Henter close for ${day(sc.lastClosed)}…`
      : `Viser close ${day(snap.lastClosed)}. Close for ${day(sc.lastClosed)} er endnu ikke indlæst${snap.stale.length ? ` (${snap.stale.join(", ")})` : ""}.`;
  } else if (hot.length) {
    bannerKind = "warn";
    bannerTag = "PÅ VEJ";
    bannerText = `${hot.map((w) => `${w.side > 0 ? "▲" : "▼"} ${w.s.sym}`).join(" · ")} giver signal, hvis dagen lukker på nuværende kurs. Close om ${countdown(sc.nextCloseMs - now)}.`;
  }

  const age = now - snap.asof;
  const b = d.budget;
  // Serverfelter til overblikket (dashboard-kontrakten fra /api/dashboard). Intet svar endnu: null → "afventer data". Testdata kun med ?mock=1.
  const minute = Math.floor(now / 60000);
  const dash = useMemo(
    () => (mock ? mockDashboard(mock, accounts.map((a) => ({ id: a.id, name: a.name, phase: a.settings.phase, accType: a.settings.accType })), minute * 60000) : apiDash),
    [mock, accounts, minute, apiDash],
  );
  const sess = dash?.session.state === "ok" ? dash.session.data : null;
  // Horisont i handler: kun serverens tal for den aktive konto (pass.horizonTrades fra /api/dashboard). Intet tal → ingen horisont vist.
  const dashAcct = dash?.accounts.state === "ok" ? (dash.accounts.data.find((x) => x.id === active.id) ?? null) : null;
  const horizonTrades = dashAcct && dashAcct.pass.state === "ok" ? dashAcct.pass.data.horizonTrades : null;
  // Serverens session (når den findes) driver rollover-advarslen og "LUK FØR CLOSE?"-kortet; ellers den eksisterende tidsregel
  const win = sess
    ? {
        rollover: sess.phase === "rollover",
        preClose: sess.phase === "pre_close",
        closeDk: (sess.activeRollover ?? sess.rolloverWindow).start.dkClock,
        reopenDk: (sess.activeRollover ?? sess.rolloverWindow).end.dkClock,
      }
    : execWindow(now);
  const cols = useMemo(() => accountCols(views, dash, minute * 60000), [views, dash, minute]);
  const hotPairs = useMemo(() => [...new Set([...views.flatMap((v) => v.d.open.map((p) => p.t.symbol)), ...d.tickets.map((t) => t.s.sym)])], [views, d]);
  const paletteItems: PaletteItem[] = [
    ...VIEWS.map(([id, name, desc]) => ({ run: `vis:${id}`, code: name, name: desc, group: "VISNING" })),
    ...SECTIONS.map(([k, name]) => ({ run: name, code: k, name, desc: "Hop til panelet", group: "PANEL" })),
    ...FUNCTIONS.map((f) => ({ run: f.code, code: f.code, name: f.name, desc: f.desc, group: f.group })),
    ...snap.syms.map((x) => ({ run: x.sym, code: x.sym, name: `Vis ${x.sym} i chartet`, group: "PAR" })),
  ];
  // Serverens chance, når den er der. Backtestens tal er langt højere og må ikke stå uden sit navn.
  const pass = dashAcct?.pass.state === "ok" ? dashAcct.pass.data : null;
  // Alt, panelerne i Still bruger. Uret er med som hele minutter (kalenderen tæller ned).
  const still = [screen, snap, accounts, trades, balances, active.id, sel, mc, mcYears, mcEdge, horizonTrades, cols, live, refreshing, sysErr, me, ws, minute];
  const closeView = modal?.kind === "close" ? (views.find((v) => v.a.id === modal.accountId) ?? view) : null;

  return (
    <div className={cls("term", "fx2", ws > 0 && "padmode", ws > 0 && layout.compact && "compact")}>
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">QS</div>
          <div>
            <div className="brand-name">FTMO-QS TERMINAL</div>
            <div className="brand-sub">TREND-PULLBACK · CPPI</div>
          </div>
        </div>
        <ScreenTabs active="fx" onSearch={() => setPalette(true)} />
        <span className="topbar-sp" />
        <AccountSwitcher views={views} activeId={active.id} onSwitch={switchAccount} onNew={() => openModal({ kind: "newAccount" })} />
        <UserChip me={me} onClick={() => openModal({ kind: me.profile ? "profile" : "invite" })} />
      </header>

      <div className="statbar">
        <div className="kpis">
          <div className="kpi">
            <span className="kpi-l">BALANCE</span>
            <Num className="kpi-v" v={account.balance} f={usd} />
          </div>
          <div className="kpi">
            <span className="kpi-l">BUFFER</span>
            <Num className={cls("kpi-v", b.cushion <= 0 && "dn")} v={b.cushion} f={usd} />
          </div>
          <div className="kpi">
            <span className="kpi-l">RISIKO / HANDEL</span>
            <Num className="kpi-v" v={b.riskUsd} f={usd} />
          </div>
          <div className="kpi">
            <span className="kpi-l">{funded ? "PROFIT" : "TIL MÅL"}</span>
            {funded ? (
              <Num className={cls("kpi-v", tone(account.balance - account.acctSize))} v={account.balance - account.acctSize} f={(x) => signedUsd(x, 0)} />
            ) : (
              <Num className="kpi-v" v={b.need} f={(x) => (x > 0 ? usd(x, 0) : "nået")} />
            )}
          </div>
          <div className="kpi">
            <span className="kpi-l">ÅBNE</span>
            <span className="kpi-v">
              {d.slotsUsed}/{account.maxOpen}
              {d.slotsUsed > 0 && <Num className={cls("kpi-x", tone(d.floating))} v={d.floating} f={(x) => signedUsd(x, 0)} />}
            </span>
          </div>
          <div className="kpi" title={pass ? "Beregnet på serveren ud fra den usikre kant" : "Serverens tal er ikke hentet endnu"}>
            <span className="kpi-l">{(pass ? pass.metric === "survive" : funded) ? "CHANCE FOR AT OVERLEVE" : "CHANCE FOR AT BESTÅ"}</span>
            <span className="kpi-v">
              {pass ? chance(pass.p) : "–"}
              {pass && (
                <span className="kpi-x dim">
                  {chance(pass.lo)}–{chance(pass.hi)}
                </span>
              )}
            </span>
          </div>
        </div>
        <div className="clocks">
          <div className="clock">
            <span className="kpi-l">{sc.open ? "CLOSE OM" : "MARKED LUKKET · CLOSE OM"}</span>
            <span className="kpi-v">{countdown(sc.nextCloseMs - now)}</span>
          </div>
          <div className="clock clock-main" title={`New York ${clock(now, "America/New_York", false)} · London ${clock(now, "Europe/London", false)} · Tokyo ${clock(now, "Asia/Tokyo", false)}`}>
            <span className="kpi-l">KBH</span>
            <span className="kpi-v">{clock(now, "Europe/Copenhagen")}</span>
          </div>
        </div>
      </div>

      <Mt5Live />

      <nav className="viewbar" aria-label="Visninger">
        <div className="views">
          {VIEWS.map(([id, name, desc]) => (
            <button key={id} type="button" className={cls("view-tab", ws === 0 && screen === id && "on")} aria-current={ws === 0 && screen === id ? "true" : undefined} title={desc} onClick={() => showView(id)}>
              {name}
              {id === "overblik" && exits.length + pending.length > 0 && <i className="view-dot" aria-label="Noget venter på dig" />}
            </button>
          ))}
        </div>
        <span className="view-pads" role="group" aria-label="Egne skærme">
          <span className="kpi-l">EGNE SKÆRME</span>
          {[1, 2, 3, 4].map((n) => (
            <button key={n} type="button" className={cls("view-tab", ws === n && "on")} aria-pressed={ws === n} title={`Skærm ${n}: vælg selv charts, nyheder og TV`} onClick={() => setWs(ws === n ? 0 : n)}>
              {n}
            </button>
          ))}
        </span>
        <CommandLine syms={symList} onRun={runCmd} inputRef={cmdRef} accepts={cmdAccepts} />
        <button type="button" className="view-tab" onClick={() => openModal({ kind: "pine", at: new Date().toISOString() })} title="Kopiér de seneste TradingView-scripts">
          Pine
        </button>
        <button type="button" className="view-tab" onClick={() => openModal({ kind: "help" })} title="Hjælp (?)">
          Hjælp
        </button>
      </nav>

      {ws > 0 && (
        <LaunchBar
          ws={ws}
          onWs={setWs}
          layout={layout}
          onChange={setLayout}
          editing={editing}
          onEditing={setEditing}
          onReset={() => setLayout(defaultLayout(ws))}
          onPopout={popout}
        />
      )}

      {ws > 0 ? (
        <div className={cls("banner", bannerKind)} role="status">
          <span className="tag">{bannerTag}</span>
          <span className="grow">{msg ?? bannerText}</span>
          <span className="dim">close {day(snap.lastClosed)}</span>
        </div>
      ) : screen !== "overblik" && screen !== "alt" ? (
        // De andre visninger viser kun beskeden, når der er noget at gøre eller sige
        (msg || bannerKind === "act") && (
          <button type="button" className={cls("banner", "slim", bannerKind)} onClick={() => showView("overblik")}>
            <span className="tag">{bannerTag}</span>
            <span className="grow">{msg ?? bannerText}</span>
            <span aria-hidden>→</span>
          </button>
        )
      ) : (
        <NextAction
          snap={snap}
          account={account}
          d={d}
          multi={multi}
          now={now}
          sc={sc}
          win={win}
          pending={pending}
          exits={exits}
          soonExits={soonExits}
          hot={hot}
          missing={missing}
          refreshing={refreshing}
          kind={bannerKind}
          tag={bannerTag}
          detail={msg ?? bannerText}
          onGoto={goto}
          onClose={(p, accountId) => openModal({ kind: "close", p, accountId })}
          dash={dash}
          activeId={active.id}
          mock={!!mock}
        />
      )}

      {(ws > 0 || screen === "marked" || screen === "alt") && <div className="tape" aria-hidden>
        <div className="tape-track">
          {[0, 1].map((k) =>
            snap.syms.map((s) => (
              <span key={`${k}-${s.sym}`} className="tape-item">
                <span className="white b">{s.sym}</span>
                <span>{px(livePx(s), s.digits)}</span>
                <span className={move(s.chgPct)}>{signed(s.chgPct, 2)}%</span>
                <span className="dim">z {signed(s.z, 2)}</span>
                {s.pos !== 0 && <span className={s.pos > 0 ? "mv-up" : "mv-dn"}>{s.pos > 0 ? "▲ LONG" : "▼ SHORT"}</span>}
              </span>
            )),
          )}
        </div>
      </div>}

      {ws > 0 ? (
        <Launchpad layout={layout} onChange={setLayout} editing={editing} syms={symList} render={renderTile} />
      ) : (
        <main className={cls("grid", "view-in")} data-view={screen} key={screen}>
          {screen === "overblik" && multi && <AccountCards cols={cols} activeId={active.id} onSwitch={switchAccount} />}
          {(screen === "overblik" || screen === "alt") && (
            <>
              <div className="stack col-3 row-a">
                {W.orders()}
                {W.pos("sec-pos")}
              </div>
              <Still
                on={still}
                render={() => (
                  <>
                    <div className="stack col-6 row-a chart-col">{W.chart(sel, (s) => select(s), "sec-chart")}</div>
                    <div className="stack col-3 row-a order-risk">
                      {W.risk()}
                      {screen === "alt" && W.strength()}
                    </div>
                  </>
                )}
              />
            </>
          )}
          <Still
            on={still}
            render={() => (
              <>
                {screen === "sammenlign" && (
                  <>
                    <AccountTable cols={cols} activeId={active.id} onSwitch={switchAccount} />
                    <PairCompare snap={snap} start={hotPairs} onSelect={(s) => select(s, true)} />
                    <CompareLinks onRun={runCmd} />
                  </>
                )}
                {screen === "marked" && (
                  <>
                    <div className="stack col-3">
                      {W.strength()}
                      {W.rank()}
                    </div>
                    <div className="col-9 wide-panel">{W.scan((s) => select(s, true))}</div>
                    {W.eco()}
                    {W.corr((s) => select(s, true))}
                    <NewsPanel id="sec-news" fk="9" mine={mine} />
                    <TvPanel id="sec-tv" />
                  </>
                )}
                {screen === "analyse" && (
                  <>
                    {W.mc()}
                    {W.bt()}
                    {W.dist()}
                    {W.log()}
                    {W.fn()}
                  </>
                )}
                {screen === "handler" && (
                  <>
                    <div className="stack col-9">{W.journal()}</div>
                    <div className="stack col-3">
                      {W.pos("sec-pos")}
                      <DataPanel snap={snap} live={live} refreshing={refreshing} sysErr={sysErr} onRefresh={() => requestRefresh(true)} />
                    </div>
                  </>
                )}
                {screen === "alt" && (
                  <>
                    {W.scan((s) => select(s, true))}
                    {W.mc()}
                    {W.bt()}
                    {W.dist()}
                    {W.journal()}
                    {W.log()}
                    {W.corr((s) => select(s, true))}
                    <div className="col-2 stack">
                      <DataPanel snap={snap} live={live} refreshing={refreshing} sysErr={sysErr} onRefresh={() => requestRefresh(true)} />
                    </div>
                    {W.eco()}
                    {W.rank()}
                    {W.fn()}
                    <NewsPanel id="sec-news" fk="9" mine={mine} />
                    <TvPanel id="sec-tv" />
                  </>
                )}
              </>
            )}
          />
        </main>
      )}

      <footer className="status">
        <span>
          <span className={cls("dot", sysErr ? "bad" : missing || age > 6 * 3600000 ? "warn" : undefined)} />
          {refreshing ? "HENTER KURSER…" : `DATA ${stamp(snap.asof)} (${ago(snap.asof, now)} siden)`}
        </span>
        <span className="opt">KONTO {active.name.toUpperCase()}</span>
        <span className="opt">{snap.source}</span>
        <span className="opt">SENESTE CLOSE {day(snap.lastClosed).toUpperCase()}</span>
        {!live && <span className="amber">LOKAL TILSTAND</span>}
        <span className="sp" />
        <span className="opt">/ KOMMANDO · [ ] SKIFT PAR · 1–9 PANELER</span>
        <button onClick={() => requestRefresh(true)}>OPDATER</button>
        {me.role === "owner" && <button onClick={() => openModal({ kind: "invite" })}>INVITÉR</button>}
        {me.profile && <button onClick={() => openModal({ kind: "profile" })}>PROFIL</button>}
        <button onClick={logout}>LOG UD</button>
      </footer>

      {modal?.kind === "lot" && (
        <Modal title="LOT · RISIKO OG LOTS" size="wide" onClose={() => setModal(null)}>
          <LotCalculator quotes={calcQuotes} account={account} riskUsd={b.riskUsd} sym={modal.sym} />
        </Modal>
      )}

      {palette && <CommandPalette items={paletteItems} onRun={runCmd} onClose={() => setPalette(false)} />}

      {modal?.kind === "profile" && me.profile && (
        <ProfileModal me={me} onSaved={(u) => setMe((m) => ({ ...m, profile: u }))} onFlash={flash} onClose={() => setModal(null)} />
      )}
      {modal?.kind === "invite" && me.role === "owner" && <InviteModal onFlash={flash} onClose={() => setModal(null)} />}

      {modal?.kind === "trade" && (
        <TradeModal
          snap={snap}
          ticket={modal.ticket}
          accounts={tradeOptions(modal.ticket)}
          initialAccountId={modal.accountId}
          busy={busy}
          error={formErr}
          onSubmit={submitOpen}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "close" && closeView && (
        <CloseModal
          p={modal.p}
          account={closeView.a.settings}
          accountName={multi ? closeView.a.name : undefined}
          busy={busy}
          error={formErr}
          onSubmit={(f) => submitClose(modal.p, f)}
          onDelete={() => removeTrade(modal.p.t)}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "settings" && (
        <SettingsModal
          key={active.id}
          name={active.name}
          account={account}
          focusBalance={modal.balanceOnly}
          canArchive={multi}
          busy={busy}
          error={formErr}
          onSubmit={submitSettings}
          onArchive={archiveActive}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "newAccount" && (
        <NewAccountModal
          snap={snap}
          edge={mcEdge}
          existingNames={accounts.map((a) => a.name)}
          busy={busy}
          error={formErr}
          onSubmit={submitNewAccount}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "pine" && (
        <PineModal
          input={{
            params: snap.params,
            account,
            accountName: active.name,
            symbols: LIVE_SYMBOLS.filter((s) => snap.syms.some((x) => x.sym === s.sym)),
            costPips: COST_PIPS,
            swapPipsPerNight: REALISM.swapPipsPerNight,
            stopSlipPips: REALISM.stopSlipPips,
            generatedAt: modal.at,
          }}
          onCopied={flash}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "help" && <HelpModal snap={snap} onClose={() => setModal(null)} />}
      {modal?.kind === "fxc" && (
        <FxcScreen
          snap={snap}
          initialTab={modal.tab}
          onSelect={(s) => {
            setModal(null);
            select(s, true);
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "corr" && <CorrScreen snap={snap} sel={modal.sym} onSelect={(s) => select(s)} onClose={() => setModal(null)} />}
      {modal?.kind === "hp" && <HpScreen snap={snap} sel={modal.sym} onSelect={(s) => select(s)} onClose={() => setModal(null)} />}
      {modal?.kind === "btst" && <BtstScreen snap={snap} initialSym={modal.sym} onClose={() => setModal(null)} />}
      {modal?.kind === "port" && (
        <PortScreen
          snap={snap}
          accountName={active.name}
          closed={d.closed}
          allClosed={multi ? trades.filter((t) => t.status === "closed") : null}
          digitsOf={digitsOf}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "fwd" && <FwdScreen snap={snap} trades={trades} accountId={active.id} accountName={active.name} onClose={() => setModal(null)} />}
      {modal?.kind === "pass" && (
        <PassScreen
          mcInput={mcInput}
          horizonYears={mcYears}
          horizonTrades={horizonTrades}
          riskUsd={d.budget.riskUsd}
          bufferUsd={d.budget.cushion}
          accountUsd={account.balance}
          accountName={active.name}
          edgeLabel={mcEdge === "tv" ? "TradingView-referencen" : "terminalens backtest inkl. in-sample-handler"}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "vol" && <VolScreen onClose={() => setModal(null)} />}
      {modal?.kind === "eco" && <EcoScreen snap={snap} now={now} mine={mine} onClose={() => setModal(null)} />}
      {modal?.kind === "phase" && (
        <PhaseModal
          key={active.id}
          name={active.name}
          account={account}
          busy={busy}
          error={formErr}
          onSubmit={(patch, label) => run(() => updateAccountAction(active.id, patch, { reason: `fase: ${label}` }), `${active.name} er nu i ${label}`)}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "alrt" && <AlrtScreen snap={snap} accounts={accounts} trades={trades} live={live} onFlash={flash} onClose={() => setModal(null)} />}
    </div>
  );
}

function DataPanel(props: { snap: Snapshot; live: boolean; refreshing: boolean; sysErr: string | null; onRefresh: () => void }) {
  const { snap } = props;
  const first = snap.syms.reduce((m, s) => (s.histFrom < m ? s.histFrom : m), "9999");
  return (
    <section className="panel">
      <header className="panel-h">
        <span className="t">SYSTEM</span>
        <span className="sp" />
        <button className="btn sm" onClick={props.onRefresh} disabled={props.refreshing}>
          {props.refreshing ? "HENTER…" : "OPDATER"}
        </button>
      </header>
      <div className="panel-b">
        <div className="rows">
          <span className="k">Snapshot</span>
          <span className="v">{stamp(snap.asof)}</span>
          <span className="k">Seneste close</span>
          <span className="v">{day(snap.lastClosed)}</span>
          <span className="k">Dannende bar</span>
          <span className="v">{snap.forming ? day(snap.forming) : "weekend"}</span>
          <span className="k">Historik fra</span>
          <span className="v">{first.slice(0, 7)}</span>
          <span className="k">API-credits tilbage</span>
          <span className="v">{snap.credits ?? "–"}</span>
          <span className="k">Tilstand</span>
          <span className={cls("v", props.live ? "up" : "amber")}>{props.live ? "LIVE" : "LOKAL"}</span>
        </div>
        {props.sysErr && <div className="err">Seneste opdatering fejlede: {props.sysErr}</div>}
        <div className="note">
          Kurser hentes automatisk efter daglig close og når du åbner siden. Signaler bygger kun på lukkede dagsbars og ændrer sig ikke
          bagefter.
        </div>
        <div className="note">
          Stopniveauer ved signal: {snap.params.stopAtr} × ATR{snap.params.atrLen}.
        </div>
      </div>
    </section>
  );
}
