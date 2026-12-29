import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PageFrame } from "@/components/PageFrame";
import TimeTerminal from "@/components/timeluck/TimeTerminal";
import { requireSession } from "@/lib/auth";
import { edgeBand } from "@/lib/dashboard-calc";
import { loadTerminal } from "@/lib/load";
import { feedOf } from "@/lib/timemachine";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "FTMO-QS · Tidsmaskinen" };

// Kun læsning: modellens handler og kontoens regler sendes til browseren, som afspiller dem.
async function Loader() {
  await connection();
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  const { snapshot, accounts } = await loadTerminal(me.uid);
  const list = accounts.map((a) => ({ id: a.id, name: a.name, settings: a.settings }));
  return <TimeTerminal feed={snapshot ? feedOf(snapshot, list[0].settings.lotUnits) : null} accounts={list} edge={edgeBand().mean} />;
}

function Boot() {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS · TIDSMASKINEN</span>
        </div>
        <div className="boot-b">
          <div className="dim">Spoler tilbage til 2013…</div>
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
