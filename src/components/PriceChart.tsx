"use client";

import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import { useEffect, useRef } from "react";
import type { EngineParams } from "@/lib/config";
import type { SymSnap } from "@/lib/snapshot";
import { monoFamily, tokenColor, withAlpha } from "./charts";

interface Props {
  s: SymSnap;
  params: EngineParams;
  /** Brugerens egen åbne position i parret (fra journalen) */
  own?: { entry: number; stop: number; side: number } | null;
}


export default function PriceChart({ s, params, own }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Farver fra sidens CSS-tokens (HM-UI1 v2 på FX-terminalen). Grøn/rød kun for retning (lys, markører, køb/sælg-niveauer).
    const T = (name: string, fb: string) => tokenColor(el, name, fb);
    const cPanel = T("--panel", "#070b14");
    const cDim = T("--dim", "#7d8ba6");
    const cFaint = T("--faint", "#4a5876");
    const cLine = T("--line", "#16213a");
    const cLine2 = T("--line-2", "#24345a");
    const cWhite = T("--white", "#f4f7ff");
    const cUp = T("--up", "#22d67f");
    const cDn = T("--dn", "#ff4963");
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: cPanel },
        textColor: cDim,
        fontFamily: monoFamily(),
        fontSize: 10,
        panes: { separatorColor: cLine, separatorHoverColor: cLine2, enableResize: false },
      },
      grid: { vertLines: { color: cLine }, horzLines: { color: cLine } },
      rightPriceScale: { borderColor: cLine },
      timeScale: { borderColor: cLine, rightOffset: 5, barSpacing: 7, minBarSpacing: 2 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: cDim, width: 1, style: LineStyle.Dotted, labelBackgroundColor: cLine2 },
        horzLine: { color: cDim, width: 1, style: LineStyle.Dotted, labelBackgroundColor: cLine2 },
      },
      localization: { priceFormatter: (p: number) => p.toFixed(s.digits) },
    });

    const priceFormat = { type: "price" as const, precision: s.digits, minMove: 1 / 10 ** s.digits };
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: cUp,
      downColor: cDn,
      borderUpColor: cUp,
      borderDownColor: cDn,
      wickUpColor: cUp,
      wickDownColor: cDn,
      priceFormat,
      priceLineColor: cDim,
    });
    const ch = s.chart;
    const bars = ch.d.map((d, i) => ({ time: d as Time, open: ch.o[i], high: ch.h[i], low: ch.l[i], close: ch.c[i] }));
    if (s.live && s.live.day > ch.d[ch.d.length - 1]) {
      bars.push({ time: s.live.day as Time, open: s.live.o, high: s.live.h, low: s.live.l, close: s.live.c });
    }
    candles.setData(bars);

    const line = (color: string, vals: (number | null)[], width: 1 | 2 = 1) => {
      const ser = chart.addSeries(LineSeries, {
        color,
        lineWidth: width,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceFormat,
      });
      ser.setData(
        ch.d.flatMap((d, i) => (vals[i] === null ? [] : [{ time: d as Time, value: vals[i] as number }])),
      );
      return ser;
    };
    line(cFaint, ch.m10);
    line(cDim, ch.m5);

    // Niveauer
    const lvl = (price: number | null | undefined, color: string, title: string, style: LineStyle) => {
      if (price === null || price === undefined || !Number.isFinite(price)) return;
      candles.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title });
    };
    if (own) {
      lvl(own.entry, cWhite, "DIN ENTRY", LineStyle.Solid);
      lvl(own.stop, cWhite, "DIT STOP", LineStyle.Solid);
    }
    if (s.pos !== 0) {
      if (!own) lvl(s.stop, cWhite, "STOP", LineStyle.Solid);
      lvl(s.exitTrig, cWhite, s.pos > 0 ? "EXIT >" : "EXIT <", LineStyle.Dashed);
    } else if (s.score !== null) {
      if (s.score > params.regimeThr) lvl(s.longTrig, cUp, "KØB <", LineStyle.Dashed);
      if (s.score < -params.regimeThr) lvl(s.shortTrig, cDn, "SÆLG >", LineStyle.Dashed);
    }

    // Signalmarkører
    const markers: SeriesMarker<Time>[] = ch.mk.map(([i, sig]) =>
      sig === 1
        ? { time: ch.d[i] as Time, position: "belowBar", color: cUp, shape: "arrowUp", text: "KØB" }
        : sig === -1
          ? { time: ch.d[i] as Time, position: "aboveBar", color: cDn, shape: "arrowDown", text: "SÆLG" }
          : { time: ch.d[i] as Time, position: sig === 2 ? "aboveBar" : "belowBar", color: cWhite, shape: "circle", text: "LUK" },
    );
    createSeriesMarkers(candles, markers);

    // Underpanel: pullback-z farvet efter regime
    const zSer = chart.addSeries(
      HistogramSeries,
      { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: "price", precision: 2, minMove: 0.01 } },
      1,
    );
    zSer.setData(
      ch.d.flatMap((d, i) => {
        const z = ch.z[i];
        if (z === null) return [];
        const reg = ch.reg[i];
        const color =
          reg !== null && reg > params.regimeThr
            ? withAlpha(cUp, 0.75)
            : reg !== null && reg < -params.regimeThr
              ? withAlpha(cDn, 0.75)
              : withAlpha(cFaint, 0.6);
        return [{ time: d as Time, value: z, color }];
      }),
    );
    zSer.createPriceLine({ price: params.zIn, color: cFaint, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: "" });
    zSer.createPriceLine({ price: -params.zIn, color: cFaint, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: "" });
    const panes = chart.panes();
    if (panes.length > 1) {
      panes[0].setStretchFactor(4);
      panes[1].setStretchFactor(1);
    }

    const n = bars.length;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 120), to: n + 4 });

    return () => chart.remove();
  }, [s, params, own]);

  return <div ref={ref} style={{ position: "absolute", inset: 0 }} />;
}
