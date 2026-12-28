// MIN KANT: brugerens nuværende konti til sammenligningen. KUN læsning.
// Konti hentes for sessionens uid, og handler kun for netop de konto-id'er, så andres konti aldrig kan komme med.
import { currentReport, type AnalyzedTrade, type CurrentAccountRow, type CurrentTrading, type CurrentTradeRow } from "../quant/personal";

export interface CurrentSource {
  listAccounts(uid: string | null): Promise<CurrentAccountRow[]>;
  listTrades(accountIds: string[]): Promise<CurrentTradeRow[]>;
}

/** null = konti eller handler kunne ikke læses. Resten af MIN KANT skal virke alligevel. */
export async function currentTrading(uid: string | null, imported: AnalyzedTrade[], src: CurrentSource): Promise<CurrentTrading | null> {
  try {
    const accounts = await src.listAccounts(uid);
    // Ét kald pr. konto: listTrades har et loft på antal rækker, som en travl konto ellers kunne bruge op
    const rows = await Promise.all(accounts.map((a) => src.listTrades([a.id])));
    return { accounts: currentReport(accounts, rows.flat(), imported) };
  } catch (e) {
    console.error("min kant: nuværende konti kunne ikke læses", e instanceof Error ? e.message : e);
    return null;
  }
}
