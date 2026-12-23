// Stempel for konti + journal: samme indhold giver samme tekst på server og klient, så en åben fane
// kan se, at noget er ændret uden om den (fx af MT5-synken). Ren funktion uden node-imports.
import type { Account, TradeRow } from "./store";

const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Tal og tal som tekst bliver ens ("9800.50" = 9800.5); manglende værdi = null */
const numeric = (v: unknown): unknown => (typeof v === "string" && NUMERIC.test(v.trim()) ? Number(v) : (v ?? null));

/** jsonb bytter om på nøglerne, så de sorteres i alle niveauer. Tomme felter udelades. */
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v === null || typeof v !== "object") return numeric(v);
  return Object.entries(v)
    .filter(([, x]) => x !== null && x !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, x]) => [k, canon(x)]);
}

const tradeKey = (t: TradeRow) =>
  JSON.stringify([
    t.id,
    t.account_id,
    t.symbol,
    t.status,
    t.signal_date ?? null,
    t.opened_at,
    t.closed_at ?? null,
    t.exit_reason ?? null,
    t.note ?? null,
    ...[t.side, t.lots, t.entry_px, t.stop_px, t.risk_usd, t.exit_px, t.pnl_usd, t.r_mult].map(numeric),
  ]);

/** 53-bit hash (cyrb53) — kun til at opdage ændringer, ikke til sikkerhed */
function hash(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export function journalStamp(accounts: Account[], trades: TradeRow[]): string {
  const acc = accounts.map((a) => JSON.stringify([a.id, a.name, canon(a.settings)])).sort();
  const tr = trades.map(tradeKey).sort();
  return `${acc.length}.${tr.length}.${hash(JSON.stringify([acc, tr]))}`;
}

/** Besked når journalen er ændret udefra: parret nævnes kun, når præcis én ny åben handel er kommet til. */
export function journalNews(before: TradeRow[], after: TradeRow[]): string {
  const known = new Set(before.map((t) => t.id));
  const added = after.filter((t) => !known.has(t.id));
  const open = (ts: TradeRow[]) => ts.filter((t) => t.status === "open").length;
  return added.length === 1 && added[0].status === "open" && open(after) === open(before) + 1
    ? `${added[0].symbol} registreret i journalen`
    : "Journalen er opdateret";
}
