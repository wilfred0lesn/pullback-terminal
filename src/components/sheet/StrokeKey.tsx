// Signaturforklaring: hvad stregerne betyder. Den samme liste i hjælpen, ved kurserne og i tegningslisten.
import { Break, DimV, Hatch, Line, SideMark } from "../drawing";

const W = 76;
const H = 34;
const M = H / 2;

const ROWS: { name: string; text: string; draw: React.ReactNode }[] = [
  { name: "Thick white line", text: "The trade, a loss limit or the chosen thing", draw: <Line x1={4} x2={W - 4} y1={M} y2={M} kind="trade" /> },
  { name: "Line with arrows", text: "A measurement. The number stands on the line", draw: <DimV x={W / 2} y1={1} y2={H - 1} label="" /> },
  { name: "Dash and dot", text: "Centre line: the 10-day average or zero", draw: <Line x1={4} x2={W - 4} y1={M} y2={M} kind="centre" /> },
  { name: "Dashed", text: "Not reached yet: signal limit, exit or target", draw: <Line x1={4} x2={W - 4} y1={M} y2={M} kind="dash" className="is-ink" /> },
  { name: "Hatching", text: "Can be lost, or has been lost from the top", draw: <Hatch x={14} y={5} w={W - 28} h={H - 10} outline /> },
  {
    name: "Broken edge",
    text: "The length is not known. The trade has no end date",
    draw: (
      <>
        <Line x1={12} x2={W - 22} y1={6} y2={6} kind="thin" />
        <Line x1={12} x2={W - 22} y1={H - 6} y2={H - 6} kind="thin" />
        <Break x={W - 22} y1={3} y2={H - 3} />
      </>
    ),
  },
  {
    name: "Dot with a line",
    text: "A fact about exactly that spot",
    draw: (
      <>
        <path className="dw-l dw-lead" d={`M18,${H - 8}L40,10.5H${W - 8}`} />
        <circle className="dw-dot" cx={18} cy={H - 8} r={2.5} />
      </>
    ),
  },
  {
    name: "Triangle",
    text: "Up is buy, down is sell",
    draw: (
      <>
        <SideMark x={26} y={M} side={1} size={11} />
        <SideMark x={50} y={M} side={-1} size={11} />
      </>
    ),
  },
  {
    name: "Candle",
    text: "Filled: the day rose. Hollow: the day fell",
    draw: (
      <>
        <path className="dw-up" d={`M26.5,3V${H - 3}`} />
        <rect className="dw-up-b" x={22} y={9} width={9} height={H - 18} />
        <path className="dw-dn" d={`M50.5,3V9M50.5,${H - 9}V${H - 3}M46.5,9.5h8V${H - 9.5}h-8Z`} />
      </>
    ),
  },
  { name: "Red", text: "A loss limit is broken, or an open trade has no stop. Only then", draw: <Line x1={4} x2={W - 4} y1={M} y2={M} kind="alarm" /> },
];

export function StrokeKey() {
  return (
    <dl className="key">
      {ROWS.map((r) => (
        <div key={r.name}>
          <dt>
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
              {r.draw}
            </svg>
            <b>{r.name}</b>
          </dt>
          <dd>{r.text}</dd>
        </div>
      ))}
    </dl>
  );
}
