// Lab: kandidaterne i skyggedrift (GET /api/lab), den rullende Sharpe pr. strøm (GET /api/lab/surface) og regningen bag visningen.
// Port af src/lib/lab/types.ts, src/components/lab/logic.ts og surfaceData.ts. Status og begrundelse kommer altid fra serveren og regnes aldrig her.
import Foundation

struct LabCandidate: Decodable, Sendable, Identifiable {
    enum Status: String, Decodable, Sendable {
        case testing = "skygge", approved = "godkendt", rejected = "afvist"
        var title: String { switch self { case .testing: "In test"; case .approved: "Approved"; case .rejected: "Rejected" } }
        fileprivate var order: Int { switch self { case .testing: 0; case .approved: 1; case .rejected: 2 } }
    }
    enum Metric: String, Decodable, Sendable { case paired, standalone }
    enum Unit: String, Decodable, Sendable { case r = "R", month = "pct_month" }
    /// Walds sekventielle test i kandidatens egen enhed
    struct Sprt: Decodable, Sendable {
        let mu0, mu1, sigma, alpha, beta: Double
        var valid: Bool { sigma > 0 && mu0 != mu1 && (0..<1).contains(alpha) && alpha > 0 && (0..<1).contains(beta) && beta > 0 }
        /// Under `lower` accepteres μ0, over `upper` accepteres μ1
        var bounds: (lower: Double, upper: Double) { (log(beta / (1 - alpha)), log((1 - beta) / alpha)) }
        fileprivate var slope: Double { (mu1 - mu0) / (sigma * sigma) }
        /// Walds tilnærmelse af antal observationer til en afgørelse, hvis μ0 eller μ1 er sand
        var expected: (h0: Double, h1: Double) {
            let b = bounds, mid = (mu0 + mu1) / 2
            return ((alpha * b.upper + (1 - alpha) * b.lower) / (slope * (mu0 - mid)), ((1 - beta) * b.upper + beta * b.lower) / (slope * (mu1 - mid)))
        }
    }
    struct Rule: Decodable, Sendable { let minPairs, minChanged: Double?; let threshold, maxLooks: Double; let sprt: Sprt? }
    struct Progress: Decodable, Sendable { let n: Double; let nChanged: Double?; let looksUsed, nextLookAt: Double; let perYear, llr, lastLookN: Double? }
    struct Estimate: Decodable, Sendable {
        let mean, se, t: Double
        let ci: [Double]?
        /// Uden observationer er 0 ikke et resultat
        var known: Bool { se > 0 }
    }
    struct Point: Decodable, Sendable { let date: String; let cumMean, t: Double }

    let id, change, origin, sealedUtc, sealHash: String
    let metric: Metric
    let unit: Unit
    let rule: Rule
    let progress: Progress
    let est: Estimate
    let status: Status
    let reason: String
    let history: [Point]

    private enum Key: String, CodingKey { case id, change, origin, sealedUtc, sealHash, metric, unit, rule, progress, est, status, reason, history }
    init(from d: Decoder) throws {
        let k = try d.container(keyedBy: Key.self)
        id = try k.decode(String.self, forKey: .id)
        change = k.text(.change); origin = k.text(.origin); sealedUtc = k.text(.sealedUtc); sealHash = k.text(.sealHash); reason = k.text(.reason)
        // Det, der afgør, hvad tallene betyder, må ikke gættes. Mangler det, springes kandidaten over og tælles.
        metric = try k.decode(Metric.self, forKey: .metric)
        unit = try k.decode(Unit.self, forKey: .unit)
        rule = try k.decode(Rule.self, forKey: .rule)
        progress = try k.decode(Progress.self, forKey: .progress)
        est = try k.decode(Estimate.self, forKey: .est)
        status = try k.decode(Status.self, forKey: .status)
        history = k.list(.history)
        guard !id.isEmpty, rule.sprt?.valid != false else { throw DecodingError.dataCorruptedError(forKey: .rule, in: k, debugDescription: "rule") }
    }

    /// Hvad én observation hedder
    func word(_ n: Double) -> String { (unit == .month ? "month" : metric == .paired ? "pair" : "trade") + (n.rounded() == 1 ? "" : "s") }
    var perYear: Double? { progress.perYear.flatMap { $0 > 0 ? $0 : nil } ?? (unit == .month ? 12 : nil) }
    /// "+0.021 R", "+0.55% a month"
    func value(_ x: Double) -> String {
        let s = Fmt.number(x, digits: unit == .r ? 3 : 2)
        return (x > 0 && !s.allSatisfy { "0.".contains($0) } ? "+" : "") + s + (unit == .r ? " R" : "% a month")
    }
    /// Log-LR nu: serverens præcise tal, ellers regnet af n og gennemsnittet
    var llr: (value: Double, exact: Bool)? {
        guard let s = rule.sprt else { return nil }
        if let x = progress.llr { return (x, true) }
        return (progress.n * s.slope * (est.mean - (s.mu0 + s.mu1) / 2), false)
    }
    /// Log-LR efter hver observation, men kun når der er ét punkt pr. observation. Ellers kan stien ikke regnes ærligt.
    /// Serverens historik begynder ved den anden: én observation har ingen spredning.
    var llrPath: [Double]? {
        let skipped = Int(progress.n) - history.count
        guard let s = rule.sprt, history.count > 1, (0...1).contains(skipped) else { return nil }
        return history.enumerated().map { Double($0.offset + 1 + skipped) * s.slope * ($0.element.cumMean - (s.mu0 + s.mu1) / 2) }
    }
    /// Observationer til næste beslutning. SPRT kan afgøres når som helst, så der bruges det længste gennemsnit.
    var needed: Double { rule.sprt.map { max($0.expected.h0, $0.expected.h1) } ?? progress.nextLookAt }
    var share: Double { needed > 0 ? min(1, max(0, progress.n / needed)) : 0 }
    /// "about 2.2 years"
    var wait: String? {
        guard status == .testing else { return nil }
        return Lab.duration(max(0, needed - progress.n), perYear)
    }

    /// Hvor langt der er til en afgørelse, i ord
    var waitText: String {
        let n = Int(progress.n), w = word(progress.n)
        if status != .testing { return n == 0 ? "Decided at registration, before there was any new data." : "Decided after \(n) \(w). The numbers here do not change that." }
        if let s = rule.sprt {
            let e = s.expected, long = max(e.h0, e.h1)
            return "The test can end after any new \(word(1)), but a decision typically takes about \(Fmt.number(long, digits: 0)) \(word(long)) from the start\(Lab.duration(long, perYear).map { " (\($0))" } ?? ""). So far: \(n). That is an average; it can be shorter or much longer."
        }
        let left = max(0, progress.nextLookAt - progress.n)
        var out = left > 0 ? "Next decision at \(Int(progress.nextLookAt)) \(word(progress.nextLookAt)): \(Int(left)) to go\(Lab.duration(left, perYear).map { " (\($0))" } ?? "")." : "The next decision point is reached. The status changes at the server's next run."
        if let need = rule.minChanged, let have = progress.nChanged, have < need { out += " It also needs at least \(Int(need)) changed exits (now \(Int(have)))." }
        return out + " Looks used: \(Int(progress.looksUsed)) of \(Int(rule.maxLooks))."
    }

    /// Strømmen bag kandidaten på overfladen: R4-T15 → T15, og X1 er en ændring af C1 selv
    var stream: String? { id.hasPrefix("R4-T") ? String(id.dropFirst(3)) : id == "X1" || id.hasPrefix("X1-") ? "T01" : nil }
}

struct LabStatus: Decodable, Sendable {
    let asOf: String?
    /// I test først, derefter godkendte og afviste
    let candidates: [LabCandidate]
    /// Poster, der ikke kunne læses her eller på serveren
    let unread: Int

    private enum Key: String, CodingKey { case asOf, candidates, bad }
    init(from d: Decoder) throws {
        let k = try d.container(keyedBy: Key.self), list = try k.decode(Lossy<LabCandidate>.self, forKey: .candidates)
        asOf = k.maybe(.asOf)
        candidates = list.items.enumerated().sorted { ($0.element.status.order, $0.offset) < ($1.element.status.order, $1.offset) }.map(\.element)
        unread = list.skipped + (k.maybe(.bad, Int.self) ?? 0)
    }
    func count(_ s: LabCandidate.Status) -> Int { candidates.filter { $0.status == s }.count }
}

struct LabSurface: Decodable, Sendable {
    struct Stream: Decodable, Sendable, Identifiable, Equatable { let id, family, label: String }
    let asOf: String?
    /// "2026-11"
    let months: [String]
    /// Sorteret efter familie, C1 først
    let streams: [Stream]
    /// rows[i][j]: strøm i's rullende 12-måneders Sharpe i måned j
    let rows: [[Double?]]
    let unread: Int

    private enum Key: String, CodingKey { case asOf, months, streams, sharpe12, bad }
    private struct Maybe<T: Decodable & Sendable>: Decodable, Sendable { let value: T?; init(from d: Decoder) throws { value = try? T(from: d) } }
    init(from d: Decoder) throws {
        let k = try d.container(keyedBy: Key.self), all = try k.decode([String].self, forKey: .months)
        let s = try k.decode([Maybe<Stream>].self, forKey: .streams), r = try k.decode([Maybe<[Double?]>].self, forKey: .sharpe12)
        // Kolonnerne giver kun mening, når månederne stiger, og hver strøm har sin egen række
        guard s.count == r.count, all.allSatisfy({ DayNo.parse($0 + "-01") != nil }), zip(all, all.dropFirst()).allSatisfy({ $0 < $1 }) else {
            throw DecodingError.dataCorruptedError(forKey: .sharpe12, in: k, debugDescription: "surface")
        }
        var seen = Set<String>(), good: [(Stream, [Double?])] = []
        for (a, b) in zip(s, r) { if let a = a.value, let b = b.value, b.count == all.count, seen.insert(a.id).inserted { good.append((a, b)) } }
        let sorted = good.enumerated().sorted { ($0.element.0.family, $0.offset) < ($1.element.0.family, $1.offset) }.map(\.element)
        asOf = k.maybe(.asOf)
        months = all
        streams = sorted.map(\.0)
        rows = sorted.map(\.1)
        unread = max(k.maybe(.bad, Int.self) ?? 0, s.count - good.count)
    }

    var isEmpty: Bool { months.isEmpty || streams.isEmpty }
    /// Rækken med C1: kontrollen "C1 som i dag", ellers C1 med lag
    var c1: Int? { ["CTRL", "C1", "T01"].lazy.compactMap { id in streams.firstIndex { $0.id == id } }.first }
    func row(_ id: String?) -> Int? { id.flatMap { id in streams.firstIndex { $0.id == id } } }
    static func day(_ month: String) -> Date { DayNo.parse(month + "-01").map(DayNo.date) ?? .distantPast }
    /// Andelen af måneder over nul og gennemsnittet for én strøm
    func summary(_ i: Int) -> (last: Double?, positive: Double?, mean: Double?) {
        let v = rows[i].compactMap { $0 }
        return (rows[i].last ?? nil, v.isEmpty ? nil : Double(v.filter { $0 > 0 }.count) / Double(v.count), v.isEmpty ? nil : v.reduce(0, +) / Double(v.count))
    }
}

enum Lab {
    static let families = ["F0": "C1", "F1": "Time-series momentum", "F2": "Carry", "F3": "Carry + trend", "F4": "Cross-section momentum", "F5": "Volatility scaled", "F6": "Ensembles", "F7": "Own ideas"]

    /// De forseglede tal fra C1's egen fremadrettede test (src/lib/quant/forward/monitor.ts)
    enum Monitor {
        static let sigma = 0.70972, alpha = 0.1, beta = 0.1, edge = 0.03856, perYear = 27.0
        static let seal = "697a8edad708171f5602d1e47e04bf141d0fad83071e4a994cd57ce90da33f44"
    }

    /// År til en SPRT-afgørelse, hvis `edge` er den sande kant pr. handel
    static func years(edge: Double, perYear: Double) -> Double {
        guard edge > 0, perYear > 0 else { return .infinity }
        return LabCandidate.Sprt(mu0: 0, mu1: edge, sigma: Monitor.sigma, alpha: Monitor.alpha, beta: Monitor.beta).expected.h1 / perYear
    }
    /// "6.6", "41", "1,800"
    static func yearsText(_ y: Double) -> String { y.isFinite ? Fmt.number(y, digits: y < 9.95 ? 1 : 0) : Fmt.missing }

    static func duration(_ observations: Double, _ perYear: Double?) -> String? {
        guard let perYear, perYear > 0, observations >= 0 else { return nil }
        let y = observations / perYear
        if y < 1 { let m = max(1, Int((y * 12).rounded())); return "about \(m) month\(m == 1 ? "" : "s")" }
        return "about \(yearsText(y)) years"
    }
}
