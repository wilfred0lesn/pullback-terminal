import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/PageFrame";
import Terminal from "@/components/Terminal";
import { MOCK_VARIANTS, type MockVariant } from "@/components/dashboardMock";
import { requireSession } from "@/lib/auth";
import { linkedinConfigured } from "@/lib/linkedin";
import { loadTerminal } from "@/lib/load";
import { getUser } from "@/lib/users";
import { parseView, VIEW_COOKIE } from "@/lib/views";

function Boot({ lines }: { lines: string[] }) {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS TERMINAL</span>
        </div>
        <div className="boot-b">
          {lines.map((l) => (
            <div key={l} className="dim">
              {l}
            </div>
          ))}
          <div>
            <span className="amber">&gt;</span> <span className="boot-cursor" />
          </div>
        </div>
      </div>
    </div>
  );
}

async function Loader({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const me = await requireSession();
  // ?ws=1…4 åbner et Launchpad-skærmbillede direkte (bruges af "NYT VINDUE")
  const sp = await searchParams;
  const wsRaw = Number(sp.ws);
  // ?mock=1 viser testdata i "næste handling"-overblikket, men KUN i udviklingstilstand; i produktion ignoreres den
  const mockRaw = typeof sp.mock === "string" ? sp.mock : "";
  const mock = process.env.NODE_ENV !== "production" && (MOCK_VARIANTS as string[]).includes(mockRaw) ? (mockRaw as MockVariant) : null;
  const initialWs = Number.isInteger(wsRaw) && wsRaw >= 1 && wsRaw <= 4 ? wsRaw : 0;
  const [data, jar, profile] = await Promise.all([loadTerminal(me.uid), cookies(), me.uid ? getUser(me.uid) : Promise.resolve(null)]);
  // Brugeren er slettet, mens sessionen stadig var gyldig
  if (me.uid && !profile) redirect("/login");
  if (!data.snapshot) {
    return <Boot lines={["Ingen kursdata endnu.", "Første opdatering kører efter næste daglige close — eller start den med cron-ruten."]} />;
  }
  // Sidst valgte konto huskes i en cookie, så siden renderes med den rigtige konto fra start
  const pref = jar.get("qs_acct")?.value;
  const initialAccountId = data.accounts.find((a) => a.id === pref)?.id ?? data.accounts[0].id;
  // ?v=marked vinder over den huskede visning (?fn= læses i Terminal)
  const initialView = parseView(typeof sp.v === "string" ? sp.v : jar.get(VIEW_COOKIE)?.value);
  return <Terminal initialView={initialView} initial={{ ...data, snapshot: data.snapshot }} initialAccountId={initialAccountId} initialWs={initialWs} mock={mock} me={{ role: me.role, profile, linkedinEnabled: linkedinConfigured() }} />;
}

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <PageFrame fallback={<Boot lines={["Forbinder til datalager…", "Indlæser signaler, risiko og backtest…"]} />}>
      <Loader searchParams={searchParams} />
    </PageFrame>
  );
}
