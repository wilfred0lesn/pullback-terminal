import { NextResponse } from "next/server";

/** 429-svar fra en token bucket (src/lib/rateLimit.ts) */
export function tooMany(retryAfter: number) {
  return NextResponse.json(
    { ok: false, error: "For mange forespørgsler. Vent et øjeblik." },
    { status: 429, headers: { "Retry-After": String(retryAfter), "Cache-Control": "no-store" } },
  );
}
