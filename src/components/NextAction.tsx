"use client";

// "NÆSTE HANDLING": overblikket øverst på FX-terminalen. Viser kun det, motoren og derive() allerede har beregnet —
// ingen statistik eller beslutninger regnes her. Formålet er, at man på få sekunder kan se, hvad man skal gøre nu.
import type { AccountSettings } from "@/lib/config";
import type { Derived, OpenPosition, WatchItem } from "@/lib/derive";
import { clock, cls, countdown, day, lots, px, signedUsd, stamp, tone, usd } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import type { SessionClock, ExecWindow } from "@/lib/time";
import type { DashboardV1, Section } from "./dashboardContract";
import { BandBar, DotColumn, HatchBar, ParticleSphere, RingGauge, Spark } from "./fxViz";
import type { ExitItem, TicketGroup } from "./panels";

export type BannerKind = "act" | "warn" | "idle";

const DAY_MS = 24 * 3600000;

export function NextAction(props: {
  snap: Snapshot;
  account: AccountSettings;
  d: Derived;
  multi: boolean;
  now: number;
  sc: SessionClock;
  win: ExecWindow;
  /** Signaler, der ikke er registreret som taget på alle konti */
  pending: TicketGroup[];
  exits: ExitItem[];
  /** Positioner, hvor modellen går ud ved dagens close, hvis kursen holder */
  soonExits: ExitItem[];
  hot: WatchItem[];
  missing: boolean;
  refreshing: boolean;
  kind: BannerKind;
  tag: string;
  /** Detaljelinjen (statusbesked eller bannerets tekst) */
  detail: string;
  onGoto: (id: string) => void;
  onClose: (p: OpenPosition, accountId: string) => void;
  /** Dashboard-kontrakten fra serveren; null = endnu ikke leveret (sektionerne viser "afventer data") */
  dash: DashboardV1 | null;
  activeId: string;
  /** Viser testdata (?mock=…, kun i udvikling) */
  mock: boolean;
}) {
  const { snap, account: a, d, sc, win, now, dash } = props;
  const b = d.budget;
  const acctSec = dash?.accounts.state === "ok" ? (dash.accounts.data.find((x) => x.id === props.activeId) ?? null) : null;
  // Uden konto-sektion: hele kontoen afventer (eller viser kontosektionens egen besked)
  const noAcct: Section<never> =
    dash && dash.accounts.state !== "ok" ? dash.accounts : { state: "error", code: "not_computable", message: "Afventer serverens måling" };
  const lim = acctSec ? acctSec.limits : noAcct;
  const pass = acctSec ? acctSec.pass : noAcct;
  const fresh = dash?.freshness ?? null;
  const sess = dash?.session.state === "ok" ? dash.session.data : null;
  const sessMsg = dash && dash.session.state !== "ok" ? dash.session.message : null;
  // Sessionen fra serveren styrer rollover-advarslen, når den findes; ellers den eksisterende tidsregel (execWindow)
  const marketOpen = sess ? sess.marketOpen : sc.open;
  const nextCloseMs = sess ? sess.nextClose.ms : sc.nextCloseMs;
  const soon = win.preClose ? props.soonExits : [];
  const sideTxt = (side: number) => (side > 0 ? "LONG" : "SHORT");

  // ── Overskrift: én sætning om det vigtigste lige nu ─────────────────────
  let title: string;
  let titleTone: "up" | "dn" | "amber" | "idle" = "idle";
  let cta: { label: string; run: () => void } | null = null;
  if (props.exits.length) {
    const { a: acc, p } = props.exits[0];
    title = `${p.status === "stop" ? "Tjek stop på" : "Luk"} ${sideTxt(p.t.side)} ${p.t.symbol}${props.exits.length > 1 ? ` + ${props.exits.length - 1} mere` : ""}`;
    titleTone = "amber";
    cta = { label: "REGISTRÉR LUKNING", run: () => props.onClose(p, acc.id) };
  } else if (props.pending.length) {
    const g = props.pending[0];
    const t = g.t;
    const lotTxt = t.sizing.ok ? `${lots(t.sizing.lots)} lot` : "for lille til mindste lot";
    title = `${t.side > 0 ? "Køb" : "Sælg"} ${g.sym} · ${lotTxt}${props.pending.length > 1 ? ` + ${props.pending.length - 1} mere` : ""}`;
    titleTone = t.side > 0 ? "up" : "dn";
    cta = { label: "SE ORDRESEDLEN", run: () => props.onGoto("sec-orders") };
  } else if (soon.length) {
    const { p } = soon[0];
    title = `Overvej at lukke ${p.t.symbol} før kl. ${win.closeDk}`;
    titleTone = "amber";
    cta = { label: "SE KORTET", run: () => props.onGoto("sec-orders") };
  } else if (props.missing) {
    title = props.refreshing ? "Henter dagens close…" : "Venter på dagens close-data";
    titleTone = "amber";
  } else if (props.hot.length) {
    title = `Mulig${props.hot.length > 1 ? "e" : "t"} signal ved close: ${props.hot.map((w) => w.s.sym).join(", ")}`;
    titleTone = "amber";
    cta = { label: "SE OVERVÅGNING", run: () => props.onGoto("sec-orders") };
  } else {
    title = "Intet at gøre i dag";
  }

  // ── MT5-vindue: rollover-timen 17–18 New York ───────────────────────────
  const toClose = nextCloseMs - now;
  const dayFrac = marketOpen ? Math.max(0, Math.min(1, 1 - toClose / DAY_MS)) : 0;
  let mt5: { state: "bad" | "warn" | "ok" | "off"; head: string; sub: string };
  if (win.rollover) {
    mt5 = { state: "bad", head: "ROLLOVER NU", sub: `Handl ikke i MT5 før kl. ${win.reopenDk} dansk tid — spreadet er bredt.` };
  } else if (!marketOpen) {
    mt5 = { state: "off", head: "MARKED LUKKET", sub: `Næste close om ${countdown(toClose)}.` };
  } else if (win.preClose) {
    mt5 = { state: "warn", head: `HANDL FØR ${win.closeDk}`, sub: `Rollover om ${countdown(toClose)}. Handl før, eller efter kl. ${win.reopenDk}.` };
  } else {
    mt5 = { state: "ok", head: "OK AT HANDLE", sub: `Rollover kl. ${win.closeDk}–${win.reopenDk} dansk tid. Undgå den time.` };
  }

  const exitN = props.exits.length + soon.length;
  // Kuglens tæthed = regime-scoren for parret i fokus (signalet, ellers parret med den stærkeste score). Kun visning.
  const focus = props.pending[0]?.t.s ?? [...snap.syms].filter((s) => s.score != null).sort((x, y) => Math.abs(y.score ?? 0) - Math.abs(x.score ?? 0))[0] ?? null;
  const focusScore = focus?.score ?? null;
  const FLOAT_CAVEAT = "Beregnet på lukket balance uden flydende P/L. FTMO måler på equity – tjek equity i MT5, før du handler.";
  const limCaps = lim.state === "ok" ? lim.data.captions : [];
  const showFloat = lim.state === "ok" && !lim.data.includesFloating && !limCaps.includes(FLOAT_CAVEAT);
  const pctTxt = (x: number) => `${Math.round(x * 100)} %`;
  const rTxt = (x: number) => `${x < 0 ? "−" : "+"}${Math.abs(x).toFixed(2)}R`;
  const pendingSyms = new Set(props.pending.map((g) => g.sym));

  return (
    <section className={cls("nx", "v2", `nx-k-${props.kind}`)} aria-label="Næste handling">
      <div className={cls("banner", props.kind, "nx-main")} role="status">
        <ParticleSphere density={focusScore ?? 0} />
        <div className="nx-kicker">
          <span className="tag">{props.tag}</span>
          <span>NÆSTE HANDLING</span>
        </div>
        <div className={cls("nx-title", `t-${titleTone}`)}>{title}</div>
        <div className="nx-detail grow">{props.detail}</div>
        <div className="nx-meta">
          signaler fra close {day(snap.lastClosed)} · {fresh?.state === "ok" && fresh.data.lastRefreshOkDk ? `data opdateret kl. ${fresh.data.lastRefreshOkDk}` : fresh && fresh.state !== "ok" ? fresh.message : `snapshot ${stamp(snap.asof)}`}
        </div>
        {focus && (
          <div className="nx-regime" aria-label="Regime-score for parret i fokus">
            <span>REGIME · {focus.sym}</span>
            <b>{focusScore == null ? "–" : `${focusScore >= 0 ? "+" : "−"}${Math.abs(focusScore).toFixed(2)}`}</b>
            <span className="dim">kuglens tæthed følger scoren</span>
          </div>
        )}
        {cta && (
          <div className="nx-cta">
            <button className="btn pri" onClick={cta.run}>
              {cta.label} <span aria-hidden>→</span>
            </button>
          </div>
        )}
      </div>

      <div className="nx-tiles">
        <button type="button" className={cls("nx-tile", props.pending.length > 0 && "on-signal")} onClick={() => props.onGoto("sec-orders")}>
          <span className="nx-l">NYE SIGNALER</span>
          <span className={cls("nx-v", props.pending.length === 0 && "faint")}>{props.pending.length}</span>
          <span className="nx-s">
            {props.pending.length === 0 ? (
              <span className="dim">ingen nye ordrer</span>
            ) : (
              props.pending.slice(0, 3).map((g) => (
                <span key={g.sym} className={cls("nx-pill", g.t.side > 0 ? "mv-up" : "mv-dn")}>
                  {g.t.side > 0 ? "▲" : "▼"} {g.sym}
                </span>
              ))
            )}
          </span>
        </button>

        <button type="button" className="nx-tile" onClick={() => props.onGoto("sec-pos")}>
          <span className="nx-l">ÅBNE POSITIONER</span>
          <span className={cls("nx-v", d.slotsUsed === 0 && "faint")}>
            {d.slotsUsed}
            <small>/{a.maxOpen}</small>
          </span>
          <span className="nx-s">
            {d.open.length === 0 ? (
              <span className="dim">ingen åbne</span>
            ) : (
              <>
                risiko {usd(d.openRisk, 0)} · <span className={tone(d.floating)}>{signedUsd(d.floating, 0)}</span>
              </>
            )}
          </span>
          <span className="v2-slots" aria-hidden>
            {Array.from({ length: Math.max(1, a.maxOpen) }, (_, i) => (
              <i key={i} className={i < d.slotsUsed ? "on" : undefined} />
            ))}
          </span>
        </button>

        <button type="button" className={cls("nx-tile", exitN > 0 && "on-warn")} onClick={() => props.onGoto("sec-orders")}>
          <span className="nx-l">EXITS I DAG</span>
          <span className={cls("nx-v", exitN === 0 ? "faint" : "amber")}>{exitN}</span>
          <span className="nx-s">
            {exitN === 0 ? (
              <span className="dim">ingen at lukke</span>
            ) : (
              [...props.exits, ...soon].slice(0, 3).map(({ p }) => (
                <span key={p.t.id} className="nx-pill amber">
                  ✕ {p.t.symbol}
                </span>
              ))
            )}
          </span>
        </button>

        <div className={cls("nx-tile", "nx-mt5", `st-${mt5.state}`)} role="group" aria-label="MT5-vindue">
          <span className="nx-l">MT5-VINDUE · ROLLOVER</span>
          <span className="nx-v sm">{mt5.head}</span>
          <span className="nx-s">{mt5.sub}</span>
          <span className="nx-daybar" aria-hidden>
            <i style={{ width: `${dayFrac * 100}%` }} />
          </span>
          <span className="nx-foot">
            <span>{win.rollover ? `normalt spread igen kl. ${win.reopenDk}` : `close om ${countdown(toClose)}`}</span>
            <span>KBH {clock(now, "Europe/Copenhagen", false)}</span>
          </span>
        </div>

        <button type="button" className={cls("nx-tile", "nx-buf", isFail(lim) && "on-bad")} onClick={() => props.onGoto("sec-risk")}>
          <span className="nx-l">
            TABSRUM · FTMO{props.mock && <span className="nx-mock">TESTDATA</span>}
          </span>
          {lim.state === "ok" ? (
            <div className="v2-room">
              <RingGauge
                solid={lim.data.dailyLossRoomAtStopsUsd / lim.data.dailyLossLimitUsd}
                hatch={lim.data.openRiskUsd / lim.data.dailyLossLimitUsd}
                label={`Dagligt tabsrum: ${usd(lim.data.dailyLossRoomUsd)} tilbage i dag af loftet ${usd(lim.data.dailyLossLimitUsd, 0)}; ${usd(lim.data.dailyLossRoomAtStopsUsd)} hvis alle stop rammes`}
              >
                <span className="v2-ring-k">DAGLIGT</span>
                <b>{usd(lim.data.dailyLossRoomUsd, 0)}</b>
                <span className="v2-ring-k">af {usd(lim.data.dailyLossLimitUsd, 0)}</span>
              </RingGauge>
              <div className="v2-room-r">
                <div className="nx-rooms">
                  <div className="nx-room-h" />
                  <div className="nx-room-h">TILBAGE I DAG</div>
                  <div className="nx-room-h">HVIS ALLE STOP RAMMES</div>
                  <div className="nx-room-k">DAGLIGT</div>
                  <div className="nx-room-v">{usd(lim.data.dailyLossRoomUsd)}</div>
                  <div className="nx-room-v">{usd(lim.data.dailyLossRoomAtStopsUsd)}</div>
                  <div className="nx-room-k">MAX-LOSS</div>
                  <div className="nx-room-v">{usd(lim.data.maxLossRoomUsd)}</div>
                  <div className="nx-room-v">{usd(lim.data.maxLossRoomAtStopsUsd)}</div>
                </div>
                <HatchBar
                  solid={lim.data.maxLossRoomAtStopsUsd / lim.data.maxLossRoomUsd}
                  hatch={lim.data.openRiskUsd / lim.data.maxLossRoomUsd}
                  label={`Max-loss-rum ${usd(lim.data.maxLossRoomUsd)}; skraveret del er åben stop-risiko ${usd(lim.data.openRiskUsd)}`}
                />
                <span className="v2-legend" aria-hidden>
                  <i className="s" /> hvis alle stop rammes <i className="h" /> åben stop-risiko {usd(lim.data.openRiskUsd, 0)}
                </span>
                <span className="nx-cap2">
                  dagens start kl. {lim.data.dayStartDk} servertid · dagligt loft {usd(lim.data.dailyLossLimitUsd, 0)}
                  {lim.data.includesOpenRisk ? " · inkl. åben stop-risiko" : ""}
                </span>
              </div>
            </div>
          ) : (
            <SectionWait sec={lim} />
          )}
          <span className="nx-foot">
            <span>
              risiko pr. ny handel <span className="white">{usd(b.riskUsd)}</span>
            </span>
          </span>
        </button>
      </div>
      {props.pending.length > 0 && !props.pending[0].t.sizing.ok && (
        <div className="nx-warn">Bufferen er for lille til mindste lot — spring signalet over.</div>
      )}
      {props.pending.length > 0 && props.pending[0].t.sizing.ok && (
        <div className="nx-quick" aria-label="Ordre i korte træk">
          {props.pending.slice(0, 2).map((g) => (
            <span key={g.sym} className="nx-q">
              <b className={g.t.side > 0 ? "mv-up" : "mv-dn"}>{g.t.side > 0 ? "▲ KØB" : "▼ SÆLG"}</b> {g.sym} · entry marked ≈ {px(g.t.entryRef, g.t.s.digits)} · stop{" "}
              <span className="white">{px(g.t.stop, g.t.s.digits)}</span> · <b className="white">{lots(g.t.sizing.lots)} lot</b> · risiko{" "}
              <span className="white">{usd(g.t.sizing.riskUsd)}</span>
            </span>
          ))}
          <span className="nx-cap">Modelsignal (C1) – edge lille og ikke bevist</span>
        </div>
      )}
      <div className="v2-low">
        <div className={cls("nx-pass", isFail(pass) && "bad")} aria-label="Pass-chance beregnet på serveren">
          <span className="nx-l">P({pass.state === "ok" && pass.data.metric === "survive" ? "OVERLEVE" : "PASS"}) · SERVER</span>
          {pass.state === "ok" ? (
            <>
              <div className="v2-pass-row">
                <b className="nx-pv">{pctTxt(pass.data.p)}</b>
                <span className="v2-pass-band">
                  <span className="v2-pass-lh">
                    {pctTxt(pass.data.lo)} – {pctTxt(pass.data.hi)}
                  </span>
                  <BandBar p={pass.data.p} lo={pass.data.lo} hi={pass.data.hi} label={`P ${pctTxt(pass.data.p)}, interval ${pctTxt(pass.data.lo)} til ${pctTxt(pass.data.hi)}`} />
                </span>
              </div>
              <span className="v2-edge">
                edge {rTxt(pass.data.edgeR.mean)} ({rTxt(pass.data.edgeR.lo)} … {rTxt(pass.data.edgeR.hi)}) · n={pass.data.edgeR.n}
              </span>
              <details className="nx-more">
                <summary>Sådan er chancen regnet</summary>
                <p className="v2-caps">
                  {pass.data.captions.map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                  {pass.data.mcHalfWidth != null && <span>MC-støj ±{(pass.data.mcHalfWidth * 100).toFixed(1)} pp</span>}
                </p>
              </details>
            </>
          ) : (
            <span className={isFail(pass) ? "dn" : "faint"}>
              {isFail(pass) ? "FEJL" : "AFVENTER DATA"} · {pass.message}
            </span>
          )}
          {sessMsg && <span className="dn">Session: {sessMsg}</span>}
        </div>

        <div className="v2-heat" aria-label="Afstand til signal pr. par (|z| fra snapshottet)">
          <span className="nx-l">PULLBACK |Z| PR. PAR · CLOSE {day(snap.lastClosed)}</span>
          <div className="v2-heat-g">
            {snap.syms.map((s) => {
              const az = s.z == null ? 0 : Math.abs(s.z);
              return (
                <span key={s.sym} className={cls("v2-heat-c", pendingSyms.has(s.sym) && "sig")} title={`${s.sym}: z ${s.z == null ? "–" : s.z.toFixed(2)} · score ${s.score == null ? "–" : s.score.toFixed(2)}`}>
                  <DotColumn on={Math.min(6, Math.round(az / 0.5))} levels={6} hot={pendingSyms.has(s.sym)} />
                  <Spark values={s.spark} w={34} h={12} />
                  <span className="v2-heat-s">{s.sym.slice(0, 3)}</span>
                  <span className="v2-heat-s">{s.sym.slice(3)}</span>
                </span>
              );
            })}
          </div>
          <span className="v2-legend" aria-hidden>
            <i className="d0" /> |z| 0 <i className="d1" /> 3.0 · hver prik = 0.5 · tynd linje = seneste kurs
          </span>
        </div>
      </div>
      {lim.state === "ok" && (showFloat || limCaps.length > 0) && (
        <div className="nx-pass nx-notes" aria-label="Forbehold om tabsrum">
          <span className="nx-l">TABSRUM · FORBEHOLD</span>
          {showFloat && <span className="amber">{FLOAT_CAVEAT}</span>}
          {limCaps.map((c) => (
            <span key={c} className={c === FLOAT_CAVEAT ? "amber" : "nx-cap2"}>
              {c}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** empty (inkl. not_computable) = "afventer data"; error med kode not_computable = også "afventer data"; andre fejl = FEJL. */
function isFail(sec: Section<unknown>): boolean {
  return sec.state === "error" && (sec.code as string) !== "not_computable";
}

function SectionWait({ sec }: { sec: Exclude<Section<unknown>, { state: "ok" }> }) {
  const fail = isFail(sec);
  return (
    <>
      <span className={cls("nx-v sm", fail ? "dn" : "faint")}>{fail ? "FEJL" : "AFVENTER DATA"}</span>
      <span className="nx-s dim">{sec.message}</span>
    </>
  );
}
