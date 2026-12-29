// Ord, der ligger på dansk i databasen (fra terminalen, MT5-journalen og ældre handler). De gemmes, som de altid er gemt, og vises på engelsk.

/** Årsager til en lukning, i den rækkefølge de kan vælges. Værdien er den, der gemmes. */
export const CLOSE_REASONS = ["Model-exit", "Tidsstop", "Stop-loss", "PASS", "Manuel"] as const;

const EXIT: Record<string, string> = { "Model-exit": "Model exit", Tidsstop: "Time stop", "Stop-loss": "Stop loss", Manuel: "Manual", PASS: "Passed" };
/** Årsagen til en lukning. Ukendt tekst vises, som den er. */
export const exitReason = (raw: string | null | undefined): string => (raw ? (EXIT[raw] ?? raw) : "–");

/** Koder, der er danske ord. De virker stadig, men skærmen viser det engelske alias fra functions.ts. */
const CODE: Record<string, string> = { FASE: "PHASE", OPDATER: "REFRESH", LOGUD: "LOGOUT", NY: "NEW", HELD: "LUCK", TID: "TIME", KANT: "EDGE", AKT: "EQ" };
export const codeText = (code: string): string => code.replace(/[A-Z]+/g, (w) => CODE[w] ?? w);
