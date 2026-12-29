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
  const dev = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Device";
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
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const post = async (url: string, method: string, body: unknown) => {
    const r = (await (await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()) as { ok: boolean; error?: string };
    if (!r.ok) throw new Error(r.error ?? "The server rejected the request");
  };

  const enable = () =>
    act(async () => {
      if (!status?.publicKey) throw new Error("Notifications are not set up on the server");
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== "granted") throw new Error("The browser is not allowed to show notifications. Allow them for this site in the browser's settings and try again.");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(status.publicKey) }));
      await post("/api/push", "POST", { subscription: sub.toJSON(), quiet, label: deviceLabel() });
      setEndpoint(sub.endpoint);
      await load();
      return "Notifications turned on for this device";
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
      return own ? "Notifications turned off for this device" : "The device is removed";
    });

  const test = () =>
    act(async () => {
      await post("/api/push/test", "POST", { endpoint });
      return "Test message sent. It should appear in a few seconds";
    });

  const setMode = (q: boolean) => {
    setQuiet(q);
    if (!endpoint) return;
    void act(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) throw new Error("The subscription no longer exists. Turn notifications on again");
      await post("/api/push", "POST", { subscription: sub.toJSON(), quiet: q, label: deviceLabel() });
      await load();
      return q ? "You only get a message when there is something to do" : "You get a message after every daily close";
    });
  };

  const others = (status?.subs ?? []).filter((s) => s.endpoint !== endpoint);
  const on = endpoint !== null;
  return (
    <Modal title="ALRT · notifications" wide onClose={props.onClose}>
      <div className="alrt">
        <div className="rows">
          <span className="k">This device</span>
          <span className={cls("v b", on ? "up" : "dim")}>{status === null ? "…" : on ? "On" : "Off"}</span>
          <span className="k">When</span>
          <span className="v">after the daily close, about 23:10 Copenhagen time (Mon–Fri)</span>
        </div>

        <div className="sub-h" style={{ marginTop: 10 }}>
          What the message looks like right now
        </div>
        <div className={cls("scr-msg", preview.actionable && "is-act")}>
          <b>{preview.title}</b>
          <span>{preview.body}</span>
        </div>

        {!props.live || (status && !status.configured) ? (
          <div className="note warn">Notifications are not set up on this server (local mode or missing keys).</div>
        ) : !ok ? (
          <div className="note warn">
            {ios
              ? "On iPhone and iPad notifications only work when the terminal is added to the Home Screen: open the site in Safari, tap Share and choose Add to Home Screen. Open the terminal from there and type ALRT again."
              : "This browser does not support notifications from websites."}
          </div>
        ) : (
          <>
            <div className="sub-h" style={{ marginTop: 10 }}>
              Which days
            </div>
            <div className="pick" role="group" aria-label="Which days">
              <button type="button" className={cls(!quiet && "on")} disabled={busy} onClick={() => setMode(false)}>
                Every day
                <small>also when there is nothing to do</small>
              </button>
              <button type="button" className={cls(quiet && "on")} disabled={busy} onClick={() => setMode(true)}>
                Actions only
                <small>order or exit</small>
              </button>
            </div>
            {perm === "denied" && (
              <div className="note warn">
                The browser blocks notifications for this site. Allow them in the browser&apos;s settings for the site (the padlock in the address bar) and try again.
              </div>
            )}
            {err && <div className="err">{err}</div>}
            <div className="modal-f" style={{ justifyContent: "flex-start" }}>
              {on ? (
                <>
                  <button type="button" className="btn pri" disabled={busy} onClick={test}>
                    Send a test message
                  </button>
                  <button type="button" className="btn danger" disabled={busy} onClick={() => endpoint && disable(endpoint, true)}>
                    Turn off
                  </button>
                </>
              ) : (
                <button type="button" className="btn pri" disabled={busy || status === null} onClick={enable}>
                  {busy ? "Working…" : "Turn on notifications"}
                </button>
              )}
            </div>
            {ios && <div className="note">On iPhone: first add the terminal to the Home Screen (Share → Add to Home Screen), and open it from there.</div>}
          </>
        )}

        {others.length > 0 && (
          <>
            <div className="sub-h" style={{ marginTop: 12 }}>
              Other devices with notifications
            </div>
            {others.map((s) => (
              <div key={s.endpoint} className="alrt-dev">
                <span className="white">{s.label ?? "Device"}</span>
                <span className="dim">{s.quiet ? "actions only" : "every day"}</span>
                <button type="button" className="btn sm danger" disabled={busy} onClick={() => disable(s.endpoint, false)}>
                  Remove
                </button>
              </div>
            ))}
          </>
        )}

        <div className="note">
          The message is sent the first time the prices for a new day are final. It is encrypted to your browser, so the service that delivers it (Google, Apple or Mozilla) cannot read it. Nothing is sent until you turn it on here yourself.
        </div>
      </div>
    </Modal>
  );
}
