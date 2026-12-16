// Regler for, om en signeret session stadig gælder (ren logik, enhedstestes).
// Sessionen bærer en versionsnummer "sv". Hæves brugerens version i databasen (log ud overalt), afvises
// alle ældre sessioner. Ejeren har ingen række: versionen kommer fra OWNER_SESSION_VERSION.

export interface UserSessionState {
  exists: boolean;
  sv: number;
}

/** Version i et token. Tokens fra før versionering har ingen: de tæller som 0, så ingen logges ud ved deploy. */
export function tokenVersion(v: unknown): number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0;
}

/** Ejerens version fra miljøet (heltal ≥ 0, ellers 0). Hæves for at logge ejeren ud alle steder. */
export function ownerVersion(env: string | undefined): number {
  const n = Number(env ?? "0");
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

/**
 * Gælder brugerens session stadig? state = null betyder, at databasen ikke kunne svare: så gælder
 * signaturen alene (bevidst; uden database virker ruterne alligevel ikke, og alle ville ellers blive smidt ud).
 */
export function userSessionValid(tokenSv: number, state: UserSessionState | null): boolean {
  if (!state) return true;
  return state.exists && state.sv === tokenSv;
}
