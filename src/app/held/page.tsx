import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PageFrame } from "@/components/PageFrame";
import LuckTerminal from "@/components/timeluck/LuckTerminal";
import { requireSession } from "@/lib/auth";
import { loadSnapshot } from "@/lib/load";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "FTMO-QS · Heldmaskinen" };

// Kun lukkekurser sendes til browseren. Strategierne laves og prøves der.
async function Loader() {
  await connection();
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  const snap = await loadSnapshot();
  const days = snap?.syms[0]?.chart.d ?? [];
  // Alle par skal have de samme dage, ellers passer ugedagene ikke
  const px = (snap?.syms ?? []).filter((s) => s.chart.d.length === days.length && s.chart.d.every((d, i) => d === days[i])).map((s) => ({ sym: s.sym, pip: s.pip, c: s.chart.c }));
  return <LuckTerminal px={px} days={days} />;
}

function Boot() {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS · HELDMASKINEN</span>
        </div>
        <div className="boot-b">
          <div className="dim">Finder mønter frem…</div>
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
