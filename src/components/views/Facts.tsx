"use client";

// Kontoens tal i overskriften på Terminals lange blade
import { chance, signedUsd, tone, usd } from "@/lib/format";
import { Num } from "../overview/Num";
import { Fact } from "../sheet/HeadRow";
import type { Term } from "./ctx";

export function Facts({ t }: { t: Term }) {
  const { account, d, funded } = t;
  const b = d.budget;
  const acct = t.dash?.accounts.state === "ok" ? t.dash.accounts.data.find((x) => x.id === t.active.id) : null;
  // Serverens chance, når den er der. Backtestens tal er langt højere og må ikke stå uden sit navn.
  const pass = acct?.pass.state === "ok" ? acct.pass.data : null;
  const gain = account.balance - account.acctSize;
  return (
    <>
      <Fact k="Balance">
        <Num v={account.balance} f={usd} />
      </Fact>
      <Fact k="Buffer" tone={account.balance <= b.hardFloor ? "alarm" : undefined}>
        <Num v={b.cushion} f={usd} />
      </Fact>
      <Fact k="Risk per trade">
        <Num v={b.riskUsd} f={usd} />
      </Fact>
      {funded ? (
        <Fact k="Profit" tone={tone(gain)}>
          <Num v={gain} f={(x) => signedUsd(x, 0)} />
        </Fact>
      ) : (
        <Fact k="To target">
          <Num v={b.need} f={(x) => (x > 0 ? usd(x, 0) : "reached")} />
        </Fact>
      )}
      <Fact k="Open trades" sub={d.slotsUsed > 0 && <Num className={tone(d.floating)} v={d.floating} f={(x) => signedUsd(x, 0)} />}>
        {d.slotsUsed} of {account.maxOpen}
      </Fact>
      <Fact k={(pass ? pass.metric === "survive" : funded) ? "Chance to survive" : "Chance to pass"} sub={pass && `${chance(pass.lo)} to ${chance(pass.hi)}`} title={pass ? "Calculated on the server from the uncertain edge" : "The server's numbers are not loaded yet"}>
        {pass ? chance(pass.p) : "–"}
      </Fact>
    </>
  );
}
