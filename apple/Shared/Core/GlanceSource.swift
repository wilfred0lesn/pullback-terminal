// Hvor widget'en får sine tal fra: App Group'en, serveren direkte eller demoen.
// Et gratis Apple ID kan ikke bruge App Groups. Så henter widget'en selv, med en session i sin egen Keychain.
import CryptoKit
import Foundation

enum GlanceMode: Sendable { case automatic, live, demo }

/// Hvorfor der ikke er tal at vise
enum GlanceGap: Equatable, Sendable {
    /// Appen kan dele tal, men har ikke gjort det endnu, eller der er logget ud
    case noNumbers
    /// Widget'en skal sættes op
    case setup
    case failed(String)

    #if os(macOS)
    private static let gesture = "Right-click"
    #else
    private static let gesture = "Hold"
    #endif

    var word: String { self == .setup ? "Set up" : "Check" }
    var text: String {
        switch self {
        case .noNumbers: "Open the app and log in to see your accounts."
        case .setup: "\(Self.gesture) & Edit Widget to connect or try Demo."
        case .failed(let t): t
        }
    }
    /// Til den ene linje over uret
    var line: String {
        switch self {
        case .noNumbers: "Check, open the app"
        case .setup: "Edit widget to set up"
        case .failed: "Check, no live numbers"
        }
    }
}

/// Server og adgangskode fra widget'ens indstillinger. Koden må aldrig ende i en log, heller ikke ved et uheld.
struct WidgetLogin: Hashable, Sendable, CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    let server: URL
    let passcode: String
    var description: String { "WidgetLogin(\(server.absoluteString))" }
    var debugDescription: String { description }
    var customMirror: Mirror { Mirror(self, children: ["server": server]) }
}

enum GlancePlan: Equatable, Sendable {
    case shared(Glance), live(WidgetLogin), demo, gap(GlanceGap)

    static let fallbackServer = "https://terminal.example"

    static func make(mode: GlanceMode, server: String?, passcode: String?, store: GlanceStore = .shared,
                     plist: String? = Bundle.main.object(forInfoDictionaryKey: ServerAddress.key) as? String) -> GlancePlan {
        if mode == .demo { return .demo }
        if mode == .automatic, let g = store.read() { return .shared(g) }
        // En indsat kode har tit et linjeskift til sidst
        let code = (passcode ?? "").trimmingCharacters(in: .newlines)
        guard !blank(code) else { return .gap(mode == .automatic && store.url != nil ? .noNumbers : .setup) }
        guard let url = address(server, plist: plist) else { return .gap(.failed("The server address is not valid. It must start with https://.")) }
        return .live(WidgetLogin(server: url, passcode: code))
    }

    /// Tomt felt = appens egen adresse. En ugyldig adresse erstattes ikke: koden må ikke sendes til en anden server end den, der er skrevet.
    static func address(_ text: String?, plist: String?) -> URL? {
        func https(_ s: String) -> URL? { ServerAddress.parse(s).flatMap { $0.scheme == "https" ? $0 : nil } }
        if let text, !blank(text) { return https(text) }
        return plist.flatMap(https) ?? https(fallbackServer)
    }

    private static func blank(_ s: String) -> Bool { s.allSatisfy(\.isWhitespace) }
}

struct GlanceReading: Equatable, Sendable {
    var glance: Glance?
    /// Bruges kun uden `glance`
    var gap = GlanceGap.noNumbers
}

extension Glance {
    static func demo(now: Date) -> Glance { Glance(DemoData.dashboard(now: now), mt5: nil, taken: now) }
}

/// Henter tallene for widget'en. Flere widgets med samme login deler én hentning.
actor GlanceFetcher {
    static let shared = GlanceFetcher()

    /// Serveren spærrer en IP efter 8 forkerte koder på 15 minutter, og appen på samme net deler tælleren.
    /// En afvist kode huskes derfor, så widget'en ikke prøver den igen ved hver opdatering.
    private struct Refusal: Codable {
        let salt: String, hash: Data, until: Date, text: String, wrong: Bool
        init(_ passcode: String, until: Date, text: String, wrong: Bool) {
            salt = UUID().uuidString
            hash = Self.digest(passcode, salt)
            self.until = until
            self.text = text
            self.wrong = wrong
        }
        func covers(_ passcode: String, now: Date) -> Bool { now < until && hash == Self.digest(passcode, salt) }
        private static func digest(_ passcode: String, _ salt: String) -> Data { Data(SHA256.hash(data: Data((salt + passcode).utf8))) }
    }
    private struct Refused: Error { let text: String; let wrong: Bool }

    private let secrets: SecretStore
    private let cache: @Sendable (URL) -> GlanceStore
    private let configuration: @Sendable () -> URLSessionConfiguration
    private let clock: @Sendable () -> Date
    /// Systemet giver en widget omkring et halvt minut
    private let limit: Double
    private var running: [WidgetLogin: Task<GlanceReading, Never>] = [:]
    private var last: [WidgetLogin: (at: Date, reading: GlanceReading)] = [:]

    /// Eget navn i Keychain: på Mac kan login-nøgleringen være fælles med appen
    init(secrets: SecretStore = KeychainStore(service: "qs-terminal.widget"), cache: @escaping @Sendable (URL) -> GlanceStore = GlanceFetcher.file,
         configuration: @escaping @Sendable () -> URLSessionConfiguration = { .ephemeral }, limit: Double = 24, clock: @escaping @Sendable () -> Date = { Date() }) {
        self.secrets = secrets
        self.cache = cache
        self.configuration = configuration
        self.limit = limit
        self.clock = clock
    }

    /// De sidste tal pr. server, i widget'ens egen mappe. Caches kommer ikke med i sikkerhedskopier.
    static let file: @Sendable (URL) -> GlanceStore = { server in
        GlanceStore(url: URL.cachesDirectory.appending(path: "glance-\(server.host ?? "")-\(server.port ?? 443).json"))
    }

    func read(_ login: WidgetLogin) async -> GlanceReading {
        if let l = last[login], (0..<10).contains(clock().timeIntervalSince(l.at)) { return l.reading }
        if let t = running[login] { return await t.value }
        let t = Task { await load(login) }
        running[login] = t
        let r = await t.value
        running[login] = nil
        last[login] = (clock(), r)
        return r
    }

    private func load(_ login: WidgetLogin) async -> GlanceReading {
        let api = LiveAPI(server: login.server, store: secrets, configuration: configuration(), clock: clock), old = cache(login.server)
        do {
            let g = try await Self.within(limit) { try await self.fetch(api, login, old) }
            old.write(g)
            return GlanceReading(glance: g)
        } catch let r as Refused where r.wrong {
            old.clear()
            return GlanceReading(gap: .failed("\(r.text). Edit the widget to change the passcode."))
        } catch APIError.notLoggedIn {
            // Som i appen: uden adgang må de gamle tal ikke blive stående
            old.clear()
            return GlanceReading(gap: .failed("The server did not accept the sign-in."))
        } catch {
            // De gamle tal har deres egen alder, så de kan ikke ligne nye
            if let g = old.read() { return GlanceReading(glance: g) }
            let text = switch error {
            case let r as Refused: r.text
            case APIError.busy: "The server is busy. The widget tries again later."
            default: APIError.text(error) ?? "No connection to the server."
            }
            return GlanceReading(gap: .failed(text))
        }
    }

    private func fetch(_ api: LiveAPI, _ login: WidgetLogin, _ old: GlanceStore) async throws -> Glance {
        let kept = api.sessionCookie() != nil
        if !kept { try await signIn(api, login) }
        let d: Dashboard
        do { d = try await api.dashboard() } catch APIError.notLoggedIn where kept {
            // Sessionen er udløbet eller trukket tilbage. Én gang til med koden.
            old.clear()
            try await signIn(api, login)
            d = try await api.dashboard()
        }
        let now = clock()
        var problem: Mt5Problem?
        // MT5 er en del af dommen. Kan den ikke hentes, er den ukendt, som i appen før første svar.
        if isTradingDay(now) {
            do { problem = mt5Problem(try await Self.within(6) { try await api.mt5() }, now: now) } catch {}
        }
        return Glance(d, mt5: problem, taken: now)
    }

    private func signIn(_ api: LiveAPI, _ login: WidgetLogin) async throws {
        let key = "refused " + login.server.absoluteString
        if let r = secrets.read(key).flatMap({ try? JSONDecoder().decode(Refusal.self, from: $0) }), r.covers(login.passcode, now: clock()) {
            throw Refused(text: r.text, wrong: r.wrong)
        }
        do {
            try await api.login(username: nil, passcode: login.passcode)
            secrets.delete(key)
        } catch APIError.server(let text) {
            guard let status = api.loginStatus, status == 401 || status == 429 else { throw APIError.server(text) }
            let wrong = status == 401
            let r = Refusal(login.passcode, until: clock().addingTimeInterval(wrong ? 3600 : 15 * 60), text: text, wrong: wrong)
            if let d = try? JSONEncoder().encode(r) { secrets.write(d, key) }
            throw Refused(text: text, wrong: wrong)
        }
    }

    private static func within<V: Sendable>(_ seconds: Double, _ work: @escaping @Sendable () async throws -> V) async throws -> V {
        try await withThrowingTaskGroup(of: V.self) { group in
            group.addTask { try await work() }
            group.addTask { try await Task.sleep(for: .seconds(seconds)); throw APIError.offline }
            defer { group.cancelAll() }
            return try await group.next()!
        }
    }
}
