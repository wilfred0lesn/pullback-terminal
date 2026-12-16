import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { fetchNews, NEWS_TTL_MS, type NewsData } from "@/lib/data/news";
import { createMemo } from "@/lib/equity/memo";
import { limitKey, limits } from "@/lib/rateLimit";
import { tooMany } from "@/lib/tooMany";
import { getNews, hasDb, saveNews } from "@/lib/store";

/** Lokal tilstand uden database: cache i processen */
let memory: NewsData | null = null;

/**
 * Single-flight + 15 s: samtidige forespørgsler deler ét opslag, og kun ét af dem kalder kilderne,
 * når cachen er for gammel (ellers kunne N åbne faner give N kald til hver RSS-kilde).
 */
const newsMemo = createMemo(4);
const NEWS_MEMO_TTL = 15_000;

async function loadNews(): Promise<NewsData | null> {
  const now = Date.now();
  const db = hasDb();
  let news = db ? await getNews().catch(() => null) : memory;
  if (!news || now - news.asof > NEWS_TTL_MS) {
    const fresh = await fetchNews(now).catch(() => null);
    // Svarede ingen kilder, beholdes de gamle overskrifter
    if (fresh && fresh.items.length) {
      news = fresh;
      if (db) await saveNews(fresh).catch(() => {});
      else memory = fresh;
    }
  }
  return news;
}

/** Seneste overskrifter. Kilderne kaldes højst hvert 3. minut; ellers svares der fra cachen. */
export async function GET() {
  const me = await getSession();
  if (!me) return NextResponse.json({ ok: false }, { status: 401 });
  const lim = limits.news.take(limitKey(me.uid));
  if (!lim.ok) return tooMany(lim.retryAfter);
  const news = await newsMemo.get("news", NEWS_MEMO_TTL, loadNews);
  return NextResponse.json({ ok: true, news: news ?? { asof: Date.now(), items: [], failed: [] } }, { headers: { "Cache-Control": "no-store" } });
}
