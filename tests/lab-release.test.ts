// scripts/lab-release.mjs verify: jobbet må kun køre fra en uændret, frossen udgave. Alt foregår i en midlertidig mappe.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const verify = (dir: string) => {
  const r = spawnSync(process.execPath, [join(ROOT, "scripts/lab-release.mjs"), "verify", dir], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

function fixture(fn: (release: string, project: string) => void) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "lab-release-")));
  try {
    const project = join(base, "project");
    const inputs: Record<string, string> = {};
    for (const p of ["bars.json", "bars-holdout.json", "bars-fresh.json", "rates/a.csv", "td-daily/insample/A.json"]) {
      const f = join(project, ".data", p);
      mkdirSync(join(f, ".."), { recursive: true });
      writeFileSync(f, p);
      inputs[p] = sha(p);
    }
    const raw = JSON.stringify({ project, node: { version: process.version, sha256: sha(readFileSync(process.execPath)) }, inputs, files: { "scripts/a.ts": { sha256: sha("a"), x: false } } });
    const release = join(base, sha(raw).slice(0, 16));
    mkdirSync(join(release, "scripts"), { recursive: true });
    writeFileSync(join(release, "scripts/a.ts"), "a", { mode: 0o644 });
    writeFileSync(join(release, "lab-release.json"), raw);
    fn(release, project);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test("lab-release: uændret udgave godkendes", () => {
  fixture((r) => {
    const v = verify(r);
    assert.equal(v.code, 0, v.out);
  });
});

test("lab-release: ændret, ekstra eller manglende fil, ændret manifest eller ændrede data afvises", () => {
  for (const [re, change] of [
    [/changed file scripts\/a\.ts/, (r: string) => writeFileSync(join(r, "scripts/a.ts"), "b")],
    [/extra file scripts\/b\.ts/, (r: string) => writeFileSync(join(r, "scripts/b.ts"), "b")],
    [/missing file scripts\/a\.ts/, (r: string) => rmSync(join(r, "scripts/a.ts"))],
    [/manifest does not match/, (r: string) => writeFileSync(join(r, "lab-release.json"), readFileSync(join(r, "lab-release.json"), "utf8") + " ")],
    [/no manifest/, (r: string) => rmSync(join(r, "lab-release.json"))],
    [/data changed: \.data\/bars\.json/, (_r: string, p: string) => writeFileSync(join(p, ".data/bars.json"), "x")],
    [/node_modules would bypass/, (r: string) => mkdirSync(join(r, "../node_modules"))],
    [/data changed: \.data\/rates\/b\.csv/, (_r: string, p: string) => writeFileSync(join(p, ".data/rates/b.csv"), "x")],
  ] as [RegExp, (r: string, p: string) => void][]) {
    fixture((r, p) => {
      change(r, p);
      const v = verify(r);
      assert.equal(v.code, 1, String(re));
      assert.match(v.out, re);
    });
  }
});

test("lab-daily.sh: manifestet kontrolleres før alt andet, og hemmeligheder linkes, aldrig kopieres", () => {
  const sh = readFileSync(join(ROOT, "scripts/lab-daily.sh"), "utf8").replace(/^#.*$/gm, "");
  const v = sh.indexOf("lab-release.mjs verify");
  assert.ok(v > 0 && ["flock", "cp -R", "lab-refresh.ts", "lab-publish.ts"].every((s) => sh.indexOf(s) > v));
  assert.match(sh, /ln -s "\$ROOT\/\.env\.local"/);
  assert.doesNotMatch(sh, /cp[^\n]*\.env/);
});

test("plist-forslaget peger på den aktive udgave", () => {
  const p = readFileSync(join(ROOT, "scripts/launchd/com.ftmo-qs.lab-daily.plist"), "utf8");
  assert.match(p, /ftmo-qs-lab\/current\/scripts\/lab-daily\.sh<\/string>/);
});
