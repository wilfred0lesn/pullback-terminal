// scripts/lab-publish.ts (og rækkefølgen i scripts/lab-daily.sh): en dårlig fil må aldrig nå databasen.
// Scriptet køres i en midlertidig mappe uden den rigtige .env.local og uden SUPABASE_* (eller mod en falsk lokal server),
// så intet her kan skrive til en rigtig database. Id-listen testes i tests/lab-check.test.ts.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LAB_MOCK } from "../src/components/lab/mock";

const ROOT = join(import.meta.dirname, "..");
const status = { asOf: "2026-11-26", candidates: LAB_MOCK };
const surface = {
  asOf: "2026-11-26",
  months: ["2026-01", "2026-02"],
  streams: [
    { id: "T01", family: "C", label: "A" },
    { id: "T02", family: "C", label: "B" },
  ],
  sharpe12: [
    [1, null],
    [0.5, 2],
  ],
};

function makeSandbox(st: unknown, su: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "lab-publish-"));
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "research"));
  copyFileSync(join(ROOT, "scripts/lab-publish.ts"), join(dir, "scripts/lab-publish.ts"));
  for (const f of ["src", "node_modules", "package.json", "tsconfig.json"]) symlinkSync(join(ROOT, f), join(dir, f));
  writeFileSync(join(dir, "research/lab-status.json"), JSON.stringify(st));
  writeFileSync(join(dir, "research/lab-surface.json"), JSON.stringify(su));
  return dir;
}

async function sandboxAsync<T>(st: unknown, su: unknown, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = makeSandbox(st, su);
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("SUPABASE") || k.startsWith("NODE_TEST")) delete env[k];
  return env;
}

function publish(st: unknown, su: unknown, ...args: string[]) {
  const dir = makeSandbox(st, su);
  try {
    const r = spawnSync(join(ROOT, "node_modules/.bin/tsx"), [join(dir, "scripts/lab-publish.ts"), ...args], { cwd: dir, env: cleanEnv(), encoding: "utf8", timeout: 30_000 });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("lab-publish: gyldige filer består tørkørslen", () => {
  const r = publish(status, surface);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Dry run: nothing written/);
});

test("lab-publish --yes: gyldige filer når frem til databaseklienten (kontrol af de næste tests)", () => {
  const r = publish(status, surface, "--yes");
  assert.equal(r.code, 1);
  assert.match(r.out, /\.env\.local/, "stopper først ved den manglende .env.local");
});

test("lab-publish --yes: dubleret/ugyldig strøm, ugyldig kandidat eller manglende asOf afvises FØR databasen", () => {
  const dup = { ...surface, streams: [surface.streams[0], surface.streams[0]] };
  const noId = { ...surface, streams: [surface.streams[0], { id: "", family: "C", label: "B" }] };
  const badRow = { ...surface, sharpe12: [[1, null], [0.5]] };
  const dims = { ...surface, sharpe12: [[1, null]] };
  for (const [name, st, su, re] of [
    ["dubleret strøm", status, dup, /lab-surface\.json: 1 invalid entries/],
    ["strøm uden id", status, noId, /lab-surface\.json: 1 invalid entries/],
    ["række med forkert længde", status, badRow, /lab-surface\.json: 1 invalid entries/],
    ["rækker ≠ strømme", status, dims, /lab-surface\.json: 1 invalid entries/],
    ["ugyldig kandidat", { ...status, candidates: [...LAB_MOCK, { id: "x" }] }, surface, /lab-status\.json: 1 invalid entries/],
    ["surface uden asOf", status, { ...surface, asOf: null }, /lab-surface\.json: asOf missing/],
  ] as const) {
    for (const args of [["--yes"], ["--yes", "--force"]]) {
      const r = publish(st, su, ...args);
      assert.equal(r.code, 1, `${name}: ${r.out}`);
      assert.match(r.out, re, name);
      assert.doesNotMatch(r.out, /\.env\.local|database row|written/, `${name}: må ikke nå databasen`);
    }
  }
});

test("lab-publish --yes: begge rækker skrives i ÉT kald og læses tilbage (falsk lokal database)", async () => {
  const rows = new Map<string, unknown>();
  const posts: { id: string }[][] = [];
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const json = (x: unknown) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(x));
      };
      if (req.method === "POST") {
        const list = JSON.parse(body) as { id: string; payload: unknown }[];
        posts.push(list);
        for (const r of list) rows.set(r.id, r.payload);
        res.statusCode = 201;
        return res.end();
      }
      const id = /id=eq\.([a-z_]+)/.exec(req.url ?? "")?.[1] ?? "";
      json(rows.has(id) ? [{ payload: rows.get(id) }] : []);
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const r = await sandboxAsync(status, surface, async (dir) => {
      writeFileSync(join(dir, ".env.local"), "");
      const child = spawn(join(ROOT, "node_modules/.bin/tsx"), [join(dir, "scripts/lab-publish.ts"), "--yes"], { cwd: dir, env: { ...cleanEnv(), SUPABASE_URL: url, SUPABASE_SECRET_KEY: "test" } });
      let out = "";
      child.stdout.on("data", (c) => (out += c));
      child.stderr.on("data", (c) => (out += c));
      const code = await new Promise((res) => child.on("close", res));
      return { code, out };
    });
    assert.equal(r.code, 0, r.out);
    assert.equal(posts.length, 1, "ét kald");
    assert.deepEqual(posts[0].map((x) => x.id).sort(), ["lab_status", "lab_surface"]);
    assert.deepEqual(rows.get("lab_surface"), surface);
  } finally {
    srv.close();
  }
});

test("lab-daily.sh: kontrollen kører før installation og publish, og aldrig --force", () => {
  const sh = readFileSync(join(ROOT, "scripts/lab-daily.sh"), "utf8").replace(/^#.*$/gm, "");
  const at = ["scripts/lab-refresh.ts", "--test tests/lab", "scripts/lab-check.ts", "STEP=install", "scripts/lab-publish.ts --yes"].map((s) => sh.indexOf(s));
  assert.ok(at.every((x, i) => x > (at[i - 1] ?? 0)), String(at));
  assert.ok(!sh.includes("--force"));
  assert.ok(!sh.includes("holdout-pre2012"));
});
