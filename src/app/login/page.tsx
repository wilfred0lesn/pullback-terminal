import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/lib/auth";
import { linkedinConfigured } from "@/lib/linkedin";
import LoginForm from "./LoginForm";

async function Loader({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  if (await getSession()) redirect("/");
  const li = (await searchParams).li;
  return <LoginForm linkedin={linkedinConfigured()} li={typeof li === "string" ? li : null} />;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<div className="boot" />}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}
