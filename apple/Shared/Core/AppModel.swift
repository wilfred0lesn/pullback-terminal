// Appens tilstand. Skærmene læser herfra; kun AppModel taler med TerminalAPI.
// Gamle tal bliver stående, når en hentning fejler, og `notice` siger det. Kun 401 logger ud.
import Foundation
import Observation

@MainActor @Observable final class AppModel {
    enum Phase: Equatable { case needsServer, loggedOut, loggedIn }

    private(set) var phase: Phase { didSet { if phase != oldValue { tell(.phase(phase)) } } }
    /// Styrer kun, hvad der vises. Serveren afgør adgangen.
    private(set) var isOwner = true
    private(set) var dashboard: Dashboard? { didSet { if let dashboard { tell(.dashboard(dashboard)) } } }
    private(set) var mt5: Mt5Watch? { didSet { if let mt5 { tell(.mt5(mt5)) } } }
    private(set) var news: NewsData?
    /// Sidste vellykkede hentning af dashboard
    private(set) var lastUpdated: Date?
    /// Sidste vellykkede hentning af MT5-status. Før det første svar er `mt5` = nil ukendt, ikke et problem.
    private(set) var mt5CheckedAt: Date?
    private(set) var notice: String?
    private(set) var loading = false
    var selectedAccountId: String? { didSet { if selectedAccountId != oldValue { publish() } } }
    /// Et par, som en genvej har bedt om. Lotberegneren vælger det og sætter feltet til nil igen.
    var wantedPair: String?

    /// Kaldes efter hver vellykket hentning med beskeder, der ikke er vist før. Sæt den én gang ved opstart:
    /// `model.onAlerts = { Notifier.shared.send($0) }`
    @ObservationIgnored var onAlerts: (([AppAlert]) -> Void)?

    /// Øjebliksbilledet til widgets, Live Activity og Spotlight. nil = der er logget ud, så alt skal væk.
    @ObservationIgnored private var share: ((Glance?) -> Void)?
    @ObservationIgnored private var glances: GlanceStore?

    private(set) var serverURL: URL?
    /// Seneste hentning, også en der fejlede. Se `now`.
    private var triedAt: Date?
    /// Tiden nu til visninger uden eget ur. De regnes om efter hvert forsøg på at hente, også når det fejler,
    /// så gamle tal bliver opdaget, selv om intet andet har ændret sig.
    var now: Date { max(Date(), triedAt ?? .distantPast) }

    enum Change { case phase(Phase), dashboard(Dashboard), mt5(Mt5Watch) }
    @ObservationIgnored private var listeners: [(Change) -> Void] = []
    /// Kaldes med det samme ved hver ændring. Observation kan slå to hurtige skift sammen til ét, og så kunne en log ud
    /// efterfulgt af et login blive overset. Derfor bruges den ikke til at rydde op og sammenligne.
    func listen(_ f: @escaping (Change) -> Void) { listeners.append(f) }
    private func tell(_ c: Change) { listeners.forEach { $0(c) } }

    var selectedAccount: DashboardAccount? {
        let all = dashboard?.accounts.value ?? []
        return all.first { $0.id == selectedAccountId } ?? all.first
    }

    private enum Feed: CaseIterable {
        case dashboard, mt5, news
        /// Sekunder mellem hentninger. nil = hentes ikke af sig selv.
        func interval(reduced: Bool) -> Double? {
            switch self {
            case .dashboard: reduced ? 300 : 60
            case .mt5: reduced ? 60 : 15
            case .news: reduced ? nil : 180
            }
        }
    }

    /// Markeder, egne handler og tokenforbrug
    @ObservationIgnored private(set) lazy var desk = Desk(api: api, defaults: defaults) { [weak self] in self?.expire() }

    private let api: TerminalAPI
    private var sessionAPI: SessionAPI? { api as? SessionAPI }
    private let defaults: UserDefaults?
    private let alertLog: AlertLog
    private let clock: @Sendable () -> Date
    /// Ganges på alle ventetider; kun tests sætter den under 1
    private let timeScale: Double

    @ObservationIgnored private var active = false
    @ObservationIgnored private var reduced = false
    @ObservationIgnored private var mt5Denied = false
    /// Skifter ved login, logout, serverskift og pause. Svar fra en tidligere generation smides væk.
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var inflight: [Feed: Task<Void, Never>] = [:]
    @ObservationIgnored private var loops: [Task<Void, Never>] = []
    @ObservationIgnored private var problems: [Feed: String] = [:]
    @ObservationIgnored private var retryAt: [Feed: Date] = [:]
    /// Sidste vellykkede hentning pr. strøm
    @ObservationIgnored private var fetchedAt: [Feed: Date] = [:]

    /// Rigtig API: adressen fra indstillingerne eller Info.plist, sessionen fra Keychain
    convenience init() {
        self.init(api: LiveAPI(server: ServerAddress.load(), store: KeychainStore()), defaults: .standard)
    }

    /// Til test. Uden `defaults` gemmes intet.
    convenience init(api: TerminalAPI) { self.init(api: api, defaults: nil) }

    init(api: TerminalAPI, defaults: UserDefaults?, timeScale: Double = 1, clock: @escaping @Sendable () -> Date = { Date() }) {
        self.api = api
        self.defaults = defaults
        self.timeScale = timeScale
        self.clock = clock
        alertLog = AlertLog(defaults: defaults)
        serverURL = (api as? SessionAPI)?.server
        if let s = api as? SessionAPI {
            phase = s.server == nil ? .needsServer : s.sessionCookie() == nil ? .loggedOut : .loggedIn
        } else {
            phase = .loggedOut
        }
    }

    /// Indbygget testdata, ingen netværk
    static func demo() -> AppModel {
        let m = AppModel(api: DemoAPI())
        if DemoData.state == .server || DemoData.state == .login {
            m.phase = DemoData.state == .server ? .needsServer : .loggedOut
            return m
        }
        let now = Date().addingTimeInterval(-DemoData.age)
        m.dashboard = DemoData.dashboard(now: now)
        m.mt5 = DemoData.mt5(now: now)
        m.news = DemoData.news(now: now)
        m.lastUpdated = now
        m.mt5CheckedAt = now
        m.selectedAccountId = DemoData.account
        if DemoData.state != .empty { m.desk.fill(now: now) }
        m.phase = .loggedIn
        return m
    }

    // MARK: Uden for appen

    /// Skriv hvert nyt sæt tal i App Group'en, og sig til bagefter. Kaldes én gang ved opstart.
    func share(to store: GlanceStore, then tell: @escaping (Glance?) -> Void) {
        glances = store
        share = tell
        // Tallene fra sidst gælder stadig med deres egen alder, men kun så længe der er logget ind
        if phase != .loggedIn || dashboard != nil { publish() }
    }

    private func publish() {
        guard let share else { return }
        let g = phase == .loggedIn ? Glance(self, now: clock()) : nil
        if let g { glances?.write(g) } else if phase != .loggedIn { glances?.clear() } else { return }
        share(g)
    }

    // MARK: Server og login

    /// false = ugyldig adresse
    func setServer(_ text: String) -> Bool {
        guard let sessionAPI, let url = ServerAddress.parse(text) else { return false }
        if url == sessionAPI.server { return true }
        sessionAPI.setServer(url)
        serverURL = url
        if let defaults { ServerAddress.save(url, to: defaults) }
        reset(to: .loggedOut)
        return true
    }

    /// nil = ok, ellers fejltekst på engelsk
    func login(username: String?, passcode: String) async -> String? {
        if phase == .needsServer { return "Enter the terminal's address first." }
        let name = username?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if passcode.isEmpty { return "Enter your password." }
        let gen = generation
        do {
            try await api.login(username: name.isEmpty ? nil : name, passcode: passcode)
        } catch {
            return Self.text(error) ?? "Sign-in was interrupted. Try again."
        }
        guard gen == generation else { return "Sign-in was interrupted. Try again." }
        reset(to: .loggedIn)
        isOwner = name.isEmpty
        if active { startLoops() } else { Task { await refresh() } }
        return nil
    }

    func logout() async {
        reset(to: phase == .needsServer ? .needsServer : .loggedOut)
        await api.logout()
    }

    func sessionCookie() -> HTTPCookie? { phase == .loggedIn ? sessionAPI?.sessionCookie() : nil }

    /// Rydder alt, der hører til den gamle session
    private func reset(to new: Phase) {
        stopAll()
        dashboard = nil; mt5 = nil; news = nil
        lastUpdated = nil; mt5CheckedAt = nil; notice = nil
        problems = [:]; retryAt = [:]; fetchedAt = [:]
        selectedAccountId = nil
        mt5Denied = false
        isOwner = true
        desk.clear()
        phase = new
        // Den gamle brugers tal må ikke blive stående uden for appen, heller ikke når en ny logger ind med det samme
        glances?.clear()
        share?(nil)
    }

    // MARK: Hentning

    /// Dashboard + MT5. Er en hentning allerede i gang, ventes der på den.
    func refresh() async {
        async let a: Void = fetch(.dashboard)
        async let b: Void = fetch(.mt5)
        _ = await (a, b)
    }

    func refreshNews() async { await fetch(.news) }

    /// Start/stop polling. Uden for skærmen hentes intet af sig selv.
    func setActive(_ on: Bool) {
        guard on != active else { return }
        active = on
        if on { if phase == .loggedIn { startLoops() } } else { stopAll() }
    }

    /// Langsom takt, fx når kun menulinjen er synlig: dashboard 300 s, MT5 60 s, ingen nyheder.
    /// Slås den fra, hentes straks det, der er ældre end den normale takt. Virker kun sammen med setActive(true).
    func setReducedPolling(_ on: Bool) {
        guard on != reduced else { return }
        reduced = on
        if active, phase == .loggedIn { startLoops(minGap: .infinity) }
    }

    private func stopAll() {
        generation += 1
        loops.forEach { $0.cancel() }
        loops = []
        inflight.values.forEach { $0.cancel() }
        inflight = [:]
        loading = false
    }

    /// `minGap`: data yngre end dette (og end taktens interval) hentes ikke igen med det samme.
    /// Standarden dækker hurtige skift frem og tilbage mellem apps.
    private func startLoops(minGap: Double = 15) {
        loops.forEach { $0.cancel() }
        loops = Feed.allCases.filter { $0.interval(reduced: reduced) != nil }.map { feed in
            Task { [weak self] in
                if let wait = self?.initialWait(feed, minGap), wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
                // Modellen holdes ikke fast, mens der ventes
                while !Task.isCancelled, let wait = await self?.step(feed) {
                    try? await Task.sleep(for: .seconds(wait))
                }
            }
        }
    }

    /// Én runde. Svaret er ventetiden til næste, eller nil når strømmen skal stoppe.
    private func step(_ feed: Feed) async -> Double? {
        await fetch(feed)
        return phase == .loggedIn && !(feed == .mt5 && mt5Denied) ? nextWait(feed) : nil
    }

    private func initialWait(_ feed: Feed, _ minGap: Double) -> Double {
        guard let last = fetchedAt[feed], let every = feed.interval(reduced: reduced) else { return 0 }
        return max(0, min(minGap, every) - clock().timeIntervalSince(last)) * timeScale
    }

    private func nextWait(_ feed: Feed) -> Double? {
        if let at = retryAt[feed] { return max(0.05, at.timeIntervalSince(clock())) * timeScale }
        return feed.interval(reduced: reduced).map { $0 * timeScale }
    }

    private func fetch(_ feed: Feed) async {
        guard phase == .loggedIn, !(feed == .mt5 && mt5Denied) else { return }
        // Serveren har bedt os vente; beskeden står allerede i `notice`
        if let at = retryAt[feed], clock() < at { return }
        if let running = inflight[feed] { return await running.value }
        let gen = generation
        let task = Task { await self.load(feed, gen) }
        inflight[feed] = task
        if feed == .dashboard { loading = true }
        await task.value
    }

    private func load(_ feed: Feed, _ gen: Int) async {
        var failure: Error?
        var apply: () -> Void = {}
        do {
            switch feed {
            case .dashboard:
                let d = try await api.dashboard()
                apply = {
                    let old = self.dashboard
                    self.dashboard = d
                    self.lastUpdated = self.clock()
                    self.emit(AlertRules.events(old: old, new: d, oldMt5: nil, newMt5: nil, now: self.clock()))
                }
            case .mt5:
                let w = try await api.mt5()
                apply = {
                    let old = self.mt5
                    self.mt5 = w
                    self.mt5CheckedAt = self.clock()
                    self.isOwner = true
                    self.emit(AlertRules.events(old: nil, new: nil, oldMt5: old, newMt5: w, now: self.clock()))
                }
            case .news:
                let n = try await api.news()
                apply = { self.news = n }
            }
        } catch { failure = error }

        guard gen == generation else { return }
        inflight[feed] = nil
        triedAt = Date()
        if feed == .dashboard { loading = false }
        retryAt[feed] = nil

        guard let failure else {
            problems[feed] = nil
            fetchedAt[feed] = clock()
            apply()
            if feed != .news { publish() }
            return updateNotice()
        }
        switch failure as? APIError {
        case .notLoggedIn:
            return expire()
        case .forbidden where feed == .mt5:
            // En inviteret bruger: MT5-status er kun for ejeren
            mt5Denied = true
            isOwner = false
            mt5 = nil
            problems[feed] = nil
        case .busy(let s):
            retryAt[feed] = clock().addingTimeInterval(s)
            problems[feed] = Self.text(failure)
        default:
            if let t = Self.text(failure) { problems[feed] = t }
        }
        updateNotice()
    }

    /// Serveren kender ikke sessionen længere
    private func expire() {
        guard phase == .loggedIn else { return }
        reset(to: .loggedOut)
        notice = "You have been signed out. Sign in again."
    }

    private func updateNotice() {
        if let p = problems[.dashboard] {
            notice = lastUpdated.map { "\(p) Showing data from \(Fmt.clock($0)) Copenhagen time." } ?? p
        } else if let p = problems[.mt5] {
            notice = "MT5 status: \(p)"
        } else {
            notice = problems[.news].map { "News: \($0)" }
        }
    }

    private func emit(_ alerts: [AppAlert]) {
        // Uden modtager huskes intet, så beskeden ikke går tabt
        guard let onAlerts else { return }
        let fresh = alertLog.unseen(alerts)
        if !fresh.isEmpty { onAlerts(fresh) }
    }

    /// Engelsk tekst til en fejl. nil = afbrudt med vilje, intet at vise.
    static func text(_ error: Error) -> String? { APIError.text(error) }
}

// MARK: Reglerne læst fra modellen. Reglerne selv kender ikke AppModel, så widget'en kan bygges uden den.

extension Todo {
    @MainActor static func items(_ model: AppModel, now: Date) -> [TodoItem] {
        guard let d = model.dashboard else { return [] }
        let mt5: Mt5Problem? = model.isOwner && model.mt5CheckedAt != nil && isTradingDay(now) ? mt5Problem(model.mt5, now: now) : nil
        return items(d, mt5: mt5, updated: model.lastUpdated, now: now)
    }
}

extension Verdict {
    /// nil = der er ikke hentet tal endnu
    @MainActor static func now(_ model: AppModel, now: Date) -> Verdict? {
        guard let d = model.dashboard else { return nil }
        return make(Todo.items(model, now: now), accounts: d.accounts.value ?? [], selected: model.selectedAccount, session: d.session.value)
    }
}

extension Glance {
    /// nil = der er ikke hentet tal endnu
    @MainActor init?(_ model: AppModel, now: Date) {
        guard let d = model.dashboard, let at = model.lastUpdated, let v = Verdict.now(model, now: now) else { return nil }
        self.init(d, verdict: v, taken: at)
    }
}
