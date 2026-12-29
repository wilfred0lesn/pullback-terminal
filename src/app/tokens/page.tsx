import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/PageFrame";
import { Boot } from "@/components/sheet/Boot";
import TokensTerminal from "@/components/tokens/TokensTerminal";
import { requireSession } from "@/lib/auth";
import { getTokenUsage } from "@/lib/tokens/store";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "Pullback Terminal · Tokens" };

// Forbruget er ejerens eget: inviterede brugere får siden uden tal
async function Loader() {
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  const owner = me.role === "owner";
  return <TokensTerminal owner={owner} usage={owner ? await getTokenUsage() : null} />;
}

export default function Page() {
  return (
    <PageFrame fallback={<Boot title="Tokens" lines={["Loading token usage…"]} />}>
      <Loader />
    </PageFrame>
  );
}
