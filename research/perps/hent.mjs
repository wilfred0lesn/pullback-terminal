// Henter Hyperliquids offentlige lys for alle aktive perps. Grænse: 1.200 vægt/min; et kald med 5.000 lys vejer cirka 104.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
const D = new URL("../../.data/hl/", import.meta.url).pathname;
const q = async (b) => {
  for (let i = 0; ; i++) {
    const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
    if (r.ok) return r.json();
    if (i > 5) throw new Error(String(r.status));
    await new Promise((ok) => setTimeout(ok, 15000));
  }
};
const now = Date.now();
const [m, c] = await q({ type: "metaAndAssetCtxs" });
const u = m.universe.map((x, i) => ({ n: x.name, lev: x.maxLeverage, del: x.isDelisted, v: +c[i].dayNtlVlm })).filter((x) => !x.del).sort((a, b) => b.v - a.v);
writeFileSync(D + "univers.json", JSON.stringify(u));
for (const [iv, ms] of [["1h", 36e5], ["15m", 9e5]]) {
  mkdirSync(D + iv, { recursive: true });
  for (const x of u) {
    const f = `${D}${iv}/${x.n.replace(/\W/g, "_")}.json`;
    if (existsSync(f)) continue;
    const r = await q({ type: "candleSnapshot", req: { coin: x.n, interval: iv, startTime: now - 5000 * ms, endTime: now } });
    // t, o, h, l, c, omsætning i dollars; det sidste lys er ikke lukket
    writeFileSync(f, JSON.stringify(r.slice(0, -1).map((k) => [k.t, +k.o, +k.h, +k.l, +k.c, +k.v * +k.c])));
    await new Promise((ok) => setTimeout(ok, 5600));
  }
  console.log(iv, "færdig");
}
