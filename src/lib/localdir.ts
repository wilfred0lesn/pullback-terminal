import "server-only";

import { join } from "node:path";

/**
 * Sti i mappen med lokale udviklingsdata (.data). Bruges kun uden database.
 * Mappenavnet sammensættes ved kørsel, så Turbopack ikke opfatter det som en statisk
 * mappe-reference og sporer hele .data (rådata, skærmbilleder) ind i serverbundtet.
 */
export function localDataPath(...parts: string[]): string {
  const dir = process.env.QS_LOCAL_DATA_DIR ?? [".", "data"].join("");
  // Kun brugt i lokal tilstand: stien skal ikke spores ind i server-buildet
  return join(/*turbopackIgnore: true*/ process.cwd(), dir, ...parts);
}
