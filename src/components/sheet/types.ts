import type { ReactNode } from "react";
import type { Suggestion } from "@/lib/functions";
import type { Mt5Watch } from "@/lib/mt5watch";
import type { PageId, View } from "@/lib/views";
import type { PaletteItem } from "../CommandPalette";

/** Et tegneblad fylder vinduet uden at rulle. Et langt blad har en overskrift og ruller inde i arket. */
export type SheetKind = "tegning" | "lang";

export interface ScaleInfo {
  sym: string;
  /** 1 R i pips */
  pips: number;
}
export interface Prices {
  /** Hvornår kurserne sidst blev hentet (ms) */
  asof: number | null;
  /** Seneste lukkede handelsdag */
  close?: string;
  source?: string;
  state: "ok" | "warn" | "bad";
  /** Hvad der er galt, i ord */
  text?: string | null;
  refreshing?: boolean;
  /** Lokal tilstand uden database */
  local?: boolean;
}
export interface AccountRow {
  id: string;
  name: string;
  /** "10k · Verification · Swing" */
  kind: string;
  balance: number | null;
  /** Gevinst siden start */
  pnl: number | null;
  buffer: number | null;
  open?: string;
  /** Antal handler, der skal lukkes */
  alerts?: number;
}

/** Det, tegningshovedet viser. Alt er valgfrit: en side uden et valgt par har ingen målestok. */
export interface BlockInfo {
  scale?: ScaleInfo | null;
  prices?: Prices;
  accounts?: AccountRow[];
  activeId?: string;
  onAccount?: (id: string) => void;
  onNewAccount?: () => void;
  onRefresh?: () => void;
  /** Hvem er logget ind */
  user?: { name: string; role: "owner" | "user"; avatar: string | null };
  onProfile?: () => void;
  onInvite?: () => void;
  onLogout?: () => void;
}

export interface Msg {
  text: string;
  warn?: boolean;
}

export interface PageCommands {
  run: (raw: string) => void;
  /** Er teksten selv en gyldig kommando på siden? */
  accepts: (raw: string) => boolean;
  suggest?: (raw: string) => Suggestion[];
  placeholder?: string;
}

export interface SheetProps {
  page: PageId;
  /** Kun Terminal: den valgte del, og en egen skærm (1–4) */
  view?: View | null;
  ws?: number;
  kind?: SheetKind;
  /** Sidens egen css-klasse */
  className?: string;

  /** Overskriften på et langt blad. `sub` er én sætning. */
  title?: string;
  sub?: ReactNode;
  /** Et ord, man skal lægge mærke til: "Testdata" */
  tag?: string;
  /** Sidens faner eller valg, ved siden af overskriften */
  tabs?: ReactNode;
  /** Få nøgletal yderst til højre: <Fact> */
  facts?: ReactNode;
  /** Knapper yderst til højre */
  controls?: ReactNode;

  /** Kun tegneblade: højre spalte (412 bred) over tegningshovedet. Uden den får `children` hele arket. */
  right?: ReactNode;

  commands?: PageCommands;
  /** Svar, besked eller fejl. Står i kommandolinjen. */
  msg?: Msg | null;
  /** Taster til højre i kommandolinjen, ud over de faste */
  hints?: ReactNode;
  block?: BlockInfo;
  /** Er der noget at gøre i dag? Sætter et mærke ved Terminal. */
  waiting?: boolean;
  onWatch?: (w: Mt5Watch | null) => void;
  onHelp?: () => void;
  /** Åbner en af Terminals egne adresser uden at hente siden igen. false = lad browseren gøre det. */
  onGo?: (href: string) => boolean;
  palette?: { items: PaletteItem[]; run: (id: string) => void };
  /** false, mens siden selv bruger bogstaver og tal (fx et spil). ⌘K og / virker stadig. */
  keys?: boolean;
  children: ReactNode;
}
