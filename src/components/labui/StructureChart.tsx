"use client";

// Candlestick med strukturlag (zoner, BOS/CHOCH, pullback-niveau) oven på det eksisterende lightweight-charts.
// Strukturen er kun visning og indgår ikke i C1.

import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IPrimitivePaneRenderer,
  type ISeriesPrimitive,
  type SeriesAttachedParameter,
  type Time,
} from "lightweight-charts";
import { useEffect, useMemo, useRef } from "react";
import { monoFamily, tokenColor, withAlpha } from "@/components/charts";
import { structure, type PairView, type Structure } from "@/lib/labui/model";

class StructureLayer implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  constructor(
    private st: Structure,
    private days: string[],
    private font: string,
    private ink: string,
    private grey: string,
  ) {}
  attached(p: SeriesAttachedParameter<Time>) {
    this.host = p;
  }
  detached() {
    this.host = null;
  }
  private draw(target: Parameters<IPrimitivePaneRenderer["draw"]>[0], zones: boolean) {
    const h = this.host;
    if (!h) return;
    const X = (i: number) => h.chart.timeScale().timeToCoordinate(this.days[i] as Time);
    const Y = (p: number) => h.series.priceToCoordinate(p);
    target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
      c.font = `10px ${this.font}`;
      if (zones) {
        for (const z of this.st.zones) {
          const [x, a, b] = [X(z.from), Y(z.top), Y(z.bottom)];
          if (a === null || b === null) continue;
          const x0 = Math.max(0, x ?? 0);
          c.fillStyle = withAlpha(this.grey, 0.2);
          c.fillRect(x0, a, mediaSize.width - x0, Math.max(2, b - a));
          c.fillStyle = withAlpha(this.ink, 0.6);
          c.fillText(z.kind === "demand" ? "DEMAND" : "SUPPLY", x0 + 4, z.kind === "demand" ? b + 11 : a - 4);
        }
        return;
      }
      for (const l of this.st.lines) {
        const [x0, x1, y] = [X(l.from), X(l.to), Y(l.price)];
        if (x0 === null || x1 === null || y === null) continue;
        c.strokeStyle = withAlpha(this.ink, 0.85);
        c.lineWidth = 1;
        c.setLineDash(l.kind === "CHOCH" ? [3, 3] : []);
        c.beginPath();
        c.moveTo(x0, Math.round(y) + 0.5);
        c.lineTo(x1, Math.round(y) + 0.5);
        c.stroke();
        c.setLineDash([]);
        c.fillStyle = this.ink;
        c.fillText(l.kind, x0, l.dir > 0 ? y - 4 : y + 12);
      }
    });
  }
  paneViews() {
    return [
      { zOrder: () => "bottom" as const, renderer: () => ({ draw: (t: Parameters<IPrimitivePaneRenderer["draw"]>[0]) => this.draw(t, true) }) },
      { zOrder: () => "top" as const, renderer: () => ({ draw: (t: Parameters<IPrimitivePaneRenderer["draw"]>[0]) => this.draw(t, false) }) },
    ];
  }
}

export function StructureChart({ p, regimeThr, bars = 90 }: { p: PairView; regimeThr: number; bars?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const st = useMemo(() => structure(p.s.chart), [p.s.chart]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const T = (n: string, fb: string) => tokenColor(el, n, fb);
    const [up, dn, line, dim, ink, grey] = [T("--ob-amber", "#d9944a"), T("--ob-ice", "#63b3d1"), T("--ob-line", "#1e2228"), T("--ob-mute", "#8a919c"), T("--ob-ink", "#e8eaed"), T("--ob-zone", "#9aa0a8")];
    const { s } = p;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#000000" }, textColor: dim, fontFamily: monoFamily(), fontSize: 10 },
      grid: { vertLines: { visible: false }, horzLines: { color: withAlpha(line, 0.7) } },
      rightPriceScale: { borderColor: line, scaleMargins: { top: 0.1, bottom: 0.1 } },
      timeScale: { borderColor: line, rightOffset: 4 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: dim, width: 1, style: LineStyle.Dotted, labelBackgroundColor: line },
        horzLine: { color: dim, width: 1, style: LineStyle.Dotted, labelBackgroundColor: line },
      },
      // Lodret træk med fingeren skal rulle siden, ikke diagrammet
      handleScroll: { vertTouchDrag: false, mouseWheel: false },
      handleScale: { mouseWheel: false },
      localization: { priceFormatter: (x: number) => x.toFixed(s.digits) },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: up,
      downColor: dn,
      borderVisible: false,
      wickUpColor: up,
      wickDownColor: dn,
      priceFormat: { type: "price", precision: s.digits, minMove: 1 / 10 ** s.digits },
      // Kurs-pillen på aksen: lys bund, sort tekst
      priceLineColor: ink,
      priceLineStyle: LineStyle.Dotted,
    });
    const c = s.chart;
    const data = c.d.map((d, i) => ({ time: d as Time, open: c.o[i], high: c.h[i], low: c.l[i], close: c.c[i] }));
    if (s.live && s.live.day > c.d[c.d.length - 1]) data.push({ time: s.live.day as Time, open: s.live.o, high: s.live.h, low: s.live.l, close: s.live.c });
    candles.setData(data);
    candles.attachPrimitive(new StructureLayer(st, c.d, monoFamily(), ink, grey));
    const trig = s.score === null ? null : s.score > regimeThr ? s.longTrig : s.score < -regimeThr ? s.shortTrig : null;
    if (trig !== null) candles.createPriceLine({ price: trig, color: grey, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "PULLBACK" });
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, data.length - bars), to: data.length + 3 });
    return () => chart.remove();
  }, [p, st, regimeThr, bars]);

  return <div ref={ref} className="ob-chart" role="img" aria-label={`Candlestick for ${p.s.sym} med zoner og strukturbrud`} />;
}
