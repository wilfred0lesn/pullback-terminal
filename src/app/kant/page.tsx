import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/PageFrame";
import { Boot } from "@/components/sheet/Boot";
import PersonalTerminal from "@/components/personal/PersonalTerminal";
import { requireSession } from "@/lib/auth";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "Pullback Terminal · My Edge" };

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

export default function Page({ searchParams }: PageProps<"/kant">) {
  return (
    <PageFrame fallback={<Boot title="My Edge" lines={["Loading your trades…"]} />}>
      <Loader searchParams={searchParams} />
    </PageFrame>
  );
}
