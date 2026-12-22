// Demo uden netværk: opdigtede tal, bygget over apple/Tests/fixtures/dashboard-1.json. Tider følger uret nu.
import Foundation

struct DemoAPI: TerminalAPI {
    func login(username _: String?, passcode _: String) async throws {}
    func logout() async {}
    func dashboard() async throws -> Dashboard { DemoData.dashboard(now: Date()) }
    func mt5() async throws -> Mt5Watch? { DemoData.mt5(now: Date()) }
    func news() async throws -> NewsData { DemoData.news(now: Date()) }
}

enum DemoData {
    private static let hour: TimeInterval = 3600
    /// Kun til skærmbilleder: `--demo --close 45` lukker dagen om 45 minutter
    private static let closeIn: TimeInterval = {
        let a = CommandLine.arguments
        guard let i = a.firstIndex(of: "--close"), a.indices.contains(i + 1), let minutes = Double(a[i + 1]) else { return 3 * hour + 12 * 60 }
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
        let signal = SignalToday(sym: "EURUSD", side: 1, sig: 1, signalDay: yesterday, entryRef: 1.085, stop: 1.0772, dist: 0.0078, digits: 5, pip: 0.0001, tpZone: 1.0891,
                                 timeStopDay: Fmt.isoDay(now.addingTimeInterval(14 * 24 * hour)))
        return Dashboard(version: 1, asOf: instant(now), freshness: .ok(fresh), session: .ok(session), signals: .ok([signal]), accounts: .ok([small(now), large()]))
    }

    private static func small(_ now: Date) -> DashboardAccount {
        let buffer = AccountBuffer(balanceUsd: 9640, acctSize: 10000, hardFloorUsd: 9000, softFloorUsd: 9015, cushionUsd: 505, riskPerNewTradeUsd: 126.25, needToTargetUsd: 860,
                                   openRiskUsd: 120, floatingUsd: 42, slotsUsed: 1, maxOpen: 1, capped: false, stressRoomUsd: 100.45, stressCapped: false)
        let limits = LossLimits(dayStartBalanceUsd: 9640, dayStartDk: "23:00", currentValueUsd: 9682, dailyLossLimitUsd: 500, dailyLossFloorUsd: 9140, dailyLossRoomUsd: 542,
                                maxLossFloorUsd: 9000, maxLossRoomUsd: 682, openRiskUsd: 120, dailyLossRoomAtStopsUsd: 380, maxLossRoomAtStopsUsd: 520, includesFloating: true,
                                captions: ["Demo: made-up numbers.", "The daily loss limit is measured from the balance at midnight server time (23:00 Copenhagen time for most of the year)."])
        let pass = PassProbability(metric: "pass", p: 0.24, lo: 0.09, hi: 0.46, edgeR: EdgeR(mean: 0.0386, lo: -0.0426, hi: 0.1197, n: 294), horizonTrades: 49,
                                   captions: ["Horizon: the next 49 trades.", "Demo: made-up numbers, not a simulation of a real account."])
        let pos = PositionItem(tradeId: "demo-t1", sym: "USDJPY", side: -1, lots: 0.2, entryPx: 154.32, stopPx: 155.246, riskUsd: 120, openedAt: Fmt.isoDay(now.addingTimeInterval(-48 * hour)),
                               nowPx: 153.996, pnlUsd: 42, r: 0.35, status: "hold", why: "", exitAtClose: false, pendingReason: nil)
        let sig = AccountSignal(sym: "EURUSD", side: 1, lots: 0.16, riskUsd: 124.8, sizingOk: true, taken: false, clash: "USD", gapAdjusted: false, rank: 0)
        return DashboardAccount(id: "demo-1", name: "Demo 10k", phase: "Verification", accType: "Swing", buffer: .ok(buffer), limits: .ok(limits), pass: .ok(pass),
                                positions: .ok([pos]), signals: .ok([sig]))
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
