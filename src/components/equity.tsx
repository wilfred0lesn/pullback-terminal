"use client";

// Aktievisninger: IMAP (varmekort), EQS (screener), SECT (brancher), MOV (bevægelser) og DES (én aktie).
// Vises på den separate aktieside /aktier (src/components/stocks/StocksTerminal.tsx).
// Data kommer fra /api/equity/* (kontrakt i src/lib/equity/types.ts). Al beregning af visningen ligger i src/lib/equity/view.ts.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EqBar, EqBarsResponse, EqPeriod, EqRow, EqSectorAgg, EqSnapshot, EqSnapshotResponse } from "@/lib/equity/types";
import { EQ_PERIODS, HEAT_MAX, pos52, relVol, sectorName, sortRows, squarify, vsSma200, type SortKey } from "@/lib/equity/view";
import { cls, dk, move } from "@/lib/format";
import { Spark } from "./charts";
import { SideMark } from "./drawing";
import { Range52, StockChart } from "./stocks/StockChart";
import { capDa, heatTone, pctDa, volDa } from "./stocks/tal";

export type EqTab = "map" | "screen" | "sectors" | "movers";

export const TABS: readonly (readonly [EqTab, string, string])[] = [
  ["map", "Heat map", "IMAP"],
  ["screen", "Screener", "EQS"],
  ["sectors", "Sectors", "SECT"],
  ["movers", "Movers", "MOV"],
];

// ── Data ───────────────────────────────────────────────────────────────────
type Load<T> = { state: "loading" } | { state: "error"; error: string } | { state: "ok"; data: T };

/** `pick` skal være en fast funktion (defineret uden for komponenten), ellers hentes der igen ved hver rendering. */
export function useJson<T>(url: string | null, pick: (body: unknown) => T | string): Load<T> {
  const [res, setRes] = useState<{ url: string; load: Load<T> } | null>(null);
  useEffect(() => {
    if (!url) return;
    let off = false;
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const body: unknown = await r.json().catch(() => null);
        if (off) return;
        if (r.status === 401) return setRes({ url, load: { state: "error", error: "Your session has expired. Sign in again." } });
        if (r.status === 404) return setRes({ url, load: { state: "error", error: "Stock data is not set up on the server yet." } });
        const out = pick(body);
        setRes({ url, load: typeof out === "string" ? { state: "error", error: out } : { state: "ok", data: out } });
      })
      .catch(() => !off && setRes({ url, load: { state: "error", error: "No connection to the server." } }));
    return () => {
      off = true;
    };
  }, [url, pick]);
  return res && res.url === url ? res.load : { state: "loading" };
}

export const pickBars = (b: unknown): EqBar[] | string => {
  const body = b as EqBarsResponse | null;
  return body?.ok && Array.isArray(body.bars) ? body.bars : (body?.error ?? "Could not load the price history.");
};
export const pickSnapshot = (b: unknown): EqSnapshot | null | string => {
  const body = b as EqSnapshotResponse | null;
  return body?.ok ? (body.snapshot ?? null) : (body?.error ?? "Could not load the stock data.");
};

export function Seg<T extends string>(props: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <span className="seg" role="group" aria-label={props.label}>
      {props.options.map(([v, text]) => (
        <button key={v} type="button" className={cls(props.value === v && "on")} aria-pressed={props.value === v} onClick={() => props.onChange(v)}>
          {text}
        </button>
      ))}
    </span>
  );
}

const Chg = ({ v, d = 2 }: { v: number | null; d?: number }) => <span className={move(v)}>{pctDa(v, d)}</span>;

// ── Varmekort ──────────────────────────────────────────────────────────────
export function HeatMap(props: { snap: EqSnapshot; period: EqPeriod; onPick: (sym: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Højden styres af CSS og afhænger ikke af bredden, så målingen ikke kan komme i ring
  const [dim, setDim] = useState({ w: 0, h: 0 });
  const [size, setSize] = useState<"mcap" | "equal">("mcap");
  const [tip, setTip] = useState<EqRow | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      setDim((d) => (Math.abs(d.w - w) < 2 && Math.abs(d.h - h) < 2 ? d : { w, h }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);
  const { w, h } = dim;
  const max = HEAT_MAX[props.period];

  const layout = useMemo(() => {
    if (w <= 0 || h <= 0) return [];
    const weight = (r: EqRow) => (size === "equal" ? 1 : Math.max(r.mcapUsd ?? 0, 1));
    const groups = props.snap.sectors
      .map((s) => ({ s, rows: props.snap.rows.filter((r) => r.sector === s.sector) }))
      .filter((g) => g.rows.length);
    const outer = squarify(
      groups.map((g) => ({ item: g, value: g.rows.reduce((a, r) => a + weight(r), 0) })),
      { x: 0, y: 0, w, h },
    );
    const HEAD = 20;
    return outer.map(({ item, rect }) => ({
      sector: item.s,
      rect,
      cells: squarify(
        item.rows.map((r) => ({ item: r, value: weight(r) })),
        { x: rect.x, y: rect.y + HEAD, w: rect.w, h: Math.max(0, rect.h - HEAD) },
      ),
    }));
  }, [props.snap, size, w, h]);

  return (
    <>
      <div className="scr-bar">
        <span className="scr-l">Size</span>
        <Seg
          value={size}
          label="Tile size"
          options={[
            ["mcap", "Market value"],
            ["equal", "Equal"],
          ]}
          onChange={setSize}
        />
        <span className="sp" />
        <span className="eq-legend" aria-hidden>
          <span>−{max}%</span>
          {[-1, -0.67, -0.33, 0, 0.33, 0.67, 1].map((t) => (
            <i key={t} style={{ background: heatTone(t * max, max).background }} />
          ))}
          <span>+{max}%</span>
        </span>
      </div>
      <div ref={box} className="eq-map" onMouseLeave={() => setTip(null)}>
        {layout.map((g) => (
          <div key={g.sector.sector}>
            <div className="eq-map-h" style={{ left: g.rect.x, top: g.rect.y, width: g.rect.w }}>
              <b>{sectorName(g.sector.sector)}</b> <Chg v={g.sector.chg[props.period]} d={1} />
            </div>
            {g.cells.map(({ item: r, rect }) => {
              const v = r.chg[props.period];
              // Intet under 12 px: er der ikke plads til navnet, står det i linjen under kortet og i mærket
              const size = Math.max(12, Math.min(18, rect.w / 5, rect.h / 3));
              const name = rect.w > r.sym.length * size * 0.5 + 6 && rect.h > size + 3;
              const num = name && rect.w > size * 3.2 && rect.h > size * 2.4;
              return (
                <button
                  key={r.sym}
                  className="eq-cell"
                  style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, ...heatTone(v, max), fontSize: size }}
                  aria-label={`${r.sym} ${r.name}, ${pctDa(v)}`}
                  onMouseEnter={() => setTip(r)}
                  onFocus={() => setTip(r)}
                  onClick={() => props.onPick(r.sym)}
                >
                  {name && <b>{r.sym}</b>}
                  {num && <span>{pctDa(v, 1)}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="eq-tip" aria-live="polite">
        {tip ? (
          <>
            <b className="white">{tip.sym}</b> {tip.name}, {sectorName(tip.sector)}, {tip.industry}. Price {dk(tip.px, 2)} {tip.ccy}, <Chg v={tip.chg[props.period]} />. Market value (est.) {capDa(tip.mcapUsd)}
          </>
        ) : (
          <span className="dim">The lighter the tile, the larger the rise. Point at a tile for details, click to open the stock.</span>
        )}
      </div>
    </>
  );
}

// ── Screener ───────────────────────────────────────────────────────────────
function Th(props: { k: SortKey; sort: [SortKey, 1 | -1]; onSort: (k: SortKey) => void; children: ReactNode; left?: boolean; className?: string }) {
  const on = props.sort[0] === props.k;
  return (
    <th className={cls(props.left && "l", props.className)} aria-sort={on ? (props.sort[1] > 0 ? "ascending" : "descending") : "none"}>
      <button type="button" className={cls("th-btn", on && "on")} onClick={() => props.onSort(props.k)}>
        {props.children}
        {on && (
          <svg width={9} height={9} viewBox="0 0 10 10" aria-hidden>
            <SideMark x={5} y={5} side={props.sort[1]} size={8} />
          </svg>
        )}
      </button>
    </th>
  );
}

export function Screener(props: { snap: EqSnapshot; sector: string; onSector: (s: string) => void; onPick: (sym: string) => void }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<[SortKey, 1 | -1]>(["mcap", -1]);
  const [filter, setFilter] = useState<"all" | "up200" | "dn200" | "ob" | "os" | "hi" | "lo">("all");
  const onSort = (k: SortKey) => setSort(([ck, cd]) => (ck === k ? [k, cd > 0 ? -1 : 1] : [k, k === "sym" || k === "name" || k === "sector" ? 1 : -1]));
  const hasPe = props.snap.rows.some((r) => r.pe !== null);
  const hasDiv = props.snap.rows.some((r) => r.divYieldPct !== null);

  const rows = useMemo(() => {
    const needle = q.trim().toUpperCase();
    const list = props.snap.rows.filter((r) => {
      if (props.sector && r.sector !== props.sector) return false;
      if (needle && !r.sym.includes(needle) && !r.name.toUpperCase().includes(needle) && !r.industry.toUpperCase().includes(needle)) return false;
      const v200 = vsSma200(r);
      const p52 = pos52(r);
      switch (filter) {
        case "up200":
          return v200 !== null && v200 > 0;
        case "dn200":
          return v200 !== null && v200 < 0;
        case "ob":
          return r.rsi14 !== null && r.rsi14 >= 70;
        case "os":
          return r.rsi14 !== null && r.rsi14 <= 30;
        case "hi":
          return p52 !== null && p52 >= 95;
        case "lo":
          return p52 !== null && p52 <= 5;
        default:
          return true;
      }
    });
    return sortRows(list, sort[0], sort[1]);
  }, [props.snap, props.sector, q, filter, sort]);

  return (
    <>
      <div className="scr-bar">
        <label className="scr-l" htmlFor="eq-sector">
          Sector
        </label>
        <select id="eq-sector" className="inp" value={props.sector} onChange={(e) => props.onSector(e.target.value)}>
          <option value="">All ({props.snap.rows.length})</option>
          {props.snap.sectors.map((s) => (
            <option key={s.sector} value={s.sector}>
              {sectorName(s.sector)} ({s.n})
            </option>
          ))}
        </select>
        <label className="scr-l" htmlFor="eq-filter">
          Filter
        </label>
        <select id="eq-filter" className="inp" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">None</option>
          <option value="up200">Above SMA200 (uptrend)</option>
          <option value="dn200">Below SMA200 (downtrend)</option>
          <option value="ob">RSI above 70 (overbought)</option>
          <option value="os">RSI below 30 (oversold)</option>
          <option value="hi">At the 52-week high</option>
          <option value="lo">At the 52-week low</option>
        </select>
        <input id="eq-search" className="inp eq-search" placeholder="Search ticker or name" aria-label="Search ticker or name" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="sp" />
        <span className="scr-info dim">{rows.length} stocks</span>
      </div>
      <div className="scr-scroll">
        <table className="tbl eq-tbl">
          <thead>
            <tr>
              <Th k="sym" sort={sort} onSort={onSort} left className="eq-id">
                Ticker
              </Th>
              <Th k="name" sort={sort} onSort={onSort} left className="eq-wide">
                Name
              </Th>
              <Th k="sector" sort={sort} onSort={onSort} left className="eq-wide">
                Sector
              </Th>
              <Th k="px" sort={sort} onSort={onSort}>
                Price
              </Th>
              {EQ_PERIODS.map(([k, t]) => (
                <Th key={k} k={k} sort={sort} onSort={onSort}>
                  {t}
                </Th>
              ))}
              <Th k="mcap" sort={sort} onSort={onSort}>
                Market value (est.)
              </Th>
              {hasPe && (
                <Th k="pe" sort={sort} onSort={onSort}>
                  P/E
                </Th>
              )}
              {hasDiv && (
                <Th k="div" sort={sort} onSort={onSort}>
                  Dividend
                </Th>
              )}
              <Th k="relVol" sort={sort} onSort={onSort}>
                Relative volume
              </Th>
              <Th k="rsi" sort={sort} onSort={onSort}>
                RSI
              </Th>
              <Th k="vs200" sort={sort} onSort={onSort}>
                Against SMA200
              </Th>
              <Th k="pos52" sort={sort} onSort={onSort}>
                52 weeks
              </Th>
              <th>30 days</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const rv = relVol(r);
              const p52 = pos52(r);
              return (
                <tr key={r.sym} tabIndex={0} onClick={() => props.onPick(r.sym)} onKeyDown={(e) => e.key === "Enter" && props.onPick(r.sym)}>
                  <td className="white b eq-id">
                    {r.sym}
                    {/* På telefonen står navn og branche her, så kurs og ændring er de næste kolonner */}
                    <small className="eq-sub">
                      {r.name}
                      <br />
                      {sectorName(r.sector)}
                    </small>
                  </td>
                  <td className="l eq-name eq-wide">{r.name}</td>
                  <td className="l dim eq-wide">{sectorName(r.sector)}</td>
                  <td className="white">{dk(r.px, 2)}</td>
                  {EQ_PERIODS.map(([k]) => (
                    <td key={k} className={move(r.chg[k])}>
                      {pctDa(r.chg[k], k === "d1" || k === "w1" ? 2 : 1)}
                    </td>
                  ))}
                  <td>{capDa(r.mcapUsd)}</td>
                  {hasPe && <td>{r.pe === null ? "–" : dk(r.pe, 1)}</td>}
                  {hasDiv && <td>{r.divYieldPct === null ? "–" : `${dk(r.divYieldPct, 2)}%`}</td>}
                  <td title="Today's volume against the 20-day average" className={rv !== null && rv >= 1.5 ? "white" : undefined}>{rv === null ? "–" : `${dk(rv, 2)}×`}</td>
                  <td className={r.rsi14 !== null && (r.rsi14 >= 70 || r.rsi14 <= 30) ? "white" : "dim"}>{r.rsi14 === null ? "–" : dk(r.rsi14, 0)}</td>
                  <td>
                    <Chg v={vsSma200(r)} d={1} />
                  </td>
                  <td>
                    {p52 === null ? (
                      "–"
                    ) : (
                      <span className="eq-range" title={`52 weeks: ${dk(r.lo52 ?? 0, 2)} to ${dk(r.hi52 ?? 0, 2)}. The price is ${dk(p52)}% of the way up`}>
                        <i style={{ left: `${Math.max(0, Math.min(100, p52))}%` }} />
                      </span>
                    )}
                  </td>
                  <td>
                    <Spark data={r.spark} w={70} h={18} />
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr className="static">
                <td colSpan={20} className="dim" style={{ textAlign: "center", padding: 18 }}>
                  No stocks match the filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Brancher ───────────────────────────────────────────────────────────────
export function Sectors(props: { snap: EqSnapshot; period: EqPeriod; onSector: (s: string) => void }) {
  const list = useMemo(() => [...props.snap.sectors].sort((a, b) => (b.chg[props.period] ?? -1e9) - (a.chg[props.period] ?? -1e9)), [props.snap, props.period]);
  const max = Math.max(0.01, ...list.map((s) => Math.abs(s.chg[props.period] ?? 0)));
  const best = (s: EqSectorAgg, dir: 1 | -1) => {
    const rs = props.snap.rows.filter((r) => r.sector === s.sector && r.chg[props.period] !== null);
    rs.sort((a, b) => ((b.chg[props.period] as number) - (a.chg[props.period] as number)) * dir);
    return rs[0] ?? null;
  };
  return (
    <div className="scr-scroll">
      <table className="tbl eq-tbl">
        <thead>
          <tr>
            <th className="l eq-id">Sector</th>
            <th className="eq-wide">Stocks</th>
            <th className="eq-wide">Market value (est.)</th>
            <th className="l eq-wide" style={{ width: "22%" }}>
              {EQ_PERIODS.find(([k]) => k === props.period)?.[1]}, weighted return
            </th>
            {EQ_PERIODS.map(([k, t]) => (
              <th key={k}>{t}</th>
            ))}
            <th className="l">Best</th>
            <th className="l">Weakest</th>
          </tr>
        </thead>
        <tbody>
          {list.map((s) => {
            const v = s.chg[props.period];
            const top = best(s, 1);
            const bot = best(s, -1);
            return (
              <tr key={s.sector} tabIndex={0} onClick={() => props.onSector(s.sector)} onKeyDown={(e) => e.key === "Enter" && props.onSector(s.sector)}>
                <td className="white b eq-id">
                  {sectorName(s.sector)}
                  <small className="eq-sub">
                    {s.n} stocks, {capDa(s.mcapUsd)} (est.)
                  </small>
                </td>
                <td className="eq-wide">{s.n}</td>
                <td className="eq-wide">{capDa(s.mcapUsd)}</td>
                <td className="l eq-wide">
                  <span className="eq-bar">
                    <i className={v !== null && v < 0 ? "neg" : undefined} style={{ width: `${(Math.abs(v ?? 0) / max) * 50}%` }} />
                  </span>
                </td>
                {EQ_PERIODS.map(([k]) => (
                  <td key={k} className={move(s.chg[k])}>
                    {pctDa(s.chg[k], 1)}
                  </td>
                ))}
                <td className="l">{top ? <>{top.sym} <Chg v={top.chg[props.period]} d={1} /></> : "–"}</td>
                <td className="l">{bot ? <>{bot.sym} <Chg v={bot.chg[props.period]} d={1} /></> : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="note">Returns are weighted by market value, which is an estimate (number of shares × price). Click a sector to see its stocks in the screener.</p>
    </div>
  );
}

// ── Bevægelser ─────────────────────────────────────────────────────────────
function MoverList(props: { title: string; rows: EqRow[]; value: (r: EqRow) => ReactNode; onPick: (sym: string) => void }) {
  return (
    <section className="eq-mov">
      <h3>{props.title}</h3>
      {props.rows.length ? (
        props.rows.map((r) => (
          <button key={r.sym} onClick={() => props.onPick(r.sym)}>
            <b className="white">{r.sym}</b>
            <span className="dim eq-name">{r.name}</span>
            <span className="r">{props.value(r)}</span>
          </button>
        ))
      ) : (
        <div className="dim" >
          None right now.
        </div>
      )}
    </section>
  );
}

export function Movers(props: { snap: EqSnapshot; period: EqPeriod; onPick: (sym: string) => void }) {
  const p = props.period;
  const withChg = props.snap.rows.filter((r) => r.chg[p] !== null);
  const up = [...withChg].sort((a, b) => (b.chg[p] as number) - (a.chg[p] as number)).slice(0, 10);
  const dn = [...withChg].sort((a, b) => (a.chg[p] as number) - (b.chg[p] as number)).slice(0, 10);
  const vol = props.snap.rows
    .map((r) => ({ r, v: relVol(r) }))
    .filter((x): x is { r: EqRow; v: number } => x.v !== null && x.v >= 1.5)
    .sort((a, b) => b.v - a.v)
    .slice(0, 10);
  const hi = props.snap.rows.filter((r) => (pos52(r) ?? 0) >= 97).sort((a, b) => (pos52(b) ?? 0) - (pos52(a) ?? 0)).slice(0, 10);
  const lo = props.snap.rows.filter((r) => (pos52(r) ?? 100) <= 3).sort((a, b) => (pos52(a) ?? 0) - (pos52(b) ?? 0)).slice(0, 10);
  const label = EQ_PERIODS.find(([k]) => k === p)?.[1] ?? "";
  return (
    <div className="eq-movs">
      <MoverList title={`Largest rises, ${label}`} rows={up} value={(r) => <Chg v={r.chg[p]} />} onPick={props.onPick} />
      <MoverList title={`Largest falls, ${label}`} rows={dn} value={(r) => <Chg v={r.chg[p]} />} onPick={props.onPick} />
      <MoverList title="Unusual volume against 20 days" rows={vol.map((x) => x.r)} value={(r) => <span className="white">{dk(relVol(r) ?? 0, 1)}×</span>} onPick={props.onPick} />
      <MoverList title="At the 52-week high" rows={hi} value={(r) => <span className="mv-up">{dk(r.px, 2)}</span>} onPick={props.onPick} />
      <MoverList title="At the 52-week low" rows={lo} value={(r) => <span className="mv-dn">{dk(r.px, 2)}</span>} onPick={props.onPick} />
    </div>
  );
}

// ── Én aktie (DES) ─────────────────────────────────────────────────────────
/** `children` vises under aktiens oversigt (aktiesiden lægger Quants analysepaneler dér). */
export function Stock(props: { snap: EqSnapshot; row: EqRow; onBack: () => void; onPick: (sym: string) => void; actions?: ReactNode; children?: ReactNode }) {
  const r = props.row;
  const bars = useJson<EqBar[]>(`/api/equity/bars?sym=${encodeURIComponent(r.sym)}`, pickBars);
  const sec = props.snap.sectors.find((s) => s.sector === r.sector) ?? null;
  const peers = useMemo(() => sortRows(props.snap.rows.filter((x) => x.sector === r.sector && x.sym !== r.sym), "mcap", -1).slice(0, 8), [props.snap, r]);
  const rv = relVol(r);
  const v200 = vsSma200(r);
  const trend = r.sma50 === null || r.sma200 === null ? null : r.px > r.sma50 && r.sma50 > r.sma200 ? "Uptrend" : r.px < r.sma50 && r.sma50 < r.sma200 ? "Downtrend" : "Mixed";
  const stat = (k: string, v: ReactNode) => (
    <>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </>
  );
  return (
    <div className="eq-stock">
      <div className="scr-bar">
        <button className="btn sm" onClick={props.onBack}>
          Back
        </button>
        {props.actions}
        <span className="dim">
          {sectorName(r.sector)}, {r.industry}, {r.exchange}
        </span>
        <span className="sp" />
        <span className="big">
          {dk(r.px, 2)} <small className="dim">{r.ccy}</small>
        </span>
        <span className="big">{pctDa(r.chg.d1)}</span>
      </div>
      <div className="eq-stock-g">
        <div className="eq-chart">
          {bars.state === "ok" && bars.data.length > 1 ? (
            <StockChart sym={r.sym} bars={bars.data} />
          ) : (
            <p className="empty" role="status">
              {bars.state === "loading" ? "Loading price history…" : bars.state === "error" ? bars.error : "There is no price history for the stock yet."}
            </p>
          )}
        </div>
        <div className="eq-side">
          <h3 className="eq-h">Return against the sector</h3>
          <table className="tbl static eq-tbl">
            <thead>
              <tr>
                <th className="l">Period</th>
                <th>{r.sym}</th>
                <th>Sector</th>
                <th>Difference</th>
              </tr>
            </thead>
            <tbody>
              {EQ_PERIODS.map(([k, t]) => {
                const a = r.chg[k];
                const b = sec?.chg[k] ?? null;
                return (
                  <tr key={k}>
                    <td className="l dim">{t}</td>
                    <td className={move(a)}>{pctDa(a, 1)}</td>
                    <td>{pctDa(b, 1)}</td>
                    <td>
                      <Chg v={a !== null && b !== null ? a - b : null} d={1} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3 className="eq-h">Key figures</h3>
          <dl className="kv">
            {stat("Market value (est.)", capDa(r.mcapUsd))}
            {r.pe !== null && stat("P/E", dk(r.pe, 1))}
            {r.divYieldPct !== null && stat("Dividend", `${dk(r.divYieldPct, 2)}%`)}
            {stat("Trend", trend ?? "–")}
            {stat("Against SMA200", <Chg v={v200} d={1} />)}
            {stat("RSI (14)", r.rsi14 === null ? "–" : `${dk(r.rsi14)}${r.rsi14 >= 70 ? ", overbought" : r.rsi14 <= 30 ? ", oversold" : ""}`)}
            {stat("Volume", `${volDa(r.vol)}${rv === null ? "" : `, ${dk(rv, 2)}× normal`}`)}
          </dl>
          <h3 className="eq-h">52 weeks</h3>
          {r.lo52 !== null && r.hi52 !== null && r.hi52 > r.lo52 ? <Range52 lo={r.lo52} hi={r.hi52} px={r.px} sma={r.sma200} /> : <p className="dim">Not enough history.</p>}
          {peers.length > 0 && (
            <>
              <h3 className="eq-h">Same sector</h3>
              <div className="eq-peers">
                {peers.map((p) => (
                  <button key={p.sym} onClick={() => props.onPick(p.sym)} title={p.name}>
                    <b>{p.sym}</b> {pctDa(p.chg.d1, 1)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      {props.children}
    </div>
  );
}
