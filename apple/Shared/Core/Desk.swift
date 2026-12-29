// Data til Stocks, Crypto, My Edge, Lab, Simulators og Token Usage. Hentes, når en skærm åbnes, og ikke på et ur: tallene ændrer sig højst få gange i døgnet.
// AppModel ejer den og rydder den ved log ud. Gamle tal bliver stående, når en hentning fejler, og `problem` siger det.
import Foundation
import Observation

@MainActor @Observable final class Remote<Value: Sendable> {
    private(set) var value: Value?
    private(set) var problem: String?
    private(set) var loading = false
    private(set) var fetchedAt: Date?

    @ObservationIgnored private var task: Task<Void, Never>?
    /// Skifter ved clear(). Et svar til en tidligere bruger smides væk.
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var waitUntil: Date?
    @ObservationIgnored fileprivate var signedOut: (() -> Void)?

    /// Hentes, hvis der ingen data er, eller de er ældre end `maxAge` sekunder. Er en hentning i gang, ventes der på den.
    func load(maxAge: TimeInterval = 300, _ fetch: @escaping @Sendable () async throws -> Value) async {
        if let task { return await task.value }
        if let at = fetchedAt, Date().timeIntervalSince(at) < maxAge { return }
        // Serveren har bedt om en pause; beskeden står allerede i `problem`
        if let waitUntil, Date() < waitUntil { return }
        let gen = generation
        loading = true
        // Sin egen opgave: forlades skærmen, bliver svaret alligevel til de næste tal
        let t = Task {
            let result: Result<Value, Error>
            do { result = .success(try await fetch()) } catch { result = .failure(error) }
            guard gen == self.generation else { return }
            self.task = nil
            self.loading = false
            switch result {
            case .success(let v):
                self.value = v
                self.fetchedAt = Date()
                self.problem = nil
                self.waitUntil = nil
            case .failure(let e):
                if case APIError.notLoggedIn = e { self.signedOut?(); return }
                if case APIError.busy(let s) = e { self.waitUntil = Date().addingTimeInterval(s) }
                self.problem = AppModel.text(e)
            }
        }
        task = t
        await t.value
    }

    func clear() {
        generation += 1
        task?.cancel()
        task = nil
        value = nil; problem = nil; loading = false; fetchedAt = nil; waitUntil = nil
    }

    fileprivate func set(_ v: Value) { value = v; fetchedAt = Date() }
}

/// Alt om én aktie
@MainActor @Observable final class StockFile {
    let bars = Remote<[EqBar]>()
    let analysis = Remote<EqAnalysis>()
}

@MainActor @Observable final class Desk {
    let snapshot = Remote<EqSnapshot?>()
    let watchlist = Remote<EqWatchlist>()
    let rates = Remote<UsdRates>()
    let sol = Remote<SolPrices>()
    let personal = Remote<Personal>()
    let tokens = Remote<TokenUsage?>()
    let lab = Remote<LabStatus>()
    let surface = Remote<LabSurface>()
    /// Fælles for Lab og de tre simulatorer
    let market = Remote<ModelSnapshot?>()
    /// Brugerens svar i blindtesten. Kun på denne enhed.
    let blind: BlindBook

    /// Den offentlige adresse, brugeren har skrevet. Kun på denne enhed, og slettes ved log ud.
    private(set) var walletAddress: String?
    private(set) var walletEntries: [SolEntry] = []
    /// Fortsæt herfra. nil = der er ikke mere at hente.
    private(set) var walletNext: String?
    private(set) var walletLoaded = false
    private(set) var walletLoading = false
    private(set) var walletProblem: String?
    let balance = Remote<SolBalance>()
    /// Venter på svar fra Phantom. Kun i hukommelsen, og hver nøgle bruges højst én gang.
    @ObservationIgnored private var phantom: PhantomLink?

    @ObservationIgnored private var stocks: [String: StockFile] = [:]
    @ObservationIgnored private var walletGeneration = 0
    @ObservationIgnored private let api: TerminalAPI
    @ObservationIgnored private let defaults: UserDefaults?
    @ObservationIgnored private let signedOut: () -> Void
    private static let walletKey = "solAdresse"
    /// SPY har analyser, men ingen kurser i /api/equity/bars
    static let benchmark = "SPY"

    init(api: TerminalAPI, defaults: UserDefaults?, signedOut: @escaping () -> Void) {
        self.api = api
        self.defaults = defaults
        self.signedOut = signedOut
        blind = BlindBook(defaults: defaults)
        if let saved = defaults?.string(forKey: Self.walletKey), case .address(let a) = SolAddress(saved) { walletAddress = a }
        snapshot.signedOut = signedOut; watchlist.signedOut = signedOut; rates.signedOut = signedOut
        sol.signedOut = signedOut; balance.signedOut = signedOut; personal.signedOut = signedOut; tokens.signedOut = signedOut
        lab.signedOut = signedOut; surface.signedOut = signedOut; market.signedOut = signedOut
    }

    func stock(_ sym: String) -> StockFile {
        if let s = stocks[sym] { return s }
        let s = StockFile()
        s.bars.signedOut = signedOut; s.analysis.signedOut = signedOut
        stocks[sym] = s
        return s
    }

    // MARK: Hentning. `force`: brugeren har selv bedt om nye tal.

    func load(_ screen: Screen, force: Bool = false) async {
        let age: TimeInterval = force ? 0 : 300, api = api
        switch screen {
        case .stocks:
            async let a: Void = snapshot.load(maxAge: age) { try await api.equitySnapshot() }
            async let b: Void = watchlist.load(maxAge: age) { try await api.equityWatchlist() }
            _ = await (a, b)
        case .crypto:
            async let a: Void = sol.load(maxAge: age) { try await api.solPrices(days: SolPrices.days(Date())) }
            async let b: Void = rates.load(maxAge: age) { try await api.usdRates() }
            async let c: Void = loadBalance(maxAge: force ? 0 : 60)
            _ = await (a, b, c)
        case .edge: await personal.load(maxAge: age) { try await api.personal() }
        case .tokens: await tokens.load(maxAge: age) { try await api.tokenUsage() }
        case .lab:
            async let a: Void = lab.load(maxAge: age) { try await api.lab() }
            async let b: Void = surface.load(maxAge: age) { try await api.labSurface() }
            async let c: Void = loadMarket(force: force)
            _ = await (a, b, c)
        case .simulators: await loadMarket(force: force)
        default: break
        }
    }

    /// Modellen regnes om én gang i døgnet, og svaret er stort
    private func loadMarket(force: Bool) async {
        let api = api
        await market.load(maxAge: force ? 0 : 3600) { try await api.modelSnapshot() }
        if let s = market.value ?? nil { blind.settle(s) }
    }

    /// Kurserne til diagrammet. `day` er den sidste lukkede dag, dashboardet kender: er den nyere, hentes der igen med det samme.
    func loadChart(day: String?) async {
        let have = (market.value ?? nil).map { DayNo.iso($0.lastClosed) }, api = api
        await market.load(maxAge: have != nil && day != nil && have! < day! ? 60 : 900) { try await api.modelSnapshot() }
    }

    func load(stock sym: String, force: Bool = false) async {
        let file = stock(sym), age: TimeInterval = force ? 0 : 3600, api = api
        async let a: Void = file.analysis.load(maxAge: age) { try await api.equityAnalysis(sym) }
        if sym != Self.benchmark { await file.bars.load(maxAge: age) { try await api.equityBars(sym) } }
        await a
    }

    // MARK: Wallet

    /// nil = ok, ellers hvad der er galt. En nøgle eller seed phrase gemmes aldrig og sendes ingen steder hen.
    func setWallet(_ text: String) -> String? {
        switch SolAddress(text) {
        case .address(let a):
            forgetWallet()
            walletAddress = a
            defaults?.set(a, forKey: Self.walletKey)
            return nil
        case .secret: return "Stop. That looks like a seed phrase or a private key. It was not saved or sent. Only use your public address."
        case .bad: return "That is not a Solana address."
        }
    }

    /// Adressen, der åbner Phantom og beder om lov til at se den offentlige adresse
    func connectPhantom() -> URL {
        let link = PhantomLink()
        phantom = link
        walletProblem = nil
        return link.url
    }

    /// Phantom har sendt brugeren tilbage. Et svar, ingen har bedt om, gør ingenting.
    func phantomReplied(_ url: URL) async {
        guard PhantomLink.isReply(url), let link = phantom else { return }
        phantom = nil
        do {
            walletProblem = setWallet(try link.address(from: url))
            await loadBalance()
        } catch .rejected { walletProblem = "Phantom did not connect. Nothing was shared."
        } catch { walletProblem = "Phantom's reply could not be read. Try again, or paste the public address." }
    }

    func loadBalance(maxAge: TimeInterval = 0) async {
        guard let address = walletAddress else { return }
        let api = api
        await balance.load(maxAge: maxAge) { try await api.solBalance(address) }
    }

    func forgetWallet() {
        phantom = nil
        balance.clear()
        walletGeneration += 1
        walletAddress = nil; walletEntries = []; walletNext = nil; walletLoaded = false; walletLoading = false; walletProblem = nil
        defaults?.removeObject(forKey: Self.walletKey)
    }

    /// Første side, eller den næste. Kun når brugeren trykker: hver side koster serveren op til 16 opslag.
    func loadWallet(more: Bool = false) async {
        guard let address = walletAddress, !walletLoading, !more || walletNext != nil else { return }
        let gen = walletGeneration
        walletLoading = true
        do {
            let page = try await api.solWallet(address, before: more ? walletNext : nil)
            guard gen == walletGeneration else { return }
            let old = more ? walletEntries : [], known = Set(old.map(\.id))
            walletEntries = old + page.entries.filter { !known.contains($0.id) }
            walletNext = page.next
            walletLoaded = true
            walletProblem = nil
        } catch {
            guard gen == walletGeneration else { return }
            if case APIError.notLoggedIn = error { return signedOut() }
            walletProblem = AppModel.text(error)
        }
        walletLoading = false
    }

    // MARK: Oprydning

    func clear() {
        snapshot.clear(); watchlist.clear(); rates.clear(); sol.clear(); personal.clear(); tokens.clear()
        lab.clear(); surface.clear(); market.clear()
        for s in stocks.values { s.bars.clear(); s.analysis.clear() }
        stocks = [:]
        forgetWallet()
    }

    /// Demo: data fra start, så det første billede ikke er tomt
    func fill(now: Date) {
        snapshot.set(DemoDesk.snapshot(now: now)); watchlist.set(DemoDesk.watchlist()); rates.set(DemoDesk.rates(now: now)); sol.set(DemoDesk.sol(now: now))
        personal.set(DemoDesk.personal(now: now)); tokens.set(DemoDesk.tokens(now: now))
        lab.set(DemoDesk.lab(now: now)); surface.set(DemoDesk.surface(now: now)); market.set(DemoDesk.model(now: now))
    }
}
