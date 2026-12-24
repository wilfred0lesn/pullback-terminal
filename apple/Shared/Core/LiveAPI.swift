// TerminalAPI over URLSession. Kun GET, bortset fra login og logout.
// Sessionen sendes kun til den server, den kom fra. Omdirigeringer følges aldrig.
import Foundation

final class LiveAPI: SessionAPI, @unchecked Sendable {
    private struct Session: Codable, Equatable { let token: String; let expires: Date }
    private struct Failure: Decodable { let error: String? }
    private struct LoginBody: Encodable { let passcode: String; let username: String? }

    static let cookieName = "qs_session"
    private static let maxAge: TimeInterval = 30 * 86400

    private let store: SecretStore
    private let urlSession: URLSession
    private let clock: @Sendable () -> Date

    // Beskyttet af `lock`
    private let lock = NSLock()
    private var base: URL?
    private var current: Session?
    /// Skifter ved logout og serverskift, så et sent login-svar ikke gemmer en session igen
    private var epoch = 0
    private var status: Int?

    init(server: URL?, store: SecretStore, configuration: URLSessionConfiguration = .ephemeral, clock: @escaping @Sendable () -> Date = { Date() }) {
        self.store = store
        self.clock = clock
        let c = configuration
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        c.httpCookieStorage = nil
        c.httpCookieAcceptPolicy = .never
        c.httpShouldSetCookies = false
        c.urlCredentialStorage = nil
        c.timeoutIntervalForRequest = 20
        c.timeoutIntervalForResource = 45
        c.waitsForConnectivity = false
        urlSession = URLSession(configuration: c, delegate: NoRedirects(), delegateQueue: nil)
        base = server
        if let server, let d = store.read(Self.account(server)) { current = try? JSONDecoder().decode(Session.self, from: d) }
    }

    deinit { urlSession.finishTasksAndInvalidate() }

    // MARK: Session

    /// Nøglen i Keychain er serverens fulde adresse, så en session aldrig kan bruges på en anden server
    private static func account(_ url: URL) -> String { url.absoluteString }

    var server: URL? { lock.withLock { base } }
    /// Serverens svarkode på det sidste login. nil = intet svar. Widget'en skal kunne kende en forkert kode fra en server, der er nede.
    var loginStatus: Int? { lock.withLock { status } }

    func setServer(_ url: URL) {
        lock.withLock {
            guard url != base else { return }
            if let base { store.delete(Self.account(base)) }
            store.delete(Self.account(url))
            base = url
            current = nil
            epoch += 1
        }
    }

    /// Server og gyldig session, læst samlet. En udløbet session slettes.
    private func snapshot() -> (url: URL?, session: Session?, epoch: Int) {
        lock.withLock {
            if let base, let s = current, s.expires <= clock() {
                current = nil
                store.delete(Self.account(base))
            }
            return (base, current, epoch)
        }
    }

    /// Glem sessionen, men kun hvis det stadig er den, der blev afvist
    private func forget(_ s: Session) {
        lock.withLock {
            guard current == s else { return }
            current = nil
            if let base { store.delete(Self.account(base)) }
        }
    }

    func sessionCookie() -> HTTPCookie? {
        let s = snapshot()
        guard let url = s.url, let host = url.host, let session = s.session else { return nil }
        var p: [HTTPCookiePropertyKey: Any] = [
            .name: Self.cookieName, .value: session.token, .domain: host, .path: "/", .expires: session.expires,
            HTTPCookiePropertyKey("HttpOnly"): "TRUE", .sameSitePolicy: HTTPCookieStringPolicy.sameSiteLax,
        ]
        if url.scheme == "https" { p[.secure] = "TRUE" }
        return HTTPCookie(properties: p)
    }

    // MARK: TerminalAPI

    func login(username: String?, passcode: String) async throws {
        let s = snapshot()
        guard let base = s.url else { throw APIError.server("Enter the terminal's address first.") }
        var req = request(base, "/api/login")
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(LoginBody(passcode: passcode, username: username.flatMap { $0.isEmpty ? nil : $0 }))
        lock.withLock { status = nil }
        let (data, res) = try await send(req)
        lock.withLock { status = res.statusCode }
        guard res.statusCode == 200 else {
            // Ved login er 401 "forkert kode" og 429 en spærring i minutter. Serverens tekst siger det bedst.
            if (400..<600).contains(res.statusCode), let t = Self.serverText(data) { throw APIError.server(t) }
            if res.statusCode == 401 { throw APIError.server("Wrong password") }
            // Spærringen har intet Retry-After; serverens vindue er 15 minutter
            if res.statusCode == 429 { throw APIError.server("Too many attempts. Try again in 15 minutes.") }
            throw Self.failure(res, data)
        }
        let headers = (res.allHeaderFields as? [String: String]) ?? [:]
        guard let cookie = HTTPCookie.cookies(withResponseHeaderFields: headers, for: base).last(where: { $0.name == Self.cookieName && !$0.value.isEmpty }),
              cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased() == base.host else {
            throw APIError.server("The server did not return a session. Check the address.")
        }
        let limit = clock().addingTimeInterval(Self.maxAge)
        let session = Session(token: cookie.value, expires: min(cookie.expiresDate ?? limit, limit))
        guard session.expires > clock() else { throw APIError.server("The session has already expired. Check this device's clock.") }
        let saved = lock.withLock { () -> Bool in
            guard epoch == s.epoch, self.base == base else { return false }
            current = session
            if let d = try? JSONEncoder().encode(session) { store.write(d, Self.account(base)) }
            return true
        }
        if !saved { throw CancellationError() }
    }

    /// Sessionen slettes på enheden først, også uden forbindelse. Serveren får besked bagefter, hvis den kan nås.
    func logout() async {
        let old = snapshot()
        lock.withLock {
            current = nil
            epoch += 1
            if let base { store.delete(Self.account(base)) }
        }
        guard let base = old.url, let session = old.session else { return }
        var req = request(base, "/api/logout", session)
        req.httpMethod = "POST"
        req.timeoutInterval = 5
        _ = try? await send(req)
    }

    func dashboard() async throws -> Dashboard {
        struct Body: Decodable { let dashboard: Dashboard }
        let data = try await get("/api/dashboard")
        try await Self.checkVersion(data)
        return try await Self.decode(Body.self, data).dashboard
    }

    /// En nyere server skal give en klar besked og ikke en fejl om et felt, der mangler
    @concurrent private static func checkVersion(_ data: Data) async throws {
        struct Head: Decodable { struct V: Decodable { let version: Int }; let dashboard: V }
        if let v = try? JSONDecoder().decode(Head.self, from: data).dashboard.version, v != 1 {
            throw APIError.server("The server is newer than the app. Update the app.")
        }
    }

    func mt5() async throws -> Mt5Watch? {
        struct Body: Decodable { let watch: Mt5Watch? }
        guard let w = try await Self.decode(Body.self, get("/api/mt5")).watch else { return nil }
        guard w.v == 1 else { throw APIError.server("The server is newer than the app. Update the app.") }
        return w
    }

    func news() async throws -> NewsData {
        struct Body: Decodable { let news: NewsData }
        return try await Self.decode(Body.self, get("/api/news")).news
    }

    // MARK: Markeder og analyse

    func equitySnapshot() async throws -> EqSnapshot? {
        struct Body: Decodable { let snapshot: EqSnapshot? }
        guard let s = try await Self.decode(Body.self, get("/api/equity/snapshot")).snapshot else { return nil }
        guard s.v == 1 else { throw APIError.server("The server is newer than the app. Update the app.") }
        return s
    }

    func equityWatchlist() async throws -> EqWatchlist { try await Self.decode(EqWatchlist.self, get("/api/equity/watchlist")) }
    func equityAnalysis(_ sym: String) async throws -> EqAnalysis {
        // Første gang regner serveren modellerne igennem
        try await Self.decode(EqAnalysis.self, get("/api/equity/analysis", [.init(name: "sym", value: sym)], timeout: 40))
    }
    func equityBars(_ sym: String) async throws -> [EqBar] {
        struct Body: Decodable { let bars: Lossy<EqBar> }
        return try await Self.decode(Body.self, get("/api/equity/bars", [.init(name: "sym", value: sym)])).bars.items
    }
    func usdRates() async throws -> UsdRates { try await Self.decode(UsdRates.self, get("/api/crypto/rates")) }
    func solPrices(days: [String]) async throws -> SolPrices {
        try await Self.decode(SolPrices.self, get("/api/crypto/sol-price", [.init(name: "days", value: days.joined(separator: ","))]))
    }
    func solWallet(_ address: String, before: String?) async throws -> SolPage {
        // Serveren læser op til 15 transaktioner én ad gangen
        try await Self.decode(SolPage.self, get("/api/crypto/solana", [.init(name: "address", value: address)] + (before.map { [.init(name: "before", value: $0)] } ?? []), timeout: 44))
    }
    func solBalance(_ address: String) async throws -> SolBalance {
        try await Self.decode(SolBalance.self, get("/api/crypto/balance", [.init(name: "address", value: address)], timeout: 40))
    }
    func personal() async throws -> Personal { try await Self.decode(Personal.self, get("/api/personal")) }

    /// Siden /tokens har ingen API: serveren lægger tallene ind i selve siden. Den hentes med samme session og læses som tekst; intet på den køres.
    func tokenUsage() async throws -> TokenUsage? {
        try await TokenPage.read(get("/tokens", accept: "text/html"))
    }

    // MARK: Forskning

    func lab() async throws -> LabStatus { try await Self.decode(LabStatus.self, get("/api/lab")) }
    func labSurface() async throws -> LabSurface { try await Self.decode(LabSurface.self, get("/api/lab/surface")) }
    func modelSnapshot() async throws -> ModelSnapshot? {
        struct Body: Decodable { let snapshot: ModelSnapshot? }
        // Alle par med 260 dage og alle modellens handler fylder en del
        return try await Self.decode(Body.self, get("/api/snapshot", timeout: 40)).snapshot
    }

    // MARK: Transport

    private func request(_ base: URL, _ path: String, _ session: Session? = nil, query: [URLQueryItem] = [], timeout: TimeInterval = 20, accept: String = "application/json") -> URLRequest {
        var url = base.appendingPathComponent(path)
        if !query.isEmpty { url.append(queryItems: query) }
        var r = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: timeout)
        r.httpShouldHandleCookies = false
        r.setValue(accept, forHTTPHeaderField: "Accept")
        if let session { r.setValue("\(Self.cookieName)=\(session.token)", forHTTPHeaderField: "Cookie") }
        return r
    }

    private func get(_ path: String, _ query: [URLQueryItem] = [], timeout: TimeInterval = 20, accept: String = "application/json") async throws -> Data {
        let s = snapshot()
        guard let base = s.url, let session = s.session else { throw APIError.notLoggedIn }
        let (data, res) = try await send(request(base, path, session, query: query, timeout: timeout, accept: accept))
        if res.statusCode == 200 { return data }
        // En side svarer med en omdirigering til login, hvor API'et svarer 401. Den følges ikke.
        let toLogin = accept == "text/html" && (300..<400).contains(res.statusCode)
            && WebRules.sameOrigin(res.value(forHTTPHeaderField: "Location").flatMap { URL(string: $0, relativeTo: base)?.absoluteURL }, base)
            && res.value(forHTTPHeaderField: "Location").flatMap { URL(string: $0, relativeTo: base) }.map(WebRules.isLogin) == true
        if res.statusCode == 401 || toLogin { forget(session) }
        if toLogin { throw APIError.notLoggedIn }
        throw Self.failure(res, data)
    }

    private func send(_ req: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, res) = try await urlSession.data(for: req)
            guard let http = res as? HTTPURLResponse else { throw APIError.offline }
            return (data, http)
        } catch let e as URLError {
            throw Self.map(e)
        }
    }

    private static func map(_ e: URLError) -> Error {
        switch e.code {
        case .cancelled:
            CancellationError()
        case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateNotYetValid,
             .serverCertificateHasUnknownRoot, .clientCertificateRejected, .clientCertificateRequired, .appTransportSecurityRequiresSecureConnection:
            APIError.server("No secure connection to the server. Check the address and your network.")
        default:
            APIError.offline
        }
    }

    private static func failure(_ res: HTTPURLResponse, _ data: Data) -> APIError {
        switch res.statusCode {
        case 401: return .notLoggedIn
        case 403: return .forbidden
        case 429:
            let s = res.value(forHTTPHeaderField: "Retry-After").flatMap { Double($0.trimmingCharacters(in: .whitespaces)) } ?? 5
            return .busy(retryAfter: s.isFinite ? min(30, max(1, s)) : 5)
        case 300..<400: return .server("The address redirects somewhere else. Check the server address.")
        case 404: return .server("The terminal was not found at this address. Check the server address.")
        default: return .server(serverText(data) ?? "The server returned an error (\(res.statusCode)). Try again shortly.")
        }
    }

    /// Serverens egen fejltekst på engelsk, hvis den er der og er kort nok til at vise
    private static func serverText(_ data: Data) -> String? {
        guard let t = (try? JSONDecoder().decode(Failure.self, from: data))?.error?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty, t.count <= 200 else { return nil }
        return ServerText.english(t)
    }

    /// Uden for hovedtråden: et dashboard er stort, og ellers ville et hak kunne ses, mens der rulles
    @concurrent private static func decode<T: Decodable & Sendable>(_: T.Type, _ data: Data) async throws -> T {
        do { return try JSONDecoder().decode(T.self, from: data) } catch { throw APIError.server("The server's response could not be read.") }
    }
}

/// API'et omdirigerer aldrig. Gør en server det alligevel, stoppes der, så sessionen ikke følger med til en anden vært.
private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_: URLSession, task _: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse, newRequest _: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
