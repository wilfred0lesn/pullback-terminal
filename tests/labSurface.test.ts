import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LAB_TABS, parseLabCmd, suggestLab } from "../src/components/lab/commands";
import { llrPath, mergeMarks, sealsOf } from "../src/components/lab/LabTabs";
import { LAB_MOCK } from "../src/components/lab/mock";
import { gateChecks, protocolTexts, round4Summary, STREAM_META } from "../src/components/lab/round4";
import {
  backWalls,
  buildItems,
  DEFAULT_CAM,
  divergingRgb,
  FIT_MARGIN,
  FLAT_CAM,
  H,
  niceTicks,
  panCam,
  pick,
  project,
  rotateCam,
  zoomCam,
  ZOOM_MAX,
  PITCH_MAX,
} from "../src/components/lab/surface/project";
import {
  byFamily,
  C1_EDGE,
  C1_RATE,
  c1Row,
  candidateRates,
  addMonths,
  decisionGrid,
  noStreamText,
  preSealSeries,
  sealedStreamOf,
  streamOfCandidate,
  surfaceLoadFrom,
  yearsText,
  yearsToDecision,
} from "../src/components/lab/surfaceData";
import { makeSurfaceMock, rolling12 } from "../src/components/lab/surfaceMock";
import { surfaceResponse } from "../src/lib/lab/surface";
import { waldExpectedN } from "../src/components/lab/logic";
import { parseKantCmd } from "../src/components/personal/commands";
import { parseStockCmd } from "../src/components/stocks/commands";
import { parseCommand } from "../src/lib/functions";

const json = (p: string) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));

test("3D: projektion ovenfra er et rent varmekort (x vandret, y lodret, ingen dybdeforvrængning)", () => {
  const a = project(-0.5, -0.5, 0.2, FLAT_CAM, 400, 400);
  const b = project(0.5, -0.5, -0.2, FLAT_CAM, 400, 400);
  const c = project(-0.5, 0.5, 0, FLAT_CAM, 400, 400);
  assert.ok(Math.abs(a.y - b.y) < 1e-9, "samme række ligger på samme linje uanset højde");
  assert.ok(b.x > a.x && c.y > a.y);
  // Ovenfra er højere punkter tættere på kameraet
  assert.ok(project(0, 0, 0.2, FLAT_CAM, 400, 400).depth > project(0, 0, -0.2, FLAT_CAM, 400, 400).depth);
});

test("3D: kameraet holdes inden for grænserne", () => {
  let c = DEFAULT_CAM;
  for (let k = 0; k < 50; k++) c = rotateCam(c, 0, 100);
  assert.equal(c.pitch, PITCH_MAX);
  for (let k = 0; k < 50; k++) c = zoomCam(c, 2);
  assert.equal(c.zoom, ZOOM_MAX);
  const w = backWalls(DEFAULT_CAM);
  assert.ok(Math.abs(w.xWall) === 0.5 && Math.abs(w.yWall) === 0.5);
});

test("3D: painter's algorithm sorterer bagfra og springer huller over", () => {
  const z = [
    [0, 1, null],
    [1, 2, 3],
    [2, 3, 4],
  ];
  const items = buildItems({ z, lo: 0, hi: 4 }, DEFAULT_CAM, 400, 300, { tone: (v) => v / 4 - 0.5 });
  // 4 celler, men den øverste højre mangler et hjørne
  assert.equal(items.filter((i) => i.kind === "quad").length, 3);
  for (let k = 1; k < items.length; k++) assert.ok(items[k].depth >= items[k - 1].depth);
  const withLines = buildItems({ z, lo: 0, hi: 4 }, DEFAULT_CAM, 400, 300, { tone: () => 0, rows: [{ j: 1, color: "blue" }], plane: 2, points: [{ x: 0, y: 0, v: 2, color: "x" }] });
  assert.equal(withLines.filter((i) => i.kind === "line").length, 2);
  assert.ok(withLines.some((i) => i.kind === "point"));
});

test("3D: farveskala rød → rav → grøn og pæne aksetal", () => {
  assert.deepEqual(divergingRgb(-1), [255, 73, 99]);
  assert.deepEqual(divergingRgb(0), [255, 159, 28]);
  assert.deepEqual(divergingRgb(1), [34, 214, 127]);
  assert.deepEqual(divergingRgb(9), divergingRgb(1));
  assert.deepEqual(niceTicks(-1.5, 1.5, 4), [-1.5, -1, -0.5, 0, 0.5, 1, 1.5]);
  assert.deepEqual(niceTicks(0, 3.3, 3), [0, 1, 2, 3]);
});

test("3D: musen finder det nærmeste punkt", () => {
  const pts = [
    { p: { x: 10, y: 10, depth: 0 }, i: 0, j: 0 },
    { p: { x: 50, y: 50, depth: 0 }, i: 1, j: 0 },
  ];
  assert.deepEqual(pick(pts, 48, 52), { i: 1, j: 0 });
  assert.equal(pick(pts, 200, 200), null);
});

test("Beslutningstid: Wald E[N]/rate, faldende i edge og frekvens", () => {
  const y = yearsToDecision(C1_EDGE, C1_RATE);
  const n = waldExpectedN({ mu0: 0, mu1: C1_EDGE, sigma: 0.70972, alpha: 0.1, beta: 0.1 }).h1;
  assert.ok(Math.abs(y - n / C1_RATE) < 1e-9);
  assert.ok(y > 30 && y < 60, `C1 tager årtier: ${y}`);
  assert.ok(yearsToDecision(0.1, 100) < 3);
  assert.ok(yearsToDecision(0.02, 27) > yearsToDecision(0.04, 27));
  assert.ok(yearsToDecision(0.04, 27) > yearsToDecision(0.04, 100));
  assert.equal(yearsToDecision(0, 27), Infinity);
  const g = decisionGrid(37, 37);
  assert.equal(g.edges.length, 37);
  assert.ok(Math.abs(g.edges[36] - 0.1) < 1e-12 && Math.abs(g.rates[0] - 10) < 1e-12);
  assert.equal(g.years.length, 37);
  assert.equal(yearsText(2.34), "2.3 år");
  assert.equal(yearsText(1834.4), "1 834 år");
  assert.deepEqual(candidateRates(LAB_MOCK).map((c) => c.id), ["X1-exit-sma9", "X2-testdata-stop"]);
});

test("Overflade-svar: pladsholder, fejl og rigtige data", () => {
  assert.deepEqual(surfaceLoadFrom(200, { ok: true, asOf: null, months: [], streams: [], sharpe12: [] }), { state: "none", bad: 0 });
  assert.deepEqual(surfaceLoadFrom(200, { ok: true, asOf: null, months: [], streams: [], sharpe12: [], bad: 1 }), { state: "none", bad: 1 });
  const busy = surfaceLoadFrom(429, null);
  assert.ok(busy.state === "error" && /travlt/.test(busy.error));
  assert.equal(surfaceLoadFrom(500, null).state, "error");
  const mock = makeSurfaceMock();
  const ok = surfaceLoadFrom(200, { ok: true, ...mock });
  assert.equal(ok.state, "ok");
  if (ok.state === "ok") {
    assert.equal(ok.data.streams.length, 24);
    assert.equal(ok.data.sharpe12[0].length, ok.data.months.length);
    assert.equal(ok.data.months[0], "2014-01");
  }
});

test("Overflade: C1-række, kandidat → strøm og familie-orden", () => {
  const s = [{ id: "T15", family: "F5" }, { id: "T01", family: "F0" }, { id: "CTRL", family: "F0" }, { id: "T02", family: "F1" }];
  assert.equal(c1Row(s), 2);
  assert.equal(c1Row([{ id: "T01" }]), 0);
  assert.equal(streamOfCandidate("R4-T15", s), 0);
  assert.equal(streamOfCandidate("X1-exit-sma9", s), 1);
  assert.equal(streamOfCandidate("X1-exit-sma9", [{ id: "CTRL" }]), 0);
  assert.equal(streamOfCandidate("R4-T99", s), -1);
  assert.deepEqual(byFamily(s), [1, 2, 3, 0]);
});

test("Testdata: rullende 12-mdrs Sharpe", () => {
  const r = rolling12([...Array(11).fill(1), 1.0001, 2, null, 1]);
  assert.equal(r[10], null);
  assert.ok(typeof r[11] === "number");
  assert.equal(r[13], null);
});

test("Runde 4: udtræk af de rigtige in-sample-resultater", () => {
  const raw = json("research/results-round4-insample.json");
  const s = round4Summary(raw);
  assert.ok(s);
  assert.equal(s.rows.length, 23);
  assert.equal(s.eligibleCount, raw.streams.filter((x: { eligible: boolean }) => x.eligible).length);
  assert.ok(s.c1Bar >= raw.controlC1.M.M4);
  assert.equal(s.protocolSha256, raw.protocolSha256);
  // Navne og familier for alle 23 + kontrollen
  assert.equal(STREAM_META.length, 24);
  for (const r of s.rows) assert.ok(r.label && r.family);
  const t15 = s.rows.find((r) => r.id === "T15")!;
  const g = gateChecks(t15, s);
  assert.equal(g.rw, t15.rwP < 0.05);
  assert.equal(g.dsr, t15.dsr23 >= 0.95);
  assert.equal(round4Summary(null), null);
  assert.equal(round4Summary({ streams: "x" }), null);
});

test("Protokol: reglerne i klartekst og seglene", () => {
  const t = protocolTexts(json("research/protocol-round4.json"));
  assert.ok(t.some((x) => x.key === "eligibility" && /Romano-Wolf/.test(x.text)));
  assert.ok(t.every((x) => x.file.startsWith("research/protocol-round4.json")));
  assert.deepEqual(protocolTexts(null), []);
  const s = round4Summary(json("research/results-round4-insample.json"));
  const seals = sealsOf(s, LAB_MOCK);
  assert.ok(seals.some((x) => x.file === "research/forward-candidates.json" && /X1-exit-sma9/.test(x.what)));
  assert.ok(seals.some((x) => x.file === "research/forward-monitor.json"));
  assert.equal(new Set(seals.map((x) => x.sha256)).size, seals.length);
});

test("Forløb: log-LR-sti kun med ét punkt pr. observation", () => {
  const s1 = LAB_MOCK[1];
  const p = llrPath(s1);
  assert.ok(p && p.length === s1.progress.n);
  // Sidste punkt = nuværende log-LR ud fra n og gennemsnit
  const k = (s1.rule.sprt!.mu1 - s1.rule.sprt!.mu0) / s1.rule.sprt!.sigma ** 2;
  assert.ok(Math.abs(p[p.length - 1] - s1.progress.n * k * (s1.est.mean - 0.3)) < 1e-9);
  assert.equal(llrPath({ ...s1, progress: { ...s1.progress, n: 99 } }), null);
  assert.equal(llrPath(LAB_MOCK[0]), null);
});

test("/lab: kommandoer og LAB fra alle skærme", () => {
  assert.equal(LAB_TABS.length, 6);
  assert.deepEqual(parseLabCmd("3d <GO>"), { kind: "tab", tab: "overflade" });
  assert.deepEqual(parseLabCmd("forløb"), { kind: "tab", tab: "forloeb" });
  assert.deepEqual(parseLabCmd("r4"), { kind: "tab", tab: "runde4" });
  assert.deepEqual(parseLabCmd("tidsflade"), { kind: "surface", surface: "tid" });
  assert.deepEqual(parseLabCmd("fx"), { kind: "go", href: "/" });
  assert.deepEqual(parseLabCmd("xyz"), { kind: "unknown", text: "XYZ" });
  assert.equal(parseLabCmd("  "), null);
  assert.equal(suggestLab("pro")[0]?.run, "PROTOKOL");
  assert.equal(parseCommand("skygge", []).fn?.code, "LAB");
  assert.deepEqual(parseStockCmd("LAB", () => false), { kind: "lab" });
  assert.deepEqual(parseKantCmd("lab"), { code: "LAB" });
});

test("LAB: mærker oven i hinanden samles (C1 27/år og en kandidat med 27/år)", () => {
  assert.deepEqual(mergeMarks([{ i: 6.8, label: "C1 27/år" }, { i: 1.7, label: "R4-T22" }, { i: 6.8, label: "X1-exit-sma9" }, { i: 15.2, label: "R4-T15" }]), [
    { i: 1.7, label: "R4-T22" },
    { i: 6.8, label: "C1 27/år · X1-exit-sma9" },
    { i: 15.2, label: "R4-T15" },
  ]);
});

test("LAB Forløb: strømmens Sharpe før forseglingen, afskåret ved forseglingsmåneden, CTRL som reference", () => {
  const data = {
    months: ["2026-08", "2026-09", "2026-10"],
    streams: [
      { id: "T15", family: "F5", label: "C1 vol-styret" },
      { id: "CTRL", family: "F0", label: "C1 som i dag" },
    ],
    sharpe12: [
      [0.1, 0.2, 0.3],
      [-0.1, null, 0.5],
    ],
  };
  assert.equal(sealedStreamOf("R4-T15", data.streams), 0);
  assert.equal(sealedStreamOf("X1-exit-sma9", data.streams), -1);
  assert.equal(sealedStreamOf("R4-T99", data.streams), -1);
  assert.equal(addMonths("2026-11", 2), "2027-01");
  assert.equal(addMonths("2026-01", -1), "2025-12");
  const p = preSealSeries(data, 0, "2026-11-17T09:00:00Z", 2);
  assert.ok(p);
  assert.deepEqual(p.x, ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"]);
  assert.equal(p.sealAt, 3);
  assert.deepEqual(p.stream, [0.1, 0.2, 0.3, null, null, null]);
  assert.deepEqual(p.ctrl, [-0.1, null, 0.5, null, null, null]);
  // Forsegling midt i data: måneder fra forseglingen og frem vises ikke som "før"
  const q = preSealSeries(data, 0, "2026-09-03T00:00:00Z", 1);
  assert.ok(q);
  assert.equal(q.sealAt, 1);
  assert.deepEqual(q.stream, [0.1, null, null, null]);
  assert.equal(preSealSeries(data, -1, "2026-11-17"), null);
  // Den rigtige fil: T15, T21 og T22 har en strøm; kontrollen er referencen
  const real = surfaceResponse(JSON.parse(readFileSync("research/lab-surface.json", "utf8")));
  for (const id of ["R4-T15", "R4-T21", "R4-T22"]) {
    const r = sealedStreamOf(id, real.streams);
    assert.ok(r >= 0, id);
    const s = preSealSeries(real, r, "2026-11-17T00:00:00Z");
    assert.ok(s && s.ctrl && s.stream.some((v) => v !== null), id);
  }
});

test("3D: hele boksen med aksetal er på lærredet ved zoom 1, uanset drejning og størrelse", () => {
  const m = FIT_MARGIN;
  for (const [w, h] of [[974, 560], [334, 300], [600, 360]])
    for (const persp of [true, false])
      for (let yaw = -3.2; yaw <= 3.2; yaw += 0.2)
        for (const pitch of [0.05, 0.3, DEFAULT_CAM.pitch, 1, PITCH_MAX])
          for (const x of [-0.5, 0.5])
            for (const y of [-0.5, 0.5])
              for (const [px, py, pz] of [[x, y, H / 2], [x, y, -H / 2], [x, y * 1.08, -H / 2], [x * 1.1, y, -H / 2]]) {
                const p = project(px, py, pz, { ...DEFAULT_CAM, yaw, pitch, persp }, w, h);
                assert.ok(p.x >= m.l - 1e-6 && p.x <= w - m.r + 1e-6 && p.y >= m.t - 1e-6 && p.y <= h - m.b + 1e-6, `${w}x${h} yaw ${yaw} pitch ${pitch}: ${p.x},${p.y}`);
              }
  // Zoom og panorering virker stadig oven på tilpasningen
  const a = project(0.5, 0, 0, DEFAULT_CAM, 974, 560);
  const b = project(0.5, 0, 0, panCam(DEFAULT_CAM, 10, -5), 974, 560);
  assert.ok(Math.abs(b.x - a.x - 10) < 1e-9 && Math.abs(b.y - a.y + 5) < 1e-9);
  const dist = (zoom: number) => project(0.5, 0, 0, { ...DEFAULT_CAM, zoom }, 974, 560).x - project(-0.5, 0, 0, { ...DEFAULT_CAM, zoom }, 974, 560).x;
  assert.ok(Math.abs(dist(2) - 2 * dist(1)) < 1e-9);
});

test("3D: et tal uden firkant tegnes som linjestykke (T23, når T22 mangler), et helt alene tal som punkt", () => {
  const z = [
    [1, 1, 1],
    [1, 1, null],
    [2, 2, 3],
  ];
  const items = buildItems({ z, lo: 0, hi: 4 }, DEFAULT_CAM, 400, 300, { tone: () => 0 });
  assert.equal(items.filter((i) => i.kind === "quad").length, 2);
  // Række 0 og 2 mister begge firkanten i sidste kolonne: ét linjestykke hver
  assert.equal(items.filter((i) => i.kind === "line").length, 2);
  const full = buildItems({ z: [[1, 1], [1, 1]], lo: 0, hi: 4 }, DEFAULT_CAM, 400, 300, { tone: () => 0 });
  assert.equal(full.filter((i) => i.kind !== "quad").length, 0);
  const alone = buildItems({ z: [[null, 2, null], [null, null, null]], lo: 0, hi: 4 }, DEFAULT_CAM, 400, 300, { tone: () => 0 });
  assert.deepEqual(alone.map((i) => i.kind), ["point"]);
});

test("LAB: en ukendt kandidat låner ikke C1's strøm eller forklaring (kun X1 er en ændring af C1)", () => {
  const s = [{ id: "T01" }, { id: "T03" }, { id: "CTRL" }];
  for (const id of ["R5-T03", "S1-testdata", "X10-ny", "T03"]) {
    assert.equal(streamOfCandidate(id, s), -1, id);
    assert.doesNotMatch(noStreamText(id), /ændring af C1|runde 4/, id);
  }
  assert.equal(streamOfCandidate("X1-exit-sma9", s), 0);
  assert.match(noStreamText("X1-exit-sma9"), /ændring af C1/);
});
