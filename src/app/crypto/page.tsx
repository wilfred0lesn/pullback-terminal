import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PageFrame } from "@/components/PageFrame";
import CryptoTerminal from "@/components/crypto/CryptoTerminal";
import { requireSession } from "@/lib/auth";
import { getUser } from "@/lib/users";

export const metadata: Metadata = { title: "FTMO-QS · Crypto" };

// Kun ejeren: kursfeedet må bruges til eget brug, ikke vises videre. Serveren henter og gemmer intet her.
async function Loader() {
  await connection();
  const me = await requireSession();
  if (me.uid && !(await getUser(me.uid))) redirect("/login");
  return <CryptoTerminal owner={me.role === "owner"} />;
}

function Boot() {
  return (
    <div className="boot">
      <div className="boot-box">
        <div className="panel-h">
          <span className="t">FTMO-QS · CRYPTO</span>
        </div>
        <div className="boot-b">
          <div className="dim">Varmer robotterne op…</div>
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
