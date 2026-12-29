import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PageFrame } from "@/components/PageFrame";
import BlindTerminal from "@/components/blind/BlindTerminal";
import { requireSession } from "@/lib/auth";
import { setupsFromSnapshot } from "@/lib/blind";
import { edgeBand } from "@/lib/dashboard-calc";
import { loadSnapshot } from "@/lib/load";
import { hasDb } from "@/lib/store";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "FTMO-QS · Blind" };

// Siden sender kun signalerne med deres bars og modellens R. Svarene gemmes i browseren, ikke i databasen.
async function Loader() {
  await connection();
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  const snap = await loadSnapshot();
  return <BlindTerminal setups={snap ? setupsFromSnapshot(snap) : []} model={{ syms: snap?.model.syms ?? [], trades: snap?.model.trades ?? [] }} lastDay={snap?.syms.map((s) => s.day).sort().at(-1) ?? null} edge={edgeBand()} test={!hasDb()} />;
}

function Boot() {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS · BLIND</span>
        </div>
        <div className="boot-b">
          <div className="dim">Blander kortene…</div>
          <div>
            <span className="amber">&gt;</span> <span className="boot-cursor" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <PageFrame fallback={<Boot />}>
      <Loader />
    </PageFrame>
  );
}
