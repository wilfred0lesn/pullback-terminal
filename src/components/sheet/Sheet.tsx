"use client";

// Arket, som alle sider ligger på: kanten, indholdet, kommandolinjen og tegningshovedet. Tasterne er de samme alle steder.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { dialogOpen } from "@/lib/dialog";
import { cls } from "@/lib/format";
import { fnGroup, FUNCTIONS } from "@/lib/functions";
import { MORE_KEY, SHEETS, sheetCommand, sheetOf, sheetSuggest } from "@/lib/sheets";
import { linkable, PAGES, VIEWS } from "@/lib/views";
import { CommandPalette, type PaletteItem } from "../CommandPalette";
import { codeText } from "../storedText";
import { useTypeToCommand } from "../useTypeToCommand";
import { CommandBar } from "./CommandBar";
import { HeadRow } from "./HeadRow";
import { forget, remember, useMemory } from "./memory";
import { SheetList } from "./SheetList";
import { Parts, TitleBlock } from "./TitleBlock";
import type { BlockInfo, Msg, Prices, SheetProps } from "./types";

const isSheetKey = (k: string) => /^[1-6/?[\]]$/.test(k);

/** Uden for Terminal er alt i søgningen en adresse */
const LINKS: PaletteItem[] = [
  ...PAGES.map((p) => ({ run: p.href, code: p.name, name: p.desc, group: "Page" })),
  ...VIEWS.map(([id, name, desc]) => ({ run: `/?v=${id}`, code: name, name: desc, group: "Terminal" })),
  ...FUNCTIONS.filter((f) => linkable(f.code)).map((f) => ({ run: `/?fn=${f.code}`, code: codeText(f.code), name: f.name, desc: f.desc, group: fnGroup(f.group) })),
];

/** Kursernes alder på sider, der ikke selv henter dem */
function usePrices(skip: boolean, known: Prices | undefined): Prices | undefined {
  const [got, setGot] = useState<Prices>();
  useEffect(() => {
    if (skip) return;
    let dead = false;
    fetch("/api/state", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { ok: boolean; asof: number | null; refreshing: boolean; lastError: string | null } | null) => {
        if (!dead && s?.ok && s.asof) setGot({ asof: s.asof, refreshing: s.refreshing, state: s.lastError ? "bad" : "ok", text: s.lastError });
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [skip]);
  return useMemo(() => (got ? { ...known, ...got, asof: Math.max(got.asof ?? 0, known?.asof ?? 0) } : known), [got, known]);
}

export function Sheet(p: SheetProps) {
  const { page, view = null, ws = 0, kind = "lang", onGo, keys = true, commands } = p;
  const router = useRouter();
  const mem = useMemory();
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLElement>(null);
  const cmd = useRef<HTMLInputElement>(null);
  const [list, setList] = useState(false);
  const [palette, setPalette] = useState(false);
  const [note, setNote] = useState<Msg | null>(null);
  const terminal = page === "fx";
  const prices = usePrices(terminal, mem.prices);

  const say = useCallback((text: string, warn = false) => {
    setNote({ text, warn });
    window.setTimeout(() => setNote((m) => (m?.text === text ? null : m)), 6000);
  }, []);
  const go = useCallback(
    (href: string) => {
      if (!onGo?.(href)) router.push(href);
    },
    [onGo, router],
  );
  const help = p.onHelp ?? (() => go("/?fn=HELP"));

  const logout = useCallback(async () => {
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    forget();
    router.replace("/login");
  }, [router]);
  const refresh = useCallback(async () => {
    const r = (await fetch("/api/refresh", { method: "POST" })
      .then((x) => x.json())
      .catch(() => null)) as { started?: boolean; reason?: string; error?: string } | null;
    say(r?.started ? "Loading prices. It takes about a minute." : (r?.reason ?? r?.error ?? "No connection"), !r);
  }, [say]);

  // Siden selv først, så de fælles kommandoer. Kender ingen den, svarer siden.
  const accepts = (raw: string) => !!commands?.accepts(raw) || (!terminal && !!sheetCommand(raw));
  const run = (raw: string) => {
    if (!raw.trim()) return;
    if (commands && (terminal || commands.accepts(raw))) return commands.run(raw);
    const c = sheetCommand(raw);
    if (!c) return commands ? commands.run(raw) : say(`Unknown command: ${raw.trim()}. Type HELP for all functions.`, true);
    if ("go" in c) return go(c.go);
    if ("note" in c) return say(c.note, true);
    void (c.act === "logout" ? logout() : refresh());
  };
  const suggest = (raw: string) => {
    const own = commands?.suggest?.(raw) ?? [];
    return terminal ? own : [...own, ...sheetSuggest(raw).map((s) => ({ ...s, code: codeText(s.code) })).filter((s) => !own.some((o) => o.code === s.code))].slice(0, 8);
  };

  useTypeToCommand(cmd, isSheetKey, keys);
  // Tasterne læser altid den nyeste udgave af siden
  const live = useRef({ go, help, keys });
  useEffect(() => {
    live.current = { go, help, keys };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !root.current?.checkVisibility()) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        // En åben dialog beholder tastaturet. Søgningen selv lukkes med den samme genvej.
        if (dialogOpen() && !root.current.querySelector(".pal")) return;
        e.preventDefault();
        return setPalette((v) => !v);
      }
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest?.("input, textarea, select, [contenteditable=true]") || dialogOpen()) return;
      if (e.key === "/") {
        e.preventDefault();
        return cmd.current?.focus();
      }
      if (!live.current.keys) return;
      const s = SHEETS.find((x) => x.key === e.key);
      if (s) live.current.go(s.href);
      else if (e.key === MORE_KEY) setList(true);
      else if (e.key === "?") live.current.help();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Så piletaster, mellemrum og Page Down ruller arket med det samme
  const at = `${view}${ws}`;
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    el.scrollTop = 0;
    if (kind === "lang" && (!document.activeElement || document.activeElement === document.body)) el.focus({ preventScroll: true });
  }, [at, kind]);

  const b = p.block;
  useEffect(() => {
    if (terminal && b) remember({ scale: b.scale, pair: b.scale?.sym, accounts: b.accounts, activeId: b.activeId, prices: b.prices });
  }, [terminal, b]);
  const info: BlockInfo = {
    accounts: mem.accounts,
    activeId: mem.activeId,
    onAccount: (id) => {
      // Samme cookie, som Terminal selv sætter: kontoen er valgt, når man kommer dertil
      try {
        document.cookie = `qs_acct=${encodeURIComponent(id)}; path=/; max-age=31536000; samesite=lax`;
      } catch {
        // cookies er låst: valget gælder kun, til siden hentes igen
      }
      remember({ activeId: id });
    },
    prices,
    onRefresh: () => void refresh(),
    ...b,
    onLogout: () => void logout(),
  };

  const parts = terminal ? view : null;
  const head: ReactNode = kind === "lang" && p.title && <HeadRow title={p.title} sub={p.sub} tag={p.tag} tabs={p.tabs ?? (terminal && view !== "marked" ? <Parts view={view} ws={ws} go={onGo} /> : null)} facts={p.facts} controls={p.controls} />;

  return (
    <div ref={root} className={cls("sheet", `sheet-${kind}`, p.className)}>
      {head}
      {kind === "lang" ? (
        <main ref={body} className="sheet-b" tabIndex={-1}>
          {p.children}
        </main>
      ) : (
        <main ref={body} className={cls("sheet-d", !p.right && "is-free")} tabIndex={-1}>
          {p.right ? (
            <>
              <div className="sheet-l">{p.children}</div>
              <div className="sheet-r">{p.right}</div>
            </>
          ) : (
            p.children
          )}
        </main>
      )}
      <CommandBar inputRef={cmd} run={run} accepts={accepts} suggest={suggest} placeholder={commands?.placeholder} msg={note ?? p.msg} hints={p.hints} onHelp={help} />
      <TitleBlock kind={kind} sheet={sheetOf(page, view)} view={parts} ws={ws} info={info} waiting={p.waiting} onWatch={p.onWatch} onMore={() => setList(true)} moreOpen={list} go={onGo} />
      {list && <SheetList page={page} view={view} ws={ws} go={onGo} onHelp={help} onClose={() => setList(false)} />}
      {palette && (
        // Tastetryk i søgningen må ikke nå sidens egne genveje
        <div onKeyDown={(e) => !(e.metaKey || e.ctrlKey) && e.stopPropagation()}>
          <CommandPalette items={p.palette?.items ?? LINKS} onRun={p.palette?.run ?? go} onClose={() => setPalette(false)} />
        </div>
      )}
    </div>
  );
}
