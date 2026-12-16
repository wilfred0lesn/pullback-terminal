// Statisk mapping ticker → SPDR-sektor-ETF. Ukendte tickers giver "ukendt" (gyldigt udfald).
export const SECTOR_ETFS = ["XLK", "XLF", "XLE", "XLV", "XLY", "XLP", "XLI", "XLB", "XLU", "XLRE", "XLC"] as const;
export type SectorEtf = (typeof SECTOR_ETFS)[number];

const MAP: Record<string, SectorEtf> = {
  // Teknologi
  AAPL: "XLK", MSFT: "XLK", NVDA: "XLK", AVGO: "XLK", ORCL: "XLK", CRM: "XLK", ADBE: "XLK", AMD: "XLK", INTC: "XLK", CSCO: "XLK", QCOM: "XLK", TXN: "XLK", IBM: "XLK", NOW: "XLK", MU: "XLK", AMAT: "XLK", ASML: "XLK", TSM: "XLK", PLTR: "XLK",
  // Kommunikation
  GOOGL: "XLC", GOOG: "XLC", META: "XLC", NFLX: "XLC", DIS: "XLC", T: "XLC", VZ: "XLC", CMCSA: "XLC", TMUS: "XLC",
  // Forbrug, cyklisk
  AMZN: "XLY", TSLA: "XLY", HD: "XLY", MCD: "XLY", NKE: "XLY", SBUX: "XLY", LOW: "XLY", BKNG: "XLY",
  // Forbrug, defensiv
  WMT: "XLP", PG: "XLP", KO: "XLP", PEP: "XLP", COST: "XLP", PM: "XLP", MO: "XLP",
  // Finans
  JPM: "XLF", BAC: "XLF", WFC: "XLF", GS: "XLF", MS: "XLF", C: "XLF", V: "XLF", MA: "XLF", AXP: "XLF", BLK: "XLF", "BRK.B": "XLF",
  // Energi
  XOM: "XLE", CVX: "XLE", COP: "XLE", SLB: "XLE", EOG: "XLE", OXY: "XLE",
  // Sundhed
  NVO: "XLV", LLY: "XLV", UNH: "XLV", JNJ: "XLV", PFE: "XLV", MRK: "XLV", ABBV: "XLV", TMO: "XLV", ABT: "XLV", AZN: "XLV",
  // Industri
  CAT: "XLI", BA: "XLI", GE: "XLI", HON: "XLI", UPS: "XLI", RTX: "XLI", LMT: "XLI", DE: "XLI",
  // Materialer
  LIN: "XLB", FCX: "XLB", NEM: "XLB", DOW: "XLB",
  // Forsyning
  NEE: "XLU", DUK: "XLU", SO: "XLU",
  // Ejendomme
  PLD: "XLRE", AMT: "XLRE", O: "XLRE",
};

export function sectorEtf(ticker: string): SectorEtf | "ukendt" {
  return MAP[ticker.toUpperCase()] ?? "ukendt";
}
