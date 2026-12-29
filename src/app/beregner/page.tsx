import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/PageFrame";
import CalculatorTerminal from "@/components/calc/CalculatorTerminal";
import { requireSession } from "@/lib/auth";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "FTMO-QS · Beregner" };

// Ingen data hentes her: beregneren regner kun i browseren. Login kræves som på de andre skærme.
async function Loader() {
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  return <CalculatorTerminal />;
}

function Boot() {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS · BEREGNER</span>
        </div>
        <div className="boot-b">
          <div className="dim">Åbner beregneren…</div>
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
