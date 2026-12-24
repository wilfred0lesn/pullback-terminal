// API'et bag demoen. Tallene kommer fra DemoData og DemoDesk. Widget'en bruger kun DemoData.
import Foundation

struct DemoAPI: TerminalAPI {
    func login(username _: String?, passcode _: String) async throws {}
    func logout() async {}
    func dashboard() async throws -> Dashboard {
        // Gamle tal bliver kun ved med at være gamle, hvis serveren ikke svarer
        if DemoData.state == .old { throw APIError.offline }
        return DemoData.dashboard(now: Date())
    }
    func mt5() async throws -> Mt5Watch? {
        if DemoData.state == .old { throw APIError.offline }
        return DemoData.mt5(now: Date())
    }
    func news() async throws -> NewsData { DemoData.news(now: Date()) }

    private func guardOld() throws { if DemoData.state == .old { throw APIError.offline } }
    private var none: Bool { DemoData.state == .empty }
    func equitySnapshot() async throws -> EqSnapshot? { try guardOld(); return none ? nil : DemoDesk.snapshot(now: Date()) }
    func equityWatchlist() async throws -> EqWatchlist { try guardOld(); return DemoDesk.watchlist() }
    func equityAnalysis(_ sym: String) async throws -> EqAnalysis { try guardOld(); return DemoDesk.analysis(sym, now: Date()) }
    func equityBars(_ sym: String) async throws -> [EqBar] { try guardOld(); return DemoDesk.bars(sym, now: Date()) }
    func usdRates() async throws -> UsdRates { try guardOld(); return DemoDesk.rates(now: Date()) }
    func solPrices(days _: [String]) async throws -> SolPrices { try guardOld(); return DemoDesk.sol(now: Date()) }
    func solWallet(_: String, before _: String?) async throws -> SolPage { try guardOld(); return DemoDesk.wallet(now: Date()) }
    func solBalance(_: String) async throws -> SolBalance { try guardOld(); return SolBalance(sol: 2.866, tokens: [.init(a: "USDC", q: 124.2)]) }
    func personal() async throws -> Personal { try guardOld(); return none ? DemoDesk.noTrades() : DemoDesk.personal(now: Date()) }
    func tokenUsage() async throws -> TokenUsage? { try guardOld(); return none ? nil : DemoDesk.tokens(now: Date()) }
    func lab() async throws -> LabStatus { try guardOld(); return none ? DemoDesk.noLab() : DemoDesk.lab(now: Date()) }
    func labSurface() async throws -> LabSurface { try guardOld(); return none ? DemoDesk.noSurface() : DemoDesk.surface(now: Date()) }
    func modelSnapshot() async throws -> ModelSnapshot? { try guardOld(); return none ? nil : DemoDesk.model(now: Date()) }
}
