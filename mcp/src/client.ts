// HTTP-klienten: kun GET, kun tre faste stier, kun til den server brugeren har logget ind på.
// Ingen afhængigheder ud over Node, så filen kan testes uden mcp/node_modules.

export const ALLOWED_PATHS = ["/api/dashboard", "/api/mt5", "/api/news"] as const;
export type ApiPath = (typeof ALLOWED_PATHS)[number];

export const SESSION_COOKIE = "qs_session";
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 5_000_000;
/** Overblikket genbruges så længe, så flere spørgsmål i træk kun giver ét kald */
export const DASHBOARD_CACHE_MS = 60_000;
const DEFAULT_RETRY_S = 30;
const MAX_RETRY_S = 3600;

export interface Session {
  /** Kun protokol, vært og port, fx https://eksempel.dk */
  server: string;
  /** Værdien af cookien qs_session */
  cookie: string;
}

export type ApiErrorKind = "login" | "forbidden" | "rate" | "offline" | "timeout" | "redirect" | "server";

/** Fejl med en engelsk tekst, der kan vises direkte. Teksten indeholder aldrig cookien. */
export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export const LOGIN_HELP = "Open Terminal on the Mac, go to the project's mcp folder, and run: npm run login";

/** Cookie-værdier må ikke kunne bryde en header. JWT'er bruger kun disse tegn. */
export const validCookie = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9._~+/=-]{8,1500}$/.test(x);

/** Gør en indtastet adresse til en ren origin. null = ugyldig. http tillades kun til denne maskine. */
export function normalizeServer(text: string): string | null {
  const s = text.trim();
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (u.username || u.password || !u.hostname) return null;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  return u.protocol === "https:" || (u.protocol === "http:" && local) ? u.origin : null;
}

/** Retry-After som sekunder eller dato. Mangler eller er den ugyldig, ventes der 30 sekunder. */
export function retryAfterSeconds(header: string | null, now: number): number {
  const h = header?.trim() ?? "";
  const s = /^\d+$/.test(h) ? Number(h) : (Date.parse(h) - now) / 1000;
  return Number.isFinite(s) ? Math.min(MAX_RETRY_S, Math.max(1, Math.ceil(s))) : DEFAULT_RETRY_S;
}

/** Fejl fra fetch uden detaljer, som kunne afsløre noget om forespørgslen */
export function networkError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return new ApiError("timeout", "The trading terminal did not answer in time. Try again shortly.");
  return new ApiError("offline", "Could not connect to the trading terminal. Check the internet connection and the server address. There is no data to show.");
}

export const isRedirect = (r: Response) => r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400);

export async function readCapped(r: Response): Promise<string> {
  if (!r.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new ApiError("server", "The answer from the trading terminal was too large and was rejected.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export interface ApiOptions {
  /** Læses ved hvert kald, så et nyt login virker uden genstart */
  session: () => Promise<Session | null>;
  timeoutMs?: number;
  now?: () => number;
}

export type ApiGet = (path: ApiPath) => Promise<Record<string, unknown>>;

export function createApi({ session, timeoutMs = TIMEOUT_MS, now = Date.now }: ApiOptions): ApiGet {
  /** Efter 429 sendes intet til samme sti, før ventetiden er gået */
  const blockedUntil = new Map<ApiPath, number>();
  const rateError = (seconds: number) => new ApiError("rate", `Too many requests to the trading terminal. Wait ${seconds} seconds before trying again.`);

  /** Seneste overblik, kun i hukommelsen og kun for samme login */
  let cached: { key: string; at: number; body: Promise<Record<string, unknown>> } | null = null;

  return async (path) => {
    if (!ALLOWED_PATHS.includes(path)) throw new ApiError("server", "That path is not allowed.");
    const s = await session();
    const server = s && normalizeServer(s.server);
    if (!s || !server || !validCookie(s.cookie)) throw new ApiError("login", `You are not logged in to the trading terminal. ${LOGIN_HELP}`);
    if (path !== "/api/dashboard") return load(path, server, s.cookie);

    const key = `${server} ${s.cookie}`;
    if (cached?.key === key && now() - cached.at < DASHBOARD_CACHE_MS) return cached.body;
    const entry = { key, at: now(), body: load(path, server, s.cookie) };
    cached = entry;
    // Fejl gemmes ikke
    entry.body.catch(() => {
      if (cached === entry) cached = null;
    });
    return entry.body;
  };

  async function load(path: ApiPath, server: string, cookie: string): Promise<Record<string, unknown>> {
    const wait = (blockedUntil.get(path) ?? 0) - now();
    if (wait > 0) throw rateError(Math.ceil(wait / 1000));
    try {
      const r = await fetch(server + path, {
        method: "GET",
        redirect: "manual", // cookien må aldrig følge med til en anden adresse
        cache: "no-store",
        headers: { accept: "application/json", cookie: `${SESSION_COOKIE}=${cookie}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (isRedirect(r)) throw new ApiError("redirect", `The server redirected to another address, which is not followed. ${LOGIN_HELP}`);
      if (r.status === 401) throw new ApiError("login", `Your login to the trading terminal has expired. ${LOGIN_HELP}`);
      if (r.status === 403) throw new ApiError("forbidden", "Only the terminal's owner can see this data.");
      if (r.status === 429) {
        const seconds = retryAfterSeconds(r.headers.get("retry-after"), now());
        blockedUntil.set(path, now() + seconds * 1000);
        throw rateError(seconds);
      }
      if (!r.ok) throw new ApiError("server", `The trading terminal answered with an error (HTTP ${r.status}). There is no data to show.`);
      const text = await readCapped(r);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
      if (!body || typeof body !== "object" || (body as { ok?: unknown }).ok !== true) throw new ApiError("server", "The trading terminal answered in an unknown format. There is no data to show.");
      return body as Record<string, unknown>;
    } catch (e) {
      throw networkError(e);
    }
  }
}
