// CRYPTO · TREND på serveren: det daglige job og kontoen i Supabase (snapshots-rækken "trend_paper").
import "server-only";

import { listAllPushSubs, db, must } from "../store";
import { sendPush } from "../push";
import { getJson } from "./tax-server";
import { loadMarket } from "./trend-feed";
import { closedDay, composeTrend, fresh, parseTrend, step, type TrendState } from "./trend-paper";

const ID = "trend_paper";
interface Row {
  asof: string;
  state: TrendState;
}

async function load(): Promise<Row | null> {
  const row = must(await db().from("snapshots").select("asof,payload").eq("id", ID).maybeSingle(), "trend") as { asof: string; payload: unknown } | null;
  if (!row) return null;
  const state = parseTrend(row.payload);
  // En ulæselig konto må aldrig blive overskrevet med en ny
  if (!state) throw new Error("the saved TREND account cannot be read");
  return { asof: row.asof, state };
}
export const getTrend = async () => (await load())?.state ?? null;

/** Gemmer kun, hvis ingen anden kørsel har gemt siden `prev` blev læst */
async function save(prev: Row | null, state: TrendState): Promise<Row> {
  const asof = new Date().toISOString();
  const t = db().from("snapshots");
  if (!prev) must(await t.insert({ id: ID, asof, payload: state }), "create trend");
  else {
    const hit = must(await t.update({ asof, payload: state }).eq("id", ID).eq("asof", prev.asof).select("id"), "save trend") as unknown[];
    if (!hit.length) throw new Error("another run saved at the same time");
  }
  return { asof, state };
}

const owners = async () => (await listAllPushSubs()).filter((s) => s.user_id === null);

/** `last`: dagens sidste forsøg. Fejler det, får ejeren besked, for så er dagen misset. */
export async function runTrend(last: boolean, now = Date.now()): Promise<{ ok: boolean; day: string; traded: number; sent: number; error?: string }> {
  const day = closedDay(now);
  try {
    let row = await load();
    if (!row || row.state.day < day) {
      const m = await loadMarket((url) => getJson(url, { headers: { "User-Agent": "trend-paper" } }), now);
      row = await save(row, step(row?.state ?? fresh(now), m.closes, m.px, now));
    }
    const msg = composeTrend(row.state);
    let sent = 0;
    if (msg) {
      sent = (await sendPush(await owners(), msg)).sent;
      if (sent > 0) await save(row, { ...row.state, pushed: row.state.day });
    }
    return { ok: true, day, traded: row.state.fills.filter((f) => f.day === day).length, sent };
  } catch (e) {
    console.error("trend", e);
    let sent = 0;
    if (last) {
      const msg = { title: "TREND did not run today (paper)", body: "Both attempts failed. The day is missed, and the next attempt is tonight.", tag: `trend-fejl-${day}`, actionable: true, url: "/crypto" };
      sent = await owners().then((s) => sendPush(s, msg)).then((r) => r.sent, () => 0);
    }
    return { ok: false, day, traded: 0, sent, error: "The TREND run failed, see the server log" };
  }
}
