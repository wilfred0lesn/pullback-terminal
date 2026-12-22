// Heldmaskinen: tilfældige strategier på rigtige kurser, og hvor flot den bedste ser ud alene ved held. Port af src/lib/luck.ts.
import Foundation

enum Luck {
    /// Så mange dage bruges til at varme reglerne op
    static let warm = 45

    struct Prices: Sendable { let sym: String; let pip: Double; let closes: [Double] }
    /// Parrene med samme dage. Ellers passer ugedagene ikke.
    struct Market: Sendable {
        let prices: [Prices]
        let days: [Int]
        let weekdays: [Int]
        /// Skillelinjen i dage efter opvarmningen: strategierne vælges kun på tiden før den
        var cut: Int { (days.count - Luck.warm) / 2 }
        init?(_ s: ModelSnapshot) {
            guard let d = s.pairs.first?.d else { return nil }
            self.init(prices: s.pairs.filter { $0.d == d }.map { .init(sym: $0.sym, pip: $0.pip, closes: $0.c) }, days: d)
        }
        init?(prices: [Prices], days: [Int]) {
            guard !prices.isEmpty, days.count >= Luck.warm + 60 else { return nil }
            self.prices = prices; self.days = days
            weekdays = days.map(DayNo.weekday)
        }
    }

    struct Strategy: Sendable, Equatable {
        enum Kind: String, Sendable, CaseIterable { case ma, fade, breakout = "break" }
        let id, pair: Int
        let kind: Kind
        let a: Int
        let b: Double
        let inverse: Bool
        /// Ugedage, der handles (bit 0–4)
        let weekdays: Int

        init(_ id: Int, seed: Int, pairs: Int) {
            var u = SeededDice(seed &* 100_003 &+ id &* 7919)
            _ = u.next()
            self.id = id
            kind = Kind.allCases[u.int(0, 2)]
            a = kind == .ma ? u.int(2, 12) : u.int(4, 30)
            b = kind == .ma ? Double(a + u.int(4, 30)) : Double(u.int(8, 22)) / 10
            weekdays = u.next() < 0.5 ? 31 : [30, 15, 14, 28, 7, 27, 23, 29][u.int(0, 7)]
            pair = u.int(0, pairs - 1)
            inverse = u.next() >= 0.5
        }

        func text(_ sym: String) -> String {
            let one = inverse ? "Sell" : "Buy", two = inverse ? "buy" : "sell"
            let rule = switch kind {
            case .ma: "\(one) \(sym) when the \(a)-day average is above the \(Int(b))-day average, otherwise \(two)"
            case .fade: "\(one) \(sym) when the price is \(Fmt.number(b, digits: 1)) deviations below its \(a)-day average, and \(two) when it is as far above"
            case .breakout: "\(one) \(sym) at a new \(a)-day high, and \(two) at a new \(a)-day low"
            }
            let days = ["Mon", "Tue", "Wed", "Thu", "Fri"].enumerated().filter { weekdays & (1 << $0.offset) != 0 }.map(\.element)
            return weekdays == 31 ? rule + "." : "\(rule), only on \(days.joined(separator: ", "))."
        }
    }

    /// Dagligt udbytte i R (1R = to gange parrets typiske dagsudsving) for hver dag efter opvarmningen. Positionen kendes dagen før.
    static func dailyR(_ s: Strategy, _ px: Prices, _ weekdays: [Int]) -> [Double] {
        px.closes.withUnsafeBufferPointer { c in
            let n = c.count
            guard n > warm else { return [] }
            var out = [Double](repeating: 0, count: n - warm), sd = 0.0
            for i in 1..<warm { sd += abs(c[i] / c[i - 1] - 1) }
            let spread = 2 * sd / Double(warm - 1), unit = spread == 0 ? 1 : spread, cost = (PairCost.pips[px.sym] ?? 1.2) * px.pip / c[0] / unit
            func mean(_ end: Int, _ k: Int) -> Double {
                var x = 0.0, j = end - k + 1
                while j <= end { x += c[j]; j += 1 }
                return x / Double(k)
            }
            var pos = 0.0, hold = 0.0
            let long = Int(s.b), flip = s.inverse ? -1.0 : 1.0
            for i in warm..<n {
                let y = i - 1
                switch s.kind {
                case .ma: hold = mean(y, s.a) > mean(y, long) ? 1 : -1
                case .fade:
                    let m = mean(y, s.a)
                    var v = 0.0, j = y - s.a + 1
                    while j <= y { v += (c[j] - m) * (c[j] - m); j += 1 }
                    let dev = (v / Double(s.a)).squareRoot(), z = (c[y] - m) / (dev == 0 ? 1 : dev)
                    hold = z < -s.b ? 1 : z > s.b ? -1 : (z > 0 ? 1.0 : z < 0 ? -1.0 : 0.0) == hold ? 0 : hold
                case .breakout:
                    var hi = -Double.infinity, lo = Double.infinity, j = y - s.a
                    while j < y { hi = max(hi, c[j]); lo = min(lo, c[j]); j += 1 }
                    hold = c[y] > hi ? 1 : c[y] < lo ? -1 : hold
                }
                let want = s.weekdays & (1 << weekdays[i]) != 0 ? hold * flip : 0
                out[i - warm] = want * (c[i] / c[i - 1] - 1) / unit - abs(want - pos) * cost
                pos = want
            }
            return out
        }
    }

    /// t-værdi af det daglige gennemsnit
    static func t(_ x: ArraySlice<Double>) -> Double {
        let n = Double(x.count), m = x.reduce(0, +) / n, v = x.reduce(0) { $0 + ($1 - m) * ($1 - m) }
        return v > 0 ? m / (v / (n - 1)).squareRoot() * n.squareRoot() : 0
    }

    struct Found: Sendable, Identifiable {
        let strategy: Strategy
        /// Valget sker kun på t før skillelinjen
        let t, before, after: Double
        var id: Int { strategy.id }
    }

    static func search(_ m: Market, seed: Int, _ ids: Range<Int>) -> [Found] {
        let cut = m.cut
        return ids.map { id in
            let s = Strategy(id, seed: seed, pairs: m.prices.count), x = dailyR(s, m.prices[s.pair], m.weekdays)
            return Found(strategy: s, t: t(x[..<cut]), before: x[..<cut].reduce(0, +), after: x[cut...].reduce(0, +))
        }
    }
    @concurrent static func searched(_ m: Market, seed: Int, _ ids: Range<Int>) async -> [Found] { search(m, seed: seed, ids) }

    /// Det, skærmen siger om en søgning
    struct Result: Sendable {
        let tried: Int
        let best: Found
        let top: [Found]
        /// Den løbende sum i R for den bedste, med 0 først
        let curve: [Double]
        let cut: Int
        var topBefore: Double { top.reduce(0) { $0 + $1.before } / Double(top.count) }
        var topAfter: Double { top.reduce(0) { $0 + $1.after } / Double(top.count) }
        /// Hvor mange af de ti bedste, der også tjente bagefter
        var topHeld: Int { top.filter { $0.after > 0 }.count }
        /// Hang resultatet før og efter sammen på tværs af alle strategier? 0 = slet ikke.
        let link: Double?
        /// Højst så mange punkter tegnes; de ti bedste er altid med
        let dots: [Found]
        var collapsed: Bool { best.after < best.before / 2 }

        init?(_ all: [Found], _ m: Market) {
            let ranked = all.sorted { $0.t != $1.t ? $0.t > $1.t : $0.id < $1.id }
            guard let first = ranked.first else { return nil }
            tried = all.count; best = first; top = Array(ranked.prefix(10)); cut = m.cut
            var sum = 0.0
            curve = [0] + dailyR(first.strategy, m.prices[first.strategy.pair], m.weekdays).map { sum += $0; return sum }
            link = all.count >= 30 ? Luck.correlation(all.map(\.before), all.map(\.after)) : nil
            dots = top + ranked.dropFirst(10).enumerated().filter { $0.offset % max(1, (all.count + 599) / 600) == 0 }.map(\.element)
        }
    }

    static func correlation(_ x: [Double], _ y: [Double]) -> Double? {
        let n = Double(x.count), a = x.reduce(0, +) / n, b = y.reduce(0, +) / n
        var xy = 0.0, xx = 0.0, yy = 0.0
        for (p, q) in zip(x, y) { xy += (p - a) * (q - b); xx += (p - a) * (p - a); yy += (q - b) * (q - b) }
        return xx > 0 && yy > 0 ? xy / (xx * yy).squareRoot() : nil
    }

    // MARK: Er det held?

    /// Øvre hale af normalfordelingen (Numerical Recipes erfcc, fejl under 1,2e-7 relativt)
    static func upper(_ z: Double) -> Double {
        let x = abs(z) / 2.0.squareRoot(), t = 1 / (1 + 0.5 * x)
        let terms = [-1.26551223, 1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587, -0.82215223, 0.17087277]
        let e = t * exp(-x * x + terms.reversed().reduce(0) { $0 * t + $1 })
        return z >= 0 ? e / 2 : 1 - e / 2
    }
    static func z(for p: Double) -> Double {
        var lo = -8.0, hi = 8.0
        for _ in 0..<80 { let m = (lo + hi) / 2; if upper(m) > p { lo = m } else { hi = m } }
        return (lo + hi) / 2
    }

    enum Verdict: String, Sendable {
        case loss, luck, weak, strong
        var title: String { switch self { case .loss: "Loses money"; case .luck: "Could easily be luck"; case .weak: "Promising, not proven"; case .strong: "Hard to explain by luck" } }
        var text: String {
            switch self {
            case .loss: "The average is zero or negative. The win rate can look good, but the losses are too large compared with the wins."
            case .luck: "A result this good often shows up by itself when this many versions are tried."
            case .weak: "Luck is a less likely explanation, but it is not ruled out. It needs a test on new prices."
            case .strong: "The numbers are strong if they are right, costs are taken off, and the number of tries is honest. Test on new prices anyway."
            }
        }
    }
    struct Check: Sendable {
        /// Gennemsnit og spredning i R
        let mean, sd, t: Double
        /// Chancen for et så godt resultat ved held: ét forsøg, og når den bedste af mange er valgt
        let one, best: Double
        /// Så godt et gennemsnit får den bedste af lige så mange værdiløse strategier typisk
        let luck: Double
        /// Handler, der skal til, før resultatet ville være stærkt nok. nil = kan ikke bevises.
        let need: Double?
        let verdict: Verdict
    }
    /// Vinderprocent 0–1, gevinst og tab i R (positive tal), antal handler og antal forsøg, den er valgt blandt
    static func check(win: Double, gain: Double, loss: Double, trades n: Double, tries: Double) -> Check {
        let mean = win * gain - (1 - win) * loss, sd = (win * (1 - win)).squareRoot() * (gain + loss), t = sd > 0 ? mean / sd * n.squareRoot() : 0, tries = max(1, tries), one = upper(t)
        let best = -expm1(tries * log1p(-min(one, 1 - 1e-12)))
        let luck = z(for: -expm1(log(0.5) / tries)) * sd / n.squareRoot()
        let need = mean > 0 ? pow(z(for: -expm1(log(0.95) / tries)) * sd / mean, 2).rounded(.up) : nil
        return Check(mean: mean, sd: sd, t: t, one: one, best: best, luck: luck, need: need, verdict: mean <= 0 ? .loss : best > 0.2 ? .luck : best > 0.05 ? .weak : .strong)
    }
}
