// Aktieuniverset: ca. S&P 100 + største Nasdaq-navne, mindst 5 pr. sektor.
// Ren data uden server-kode, så både backend og skærme kan slå navne/sektorer op.
//
// sharesOut er et SKØN over antal udestående aktier (alle aktieklasser, ca. 2025-tal) og bruges
// kun til at anslå markedsværdi = antal × kurs (vægte i sektor-heatmap). Kilden på gratisplanen
// har ingen fundamentaldata. Ved aktiesplit skal tallet rettes her.
//
// Kun amerikanske aktier: Twelve Datas gratisplan dækker ikke Nasdaq Copenhagen.

import type { EqSector } from "./types";

export interface EqUniverseEntry {
  sym: string;
  name: string;
  sector: EqSector;
  industry: string;
  /** Visning; erstattes af kildens børskode når den kendes */
  exchange: string;
  ccy: string;
  /** Symbol hos Twelve Data */
  td: string;
  /** Skønnet antal udestående aktier */
  sharesOut: number;
}

const B = 1e9;

// [sym, navn, sektor, industri, børs, aktier i mia.]
type Raw = [string, string, EqSector, string, string, number];

const RAW: Raw[] = [
  // Technology
  ["AAPL", "Apple", "Technology", "Technology Hardware", "NASDAQ", 14.8],
  ["MSFT", "Microsoft", "Technology", "Software", "NASDAQ", 7.43],
  ["NVDA", "NVIDIA", "Technology", "Semiconductors", "NASDAQ", 24.3],
  ["AVGO", "Broadcom", "Technology", "Semiconductors", "NASDAQ", 4.72],
  ["ORCL", "Oracle", "Technology", "Software", "NYSE", 2.84],
  ["CRM", "Salesforce", "Technology", "Software", "NYSE", 0.955],
  ["ADBE", "Adobe", "Technology", "Software", "NASDAQ", 0.42],
  ["AMD", "Advanced Micro Devices", "Technology", "Semiconductors", "NASDAQ", 1.62],
  ["CSCO", "Cisco Systems", "Technology", "Communications Equipment", "NASDAQ", 3.95],
  ["ACN", "Accenture", "Technology", "IT Services", "NYSE", 0.62],
  ["IBM", "IBM", "Technology", "IT Services", "NYSE", 0.93],
  ["INTU", "Intuit", "Technology", "Software", "NASDAQ", 0.28],
  ["QCOM", "Qualcomm", "Technology", "Semiconductors", "NASDAQ", 1.08],
  ["TXN", "Texas Instruments", "Technology", "Semiconductors", "NASDAQ", 0.91],
  ["NOW", "ServiceNow", "Technology", "Software", "NYSE", 1.04],
  ["AMAT", "Applied Materials", "Technology", "Semiconductor Equipment", "NASDAQ", 0.8],
  ["MU", "Micron Technology", "Technology", "Semiconductors", "NASDAQ", 1.12],
  ["INTC", "Intel", "Technology", "Semiconductors", "NASDAQ", 4.9],
  ["PLTR", "Palantir Technologies", "Technology", "Software", "NASDAQ", 2.36],
  ["LRCX", "Lam Research", "Technology", "Semiconductor Equipment", "NASDAQ", 1.27],
  ["KLAC", "KLA", "Technology", "Semiconductor Equipment", "NASDAQ", 0.132],
  ["ADI", "Analog Devices", "Technology", "Semiconductors", "NASDAQ", 0.495],
  ["PANW", "Palo Alto Networks", "Technology", "Software", "NASDAQ", 0.7],
  ["ANET", "Arista Networks", "Technology", "Communications Equipment", "NYSE", 1.26],
  // Communication Services
  ["GOOGL", "Alphabet", "Communication Services", "Interactive Media", "NASDAQ", 12.1],
  ["META", "Meta Platforms", "Communication Services", "Interactive Media", "NASDAQ", 2.52],
  ["NFLX", "Netflix", "Communication Services", "Entertainment", "NASDAQ", 4.25],
  ["DIS", "Walt Disney", "Communication Services", "Entertainment", "NYSE", 1.8],
  ["TMUS", "T-Mobile US", "Communication Services", "Wireless Telecom", "NASDAQ", 1.12],
  ["VZ", "Verizon", "Communication Services", "Diversified Telecom", "NYSE", 4.22],
  ["T", "AT&T", "Communication Services", "Diversified Telecom", "NYSE", 7.15],
  ["CMCSA", "Comcast", "Communication Services", "Media", "NASDAQ", 3.7],
  // Consumer Discretionary
  ["AMZN", "Amazon", "Consumer Discretionary", "Broadline Retail", "NASDAQ", 10.7],
  ["TSLA", "Tesla", "Consumer Discretionary", "Automobiles", "NASDAQ", 3.22],
  ["HD", "Home Depot", "Consumer Discretionary", "Specialty Retail", "NYSE", 0.995],
  ["MCD", "McDonald's", "Consumer Discretionary", "Restaurants", "NYSE", 0.714],
  ["LOW", "Lowe's", "Consumer Discretionary", "Specialty Retail", "NYSE", 0.56],
  ["BKNG", "Booking Holdings", "Consumer Discretionary", "Hotels & Travel", "NASDAQ", 0.0325],
  ["TJX", "TJX Companies", "Consumer Discretionary", "Specialty Retail", "NYSE", 1.11],
  ["NKE", "Nike", "Consumer Discretionary", "Apparel & Footwear", "NYSE", 1.48],
  ["SBUX", "Starbucks", "Consumer Discretionary", "Restaurants", "NASDAQ", 1.14],
  ["GM", "General Motors", "Consumer Discretionary", "Automobiles", "NYSE", 0.95],
  // Consumer Staples
  ["WMT", "Walmart", "Consumer Staples", "Consumer Staples Retail", "NASDAQ", 7.98],
  ["COST", "Costco", "Consumer Staples", "Consumer Staples Retail", "NASDAQ", 0.444],
  ["PG", "Procter & Gamble", "Consumer Staples", "Household Products", "NYSE", 2.34],
  ["KO", "Coca-Cola", "Consumer Staples", "Beverages", "NYSE", 4.3],
  ["PEP", "PepsiCo", "Consumer Staples", "Beverages", "NASDAQ", 1.37],
  ["PM", "Philip Morris", "Consumer Staples", "Tobacco", "NYSE", 1.56],
  ["MO", "Altria", "Consumer Staples", "Tobacco", "NYSE", 1.68],
  ["MDLZ", "Mondelez", "Consumer Staples", "Food Products", "NASDAQ", 1.29],
  ["CL", "Colgate-Palmolive", "Consumer Staples", "Household Products", "NYSE", 0.81],
  // Health Care
  ["LLY", "Eli Lilly", "Health Care", "Pharmaceuticals", "NYSE", 0.897],
  ["UNH", "UnitedHealth", "Health Care", "Managed Health Care", "NYSE", 0.905],
  ["JNJ", "Johnson & Johnson", "Health Care", "Pharmaceuticals", "NYSE", 2.41],
  ["ABBV", "AbbVie", "Health Care", "Biotechnology", "NYSE", 1.77],
  ["MRK", "Merck & Co.", "Health Care", "Pharmaceuticals", "NYSE", 2.5],
  ["TMO", "Thermo Fisher", "Health Care", "Life Sciences Tools", "NYSE", 0.378],
  ["ABT", "Abbott", "Health Care", "Health Care Equipment", "NYSE", 1.74],
  ["ISRG", "Intuitive Surgical", "Health Care", "Health Care Equipment", "NASDAQ", 0.358],
  ["AMGN", "Amgen", "Health Care", "Biotechnology", "NASDAQ", 0.538],
  ["PFE", "Pfizer", "Health Care", "Pharmaceuticals", "NYSE", 5.69],
  ["DHR", "Danaher", "Health Care", "Life Sciences Tools", "NYSE", 0.716],
  ["BMY", "Bristol-Myers Squibb", "Health Care", "Pharmaceuticals", "NYSE", 2.04],
  ["GILD", "Gilead Sciences", "Health Care", "Biotechnology", "NASDAQ", 1.24],
  ["CVS", "CVS Health", "Health Care", "Health Care Providers", "NYSE", 1.27],
  ["MDT", "Medtronic", "Health Care", "Health Care Equipment", "NYSE", 1.28],
  ["AXSM", "Axsome Therapeutics", "Health Care", "Biotechnology", "NASDAQ", 0.05],
  // Financials
  ["BRK.B", "Berkshire Hathaway", "Financials", "Multi-Sector Holdings", "NYSE", 2.16],
  ["JPM", "JPMorgan Chase", "Financials", "Banks", "NYSE", 2.75],
  ["V", "Visa", "Financials", "Payment Processing", "NYSE", 1.95],
  ["MA", "Mastercard", "Financials", "Payment Processing", "NYSE", 0.905],
  ["BAC", "Bank of America", "Financials", "Banks", "NYSE", 7.5],
  ["WFC", "Wells Fargo", "Financials", "Banks", "NYSE", 3.2],
  ["GS", "Goldman Sachs", "Financials", "Capital Markets", "NYSE", 0.305],
  ["MS", "Morgan Stanley", "Financials", "Capital Markets", "NYSE", 1.6],
  ["AXP", "American Express", "Financials", "Consumer Finance", "NYSE", 0.69],
  ["BLK", "BlackRock", "Financials", "Asset Management", "NYSE", 0.155],
  ["C", "Citigroup", "Financials", "Banks", "NYSE", 1.8],
  ["SCHW", "Charles Schwab", "Financials", "Capital Markets", "NYSE", 1.81],
  ["SPGI", "S&P Global", "Financials", "Financial Data & Exchanges", "NYSE", 0.305],
  ["COF", "Capital One", "Financials", "Consumer Finance", "NYSE", 0.64],
  // Industrials
  ["GE", "GE Aerospace", "Industrials", "Aerospace & Defense", "NYSE", 1.06],
  ["CAT", "Caterpillar", "Industrials", "Machinery", "NYSE", 0.468],
  ["RTX", "RTX", "Industrials", "Aerospace & Defense", "NYSE", 1.34],
  ["HON", "Honeywell", "Industrials", "Industrial Conglomerates", "NASDAQ", 0.635],
  ["UNP", "Union Pacific", "Industrials", "Ground Transportation", "NYSE", 0.593],
  ["BA", "Boeing", "Industrials", "Aerospace & Defense", "NYSE", 0.756],
  ["DE", "Deere", "Industrials", "Machinery", "NYSE", 0.27],
  ["LMT", "Lockheed Martin", "Industrials", "Aerospace & Defense", "NYSE", 0.233],
  ["UPS", "United Parcel Service", "Industrials", "Air Freight & Logistics", "NYSE", 0.848],
  ["ETN", "Eaton", "Industrials", "Electrical Equipment", "NYSE", 0.39],
  ["GD", "General Dynamics", "Industrials", "Aerospace & Defense", "NYSE", 0.268],
  ["MMM", "3M", "Industrials", "Industrial Conglomerates", "NYSE", 0.53],
  // Energy
  ["XOM", "Exxon Mobil", "Energy", "Integrated Oil & Gas", "NYSE", 4.26],
  ["CVX", "Chevron", "Energy", "Integrated Oil & Gas", "NYSE", 2.0],
  ["COP", "ConocoPhillips", "Energy", "Oil & Gas E&P", "NYSE", 1.25],
  ["EOG", "EOG Resources", "Energy", "Oil & Gas E&P", "NYSE", 0.545],
  ["SLB", "SLB", "Energy", "Energy Equipment & Services", "NYSE", 1.49],
  ["MPC", "Marathon Petroleum", "Energy", "Oil & Gas Refining", "NYSE", 0.3],
  ["PSX", "Phillips 66", "Energy", "Oil & Gas Refining", "NYSE", 0.405],
  ["OXY", "Occidental Petroleum", "Energy", "Oil & Gas E&P", "NYSE", 0.985],
  // Materials
  ["LIN", "Linde", "Materials", "Chemicals", "NASDAQ", 0.467],
  ["SHW", "Sherwin-Williams", "Materials", "Chemicals", "NYSE", 0.25],
  ["APD", "Air Products", "Materials", "Chemicals", "NYSE", 0.222],
  ["ECL", "Ecolab", "Materials", "Chemicals", "NYSE", 0.283],
  ["FCX", "Freeport-McMoRan", "Materials", "Metals & Mining", "NYSE", 1.44],
  ["NEM", "Newmont", "Materials", "Metals & Mining", "NYSE", 1.1],
  ["NUE", "Nucor", "Materials", "Steel", "NYSE", 0.23],
  ["DOW", "Dow", "Materials", "Chemicals", "NYSE", 0.71],
  // Utilities
  ["NEE", "NextEra Energy", "Utilities", "Electric Utilities", "NYSE", 2.06],
  ["SO", "Southern Company", "Utilities", "Electric Utilities", "NYSE", 1.1],
  ["DUK", "Duke Energy", "Utilities", "Electric Utilities", "NYSE", 0.777],
  ["CEG", "Constellation Energy", "Utilities", "Electric Utilities", "NASDAQ", 0.36],
  ["AEP", "American Electric Power", "Utilities", "Electric Utilities", "NASDAQ", 0.535],
  ["D", "Dominion Energy", "Utilities", "Multi-Utilities", "NYSE", 0.853],
  ["SRE", "Sempra", "Utilities", "Multi-Utilities", "NYSE", 0.653],
  ["EXC", "Exelon", "Utilities", "Electric Utilities", "NASDAQ", 1.01],
  // Real Estate
  ["PLD", "Prologis", "Real Estate", "Industrial REITs", "NYSE", 0.928],
  ["AMT", "American Tower", "Real Estate", "Telecom Tower REITs", "NYSE", 0.468],
  ["EQIX", "Equinix", "Real Estate", "Data Center REITs", "NASDAQ", 0.098],
  ["WELL", "Welltower", "Real Estate", "Health Care REITs", "NYSE", 0.67],
  ["SPG", "Simon Property", "Real Estate", "Retail REITs", "NYSE", 0.326],
  ["O", "Realty Income", "Real Estate", "Retail REITs", "NYSE", 0.9],
  ["PSA", "Public Storage", "Real Estate", "Self-Storage REITs", "NYSE", 0.175],
  ["CCI", "Crown Castle", "Real Estate", "Telecom Tower REITs", "NYSE", 0.435],
];

export const EQ_UNIVERSE: readonly EqUniverseEntry[] = RAW.map(([sym, name, sector, industry, exchange, shares]) => ({
  sym,
  name,
  sector,
  industry,
  exchange,
  ccy: "USD",
  td: sym,
  sharesOut: Math.round(shares * B),
}));

/**
 * Benchmark til analyserne (beta, korrelation). Hentes i samme natlige job som aktierne, men er IKKE en del af
 * universet, så den aldrig vises som aktie i varmekort, screener eller brancher.
 */
export const EQ_BENCHMARK: EqUniverseEntry = {
  sym: "SPY",
  name: "SPDR S&P 500 ETF",
  sector: "Financials",
  industry: "ETF",
  exchange: "NYSE ARCA",
  ccy: "USD",
  td: "SPY",
  sharesOut: 0,
};

/** Alt der hentes om natten: universet + benchmark */
export const EQ_FETCH: readonly EqUniverseEntry[] = [...EQ_UNIVERSE, EQ_BENCHMARK];

const BY_SYM = new Map(EQ_UNIVERSE.map((u) => [u.sym, u]));

/** Slå et symbol op i universet (store bogstaver). Returnerer null for alt andet. */
export function eqLookup(sym: string | null | undefined): EqUniverseEntry | null {
  if (typeof sym !== "string" || sym.length > 12) return null;
  return BY_SYM.get(sym.trim().toUpperCase()) ?? null;
}

/** Som eqLookup, men accepterer også benchmark (SPY). Bruges af analyse- og favoritruter. */
export function eqLookupAny(sym: string | null | undefined): EqUniverseEntry | null {
  if (typeof sym === "string" && sym.trim().toUpperCase() === EQ_BENCHMARK.sym) return EQ_BENCHMARK;
  return eqLookup(sym);
}
