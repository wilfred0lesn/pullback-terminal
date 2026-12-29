import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PageFrame } from "@/components/PageFrame";
import { Boot } from "@/components/sheet/Boot";
import LuckTerminal from "@/components/timeluck/LuckTerminal";
import { requireSession } from "@/lib/auth";
import { loadSnapshot } from "@/lib/load";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "Pullback Terminal · Luck Machine" };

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

export default function Page() {
  return (
    <PageFrame fallback={<Boot title="Luck Machine" lines={["Getting the coins ready…"]} />}>
      <Loader />
    </PageFrame>
  );
}
