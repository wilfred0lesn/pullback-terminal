// fetch, der tager pænt imod serverens hastighedsgrænse: ved 429 ventes der det antal sekunder,
// serveren beder om (Retry-After), og så prøves der igen, højst `tries` gange i alt. 429 er derfor
// aldrig en fejl eller et log-ud i brugerfladen, kun "vent et øjeblik".

export const BUSY_TEXT = "Serveren har travlt lige nu. Vent et øjeblik, og prøv igen.";

/** Fejl, når serveren stadig svarer 429 efter de tilladte forsøg. Vises roligt, ikke som en fejl. */
export class BusyError extends Error {
  constructor() {
    super(BUSY_TEXT);
    this.name = "BusyError";
  }
}

/** Ventetid fra Retry-After (sekunder eller HTTP-dato), holdt mellem 1 og 30 sekunder; 5 sekunder, hvis den mangler. */
export function retryAfterMs(res: Response, now = Date.now()): number {
  const h = res.headers.get("Retry-After")?.trim() ?? "";
  let s = h && /^\d+(\.\d+)?$/.test(h) ? Number(h) : NaN;
  if (!Number.isFinite(s) && h) {
    const at = Date.parse(h);
    if (Number.isFinite(at)) s = (at - now) / 1000;
  }
  if (!Number.isFinite(s)) s = 5;
  return Math.round(Math.min(30, Math.max(1, s)) * 1000);
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Afbrudt", "AbortError"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new DOMException("Afbrudt", "AbortError"));
      },
      { once: true },
    );
  });

export interface PoliteOpts {
  /** Antal forsøg i alt (standard 3) */
  tries?: number;
  /** Afbryder både kaldet og ventetiden (fx når komponenten forsvinder), så der ikke kommer kald bagefter */
  signal?: AbortSignal;
  /** Kaldes, når der ventes på serveren, så brugerfladen kan vise "vent et øjeblik" */
  onWait?: (ms: number) => void;
}

/** Som fetch, men venter og prøver igen ved 429. Returnerer det sidste svar (kan stadig være 429). */
export async function politeFetch(url: string, init: RequestInit = {}, opts: PoliteOpts = {}): Promise<Response> {
  const tries = Math.max(1, opts.tries ?? 3);
  for (let i = 1; ; i++) {
    const res = await fetch(url, { ...init, signal: opts.signal ?? init.signal });
    if (res.status !== 429 || i >= tries) return res;
    const ms = retryAfterMs(res);
    opts.onWait?.(ms);
    await wait(ms, opts.signal);
  }
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";
