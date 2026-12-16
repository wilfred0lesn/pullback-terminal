// Runde 4 HOLD-OUT: Twelve Data dagsbars 2001-01-01 … 2011-12-31 for 28 par → .data/holdout-pre2012/
// Kør KUN efter at research/protocol-round4.json er forseglet og head-master har givet go:
//   npx tsx scripts/fetch-holdout-pre2012.ts
// Scriptet udskriver ALDRIG priser. Filerne må ingen åbne, før analysescriptet læser dem én gang.
import { cli } from "./td-daily";

cli("holdout");
