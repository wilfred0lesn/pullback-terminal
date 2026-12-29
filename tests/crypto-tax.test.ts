// CRYPTO · skattelog: FIFO, perps, manglende priser, fletning, CSV og afvisning af hemmeligheder (ren logik).
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, classifyInput, csvCell, DRAFT, dkTime, fifoCsv, fromFill, logCsv, merge, parseNbRates, rateOn, readState, symbol, toCsv, USDC, yearCsv, type Chain, type Entry, type HlFill, type Perp, type TaxState } from "../src/lib/crypto/tax";
import { parseSolanaTx, type SolTx } from "../src/lib/crypto/tax-solana";

const A = "WaLLet1111111111111111111111111111111111111";
const X = "MintX111111111111111111111111111111111111111";
const at = (d: string) => Date.parse(`${d}Z`);
/** 7 kr. pr. USD hver dag i 2025-2026, undtagen 31/12 2025 (som hos Nationalbanken) */
const rates: [string, number][] = [];
for (let t = at("2025-01-01T00:00:00"); t < at("2027-01-01T00:00:00"); t += 86400000) {
  const d = new Date(t).toISOString().slice(0, 10);
  if (d !== "2025-12-31") rates.push([d, 7]);
}
const chain = (id: string, t: string, kind: Chain["kind"], out: [string, number][], inn: [string, number][], extra: Partial<Chain> = {}): Chain => ({
  id, t: at(t), addr: A, ref: id, src: "sol", kind, out: out.map(([a, q]) => ({ a, q })), in: inn.map(([a, q]) => ({ a, q })), fees: [], ...extra,
});
const NOW = at("2026-06-01T12:00:00");

test("FIFO: kendt facit med delsalg, gevinst og tab hver for sig", () => {
  const entries: Entry[] = [
    chain("dep", "2025-02-01T10:00:00", "in", [], [["USDC", 1000]]),
    chain("b1", "2025-03-01T10:00:00", "swap", [["USDC", 100]], [[X, 10]]),
    chain("b2", "2025-03-02T10:00:00", "swap", [["USDC", 300]], [[X, 10]]),
    chain("s1", "2025-04-01T10:00:00", "swap", [[X, 15]], [["USDC", 600]]),
    chain("s2", "2025-05-01T10:00:00", "swap", [[X, 5]], [["USDC", 50]]),
  ];
  const r = buildReport({ entries, rates, marks: {} }, NOW);
  const s = r.sum(2025);
  assert.equal(Math.round(s.gains), 2450); // (2800−700) + (1400−1050)
  assert.equal(Math.round(s.losses), 700); // 350 − 1050
  assert.equal(s.unknown, 0);
  assert.equal(Math.round(s.stable), 0); // fast kurs: USDC giver hverken gevinst eller tab
  assert.equal(s.review, 1); // kun indbetalingen
  const m = r.matches.filter((x) => x.sell === "s1");
  assert.deepEqual(m.map((x) => [x.buy, x.q, Math.round(x.gain!)]), [["b1", 10, 2100], ["b2", 5, 350]]);
  const fifo = fifoCsv(r, 2025).split("\r\n");
  assert.match(fifo[1], /^s1;b1;Mint…1111;MintX1+;10;2025-03-01 11:00:00;2025-04-01 12:00:00;700;2800;2100;0;false$/);
  assert.ok(fifo.some((l) => l.endsWith(";0;700;false")));
});

test("stablecoins: lagerprincip ved årsskiftet", () => {
  const entries: Entry[] = [chain("dep", "2025-02-01T10:00:00", "in", [], [["USDC", 100]])];
  const r = buildReport({ entries, rates: [["2025-02-01", 7], ["2025-12-30", 6.5]], marks: {} }, NOW);
  assert.equal(Math.round(r.sum(2025).stable), -50);
  assert.ok(r.rows.some((x) => x.type === "YEAR_END_MARK" && x.coin === "USDC" && x.fx?.day === "2025-12-30"));
});

test("perps: delvise fills, indgangskurs, gebyr, funding og åben position 31/12", () => {
  const p = (id: string, t: string, side: 1 | -1, sz: number, px: number, start: number, pnl: number, dir: string): Perp => ({ id, t: at(t), addr: "0xa", ref: id, kind: "perp", coin: "BTC", side, sz, px, start, pnl, fee: 1, feeA: "USDC", dir });
  const entries: Entry[] = [
    p("o1", "2025-03-01T10:00:00", 1, 1, 100, 0, 0, "Open Long"),
    p("o2", "2025-03-01T11:00:00", 1, 1, 200, 1, 0, "Open Long"),
    p("c1", "2025-03-02T10:00:00", -1, 1.5, 300, 2, 225, "Close Long"),
    { id: "f1", t: at("2025-03-03T00:00:00"), addr: "0xa", ref: "", kind: "funding", coin: "BTC", usd: 10 },
  ];
  const r = buildReport({ entries, rates, marks: { "2025:BTC": 400 } }, NOW);
  assert.equal(r.rows.find((x) => x.id === "c1")?.entry, 150);
  assert.equal(r.rows.find((x) => x.id === "c1")?.type, "PERP_CLOSE");
  const s = r.sum(2025);
  assert.equal(Math.round(s.realised), 1575);
  assert.equal(Math.round(s.perpFees), 21);
  assert.equal(Math.round(s.funding), 70);
  assert.equal(Math.round(s.openEnd), 875); // 0,5 × (400 − 150) × 7
  assert.equal(Math.round(s.fc), 1575 + 70 - 21 + 875);
  assert.equal(Math.round(r.sum(2026).openStart), 875);
  assert.equal(Math.round(r.sum(2026).fc), -875);
  // Uden kurs 31/12 bliver den åbne position markeret og efterspurgt
  const no = buildReport({ entries, rates, marks: {} }, NOW);
  assert.deepEqual(no.needMarks, [{ year: 2025, coin: "BTC" }]);
  assert.equal(no.sum(2025).openEnd, 0);
  assert.ok(no.sum(2025).review >= 1 && no.sum(2026).review >= 1);
});

test("Hyperliquid: fill læses som perp, closedPnl er før gebyr", () => {
  const f: HlFill = { coin: "LDO", px: "0.22692", sz: "430.2", side: "A", time: at("2026-12-01T10:00:00"), startPosition: "1000", dir: "Close Long", closedPnl: "6.306732", hash: "0xh", tid: 7, fee: "0.014057", feeToken: "USDC" };
  const e = fromFill(f, "0xa") as Perp;
  assert.equal(e.kind, "perp");
  assert.equal(e.side, -1);
  assert.equal(e.pnl, 6.306732);
  assert.equal(e.id, `hl:0xa:${f.time}:LDO:7:A`);
  const spot = fromFill({ ...f, coin: "@107", side: "B", feeToken: "HYPE" }, "0xa", { "@107": ["HYPE", "USDC"] }) as Chain;
  assert.equal(spot.kind, "swap");
  assert.equal(spot.out[0].a, "USDC");
  assert.ok(Math.abs(spot.in[0].q - (430.2 - 0.014057)) < 1e-9);
});

test("manglende priser: bliver markeret, aldrig gættet eller sat til nul", () => {
  const entries: Entry[] = [
    chain("b", "2025-03-01T10:00:00", "swap", [["SOL", 1]], [[X, 10]]), // ingen SOL-pris
    chain("s", "2025-03-02T10:00:00", "swap", [[X, 10]], [["USDC", 500]]),
  ];
  const r = buildReport({ entries, rates, marks: {} }, NOW);
  const s = r.sum(2025);
  assert.equal(s.gains, 0);
  assert.equal(s.unknown, 2); // SOL uden historik og X uden købspris
  assert.equal(Math.round(s.unknownProceeds), 3500);
  assert.equal(r.rows.find((x) => x.id === "b")?.dkk, null);
  assert.ok(r.rows.find((x) => x.id === "s")?.review);
  const withPrice = buildReport({ entries: [{ ...entries[0], solUsd: 150 } as Entry, entries[1]], rates, marks: {} }, NOW);
  assert.equal(Math.round(withPrice.sum(2025).gains), 3500 - 1050);
  // Ingen valutakurs: hele rækken mangler kroner
  const nofx = buildReport({ entries, rates: [], marks: {} }, NOW);
  assert.equal(nofx.rows.find((x) => x.id === "s")?.dkk, null);
  assert.ok(nofx.rows.find((x) => x.id === "s")?.notes.includes("Exchange rate is missing"));
});

test("overførsler: ind uden købspris, intern mellem egne wallets", () => {
  const B = "WaLLet2222222222222222222222222222222222222";
  const entries: Entry[] = [
    chain("in", "2025-03-01T10:00:00", "in", [], [[X, 5]]),
    { ...chain("o", "2025-03-02T10:00:00", "out", [[X, 5]], []), ref: "sig" },
    { ...chain("i", "2025-03-02T10:00:00", "in", [], [[X, 5]]), ref: "sig", addr: B },
  ];
  const r = buildReport({ entries, rates, marks: {} }, NOW);
  assert.equal(r.rows.find((x) => x.id === "in")?.type, "DEPOSIT");
  assert.ok(r.rows.find((x) => x.id === "in")?.review);
  assert.equal(r.rows.find((x) => x.id === "o")?.type, "INTERNAL_TRANSFER");
  assert.equal(r.rows.find((x) => x.id === "i")?.type, "INTERNAL_TRANSFER");
});

test("fletning: samme id én gang, kendt SOL-pris bevares, gemt log overlever genindlæsning", () => {
  const a = chain("x", "2025-03-01T10:00:00", "swap", [["SOL", 1]], [[X, 1]], { solUsd: 100 });
  const b = chain("x", "2025-03-01T10:00:00", "swap", [["SOL", 1]], [[X, 1]]);
  const c = chain("y", "2025-03-01T09:00:00", "fee", [], []);
  const m = merge([a], [b, c, c]);
  assert.deepEqual(m.map((e) => e.id), ["y", "x"]);
  assert.equal((m[1] as Chain).solUsd, 100);
  const s: TaxState = { v: 1, addrs: [{ a: USDC, k: "sol" }], entries: m.map((e) => ({ ...e, addr: USDC })), scans: {}, rates, marks: {}, cut: [], syncedAt: null };
  const back = readState(JSON.stringify(s));
  assert.equal(back?.entries.length, 2);
  const junk = JSON.parse(JSON.stringify(s));
  junk.entries.push({ id: "bad", t: "nu" }, { ...junk.entries[0], id: "z", kind: "steal" });
  junk.addrs.push({ a: "abandon ".repeat(12), k: "sol" });
  const clean = readState(JSON.stringify(junk));
  assert.equal(clean?.entries.length, 2);
  assert.equal(clean?.addrs.length, 1);
  assert.equal(readState("{"), null);
  assert.equal(readState('{"v":2}'), null);
});

test("CSV: dansk Excel, BOM, komma og værn mod formler", () => {
  assert.equal(csvCell(1234.5), "1234,5");
  assert.equal(csvCell(-0.000001), "-0,000001");
  assert.equal(csvCell(-0), "0");
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(NaN), "");
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("+1"), "'+1");
  assert.equal(csvCell("-2"), "'-2");
  assert.equal(csvCell("@107"), "'@107");
  assert.equal(csvCell("a;b"), '"a;b"');
  assert.equal(csvCell("ny\nlinje"), '"ny\nlinje"');
  const csv = toCsv([["a", 1.5], ["b", null]]);
  assert.ok(csv.startsWith("\uFEFFa;1,5\r\n"));
  const r = buildReport({ entries: [chain("b1", "2025-12-31T23:30:00", "swap", [["USDC", 100]], [[X, 10]])], rates, marks: {} }, NOW);
  // 23:30 UTC nytårsaften er 00:30 dansk tid: hører til 2026
  assert.equal(r.rows.find((x) => x.id === "b1")?.year, 2026);
  assert.equal(dkTime(at("2025-07-01T10:00:00")), "2025-07-01 12:00:00");
  const log = logCsv(r, 2026).split("\r\n");
  assert.equal(log[0].split(";").length, 37);
  assert.ok(log[0].startsWith("\uFEFFevent_id;timestamp_utc;timestamp_dk;income_year"));
  assert.ok(log[1].includes(";SWAP;SPOT+FC;USDC;" + USDC + ";100;"));
  assert.ok(log.some((l) => l.includes(DRAFT)));
  const y = yearCsv(r, 2026, NOW);
  assert.ok(y.includes("rubrik_346_eller_434") && y.includes(DRAFT));
});

test("årsoversigtens nøgler ligger fast, så gamle og nye filer passer sammen", () => {
  const r = buildReport({ entries: [], rates, marks: {} }, NOW);
  const keys = yearCsv(r, 2026, NOW).replace("\uFEFF", "").trim().split("\r\n").map((l) => l.split(";")[0]);
  assert.deepEqual(keys, "felt income_year status rubrik_20_spot_gevinst rubrik_58_spot_tab salg_uden_koebspris_antal salg_uden_koebspris_salgssum fc_stable_netto fc_perp_realiseret fc_perp_funding fc_perp_fees fc_perp_urealiseret_primo fc_perp_urealiseret_ultimo fc_andre_kontrakter_manuel fc_netto fc_tidligere_nettogevinster_rest_manuel fc_tab_primo_manuel rubrik_346_eller_434 rubrik_85_tab_ultimo netvaerksgebyrer_spot antal_needs_review beregnet_at".split(" "));
});

test("hemmeligheder afvises, offentlige adresser godtages", () => {
  assert.deepEqual(classifyInput(` ${USDC} `), { kind: "sol", address: USDC });
  assert.deepEqual(classifyInput("0x000000000000000000000000000000000000dEaD"), { kind: "evm", address: "0x000000000000000000000000000000000000dead" });
  const words = "abandon ability able about above absent absorb abstract absurd abuse access accident";
  assert.equal(classifyInput(words).kind, "secret");
  assert.equal(classifyInput("a".repeat(64).replace(/a/g, "f")).kind, "secret");
  assert.equal(classifyInput(`0x${"1".repeat(64)}`).kind, "secret");
  assert.equal(classifyInput("[12,34,56,78]").kind, "secret");
  assert.equal(classifyInput("5".repeat(87) + "J").kind, "secret"); // 64 bytes i base58
  assert.equal(classifyInput("hej").kind, "bad");
  assert.equal(classifyInput(USDC.slice(0, 30)).kind, "bad");
});

test("Solana: bytte, indpakket SOL, overførsel og mislykket transaktion", () => {
  const W = USDC.replace("EPj", "WWW"); // bare en 32-bytes streng som wallet
  const tb = (i: number, mint: string, amount: string, decimals = 6, owner = W) => ({ accountIndex: i, mint, owner, uiTokenAmount: { amount, decimals } });
  const tx = (meta: Partial<NonNullable<SolTx["meta"]>>, signer = true): SolTx => ({
    blockTime: 1760000000, slot: 5,
    meta: { err: null, fee: 5000, preBalances: [2e9, 0, 0], postBalances: [2e9, 0, 0], preTokenBalances: [], postTokenBalances: [], ...meta },
    transaction: { message: { accountKeys: [{ pubkey: W, signer }, { pubkey: "Other", signer: false }, { pubkey: "Acc", signer: false }] } },
  });
  // SOL → USDC, nyt tokenkonto-depositum regnes med i SOL-saldoen og går lige op
  const buy = parseSolanaTx("s1", tx({ postBalances: [1.5e9 - 5000 - 2039280, 0, 2039280], postTokenBalances: [tb(2, USDC, "50000000")] }), W, 0)!;
  assert.equal(buy.kind, "swap");
  assert.deepEqual(buy.out, [{ a: "SOL", q: 0.5 }]);
  assert.deepEqual(buy.in, [{ a: "USDC", q: 50 }]);
  assert.deepEqual(buy.fees, [{ a: "SOL", q: 0.000005 }]);
  assert.equal(buy.t, 1760000000000);
  // Token → SOL via indpakket SOL i en midlertidig konto
  const sell = parseSolanaTx("s2", tx({ preTokenBalances: [tb(2, X, "1000", 3)], postTokenBalances: [tb(2, X, "0", 3)], postBalances: [2.25e9 - 5000, 0, 0], preBalances: [2e9, 0, 0] }), W, 0)!;
  assert.equal(sell.kind, "swap");
  assert.deepEqual(sell.out, [{ a: X, q: 1 }]);
  assert.equal(sell.in[0].a, "SOL");
  assert.ok(Math.abs(sell.in[0].q - 0.25) < 1e-12);
  // Modtaget uden at underskrive: overførsel ind
  const got = parseSolanaTx("s3", tx({ fee: 5000, preTokenBalances: [tb(2, X, "0", 3)], postTokenBalances: [tb(2, X, "5000", 3)] }, false), W, 0)!;
  assert.equal(got.kind, "in");
  // Mislykket: kun gebyr
  const fail = parseSolanaTx("s4", tx({ err: { x: 1 }, postBalances: [2e9 - 5000, 0, 0] }), W, 0)!;
  assert.equal(fail.kind, "fee");
  // Ingen ændring og ikke betaler: ingen hændelse
  assert.equal(parseSolanaTx("s5", { ...tx({}), transaction: { message: { accountKeys: [{ pubkey: "Other", signer: true }, { pubkey: W, signer: false }] } } }, W, 0), null);
  // Kan ikke læses: står i loggen
  assert.equal(parseSolanaTx("s6", { ...tx({}), meta: null }, W, 1760000000000)?.kind, "other");
});

test("valuta: Nationalbanken pr. 100 USD, seneste bankdag før", () => {
  const r = parseNbRates({ currencyRatesList: [{ currency: { isoCode: "USD" }, date: "2026-12-18T00:00:00", rate: 698.39 }, { currency: { isoCode: "USD" }, date: "2026-12-17T00:00:00", rate: 697.96 }, { currency: { isoCode: "EUR" }, date: "2026-12-16T00:00:00", rate: 746 }] });
  assert.deepEqual(r, [["2026-12-17", 6.9796], ["2026-12-18", 6.9839]]);
  assert.deepEqual(rateOn(r, "2026-12-20"), { day: "2026-12-18", r: 6.9839 });
  assert.equal(rateOn(r, "2026-12-16"), null);
  assert.equal(rateOn(r, "2027-01-30"), null);
  assert.equal(parseNbRates(null).length, 0);
});

test("gamle danske noter: vises på engelsk i rapport og CSV, men loggen selv er uændret", () => {
  const old = "Transaktionen mislykkedes, men kostede gebyr";
  const entries = [chain("f", "2025-03-01T10:00:00", "fee", [], [], { note: old })];
  const r = buildReport({ entries, rates, marks: {} }, NOW);
  assert.deepEqual(r.rows.find((x) => x.id === "f")?.notes, ["The transaction failed but still cost a fee"]);
  assert.ok(!logCsv(r, 2025).includes(old));
  assert.equal((entries[0] as Chain).note, old);
  // Ukendt modpart er en gemt nøgle; kun navnet på skærmen er på engelsk
  assert.equal(symbol("HL:@107-modpart"), "HL:@107-counterpart");
});
