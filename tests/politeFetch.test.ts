import assert from "node:assert/strict";
import { test } from "node:test";
import { isAbort, politeFetch, retryAfterMs } from "../src/lib/politeFetch";

const res = (status: number, retryAfter?: string) =>
  new Response("{}", { status, headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter } });

/** Udskift global fetch med en kø af svar og tæl kaldene */
function mockFetch(queue: Response[]) {
  const orig = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    return queue.shift() ?? res(200);
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = orig) };
}

test("retryAfterMs: sekunder, HTTP-dato, mangler/ugyldig og grænser 1–30 s", () => {
  assert.equal(retryAfterMs(res(429, "3")), 3000);
  assert.equal(retryAfterMs(res(429)), 5000);
  assert.equal(retryAfterMs(res(429, "abc")), 5000);
  assert.equal(retryAfterMs(res(429, "0")), 1000);
  assert.equal(retryAfterMs(res(429, "3600")), 30000);
  const now = Date.parse("2026-11-17T12:00:00Z");
  assert.equal(retryAfterMs(res(429, "Tue, 17 Nov 2026 12:00:07 GMT"), now), 7000);
});

test("politeFetch: venter efter 429 og prøver igen; giver det endelige svar", async () => {
  const m = mockFetch([res(429, "1"), res(200)]);
  const waits: number[] = [];
  try {
    const r = await politeFetch("/api/x", {}, { onWait: (ms) => waits.push(ms) });
    assert.equal(r.status, 200);
    assert.equal(m.calls.length, 2);
    assert.deepEqual(waits, [1000]);
  } finally {
    m.restore();
  }
});

test("politeFetch: højst `tries` kald; sidste 429 returneres uden ventetid bagefter", async () => {
  const m = mockFetch([res(429, "1"), res(429, "1"), res(429, "1")]);
  try {
    const r = await politeFetch("/api/x", {}, { tries: 1 });
    assert.equal(r.status, 429);
    assert.equal(m.calls.length, 1);
  } finally {
    m.restore();
  }
});

test("politeFetch: afbrydes under ventetiden → AbortError og ingen flere kald", async () => {
  const m = mockFetch([res(429, "30"), res(200)]);
  const ac = new AbortController();
  try {
    const p = politeFetch("/api/x", {}, { signal: ac.signal, onWait: () => setTimeout(() => ac.abort(), 10) });
    await assert.rejects(p, (e) => isAbort(e));
    assert.equal(m.calls.length, 1);
  } finally {
    m.restore();
  }
});
