"use client";

// Lab: 3D-overfladen i stregtegning på et canvas (ingen biblioteker). Hver række er en streg på bundfarven, lysere jo højere
// værdien er. Drej, flyt og zoom med træk, rul eller knib. "Ovenfra" viser den som varmekort.
// Ingen animation: hvert skift tegnes én gang, så "reduceret bevægelse" er overholdt af sig selv.
// Tastatur, når overfladen har fokus: piletaster drejer, +/− zoomer, 0 nulstiller, F skifter flad.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cls } from "@/lib/format";
import {
  backWalls,
  buildItems,
  DEFAULT_CAM,
  surfaceRgb,
  fitView,
  FLAT_CAM,
  H,
  panCam,
  pick,
  project,
  rgb,
  rotateCam,
  wx,
  wz,
  zoomCam,
  type BuildOpts,
  type Cam,
  type Grid,
  type P2,
} from "./project";

export interface Surface3DProps extends BuildOpts {
  title: string;
  grid: Grid;
  xLabels: string[];
  yLabels: string[];
  /** Fulde navne til værktøjstippet (ellers yLabels) */
  yNames?: string[];
  /** Hvilke kolonne-/rækkeindeks der får tal på akserne */
  xTicks: number[];
  yTicks: number[];
  zTicks: { v: number; label: string }[];
  xName: string;
  yName: string;
  zName: string;
  valueText: (v: number) => string;
  ariaLabel: string;
  /** Klik på et punkt (fx vælg strøm) */
  onPick?: (i: number, j: number) => void;
  /** Musen over et punkt (null = væk) */
  onHover?: (cell: { i: number; j: number } | null) => void;
  persp?: boolean;
  onPersp?: (on: boolean) => void;
  /** Slå nulplanet til og fra. Uden den har fladen intet nulplan. */
  onPlane?: (on: boolean) => void;
  fileName: string;
}

type Mode = "rotate" | "pan" | "zoom";

// Arkets bund og blæk
const C = {
  bg: "#060606",
  line: "rgba(255,255,255,0.10)",
  edge: "rgba(255,255,255,0.34)",
  text: "#969696",
  white: "#f4f4f4",
};

export function Surface3D(props: Surface3DProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [cam, setCam] = useState<Cam>(DEFAULT_CAM);
  const [flat, setFlat] = useState(false);
  const [mode, setMode] = useState<Mode>("rotate");
  const [hover, setHover] = useState<{ i: number; j: number; x: number; y: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const verts = useRef<{ p: P2; i: number; j: number }[]>([]);
  const drag = useRef<{ x: number; y: number; moved: number; pointers: Map<number, { x: number; y: number }>; pinch: number | null } | null>(null);
  const persp = props.persp;
  const view: Cam = useMemo(
    () => (flat ? { ...FLAT_CAM, zoom: cam.zoom, panX: cam.panX, panY: cam.panY } : { ...cam, persp: persp ?? cam.persp }),
    [flat, cam, persp],
  );

  // Størrelse: fuld bredde, højde efter bredden
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      setSize({ w, h: Math.round(Math.min(560, Math.max(300, w * 0.6))) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const draw = useCallback(() => {
    const cv = canvas.current;
    const { w, h } = size;
    if (!cv || w < 50) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = w * dpr;
    cv.height = h * dpr;
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.bg;
    g.fillRect(0, 0, w, h);
    g.font = `12px ${getComputedStyle(cv).fontFamily}`;
    const plotW = w - 54; // plads til farveskalaen
    const grid = props.grid;
    const nx = grid.z[0]?.length ?? 0;
    const ny = grid.z.length;
    const fit = fitView(view, plotW, h);
    const P = (x: number, y: number, z: number) => project(x, y, z, view, plotW, h, fit);
    const flatLike = view.pitch > 1.45;
    const zLo = -H / 2;
    const zHi = H / 2;
    const line = (a: P2, b: P2, color = C.line, width = 1) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
    };
    const { xWall, yWall } = backWalls(view);
    const xFront = -xWall;
    const yFront = -yWall;
    // Vægge og gulv med gitter (bagved alt andet)
    if (!flatLike) {
      for (const i of props.xTicks) {
        const x = wx(i, nx);
        line(P(x, -0.5, zLo), P(x, 0.5, zLo));
        line(P(x, yWall, zLo), P(x, yWall, zHi));
      }
      for (const j of props.yTicks) {
        const y = wx(j, ny);
        line(P(-0.5, y, zLo), P(0.5, y, zLo));
        line(P(xWall, y, zLo), P(xWall, y, zHi));
      }
      for (const t of props.zTicks) {
        const z = wz(t.v, grid);
        line(P(xWall, -0.5, z), P(xWall, 0.5, z));
        line(P(-0.5, yWall, z), P(0.5, yWall, z));
      }
      line(P(xWall, yWall, zLo), P(xWall, yWall, zHi), C.edge);
      line(P(-0.5, yFront, zLo), P(0.5, yFront, zLo), C.edge);
      line(P(xFront, -0.5, zLo), P(xFront, 0.5, zLo), C.edge);
    }
    // Overflade, plan, linjer og punkter bagfra og frem
    const items = buildItems(grid, view, plotW, h, props);
    const cross = new Set(props.xTicks);
    // Punkter tegnes til sidst, så fladen aldrig dækker dem
    items.sort((a, b) => Number(a.kind === "point" && !!a.label) - Number(b.kind === "point" && !!b.label));
    for (const it of items) {
      if (it.kind === "quad" && it.i !== undefined && !flatLike) {
        // Bunden dækker det, der ligger bagved. Så tegnes rækkens streg, og en tværstreg for hvert mærke på aksen.
        g.fillStyle = C.bg;
        g.beginPath();
        it.pts.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.closePath();
        g.fill();
        line(it.pts[0], it.pts[1], it.fill);
        line(it.pts[3], it.pts[2], it.fill);
        if (cross.has(it.i)) line(it.pts[0], it.pts[3], it.fill, 0.5);
      } else if (it.kind === "quad") {
        g.fillStyle = it.i === undefined ? "transparent" : it.fill;
        g.strokeStyle = it.stroke;
        g.lineWidth = 0.5;
        g.beginPath();
        it.pts.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.closePath();
        g.fill();
        g.stroke();
      } else if (it.kind === "line") {
        // Mørk kant under linjen, så hvide/grå markeringer kan ses på både lyse og mørke dele af fladen
        line(it.pts[0], it.pts[1], C.bg, 4);
        line(it.pts[0], it.pts[1], it.color, 2);
      } else {
        g.fillStyle = it.color;
        g.strokeStyle = C.bg;
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(it.p.x, it.p.y, 5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        if (it.label) {
          g.fillStyle = C.bg;
          g.fillRect(it.p.x + 7, it.p.y - 24, g.measureText(it.label).width + 8, 17);
          g.fillStyle = C.white;
          g.fillText(it.label, it.p.x + 11, it.p.y - 11);
        }
      }
    }
    // Aksetal (tynd automatisk ud, så tal aldrig ligger oven i hinanden, fx på en smal skærm)
    g.fillStyle = C.text;
    const placed: { x: number; y: number }[] = [];
    const label = (text: string, x: number, y: number, align: CanvasTextAlign, gap: number) => {
      const wTxt = g.measureText(text).width;
      const cx = align === "center" ? x : align === "right" ? x - wTxt / 2 : x + wTxt / 2;
      if (placed.some((q) => Math.abs(q.x - cx) < (wTxt + gap) / 2 + 4 && Math.abs(q.y - y) < 13)) return;
      placed.push({ x: cx, y });
      g.textAlign = align;
      g.fillText(text, x, y);
    };
    if (flatLike) {
      for (const i of props.xTicks) {
        const p = P(wx(i, nx), 0.5, 0);
        label(props.xLabels[i] ?? "", p.x, p.y + 14, "center", 8);
      }
      for (const j of props.yTicks) {
        const p = P(-0.5, wx(j, ny), 0);
        label(props.yLabels[j] ?? "", p.x - 6, p.y + 4, "right", 0);
      }
    } else {
      for (const i of props.xTicks) {
        const p = P(wx(i, nx), yFront * 1.08, zLo);
        label(props.xLabels[i] ?? "", p.x, p.y + 10, "center", 8);
      }
      for (const j of props.yTicks) {
        const p = P(xFront * 1.1, wx(j, ny), zLo);
        label(props.yLabels[j] ?? "", p.x, p.y + 4, p.x < plotW / 2 ? "right" : "left", 0);
      }
    }
    // Aksenavne og titel
    g.textAlign = "left";
    g.fillStyle = C.text;
    g.fillText(`${props.xName} →   ${props.yName} ↗   ${props.zName} ↑`, 8, 28);
    g.fillStyle = C.white;
    g.fillText(props.title, 8, 14);
    // Skalaen: værdien og den tone, stregen har
    const bx = w - 22;
    const top = 30;
    const bot = h - 34;
    for (let y = top; y <= bot; y++) {
      const v = grid.hi - ((y - top) / (bot - top)) * (grid.hi - grid.lo);
      g.fillStyle = rgb(surfaceRgb(props.tone(v), props.ramp));
      g.fillRect(bx, y, 10, 1);
    }
    g.strokeStyle = C.edge;
    g.strokeRect(bx - 0.5, top - 0.5, 11, bot - top + 1);
    g.textAlign = "right";
    g.fillStyle = C.text;
    for (const t of props.zTicks) {
      const y = top + ((grid.hi - t.v) / (grid.hi - grid.lo || 1)) * (bot - top);
      if (y >= top - 1 && y <= bot + 1) g.fillText(t.label, bx - 3, y + 3);
    }
    // Gitterpunkter til aflæsning med musen
    const vs: { p: P2; i: number; j: number }[] = [];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const v = grid.z[j][i];
        if (v !== null) vs.push({ p: P(wx(i, nx), wx(j, ny), wz(v, grid)), i, j });
      }
    verts.current = vs;
  }, [size, view, props]);

  useEffect(() => {
    const id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, [draw]);

  const copy = useCallback(async (): Promise<string> => {
    const cv = canvas.current;
    if (!cv) return "The surface is not drawn yet.";
    const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/png"));
    if (!blob) return "The image could not be made.";
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        return "The image is copied.";
      }
    } catch {
      // falder tilbage til download
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = props.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    return "The image is saved as PNG.";
  }, [props.fileName]);

  const flash = (t: string) => {
    setNote(t);
    window.setTimeout(() => setNote(null), 2500);
  };

  // Rul = zoom (ikke-passiv, så siden ikke ruller samtidig)
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setCam((c) => zoomCam(c, Math.exp(-e.deltaY * 0.0015)));
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    return () => cv.removeEventListener("wheel", onWheel);
  }, []);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    const d = drag.current ?? { x: p.x, y: p.y, moved: 0, pointers: new Map(), pinch: null };
    d.pointers.set(e.pointerId, p);
    d.x = p.x;
    d.y = p.y;
    if (d.pointers.size === 2) {
      const [a, b] = [...d.pointers.values()];
      d.pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
    drag.current = d;
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = local(e);
    const d = drag.current;
    if (!d) {
      const hit = pick(verts.current, p.x, p.y);
      setHover(hit ? { ...hit, x: p.x, y: p.y } : null);
      props.onHover?.(hit);
      return;
    }
    d.pointers.set(e.pointerId, p);
    if (d.pointers.size === 2 && d.pinch) {
      const [a, b] = [...d.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      setCam((c) => zoomCam(c, dist / d.pinch!));
      d.pinch = dist;
      d.moved += 10;
      return;
    }
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    d.x = p.x;
    d.y = p.y;
    d.moved += Math.abs(dx) + Math.abs(dy);
    const m: Mode = e.shiftKey ? "pan" : mode;
    if (m === "pan" || flat) setCam((c) => panCam(c, dx, dy));
    else if (m === "zoom") setCam((c) => zoomCam(c, Math.exp(-dy * 0.01)));
    else setCam((c) => rotateCam(c, dx, dy));
  };

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    d.pointers.delete(e.pointerId);
    if (d.pointers.size === 0) {
      if (d.moved < 4 && props.onPick) {
        const p = local(e);
        const hit = pick(verts.current, p.x, p.y);
        if (hit) props.onPick(hit.i, hit.j);
      }
      drag.current = null;
    } else d.pinch = null;
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = 12;
    const k = e.key;
    if (k === "ArrowLeft") setCam((c) => rotateCam(c, -step, 0));
    else if (k === "ArrowRight") setCam((c) => rotateCam(c, step, 0));
    else if (k === "ArrowUp") setCam((c) => rotateCam(c, 0, -step));
    else if (k === "ArrowDown") setCam((c) => rotateCam(c, 0, step));
    else if (k === "+" || k === "=") setCam((c) => zoomCam(c, 1.15));
    else if (k === "-") setCam((c) => zoomCam(c, 1 / 1.15));
    else if (k === "0") reset();
    else if (k === "f" || k === "F") setFlat((f) => !f);
    else return;
    e.preventDefault();
  };

  const reset = () => {
    setCam({ ...DEFAULT_CAM, persp: cam.persp });
    setFlat(false);
  };

  const hv = hover ? props.grid.z[hover.j]?.[hover.i] : null;

  return (
    <div className="lb-s3">
      <div className="scr-bar" role="toolbar" aria-label="View of the surface">
        <div className="seg" role="group" aria-label="Drag with the mouse">
          {(
            [
              ["rotate", "Rotate"],
              ["pan", "Move"],
              ["zoom", "Zoom"],
            ] as const
          ).map(([m, t]) => (
            <button key={m} aria-pressed={mode === m && !flat} onClick={() => (setMode(m), setFlat(false))}>
              {t}
            </button>
          ))}
          <button aria-pressed={flat} onClick={() => setFlat((f) => !f)} title="Heat map seen straight from above (F)">
            From above
          </button>
        </div>
        {props.onPersp && (
          <label className="lb-check">
            <input type="checkbox" checked={!!persp} onChange={(e) => props.onPersp?.(e.target.checked)} />
            Perspective
          </label>
        )}
        {props.onPlane && (
          <label className="lb-check">
            <input type="checkbox" checked={props.plane != null} onChange={(e) => props.onPlane?.(e.target.checked)} />
            Zero plane
          </label>
        )}
        <span className="sp" />
        <button className="btn sm" onClick={reset} title="Reset the camera (0)">
          Reset
        </button>
        <button className="btn sm" onClick={() => void copy().then(flash)}>
          Copy image
        </button>
      </div>
      <div ref={wrap} className="lb-s3-w" style={{ height: size.h || 300 }}>
        <canvas
          ref={canvas}
          className={cls("lb-cv", mode === "pan" || flat ? "pan" : "rot")}
          style={{ width: size.w, height: size.h }}
          tabIndex={0}
          role="img"
          aria-label={`${props.ariaLabel}. Arrow keys rotate, plus and minus zoom, F switches to the flat view, 0 resets.`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={() => {
            if (!drag.current) {
              setHover(null);
              props.onHover?.(null);
            }
          }}
          onKeyDown={onKey}
        />
        {hover && hv !== null && hv !== undefined && (
          <div className="lb-tip" style={{ left: Math.min(hover.x + 12, Math.max(0, size.w - 220)), top: Math.max(0, hover.y - 46) }} role="status">
            <b>{(props.yNames ?? props.yLabels)[hover.j]}</b>
            <span>
              {props.xLabels[hover.i]}: {props.valueText(hv)}
            </span>
          </div>
        )}
        {note && (
          <div className="lb-s3-n" role="status">
            {note}
          </div>
        )}
      </div>
    </div>
  );
}
