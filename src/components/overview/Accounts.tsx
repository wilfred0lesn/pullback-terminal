"use client";

// Alle konti ved siden af hinanden. Kortene bruges på Overblik, tabellen på Sammenlign.
import { useState } from "react";
import type { AccountCol } from "@/lib/compare";
import { tightest } from "@/lib/compare";
import { chance, cls, pct, signed, signedUsd, sizeLabel, tone, usd } from "@/lib/format";
import { Panel } from "../panels";
import { Num } from "./Num";

const Bar = ({ v, tone: t }: { v: number; tone?: "warn" }) => (
  <span className={cls("cmp-bar", t)} aria-hidden>
    <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, v))})` }} />
  </span>
);

/** Under en fjerdedel af tabsrammen tilbage */
const LOW = 0.25;

export function AccountCards({ cols, activeId, onSwitch }: { cols: AccountCol[]; activeId: string; onSwitch: (id: string) => void }) {
  return (
    <div className="acc-cards" role="group" aria-label="Konti">
      {cols.map((c) => (
        <button key={c.id} type="button" className={cls("acc-card", c.id === activeId && "on")} aria-pressed={c.id === activeId} onClick={() => onSwitch(c.id)}>
          <span className="acc-top">
            <b>{c.name}</b>
            <span>{c.phase}</span>
          </span>
          <span className="acc-main">
            <span className="acc-bal">{usd(c.balance, 0)}</span>
            <span className={tone(c.pnl)}>{signed((c.pnl / c.size) * 100, 1)}%</span>
          </span>
          <span className="acc-room">
            <span title="Lukket balance minus anslået tab i åbne handler. Tjek equity i MT5.">Plads til gulvet, ca.</span>
            <span className={cls(c.floorShare < LOW && "amber")}>{usd(c.floorRoom, 0)}</span>
          </span>
          <Bar v={c.floorShare} tone={c.floorShare < LOW ? "warn" : undefined} />
          <span className={cls("acc-todo", c.todo && "act")}>{c.todo ?? (c.slots ? `${c.slots} åben, intet at gøre` : "Intet at gøre")}</span>
        </button>
      ))}
    </div>
  );
}

export function AccountTable({ cols, activeId, onSwitch }: { cols: AccountCol[]; activeId: string; onSwitch: (id: string) => void }) {
  const [unit, setUnit] = useState<"pct" | "usd">("pct");
  const inPct = unit === "pct";
  const low = tightest(cols);
  /** Beløb i dollar eller i procent af kontoens størrelse, så en 10k og en 100k kan holdes op mod hinanden */
  const amt = (c: AccountCol, v: number | null, plus = false) => {
    if (v == null) return <span className="faint">afventer</span>;
    const f = (x: number) => (inPct ? `${plus ? signed(x, 2) : x.toFixed(2)}%` : plus ? signedUsd(x, 0) : usd(x, 0));
    return <Num v={inPct ? (v / c.size) * 100 : v} f={f} />;
  };
  const rows: [string, string, (c: AccountCol) => React.ReactNode][] = [
    ["Balance", "", (c) => usd(c.balance)],
    ["Resultat", "lukkede handler siden start", (c) => <span className={tone(c.pnl)}>{amt(c, c.pnl, true)}</span>],
    ["I åbne handler nu", "", (c) => <span className={c.slots ? tone(c.floating) : "faint"}>{amt(c, c.floating, true)}</span>],
    [
      "På vej til målet",
      "",
      (c) =>
        c.toGoal == null ? (
          <span className="faint">intet mål</span>
        ) : (
          <>
            {pct(c.toGoal * 100)} <small>mangler {amt(c, c.need)}</small>
            <Bar v={c.toGoal} />
          </>
        ),
    ],
    [
      "Plads til gulvet",
      "før kontoen er tabt",
      (c) => (
        <>
          <span className={cls(c.floorShare < LOW && "amber")}>{amt(c, c.floorRoom)}</span> <small>{pct(c.floorShare * 100)} af rammen</small>
          <Bar v={c.floorShare} tone={c.floorShare < LOW ? "warn" : undefined} />
        </>
      ),
    ],
    ["Plads i dag", "før dagens grænse eller gulvet", (c) => amt(c, c.dayRoom)],
    ["Risiko pr. ny handel", "", (c) => amt(c, c.risk)],
    ["Åben risiko", "hvis alle stop rammes", (c) => amt(c, c.openRisk)],
    ["Åbne handler", "", (c) => `${c.slots} af ${c.max}`],
    [
      "Chance fra serveren",
      "bestå, eller overleve på en funded konto",
      (c) =>
        c.pass ? (
          <>
            {chance(c.pass.p)} <small>{chance(c.pass.lo)} til {chance(c.pass.hi)}</small>
          </>
        ) : (
          <span className="faint">afventer</span>
        ),
    ],
    ["Næste skridt", "", (c) => <span className={c.todo ? "amber" : "faint"}>{c.todo ?? "intet at gøre"}</span>],
  ];
  return (
    <Panel
      id="cmp-konti"
      title="KONTI"
      meta={cols.length > 1 ? `${cols.length} ved siden af hinanden` : "én konto"}
      className="col-12"
      bodyClass="flush"
      right={
        <span className="seg" role="group" aria-label="Enhed">
          <button type="button" className={cls(inPct && "on")} aria-pressed={inPct} onClick={() => setUnit("pct")}>
            % AF KONTOEN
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
                  <button type="button" onClick={() => onSwitch(c.id)} title="Vælg kontoen i hele terminalen">
                    {c.name}
                  </button>
                  <small>
                    {sizeLabel(c.size)} · {c.phase}
                    {c.id === activeId ? " · valgt" : ""}
                  </small>
                  {low === c.id && <small className="amber">mindst plads af alle</small>}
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
      <p className="note cmp-note">Pladsen til gulvet og i dag er regnet på lukket balance minus et anslået tab i åbne handler. FTMO måler på equity, så tjek equity i MT5, før du handler.</p>
    </Panel>
  );
}
