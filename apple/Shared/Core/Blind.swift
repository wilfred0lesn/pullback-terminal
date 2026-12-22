// Blindtesten: modellens egne signaler uden navn, dato og kurs. Port af src/lib/blind.ts.
// Et kort bygges kun af barerne til og med signaldagen; det, der skete bagefter, ligger for sig i `after`.
// To måder: ét signal ad gangen med svaret med det samme, eller en runde, hvor hvert signal kommer to gange, den ene på hovedet.
import Foundation
import Observation

enum Blind {
    /// Dagsbars på et kort, inkl. signaldagen
    static let lookback = 60
    /// Signaler i én runde (giver dobbelt så mange kort)
    static let round = 6
    static let minRound = 3
    /// Signaler, før dommen udtaler sig, og nej'er, før de kan vurderes i R
    static let minSetups = 12, minVetos = 30
    /// Signaler i en gruppe, før dens gennemsnit må vises
    static let minGroup = 10

    /// I ATR fra lukkekursen på signaldagen (0 = lukkekursen)
    struct Bar: Equatable, Sendable {
        let o, h, l, c: Double
        func flipped(_ f: Double) -> Bar { f < 0 ? Bar(o: -o, h: -l, l: -h, c: -c) : self }
    }
    struct Question: Equatable, Sendable { let side: Int; let bars: [Bar]; let mean: [Double?]; let stop: Double }
    struct Outcome: Equatable, Sendable {
        /// Barerne efter signalet til og med exit
        let after: [Bar]
        let exit: Double
        /// Modellens R efter omkostninger
        let r: Double
        let reason: ModelSnapshot.Exit
        let days, end: Int
        var why: String {
            let d = "\(days) day\(days == 1 ? "" : "s")"
            return switch reason { case .stop: "stopped out after \(d)"; case .mean: "closed at the average after \(d)"; case .time: "closed on time after \(d)" }
        }
    }
    struct Setup: Identifiable, Equatable, Sendable {
        let id, sym: String
        let day: Int
        let q: Question
        /// nil = dagens signal: udfaldet findes ikke endnu
        let out: Outcome?
    }

    /// Som Math.round i JavaScript, to decimaler
    private static func r2(_ x: Double) -> Double { (x * 100 + 0.5).rounded(.down) / 100 + 0 }

    /// Kortet, som det så ud ved close på bar `i`. Læser intet efter `i`.
    static func question(_ s: ModelSnapshot.Pair, at i: Int, side: Int, stopAtr: Double) -> Question? {
        guard i >= lookback - 1, let mean = s.m10[i], let z = s.z[i], z != 0 else { return nil }
        // z = (close − snit) / ATR, så ATR kan regnes tilbage uden at kende resten af serien
        let atr = (s.c[i] - mean) / z
        guard atr > 0 else { return nil }
        func rel(_ p: Double) -> Double { r2((p - s.c[i]) / atr) }
        let days = (i - lookback + 1)...i
        return Question(side: side, bars: days.map { Bar(o: rel(s.o[$0]), h: rel(s.h[$0]), l: rel(s.l[$0]), c: rel(s.c[$0])) }, mean: days.map { s.m10[$0].map(rel) }, stop: -Double(side) * stopAtr)
    }

    /// Alle lukkede signaler i vinduet plus dagens. Åbne modelhandler springes over: de har intet udfald endnu.
    static func setups(_ snap: ModelSnapshot) -> [Setup] {
        let trades = Dictionary(snap.trades.map { (key(snap.name($0), $0.signal), $0) }) { $1 }
        var out: [Setup] = []
        for s in snap.pairs {
            for m in s.marks where abs(m[1]) == 1 {
                let i = m[0], id = key(s.sym, s.d[i]), t = trades[id]
                guard t != nil || (i == s.d.count - 1 && s.d[i] == snap.lastClosed), let q = question(s, at: i, side: m[1], stopAtr: snap.stopAtr) else { continue }
                var res: Outcome?
                if let t {
                    guard let x = s.d.firstIndex(of: t.exit), x > i, let mean = s.m10[i], let z = s.z[i] else { continue }
                    let atr = (s.c[i] - mean) / z
                    func rel(_ p: Double) -> Double { r2((p - s.c[i]) / atr) }
                    var after = (i + 1...x).map { Bar(o: rel(s.o[$0]), h: rel(s.h[$0]), l: rel(s.l[$0]), c: rel(s.c[$0])) }
                    // Uden stop lukkes handlen på åbningen, så resten af den dag hører ikke med
                    if t.reason != .stop { let o = rel(s.o[x]); after[after.count - 1] = Bar(o: o, h: o, l: o, c: o) }
                    res = Outcome(after: after, exit: rel(t.exitPx), r: t.r, reason: t.reason, days: t.days, end: t.exit)
                }
                out.append(Setup(id: id, sym: s.sym, day: s.d[i], q: q, out: res))
            }
        }
        return out.sorted { $0.day != $1.day ? $0.day < $1.day : $0.sym < $1.sym }
    }
    /// "EURUSD|2026-11-13", som på nettet
    static func key(_ sym: String, _ day: Int) -> String { "\(sym)|\(DayNo.iso(day))" }
    static func signalDay(_ id: String) -> Int? { id.split(separator: "|").last.flatMap { DayNo.parse(String($0)) } }

    // MARK: Runden

    struct Card: Codable, Equatable, Sendable { let id: String; let mirror: Bool }
    /// `t`: starttid i ms; skiller runderne ad i testen
    struct Round: Codable, Equatable, Sendable {
        let t: Double
        var deck: [Card]
        var taken: [Bool]
        var done: Bool { taken.count >= deck.count }
    }

    /// Tilfældige usete signaler (aldrig valgt efter udfald) og ét af dagens. Første halvdel viser hvert signal én gang,
    /// anden halvdel den modsatte udgave med mindst tre kort imellem.
    static func deck(_ setups: [Setup], seen: Set<String>, seed: Int, size: Int = round) -> [Card] {
        var u = SeededDice(seed)
        let fresh = u.shuffled(setups.filter { !seen.contains($0.id) })
        var picked = Array(fresh.filter { $0.out == nil }.prefix(1))
        // Signaler fra samme uge ligner hinanden på tværs af par: hold afstand, så længe der er nok
        for strict in [true, false] {
            for s in fresh where picked.count < size && s.out != nil && !picked.contains(where: { $0.id == s.id }) && (!strict || picked.allSatisfy { abs($0.day - s.day) >= 5 }) { picked.append(s) }
        }
        guard picked.count >= minRound else { return [] }
        let first = u.shuffled(picked.map(\.id)), flip = Set(u.shuffled(first).prefix(first.count / 2))
        var second = first
        for _ in 0..<50 {
            let s = u.shuffled(first)
            if s.enumerated().allSatisfy({ first.count + $0.offset - first.firstIndex(of: $0.element)! > min(3, first.count - 1) }) { second = s; break }
        }
        return first.map { Card(id: $0, mirror: flip.contains($0)) } + second.map { Card(id: $0, mirror: !flip.contains($0)) }
    }

    /// Hvor mange signaler den næste runde får. 0 = ikke nok usete.
    static func roundSize(_ setups: [Setup], seen: Set<String>, size: Int = round) -> Int {
        let fresh = setups.filter { !seen.contains($0.id) }, n = min(size, fresh.filter { $0.out != nil }.count + (fresh.contains { $0.out == nil } ? 1 : 0))
        return n < minRound ? 0 : n
    }

    /// En gemt runde mod de signaler, der findes nu. Er et signal forsvundet, går begge dets kort ud af en halv runde.
    static func restore(_ r: Round, _ setups: [Setup]) -> Round? {
        guard r.t.isFinite, r.taken.count <= r.deck.count else { return nil }
        let sides = Dictionary(grouping: r.deck, by: \.id)
        guard sides.values.allSatisfy({ $0.count == 2 && $0[0].mirror != $0[1].mirror }) else { return nil }
        let known = Set(setups.map(\.id)), keep = r.deck.map { known.contains($0.id) }
        if keep.allSatisfy({ $0 }) { return r.deck.count >= 2 * minRound ? r : nil }
        let next = Round(t: r.t, deck: zip(r.deck, keep).filter(\.1).map(\.0), taken: zip(r.taken, keep).filter(\.1).map(\.0))
        return r.done || next.deck.count < 2 * minRound || next.done ? nil : next
    }

    /// Ét signal besvaret i begge udgaver. true = tag handlen.
    struct Answer: Codable, Equatable, Identifiable, Sendable {
        let id: String
        let side: Int
        let real, mirror: Bool
        var r: Double?
        /// Exitdag, når handlen er lukket
        var end: Int?
        /// Besvaret, før udfaldet fandtes
        let live: Bool
        let t: Double
    }
    static func answers(_ r: Round, _ setups: [Setup]) -> [Answer] {
        let by = Dictionary(setups.map { ($0.id, $0) }) { $1 }
        return r.deck.enumerated().compactMap { i, c in
            guard !c.mirror, let s = by[c.id], let j = r.deck.firstIndex(where: { $0.id == c.id && $0.mirror }), r.taken.indices.contains(i), r.taken.indices.contains(j) else { return nil }
            return Answer(id: c.id, side: s.q.side, real: r.taken[i], mirror: r.taken[j], r: s.out?.r, end: s.out?.end, live: s.out == nil, t: r.t)
        }
    }

    /// Ét signal, svaret og udfaldet med det samme
    struct Pick: Codable, Equatable, Identifiable, Sendable {
        let id: String
        let side: Int
        let flipped, took: Bool
        var r: Double?
        var end: Int?
        let live: Bool
        let t: Double
    }

    // MARK: Regning

    /// Ca. 95 %-interval; nil ved under 10 signaler eller under 5 perioder uden overlap
    struct Group: Equatable, Sendable {
        let n: Int
        let mean: Double
        let ci: ClosedRange<Double>?
        var enough: Bool { n >= minGroup }
        /// Kun farve, når hele intervallet ligger på den ene side af nul
        var sign: Int { ci.map { $0.lowerBound > 0 ? 1 : $0.upperBound < 0 ? -1 : 0 } ?? 0 }
    }
    private static let t975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086]

    /// Handler, der er åbne samtidig, vinder og taber sammen på tværs af par. De samles i én klump, og intervallet regnes på klumperne.
    static func group(_ xs: [(start: Int, r: Double, end: Int)]) -> Group {
        let n = xs.count, mean = n > 0 ? xs.reduce(0) { $0 + $1.r } / Double(n) : .nan
        var sums: [Double] = [], until = Int.min
        for x in xs.sorted(by: { $0.start < $1.start }) {
            if x.start > until { sums.append(0) }
            sums[sums.count - 1] += x.r - mean
            until = max(until, x.end)
        }
        let g = Double(sums.count)
        guard n >= minGroup, sums.count >= 5 else { return Group(n: n, mean: mean, ci: nil) }
        let q = t975.indices.contains(sums.count - 2) ? t975[sums.count - 2] : 1.96 + 2.5 / (g - 1), half = q * (g / (g - 1) * sums.reduce(0) { $0 + $1 * $1 }).squareRoot() / Double(n)
        return Group(n: n, mean: mean, ci: (mean - half)...(mean + half))
    }

    /// Én rundes tabel: tag på begge, tag på købskortet, tag på salgskortet, antal signaler
    struct Stratum: Equatable, Sendable { var both = 0, buy = 0, sell = 0, n = 0 }

    /// Fishers eksakte test, ensidet og samlet over runder: chancen for mindst så mange dobbelte ja'er, hvis de to svar intet har med hinanden at gøre
    static func agreeP(_ strata: [Stratum]) -> Double {
        func lf(_ n: Int) -> Double { lgamma(Double(n) + 1) }
        func lc(_ a: Int, _ b: Int) -> Double { lf(a) - lf(b) - lf(a - b) }
        var dist = [1.0], seen = 0
        for s in strata {
            seen += s.both
            var next = [Double](repeating: 0, count: dist.count + min(s.buy, s.sell))
            for k in max(0, s.buy + s.sell - s.n)...max(0, min(s.buy, s.sell)) {
                let p = exp(lc(s.buy, k) + lc(s.n - s.buy, s.sell - k) - lc(s.n, s.sell))
                for (j, q) in dist.enumerated() { next[j + k] += p * q }
            }
            dist = next
        }
        return min(1, dist.dropFirst(seen).reduce(0, +))
    }

    /// Tosidet fortegnstest på de signaler, hvor kun den ene retning fik ja
    static func leanP(_ a: Int, _ b: Int) -> Double {
        let n = a + b
        var term = pow(0.5, Double(n)), p = 0.0
        for k in 0...min(a, b) { p += term; term = term * Double(n - k) / Double(k + 1) }
        return min(1, 2 * p)
    }

    enum Verdict: String, Sendable {
        case early, same, guess, steady, saved, cost
        var title: String {
            switch self { case .early: "Too early"; case .same: "No choice made"; case .guess: "Could be guessing"; case .steady: "Consistent, not proven"; case .saved: "Your skips hit losers"; case .cost: "Your skips hit winners" }
        }
        var text: String {
            switch self {
            case .early: "The verdict needs at least \(minSetups) signals. Take another round before you use the numbers."
            case .same: "You gave the same answer on every card, so your skips cannot be measured. Only skip when you would do it on the account."
            case .guess: "Your two answers on the same chart are not clearly related. If you cannot write down the reason for a skip, it is a guess."
            case .steady: "You see the same thing in the chart, also upside down. It is not shown that your skips save money. That needs at least \(minVetos) skips and a range entirely on one side of zero."
            case .saved: "The signals you skipped lost on average, and the whole range is below zero. This is measured on old prices and can be luck. It is not a reason to go against the model."
            case .cost: "The signals you skipped won on average, and the whole range is above zero. The look of the chart has been a poor reason to skip."
            }
        }
    }

    struct Score: Sendable {
        let n, clash: Int
        /// Modsigelser, man ville vente ved gæt med samme andel ja'er
        let clashByChance, p: Double
        let buyYes, sellYes: Int
        /// Er forskellen på køb og salg for stor til at være tilfældig?
        let lean: Bool
        let yes, no: Group
        let live, liveClosed: Int
        let verdict: Verdict
    }

    static func score(_ a: [Answer]) -> Score {
        func count(_ f: (Answer) -> Bool) -> Int { a.reduce(0) { $0 + (f($1) ? 1 : 0) } }
        func buy(_ x: Answer) -> Bool { x.side > 0 ? x.real : x.mirror }
        func sell(_ x: Answer) -> Bool { x.side > 0 ? x.mirror : x.real }
        var strata: [Stratum] = [], at: [Double: Int] = [:]
        for x in a {
            let i = at[x.t] ?? strata.count
            if i == strata.count { strata.append(Stratum()); at[x.t] = i }
            strata[i].both += buy(x) && sell(x) ? 1 : 0; strata[i].buy += buy(x) ? 1 : 0; strata[i].sell += sell(x) ? 1 : 0; strata[i].n += 1
        }
        let n = a.count, b = count(buy), s = count(sell), p = agreeP(strata)
        // I R tæller kun det rigtige kort: det er den beslutning, man ville have taget den dag
        func closed(_ yes: Bool) -> Group { group(a.compactMap { x in x.real == yes ? signalDay(x.id).flatMap { d in x.r.flatMap { r in x.end.map { (d, r, $0) } } } : nil }) }
        let yes = closed(true), no = closed(false)
        let verdict: Verdict = n < minSetups ? .early : b + s == 0 || b + s == 2 * n ? .same : p > 0.05 ? .guess : no.n >= minVetos && no.sign < 0 ? .saved : no.n >= minVetos && no.sign > 0 ? .cost : .steady
        return Score(n: n, clash: count { $0.real != $0.mirror }, clashByChance: strata.reduce(0) { $0 + Double($1.buy * ($1.n - $1.sell) + $1.sell * ($1.n - $1.buy)) / Double($1.n) }, p: p, buyYes: b, sellYes: s,
                     lean: leanP(count { buy($0) && !sell($0) }, count { sell($0) && !buy($0) }) < 0.02, yes: yes, no: no, live: count(\.live), liveClosed: count { $0.live && $0.r != nil }, verdict: verdict)
    }

    /// Dine valg mod at tage hvert signal, som modellen gør. Kun signaler med et udfald tæller i R.
    struct Tally: Sendable {
        let n, taken, open: Int
        /// Summen af R for dem, du tog, og for alle
        let mine, model: Double
        let yes, no, all: Group
        /// Løbende sum efter hvert svar: dig og modellen
        let path: [(mine: Double, model: Double)]
        var edge: Double { mine - model }
    }
    static func tally(_ picks: [Pick]) -> Tally {
        let closed = picks.compactMap { p in signalDay(p.id).flatMap { d in p.r.flatMap { r in p.end.map { (took: p.took, x: (start: d, r: r, end: $0)) } } } }
        var mine = 0.0, model = 0.0, path = [(mine: 0.0, model: 0.0)]
        for c in closed { model += c.x.r; if c.took { mine += c.x.r }; path.append((mine, model)) }
        return Tally(n: picks.count, taken: picks.filter(\.took).count, open: picks.count - closed.count, mine: mine, model: model, yes: group(closed.filter(\.took).map(\.x)), no: group(closed.filter { !$0.took }.map(\.x)), all: group(closed.map(\.x)), path: path)
    }
}

/// Brugerens svar. Kun på denne enhed; de sendes aldrig nogen steder hen. De bliver ved log ud (der er intet om kontoen i dem) og slettes på skærmen.
@MainActor @Observable final class BlindBook {
    private(set) var answers: [Blind.Answer] = []
    private(set) var picks: [Blind.Pick] = []
    private(set) var round: Blind.Round?
    @ObservationIgnored private let defaults: UserDefaults?
    private static let answersKey = "blind.svar", picksKey = "blind.valg", roundKey = "blind.runde"

    init(defaults: UserDefaults?) {
        self.defaults = defaults
        func read<T: Decodable>(_ key: String) -> T? { defaults?.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
        answers = Self.unique(read(Self.answersKey) ?? [])
        picks = Self.unique(read(Self.picksKey) ?? [])
        round = read(Self.roundKey)
    }

    /// Et signal, der er set på den ene måde, er ikke længere blindt på den anden
    var seen: Set<String> { Set(answers.map(\.id)).union(picks.map(\.id)).union(round.map { $0.deck.map(\.id) } ?? []) }

    /// Runden, hvis dens signaler stadig er i data
    func round(in setups: [Blind.Setup]) -> Blind.Round? { round.flatMap { Blind.restore($0, setups) } }

    func start(_ setups: [Blind.Setup], now: Date = Date()) {
        let t = (now.timeIntervalSince1970 * 1000).rounded(), deck = Blind.deck(setups, seen: Set(answers.map(\.id)).union(picks.map(\.id)), seed: Int(t))
        round = deck.isEmpty ? nil : Blind.Round(t: t, deck: deck, taken: [])
        save(round, Self.roundKey)
    }
    func answer(_ yes: Bool, _ setups: [Blind.Setup]) {
        guard var r = round(in: setups), !r.done else { return }
        r.taken.append(yes)
        round = r
        save(round, Self.roundKey)
        if r.done { answers = Self.unique(answers + Blind.answers(r, setups)); save(answers, Self.answersKey) }
    }
    func pick(_ s: Blind.Setup, took: Bool, flipped: Bool, now: Date = Date()) {
        guard !picks.contains(where: { $0.id == s.id }) else { return }
        picks.append(.init(id: s.id, side: s.q.side, flipped: flipped, took: took, r: s.out?.r, end: s.out?.end, live: s.out == nil, t: (now.timeIntervalSince1970 * 1000).rounded()))
        save(picks, Self.picksKey)
    }

    /// Svar på dagens signal får deres R, når modellen har lukket handlen
    func settle(_ snap: ModelSnapshot) {
        guard answers.contains(where: { $0.r == nil }) || picks.contains(where: { $0.r == nil }) else { return }
        let t = Dictionary(snap.trades.map { (Blind.key(snap.name($0), $0.signal), $0) }) { $1 }
        let a = answers.map { x in var x = x; if x.r == nil, let y = t[x.id] { x.r = y.r; x.end = y.exit }; return x }
        let p = picks.map { x in var x = x; if x.r == nil, let y = t[x.id] { x.r = y.r; x.end = y.exit }; return x }
        if a != answers { answers = a; save(a, Self.answersKey) }
        if p != picks { picks = p; save(p, Self.picksKey) }
    }

    func forgetAnswers() { answers = []; round = nil; [Self.answersKey, Self.roundKey].forEach { defaults?.removeObject(forKey: $0) } }
    func forgetPicks() { picks = []; defaults?.removeObject(forKey: Self.picksKey) }

    private func save<T: Encodable>(_ v: T?, _ key: String) {
        guard let v, let d = try? JSONEncoder().encode(v) else { defaults?.removeObject(forKey: key); return }
        defaults?.set(d, forKey: key)
    }
    private static func unique<T: Identifiable>(_ xs: [T]) -> [T] {
        var at: [T.ID: Int] = [:], out: [T] = []
        for x in xs { if let i = at[x.id] { out[i] = x } else { at[x.id] = out.count; out.append(x) } }
        return out
    }
}
