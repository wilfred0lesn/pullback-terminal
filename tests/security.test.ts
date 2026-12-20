// Sikkerhedsværn: login-spærring (H1), sessionsversion (M1), single-flight (M2), token bucket (L4) og proxy-matcher (L3)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createMemo } from "../src/lib/equity/memo";
import { checkGate, clientIp, ipKey, IP_MAX, reserveGate, USER_WINDOW_MIN, OWNER_MAX, OWNER_KEY, recordFailure, USER_MAX, userKey, type CountFails } from "../src/lib/loginGuard";
import { createLimiter } from "../src/lib/rateLimit";
import { ownerVersion, tokenVersion, userSessionValid } from "../src/lib/sessionRules";

/** Falsk auth_attempts: nøgle → antal forkerte forsøg */
function fakeStore() {
  const rows = new Map<string, number>();
  const count: CountFails = async (key) => rows.get(key) ?? 0;
  const record = async (key: string) => void rows.set(key, (rows.get(key) ?? 0) + 1);
  return { rows, count, record };
}

// ── H1 ─────────────────────────────────────────────────────────────────────
test("login: kan tællingen ikke læses, afvises forsøget (fail closed, 503)", async () => {
  const broken: CountFails = async () => {
    throw new Error("db nede");
  };
  for (const t of [{ kind: "owner", ip: "1.2.3.4" }, { kind: "user", ip: "1.2.3.4", username: "anna" }, { kind: "ip", ip: "1.2.3.4" }] as const) {
    const g = await checkGate(broken, t);
    assert.equal(g.ok, false);
    assert.equal(!g.ok && g.status, 503);
  }
});

test("login: IP-spærring efter IP_MAX forkerte forsøg", async () => {
  const s = fakeStore();
  s.rows.set("1.2.3.4", IP_MAX - 1);
  assert.equal((await checkGate(s.count, { kind: "ip", ip: "1.2.3.4" })).ok, true);
  s.rows.set("1.2.3.4", IP_MAX);
  const g = await checkGate(s.count, { kind: "ip", ip: "1.2.3.4" });
  assert.equal(!g.ok && g.status, 429);
  assert.equal((await checkGate(s.count, { kind: "ip", ip: "5.6.7.8" })).ok, true, "anden IP er ikke ramt");
});

test("login: pr. brugernavn spærres uanset IP, andre brugernavne går fri", async () => {
  const s = fakeStore();
  for (let i = 0; i < USER_MAX; i++) await recordFailure(s.count, s.record, { kind: "user", ip: `10.0.0.${i}`, username: "anna" }, async () => {});
  assert.equal(s.rows.get(userKey("anna")), USER_MAX);
  const g = await checkGate(s.count, { kind: "user", ip: "10.9.9.9", username: "anna" });
  assert.equal(!g.ok && g.status, 429);
  assert.equal((await checkGate(s.count, { kind: "user", ip: "10.9.9.9", username: "bo" })).ok, true);
  // Brugerlogin tæller ikke mod ejerens loft
  assert.equal(s.rows.get(OWNER_KEY), undefined);
});

test("login: ejeren spærres ikke globalt (kun advarsel), én advarsel pr. time", async () => {
  const s = fakeStore();
  let alerts = 0;
  const alert = async () => void alerts++;
  for (let i = 0; i < OWNER_MAX + 5; i++) await recordFailure(s.count, s.record, { kind: "owner", ip: `2001:db8::${i.toString(16)}` }, alert);
  assert.equal(s.rows.get(OWNER_KEY), OWNER_MAX + 5);
  assert.equal(alerts, 1, "kun én advarsel, selv om grænsen overskrides flere gange");
  // En angriber kan ikke låse ejeren ude: ny IP kommer stadig igennem
  assert.equal((await checkGate(s.count, { kind: "owner", ip: "2001:db8::ffff" })).ok, true);
  // Men IP-loftet gælder stadig for den enkelte IP
  s.rows.set("2001:db8::ffff", IP_MAX);
  const g = await checkGate(s.count, { kind: "owner", ip: "2001:db8::ffff" });
  assert.equal(!g.ok && g.status, 429);
});

test("login: ingen advarsel under grænsen", async () => {
  const s = fakeStore();
  let alerts = 0;
  for (let i = 0; i < OWNER_MAX - 1; i++) await recordFailure(s.count, s.record, { kind: "owner", ip: `10.1.0.${i}` }, async () => void alerts++);
  assert.equal(alerts, 0);
});

test("login: fejl ved skrivning eller advarsel vælter ikke svaret", async () => {
  const s = fakeStore();
  s.rows.set(OWNER_KEY, OWNER_MAX);
  const sent = await recordFailure(s.count, async () => {
    throw new Error("skrivefejl");
  }, { kind: "owner", ip: "1.1.1.1" }, async () => {});
  assert.equal(sent, false);
  const sent2 = await recordFailure(s.count, s.record, { kind: "owner", ip: "1.1.1.1" }, async () => {
    throw new Error("push nede");
  });
  assert.equal(sent2, false);
});

// ── L2 ─────────────────────────────────────────────────────────────────────
test("clientIp: x-real-ip først, ellers første x-forwarded-for; affald bliver 'ukendt'", () => {
  assert.equal(clientIp(new Headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" })), "203.0.113.7");
  assert.equal(clientIp(new Headers({ "x-forwarded-for": " 198.51.100.2 , 10.0.0.1" })), "198.51.100.2");
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "2001:db8::1" })), "2001:db8::1");
  assert.equal(clientIp(new Headers({ "x-real-ip": "owner" })), "ukendt", "kan ikke ramme ejerens tæller");
  assert.equal(clientIp(new Headers({ "x-real-ip": "u:anna" })), "ukendt", "kan ikke ramme en brugers tæller");
  assert.equal(clientIp(new Headers()), "ukendt");
});

// ── M1 ─────────────────────────────────────────────────────────────────────
test("session: version og eksistens", () => {
  assert.equal(tokenVersion(undefined), 0, "gamle tokens uden sv tæller som 0");
  assert.equal(tokenVersion(3), 3);
  assert.equal(tokenVersion(-1), 0);
  assert.equal(userSessionValid(0, { exists: true, sv: 0 }), true);
  assert.equal(userSessionValid(0, { exists: true, sv: 1 }), false, "logget ud overalt");
  assert.equal(userSessionValid(0, { exists: false, sv: 0 }), false, "slettet bruger");
  assert.equal(userSessionValid(0, null), true, "database utilgængelig: signaturen gælder");
  assert.equal(ownerVersion(undefined), 0);
  assert.equal(ownerVersion("2"), 2);
  assert.equal(ownerVersion("abc"), 0);
});

// ── M2 ─────────────────────────────────────────────────────────────────────
test("analyse: samtidige kolde forespørgsler giver én beregning (single-flight)", async () => {
  const results = createMemo(200);
  let computed = 0;
  const analyze = (key: string) =>
    results.get(key, 6 * 3600_000, async () => {
      computed++;
      await new Promise((r) => setTimeout(r, 5));
      return { key, n: 1260 };
    });
  const out = await Promise.all(Array.from({ length: 25 }, () => analyze("v1.1|NVDA|1260|2026-11-16|1260|2026-11-16")));
  assert.equal(computed, 1);
  assert.ok(out.every((r) => r === out[0]), "alle får samme resultat");
  await analyze("v1.1|NVDA|1261|2026-11-17|1261|2026-11-17");
  assert.equal(computed, 2, "ny bar giver ny beregning");
});

// ── L4 / M2 token bucket ───────────────────────────────────────────────────
test("token bucket: loft pr. nøgle med genopfyldning", () => {
  let t = 0;
  const lim = createLimiter({ capacity: 3, refillPerSec: 1 / 300 }, () => t);
  assert.deepEqual([lim.take("a").ok, lim.take("a").ok, lim.take("a").ok, lim.take("a").ok], [true, true, true, false]);
  assert.equal(lim.take("a").retryAfter, 300);
  assert.equal(lim.take("b").ok, true, "anden bruger er ikke ramt");
  t += 300_000;
  assert.equal(lim.take("a").ok, true);
  assert.equal(lim.take("a").ok, false);
  const small = createLimiter({ capacity: 1, refillPerSec: 1, maxKeys: 2 }, () => t);
  small.take("x");
  small.take("y");
  small.take("z");
  assert.equal(small.size(), 2, "ældste nøgle smides ud");
});

// ── L3 ─────────────────────────────────────────────────────────────────────
test("proxy-matcher: offentlige stier springes over, alt andet tjekkes (Nexts egen matcher)", () => {
  const src = readFileSync(new URL("../src/proxy.ts", import.meta.url), "utf8");
  const m = /matcher:\s*\[\s*"((?:[^"\\]|\\.)*)"/.exec(src);
  assert.ok(m, "matcher fundet i proxy.ts");
  const matcher = JSON.parse(`"${m[1]}"`) as string;
  const require = createRequire(import.meta.url);
  const { getMiddlewareMatchers } = require("next/dist/build/analysis/get-page-static-info");
  const { getMiddlewareRouteMatcher } = require("next/dist/shared/lib/router/utils/middleware-route-matcher");
  const runs = getMiddlewareRouteMatcher(getMiddlewareMatchers(matcher, {})) as (p: string, req: unknown, q: unknown) => boolean;
  const proxied = (p: string) => runs(p, { headers: {} }, {});

  for (const p of ["/login", "/register", "/api/login", "/api/logout", "/api/register", "/api/invite/check", "/api/linkedin/start", "/api/linkedin/callback", "/api/linkedin/pending", "/api/cron/refresh", "/_next/static/chunks/a.js", "/_next/image", "/favicon.ico", "/apple-icon.png", "/manifest.webmanifest", "/sw.js", "/icons/qs-dots-192.png"]) {
    assert.equal(proxied(p), false, `${p} skal være offentlig`);
  }
  for (const p of ["/", "/aktier", "/api/snapshot", "/api/state", "/api/news", "/api/refresh", "/api/equity/analysis", "/api/equity/watchlist", "/api/fx/vol", "/lab", "/lab/x", "/api/lab", "/api/lab/surface", "/api/push", "/api/push/test", "/api/invite/create", "/api/invite", "/api/linkedin/admin", "/api/cron/other", "/registerAdmin", "/login-x", "/loginx", "/api/cronjob", "/api/login2", "/iconsx", "/sw.jsx", "/manifestx"]) {
    assert.equal(proxied(p), true, `${p} skal kræve login`);
  }
});

// ── Kapløb og IPv6 ─────────────────────────────────────────────────────────
test("reserveGate: 30 parallelle forsøg fra én IP → højst IP_MAX slipper igennem", async () => {
  const rows: { key: string; ok: boolean; id: number }[] = [];
  let next = 1;
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3));
  const reserve = async (key: string) => { await tick(); const id = next++; rows.push({ key, ok: false, id }); return id; };
  const count = async (key: string) => { await tick(); return rows.filter((r) => r.key === key && !r.ok).length; };
  const res = await Promise.all(Array.from({ length: 30 }, () => reserveGate(count, reserve, { kind: "owner", ip: "9.9.9.9" })));
  const passed = res.filter((r) => r.gate.ok).length;
  assert.ok(passed <= IP_MAX, `${passed} slap igennem`);
  // Kommer alle forsøg samtidig, kan alle blive afvist (de tæller hinanden med) — det er den sikre side.
  assert.ok(res.every((r) => r.ids.length === 1));
});

test("reserveGate: samme loft som checkGate; brugernavn reserveres også; fejl → 503", async () => {
  const n = new Map<string, number>();
  const reserve = async (key: string) => { n.set(key, (n.get(key) ?? 0) + 1); return n.get(key)!; };
  const count = async (key: string) => n.get(key) ?? 0;
  for (let i = 0; i < IP_MAX; i++) assert.equal((await reserveGate(count, reserve, { kind: "ip", ip: "1.1.1.1" })).gate.ok, true);
  const g = await reserveGate(count, reserve, { kind: "ip", ip: "1.1.1.1" });
  assert.equal(!g.gate.ok && g.gate.status, 429);
  const u = await reserveGate(count, reserve, { kind: "user", ip: "2.2.2.2", username: "anna" });
  assert.equal(u.ids.length, 2);
  assert.equal(n.get(userKey("anna")), 1);
  void USER_WINDOW_MIN;
  const broken = await reserveGate(count, async () => { throw new Error("db nede"); }, { kind: "owner", ip: "3.3.3.3" });
  assert.equal(!broken.gate.ok && broken.gate.status, 503);
});

test("ipKey: IPv6 samles pr. /64, IPv4 uændret", () => {
  assert.equal(ipKey("203.0.113.7"), "203.0.113.7");
  assert.equal(ipKey("ukendt"), "ukendt");
  assert.equal(ipKey("2001:db8:1:2:aaaa::1"), "2001:db8:1:2::/64");
  assert.equal(ipKey("2001:0db8:0001:0002:ffff:eeee:dddd:cccc"), "2001:db8:1:2::/64");
  assert.equal(ipKey("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(ipKey("2001:db8::1"), ipKey("2001:db8::ffff"), "samme /64 → samme nøgle");
  assert.notEqual(ipKey("2001:db8:0:1::1"), ipKey("2001:db8:0:2::1"));
  assert.equal(ipKey("::ffff:198.51.100.2"), "198.51.100.2");
});
