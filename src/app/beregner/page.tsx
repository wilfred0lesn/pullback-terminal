import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/PageFrame";
import { Boot } from "@/components/sheet/Boot";
import CalculatorTerminal from "@/components/calc/CalculatorTerminal";
import { requireSession } from "@/lib/auth";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "Pullback Terminal · Lot Calculator" };

// Ingen data hentes her: beregneren regner kun i browseren. Login kræves som på de andre skærme.
async function Loader() {
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  return <CalculatorTerminal />;
}

export default function Page() {
  return (
    <PageFrame fallback={<Boot title="Lot Calculator" lines={["Opening the calculator…"]} />}>
      <Loader />
    </PageFrame>
  );
}
