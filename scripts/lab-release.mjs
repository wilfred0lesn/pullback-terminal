// Frozen releases of the LAB morning job, so the job never runs half-finished edits from the working tree.
//   node scripts/lab-release.mjs create [--allow-package=name@version]   copy + LAB tests + manifest; does NOT activate
//   node scripts/lab-release.mjs activate <id>     verify, then point "current" at it
//   node scripts/lab-release.mjs rollback          verify the previously active release, then point "current" at it
//   node scripts/lab-release.mjs verify <folder>   used by lab-daily.sh before anything else runs
//   node scripts/lab-release.mjs list
// Releases live in ~/Library/Application Support/ftmo-qs-lab/releases/<id>; <id> is the first 16 hex digits of the
// manifest's sha256. Data and secrets are NOT copied: the job links the project's .env.local and .data at run time.
// This protects against accidental edits. It is not a defence against someone who can write to this user's files.
// Plain node, no dependencies.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

const PROJECT = realpathSync(process.env.LAB_PROJECT ?? resolve(import.meta.dirname, ".."));
const BASE = process.env.LAB_RELEASE_BASE ?? join(homedir(), "Library/Application Support/ftmo-qs-lab");
const RELEASES = join(BASE, "releases");
const CURRENT = join(BASE, "current");
const HISTORY = join(BASE, "history.log");
const MANIFEST = "lab-release.json";
/** Only the research files the job and its tests read; drafts and results are not spread into releases */
const RESEARCH = ["protocol.json", "protocol-round3.json", "forward-candidates.json", "forward-candidates.sha256", "round4-candidates.json", "round4-candidates.sha256", "round4-frozen.json", "protocol-round4.json", "results-round4-insample.json"];
const COPY = ["src", "scripts", "tests", ...RESEARCH.map((f) => `research/${f}`), "package.json", "package-lock.json", "tsconfig.json"];
/** Written by the job itself, so not part of the frozen copy (the job takes them from the project) */
const OUTPUTS = ["research/lab-status.json", "research/lab-surface.json", "research/lab-runlog.json"];
/** Static data the job reads from the project: pinned by hash, not copied */
const INPUTS = ["bars.json", "bars-holdout.json", "bars-fresh.json", "rates", "td-daily/insample"];
/** node_modules: only what the job needs, with their dependencies from package-lock.json */
const SEEDS = ["tsx", "@supabase/supabase-js", "react", "react-dom", "next"]; // the last three: labSurface.test.ts loads a page component
/** Large native add-ons that only a build or image optimisation needs */
const SKIP = /^(@next\/swc-|@img\/|sharp$)/;
const lockDiff = [];

class Refused extends Error {}
const fail = (m) => {
  throw new Refused(m);
};
const sha = (b) => createHash("sha256").update(b).digest("hex");
const shaFile = (f) => sha(readFileSync(f));
const isDot = (p) => /(^|\/)\.(env|DS_Store|git)/.test(p);

/** Every file and symlink below dir, sorted, as relative paths. */
function walk(dir, rel = "") {
  const out = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, p));
    else out.push(p);
  }
  return out;
}
function entry(dir, p) {
  const f = join(dir, p);
  const st = lstatSync(f);
  if (st.isSymbolicLink()) return { link: readlinkSync(f) };
  return { sha256: shaFile(f), x: Boolean(st.mode & 0o100) };
}
function inputHashes(project) {
  const out = {};
  for (const i of INPUTS) {
    const f = join(project, ".data", i);
    for (const p of statSync(f).isDirectory() ? walk(f).filter((x) => !isDot(x)).map((x) => `${i}/${x}`) : [i]) out[p] = shaFile(join(project, ".data", p));
  }
  return out;
}
function packages() {
  const lock = JSON.parse(readFileSync(join(PROJECT, "package-lock.json"), "utf8")).packages;
  const seen = new Set();
  const todo = [...SEEDS];
  while (todo.length) {
    const n = todo.pop();
    const l = lock[`node_modules/${n}`];
    if (!l || seen.has(n) || SKIP.test(n) || !existsSync(join(PROJECT, "node_modules", n))) continue;
    const have = JSON.parse(readFileSync(join(PROJECT, "node_modules", n, "package.json"), "utf8")).version;
    // Frozen as installed, but a difference from the lockfile must be accepted by name; it is recorded in the manifest
    if (have !== l.version) {
      if (!process.argv.includes(`--allow-package=${n}@${have}`)) fail(`node_modules/${n} is ${have}, package-lock.json says ${l.version}: run npm ci, or create --allow-package=${n}@${have}`);
      lockDiff.push({ package: n, installed: have, lock: l.version });
    }
    seen.add(n);
    todo.push(...Object.keys(l.dependencies ?? {}), ...Object.keys(l.optionalDependencies ?? {}));
  }
  for (const s of SEEDS) if (!seen.has(s)) fail(`package ${s} not found`);
  return [...seen].sort();
}
/** Values from .env.local that must never appear in a release (compared in memory, never printed). */
function secrets() {
  const f = join(PROJECT, ".env.local");
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8").split("\n").filter((l) => /^[A-Z0-9_]*(KEY|SECRET|TOKEN|PASSWORD|PASS|HASH)[A-Z0-9_]*=/.test(l)).map((l) => l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")).filter((v) => v.length >= 12);
}

/** Node looks for packages in every folder above too; one found there would bypass the frozen copy. */
function nodeModulesAbove(dir) {
  for (let d = dirname(dir); ; d = dirname(d)) {
    if (existsSync(join(d, "node_modules"))) return join(d, "node_modules");
    if (d === dirname(d)) return null;
  }
}

/** Returns the problems (empty = ok). */
function check(dir) {
  const mf = join(dir, MANIFEST);
  if (!existsSync(mf)) return ["no manifest"];
  const raw = readFileSync(mf);
  if (basename(dir) !== sha(raw).slice(0, 16)) return [`manifest does not match the release id ${basename(dir)}`];
  const m = JSON.parse(raw);
  const out = [];
  const above = nodeModulesAbove(dir);
  if (above) out.push(`${above} would bypass the frozen packages`);
  const files = walk(dir).filter((p) => p !== MANIFEST);
  for (const p of files) if (!m.files[p]) out.push(`extra file ${p}`);
  const have = new Set(files);
  for (const [p, want] of Object.entries(m.files)) {
    if (!have.has(p)) out.push(`missing file ${p}`);
    else if (JSON.stringify(entry(dir, p)) !== JSON.stringify(want)) out.push(`changed file ${p}`);
  }
  if (process.version !== m.node.version || shaFile(process.execPath) !== m.node.sha256) out.push(`node is ${process.version}, not the released ${m.node.version} binary`);
  let now = {};
  try {
    now = inputHashes(m.project);
  } catch (e) {
    out.push(`data: ${e.code ?? e.message}`);
  }
  for (const p of new Set([...Object.keys(m.inputs), ...Object.keys(now)])) if (m.inputs[p] !== now[p]) out.push(`data changed: .data/${p}`);
  return out;
}

function seal(dir) {
  for (const p of walk(dir)) {
    const f = join(dir, p);
    if (!lstatSync(f).isSymbolicLink()) chmodSync(f, lstatSync(f).mode & 0o555);
  }
}

function create() {
  mkdirSync(RELEASES, { recursive: true, mode: 0o700 });
  const tmp = join(BASE, `creating.${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  if (nodeModulesAbove(tmp)) fail(`${nodeModulesAbove(tmp)} would bypass the frozen packages; choose another folder`);
  mkdirSync(tmp, { mode: 0o700 });
  try {
    mkdirSync(join(tmp, "research"));
    for (const c of COPY) cpSync(realpathSync(join(PROJECT, c)), join(tmp, c), { recursive: true, verbatimSymlinks: true, filter: (s) => !isDot(relative(PROJECT, s)) });
    for (const o of OUTPUTS) rmSync(join(tmp, o), { force: true });
    const pk = packages();
    for (const n of pk) {
      mkdirSync(dirname(join(tmp, "node_modules", n)), { recursive: true });
      cpSync(realpathSync(join(PROJECT, "node_modules", n)), join(tmp, "node_modules", n), { recursive: true, verbatimSymlinks: true });
    }
    mkdirSync(join(tmp, "node_modules/.bin"), { recursive: true });
    symlinkSync("../tsx/dist/cli.mjs", join(tmp, "node_modules/.bin/tsx"));
    for (const p of walk(tmp)) {
      const f = join(tmp, p);
      if (/(^|\/)\.env/.test(p)) fail(`${p} must not be in a release`);
      if (lstatSync(f).isSymbolicLink() && !resolve(dirname(f), readlinkSync(f)).startsWith(`${tmp}/`)) fail(`symlink ${p} points outside the release`);
    }
    const sec = secrets();
    for (const p of walk(tmp)) {
      const f = join(tmp, p);
      if (lstatSync(f).isSymbolicLink()) continue;
      const body = readFileSync(f);
      if (sec.some((s) => body.includes(s))) fail(`${p} contains a value from .env.local`);
    }
    // LAB tests on the copy itself, with the project's current output files put in for the run only
    for (const o of OUTPUTS) cpSync(join(PROJECT, o), join(tmp, o));
    const tests = readdirSync(join(tmp, "tests")).filter((f) => /^lab.*\.test\.ts$/.test(f) || f === "round4-surface.test.ts").map((f) => `tests/${f}`);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(SUPABASE|NODE_TEST)/.test(k)));
    const t = spawnSync(join(tmp, "node_modules/.bin/tsx"), ["--test", ...tests], { cwd: tmp, env, encoding: "utf8" });
    if (t.status !== 0) {
      console.error((t.stdout + t.stderr).split("\n").slice(-80).join("\n"));
      fail("LAB tests failed on the copy; nothing released");
    }
    for (const o of OUTPUTS) rmSync(join(tmp, o));
    seal(tmp);
    const files = Object.fromEntries(walk(tmp).map((p) => [p, entry(tmp, p)]));
    const raw = JSON.stringify({ created: new Date().toISOString(), project: PROJECT, node: { version: process.version, sha256: shaFile(process.execPath) }, packages: pk, lockDiff, inputs: inputHashes(PROJECT), files }, null, 1) + "\n";
    writeFileSync(join(tmp, MANIFEST), raw, { mode: 0o444 });
    const id = sha(raw).slice(0, 16);
    renameSync(tmp, join(RELEASES, id));
    const bad = check(join(RELEASES, id));
    if (bad.length) fail(`new release does not verify: ${bad.slice(0, 5).join("; ")}`);
    console.log(`RELEASE: created ${id} (${Object.keys(files).length} files, ${pk.length} packages). Not active. Next: activate ${id}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const active = () => (existsSync(CURRENT) ? basename(readlinkSync(CURRENT)) : null);
function activate(id, what) {
  if (!/^[0-9a-f]{16}$/.test(id ?? "")) fail("give a release id (see list)");
  const bad = existsSync(join(RELEASES, id)) ? check(join(RELEASES, id)) : ["no such release"];
  if (bad.length) fail(`${id} refused: ${bad.slice(0, 10).join("; ")}`);
  const before = active();
  // rename over the old symlink, so "current" always points at a whole release
  const tmp = `${CURRENT}.${process.pid}`;
  symlinkSync(join("releases", id), tmp);
  renameSync(tmp, CURRENT);
  appendFileSync(HISTORY, `${new Date().toISOString()} ${what} ${before ?? "-"} ${id}\n`);
  console.log(`RELEASE: current is ${id} (was ${before ?? "none"})`);
}
function rollback() {
  const now = active();
  const rows = existsSync(HISTORY) ? readFileSync(HISTORY, "utf8").trim().split("\n").map((l) => l.split(" ")) : [];
  // the release that was active when the current one was activated
  const last = rows.filter((r) => r[1] === "activate" && r[3] === now && r[2] !== "-" && r[2] !== now).at(-1);
  if (!last) fail("no earlier release to roll back to");
  activate(last[2], "rollback");
}

function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "create") create();
  else if (cmd === "activate") activate(arg, "activate");
  else if (cmd === "rollback") rollback();
  else if (cmd === "verify") {
    const bad = check(realpathSync(arg));
    for (const b of bad.slice(0, 20)) console.error(`RELEASE: ${b}`);
    if (bad.length) fail("refused");
    console.log(`RELEASE: ${basename(realpathSync(arg))} verified`);
  } else if (cmd === "list") for (const r of existsSync(RELEASES) ? readdirSync(RELEASES) : []) console.log(`${r}${r === active() ? " (current)" : ""}`);
  else fail("usage: create | activate <id> | rollback | verify <folder> | list");
}

try {
  main();
} catch (e) {
  console.error(`RELEASE: ${e instanceof Refused ? e.message : e.stack}`);
  process.exit(1);
}
