// Lotberegnerens tal fra serveren: hvad der er tabt i dag, og saldoen, begge med åbne handler regnet til deres stop.
// Rene funktioner. Mangler tallet, eller er det gammelt, er svaret en grund og aldrig et nul.
import Foundation

enum CalcPrefill {
    /// Ældre tal end det her må ikke bruges til at sige, at noget er i orden
    static let staleSeconds: TimeInterval = 5 * 60

    enum Source {
        case ready(LossLimits)
        /// Hvorfor der ikke er tal, som en hel sætning
        case missing(String)

        var limits: LossLimits? { if case .ready(let l) = self { l } else { nil } }
        var reason: String? { if case .missing(let s) = self { s } else { nil } }
    }

    /// Det, brugeren selv har skrevet. Det hører til én konto og følger ikke med til den næste.
    struct Edit: Equatable {
        let account: String?
        let text: String
    }

    static func source(_ account: DashboardAccount?, updated: Date?, now: Date) -> Source {
        guard let account, let updated else { return .missing("No account numbers are loaded.") }
        guard now.timeIntervalSince(updated) <= staleSeconds else { return .missing("The server's numbers are old.") }
        guard let l = account.limits.value else {
            let why = account.limits.text ?? "Not available"
            return .missing("The server has no loss limits for this account: \(why)\(why.hasSuffix(".") ? "" : ".")")
        }
        return .ready(l)
    }

    /// Dagens tab, hvis alle åbne stop rammes. Er kontoen foran i dag, tæller gevinsten ikke som ekstra plads.
    static func lostToday(_ l: LossLimits) -> Double { max(0, l.dailyLossLimitUsd - l.dailyLossRoomAtStopsUsd) }

    /// Saldoen, hvis alle åbne stop rammes, så pladsen til gulvet bliver den samme som serverens
    static func balance(_ l: LossLimits) -> Double { l.maxLossFloorUsd + l.maxLossRoomAtStopsUsd }

    /// Feltets tekst: brugerens egen, så længe det er samme konto, ellers serverens. Tom, når ingen af dem findes.
    static func text(_ edit: Edit?, account: String?, server: Double?) -> String {
        if let edit, edit.account == account { return edit.text }
        return server.map(plain) ?? ""
    }

    /// Uden tusindpunktum, så teksten kan rettes direkte
    static func plain(_ x: Double) -> String { Fmt.number(x, digits: x == x.rounded() ? 0 : 2, grouped: false) }

    /// Der står noget i feltet, men det er ikke et tal, der kan regnes med
    static func unreadable(_ text: String, money: Bool, zero: Bool = false) -> Bool {
        guard text.contains(where: { !$0.isWhitespace }) else { return false }
        guard let x = money ? Fmt.parseMoney(text) : Fmt.parse(text) else { return true }
        return zero ? x < 0 : x <= 0
    }
}
