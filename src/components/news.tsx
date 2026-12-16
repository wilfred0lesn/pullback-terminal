"use client";

// Nyhedsbokse: TOP (overskrifter fra RSS-feeds) og TV (live-video fra officielle YouTube-kanaler).

import { useEffect, useMemo, useState } from "react";
import { NEWS_IDS, TV_CHANNELS, tvEmbedUrl, type NewsData } from "@/lib/data/news";
import { cls, day, stamp } from "@/lib/format";
import { dkDay, dkTime } from "@/lib/screens";
import { useStored } from "@/lib/useStored";
import { Panel } from "./panels";
import { useTabVisible } from "./useTabVisible";
import { politeFetch } from "@/lib/politeFetch";

const REFRESH_MS = 150 * 1000;

export function NewsPanel(props: { mine: string[]; className?: string; id?: string; fk?: string }) {
  const [news, setNews] = useState<NewsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [src, setSrc] = useState("ALLE");
  const [onlyFx, setOnlyFx] = useState(false);
  const mine = useMemo(() => new Set(props.mine), [props.mine]);

  // Henter ved start og hver gang fanen bliver synlig igen; holder pause, mens fanen er skjult
  const visible = useTabVisible();
  useEffect(() => {
    if (!visible) return;
    let dead = false;
    const ac = new AbortController();
    const load = async () => {
      try {
        // 429: serveren har travlt. Der ventes én gang (Retry-After); svarer den stadig 429, beholdes de viste
        // overskrifter, og der prøves igen ved næste interval (ingen fejl)
        const res = await politeFetch("/api/news", { cache: "no-store" }, { tries: 2, signal: ac.signal });
        if (dead || res.status === 429) return;
        const r = (await res.json()) as { ok: boolean; news?: NewsData };
        if (r.ok && r.news) {
          setNews(r.news);
          setFailed(false);
        } else setFailed(true);
      } catch {
        if (!dead) setFailed(true);
      }
    };
    void load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => {
      dead = true;
      ac.abort();
      window.clearInterval(id);
    };
  }, [visible]);

  const items = useMemo(() => (news?.items ?? []).filter((x) => (src === "ALLE" || x.src === src) && (!onlyFx || x.ccy.length > 0)), [news, src, onlyFx]);
  const today = news ? dkDay(news.asof) : "";
  return (
    <Panel
      id={props.id}
      title="NYHEDER"
      meta={news ? `${items.length} overskrifter · hentet ${stamp(news.asof).slice(-5)}` : "henter…"}
      fk={props.fk}
      className={props.className ?? "col-7"}
      bodyClass="flush newsb"
    >
      <div className="news-bar">
        <span className="seg" role="group" aria-label="Kilde">
          {["ALLE", ...NEWS_IDS].map((s) => (
            <button key={s} type="button" className={cls(src === s && "on")} aria-pressed={src === s} onClick={() => setSrc(s)}>
              {s}
            </button>
          ))}
        </span>
        <span className="seg" role="group" aria-label="Emne">
          <button type="button" className={cls(!onlyFx && "on")} aria-pressed={!onlyFx} onClick={() => setOnlyFx(false)}>
            ALT
          </button>
          <button type="button" className={cls(onlyFx && "on")} aria-pressed={onlyFx} onClick={() => setOnlyFx(true)}>
            KUN VALUTA
          </button>
        </span>
      </div>
      {!news ? (
        <div className="empty">{failed ? "Kunne ikke hente nyheder. Prøver igen om lidt." : "Henter overskrifter…"}</div>
      ) : items.length === 0 ? (
        <div className="empty">Ingen overskrifter med det filter.</div>
      ) : (
        <ul className="news">
          {items.map((x) => {
            const d = dkDay(x.t);
            const hot = x.ccy.some((c) => mine.has(c));
            return (
              <li key={x.url} className={cls(hot && "mine")}>
                <span className="ts">{d === today ? dkTime(x.t) : `${day(d).slice(0, 3)} ${dkTime(x.t)}`}</span>
                <span className={cls("src", `s-${x.src.toLowerCase()}`)}>{x.src}</span>
                <a href={x.url} target="_blank" rel="noopener noreferrer" title="Åbn hos kilden i en ny fane">
                  {x.title}
                </a>
                <span className="tags">
                  {x.ccy.map((c) => (
                    <span key={c} className={cls("ccy", mine.has(c) && "on")}>
                      {c}
                    </span>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {news && news.failed.length > 0 && <div className="note" style={{ margin: "4px 10px" }}>Svarede ikke sidst: {news.failed.join(", ")}.</div>}
    </Panel>
  );
}

export function TvPanel(props: { className?: string; id?: string; storeKey?: string }) {
  const [ch, setCh] = useStored(props.storeKey ?? "qs_tv", "bbg");
  const [playing, setPlaying] = useState(false);
  const [custom, setCustom] = useState("");
  const [bad, setBad] = useState(false);
  const known = TV_CHANNELS.find((c) => c.id === ch);
  const url = tvEmbedUrl(ch);
  const name = known?.name ?? "Egen kanal";
  const pick = (id: string) => {
    setCh(id);
    setBad(false);
  };
  const playCustom = () => {
    if (tvEmbedUrl(custom)) {
      pick(custom.trim());
      setPlaying(true);
      setCustom("");
    } else setBad(true);
  };
  return (
    <Panel id={props.id} title="LIVE-TV" meta={name} className={props.className ?? "col-5"} bodyClass="flush tv">
      <div className="news-bar">
        <span className="seg" role="group" aria-label="Kanal">
          {TV_CHANNELS.map((c) => (
            <button key={c.id} type="button" className={cls(ch === c.id && "on")} aria-pressed={ch === c.id} onClick={() => pick(c.id)}>
              {c.name.toUpperCase()}
            </button>
          ))}
        </span>
        {playing && (
          <button type="button" className="btn sm" onClick={() => setPlaying(false)}>
            ■ STOP
          </button>
        )}
      </div>
      <div className="tv-box">
        {playing && url ? (
          <iframe
            key={url}
            src={url}
            title={`${name} live`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          />
        ) : (
          <div className="tv-poster">
            <button type="button" className="btn pri" disabled={!url} onClick={() => setPlaying(true)}>
              ▶ START {name.toUpperCase()}
            </button>
            <span className="dim">Afspilles via YouTube. Der hentes intet derfra, før du trykker start. Lyden er slået fra, til du selv slår den til.</span>
          </div>
        )}
      </div>
      <form
        className="tv-custom"
        onSubmit={(e) => {
          e.preventDefault();
          playCustom();
        }}
      >
        <input
          className="inp"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            setBad(false);
          }}
          placeholder="Anden udsendelse: indsæt et YouTube-link"
          aria-label="YouTube-link"
          spellCheck={false}
        />
        <button type="submit" className="btn sm" disabled={!custom.trim()}>
          VIS
        </button>
      </form>
      {bad && <div className="err" style={{ margin: "0 10px 6px" }}>Det ligner ikke et YouTube-link.</div>}
    </Panel>
  );
}
