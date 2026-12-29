// Aktier: Swift-udgaven af src/lib/equity/types.ts og panelerne i src/lib/quant/equity/types.ts.
// Kun beskrivende markedsdata. Intet her er et signal, og intet rører modellen.
import Foundation

enum EqPeriod: String, CaseIterable, Identifiable, Sendable {
    case d1, w1, m1, m3, ytd, y1
    var id: String { rawValue }
    var title: String {
        switch self {
        case .d1: "1D"
        case .w1: "1W"
        case .m1: "1M"
        case .m3: "3M"
        case .ytd: "YTD"
        case .y1: "1Y"
        }
    }
}

/// Afkast i procent (1.25 = +1.25 %). nil = ikke nok historik.
struct EqChange: Decodable, Sendable, Hashable {
    var d1, w1, m1, m3, ytd, y1: Double?
    subscript(_ p: EqPeriod) -> Double? {
        switch p {
        case .d1: d1
        case .w1: w1
        case .m1: m1
        case .m3: m3
        case .ytd: ytd
        case .y1: y1
        }
    }
}

struct EqRow: Decodable, Sendable, Identifiable, Hashable {
    let sym, name, sector, industry, exchange, ccy: String
    let px: Double
    let prevClose: Double?
    let chg: EqChange
    let mcapUsd, pe, divYieldPct, vol, avgVol20, hi52, lo52, rsi14, sma50, sma200: Double?
    /// De seneste 30 lukkekurser, ældste først
    let spark: [Double]
    var id: String { sym }

    private enum K: String, CodingKey { case sym, name, sector, industry, exchange, ccy, px, prevClose, chg, mcapUsd, pe, divYieldPct, vol, avgVol20, hi52, lo52, rsi14, sma50, sma200, spark }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        // Uden symbol og kurs er der intet at vise
        sym = try c.decode(String.self, forKey: .sym)
        px = try c.decode(Double.self, forKey: .px)
        name = c.maybe(.name) ?? sym
        sector = c.text(.sector); industry = c.text(.industry); exchange = c.text(.exchange); ccy = c.text(.ccy)
        prevClose = c.maybe(.prevClose)
        chg = c.maybe(.chg) ?? EqChange()
        mcapUsd = c.maybe(.mcapUsd); pe = c.maybe(.pe); divYieldPct = c.maybe(.divYieldPct); vol = c.maybe(.vol); avgVol20 = c.maybe(.avgVol20)
        hi52 = c.maybe(.hi52); lo52 = c.maybe(.lo52); rsi14 = c.maybe(.rsi14); sma50 = c.maybe(.sma50); sma200 = c.maybe(.sma200)
        spark = c.list(.spark)
    }

    // Samme afledte tal som i src/lib/equity/view.ts
    var relVol: Double? { if let vol, let avgVol20, avgVol20 > 0 { vol / avgVol20 } else { nil } }
    var vsSma200: Double? { if let sma200, sma200 > 0 { (px / sma200 - 1) * 100 } else { nil } }
    var vsSma50: Double? { if let sma50, sma50 > 0 { (px / sma50 - 1) * 100 } else { nil } }
    /// Hvor i årets interval kursen ligger: 0 = lavest, 100 = højest
    var pos52: Double? { if let hi52, let lo52, hi52 > lo52 { (px - lo52) / (hi52 - lo52) * 100 } else { nil } }

    /// Korte beskrivende mærker, højst to. Ikke signaler.
    var tags: [String] {
        var t: [String] = []
        if let p = pos52 { if p >= 98 { t.append("52-week high") } else if p <= 2 { t.append("52-week low") } }
        if let r = rsi14 { if r >= 70 { t.append("RSI high") } else if r <= 30 { t.append("RSI low") } }
        if let v = relVol, v >= 2 { t.append("volume \(Fmt.number(v, digits: 1))×") }
        return Array(t.prefix(2))
    }
}

struct EqSector: Decodable, Sendable, Identifiable, Hashable {
    let sector: String
    let n: Int
    let mcapUsd: Double?
    let chg: EqChange
    var id: String { sector }
    private enum K: String, CodingKey { case sector, n, mcapUsd, chg }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        sector = try c.decode(String.self, forKey: .sector)
        n = c.maybe(.n) ?? 0
        mcapUsd = c.maybe(.mcapUsd)
        chg = c.maybe(.chg) ?? EqChange()
    }
}

struct EqSnapshot: Decodable, Sendable {
    let v: Int
    let asof: Double
    let lastClosed, source: String
    let rows: [EqRow]
    let sectors: [EqSector]
    /// Aktier uden brugbare data lige nu
    let missing: [String]
    private enum K: String, CodingKey { case v, asof, lastClosed, source, rows, sectors, missing }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        v = try c.decode(Int.self, forKey: .v)
        asof = c.maybe(.asof) ?? 0
        lastClosed = c.text(.lastClosed); source = c.text(.source)
        let r = try c.decode(Lossy<EqRow>.self, forKey: .rows)
        rows = r.items
        sectors = c.list(.sectors); missing = c.list(.missing)
    }

    func row(_ sym: String) -> EqRow? { rows.first { $0.sym == sym } }
}

/// Markedets bredde, talt ud fra snapshottets rækker
struct EqBreadth: Equatable, Sendable {
    let up, down, flat: Int
    /// Så mange ligger over deres 200-dages snit, af dem der har et
    let above200, with200: Int
    let median: Double?
    init(_ rows: [EqRow], _ p: EqPeriod) {
        let x = rows.compactMap { $0.chg[p] }.sorted()
        up = x.filter { $0 > 0 }.count; down = x.filter { $0 < 0 }.count; flat = x.count - up - down
        median = x.isEmpty ? nil : x.count % 2 == 1 ? x[x.count / 2] : (x[x.count / 2 - 1] + x[x.count / 2]) / 2
        let v = rows.compactMap(\.vsSma200)
        above200 = v.filter { $0 > 0 }.count; with200 = v.count
    }
    var shareAbove200: Double? { with200 > 0 ? Double(above200) / Double(with200) : nil }
}

enum EqSort: String, CaseIterable, Identifiable, Sendable {
    case change, cap, volume, rsi, trend, range, symbol
    var id: String { rawValue }
    var title: String {
        switch self {
        case .change: "Change"
        case .cap: "Market cap"
        case .volume: "Relative volume"
        case .rsi: "RSI 14"
        case .trend: "Against 200-day average"
        case .range: "Place in 52-week range"
        case .symbol: "Symbol"
        }
    }
    func value(_ r: EqRow, _ p: EqPeriod) -> Double? {
        switch self {
        case .change: r.chg[p]
        case .cap: r.mcapUsd
        case .volume: r.relVol
        case .rsi: r.rsi14
        case .trend: r.vsSma200
        case .range: r.pos52
        case .symbol: nil
        }
    }
    /// Manglende tal sidst, uanset retning
    func sorted(_ rows: [EqRow], _ p: EqPeriod, descending: Bool = true) -> [EqRow] {
        if self == .symbol { return rows.sorted { descending ? $0.sym < $1.sym : $0.sym > $1.sym } }
        return rows.sorted { a, b in
            switch (value(a, p), value(b, p)) {
            case (nil, nil): a.sym < b.sym
            case (nil, _): false
            case (_, nil): true
            case (let x?, let y?): x == y ? a.sym < b.sym : descending ? x > y : x < y
            }
        }
    }
}

struct EqBar: Decodable, Sendable, Hashable, Identifiable {
    let d: String
    let o, h, l, c: Double
    let v: Double?
    var id: String { d }
}

struct EqFavorite: Decodable, Sendable, Hashable, Identifiable {
    let sym: String
    var benchmark: Bool?
    var id: String { sym }
}
struct EqWatchlist: Decodable, Sendable {
    let items: [EqFavorite]
    let structure: AnalysisPanel?
    private enum K: String, CodingKey { case items, structure }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        items = try c.decode(Lossy<EqFavorite>.self, forKey: .items).items
        structure = c.maybe(.structure)
    }
}

// MARK: Analysepaneler

struct EqAnalysis: Decodable, Sendable {
    let sym, asof: String
    let n: Int
    let panels: [AnalysisPanel]
    private enum K: String, CodingKey { case sym, asof, n, analyses }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        sym = c.text(.sym); asof = c.text(.asof); n = c.maybe(.n) ?? 0
        panels = try c.decode(Lossy<AnalysisPanel>.self, forKey: .analyses).items
    }
}

struct AnalysisPanel: Decodable, Sendable, Identifiable {
    let id, title, status: String
    let note: String?
    let views: [AnalysisView]
    var ok: Bool { status == "ok" }
    private enum K: String, CodingKey { case id, title, status, note, views }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        title = c.maybe(.title) ?? id
        status = c.text(.status)
        note = c.maybe(.note)
        views = c.list(.views)
    }
}

struct StatRow: Decodable, Sendable {
    let label: String
    /// Et tal eller en færdig tekst
    let number: Double?
    let text: String?
    let unit: String
    let digits: Int
    let hint: String?
    let ci: [Double]?
    let warn: Bool
    private enum K: String, CodingKey { case label, value, unit, digits, hint, ci, tone }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        label = try c.decode(String.self, forKey: .label)
        number = c.maybe(.value); text = c.maybe(.value); unit = c.text(.unit); digits = max(0, min(6, c.maybe(.digits) ?? 2)); hint = c.maybe(.hint)
        ci = c.maybe(.ci, [Double].self).flatMap { $0.count == 2 ? $0 : nil }
        warn = c.text(.tone) == "amber"
    }

    private var suffix: String { unit == "dage" ? " days" : unit == "x" ? "×" : unit }
    var shown: String { text ?? number.map { Fmt.number($0, digits: digits) + suffix } ?? Fmt.missing }
    var range: String? { ci.map { "\(Fmt.number($0[0], digits: digits)) to \(Fmt.number($0[1], digits: digits))\(suffix)" } }
}

enum AnalysisView: Decodable, Sendable {
    struct Series: Decodable, Sendable { let name: String; let v: [Double?]; let color: String? }
    struct Ref: Decodable, Sendable { let y: Double; let label: String }
    struct Bin: Decodable, Sendable { let x0, x1, n: Double; let ref: Double? }
    struct Fit: Decodable, Sendable { let slope, intercept: Double }

    case stats([StatRow])
    case line(d: [String], series: [Series], unit: String, refs: [Ref])
    case bands(d: [String], mid: [Double?], lo: [Double?], hi: [Double?], unit: String)
    case hist([Bin], unit: String)
    case scatter(x: [Double], y: [Double], xLabel: String, yLabel: String, fit: Fit?)
    case matrix(labels: [String], m: [[Double]])

    private enum K: String, CodingKey { case kind, rows, d, series, unit, refLines, mid, lo, hi, bins, x, y, xLabel, yLabel, fit, labels, m }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        switch try c.decode(String.self, forKey: .kind) {
        case "stats": self = .stats(c.list(.rows))
        case "line": self = .line(d: try c.decode([String].self, forKey: .d), series: c.list(.series), unit: c.text(.unit), refs: c.list(.refLines))
        case "bands":
            self = .bands(d: try c.decode([String].self, forKey: .d), mid: try c.decode([Double?].self, forKey: .mid), lo: try c.decode([Double?].self, forKey: .lo), hi: try c.decode([Double?].self, forKey: .hi), unit: c.text(.unit))
        case "hist": self = .hist(c.list(.bins), unit: c.text(.unit))
        case "scatter":
            self = .scatter(x: try c.decode([Double].self, forKey: .x), y: try c.decode([Double].self, forKey: .y), xLabel: c.text(.xLabel), yLabel: c.text(.yLabel), fit: c.maybe(.fit))
        case "matrix": self = .matrix(labels: try c.decode([String].self, forKey: .labels), m: try c.decode([[Double]].self, forKey: .m))
        // En ny slags visning springes over af listen, den ligger i
        case let k: throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: "Ukendt visning \(k)")
        }
    }

    /// Aksen er enten datoer eller et antal dage frem, "+5d" eller "2d". nil = datoer.
    static func steps(_ d: [String]) -> [Double]? {
        let x = d.compactMap { $0.hasSuffix("d") ? Double($0.dropLast().drop { $0 == "+" }) : nil }
        return !d.isEmpty && x.count == d.count ? x : nil
    }
}
