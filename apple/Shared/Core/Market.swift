// Terminalens øjebliksbillede (GET /api/snapshot), som simulatorerne regner på: kurserne og modellens egne handler.
// Kun de felter, der bruges, læses. Et par eller en handel, der ikke kan læses, springes over og tælles.
import Foundation

/// Dage som hele tal siden 1. januar 1970, så datoer kan sammenlignes og lægges sammen uden kalender og tidszone
enum DayNo {
    static func parse(_ s: String) -> Int? {
        let p = s.utf8.split(separator: UInt8(ascii: "-"), omittingEmptySubsequences: false)
        guard s.utf8.count == 10, p.count == 3, let y = Int(String(p[0]) ?? ""), let m = Int(String(p[1]) ?? ""), let d = Int(String(p[2]) ?? ""), (1...12).contains(m), (1...31).contains(d) else { return nil }
        let n = make(y, m, d)
        // 31. april findes ikke
        return parts(n) == (y, m, d) ? n : nil
    }
    static func make(_ y: Int, _ m: Int, _ d: Int) -> Int {
        let y = m <= 2 ? y - 1 : y, era = (y >= 0 ? y : y - 399) / 400, yoe = y - era * 400
        let doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1
        return era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
    }
    static func parts(_ n: Int) -> (y: Int, m: Int, d: Int) {
        let z = n + 719_468, era = (z >= 0 ? z : z - 146_096) / 146_097, doe = z - era * 146_097
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365, doy = doe - (365 * yoe + yoe / 4 - yoe / 100), mp = (5 * doy + 2) / 153
        let m = mp < 10 ? mp + 3 : mp - 9
        return (yoe + era * 400 + (m <= 2 ? 1 : 0), m, doy - (153 * mp + 2) / 5 + 1)
    }
    static func iso(_ n: Int) -> String {
        let p = parts(n)
        return "\(p.y)-\(p.m < 10 ? "0" : "")\(p.m)-\(p.d < 10 ? "0" : "")\(p.d)"
    }
    /// Den første i måneden, `months` måneder senere
    static func month(_ n: Int, adding months: Int = 0) -> Int {
        let p = parts(n), t = p.y * 12 + p.m - 1 + months
        return make(t / 12, t % 12 + 1, 1)
    }
    /// 0 = mandag, 6 = søndag
    static func weekday(_ n: Int) -> Int { ((n + 3) % 7 + 7) % 7 }
    static func date(_ n: Int) -> Date { Date(timeIntervalSince1970: Double(n) * 86_400) }
    private static let names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    /// "13 Nov 2026"
    static func text(_ n: Int) -> String { let p = parts(n); return "\(p.d) \(names[p.m - 1]) \(p.y)" }
    /// "Nov 2026"
    static func monthText(_ n: Int) -> String { let p = parts(n); return "\(names[p.m - 1]) \(p.y)" }
}

/// Samme tilfældige tal som webterminalens rng(seed), bit for bit
struct SeededDice {
    private var a: UInt32
    init(_ seed: Int) { a = UInt32(truncatingIfNeeded: seed) }
    mutating func next() -> Double {
        a &+= 0x6d2b_79f5
        var t = (a ^ (a >> 15)) &* (a | 1)
        t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
        return Double(t ^ (t >> 14)) / 4_294_967_296
    }
    /// Helt tal fra lo til og med hi
    mutating func int(_ lo: Int, _ hi: Int) -> Int { lo + Int((next() * Double(hi - lo + 1)).rounded(.down)) }
    mutating func shuffled<T>(_ xs: [T]) -> [T] {
        var a = xs
        for i in stride(from: a.count - 1, to: 0, by: -1) { a.swapAt(i, int(0, i)) }
        return a
    }
}

struct ModelSnapshot: Decodable, Sendable {
    struct Pair: Decodable, Sendable {
        let sym: String
        let pip: Double, stopDistNext: Double, usdPerUnit: Double
        let digits: Int
        let d: [Int]
        let o, h, l, c: [Double]
        let m10, z: [Double?]
        /// [bar, retning] for hvert signal i vinduet
        let marks: [[Int]]
        /// Gennemsnittet, modellen går ud på. Tomt fra en server, der ikke sender det.
        let exitMean: [Double?]
        /// Lukker dagen på den gode side af denne kurs, går modellen ud
        let exitTrig: Double?
        /// Dagen i gang
        let live: Live?
        /// Trendscoren −1 til +1: `regime` ved den seneste lukning (vælger gruppen i dag), `score` ved næste lukning
        let regime: Double?, score: Double?
        /// Køb lukker under `longTrig`, og salg lukker over `shortTrig`, hvis trenden tillader det. Prisen er grænsen ved næste lukning.
        let longTrig: Double?, shortTrig: Double?
        /// En dags normale udsving i pris
        let atr: Double?
        /// Modellens signal på den lukkede dag og dens position nu: 1, −1 eller 0
        let sig: Int?, pos: Int?
        /// Modellens egen åbne handel, når `pos` ikke er 0
        let entryPx: Double?, stop: Double?

        struct Live: Decodable, Sendable { let day: String; let o, h, l, c: Double; let z: Double? }

        private enum Key: String, CodingKey { case sym, pip, digits, stopDistNext, usdPerUnit, chart, exitTrig, live, regime, score, longTrig, shortTrig, atr, sig, pos, entryPx, stop }
        private struct Chart: Decodable { let d: [String]; let o, h, l, c: [Double]; let m10, z: [Double?]; let m5: [Double?]?; let mk: [[Int]] }
        init(from decoder: Decoder) throws {
            let k = try decoder.container(keyedBy: Key.self), x = try k.decode(Chart.self, forKey: .chart)
            sym = try k.decode(String.self, forKey: .sym)
            pip = try k.decode(Double.self, forKey: .pip)
            digits = k.maybe(.digits) ?? 5
            stopDistNext = k.maybe(.stopDistNext) ?? 0
            usdPerUnit = k.maybe(.usdPerUnit) ?? 0
            d = x.d.compactMap(DayNo.parse)
            (o, h, l, c, m10, z) = (x.o, x.h, x.l, x.c, x.m10, x.z)
            let n = d.count
            guard sym.utf8.count == 6, pip > 0, x.d.count == n, [o.count, h.count, l.count, c.count, m10.count, z.count].allSatisfy({ $0 == n }), zip(d, d.dropFirst()).allSatisfy({ $0 < $1 }) else {
                throw DecodingError.dataCorruptedError(forKey: .chart, in: k, debugDescription: "chart")
            }
            exitMean = x.m5.flatMap { $0.count == n ? $0 : nil } ?? []
            exitTrig = k.maybe(.exitTrig)
            live = k.maybe(.live)
            regime = k.maybe(.regime)
            score = k.maybe(.score)
            longTrig = k.maybe(.longTrig)
            shortTrig = k.maybe(.shortTrig)
            atr = k.maybe(.atr)
            sig = k.maybe(.sig)
            pos = k.maybe(.pos)
            entryPx = k.maybe(.entryPx)
            stop = k.maybe(.stop)
            marks = x.mk.filter { $0.count == 2 && (0..<n).contains($0[0]) }
        }
    }

    enum Exit: Int, Sendable { case mean, time, stop }

    struct Trade: Decodable, Sendable {
        let pair, side: Int
        let signal, entry, exit: Int
        let entryPx, exitPx, r: Double
        let reason: Exit
        let days: Int
        init(from decoder: Decoder) throws {
            var k = try decoder.unkeyedContainer()
            func day() throws -> Int {
                guard let n = DayNo.parse(try k.decode(String.self)) else { throw DecodingError.dataCorruptedError(in: k, debugDescription: "day") }
                return n
            }
            pair = try k.decode(Int.self); side = try k.decode(Int.self)
            signal = try day(); entry = try day(); exit = try day()
            entryPx = try k.decode(Double.self); exitPx = try k.decode(Double.self); r = try k.decode(Double.self)
            guard let why = Exit(rawValue: try k.decode(Int.self)), abs(side) == 1, pair >= 0 else { throw DecodingError.dataCorruptedError(in: k, debugDescription: "trade") }
            reason = why
            days = try k.decode(Int.self)
        }
    }

    let asOf: Double?
    let lastClosed: Int
    let source: String
    let stopAtr: Double
    /// Så langt fra gennemsnittet, i ATR, skal kursen være for at give et signal
    let zIn: Double?
    let pairs: [Pair]
    let names: [String]
    let trades: [Trade]
    /// Så stor skal trendscoren være, før der er en trend
    let regimeThr: Double?
    /// Parrenes samvariation over 60 dage
    let corr: Correlation?
    /// Valutaernes styrke: den gennemsnitlige trendscore, stærkeste først
    let strength: [Strength]
    /// Par og handler, der ikke kunne læses
    let unread: Int

    struct Correlation: Decodable, Sendable { let syms: [String]; let m: [[Double?]] }
    struct Strength: Decodable, Sendable { let ccy: String; let v: Double }

    private enum Key: String, CodingKey { case asof, lastClosed, source, params, syms, model, corr, strength }
    private enum ModelKey: String, CodingKey { case syms, trades }
    private struct Params: Decodable { let stopAtr: Double; let zIn: Double?; let regimeThr: Double? }
    init(from decoder: Decoder) throws {
        let k = try decoder.container(keyedBy: Key.self), m = try k.nestedContainer(keyedBy: ModelKey.self, forKey: .model)
        guard let last = DayNo.parse(try k.decode(String.self, forKey: .lastClosed)) else { throw DecodingError.dataCorruptedError(forKey: .lastClosed, in: k, debugDescription: "day") }
        asOf = k.maybe(.asof)
        lastClosed = last
        source = k.text(.source)
        let params = try k.decode(Params.self, forKey: .params)
        stopAtr = params.stopAtr
        zIn = params.zIn
        regimeThr = params.regimeThr
        let c: Correlation? = k.maybe(.corr)
        corr = c.flatMap { c in c.m.count == c.syms.count && c.m.allSatisfy { $0.count == c.syms.count } ? c : nil }
        let v: Lossy<Strength>? = k.maybe(.strength)
        strength = (v?.items ?? []).sorted { $0.v > $1.v }
        let p = try k.decode(Lossy<Pair>.self, forKey: .syms), t = try m.decode(Lossy<Trade>.self, forKey: .trades), names = try m.decode([String].self, forKey: .syms)
        pairs = p.items
        self.names = names
        trades = t.items.filter { $0.pair < names.count }
        unread = p.skipped + t.skipped + t.items.count - trades.count
    }

    func name(_ t: Trade) -> String { names[t.pair] }
    func pair(_ sym: String) -> Pair? { pairs.first { $0.sym == sym } }

    /// Som trendOf på nettet: scoren skal være større end grænsen. nil, når serveren ikke har sendt den.
    func trend(_ score: Double?) -> Int? {
        guard let score, let regimeThr else { return nil }
        return abs(score) <= regimeThr ? 0 : score > 0 ? 1 : -1
    }
}

/// Et par mod sin signalgrænse, som markRow på nettet. Trenden i dag vælger gruppen, og trenden ved næste lukning vælger grænsen.
struct PairMark: Identifiable, Sendable {
    let pair: ModelSnapshot.Pair
    let trend: Int?, next: Int?
    /// Afstanden til gennemsnittet lige nu, i ATR
    let z: Double?
    /// Grænsen, som næste lukning skal forbi. nil uden trend, og når modellen allerede har en position eller et signal.
    let limit: Double?
    /// Fra kursen til grænsen. Negativ, når kursen er forbi den.
    let pips: Double?
    var id: String { pair.sym }
    var price: Double { pair.live?.c ?? pair.c.last ?? 0 }
    var flat: Bool { (pair.sig ?? 0) == 0 && (pair.pos ?? 0) == 0 }

    init(_ p: ModelSnapshot.Pair, _ snap: ModelSnapshot) {
        pair = p
        trend = snap.trend(p.regime)
        next = snap.trend(p.score)
        z = p.live?.z ?? p.z.last ?? nil
        let free = (p.sig ?? 0) == 0 && (p.pos ?? 0) == 0, side = next ?? 0
        limit = free && side != 0 ? (side > 0 ? p.longTrig : p.shortTrig) : nil
        let now = p.live?.c ?? p.c.last
        pips = limit.flatMap { l in now.map { ($0 - l) * Double(side) / p.pip } }
    }

    /// Grænsen på den side, trenden ved næste lukning tillader, også når modellen allerede er inde
    var side: Double? { next == 1 ? pair.longTrig : next == -1 ? pair.shortTrig : nil }

    /// Grænsen, kursen er tættest på: trendens side, og uden en trend den side, kursen ligger på. Som limitOf på nettet.
    var closest: Double? { side ?? ((pair.z.last ?? nil) ?? 0 < 0 ? pair.longTrig : pair.shortTrig) }

    /// Tættest på et signal først, målt i ATR, så store og små par kan sammenlignes
    var nearness: Double {
        if (pair.sig ?? 0) != 0 { return 0 }
        if let pips, let atr = pair.atr, atr > 0 { return max(0, pips * pair.pip / atr) }
        return next == 0 ? 50 + abs(z ?? 0) : 90
    }

    static func all(_ snap: ModelSnapshot) -> [PairMark] { snap.pairs.map { PairMark($0, snap) } }
    /// Det flade par, der er tættest på et signal, som trenden tillader
    static func nearest(_ snap: ModelSnapshot) -> PairMark? { all(snap).filter { $0.pips != nil }.min { $0.nearness < $1.nearness } }
}

/// Omkostning pr. side i pips, som COST_PIPS i src/lib/config.ts. Kun til de to maskiners regnestykker.
enum PairCost {
    static let pips: [String: Double] = ["EURUSD": 0.6, "USDJPY": 0.6, "GBPUSD": 0.8, "AUDUSD": 0.8, "USDCAD": 0.8, "USDCHF": 0.8, "NZDUSD": 0.8, "EURJPY": 0.9, "EURGBP": 0.9, "GBPJPY": 1.2, "EURCHF": 1.0, "EURAUD": 1.2, "EURCAD": 1.2, "AUDJPY": 1.0,
                                         "CADJPY": 1.2, "GBPCHF": 1.4, "GBPAUD": 1.6, "AUDNZD": 1.4, "CHFJPY": 1.4, "NZDJPY": 1.2]
}

/// Modellens låste kant uden for træningsdata: OOS_EDGE i src/lib/dashboard-calc.ts. Dashboardet sender samme tal med hver konto.
enum ModelEdge {
    static let mean = 0.03855823309836932, lo = -0.04256821878432355, hi = 0.11968468498106219, n = 294
}
