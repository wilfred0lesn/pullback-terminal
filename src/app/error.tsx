"use client";

import { useEffect } from "react";
import { Boot } from "@/components/sheet/Boot";

/** Når en side går i stykker. Åbne handler i MT5 er uberørte, og det skal stå der. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <Boot role="alert" title="The page could not be shown" lines={["Something went wrong in the terminal. Trades and stops in MT5 are not changed by it."]}>
      <button type="button" className="btn pri" onClick={() => retry()}>
        Try again
      </button>
      {/* Hele siden hentes forfra, for det var visningen, der fejlede */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className="btn" href="/">
        Go to Terminal
      </a>
    </Boot>
  );
}
