import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/PageFrame";
import PersonalTerminal from "@/components/personal/PersonalTerminal";
import { requireSession } from "@/lib/auth";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "FTMO-QS · Min kant" };

async function Loader({
  searchParams,
}: {
  searchParams: PageProps<"/kant">["searchParams"];
}) {
  const me = await requireSession();
  // Brugeren er slettet, mens sessionen stadig var gyldig (samme tjek som forsiden)
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  // ?mock=1 viser lokale testdata, men KUN i udviklingstilstand; i produktion ignoreres den
  const sp = await searchParams;
  const mock = process.env.NODE_ENV !== "production" && sp.mock === "1";
  return <PersonalTerminal mock={mock} />;
}

function Boot() {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS · MIN KANT</span>
        </div>
        <div className="boot-b">
          <div className="dim">Indlæser dine handler…</div>
          <div>
            <span className="amber">&gt;</span> <span className="boot-cursor" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Page({ searchParams }: PageProps<"/kant">) {
  return (
    <PageFrame fallback={<Boot />}>
      <Loader searchParams={searchParams} />
    </PageFrame>
  );
}
