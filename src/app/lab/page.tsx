import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/PageFrame";
import { LAB_TABS, type LabTab } from "@/components/lab/commands";
import LabTerminal from "@/components/lab/LabTerminal";
import { protocolTexts, round4Summary } from "@/components/lab/round4";
import { requireSession } from "@/lib/auth";
import { getUser } from "@/lib/users";
// Bundtes ved build (ingen filsystem ved kørsel). Kun et slankt udtræk sendes til browseren.
import protocol from "../../../research/protocol-round4.json";
import results from "../../../research/results-round4-insample.json";

export const metadata: Metadata = { title: "FTMO-QS · Lab" };

// Beregnes én gang pr. build: filerne er faste
const ROUND4 = round4Summary(results as unknown);
const PROTOCOL = protocolTexts(protocol as unknown);

async function Loader({ searchParams }: { searchParams: PageProps<"/lab">["searchParams"] }) {
  const me = await requireSession();
  // Brugeren er slettet, mens sessionen stadig var gyldig (samme tjek som forsiden)
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  const sp = await searchParams;
  // ?mock=1 viser lokale testdata, men KUN i udviklingstilstand; i produktion ignoreres den
  const mock = process.env.NODE_ENV !== "production" && sp.mock === "1";
  const tab = LAB_TABS.find((t) => t.id === sp.tab)?.id ?? ("oversigt" as LabTab);
  return <LabTerminal mock={mock} initialTab={tab} round4={ROUND4} protocol={PROTOCOL} />;
}

function Boot() {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS · LAB</span>
        </div>
        <div className="boot-b">
          <div className="dim">Indlæser kandidater…</div>
          <div>
            <span className="amber">&gt;</span> <span className="boot-cursor" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Page({ searchParams }: PageProps<"/lab">) {
  return (
    <PageFrame fallback={<Boot />}>
      <Loader searchParams={searchParams} />
    </PageFrame>
  );
}
