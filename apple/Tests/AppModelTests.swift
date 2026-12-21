// AppModel mod en falsk API: polling, fejl, ejerskab og login
import Foundation

private let scale = 0.002 // 60 s bliver til 120 ms, 15 s til 30 ms

@MainActor private func make(_ api: FakeAPI, clock: @escaping @Sendable () -> Date = { Date() }) -> AppModel { AppModel(api: api, defaults: nil, timeScale: scale, clock: clock) }

@MainActor func appModelTests() async {
    await T.run("fase ved start") {
        T.equal(AppModel(api: FakeAPI(url: nil, token: nil)).phase, .needsServer)
        T.equal(AppModel(api: FakeAPI(token: nil)).phase, .loggedOut)
        T.equal(AppModel(api: FakeAPI()).phase, .loggedIn)
    }
    await T.run("server, login og logout") {
        let api = FakeAPI(url: nil, token: nil), m = make(api)
        T.check(await m.login(username: nil, passcode: "x") != nil, "ingen server")
        T.check(!m.setServer("http://terminal.test") && m.phase == .needsServer, "usikker adresse")
        T.check(m.setServer("terminal.test") && m.phase == .loggedOut, "gyldig adresse")
        T.check(await m.login(username: nil, passcode: "") != nil, "tom kode")
        api.onLogin.value = { throw APIError.server("Wrong password") }
        T.equal(await m.login(username: nil, passcode: "x"), "Wrong password")
        T.equal(m.phase, .loggedOut)
        api.onLogin.value = { throw APIError.offline }
        T.equal(await m.login(username: nil, passcode: "x"), "No connection to the server.")
        api.onLogin.value = {}
        T.check(await m.login(username: " ", passcode: "x") == nil && m.phase == .loggedIn && m.isOwner, "login")
        T.check(await T.until { m.dashboard != nil && m.mt5 != nil }, "data hentes efter login")
        T.check(m.sessionCookie() != nil, "cookie til webvisning")
        m.selectedAccountId = "demo-2"
        await m.logout()
        T.check(m.phase == .loggedOut && m.dashboard == nil && m.mt5 == nil && m.lastUpdated == nil && m.selectedAccountId == nil && m.sessionCookie() == nil, "alt ryddes")
        T.equal(api.count("logout"), 1)
        T.check(await m.login(username: "anna", passcode: "x") == nil && !m.isOwner, "inviteret bruger")
    }
    await T.run("fejl beholder gamle tal og siger det") {
        let api = FakeAPI(), m = make(api)
        await m.refresh()
        T.check(m.notice == nil && m.lastUpdated != nil && !m.loading, "godt fra start")
        let seen = m.lastUpdated
        api.onDashboard.value = { throw APIError.offline }
        await m.refresh()
        T.check(m.dashboard != nil && m.lastUpdated == seen && m.phase == .loggedIn && !m.loading, "gamle tal")
        T.check(m.notice?.contains("No connection") == true && m.notice?.contains(Fmt.clock(seen)) == true, m.notice ?? "ingen besked")
        api.onDashboard.value = { DemoData.dashboard(now: Date()) }
        api.onMt5.value = { throw APIError.server("Server error") }
        await m.refresh()
        T.check(m.notice == "MT5 status: Server error" && m.mt5 != nil && m.isOwner, "mt5 fejler for sig selv: \(m.notice ?? "")")
        api.onMt5.value = { nil }
        await m.refresh()
        T.check(m.notice == nil && m.mt5 == nil && m.mt5CheckedAt != nil, "ingen melding er ikke en fejl")
    }
    await T.run("401 logger ud") {
        let api = FakeAPI(), m = make(api)
        await m.refresh()
        api.onMt5.value = { throw APIError.notLoggedIn }
        await m.refresh()
        T.check(m.phase == .loggedOut && m.dashboard == nil && m.notice != nil, "logget ud med besked")
    }
    await T.run("403 stopper kun MT5") {
        let api = FakeAPI(), m = make(api)
        api.onMt5.value = { throw APIError.forbidden }
        m.setActive(true)
        T.check(await T.until { api.count("dashboard") >= 3 }, "dashboard fortsætter")
        m.setActive(false)
        T.check(!m.isOwner && m.mt5 == nil && m.notice == nil, "ikke ejer, ingen fejl")
        T.equal(api.count("mt5"), 1)
        await m.refresh()
        T.equal(api.count("mt5"), 1, "heller ikke ved manuel opdatering")
    }
    await T.run("polling: takt, ingen overlap, stop") {
        let api = FakeAPI(), m = make(api)
        api.delay.value = 0.01
        m.setActive(true)
        m.setActive(true)
        for _ in 0..<5 { Task { await m.refresh() } }
        T.check(await T.until { api.count("mt5") >= 6 && api.count("news") >= 1 }, "mt5 hentes ofte")
        T.check(api.count("dashboard") < api.count("mt5"), "dashboard hentes sjældnere")
        T.check(!api.overlap.value, "to samtidige kald til samme rute")
        m.setActive(false)
        let n = api.calls.value.count
        try await Task.sleep(for: .milliseconds(250))
        T.equal(api.calls.value.count, n, "intet hentes, når appen er inaktiv")
        T.check(!m.loading, "loading slås fra")
        await m.refresh()
        T.check(api.calls.value.count > n, "manuel opdatering virker stadig")
    }
    await T.run("langsom takt og tilbage igen") {
        let time = Box(Date())
        let api = FakeAPI(), m = make(api) { time.value }
        await m.refresh()
        m.setReducedPolling(true)
        m.setActive(true)
        // 15 s spærring + 60 s = MT5 to gange inden for 170 ms; dashboard (300 s = 600 ms) højst én gang
        T.check(await T.until { api.count("mt5") >= 3 }, "mt5 hentes")
        T.check(api.count("dashboard") <= 2 && api.count("news") == 0, "dashboard sjældent og ingen nyheder")
        let n = api.count("dashboard")
        m.setReducedPolling(false)
        try await Task.sleep(for: .milliseconds(40))
        T.equal(api.count("dashboard"), n, "friske data hentes ikke igen")
        m.setReducedPolling(true)
        time.update { $0 += 61 }
        m.setReducedPolling(false)
        T.check(await T.until(0.08) { api.count("dashboard") == n + 1 && api.count("news") == 1 }, "gamle data hentes straks")
        m.setActive(false)
    }
    await T.run("429 venter Retry-After") {
        let time = Box(Date())
        let api = FakeAPI(), m = make(api) { time.value }
        api.onDashboard.value = { throw APIError.busy(retryAfter: 7) }
        await m.refresh()
        T.check(m.notice?.contains("7 s") == true && m.phase == .loggedIn, m.notice ?? "")
        api.onDashboard.value = { DemoData.dashboard(now: Date()) }
        await m.refresh()
        T.equal(api.count("dashboard"), 1, "for tidligt")
        T.equal(api.count("mt5"), 2, "MT5 har sin egen grænse")
        time.update { $0 += 8 }
        await m.refresh()
        T.check(api.count("dashboard") == 2 && m.notice == nil, "hentet efter ventetiden")
    }
    await T.run("sent svar efter logout smides væk") {
        let api = FakeAPI(), m = make(api)
        api.delay.value = 0.05
        let r = Task { await m.refresh() }
        try await Task.sleep(for: .milliseconds(15))
        T.check(m.loading, "loading")
        await m.logout()
        await r.value
        T.check(m.dashboard == nil && m.mt5 == nil && m.phase == .loggedOut && !m.loading, "gamle data må ikke komme tilbage")
    }
    await T.run("beskeder fra modellen kommer én gang") {
        let api = FakeAPI(), m = make(api)
        api.onDashboard.value = { board(signals: .ok([signal("EURUSD")])) }
        var got: [String] = []
        m.onAlerts = { got += $0.map(\.id) }
        await m.refresh()
        await m.refresh()
        T.equal(got, ["signal-EURUSD-1-2026-12-07"])
    }
}
