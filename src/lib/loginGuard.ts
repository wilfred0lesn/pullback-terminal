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
 * Atomar reservation: skriv forsøget og tæl i én transaktion (Postgres-funktionen reserve_login_attempt).
 * id = null, når reservationen blev afvist af loftet og fjernet igen. n = antal forkerte forsøg i vinduet inkl. dette.
 */
export type ReserveAtomic = (key: string, minutes: number, max: number) => Promise<{ id: number | null; n: number }>;

export interface Reservation {
  gate: Gate;
  /** Reservationer, der stadig står i tællerne (tom, hvis alt blev afvist) */
  ids: number[];
  /** Sat, når forsøget blev afvist af loftet: nøglerne hvis reservation blev afvist. Bruges til oprydning. */
  rejected?: string[];
}

/**
 * Som checkGate, men uden kapløb: forsøget skrives i tællerne FØR de læses, så tællingen også rummer dette
 * og alle samtidige forsøg. Højst IP_MAX (hhv. USER_MAX) forsøg pr. vindue kan derfor slippe igennem, også
 * når mange sendes parallelt. Lykkes forsøget, markeres de returnerede id'er som ok (de tæller så ikke).
 * Fejler skrivning eller læsning, afvises forsøget (fail closed).
 *
 * BEMÆRK: insert og count er to kald. Er de ikke serialiseret i databasen, kan samtidige forsøg, hvis insert
 * endnu ikke er synligt for hinanden, alle tælle for lavt. Brug reserveGateAtomic, når databasen understøtter det.
 */
export async function reserveGate(count: CountFails, reserve: Reserve, t: GuardTarget): Promise<Reservation> {
  let ids: number[] = [];
  try {
    ids = await Promise.all([reserve(t.ip), ...(t.kind === "user" ? [reserve(userKey(t.username))] : [])]);
    const [ip, other] = await Promise.all([
      count(t.ip, IP_WINDOW_MIN),
      t.kind === "user" ? count(userKey(t.username), USER_WINDOW_MIN) : Promise.resolve(0),
    ]);
    // Tællingen indeholder dette forsøg, så grænsen er "> MAX" (samme loft som checkGates ">= MAX" før forsøget)
    if (ip > IP_MAX) return { gate: TOO_MANY(IP_WINDOW_MIN), ids, rejected: [t.ip] };
    if (t.kind === "user" && other > USER_MAX) return { gate: TOO_MANY(USER_WINDOW_MIN), ids, rejected: [userKey(t.username)] };
    return { gate: { ok: true }, ids };
  } catch {
    return { gate: UNAVAILABLE, ids };
  }
}

/**
 * Atomar udgave af reserveGate. Hver nøgle reserveres og tælles i samme databasetransaktion under en lås pr. nøgle,
 * så parallelle forsøg serialiseres og højst MAX slipper igennem. Afviste reservationer fjernes af databasen selv;
 * `rejected` fortæller kalderen, hvilke nøgler der blev afvist, så den kan rydde op, hvis det ikke skete.
 * Bliver én nøgle afvist, fjernes også den anden nøgles reservation (den skal ikke tælle).
 */
export async function reserveGateAtomic(reserve: ReserveAtomic, t: GuardTarget): Promise<Reservation> {
  const ids: number[] = [];
  const rejected: string[] = [];
  try {
    const ip = await reserve(t.ip, IP_WINDOW_MIN, IP_MAX);
    if (ip.id !== null) ids.push(ip.id);
    if (ip.id === null || ip.n > IP_MAX) rejected.push(t.ip);
    if (t.kind === "user") {
      const u = await reserve(userKey(t.username), USER_WINDOW_MIN, USER_MAX);
      if (u.id !== null) ids.push(u.id);
      if (u.id === null || u.n > USER_MAX) rejected.push(userKey(t.username));
    }
    if (rejected.length) return { gate: TOO_MANY(rejected[0] === t.ip ? IP_WINDOW_MIN : USER_WINDOW_MIN), ids, rejected };
    return { gate: { ok: true }, ids };
  } catch {
    return { gate: UNAVAILABLE, ids };
  }
}

const V4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isV4(s: string): boolean {
  const m = V4_RE.exec(s);
  return m !== null && m.slice(1).every((x) => Number(x) <= 255);
}

/** Udvid en IPv6-adresse til 8 grupper (tal). Indlejret IPv4 i halen bliver til to grupper. null = ugyldig. */
function expandV6(ip: string): number[] | null {
  let s = ip;
  const dotted = /^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
  let tailGroups: number[] = [];
  if (dotted) {
    if (!isV4(dotted[2])) return null;
    const o = dotted[2].split(".").map(Number);
    tailGroups = [(o[0] << 8) | o[1], (o[2] << 8) | o[3]];
    s = dotted[1].replace(/:$/, (x, off: number) => (dotted[1][off - 1] === ":" ? ":" : ""));
    // s ender nu på ":" eller "::"; grupperne før halen
  }
  const parts = s.split("::");
  if (parts.length > 2) return null;
  const parse = (x: string) => (x === "" ? [] : x.split(":").map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)));
  const head = parse(parts[0]);
  const tail = parts.length === 2 ? parse(parts[1]) : [];
  if ([...head, ...tail].some((n) => Number.isNaN(n))) return null;
  const known = head.length + tail.length + tailGroups.length;
  if (parts.length === 2) {
    if (known > 7) return null;
    return [...head, ...Array(8 - known).fill(0), ...tail, ...tailGroups];
  }
  const all = [...head, ...tailGroups];
  return all.length === 8 ? all : null;
}

const hex4 = (n: number) => n.toString(16);

/**
 * Nøglen for en IP i tællerne. IPv6 samles pr. /64-net, fordi én kunde typisk råder over et helt /64 og ellers
 * kunne skifte adresse for hvert gæt. IPv4 (og "ukendt") bruges som de er.
 * IPv4-mapped (::ffff:a.b.c.d, også skrevet ::ffff:aabb:ccdd) og IPv4-compatible (::a.b.c.d) får samme nøgle som
 * IPv4-adressen selv, så samme klient ikke kan få flere tællere ved at skifte skrivemåde. Zone-id og [klammer] fjernes.
 */
export function ipKey(ip: string): string {
  let s = ip.trim();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  const pct = s.indexOf("%");
  if (pct >= 0) s = s.slice(0, pct);
  if (!s.includes(":")) return s;
  const g = expandV6(s.toLowerCase());
  if (!g) {
    // Ukendt format: behold den gamle, forsigtige regel (indlejret IPv4 i halen → IPv4-nøglen)
    return s.lastIndexOf(".") > s.lastIndexOf(":") ? s.slice(s.lastIndexOf(":") + 1) : s;
  }
  const first5Zero = g.slice(0, 5).every((x) => x === 0);
  if (first5Zero && (g[5] === 0xffff || g[5] === 0) && !(g[5] === 0 && g[6] === 0 && g[7] <= 1)) {
    // ::ffff:a.b.c.d (mapped) eller ::a.b.c.d (compatible, forældet); :: og ::1 er rigtige IPv6-adresser
    return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  }
  return g.slice(0, 4).map(hex4).join(":") + "::/64";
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
