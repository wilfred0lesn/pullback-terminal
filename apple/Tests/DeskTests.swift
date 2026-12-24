// Stocks, Crypto, My Edge og Token Usage: afkodning af svar fra den rigtige TypeScript, tilgivende felter, adresser og navigation.
import AppKit
import Foundation

private func data(_ name: String) throws -> Data { try Data(contentsOf: fixtures.appendingPathComponent(name)) }
private func read<V: Decodable>(_ name: String, _: V.Type = V.self) throws -> V { try JSONDecoder().decode(V.self, from: data(name)) }
private func json<V: Decodable>(_ s: String, _: V.Type = V.self) throws -> V { try JSONDecoder().decode(V.self, from: Data(s.utf8)) }
private func near(_ a: Double?, _ b: Double?) -> Bool { a == nil && b == nil || abs((a ?? .infinity) - (b ?? -.infinity)) < 1e-9 }

@MainActor func deskTests() async {
    await T.run("aktier: snapshot og afledte tal som på nettet") {
        struct File: Decodable { struct Body: Decodable { let snapshot: EqSnapshot }; let body: Body; let derived: [String: [Double?]] }
        let f: File = try read("desk-snapshot.json"), s = f.body.snapshot
        T.equal(s.rows.count, 4); T.equal(s.missing, ["NVDA"]); T.check(!s.sectors.isEmpty && s.rows.allSatisfy { $0.spark.count == 30 && $0.chg.d1 != nil }, "rækker")
        for r in s.rows {
            let d = f.derived[r.sym]!
            T.check(near(r.relVol, d[0]) && near(r.vsSma200, d[1]) && near(r.pos52, d[2]), "\(r.sym) afledte tal")
        }
        let b = EqBreadth(s.rows, .d1)
        T.equal(b.up + b.down + b.flat, 4)
    }
    await T.run("aktier: manglende og forkerte felter vælter intet") {
        let s: EqSnapshot = try json(#"{"v":1,"rows":[{"sym":"A","px":10},{"sym":"B"},{"sym":"C","px":5,"chg":{"d1":"nej","w1":2},"spark":[1,null,3],"rsi14":71,"pe":null},7],"sectors":null}"#)
        T.equal(s.rows.map(\.sym), ["A", "C"]); T.equal(s.rows[0].name, "A"); T.check(s.sectors.isEmpty && s.rows[0].chg.d1 == nil && s.rows[0].tags.isEmpty, "tomme felter")
        T.equal(s.rows[1].spark, [1, 3]); T.equal(s.rows[1].tags, ["RSI HIGH"])
        T.equal(EqSort.rsi.sorted(s.rows, .d1).map(\.sym), ["C", "A"]); T.equal(EqSort.rsi.sorted(s.rows, .d1, descending: false).map(\.sym), ["C", "A"], "manglende tal sidst")
        T.check(EqBreadth([], .d1).median == nil, "ingen rækker")
    }
    await T.run("aktier: alle analysepaneler kan læses og er på engelsk") {
        let a: EqAnalysis = try read("desk-analysis.json"), w: EqWatchlist = try read("desk-watchlist.json")
        T.equal(a.panels.map(\.id), ["perf", "market", "vol", "dist", "sharpe", "trend", "regime"])
        // Enten antal dage eller datoer. Ellers ville alle punkter lande samme sted.
        func axis(_ d: [String]) -> Bool { AnalysisView.steps(d) != nil || d.allSatisfy { TokenPeriods.date($0) != nil } }
        T.equal(AnalysisView.steps(["2d", "+20d"]), [2, 20]); T.check(AnalysisView.steps(["2026-12-01"]) == nil && AnalysisView.steps([]) == nil, "datoer")
        var kinds = Set<String>()
        for v in (a.panels + [w.structure!]).flatMap(\.views) {
            switch v {
            case .stats(let r): kinds.insert("stats"); T.check(!r.isEmpty && r.allSatisfy { $0.shown != Fmt.missing }, "tal")
            case .line(let d, let s, _, _): kinds.insert("line"); T.check(s.allSatisfy { $0.v.count == d.count }, "længde"); T.check(axis(d), "akse \(d.prefix(2))")
            case .bands(let d, let m, let lo, let hi, _): kinds.insert("bands"); T.check([m.count, lo.count, hi.count].allSatisfy { $0 == d.count }, "bånd"); T.equal(AnalysisView.steps(d)?.first, 5)
            case .hist(let b, _): kinds.insert("hist"); T.check(b.count > 10, "søjler")
            case .scatter(let x, let y, _, _, let fit): kinds.insert("scatter"); T.check(x.count == y.count && fit != nil, "punkter")
            case .matrix(let l, let m): kinds.insert("matrix"); T.equal(l.count, m.count)
            }
        }
        T.equal(kinds.count, 6, "alle slags visninger")
        T.equal(w.items.first?.benchmark, true)
        let odd: EqAnalysis = try json(#"{"analyses":[{"id":"x","status":"ok","views":[{"kind":"hologram"},{"kind":"stats","rows":[{"label":"a","value":"< 0.0001","digits":4},{"label":"b","value":null},{"label":"c","value":1.5,"unit":"dage","digits":1,"ci":[1]}]}]},{"title":"uden id"}]}"#)
        T.equal(odd.panels.count, 1); T.equal(odd.panels[0].views.count, 1, "ukendt visning springes over")
        if case .stats(let r) = odd.panels[0].views[0] { T.equal(r.map(\.shown), ["< 0.0001", "–", "1.5 days"]); T.check(r[2].ci == nil, "halvt interval") }
    }
    await T.run("min kant: rapport, kurve og opdelinger") {
        let p: Personal = try read("desk-personal.json"), r = p.report!
        T.equal(p.count, 44); T.equal(r.trades.count, 44); T.equal(r.unread, 0); T.equal(r.summary.nWithR, r.trades.filter(\.inR).count)
        T.check(near((r.summary.netUsd! * 100).rounded(), (EdgeStats.curve(r.trades, inR: false).last!.value * 100).rounded()), "kurven ender i serverens netto")
        let rs = EdgeStats.curve(r.trades, inR: true)
        T.equal(rs.count, r.summary.nWithR)
        T.check(abs(rs.last!.value / Double(rs.count) - r.summary.expR!.value) < 1e-6, "snittet er serverens E[R]")
        for s in EdgeStats.Split.allCases { T.equal(EdgeStats.groups(r.trades, by: s).reduce(0) { $0 + $1.n }, 44, s.rawValue) }
        T.check(r.pass != nil && r.pass!.cells.count == r.pass!.edgeFracs.count * r.pass!.riskPcts.count, "pass")
        T.equal(r.account?.phaseTitle, "Phase 1")
        T.equal(EdgeStats.drawdown([1, 3, 0.5, 2, -1].enumerated().map { .init(id: $0.offset, date: .now, value: $0.element) }), 4)
        T.equal(EdgeStats.drawdown([.init(id: 0, date: .now, value: -2)]), 2, "fald fra nul")
        T.equal(EdgeStats.drawdown([]), 0)
        T.equal(["06:59", "07:00", "13:00", "21:00"].map { EdgeStats.Split.session(try! Date("2026-12-01T\($0):00Z", strategy: .iso8601)) }, ["Asia", "London", "New York", "Late"])
    }
    await T.run("min kant: tom, halv og ulæselig rapport") {
        let empty: Personal = try json(#"{"ok":true,"account":null,"importedAt":null,"count":0,"report":null}"#)
        T.check(empty.report == nil && empty.count == 0, "tom")
        let stub: Personal = try json(#"{"count":3,"report":{"note":"stub"}}"#)
        T.check(stub.report == nil && stub.count == 3, "rapport ikke klar")
        let half: Personal = try json(#"{"count":2,"report":{"account":{"size":5000,"phase":"funded"},"summary":{"n":2,"win":{"value":0.5,"ci":[0.1]},"pf":null},"trades":[{"id":"1","symbol":"X","side":"sell","openTime":"2026-12-01T07:00:00Z","closeTime":"2026-12-01T08:00:00.000Z","profitUsd":-5},{"id":"2"}]}}"#)
        T.equal(half.report?.trades.count, 1); T.equal(half.report?.unread, 1, "tabt handel skal kunne siges"); T.equal(half.report?.account?.phaseTitle, "Funded")
        T.check(half.report?.summary.fewTrades == true && half.report?.summary.win?.ci == nil && half.report?.warnings == nil, "manglende felter")
    }
    await T.run("krypto: kurser, wallet og adresser") {
        struct File: Decodable { struct Case: Decodable { let text, kind: String }; let rates: UsdRates; let sol: SolPrices; let wallet: SolPage; let addresses: [Case] }
        let f: File = try read("desk-crypto.json")
        T.equal(f.rates.days.last?.rate, 6.4243); T.equal(f.sol.points.map(\.px), [59.42, 59.37, 60.5, 60.2], "dage i rækkefølge"); T.check(near(f.sol.change, (60.2 / 59.37 - 1) * 100), "et helt døgn")
        T.check(SolPrices(source: "", points: Array(f.sol.points.suffix(2))).change == nil, "ikke et helt døgn")
        T.equal(f.wallet.entries.map(\.title), ["Other", "Swap"]); T.equal(f.wallet.entries[1].line, "1.5 SOL → 1,234.57 WIF")
        for c in f.addresses {
            let k = switch SolAddress(c.text) { case .address: "sol"; case .secret: "secret"; case .bad: "bad" }
            T.equal(k, c.kind, "adresse \(c.text.prefix(12)) (\(c.text.count))")
        }
        let demo = DemoDesk.sol(now: Date())
        T.check(demo.change != nil && demo.day.count > 280, "døgn")
        let many = UsdRates(source: "", asOf: nil, days: (0..<4000).map { .init(day: "\($0)", rate: 6) })
        T.check(many.recent(4000).count <= 320 && many.recent(4000).last?.day == "3999", "udtynding beholder det nyeste")
        T.equal(SolPrices.days(try Date("2027-01-01T00:30:00Z", strategy: .iso8601)), ["2026-12-31", "2027-01-01"])
    }
    await T.run("Phantom: link, svar og afvisning") {
        struct Box: Decodable { let text, data: String }
        struct File: Decodable { let appSecret, appPublic, phantom, nonce, address, data, bad: String; let boxes: [Box] }
        let f: File = try read("phantom.json"), hex = Array(f.appSecret)
        let secret = stride(from: 0, to: hex.count, by: 2).map { UInt8(String(hex[$0...($0 + 1)]), radix: 16)! }
        let link = PhantomLink(key: try .init(rawRepresentation: secret))
        func reply(_ data: String, _ nonce: String? = nil) -> URL { URL(string: "pullbackterminal://phantom?phantom_encryption_public_key=\(f.phantom)&nonce=\(nonce ?? f.nonce)&data=\(data)")! }
        T.equal(link.url.absoluteString, "https://phantom.com/ul/v1/connect?app_url=pullbackterminal%3A%2F%2Fapp&dapp_encryption_public_key=\(f.appPublic)&redirect_link=pullbackterminal%3A%2F%2Fphantom&cluster=mainnet-beta")
        T.equal(try link.address(from: reply(f.data)), f.address)
        for b in f.boxes { T.equal(link.open(Base58.decode(b.data)!, nonce: Base58.decode(f.nonce)!, from: Base58.decode(f.phantom)!).map { String(decoding: $0, as: UTF8.self) }, b.text, "som TweetNaCl, \(b.text.count) tegn") }
        var bent = Base58.decode(f.data)!; bent[40] ^= 1
        for bad in [reply(f.bad), reply(Base58.encode(bent)), reply(f.data, f.phantom), reply("0OIl"), URL(string: "pullbackterminal://phantom")!] {
            T.equal(await T.error { _ = try link.address(from: bad) } as? PhantomLink.Failure, .unreadable)
        }
        T.check((try? PhantomLink().address(from: reply(f.data))) == nil, "en anden nøgle kan ikke læse svaret")
        T.equal(await T.error { _ = try link.address(from: URL(string: "pullbackterminal://phantom?errorCode=4001&errorMessage=x")!) } as? PhantomLink.Failure, .rejected)
        for raw: [UInt8] in [[], [0, 0, 1], [255, 254, 0]] where !raw.isEmpty { T.equal(Base58.decode(Base58.encode(raw)), raw) }

        let api = FakeAPI(), m = AppModel(api: api)
        await m.desk.phantomReplied(reply(f.data))
        T.check(m.desk.walletAddress == nil && m.desk.walletProblem == nil, "et svar, ingen har bedt om")
        _ = m.desk.connectPhantom()
        await m.desk.phantomReplied(URL(string: "pullbackterminal://phantom?errorCode=4001")!)
        T.check(m.desk.walletAddress == nil && m.desk.walletProblem?.contains("Nothing was shared") == true, "afvist")
        T.check(m.desk.setWallet(f.address) == nil, "adresse")
        await m.desk.loadBalance()
        T.equal(m.desk.balance.value?.sol, 1.5)
        m.desk.forgetWallet()
        T.check(m.desk.balance.value == nil, "glemt")
    }
    await T.run("tokens: siden læses, og perioderne er som på nettet") {
        struct Cell: Decodable { let s: String?; let n: Int?; init(from d: Decoder) throws { let c = try d.singleValueContainer(); s = try? c.decode(String.self); n = try? c.decode(Int.self) } }
        struct View: Decodable { let total: Int; let days, weeks: [[Cell]] }
        struct File: Decodable { let page: String; let periods: [View]; let compact: [[String]] }
        let f: File = try read("desk-tokens.json"), u = try TokenPage.parse(f.page)!
        T.equal(u.days.count, 6)
        for (v, cache) in zip(f.periods, [true, false]) {
            let days = TokenPeriods.days(u, cache: cache), weeks = TokenPeriods.weeks(days)
            T.equal(days.reduce(0) { $0 + $1.tokens }, v.total)
            T.equal(days.map { "\($0.from) \($0.tokens) \($0.prev ?? -1)" }, v.days.map { "\($0[0].s!) \($0[1].n!) \($0[2].n ?? -1)" }, "dage")
            T.equal(weeks.map { "\($0.from) \($0.tokens) \($0.prev ?? -1) \(TokenPeriods.week($0.from))" }, v.weeks.map { "\($0[0].s!) \($0[1].n!) \($0[2].n ?? -1) \($0[3].n!)" }, "uger")
        }
        for c in f.compact { T.equal(TokenPeriods.compact(Int(c[0])!), c[1]) }
    }
    await T.run("tokens: tom, gæst, henvisning og nyt format") {
        func page(_ s: String) -> String { "<script>self.__next_f.push([1,\(String(decoding: try! JSONEncoder().encode(s), as: UTF8.self))])</script>" }
        T.check(try TokenPage.parse(page(#"5:{"owner":true,"usage":null}"#)) == nil, "ikke lagt op")
        for (html, want) in [(page(#"5:{"owner":false,"usage":null}"#), APIError.forbidden), ("<html></html>", .server("The token page has a new format. Update the app.")),
                             (page(#"5:{"owner":true,"usage":{"v":2,"asOf":1,"days":[]}}"#), .server("The token page has a new format. Update the app.")),
                             (page(#"5:{"owner":true,"usage":{"v":1,"asOf":1,"days":[["2026-12-01",1,2,3,4,5],["i går",1,2,3,4,5]]}}"#), .server("The token page has a new format. Update the app."))] {
            T.equal(await T.error { _ = try TokenPage.parse(html) } as? APIError, want)
        }
        let split = try TokenPage.parse(page("1a:[[\"2026-12-01\",1,2,3,4,5]]\n") + page(#"5:{"owner":true,"usage":{"v":1,"asOf":1796083200000,"days":"$1a"}}"#))
        T.equal(split?.days.first?.total(cache: true), 10, "værdi på egen linje")
    }
    await T.run("alle tekster til de nye skærme er oversat") {
        let texts: [String] = try read("desk-texts.json")
        T.check(texts.count > 70, "for få: \(texts.count)")
        func numbers(_ s: String) -> [String] { s.matches(of: /\d+(?:\.\d+)?/).map { String($0.0) }.sorted() }
        // Ens på begge sprog
        let same = /^[A-Z]{3,5}$|^(Beta|Drawdown|Excess kurtosis|Jarque-Bera p|Variance ratio \(5 d\)|VR\(q\)|1 = random walk|Probabilistic Sharpe Ratio|%)$|^[A-Z]{3,5} [+-]/
        for t in texts where t.firstMatch(of: same) == nil {
            let e = ServerText.english(t)
            T.check(e != t, "ikke oversat: \(t)")
            T.check(!looksDanish(e), "dansk tilbage: \(e)")
            T.equal(numbers(e), numbers(t), "tal i: \(t)")
            T.equal(ServerText.english(e), e, "engelsk røres ikke")
        }
    }
    await T.run("de nye kald: GET med cookie, rigtig adresse og ingen omdirigering") {
        let home = URL(string: "https://terminal.test")!, api = LiveAPI(server: home, store: MemoryStore(), configuration: Stub.config())
        func reply(_ f: @escaping @Sendable (URLRequest) -> Reply) { Stub.handler.value = f; Stub.seen.value = [] }
        func login() async throws {
            reply { _ in .json(#"{"ok":true}"#, ["Set-Cookie": "qs_session=x.y.z; Path=/; Max-Age=2592000; HttpOnly; Secure"]) }
            try await api.login(username: nil, passcode: "kode")
        }
        try await login()
        let analysis = try data("desk-analysis.json"), watch = try data("desk-watchlist.json"), personal = try data("desk-personal.json")
        reply { r in
            switch r.url!.path {
            case "/api/equity/snapshot": .json(#"{"ok":true,"snapshot":null}"#)
            case "/api/equity/analysis": Reply(body: analysis)
            case "/api/equity/watchlist": Reply(body: watch)
            case "/api/equity/bars": .json(#"{"ok":true,"bars":[{"d":"2026-12-21","o":1,"h":2,"l":1,"c":2,"v":null},{"d":"x"}]}"#)
            case "/api/personal": Reply(body: personal)
            case "/api/crypto/solana": .json(#"{"entries":[],"next":null}"#)
            case "/api/crypto/sol-price": .json(#"{"prices":{}}"#)
            case "/api/crypto/rates": .json(#"{"rates":[]}"#)
            default: .json("{}", status: 404)
            }
        }
        T.check(try await api.equitySnapshot() == nil, "intet snapshot endnu")
        T.equal(try await api.equityAnalysis("BRK&B=1").panels.count, 7)
        T.equal(try await api.equityBars("AAPL").count, 1)
        _ = try await (api.equityWatchlist(), api.personal(), api.usdRates(), api.solPrices(days: ["2026-12-21", "2026-12-22"]))
        _ = try await api.solWallet("abc", before: "sig")
        let seen = Stub.seen.value
        T.check(seen.allSatisfy { $0.httpMethod == "GET" && $0.httpBody == nil && $0.value(forHTTPHeaderField: "Cookie") == "qs_session=x.y.z" && $0.url!.host() == "terminal.test" }, "kun GET til egen server")
        let urls = seen.map { $0.url!.absoluteString }
        T.check(urls.contains("https://terminal.test/api/equity/analysis?sym=BRK%26B%3D1"), "symbolet kan ikke tilføje felter: \(urls)")
        T.check(urls.contains { $0.contains("days=2026-12-21,2026-12-22") } && urls.contains("https://terminal.test/api/crypto/solana?address=abc&before=sig"), "felter")

        reply { _ in .json(#"{"ok":false,"error":"Ukendt symbol"}"#, status: 400) }
        T.equal(await T.error { _ = try await api.equityBars("SPY") } as? APIError, .server("Unknown symbol"))
        reply { _ in .json(#"{"ok":false,"error":"Kun ejeren"}"#, status: 403) }
        T.equal(await T.error { _ = try await api.usdRates() } as? APIError, .forbidden)
        reply { _ in Reply(status: 307, headers: ["Location": "https://anden.test/login"]) }
        T.check(await T.error { _ = try await api.tokenUsage() } as? APIError != .notLoggedIn && api.sessionCookie() != nil, "en anden værts login logger ikke ud")
        reply { _ in Reply(status: 307, headers: ["Location": "/login"]) }
        T.equal(await T.error { _ = try await api.tokenUsage() } as? APIError, .notLoggedIn)
        T.check(api.sessionCookie() == nil && Stub.seen.value.count == 1, "sessionen glemmes, og omdirigeringen følges ikke")
    }
    await T.run("lageret: cache, fejl, log ud og ny bruger") {
        let api = FakeAPI(), m = AppModel(api: api)
        await m.desk.load(.stocks)
        await m.desk.load(.stocks)
        T.equal(api.count("snapshot"), 1, "friske tal hentes ikke igen"); T.check(m.desk.snapshot.value??.rows.isEmpty == false, "data")
        api.onDesk.value = { throw APIError.offline }
        await m.desk.load(.stocks, force: true)
        T.check(m.desk.snapshot.value != nil && m.desk.snapshot.problem == "No connection to the server.", "gamle tal bliver stående med en besked")
        T.check(m.phase == .loggedIn && m.notice == nil, "en fejl her rører ikke dashboardet")
        api.onDesk.value = { throw APIError.busy(retryAfter: 30) }
        await m.desk.load(.edge); await m.desk.load(.edge, force: true)
        T.equal(api.count("personal"), 1, "429 giver en pause")
        T.equal(m.desk.setWallet("seed ord ".appending(String(repeating: "abandon ", count: 11))) != nil, true); T.check(m.desk.walletAddress == nil, "en seed phrase gemmes ikke")
        T.check(m.desk.setWallet("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm") == nil && m.desk.walletAddress != nil, "adresse")
        api.onDesk.value = { throw APIError.notLoggedIn }
        await m.desk.load(.tokens)
        T.equal(m.phase, .loggedOut); T.check(m.desk.snapshot.value == nil && m.desk.walletAddress == nil && m.notice?.contains("signed out") == true, "alt ryddes ved 401")

        let slow = FakeAPI(), n = AppModel(api: slow)
        slow.delay.value = 0.1
        async let late: Void = n.desk.load(.edge)
        try await Task.sleep(for: .milliseconds(30))
        await n.logout()
        await late
        try await Task.sleep(for: .milliseconds(150))
        T.check(n.desk.personal.value == nil && !n.desk.personal.loading, "et sent svar må ikke vises for den næste bruger")
    }
    await T.run("demoen fylder alle skærme") {
        let m = AppModel.demo(), d = m.desk
        T.check((d.snapshot.value??.rows.count ?? 0) > 20 && d.watchlist.value != nil && d.rates.value != nil && d.sol.value != nil && d.tokens.value != nil, "data")
        T.check((d.personal.value?.report?.trades.count ?? 0) >= 30 && DemoDesk.noTrades().report == nil, "handler")
        T.equal(d.snapshot.value??.source, "Demo")
        T.check(!DemoDesk.analysis("AAPL", now: Date()).panels.isEmpty && !DemoDesk.wallet(now: Date()).entries.isEmpty, "detaljer")
    }
    await T.run("navigation: hver skærm har én plads, og gamle valg virker") {
        T.equal(ScreenGroup.allCases.flatMap(\.screens), Screen.allCases, "sidebjælken har alle skærme i samme rækkefølge som ⌘-tallene")
        T.equal(Set(Hub.allCases.flatMap(\.screens)).union([.settings]), Set(Screen.allCases), "fanebladene når alle skærme")
        for n in Screen.allCases.map(\.symbol) + Hub.allCases.flatMap({ [$0.symbol, $0.symbol + ".fill"] }) {
            T.check(NSImage(systemSymbolName: n, accessibilityDescription: nil) != nil, "ikonet findes: \(n)")
        }
        T.equal(Hub.allCases.flatMap(\.screens).count, Screen.allCases.count - 1, "ingen skærm står to steder")
        T.equal(Screen.allCases.compactMap(\.shortcut).map(String.init).joined(), "123456789")
        for s in Screen.allCases { T.equal(Screen(saved: s.saved), s) }
        T.equal(["web.kant", "web.terminal", "web.blind", "web.aktier"].map { Screen(saved: $0) }, [.edge, .overview, .simulators, .stocks])
        T.check(Screen(saved: "web.ukendt") == nil && Screen(saved: "x") == nil, "ukendt")
        T.equal(Screen.visible(Hub.markets.screens, owner: false), [.stocks, .news])
    }
}
