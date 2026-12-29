// Serveren sender nu engelske tekster, og de vises uændret. En ældre server sendte dansk: den tabel bliver her og oversætter stadig.
// apple/Tests/gen-server-texts.ts finder alle tekster i serverkoden, og testen kræver, at hver er på engelsk eller oversat.
import Foundation

enum ServerText {
    /// Engelsk udgave af en tekst fra serveren. Tal, kurser og klokkeslæt bevares.
    /// Ukendt (eller allerede engelsk) tekst kommer uændret tilbage, aldrig gættet eller skjult.
    static func english(_ text: String) -> String {
        let key = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let t = exact[key] { return t }
        // Nogle kilder sætter ikke punktum: "Ingen åbne positioner"
        if let t = exact[key + "."] { return String(t.dropLast()) }
        let all = NSRange(key.startIndex..., in: key)
        for (re, template) in patterns where re.firstMatch(in: key, range: all) != nil {
            return re.stringByReplacingMatches(in: key, range: all, withTemplate: template)
        }
        if let t = desk[key] { return t }
        // Lange noter: hver kendt sætning for sig
        var out = key
        for (re, template) in deskSentences { out = re.stringByReplacingMatches(in: out, range: NSRange(out.startIndex..., in: out), withTemplate: template) }
        return out == key ? text : out
    }

    private static let exact: [String: String] = [
        // Sektioner (dashboard-calc.ts)
        "Afventer serverens måling": "Waiting for the server's measurement",
        "Afventer serverens simulering": "Waiting for the server's simulation",
        "For få historiske handler til simulering": "Too few historical trades to simulate",
        "Simuleringen kunne ikke køres for kontoen": "The simulation could not be run for this account",
        "Databasen kunne ikke læses. Prøv igen om lidt.": "The database could not be read. Try again shortly.",
        "Beregningen fejlede på serveren.": "The calculation failed on the server.",
        "Der er endnu ingen markedsdata. Afventer første opdatering.": "There is no market data yet. Waiting for the first update.",
        "Markedsdata har et gammelt format og opdateres ved næste kørsel.": "Market data is in an old format and will be updated at the next run.",
        "Ingen nye signaler ved seneste close.": "No new signals at the latest close.",
        "Ingen nye signaler.": "No new signals.",
        "Ingen åbne positioner.": "No open positions.",
        "Ingen aktive konti. Opret en konto under KONTO.": "No active accounts. Create one under KONTO (Account) in the web terminal.",
        "Seneste opdatering fejlede": "The latest update failed",

        // Forbehold: betydningen skal være hele den danske
        "Simulering ud fra historiske handler – usikker": "Simulation based on historical trades – uncertain",
        "C1's edge efter omkostninger er lille: ca. +0.04R pr. handel out-of-sample, t≈0.9. Positiv, ikke bevist.":
            "C1's edge after costs is small: about +0.04R per trade out-of-sample, t≈0.9. Positive, not proven.",
        "Simuleringen antager, at fremtidige handler ligner de historiske. Det er ikke sikkert.":
            "The simulation assumes that future trades will resemble the historical ones. That is not certain.",
        "Swap, spread og slippage er medregnet som estimater; faktiske fills kan afvige, især i rollover-timen.":
            "Swap, spread and slippage are included as estimates; actual fills may differ, especially during the rollover hour.",
        "Daglig tabsgrænse måles fra saldoen ved midnat serverstid (23:00 dansk tid det meste af året).":
            "The daily loss limit is measured from the balance at midnight server time (23:00 Copenhagen time for most of the year).",
        "Pass-chancen afhænger mere af den ukendte sande edge end af sizing. Se intervallet.":
            "The chance of passing depends more on the unknown true edge than on sizing. See the interval.",
        "Beregnet på lukket balance uden flydende P/L. FTMO måler på equity – tjek equity i MT5, før du handler.":
            "Calculated on closed balance, without floating P/L. FTMO measures equity – check equity in MT5 before you trade.",
        "Sandsynlighed for ikke at ramme max-loss-gulvet inden for horisonten. Ikke en garanti.":
            "Probability of not hitting the max loss floor within the horizon. Not a guarantee.",
        "Regnet med én åben handel ad gangen.": "Calculated with one open trade at a time.",

        // Positioner (derive.ts)
        "ingen data": "No data",
        "Stop ser ud til at være ramt — tjek MT5": "The stop appears to have been hit. Check MT5.",
        "Modellen er ude af handlen — luk": "The model is out of this trade. Close it.",

        // Login og adgang
        "Adgangskode er ikke konfigureret": "No password is configured on the server",
        "Ugyldig forespørgsel": "Invalid request",
        "Forkert brugernavn eller adgangskode": "Wrong username or password",
        "Forkert adgangskode": "Wrong password",
        "Ikke logget ind": "Not signed in",
        "Login er midlertidigt utilgængeligt. Prøv igen om lidt.": "Sign-in is temporarily unavailable. Try again shortly.",
        "For mange forespørgsler. Vent et øjeblik.": "Too many requests. Wait a moment.",

        // Serverens seneste fejl (kun ejeren ser den rå tekst; resten er allerede engelsk)
        "TWELVEDATA_API_KEY mangler": "TWELVEDATA_API_KEY is missing",
        "SUPABASE_URL / SUPABASE_SECRET_KEY mangler": "SUPABASE_URL / SUPABASE_SECRET_KEY is missing",
        "fejl": "Error",
        "mangler i svar": "Missing from the response",

        // MT5-vagten (mt5watch.ts)
        "Mac'en har ikke meldt ind": "The Mac has not checked in",
        "Tænd Mac'en, åbn MT5, og tjek at Algo Trading er grøn.": "Turn on the Mac, open MT5 and check that Algo Trading is green.",
        "MT5 kører ikke": "MT5 is not running",
        "Åbn MT5 på Mac'en, og tjek at Algo Trading er grøn.": "Open MT5 on the Mac and check that Algo Trading is green.",
        "Algo Trading er slået fra": "Algo Trading is off",
        "Tryk på Algo Trading i MT5, så knappen bliver grøn.": "Click Algo Trading in MT5 so the button turns green.",
        "EA'en er ikke på et chart": "The EA is not on a chart",
        "Træk FTMO-QS ind på et chart i MT5.": "Drag FTMO-QS onto a chart in MT5.",
    ]

    private static let time = #"(\d{1,2})[.:](\d{2})"#

    /// Tekster med tal i. Mønstrene dækker hele teksten, så en ændret sætning ikke bliver halvt oversat.
    private static let patterns: [(NSRegularExpression, String)] = [
        (#"Horisont: de næste (\d+) handler\."#, "Horizon: the next $1 trades."),
        (#"95 %-interval for edge pr\. handel: (\S+)R \(centrum (\S+)R, n=(\d+), out-of-sample\)\. Positiv, ikke bevist\."#,
         "95% interval for edge per trade: $1R (centre $2R, n=$3, out-of-sample). Positive, not proven."),
        (#"Rollover-timen \(kl\. \#(time)–\#(time) dansk tid\): spreadet er bredt\. Vent til efter kl\. \#(time)\."#,
         "Rollover hour ($1:$2–$3:$4 Copenhagen time): the spread is wide. Wait until after $5:$6."),
        (#"Dagen lukker kl\. \#(time) dansk tid\. Handl før da, ellers efter kl\. \#(time) — ikke i rollover-timen\."#,
         "The day closes at $1:$2 Copenhagen time. Trade before then, or after $3:$4, not during the rollover hour."),
        (#"Tidsstop \((\d+) bars\)"#, "Time stop ($1 bars)"),
        (#"Close krydsede SMA(\d+)"#, "The price closed across its $1-day average."),
        (#"Exit når close ([<>]) ([\d.]+|–) — udløses ved dagens close, hvis kursen holder"#, "Exit when close $1 $2. Triggers at today's close if the price holds."),
        (#"Exit når close ([<>]) ([\d.]+|–)"#, "Exit when close $1 $2"),
        (#"For mange forsøg\. Prøv igen om (\d+) minutter\."#, "Too many attempts. Try again in $1 minutes."),
        // Serverens klokkeslæt alene (dkClock, dayStartDk): "23.00". Timen har altid to cifre, så "0.85" er et tal.
        (#"([01]\d|2[0-3])\.([0-5]\d)"#, "$1:$2"),
    ].map { (try! NSRegularExpression(pattern: "^(?:\($0.0))$"), $0.1) }
}

extension Section {
    /// Som `message`, men på engelsk. Mangler teksten helt, siger årsagen eller koden, hvad der er galt.
    var text: String? {
        switch self {
        case .ok: nil
        case .empty(let key, let m), .error(let key, let m): m.isEmpty ? sectionFallback[key] ?? "Not available (\(key))" : ServerText.english(m)
        }
    }
}

/// DashEmptyReason og DashErrorCode i dashboard-types.ts
private let sectionFallback: [String: String] = [
    "no_signals": "No new signals", "no_open_positions": "No open positions", "no_accounts": "No active accounts", "not_applicable": "Not applicable",
    "no_snapshot": "No market data yet", "snapshot_outdated": "Market data is in an old format", "db_unavailable": "The database could not be read",
    "not_computable": "Could not be calculated", "internal": "The server failed",
]
