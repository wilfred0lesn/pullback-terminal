"use client";

// Alle konti ved siden af hinanden. Bruges på Compare.
import { useState } from "react";
import type { AccountCol } from "@/lib/compare";
import type { DashboardV1 } from "@/lib/dashboard-types";
import type { AccountView } from "@/lib/derive";
import { tightest } from "@/lib/compare";
import { chance, cls, dk, pct, signed, signedUsd, sizeLabel, tone, usd } from "@/lib/format";
import { Drawing, LimitsBar, Line, Span } from "../drawing";
import { Panel } from "../panels";
import { allBroken, limitsOf } from "../terminal/model";
import { Num } from "./Num";

/** Kontoens grænser i procent af dens størrelse, målt fra gulvet. Skalaen er fælles, så to konti kan holdes op mod hinanden. */
const cushion = (c: AccountCol) => (c.floorRoom - Math.min(0, c.floating)) / c.size;
const goalAt = (c: AccountCol) => (c.need == null ? null : cushion(c) + c.need / c.size);
const reach = (cols: AccountCol[]) => Math.max(0.01, ...cols.flatMap((c) => [cushion(c), goalAt(c) ?? 0])) * 1.04;

function Limits({ c, max, low, bad, height = 40 }: { c: AccountCol; max: number; low: boolean; bad: boolean; height?: number }) {
  const room = c.floorRoom / c.size;
  return (
    <Drawing className="cmp-lim" height={height} label={`Room to the floor ${pct(room * 100, 1)} of the account${c.dayRoom == null ? "" : `, room today ${pct((c.dayRoom / c.size) * 100, 1)}`}${bad ? ". A loss limit is broken" : ""}`}>
      {({ w }) => (
        <>
          <Line x1={3} x2={w - 2} y1={height / 2} y2={height / 2} kind="hair" />
          <LimitsBar x0={3} x1={w - 2} y={height / 2} h={low ? 16 : 14} min={0} max={max} floor={0} dayFloor={c.dayRoom == null ? null : room - c.dayRoom / c.size} value={room} atRisk={c.openRisk / c.size} target={goalAt(c)} broken={bad} />
        </>
      )}
    </Drawing>
  );
}

/** Under en fjerdedel af tabsrammen tilbage */
const LOW = 0.25;

export function AccountTable({ cols, views, dash, activeId, onSwitch }: { cols: AccountCol[]; views: AccountView[]; dash: DashboardV1 | null; activeId: string; onSwitch: (id: string) => void }) {
  const [unit, setUnit] = useState<"pct" | "usd">("pct");
  const inPct = unit === "pct";
  const low = tightest(cols);
  /** Beløb i dollar eller i procent af kontoens størrelse, så en 10k og en 100k kan holdes op mod hinanden */
  const amt = (c: AccountCol, v: number | null, plus = false) => {
    if (v == null) return <span className="faint">–</span>;
    const f = (x: number) => (inPct ? `${plus ? signed(x, 2) : dk(x, 2)}%` : plus ? signedUsd(x, 0) : usd(x, 0));
    return <Num v={inPct ? (v / c.size) * 100 : v} f={f} />;
  };
  const max = reach(cols);
  const bad = (c: AccountCol) => allBroken(limitsOf(dash, c.id), c);
  const naked = (c: AccountCol) => !!views.find((v) => v.a.id === c.id)?.d.open.some((p) => !(p.t.stop_px > 0));
  /** Et tal, serveren ikke har givet: "waiting" kun når det er på vej, ellers siges det, og grunden står i tippet */
  const absent = (c: AccountCol, key: "limits" | "pass") => {
    const sec = !dash ? null : dash.accounts.state === "ok" ? dash.accounts.data.find((x) => x.id === c.id)?.[key] : dash.accounts;
    const gone = !!sec && sec.state !== "ok" && !(key === "limits" && sec.state === "error" && sec.code === "not_computable");
    return (
      <span className="faint" title={sec && sec.state !== "ok" ? sec.message : undefined}>
        {gone ? "not available" : "waiting"}
      </span>
    );
  };
  const rows: [string, string, (c: AccountCol) => React.ReactNode][] = [
    ["Limits", "thick line is the floor, white is room today, hatched is open risk, dashed is the target", (c) => <Limits c={c} max={max} low={c.floorShare < LOW} bad={bad(c).length > 0 || Math.min(c.floorRoom, c.dayRoom ?? c.floorRoom) <= 0} />],
    ["Balance", "", (c) => usd(c.balance)],
    ["Result", "closed trades since the start", (c) => <span className={tone(c.pnl)}>{amt(c, c.pnl, true)}</span>],
    ["In open trades now", "", (c) => <span className={c.slots ? tone(c.floating) : "faint"}>{amt(c, c.floating, true)}</span>],
    [
      "To target",
      "",
      (c) =>
        c.toGoal == null ? (
          <span className="faint">no target</span>
        ) : !c.need ? (
          "target reached"
        ) : (
          <>
            {/* Tæt på målet må afrundingen ikke sige 100% og 0.00%: det er ikke nået endnu */}
            {c.toGoal >= 0.995 ? "over 99%" : pct(c.toGoal * 100)} <small>{inPct && c.need / c.size < 0.00005 ? "under 0.01%" : amt(c, c.need)} to target</small>
          </>
        ),
    ],
    [
      "Room to the floor",
      "before the account is lost",
      (c) => (
        <>
          <span className={c.floorRoom <= 0 || bad(c).includes("In total") ? "pa-alarm" : cls(c.floorShare < LOW && "white b")}>{amt(c, c.floorRoom)}</span>{" "}
          <small>{c.floorRoom <= 0 || bad(c).includes("In total") ? <b className="pa-alarm">limit broken in total</b> : `${pct(c.floorShare * 100)} of the limit`}</small>
        </>
      ),
    ],
    [
      "Room today",
      "before today's limit or the floor",
      (c) =>
        c.dayRoom == null ? (
          bad(c).includes("Today") ? <b className="pa-alarm">limit broken today</b> : absent(c, "limits")
        ) : c.dayRoom <= 0 ? (
          <>
            <span className="pa-alarm">{amt(c, c.dayRoom)}</span>{" "}
            <small>
              <b className="pa-alarm">{(c.dayOnly ?? 1) <= 0 ? "limit broken today" : "limit broken in total"}</b>
            </small>
          </>
        ) : (
          amt(c, c.dayRoom)
        ),
    ],
    ["Risk per new trade", "", (c) => amt(c, c.risk)],
    [
      "Open risk",
      "if every stop is hit",
      (c) => (
        <>
          {amt(c, c.openRisk)} {naked(c) && <b className="pa-alarm">no stop</b>}
        </>
      ),
    ],
    ["Open trades", "", (c) => `${c.slots} of ${c.max}`],
    [
      "Chance from the server",
      "pass, or survive on a funded account",
      (c) =>
        c.pass ? (
          <>
            {c.pass.survive ? "survive" : "pass"} {chance(c.pass.p)} <small>{chance(c.pass.lo)} to {chance(c.pass.hi)}</small>
            <Drawing className="cmp-lim" height={26} label={`${chance(c.pass.lo)} to ${chance(c.pass.hi)}`}>
              {({ w }) => (
                <>
                  <Line x1={1} x2={w - 1} y1={13} y2={13} kind="hair" />
                  <Span x0={1} x1={w - 2} y={13} h={8} min={0} max={1} lo={c.pass!.lo} hi={c.pass!.hi} marks={[{ v: c.pass!.p, kind: "value" }]} />
                </>
              )}
            </Drawing>
          </>
        ) : (
          absent(c, "pass")
        ),
    ],
    ["Next step", "", (c) => <span className={c.todo ? "white b" : "faint"}>{c.todo ?? "nothing to do"}</span>],
  ];
  return (
    <Panel
      id="cmp-konti"
      title="Accounts"
      meta={cols.length > 1 ? `${cols.length} side by side` : "one account"}
      className="col-12"
      bodyClass="flush"
      right={
        <span className="seg" role="group" aria-label="Unit">
          <button type="button" className={cls(inPct && "on")} aria-pressed={inPct} onClick={() => setUnit("pct")}>
            % of the account
          </button>
          <button type="button" className={cls(!inPct && "on")} aria-pressed={!inPct} onClick={() => setUnit("usd")}>
            $
          </button>
        </span>
      }
    >
      <div className="cmp-scroll">
        <table className="cmp-table">
          <thead>
            <tr>
              <th scope="col" />
              {cols.map((c) => (
                <th key={c.id} scope="col" className={cls(c.id === activeId && "on")}>
                  <button type="button" onClick={() => onSwitch(c.id)} title="Choose this account in the whole terminal">
                    {c.name}
                  </button>
                  <small>
                    {sizeLabel(c.size)} · {c.phase}
                    {c.id === activeId ? " · chosen" : ""}
                  </small>
                  {low === c.id && <small className="white">least room of all</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, sub, cell]) => (
              <tr key={name}>
                <th scope="row">
                  {name}
                  {sub && <small>{sub}</small>}
                </th>
                {cols.map((c) => (
                  <td key={c.id} className={cls(c.id === activeId && "on")}>
                    {cell(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note cmp-note">Room to the floor and today is calculated on closed balance minus an estimated loss in open trades. FTMO measures equity, so check equity in MT5 before you trade.</p>
    </Panel>
  );
}
