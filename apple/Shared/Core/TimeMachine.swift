// Tidsmaskinen: hvad var der sket, hvis kontoen var åbnet en bestemt måned? Port af src/lib/timemachine.ts.
// Modellens rigtige handler i deres rigtige rækkefølge, én plads ad gangen, med kontoens regler for risiko. Ingen tilfældige tal.
import Foundation

struct SimRules: Equatable, Sendable {
    var size = 10_000.0, targetPct = 5.0, maxLossPct = 10.0, safetyUsd = 15.0
    /// Andel af bufferen pr. handel, og loft som andel af kontoen
    var share = 0.25, cap = 0.022
    var lotStep = 0.01
    var floor: Double { size * (1 - maxLossPct / 100) }
    var goal: Double? { targetPct > 0 ? size * (1 + targetPct / 100) : nil }
}

/// Regelsættene fra recommendedRules i src/lib/config.ts. Serveren sender ikke kontoens egne, så brugeren vælger.
enum RiskSet: String, CaseIterable, Sendable {
    case steady = "Steady", fast = "Fast", recovery = "Recovery"
    var share: Double { switch self { case .steady: 0.25; case .fast: 1.0 / 3; case .recovery: 0.67 } }
    var cap: Double { self == .steady ? 0.022 : 0.03 }
    var line: String { "\(Fmt.share(share)) of the buffer per trade, at most \(Fmt.share(cap, digits: 1)) of the account" }

    /// Terminalens anbefaling til en konto. Uden mål er den funded.
    static func advised(_ r: SimRules, balance: Double) -> RiskSet {
        guard r.targetPct > 0 else { return .steady }
        let full = r.size * r.maxLossPct / 100 - r.safetyUsd, left = balance - r.floor - r.safetyUsd
        return full > 0 && left / full < 1.0 / 3 ? .recovery : .fast
    }
}

/// Kontoens faste rammer, læst af dashboardet
struct SimAccount: Identifiable, Equatable, Sendable {
    let id, name: String
    let balance: Double
    let rules: SimRules

    init(id: String, name: String, balance: Double, rules: SimRules) { self.id = id; self.name = name; self.balance = balance; self.rules = rules }
    init?(_ a: DashboardAccount) {
        guard let b = a.buffer.value, b.acctSize > 0, b.hardFloorUsd < b.acctSize else { return nil }
        let target = b.needToTargetUsd.map { ((b.balanceUsd + $0) / b.acctSize - 1) * 100 } ?? 0
        self.init(id: a.id, name: a.name, balance: b.balanceUsd, rules: SimRules(size: b.acctSize, targetPct: max(0, (target * 100).rounded() / 100), maxLossPct: ((1 - b.hardFloorUsd / b.acctSize) * 10_000).rounded() / 100,
                                                                                 safetyUsd: max(0, b.softFloorUsd - b.hardFloorUsd)))
    }
    /// Når der ingen konto er at læse
    static let standard = SimAccount(id: "standard", name: "Standard 10k", balance: 10_000, rules: SimRules())
}

enum TimeMachine {
    /// Målene i en ny challenge, i procent
    static let goals = (first: 10.0, second: 5.0)

    /// pass = nåede målet · dead = gulvet ramt eller for lidt buffer til mindste lot · open = tiden gik · cut = data slutter før tiden
    enum End: String, Sendable {
        case pass, dead, open, cut
        var word: String { switch self { case .pass: "passed"; case .dead: "failed"; case .open: "was still running"; case .cut: "is not finished, because the data ends" } }
        var mark: String { switch self { case .pass: "✓"; case .dead: "×"; case .open: "–"; case .cut: "·" } }
    }
    struct Step: Sendable { let day: Int; let balance: Double; let trade: Int; let usd, r: Double }
    struct Run: Identifiable, Sendable {
        let start: Int
        let end: End
        let endDay: Int
        let steps: [Step]
        /// Ny challenge: antal handler i første fase, når den blev bestået
        var phase2At: Int?
        var id: Int { start }
    }

    struct Feed: Sendable {
        let trades: [ModelSnapshot.Trade]
        let names: [String]
        /// Dollars pr. lot ved fuldt stop, pr. handel
        let perLot: [Double]
        /// Handlerne efter entry; samme dag kommer den billigste først
        let order: [Int]
        let last: Int
        let mean: Double

        init?(_ s: ModelSnapshot, lotUnits: Double = 100_000) {
            guard !s.trades.isEmpty else { return nil }
            let lot = Dictionary(s.pairs.map { ($0.sym, $0.stopDistNext * $0.usdPerUnit * lotUnits) }) { $1 }, known = lot.values.filter { $0 > 0 }.sorted()
            let spare = known.isEmpty ? 1500 : known[known.count / 2]
            let stops = Dictionary(s.pairs.map { ($0.sym, $0.stopDistNext / $0.pip) }) { $1 }
            self.init(trades: s.trades, names: s.names, perLot: s.trades.map { t in lot[s.name(t)].flatMap { $0 > 0 ? $0 : nil } ?? spare }, stopPips: stops, last: s.lastClosed)
        }
        init(trades: [ModelSnapshot.Trade], names: [String], perLot: [Double], stopPips: [String: Double], last: Int) {
            let cost = names.map { n in (PairCost.pips[n] ?? 1) / (stopPips[n].flatMap { $0 != 0 ? $0 : nil } ?? 100) }
            self.trades = trades; self.names = names; self.perLot = perLot; self.last = last
            mean = trades.isEmpty ? 0 : trades.reduce(0) { $0 + $1.r } / Double(trades.count)
            order = trades.indices.sorted { a, b in
                let x = trades[a], y = trades[b]
                return x.entry != y.entry ? x.entry < y.entry : cost[x.pair] != cost[y.pair] ? cost[x.pair] < cost[y.pair] : x.pair != y.pair ? x.pair < y.pair : a < b
            }
        }

        /// Den første i hver måned fra modellens første hele måned til den sidste
        var starts: [Int] {
            guard let first = order.first else { return [] }
            var out: [Int] = [], d = DayNo.month(trades[first].entry, adding: 1)
            while d <= last { out.append(d); d = DayNo.month(d, adding: 1) }
            return out
        }
    }

    /// Afspil en konto fra `start`: risiko = andel af bufferen, højst loftet, lots rundet ned. Kontoen er død, når mindste lot ikke længere er råd til.
    /// Et exit på åbningen frigør pladsen samme dag, et stop først dagen efter. `shift` lægges til hver R.
    static func replay(_ f: Feed, _ r: SimRules, balance: Double, start: Int, months: Int, shift: Double = 0, until: Int? = nil) -> Run {
        let until = until ?? DayNo.month(start, adding: months), floor = r.floor, goal = r.goal ?? .infinity
        var steps: [Step] = [], bal = balance, busyTo = Int.min, byStop = false
        func done(_ e: End, _ day: Int) -> Run { Run(start: start, end: e, endDay: day, steps: steps) }
        for i in f.order {
            let t = f.trades[i]
            if t.entry < start || t.entry < busyTo || (byStop && t.entry == busyTo) { continue }
            if t.entry >= until { break }
            busyTo = t.exit; byStop = t.reason == .stop
            let risk = max(0, min(r.share * (bal - floor - r.safetyUsd), r.cap * r.size)), lots = (risk / f.perLot[i] / r.lotStep + 1e-9).rounded(.down) * r.lotStep
            if lots < r.lotStep - 1e-12 { return done(.dead, t.entry) }
            let usd = (t.r + shift) * lots * f.perLot[i]
            bal += usd
            steps.append(Step(day: t.exit, balance: bal, trade: i, usd: usd, r: t.r + shift))
            if bal >= goal { return done(.pass, t.exit) }
            if bal <= floor { return done(.dead, t.exit) }
        }
        return until > f.last ? done(.cut, f.last) : done(.open, until)
    }

    /// Hele vejen gennem en ny challenge: første fase, derefter en ny konto med andet mål, samlet inden for `months`
    static func challenge(_ f: Feed, _ r: SimRules, start: Int, months: Int, shift: Double = 0) -> Run {
        var one = r, two = r
        one.targetPct = goals.first; two.targetPct = goals.second
        let a = replay(f, one, balance: r.size, start: start, months: months, shift: shift)
        guard a.end == .pass else { return a }
        let b = replay(f, two, balance: r.size, start: a.endDay + 1, months: months, shift: shift, until: DayNo.month(start, adding: months))
        return Run(start: start, end: b.end, endDay: b.endDay, steps: a.steps + b.steps, phase2At: a.steps.count)
    }

    struct Tally: Sendable {
        var pass = 0, dead = 0, open = 0, cut = 0
        /// Forløb, der har haft hele tiden
        var n = 0
        var passDays: Int?, deadDays: Int?
        /// Så mange helt adskilte perioder er der plads til. Nabomåneder deler næsten alle handler.
        var separate = 0
        func share(_ k: Int) -> Double? { n > 0 ? Double(k) / Double(n) : nil }
    }

    /// Kun startmåneder med hele perioden i data tælles med. Ellers ville hurtige tab i de nyeste måneder fylde for meget.
    static func tally(_ runs: [Run], months: Int, last: Int) -> Tally {
        let full = runs.filter { DayNo.month($0.start, adding: months) <= last }
        func middle(_ e: End) -> Int? { let x = full.filter { $0.end == e }.map { $0.endDay - $0.start }.sorted(); return x.isEmpty ? nil : x[(x.count - 1) / 2] }
        func count(_ e: End) -> Int { full.reduce(0) { $0 + ($1.end == e ? 1 : 0) } }
        return Tally(pass: count(.pass), dead: count(.dead), open: count(.open), cut: runs.count - full.count, n: full.count, passDays: middle(.pass), deadDays: middle(.dead),
                     separate: full.isEmpty ? 0 : max(1, (full.count + months - 1) / months))
    }

    // MARK: Alle startmåneder

    struct Setup: Equatable, Sendable {
        var rules = SimRules()
        var balance = 10_000.0
        var fresh = false
        var months = 24
        /// Flyt hver handel, så gennemsnittet passer med kanten uden for træningsdata
        var careful = true
        func shift(_ f: Feed) -> Double { careful ? ModelEdge.mean - f.mean : 0 }
        func run(_ f: Feed, _ start: Int) -> Run {
            fresh ? TimeMachine.challenge(f, rules, start: start, months: months, shift: shift(f)) : TimeMachine.replay(f, rules, balance: balance, start: start, months: months, shift: shift(f))
        }
    }
    struct Board: Sendable { let setup: Setup; let runs: [Run]; let tally: Tally; let other: Tally; let last: Int }

    /// Uden for hovedtråden: cirka 150 startmåneder gange alle handler
    @concurrent static func board(_ f: Feed, _ s: Setup) async -> Board {
        var other = s
        other.fresh.toggle()
        let starts = f.starts, runs = starts.map { s.run(f, $0) }
        return Board(setup: s, runs: runs, tally: tally(runs, months: s.months, last: f.last), other: tally(starts.map { other.run(f, $0) }, months: s.months, last: f.last), last: f.last)
    }

    /// Saldoen dag for dag og faldet fra den hidtidige top, i procent af kontoen. Anden fase begynder forfra.
    struct Mark: Identifiable, Sendable { let id, day: Int; let balance, fall: Double; let phase: Int }
    static func curve(_ run: Run, from balance: Double, size: Double) -> [Mark] {
        var out = [Mark(id: 0, day: run.start, balance: balance, fall: 0, phase: 1)], top = balance, phase = 1
        for (i, s) in run.steps.enumerated() {
            if i == run.phase2At { phase = 2; top = size; out.append(Mark(id: out.count, day: run.steps[i - 1].day, balance: size, fall: 0, phase: 2)) }
            top = max(top, s.balance)
            out.append(Mark(id: out.count, day: s.day, balance: s.balance, fall: (s.balance - top) / size * 100, phase: phase))
        }
        if let l = out.last, run.endDay > l.day { out.append(Mark(id: out.count, day: run.endDay, balance: l.balance, fall: l.fall, phase: l.phase)) }
        return out
    }
}
