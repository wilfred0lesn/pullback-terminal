"use client";

import { useMemo, useState } from "react";
import { cls, day, stamp } from "@/lib/format";
import { compact, isoWeek, usageView, type Period, type TokenUsage } from "@/lib/tokens/usage";
import { ScreenTabs } from "../stocks/ScreenTabs";

const CHART_DAYS = 42;

/** Ændring mod perioden før. Uden god/dårlig-farve: mere forbrug er ikke i sig selv et tab. */
function change(p: Period | undefined): string {
  if (!p || p.prev === null) return "–";
  if (p.change === null) return p.tokens > 0 ? "fra 0" : "0%";
  if (p.change >= 1000) return `×${(p.tokens / p.prev).toFixed(0)}`;
  return `${p.change > 0 ? "▲ +" : p.change < 0 ? "▼ " : ""}${p.change.toFixed(0)}%`;
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="ob-cell">
      <span className="k">{label}</span>
      <span className="v">{value}</span>
      <span className="s">{note}</span>
    </div>
  );
}

function DayChart({ days }: { days: Period[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.tokens));
  const i = hover !== null && hover < days.length ? hover : days.length - 1;
  const cur = days[i];
  return (
    <>
      <div className="tok-read" aria-live="off">
        <span>
          <b>{compact(cur.tokens)}</b> {day(cur.from)} · {change(cur)} mod dagen før
        </span>
        <span>højeste dag {compact(max)}</span>
      </div>
      <div className="tok-plot" onMouseLeave={() => setHover(null)}>
        {days.map((d, k) => (
          <div key={d.from} className={cls("tok-col", k === i && "on")} onMouseEnter={() => setHover(k)} onClick={() => setHover(k)}>
            <i style={{ height: d.tokens ? `max(2px, ${(d.tokens / max) * 100}%)` : 0 }} />
          </div>
        ))}
      </div>
      <div className="tok-axis">
        <span>{day(days[0].from, false)}</span>
        <span>{day(days[days.length - 1].from, false)}</span>
      </div>
    </>
  );
}

function PeriodTable({ rows, name, prevName, label }: { rows: Period[]; name: string; prevName: string; label: (p: Period) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.tokens));
  return (
    <table className="tbl tok-tbl">
      <thead>
        <tr>
          <th>{name}</th>
          <th className="r">TOKENS</th>
          <th aria-hidden />
          <th className="r">{prevName}</th>
          <th className="r">ÆNDRING</th>
        </tr>
      </thead>
      <tbody>
        {[...rows].reverse().map((r) => (
          <tr key={r.from}>
            <td>{label(r)}</td>
            <td className="r white">{compact(r.tokens)}</td>
            <td className="tok-bar" aria-hidden>
              <i style={{ width: `${(r.tokens / max) * 100}%` }} />
            </td>
            <td className="r">{r.prev === null ? "–" : compact(r.prev)}</td>
            <td className="r">{change(r)}</td>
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
  const prev = (p: Period, what: string) => (p.prev === null ? "ingen periode før" : `${change(p)} mod ${what} (${compact(p.prev)})`);
  return (
    <main className="tok">
      <div className="tok-top">
        <span className="dim">Optalt {stamp(usage.asOf)}</span>
        <div className="seg">
          <button type="button" className={cls(cacheRead && "on")} aria-pressed={cacheRead} onClick={() => setCacheRead(true)}>
            ALLE TOKENS
          </button>
          <button type="button" className={cls(!cacheRead && "on")} aria-pressed={!cacheRead} onClick={() => setCacheRead(false)}>
            UDEN GENLÆST CACHE
          </button>
        </div>
      </div>

      <section className="tok-kpis" aria-label="Nøgletal">
        <Kpi label="I ALT PÅ PROJEKTET" value={compact(v.total)} note={`siden ${day(v.days[0].from, false)}`} />
        <Kpi label={`UGE ${isoWeek(week.from)} TIL NU`} value={compact(week.tokens)} note={prev(week, "samme dage ugen før")} />
        <Kpi label={`${day(today.from).toUpperCase()} TIL NU`} value={compact(today.tokens)} note={prev(today, "hele dagen før")} />
        <Kpi label="SNIT PR. AKTIV DAG" value={compact(v.total / Math.max(1, v.activeDays))} note={`${v.activeDays} dage med forbrug`} />
      </section>

      <section className="panel">
        <div className="panel-h">
          <span className="t">Tokens pr. dag</span>
        </div>
        <div className="panel-b">
          <DayChart days={v.days.slice(-CHART_DAYS)} />
        </div>
      </section>

      <div className="tok-cols">
        <section className="panel">
          <div className="panel-h">
            <span className="t">Uge mod ugen før</span>
          </div>
          <div className="panel-b flush">
            <PeriodTable rows={v.weeks} name="UGE" prevName="UGEN FØR" label={(p) => `${isoWeek(p.from)} · fra ${day(p.from, false)}`} />
          </div>
        </section>
        <section className="panel">
          <div className="panel-h">
            <span className="t">Dag mod dagen før</span>
          </div>
          <div className="panel-b flush tok-days">
            <PeriodTable rows={v.days} name="DAG" prevName="DAGEN FØR" label={(p) => day(p.from)} />
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-h">
          <span className="t">Hvad tallet består af</span>
        </div>
        <div className="tok-kpis">
          <Kpi label="OUTPUT" value={compact(part(2))} note="skrevet af Claude" />
          <Kpi label="INPUT" value={compact(part(1))} note="ny tekst uden cache" />
          <Kpi label="CACHE SKREVET" value={compact(part(3))} note="kontekst gemt første gang" />
          <Kpi label="CACHE GENLÆST" value={compact(part(4))} note="samme kontekst læst igen" />
        </div>
      </section>
      <p className="tok-note">
        Tæller kun Claude Code på denne Mac. Grok, Cursor og andre computere er ikke med, og logs fra før {day(v.days[0].from, false)} findes ikke længere. Sessioner i fælles mapper tæller med, når
        mindst 15% af loggen handler om terminalen, så tallet er et tæt skøn. Den igangværende uge sammenlignes kun med de samme ugedage.
      </p>
    </main>
  );
}

/** /tokens: hvor mange tokens projektet har brugt i alt, pr. uge og pr. dag. */
export default function TokensTerminal({ owner, usage }: { owner: boolean; usage: TokenUsage | null }) {
  return (
    <div className="term fx2 p2">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">QS</div>
          <div>
            <div className="brand-name">FTMO-QS · TOKENS</div>
            <div className="brand-sub">FORBRUG PÅ PROJEKTET</div>
          </div>
        </div>
        <ScreenTabs active="tokens" />
      </header>
      {usage && usage.days.length ? (
        <Usage usage={usage} />
      ) : (
        <main className="tok">
          <p className="tok-note">{owner ? "Der er ikke lagt en optælling op endnu. Kør scripts/token-usage.ts --yes på din Mac." : "Kun ejeren kan se tokenforbruget."}</p>
        </main>
      )}
    </div>
  );
}
