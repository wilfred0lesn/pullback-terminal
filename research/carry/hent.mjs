// Henter Hyperliquids offentlige funding-historik (pr. time) og daglige lys for de 12 mønter i PROTOKOL.md.
// Rå svar gemmes uændret som [tid, fundingRate, premium] og [t, o, h, l, c]. ~3 s pause mellem kald, venter ved 429.
import { existsSync, mkdirSync, writeFileSync, appendFileSync } from "node:fs";
const D = new URL("../../.data/carry/", import.meta.url).pathname;
mkdirSync(D, { recursive: true });
const log = (s) => appendFileSync(D + "log.txt", new Date().toISOString() + " " + s + "\n");
const vent = (ms) => new Promise((ok) => setTimeout(ok, ms));
const q = async (b) => {
  for (let i = 0; ; i++) {
    const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
    if (r.ok) return r.json();
    log(`status ${r.status}, forsøg ${i}`);
    if (i > 8) throw new Error(String(r.status));
    await vent(r.status === 429 ? 30000 * (i + 1) : 10000);
  }
};
const MOENTER = ["BTC", "ETH", "SOL", "XRP", "DOGE", "AVAX", "LINK", "ARB", "OP", "BNB", "LTC", "SUI"];
const nu = Date.now();
for (const m of MOENTER) {
  const f = `${D}funding_${m}.json`;
  if (existsSync(f)) continue;
  const ud = [];
  let fra = Date.UTC(2020, 0, 1);
  for (;;) {
    const r = await q({ type: "fundingHistory", coin: m, startTime: fra, endTime: nu });
    await vent(3000);
    if (!r.length) break;
    for (const x of r) ud.push([x.time, +x.fundingRate, +x.premium]);
    const sidst = r[r.length - 1].time;
    if (sidst + 1 <= fra) break;
    fra = sidst + 1;
    if (r.length < 2) break;
  }
  writeFileSync(f, JSON.stringify(ud));
  log(`${m}: ${ud.length} funding-rækker, ${new Date(ud[0]?.[0]).toISOString()} til ${new Date(ud.at(-1)?.[0]).toISOString()}`);
}
for (const m of MOENTER) {
  const f = `${D}dag_${m}.json`;
  if (existsSync(f)) continue;
  const r = await q({ type: "candleSnapshot", req: { coin: m, interval: "1d", startTime: Date.UTC(2020, 0, 1), endTime: nu } });
  writeFileSync(f, JSON.stringify(r.map((k) => [k.t, +k.o, +k.h, +k.l, +k.c])));
  log(`${m}: ${r.length} dagslys fra ${new Date(r[0]?.t).toISOString()}`);
  await vent(3000);
}
log("færdig");
