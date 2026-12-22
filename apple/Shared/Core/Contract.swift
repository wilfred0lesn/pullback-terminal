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
    let symbol: String // SF Symbol
    var ownerOnly = false

    static let all: [TerminalPage] = [
        .init(id: "terminal", title: "FX terminal", path: "/", symbol: "chart.xyaxis.line"),
        .init(id: "aktier", title: "Stocks", path: "/aktier", symbol: "building.columns"),
        .init(id: "kant", title: "My edge", path: "/kant", symbol: "scope"),
        .init(id: "lab", title: "Lab", path: "/lab", symbol: "flask"),
        .init(id: "blind", title: "Blind test", path: "/blind", symbol: "eye.slash"),
        .init(id: "tid", title: "Time machine", path: "/tid", symbol: "clock.arrow.circlepath"),
        .init(id: "held", title: "Luck machine", path: "/held", symbol: "dice"),
        .init(id: "crypto", title: "Crypto", path: "/crypto", symbol: "bitcoinsign.circle", ownerOnly: true),
        .init(id: "tokens", title: "Token usage", path: "/tokens", symbol: "number", ownerOnly: true),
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
