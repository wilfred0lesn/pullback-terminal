// Teksterne i Quants filer oversættes, når de vises: samme tal, samme forbehold, og ingen dansk rest
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { protocolTexts } from "../src/components/lab/round4";
import { labEnglish } from "../src/lib/lab/english";
import { protocolEnglish } from "../src/lib/lab/protocolEnglish";

const DANISH = /[æøåÆØÅ]|\b(og|ikke|efter|handler|Runde|Kig|Venter|Alt|Afvist|vol-styret|eller|siden)\b/;
const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
/** Tallene i en tekst uden tegn og tusindtalskomma, sorteret */
const numbers = (s: string) => (s.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(\.\d+)?/g) ?? []).sort();

test("LAB: hver tekst i lab-status.json er på engelsk med de samme tal", () => {
  const { candidates } = read("../research/lab-status.json") as { candidates: Record<"change" | "origin" | "reason", string>[] };
  for (const c of candidates)
    for (const t of [c.change, c.origin, c.reason]) {
      const en = labEnglish(t);
      assert.doesNotMatch(en, DANISH);
      // Datoer skrives om til "16 Jul 2026"; resten af tallene skal være uændrede
      if (!/\b\d{4}-\d{2}-\d{2}\b/.test(t)) assert.deepEqual(numbers(en), numbers(t), t);
    }
});

test("LAB: strømmenes navne på overfladen er på engelsk", { skip: !existsSync(new URL("../research/lab-surface.json", import.meta.url)) }, () => {
  const { streams } = read("../research/lab-surface.json") as { streams: { label: string }[] };
  for (const s of streams) assert.doesNotMatch(labEnglish(s.label), DANISH);
});

test("LAB: evaluatorens øvrige begrundelser, og en ukendt tekst bliver stående", () => {
  assert.equal(labEnglish("Kig 2 ved n = 90: t -0.41 < 1.645; fortsætter."), "Look 2 at n = 90: t −0.41 < 1.645; continuing.");
  assert.equal(labEnglish("5 kig uden at nå t ≥ 1.645."), "5 looks without reaching t ≥ 1.645.");
  assert.equal(labEnglish("SPRT i gang: log-LR -0.31 mellem -2.20 og 2.20."), "SPRT running: log-LR −0.31 between −2.20 and 2.20.");
  assert.equal(labEnglish("SPRT krydsede nedre grænse (log-LR -2.30 ≤ -2.20) efter 14 observationer."), "The SPRT crossed its lower limit (log-LR −2.30 ≤ −2.20) after 14 observations.");
  assert.equal(labEnglish("Noget helt nyt."), "Noget helt nyt.");
});

test("LAB: protokollen er oversat, og en ændret tekst vises i original", () => {
  const texts = protocolTexts(read("../research/protocol-round4.json"));
  assert.equal(texts.length, 6);
  for (const [i, t] of protocolEnglish(texts).entries()) {
    assert.equal(t.translated, true, t.key);
    assert.doesNotMatch(t.text, DANISH);
    assert.deepEqual(numbers(t.text), numbers(texts[i].text.replace("10 000", "10000")), t.key);
  }
  const changed = { ...texts[0], text: `${texts[0].text} Ny regel.` };
  assert.deepEqual(protocolEnglish([changed]), [changed]);
});
