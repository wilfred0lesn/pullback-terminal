// LiveAPI og serveradresse. Intet netværk ud af maskinen.
import Foundation

private let home = URL(string: "https://terminal.test")!
private let cookieLine = "qs_session=hemmelig.token.1; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=lax"

private func respond(_ f: @escaping @Sendable (URLRequest) -> Reply) { Stub.handler.value = f; Stub.seen.value = [] }

/// API der er logget ind på testværten
private func loggedIn(_ store: SecretStore = MemoryStore(), clock: @escaping @Sendable () -> Date = { Date() }) async throws -> LiveAPI {
    let api = LiveAPI(server: home, store: store, configuration: Stub.config(), clock: clock)
    respond { _ in .json(#"{"ok":true}"#, ["Set-Cookie": cookieLine]) }
    try await api.login(username: nil, passcode: "kode")
    return api
}

@MainActor func apiTests() async {
    await T.run("serveradresse") {
        let ok: [(String, String)] = [
            ("https://terminal.test", "https://terminal.test"), (" Terminal.TEST/login?x=1#y ", "https://terminal.test"), ("https://terminal.test:443/", "https://terminal.test"),
            ("terminal.test:8443", "https://terminal.test:8443"), ("localhost:3000", "http://localhost:3000"), ("http://127.0.0.1:3000/", "http://127.0.0.1:3000"), ("https://localhost", "https://localhost"),
        ]
        for (s, w) in ok { T.equal(ServerAddress.parse(s)?.absoluteString, w, s) }
        for s in ["", "  ", "http://terminal.test", "ftp://terminal.test", "file:///etc/passwd", "javascript:alert(1)", "https://bruger:kode@terminal.test", "https://", "terminal", "http://localhost.evil.test",
                  "http://127.0.0.1.evil.test", "https://a b.test", "https://.test", "https://terminal.test\\@evil.test"] {
            T.check(ServerAddress.parse(s) == nil, "\(s) skal afvises, fik \(ServerAddress.parse(s)?.absoluteString ?? "")")
        }
        let name = "qs-core-tests-\(UUID().uuidString)"
        let d = UserDefaults(suiteName: name)!
        defer { d.removePersistentDomain(forName: name) }
        T.check(ServerAddress.load(defaults: d, plist: nil) == nil && ServerAddress.load(defaults: d, plist: "") == nil, "tom adresse")
        T.equal(ServerAddress.load(defaults: d, plist: "https://plist.test")?.host, "plist.test")
        ServerAddress.save(home, to: d)
        T.equal(ServerAddress.load(defaults: d, plist: "https://plist.test")?.host, "terminal.test", "egen adresse vinder")
    }
    await T.run("login sender det rigtige og gemmer sessionen") {
        let store = MemoryStore()
        let api = try await loggedIn(store)
        let r = Stub.seen.value[0]
        T.equal(r.httpMethod, "POST")
        T.equal(r.url?.absoluteString, "https://terminal.test/api/login")
        T.check(r.value(forHTTPHeaderField: "Cookie") == nil, "ingen cookie ved login")
        let c = api.sessionCookie()
        T.equal(c?.value, "hemmelig.token.1")
        T.equal(c?.domain, "terminal.test")
        T.check(c?.isSecure == true && c?.isHTTPOnly == true, "Secure og HttpOnly")
        T.check(abs((c?.expiresDate ?? .distantPast).timeIntervalSinceNow - 2_592_000) < 60, "udløb efter 30 dage")
        // Ny start af appen
        T.equal(LiveAPI(server: home, store: store, configuration: Stub.config()).sessionCookie()?.value, "hemmelig.token.1")
        T.check(LiveAPI(server: URL(string: "https://anden.test"), store: store, configuration: Stub.config()).sessionCookie() == nil, "sessionen er bundet til serveren")
        T.check(LiveAPI(server: URL(string: "https://terminal.test:8443"), store: store, configuration: Stub.config()).sessionCookie() == nil, "også til porten")
    }
    await T.run("login-fejl er på engelsk og gemmer intet") {
        let api = LiveAPI(server: home, store: MemoryStore(), configuration: Stub.config())
        let cases: [(Reply, String)] = [
            (.json(#"{"ok":false,"error":"Forkert brugernavn eller adgangskode"}"#, status: 401), "Wrong username or password"),
            (.json(#"{"ok":false}"#, status: 401), "Wrong password"),
            (.json(#"{"ok":false,"error":"For mange forsøg. Prøv igen om 12 minutter."}"#, status: 429), "Too many attempts. Try again in 12 minutes."),
            (.json("", status: 429), "Too many attempts. Try again in 15 minutes."),
            (.json(#"{"ok":true}"#), "The server did not return a session. Check the address."),
            (.json(#"{"ok":true}"#, ["Set-Cookie": "qs_session=; Path=/"]), "The server did not return a session. Check the address."),
            (.json(#"{"ok":true}"#, ["Set-Cookie": "qs_session=x; Path=/; Domain=evil.test"]), "The server did not return a session. Check the address."),
        ]
        for (reply, text) in cases {
            respond { _ in reply }
            let e = await T.error { try await api.login(username: "x", passcode: "y") }
            T.equal(e as? APIError, .server(text))
            T.equal(Stub.seen.value.count, 1, "intet nyt forsøg")
        }
        T.check(api.sessionCookie() == nil, "ingen session")
    }
    await T.run("fejlkoder oversættes, og kun 401 sletter sessionen") {
        let api = try await loggedIn()
        let cases: [(Reply, APIError)] = [
            (.json(#"{"ok":false}"#, status: 403), .forbidden),
            (.json("{}", status: 429, ["Retry-After": "7"]), .busy(retryAfter: 7)),
            (.json("{}", status: 429, ["Retry-After": "0"]), .busy(retryAfter: 1)),
            (.json("{}", status: 429, ["Retry-After": "9999"]), .busy(retryAfter: 30)),
            (.json("{}", status: 429, ["Retry-After": "nan"]), .busy(retryAfter: 5)),
            (.json("{}", status: 429), .busy(retryAfter: 5)),
            (.json("", status: 500), .server("The server returned an error (500). Try again shortly.")),
            (.json(#"{"error":"Databasen sover"}"#, status: 503), .server("Databasen sover")), // ukendt tekst vises uændret
            (.json(#"{"error":"Ugyldig forespørgsel"}"#, status: 400), .server("Invalid request")),
            (.json("<html>", status: 404), .server("The terminal was not found at this address. Check the server address.")),
            (.json("<html>login</html>"), .server("The server's response could not be read.")),
            (.json(""), .server("The server's response could not be read.")),
            (.json(#"{"ok":true,"dashboard":{"version":2}}"#), .server("The server is newer than the app. Update the app.")),
            (Reply(fail: .notConnectedToInternet), .offline), (Reply(fail: .timedOut), .offline), (Reply(fail: .cannotFindHost), .offline),
            (Reply(fail: .serverCertificateUntrusted), .server("No secure connection to the server. Check the address and your network.")),
        ]
        for (reply, want) in cases {
            respond { _ in reply }
            let e = await T.error { _ = try await api.dashboard() }
            T.equal(e as? APIError, want)
            T.check(api.sessionCookie() != nil, "sessionen skal overleve \(want)")
        }
        respond { _ in .json(#"{"ok":false}"#, status: 401) }
        let e = await T.error { _ = try await api.dashboard() }
        T.equal(e as? APIError, .notLoggedIn)
        T.check(api.sessionCookie() == nil, "401 sletter sessionen")
        Stub.seen.value = []
        _ = await T.error { _ = try await api.dashboard() }
        T.equal(Stub.seen.value.count, 0, "uden session spørges serveren ikke")
    }
    await T.run("gyldige svar og cookie-hoved") {
        let api = try await loggedIn()
        let body = try Data(contentsOf: fixtures.appendingPathComponent("dashboard-1.json"))
        respond { r in
            switch r.url?.path {
            case "/api/dashboard": Reply(body: body)
            case "/api/mt5": .json(#"{"ok":true,"watch":{"v":1,"at":5,"running":true,"algo":null,"ea":true}}"#)
            default: .json(#"{"ok":true,"news":{"asof":1,"items":[{"t":1,"src":"ECB","title":"x","url":"https://x.test","ccy":["EUR"]}],"failed":[]}}"#)
            }
        }
        T.equal(try await api.dashboard().accounts.value?.count, 2)
        T.equal(try await api.mt5(), Mt5Watch(v: 1, at: 5, running: true, algo: nil, ea: true))
        T.equal(try await api.news().items.count, 1)
        T.check(Stub.seen.value.allSatisfy { $0.httpMethod == "GET" && $0.value(forHTTPHeaderField: "Cookie") == "qs_session=hemmelig.token.1" }, "GET med cookie")
        respond { _ in .json(#"{"ok":true,"watch":null}"#) }
        T.check(try await api.mt5() == nil, "ingen melding endnu")
    }
    await T.run("udløb, serverskift og logout uden net") {
        let time = Box(Date())
        let store = MemoryStore()
        var api = try await loggedIn(store) { time.value }
        time.value = Date().addingTimeInterval(31 * 86400)
        T.check(api.sessionCookie() == nil && store.read("https://terminal.test") == nil, "udløbet session slettes")

        api = try await loggedIn(store)
        api.setServer(home)
        T.check(api.sessionCookie() != nil, "samme server beholder sessionen")
        api.setServer(URL(string: "https://anden.test")!)
        T.check(api.sessionCookie() == nil && store.read("https://terminal.test") == nil, "ny server sletter sessionen")
        Stub.seen.value = []
        _ = await T.error { _ = try await api.dashboard() }
        T.equal(Stub.seen.value.count, 0, "gammel session sendes aldrig til ny server")

        api = try await loggedIn(store)
        respond { _ in Reply(fail: .notConnectedToInternet) }
        await api.logout()
        T.equal(Stub.seen.value.map { $0.url!.path }, ["/api/logout"])
        T.check(api.sessionCookie() == nil && store.read("https://terminal.test") == nil, "logout virker uden net")
    }
    await T.run("logout under login vinder") {
        let api = LiveAPI(server: home, store: MemoryStore(), configuration: Stub.config())
        respond { _ in Thread.sleep(forTimeInterval: 0.15); return .json(#"{"ok":true}"#, ["Set-Cookie": cookieLine]) }
        async let e = T.error { try await api.login(username: nil, passcode: "k") }
        try await Task.sleep(for: .milliseconds(50))
        await api.logout()
        T.check(await e is CancellationError, "login skal afbrydes")
        T.check(api.sessionCookie() == nil, "sent svar må ikke logge ind igen")
    }
    await T.run("rigtig HTTP: ingen omdirigering, og sessionen forlader ikke serveren") {
        let a = try LocalServer(), b = try LocalServer()
        let urlA = await a.start(), urlB = await b.start()
        defer { a.stop(); b.stop() }
        let api = LiveAPI(server: urlA, store: MemoryStore())
        a.reply.value = .json(#"{"ok":true}"#, ["Set-Cookie": "qs_session=lokal; Path=/; Max-Age=600; HttpOnly"])
        try await api.login(username: "anna", passcode: "æøå \"1\"")
        T.check(a.requests.value[0].hasPrefix("POST /api/login HTTP/1.1"), "sti")
        let sent = a.requests.value[0].components(separatedBy: "\r\n\r\n")[1]
        T.equal(try JSONDecoder().decode([String: String].self, from: Data(sent.utf8)), ["username": "anna", "passcode": "æøå \"1\""])
        T.check(api.sessionCookie()?.isSecure == false, "http på localhost er ikke Secure")

        for (status, target) in [(302, urlB.absoluteString + "/x"), (307, urlB.absoluteString + "/api/dashboard"), (302, "/login")] {
            a.requests.value = []
            a.reply.value = Reply(status: status, headers: ["Location": target, "Set-Cookie": "qs_session=ny; Path=/"])
            let e = await T.error { _ = try await api.dashboard() }
            T.equal(e as? APIError, .server("The address redirects somewhere else. Check the server address."))
            T.equal(a.requests.value.count, 1, "omdirigeringen følges ikke")
            T.check(a.requests.value[0].contains("Cookie: qs_session=lokal\r\n"), "egen cookie sendes, og serverens nye ignoreres")
        }
        a.reply.value = Reply(status: 307, headers: ["Location": urlB.absoluteString + "/api/login"])
        T.check(await T.error { try await api.login(username: nil, passcode: "k") } != nil, "login må ikke følge med")
        T.equal(b.requests.value.count, 0, "den anden server får intet")
    }
}
