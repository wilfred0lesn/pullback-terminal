// Det, Terminal.tsx giver videre til hver visning. Terminal ejer data, dialoger og kommandoer. Visningerne tegner kun.
import type { ComponentType, ReactNode } from "react";
import type { AccountCol } from "@/lib/compare";
import type { AccountSettings } from "@/lib/config";
import type { AccountView, Derived, OpenPosition, Ticket, WatchItem } from "@/lib/derive";
import type { simulateChallenge } from "@/lib/quant/montecarlo";
import type { Snapshot } from "@/lib/snapshot";
import type { Account, TradeRow } from "@/lib/store";
import type { sessionClock } from "@/lib/time";
import type { TradeCase } from "@/lib/tradeCase";
import type { View } from "@/lib/views";
import type { DashboardV1 } from "../dashboardContract";
import type { ExitItem, TicketGroup } from "../panels";
import type { SheetKind } from "../sheet";

/** Panelerne, som de er. De samme bruges på de egne skærme. */
export interface Boxes {
  orders: () => ReactNode;
  pos: (id?: string) => ReactNode;
  chart: (sym: string, onSelect: (s: string) => void, id: string | null) => ReactNode;
  risk: () => ReactNode;
  strength: () => ReactNode;
  scan: (onSelect: (s: string) => void) => ReactNode;
  mc: () => ReactNode;
  bt: () => ReactNode;
  dist: () => ReactNode;
  journal: () => ReactNode;
  log: () => ReactNode;
  corr: (onSelect: (s: string) => void) => ReactNode;
  eco: () => ReactNode;
  rank: () => ReactNode;
  fn: () => ReactNode;
  data: () => ReactNode;
}

export interface Term {
  snap: Snapshot;
  /** Alle konti med deres tal, og den valgte */
  views: AccountView[];
  active: Account;
  account: AccountSettings;
  d: Derived;
  multi: boolean;
  funded: boolean;
  trades: TradeRow[];

  /** Det valgte par, og handlen der skal tegnes i det (tradeCase.ts) */
  sel: string;
  tradeCase: TradeCase | null;
  /** Vælg et par. Med `jump` hoppes der til kurserne. */
  select: (sym: string, jump?: boolean) => void;

  /** Uret, hvert sekund. `minute` skifter kun hvert minut. */
  now: number;
  minute: number;
  sc: ReturnType<typeof sessionClock>;
  win: { rollover: boolean; preClose: boolean; closeDk: string; reopenDk: string };

  /** Dagens opgaver på tværs af konti */
  groups: TicketGroup[];
  pending: TicketGroup[];
  exits: ExitItem[];
  soonExits: ExitItem[];
  hot: WatchItem[];
  /** Dagens kurser mangler, eller hentes lige nu */
  missing: boolean;
  refreshing: boolean;
  /** Den første opgave i ord. `more` er antallet, der følger efter. */
  banner: { kind: "act" | "warn" | "idle"; tag: string; text: string; more: number };

  /** Serverens svar. null = ikke hentet endnu. */
  dash: DashboardV1 | null;
  mock: boolean;
  cols: AccountCol[];
  /** Par med en åben handel eller et signal */
  hotPairs: string[];
  /** Valutaer i åbne handler og signaler */
  mine: string[];
  mc: ReturnType<typeof simulateChallenge>;

  box: Boxes;
  /** Kør en funktionskode, som om den var skrevet i kommandolinjen */
  run: (code: string) => void;
  showView: (v: View) => void;
  /** Hop til et panel (sec-orders, sec-chart …). Bor det i en anden visning, skiftes der først. */
  goto: (id: string) => void;
  switchAccount: (id: string) => void;
  takeTrade: (t: Ticket | null, accountId: string) => void;
  closeTrade: (p: OpenPosition, accountId: string) => void;
  copyTicket: (t: Ticket) => void;
  openSettings: (balanceOnly: boolean) => void;
  /** Til <Still on={t.still}>: alt, panelerne bruger, uden sekunderne */
  still: readonly unknown[];
}

/** En visning. Et tegneblad ("tegning") bruger Right til den højre spalte og viser ikke title, sub og kontoens tal. */
export interface Screen {
  kind: SheetKind;
  title: string;
  sub?: string;
  Body: ComponentType<{ t: Term }>;
  Right?: ComponentType<{ t: Term }>;
}
