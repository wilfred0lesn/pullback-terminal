// Henter Coinbase Exchanges offentlige daglige lys (UTC). Højst 300 pr. kald, nyeste først: [tid, lav, høj, åbning, luk, omsætning].
import { mkdirSync, writeFileSync } from "node:fs";
const D = new URL("../../.data/trend/", import.meta.url).pathname, DAG = 864e5;
mkdirSync(D, { recursive: true });
const vent = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function q(p, a, b) {
  const url = `https://api.exchange.coinbase.com/products/${p}/candles?granularity=86400&start=${new Date(a).toISOString()}&end=${new Date(b).toISOString()}`;
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { "User-Agent": "research-script" } });
    if (r.ok) return r.json();
    if (i > 6) throw new Error(p + " " + r.status);
    await vent(r.status === 429 ? 5000 * (i + 1) : 2000);
  }
}
const idag = Math.floor(Date.now() / DAG) * DAG; // dagens lys er ikke lukket
for (const p of ["BTC-USD", "ETH-USD", "SOL-USD"]) {
  const alle = new Map();
  let tomme = 0;
  for (let slut = idag - DAG; tomme < 3; slut -= 300 * DAG) {
    const r = await q(p, slut - 299 * DAG, slut);
    await vent(500);
    if (!r.length) { tomme++; continue; }
    tomme = 0;
    for (const [t, l, h, o, c, v] of r) if (t * 1000 < idag) alle.set(t * 1000, [t * 1000, o, h, l, c, v]);
  }
  const ud = [...alle.values()].sort((a, b) => a[0] - b[0]);
  writeFileSync(D + p + ".json", JSON.stringify(ud)); // t, o, h, l, c, omsætning
  console.log(p, ud.length, new Date(ud[0][0]).toISOString().slice(0, 10), new Date(ud.at(-1)[0]).toISOString().slice(0, 10));
}
