"use client";

// Bladet Terminal: dagens trin, handlen som måltegning, de sidste dage forstørret og plads til tabsgrænserne.
import { useMemo, useState } from "react";
import { day, usd } from "@/lib/format";
import { useSize } from "../drawing";
import type { Term } from "../views/ctx";
import { DetailB } from "./Chart";
import { useDesk } from "./desk";
import { AccountDetails, NoticeList, PairDetails } from "./Details";
import { LimitRows } from "./Limits";
import { cutsOf, notices, shortNames, steps } from "./model";
import { limitOf, planOf } from "./plan";
import { ActionLine, StepRow } from "./Steps";
import { TradeDrawing } from "./TradeDrawing";

/** Trin, advarsler og korte kontonavne. Bruges af bladet og af de lange blade, der viser det samme øverst. */
export function useToday(t: Term) {
  const desk = useDesk();
  const short = useMemo(() => shortNames(t.views.map((v) => v.a.name)), [t.views]);
  const soon = t.win.preClose ? t.soonExits : [];
  const list = steps({ exits: t.exits, pending: t.pending, soon });
  const busy = list.length > 0;
  const notes = notices({
    views: t.views,
    cols: t.cols,
    dash: t.dash,
    missing: t.missing,
    refreshing: t.refreshing,
    missingText: t.banner.tag === "Data" ? t.banner.text : `Showing closes from ${day(t.snap.lastClosed)}. The signals may be old.`,
    sysErr: t.missing || !desk.sysErr ? null : desk.sysErr,
    mt5: desk.mt5 && !desk.mt5.off && (busy || t.views.some((v) => v.d.slotsUsed > 0)) ? desk.mt5 : null,
    win: t.win,
    busy,
    funded: (a) => !(a.settings.targetPct > 0),
  });
  return { list, notes, short, mt5Off: desk.mt5?.off ? "Algo Trading is off, so place the order by hand." : null };
}

type Dialog = "pair" | "account" | "notes" | null;

function useDialogs(t: Term, notes: ReturnType<typeof useToday>["notes"]) {
  const [open, setOpen] = useState<Dialog>(null);
  const close = () => setOpen(null);
  return {
    setOpen,
    dialogs: (
      <>
        {open === "pair" && <PairDetails t={t} onClose={close} />}
        {open === "account" && <AccountDetails t={t} onClose={close} />}
        {open === "notes" && notes.length > 0 && <NoticeList t={t} notes={notes} onClose={close} />}
      </>
    ),
  };
}

export function TerminalSheet({ t }: { t: Term }) {
  const desk = useDesk();
  const { list, notes, short, mt5Off } = useToday(t);
  const { setOpen, dialogs } = useDialogs(t, notes);
  const s = t.snap.syms.find((x) => x.sym === t.sel);
  const c = t.tradeCase;
  const group = t.groups.find((g) => g.sym === t.sel);
  const cuts = useMemo(() => (s && c ? cutsOf(c, s, t.views, group, short, { dash: t.dash, cols: t.cols }) : []), [s, c, t.views, group, short, t.dash, t.cols]);
  const owner = c?.position ? (t.views.find((v) => v.d.open.some((p) => p.t.id === c.position!.t.id))?.a ?? null) : null;
  return (
    <div className="tg">
      <StepRow id="sec-orders" t={t} list={list} notes={notes} chosen={t.sel} short={short} onChoose={(x) => (x.exits.length ? desk.pick(x.exits[0].p) : t.select(x.sym))} onNotes={() => setOpen("notes")} />
      <ActionLine t={t} st={list.find((x) => x.sym === t.sel) ?? null} notes={notes} mt5Off={mt5Off} short={short} onDetails={() => setOpen("pair")} />
      <section className="tg-c" id="sec-chart" aria-label={`Price drawing ${t.sel}`}>
        {s && c ? (
          <TradeDrawing
            snap={t.snap}
            s={s}
            c={c}
            cuts={cuts}
            owner={c.position?.t.id ?? t.active.id}
            ownerName={t.multi ? (owner?.name ?? null) : null}
            risks={t.views.map((v) => `${t.multi ? `${short(v.a.name)} ` : ""}${usd(v.d.budget.riskUsd, 0)}`)}
            accounts={t.views.length}
            minute={t.minute}
            landed={desk.landed}
          />
        ) : (
          <p className="empty">There are no prices for {t.sel} yet.</p>
        )}
      </section>
      <div className="tg-low">
        <div className="tg-b">{s && c && <B t={t} />}</div>
        <LimitRows
          id="sec-risk"
          t={t}
          onOpen={(id) => {
            t.switchAccount(id);
            setOpen("account");
          }}
        />
      </div>
      {dialogs}
    </div>
  );
}

function B({ t }: { t: Term }) {
  const [ref, w, h] = useSize();
  const s = t.snap.syms.find((x) => x.sym === t.sel)!;
  const c = t.tradeCase!;
  const p = useMemo(() => planOf({ s, c, w: 700, h: 400, meanLen: t.snap.params.meanLen, accounts: 1, days: null, levels: [] }), [s, c, t.snap.params.meanLen]);
  return (
    <div className="dw" ref={ref}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Detail B: the last five days in ${s.sym} enlarged, with the 10-day average and the signal limit`}>
          <DetailB p={p} s={s} limit={limitOf(s, t.snap.params.regimeThr)} w={w} h={h} />
        </svg>
      )}
    </div>
  );
}

/** Det samme øverst på bladet Alt: trin, handling og plads, uden tegningen */
export function TodayBand({ t }: { t: Term }) {
  const desk = useDesk();
  const { list, notes, short, mt5Off } = useToday(t);
  const { setOpen, dialogs } = useDialogs(t, notes);
  return (
    <div className="tg-top">
      <StepRow t={t} list={list} notes={notes} chosen={t.sel} short={short} onChoose={(x) => (x.exits.length ? desk.pick(x.exits[0].p) : t.select(x.sym))} onNotes={() => setOpen("notes")} />
      <ActionLine t={t} st={list.find((x) => x.sym === t.sel) ?? null} notes={notes} mt5Off={mt5Off} short={short} onDetails={() => setOpen("pair")} />
      <LimitRows
        t={t}
        onOpen={(id) => {
          t.switchAccount(id);
          setOpen("account");
        }}
      />
      {dialogs}
    </div>
  );
}
