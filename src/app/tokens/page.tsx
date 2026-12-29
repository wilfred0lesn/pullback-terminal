import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/PageFrame";
import TokensTerminal from "@/components/tokens/TokensTerminal";
import { requireSession } from "@/lib/auth";
import { getTokenUsage } from "@/lib/tokens/store";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "FTMO-QS · Tokens" };

// Forbruget er ejerens eget: inviterede brugere får siden uden tal
async function Loader() {
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  const owner = me.role === "owner";
  return <TokensTerminal owner={owner} usage={owner ? await getTokenUsage() : null} />;
}

function Boot() {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS · TOKENS</span>
        </div>
        <div className="boot-b">
          <div className="dim">Henter tokenforbrug…</div>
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
