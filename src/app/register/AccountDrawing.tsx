"use client";

// Kontoen, som den er tastet: gulvet, balancen og målet på én skala.
import { scale } from "@/lib/drawing";
import { usd } from "@/lib/format";
import { DimV, Drawing, Hatch, Line, Text } from "@/components/drawing";

export function AccountDrawing({ size, balance, floor, target }: { size: number; balance: number; floor: number; /** null = intet mål */ target: number | null }) {
  return (
    <Drawing className="rg-d" label={`Balance ${usd(balance, 0)}, floor ${usd(floor, 0)}${target === null ? ", no target" : `, target ${usd(target, 0)}`}`}>
      {({ w, h }) => {
        const hi = Math.max(size, balance, target ?? 0);
        const Y = scale(floor - (hi - floor) * 0.12, hi + (hi - floor) * 0.12, h - 24, 24);
        const [x0, x1] = [14, w - 118];
        const dx = x0 + (x1 - x0) * 0.62;
        const lines = [
          { v: floor, name: "Floor", kind: "trade" as const },
          { v: balance, name: "Balance", kind: "trade" as const },
          ...(target === null ? [] : [{ v: target, name: "Target", kind: "dash" as const }]),
          ...(Math.abs(Y(size) - Y(balance)) > 34 ? [{ v: size, name: "Start", kind: "centre" as const }] : []),
        ];
        return (
          <>
            <Hatch x={x0} y={Y(balance)} w={x1 - x0} h={Y(floor) - Y(balance)} soft />
            {lines.map((l) => (
              <g key={l.name}>
                <Line x1={x0} x2={x1} y1={Y(l.v)} y2={Y(l.v)} kind={l.kind} className={l.kind === "dash" ? "is-ink" : undefined} />
                <Text x={x1 + 10} y={Y(l.v) - 8}>{l.name}</Text>
                <Text x={x1 + 10} y={Y(l.v) + 8} size={13} tone="ink">{usd(l.v, 0)}</Text>
              </g>
            ))}
            <DimV x={dx} y1={Y(balance)} y2={Y(floor)} label={[usd(balance - floor, 0), "can be lost"]} />
            {target !== null && target > balance && <DimV x={dx} y1={Y(target)} y2={Y(balance)} label={`${usd(target - balance, 0)} to target`} />}
          </>
        );
      }}
    </Drawing>
  );
}
