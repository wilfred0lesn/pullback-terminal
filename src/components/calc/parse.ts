// Tal, som de tastes eller kopieres fra skærmen (også med det rigtige minustegn). Samme regler som Fmt.parse og Fmt.parseMoney i appen. Ugyldig tekst giver NaN og bliver aldrig gættet.

const clean = (text: string, drop: RegExp) => text.replace(drop, "").replace(/^[−–]/, "-").replace(/^\+(?=[\d.,])/, "");

/** En kurs, pips eller en procent. Ét skilletegn er altid decimaltegnet: "1.07048" og "1,07048". Er begge der, er det sidste decimaltegnet. */
export function parseNumber(text: string): number {
  const s = clean(text, /[\s$%]/g);
  if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) return Number(s.replace(/,/g, ""));
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."));
  return /^-?(\d+([.,]\d*)?|[.,]\d+)$/.test(s) ? Number(s.replace(",", ".")) : NaN;
}

/** Et beløb eller et antal. Hele grupper på præcis tre cifre er tusinder: "10,000", "10.000" og "1,234,567". "0.500" er stadig en halv. */
export function parseMoney(text: string): number {
  const s = clean(text, /[\s$]/g);
  return /^-?[1-9]\d{0,2}((,\d{3})+|(\.\d{3})+)$/.test(s) ? Number(s.replace(/[.,]/g, "")) : parseNumber(s);
}
