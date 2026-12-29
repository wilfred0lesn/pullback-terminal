"use client";

import { useMemo, useState } from "react";
import { clamp, scale } from "@/lib/drawing";
import { day, signed, stamp } from "@/lib/format";
import { compact, isoWeek, usageView, type Period, type TokenUsage } from "@/lib/tokens/usage";
import { Drawing, Line, Text } from "../drawing";
import { Sheet } from "../sheet";
import { Area, Pick, Tal } from "../timeluck/bits";

const CHART_DAYS = 42;
/** Plads til målet i højre side af tegningen */
const RIGHT = 118;

/** Ændring mod perioden før. Uden god/dårlig-farve: mere forbrug er ikke i sig selv et tab. */
function change(p: Period | undefined): string {
  if (!p || p.prev === null) return "–";
  if (p.change === null) return p.tokens > 0 ? "from 0" : "0%";
  if (p.change >= 1000) return `×${(p.tokens / p.prev).toFixed(0)}`;
  return `${signed(p.change, 0)}%`;
}

/** Forbruget dag for dag med gennemsnittet som midterlinje og den højeste dag målt */
function DayChart({ days }: { days: Period[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.tokens));
  const used = days.filter((d) => d.tokens > 0);
  const mean = used.reduce((a, d) => a + d.tokens, 0) / Math.max(1, used.length);
  const top = days.findIndex((d) => d.tokens === max);
  const i = hover !== null && hover < days.length ? hover : days.length - 1;
  const cur = days[i];
  return (
    <>
      <p className="tk-read" aria-live="off">
        <b>{compact(cur.tokens)}</b> {day(cur.from)}, {cur.prev === null ? "no day before" : cur.prev === 0 ? "nothing the day before" : `${change(cur)} on the day before`}
      </p>
      <div
        className="tk-plot"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.round(clamp((e.clientX - r.left) / (r.width - RIGHT), 0, 0.9999) * days.length - 0.5));
        }}
        onPointerLeave={() => setHover(null)}
      >
        <Drawing label={`Tokens per day for the last ${days.length} days. Highest day ${compact(max)}, average ${compact(Math.round(mean))} per active day.`}>
          {({ w, h }) => {
            const [y0, y1, x1] = [22, h - 24, w - RIGHT];
            const slot = x1 / days.length;
            const Y = scale(0, max, y1, y0);
            const bw = Math.max(2, Math.round(slot * 0.66));
            const every = Math.max(1, Math.ceil(64 / slot));
            return (
              <>
                {days.map((d, k) => (
                  <rect key={d.from} className={k === i ? "dw-gain" : "tk-bar"} x={Math.round(slot * (k + 0.5) - bw / 2)} y={Y(d.tokens)} width={bw} height={Math.max(d.tokens ? 2 : 0, y1 - Y(d.tokens))} />
                ))}
                <Line x1={0} x2={x1} y1={Y(mean)} y2={Y(mean)} kind="centre" />
                <Text x={x1 + 8} y={Y(mean) - 8}>{`Average, ${days.length} days`}</Text>
                <Text x={x1 + 8} y={Y(mean) + 8} tone="ink">{compact(Math.round(mean))}</Text>
                <Line x1={slot * (top + 0.5)} x2={x1 + 8} y1={y0} y2={y0} kind="hair" />
                <Text x={x1 + 8} y={y0 - 8}>Highest day</Text>
                <Text x={x1 + 8} y={y0 + 8} tone="ink">{compact(max)}</Text>
                <Line x1={0} x2={x1} y1={y1} y2={y1} />
                {days.map((d, k) => k % every === 0 && slot * k < x1 - 40 && <Text key={d.from} x={slot * k} y={y1 + 14} tone="dim">{day(d.from, false)}</Text>)}
              </>
            );
          }}
        </Drawing>
      </div>
    </>
  );
}

function PeriodTable({ rows, name, prevName, label }: { rows: Period[]; name: string; prevName: string; label: (p: Period) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.tokens));
  return (
    <table className="tbl static">
      <thead>
        <tr>
          <th>{name}</th>
          <th>Tokens</th>
          <th aria-hidden />
          <th>{prevName}</th>
          <th>Change</th>
        </tr>
      </thead>
      <tbody>
        {[...rows].reverse().map((r) => (
          <tr key={r.from}>
            <td>{label(r)}</td>
            <td className="white">{compact(r.tokens)}</td>
            <td className="tk-share" aria-hidden>
              <i style={{ width: `${(r.tokens / max) * 100}%` }} />
            </td>
            <td>{r.prev === null ? "–" : compact(r.prev)}</td>
            <td>{change(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Usage({ usage }: { usage: TokenUsage }) {
  const [cacheRead, setCacheRead] = useState(true);
  const v = useMemo(() => usageView(usage, cacheRead), [usage, cacheRead]);
  const part = (k: 1 | 2 | 3 | 4 | 5) => usage.days.reduce((a, d) => a + d[k], 0);
  const today = v.days[v.days.length - 1];
  const week = v.weeks[v.weeks.length - 1];
  const prev = (p: Period, what: string, short = what) => (p.prev === null ? "no period before" : p.prev === 0 ? `nothing ${short}` : `${change(p)} on ${what} (${compact(p.prev)})`);
  return (
    <>
      <div className="valg">
        <Pick label="Count" value={cacheRead ? 1 : 0} options={[[1, "All tokens"], [0, "Without cache reads"]]} onChange={(x) => setCacheRead(x === 1)} />
        <span className="dim">Counted {stamp(usage.asOf)}</span>
      </div>
      <div className="grid">
        <div className="col-12 tal-row ct-sum">
          <Tal k="Total for the project" v={compact(v.total)} s={`since ${day(v.days[0].from, false)}`} />
          <Tal k={`Week ${isoWeek(week.from)} so far`} v={compact(week.tokens)} s={prev(week, "the same days last week")} />
          <Tal k={`${day(today.from)} so far`} v={compact(today.tokens)} s={prev(today, "the whole day before", "the day before")} />
          <Tal k="Average per active day" v={compact(Math.round(v.total / Math.max(1, v.activeDays)))} s={`${v.activeDays} days with use`} />
        </div>
        <Area title="Tokens per day" className="col-12">
          <DayChart days={v.days.slice(-CHART_DAYS)} />
        </Area>
        <Area title="Week against the week before" className="col-6" flush>
          <PeriodTable rows={v.weeks} name="Week" prevName="Week before" label={(p) => `${isoWeek(p.from)}, from ${day(p.from, false)}`} />
        </Area>
        <Area title="Day against the day before" className="col-6 tk-days" flush>
          <PeriodTable rows={v.days} name="Day" prevName="Day before" label={(p) => day(p.from)} />
        </Area>
        <Area title="What the number is made of" className="col-12" flush>
          <div className="tal-row">
            <Tal k="Output" v={compact(part(2))} s="written by Claude" />
            <Tal k="Input" v={compact(part(1))} s="new text without cache" />
            <Tal k="Cache written" v={compact(part(3))} s="context saved the first time" />
            <Tal k="Cache read" v={compact(part(4))} s="the same context read again" />
          </div>
        </Area>
      </div>
      <p className="note foot">
        Counts only Claude Code on this Mac. Grok, Cursor and other computers are not included, and logs from before {day(v.days[0].from, false)} no longer exist. Sessions in shared folders count when at least 15% of the log is about the terminal, so the number is a close estimate. The current week is compared only with the same weekdays.
      </p>
    </>
  );
}

/** /tokens: hvor mange tokens projektet har brugt i alt, pr. uge og pr. dag. */
export default function TokensTerminal({ owner, usage }: { owner: boolean; usage: TokenUsage | null }) {
  return (
    <Sheet page="tokens" title="Tokens" sub="Usage on the project">
      {usage && usage.days.length ? <Usage usage={usage} /> : <p className="empty">{owner ? "No count has been uploaded yet. Run scripts/token-usage.ts --yes on your Mac." : "Only the owner can see the token usage."}</p>}
    </Sheet>
  );
}
