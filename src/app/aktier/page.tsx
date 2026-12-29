import type { Metadata } from "next";
import { PageFrame } from "@/components/PageFrame";
import { Boot } from "@/components/sheet/Boot";
import type { StockView } from "@/components/stocks/commands";
import StocksTerminal from "@/components/stocks/StocksTerminal";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "Pullback Terminal · Stocks" };

const VIEWS: StockView[] = ["map", "screen", "sectors", "movers"];

async function Loader({ searchParams }: { searchParams: PageProps<"/aktier">["searchParams"] }) {
  const me = await requireSession();
  // Brugeren er slettet, mens sessionen stadig var gyldig (samme tjek som forsiden)
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  // ?s=AAPL åbner en aktie, ?v=map|screen|sectors|movers en visning (adressen følger med, når man skifter)
  const sp = await searchParams;
  const s = typeof sp.s === "string" ? sp.s.trim().toUpperCase() : "";
  const initialSym = /^[A-Z][A-Z0-9.\-]{0,9}$/.test(s) ? s : null;
  const initialView = VIEWS.find((v) => v === sp.v) ?? null;
  return <StocksTerminal initialSym={initialSym} initialView={initialView} />;
}

export default function Page({ searchParams }: PageProps<"/aktier">) {
  return (
    <PageFrame fallback={<Boot title="Stocks" lines={["Loading favourites and analyses…"]} />}>
      <Loader searchParams={searchParams} />
    </PageFrame>
  );
}
