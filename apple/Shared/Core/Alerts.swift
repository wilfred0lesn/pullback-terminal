// Beskeder på telefon og Mac. Rene funktioner: de læser kun det, serveren har sendt.
import Foundation

struct AppAlert: Identifiable, Hashable, Sendable {
    /// Fast id: samme hændelse giver altid samme id, så den kun vises én gang (se AlertLog)
    let id: String
    let title: String
    let body: String
}

enum AlertRules {
    /// Nye signaler, positioner der skal lukkes eller mangler et stop, og MT5 der ikke kan handle.
    /// `old` = nil betyder "intet at sammenligne med" (fx når appen lige er startet): så kommer alt aktuelt med.
    /// Send altid resultatet gennem AlertLog, ellers gentages beskeder. AppModel.onAlerts gør det selv.
    /// `newMt5` = nil betyder ukendt eller ikke ejer, og så gættes der ikke. MT5 har ét id pr. problem pr. dag,
    /// så et problem fra weekenden også meldes mandag. Derfor bruges `oldMt5` ikke til at tie om det.
    static func events(old: Dashboard?, new: Dashboard?, oldMt5 _: Mt5Watch?, newMt5: Mt5Watch?, now: Date = Date()) -> [AppAlert] {
        let before = Set(current(old).map(\.id))
        var out = current(new).filter { !before.contains($0.id) }
        if let newMt5, isTradingDay(now), let p = mt5Problem(newMt5, now: now) {
            out.append(AppAlert(id: "mt5-\(p.kind.rawValue)-\(Fmt.isoDay(now))", title: "MT5 is not trading automatically", body: "\(p.short). \(p.fix)"))
        }
        return out
    }

    /// Alt der er at gøre lige nu ifølge serveren
    private static func current(_ d: Dashboard?) -> [AppAlert] {
        guard let d else { return [] }
        let accounts = d.accounts.value ?? []
        var out: [AppAlert] = []
        for a in accounts {
            let pre = accounts.count > 1 ? "\(a.name): " : ""
            for p in a.positions.value ?? [] where p.bare {
                out.append(AppAlert(id: "bare-\(a.id)-\(p.tradeId)", title: "\(pre)No stop on \(p.sym)", body: "The trade of \(Fmt.lots(p.lots)) lots has no stop. Set one in MT5 now. It can lose more than planned."))
            }
            for p in a.positions.value ?? [] where p.step != "hold" {
                // Samme skel som på nettet: "stop" skal tjekkes, "exit" og "flat" skal lukkes. `why` er serverens tekst, oversat.
                let stop = p.step == "stop"
                guard stop || p.status == "exit" || p.status == "flat" else { continue }
                let what = "\(p.side > 0 ? "Buy" : "Sell") position, \(Fmt.lots(p.lots)) lots. \(p.reason)".trimmingCharacters(in: .whitespaces)
                out.append(AppAlert(id: "\(stop ? "stop" : "exit")-\(a.id)-\(p.tradeId)", title: "\(pre)\(stop ? "Check stop on" : "Close") \(p.sym)", body: what))
            }
        }
        for s in d.signals.value ?? [] {
            // Er signalet allerede taget på alle konti, der har det, er der intet at gøre
            let mine = accounts.flatMap { $0.signals.value ?? [] }.filter { $0.sym == s.sym && $0.side == s.side }
            if !mine.isEmpty, mine.allSatisfy(\.taken) { continue }
            out.append(AppAlert(id: "signal-\(s.id)", title: "New signal: \(s.side > 0 ? "buy" : "sell") \(s.sym)", body: "Stop \(Fmt.price(s.stop, digits: s.digits)). See lot size in the app."))
        }
        return out
    }
}

/// Husker hvilke beskeder der er vist, også efter genstart. Kun id'er gemmes, ingen beløb.
@MainActor final class AlertLog {
    private static let key = "QSSeenAlerts"
    private let defaults: UserDefaults?
    private var seen: [String]

    init(defaults: UserDefaults?) {
        self.defaults = defaults
        seen = defaults?.stringArray(forKey: Self.key) ?? []
    }

    /// Beskeder der ikke er vist før. De huskes med det samme.
    func unseen(_ alerts: [AppAlert]) -> [AppAlert] {
        var fresh: [AppAlert] = []
        for a in alerts where !seen.contains(a.id) {
            seen.append(a.id)
            fresh.append(a)
        }
        if !fresh.isEmpty {
            seen = Array(seen.suffix(300))
            defaults?.set(seen, forKey: Self.key)
        }
        return fresh
    }
}
