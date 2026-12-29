"use client";

// Profil: en eller flere serier som streger på en fælles akse, med grænser, mål og aflæsning. Bruges på Min kant, Aktier og Lab.
// Hovedserien er 2 px hvid. Alt, den sammenlignes med, er 1 px grå og har sit navn stående ved enden.
import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import { clamp, decimals, linePath, niceStep, scale, snap, spread, textWidth, ticks } from "@/lib/drawing";
import { cls, dayYear, dk, isNum } from "@/lib/format";
import { axisLabels, axisText, freeY, monthYear } from "./axis";
import { DimV, Line, Path, Text } from "./strokes";
import { useSize } from "./useSize";

export interface ProfileSeries {
  name: string;
  v: (number | null)[];
  /** Hovedserien: 2 px hvid */
  main?: boolean;
  /** Værdien holder, til den næste kommer */
  step?: boolean;
}
export interface ProfileRef {
  y: number;
  label: string;
  /** zero = midterlinje · target = stiplet (ikke nået endnu) · limit = 2 px hvid */
  kind: "zero" | "target" | "limit";
}
export interface ProfileMark {
  /** Plads på x-aksen, gerne mellem to punkter */
  i: number;
  label: string;
  left?: boolean;
}
export interface ProfileProps {
  /** Tegningen i ord */
  label: string;
  x: string[];
  series: ProfileSeries[];
  refs?: ProfileRef[];
  marks?: ProfileMark[];
  /** Usikkert spænd bag linjen */
  band?: { lo: (number | null)[]; hi: (number | null)[]; name: string };
  fmt: (v: number) => string;
  /** Aksens tal. Uden den vælges antallet af decimaler efter trinnet. */
  axis?: (v: number, d: number) => string;
  /** Et lodret mål til højre mellem to værdier */
  measure?: { from: number; to: number; text: string | string[]; title?: string } | null;
  height?: number;
  log?: boolean;
  /** Hvad x tæller: "handel nr." */
  xName?: string;
  /** Fremhævet punkt udefra */
  cursor?: number | null;
  /** Skriv højeste, laveste, første og sidste værdi ved hovedserien */
  notes?: boolean;
  /** Slå aflæsningen med musen fra */
  still?: boolean;
}

/** Aflæsningen: "2026-11-17" → "17 Nov 2026", "2026-11" → "Nov 2026". Andet står, som det er. */
const long = (t: string) => (/^\d{4}-\d{2}-\d{2}$/.test(t) ? dayYear(t) : /^\d{4}-\d{2}$/.test(t) ? monthYear(t) : t);

const T = 12;
const B = 24;

export function Profile(p: ProfileProps) {
  const [ref, w] = useSize();
  const [at, setAt] = useState<number | null>(null);
  const clip = useId();
  const H = p.height ?? 190;
  const n = p.x.length;
  const refs = p.refs ?? [];
  const ok = (v: number | null | undefined): v is number => isNum(v) && (!p.log || v > 0);
  const has = p.series.some((s) => s.v.some(ok));
  const cur = at ?? p.cursor ?? null;
  const read = cur !== null && cur >= 0 && cur < n ? cur : null;
  const last = (v: (number | null)[]) => {
    for (let i = v.length - 1; i >= 0; i--) if (ok(v[i])) return i;
    return -1;
  };

  // Aksen: hele trin, og luft så en linje aldrig ligger i kanten
  const tr = (v: number) => (p.log ? Math.log10(Math.max(v, 1e-9)) : v);
  const all = [...p.series.flatMap((s) => s.v), ...(p.band?.lo ?? []), ...(p.band?.hi ?? []), ...refs.map((r) => r.y), p.measure?.from, p.measure?.to].filter(ok).map(tr);
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of all) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!(hi > lo)) [lo, hi] = Number.isFinite(lo) ? [lo - 1, hi + 1] : [0, 1];
  const air = (hi - lo) * 0.07;
  [lo, hi] = [lo - air, hi + air];
  const step = niceStep(hi - lo, Math.max(3, Math.round((H - T - B) / 42)));
  const ys = p.log ? Array.from({ length: Math.max(0, Math.floor(hi) - Math.ceil(lo) + 1) }, (_, k) => 10 ** (Math.ceil(lo) + k)) : ticks(lo, hi, step);
  const axis = p.axis ?? ((v: number, d: number) => dk(v, d));
  const yText = ys.map((v) => axis(v, p.log ? 0 : decimals(step)));

  const x0 = Math.ceil(Math.max(20, ...yText.map((t) => textWidth(t, 12)))) + 8;
  const others = p.series.filter((s) => s.v.some(ok));
  const names = others.length > 1 && w > 420;
  const endW = names ? Math.max(...others.map((s) => textWidth(s.name, 12))) + 12 : 0;
  const measure = p.measure && w > 420 ? p.measure : null;
  const mText = measure ? (Array.isArray(measure.text) ? measure.text : [measure.text]) : [];
  const dimW = measure ? Math.max(56, ...mText.map((t) => textWidth(t, 13))) + 22 : 0;
  const x1 = Math.max(x0 + 40, w - 4 - endW - dimW);
  const X = (i: number) => (n <= 1 ? x0 : x0 + (i / (n - 1)) * (x1 - x0));
  const S = scale(lo, hi, H - B, T);
  const Y = (v: number) => S(tr(v));

  const path = (s: ProfileSeries) => {
    let d = "";
    let run: [number, number][] = [];
    const flush = () => {
      if (run.length) d += s.step ? run.map(([a, b], k) => (k ? `H${a.toFixed(1)}V${b.toFixed(1)}` : `M${a.toFixed(1)},${b.toFixed(1)}`)).join("") : linePath(run);
      run = [];
    };
    s.v.forEach((v, i) => (ok(v) ? run.push([X(i), Y(v)]) : flush()));
    flush();
    return d;
  };
  const area = () => {
    const b = p.band;
    if (!b) return "";
    const idx = p.x.map((_, i) => i).filter((i) => ok(b.lo[i]) && ok(b.hi[i]));
    if (idx.length < 2) return "";
    return `${linePath(idx.map((i) => [X(i), Y(b.hi[i] as number)]))}${linePath([...idx].reverse().map((i) => [X(i), Y(b.lo[i] as number)])).replace("M", "L")}Z`;
  };

  // Hvert mærke på x-aksen får plads til sin tekst
  const xText = axisText(p.x);
  const xs = axisLabels(xText, X, x0, x1);

  const dots = (s: ProfileSeries): [number, number][] =>
    s.v.flatMap((v, i): [number, number][] => {
      if (!ok(v)) return [];
      const before = s.step ? s.v[i - 1] : null;
      return ok(before) ? [[X(i), Y(before)], [X(i), Y(v)]] : [[X(i), Y(v)]];
    });
  const tips = names ? others.map((s) => ({ s, i: last(s.v), w: textWidth(s.name, 12) })) : [];
  // En serie, der slutter længe før de andre, har sit navn dér, hvor den slutter, og hvor ingen kurve eller streg går
  const isEarly = (q: { i: number; w: number }) => X(q.i) + 12 + q.w < x1;
  const early = tips.filter(isEarly).map((q) => {
    const x = X(q.i) + 6;
    const lines = [...others.filter((s) => s !== q.s).map(dots), ...refs.map((r): [number, number][] => [[x0, Y(r.y)], [x1, Y(r.y)]])];
    return { ...q, x, y: freeY(Y(q.s.v[q.i] as number), x - 3, x + q.w + 3, T + 6, H - B - 9, lines) };
  });
  const ends = names
    ? (() => {
        const e = tips.filter((q) => !isEarly(q));
        const pos = spread(
          e.map((q) => Y(q.s.v[q.i] as number)),
          15,
          T,
          H - B,
        );
        return e.map((q, k) => ({ ...q, y: pos[k] }));
      })()
    : [];

  const main = p.series.find((s) => s.main) ?? p.series[0];
  const noted = (() => {
    if (!p.notes || !main) return [];
    const q = main.v.map((v, i) => [v, i] as const).filter((e): e is readonly [number, number] => ok(e[0]));
    if (!q.length) return [];
    const by = (f: (a: number, b: number) => boolean) => q.reduce((a, b) => (f(b[0], a[0]) ? b : a));
    return [...new Map([q[0], q[q.length - 1], by((a, b) => a < b), by((a, b) => a > b)].map((e) => [e[1], e])).values()];
  })();

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (p.still || n < 1) return;
    const f = (e.clientX - e.currentTarget.getBoundingClientRect().left - x0) / (x1 - x0);
    setAt(Math.round(clamp(f) * (n - 1)));
  };
  const key = (e: KeyboardEvent) => {
    const i = read ?? n - 1;
    const to = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: n - 1, PageUp: i + 10, PageDown: i - 10 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(clamp(to, 0, n - 1));
  };
  const valueOf = (s: ProfileSeries, i: number | null) => {
    const v = s.v[i ?? last(s.v)];
    return ok(v) ? p.fmt(v) : "–";
  };
  const said = (i: number | null) => `${i === null ? "At the end" : long(p.x[i])}: ${p.series.map((s) => `${s.name} ${valueOf(s, i)}`).join(", ")}`;

  return (
    <div className="pf">
      <div className="pf-key">
        <span className="pf-x">{read === null ? "At the end" : p.xName ? `${p.xName} ${long(p.x[read])}` : long(p.x[read])}</span>
        {p.series.map((s) => (
          <span key={s.name}>
            <svg width={20} height={8} aria-hidden>
              <line className={cls("dw-l", s.main ? "dw-trade" : "dw-edge-2")} x1={0} x2={20} y1={4} y2={4} />
            </svg>
            {s.name} <b>{valueOf(s, read)}</b>
          </span>
        ))}
        {p.band && (
          <span>
            <i className="pf-band" />
            {p.band.name}
            {read !== null && ok(p.band.lo[read]) && ok(p.band.hi[read]) && (
              <b>
                {p.fmt(p.band.lo[read] as number)} to {p.fmt(p.band.hi[read] as number)}
              </b>
            )}
          </span>
        )}
      </div>
      {/* Boksen findes altid, for målingen følger det element, der er der ved første visning */}
      <div
        ref={ref}
        className="pf-b"
        style={{ height: H }}
        tabIndex={has ? 0 : undefined}
        role={has ? "slider" : undefined}
        aria-label={has ? p.label : undefined}
        aria-valuemin={has ? 0 : undefined}
        aria-valuemax={has ? n - 1 : undefined}
        aria-valuenow={has ? (read ?? n - 1) : undefined}
        aria-valuetext={has ? said(read) : undefined}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setAt(null)}
        onKeyDown={has ? key : undefined}
        onBlur={() => setAt(null)}
      >
        {has && w > 60 && (
          <svg width={w} height={H} aria-hidden>
            <clipPath id={clip}>
              <rect x={x0} y={0} width={x1 - x0 + 2} height={H} />
            </clipPath>
            {ys.map((v, i) => (
              <g key={v}>
                {!refs.some((r) => r.kind === "zero" && r.y === v) && <Line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} kind="hair" className="dw-grid" />}
                <Text x={x0 - 7} y={Y(v)} anchor="end" tone="dim">
                  {yText[i]}
                </Text>
              </g>
            ))}
            <Line x1={x0} x2={x1} y1={H - B} y2={H - B} />
            {xs.map(({ i, x }) => (
              <g key={i}>
                <Line x1={X(i)} x2={X(i)} y1={H - B} y2={H - B + 4} />
                <Text x={x} y={H - 9} anchor="middle" tone="dim">
                  {xText[i]}
                </Text>
              </g>
            ))}
            {p.band && <path className="dw-band" d={area()} />}
            {refs.map((r) => (
              <Line key={r.label + r.y} x1={x0} x2={x1} y1={Y(r.y)} y2={Y(r.y)} kind={r.kind === "zero" ? "centre" : r.kind === "limit" ? "trade" : "dash"} className={r.kind === "target" ? "is-ink" : undefined} />
            ))}
            {(p.marks ?? []).map((m, i) => (
              <g key={m.label}>
                <Line x1={X(m.i)} x2={X(m.i)} y1={T} y2={H - B} />
                <Text x={X(m.i) + (m.left ? -6 : 6)} y={T + 6 + i * 16} anchor={m.left ? "end" : "start"} clear>
                  {m.label}
                </Text>
              </g>
            ))}
            {/* Under kurverne: teksten må aldrig klippe et hul i hovedkurven */}
            {early.map(({ s, x, y }) => (
              <Text key={s.name} x={x} y={y} tone={s.main ? "ink" : "dim"} clear>
                {s.name}
              </Text>
            ))}
            <g clipPath={`url(#${clip})`}>
              {[...p.series]
                .sort((a, b) => Number(!!a.main) - Number(!!b.main))
                .map((s) => (
                  <Path key={s.name} d={path(s)} kind={s.main ? "trade" : "edge"} className={s.main ? undefined : "pf-other"} />
                ))}
            </g>
            {refs.map((r) =>
              r.label && r.kind !== "zero" ? (
                <Text key={r.label} x={x1 - 6} y={Y(r.y) + (Y(r.y) < T + 14 ? 11 : -10)} anchor="end" clear>
                  {r.label}
                </Text>
              ) : null,
            )}
            {ends.map(({ s, i, y }) => (
              <g key={s.name}>
                <path className="dw-l dw-hair" d={`M${X(i)},${Y(s.v[i] as number)}L${x1 + 6},${y}`} />
                <Text x={x1 + 9} y={y} tone={s.main ? "ink" : "dim"}>
                  {s.name}
                </Text>
              </g>
            ))}
            {measure && (
              <>
                {[measure.from, measure.to].map((v, i) => (
                  <Line key={i} x1={x1} x2={x1 + endW + dimW / 2 + 6} y1={Y(v)} y2={Y(v)} kind="hair" />
                ))}
                <DimV x={x1 + endW + dimW / 2} y1={Y(measure.from)} y2={Y(measure.to)} label={mText} title={measure.title} below={Math.min(Y(measure.from), Y(measure.to)) < 60} />
              </>
            )}
            {noted.map(([v, i]) => (
              <g key={i}>
                <circle className="dw-dot" cx={X(i)} cy={Y(v)} r={2.5} />
                <Text x={clamp(X(i), x0 + 24, x1 - 24)} y={Y(v) + (Y(v) < T + 20 ? 13 : -11)} anchor="middle" tone="ink" clear>
                  {p.fmt(v)}
                </Text>
              </g>
            ))}
            {read !== null && (
              <g className="dw-cross">
                <Line x1={X(read)} x2={X(read)} y1={T} y2={H - B} kind="thin" />
                {p.series.map((s) => {
                  const v = s.v[read];
                  return ok(v) ? <circle key={s.name} className={s.main ? "dw-dot" : "pf-ring"} cx={snap(X(read))} cy={Y(v)} r={3.5} /> : null;
                })}
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}
