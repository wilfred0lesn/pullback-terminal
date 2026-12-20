"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cls, day, dayYear, num } from "@/lib/format";
import { GRAVES } from "@/lib/graveyard";
import { check, dailyR, describe, search, WARM, type Found, type Px } from "@/lib/luck";
import { Cell, Pick, Shell, still, useSize } from "./bits";

const sg = (x: number, d = 1) => `${x < 0 ? "−" : "+"}${Math.abs(x).toFixed(d)}`;

function cumulative(x: Float64Array): number[] {
  const out = [0];
  for (const v of x) out.push(out[out.length - 1] + v);
  return out;
}

function Curve({ x, cut, open }: { x: Float64Array; cut: number; open: boolean }) {
  const [ref, w, h] = useSize();
  const cum = useMemo(() => cumulative(x), [x]);
  const vis = open ? cum : cum.slice(0, cut + 1);
  // Samme skala før og efter, så afsløringen ikke flytter det, man allerede har set
  const lo = Math.min(...cum);
  const hi = Math.max(...cum);
  const X = (i: number) => 4 + (i / (cum.length - 1)) * (w - 8);
  const Y = (v: number) => 10 + (1 - (v - lo) / (hi - lo || 1)) * (h - 20);
  const path = (a: number, b: number) => vis.slice(a, b).map((v, i) => `${i ? "L" : "M"}${X(a + i).toFixed(1)},${Y(v).toFixed(1)}`).join("");
  return (
    <div className="bl-chart tl-curve" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`Den bedste strategi: ${sg(cum[cut])}R i testperioden${open ? `, ${sg(cum[cum.length - 1] - cum[cut])}R bagefter` : ""}`}>
          <line x1={0} x2={w} y1={Y(0)} y2={Y(0)} />
          <line className="now" x1={X(cut)} x2={X(cut)} y1={0} y2={h} />
          <path className="bal" d={path(0, cut + 1)} />
          {open ? <path className="bal after" d={path(cut, cum.length)} /> : <rect className="veil" x={X(cut)} y={0} width={Math.max(0, w - X(cut))} height={h} />}
          <text x={X(cut) - 6} y={h - 8} textAnchor="end">TESTPERIODE</text>
          <text x={X(cut) + 6} y={h - 8}>BAGEFTER</text>
        </svg>
      )}
    </div>
  );
}

function Machine({ px, days }: { px: Px[]; days: string[] }) {
  const wd = useMemo(() => days.map((d) => new Date(`${d}T00:00:00Z`).getUTCDay() - 1), [days]);
  const cut = Math.floor((days.length - WARM) / 2);
  const [target, setTarget] = useState(1000);
  const [found, setFound] = useState<Found[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const go = () => {
    const seed = Math.floor(Math.random() * 1e6) + 1;
    const all: Found[] = [];
    setOpen(false);
    setBusy(true);
    const frames = still() ? 1 : Math.min(45, target);
    const step = (k: number) => {
      // Starter langsomt, så man ser de første vindere skifte
      const to = k === frames ? target : Math.max(k, Math.round(target * (k / frames) ** 3));
      if (to > all.length) all.push(...search(px, wd, seed, all.length, to, cut));
      setFound([...all]);
      if (k < frames) timer.current = window.setTimeout(() => step(k + 1), 55);
      else setBusy(false);
    };
    step(1);
  };
  const top = useMemo(() => [...found].sort((a, b) => b.t - a.t).slice(0, 10), [found]);
  const best = top[0];
  const x = useMemo(() => (best ? dailyR(best.s, px[best.s.p], wd) : null), [best, px, wd]);
  const avg = (k: "before" | "after") => top.reduce((s, f) => s + f[k], 0) / Math.max(1, top.length);

  return (
    <section className="tl-machine">
      <Pick label="TILFÆLDIGE STRATEGIER" value={target} options={[[10, "10"], [100, "100"], [1000, "1.000"], [5000, "5.000"]]} onChange={(v) => { setTarget(v); setFound([]); setOpen(false); }} />
      <div className="bl-actions">
        <button type="button" className={cls("btn", !best && "bl-go")} disabled={busy} onClick={go}>
          {busy ? `PRØVER ${found.length}` : best ? "PRØV IGEN" : "START"}
        </button>
        {best && !busy && !open && (
          <button type="button" className="btn bl-go" onClick={() => setOpen(true)}>
            VIS HVAD DER SKETE BAGEFTER
          </button>
        )}
      </div>
      {best && x && (
        <>
          <div className="tl-say" aria-live={busy ? "off" : "polite"}>
            <h2>DEN BEDSTE AF {found.length}</h2>
            <p className="big">{describe(best.s, px[best.s.p].sym)}.</p>
          </div>
          <Curve x={x} cut={cut} open={open} />
          <div className="bl-cells">
            <Cell k="TESTPERIODE" v={`${sg(best.before)}R`} s={`${day(days[WARM], false)} til ${dayYear(days[WARM + cut - 1])}`} c="tl-pass" />
            <Cell k="BAGEFTER" v={open ? `${sg(best.after)}R` : "?"} s={open ? `til ${dayYear(days[days.length - 1])}` : "skjult"} c={open ? (best.after > 0 ? "tl-pass" : "tl-dead") : undefined} />
            <Cell k={`TOP ${top.length} I TESTEN`} v={`${sg(avg("before"))}R`} s="gennemsnit" />
            <Cell k={`TOP ${top.length} BAGEFTER`} v={open ? `${sg(avg("after"))}R` : "?"} s={open ? "de samme strategier" : "skjult"} />
          </div>
          {open && (
            <div className="bl-verdict guess">
              <b>{best.after < best.before / 2 ? "DET VAR HELD" : "DEN HOLDT DENNE GANG"}</b>
              <p>
                {best.after < best.before / 2
                  ? `Reglerne er valgt ved lodtrækning. Alligevel så den bedste ud som en vinder med ${sg(best.before)}R, fordi maskinen kiggede på ${found.length} og kun viste dig én.`
                  : "Også det sker ved held. Reglerne er stadig trukket tilfældigt. Prøv et par gange mere, og læg mærke til, hvor tit den bedste falder sammen."}
              </p>
              <p className="rule">Spørg altid: Hvor mange blev prøvet, før jeg fik vist den her?</p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const PRESET: [string, number, number, number, number, number][] = [
  ["YOUTUBE-STRATEGI", 65, 1, 1, 50, 100],
  ["HØJ TRÆFPROCENT", 90, 0.2, 1.5, 100, 1],
  ["LANG TEST", 45, 1.6, 1, 1000, 20],
];
const VERDICT = {
  loss: ["TABER PENGE", "Gennemsnittet er nul eller minus. Træfprocenten kan se flot ud, men tabene er for store i forhold til gevinsterne."],
  luck: ["KAN SAGTENS VÆRE HELD", "Så godt et resultat dukker ofte op helt af sig selv, når så mange er prøvet."],
  weak: ["LOVENDE, IKKE BEVIST", "Held er en mindre sandsynlig forklaring, men ikke udelukket. Den skal testes på nye kurser."],
  strong: ["SVÆRT AT FORKLARE MED HELD", "Tallene er stærke, hvis de er rigtige, omkostninger er trukket fra, og antallet af forsøg er ærligt. Test på nye kurser alligevel."],
} as const;

function Field({ label, value, unit, min, max, step, onChange }: { label: string; value: string; unit: string; min: number; max: number; step: number; onChange: (v: string) => void }) {
  return (
    <label className="tl-field">
      <span>{label}</span>
      <input type="number" inputMode="decimal" min={min} max={max} step={step} value={value} onChange={(e) => onChange(e.target.value)} />
      <i>{unit}</i>
    </label>
  );
}

function Checker() {
  const [v, setV] = useState(["65", "1", "1", "50", "100"]);
  const set = (i: number) => (x: string) => setV(v.map((o, j) => (j === i ? x : o)));
  const [win, gain, loss, n, tries] = v.map((x) => Number(x.replace(",", ".")));
  const ok = v.every((x) => x.trim() !== "") && win > 0 && win < 100 && gain > 0 && loss > 0 && n >= 2 && n <= 1e6 && tries >= 1 && tries <= 1e6;
  const c = ok ? check(win / 100, gain, loss, n, tries) : null;
  const pc = (p: number) => (p < 0.001 ? "under 0,1 %" : p > 0.99 ? "over 99 %" : `${(100 * p).toFixed(p < 0.1 ? 1 : 0).replace(".", ",")} %`);
  return (
    <section className="bl-dom">
      <h2>ER DET HELD? TJEK EN STRATEGI</h2>
      <div className="bl-actions">
        {PRESET.map(([name, ...p]) => (
          <button key={name} type="button" className="btn" onClick={() => setV(p.map(String))}>{name}</button>
        ))}
      </div>
      <div className="tl-form">
        <Field label="Vinder" value={v[0]} unit="%" min={1} max={99} step={1} onChange={set(0)} />
        <Field label="Gevinst" value={v[1]} unit="R" min={0.01} max={100} step={0.1} onChange={set(1)} />
        <Field label="Tab" value={v[2]} unit="R" min={0.01} max={100} step={0.1} onChange={set(2)} />
        <Field label="Handler" value={v[3]} unit="stk." min={2} max={1000000} step={1} onChange={set(3)} />
        <Field label="Versioner prøvet" value={v[4]} unit="stk." min={1} max={1000000} step={1} onChange={set(4)} />
      </div>
      {c ? (
        <>
          <div className={cls("bl-verdict", c.verdict === "loss" ? "cost" : c.verdict === "strong" ? "saved" : "guess")} aria-live="polite">
            <b>{VERDICT[c.verdict][0]}</b>
            <p>{VERDICT[c.verdict][1]}</p>
          </div>
          <div className="bl-cells">
            <Cell k="GENNEMSNIT PR. HANDEL" v={`${sg(c.mean, 2)}R`} s="så meget er den værd, hvis tallene holder" />
            <Cell k="CHANCE VED RENT HELD" v={pc(c.pN)} s={tries > 1 ? `bedste af ${num(tries, 0)} uafhængige forsøg` : "ét forsøg"} />
            <Cell k="HELD ALENE GIVER" v={`${sg(c.luck, 2)}R`} s="typisk for den bedste" />
            <Cell k="HANDLER FOR ET BEVIS" v={c.need === null ? "–" : num(c.need, 0)} s={c.need === null ? "kan ikke bevises" : `du har ${num(n, 0)}`} />
          </div>
        </>
      ) : (
        <p className="bl-note">Udfyld alle felter. Vinder skal være mellem 0 og 100 %, og der skal være mindst to handler.</p>
      )}
      <p className="bl-note">1R er det, du risikerer på en handel. Regnet som uafhængige handler med fast gevinst og fast tab. Virkelige handler svinger mere, så dommen er snarere for mild end for streng.</p>
    </section>
  );
}

export default function LuckTerminal({ px, days }: { px: Px[]; days: string[] }) {
  const ready = px.length > 0 && days.length >= WARM + 60;
  return (
    <Shell name="HELDMASKINEN" sub="TILFÆLDET SOM GENI" active="held">
      <section className="bl-head">
        <h1>Hvor god kan ren tilfældighed se ud?</h1>
        <p>Maskinen trækker handelsregler ved lodtrækning, prøver dem på det seneste års rigtige kurser med omkostninger, og viser dig kun den bedste. Den ligner en vinder. Se så, hvad der skete bagefter.</p>
      </section>
      {ready ? <Machine px={px} days={days} /> : <p className="bl-note">Der er ikke nok kurser endnu. Tjekket herunder virker alligevel.</p>}
      <Checker />
      <section className="bl-dom">
        <h2>KIRKEGÅRDEN · {GRAVES.length} TEST, VI HAR DROPPET</h2>
        <ul className="tl-graves">
          {GRAVES.map((g) => (
            <li key={g.name}>
              <time dateTime={g.d}>{dayYear(g.d)}</time>
              <div><b>{g.name}</b><p>{g.idea}</p></div>
              <div><span>{g.res}</span><p>{g.why}</p></div>
            </li>
          ))}
        </ul>
        <p className="bl-note">bp er basispoint: 1 bp er 0,01 %. Reglerne var låst, før resultatet blev set.</p>
      </section>
    </Shell>
  );
}
