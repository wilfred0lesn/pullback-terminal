"use client";

// Aktievisninger: IMAP (varmekort), EQS (screener), SECT (brancher), MOV (bevægelser) og DES (én aktie).
// Vises på den separate aktieside /aktier (src/components/stocks/StocksTerminal.tsx).
// Data kommer fra /api/equity/* (kontrakt i src/lib/equity/types.ts). Al beregning af visningen ligger i src/lib/equity/view.ts.

import { CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineStyle, createChart, type Time } from "lightweight-charts";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EqBar, EqBarsResponse, EqPeriod, EqRow, EqSectorAgg, EqSnapshot, EqSnapshotResponse } from "@/lib/equity/types";
import { capText, EQ_PERIODS, heatBg, HEAT_MAX, pctText, pos52, relVol, sectorName, sortRows, squarify, volText, vsSma200, type SortKey } from "@/lib/equity/view";
import { cls, move } from "@/lib/format";
import { monoFamily, Spark, tokenColor, withAlpha } from "./charts";

export type EqTab = "map" | "screen" | "sectors" | "movers";

export const TABS: readonly (readonly [EqTab, string, string])[] = [
  ["map", "VARMEKORT", "IMAP"],
  ["screen", "SCREENER", "EQS"],
  ["sectors", "BRANCHER", "SECT"],
  ["movers", "BEVÆGELSER", "MOV"],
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
        if (r.status === 401) return setRes({ url, load: { state: "error", error: "Sessionen er udløbet. Log ind igen." } });
        if (r.status === 404) return setRes({ url, load: { state: "error", error: "Aktiedata er ikke sat op på serveren endnu." } });
        const out = pick(body);
        setRes({ url, load: typeof out === "string" ? { state: "error", error: out } : { state: "ok", data: out } });
      })
      .catch(() => !off && setRes({ url, load: { state: "error", error: "Ingen forbindelse til serveren." } }));
    return () => {
      off = true;
    };
  }, [url, pick]);
  return res && res.url === url ? res.load : { state: "loading" };
}

export const pickBars = (b: unknown): EqBar[] | string => {
  const body = b as EqBarsResponse | null;
  return body?.ok && Array.isArray(body.bars) ? body.bars : (body?.error ?? "Kunne ikke hente kurshistorik.");
};
export const pickSnapshot = (b: unknown): EqSnapshot | null | string => {
  const body = b as EqSnapshotResponse | null;
  return body?.ok ? (body.snapshot ?? null) : (body?.error ?? "Kunne ikke hente aktiedata.");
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

const Chg = ({ v, d = 2 }: { v: number | null; d?: number }) => <span className={move(v)}>{pctText(v, d)}</span>;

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
    const HEAD = 15;
    return outer.map(({ item, rect }) => ({
      sector: item.s,
      rect,
      cells: squarify(
        item.rows.map((r) => ({ item: r, value: weight(r) })),
        { x: rect.x + 1, y: rect.y + HEAD, w: Math.max(0, rect.w - 2), h: Math.max(0, rect.h - HEAD - 1) },
      ),
    }));
  }, [props.snap, size, w, h]);

  return (
    <>
      <div className="scr-bar">
        <span className="scr-l">STØRRELSE</span>
        <Seg
          value={size}
          label="Feltstørrelse"
          options={[
            ["mcap", "MARKEDSVÆRDI"],
            ["equal", "ENS"],
          ]}
          onChange={setSize}
        />
        <span className="sp" />
        <span className="eq-legend" aria-hidden>
          <span>−{max}%</span>
          {[-1, -0.5, 0, 0.5, 1].map((t) => (
            <i key={t} style={{ background: heatBg(t * max, max) }} />
          ))}
          <span>+{max}%</span>
        </span>
      </div>
      <div ref={box} className="eq-map" onMouseLeave={() => setTip(null)}>
        {layout.map((g) => (
          <div key={g.sector.sector}>
            <div className="eq-map-h" style={{ left: g.rect.x + 1, top: g.rect.y, width: Math.max(0, g.rect.w - 2) }}>
              <b>{sectorName(g.sector.sector).toUpperCase()}</b> <Chg v={g.sector.chg[props.period]} d={1} />
            </div>
            {g.cells.map(({ item: r, rect }) => {
              const v = r.chg[props.period];
              const big = rect.w > 46 && rect.h > 30;
              const mid = rect.w > 30 && rect.h > 15;
              return (
                <button
                  key={r.sym}
                  className="eq-cell"
                  style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, background: heatBg(v, max), fontSize: Math.max(9, Math.min(17, rect.w / 5.2, rect.h / 2.6)) }}
                  aria-label={`${r.sym} ${r.name}, ${pctText(v)}`}
                  onMouseEnter={() => setTip(r)}
                  onFocus={() => setTip(r)}
                  onClick={() => props.onPick(r.sym)}
                >
                  {mid && <b>{r.sym}</b>}
                  {big && <span>{pctText(v, 1)}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="eq-tip" aria-live="polite">
        {tip ? (
          <>
            <b className="white">{tip.sym}</b> {tip.name} · {sectorName(tip.sector)} · {tip.industry} · kurs {tip.px.toFixed(2)} {tip.ccy} · <Chg v={tip.chg[props.period]} /> · markedsværdi ca. {capText(tip.mcapUsd)}
          </>
        ) : (
          <span className="dim">Peg på et felt for detaljer. Klik for at åbne aktien.</span>
        )}
      </div>
    </>
  );
}

// ── Screener ───────────────────────────────────────────────────────────────
function Th(props: { k: SortKey; sort: [SortKey, 1 | -1]; onSort: (k: SortKey) => void; children: ReactNode; left?: boolean }) {
  const on = props.sort[0] === props.k;
  return (
    <th className={cls(props.left && "l")} aria-sort={on ? (props.sort[1] > 0 ? "ascending" : "descending") : "none"}>
      <button type="button" className={cls("th-btn", on && "on")} onClick={() => props.onSort(props.k)}>
        {props.children}
        {on ? (props.sort[1] > 0 ? " ▲" : " ▼") : ""}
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
          BRANCHE
        </label>
        <select id="eq-sector" className="inp" value={props.sector} onChange={(e) => props.onSector(e.target.value)}>
          <option value="">Alle ({props.snap.rows.length})</option>
          {props.snap.sectors.map((s) => (
            <option key={s.sector} value={s.sector}>
              {sectorName(s.sector)} ({s.n})
            </option>
          ))}
        </select>
        <label className="scr-l" htmlFor="eq-filter">
          FILTER
        </label>
        <select id="eq-filter" className="inp" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">Ingen</option>
          <option value="up200">Over SMA200 (optrend)</option>
          <option value="dn200">Under SMA200 (nedtrend)</option>
          <option value="ob">RSI over 70 (overkøbt)</option>
          <option value="os">RSI under 30 (oversolgt)</option>
          <option value="hi">Ved 52-ugers høj</option>
          <option value="lo">Ved 52-ugers lav</option>
        </select>
        <input id="eq-search" className="inp" style={{ width: 170 }} placeholder="Søg ticker eller navn" aria-label="Søg ticker eller navn" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="sp" />
        <span className="scr-info dim">{rows.length} aktier</span>
      </div>
      <div className="scr-scroll">
        <table className="tbl eq-tbl">
          <thead>
            <tr>
              <Th k="sym" sort={sort} onSort={onSort} left>
                TICKER
              </Th>
              <Th k="name" sort={sort} onSort={onSort} left>
                NAVN
              </Th>
              <Th k="sector" sort={sort} onSort={onSort} left>
                BRANCHE
              </Th>
              <Th k="px" sort={sort} onSort={onSort}>
                KURS
              </Th>
              {EQ_PERIODS.map(([k, t]) => (
                <Th key={k} k={k} sort={sort} onSort={onSort}>
                  {t}
                </Th>
              ))}
              <Th k="mcap" sort={sort} onSort={onSort}>
                MARKEDSVÆRDI (CA.)
              </Th>
              {hasPe && (
                <Th k="pe" sort={sort} onSort={onSort}>
                  P/E
                </Th>
              )}
              {hasDiv && (
                <Th k="div" sort={sort} onSort={onSort}>
                  UDBYTTE
                </Th>
              )}
              <Th k="relVol" sort={sort} onSort={onSort}>
                REL. VOL
              </Th>
              <Th k="rsi" sort={sort} onSort={onSort}>
                RSI
              </Th>
              <Th k="vs200" sort={sort} onSort={onSort}>
                MOD SMA200
              </Th>
              <Th k="pos52" sort={sort} onSort={onSort}>
                52 UGER
              </Th>
              <th>30 DAGE</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const rv = relVol(r);
              const p52 = pos52(r);
              return (
                <tr key={r.sym} tabIndex={0} onClick={() => props.onPick(r.sym)} onKeyDown={(e) => e.key === "Enter" && props.onPick(r.sym)}>
                  <td className="white b">{r.sym}</td>
                  <td className="l eq-name">{r.name}</td>
                  <td className="l dim">{sectorName(r.sector)}</td>
                  <td className="white">{r.px.toFixed(2)}</td>
                  {EQ_PERIODS.map(([k]) => (
                    <td key={k} style={{ background: heatBg(r.chg[k], HEAT_MAX[k] * 1.6) }}>
                      {pctText(r.chg[k], k === "d1" || k === "w1" ? 2 : 1)}
                    </td>
                  ))}
                  <td>{capText(r.mcapUsd)}</td>
                  {hasPe && <td>{r.pe === null ? "–" : r.pe.toFixed(1)}</td>}
                  {hasDiv && <td>{r.divYieldPct === null ? "–" : `${r.divYieldPct.toFixed(2)}%`}</td>}
                  <td className={rv !== null && rv >= 1.5 ? "amber" : undefined}>{rv === null ? "–" : `${rv.toFixed(2)}×`}</td>
                  <td className={r.rsi14 === null ? "dim" : r.rsi14 >= 70 ? "dn" : r.rsi14 <= 30 ? "up" : undefined}>{r.rsi14 === null ? "–" : r.rsi14.toFixed(0)}</td>
                  <td>
                    <Chg v={vsSma200(r)} d={1} />
                  </td>
                  <td>
                    {p52 === null ? (
                      "–"
                    ) : (
                      <span className="eq-range" title={`52 uger: ${r.lo52?.toFixed(2)} – ${r.hi52?.toFixed(2)}`}>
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
                  Ingen aktier matcher filteret.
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
            <th className="l">BRANCHE</th>
            <th>AKTIER</th>
            <th>MARKEDSVÆRDI (CA.)</th>
            <th className="l" style={{ width: "22%" }}>
              {EQ_PERIODS.find(([k]) => k === props.period)?.[1]} · VÆGTET AFKAST
            </th>
            {EQ_PERIODS.map(([k, t]) => (
              <th key={k}>{t}</th>
            ))}
            <th className="l">BEDST</th>
            <th className="l">SVAGEST</th>
          </tr>
        </thead>
        <tbody>
          {list.map((s) => {
            const v = s.chg[props.period];
            const top = best(s, 1);
            const bot = best(s, -1);
            return (
              <tr key={s.sector} tabIndex={0} onClick={() => props.onSector(s.sector)} onKeyDown={(e) => e.key === "Enter" && props.onSector(s.sector)}>
                <td className="white b">{sectorName(s.sector)}</td>
                <td>{s.n}</td>
                <td>{capText(s.mcapUsd)}</td>
                <td className="l">
                  <span className="eq-bar">
                    <i className={v !== null && v < 0 ? "neg" : undefined} style={{ width: `${(Math.abs(v ?? 0) / max) * 50}%` }} />
                  </span>
                </td>
                {EQ_PERIODS.map(([k]) => (
                  <td key={k} style={{ background: heatBg(s.chg[k], HEAT_MAX[k]) }}>
                    {pctText(s.chg[k], 1)}
                  </td>
                ))}
                <td className="l">{top ? <>{top.sym} <Chg v={top.chg[props.period]} d={1} /></> : "–"}</td>
                <td className="l">{bot ? <>{bot.sym} <Chg v={bot.chg[props.period]} d={1} /></> : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="note">Afkast er vægtet efter markedsværdi, som er et skøn (antal aktier × kurs). Klik på en branche for at se dens aktier i screeneren.</p>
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
        <div className="dim" style={{ padding: "8px 0" }}>
          Ingen lige nu.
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
      <MoverList title={`STØRSTE STIGNINGER · ${label}`} rows={up} value={(r) => <Chg v={r.chg[p]} />} onPick={props.onPick} />
      <MoverList title={`STØRSTE FALD · ${label}`} rows={dn} value={(r) => <Chg v={r.chg[p]} />} onPick={props.onPick} />
      <MoverList title="USÆDVANLIG VOLUMEN (MOD 20 DAGE)" rows={vol.map((x) => x.r)} value={(r) => <span className="amber">{(relVol(r) ?? 0).toFixed(1)}×</span>} onPick={props.onPick} />
      <MoverList title="VED 52-UGERS HØJ" rows={hi} value={(r) => <span className="mv-up">{r.px.toFixed(2)}</span>} onPick={props.onPick} />
      <MoverList title="VED 52-UGERS LAV" rows={lo} value={(r) => <span className="mv-dn">{r.px.toFixed(2)}</span>} onPick={props.onPick} />
    </div>
  );
}

// ── Én aktie (DES) ─────────────────────────────────────────────────────────
const RANGES = [
  ["3M", 63],
  ["6M", 126],
  ["1Å", 252],
  ["2Å", 520],
] as const;

function StockChart({ bars, range }: { bars: EqBar[]; range: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !bars.length) return;
    // Farver fra sidens CSS-tokens (HM-UI1). Grøn/rød kun for retning (lys og volumen).
    const T = (name: string, fb: string) => tokenColor(el, name, fb);
    const cPanel = T("--panel", "#000000");
    const cDim = T("--dim", "#8a919c");
    const cLine = T("--line", "#1e2228");
    const cLine2 = T("--line-2", "#343a43");
    const cFaint = T("--faint", "#7d8590");
    const cUp = T("--long", "#d9944a");
    const cDn = T("--short", "#63b3d1");
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: cPanel }, textColor: cDim, fontFamily: monoFamily(), fontSize: 10, panes: { separatorColor: cLine, separatorHoverColor: cLine2, enableResize: false } },
      grid: { vertLines: { color: cLine }, horzLines: { color: cLine } },
      rightPriceScale: { borderColor: cLine },
      timeScale: { borderColor: cLine, rightOffset: 4, minBarSpacing: 1 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: cDim, width: 1, style: LineStyle.Dotted, labelBackgroundColor: cLine2 },
        horzLine: { color: cDim, width: 1, style: LineStyle.Dotted, labelBackgroundColor: cLine2 },
      },
    });
    const candles = chart.addSeries(CandlestickSeries, { upColor: cUp, downColor: cDn, borderUpColor: cUp, borderDownColor: cDn, wickUpColor: cUp, wickDownColor: cDn, priceLineColor: cDim });
    candles.setData(bars.map((b) => ({ time: b.d as Time, open: b.o, high: b.h, low: b.l, close: b.c })));
    const sma = (n: number, color: string) => {
      const out: { time: Time; value: number }[] = [];
      let sum = 0;
      for (let i = 0; i < bars.length; i++) {
        sum += bars[i].c;
        if (i >= n) sum -= bars[i - n].c;
        if (i >= n - 1) out.push({ time: bars[i].d as Time, value: sum / n });
      }
      chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }).setData(out);
    };
    sma(50, cDim);
    sma(200, cFaint);
    if (bars.some((b) => b.v)) {
      const vol = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: "volume" } }, 1);
      vol.setData(bars.flatMap((b) => (b.v ? [{ time: b.d as Time, value: b.v, color: b.c >= b.o ? withAlpha(cUp, 0.55) : withAlpha(cDn, 0.55) }] : [])));
      const panes = chart.panes();
      if (panes.length > 1) {
        panes[0].setStretchFactor(4);
        panes[1].setStretchFactor(1);
      }
    }
    const n = bars.length;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - range), to: n + 3 });
    return () => chart.remove();
  }, [bars, range]);
  return <div ref={ref} style={{ position: "absolute", inset: 0 }} />;
}

/** `children` vises under aktiens oversigt (aktiesiden lægger Quants analysepaneler dér). */
export function Stock(props: { snap: EqSnapshot; row: EqRow; onBack: () => void; onPick: (sym: string) => void; actions?: ReactNode; children?: ReactNode }) {
  const r = props.row;
  const [range, setRange] = useState<number>(252);
  const bars = useJson<EqBar[]>(`/api/equity/bars?sym=${encodeURIComponent(r.sym)}`, pickBars);
  const sec = props.snap.sectors.find((s) => s.sector === r.sector) ?? null;
  const peers = useMemo(() => sortRows(props.snap.rows.filter((x) => x.sector === r.sector && x.sym !== r.sym), "mcap", -1).slice(0, 8), [props.snap, r]);
  const p52 = pos52(r);
  const rv = relVol(r);
  const v200 = vsSma200(r);
  const trend = r.sma50 === null || r.sma200 === null ? null : r.px > r.sma50 && r.sma50 > r.sma200 ? "OPTREND" : r.px < r.sma50 && r.sma50 < r.sma200 ? "NEDTREND" : "BLANDET";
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
          ← TILBAGE
        </button>
        {props.actions}
        <span className="eq-title">
          <b>{r.sym}</b> {r.name}
        </span>
        <span className="dim">
          {sectorName(r.sector)} · {r.industry} · {r.exchange}
        </span>
        <span className="sp" />
        <span className="big">
          {r.px.toFixed(2)} <small className="dim">{r.ccy}</small>
        </span>
        <span className={cls("b", move(r.chg.d1))}>{pctText(r.chg.d1)}</span>
      </div>
      <div className="eq-stock-g">
        <div>
          <div className="scr-bar" style={{ marginBottom: 6 }}>
            <Seg value={String(range)} label="Periode" options={RANGES.map(([t, n]) => [String(n), t] as const)} onChange={(v) => setRange(Number(v))} />
            <span className="sp" />
            <span className="dim scr-info">
              <span className="dim">—</span> SMA50 <span style={{ color: "var(--faint)" }}>—</span> SMA200 · volumen nederst
            </span>
          </div>
          <div className="eq-chart">
            {bars.state === "ok" ? <StockChart bars={bars.data} range={range} /> : <div className="eq-wait dim">{bars.state === "loading" ? "Henter kurshistorik…" : bars.error}</div>}
          </div>
        </div>
        <div>
          <h3 className="eq-h">AFKAST MOD BRANCHEN</h3>
          <table className="tbl static eq-tbl">
            <thead>
              <tr>
                <th className="l">PERIODE</th>
                <th>{r.sym}</th>
                <th>BRANCHE</th>
                <th>FORSKEL</th>
              </tr>
            </thead>
            <tbody>
              {EQ_PERIODS.map(([k, t]) => {
                const a = r.chg[k];
                const b = sec?.chg[k] ?? null;
                return (
                  <tr key={k}>
                    <td className="l dim">{t}</td>
                    <td style={{ background: heatBg(a, HEAT_MAX[k] * 1.6) }}>{pctText(a, 1)}</td>
                    <td>{pctText(b, 1)}</td>
                    <td>
                      <Chg v={a !== null && b !== null ? a - b : null} d={1} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3 className="eq-h">NØGLETAL</h3>
          <dl className="kv">
            {stat("MARKEDSVÆRDI (SKØN)", capText(r.mcapUsd))}
            {r.pe !== null && stat("P/E", r.pe.toFixed(1))}
            {r.divYieldPct !== null && stat("UDBYTTE", `${r.divYieldPct.toFixed(2)}%`)}
            {stat("TREND", <span className={trend === "OPTREND" ? "mv-up" : trend === "NEDTREND" ? "mv-dn" : "dim"}>{trend ?? "–"}</span>)}
            {stat("MOD SMA200", <Chg v={v200} d={1} />)}
            {stat("RSI (14)", r.rsi14 === null ? "–" : <span className={r.rsi14 >= 70 ? "dn" : r.rsi14 <= 30 ? "up" : undefined}>{r.rsi14.toFixed(0)}{r.rsi14 >= 70 ? " · overkøbt" : r.rsi14 <= 30 ? " · oversolgt" : ""}</span>)}
            {stat("VOLUMEN", `${volText(r.vol)}${rv === null ? "" : ` · ${rv.toFixed(2)}× normal`}`)}
            {stat("52 UGER", r.lo52 === null || r.hi52 === null ? "–" : `${r.lo52.toFixed(2)} – ${r.hi52.toFixed(2)}`)}
          </dl>
          {p52 !== null && (
            <div className="eq-range wide" title="Kursens placering i 52-ugers intervallet">
              <i style={{ left: `${Math.max(0, Math.min(100, p52))}%` }} />
            </div>
          )}
          {peers.length > 0 && (
            <>
              <h3 className="eq-h">SAMME BRANCHE</h3>
              <div className="eq-peers">
                {peers.map((p) => (
                  <button key={p.sym} style={{ background: heatBg(p.chg.d1, HEAT_MAX.d1) }} onClick={() => props.onPick(p.sym)} title={p.name}>
                    <b>{p.sym}</b> {pctText(p.chg.d1, 1)}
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
