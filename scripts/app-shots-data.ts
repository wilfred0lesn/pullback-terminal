// SYNTETISKE dagsbars til scripts/app-shots.mjs (samme opdigtede kurser som /lab-ui). Skriver .data/bars.json (gitignored) og overskriver aldrig en eksisterende fil.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { demoSeries } from "../src/lib/labui/fixtures";

const dir = join(import.meta.dirname, "..", ".data");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "bars.json"), JSON.stringify(demoSeries()), { flag: "wx" });
console.log("ok");
