// Stregerne. Hver har én betydning, den samme på alle blade (docs/design.md, "Strokes"). En skærm tegner ikke sine egne varianter.
import { useId, type ReactNode } from "react";
import { arrowPoints, breakPath, dimH, dimV, LEAD, linePath, snap, type Dir, type Dimension, type LeaderBox } from "@/lib/drawing";
import { cls } from "@/lib/format";

/**
 * hair = net og rækker · edge = kant og akse · trade = handlen, en grænse eller det valgte (2 px) · thin = 1 px blæk ·
 * dash = ikke nået endnu · centre = midterlinje (snit eller nul) · alarm = brudt grænse
 */
export type Stroke = "hair" | "edge" | "trade" | "thin" | "dash" | "centre" | "alarm";
const WIDTH: Record<Stroke, number> = { hair: 1, edge: 1, trade: 2, thin: 1, dash: 1, centre: 1, alarm: 2 };

/** Lige streg. Vandrette og lodrette flyttes til hele pixels, så de står skarpt. */
export function Line({ x1, y1, x2, y2, kind = "edge", className }: { x1: number; y1: number; x2: number; y2: number; kind?: Stroke; className?: string }) {
  const w = WIDTH[kind];
  const sx = x1 === x2 ? snap(x1, w) : null;
  const sy = y1 === y2 ? snap(y1, w) : null;
  return <line className={cls("dw-l", `dw-${kind}`, className)} x1={sx ?? x1} x2={sx ?? x2} y1={sy ?? y1} y2={sy ?? y2} />;
}

export function Path({ d, kind = "thin", className }: { d: string; kind?: Stroke; className?: string }) {
  return <path className={cls("dw-l", `dw-${kind}`, className)} d={d} />;
}
/** Midterlinje gennem punkter (10-dages snittet) */
export const CentreLine = ({ points, className }: { points: [number, number][]; className?: string }) => (points.length > 1 ? <Path d={linePath(points)} kind="centre" className={className} /> : null);

/** Tekst i en tegning. Aldrig under 12. `ink`: tal og det valgte. `dim`: mærker. */
export function Text({ x, y, size = 12, anchor = "start", tone, italic, strong, clear, className, children }: { x: number; y: number; size?: number; anchor?: "start" | "middle" | "end"; tone?: "ink" | "dim" | "alarm" | "invert"; italic?: boolean; strong?: boolean; /** Læg bunden bag teksten, så en streg ikke går igennem den */ clear?: boolean; className?: string; children: string }) {
  const s = Math.max(12, size);
  const w = [...children].length * s * 0.5;
  const left = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
  return (
    <>
      {clear && <rect className="dw-clear" x={left - 3} y={y - s * 0.62} width={w + 6} height={s * 1.24} />}
      <text className={cls("dw-t", tone && `is-${tone}`, italic && "is-it", strong && "is-b", className)} x={x} y={y} fontSize={s} textAnchor={anchor} dominantBaseline="central">
        {children}
      </text>
    </>
  );
}

export const Arrow = ({ x, y, dir, dim }: { x: number; y: number; dir: Dir; dim?: boolean }) => <polygon className={cls("dw-arrow", dim && "is-dim")} points={arrowPoints(x, y, dir)} />;

function Dim({ g, lines, size, dim, title }: { g: Dimension; lines: string[]; size: number; dim?: boolean; title?: string }) {
  return (
    <g className={cls("dw-dim", dim && "is-dim")}>
      {title && <title>{title}</title>}
      <g className="dw-dim-l">
        {g.segs.map(([x1, y1, x2, y2], i) => (
          <Line key={i} x1={x1} y1={y1} x2={x2} y2={y2} kind="thin" />
        ))}
        {g.arrows.map((a, i) => (
          <Arrow key={i} x={x(a)} y={a.y} dir={a.dir} dim={dim} />
        ))}
      </g>
      <g className="dw-dim-t">
        {lines.map((t, i) => (
          <Text key={i} x={g.text.x} y={g.text.y + (i - (lines.length - 1) / 2) * size * LEAD} size={size} anchor={g.text.anchor} tone={i || dim ? undefined : "ink"} italic clear>
            {t}
          </Text>
        ))}
      </g>
    </g>
  );
}
// Lodrette mål står på en halv pixel som deres streg
const x = (a: { x: number; dir: Dir }) => (a.dir === "up" || a.dir === "down" ? snap(a.x) : a.x);

/** Lodret mål med tallet på stregen. Første linje er det vigtigste tal: ["85,9 pips", "1 R"]. */
export function DimV({ x, y1, y2, label, size = 13, below, dim, title }: { x: number; y1: number; y2: number; label: string | string[]; size?: number; below?: boolean; dim?: boolean; title?: string }) {
  const lines = (Array.isArray(label) ? label : [label]).filter(Boolean);
  return <Dim g={dimV(x, y1, y2, lines.length, size, below)} lines={lines} size={size} dim={dim} title={title} />;
}
/** Vandret mål: "11 dage" */
export function DimH({ y, x1, x2, label, size = 13, before, dim, title }: { y: number; x1: number; x2: number; label: string; size?: number; before?: boolean; dim?: boolean; title?: string }) {
  return <Dim g={dimH(y, x1, x2, label, size, before)} lines={label ? [label] : []} size={size} dim={dim} title={title} />;
}

/** Henvisning. `box` kommer fra placeLeader. Første linje er blæk, resten er almindelig tekst. */
export function Leader({ box, lines, size = 13 }: { box: LeaderBox; lines: string[]; size?: number }) {
  const ty = box.y + size / 2;
  const edge = box.left ? box.x + box.w : box.x;
  const knee = edge + (box.left ? 14 : -14);
  return (
    <g className="dw-leader">
      <path className="dw-l dw-lead" d={`M${box.ax},${box.ay}L${knee},${snap(ty)}H${edge}`} />
      <circle className="dw-dot" cx={box.ax} cy={box.ay} r={2.5} />
      {lines.map((t, i) => (
        <Text key={i} x={box.left ? edge - 6 : edge + 6} y={ty + i * 18} size={i ? 12 : size} anchor={box.left ? "end" : "start"} tone={i ? undefined : "ink"}>
          {t}
        </Text>
      ))}
    </g>
  );
}
/** Plads til en henvisnings tekst, som placeLeader skal bruge */
export const leaderSize = (lines: string[], size = 13) => ({ w: Math.max(...lines.map((t, i) => [...t].length * (i ? 12 : size) * 0.5)) + 12, h: size + (lines.length - 1) * 18 + 4, line: size });

/** 45 graders skravering: kan tabes, eller er tabt fra toppen. Intet andet. Enten et felt eller en figur (`d`). */
export function Hatch({ x = 0, y = 0, w = 0, h = 0, d, gap = 6, soft, strong, alarm, outline }: { x?: number; y?: number; w?: number; h?: number; d?: string; gap?: number; /** Svagere: ikke din egen handel */ soft?: boolean; strong?: boolean; alarm?: boolean; outline?: boolean }) {
  const id = useId();
  const tone = alarm ? "is-alarm" : soft ? "is-soft" : strong ? "is-strong" : undefined;
  const shape = d ? { d } : null;
  const side = gap * Math.SQRT1_2;
  return (
    <g className="dw-hatch">
      <pattern id={id} width={side} height={side} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line className={cls("dw-hatch-l", tone)} x1={0.5} x2={0.5} y1={0} y2={side} />
      </pattern>
      {shape ? <path {...shape} fill={`url(#${id})`} /> : <rect x={x} y={y} width={Math.max(0, w)} height={Math.max(0, h)} fill={`url(#${id})`} />}
      {outline && (shape ? <path {...shape} className="dw-l dw-thin" /> : <rect className="dw-l dw-thin" x={snap(x)} y={snap(y)} width={Math.max(0, Math.round(w) - 1)} height={Math.max(0, Math.round(h) - 1)} />)}
    </g>
  );
}

/** Brudt kant: længden er ikke kendt (en handel uden slutdato) */
export const Break = ({ x, y1, y2, kind = "thin" }: { x: number; y1: number; y2: number; kind?: Stroke }) => <path className={`dw-l dw-${kind}`} d={breakPath(snap(x), y1, y2)} />;

/** Køb er en opadvendt trekant, salg en nedadvendt. Tegnet, ikke et skrifttegn. Bruges i HTML. */
export function Side({ side, size = 9, label = true }: { side: number; size?: number; /** false, når ordet står ved siden af */ label?: boolean }) {
  if (!side) return null;
  return (
    <svg className="side" width={size} height={size} viewBox="0 0 10 10" {...(label ? { role: "img", "aria-label": side > 0 ? "buy" : "sell" } : { "aria-hidden": true })}>
      <path d={side > 0 ? "M5 1 9.6 9H.4Z" : "M5 9 .4 1h9.2Z"} />
    </svg>
  );
}
/** Den samme trekant inde i en tegning, med midten i (x, y) */
export const SideMark = ({ x, y, side, size = 9 }: { x: number; y: number; side: number; size?: number }) => {
  const r = size / 2;
  return side ? <path className="dw-side" d={side > 0 ? `M${x},${y - r}L${x + r},${y + r}H${x - r}Z` : `M${x},${y + r}L${x + r},${y - r}H${x - r}Z`} /> : null;
};

/** Trin i dagens rækkefølge. `full` er det, der skal gøres nu. */
export function StepNumber({ n, full, children }: { n: number; full?: boolean; children?: ReactNode }) {
  return <span className={cls("step-n", full && "is-full")}>{children ?? n}</span>;
}
