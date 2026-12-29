// Launchpad (BLP): egne skærmbilleder. Et skærmbillede er et gitter af felter; hvert felt viser én boks.
// Ren model uden browser-afhængigheder, så den kan testes. Layoutet gemmes som JSON i browseren.

export type WidgetId =
  | "chart"
  | "orders"
  | "pos"
  | "risk"
  | "scan"
  | "news"
  | "tv"
  | "eco"
  | "fxc"
  | "rank"
  | "strength"
  | "corr"
  | "log"
  | "journal"
  | "mc"
  | "bt"
  | "dist"
  | "fn";

export const WIDGETS: { id: WidgetId; name: string }[] = [
  { id: "chart", name: "Chart" },
  { id: "scan", name: "Scanner" },
  { id: "orders", name: "Actions" },
  { id: "pos", name: "Open positions" },
  { id: "risk", name: "FTMO risk" },
  { id: "news", name: "News" },
  { id: "tv", name: "Live TV" },
  { id: "eco", name: "Key figures" },
  { id: "fxc", name: "Cross rates" },
  { id: "rank", name: "Currency returns" },
  { id: "strength", name: "Currency strength" },
  { id: "corr", name: "Correlation" },
  { id: "log", name: "Signal log" },
  { id: "journal", name: "Journal" },
  { id: "mc", name: "Monte Carlo" },
  { id: "bt", name: "Backtest" },
  { id: "dist", name: "R distribution" },
  { id: "fn", name: "Functions" },
];
const WIDGET_IDS = new Set<string>(WIDGETS.map((w) => w.id));

export interface Tile {
  w: WidgetId;
  /** Kun for chart: hvilket par feltet viser */
  sym?: string;
}

export interface Layout {
  /** Rækkernes og kolonnernes andel af pladsen (summerer til 1) */
  rows: number[];
  cols: number[];
  /** Felterne række for række; længde = rækker × kolonner */
  tiles: Tile[];
  /** Skjul toplinjen med nøgletal og kursbåndet (mere plads på en ekstra skærm) */
  compact: boolean;
}

export const MAX_SPLIT = 4;
export const WORKSPACES = [1, 2, 3, 4] as const;
/** Mindste andel et felt kan trækkes ned til */
export const MIN_FRAC = 0.12;

const even = (n: number) => Array.from({ length: n }, () => 1 / n);
const c = (sym: string): Tile => ({ w: "chart", sym });
const t = (w: WidgetId): Tile => ({ w });

/** Startopsætninger: 1 = fire charts, 2 = handel, 3 = marked og nyheder, 4 = nyhedsvæg. */
export function defaultLayout(ws: number): Layout {
  switch (ws) {
    case 2:
      return { rows: even(2), cols: [0.28, 0.44, 0.28], tiles: [t("orders"), c("EURUSD"), t("risk"), t("pos"), t("scan"), t("eco")], compact: false };
    case 3:
      return { rows: even(2), cols: even(3), tiles: [t("fxc"), t("news"), t("tv"), t("rank"), t("eco"), t("corr")], compact: true };
    case 4:
      return { rows: even(2), cols: even(2), tiles: [t("tv"), t("news"), c("EURUSD"), t("eco")], compact: true };
    default:
      return { rows: even(2), cols: even(2), tiles: [c("EURUSD"), c("GBPUSD"), c("USDJPY"), c("EURJPY")], compact: false };
  }
}

function fractions(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_SPLIT) return null;
  if (!v.every((x) => typeof x === "number" && Number.isFinite(x) && x > 0)) return null;
  const sum = (v as number[]).reduce((a, b) => a + b, 0);
  return (v as number[]).map((x) => x / sum);
}

/** Læs et gemt layout. Alt ukendt eller ødelagt giver startopsætningen for skærmbilledet. */
export function parseLayout(raw: string, ws: number): Layout {
  const fallback = defaultLayout(ws);
  if (!raw) return fallback;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return fallback;
  }
  if (!o || typeof o !== "object") return fallback;
  const r = o as Record<string, unknown>;
  const rows = fractions(r.rows);
  const cols = fractions(r.cols);
  if (!rows || !cols || !Array.isArray(r.tiles) || r.tiles.length !== rows.length * cols.length) return fallback;
  const tiles: Tile[] = [];
  for (const x of r.tiles as unknown[]) {
    const tile = x as { w?: unknown; sym?: unknown } | null;
    if (!tile || typeof tile.w !== "string" || !WIDGET_IDS.has(tile.w)) return fallback;
    tiles.push({ w: tile.w as WidgetId, ...(typeof tile.sym === "string" && /^[A-Z]{6}$/.test(tile.sym) ? { sym: tile.sym } : {}) });
  }
  return { rows, cols, tiles, compact: r.compact === true };
}

/** Skift antal rækker/kolonner. Felter beholder deres plads; nye felter får et chart, og størrelserne udlignes. */
export function regrid(l: Layout, rows: number, cols: number): Layout {
  const R = Math.max(1, Math.min(MAX_SPLIT, Math.round(rows)));
  const C = Math.max(1, Math.min(MAX_SPLIT, Math.round(cols)));
  const tiles: Tile[] = [];
  for (let i = 0; i < R; i++)
    for (let j = 0; j < C; j++) {
      const old = i < l.rows.length && j < l.cols.length ? l.tiles[i * l.cols.length + j] : undefined;
      tiles.push(old ?? { w: "chart" });
    }
  return { ...l, rows: R === l.rows.length ? l.rows : even(R), cols: C === l.cols.length ? l.cols : even(C), tiles };
}

/** Træk skillelinjen mellem felt `i` og `i + 1` med `delta` (andel af hele bredden/højden). */
export function dragSplit(fr: number[], i: number, delta: number): number[] {
  if (i < 0 || i >= fr.length - 1) return fr;
  const pair = fr[i] + fr[i + 1];
  const min = Math.min(MIN_FRAC, pair / 2);
  const a = Math.max(min, Math.min(pair - min, fr[i] + delta));
  const out = [...fr];
  out[i] = a;
  out[i + 1] = pair - a;
  return out;
}

export function setTile(l: Layout, index: number, patch: Partial<Tile>): Layout {
  if (index < 0 || index >= l.tiles.length) return l;
  const tiles = l.tiles.map((x, k) => (k === index ? { ...x, ...patch } : x));
  // Et felt der ikke længere er et chart skal ikke bære rundt på et par
  if (tiles[index].w !== "chart") delete tiles[index].sym;
  return { ...l, tiles };
}

export const gridTemplate = (fr: number[]) => fr.map((x) => `minmax(0, ${Math.round(x * 10000) / 100}fr)`).join(" ");
