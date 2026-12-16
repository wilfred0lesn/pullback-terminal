// Spærring mod gætteri på login, registrering og invitationskoder. Ren logik: tællingen og skrivningen
// sendes ind, så reglerne kan enhedstestes uden database.
//
// Tre tællere i auth_attempts (kolonnen ip bruges som nøgle, så der ikke kræves nogen migration):
//   <ip>        forkerte forsøg fra én IP                 (8 pr. 15 min)
//   u:<navn>    forkerte forsøg mod ét brugernavn         (10 pr. 15 min, uanset IP)
//   owner       forkerte forsøg på ejerens adgangskode    (kun ADVARSEL ved 50 pr. time i alt, ingen spærring)
// Ejeren spærres bevidst ikke globalt: ellers kunne enhver låse ejeren ude med 50 forkerte gæt. Adgangskoden er
// lang, så gætteri er urealistisk; IP-loftet bremser den enkelte angriber, og ejeren får besked ved et angreb.
// Kan tællingen ikke læses (databasen nede/langsom), afvises forsøget ("fail closed").

export const IP_MAX = 8;
export const IP_WINDOW_MIN = 15;
export const USER_MAX = 10;
export const USER_WINDOW_MIN = 15;
/** Antal forkerte ejer-forsøg pr. time, der udløser en advarsel (ikke en spærring) */
export const OWNER_MAX = 50;
export const OWNER_WINDOW_MIN = 60;
/** Højst én advarsel til ejeren pr. time */
export const ALERT_WINDOW_MIN = 60;

export const OWNER_KEY = "owner";
export const ALERT_KEY = "owner-alert";
export const userKey = (username: string) => `u:${username}`;

/** Antal forkerte forsøg for en nøgle inden for de seneste `minutes` minutter. Må gerne kaste. */
export type CountFails = (key: string, minutes: number) => Promise<number>;
/** Gem et forkert forsøg for en nøgle. */
export type RecordFail = (key: string) => Promise<void>;

export type GuardTarget =
  /** Login med brugernavn (inviteret bruger) */
  | { kind: "user"; ip: string; username: string }
  /** Login med ejerens adgangskode */
  | { kind: "owner"; ip: string }
  /** Registrering og tjek af invitationskode: kun IP-tælleren */
  | { kind: "ip"; ip: string };

export type Gate = { ok: true } | { ok: false; status: 429 | 503; error: string };

const TOO_MANY = (min: number): Gate => ({ ok: false, status: 429, error: `For mange forsøg. Prøv igen om ${min} minutter.` });
export const UNAVAILABLE: Gate = { ok: false, status: 503, error: "Login er midlertidigt utilgængeligt. Prøv igen om lidt." };

/** Må forsøget gå videre? Læses tællingen ikke, svares 503 (fail closed). Ejeren har kun IP-loftet. */
export async function checkGate(count: CountFails, t: GuardTarget): Promise<Gate> {
  try {
    const [ip, other] = await Promise.all([
      count(t.ip, IP_WINDOW_MIN),
      t.kind === "user" ? count(userKey(t.username), USER_WINDOW_MIN) : Promise.resolve(0),
    ]);
    if (ip >= IP_MAX) return TOO_MANY(IP_WINDOW_MIN);
    if (t.kind === "user" && other >= USER_MAX) return TOO_MANY(USER_WINDOW_MIN);
    return { ok: true };
  } catch {
    return UNAVAILABLE;
  }
}

/** Gem et forsøg som "forkert" med det samme og giv dets id tilbage (så et vellykket forsøg kan markeres bagefter). */
export type Reserve = (key: string) => Promise<number>;

/**
 * Som checkGate, men uden kapløb: forsøget skrives i tællerne FØR de læses, så tællingen også rummer dette
 * og alle samtidige forsøg. Højst IP_MAX (hhv. USER_MAX) forsøg pr. vindue kan derfor slippe igennem, også
 * når mange sendes parallelt. Lykkes forsøget, markeres de returnerede id'er som ok (de tæller så ikke).
 * Fejler skrivning eller læsning, afvises forsøget (fail closed).
 */
export async function reserveGate(count: CountFails, reserve: Reserve, t: GuardTarget): Promise<{ gate: Gate; ids: number[] }> {
  let ids: number[] = [];
  try {
    ids = await Promise.all([reserve(t.ip), ...(t.kind === "user" ? [reserve(userKey(t.username))] : [])]);
    const [ip, other] = await Promise.all([
      count(t.ip, IP_WINDOW_MIN),
      t.kind === "user" ? count(userKey(t.username), USER_WINDOW_MIN) : Promise.resolve(0),
    ]);
    // Tællingen indeholder dette forsøg, så grænsen er "> MAX" (samme loft som checkGates ">= MAX" før forsøget)
    if (ip > IP_MAX) return { gate: TOO_MANY(IP_WINDOW_MIN), ids };
    if (t.kind === "user" && other > USER_MAX) return { gate: TOO_MANY(USER_WINDOW_MIN), ids };
    return { gate: { ok: true }, ids };
  } catch {
    return { gate: UNAVAILABLE, ids };
  }
}

/**
 * Nøglen for en IP i tællerne. IPv6 samles pr. /64-net, fordi én kunde typisk råder over et helt /64 og ellers
 * kunne skifte adresse for hvert gæt. IPv4 (og "ukendt") bruges som de er.
 */
export function ipKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const v4 = ip.lastIndexOf(".") > ip.lastIndexOf(":"); // fx ::ffff:1.2.3.4
  if (v4) return ip.slice(ip.lastIndexOf(":") + 1);
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const tl = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - tl.length)).fill("0"), ...tl] : h;
  if (groups.length !== 8) return ip;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/**
 * Gem et forkert forsøg i de relevante tællere. Når ejerens advarselsgrænse nås, får ejeren én advarsel
 * (højst én pr. time). Skrivefejl sluges: selve afvisningen af forsøget er allerede sket.
 * Returnerer true, hvis der blev sendt en advarsel.
 */
export async function recordFailure(
  count: CountFails,
  record: RecordFail,
  t: GuardTarget,
  alertOwner: () => Promise<void>,
  opts: { reserved?: boolean } = {},
): Promise<boolean> {
  try {
    // Er forsøget allerede reserveret (reserveGate), står IP- og brugernavnstællerne der i forvejen.
    if (opts.reserved) await (t.kind === "owner" ? record(OWNER_KEY) : Promise.resolve());
    else await Promise.all([record(t.ip), t.kind === "user" ? record(userKey(t.username)) : t.kind === "owner" ? record(OWNER_KEY) : Promise.resolve()]);
    if (t.kind !== "owner") return false;
    if ((await count(OWNER_KEY, OWNER_WINDOW_MIN)) < OWNER_MAX) return false;
    if ((await count(ALERT_KEY, ALERT_WINDOW_MIN)) > 0) return false;
    await record(ALERT_KEY);
    await alertOwner();
    return true;
  } catch {
    return false;
  }
}

const IP_RE = /^[0-9a-fA-F:.]{2,45}$/;

/**
 * Klientens IP. På Vercel sætter edgen x-real-ip og x-forwarded-for selv og overskriver klientens egne
 * værdier, så de kan ikke forfalskes dér. Uden for Vercel (lokalt) kan de, hvilket kun rammer én selv.
 * Kun tegn fra IPv4/IPv6 accepteres, så en værdi aldrig kan ramme nøglerne "owner" eller "u:<navn>".
 */
export function clientIp(headers: Headers): string {
  const candidates = [headers.get("x-real-ip"), (headers.get("x-forwarded-for") ?? "").split(",")[0]];
  for (const c of candidates) {
    const v = (c ?? "").trim();
    if (IP_RE.test(v)) return v;
  }
  return "ukendt";
}
