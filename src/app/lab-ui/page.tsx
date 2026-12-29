import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PageFrame } from "@/components/PageFrame";
import { Boot } from "@/components/sheet/Boot";
import Cockpit, { type ViewMode } from "@/components/labui/Cockpit";
import { requireSession } from "@/lib/auth";
import { toFeed, type LabFeed } from "@/lib/labui/feed";
import { DEMO_NOW, demoData } from "@/lib/labui/fixtures";
import { DEMO_MODES } from "@/lib/labui/mt5";
import { getUser } from "@/lib/users";

export const metadata: Metadata = {
  title: "Pullback Terminal · MT5 Cockpit",
  // Egen app-identitet. Ligger under /icons, som proxy'en i forvejen lader være offentlig (manifest hentes uden cookies).
  manifest: "/icons/lab-ui.webmanifest",
  appleWebApp: { capable: true, title: "QS Cockpit", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#060606",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

let demo: LabFeed | null = null;
function demoFeed(): LabFeed {
  if (!demo) {
    const d = demoData();
    demo = toFeed(d.snapshot, d.view, DEMO_NOW, true);
  }
  return demo;
}

async function Loader({ searchParams }: { searchParams: PageProps<"/lab-ui">["searchParams"] }) {
  await connection();
  const me = await requireSession();
  // Brugeren er slettet, mens sessionen stadig var gyldig (samme tjek som forsiden)
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  const [sp, h] = await Promise.all([searchParams, headers()]);
  const view: ViewMode = sp.view === "mobile" || sp.view === "desktop" ? sp.view : "auto";
  const mt5 = DEMO_MODES.find((m) => m.id === sp.mt5)?.id ?? "feed";
  return <Cockpit demo={demoFeed()} ssrMobile={/iPhone|Android.+Mobile/.test(h.get("user-agent") ?? "")} initialView={view} initialMt5={mt5} />;
}

export default function Page({ searchParams }: PageProps<"/lab-ui">) {
  return (
    <PageFrame fallback={<Boot title="MT5 Cockpit" lines={["Loading status…"]} />}>
      <Loader searchParams={searchParams} />
    </PageFrame>
  );
}
