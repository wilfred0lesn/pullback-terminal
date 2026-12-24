// Lille testløber (XCTest kræver Xcode), en URLProtocol-stub, en lokal HTTP-server og en falsk API.
import Foundation
import Network

@MainActor enum T {
    static var checks = 0, failures = 0, tests = 0
    static func check(_ ok: Bool, _ what: @autoclosure () -> String, line: Int = #line, file: String = #fileID) {
        checks += 1
        if !ok { failures += 1; print("  FEJL \(file):\(line) \(what())") }
    }
    static func equal<V: Equatable>(_ a: V, _ b: V, _ what: String = "", line: Int = #line, file: String = #fileID) {
        check(a == b, "\(what) fik \(a), ventede \(b)", line: line, file: file)
    }
    static func run(_ name: String, _ body: () async throws -> Void) async {
        tests += 1
        let before = failures
        do { try await body() } catch { failures += 1; print("  FEJL uventet fejl: \(error)") }
        print("\(before == failures ? "ok  " : "FEJL") \(name)")
    }
    static func error(_ body: () async throws -> Void) async -> Error? {
        do { try await body(); return nil } catch { return error }
    }
    static func until(_ seconds: Double = 3, _ ok: () -> Bool) async -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while !ok() {
            if Date() > end { return false }
            try? await Task.sleep(for: .milliseconds(5))
        }
        return true
    }
}

/// Beskyttet værdi, der kan deles mellem tråde
final class Box<V>: @unchecked Sendable {
    private let lock = NSLock()
    private var v: V
    init(_ v: V) { self.v = v }
    var value: V { get { lock.withLock { v } } set { lock.withLock { v = newValue } } }
    func update(_ f: (inout V) -> Void) { lock.withLock { f(&v) } }
}

struct Reply: Sendable {
    var status = 200
    var headers: [String: String] = ["Content-Type": "application/json"]
    var body = Data()
    var fail: URLError.Code?
    static func json(_ s: String, status: Int = 200, _ headers: [String: String] = [:]) -> Reply {
        Reply(status: status, headers: ["Content-Type": "application/json"].merging(headers) { $1 }, body: Data(s.utf8))
    }
}

final class Stub: URLProtocol, @unchecked Sendable {
    static let handler = Box<@Sendable (URLRequest) -> Reply>({ _ in Reply(fail: .notConnectedToInternet) })
    static let seen = Box<[URLRequest]>([])

    static func config() -> URLSessionConfiguration {
        let c = URLSessionConfiguration.ephemeral
        c.protocolClasses = [Stub.self]
        return c
    }
    override class func canInit(with _: URLRequest) -> Bool { true }
    override class func canonicalRequest(for r: URLRequest) -> URLRequest { r }
    override func stopLoading() {}
    override func startLoading() {
        Self.seen.update { $0.append(request) }
        let r = Self.handler.value(request)
        if let f = r.fail { client?.urlProtocol(self, didFailWithError: URLError(f)); return }
        let res = HTTPURLResponse(url: request.url!, statusCode: r.status, httpVersion: "HTTP/1.1", headerFields: r.headers)!
        client?.urlProtocol(self, didReceive: res, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: r.body)
        client?.urlProtocolDidFinishLoading(self)
    }
}

/// Rigtig HTTP på 127.0.0.1, så omdirigeringer og cookies prøves mod systemets egen netværkskode
final class LocalServer: Sendable {
    let requests = Box<[String]>([])
    let reply = Box<Reply>(Reply())
    private let listener: NWListener
    private let queue = DispatchQueue(label: "test-server")

    init() throws {
        let p = NWParameters.tcp
        p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        listener = try NWListener(using: p)
    }
    func start() async -> URL {
        listener.newConnectionHandler = { [self] c in c.start(queue: queue); read(c, Data()) }
        listener.start(queue: queue)
        while listener.port == nil || listener.port?.rawValue == 0 { try? await Task.sleep(for: .milliseconds(2)) }
        return URL(string: "http://127.0.0.1:\(listener.port!.rawValue)")!
    }
    func stop() { listener.cancel() }

    private func read(_ c: NWConnection, _ got: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [self] d, _, done, _ in
            let all = got + (d ?? Data())
            guard let text = String(data: all, encoding: .utf8), let end = text.range(of: "\r\n\r\n") else {
                if !done { read(c, all) }
                return
            }
            let length = text.lowercased().components(separatedBy: "content-length: ").dropFirst().first.flatMap { Int($0.prefix { $0.isNumber }) } ?? 0
            if text[end.upperBound...].utf8.count < length, !done { return read(c, all) }
            requests.update { $0.append(text) }
            let r = reply.value
            var head = "HTTP/1.1 \(r.status) X\r\nConnection: close\r\nContent-Length: \(r.body.count)\r\n"
            for (k, v) in r.headers { head += "\(k): \(v)\r\n" }
            c.send(content: Data((head + "\r\n").utf8) + r.body, completion: .contentProcessed { _ in c.cancel() })
        }
    }
}

/// Falsk API til AppModel
final class FakeAPI: SessionAPI, @unchecked Sendable {
    private let lock = NSLock()
    private var url: URL?
    private var token: String?
    let calls = Box<[String]>([])
    let delay = Box<Double>(0)
    let running = Box<[String: Int]>([:])
    let overlap = Box(false)
    let onDashboard = Box<@Sendable () throws -> Dashboard>({ DemoData.dashboard(now: Date()) })
    let onMt5 = Box<@Sendable () throws -> Mt5Watch?>({ DemoData.mt5(now: Date()) })
    let onNews = Box<@Sendable () throws -> NewsData>({ DemoData.news(now: Date()) })
    /// Kaldes før hvert svar til de nye skærme, så testen kan lade dem fejle
    let onDesk = Box<@Sendable () throws -> Void>({})
    let onLogin = Box<@Sendable () throws -> Void>({})

    init(url: URL? = URL(string: "https://terminal.test"), token: String? = "t") { self.url = url; self.token = token }
    var server: URL? { lock.withLock { url } }
    func setServer(_ u: URL) { lock.withLock { url = u; token = nil } }
    func sessionCookie() -> HTTPCookie? {
        lock.withLock { token.flatMap { HTTPCookie(properties: [.name: "qs_session", .value: $0, .domain: "terminal.test", .path: "/"]) } }
    }
    func count(_ name: String) -> Int { calls.value.filter { $0 == name }.count }

    private func call<V>(_ name: String, _ f: () throws -> V) async throws -> V {
        calls.update { $0.append(name) }
        running.update { $0[name, default: 0] += 1 }
        if running.value[name]! > 1 { overlap.value = true }
        defer { running.update { $0[name]! -= 1 } }
        if delay.value > 0 { try await Task.sleep(for: .seconds(delay.value)) }
        return try f()
    }
    func login(username _: String?, passcode _: String) async throws { try await call("login", onLogin.value); lock.withLock { token = "t" } }
    func logout() async { calls.update { $0.append("logout") }; lock.withLock { token = nil } }
    func dashboard() async throws -> Dashboard { try await call("dashboard", onDashboard.value) }
    func mt5() async throws -> Mt5Watch? { try await call("mt5", onMt5.value) }
    func news() async throws -> NewsData { try await call("news", onNews.value) }

    private func desk<V>(_ name: String, _ v: V) async throws -> V { try await call(name) { try onDesk.value(); return v } }
    func equitySnapshot() async throws -> EqSnapshot? { try await desk("snapshot", DemoDesk.snapshot(now: Date())) }
    func equityWatchlist() async throws -> EqWatchlist { try await desk("watchlist", DemoDesk.watchlist()) }
    func equityAnalysis(_ sym: String) async throws -> EqAnalysis { try await desk("analysis", DemoDesk.analysis(sym, now: Date())) }
    func equityBars(_ sym: String) async throws -> [EqBar] { try await desk("bars", DemoDesk.bars(sym, now: Date())) }
    func usdRates() async throws -> UsdRates { try await desk("rates", DemoDesk.rates(now: Date())) }
    func solPrices(days _: [String]) async throws -> SolPrices { try await desk("sol", DemoDesk.sol(now: Date())) }
    func solBalance(_: String) async throws -> SolBalance { try await desk("balance", SolBalance(sol: 1.5, tokens: [])) }
    func solWallet(_: String, before _: String?) async throws -> SolPage { try await desk("wallet", DemoDesk.wallet(now: Date())) }
    func personal() async throws -> Personal { try await desk("personal", DemoDesk.personal(now: Date())) }
    func tokenUsage() async throws -> TokenUsage? { try await desk("tokens", DemoDesk.tokens(now: Date())) }
    func lab() async throws -> LabStatus { try await desk("lab", DemoDesk.lab(now: Date())) }
    func labSurface() async throws -> LabSurface { try await desk("surface", DemoDesk.surface(now: Date())) }
    func modelSnapshot() async throws -> ModelSnapshot? { try await desk("market", DemoDesk.model(now: Date())) }
}
