// Nyhedsoverskrifter (TOP) fra offentlige RSS-feeds. Kun overskrift, tidspunkt og link til kilden vises.
// Feeds er eksterne data og behandles som utroværdige: tekst renses, og links accepteres kun til kildens eget domæne.

import { CURRENCIES } from "../config";

export interface NewsSource {
  /** Kort mærke i listen */
  id: string;
  name: string;
  url: string;
  /** Domæner et link fra denne kilde må pege på */
  hosts: string[];
}

export const NEWS_SOURCES: NewsSource[] = [
  { id: "BBG", name: "Bloomberg Markets", url: "https://feeds.bloomberg.com/markets/news.rss", hosts: ["bloomberg.com"] },
  { id: "BBG", name: "Bloomberg Economics", url: "https://feeds.bloomberg.com/economics/news.rss", hosts: ["bloomberg.com"] },
  { id: "FXL", name: "investingLive (ForexLive)", url: "https://investinglive.com/feed/news", hosts: ["investinglive.com", "forexlive.com"] },
  { id: "FXS", name: "FXStreet", url: "https://www.fxstreet.com/rss/news", hosts: ["fxstreet.com"] },
  { id: "CNBC", name: "CNBC Economy", url: "https://www.cnbc.com/id/20910258/device/rss/rss.html", hosts: ["cnbc.com"] },
  { id: "FED", name: "Federal Reserve", url: "https://www.federalreserve.gov/feeds/press_all.xml", hosts: ["federalreserve.gov"] },
  { id: "ECB", name: "ECB", url: "https://www.ecb.europa.eu/rss/press.html", hosts: ["ecb.europa.eu", "europa.eu"] },
];

export const NEWS_IDS = [...new Set(NEWS_SOURCES.map((s) => s.id))];
/** Overskrifter hentes højst så ofte fra kilderne, uanset hvor mange bokse der er åbne */
export const NEWS_TTL_MS = 3 * 60 * 1000;

export interface NewsItem {
  /** Udgivelsestidspunkt i ms (UTC) */
  t: number;
  src: string;
  title: string;
  url: string;
  /** Valutaer overskriften handler om (se tagCurrencies) */
  ccy: string[];
}

export interface NewsData {
  asof: number;
  items: NewsItem[];
  /** Kilder der ikke svarede ved seneste hentning */
  failed: string[];
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };

/** Et HTML-tag starter med et bogstav; "GDP < 2 %" er ikke et tag */
const TAG = /<\/?[a-zA-Z][^>]*>/g;

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(TAG, " ")
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, h: string) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d{1,7});/g, (_, d: string) => safeChar(Number(d)))
    .replace(/&([a-z]{2,6});/gi, (m, n: string) => ENT[n.toLowerCase()] ?? m)
    // Tags der var skrevet som &lt;b&gt; dukker først op efter afkodningen
    .replace(TAG, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const safeChar = (code: number) => (code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : " ");

const tag = (block: string, name: string): string => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
};

/** Valutaer en overskrift handler om, ud fra valutakoder, kaldenavne, lande og centralbanker. */
const CCY_WORDS: Record<string, RegExp[]> = {
  USD: [/\b(USD|dollar|greenback|Fed|FOMC|Powell|Warsh|Treasur(y|ies)|payrolls|NFP|America(n)?)\b/i, /\b(US|U\.S\.)(?=\W|$)/],
  EUR: [/\b(EUR|euro|eurozone|ECB|Lagarde|Bund|German(y)?|France|French|Ital(y|ian)|Europe(an)?)\b/i],
  GBP: [/\b(GBP|pound|sterling|BoE|Bank of England|Bailey|gilts?|Britain|British)\b/i, /\bUK\b/],
  JPY: [/\b(JPY|yen|BoJ|Bank of Japan|Ueda|JGB|Japan(ese)?)\b/i],
  AUD: [/\b(AUD|aussie|RBA|Australia(n)?)\b/i],
  NZD: [/\b(NZD|kiwi|RBNZ|New Zealand)\b/i],
  CAD: [/\b(CAD|loonie|BoC|Bank of Canada|Canada|Canadian)\b/i],
  CHF: [/\b(CHF|franc|SNB|Swiss|Switzerland)\b/i],
};
export function tagCurrencies(title: string): string[] {
  return CURRENCIES.filter((c) => CCY_WORDS[c].some((re) => re.test(title)) || new RegExp(`\\b[A-Z]{3}/?${c}\\b|\\b${c}/?[A-Z]{3}\\b`).test(title));
}

/** Læs ét RSS-dokument. Rækker uden gyldig overskrift, tid eller link til kildens domæne droppes. */
export function parseRss(xml: string, src: NewsSource, nowMs: number): NewsItem[] {
  const out: NewsItem[] = [];
  const blocks = xml.slice(0, 2_000_000).match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  for (const b of blocks.slice(0, 80)) {
    const title = decode(tag(b, "title")).slice(0, 220);
    const link = decode(tag(b, "link")) || decode(tag(b, "guid"));
    const when = decode(tag(b, "pubDate")) || decode(tag(b, "dc:date"));
    const t = Date.parse(when);
    if (title.length < 8 || !Number.isFinite(t)) continue;
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" || !src.hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) continue;
    // Et tidsstempel ude i fremtiden (forkert ur hos kilden) sættes til nu, så det ikke klistrer sig fast øverst
    out.push({ t: Math.min(t, nowMs), src: src.id, title, url: url.href.slice(0, 500), ccy: tagCurrencies(title) });
  }
  return out;
}

/** Saml kilderne: nyeste først, uden dubletter (samme link eller samme overskrift). */
export function mergeNews(lists: NewsItem[][], max = 120): NewsItem[] {
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const it of lists.flat().sort((a, b) => b.t - a.t)) {
    const key = it.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seen.has(it.url) || seen.has(key)) continue;
    seen.add(it.url);
    seen.add(key);
    out.push(it);
    if (out.length >= max) break;
  }
  return out;
}

export async function fetchNews(nowMs = Date.now()): Promise<NewsData> {
  const res = await Promise.allSettled(
    NEWS_SOURCES.map(async (s) => {
      const r = await fetch(s.url, { cache: "no-store", headers: { accept: "application/rss+xml, application/xml, text/xml", "user-agent": "rss-reader/1.0" }, signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return parseRss(await r.text(), s, nowMs);
    }),
  );
  const lists: NewsItem[][] = [];
  const failed: string[] = [];
  res.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value.length) lists.push(r.value);
    else failed.push(NEWS_SOURCES[i].name);
  });
  return { asof: nowMs, items: mergeNews(lists), failed };
}

// ── Live-TV (TV): officielle YouTube-livekanaler ───────────────────────────
export interface TvChannel {
  id: string;
  name: string;
  /** YouTube-kanalens id (UC…) */
  channel: string;
}

export const TV_CHANNELS: TvChannel[] = [
  { id: "bbg", name: "Bloomberg TV", channel: "UCIALMKvObZNtJ6AmdCLP7Lg" },
  { id: "sky", name: "Sky News", channel: "UCoMdktPbSTixAyNGwb-UYkQ" },
  { id: "dw", name: "DW News", channel: "UCknLrEdhRCp1aegoMqRaCZg" },
  { id: "f24", name: "France 24", channel: "UCQfwfsi5VrQ8yKZ-UWmAEFg" },
  { id: "aje", name: "Al Jazeera", channel: "UCNye-wNBqNL5ZzHSJj3l8Bg" },
  { id: "euro", name: "Euronews", channel: "UCSrZ3UV4jOidv8ppoVuvW9Q" },
];

/**
 * Adressen til afspilleren. Der indsættes aldrig en fri URL i siden: kun et kanal-id fra listen
 * eller et video-id udtrukket af et YouTube-link (11 tegn).
 */
export function tvEmbedUrl(input: string): string | null {
  const known = TV_CHANNELS.find((c) => c.id === input);
  const params = "autoplay=1&mute=1&playsinline=1&rel=0";
  if (known) return `https://www.youtube-nocookie.com/embed/live_stream?channel=${known.channel}&${params}`;
  const s = input.trim();
  if (/^UC[A-Za-z0-9_-]{22}$/.test(s)) return `https://www.youtube-nocookie.com/embed/live_stream?channel=${s}&${params}`;
  let id: string | null = /^[A-Za-z0-9_-]{11}$/.test(s) ? s : null;
  if (!id) {
    try {
      const u = new URL(s);
      const host = u.hostname.replace(/^www\.|^m\./, "");
      if (host === "youtu.be") id = u.pathname.slice(1, 12);
      else if (host === "youtube.com" || host === "youtube-nocookie.com") id = u.searchParams.get("v") ?? u.pathname.match(/^\/(?:live|embed|shorts)\/([A-Za-z0-9_-]{11})/)?.[1] ?? null;
    } catch {
      id = null;
    }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?${params}` : null;
}
