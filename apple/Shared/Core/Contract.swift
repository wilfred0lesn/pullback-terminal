// Kontrakten mellem kernen (API, login, opdatering), skærmene og de to app-skaller.
// Skærme taler KUN med AppModel. AppModel taler KUN med TerminalAPI.
import Foundation

enum APIError: Error, Equatable {
    case notLoggedIn              // 401
    case forbidden                // 403 (fx MT5-status for en inviteret bruger)
    case busy(retryAfter: Double) // 429, sekunder
    case offline                  // ingen forbindelse / timeout
    case server(String)           // engelsk tekst klar til visning

    /// Engelsk tekst til en fejl. nil = afbrudt med vilje, intet at vise.
    static func text(_ error: Error) -> String? {
        switch error {
        case is CancellationError: nil
        case APIError.notLoggedIn: "You are not signed in."
        case APIError.forbidden: "You do not have access to this."
        case APIError.busy(let s): "Too many requests. Retrying in \(Int(s.rounded(.up))) s."
        case APIError.offline: "No connection to the server."
        case APIError.server(let t): t
        default: "Something went wrong. Try again."
        }
    }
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

    // Markeder og analyse. Hentes først, når skærmen åbnes.
    /// nil = serveren har ikke bygget det første snapshot endnu
    func equitySnapshot() async throws -> EqSnapshot?
    func equityWatchlist() async throws -> EqWatchlist
    func equityAnalysis(_ sym: String) async throws -> EqAnalysis
    func equityBars(_ sym: String) async throws -> [EqBar]
    func usdRates() async throws -> UsdRates
    /// UTC-dage, "2026-12-22", højst fire
    func solPrices(days: [String]) async throws -> SolPrices
    /// Én side af en offentlig adresses historik, nyeste først
    func solWallet(_ address: String, before: String?) async throws -> SolPage
    func solBalance(_ address: String) async throws -> SolBalance
    func personal() async throws -> Personal
    /// nil = der er ikke lagt en optælling op endnu
    func tokenUsage() async throws -> TokenUsage?

    // Forskning
    func lab() async throws -> LabStatus
    func labSurface() async throws -> LabSurface
    /// Kurser og modellens handler til simulatorerne. nil = serveren har ikke beregnet noget endnu.
    func modelSnapshot() async throws -> ModelSnapshot?
}

/// En API der også styrer serveradresse og session. Testdobler behøver kun TerminalAPI.
protocol SessionAPI: TerminalAPI {
    var server: URL? { get }
    /// Skift af server sletter den gamle session
    func setServer(_ url: URL)
    func sessionCookie() -> HTTPCookie?
}

/// Alle appens skærme. Alt er native; der er ingen websider i navigationen.
enum Screen: String, CaseIterable, Identifiable, Sendable {
    case overview, signals, accounts, calculator, stocks, crypto, news, edge, lab, simulators, tokens, settings
    var id: String { rawValue }

    var title: String {
        switch self {
        case .overview: "Overview"
        case .signals: "Signals"
        case .accounts: "Accounts"
        case .calculator: "Lot Calculator"
        case .stocks: "Stocks"
        case .crypto: "Crypto"
        case .news: "News"
        case .edge: "My Edge"
        case .lab: "Lab"
        case .simulators: "Simulators"
        case .tokens: "Token Usage"
        case .settings: "Settings"
        }
    }
    /// Kort navn til knapperne øverst på iPhone
    var short: String {
        switch self {
        case .calculator: "Calculator"
        case .tokens: "Tokens"
        default: title
        }
    }
    var symbol: String {
        switch self {
        case .overview: "square.grid.2x2"
        case .signals: "bell"
        case .accounts: "creditcard"
        case .calculator: "plus.forwardslash.minus"
        case .stocks: "chart.bar"
        case .crypto: "bitcoinsign"
        case .news: "newspaper"
        case .edge: "chart.pie"
        case .lab: "slider.horizontal.3"
        case .simulators: "play.rectangle"
        case .tokens: "number"
        case .settings: "gearshape"
        }
    }
    /// Serveren svarer kun ejeren
    var ownerOnly: Bool { self == .crypto || self == .tokens }
    /// Handler skærmen om den valgte konto?
    var usesAccount: Bool { [.overview, .signals, .accounts, .calculator].contains(self) }
    /// ⌘1–⌘9. Tallet er fast, også når en skærm er skjult for en inviteret bruger.
    var shortcut: Character? {
        guard let i = Self.allCases.firstIndex(of: self), i < 9 else { return nil }
        return Character(String(i + 1))
    }

    static func visible(_ all: [Screen], owner: Bool) -> [Screen] { all.filter { owner || !$0.ownerOnly } }

    /// Det gemte valg fra sidst: "skærm.overview". Ældre udgaver kunne også gemme en webside, "web.kant".
    init?(saved key: String) {
        let parts = key.split(separator: ".", maxSplits: 1).map(String.init)
        guard parts.count == 2 else { return nil }
        if parts[0] == "skærm" { self.init(rawValue: parts[1]); return }
        guard parts[0] == "web", let s = ["terminal": Screen.overview, "aktier": .stocks, "kant": .edge, "lab": .lab, "blind": .simulators, "tid": .simulators, "held": .simulators,
                                         "crypto": .crypto, "tokens": .tokens][parts[1]] else { return nil }
        self = s
    }
    var saved: String { "skærm.\(rawValue)" }
}

/// Sidebjælkens fire grupper på Mac og iPad
enum ScreenGroup: String, CaseIterable, Identifiable, Sendable {
    case trading = "Trading", markets = "Markets", research = "Research", system = "System"
    var id: String { rawValue }
    var screens: [Screen] {
        switch self {
        case .trading: [.overview, .signals, .accounts, .calculator]
        case .markets: [.stocks, .crypto, .news]
        case .research: [.edge, .lab, .simulators]
        case .system: [.tokens, .settings]
        }
    }
}

/// De fem faneblade på iPhone. Har et faneblad flere skærme, skiftes der med knapperne øverst.
enum Hub: String, CaseIterable, Identifiable, Sendable {
    case overview, signals, markets, research, accounts
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
    /// iOS fylder selv ikonerne på fanebladene. Alle fem skal derfor findes som ".fill", ellers blandes fyldte og tynde.
    var symbol: String {
        switch self {
        case .overview: Screen.overview.symbol
        case .signals: Screen.signals.symbol
        case .markets: Screen.stocks.symbol
        case .research: "doc.text"
        case .accounts: Screen.accounts.symbol
        }
    }
    var screens: [Screen] {
        switch self {
        case .overview: [.overview]
        case .signals: [.signals]
        case .markets: [.stocks, .crypto, .news]
        case .research: [.edge, .lab, .simulators]
        case .accounts: [.accounts, .calculator, .tokens]
        }
    }
    /// nil = indstillinger, som åbnes oven på det faneblad, man står på
    static func containing(_ s: Screen) -> Hub? { allCases.first { $0.screens.contains(s) } }
}
