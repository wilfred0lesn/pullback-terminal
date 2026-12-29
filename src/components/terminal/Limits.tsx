"use client";

// Plads til tabsgrænserne pr. konto: to faste tal, bjælken fra gulv til mål, og chancen med sit spænd. Tallene er serverens.
import { chance, cls, usd } from "@/lib/format";
import type { AccountCol } from "@/lib/compare";
import { Drawing, LimitsBar, Text } from "../drawing";
import { textWidth } from "@/lib/drawing";
import type { Term } from "../views/ctx";
import { broken, limitsOf } from "./model";

export function LimitRows({ t, onOpen, id }: { t: Term; id?: string; onOpen: (accountId: string) => void }) {
  return (
    <section className="tg-lim" id={id} aria-label="Room to the loss limits">
      <header>
        <h3>Room to the loss limits</h3>
        <span>Today</span>
        <span>In total</span>
        <span className="tg-lim-t">{t.mock && <em className="tag">Test data</em>}</span>
        <span>Chance</span>
      </header>
      <ul>
        {t.cols.map((c) => (
          <Row key={c.id} t={t} c={c} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  );
}

function Row({ t, c, onOpen }: { t: Term; c: AccountCol; onOpen: (id: string) => void }) {
  const lim = limitsOf(t.dash, c.id);
  const view = t.views.find((v) => v.a.id === c.id);
  const set = view?.a.settings;
  const sec = t.dash?.accounts.state === "ok" ? t.dash.accounts.data.find((x) => x.id === c.id) : null;
  const pass = sec?.pass.state === "ok" ? sec.pass.data : null;
  const bad = broken(lim, c);
  const naked = !!view?.d.open.some((p) => !(p.t.stop_px > 0));
  const loss = set?.maxLossPct ?? 10;
  const pct = (v: number) => (v / c.size) * 100;
  const value = lim ? lim.currentValueUsd : c.balance + Math.min(0, c.floating);
  const floor = lim ? lim.maxLossFloorUsd : c.size * (1 - loss / 100);
  const risk = lim ? lim.openRiskUsd : c.openRisk;
  const target = c.need == null ? null : c.balance + c.need;
  const goal = target == null ? null : c.need! <= 0 ? "target reached" : `${usd(c.need, 0)} to target`;
  // Uden serverens svar siges det. Pladsen i alt kan regnes af balancen og står så med "ca."
  const wait = !t.dash ? "waiting" : t.dash.accounts.state !== "ok" ? "error" : sec?.limits.state === "error" && (sec.limits.code as string) !== "not_computable" ? "error" : "waiting";
  // Er chancen der, står grunden her. Ellers står den én gang, i chancens kolonne.
  const today = lim ? usd(lim.dailyLossRoomUsd, 0) : pass ? wait : "–";
  const total = lim ? usd(lim.maxLossRoomUsd, 0) : `about ${usd(c.floorRoom, 0)}`;
  const span = pass ? `${chance(pass.lo)} to ${chance(pass.hi)}` : "";
  const label = `${c.name}: room today ${lim ? today : "not known"}, in total ${total}, ${naked ? "money at stake not known, " : risk > 0 ? `${usd(risk, 0)} at stake, ` : ""}${goal ? `${goal}, ` : ""}${pass ? `chance to ${pass.metric === "survive" ? "survive" : "pass"} ${chance(pass.p)}, ${span}` : "the chance is not loaded"}${bad ? ". The loss limit is broken" : ""}${naked ? ". A trade has no stop" : ""}. Open all numbers and settings`;
  return (
    <li className={cls(c.id === t.active.id && "on")}>
      <button type="button" aria-label={label} onClick={() => onOpen(c.id)}>
        <span className="tg-lim-n">
          <b>{c.name}</b>
          <small>{`${c.phase}, ${usd(c.balance, 0)}`}</small>
        </span>
        <span className={cls("tg-lim-v", !lim && "is-wait", !!lim && lim.dailyLossRoomUsd <= 0 && "is-alarm")}>
          <i>Today</i>
          {today}
        </span>
        <span className={cls("tg-lim-v", !lim && "is-wait", bad === "In total" && "is-alarm")}>
          <i>In total</i>
          {total}
        </span>
        <Drawing label="" className="tg-lim-d">
          {({ w, h }) => {
            // Så smalt siger bjælken ingenting. Tallene ved siden af gør.
            if (w < 110) return null;
            const x1 = w - (w > 200 ? 112 : 62);
            const lo = 100 - loss;
            const y = Math.round(h * 0.42);
            const bh = Math.max(12, Math.min(18, Math.round(h * 0.32)));
            const X = (v: number) => 4 + (Math.max(lo, Math.min(110, v)) - lo) / (110 - lo) * (x1 - 4);
            const end = X(Math.max(pct(target ?? 0), pct(value)));
            // Uden et stop kendes tabet ikke, og så er summen af de andre ikke svaret
            const say = naked ? "at stake: not known" : `${usd(risk, 0)} at stake`;
            // Er der ikke plads til hele sætningen efter bjælken, falder "limit" væk, aldrig hvilken grænse det er
            const from = X(pct(value)) + 14;
            const cry = bad ? `broken ${bad.toLowerCase()}` : "";
            const said = bad ? (from + textWidth(`limit ${cry}`, 12) <= w ? `limit ${cry}` : cry) : naked ? "trade without stop" : null;
            return (
              <>
                <LimitsBar x0={4} x1={x1} y={y} h={bh} min={lo} max={110} floor={pct(floor)} dayFloor={lim ? pct(lim.dailyLossFloorUsd) : null} value={pct(value)} atRisk={naked ? 0 : pct(risk)} target={target == null || bad ? null : pct(target)} broken={!!bad} />
                {goal && !said && (
                  <Text x={end + 8} y={y} clear>
                    {w > 200 ? goal : goal.replace(" to target", "").replace("target ", "")}
                  </Text>
                )}
                {said && (
                  <Text x={Math.min(bad ? from : end + 8, w - textWidth(said, 12))} y={y} tone="alarm" strong clear>
                    {said}
                  </Text>
                )}
                {(risk > 0 || naked) && h > 34 && (
                  <Text x={Math.max(X(pct(value)), textWidth(say, 12) + 6)} y={y + bh / 2 + 11} anchor="end">
                    {say}
                  </Text>
                )}
              </>
            );
          }}
        </Drawing>
        <span className="tg-lim-c">
          {pass ? (
            <>
              <span>
                {pass.metric === "survive" ? "survive" : "pass"} <b>{chance(pass.p)}</b>
              </span>
              <small>
                {span}
              </small>
            </>
          ) : (
            <small className="is-why">{!t.dash ? "loading…" : wait === "error" ? "error, see all numbers" : sec && sec.pass.state !== "ok" ? (sec.pass.state === "error" && (sec.pass.code as string) !== "not_computable" ? "error, see all numbers" : "not calculated yet") : "no answer"}</small>
          )}
        </span>
      </button>
    </li>
  );
}
