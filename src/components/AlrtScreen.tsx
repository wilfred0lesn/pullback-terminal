"use client";

// ALRT: notifikation på denne enhed, når en ny handelsdag er lukket (web push via en lille service worker).

import { useEffect, useMemo, useState } from "react";
import { composeAlert } from "@/lib/alerts";
import { cls } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import type { Account, TradeRow } from "@/lib/store";
import { Modal } from "./modals";

interface Status {
  configured: boolean;
  publicKey: string | null;
  subs: { endpoint: string; quiet: boolean; label: string | null }[];
}

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const raw = window.atob((base64Url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Kort navn på enheden til listen (gemmes kun i terminalens egen database). */
function deviceLabel(): string {
  const ua = navigator.userAgent;
  const dev = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Enhed";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "browser";
  return `${dev} · ${br}`;
}

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export function AlrtScreen(props: { snap: Snapshot; accounts: Account[]; trades: TradeRow[]; live: boolean; onFlash: (msg: string) => void; onClose: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [perm, setPerm] = useState<string>("default");
  const [ok, setOk] = useState(true);
  const [ios, setIos] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const preview = useMemo(() => composeAlert(props.snap, props.accounts, props.trades), [props.snap, props.accounts, props.trades]);

  const load = async () => {
    const st = (await (await fetch("/api/push", { cache: "no-store" })).json()) as Status & { ok: boolean };
    setStatus(st);
    return st;
  };

  useEffect(() => {
    let dead = false;
    (async () => {
      const can = supported();
      const standalone = window.matchMedia("(display-mode: standalone)").matches;
      const st = await load().catch(() => null);
      let ep: string | null = null;
      if (can) {
        const reg = await navigator.serviceWorker.getRegistration("/");
        ep = (await reg?.pushManager.getSubscription())?.endpoint ?? null;
      }
      if (dead) return;
      setOk(can);
      setIos(/iPhone|iPad|iPod/.test(navigator.userAgent) && !standalone);
      setPerm(can ? Notification.permission : "unsupported");
      // Abonnementet tæller kun, hvis serveren også kender det
      const known = st?.subs.find((s) => s.endpoint === ep);
      setEndpoint(known ? ep : null);
      if (known) setQuiet(known.quiet);
    })();
    return () => {
      dead = true;
    };
  }, []);

  const act = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setErr(null);
    try {
      const done = await fn();
      if (done) props.onFlash(done);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Noget gik galt");
    } finally {
      setBusy(false);
    }
  };

  const post = async (url: string, method: string, body: unknown) => {
    const r = (await (await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()) as { ok: boolean; error?: string };
    if (!r.ok) throw new Error(r.error ?? "Serveren afviste forespørgslen");
  };

  const enable = () =>
    act(async () => {
      if (!status?.publicKey) throw new Error("Notifikationer er ikke sat op på serveren");
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== "granted") throw new Error("Browseren har ikke fået lov til at vise notifikationer. Tillad dem for denne side i browserens indstillinger, og prøv igen.");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(status.publicKey) }));
      await post("/api/push", "POST", { subscription: sub.toJSON(), quiet, label: deviceLabel() });
      setEndpoint(sub.endpoint);
      await load();
      return "Notifikationer slået til på denne enhed";
    });

  const disable = (ep: string, own: boolean) =>
    act(async () => {
      if (own) {
        const reg = await navigator.serviceWorker.getRegistration("/");
        await (await reg?.pushManager.getSubscription())?.unsubscribe();
        setEndpoint(null);
      }
      await post("/api/push", "DELETE", { endpoint: ep });
      await load();
      return own ? "Notifikationer slået fra på denne enhed" : "Enheden er fjernet";
    });

  const test = () =>
    act(async () => {
      await post("/api/push/test", "POST", { endpoint });
      return "Prøvebesked sendt — den bør dukke op om få sekunder";
    });

  const setMode = (q: boolean) => {
    setQuiet(q);
    if (!endpoint) return;
    void act(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) throw new Error("Abonnementet findes ikke længere — slå notifikationer til igen");
      await post("/api/push", "POST", { subscription: sub.toJSON(), quiet: q, label: deviceLabel() });
      await load();
      return q ? "Du får kun besked, når der er noget at gøre" : "Du får besked efter hver daglig close";
    });
  };

  const others = (status?.subs ?? []).filter((s) => s.endpoint !== endpoint);
  const on = endpoint !== null;
  return (
    <Modal title="ALRT · NOTIFIKATIONER" wide onClose={props.onClose}>
      <div className="alrt">
        <div className="rows">
          <span className="k">Denne enhed</span>
          <span className={cls("v b", on ? "up" : "dim")}>{status === null ? "…" : on ? "SLÅET TIL" : "SLÅET FRA"}</span>
          <span className="k">Hvornår</span>
          <span className="v">efter daglig close, ca. 23:10 dansk tid (man–fre)</span>
        </div>

        <div className="sub-h" style={{ marginTop: 10 }}>
          SÅDAN SER BESKEDEN UD LIGE NU
        </div>
        <div className={cls("alrt-preview", preview.actionable && "act")}>
          <b>{preview.title}</b>
          <span>{preview.body}</span>
        </div>

        {!props.live || (status && !status.configured) ? (
          <div className="note warn">Notifikationer er ikke sat op på denne server (lokal tilstand eller manglende nøgler).</div>
        ) : !ok ? (
          <div className="note warn">
            {ios
              ? "På iPhone og iPad virker notifikationer kun, når terminalen er føjet til hjemmeskærmen: åbn siden i Safari, tryk på Del og vælg Føj til hjemmeskærm. Åbn terminalen derfra, og skriv ALRT igen."
              : "Denne browser understøtter ikke notifikationer fra websider."}
          </div>
        ) : (
          <>
            <div className="sub-h" style={{ marginTop: 10 }}>
              HVILKE DAGE
            </div>
            <div className="pick" role="group" aria-label="Hvilke dage">
              <button type="button" className={cls(!quiet && "on")} disabled={busy} onClick={() => setMode(false)}>
                HVER DAG
                <small>også når der intet er at gøre</small>
              </button>
              <button type="button" className={cls(quiet && "on")} disabled={busy} onClick={() => setMode(true)}>
                KUN HANDLINGER
                <small>ordre eller exit</small>
              </button>
            </div>
            {perm === "denied" && (
              <div className="note warn">
                Browseren blokerer notifikationer for denne side. Tillad dem i browserens indstillinger for siden (hængelåsen i adresselinjen), og
                prøv igen.
              </div>
            )}
            {err && <div className="err">{err}</div>}
            <div className="modal-f" style={{ justifyContent: "flex-start" }}>
              {on ? (
                <>
                  <button type="button" className="btn pri" disabled={busy} onClick={test}>
                    SEND PRØVEBESKED
                  </button>
                  <button type="button" className="btn danger" disabled={busy} onClick={() => endpoint && disable(endpoint, true)}>
                    SLÅ FRA
                  </button>
                </>
              ) : (
                <button type="button" className="btn pri" disabled={busy || status === null} onClick={enable}>
                  {busy ? "ARBEJDER…" : "SLÅ NOTIFIKATIONER TIL"}
                </button>
              )}
            </div>
            {ios && <div className="note">På iPhone: føj først terminalen til hjemmeskærmen (Del → Føj til hjemmeskærm), og åbn den derfra.</div>}
          </>
        )}

        {others.length > 0 && (
          <>
            <div className="sub-h" style={{ marginTop: 12 }}>
              ANDRE ENHEDER MED NOTIFIKATIONER
            </div>
            {others.map((s) => (
              <div key={s.endpoint} className="alrt-dev">
                <span className="white">{s.label ?? "Enhed"}</span>
                <span className="dim">{s.quiet ? "kun handlinger" : "hver dag"}</span>
                <button type="button" className="btn sm danger" disabled={busy} onClick={() => disable(s.endpoint, false)}>
                  FJERN
                </button>
              </div>
            ))}
          </>
        )}

        <div className="note">
          Beskeden sendes, første gang kurserne for en ny dag er endelige. Den krypteres til din browser, så tjenesten der leverer den (Google,
          Apple eller Mozilla) kan ikke læse indholdet. Intet sendes, før du selv slår det til her.
        </div>
      </div>
    </Modal>
  );
}
