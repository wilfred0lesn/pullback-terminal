// Kontrakten mellem kernen (API, login, opdatering), skærmene og de to app-skaller.
// Skærme taler KUN med AppModel. AppModel taler KUN med TerminalAPI.
import Foundation

enum APIError: Error, Equatable {
    case notLoggedIn              // 401
    case forbidden                // 403 (fx MT5-status for en inviteret bruger)
    case busy(retryAfter: Double) // 429, sekunder
    case offline                  // ingen forbindelse / timeout
    case server(String)           // engelsk tekst klar til visning
}

/// KUN læsning, bortset fra login/logout. Ingen handel, ingen kontoændringer.
protocol TerminalAPI: Sendable {
    /// username nil eller tom = ejeren
    func login(username: String?, passcode: String) async throws
    func logout() async
    func dashboard() async throws -> Dashboard
    /// nil = ingen melding endnu
    func mt5() async throws -> Mt5Watch?
    func news() async throws -> NewsData
}

/// En side på webterminalen, som vises i appens indbyggede webvisning med samme login.
struct TerminalPage: Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let path: String
    var ownerOnly = false

    static let all: [TerminalPage] = [
        .init(id: "terminal", title: "FX terminal", path: "/"),
        .init(id: "aktier", title: "Stocks", path: "/aktier"),
        .init(id: "kant", title: "My edge", path: "/kant"),
        .init(id: "lab", title: "Lab", path: "/lab"),
        .init(id: "blind", title: "Blind test", path: "/blind"),
        .init(id: "tid", title: "Time machine", path: "/tid"),
        .init(id: "held", title: "Luck machine", path: "/held"),
        .init(id: "crypto", title: "Crypto", path: "/crypto", ownerOnly: true),
        .init(id: "tokens", title: "Token usage", path: "/tokens", ownerOnly: true),
    ]
}

/// De indbyggede (native) skærme
enum Screen: String, CaseIterable, Identifiable, Sendable {
    case overview, signals, accounts, calculator, news
    var id: String { rawValue }
    var title: String {
        switch self {
        case .overview: "Overview"
        case .signals: "Signals"
        case .accounts: "Accounts"
        case .calculator: "Lot calculator"
        case .news: "News"
        }
    }
    var symbol: String {
        switch self {
        case .overview: "gauge.with.needle"
        case .signals: "arrow.up.arrow.down"
        case .accounts: "person.text.rectangle"
        case .calculator: "plus.forwardslash.minus"
        case .news: "newspaper"
        }
    }
}
