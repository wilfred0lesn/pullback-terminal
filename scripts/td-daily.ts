// Runde 4: Twelve Data dagsbars (interval=1day, ≈20:00 UTC-grænse) for alle 28 par, i to adskilte halvdele.
//   IN-SAMPLE: 2012-01-01 … 2026-11-13 → .data/td-daily/insample/   (npx tsx scripts/fetch-td-insample.ts)
//   HOLD-OUT:  2001-01-01 … 2011-12-31 → .data/holdout-pre2012/     (npx tsx scripts/fetch-holdout-pre2012.ts)
// Hold-out må KUN hentes, når research/protocol-round4.json er forseglet og head-master har givet go.
//
// Regler, der håndhæves her:
//  - Hård datogrænse SPLIT = 2012-01-01: ingen in-sample-bar før, ingen hold-out-bar på eller efter. Brud = fejl,
//    filen skrives ikke. Datoerne er hårdkodede; der laves aldrig kald med kun outputsize.
//  - Svar med ≥ 5000 bars afvises (kan være afkortet).
//  - Højst 7 kald/minut, stop ved 429, aldrig i cron-vinduet 21:00–03:30 UTC, creditloft pr. kørsel.
//  - Før første kald: dagens forbrug (api_usage) + forventet cron-forbrug resten af UTC-døgnet skal efterlade ≥ 150 credits.
//  - Der udskrives ALDRIG priser: kun antal bars, første/sidste dato, huller og weekendbars.
// Filerne bruges ikke af appen; bars*.json røres ikke.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { FRESH_SYMBOLS, HOLDOUT_SYMBOLS, LIVE_SYMBOLS, SYMBOLS } from "../src/lib/config";

const ROOT = join(import.meta.dirname, "..");
export const SPLIT = "2012-01-01";

type Mode = "insample" | "holdout";
interface Range {
  /** Første dato i filen (= start_date i kaldet) */
  start: string;
  /** Sidste dato, der gemmes */
  last: string;
  /** end_date i kaldet. Dagen efter `last` for in-sample, så sidste dag kommer med, uanset om end_date er inklusiv. */
  reqEnd: string;
  dir: string;
}
const RANGES: Record<Mode, Range> = {
  insample: { start: "2012-01-01", last: "2026-11-13", reqEnd: "2026-11-14", dir: join(ROOT, ".data", "td-daily", "insample") },
  // 2011-12-31 er en lørdag: sidste handelsdag (30/12) kommer med i begge fortolkninger af end_date
  holdout: { start: "2001-01-01", last: "2011-12-31", reqEnd: "2011-12-31", dir: join(ROOT, ".data", "holdout-pre2012") },
};
// Grænsen er hårdkodet ét sted og kontrolleres, før noget hentes
if (RANGES.insample.start !== SPLIT || !(RANGES.holdout.last < SPLIT) || !(RANGES.holdout.reqEnd < SPLIT))
  throw new Error("Datogrænsen er brudt i konfigurationen");

const PER_MIN = 7;
const MAX_CREDITS = 28;
const MIN_HEADROOM = 150;
const MAX_BARS = 5000;

function loadEnv() {
  const p = join(ROOT, ".env.local");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Creditlog for runde 4 (Quants krav D): én post pr. kørsel/kaldhold, aldrig priser */
const LOG = join(ROOT, "research", "round4-data-log.json");
function logCredits(entry: Record<string, unknown>) {
  const prev = existsSync(LOG) ? (JSON.parse(readFileSync(LOG, "utf8")) as unknown[]) : [];
  writeFileSync(LOG, JSON.stringify([...prev, { at: new Date().toISOString(), ...entry }], null, 2));
}

/** Cron-vinduet: ingen kald mellem 21:00 og 03:30 UTC */
function inCronWindow(d = new Date()): boolean {
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= 21 * 60 || m < 3 * 60 + 30;
}

/** Forventet Twelve Data-forbrug fra cron-jobs resten af dette UTC-døgn (ud fra vercel.json) */
export function cronCreditsRestOfDay(now = new Date()): { credits: number; slots: string[] } {
  const crons = (JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] }).crons;
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const dow = now.getUTCDay();
  let credits = 0;
  const slots: string[] = [];
  for (const c of crons) {
    const [mi, hr, , , dw] = c.schedule.split(" ");
    const at = Number(hr) * 60 + Number(mi);
    const [a, b] =
      dw === "*"
        ? [0, 6]
        : dw
            .split("-")
            .map(Number)
            .concat(dw.includes("-") ? [] : [Number(dw)]);
    if (at <= nowMin || dow < a || dow > b) continue;
    // aktier-*: højst 4 hold à 8 = 32 credits; FX: 1 credit pr. levende par
    const cost = c.path.includes("slot=aktier") ? 32 : LIVE_SYMBOLS.length;
    credits += cost;
    slots.push(`${hr.padStart(2, "0")}:${mi.padStart(2, "0")} ${c.path.split("slot=")[1]} (${cost})`);
  }
  return { credits, slots };
}

/** Hverdage uden bar (lørdag/søndag tælles ikke). Kun datoer. */
function weekdayGaps(days: string[]): number {
  if (!days.length) return 0;
  const have = new Set(days);
  let gaps = 0;
  for (let t = Date.parse(days[0] + "T00:00:00Z"); t <= Date.parse(days[days.length - 1] + "T00:00:00Z"); t += 86400000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && !have.has(new Date(t).toISOString().slice(0, 10))) gaps++;
  }
  return gaps;
}

interface ManifestEntry {
  n: number;
  first: string | null;
  last: string | null;
  weekdayGaps: number;
  weekendBars: number;
  droppedInvalid: number;
  droppedAfterLast: number;
  sha256: string;
}

/** Hård kontrol af datogrænsen for én halvdel (kun datoer) */
function assertSplit(mode: Mode, first: string | null, last: string | null, sym: string) {
  if (!first || !last) return;
  if (mode === "insample" && first < SPLIT) throw new Error(`${sym}: in-sample har dato før ${SPLIT} (${first})`);
  if (mode === "holdout" && last >= SPLIT) throw new Error(`${sym}: hold-out har dato på/efter ${SPLIT} (${last})`);
}

export async function run(mode: Mode) {
  loadEnv();
  const R = RANGES[mode];
  const key = process.env.TWELVEDATA_API_KEY;
  if (!key) throw new Error("TWELVEDATA_API_KEY mangler i .env.local");
  if (inCronWindow()) throw new Error("Cron-vindue (21:00–03:30 UTC): kør igen senere");
  mkdirSync(R.dir, { recursive: true });
  const mfPath = join(R.dir, "manifest.json");
  const manifest = (existsSync(mfPath) ? JSON.parse(readFileSync(mfPath, "utf8")) : {}) as Record<string, ManifestEntry | Record<string, unknown>>;
  const saveManifest = () => writeFileSync(mfPath, JSON.stringify(manifest, null, 2));

  const all = [...SYMBOLS, ...HOLDOUT_SYMBOLS, ...FRESH_SYMBOLS];
  const todo = all.filter((s) => !existsSync(join(R.dir, `${s.sym}.json`)));
  console.log(`${mode}: ${R.start} … ${R.last} (end_date=${R.reqEnd}), ${todo.length} af ${all.length} par mangler`);

  let inMinute = 0;
  let minuteStart = Date.now();
  const throttle = async () => {
    if (inMinute >= PER_MIN) {
      const wait = 62_000 - (Date.now() - minuteStart);
      if (wait > 0) await sleep(wait);
      inMinute = 0;
      minuteStart = Date.now();
    }
    inMinute++;
  };

  let usageCredits = 0;
  let credits = 0;
  const failed: string[] = [];
  const fetched: string[] = [];
  try {
    if (todo.length) {
      // Dagens forbrug på tværs af hele nøglen (terminal + scripts)
      await throttle();
      const u = await fetch(`https://api.twelvedata.com/api_usage?apikey=${key}`, { signal: AbortSignal.timeout(20_000) });
      usageCredits = 1;
      const usage = (await u.json().catch(() => ({}))) as {
        daily_usage?: number;
        plan_daily_limit?: number;
        current_usage?: number;
        plan_limit?: number;
        code?: number;
        message?: string;
      };
      if (typeof usage.daily_usage !== "number" || typeof usage.plan_daily_limit !== "number") {
        throw new Error(`api_usage gav intet forbrug (${usage.code ?? u.status} ${String(usage.message ?? "").slice(0, 80)}): stopper`);
      }
      const cron = cronCreditsRestOfDay();
      const need = Math.min(todo.length, MAX_CREDITS);
      const headroom = usage.plan_daily_limit - usage.daily_usage - cron.credits - need;
      console.log(`Forbrug i dag: ${usage.daily_usage}/${usage.plan_daily_limit}; minut: ${usage.current_usage ?? "?"}/${usage.plan_limit ?? "?"}`);
      console.log(`Cron resten af UTC-døgnet: ${cron.credits} (${cron.slots.join(", ") || "ingen"}); denne kørsel: ${need}`);
      console.log(`Luft til terminalen efter kørsel og cron: ${headroom} (krav ≥ ${MIN_HEADROOM})`);
      if (headroom < MIN_HEADROOM) throw new Error("For lidt luft: stopper uden at hente");
    }

    for (const s of all) {
      const file = join(R.dir, `${s.sym}.json`);
      if (existsSync(file)) {
        const m = manifest[s.sym] as ManifestEntry | undefined;
        if (!m) throw new Error(`${s.sym}: filen findes, men mangler i manifest.json`);
        assertSplit(mode, m.first, m.last, s.sym);
        console.log(`${s.sym}: findes (springes over)`);
        continue;
      }
      if (credits >= MAX_CREDITS) throw new Error(`Creditloft (${MAX_CREDITS}) nået`);
      if (inCronWindow()) throw new Error("Cron-vinduet er begyndt: stopper");
      await throttle();
      const url = new URL("https://api.twelvedata.com/time_series");
      for (const [k, v] of Object.entries({
        symbol: s.td,
        interval: "1day",
        start_date: R.start,
        end_date: R.reqEnd,
        timezone: "UTC",
        outputsize: String(MAX_BARS),
        order: "ASC",
        apikey: key,
      })) {
        url.searchParams.set(k, v);
      }
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      credits++;
      const body = (await res.json().catch(() => ({}))) as {
        status?: string;
        code?: number;
        message?: string;
        values?: { datetime: string; open: string; high: string; low: string; close: string }[];
      };
      if (body.status !== "ok" || !Array.isArray(body.values)) {
        // Fejlbeskeden kan indeholde symbolnavnet, aldrig priser
        console.log(`${s.sym}: FEJL ${body.code ?? res.status} ${String(body.message ?? "").slice(0, 120)}`);
        if (body.code === 429 || res.status === 429) throw new Error("Minutloftet ramt: stopper (genkør senere, færdige par springes over)");
        failed.push(s.sym);
        continue;
      }
      if (body.values.length >= MAX_BARS) {
        console.log(`${s.sym}: FEJL ${body.values.length} bars = loftet; svaret kan være afkortet (gemmes ikke)`);
        failed.push(s.sym);
        continue;
      }
      const dates = body.values.map((v) => String(v.datetime).slice(0, 10));
      // Hård grænse: data på den forkerte side af SPLIT må aldrig gemmes
      if (dates.some((d) => d < R.start || (mode === "holdout" && d >= SPLIT))) {
        console.log(`${s.sym}: FEJL svaret indeholder datoer uden for ${R.start} … ${mode === "holdout" ? "før " + SPLIT : R.last} (gemmes ikke)`);
        failed.push(s.sym);
        continue;
      }
      let droppedInvalid = 0;
      let droppedAfterLast = 0;
      const bars: { d: string; o: number; h: number; l: number; c: number }[] = [];
      for (const v of body.values) {
        const d = String(v.datetime).slice(0, 10);
        if (d > R.last) {
          droppedAfterLast++;
          continue;
        }
        const b = { d, o: Number(v.open), h: Number(v.high), l: Number(v.low), c: Number(v.close) };
        if (![b.o, b.h, b.l, b.c].every((x) => Number.isFinite(x) && x > 0)) {
          droppedInvalid++;
          continue;
        }
        bars.push(b);
      }
      const days = bars.map((b) => b.d);
      assertSplit(mode, days[0] ?? null, days.at(-1) ?? null, s.sym);
      const text = JSON.stringify({
        sym: s.sym,
        source: "twelvedata time_series interval=1day timezone=UTC (dagsgrænse ≈ 20:00 UTC, ikke NY-close)",
        half: mode,
        start: R.start,
        last: R.last,
        fetchedAt: new Date().toISOString(),
        bars,
      });
      writeFileSync(file, text);
      const weekend = days.filter((d) => [0, 6].includes(new Date(d + "T00:00:00Z").getUTCDay())).length;
      const gaps = weekdayGaps(days);
      manifest[s.sym] = {
        n: bars.length,
        first: days[0] ?? null,
        last: days.at(-1) ?? null,
        weekdayGaps: gaps,
        weekendBars: weekend,
        droppedInvalid,
        droppedAfterLast,
        sha256: createHash("sha256").update(text).digest("hex"),
      };
      saveManifest();
      fetched.push(s.sym);
      console.log(
        `${s.sym}: ${bars.length} bars, ${days[0] ?? "-"} → ${days.at(-1) ?? "-"}, hverdagshuller ${gaps}, weekendbars ${weekend}${droppedInvalid ? `, ugyldige ${droppedInvalid}` : ""}`,
      );
    }
    manifest._meta = {
      half: mode,
      split: SPLIT,
      start: R.start,
      last: R.last,
      request: `time_series interval=1day timezone=UTC start_date=${R.start} end_date=${R.reqEnd} outputsize=${MAX_BARS} order=ASC`,
      note: "Twelve Datas dagsbar har fast UTC-grænse (≈20:00 UTC), ikke NY-close 17:00 New York som bars*.json. Bruges ikke af appen.",
      updatedAt: new Date().toISOString(),
    };
    saveManifest();
    // Slutkontrol over hele mappen (kun manifestets datoer)
    for (const s of all) {
      const m = manifest[s.sym] as ManifestEntry | undefined;
      if (m) assertSplit(mode, m.first, m.last, s.sym);
    }
    console.log(
      `Færdig: ${credits} credits til data + ${usageCredits} til api_usage${failed.length ? `; fejlede: ${failed.join(", ")}` : ""}. Datogrænse ${SPLIT}: OK`,
    );
  } finally {
    if (credits + usageCredits > 0) {
      logCredits({
        by: "backend",
        script: `scripts/td-daily.ts (${mode})`,
        endpoint: "time_series 1day + api_usage",
        credits: credits + usageCredits,
        dataCalls: credits,
        usageCalls: usageCredits,
        fetched,
        failed,
      });
    }
  }
}

export function cli(mode: Mode) {
  run(mode).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
