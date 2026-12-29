import { Suspense } from "react";
import { Boot } from "@/components/sheet/Boot";
import { ACCOUNT_SIZES, PHASES } from "@/lib/config";
import { linkedinConfigured } from "@/lib/linkedin";
import RegisterWizard from "./RegisterWizard";

export const metadata = { title: "Create profile · Pullback Terminal" };

async function Loader({ searchParams }: { searchParams: PageProps<"/register">["searchParams"] }) {
  const sp = await searchParams;
  const invite = typeof sp.invite === "string" ? sp.invite.replace(/[^A-Za-z0-9-]/g, "").slice(0, 20) : "";
  return (
    <RegisterWizard
      initialInvite={invite}
      linkedin={linkedinConfigured()}
      li={typeof sp.li === "string" ? sp.li : null}
      sizes={ACCOUNT_SIZES}
      phases={PHASES.map((p) => ({ id: p.id, short: p.short, targetPct: p.targetPct }))}
    />
  );
}

export default function RegisterPage({ searchParams }: PageProps<"/register">) {
  return (
    <Suspense fallback={<Boot title="Create profile" lines={["Loading the page…"]} />}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}
