"use client";

import "./globals.css";
import "./sheet.css";
import "./ui/tools.css";
import ErrorPage from "./error";

/** Når selv rammen om siderne fejler, tegnes arket uden den. */
export default function GlobalError(props: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>The page could not be shown</title>
        <ErrorPage {...props} />
      </body>
    </html>
  );
}
