// Svarene til Siri og Genveje som hele sætninger. Rene funktioner: tallene er serverens, og gamle tal siges højt som gamle.
import Foundation

enum GlanceAnswers {
    static let none = "There are no numbers yet. Open Pullback Terminal and log in."

    static func verdict(_ g: Glance?, now: Date) -> String {
        guard let g else { return none }
        return g.old(at: now) ? "Check. \(age(g, now))" : "\(g.word). \(g.sentence)"
    }

    /// Alle konti, den tætteste på grænsen først, eller kun den ene, der spørges om
    static func room(_ g: Glance?, account id: String?, now: Date) -> String {
        guard let g else { return none }
        let all = g.accounts.filter { id == nil || $0.id == id }
        if all.isEmpty { return id == nil ? "There are no accounts to measure." : "That account is not in the terminal any more." }
        return (all.map(line) + (g.old(at: now) ? [age(g, now)] : [])).joined(separator: " ")
    }

    private static func line(_ a: Glance.Account) -> String {
        guard let room = a.room else {
            let why = a.missing ?? "Not available"
            return "\(a.name): \(why)\(why.last.map { ".!?".contains($0) } == true ? "" : ".")"
        }
        return room < 0 ? "\(a.name) is \(a.roomText) \(a.roomName)." : "\(a.name) has \(a.roomText) of \(a.roomName)."
    }

    private static func age(_ g: Glance, _ now: Date) -> String { "The numbers are from \(Fmt.age(g.taken, now: now)). Open the app before you trade." }

    static func place(_ pair: String, _ g: Glance?) -> Screen {
        guard let g else { return .calculator }
        return g.signals.contains { $0.sym == pair } ? .signals : g.held[pair] != nil ? .overview : .calculator
    }
}
