// Opdigtede tal til Lab og simulatorerne. Kurserne er tilfældige, og handlerne findes med en enkel udgave af modellens regler på netop de kurser,
// så blindtestens kort, tidsmaskinens konti og heldmaskinens strategier hænger sammen. Bygges som serverens JSON og læses med de rigtige afkodere.
import Foundation

extension DemoDesk {
    // MARK: Modellen

    /// Startkurserne er opdigtede. Rækkefølgen er terminalens egen.
    private static let pairs: [(sym: String, px: Double, usd: Double)] = [
        ("EURUSD", 1.12, 1), ("GBPUSD", 1.30, 1), ("USDJPY", 121, 0.0067), ("AUDUSD", 0.72, 1), ("USDCAD", 1.31, 0.73), ("USDCHF", 0.95, 1.12), ("NZDUSD", 0.66, 1), ("EURJPY", 138, 0.0067), ("GBPJPY", 156, 0.0067), ("EURGBP", 0.86, 1.27),
        ("EURCHF", 1.06, 1.12), ("EURAUD", 1.55, 0.66), ("EURCAD", 1.46, 0.73), ("GBPCHF", 1.23, 1.12), ("GBPAUD", 1.80, 0.66), ("AUDNZD", 1.09, 0.6), ("AUDJPY", 87, 0.0067), ("CADJPY", 92, 0.0067), ("CHFJPY", 128, 0.0067), ("NZDJPY", 80, 0.0067),
    ]

    /// De par, demoen har en handel eller et signal på, ender ved den samme kurs og i den trend, som dér.
    /// `z` er afstanden `back` dage før den sidste lukning, og `then` er lukkekurserne efter den.
    private static let ends: [String: (px: Double, score: Double, z: Double, back: Int, then: [Double])] = [
        "EURUSD": (1.085, 0.71, -1.68, 0, []), "GBPUSD": (1.2715, -0.52, 1.31, 0, []), "USDJPY": (154.31, -0.64, 1.72, 2, [154.22, 154.05]),
    ]
    /// Så stor er trendscoren 1: 4 % på 90 dage. Så er grænsen på 0,30 den samme, som demoens handler bruger.
    private static let fullTrend = 0.04, thr = 0.3, zIn = 1.5

    /// Den samme dag giver de samme tal, så de regnes kun én gang
    private final class Cache: @unchecked Sendable {
        private let lock = NSLock()
        private var kept: (day: Int, value: ModelSnapshot)?
        func get(_ day: Int, _ make: () -> ModelSnapshot) -> ModelSnapshot {
            lock.withLock {
                if let kept, kept.day == day { return kept.value }
                let v = make()
                kept = (day, v)
                return v
            }
        }
    }
    private static let cache = Cache()

    static func model(now: Date) -> ModelSnapshot {
        var last = (DayNo.parse(Fmt.isoDay(now)) ?? 0) - 1
        while DayNo.weekday(last) > 4 { last -= 1 }
        return cache.get(last) { build(last, now: now) }
    }

    private static func build(_ last: Int, now: Date) -> ModelSnapshot {
        let days = (DayNo.make(2014, 6, 2)...last).filter { DayNo.weekday($0) < 5 }, iso = days.map(DayNo.iso), window = 260, n = days.count
        // Hver valuta har sin egen bevægelse, så parrene følges ad på en måde, der giver mening
        let moves = Dictionary(uniqueKeysWithValues: Set(pairs.flatMap { [$0.sym.prefix(3), $0.sym.suffix(3)] }.map(String.init)).map { ccy -> (String, [Double]) in
            var d = Dice("eccy-\(ccy)")
            return (ccy, (0..<n).map { _ in d.bell() })
        })
        var returns: [[Double]] = [], scores: [(sym: String, v: Double)] = []
        var syms: [[String: Any]] = [], trades: [(exit: Int, row: [Any])] = []
        for (p, spec) in pairs.enumerated() {
            let jpy = spec.sym.hasSuffix("JPY"), digits = jpy ? 3 : 5, unit = jpy ? 1000.0 : 100_000
            func px(_ x: Double) -> Double { (x * unit).rounded() / unit }
            let base = moves[String(spec.sym.prefix(3))] ?? [], quote = moves[String(spec.sym.suffix(3))] ?? [], end = ends[spec.sym]
            var dice = Dice("fx-\(spec.sym)"), o = [Double](), h = [Double](), l = [Double](), c = [Double](), x = spec.px, drift = 0.0, pull = 0.0
            for i in 0..<n {
                if i % 90 == 0 { drift = (dice.next() - 0.5) * 0.0011 }
                let open = x
                x *= exp(drift + 0.0048 * (0.6 * (base[i] - quote[i]) + 0.53 * dice.bell()) + pull)
                // Holder kursen inde omkring sit udgangspunkt over årene
                x *= 1 - 0.002 * log(x / spec.px)
                o.append(px(open)); c.append(px(x))
                h.append(px(max(open, x) * (1 + 0.0016 * dice.next()))); l.append(px(min(open, x) * (1 - 0.0016 * dice.next())))
                // En svag tendens til at vende efter et stort udsving
                pull = i > 0 ? -0.05 * log(c[i] / c[i - 1]) : 0
            }
            func mean(_ i: Int, _ k: Int) -> Double { c[(i - k + 1)...i].reduce(0, +) / Double(k) }
            func range(_ i: Int) -> Double { ((i - 19)...i).reduce(0) { $0 + max(h[$1], c[$1 - 1]) - min(l[$1], c[$1 - 1]) } / 20 }
            if let end {
                // Kursen drejes, til den har flyttet sig så meget på 90 dage, som trenden siger, og de sidste fem dage bøjes, til afstanden passer
                let i = n - 1 - end.back, from = n - 91
                func bend(_ j: Int, _ open: Double, _ close: Double) { o[j] *= open; c[j] *= close; h[j] = max(h[j] * close, o[j], c[j]); l[j] = min(l[j] * close, o[j], c[j]) }
                for _ in 0..<8 {
                    let turn = log((1 + end.score * fullTrend) / (c[i] / c[from]))
                    for j in (from + 1)..<n { bend(j, exp(turn * Double(j - from - 1) / 90), exp(turn * Double(j - from) / 90)) }
                    let miss = (end.z * range(i) - (c[i] - mean(i, 10))) / 0.7 / c[i]
                    for k in 1...5 { bend(i - 5 + k, 1 + miss * Double(k - 1) / 5, 1 + miss * Double(k) / 5) }
                }
                let k = end.px / c[i]
                for j in 0..<n { o[j] = px(o[j] * k); h[j] = px(h[j] * k); l[j] = px(l[j] * k); c[j] = px(c[j] * k) }
                for (j, p) in end.then.enumerated() {
                    let t = i + 1 + j
                    o[t] = c[t - 1]; c[t] = p; h[t] = px(max(o[t], p) * 1.0008); l[t] = px(min(o[t], p) * 0.9992)
                }
            }
            var m10 = [Double?](repeating: nil, count: n), z = m10, atr = [Double](repeating: 0, count: n), marks: [[Int]] = [], busy = -1, sig = 0, pos = 0, own: (entry: Double, stop: Double)?
            func regime(_ i: Int) -> Double { max(-1, min(1, (c[i] / c[i - 90] - 1) / fullTrend)) }
            for i in 20..<n {
                atr[i] = range(i)
                let m = px(mean(i, 10))
                m10[i] = m
                z[i] = ((c[i] - m) / atr[i] * 1000).rounded() / 1000
                guard i > 120, let score = z[i] else { continue }
                let trend = regime(i), side = trend > thr && score < -zIn ? 1 : trend < -thr && score > zIn ? -1 : 0
                guard side != 0, i > busy else { continue }
                if i == n - 1 { sig = side }
                if i >= n - window { marks.append([i - (n - window), side]) }
                // Fyldes på næste åbning. Åbne handler har intet udfald endnu.
                busy = n
                guard i + 1 < n else { continue }
                pos = side
                let s = Double(side), entry = o[i + 1], risk = 2 * atr[i], stop = entry - s * risk
                own = (entry, px(stop))
                for k in (i + 1)..<n {
                    let hit = s > 0 ? l[k] <= stop : h[k] >= stop, back = s * (c[k] - mean(k, 7)) > 0, late = k - i >= 10
                    if hit || ((back || late) && k + 1 < n) {
                        let out = hit ? k : k + 1, price = hit ? px(stop) : o[k + 1], r = s * (price - entry) / risk - 0.035
                        trades.append((days[out], [p, side, iso[i], iso[i + 1], iso[out], entry, price, r4(r), hit ? 2 : back ? 0 : 1, out - i - 1]))
                        busy = out - 1
                        pos = 0
                        break
                    }
                }
            }
            let w = (n - window)..<n, today = regime(n - 1), nine = c[(n - 9)...].reduce(0, +) / 10
            // Den lukkekurs, der selv trækker snittet med og ender præcis på grænsen
            func trigger(_ side: Double) -> Double { px((nine - side * zIn * atr[n - 1]) / 0.9) }
            returns.append((n - 60..<n).map { log(c[$0] / c[$0 - 1]) })
            scores.append((spec.sym, today))
            func nn(_ a: [Double?]) -> [Any] { a[w].map { $0 as Any? ?? NSNull() } }
            let chart: [String: Any] = ["d": Array(iso[w]), "o": Array(o[w]), "h": Array(h[w]), "l": Array(l[w]), "c": Array(c[w]), "m10": nn(m10), "m5": Array(w).map { px(mean($0, 7)) }, "z": nn(z), "mk": marks]
            syms.append(["sym": spec.sym, "pip": jpy ? 0.01 : 0.0001, "digits": digits, "stopDistNext": 2 * atr[n - 1], "usdPerUnit": spec.usd, "exitTrig": px(mean(n - 1, 6)),
                         "regime": r4(regime(n - 2)), "score": r4(today), "atr": atr[n - 1], "sig": sig, "pos": pos, "entryPx": pos == 0 ? NSNull() : own?.entry as Any? ?? NSNull(), "stop": pos == 0 ? NSNull() : own?.stop as Any? ?? NSNull(), "longTrig": trigger(1), "shortTrig": trigger(-1), "chart": chart])
        }
        trades.sort { $0.exit < $1.exit }
        return decode(["v": 7, "asof": now.timeIntervalSince1970 * 1000, "lastClosed": iso[n - 1], "source": "Demo", "params": ["stopAtr": 2, "zIn": zIn, "regimeThr": thr], "syms": syms,
                       "corr": ["syms": pairs.map(\.sym), "m": matrix(returns)] as [String: Any], "strength": strength(scores), "model": ["syms": pairs.map(\.sym), "trades": trades.map(\.row)] as [String: Any]])
    }

    private static func matrix(_ x: [[Double]]) -> [[Double]] {
        let z = x.map { r -> [Double] in
            let m = r.reduce(0, +) / Double(r.count), sd = sqrt(r.reduce(0) { $0 + ($1 - m) * ($1 - m) })
            return r.map { ($0 - m) / max(sd, 1e-12) }
        }
        return z.map { a in z.map { b in r2(zip(a, b).reduce(0) { $0 + $1.0 * $1.1 }) } }
    }

    /// Gennemsnittet af trendscoren i de par, valutaen er med i, som på serveren
    private static func strength(_ scores: [(sym: String, v: Double)]) -> [[String: Any]] {
        var by: [String: [Double]] = [:]
        for s in scores { by[String(s.sym.prefix(3)), default: []].append(s.v); by[String(s.sym.suffix(3)), default: []].append(-s.v) }
        return by.map { (ccy: $0.key, v: ($0.value.reduce(0, +) / Double($0.value.count) * 1000).rounded() / 1000) }.sorted { ($0.v, $0.ccy) > ($1.v, $1.ccy) }.map { ["ccy": $0.ccy, "v": $0.v] }
    }

    // MARK: Lab

    static func noLab() -> LabStatus { decode(["ok": true, "asOf": NSNull(), "candidates": [Any]()]) }
    static func noSurface() -> LabSurface { decode(["ok": true, "asOf": NSNull(), "months": [Any](), "streams": [Any](), "sharpe12": [Any]()]) }

    /// Fire kandidater i hver sin tilstand. Gennemsnit, SE, t og historik er regnet på de samme opdigtede observationer.
    static func lab(now: Date) -> LabStatus {
        let last = DayNo.parse(Fmt.isoDay(now)) ?? 0
        func candidate(_ id: String, _ change: String, _ origin: String, paired: Bool, month: Bool, n: Int, mean want: Double, sd: Double, rule: [String: Any], used: Int, next: Int, perYear: Double, status: String, _ reason: (Double, Double) -> String) -> [String: Any] {
            var d = Dice("lab-\(id)")
            let raw = (0..<n).map { _ in sd * d.bell() }, off = n > 0 ? want - raw.reduce(0, +) / Double(n) : 0, x = raw.map { $0 + off }, gap = Int(365 / perYear)
            var history: [[String: Any]] = [], mean = 0.0, se = 0.0
            for k in stride(from: 2, through: n, by: 1) {
                let v = x[..<k]
                mean = v.reduce(0, +) / Double(k)
                se = sqrt(v.reduce(0) { $0 + ($1 - mean) * ($1 - mean) } / Double(k - 1) / Double(k))
                history.append(["date": DayNo.iso(last - (n - k) * gap - 2), "cumMean": mean, "t": mean / se])
            }
            let t = se > 0 ? mean / se : 0
            var progress: [String: Any] = ["n": n, "looksUsed": used, "nextLookAt": next, "perYear": perYear]
            if paired { progress["nChanged"] = n / 2 }
            return ["id": id, "change": change, "origin": origin, "sealedUtc": "\(DayNo.iso(last - max(1, n) * gap - 4))T23:30:00Z", "sealHash": "demo-not-a-real-seal", "metric": paired ? "paired" : "standalone", "unit": month ? "pct_month" : "R",
                    "rule": rule, "progress": progress, "est": ["mean": mean, "se": se, "t": t, "ci": [mean - 1.96 * se, mean + 1.96 * se]] as [String: Any], "status": status, "reason": reason(mean, t), "history": history]
        }
        let looks: [String: Any] = ["minPairs": 60, "minChanged": 30, "threshold": 1.645, "maxLooks": 5]
        return decode(["ok": true, "asOf": DayNo.iso(last - 1), "candidates": [
            candidate("X1-exit-sma9", "Exit at the 9-day average instead of the 7-day. Everything else as C1.", "Demo: made-up numbers.", paired: true, month: false, n: 74, mean: 0.024, sd: 0.21, rule: looks, used: 1, next: 90, perYear: 27, status: "skygge") {
                "First look at n = 60 was positive, but t is below the limit of 1.645 (now \(Fmt.number($1))). Keep collecting without changes. Mean \(Fmt.number($0, digits: 3)) R."
            },
            candidate("R4-T21", "Equal-risk 50/50 of C1 and volatility-scaled 12-month trend.", "Demo: made-up numbers.", paired: false, month: true, n: 27, mean: 0.55, sd: 2.4, rule: ["threshold": 1.645, "maxLooks": 1000, "sprt": ["mu0": 0, "mu1": 0.6, "sigma": 2.49, "alpha": 0.1, "beta": 0.1]], used: 27, next: 28, perYear: 12, status: "skygge") { _, _ in
                "The log-likelihood ratio is between the two limits, so it is too early to say."
            },
            candidate("R4-T15", "C1 with a monthly volatility weight on each trade. Same entries as C1.", "Demo: made-up numbers.", paired: true, month: false, n: 0, mean: 0, sd: 1, rule: looks, used: 0, next: 60, perYear: 48, status: "skygge") { _, _ in "No new trades yet. Waiting for the first look at 60 pairs." },
            candidate("X2-stop-175", "Stop at 1.75 ATR instead of 2. Everything else as C1.", "Demo: made-up numbers.", paired: true, month: false, n: 60, mean: -0.021, sd: 0.33, rule: looks, used: 1, next: 60, perYear: 27, status: "afvist") { m, _ in
                "Rejected at the first look (n = 60): the average difference is \(Fmt.number(m, digits: 3)) R, below zero."
            },
        ]])
    }

    static func surface(now: Date) -> LabSurface {
        let end = DayNo.month(DayNo.parse(Fmt.isoDay(now)) ?? 0, adding: -1), first = DayNo.make(2014, 1, 1), parts = DayNo.parts(end), total = (parts.y - 2014) * 12 + parts.m
        let months = (0..<total).map { String(DayNo.iso(DayNo.month(first, adding: $0)).prefix(7)) }, shown = 12..<total
        let streams = Round4.rows.map { (id: $0.id, family: $0.family, label: $0.label, level: $0.sharpe) } + [(id: "CTRL", family: "F0", label: "C1 as traded today", level: Round4.control.sharpe)]
        // Strømme i samme familie følges ad
        var common: [String: [Double]] = [:]
        let rows = streams.map { s -> [Any] in
            var f = Dice("family-\(s.family)"), d = Dice("stream-\(s.id)")
            let shared = common[s.family] ?? months.map { _ in f.bell() }
            common[s.family] = shared
            let x = shared.map { s.level / sqrt(12) + 0.8 * $0 + 0.6 * d.bell() }
            return shown.map { i in
                let w = x[(i - 11)...i], m = w.reduce(0, +) / 12, sd = sqrt(w.reduce(0) { $0 + ($1 - m) * ($1 - m) } / 11)
                return r2(m / sd * sqrt(12))
            }
        }
        return decode(["ok": true, "asOf": Fmt.isoDay(now), "months": Array(months[shown]), "streams": streams.map { ["id": $0.id, "family": $0.family, "label": $0.label] }, "sharpe12": rows])
    }
}
