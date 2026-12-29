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
import { cls, clock, countdown, day, isNum, lots, px, signedUsd, sizeLabel, stamp, usd } from "@/lib/format";
import { FUNCTIONS, parseCommand, fnGroup } from "@/lib/functions";
import { journalNews, journalStamp } from "@/lib/journalStamp";
import { quotesFromSnapshot, QUOTES_KEY } from "@/lib/lotcalc";
import { parseLayout, type Layout } from "@/lib/launchpad";
import type { TerminalData } from "@/lib/load";
import { simulateChallenge } from "@/lib/quant/montecarlo";
import type { Snapshot } from "@/lib/snapshot";
import { headline } from "@/lib/headline";
import { mt5Problem, QUOTE_FRESH_MS, withLive, type Mt5Watch } from "@/lib/mt5watch";
import { pairByNo, pairNo, sheetByName, sheetSuggest } from "@/lib/sheets";
import type { Account, TradeRow } from "@/lib/store";
import { execWindow, sessionClock } from "@/lib/time";
import { scaleOf, tradeCase as caseOf } from "@/lib/tradeCase";
import { dialogOpen } from "@/lib/dialog";
import { useStored } from "@/lib/useStored";
import { accountCols } from "@/lib/compare";
import { HI_COOKIE, HI_SECONDS, linkable, parseView, VIEW_COOKIE, viewOf, VIEWS, type View } from "@/lib/views";
import { InviteModal, ProfileModal, type MeInfo } from "./profile";
import { AlrtScreen } from "./AlrtScreen";
import { LotCalculator } from "./calc/LotCalculator";
import type { PaletteItem } from "./CommandPalette";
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
import { FwdScreen, PassScreen, VolScreen } from "./quantScreens";
import { forget } from "./sheet/memory";
import { Sheet, type AccountRow, type BlockInfo, type Msg } from "./sheet";
import { Facts, OwnScreen, SCREENS, type Boxes, type Term } from "./views";
import { DeskContext, type Desk } from "./terminal/desk";
import { brokenOn, steps, waitsFor } from "./terminal/model";
import { codeText } from "./storedText";
import { parseMoney } from "./calc/parse";
import type { Plan } from "./terminal/plan";
import { Welcome, type Check } from "./Welcome";
import { useTabVisible } from "./useTabVisible";
import { BtstScreen, CorrScreen, EcoPanel, EcoScreen, FunctionsPanel, FxcScreen, HpScreen, PortScreen, RankPanel } from "./screens";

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

/** Panelerne ved navn: [ord i kommandolinjen, id] */
const SECTIONS: [string, string][] = [
  ["Orders", "sec-orders"],
  ["Chart", "sec-chart"],
  ["Risk", "sec-risk"],
  ["Scan", "sec-scan"],
  ["Monte Carlo", "sec-mc"],
  ["Backtest", "sec-bt"],
  ["Journal", "sec-jrnl"],
  ["Calendar", "sec-mkt"],
  ["News", "sec-news"],
];
// De gamle danske ord kan stadig skrives, men vises aldrig
const ALIAS: Record<string, string> = { MC: "sec-mc", BT: "sec-bt", JRNL: "sec-jrnl", ORDRER: "sec-orders", RISIKO: "sec-risk", KALENDER: "sec-mkt", NYHEDER: "sec-news" };
const sectionOf = (head: string) => ALIAS[head] ?? (head.length > 1 ? SECTIONS.find(([name]) => name.toUpperCase().startsWith(head))?.[1] : undefined);

const STALE_MS = 20 * 60 * 1000;
export default function Terminal({
  initial,
  initialAccountId,
  initialWs = 0,
  initialView = "overblik",
  welcome = false,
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
  /** Vis velkomstskærmen (første besøg i tre timer, eller et tryk på mærket) */
  welcome?: boolean;
  /** Sidst valgte visning (cookie) eller ?v=… */
  initialView?: View;
}) {
  const [snap, setSnap] = useState<Snapshot>(initial.snapshot);
  const [accounts, setAccounts] = useState<Account[]>(initial.accounts);
  const [trades, setTrades] = useState<TradeRow[]>(initial.trades);
  const [balances, setBalances] = useState(initial.balances);
  const [activeId, setActiveId] = useState(initialAccountId);
  const [me, setMe] = useState<MeInfo>(meInitial);
  // Tegningen begynder ved dagens første trin: en handel, der skal lukkes, så et signal, så det par, der er nærmest
  const [sel, setSel] = useState<string>(() => {
    const { snapshot: s, accounts: all, trades: tr } = initial;
    const first = all.map((a) => derive(s, a.settings, tr.filter((t) => t.account_id === a.id)));
    const exit = first.flatMap((d) => d.exits)[0]?.t.symbol;
    const todo = first.flatMap((d) => d.tickets).find((t) => !t.taken)?.s.sym;
    const held = first.flatMap((d) => d.open)[0]?.t.symbol;
    return exit ?? todo ?? held ?? first[0]?.watch[0]?.s.sym ?? s.syms[0]?.sym ?? "EURUSD";
  });
  /** Handlen, der er valgt i listen. Et andet par vælger den fra. */
  const [tradeId, setTradeId] = useState<string | null>(null);
  // Starter på snapshot-tiden, så server og klient renderer ens; tikker derefter hvert sekund
  const [now, setNow] = useState(initial.snapshot.asof);
  const [modal, setModal] = useState<ModalState>(null);
  const [hi, setHi] = useState(welcome);
  const [landed, setLanded] = useState(false);
  const drawn = useRef<{ sym: string; plan: Plan } | null>(null);
  const [mt5Asked, setMt5Asked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sysErr, setSysErr] = useState<string | null>(initial.system.last_error);
  const [mcYears, setMcYears] = useState(2);
  const [mcEdge, setMcEdge] = useState<"own" | "tv">("own");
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
    document.title = ws > 0 ? `Pullback Terminal · Screen ${ws}` : "Pullback Terminal";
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
    if (!w) setMsg({ text: "The browser blocked the new window. Allow pop-ups for this site and try again.", warn: true });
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

  // Velkomstskærmen kommer igen efter tre timer væk. Tiden regnes fra, man sidst forlod siden.
  useEffect(() => {
    if (hi) return;
    const seen = () => {
      try {
        document.cookie = `${HI_COOKIE}=1; path=/; max-age=${HI_SECONDS}; samesite=lax`;
      } catch {
        // cookies er låst: velkomsten vises næste gang
      }
    };
    seen();
    document.addEventListener("visibilitychange", seen);
    const id = setInterval(seen, 600_000);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      clearInterval(id);
    };
  }, [hi]);
  const closeHi = useCallback((onto: boolean) => {
    setHi(false);
    setLanded(onto);
    if (onto) window.setTimeout(() => setLanded(false), 400);
    const url = new URL(window.location.href);
    if (!url.searchParams.has("velkommen")) return;
    url.searchParams.delete("velkommen");
    window.history.replaceState(null, "", url);
  }, []);
  // MT5-vagten svarer inden for få sekunder. Derefter er tavshed et svar.
  useEffect(() => {
    const id = setTimeout(() => setMt5Asked(true), 5000);
    return () => clearTimeout(id);
  }, []);

  /** Beskeden står i kommandolinjen. `warn`: noget gik galt. */
  const flash = useCallback((text: string, warn = false) => {
    setMsg({ text, warn });
    window.setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 6000);
  }, []);

  // ── Konti ────────────────────────────────────────────────────────────────
  // MT5's egen kurs og gevinst på åbne handler, når vagten har meldt friske tal
  const [watch, setWatch] = useState<Mt5Watch | null>(null);
  // Beholder den gamle melding, når kursen er den samme, så derive() og simuleringen ikke regnes om uden grund
  // Den seneste melding om selve programmet. Den er ny, også når kursen er den samme.
  const [beat, setBeat] = useState<Mt5Watch | null>(null);
  const onWatch = useCallback((w: Mt5Watch | null) => {
    setWatch((old) => (old && old.quotes?.at === w?.quotes?.at ? old : w));
    setBeat(w);
  }, []);
  const quotesAt = watch?.quotes?.at ?? 0;
  const freshQuotes = Math.abs(now - quotesAt) <= QUOTE_FRESH_MS;
  const marked = useMemo(() => (freshQuotes ? withLive(trades, watch, quotesAt) : trades), [trades, watch, quotesAt, freshQuotes]);
  const views = useMemo<AccountView[]>(
    () => accounts.map((a) => ({ a, d: derive(snap, a.settings, marked.filter((t) => t.account_id === a.id)) })),
    [snap, accounts, marked],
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

  const nameOf = useCallback((id: string) => accounts.find((a) => a.id === id)?.name ?? "the account", [accounts]);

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
        setFormErr(r.error ?? "Error");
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
          if (!synced) flash("New prices loaded");
        }
      }
    } catch {
      // netværksfejl: prøv igen ved næste tik
    }
  }, [snap.asof, flash, syncJournal]);

  const requestRefresh = useCallback(
    async (manual: boolean) => {
      if (!live) {
        if (manual) flash("Local mode: no live refresh");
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
          if (manual) flash("Loading prices. It takes about a minute");
        } else if (manual) {
          flash(r.reason ?? r.error ?? "Could not start the refresh", !!r.error || !r.reason);
        }
      } catch {
        if (manual) flash("No connection", true);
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
        setFormErr("No connection to the server");
      } finally {
        mut.current.active--;
        mut.current.seq++;
        setBusy(false);
      }
    },
    [apply, flash],
  );

  const submitOpen = (f: OpenForm) =>
    run(() => openTradeAction(f), multi ? `${f.symbol} registered on ${nameOf(f.accountId)}` : `${f.symbol} registered`);
  const submitClose = (p: OpenPosition, f: CloseForm) => run(() => closeTradeAction({ id: p.t.id, ...f }), `${p.t.symbol} closed`);
  const submitSettings = (patch: Partial<AccountSettings>, name: string) =>
    run(() => updateAccountAction(active.id, patch, { name, reason: "manuel" }), "Account updated");
  const submitNewAccount = (inp: NewAccountInput) => run(() => createAccountAction(inp), `Account ${inp.name} created`);
  const archiveActive = () => run(() => archiveAccountAction(active.id), `${active.name} archived`);
  const removeTrade = (t: TradeRow) => run(() => deleteTradeAction(t.id), "Trade deleted");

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
      flash("Order copied to the clipboard");
    } catch {
      flash("Could not copy", true);
    }
  };

  // ── Kommandolinje ────────────────────────────────────────────────────────
  const accountByName = (raw: string) => accounts.find((a) => a.name.toLowerCase() === raw.trim().toLowerCase());
  /** Er teksten selv en kommando? Ellers vælger Enter det øverste forslag. */
  const cmdAccepts = (raw: string) => {
    const c = parseCommand(
      raw,
      snap.syms.map((s) => s.sym),
    );
    return !!(c.fn || c.sym || pairByNo(raw) || accountByName(raw) || sheetByName(raw) || sectionOf(c.text.split(/\s+/)[0]));
  };
  const runCmd = (raw: string) => {
    const go = VIEWS.find(([id]) => raw === `vis:${id}`);
    if (go) return showView(go[0]);
    // Panelernes navne er også koder for noget andet (Backtest, Calendar), så paletten bruger id'et
    const hop = SECTIONS.find(([, id]) => raw === `hop:${id}`);
    if (hop) return goto(hop[1]);
    const byNo = pairByNo(raw);
    if (byNo && symList.includes(byNo)) return select(byNo, true);
    const acct = accountByName(raw);
    if (acct) {
      switchAccount(acct.id);
      return flash(`${acct.name} is chosen`);
    }
    const c = parseCommand(
      raw,
      snap.syms.map((s) => s.sym),
    );
    if (!c.text) return;
    const head = c.text.split(/\s+/)[0];
    const sec = sectionOf(head);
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
          // Kun ét beløb, der kan læses med sikkerhed. "9,150" er ni tusind, og alt andet end et rent tal åbner dialogen.
          const v = c.args.length === 1 ? parseMoney(c.args[0]) : NaN;
          if (v > 0) void run(() => updateAccountAction(active.id, { balance: v }, { reason: "kommandolinje" }), `Balance on ${active.name} set to ${usd(v)}`);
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
          return void fetch("/api/logout", { method: "POST" })
            .catch(() => {})
            .then(() => {
              forget();
              router.replace("/login");
            });
      }
    } else if (c.sym) {
      const s = snap.syms.find((x) => x.sym === c.sym);
      select(c.sym, true);
      if (s) flash(`${s.sym} · ${px(livePx(s), s.digits)}`);
    } else if (sec) {
      goto(sec);
    } else if (sheetByName(raw)) {
      openHref(sheetByName(raw) as string);
    } else {
      flash(`Unknown command: ${c.text}. Type HELP for all functions.`, true);
    }
  };

  /** Åbner en af Terminals egne adresser på stedet. false = ikke vores. */
  const openLocal = (href: string): boolean => {
    const url = new URL(href, window.location.origin);
    if (url.pathname !== "/") return false;
    const q = url.searchParams;
    const v = q.get("v");
    const n = Number(q.get("ws"));
    const par = q.get("par");
    const fn = q.get("fn");
    if (v) showView(parseView(v));
    if (n >= 1 && n <= 4) setWs(n);
    if (par && symList.includes(par)) {
      if (fn) setSel(par);
      else select(par, true);
    }
    // Kun visninger kan åbnes fra en adresse, aldrig noget, der ændrer en konto
    const f = fn ? parseCommand(fn.slice(0, 12), []).fn : null;
    if (f && linkable(f.code)) runCmd(f.code);
    if (q.has("profil")) openModal({ kind: me.profile ? "profile" : "invite" });
    if (q.has("velkommen")) setHi(true);
    return true;
  };
  const openHref = (href: string) => {
    if (!openLocal(href)) router.push(href);
  };
  // Next gemmer siden, når man går til en anden, så adressen læses hver gang og ikke kun ved start.
  const params = useSearchParams();
  const link = ["v", "ws", "par", "fn", "profil"].filter((k) => params.has(k)).map((k) => `${k}=${encodeURIComponent(params.get(k) ?? "")}`).join("&");
  const openLink = useEffectEvent(() => {
    openLocal(`/?${link}`);
    // Det, der kun skal ske én gang, fjernes fra adressen
    const url = new URL(window.location.href);
    for (const k of ["fn", "par", "profil"]) url.searchParams.delete(k);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  });
  useEffect(() => {
    if (!link) return;
    const id = window.setTimeout(openLink, 0);
    return () => window.clearTimeout(id);
  }, [link]);

  const kind = ws > 0 ? "lang" : SCREENS[screen].kind;
  useEffect(() => {
    // Fanen er skjult af Next, når man er på en anden side
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !document.getElementById("terminal")?.checkVisibility() || dialogOpen()) return;
      if (el?.closest?.("input, textarea, select")) return;
      // [ og ] skifter par alle steder. Pilene gør det kun på et tegneblad, og kun når intet andet har fokus.
      const free = kind === "tegning" && !el?.closest?.("button, a, [tabindex='0'], [role]");
      const step = e.key === "]" || (free && e.key === "ArrowDown") ? 1 : e.key === "[" || (free && e.key === "ArrowUp") ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const i = snap.syms.findIndex((s) => s.sym === sel);
      const n = snap.syms.length;
      if (n) setSel(snap.syms[(i + step + n) % n].sym);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [snap.syms, sel, kind]);

  // ── Dagens tilstand ──────────────────────────────────────────────────────
  const sc = sessionClock(now);
  const pending = groups.filter((g) => g.rows.some((r) => !r.t.taken));
  const hot = d.watch.filter((w) => w.hot);
  const missing = sc.lastClosed !== snap.lastClosed || snap.stale.length > 0;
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
  // ── Bokse (samme bokse i standardvisningen og i Launchpad) ──────────────
  const digitsOf = (sym: string) => snap.syms.find((s) => s.sym === sym)?.digits ?? 5;
  const W: Boxes = {
    orders: () => (
      <ActionsPanel
        snap={snap}
        account={account}
        activeId={active.id}
        multi={multi}
        d={d}
        limits={{ dash, cols }}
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
    data: () => <DataPanel snap={snap} live={live} refreshing={refreshing} sysErr={sysErr} onRefresh={() => requestRefresh(true)} />,
  };

  // ── Banner ───────────────────────────────────────────────────────────────
  let bannerKind: "act" | "warn" | "idle" = "idle";
  let bannerTag = "Wait";
  let bannerMore = 0;
  let bannerText = `Nothing to do. Next daily close in ${countdown(sc.nextCloseMs - now)} (${clock(sc.nextCloseMs, "Europe/Copenhagen", false)} Copenhagen time).`;
  if (exits.length || pending.length) {
    bannerKind = "act";
    bannerTag = "Action";
    // Den første i ord, resten som et antal: linjen må ikke brydes. Alle står på Overview. Ordene er dem fra trinene.
    const all = steps({ exits, pending, soon: [] }).map((x) => {
      if (!x.group) return `${x.title}${multi ? `, on ${x.exits.length > 1 ? `${x.exits.length} accounts` : x.exits[0].a.name}` : ""}`;
      const { t } = x.group;
      const open = x.group.rows.filter((r) => !r.t.taken);
      const waits = (r: (typeof open)[number]) => waitsFor(r, { dash, cols });
      const per = open.map((r) => `${multi ? `${r.a.name} ` : ""}${waits(r) ?? `${lots(r.t.sizing.lots)} lots`}`);
      const ready = open.filter((r) => !waits(r)).length;
      return `${x.title}, stop ${px(t.stop, t.s.digits)}, ${per.length > 2 ? `on ${ready < per.length ? `${ready} of ` : ""}${per.length} accounts` : per.join(" and ")}`;
    });
    bannerText = all[0];
    bannerMore = all.length - 1;
  } else if (missing) {
    bannerKind = "warn";
    bannerTag = "Data";
    bannerText = refreshing
      ? `Loading the close for ${day(sc.lastClosed)}…`
      : `Showing the close from ${day(snap.lastClosed)}. The close for ${day(sc.lastClosed)} is not loaded yet${snap.stale.length ? ` (${snap.stale.join(", ")})` : ""}.`;
  } else if (hot.length) {
    bannerKind = "warn";
    bannerTag = "Coming up";
    bannerText = `${hot.map((w) => `${w.s.sym} (${w.side > 0 ? "buy" : "sell"})`).join(", ")} ${hot.length > 1 ? "give a signal" : "gives a signal"} if the day closes at the current price. Close in ${countdown(sc.nextCloseMs - now)}.`;
  }

  const paletteItems: PaletteItem[] = [
    ...VIEWS.map(([id, name, desc]) => ({ run: `vis:${id}`, code: name, name: desc, group: "Terminal" })),
    ...SECTIONS.map(([name, id]) => ({ run: `hop:${id}`, code: name, name: "Jump to the panel", group: "Panel" })),
    ...FUNCTIONS.map((f) => ({ run: f.code, code: codeText(f.code), name: f.name, desc: f.desc, group: fnGroup(f.group) })),
    ...snap.syms.map((x) => ({ run: x.sym, code: x.sym, name: `Show ${x.sym}`, desc: `Pair ${pairNo(x.sym)}`, group: "Pair" })),
  ];
  // Alt, panelerne i Still bruger. Uret er med som hele minutter (kalenderen tæller ned).
  const still = [screen, snap, accounts, marked, balances, active.id, sel, mc, mcYears, mcEdge, horizonTrades, cols, live, refreshing, sysErr, me, ws, minute];
  const closeView = modal?.kind === "close" ? (views.find((v) => v.a.id === modal.accountId) ?? view) : null;

  const head = headline({ exits, pending, soon: win.preClose ? soonExits : [], hot, missing, refreshing, closeDk: win.closeDk });
  const mt5Bad = mt5Problem(beat, now);
  const openCount = views.reduce((n, v) => n + v.d.slotsUsed, 0);
  const limits = views.map((v) => brokenOn({ dash, cols }, v.a.id));
  const over = limits.filter(Boolean).length;
  const checks: Check[] = [
    { name: "Prices", text: missing ? "Today's close is missing" : sysErr ? "The latest refresh failed" : `${snap.syms.length} pairs, close ${day(snap.lastClosed, false)}`, state: sysErr || missing ? "warn" : "ok" },
    {
      name: views.length === 1 ? "Account" : "Accounts",
      text: `${views.length > 1 ? `${views.length} accounts, ` : ""}${over ? `${views.length === 1 ? "a loss limit is broken" : over === 1 ? "one has broken a loss limit" : `${over} have broken a loss limit`}` : dash?.accounts.state === "ok" ? (views.length > 1 ? "all within the limits" : "within the limits") : `${openCount} ${openCount === 1 ? "open trade" : "open trades"}, limits are loading`}`,
      state: over ? "bad" : dash?.accounts.state === "ok" ? "ok" : "busy",
    },
    !beat && !mt5Asked ? { name: "MT5", text: "Asking MT5", state: "busy" } : mt5Bad ? { name: "MT5", text: mt5Bad.short, state: "warn" } : beat?.algo == null || beat.ea == null ? { name: "MT5", text: "Running, Algo Trading not known", state: "warn" } : { name: "MT5", text: "Ready to trade", state: "ok" },
    { name: "Market", text: !sc.open ? "Closed for the weekend" : win.rollover ? `The day is changing, wait until ${win.reopenDk}` : `Open, closes at ${win.closeDk}`, state: !sc.open || win.rollover ? "warn" : "ok" },
  ];

  const selected = snap.syms.find((x) => x.sym === sel) ?? null;
  // Den valgte handel først, så den, der skal lukkes, så den valgte kontos egen, så en anden kontos
  const inPair = [...views].sort((x, y) => Number(y.a.id === active.id) - Number(x.a.id === active.id)).flatMap((v) => v.d.open.filter((p) => p.t.symbol === sel));
  const mineOpen = inPair.find((p) => p.t.id === tradeId) ?? inPair.find((p) => p.status !== "hold") ?? inPair[0] ?? null;
  const theCase = selected ? caseOf(selected, snap.lastClosed, snap.params.regimeThr, mineOpen) : null;
  const pips = selected && theCase ? scaleOf(selected, theCase) : null;

  const rows = useMemo<AccountRow[]>(
    () =>
      views.map(({ a, d: x }) => ({
        id: a.id,
        name: a.name,
        kind: [sizeLabel(a.settings.acctSize), a.settings.phase, a.settings.accType].filter(Boolean).join(" · "),
        balance: a.settings.balance,
        pnl: a.settings.balance - a.settings.acctSize,
        buffer: x.budget.cushion,
        open: `${x.slotsUsed}/${a.settings.maxOpen} open${x.slotsUsed ? `, ${signedUsd(x.floating, 0)}` : ""}`,
        alerts: x.exits.length,
      })),
    [views],
  );
  const old = Math.floor(age / 3600000) >= 6;
  const act = useRef({ switchAccount, requestRefresh, openModal });
  useEffect(() => {
    act.current = { switchAccount, requestRefresh, openModal };
  });
  // Kun nyt, når et tal er nyt: tegningshovedet må ikke tegnes om hvert sekund
  const block = useMemo<BlockInfo>(
    () => ({
      scale: pips ? { sym: sel, pips } : null,
      prices: {
        asof: snap.asof,
        close: snap.lastClosed,
        source: snap.source,
        refreshing,
        local: !live,
        state: sysErr ? "bad" : missing || old ? "warn" : "ok",
        text: sysErr ? `The latest refresh failed: ${sysErr}` : missing ? `the close from ${day(sc.lastClosed, false)} is missing` : old ? "over 6 hours old" : null,
      },
      accounts: rows,
      activeId: active.id,
      onAccount: (id) => act.current.switchAccount(id),
      onNewAccount: () => act.current.openModal({ kind: "newAccount" }),
      onRefresh: () => void act.current.requestRefresh(true),
      user: { name: me.profile?.name ?? "Owner", role: me.role, avatar: me.profile?.avatar ?? null },
      onProfile: me.profile ? () => act.current.openModal({ kind: "profile" }) : undefined,
      onInvite: () => act.current.openModal({ kind: "invite" }),
    }),
    [pips, sel, snap, refreshing, live, sysErr, missing, old, sc.lastClosed, rows, active.id, me],
  );

  const t: Term = {
    snap, views, active, account, d, multi, funded, trades: marked,
    sel, tradeCase: theCase, select,
    now, minute, sc, win,
    groups, pending, exits, soonExits, hot, missing, refreshing,
    banner: { kind: bannerKind, tag: bannerTag, text: bannerText, more: bannerMore },
    dash, mock: !!mock, cols, hotPairs, mine, mc,
    box: W, run: runCmd, showView, goto, switchAccount,
    takeTrade: (ticket, accountId) => openModal({ kind: "trade", ticket, accountId }),
    closeTrade: (p, accountId) => openModal({ kind: "close", p, accountId }),
    copyTicket: (x) => void copyTicket(x),
    openSettings: (balanceOnly) => openModal({ kind: "settings", balanceOnly }),
    still,
  };
  // Uden en eneste melding ved vi ikke, om der er en Mac. Så står det kun i tegningshovedet.
  const desk: Desk = {
    tradeId,
    pick: (p) => {
      setSel(p.t.symbol);
      setTradeId(p.t.id);
    },
    mt5: beat && mt5Bad ? { ...mt5Bad, off: beat.running && beat.algo === false && !/^(The )?Mac/.test(mt5Bad.short) } : null,
    sysErr,
    openPhase: () => openModal({ kind: "phase" }),
    landed,
    planRef: drawn,
  };
  const S = SCREENS[screen];
  const suggestAll = (raw: string) => {
    const q = raw.trim().toLowerCase();
    const mineAcc = q ? accounts.filter((a) => a.name.toLowerCase().startsWith(q)).map((a) => ({ run: a.name, code: a.name, name: "Choose the account", kind: "fn" as const })) : [];
    return [...mineAcc, ...sheetSuggest(raw).map((s) => ({ ...s, code: codeText(s.code) }))].slice(0, 8);
  };

  return (
    <div id="terminal" className="term">
      <DeskContext value={desk}>
      <Sheet
        page="fx"
        view={screen}
        ws={ws}
        kind={kind}
        title={ws > 0 ? `Screen ${ws}` : S.title}
        sub={ws > 0 ? "Your own screen" : S.sub}
        facts={ws > 0 && layout.compact ? undefined : <Facts t={t} />}
        right={ws === 0 && S.Right ? <S.Right t={t} /> : undefined}
        commands={{ run: runCmd, accepts: cmdAccepts, suggest: suggestAll }}
        msg={msg}
        hints={
          <span>
            <kbd>[</kbd> <kbd>]</kbd> pair
          </span>
        }
        block={block}
        waiting={exits.length + pending.length > 0}
        onWatch={onWatch}
        onHelp={() => openModal({ kind: "help" })}
        onGo={openLocal}
        palette={{ items: paletteItems, run: runCmd }}
      >
        {ws > 0 ? <OwnScreen t={t} ws={ws} setWs={setWs} layout={layout} setLayout={setLayout} editing={editing} setEditing={setEditing} popout={popout} /> : <S.Body key={screen} t={t} />}
      </Sheet>
      {hi && <Welcome t={t} name={me.profile?.name.split(" ")[0] ?? null} title={head.title} checks={checks} onOpen={closeHi} />}
      </DeskContext>

      {modal?.kind === "lot" && (
        <Modal title="Lot Calculator" size="wide" onClose={() => setModal(null)}>
          <LotCalculator quotes={calcQuotes} account={account} riskUsd={b.riskUsd} sym={modal.sym} />
        </Modal>
      )}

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
          edgeLabel={mcEdge === "tv" ? "the TradingView reference" : "the terminal's backtest incl. in-sample trades"}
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
          onSubmit={(patch, label) => run(() => updateAccountAction(active.id, patch, { reason: `fase: ${label}` }), `${active.name} is now in ${label}`)}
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
        <span className="t">System</span>
        <span className="sp" />
        <button className="btn sm" onClick={props.onRefresh} disabled={props.refreshing}>
          {props.refreshing ? "Loading…" : "Refresh"}
        </button>
      </header>
      <div className="panel-b">
        <div className="rows">
          <span className="k">Snapshot</span>
          <span className="v">{stamp(snap.asof)}</span>
          <span className="k">Latest close</span>
          <span className="v">{day(snap.lastClosed)}</span>
          <span className="k">Bar being formed</span>
          <span className="v">{snap.forming ? day(snap.forming) : "weekend"}</span>
          <span className="k">History from</span>
          <span className="v">{first.slice(0, 7)}</span>
          <span className="k">API credits left</span>
          <span className="v">{snap.credits ?? "–"}</span>
          <span className="k">Mode</span>
          <span className={cls("v", props.live ? "up" : "amber")}>{props.live ? "Live" : "Local"}</span>
        </div>
        {props.sysErr && <div className="err">The latest refresh failed: {props.sysErr}</div>}
        <div className="note">
          Prices are loaded automatically after the daily close and when you open the site. Signals use only closed daily bars and do not change afterwards.
        </div>
        <div className="note">
          Stop levels at a signal: {snap.params.stopAtr} × ATR{snap.params.atrLen}.
        </div>
      </div>
    </section>
  );
}
