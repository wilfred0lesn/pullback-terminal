// Lab og de tre simulatorer mod facit fra den rigtige TypeScript (gen-research.ts), plus det, appen selv har lagt til.
import Foundation

private func read<V: Decodable>(_ name: String, _ type: V.Type = V.self) throws -> V { try JSONDecoder().decode(V.self, from: Data(contentsOf: fixtures.appendingPathComponent(name))) }
private func near(_ a: Double?, _ b: Double?, _ e: Double = 1e-9) -> Bool {
    guard let a, let b else { return a == nil && b == nil }
    return a == b || abs(a - b) <= e * max(1, abs(b))
}
private func day(_ s: String) -> Int { DayNo.parse(s) ?? .min }

private struct Body: Decodable { let snapshot: ModelSnapshot? }
private struct WebBlind: Decodable {
    struct Q: Decodable { let side: Int; let bars: [[Double]]; let ma: [Double?]; let stop: Double }
    struct O: Decodable { let after: [[Double]]; let exit, r: Double; let reason: String; let days: Int; let end: String }
    struct S: Decodable { let id, sym, day: String; let q: Q; let out: O? }
    struct Deck: Decodable { let seed: Int; let plain, unseen: [Blind.Card] }
    struct A: Decodable { let id: String; let side: Int; let real, mirror: Bool; let r: Double?; let end: String?; let live: Bool; let t: Double }
    struct G: Decodable { let n: Int; let mean: Double?; let ci: [Double]? }
    struct Sc: Decodable { let n, clash: Int; let clashByChance, p: Double; let buyYes, sellYes: Int; let lean: Bool; let yes, no: G; let live, liveClosed: Int; let verdict: String }
    struct Case: Decodable { let answers: [A]; let score: Sc }
    struct Agree: Decodable {
        let strata: [Blind.Stratum]; let p: Double
        init(from d: Decoder) throws {
            var k = try d.unkeyedContainer()
            strata = try k.decode([[Int]].self).map { Blind.Stratum(both: $0[0], buy: $0[1], sell: $0[2], n: $0[3]) }
            p = try k.decode(Double.self)
        }
    }
    let setups: [S]; let decks: [Deck]; let sizes: [[Int]]; let scores: [Case]; let agree: [Agree]; let lean: [[Double]]
}
private struct WebTime: Decodable {
    struct Rules: Decodable { let acctSize, targetPct, maxLossPct, safetyUsd, kCush, capPct, lotStep: Double }
    struct Row: Decodable {
        let start, end, endDate: String; let steps: Int; let balance: Double?; let phase2At: Int?
        init(from d: Decoder) throws {
            var k = try d.unkeyedContainer()
            start = try k.decode(String.self); end = try k.decode(String.self); endDate = try k.decode(String.self); steps = try k.decode(Int.self)
            balance = try k.decode(Double?.self); phase2At = try k.decode(Int?.self)
        }
    }
    struct Days: Decodable { let pass, dead: Int? }
    struct Tally: Decodable { let pass, dead, open, cut, n, separate: Int; let medDays: Days }
    struct Case: Decodable { let rules: Rules; let balance: Double; let months: Int; let shift: Double; let fresh: Bool; let runs: [Row]; let tally: Tally }
    struct Step: Decodable { let bal, usd, r: Double }
    struct Advice: Decodable { let phase: String; let balance, share, cap: Double }
    let mean: Double; let starts: [String]; let last: String; let runs: [Case]; let first: [Step]; let advice: [Advice]
}
private struct WebLuck: Decodable {
    struct Row: Decodable {
        let pair: Int; let kind: String; let a: Int; let b: Double; let inv, wd: Int; let t, before, after: Double
        init(from d: Decoder) throws {
            var k = try d.unkeyedContainer()
            pair = try k.decode(Int.self); kind = try k.decode(String.self); a = try k.decode(Int.self); b = try k.decode(Double.self); inv = try k.decode(Int.self); wd = try k.decode(Int.self)
            t = try k.decode(Double.self); before = try k.decode(Double.self); after = try k.decode(Double.self)
        }
    }
    struct Search: Decodable { let seed: Int; let list: [Row] }
    struct Out: Decodable { let mean, sd, t, p1, pN, luck: Double; let need: Double?; let verdict: String }
    struct Check: Decodable { let `in`: [Double]; let out: Out }
    let cut: Int; let rng: [[Double]]; let found: [Search]; let upper, z: [[Double]]; let checks: [Check]
}
private struct WebLab: Decodable {
    struct Bounds: Decodable { let lower, upper: Double }
    struct Expected: Decodable { let h0, h1: Double }
    struct Math: Decodable { let id: String; let bounds: Bounds?; let expected: Expected?; let llr: Double? }
    let body: LabStatus; let math: [Math]; let years: [[Double]]
}
private struct WebSurface: Decodable { let body: LabSurface; let order: [String]; let c1: String }
private struct WebRound4: Decodable {
    struct Row: Decodable { let id, family: String; let sharpe, rwP, dsr23, m4: Double; let tradesPerYear: Double?; let eligible: Bool }
    struct Control: Decodable { let sharpe, m4: Double }
    let rows: [Row]; let control: Control; let bar, pbo: Double; let from, to, protocol_, frozen: String
    private enum CodingKeys: String, CodingKey { case rows, control, bar, pbo, from, to, protocol_ = "protocol", frozen }
}

@MainActor func researchTests() async {
    await T.run("dage: samme kalender som Foundation, ugyldige datoer afvises") {
        for n in stride(from: -4000, through: 30_000, by: 137) {
            let text = Fmt.isoDay(DayNo.date(n).addingTimeInterval(43_200))
            T.equal(DayNo.iso(n), text); T.equal(DayNo.parse(text), n)
        }
        T.equal(DayNo.weekday(day("2026-12-22")), 1, "tirsdag"); T.equal(DayNo.weekday(day("1969-12-28")), 6, "søndag før 1970")
        T.equal(DayNo.iso(DayNo.month(day("2026-11-30"), adding: 3)), "2027-02-01"); T.equal(DayNo.iso(DayNo.month(day("2026-01-15"), adding: -1)), "2025-12-01")
        for bad in ["2026-02-30", "2026-13-01", "2026-1-1", "", "2026-12-22T00", "abcd-ef-gh"] { T.check(DayNo.parse(bad) == nil, bad) }
    }
    guard let snap = try? read("research-snapshot.json", Body.self).snapshot else { T.check(false, "øjebliksbilledet kan ikke læses"); return }

    await T.run("øjebliksbilledet: par, handler og ødelagte rækker") {
        T.equal(snap.pairs.map(\.sym), ["EURUSD", "USDJPY", "GBPUSD", "AUDUSD", "EURJPY", "GBPJPY"].sorted { a, b in snap.names.firstIndex(of: a)! < snap.names.firstIndex(of: b)! })
        T.check(snap.trades.count > 600 && snap.unread == 0 && snap.stopAtr == 2 && snap.pairs.allSatisfy { $0.d.count == 260 }, "indhold")
        T.check(try JSONDecoder().decode(Body.self, from: Data(#"{"ok":true,"snapshot":null}"#.utf8)).snapshot == nil, "serveren har intet endnu")
        var raw = try JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("research-snapshot.json"))) as! [String: Any]
        var s = raw["snapshot"] as! [String: Any], m = s["model"] as! [String: Any], t = m["trades"] as! [Any], p = s["syms"] as! [[String: Any]]
        t[0] = [1, 1, "2026-02-31"]; t[1] = [999, 1, "2026-02-02", "2026-02-03", "2026-02-04", 1, 1, 0.1, 0, 1]
        var chart = p[0]["chart"] as! [String: Any]
        chart["c"] = [1.0]
        p[0]["chart"] = chart
        m["trades"] = t; s["model"] = m; s["syms"] = p; raw["snapshot"] = s
        let broken = try JSONDecoder().decode(Body.self, from: JSONSerialization.data(withJSONObject: raw)).snapshot!
        T.equal(broken.unread, 3, "to handler og ét par"); T.equal(broken.pairs.count, 5); T.equal(broken.trades.count, snap.trades.count - 2)
    }

    await T.run("øjebliksbilledet: trend, grænser, samvariation og styrke") {
        T.check(snap.strength.isEmpty && snap.corr == nil && snap.pairs.allSatisfy { $0.regime == nil && $0.longTrig == nil }, "ældre svar uden felterne")
        T.check(PairMark.all(snap).allSatisfy { $0.trend == nil && $0.next == nil && $0.pips == nil && $0.limit == nil }, "ukendt trend er ikke ingen trend")
        var raw = try JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("research-snapshot.json"))) as! [String: Any]
        var s = raw["snapshot"] as! [String: Any], p = s["syms"] as! [[String: Any]]
        let last = snap.pairs.map { $0.c.last! }, pip = snap.pairs.map(\.pip)
        func set(_ i: Int, _ v: [String: Any]) { p[i].merge(v) { $1 } }
        set(0, ["regime": 0.1, "score": 0.45, "longTrig": last[0] - 24 * pip[0], "shortTrig": last[0] + 90 * pip[0], "atr": 50 * pip[0], "sig": 0, "pos": 0])
        set(1, ["regime": -0.6, "score": -0.6, "longTrig": last[1] - 80 * pip[1], "shortTrig": last[1] + 12 * pip[1], "atr": 100 * pip[1], "sig": 0, "pos": 0])
        set(2, ["regime": 0.5, "score": 0.29, "longTrig": last[2] - pip[2], "shortTrig": last[2] + pip[2], "atr": pip[2], "sig": 0, "pos": 0])
        set(3, ["regime": 0.9, "score": 0.9, "longTrig": last[3], "shortTrig": last[3], "atr": pip[3], "sig": 0, "pos": 1, "entryPx": last[3], "stop": last[3] - 60 * pip[3]])
        s["syms"] = p; s["strength"] = [["ccy": "USD", "v": 0.4], ["ccy": "JPY", "v": -0.2]]; s["corr"] = ["syms": ["EURUSD", "USDJPY"], "m": [[1, -0.3], [-0.3, 1]]]
        raw["snapshot"] = s
        let full = try JSONDecoder().decode(Body.self, from: JSONSerialization.data(withJSONObject: raw)).snapshot!, m = PairMark.all(full)
        T.equal(m[0].trend, 0); T.equal(m[0].next, 1); T.check(near(m[0].pips, 24, 1e-6), "køb under kursen: \(m[0].pips ?? 0)")
        T.equal(m[1].next, -1); T.check(near(m[1].pips, 12, 1e-6) && m[1].limit == full.pairs[1].shortTrig, "salg over kursen: \(m[1].pips ?? 0)")
        T.check(m[2].trend == 1 && m[2].next == 0 && m[2].limit == nil, "for svag ved næste lukning")
        T.check(!m[3].flat && m[3].limit == nil && m[3].side == full.pairs[3].longTrig, "modellen er allerede inde")
        T.equal(PairMark.nearest(full)?.id, full.pairs[1].sym, "målt i ATR og ikke i pips")
        T.check(full.strength.map(\.ccy) == ["USD", "JPY"] && full.corr?.m[0][1] == -0.3, "samvariation og styrke")
    }

    await T.run("diagrammet: handlen, signalet og dagen i gang") {
        let now = Date(), d = DemoData.dashboard(now: now), acc = d.accounts.value![0]
        let all = ChartSubject.all(d, account: acc)
        T.equal(all.first?.sym, "USDJPY", "den åbne handel først"); T.equal(ChartSubject.all(d, account: nil).first?.id, "trade-Demo 10k-demo-t1", "andres handler har kontoens navn")
        var raw = try JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("research-snapshot.json"))) as! [String: Any]
        var s = raw["snapshot"] as! [String: Any], p = s["syms"] as! [[String: Any]]
        let i = p.firstIndex { $0["sym"] as? String == "USDJPY" }!, days = (p[i]["chart"] as! [String: Any])["d"] as! [String]
        func position(_ at: String, now px: Double?) -> ChartSubject {
            .position(PositionItem(tradeId: "t", sym: "USDJPY", side: -1, lots: 0.1, entryPx: 150, stopPx: 152, riskUsd: 1, openedAt: at, nowPx: px, pnlUsd: nil, r: nil, status: "hold", why: "", exitAtClose: false, pendingReason: nil), account: nil)
        }
        // En server uden de nye felter
        let plain = TradeChart(position(days[250], now: nil), in: snap)!
        T.check(plain.levels.map(\.kind) == [.entry, .stop, .now] && plain.start == 250 && plain.bars.allSatisfy { $0.exit == nil && !$0.live }, "uden exit")
        let next = DayNo.iso(day(days[259]) + 1)
        p[i]["exitTrig"] = 151.5
        p[i]["live"] = ["day": next, "o": 150.0, "h": 150.4, "l": 149.8, "c": 150.2]
        var chart = p[i]["chart"] as! [String: Any]
        chart["m5"] = [Any](repeating: NSNull(), count: 10) + [Any](repeating: 150.0, count: 250)
        p[i]["chart"] = chart; s["syms"] = p; raw["snapshot"] = s
        let full = try JSONDecoder().decode(Body.self, from: JSONSerialization.data(withJSONObject: raw)).snapshot!
        let live = TradeChart(position("2001-01-01", now: 149.5), in: full)!, last = live.bars.last!
        T.check(live.bars.count == 261 && last.live && last.c == 149.5 && last.l == 149.5 && last.h == 150.4, "dagen i gang følger handlens kurs")
        T.check(live.start == nil && live.price(.exit) == 151.5 && live.price(.now) == 149.5 && live.bars[9].exit == nil && live.bars[10].exit == 150, "niveauer")
        T.equal(TradeChart(position(next, now: nil), in: full)!.start, 260); T.check(TradeChart(.pair("CADJPY"), in: snap) == nil, "parret mangler")
        T.equal(TradeChart.tradingDay("2026-12-22T22:10:00Z"), day("2026-12-23")); T.equal(TradeChart.tradingDay("2026-12-22T14:10:00Z"), day("2026-12-22")); T.check(TradeChart.tradingDay("") == nil, "tom dato")
        T.equal(TradeChart.tradingDay("2026-07-14T21:05:00Z"), day("2026-07-15")); T.equal(TradeChart.tradingDay("2026-07-14T20:55:00Z"), day("2026-07-14")); T.equal(TradeChart.tradingDay("2026-12-22T21:30:00+00:00"), day("2026-12-22"))
        let ys = TradeChart.spread([50, 52, 51, 99], gap: 10, in: 5...95).sorted()
        T.check(zip(ys, ys.dropFirst()).allSatisfy { $1 - $0 >= 10 - 1e-9 } && ys[0] >= 5 && ys[3] <= 95, "mærkerne rører ikke hinanden \(ys)")
        T.check(TradeChart.ticks(1.08, 1.12, count: 4).allSatisfy { $0 >= 1.08 && $0 <= 1.12 + 1e-9 } && TradeChart.ticks(1, 1, count: 3).isEmpty, "akse")
    }

    // MARK: Blindtesten

    await T.run("blindtest: kort, runder og dom som på nettet") {
        let web: WebBlind = try read("research-blind.json"), mine = Blind.setups(snap)
        T.equal(mine.map(\.id), web.setups.map(\.id))
        for (a, b) in zip(mine, web.setups) {
            T.equal(a.q.side, b.q.side); T.equal(a.q.stop, b.q.stop); T.equal(a.q.bars.count, Blind.lookback)
            T.check(zip(a.q.bars, b.q.bars).allSatisfy { near($0.o, $1[0]) && near($0.h, $1[1]) && near($0.l, $1[2]) && near($0.c, $1[3]) }, "barer \(a.id)")
            T.check(zip(a.q.mean, b.q.ma).allSatisfy { near($0, $1) }, "gennemsnit \(a.id)")
            T.equal(a.out == nil, b.out == nil, a.id)
            guard let x = a.out, let y = b.out else { continue }
            T.check(x.after.count == y.after.count && zip(x.after, y.after).allSatisfy { near($0.o, $1[0]) && near($0.h, $1[1]) && near($0.l, $1[2]) && near($0.c, $1[3]) }, "bagefter \(a.id)")
            T.check(near(x.exit, y.exit) && x.r == y.r && x.days == y.days && x.end == day(y.end) && "\(x.reason)" == y.reason, "udfald \(a.id)")
        }
        let seen = Set(mine.prefix(3).map(\.id))
        for d in web.decks { T.equal(Blind.deck(mine, seen: [], seed: d.seed), d.plain, "kort \(d.seed)"); T.equal(Blind.deck(mine, seen: seen, seed: d.seed), d.unseen, "usete \(d.seed)") }
        for s in web.sizes { T.equal(Blind.roundSize(mine, seen: Set(mine.prefix(s[0]).map(\.id))), s[1]) }
        for a in web.agree { T.check(near(Blind.agreeP(a.strata), a.p), "Fisher \(a.strata)") }
        for l in web.lean { T.check(near(Blind.leanP(Int(l[0]), Int(l[1])), l[2]), "fortegn \(l)") }
        T.equal(Set(web.scores.map(\.score.verdict)).count, 6, "alle domme er med")
        for c in web.scores {
            let s = Blind.score(c.answers.map { .init(id: $0.id, side: $0.side, real: $0.real, mirror: $0.mirror, r: $0.r, end: $0.end.map(day), live: $0.live, t: $0.t) }), w = c.score
            T.equal(s.verdict.rawValue, w.verdict)
            T.check(s.n == w.n && s.clash == w.clash && near(s.clashByChance, w.clashByChance) && near(s.p, w.p, 1e-7) && s.buyYes == w.buyYes && s.sellYes == w.sellYes && s.lean == w.lean && s.live == w.live && s.liveClosed == w.liveClosed, "tal \(w.verdict)")
            for (g, h) in [(s.yes, w.yes), (s.no, w.no)] {
                T.check(g.n == h.n && (g.n == 0 || near(g.mean, h.mean)) && near(g.ci?.lowerBound, h.ci?[0]) && near(g.ci?.upperBound, h.ci?[1]), "gruppe \(w.verdict): \(g) \(h)")
            }
        }
    }
    await T.run("blindtest: kortet røber intet om fremtiden") {
        let p = snap.pairs[0], i = p.marks[0][0]
        guard i >= Blind.lookback - 1 || p.marks.contains(where: { $0[0] >= Blind.lookback - 1 }) else { T.check(false, "intet signal at prøve"); return }
        let at = i >= Blind.lookback - 1 ? i : p.marks.first { $0[0] >= Blind.lookback - 1 }![0]
        // Alt efter signaldagen skiftes ud med noget helt andet
        var raw = try JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("research-snapshot.json"))) as! [String: Any]
        var s = raw["snapshot"] as! [String: Any], syms = s["syms"] as! [[String: Any]], chart = syms[0]["chart"] as! [String: Any]
        for k in ["o", "h", "l", "c"] { var a = chart[k] as! [Double]; for j in (at + 1)..<a.count { a[j] = 9 }; chart[k] = a }
        syms[0]["chart"] = chart; s["syms"] = syms; raw["snapshot"] = s
        let other = try JSONDecoder().decode(Body.self, from: JSONSerialization.data(withJSONObject: raw)).snapshot!
        T.equal(Blind.question(other.pairs[0], at: at, side: 1, stopAtr: 2), Blind.question(p, at: at, side: 1, stopAtr: 2))
        T.check(Blind.question(p, at: Blind.lookback - 2, side: 1, stopAtr: 2) == nil, "for få dage")
        T.equal(Blind.Bar(o: 1, h: 3, l: -2, c: 2).flipped(-1), Blind.Bar(o: -1, h: 2, l: -3, c: -2), "på hovedet")
    }
    await T.run("blindtest: svarene gemmes, tælles mod modellen og får deres udfald senere") {
        let name = "test.\(UUID().uuidString)", store = UserDefaults(suiteName: name)!
        defer { store.removePersistentDomain(forName: name) }
        let all = Blind.setups(snap), closed = all.filter { $0.out != nil }, today = all.filter { $0.out == nil }, book = BlindBook(defaults: store)
        for (i, s) in closed.enumerated() { book.pick(s, took: i % 2 == 0, flipped: i % 3 == 0) }
        book.pick(closed[0], took: false, flipped: false)
        T.equal(book.picks.count, closed.count, "et svar kan ikke laves om"); T.check(book.picks[0].took, "det første gælder")
        let t = Blind.tally(book.picks), mine = closed.enumerated().filter { $0.offset % 2 == 0 }.reduce(0) { $0 + $1.element.out!.r }
        T.check(near(t.mine, mine) && near(t.model, closed.reduce(0) { $0 + $1.out!.r }) && t.path.count == closed.count + 1 && near(t.path.last!.mine, mine) && near(t.edge, t.mine - t.model), "regnskab")
        T.equal(BlindBook(defaults: store).picks, book.picks, "gemt")
        book.pick(today[0], took: true, flipped: false)
        T.check(book.picks.last!.live && Blind.tally(book.picks).open == 1, "dagens signal er åbent")
        // Dagen efter har modellen lukket handlen
        var raw = try JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("research-snapshot.json"))) as! [String: Any]
        var s = raw["snapshot"] as! [String: Any], m = s["model"] as! [String: Any]
        m["trades"] = (m["trades"] as! [Any]) + [[snap.names.firstIndex(of: today[0].sym)!, today[0].q.side, DayNo.iso(today[0].day), "2026-12-18", "2026-12-21", 1, 1, 0.42, 0, 1]]
        s["model"] = m; raw["snapshot"] = s
        book.settle(try JSONDecoder().decode(Body.self, from: JSONSerialization.data(withJSONObject: raw)).snapshot!)
        T.equal(book.picks.last?.r, 0.42); T.equal(BlindBook(defaults: store).picks.last?.end, day("2026-12-21"))
        book.forgetPicks()
        T.check(book.picks.isEmpty && BlindBook(defaults: store).picks.isEmpty, "glemt")

        book.start(all)
        guard let r = book.round(in: all) else { T.check(false, "ingen runde"); return }
        T.equal(r.deck.count, 12); T.equal(Set(r.deck.map(\.id)).count, 6)
        for _ in 0..<5 { book.answer(true, all) }
        T.equal(BlindBook(defaults: store).round(in: all)?.taken.count, 5, "en halv runde overlever en genstart")
        T.check(Blind.restore(Blind.Round(t: 1, deck: r.deck, taken: [true]), all.filter { $0.id != r.deck[0].id })?.deck.count == 10, "et forsvundet signal tager begge sine kort med")
        for _ in 0..<9 { book.answer(true, all) }
        T.equal(book.answers.count, 6); T.equal(Blind.score(book.answers).verdict, .early)
        T.check(book.seen.isSuperset(of: r.deck.map(\.id)), "set")
        book.forgetAnswers()
        T.check(book.answers.isEmpty && book.round == nil, "glemt")
        store.set(Data("x".utf8), forKey: "blind.svar")
        T.check(BlindBook(defaults: store).answers.isEmpty, "ødelagte data giver en tom bog")
    }

    // MARK: Tidsmaskinen

    await T.run("tidsmaskine: hver startmåned som på nettet") {
        let web: WebTime = try read("research-time.json"), f = TimeMachine.Feed(snap)!
        T.check(near(f.mean, web.mean) && f.last == day(web.last), "gennemsnit"); T.equal(f.starts.map(DayNo.iso), web.starts)
        var ends = Set<String>()
        for c in web.runs {
            let r = SimRules(size: c.rules.acctSize, targetPct: c.rules.targetPct, maxLossPct: c.rules.maxLossPct, safetyUsd: c.rules.safetyUsd, share: c.rules.kCush, cap: c.rules.capPct, lotStep: c.rules.lotStep)
            let mine = f.starts.map { c.fresh ? TimeMachine.challenge(f, r, start: $0, months: c.months, shift: c.shift) : TimeMachine.replay(f, r, balance: c.balance, start: $0, months: c.months, shift: c.shift) }
            for (a, b) in zip(mine, c.runs) {
                ends.insert(b.end)
                T.check(a.end.rawValue == b.end && a.endDay == day(b.endDate) && a.steps.count == b.steps && near(a.steps.last?.balance, b.balance, 1e-8) && a.phase2At == b.phase2At, "\(b.start): \(a.end) \(a.steps.count), ventede \(b.end) \(b.steps)")
            }
            let t = TimeMachine.tally(mine, months: c.months, last: f.last), w = c.tally
            T.check([t.pass, t.dead, t.open, t.cut, t.n, t.separate] == [w.pass, w.dead, w.open, w.cut, w.n, w.separate] && t.passDays == w.medDays.pass && t.deadDays == w.medDays.dead, "optælling \(t)")
        }
        T.equal(ends, ["pass", "dead", "open", "cut"], "alle udfald er med")
        let first = TimeMachine.replay(f, SimRules(), balance: 10_000, start: f.starts[0], months: 12)
        T.check(first.steps.count == web.first.count && zip(first.steps, web.first).allSatisfy { near($0.balance, $1.bal, 1e-8) && near($0.usd, $1.usd, 1e-8) && near($0.r, $1.r) }, "hvert skridt")
        for a in web.advice {
            let s = RiskSet.advised(SimRules(targetPct: a.phase == "Funded" ? 0 : 5), balance: a.balance)
            T.check(near(s.share, a.share) && near(s.cap, a.cap), "\(a.phase) \(a.balance): \(s)")
        }
    }
    await T.run("tidsmaskine: kurven, tavlen og kontoen fra dashboardet") {
        let f = TimeMachine.Feed(snap)!
        var s = TimeMachine.Setup()
        s.careful = false; s.months = 12
        let board = await TimeMachine.board(f, s)
        T.equal(board.runs.count, f.starts.count); T.equal(board.tally.pass + board.tally.dead + board.tally.open, board.tally.n)
        T.check(near(s.shift(f), 0), "ingen forskydning"); s.careful = true
        T.check(near(f.mean + s.shift(f), ModelEdge.mean), "forsigtig = kanten uden for træningsdata")
        for r in board.runs {
            let c = TimeMachine.curve(r, from: 10_000, size: 10_000)
            T.check(c.first!.balance == 10_000 && c.last!.day >= r.steps.last?.day ?? r.start && c.allSatisfy { $0.fall <= 0 } && Set(c.map(\.id)).count == c.count, "kurve")
        }
        s.fresh = true; s.careful = false; s.months = 60; s.rules.share = 0.67; s.rules.cap = 0.05
        for r in f.starts.map({ s.run(f, $0) }) where r.phase2At != nil && r.steps.count > r.phase2At! {
            let c = TimeMachine.curve(r, from: 10_000, size: 10_000)
            T.check(c.contains { $0.phase == 2 && $0.balance == 10_000 && $0.fall == 0 }, "anden fase begynder forfra")
        }
        let accounts = AppModel.demo().dashboard?.accounts.value ?? []
        T.check(!accounts.isEmpty, "demokonti")
        for a in accounts { if let x = SimAccount(a) { T.check(x.rules.floor < x.balance && x.rules.maxLossPct > 0 && x.rules.maxLossPct <= 20, "\(x)") } }
    }

    // MARK: Heldmaskinen

    await T.run("heldmaskine: samme tilfældige strategier og resultater som på nettet") {
        let web: WebLuck = try read("research-luck.json"), m = Luck.Market(snap)!
        T.equal(m.cut, web.cut)
        for r in web.rng { var d = SeededDice(Int(r[0])); T.equal([d.next(), d.next(), d.next()], Array(r[1...]), "frø \(r[0])") }
        for s in web.found {
            for (a, b) in zip(Luck.search(m, seed: s.seed, 0..<s.list.count), s.list) {
                let x = a.strategy
                T.check(x.pair == b.pair && x.kind.rawValue == b.kind && x.a == b.a && near(x.b, b.b) && x.inverse == (b.inv < 0) && x.weekdays == b.wd, "strategi \(a.id)")
                T.check(near(a.t, b.t, 1e-8) && near(a.before, b.before, 1e-8) && near(a.after, b.after, 1e-8), "resultat \(a.id): \(a) \(b)")
            }
        }
        for u in web.upper { T.check(near(Luck.upper(u[0]), u[1], 1e-12), "hale \(u[0])") }
        for z in web.z { T.check(near(Luck.z(for: z[0]), z[1], 1e-9), "z \(z[0])") }
        for c in web.checks {
            let i = c.in, r = Luck.check(win: i[0], gain: i[1], loss: i[2], trades: i[3], tries: i[4]), w = c.out
            T.check(near(r.mean, w.mean) && near(r.sd, w.sd) && near(r.t, w.t) && near(r.one, w.p1) && near(r.best, w.pN) && near(r.luck, w.luck) && near(r.need, w.need) && r.verdict.rawValue == w.verdict, "tjek \(i): \(r)")
        }
    }
    await T.run("heldmaskine: stykker giver samme svar som ét træk, og udvalget bruger kun tiden før stregen") {
        let m = Luck.Market(snap)!, whole = Luck.search(m, seed: 7, 0..<400)
        async let a = Luck.searched(m, seed: 7, 0..<150)
        async let b = Luck.searched(m, seed: 7, 150..<400)
        let parts = await a + b
        T.check(zip(parts, whole).allSatisfy { $0.id == $1.id && $0.t == $1.t && $0.after == $1.after }, "stykker")
        let r = Luck.Result(whole, m)!
        T.check(whole.allSatisfy { $0.t <= r.best.t } && r.top.count == 10 && r.tried == 400 && r.link.map { abs($0) <= 1 } == true, "den bedste")
        T.check(near(r.curve[m.cut], r.best.before, 1e-9) && near(r.curve.last, r.best.before + r.best.after, 1e-9) && r.curve.count == m.days.count - Luck.warm + 1, "kurven går gennem begge summer")
        // Andre kurser efter stregen må ikke ændre, hvem der vinder
        let split = Luck.warm + m.cut
        let other = Luck.Market(prices: m.prices.map { p in .init(sym: p.sym, pip: p.pip, closes: p.closes.enumerated().map { $0.offset < split ? $0.element : $0.element * (1 + 0.01 * Double($0.offset % 5)) }) }, days: m.days)!
        T.equal(Luck.Result(Luck.search(other, seed: 7, 0..<400), other)!.best.id, r.best.id)
        T.check(Luck.Market(prices: m.prices, days: Array(m.days.prefix(60))) == nil && Luck.Result([], m) == nil, "for lidt")
        T.check(whole.map { $0.strategy.text("EURUSD") }.allSatisfy { !looksDanish($0) && $0.hasSuffix(".") }, "engelsk")
    }

    // MARK: Lab

    await T.run("lab: kandidater, regler og ventetid") {
        let web: WebLab = try read("research-lab.json"), s = web.body
        T.equal(s.candidates.map(\.status), [.testing, .approved, .rejected].filter { x in s.candidates.contains { $0.status == x } }.flatMap { x in s.candidates.filter { $0.status == x }.map(\.status) }, "i test først")
        T.equal(s.unread, 2, "serverens og appens egne ulæselige")
        for m in web.math {
            let c = s.candidates.first { $0.id == m.id }!
            T.check(near(c.rule.sprt?.bounds.lower, m.bounds?.lower) && near(c.rule.sprt?.bounds.upper, m.bounds?.upper) && near(c.rule.sprt?.expected.h0, m.expected?.h0) && near(c.rule.sprt?.expected.h1, m.expected?.h1) && near(c.llr?.value, m.llr), "SPRT \(m.id)")
            T.check(!looksDanish(c.waitText) && (0...1).contains(c.share), c.waitText)
            if let p = c.llrPath { T.check(near(p.last, c.llr?.value, 1e-6), "stien ender i tallet nu") }
        }
        for y in web.years { T.check(near(Lab.years(edge: y[0], perYear: y[1]), y[2]), "år \(y)") }
        T.equal(Lab.yearsText(.infinity), Fmt.missing); T.equal(Lab.duration(13.5, 27), "about 6 months")
        let empty = try JSONDecoder().decode(LabStatus.self, from: Data(#"{"ok":true,"asOf":null,"candidates":[]}"#.utf8))
        T.check(empty.candidates.isEmpty && empty.asOf == nil, "tomt")
        T.check((try? JSONDecoder().decode(LabStatus.self, from: Data(#"{"ok":true}"#.utf8))) == nil, "et svar uden liste er en fejl og ikke et tomt laboratorium")
    }
    await T.run("lab: overfladen") {
        let web: WebSurface = try read("research-surface.json"), s = web.body
        T.equal(s.streams.map(\.id), web.order, "familierne samlet"); T.equal(s.c1.map { s.streams[$0].id }, web.c1)
        T.check(s.rows.count == s.streams.count && s.rows.allSatisfy { $0.count == s.months.count } && s.rows.contains { $0.contains(nil) }, "form, med huller")
        T.check(s.streams.allSatisfy { Lab.families[$0.family] != nil }, "alle familier har et navn")
        let sum = s.summary(s.c1!)
        T.check(sum.last != nil && (0...1).contains(sum.positive!), "sammendrag")
        func parse(_ t: String) -> LabSurface? { try? JSONDecoder().decode(LabSurface.self, from: Data(t.utf8)) }
        let half = parse(#"{"asOf":"x","months":["2026-01","2026-02"],"streams":[{"id":"A","family":"F1","label":"a"},{"id":"B","family":"F0","label":"b"},{"id":"A","family":"F1","label":"igen"}],"sharpe12":[[1,null],[2],[3,4]]}"#)
        T.equal(half?.streams.map(\.id), ["A"]); T.equal(half?.unread, 2, "en kort række og en dublet")
        T.check(parse(#"{"months":["2026-02","2026-01"],"streams":[],"sharpe12":[]}"#) == nil && parse(#"{"months":[],"streams":[],"sharpe12":[[1]]}"#) == nil, "ødelagt form")
    }
    await T.run("lab: runde 4 i appen er den forseglede") {
        let web: WebRound4 = try read("research-round4.json")
        T.equal(Round4.rows.map(\.id), web.rows.map(\.id))
        for (a, b) in zip(Round4.rows, web.rows) {
            T.check(a.family == b.family && near(a.sharpe, b.sharpe, 6e-5) && near(a.rwP, b.rwP, 6e-5) && near(a.dsr, b.dsr23, 6e-5) && near(a.m4, b.m4, 6e-7) && near(a.perYear, b.tradesPerYear, 0.06) && a.eligible == b.eligible, a.id)
            let p = a.passes
            T.check(p.rw == (b.rwP < Round4.gate.rwP) && p.dsr == (b.dsr23 >= Round4.gate.dsr) && p.m4 == (b.m4 > web.bar), "afrunding må ikke flytte en grænse: \(a.id)")
        }
        T.check(near(Round4.control.sharpe, web.control.sharpe, 6e-5) && near(Round4.pbo, web.pbo, 6e-5) && near(Round4.bar, web.bar, 6e-7), "kontrol")
        T.equal([Round4.from, Round4.to, Round4.seal, Round4.frozen], [web.from, web.to, web.protocol_, web.frozen])
    }
    await T.run("tallene, appen har en kopi af, er stadig serverens") {
        struct Web: Decodable { let costs: [String: Double]; let edge, monitor: [Double]; let seal: String }
        let web: Web = try read("research-constants.json"), m = Lab.Monitor.self
        T.equal(PairCost.pips, web.costs); T.equal(m.seal, web.seal)
        T.check(zip([ModelEdge.mean, ModelEdge.lo, ModelEdge.hi, Double(ModelEdge.n)], web.edge).allSatisfy { near($0, $1) }, "kanten")
        T.equal([m.sigma, m.alpha, m.beta, m.edge, m.perYear], web.monitor)
    }
    await T.run("research-texts: på engelsk eller oversat") {
        let texts: [String] = try read("research-texts.json")
        T.check(texts.count > 30, "for få: \(texts.count)")
        for t in texts {
            let e = ServerText.english(t)
            T.check(!looksDanish(e) && !e.contains("samme") && !e.contains("Runde"), "dansk tilbage: \(e)")
            T.equal(ServerText.english(e), e, "engelsk røres ikke")
        }
    }
    // En ældre server sender stadig de danske tekster (de ligger fast i filen)
    await T.run("lab: alle serverens tekster er oversat") {
        let texts: [String] = try read("research-texts-da.json")
        func numbers(_ s: String) -> [String] { s.matches(of: /\d+(?:\.\d+)?/).map { String($0.0) }.sorted() }
        let same = /^(TSMOM (\d+m|blend)|XS-mom \d+m|Carry \+ trend \d+m?|Carry HML\d|Carry\/TSMOM (50\/50|blend)|Dollar[ -]carry|Ensemble F6a|C1 \+ T16)$/
        for t in texts where t.wholeMatch(of: same) == nil {
            let e = ServerText.english(t)
            T.check(e != t, "ikke oversat: \(t)")
            T.check(!looksDanish(e) && !e.contains("samme") && !e.contains("Runde"), "dansk tilbage: \(e)")
            T.equal(numbers(e), numbers(t), "tal i: \(t)")
            T.equal(ServerText.english(e), e, "engelsk røres ikke")
        }
    }

    // MARK: Kald, demo og webvisning

    await T.run("forskning: kun GET, lageret og et tomt svar") {
        let home = URL(string: "https://terminal.test")!, api = LiveAPI(server: home, store: MemoryStore(), configuration: Stub.config())
        Stub.handler.value = { _ in .json(#"{"ok":true}"#, ["Set-Cookie": "qs_session=x.y.z; Path=/; Max-Age=2592000; HttpOnly; Secure"]) }
        try await api.login(username: nil, passcode: "kode")
        let lab = try JSONSerialization.data(withJSONObject: (JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("research-lab.json"))) as! [String: Any])["body"]!)
        let surface = try JSONSerialization.data(withJSONObject: (JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("research-surface.json"))) as! [String: Any])["body"]!)
        Stub.seen.value = []
        Stub.handler.value = { r in Reply(body: ["/api/lab": lab, "/api/lab/surface": surface][r.url!.path()] ?? Data(#"{"ok":true,"snapshot":null}"#.utf8)) }
        T.check(try await !api.lab().candidates.isEmpty, "lab"); T.check(try await !api.labSurface().isEmpty, "overflade"); T.check(try await api.modelSnapshot() == nil, "intet endnu")
        T.check(Stub.seen.value.allSatisfy { $0.httpMethod == "GET" && $0.httpBody == nil }, "kun GET")
        T.equal(Set(Stub.seen.value.map { $0.url!.path() }), ["/api/lab", "/api/lab/surface", "/api/snapshot"])

        let fake = FakeAPI(), m = AppModel(api: fake)
        await m.desk.load(.lab)
        await m.desk.load(.simulators)
        T.check(m.desk.lab.value != nil && m.desk.surface.value != nil && m.desk.market.value??.trades.isEmpty == false, "lab og simulatorer")
        T.equal(fake.count("market"), 1, "øjebliksbilledet hentes én gang til begge skærme")
        fake.onDesk.value = { throw APIError.offline }
        await m.desk.load(.simulators, force: true)
        T.check(m.desk.market.value??.trades.isEmpty == false && m.desk.market.problem != nil, "uden net bliver tallene stående")
        await m.logout()
        T.check(m.desk.lab.value == nil && m.desk.surface.value == nil && m.desk.market.value == nil, "ryddet ved log ud")
    }
    await T.run("demo: alle tre simulatorer og Lab virker uden server") {
        let now = Date(), s = DemoDesk.model(now: now), setups = Blind.setups(s), f = TimeMachine.Feed(s)!
        T.check(s.unread == 0 && s.pairs.count >= 8 && s.trades.count > 400, "handler: \(s.trades.count)")
        T.check(setups.filter { $0.out != nil }.count >= 24 && !Blind.deck(setups, seen: [], seed: 1).isEmpty, "signaler: \(setups.count)")
        T.check(f.starts.count > 100 && (0.0...0.25).contains(f.mean), "startmåneder: \(f.starts.count), gennemsnit \(f.mean)")
        let board = await TimeMachine.board(f, .init())
        T.check(board.tally.pass > 0 && board.tally.dead > 0, "begge udfald: \(board.tally)")
        let r = Luck.Result(Luck.search(Luck.Market(s)!, seed: 1, 0..<1000), Luck.Market(s)!)!
        T.check(r.best.t > 2 && abs(r.link ?? 1) < 0.5, "held: \(r.best.t), \(r.link ?? 0)")
        let lab = DemoDesk.lab(now: now), surface = DemoDesk.surface(now: now)
        T.check(lab.unread == 0 && lab.candidates.count == 4 && lab.candidates.contains { $0.llrPath != nil } && lab.candidates.contains { $0.history.isEmpty }, "kandidater")
        T.check(surface.unread == 0 && surface.streams.count == 24 && surface.c1 != nil && surface.months.count > 100, "overflade")
        for c in lab.candidates { T.check(!looksDanish(c.change + c.origin + c.reason) && ServerText.english(c.reason) == c.reason, c.reason) }
        let pairs = s.pairs, marks = PairMark.all(s)
        T.check(pairs.count == 20 && s.corr?.syms.count == 20 && s.strength.count == 8 && marks.allSatisfy { $0.trend != nil && $0.next != nil }, "alle 20 par")
        for (sym, side) in [("EURUSD", 1), ("GBPUSD", -1), ("USDJPY", -1)] { T.equal(marks.first { $0.id == sym }?.next, side, "\(sym): trenden passer med demoens handel") }
        T.check(Set(marks.map(\.next)).count == 3 && PairMark.nearest(s) != nil, "alle tre grupper")
        T.check(DemoDesk.noLab().candidates.isEmpty && DemoDesk.noSurface().isEmpty, "tomt")
        let m = AppModel.demo()
        T.check(m.desk.lab.value != nil && m.desk.surface.value != nil && m.desk.market.value != nil, "fyldt")
    }
}
