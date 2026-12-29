// Tegningens regnestykker uden SwiftUI, så de kan prøves af. Samme regler som webstedets src/lib/drawing.
import CoreGraphics
import Foundation

enum Draw {
    static func clamp(_ v: Double, _ a: Double = 0, _ b: Double = 1) -> Double { max(a, min(b, v)) }
    static func mix(_ a: CGFloat, _ b: CGFloat, _ t: Double) -> CGFloat { a + (b - a) * CGFloat(t) }
    /// Hvor langt en del af bevægelsen er nået, når den ligger mellem `a` og `b` af det hele
    static func part(_ p: Double, _ a: Double, _ b: Double) -> Double { clamp((p - a) / (b - a)) }
    static func out(_ t: Double) -> Double { 1 - pow(1 - clamp(t), 3) }
    static func both(_ t: Double) -> Double { let t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2 }

    /// Færrest decimaler, der skriver trinnet præcist
    static func digits(_ step: Double, max top: Int) -> Int {
        for d in 0..<max(0, top) { let x = step * pow(10, Double(d)); if abs(x - x.rounded()) < 1e-6 * Swift.max(1, x) { return d } }
        return top
    }
    /// Hverdage efter `a` til og med `b`
    static func weekdays(_ a: Int, _ b: Int) -> Int { b > a ? (a + 1...b).reduce(0) { $0 + (DayNo.weekday($1) < 5 ? 1 : 0) } : 0 }
    /// "28 Dec"
    static func day(_ n: Int) -> String { DayNo.text(n).split(separator: " ").prefix(2).joined(separator: " ") }

    /// "+0.35 R"
    static func r(_ x: Double) -> String { (x > 0 ? "+" : "") + Fmt.number(x) + " R" }
    static func pips(_ d: Double, _ pip: Double) -> String { Fmt.number(abs(d) / pip, digits: 1) }
}

/// Det, tegningen skal vide ud over kurserne. Alt er serverens tal. Mangler noget, står det tomt og bliver ikke tegnet.
struct TradeFacts: Equatable, Sendable {
    /// En konto i snittet: hvad den kan tabe, og hvad handlen giver nu
    struct Slice: Equatable, Sendable {
        let name: String
        let lots, risk: Double
        var pnl: Double?
        /// Hvorfor kontoen ikke skal tage handlen, fx "wait, USD"
        var wait: String?
        /// Kontoens egne kurser. `entry` = nil er tegningens, og `stop` = nil betyder, at handlen intet stop har.
        var entry, stop: Double?
    }
    /// En handel, der ikke er din: modellens, eller den, der kommer, hvis grænsen nås
    struct Ghost: Equatable, Sendable { let side: Int; let entry, stop: Double; var exit: Double?; var waiting = true }
    enum Spot: Equatable, Sendable { case trade, last }
    /// Et faktum om præcis ét sted. Første linje er blæk, resten tekst.
    struct Fact: Equatable, Sendable { let at: Spot; let lines: [String] }
    struct Line: Equatable, Sendable { let name, value: String }

    var pip = 0.0001
    var slices: [Slice] = []
    var ghost: Ghost?
    /// Dagen, tidsstoppet lukker handlen
    var timeStop: Int?
    /// Handlen skal lukkes nu. Så måles der til kursen og ikke til udgangen.
    var closing = false
    /// Kursen, hvor et køb eller et salg ville komme
    var buyLimit: Double?, sellLimit: Double?
    /// Højst to bliver til henvisninger. Er der ikke plads i tegningen, står de under den.
    var facts: [Fact] = []
    var foot: [String] = []
    /// Parrets egne tal i snittets spalte, når der ingen handel er
    var about: [Line] = []
    /// Tegn ringen om de seneste fem dage, som detalje B viser
    var detail = false
}

/// Hvor alt står i hovedtegningen
struct TradePlan: Equatable, Sendable {
    enum Kind: Equatable, Sendable { case open, signal, model, waiting, none }
    struct Tag: Equatable, Sendable { enum Name: Equatable, Sendable { case entry, stop, exit, now, limit }; let name: Name; let price: Double; let y: CGFloat; var at: CGFloat }
    struct Tick: Equatable, Sendable { let text: String; let y: CGFloat }
    struct Month: Equatable, Sendable { let text: String; let x: CGFloat; let named: Bool }
    struct Leader: Equatable, Sendable { let foot: CGPoint; let box: CGRect; let lines: [String] }
    struct Ring: Equatable, Sendable { let centre: CGPoint; let rx, ry: CGFloat; let label: CGFloat }

    let chart: TradeChart, facts: TradeFacts
    let size: CGSize
    let compact: Bool
    let label, data, advance: CGFloat
    let kind: Kind
    /// 1, -1 eller 0
    let side: Int
    let entry, stop, exit: Double?
    let now: Double
    let x0, x1, y0, y1: CGFloat
    /// Prisskalaens og snittets bredde, og pladsen til mål til højre for handlen
    let scale, section, gutter: CGFloat
    let first, count, ahead: Int
    let step: CGFloat
    let lo, hi: Double
    private(set) var ticks: [Tick] = [], months: [Month] = [], tags: [Tag] = [], leaders: [Leader] = [], foot: [String] = []

    /// Dage, der kan vælges med + og −
    static let windows = [15, 25, 40, 60, 90, 120, 180, 250]

    /// `days`: et vindue, brugeren selv har valgt. Ellers vælges det, så handlen aldrig bliver lille.
    init(_ chart: TradeChart, _ facts: TradeFacts, size: CGSize, days: Int? = nil, compact: Bool = false, label: CGFloat = 12, data: CGFloat = 13, advance: CGFloat = 0.5) {
        self.chart = chart; self.facts = facts; self.size = size; self.compact = compact; self.label = label; self.data = data; self.advance = advance
        let bars = chart.bars, n = bars.count, w = size.width, last = bars[n - 1]
        now = chart.price(.now) ?? last.c
        if chart.side != 0 {
            kind = chart.isSignal ? .signal : .open
            side = chart.side
            // Et stop på 0 betyder, at handlen ikke har noget
            stop = chart.price(.stop).flatMap { $0 > 0 ? $0 : nil }
            entry = chart.price(.entry) ?? now
            exit = facts.closing ? now : chart.price(.exit)
        } else if let g = facts.ghost {
            kind = g.waiting ? .waiting : .model
            side = g.side; entry = g.entry; stop = g.stop; exit = g.exit
        } else { kind = .none; side = 0; entry = nil; stop = nil; exit = nil }

        // Snittets spalte er der altid, så bredden ikke springer, når parret skifter
        section = compact || w < 560 ? 0 : min(214, max(108, w * 0.2)).rounded()
        scale = compact || w < 700 ? CGFloat(7) * label * advance + (compact ? 16 : 22) : label * 12.4 * (advance / 0.5)
        gutter = compact || w < 420 ? 10 : data * 7.3 * (advance / 0.5)
        x0 = compact ? 0 : 14
        x1 = max(x0 + 60, w - scale - section - (compact ? 0 : 8))
        y0 = compact ? 10 : 30
        y1 = max(y0 + 40, size.height - (compact ? 10 : 42))

        // Hvor langt handlen rækker frem
        let left = facts.timeStop.map { Draw.weekdays(last.day, $0) }
        ahead = (compact ? 4 : kind == .signal || kind == .model ? min(30, max(10, left ?? 10)) : 10) + 1

        let width = x1 - x0 - gutter, least: CGFloat = compact ? 4.5 : w < 700 ? 6 : 8
        let fits = max(12, Int(width / least) - ahead)
        // Handlens første dag skal helst være med
        let since = chart.start.map { n - $0 + 2 } ?? 0
        let choices = days.map { [min(n, max(5, min(fits, $0)))] } ?? [60, 40, 25].map { min(n, min(fits, max($0, min(since, 60)))) }
        var chosen = (count: choices[0], lo: 0.0, hi: 1.0)
        // Navn og lots står på stoppets side af snittet
        let named = section > 0 && !facts.slices.isEmpty, open: CGFloat = kind == .open && facts.slices.contains { $0.stop == nil } ? 36 : 0
        // De andre konti har deres egne kurser, og snittet skal også kunne vise en kurs forbi stoppet
        let own = facts.slices.flatMap { [$0.entry, $0.stop] } + (kind == .open && !facts.slices.isEmpty ? [now] : [])
        for c in choices {
            chosen = (c, 0, 1)
            let r = Self.range(bars[(n - c)...], [entry, stop, exit] + own, height: y1 - y0, below: named ? (side > 0 ? 64 + open : 30) : compact ? 0 : 24, above: named ? (side < 0 ? 62 + open : 30) : compact ? 0 : 16, trade: side == 0 ? nil : [entry, stop, exit] + own)
            (chosen.lo, chosen.hi) = r
            guard let e = entry, let s = stop else { break }
            if abs(e - s) / (r.1 - r.0) >= 1.0 / 6 { break }
        }
        count = chosen.count; lo = chosen.lo; hi = chosen.hi
        first = n - count
        step = width / CGFloat(count + ahead)

        axes()
        mark(now)
        if !compact { lead() }
    }

    private static func range(_ bars: ArraySlice<TradeChart.Bar>, _ more: [Double?], height: CGFloat, below: CGFloat, above: CGFloat, trade: [Double?]?) -> (Double, Double) {
        let v = bars.flatMap { [$0.l, $0.h] } + more.compactMap { $0 }
        var lo = v.min() ?? 0, hi = v.max() ?? 1
        let pad = max((hi - lo) * 0.06, abs(hi) * 1e-5)
        lo -= pad; hi += pad
        // Under og over handlen skal der være plads til beløb og navne
        if let t = trade {
            let p = t.compactMap { $0 }, a = p.min() ?? lo, b = p.max() ?? hi, kb = min(0.3, below / height), ka = min(0.3, above / height)
            if (a - lo) / (hi - lo) < kb { lo = (a - kb * hi) / (1 - kb) }
            if (hi - b) / (hi - lo) < ka { hi = (b - ka * lo) / (1 - ka) }
        }
        return (lo, hi)
    }

    func x(_ i: Int) -> CGFloat { x0 + (CGFloat(i - first) + 0.5) * step }
    func y(_ p: Double) -> CGFloat { y1 - CGFloat((p - lo) / (hi - lo)) * (y1 - y0) }
    func price(_ y: CGFloat) -> Double { lo + Double((y1 - y) / (y1 - y0)) * (hi - lo) }
    /// nil = uden for kurserne
    func index(_ x: CGFloat) -> Int? { let i = first + Int(((x - x0) / step).rounded(.down)); return i >= first && i < chart.bars.count ? i : nil }
    func width(_ s: String, _ size: CGFloat) -> CGFloat { CGFloat(s.count) * size * advance }
    func text(_ p: Double) -> String { Fmt.price(p, digits: chart.digits) }

    var lastX: CGFloat { x(chart.bars.count - 1) }
    /// Akselinjen, og hvor snittet begynder
    var axis: CGFloat { x1 + 1 }
    var sectionX: CGFloat { axis + scale }
    /// Handlens venstre og højre kant
    var from: CGFloat {
        switch kind {
        case .open: max(x0, x(max(first, chart.start ?? first)) - step / 2)
        case .waiting: lastX + step * 1.5
        default: lastX + step / 2
        }
    }
    /// Handlen begyndte før vinduet
    var cutLeft: Bool { kind == .open && (chart.start ?? -1) < first }
    var to: CGFloat { lastX + step * (0.5 + CGFloat(ahead - 1)) }
    var dimX: CGFloat { to + data * 3.7 * (advance / 0.5) }
    /// Slutdatoen er ikke kendt
    var openEnded: Bool { kind == .open || kind == .waiting }
    var unit: Double? { entry.flatMap { e in stop.map { abs(e - $0) } }.flatMap { $0 > 0 ? $0 : nil } }
    /// Det andet mål i en handel: gevinsten nu, eller vejen til udgangen
    var second: Double? {
        guard let entry else { return nil }
        if kind == .open, !facts.closing, (now - entry) * Double(side) > 0 { return now }
        return exit
    }
    /// En åben handel uden stop. Det skal ses.
    var noStop: Bool { kind == .open && stop == nil }
    func r(_ p: Double) -> Double? { unit.flatMap { u in entry.map { (p - $0) * Double(side) / u } } }

    // MARK: Akser

    private mutating func axes() {
        guard !compact else { return }
        let steps = TradeChart.ticks(lo, hi, count: max(3, Int((y1 - y0) / 52)))
        let d = steps.count > 1 ? Draw.digits(steps[1] - steps[0], max: chart.digits) : chart.digits
        ticks = steps.map { Tick(text: Fmt.price($0, digits: d), y: y($0)) }.filter { $0.y > y0 && $0.y < y1 - 7 }
        var seen = -CGFloat.infinity
        for i in first..<chart.bars.count where i > first && DayNo.parts(chart.bars[i].day).m != DayNo.parts(chart.bars[i - 1].day).m {
            let at = x(i) - step / 2, named = at - seen > 40
            months.append(Month(text: String(DayNo.monthText(chart.bars[i].day).prefix(3)), x: at, named: named))
            if named { seen = at }
        }
    }

    var tagHeight: CGFloat { compact ? label + 4 : data + 5 }

    private mutating func mark(_ now: Double) {
        var t: [(Tag.Name, Double)] = []
        if side != 0, let entry {
            if kind == .waiting { t.append((.limit, entry)) } else if abs(entry - now) > facts.pip / 2 { t.append((.entry, entry)) }
            if let stop { t.append((.stop, stop)) }
            if let exit, !facts.closing { t.append((.exit, exit)) }
        } else { t += [facts.buyLimit, facts.sellLimit].compactMap { $0 }.filter { $0 > lo && $0 < hi }.map { (.limit, $0) } }
        t.append((.now, now))
        let ys = t.map { Double(y($0.1)) }, half = Double(tagHeight / 2)
        let put = TradeChart.spread(ys, gap: Double(tagHeight + 1), in: Double(y0) - 12 + half...Double(y1) + 12 - half)
        tags = t.indices.map { Tag(name: t[$0].0, price: t[$0].1, y: CGFloat(ys[$0]), at: CGFloat(put[$0])) }
    }

    // MARK: Detalje B

    var ring: Ring? {
        guard facts.detail, !compact, chart.bars.count >= 5 else { return nil }
        let n = chart.bars.count, five = chart.bars[(n - 5)...], top = y(five.map(\.h).max() ?? hi), low = y(five.map(\.l).min() ?? lo)
        let c = CGPoint(x: (x(n - 5) + x(n - 1)) / 2, y: (top + low) / 2), rx = step * 5 * 0.72, ry = max(22, (low - top) / 2 + 10)
        // Bogstavet står ved siden af ringen, hvor der ingen kurser er
        let bx = c.x - rx - 9, near = (first..<n).filter { abs(x($0) - bx) < 9 + step / 2 }
        let by = [0, -0.4, 0.4, -0.8, 0.8, -1.2, 1.2, -1.6, 1.6].map { c.y + ry * $0 }.first { q in !near.contains { y(chart.bars[$0].h) < q + 9 && y(chart.bars[$0].l) > q - 9 } }
        return Ring(centre: c, rx: rx, ry: ry, label: by ?? c.y)
    }

    // MARK: Henvisninger

    /// Teksten finder selv en fri plads, og stregen må ikke krydse en kurs. Er der ingen, står den under tegningen.
    private mutating func lead() {
        foot = facts.foot
        guard section > 0 || size.width >= 560 else { foot = facts.facts.prefix(2).map { $0.lines.joined(separator: ", ") } + foot; return }
        // `solid`: stregen må heller ikke gå igennem
        var taken: [(box: CGRect, solid: Bool)] = [(CGRect(x: lastX, y: y(now) - 1, width: axis - lastX, height: 2), false)]
        if let g = ring {
            taken.append((CGRect(x: g.centre.x - g.rx, y: g.centre.y - g.ry, width: g.rx * 2, height: g.ry * 2), false))
            taken.append((CGRect(x: g.centre.x - g.rx - 16, y: g.label - 9, width: 14, height: 18), true))
        }
        for t in tags where t.name == .limit && side == 0 { taken.append((CGRect(x: axis - 150, y: t.y - 18, width: 150, height: 20), false)) }
        if let entry, side != 0 {
            let q = [y(entry), y(stop ?? entry), y(second ?? entry), y(exit ?? entry)] + (kind == .waiting || kind == .open ? [y(now)] : []), a = q.min() ?? 0, b = q.max() ?? 0
            taken.append((CGRect(x: from, y: a, width: to - from, height: b - a), true))
            taken.append((CGRect(x: to, y: a - 56, width: dimX + 40 - to, height: b - a + 112), false))
            if facts.timeStop != nil { taken.append((CGRect(x: from, y: a - 30, width: to - from, height: b - a + 60), false)) }
        }
        let bars = chart.bars, n = bars.count
        func span(_ i: Int) -> (top: CGFloat, low: CGFloat) {
            let m = bars[i].mean.map(y)
            return (min(y(bars[i].h), m ?? .infinity), max(y(bars[i].l), m ?? -.infinity))
        }
        let spans = (first..<n).map(span)
        func hits(_ r: CGRect) -> Bool {
            let m: CGFloat = 9, big = r.insetBy(dx: -m, dy: -m)
            if taken.contains(where: { $0.box.intersects(big) }) { return true }
            return spans.indices.contains { k in
                let at = x(first + k)
                return at >= r.minX - m - 4 && at <= r.maxX + m + 4 && spans[k].low > r.minY - m && spans[k].top < r.maxY + m
            }
        }
        func free(_ a: CGPoint, _ b: CGPoint) -> Bool {
            for k in 1...40 {
                let t = Double(k) / 40, p = CGPoint(x: Draw.mix(a.x, b.x, t), y: Draw.mix(a.y, b.y, t))
                if hypot(p.x - a.x, p.y - a.y) < 5 { continue }
                if let i = index(p.x), p.y > y(bars[i].h) - 2, p.y < y(bars[i].l) + 2 { return false }
                if taken.contains(where: { $0.solid && $0.box.insetBy(dx: 1, dy: 1).contains(p) }) { return false }
            }
            return true
        }
        var over: [String] = []
        for f in facts.facts.prefix(2) {
            let w = f.lines.enumerated().map { width($1, $0 == 0 ? data : label) }.max() ?? 0, box = CGSize(width: w + 12, height: data + CGFloat(f.lines.count - 1) * label * 1.35 + 4)
            var best: (cost: CGFloat, leader: Leader)?
            for a in anchors(f.at) {
                var px = x0
                while px < axis - box.width - 6 {
                    defer { px += 9 }
                    let left = a.x > px + box.width
                    if left ? a.x < px + box.width + 24 : a.x > px - 24 { continue }
                    var py = y0 + 2
                    while py < y1 - box.height - 4 {
                        defer { py += 9 }
                        let knee = CGPoint(x: left ? px + box.width + 14 : px - 14, y: py + data * 0.5), d = hypot(knee.x - a.x, knee.y - a.y)
                        guard d <= 210 else { continue }
                        let cost = abs(d - 46) + (abs(knee.y - a.y) < 14 ? 30 : 0), rect = CGRect(origin: CGPoint(x: px, y: py), size: box)
                        if cost >= best?.cost ?? .infinity || hits(rect) || !free(a, knee) { continue }
                        best = (cost, Leader(foot: a, box: rect, lines: f.lines))
                    }
                }
            }
            if let best { leaders.append(best.leader); taken.append((best.leader.box, true)) } else { over.append(f.lines.joined(separator: ", ")) }
        }
        foot = over + foot
    }

    private func anchors(_ at: TradeFacts.Spot) -> [CGPoint] {
        let last = chart.bars[chart.bars.count - 1], low = CGPoint(x: lastX, y: y(last.l) + 1), high = CGPoint(x: lastX, y: y(last.h) - 1)
        guard at == .trade, let entry, let stop, side != 0 else { return side >= 0 ? [low, high] : [high, low] }
        let mid = Draw.mix(from, to, 0.3)
        return [CGPoint(x: from, y: (y(entry) + y(stop)) / 2), CGPoint(x: mid, y: y(stop))] + (exit.map { [CGPoint(x: mid, y: y($0))] } ?? [])
    }

    // MARK: Mål med musen

    struct Measure: Equatable, Sendable { let pips, move: Double; let r: Double?; let days: Int }
    func measure(_ a: CGPoint, _ b: CGPoint) -> Measure {
        let p = price(a.y), q = price(b.y)
        return Measure(pips: (q - p) / facts.pip, move: (q / p - 1) * 100, r: unit.map { abs(q - p) / $0 }, days: abs(Int(((b.x - x0) / step).rounded()) - Int(((a.x - x0) / step).rounded())))
    }
    func inside(_ p: CGPoint) -> CGPoint { CGPoint(x: min(x1, max(x0, p.x)), y: min(y1, max(y0, p.y))) }
    func contains(_ p: CGPoint) -> Bool { p.x >= x0 && p.x <= x1 && p.y >= y0 - 8 && p.y <= y1 }
}