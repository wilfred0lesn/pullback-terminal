// Demo uden netværk: opdigtede tal, bygget over apple/Tests/fixtures/dashboard-1.json. Tider følger uret nu.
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
    func personal() async throws -> Personal { try guardOld(); return none ? DemoDesk.noTrades() : DemoDesk.personal(now: Date()) }
    func tokenUsage() async throws -> TokenUsage? { try guardOld(); return none ? nil : DemoDesk.tokens(now: Date()) }
    func lab() async throws -> LabStatus { try guardOld(); return none ? DemoDesk.noLab() : DemoDesk.lab(now: Date()) }
    func labSurface() async throws -> LabSurface { try guardOld(); return none ? DemoDesk.noSurface() : DemoDesk.surface(now: Date()) }
    func modelSnapshot() async throws -> ModelSnapshot? { try guardOld(); return none ? nil : DemoDesk.model(now: Date()) }
}

enum DemoData {
    private static let hour: TimeInterval = 3600

    /// Kun til skærmbilleder: `--demo --state limit`
    enum State: String {
        case normal
        case limit      // under dagens grænse
        case old        // serveren svarer ikke, og tallene er 23 minutter gamle
        case funded     // funded konto uden mål
        case sell, wait, close
        case empty      // intet importeret eller bygget endnu på de nye skærme
        case server, login
    }
    static let state = option("--state").flatMap(State.init(rawValue:)) ?? .normal
    /// `--account demo-2`
    static let account = option("--account")
    /// `--screen stocks`
    static let screen = option("--screen").flatMap(Screen.init(rawValue:))
    /// `--stock AAPL` åbner aktien på Stocks
    static let stock = option("--stock")
    /// `--simulator "Time Machine"`
    static let simulator = option("--simulator")
    /// `--size 1480x940`: vinduets størrelse på Mac
    static let size: (width: Double, height: Double)? = option("--size").flatMap {
        let n = $0.split(separator: "x").compactMap { Double($0) }
        return n.count == 2 ? (n[0], n[1]) : nil
    }
    /// Hvor gamle tallene er ved start
    static var age: TimeInterval { state == .old ? 23 * 60 : 0 }

    private static func option(_ name: String) -> String? {
        let a = CommandLine.arguments
        guard let i = a.firstIndex(of: name), a.indices.contains(i + 1) else { return nil }
        return a[i + 1]
    }

    /// Kun til skærmbilleder: `--demo --close 45` lukker dagen om 45 minutter
    private static let closeIn: TimeInterval = {
        guard let minutes = option("--close").flatMap(Double.init) else { return 3 * hour + 12 * 60 }
        return minutes * 60
    }()

    private static func instant(_ d: Date) -> Instant { Instant(ms: (d.timeIntervalSince1970 * 1000).rounded(), dkClock: Fmt.clock(d), dkStamp: Fmt.stamp(d)) }

    static func mt5(now: Date) -> Mt5Watch { Mt5Watch(v: 1, at: now.timeIntervalSince1970 * 1000 - 20_000, running: true, algo: true, ea: true) }

    static func dashboard(now: Date) -> Dashboard {
        let refreshed = now.addingTimeInterval(-7 * 60)
        let close = now.addingTimeInterval(closeIn)
        let yesterday = Fmt.isoDay(now.addingTimeInterval(-24 * hour))
        let fresh = DataFreshness(lastRefreshOkAt: refreshed.timeIntervalSince1970 * 1000, lastRefreshOkDk: Fmt.clock(refreshed), lastRefreshOk: instant(refreshed),
                                  snapshotAsof: refreshed.timeIntervalSince1970 * 1000, lastClosed: yesterday, dataFinal: true, stalePairs: [], stale: false,
                                  refreshing: false, lastError: nil, pairs: [], nextCron: nil)
        let session = SessionInfo(phase: "open", marketOpen: true, forming: Fmt.isoDay(now), lastClosed: yesterday, nextClose: instant(close),
                                  rolloverWindow: TimeWindow(start: instant(close), end: instant(close.addingTimeInterval(hour))), activeRollover: nil, adviceDk: nil)
        let buy = SignalToday(sym: "EURUSD", side: 1, sig: 1, signalDay: yesterday, entryRef: 1.085, stop: 1.0772, dist: 0.0078, digits: 5, pip: 0.0001, tpZone: 1.0891,
                                 timeStopDay: Fmt.isoDay(now.addingTimeInterval(14 * 24 * hour)))
        let sell = SignalToday(sym: "GBPUSD", side: -1, sig: -1, signalDay: yesterday, entryRef: 1.2715, stop: 1.2801, dist: 0.0086, digits: 5, pip: 0.0001, tpZone: 1.2668,
                               timeStopDay: Fmt.isoDay(now.addingTimeInterval(14 * 24 * hour)))
        let signals: Section<[SignalToday]> = switch state {
        case .wait, .funded: .empty(reason: "no_signals", message: "No new signals")
        case .sell: .ok([sell, buy])
        default: .ok([buy])
        }
        return Dashboard(version: 1, asOf: instant(now), freshness: .ok(fresh), session: .ok(session), signals: signals, accounts: .ok([first(now), large()]))
    }

    private static func first(_ now: Date) -> DashboardAccount {
        switch state {
        case .limit: limit()
        case .funded: funded()
        case .wait: small(now, open: false)
        default: small(now)
        }
    }

    private static let demoCaptions = ["Demo: made-up numbers.", "The daily loss limit is measured from the balance at midnight server time (23:00 Copenhagen time for most of the year)."]

    /// Et stop har kostet mere end dagens grænse
    private static func limit() -> DashboardAccount {
        let buffer = AccountBuffer(balanceUsd: 9112.4, acctSize: 10000, hardFloorUsd: 9000, softFloorUsd: 9015, cushionUsd: 97.4, riskPerNewTradeUsd: 24.35, needToTargetUsd: 1387.6,
                                   openRiskUsd: 0, floatingUsd: 0, slotsUsed: 0, maxOpen: 1, capped: false, stressRoomUsd: 97.4, stressCapped: false)
        let limits = LossLimits(dayStartBalanceUsd: 9640, dayStartDk: "23:00", currentValueUsd: 9112.4, dailyLossLimitUsd: 500, dailyLossFloorUsd: 9140, dailyLossRoomUsd: -27.6,
                                maxLossFloorUsd: 9000, maxLossRoomUsd: 112.4, openRiskUsd: 0, dailyLossRoomAtStopsUsd: -27.6, maxLossRoomAtStopsUsd: 112.4, includesFloating: true, captions: demoCaptions)
        let pass = PassProbability(metric: "pass", p: 0.06, lo: 0.01, hi: 0.19, edgeR: EdgeR(mean: 0.0386, lo: -0.0426, hi: 0.1197, n: 294), horizonTrades: 49,
                                   captions: ["Horizon: the next 49 trades.", "Demo: made-up numbers, not a simulation of a real account."])
        let sig = AccountSignal(sym: "EURUSD", side: 1, lots: 0.03, riskUsd: 23.4, sizingOk: true, taken: false, clash: nil, gapAdjusted: false, rank: 1)
        return DashboardAccount(id: "demo-1", name: "Demo 10k", phase: "Verification", accType: "Swing", buffer: .ok(buffer), limits: .ok(limits), pass: .ok(pass),
                                positions: .empty(reason: "no_open_positions", message: "No open positions"), signals: .ok([sig]))
    }

    private static func funded() -> DashboardAccount {
        let buffer = AccountBuffer(balanceUsd: 10412, acctSize: 10000, hardFloorUsd: 9000, softFloorUsd: 9015, cushionUsd: 1397, riskPerNewTradeUsd: 208, needToTargetUsd: nil,
                                   openRiskUsd: 0, floatingUsd: 0, slotsUsed: 0, maxOpen: 1, capped: true, stressRoomUsd: 412, stressCapped: false)
        let limits = LossLimits(dayStartBalanceUsd: 10356, dayStartDk: "23:00", currentValueUsd: 10412, dailyLossLimitUsd: 500, dailyLossFloorUsd: 9856, dailyLossRoomUsd: 556,
                                maxLossFloorUsd: 9000, maxLossRoomUsd: 1412, openRiskUsd: 0, dailyLossRoomAtStopsUsd: 556, maxLossRoomAtStopsUsd: 1412, includesFloating: true, captions: demoCaptions)
        let pass = PassProbability(metric: "survive", p: 0.71, lo: 0.48, hi: 0.88, edgeR: EdgeR(mean: 0.0386, lo: -0.0426, hi: 0.1197, n: 294), horizonTrades: 49,
                                   captions: ["Horizon: the next 49 trades.", "Demo: made-up numbers, not a simulation of a real account."])
        return DashboardAccount(id: "demo-1", name: "Demo 10k", phase: "Funded", accType: "Swing", buffer: .ok(buffer), limits: .ok(limits), pass: .ok(pass),
                                positions: .empty(reason: "no_open_positions", message: "No open positions"), signals: .empty(reason: "no_signals", message: "No new signals"))
    }

    private static func small(_ now: Date, open: Bool = true) -> DashboardAccount {
        let buffer = AccountBuffer(balanceUsd: 9640, acctSize: 10000, hardFloorUsd: 9000, softFloorUsd: 9015, cushionUsd: 505, riskPerNewTradeUsd: 126.25, needToTargetUsd: 860,
                                   openRiskUsd: 120, floatingUsd: 42, slotsUsed: 1, maxOpen: 1, capped: false, stressRoomUsd: 100.45, stressCapped: false)
        let limits = LossLimits(dayStartBalanceUsd: 9640, dayStartDk: "23:00", currentValueUsd: 9682, dailyLossLimitUsd: 500, dailyLossFloorUsd: 9140, dailyLossRoomUsd: 542,
                                maxLossFloorUsd: 9000, maxLossRoomUsd: 682, openRiskUsd: 120, dailyLossRoomAtStopsUsd: 380, maxLossRoomAtStopsUsd: 520, includesFloating: true,
                                captions: demoCaptions)
        let pass = PassProbability(metric: "pass", p: 0.24, lo: 0.09, hi: 0.46, edgeR: EdgeR(mean: 0.0386, lo: -0.0426, hi: 0.1197, n: 294), horizonTrades: 49,
                                   captions: ["Horizon: the next 49 trades.", "Demo: made-up numbers, not a simulation of a real account."])
        let leave = state == .close
        let pos = PositionItem(tradeId: "demo-t1", sym: "USDJPY", side: -1, lots: 0.2, entryPx: 154.32, stopPx: 155.246, riskUsd: 120, openedAt: Fmt.isoDay(now.addingTimeInterval(-48 * hour)),
                               nowPx: 153.996, pnlUsd: 42, r: 0.35, status: leave ? "exit" : "hold", why: leave ? "The time stop is reached." : "", exitAtClose: false, pendingReason: nil)
        let short = AccountSignal(sym: "GBPUSD", side: -1, lots: 0.14, riskUsd: 120.4, sizingOk: true, taken: false, clash: nil, gapAdjusted: false, rank: 1)
        let sig = AccountSignal(sym: "EURUSD", side: 1, lots: 0.16, riskUsd: 124.8, sizingOk: true, taken: false, clash: "USD", gapAdjusted: false, rank: 0)
        return DashboardAccount(id: "demo-1", name: "Demo 10k", phase: "Verification", accType: "Swing", buffer: .ok(buffer), limits: .ok(limits), pass: .ok(pass),
                                positions: open ? .ok([pos]) : .empty(reason: "no_open_positions", message: "No open positions"),
                                signals: state == .sell ? .ok([short, sig]) : open ? .ok([sig]) : .empty(reason: "no_signals", message: "No new signals"))
    }

    /// Den anden konto viser, hvordan manglende data ser ud
    private static func large() -> DashboardAccount {
        DashboardAccount(id: "demo-2", name: "Demo 100k", phase: "Challenge", accType: "Swing",
                         buffer: .error(code: "not_computable", message: "The buffer could not be calculated (demo)"),
                         limits: .error(code: "not_computable", message: "Waiting for the server's measurement"),
                         pass: .empty(reason: "not_applicable", message: "Waiting for the server's simulation"),
                         positions: .empty(reason: "no_open_positions", message: "No open positions"),
                         signals: .empty(reason: "no_signals", message: "No new signals"))
    }

    static func news(now: Date) -> NewsData {
        let ms = now.timeIntervalSince1970 * 1000
        func item(_ min: Double, _ title: String, _ ccy: [String]) -> NewsItem { NewsItem(t: ms - min * 60_000, src: "DEMO", title: title, url: "https://example.com/demo", ccy: ccy) }
        return NewsData(asof: ms - 60_000, items: [
            item(6, "Demo: ECB leaves rates unchanged", ["EUR"]),
            item(24, "Demo: US inflation in line with expectations", ["USD"]),
            item(71, "Demo: Yen firms in quiet trading", ["JPY"]),
        ], failed: [])
    }
}
