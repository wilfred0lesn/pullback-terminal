// Widget'ens kilde uden App Group: valg af kilde, login, session, afvist kode og de gemte tal. Intet netværk ud af maskinen.
import Foundation

private let home = URL(string: "https://terminal.test")!
private let cookieLine = "qs_session=widget.token; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=lax"

@MainActor func glanceSourceTests() async {
    func file() -> GlanceStore { GlanceStore(url: FileManager.default.temporaryDirectory.appending(path: "glance-\(UUID().uuidString).json")) }
    let none = GlanceStore(url: nil), login = WidgetLogin(server: home, passcode: "testkode")
    // En tirsdag, så MT5 altid tæller med
    let start = Date(timeIntervalSince1970: 1_797_933_600)

    await T.run("kilden: gruppen først, så serveren, ellers en besked") {
        func plan(_ m: GlanceMode, _ store: GlanceStore, server: String? = nil, code: String? = nil, plist: String? = nil) -> GlancePlan {
            .make(mode: m, server: server, passcode: code, store: store, plist: plist)
        }
        let full = file(), empty = file(), g = Glance.demo(now: start)
        full.write(g)
        defer { full.clear() }
        T.equal(plan(.automatic, full, code: "testkode"), .shared(g), "gruppen vinder")
        T.equal(plan(.automatic, empty), .gap(.noNumbers), "gruppen er der, men appen er ikke logget ind")
        T.equal(plan(.automatic, none), .gap(.setup))
        T.equal(plan(.live, full), .gap(.setup), "Live kræver en kode")
        for blank in ["", "  ", "\n"] { T.equal(plan(.automatic, none, code: blank), .gap(.setup)) }
        T.equal(plan(.demo, full, code: "testkode"), .demo)
        T.equal(plan(.automatic, none, server: "terminal.test", code: "testkode\n"), .live(login), "indsat linjeskift")
        T.equal(plan(.live, full, server: "https://terminal.test/login", code: "testkode"), .live(login), "Live springer gruppen over")
        T.equal(GlancePlan.address(" ", plist: "https://plist.test")?.host, "plist.test")
        T.equal(GlancePlan.address(nil, plist: "")?.absoluteString, GlancePlan.fallbackServer)
        for bad in ["http://terminal.test", "http://localhost:3000", "ikke en adresse"] {
            guard case .gap(.failed) = plan(.live, none, server: bad, code: "testkode", plist: "https://plist.test") else { T.check(false, "\(bad) må ikke erstattes"); continue }
        }
        var dumped = ""
        dump(login, to: &dumped)
        T.check(!"\(login) \(String(reflecting: login)) \(GlancePlan.live(login)) \(dumped)".contains("testkode"), "koden må ikke kunne skrives ud")
    }
    await T.run("demoen er frisk og har samme dom som appen") {
        let g = Glance.demo(now: start)
        T.check(!g.old(at: start), "frisk")
        T.equal(g.word, "Hold"); T.equal(g.closest?.room, 542)
        T.equal(GlanceGap.setup.word, "Set up")
    }

    let body = (try? Data(contentsOf: fixtures.appendingPathComponent("dashboard-1.json"))) ?? Data()
    let time = Box(start), code = Box(200), session = Box(200), mt5 = Box(Reply.json("{}", status: 403))
    @MainActor func fresh() {
        time.value = start; code.value = 200; session.value = 200; mt5.value = .json("{}", status: 403)
        Stub.seen.value = []
        Stub.handler.value = { r in
            switch r.url?.path {
            case "/api/login": code.value == 200 ? .json(#"{"ok":true}"#, ["Set-Cookie": cookieLine]) : code.value == 0 ? Reply(fail: .notConnectedToInternet) : .json("{}", status: code.value)
            case "/api/dashboard": session.value == 200 ? Reply(body: body) : session.value == 0 ? Reply(fail: .notConnectedToInternet) : .json("{}", status: session.value)
            default: mt5.value
            }
        }
    }
    func fetcher(_ secrets: SecretStore, _ cache: GlanceStore) -> GlanceFetcher {
        GlanceFetcher(secrets: secrets, cache: { _ in cache }, configuration: { Stub.config() }, clock: { time.value })
    }
    func paths() -> [String] { defer { Stub.seen.value = [] }; return Stub.seen.value.compactMap { $0.url?.path } }

    await T.run("live: ét login, sessionen genbruges, og flere widgets deler hentningen") {
        fresh()
        let secrets = MemoryStore(), cache = file(), f = fetcher(secrets, cache)
        defer { cache.clear() }
        async let a = f.read(login), b = f.read(login)
        let (x, y) = await (a, b)
        T.equal(x, y)
        T.equal(x.glance?.taken, start); T.equal(x.glance?.accounts.count, 2)
        T.equal(cache.read(), x.glance, "gemt til en dag uden net")
        T.equal(paths(), ["/api/login", "/api/dashboard", "/api/mt5"])
        _ = await fetcher(secrets, cache).read(login)
        T.equal(paths(), ["/api/dashboard", "/api/mt5"], "en ny proces logger ikke ind igen")
        let saved = String(decoding: try Data(contentsOf: cache.url!), as: UTF8.self)
        T.check(!saved.contains("testkode") && !saved.contains("widget.token"), "ingen hemmeligheder i filen")
    }
    await T.run("live: 401 logger ind igen én gang") {
        fresh()
        let secrets = MemoryStore(), cache = file()
        defer { cache.clear() }
        _ = await fetcher(secrets, cache).read(login)
        _ = paths()
        let count = Box(0)
        let normal = Stub.handler.value
        Stub.handler.value = { r in
            if r.url?.path == "/api/dashboard" { count.update { $0 += 1 }; if count.value == 1 { return .json("{}", status: 401) } }
            return normal(r)
        }
        let r = await fetcher(secrets, cache).read(login)
        T.check(r.glance != nil, "tal efter nyt login")
        T.equal(paths(), ["/api/dashboard", "/api/login", "/api/dashboard", "/api/mt5"])

        session.value = 401
        Stub.handler.value = normal
        let denied = await fetcher(secrets, cache).read(login)
        T.check(denied.glance == nil && cache.read() == nil, "uden adgang må gamle tal ikke stå")
        T.equal(paths(), ["/api/dashboard", "/api/login", "/api/dashboard"], "ikke i ring")
    }
    await T.run("live: en afvist kode prøves ikke igen, men en ny kode gør") {
        fresh()
        code.value = 401
        let secrets = MemoryStore(), cache = file()
        cache.write(.demo(now: start))
        let r = await fetcher(secrets, cache).read(login)
        T.equal(r, GlanceReading(gap: .failed("Wrong password. Edit the widget to change the passcode.")))
        T.check(cache.read() == nil, "gamle tal væk")
        T.equal(paths(), ["/api/login"])
        T.equal(await fetcher(secrets, cache).read(login), r, "samme besked")
        T.equal(paths(), [], "serverens spærring deles med appen")
        T.check(!String(decoding: secrets.read("refused https://terminal.test") ?? Data(), as: UTF8.self).contains("testkode"), "koden gemmes ikke")
        code.value = 200
        T.check(await fetcher(secrets, cache).read(WidgetLogin(server: home, passcode: "ny kode")).glance != nil, "ny kode")
        T.check(secrets.read("refused https://terminal.test") == nil, "glemt efter et login")
        cache.clear()

        code.value = 401
        let other = MemoryStore()
        _ = await fetcher(other, cache).read(login)
        _ = paths()
        code.value = 200
        time.value = start.addingTimeInterval(3601)
        T.check(await fetcher(other, cache).read(login).glance != nil, "prøves igen efter en time")
        cache.clear()
    }
    await T.run("live: uden net vises de sidste tal med deres egen alder") {
        fresh()
        let secrets = MemoryStore(), cache = file()
        defer { cache.clear() }
        session.value = 0
        T.equal(await fetcher(secrets, cache).read(login), GlanceReading(gap: .failed("No connection to the server.")), "intet gemt")
        session.value = 200
        let first = await fetcher(secrets, cache).read(login)
        for status in [0, 500, 429] {
            session.value = status
            time.value = time.value.addingTimeInterval(900)
            let later = await fetcher(secrets, cache).read(login)
            T.equal(later, first, "status \(status)")
            T.check(later.glance?.word(at: time.value) == "Check", "gamle tal må ikke give et råd")
        }
        // En server, der er nede ved login, er ikke en forkert kode
        let empty = MemoryStore()
        for status in [0, 503] {
            code.value = status
            T.equal(await fetcher(empty, cache).read(login), first, "login \(status)")
            T.check(empty.read("refused https://terminal.test") == nil, "ingen spærring ved \(status)")
        }
        code.value = 429
        _ = paths()
        T.equal(await fetcher(empty, cache).read(login), first, "login 429")
        _ = await fetcher(empty, cache).read(login)
        T.equal(paths(), ["/api/login"], "spærret: vent")
    }
    await T.run("live: MT5 tæller med i dommen, når ejeren må se den") {
        fresh()
        let cache = file()
        defer { cache.clear() }
        let without = await fetcher(MemoryStore(), cache).read(login).glance
        let d = try JSONDecoder().decode([String: Dashboard].self, from: JSONSerialization.data(withJSONObject: ["dashboard": (JSONSerialization.jsonObject(with: body) as! [String: Any])["dashboard"]!]))["dashboard"]!
        T.equal(without, Glance(d, mt5: nil, taken: start), "403 er ukendt og ikke et problem")
        mt5.value = .json(#"{"ok":true,"watch":null}"#)
        T.equal(await fetcher(MemoryStore(), cache).read(login).glance, Glance(d, mt5: mt5Problem(nil, now: start), taken: start))
    }
    Stub.handler.value = { _ in Reply(fail: .notConnectedToInternet) }
}
