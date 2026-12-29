// Søjler og spænd: snittet gennem en handel, et tal med sit usikre spænd, og pladsen til en tabsgrænse.
import { clamp, scale, share } from "@/lib/drawing";
import { cls } from "@/lib/format";
import { Hatch, Line, Text } from "./strokes";

/** Handlen skåret igennem: tabet er skraveret fra indgang til stop, gevinsten er fyldt fra indgang til udgang, og et tab nu er en 2 px streg i skraveringen. Højderne er tegningens egne. */
export function SectionBar({ x, w, entry, stop, exit, loss, gain, waits, lines = [] }: { /** Midten af søjlen */ x: number; w: number; entry: number; stop: number; exit?: number | null; loss: string; gain?: string; /** Ordren venter på noget */ waits?: boolean; /** Under søjlen: konto og lot */ lines?: string[] }) {
  const l = Math.round(x - w / 2);
  const down = stop > entry;
  const dir = down ? 1 : -1;
  const [a, b] = down ? [entry, stop] : [stop, entry];
  const tone = waits ? "dim" : "ink";
  // Ligger udgangen på stoppets side, er det et tab: skraveringen bliver, og kursen er en streg i den
  const lost = exit != null && (exit - entry) * dir > 1;
  const foot = lost ? (down ? Math.max(stop, exit) : Math.min(stop, exit)) : stop;
  return (
    <g className="dw-section">
      <rect className="dw-clear" x={l} y={Math.min(a, exit ?? a)} width={w} height={Math.max(b, exit ?? b) - Math.min(a, exit ?? a)} />
      <Hatch x={l} y={Math.min(entry, foot)} w={w} h={Math.abs(foot - entry)} soft={waits} />
      <rect className={cls("dw-l", waits ? "dw-dash" : "dw-thin")} x={l + 0.5} y={Math.round(a) + 0.5} width={w - 1} height={Math.max(1, Math.round(b - a) - 1)} />
      {lost && <Line x1={l} x2={l + w} y1={exit} y2={exit} kind={waits ? "dash" : "trade"} />}
      {exit != null && !lost && Math.abs(exit - entry) > 1 && <rect className={waits ? "dw-l dw-dash" : "dw-gain"} x={l} y={Math.min(entry, exit)} width={w} height={Math.abs(exit - entry)} />}
      <Text x={x} y={foot + dir * 13} anchor="middle" size={13} tone={tone} clear>
        {loss}
      </Text>
      {gain && exit != null && (
        <Text x={x} y={lost ? entry - dir * 13 : exit + (exit < entry ? -13 : 13)} anchor="middle" size={13} tone={tone} clear>
          {gain}
        </Text>
      )}
      {lines.map((t, i) => (
        <Text key={i} x={x} y={foot + dir * (31 + i * 16)} anchor="middle" tone={waits ? "dim" : undefined} clear>
          {t}
        </Text>
      ))}
    </g>
  );
}

export interface SpanMark {
  v: number;
  kind: "value" | "reference" | "model";
}

/** Et tal med sit spænd: grå bjælke fra lav til høj, 2 px mærke på værdien, midterlinje på "går i nul", rombe på modellen. */
export function Span({ x0, x1, y, min, max, lo, hi, marks, h = 22 }: { x0: number; x1: number; y: number; min: number; max: number; lo: number; hi: number; marks: SpanMark[]; h?: number }) {
  const X = scale(min, max, x0, x1);
  const at = (v: number) => X(clamp(v, min, max));
  const a = at(lo);
  const b = at(hi);
  return (
    <g className="dw-span">
      <rect className="dw-band" x={a} y={y - h / 2} width={Math.max(1, b - a)} height={h} />
      <Line x1={a} x2={a} y1={y - h / 2 - 4} y2={y + h / 2 + 4} kind="thin" />
      <Line x1={b} x2={b} y1={y - h / 2 - 4} y2={y + h / 2 + 4} kind="thin" />
      {marks.map((m, i) => {
        const x = at(m.v);
        if (m.kind === "model") return <path key={i} className="dw-model" d={`M${x},${y + h / 2 + 2}l5.5,6.5l-5.5,6.5l-5.5,-6.5Z`} />;
        return <Line key={i} x1={x} x2={x} y1={y - h / 2 - (m.kind === "value" ? 4 : 9)} y2={y + h / 2 + (m.kind === "value" ? 4 : 9)} kind={m.kind === "value" ? "trade" : "centre"} className={m.kind === "value" ? "is-thick" : undefined} />;
      })}
    </g>
  );
}

/**
 * Plads til tabsgrænsen: gulvet er en tyk streg til venstre, balancen er enden af bjælken. Den lyse del er dagens plads,
 * det skraverede er penge i spil, og målet er stiplet. Alle tal er i samme enhed (dollar eller procent af kontoen).
 */
export function LimitsBar({ x0, x1, y, h = 18, min, max, floor, dayFloor, value, atRisk = 0, target, broken }: { x0: number; x1: number; y: number; h?: number; min: number; max: number; floor: number; /** Hvor dagens grænse ligger. null = kendes ikke */ dayFloor: number | null; value: number; /** Kan tabes i åbne handler */ atRisk?: number; target?: number | null; /** Grænsen er brudt */ broken?: boolean }) {
  const X = (v: number) => x0 + share(v, min, max) * (x1 - x0);
  const f = X(floor);
  const v = X(value);
  const risk = X(Math.max(floor, value - Math.max(0, atRisk)));
  const day = dayFloor == null ? null : X(clamp(dayFloor, floor, value));
  return (
    <g className={cls("dw-limits", broken && "is-alarm")}>
      <rect className="dw-l dw-edge-2" x={Math.round(f) + 0.5} y={Math.round(y - h / 2) + 0.5} width={Math.max(0, Math.round(v - f) - 1)} height={h - 1} />
      {day != null && risk > day && <rect className="dw-day" x={day} y={y - h / 2} width={risk - day} height={h} />}
      {atRisk > 0 && v > risk && <Hatch x={risk} y={y - h / 2} w={v - risk} h={h} gap={4} strong outline />}
      <Line x1={f} x2={f} y1={y - h / 2 - 5} y2={y + h / 2 + 5} kind={broken ? "alarm" : "trade"} className="is-thick" />
      {target != null && <Line x1={X(target)} x2={X(target)} y1={y - h / 2 - 6} y2={y + h / 2 + 6} kind="dash" className="is-ink" />}
    </g>
  );
}
