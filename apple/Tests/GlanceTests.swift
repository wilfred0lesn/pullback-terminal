// Øjebliksbilledet til widgets, Live Activity og genveje
import Foundation

@MainActor func glanceTests() async {
    let now = Date()
    func file() -> URL { FileManager.default.temporaryDirectory.appending(path: "glance-\(UUID().uuidString).json") }

    await T.run("øjebliksbilledet kopierer serverens beløb") {
        let m = AppModel.demo()
        guard let g = Glance(m, now: now) else { return T.check(false, "intet billede") }
        T.equal(g.accounts.map(\.id), ["demo-1", "demo-2"])
        let a = g.closest!
        T.equal(a.room, 542); T.equal(a.dayLimit, 9140); T.equal(a.floor, 9000); T.equal(a.target, 10500); T.equal(a.now, 9682)
        T.equal(a.roomName, "room today"); T.equal(a.roomText, "$542")
        T.equal(g.unmeasured.map(\.missing), ["Waiting for the server's measurement"])
        T.equal(g.word, Verdict.now(m, now: now)?.word)
        T.equal(g.openTrades, 1); T.equal(g.held, ["USDJPY": "demo-1"]); T.equal(g.signals.map(\.sym), ["EURUSD"])
        T.check(g.close != nil, "lukketid")
        T.equal(try JSONDecoder().decode(Glance.self, from: JSONEncoder().encode(g)), g)
    }
    await T.run("gamle tal giver altid Check") {
        T.equal(Glance.staleSeconds, Todo.staleSeconds)
        let g = Glance(taken: now, word: "Hold", sentence: "x", urgent: false, accounts: [], signals: [], openTrades: 0, held: [:])
        T.equal(g.word(at: now.addingTimeInterval(299)), "Hold")
        T.equal(g.word(at: now.addingTimeInterval(301)), "Check")
        T.check(g.urgent(at: now.addingTimeInterval(301)) && !g.urgent(at: now), "kræver dig, når de er gamle")
        T.check(g.closest == nil, "ingen konto må gættes")
    }
    await T.run("kontoen tættest på grænsen måles mod sin egen grænse") {
        func a(_ id: String, _ room: Double?, _ limit: Double?) -> Glance.Account { .init(id: id, name: id, phase: "", room: room, limit: limit) }
        T.equal(Glance.closestFirst([a("lille", 450, 500), a("ukendt", nil, nil), a("stor", 600, 5000), a("brudt", -10, 5000)]).map(\.id), ["brudt", "stor", "lille", "ukendt"])
        T.equal(a("x", 542.9, 500).roomShort, "$542")
        T.equal(a("x", -10.2, 500).roomShort, "-$11")
        var floor = a("x", -10, 500); floor.roomIsDaily = false
        T.equal(floor.roomName, "below the floor")
        T.equal(a("x", nil, nil).roomShort, Fmt.missing)
    }
    await T.run("filen skrives ved nye tal og slettes ved log ud") {
        let api = FakeAPI(), m = AppModel(api: api), store = GlanceStore(url: file())
        var told: [Glance?] = []
        m.share(to: store) { told.append($0) }
        T.check(told.isEmpty && store.read() == nil, "intet før første hentning")
        await m.refresh()
        T.equal(store.read(), told.last ?? nil)
        T.check(store.read() != nil, "skrevet")
        let text = String(decoding: try Data(contentsOf: store.url!), as: UTF8.self)
        T.check(!text.contains("terminal.test") && !text.contains("qs_session"), "ingen adresse eller session i filen")
        let before = store.read()
        api.onDashboard.value = { throw APIError.offline }
        api.onMt5.value = { throw APIError.offline }
        await m.refresh()
        T.equal(store.read(), before, "en fejl ændrer ikke de gamle tal")
        await m.logout()
        T.check(store.read() == nil && told.last! == nil, "væk efter log ud")
    }
    await T.run("401 og en start uden login rydder filen") {
        let api = FakeAPI(), m = AppModel(api: api), store = GlanceStore(url: file())
        m.share(to: store) { _ in }
        await m.refresh()
        api.onDashboard.value = { throw APIError.notLoggedIn }
        await m.refresh()
        T.check(m.phase == .loggedOut && store.read() == nil, "401")
        store.write(Glance(AppModel.demo(), now: now)!)
        AppModel(api: FakeAPI(token: nil)).share(to: store) { _ in }
        T.check(store.read() == nil, "start uden login")
    }
    await T.run("gruppen røres kun med et gyldigt navn, og en gammel form læses ikke") {
        T.check(GlanceStore(group: nil).url == nil && GlanceStore(group: "").url == nil && GlanceStore(group: ".dk.pullback.terminal").url == nil, "uden team-id")
        let store = GlanceStore(url: file())
        var g = Glance(AppModel.demo(), now: now)!
        g.v = 99
        store.write(g)
        T.check(store.read() == nil, "ukendt version")
        store.clear()
    }
    await T.run("svar til Siri nævner alle konti og siger, når tallene er gamle") {
        let g = Glance(AppModel.demo(), now: now)!, late = now.addingTimeInterval(4000)
        T.equal(GlanceAnswers.room(g, account: nil, now: now), "Demo 10k has $542 of room today. Demo 100k: Waiting for the server's measurement.")
        T.equal(GlanceAnswers.room(g, account: "demo-1", now: now), "Demo 10k has $542 of room today.")
        T.equal(GlanceAnswers.room(g, account: "væk", now: now), "That account is not in the terminal any more.")
        T.check(GlanceAnswers.room(g, account: nil, now: late).hasSuffix("The numbers are from 1 h 06 min ago. Open the app before you trade."), "alder")
        T.check(GlanceAnswers.verdict(g, now: now).hasPrefix("Hold. "), "dom")
        T.check(GlanceAnswers.verdict(g, now: late).hasPrefix("Check. "), "gammel dom må ikke siges")
        T.equal(GlanceAnswers.verdict(nil, now: now), GlanceAnswers.none)
        var past = g
        past.accounts[0].room = -12.5
        T.equal(GlanceAnswers.room(past, account: "demo-1", now: now), "Demo 10k is $12.50 past the day limit.")
    }
    await T.run("et par åbner signalet, handlen eller lotberegneren") {
        let g = Glance(AppModel.demo(), now: now)
        T.equal(GlanceAnswers.place("EURUSD", g), .signals)
        T.equal(GlanceAnswers.place("USDJPY", g), .overview)
        T.equal(GlanceAnswers.place("GBPCHF", g), .calculator)
        T.equal(GlanceAnswers.place("EURUSD", nil), .calculator)
    }
}
