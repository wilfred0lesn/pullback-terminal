// Afkodning, talformat, lotberegner og besked-regler
import Foundation

struct DashBody: Decodable { let dashboard: Dashboard }

func fixture(_ name: String) throws -> Dashboard {
    try JSONDecoder().decode(DashBody.self, from: Data(contentsOf: fixtures.appendingPathComponent(name))).dashboard
}

@MainActor func modelTests() async {
    await T.run("alle dashboard-filer kan læses") {
        let names = try FileManager.default.contentsOfDirectory(atPath: fixtures.path).filter { $0.hasPrefix("dashboard-") && $0.hasSuffix(".json") }
        T.check(names.count >= 5, "for få filer: \(names.count)")
        for n in names {
            let d = try fixture(n)
            T.equal(d.version, 1, n)
            T.check(d.accounts.value?.isEmpty == false, "\(n) uden konti")
        }
    }
    await T.run("sektionernes tilstande bevares") {
        let d = try fixture("dashboard-1.json")
        T.equal(d.session.value?.phase, "open")
        T.equal(d.signals.message, "Signaler vises fra terminalens snapshot")
        let a = d.accounts.value![0]
        T.check(a.buffer.isError && a.buffer.value == nil, "buffer skal være fejl")
        T.equal(a.limits.value?.dailyLossRoomAtStopsUsd, 476.09)
        T.equal(a.pass.value?.captions.count, 4)
        T.equal(try fixture("dashboard-pre_close.json").session.value?.phase, "pre_close")
        T.check(try fixture("dashboard-rollover.json").session.value?.activeRollover != nil, "aktiv rollover")
        T.check(try fixture("dashboard-error.json").freshness.isError, "friskhed skal være fejl")
    }
    await T.run("ukendt tilstand afvises") {
        let bad = Data(#"{"state":"måske","data":1}"#.utf8)
        T.check((try? JSONDecoder().decode(Section<Int>.self, from: bad)) == nil, "må ikke gættes")
    }
    await T.run("demo er mærket og følger uret") {
        let now = Date()
        let d = DemoData.dashboard(now: now)
        T.check(d.accounts.value!.allSatisfy { $0.name.hasPrefix("Demo") }, "navne")
        T.check(abs(d.asOf.date.timeIntervalSince(now)) < 1, "asOf")
        T.check(d.session.value!.nextClose.date > now, "næste close")
        T.check(mt5Problem(DemoData.mt5(now: now), now: now) == nil, "mt5")
        let m = AppModel.demo()
        T.equal(m.phase, .loggedIn)
        T.check(m.dashboard != nil && m.mt5 != nil && m.news != nil && m.lastUpdated != nil, "data fra start")
        T.check(m.sessionCookie() == nil && m.serverURL == nil, "ingen session i demo")
        T.equal(m.selectedAccount?.id, "demo-1")
        m.selectedAccountId = "demo-2"
        T.equal(m.selectedAccount?.id, "demo-2")
        m.selectedAccountId = "findes ikke"
        T.equal(m.selectedAccount?.id, "demo-1")
    }
}

@MainActor func formatTests() async {
    await T.run("engelsk talformat") {
        T.equal(Fmt.usd(9640), "$9,640.00")
        T.equal(Fmt.usd(1234567.891, digits: 0), "$1,234,568")
        T.equal(Fmt.usd(999.5, digits: 0), "$1,000")
        T.equal(Fmt.usd(-500), "-$500.00")
        T.equal(Fmt.usd(nil), "–")
        T.equal(Fmt.usd(.nan), "–")
        T.equal(Fmt.usd(.infinity), "–")
        T.equal(Fmt.signedUsd(12.5), "+$12.50")
        T.equal(Fmt.signedUsd(-12.5), "-$12.50")
        T.equal(Fmt.signedUsd(-0.001), "+$0.00")
        T.equal(Fmt.money(0, plus: true), "$0")
        T.equal(Fmt.money(42, plus: true), "+$42")
        T.equal(Fmt.pct(2.2, digits: 1), "2.2%")
        T.equal(Fmt.share(0.24), "24%")
        T.equal(Fmt.price(1.0835, digits: 5), "1.08350")
        T.equal(Fmt.price(nil, digits: 5), "–")
        T.equal(Fmt.price(15432.1, digits: 3), "15432.100")
        T.equal(Fmt.lots(0.16), "0.16")
        T.equal(Fmt.r(0.35), "+0.35 R")
        T.equal(Fmt.r(-1), "-1.00 R")
        T.equal(Fmt.side(1) + Fmt.side(-1), "BuySell")
        // Som toFixed i browseren
        T.equal(Fmt.fixed(0.125, 2), "0.13")
        T.equal(Fmt.fixed(1.005, 2), "1.00")
        T.equal(Fmt.fixed(2.5, 0), "3")
    }
    await T.run("tid og nedtælling") {
        T.equal(Fmt.countdown(-5), "now")
        T.equal(Fmt.countdown(30), "under 1 min")
        T.equal(Fmt.countdown(12 * 60 + 59), "12 min")
        T.equal(Fmt.countdown(3900), "1 h 05 min")
        T.equal(Fmt.countdown(2 * 86400 + 3 * 3600), "2 d 3 h")
        T.equal(Fmt.countdown(nil), "–")
        let d = Date(timeIntervalSince1970: 1_797_854_400) // 2026-12-21 12:00 UTC
        T.equal(Fmt.clock(d), "13:00")
        T.equal(Fmt.stamp(d), "21 Dec 13:00")
        T.equal(Fmt.isoDay(d), "2026-12-21")
        T.equal(Fmt.day("2026-12-07"), "Mon 7 Dec")
        T.equal(Fmt.day("rod"), "rod")
        T.equal(Fmt.age(d, now: d.addingTimeInterval(20)), "just now")
        T.equal(Fmt.age(d, now: d.addingTimeInterval(120)), "2 min ago")
    }
    await T.run("tastede kurser") {
        for (s, v) in [("1,0835", 1.0835), ("1.0835", 1.0835), ("154,320", 154.32), ("154.320", 154.32), (" 50 ", 50), ("1.", 1), (",5", 0.5), ("-3", -3), ("9.110,65", 9110.65), ("9,110.65", 9110.65)] as [(String, Double)] {
            T.equal(Fmt.parse(s), v, s)
        }
        for s in ["", ".", "-", "abc", "1.2.3", "1,234,567", "1,00.5", "1.00,5", "1e5", "inf", "nan", "0x10", "--1", "1-2", "٣"] { T.check(Fmt.parse(s) == nil, "\(s) skal afvises, fik \(Fmt.parse(s) ?? 0)") }
    }
    await T.run("tastede beløb") {
        for (s, v) in [("10,000", 10000), ("10.000", 10000), ("$10,000", 10000), ("10 000", 10000), ("100.000", 100000), ("1,234,567", 1234567), ("1.234.567", 1234567), ("1,234.50", 1234.5), ("1.234,50", 1234.5),
                       ("1.234,567", 1234.567), ("$1.234.567,5", 1234567.5), ("10.50", 10.5), ("10,5", 10.5), ("10.0000", 10), ("0.500", 0.5), ("0,500", 0.5), ("1000", 1000), ("1000.000", 1000), ("9110.65", 9110.65)] as [(String, Double)] {
            T.equal(Fmt.parseMoney(s), v, s)
        }
        for s in ["", "10,00,000", "1,234.567.890", "1.234,567,890", "ti"] { T.check(Fmt.parseMoney(s) == nil, "\(s) skal afvises, fik \(Fmt.parseMoney(s) ?? 0)") }
    }
    await T.run("en ældre servers danske tekster er stadig oversat") {
        struct Row: Decodable { let text, from: String }
        let rows = try JSONDecoder().decode([Row].self, from: Data(contentsOf: fixtures.appendingPathComponent("server-texts-da.json")))
        T.check(rows.count >= 60, "for få tekster: \(rows.count)")
        func numbers(_ s: String) -> [String] {
            // Klokkeslæt skrives 23:00 på engelsk; ellers skal hvert tal være uændret
            s.replacingOccurrences(of: #"\b(\d{2})\.(\d{2})\b(?=[ –.]|$)"#, with: "$1:$2", options: .regularExpression)
                .components(separatedBy: CharacterSet(charactersIn: "0123456789.:−+≈").inverted).map { $0.trimmingCharacters(in: CharacterSet(charactersIn: ".:")) }.filter { $0.contains(where: \.isNumber) }
        }
        for r in rows {
            let e = ServerText.english(r.text)
            T.check(e != r.text, "ikke oversat (\(r.from)): \(r.text)")
            T.check(!looksDanish(e), "dansk i oversættelsen: \(e)")
            T.equal(numbers(e), numbers(r.text), "tal i: \(r.text)")
            T.equal(ServerText.english(e), e, "engelsk røres ikke")
        }
        // Forbeholdene skal stadig være forbehold
        for (da, en) in [("ikke bevist", "not proven"), ("Ikke en garanti", "Not a guarantee"), ("usikker", "uncertain"), ("ikke sikkert", "not certain"), ("kan afvige", "may differ"), ("uden flydende", "without floating"), ("equity i MT5", "equity in MT5"), ("ikke i rollover", "not during the rollover")] {
            let hits = rows.filter { $0.text.contains(da) }
            T.check(!hits.isEmpty && hits.allSatisfy { ServerText.english($0.text).contains(en) }, "\(da) → \(en)")
        }
    }
    await T.run("serverens tekster er på engelsk eller oversat") {
        struct Row: Decodable { let text, from: String }
        let rows = try JSONDecoder().decode([Row].self, from: Data(contentsOf: fixtures.appendingPathComponent("server-texts.json")))
        T.check(rows.count >= 60, "for få tekster: \(rows.count)")
        for r in rows {
            let e = ServerText.english(r.text)
            T.check(!looksDanish(e), "dansk (\(r.from)): \(e)")
            if !looksDanish(r.text) { T.equal(e, r.text, "engelsk røres ikke") }
        }
        for en in ["not proven", "Not a guarantee", "uncertain", "not certain", "may differ", "without floating", "equity in MT5", "not during the rollover"] {
            T.check(rows.contains { ServerText.english($0.text).contains(en) }, "forbeholdet er væk: \(en)")
        }
        // Tal og klokkeslæt i ny og gammel form
        for s in ["23:00", "1.08350", "0.85", "1.23", "−0.83%", "$1,545", "29 Dec 00:30"] { T.equal(ServerText.english(s), s) }
    }
    await T.run("ukendt servertekst vises som den er") {
        for s in ["En helt ny besked fra serveren.", "", "snapshot: connection refused", "Horisont: de næste mange handler.", "Tidsstop (10 bars) og noget nyt", "Exit når close > 1.08 — men kun måske"] { T.equal(ServerText.english(s), s) }
        T.equal(ServerText.english("Dagen lukker kl. 23.00 dansk tid. Handl før da, ellers efter kl. 00.00 — ikke i rollover-timen."),
                "The day closes at 23:00 Copenhagen time. Trade before then, or after 00:00, not during the rollover hour.")
        T.equal(ServerText.english("23.00"), "23:00")
        for n in [5, 7, 20] { T.equal(ServerText.english("Close krydsede SMA\(n)"), "The price closed across its \(n)-day average.") }
        T.equal(ServerText.english("Ingen åbne positioner"), "No open positions")
        T.equal(Section<Int>.empty(reason: "no_signals", message: "").text, "No new signals")
        T.equal(Section<Int>.error(code: "nyt", message: "").text, "Not available (nyt)")
        T.equal(Section<Int>.error(code: "internal", message: "Noget nyt").text, "Noget nyt")
        T.check(Section<Int>.ok(1).text == nil, "ok har ingen besked")
    }
    await T.run("kernen har ingen dansk brugertekst") {
        let core = fixtures.deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Shared/Core")
        for f in try FileManager.default.contentsOfDirectory(atPath: core.path) where f.hasSuffix(".swift") && !["ServerText.swift", "ServerTextDesk.swift", "DemoDesk.swift", "Notifier.swift", "Models.swift"].contains(f) {
            for line in try String(contentsOf: core.appendingPathComponent(f), encoding: .utf8).split(separator: "\n") {
                let code = line.replacingOccurrences(of: #"(^|\s)//.*$"#, with: "", options: .regularExpression)
                for part in code.split(separator: "\"", omittingEmptySubsequences: false).enumerated().filter({ $0.offset % 2 == 1 }).map({ String($0.element) }) {
                    // Nøglen, valget af skærm gemmes under, vises aldrig
                    T.check(!looksDanish(part) || part.hasPrefix("skærm"), "\(f): \(part)")
                }
            }
        }
        T.equal(Screen.allCases.map(\.title), ["Overview", "Signals", "Accounts", "Lot Calculator", "Stocks", "Crypto", "News", "My Edge", "Lab", "Simulators", "Tokens", "Settings"])
    }
}

/// Grov prøve: danske bogstaver eller små ord, der ikke findes på engelsk. KONTO er navnet på webterminalens faneblad.
func looksDanish(_ s: String) -> Bool {
    s.range(of: #"[æøåÆØÅ]|\b(og|ikke|er|ved|og|fra|til|af|det|den|der|ingen|efter|kan|har|du|din|handler ikke|prøv|mangler|lukket|handel|serveren|kl|konti|nyheder|signaler)\b"#, options: [.regularExpression, .caseInsensitive]) != nil
}

struct Golden: Decodable {
    struct Sym: Decodable { let sym, base, quote: String; let pip: Double; let digits: Int }
    struct In: Decodable { let sym: String; let side: Int; let entry, stopPips, riskUsd, usdPerUnit, balance, acctSize, dayLossPct, maxLossPct, lostToday, lotUnits, lotStep: Double }
    struct Out: Decodable { let lots, riskUsd, riskPct, stopPx, pipUsd, dayRoom, totalRoom, gapLoss: Double; let status: String }
    struct Lot: Decodable { let input: In; let result: Out? }
    struct Upu: Decodable { let sym: String; let px: Double; let value: Double? }
    struct Floor: Decodable { let x, step, value: Double }
    struct Problem: Decodable { let short, fix: String }
    struct Watch: Decodable { let watch: Mt5Watch?; let problem: Problem? }
    struct Day: Decodable { let ms: Double; let trading: Bool }
    let symbols: [Sym]; let lots: [Lot]; let usdPerUnit: [Upu]; let floors: [Floor]; let now: Double; let mt5: [Watch]; let days: [Day]
}

@MainActor func lotTests() async {
    guard let g = try? JSONDecoder().decode(Golden.self, from: Data(contentsOf: fixtures.appendingPathComponent("lot-cases.json"))) else {
        return T.check(false, "lot-cases.json mangler eller er ødelagt. Kør: npx tsx apple/Tests/gen-lot-cases.ts")
    }
    await T.run("par som i config.ts") {
        T.equal(Pairs.all.map { "\($0.sym) \($0.base) \($0.quote) \($0.pip) \($0.digits)" }, g.symbols.map { "\($0.sym) \($0.base) \($0.quote) \($0.pip) \($0.digits)" })
    }
    await T.run("lotberegner mod TypeScript (\(g.lots.count) tilfælde)") {
        for (n, c) in g.lots.enumerated() {
            let i = c.input
            let r = LotCalc.calc(.init(sym: i.sym, side: i.side, entry: i.entry, stopPips: i.stopPips, riskUsd: i.riskUsd, usdPerUnit: i.usdPerUnit, balance: i.balance, acctSize: i.acctSize,
                                       dayLossPct: i.dayLossPct, maxLossPct: i.maxLossPct, lostToday: i.lostToday, lotUnits: i.lotUnits, lotStep: i.lotStep))
            guard let w = c.result, let r else { T.check(c.result == nil && r == nil, "nr. \(n): kun den ene er tom"); continue }
            // Samme regnestykke i samme rækkefølge skal give præcis samme tal
            T.equal([r.lots, r.riskUsd, r.riskPct, r.stopPx, r.pipUsd, r.dayRoom, r.totalRoom, r.gapLoss], [w.lots, w.riskUsd, w.riskPct, w.stopPx, w.pipUsd, w.dayRoom, w.totalRoom, w.gapLoss], "nr. \(n)")
            T.equal(r.status.rawValue, w.status, "nr. \(n)")
        }
        T.equal(Set(g.lots.compactMap { $0.result?.status }), ["ok", "gap", "breach", "too-small"], "alle udfald er med")
    }
    await T.run("omregning til USD og afrunding mod TypeScript") {
        for c in g.usdPerUnit { T.equal(LotCalc.usdPerUnitFromPrice(c.sym, c.px), c.value, "\(c.sym) \(c.px)") }
        for c in g.floors { T.equal(LotCalc.floorToStep(c.x, c.step), c.value, "\(c.x)/\(c.step)") }
    }
    await T.run("mt5Problem og handelsdage mod TypeScript") {
        let now = Date(timeIntervalSince1970: g.now / 1000)
        for (n, c) in g.mt5.enumerated() {
            let p = mt5Problem(c.watch, now: now)
            T.equal([p?.short, p?.fix], [c.problem.map { ServerText.english($0.short) }, c.problem.map { ServerText.english($0.fix) }], "nr. \(n)")
        }
        for c in g.days { T.equal(isTradingDay(Date(timeIntervalSince1970: c.ms / 1000)), c.trading, "\(c.ms)") }
    }
}

@MainActor func prefillTests() async {
    let now = Date(timeIntervalSince1970: 1_797_900_000)
    /// Konto på 10.000 med 5 % om dagen og gulv i 9.000. Serveren trækker selv åben risiko fra.
    func limits(start: Double = 9640, value: Double = 9640, risk: Double = 0) -> LossLimits {
        LossLimits(dayStartBalanceUsd: start, dayStartDk: "23.00", currentValueUsd: value, dailyLossLimitUsd: 500, dailyLossFloorUsd: start - 500, dailyLossRoomUsd: value - start + 500, maxLossFloorUsd: 9000,
                   maxLossRoomUsd: value - 9000, openRiskUsd: risk, dailyLossRoomAtStopsUsd: value - start + 500 - risk, maxLossRoomAtStopsUsd: value - 9000 - risk, includesFloating: false, captions: [])
    }
    func account(_ id: String, _ l: Section<LossLimits>) -> DashboardAccount {
        let none = "x"
        return DashboardAccount(id: id, name: id, phase: "", accType: "", buffer: .error(code: "internal", message: none), limits: l, pass: .error(code: "internal", message: none), positions: .ok([]), signals: .ok([]))
    }
    func calc(_ l: LossLimits, risk: Double) -> LotCalc.Result? {
        LotCalc.calc(.init(sym: "EURUSD", side: 1, entry: 1.085, stopPips: 50, riskUsd: risk, usdPerUnit: 1, balance: CalcPrefill.balance(l), acctSize: 10000, lostToday: CalcPrefill.lostToday(l)))
    }
    await T.run("beregner: allerede tabt i dag") {
        let l = limits(value: 9240)
        T.equal(CalcPrefill.lostToday(l), 400)
        // 100 $ tilbage: 150 $ i risiko var "ok", da feltet stod til 0
        T.equal(calc(l, risk: 150)?.dayRoom, 100)
        T.equal(calc(l, risk: 150)?.status, .breach)
    }
    await T.run("beregner: åbne stop tæller med i dagens tab og i pladsen til gulvet") {
        let l = limits(risk: 420)
        T.equal(CalcPrefill.lostToday(l), 420)
        T.equal(CalcPrefill.balance(l), 9220)
        T.equal(calc(l, risk: 100)?.dayRoom, l.dailyLossRoomAtStopsUsd)
        T.equal(calc(l, risk: 100)?.totalRoom, l.maxLossRoomAtStopsUsd)
        T.equal(calc(l, risk: 100)?.status, .breach)
        // Gulvet er tættest på: 300 $ ned til gulvet, 250 $ på spil
        let low = limits(start: 9300, value: 9300, risk: 250)
        T.equal(calc(low, risk: 100)?.totalRoom, 50)
        T.equal(calc(low, risk: 100)?.status, .breach)
    }
    await T.run("beregner: foran i dag giver ikke ekstra plads") {
        T.equal(CalcPrefill.lostToday(limits(value: 9940)), 0)
        T.equal(CalcPrefill.lostToday(limits(value: 9940, risk: 100)), 0)
        T.equal(CalcPrefill.lostToday(limits(value: 9740, risk: 150)), 50)
        T.equal(CalcPrefill.text(nil, account: "a", server: 0), "0", "et kendt nul vises")
    }
    await T.run("beregner: manglende og gamle tal giver tomt felt og en grund") {
        let bad = CalcPrefill.source(account("a", .error(code: "not_computable", message: "Afventer serverens måling")), updated: now, now: now)
        T.check(bad.limits == nil, "fejl må ikke give tal")
        T.equal(bad.reason, "The server has no loss limits for this account: Waiting for the server's measurement.")
        T.equal(CalcPrefill.text(nil, account: "a", server: bad.limits.map(CalcPrefill.lostToday)), "")
        T.check(Fmt.parseMoney("") == nil, "et tomt felt må ikke læses som 0")
        T.equal(CalcPrefill.source(nil, updated: now, now: now).reason, "No account numbers are loaded.")
        T.equal(CalcPrefill.source(account("a", .ok(limits())), updated: nil, now: now).reason, "No account numbers are loaded.")
        let a = account("a", .ok(limits()))
        T.check(CalcPrefill.source(a, updated: now.addingTimeInterval(-300), now: now).limits != nil, "300 s er ikke gammelt")
        let old = CalcPrefill.source(a, updated: now.addingTimeInterval(-301), now: now)
        T.check(old.limits == nil, "gamle tal må ikke bruges")
        T.equal(old.reason, "The server's numbers are old.")
    }
    await T.run("beregner: egen værdi beholdes, men følger ikke med til en anden konto") {
        let mine = CalcPrefill.Edit(account: "a", text: "250")
        T.equal(CalcPrefill.text(nil, account: "a", server: 78), "78")
        T.equal(CalcPrefill.text(nil, account: "a", server: 120.5), "120.50", "følger serveren, før der er rettet")
        T.equal(CalcPrefill.text(mine, account: "a", server: 300), "250", "nyt servertal retter ikke brugerens")
        T.equal(CalcPrefill.text(mine, account: "a", server: nil), "250")
        T.equal(CalcPrefill.text(.init(account: "a", text: ""), account: "a", server: 300), "", "et slettet felt fyldes ikke ud igen")
        T.equal(CalcPrefill.text(mine, account: "b", server: 40), "40")
        T.equal(CalcPrefill.text(mine, account: "b", server: nil), "")
    }
    await T.run("beregner: komma som decimaltegn") {
        // Det danske talfelt på iPhone har kun komma
        func lots(_ entry: String, _ pips: String, _ risk: String, _ balance: String, _ lost: String) -> LotCalc.Result? {
            guard let e = Fmt.parse(entry), let p = Fmt.parse(pips), let r = Fmt.parseMoney(risk), let b = Fmt.parseMoney(balance), let l = Fmt.parseMoney(lost) else { return nil }
            return LotCalc.calc(.init(sym: "EURUSD", side: 1, entry: e, stopPips: p, riskUsd: r, usdPerUnit: 1, balance: b, acctSize: 10000, lostToday: l))
        }
        let dot = lots("1.08500", "78.5", "126.25", "9640.50", "78.25")
        T.check(dot != nil, "punktum")
        T.equal(lots("1,08500", "78,5", "126,25", "9640,50", "78,25"), dot, "komma")
        T.equal(lots("1,08500", "78,5", "126,25", "9.640,50", "78,25"), dot, "dansk med tusindpunktum")
        T.equal(Fmt.parse("1.085,00"), 1085, "dansk læsning: et tusind og 85")
        T.equal(Fmt.parseMoney("1.085,00"), 1085)
        T.equal(Fmt.parse("154,320"), 154.32, "en kurs med tre decimaler er ikke 154 tusind")
        for s in ["1.0.85", "1,0,85", "1.08,500", "10.85,00", "1,085.00,5", "1..085", "1,,085"] {
            T.check(Fmt.parse(s) == nil && Fmt.parseMoney(s) == nil, "\(s) skal afvises")
            T.check(CalcPrefill.unreadable(s, money: false) && CalcPrefill.unreadable(s, money: true), "\(s) skal give en besked")
        }
        T.check(!CalcPrefill.unreadable("", money: true) && !CalcPrefill.unreadable("1,085", money: false), "tomt og gyldigt giver ingen besked")
        T.check(CalcPrefill.unreadable("0", money: false) && !CalcPrefill.unreadable("0", money: true, zero: true) && CalcPrefill.unreadable("-5", money: true, zero: true), "0 er kun gyldigt som dagens tab")
    }
    await T.run("grænsen er nået ved præcis nul") {
        T.check(account("a", .ok(limits(value: 9140))).limitReached, "dagens grænse")
        T.check(account("a", .ok(limits(start: 9100, value: 9000))).limitReached, "gulvet")
        T.check(!account("a", .ok(limits(value: 9141))).limitReached, "1 $ tilbage")
        T.check(!account("a", .error(code: "internal", message: "x")).limitReached, "ukendt er ikke nået")
    }
}

/// Dommen med to konti: A er valgt, B er den anden
@MainActor func verdictTests() async {
    let now = Date(timeIntervalSince1970: 1_797_900_000), d = DemoData.dashboard(now: now)
    func account(_ name: String, positions: [PositionItem] = [], room: Double = 500, signals: [AccountSignal] = []) -> DashboardAccount {
        let l = LossLimits(dayStartBalanceUsd: 9640, dayStartDk: "23.00", currentValueUsd: 9140 + room, dailyLossLimitUsd: 500, dailyLossFloorUsd: 9140, dailyLossRoomUsd: room, maxLossFloorUsd: 9000,
                           maxLossRoomUsd: 140 + room, openRiskUsd: 0, dailyLossRoomAtStopsUsd: room, maxLossRoomAtStopsUsd: 140 + room, includesFloating: false, captions: [])
        return DashboardAccount(id: name.lowercased(), name: name, phase: "", accType: "", buffer: .error(code: "internal", message: "x"), limits: .ok(l), pass: .error(code: "internal", message: "x"), positions: .ok(positions), signals: .ok(signals))
    }
    func verdict(_ accounts: [DashboardAccount], selected: Int = 0, signals: [SignalToday] = [], updated: Date? = nil) -> Verdict {
        let board = Dashboard(version: 1, asOf: d.asOf, freshness: d.freshness, session: d.session, signals: .ok(signals), accounts: .ok(accounts))
        return .make(Todo.items(board, mt5: nil, updated: updated ?? now, now: now), accounts: accounts, selected: accounts[selected], session: d.session.value)
    }
    let held = position("1", "hold"), exit = position("2", "exit", "Close krydsede SMA7")

    await T.run("dommen: handlen er på den anden konto") {
        let pair = [account("A"), account("B", positions: [held])]
        T.equal(verdict(pair).word, "Wait")
        T.equal(verdict(pair).sentence, "No trades open on A. One is open on B. Nothing to do before the daily close.")
        T.check(!verdict(pair).urgent, "rolig")
        T.equal(verdict(pair, selected: 1).word, "Hold")
        T.equal(verdict(pair, selected: 1).sentence, "One trade is open on B. Nothing to do before the daily close.")
        let both = [account("A", positions: [held]), account("B", positions: [position("3", "hold"), position("4", "hold")])]
        T.equal(verdict(both).sentence, "One trade is open on A. Two are open on B. Nothing to do before the daily close.")
        T.equal(verdict([account("A"), account("B")]).sentence, "No trades are open, and there are no new signals.")
        T.equal(verdict([account("A", positions: [held])]).sentence, "One trade is open. Nothing to do before the daily close.", "én konto nævnes ikke")
    }
    await T.run("dommen: den anden konto skal lukke en handel") {
        let v = verdict([account("A", positions: [held]), account("B", positions: [exit])])
        T.equal(v.word, "Close")
        T.equal(v.sentence, "Close USDJPY, 0.20 lots sold on B. The price closed across its 7-day average.")
        T.check(v.urgent, "kræver noget nu")
    }
    await T.run("dommen: grænsen er nået på den anden konto") {
        let pair = [account("A", positions: [exit]), account("B", room: -60)]
        let v = verdict(pair)
        T.equal(v.word, "Stop")
        T.equal(v.sentence, "The loss limit is broken. B: there is no room left today. Do not open new trades. The account is at $9,080. The limit is $9,140.")
        T.equal(v.more.map(\.title), ["Close USDJPY, 0.20 lots sold on A"], "lukningen på den valgte konto er stadig med")
        T.equal(verdict(pair, updated: now.addingTimeInterval(-301)).word, "Check", "gamle tal går forud")
    }
    await T.run("signaler kan ikke tages på en konto, der har nået grænsen") {
        let s = signal("EURUSD"), size = AccountSignal(sym: "EURUSD", side: 1, lots: 0.16, riskUsd: 100, sizingOk: true, taken: false, clash: nil, gapAdjusted: false, rank: 1)
        let free = account("A", signals: [size]), stopped = account("B", room: 0, signals: [size])
        T.check(free.canTake(s) && !stopped.canTake(s), "kun A")
        T.equal(verdict([free], signals: [s]).word, "Buy")
        let v = verdict([stopped], signals: [s])
        T.equal(v.word, "Stop")
        T.equal(v.more.map(\.title), ["Skip the EURUSD signal"])
    }
}

func signal(_ sym: String, _ side: Int = 1, day: String = "2026-12-07") -> SignalToday {
    SignalToday(sym: sym, side: side, sig: side, signalDay: day, entryRef: 1.09, stop: 1.0835, dist: 0.0065, digits: 5, pip: 0.0001, tpZone: 1.1, timeStopDay: nil)
}
func position(_ id: String, _ status: String, _ why: String = "", stop: Double = 155) -> PositionItem {
    PositionItem(tradeId: id, sym: "USDJPY", side: -1, lots: 0.2, entryPx: 154, stopPx: stop, riskUsd: 100, openedAt: "2026-12-01", nowPx: nil, pnlUsd: nil, r: nil, status: status, why: why, exitAtClose: false, pendingReason: nil)
}
func board(signals: Section<[SignalToday]> = .ok([]), positions: Section<[PositionItem]> = .ok([]), sized: [AccountSignal] = []) -> Dashboard {
    let i = Instant(ms: 0, dkClock: "", dkStamp: "")
    let none = "ikke relevant"
    let a = DashboardAccount(id: "a", name: "A", phase: "Funded", accType: "", buffer: .error(code: "internal", message: none), limits: .error(code: "internal", message: none),
                             pass: .error(code: "internal", message: none), positions: positions, signals: .ok(sized))
    return Dashboard(version: 1, asOf: i, freshness: .error(code: "internal", message: none), session: .error(code: "internal", message: none), signals: signals, accounts: .ok([a]))
}

@MainActor func alertTests() async {
    let tuesday = Date(timeIntervalSince1970: 1_796_742_000) // 2026-12-08 15:00 UTC
    func ids(_ old: Dashboard?, _ new: Dashboard?, _ m: Mt5Watch? = nil, _ now: Date? = nil) -> [String] {
        AlertRules.events(old: old, new: new, oldMt5: nil, newMt5: m, now: now ?? tuesday).map(\.id)
    }
    await T.run("signaler giver én besked") {
        let one = board(signals: .ok([signal("EURUSD")]))
        T.equal(ids(board(), one), ["signal-EURUSD-1-2026-12-07"])
        T.equal(ids(one, one), [])
        T.equal(ids(one, board(signals: .ok([signal("EURUSD"), signal("GBPUSD", -1)]))), ["signal-GBPUSD--1-2026-12-07"])
        T.equal(ids(one, board(signals: .ok([signal("EURUSD", day: "2026-12-08")]))), ["signal-EURUSD-1-2026-12-08"], "ny dag")
        T.equal(ids(one, board(signals: .error(code: "db", message: "x"))), [], "fejl er ikke et signal")
        let taken = AccountSignal(sym: "EURUSD", side: 1, lots: 0.1, riskUsd: 1, sizingOk: true, taken: true, clash: nil, gapAdjusted: false, rank: 0)
        T.equal(ids(nil, board(signals: .ok([signal("EURUSD")]), sized: [taken])), [], "allerede taget")
        let a = AlertRules.events(old: nil, new: one, oldMt5: nil, newMt5: nil, now: tuesday)[0]
        T.equal(a.title, "New signal: buy EURUSD")
        T.check(a.body.contains("1.08350"), a.body)
    }
    await T.run("positioner der skal lukkes") {
        let hold = board(positions: .ok([position("1", "hold")]))
        T.equal(ids(nil, hold), [])
        T.equal(ids(hold, board(positions: .ok([position("1", "exit", "Tidsstop (10 bars)")]))), ["exit-a-1"])
        T.equal(ids(hold, board(positions: .ok([position("1", "flat")]))), ["exit-a-1"])
        T.equal(ids(hold, board(positions: .ok([position("1", "stop")]))), ["stop-a-1"])
        T.equal(ids(hold, board(positions: .ok([position("1", "nyt ord")]))), [], "ukendt status gættes ikke")
        let e = AlertRules.events(old: hold, new: board(positions: .ok([position("1", "exit", "Tidsstop (10 bars)")])), oldMt5: nil, newMt5: nil, now: tuesday)[0]
        T.equal(e.body, "Sell position, 0.20 lots. Time stop (10 bars)")
    }
    await T.run("en åben handel uden stop er et skridt og en besked") {
        let hold = board(positions: .ok([position("1", "hold")])), bare = board(positions: .ok([position("1", "hold", stop: 0)]))
        T.equal(ids(hold, bare), ["bare-a-1"])
        T.equal(ids(bare, bare), [], "kun én gang"); T.equal(ids(bare, hold), [])
        let i = Todo.items(bare, mt5: nil, updated: tuesday, now: tuesday).first
        T.equal(i?.title, "No stop on USDJPY")
        T.check(i?.kind == .bare && i?.alarm == true && i?.needsYou == true, "rødt skridt")
        T.check(!Todo.items(hold, mt5: nil, updated: tuesday, now: tuesday).contains { $0.kind == .bare || $0.alarm }, "med stop er der intet")
        let v = Verdict.make(Todo.items(bare, mt5: nil, updated: tuesday, now: tuesday), accounts: bare.accounts.value!, selected: bare.accounts.value![0], session: nil)
        T.check(v.urgent, v.word)
        let both = Todo.items(board(positions: .ok([position("1", "exit", "x"), position("2", "hold", stop: 0)])), mt5: nil, updated: tuesday, now: tuesday)
        T.equal(both.map(\.kind).filter { $0 == .bare || $0 == .close }, [.bare, .close], "stoppet før lukningen")
        // Serveren melder "stop", når et salg uden stop måles mod 0. Der er intet stop at tjekke, så kun det manglende stop meldes.
        let zero = board(positions: .ok([position("1", "stop", "Stoppet ser ud til at være ramt", stop: 0)])), said = AlertRules.events(old: hold, new: zero, oldMt5: nil, newMt5: nil, now: tuesday)
        T.equal(said.map(\.id), ["bare-a-1"], "kun én besked"); T.check(said.first?.title.hasSuffix("No stop on USDJPY") == true && said.first?.body.contains("0.20 lots has no stop") == true, said.first?.body ?? "")
        T.equal(Todo.items(zero, mt5: nil, updated: tuesday, now: tuesday).map(\.kind).filter { $0 == .bare || $0 == .close }, [.bare], "intet stop at tjekke")
        let p = zero.accounts.value![0].positions.value![0]
        T.check(p.bare && p.step == "hold" && p.reason.isEmpty, "stoppet er ikke ramt, det mangler")
        // En lukning går stadig igennem, også uden stop
        T.equal(Todo.items(board(positions: .ok([position("1", "exit", "x", stop: 0)])), mt5: nil, updated: tuesday, now: tuesday).map(\.kind).filter { $0 == .bare || $0 == .close }, [.bare, .close])
    }
    await T.run("det, der ikke kunne hentes, står ikke som ingen handler") {
        T.equal(board().unseen, nil)
        T.equal(board(positions: .error(code: "db", message: "x")).unseen, "Open trades could not be loaded. Check MT5.")
        T.equal(board(signals: .error(code: "db", message: "x")).unseen, "Signals could not be loaded.")
        T.equal(board(signals: .error(code: "db", message: "x"), positions: .error(code: "db", message: "x")).unseen, "Open trades and signals could not be loaded. Check MT5.")
    }
    await T.run("mt5-beskeder: friskhed, handelsdag og fast id") {
        func w(_ now: Date, _ age: Double = 60, algo: Bool? = true) -> Mt5Watch { Mt5Watch(v: 1, at: (now.timeIntervalSince1970 - age) * 1000, running: true, algo: algo, ea: true) }
        T.equal(ids(nil, nil, w(tuesday)), [])
        T.equal(ids(nil, nil, nil), [], "ukendt giver ingen besked")
        T.equal(ids(nil, nil, w(tuesday, algo: nil)), [], "kunne ikke aflæses")
        T.equal(ids(nil, nil, w(tuesday, algo: false)), ["mt5-algo-2026-12-08"])
        T.equal(ids(nil, nil, w(tuesday, 1800)), [])
        T.equal(ids(nil, nil, w(tuesday, 1801)), ["mt5-silent-2026-12-08"])
        let saturday = tuesday.addingTimeInterval(4 * 86400), christmas = tuesday.addingTimeInterval(17 * 86400)
        T.equal(ids(nil, nil, w(saturday, algo: false), saturday), [])
        T.equal(ids(nil, nil, w(christmas, algo: false), christmas), [])
    }
    await T.run("beskeder huskes efter genstart") {
        let name = "qs-core-tests-\(UUID().uuidString)"
        let d = UserDefaults(suiteName: name)!
        defer { d.removePersistentDomain(forName: name) }
        let a = AppAlert(id: "1", title: "", body: ""), b = AppAlert(id: "2", title: "", body: "")
        T.equal(AlertLog(defaults: d).unseen([a, a]), [a])
        T.equal(AlertLog(defaults: d).unseen([a, b]), [b])
    }
}

// MARK: Terminalens egen adresse

@MainActor func webRuleTests() async {
    await T.run("omdirigering: egen vært og login") {
        let base = URL(string: "https://terminal.test")!
        func own(_ s: String) -> Bool { WebRules.sameOrigin(URL(string: s), base) }
        for s in ["https://terminal.test/lab", "https://terminal.test:443/", "https://TERMINAL.test/login?x=1#y"] { T.check(own(s), s) }
        for s in ["http://terminal.test/", "https://terminal.test:8443/", "https://terminal.test.evil.test/", "https://evil.test/login", "https://sub.terminal.test/", "javascript:alert(1)", "file:///login", "about:blank"] { T.check(!own(s), s) }
        T.check(!WebRules.sameOrigin(nil, base), "ingen adresse")
        for s in ["https://terminal.test/login", "https://terminal.test/register", "https://terminal.test/login?next=/lab"] { T.check(WebRules.isLogin(URL(string: s)!), s) }
        for s in ["https://terminal.test/", "https://terminal.test/login/x", "https://terminal.test/?a=/login"] { T.check(!WebRules.isLogin(URL(string: s)!), s) }
    }
}
