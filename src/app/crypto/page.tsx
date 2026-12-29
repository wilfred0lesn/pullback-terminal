import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PageFrame } from "@/components/PageFrame";
import { Boot } from "@/components/sheet/Boot";
import CryptoTerminal from "@/components/crypto/CryptoTerminal";
import { requireSession } from "@/lib/auth";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "Pullback Terminal · Crypto" };

// Kun ejeren: kursfeedet må bruges til eget brug, ikke vises videre. Serveren henter og gemmer intet her.
async function Loader() {
  await connection();
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  return <CryptoTerminal owner={me.role === "owner"} />;
}

export default function Page() {
  return (
    <PageFrame fallback={<Boot title="Crypto" lines={["Warming up the robots…"]} />}>
      <Loader />
    </PageFrame>
  );
}
