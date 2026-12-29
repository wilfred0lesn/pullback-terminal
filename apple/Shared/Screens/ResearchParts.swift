// Fælles dele til My Edge, Stocks, Crypto, Lab og Simulators: profilen (en kurve med akser, mål og aflæsning), spænd under hinanden og andele som én bjælke.
import SwiftUI

/// Et tal i en tekst, med rigtigt minus foran
func num(_ s: String) -> Text { Text(QS.minus(s)) }

extension Fmt {
    /// Med år: forskningen går mange år tilbage. "2026-11-13" → "13 Nov 2026"
    static func longDay(_ iso: String) -> String { DayNo.parse(String(iso.prefix(10))).map(DayNo.text) ?? iso }
    /// "2026-11-13" som et tal på en akse
    static func dayX(_ iso: String) -> Double? { DayNo.parse(String(iso.prefix(10))).map(Double.init) }
}

// MARK: Valg

/// Et valg, der ruller sidelæns, når der ikke er plads til alle ordene
struct WideChoice<Value: Hashable>: View {
    let name: String
    let options: [(value: Value, title: String)]
    let chosen: Value?
    let pick: (Value) -> Void
    var body: some View {
        let choice = Choice(name: name, options: options, chosen: chosen, pick: pick)
        ViewThatFits(in: .horizontal) { choice; ScrollView(.horizontal) { choice }.scrollIndicators(.hidden) }
    }
}

/// Navnet over et valg eller et felt
struct Named<Content: View>: View {
    let name: String
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(name).qsLabel().foregroundStyle(QS.dim).accessibilityHidden(true)
            content
        }
    }
}

// MARK: Profilen

/// En eller flere kurver på en fælles akse, med grænser, mål og aflæsning. Hovedkurven er 2 px hvid. Alt, den sammenlignes med, er tyndt og har sit navn ved enden.
struct Profile: View {
    struct Point: Equatable { let x: Double; let y: Double? }
    enum Stroke { case main, other, average }
    struct Series {
        let name: String
        let points: [Point]
        var stroke = Stroke.other
        /// Værdien holder, til den næste kommer
        var step = false
    }
    struct Ref {
        /// target: ikke nået endnu. mark: en værdi at holde kurven op imod.
        enum Kind { case zero, target, limit, mark }
        let y: Double
        let label: String
        var kind = Kind.target
        /// Kun en del af bredden
        var from, to: Double?
    }
    struct Candle { let x, open, high, low, close: Double }
    /// Tallene på x-aksen: hele trin, eller den tekst, `short` giver, hver gang den skifter
    enum Ticks { case numbers, changes }

    /// Tegningen i ord
    let label: String
    let series: [Series]
    var refs: [Ref] = []
    /// Dagene bag hovedkurven, når der er plads til dem
    var candles: [Candle] = []
    /// Usikkert spænd bag kurven
    var band: (name: String, low: [Point], high: [Point])?
    /// Søjler for sig selv under kurven, fx omsætning. Er der kurser, følger de dagene.
    var foot: (name: String, points: [Point], show: (Double) -> String)?
    /// Skravér fra nul ned til hovedkurven: det, der er tabt fra toppen
    var fall = false
    /// Et lodret mål til højre mellem to værdier
    var measure: (from: Double, to: Double, lines: [String])?
    var height: CGFloat = 190
    /// Tallene til højre, som på en kurs
    var scaleRight = false
    /// Samme plads til tallene i to tegninger under hinanden, så dagene flugter
    var gutter: CGFloat?
    var ticks = Ticks.changes
    var short: (Double) -> String = { Fmt.number($0, digits: 0) }
    var long: ((Double) -> String)?
    /// Det, der står for aflæsningen, når intet er valgt
    var idle = "At the end"
    let show: (Double) -> String
    var axis: ((Double, Int) -> String)?
    /// Kommer valget udefra, deles det med den, der ejer det
    var shared: Binding<Double?>?
    /// Kurvernes navne ved enden. Slået fra, når højre kant skal flugte med noget andet.
    var named = true
    /// Uden linjen med navne og tal over tegningen
    var bare = false

    @Environment(\.sheet) private var sheet
    @State private var own: Double?
    @FocusState private var focused: Bool

    private var main: Series? { series.first { $0.stroke == .main } ?? series.first }
    private var at: Double? { shared.map { $0.wrappedValue } ?? own }
    private func set(_ x: Double?) { if let shared { if shared.wrappedValue != x { shared.wrappedValue = x } } else if own != x { own = x } }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !bare { key }
            GeometryReader { g in
                let plot = Plot(self, g.size, sheet)
                Canvas { c, _ in draw(Pen(c: c, sheet: sheet), plot) }
                    .contentShape(.rect)
                    .onContinuousHover { if case .active(let p) = $0 { set(near(plot.value(p.x))) } else { set(nil) } }
                    #if os(iOS)
                    .simultaneousGesture(DragGesture(minimumDistance: 10).onChanged { set(near(plot.value($0.location.x))) }.onEnded { _ in set(nil) })
                    #endif
            }
            .frame(height: height)
            .overlay { if focused { Rectangle().strokeBorder(QS.bone) } }
            .focusable(interactions: .activate)
            .focusEffectDisabled()
            .focused($focused)
            .onKeyPress(.leftArrow) { move(-1); return .handled }
            .onKeyPress(.rightArrow) { move(1); return .handled }
            .onKeyPress(.escape) { guard at != nil else { return .ignored }; set(nil); return .handled }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(label)
            .accessibilityValue(said)
            .accessibilityAdjustableAction { move($0 == .increment ? 1 : -1) }
        }
    }

    // MARK: Aflæsning

    private var xs: [Double] { (main?.points ?? []).filter { $0.y != nil }.map(\.x) }
    private func near(_ x: Double) -> Double? { xs.min { abs($0 - x) < abs($1 - x) } }
    private func move(_ by: Int) {
        let all = xs
        guard !all.isEmpty else { return }
        let i = at.flatMap { a in all.indices.min { abs(all[$0] - a) < abs(all[$1] - a) } } ?? all.count - 1
        set(all[max(0, min(all.count - 1, i + by))])
    }
    /// Kurvens tal ved det valgte sted, ellers det sidste. En kurve, der er holdt op, har intet tal.
    private static func value(_ s: Series, _ x: Double?) -> Double? {
        guard let x else { return s.points.last { $0.y != nil }?.y }
        guard let p = s.points.min(by: { abs($0.x - x) < abs($1.x - x) }), abs(p.x - x) < 1e-6 || s.step && x < (s.points.last?.x ?? x) else { return nil }
        return p.y
    }
    private func text(_ s: Series) -> String { Self.value(s, at).map(show) ?? Fmt.missing }
    private var time: String { at.map { (long ?? short)($0) } ?? idle }
    private var said: String { "\(time): " + series.map { "\($0.name) \(text($0))" }.joined(separator: ", ") + (foot.map { ", \($0.name) \(bar($0))" } ?? "") }
    private func bar(_ f: (name: String, points: [Point], show: (Double) -> String)) -> String { (at == nil ? f.points.last : f.points.first { $0.x == at })?.y.map(f.show) ?? Fmt.missing }

    private var key: some View {
        let line = HStack(spacing: 14) { parts }, stack = VStack(alignment: .leading, spacing: 2) { parts }
        return ViewThatFits(in: .horizontal) { line; stack }.qsLabel().lineLimit(1).frame(minHeight: 16).accessibilityHidden(true)
    }
    @ViewBuilder private var parts: some View {
        Text(time).foregroundStyle(QS.dim)
        ForEach(series.indices, id: \.self) { i in
            let s = series[i]
            HStack(spacing: 6) {
                Canvas { c, z in Self.stroke(Pen(c: c), [CGPoint(x: 0, y: z.height / 2), CGPoint(x: z.width, y: z.height / 2)], s.stroke, i) }.frame(width: 24, height: 8)
                Text(s.name).foregroundStyle(QS.text)
                num(text(s)).foregroundStyle(QS.bone)
            }
            .fixedSize()
        }
        if let foot { HStack(spacing: 6) { Text(foot.name).foregroundStyle(QS.text); num(bar(foot)).foregroundStyle(QS.bone) }.fixedSize() }
        if let band {
            HStack(spacing: 6) {
                Rectangle().fill(QS.raised).overlay { Rectangle().strokeBorder(QS.edge) }.frame(width: 24, height: 9)
                Text(band.name).foregroundStyle(QS.text)
                if let at, let a = band.low.first(where: { $0.x == at })?.y, let b = band.high.first(where: { $0.x == at })?.y { num("\(show(a)) to \(show(b))").foregroundStyle(QS.bone) }
            }
            .fixedSize()
        }
    }

    // MARK: Tegning

    private static func ink(_ i: Int) -> Color { i < 2 ? QS.dim : QS.series[2] }
    private static func stroke(_ pen: Pen, _ pts: [CGPoint], _ s: Stroke, _ i: Int) {
        switch s {
        case .main: pen.poly(pts, QS.bone, 2)
        case .other: pen.poly(pts, ink(i), 1.2)
        case .average: pen.poly(pts, i < 2 ? QS.text : QS.dim, 1.2, dash: i < 2 ? QS.centre : [14, 3, 2, 3, 2, 3])
        }
    }

    /// Hvor alting står
    struct Plot {
        let r: CGRect
        let lo, hi, x0, x1, step: Double
        let ys: [Double]
        let yText: [String]
        /// Kurvernes navne ved enden, og hvor bred spalten til dem er
        let names: Bool
        let nameX, dimX: CGFloat
        func x(_ v: Double) -> CGFloat { x1 > x0 ? r.minX + CGFloat((v - x0) / (x1 - x0)) * r.width : r.midX }
        func y(_ v: Double) -> CGFloat { r.maxY - CGFloat((v - lo) / (hi - lo)) * r.height }
        func value(_ px: CGFloat) -> Double { x0 + Double((px - r.minX) / max(1, r.width)) * (x1 - x0) }

        /// 1, 2 eller 5 gange en tier
        static func nice(_ span: Double, _ n: Double) -> Double {
            let raw = max(span, 1e-9) / max(1, n), ten = pow(10, floor(log10(raw)))
            return ten * ([1, 2, 5].first { $0 * ten >= raw * 0.999 } ?? 10)
        }
        static func ticks(_ lo: Double, _ hi: Double, _ step: Double) -> [Double] {
            guard step > 0, hi >= lo, (hi - lo) / step < 200 else { return [] }
            return stride(from: (lo / step).rounded(.up), through: (hi / step).rounded(.down), by: 1).map { $0 == 0 ? 0 : $0 * step }
        }

        @MainActor init(_ p: Profile, _ size: CGSize, _ sheet: SheetSize) {
            let label = sheet.label
            func w(_ s: String) -> CGFloat { QSFont.width(s, label) }
            var v = p.series.flatMap { $0.points.compactMap(\.y) }
            v += p.refs.map(\.y); v += p.candles.flatMap { [$0.low, $0.high] }
            if let b = p.band { v += (b.low + b.high).compactMap(\.y) }
            if let m = p.measure { v += [m.from, m.to] }
            var a = v.min() ?? 0, b = v.max() ?? 1
            if !(b > a) { a -= 1; b += 1 }
            let air = (b - a) * 0.07
            // Et fald begynder i nul, og over nul er der intet
            lo = a - air; hi = p.fall && b == 0 ? 0 : b + air
            let top: CGFloat = 8, foot = label + 12 + (p.foot == nil ? 0 : 52), tall = max(20, size.height - top - foot)
            step = Self.nice(hi - lo, max(2, (Double(tall) / 40).rounded()))
            ys = Self.ticks(lo, hi, step)
            let digits = Draw.digits(step, max: 6), axis = p.axis ?? { v, d in Fmt.number(v, digits: d) }
            yText = ys.map { $0 == 0 && p.axis == nil ? "0" : axis($0, digits) }
            let numbers = p.gutter ?? (yText.map(w).max() ?? 20) + 10, named = p.named && p.series.count > 1 && size.width > 420
            let nameW = named ? (p.series.map { w($0.name) }.max() ?? 0) + 14 : 0
            let dimW = p.measure == nil || size.width < 420 ? 0 : max(56, (p.measure?.lines.map { QSFont.width($0, sheet.data) }.max() ?? 0) + 22)
            let left = p.scaleRight ? 0 : numbers, right = nameW + dimW + (p.scaleRight ? numbers : 2)
            names = named
            r = CGRect(x: left, y: top, width: max(40, size.width - left - right), height: tall)
            nameX = r.maxX + (p.scaleRight ? numbers : 0) + 10
            dimX = r.maxX + nameW + (p.scaleRight ? numbers : 0) + dimW / 2
            let all = p.series.flatMap { $0.points.map(\.x) } + p.candles.map(\.x)
            x0 = all.min() ?? 0; x1 = all.max() ?? 1
        }
    }

    private func draw(_ pen: Pen, _ g: Plot) {
        let r = g.r, zero = refs.contains { $0.kind == .zero }, label = sheet.label
        for (v, s) in zip(g.ys, g.yText) {
            if !(zero && v == 0) { pen.h(g.y(v), r.minX, r.maxX, Pen.grid) }
            pen.text(s, scaleRight ? r.maxX + 8 : r.minX - 8, g.y(v), QS.dim, scaleRight ? .left : .right)
        }
        let base = foot == nil ? r.maxY : r.maxY + 52
        pen.h(r.maxY, r.minX, r.maxX, foot == nil ? QS.rule : Pen.grid)
        if let foot, let far = foot.points.compactMap(\.y).max(), far > 0 {
            let w = max(1, min(6, r.width / CGFloat(max(1, foot.points.count)) * 0.6))
            for b in foot.points { if let v = b.y { pen.box(CGRect(x: g.x(b.x) - w / 2, y: base - 42 * CGFloat(v / far), width: w, height: 42 * CGFloat(v / far)), nil, fill: b.x == at ? QS.bone : QS.edge) } }
            pen.h(base, r.minX, r.maxX)
        }
        if scaleRight { pen.v(r.maxX, r.minY, base) }
        for (x, s) in xTicks(g) {
            let half = pen.width(s) / 2, px = g.x(x)
            pen.v(px, base, base + 4)
            pen.text(s, min(r.maxX - half + 1, max(r.minX + half, px)), base + label * 0.5 + 8, QS.dim, .middle)
        }
        if let band {
            let pts = band.high.compactMap { p in p.y.map { CGPoint(x: g.x(p.x), y: g.y($0)) } } + band.low.reversed().compactMap { p in p.y.map { CGPoint(x: g.x(p.x), y: g.y($0)) } }
            pen.poly(pts, QS.edge, closed: true, fill: QS.raised)
        }
        for f in refs {
            let y = g.y(f.y), a = f.from.map(g.x) ?? r.minX, b = f.to.map(g.x) ?? r.maxX
            switch f.kind {
            case .zero: pen.h(y, a, b, QS.dim, dash: QS.centre)
            case .target: pen.h(y, a, b, QS.bone, dash: QS.ahead)
            case .limit: pen.h(y, a, b, QS.bone, 2)
            case .mark: pen.h(y, a, b, QS.dim)
            }
        }
        var inside = pen
        inside.c.clip(to: Path(CGRect(x: r.minX - 1, y: r.minY - 6, width: r.width + 2, height: r.height + 7)))
        let days = candles.count > 1 ? r.width / CGFloat(candles.count) : 0, candled = days >= 4
        if candled { for d in candles { inside.candle(g.x(d.x), open: g.y(d.open), high: g.y(d.high), low: g.y(d.low), close: g.y(d.close), half: max(1, days * 0.3)) } }
        for (i, s) in series.enumerated().sorted(by: { $0.element.stroke != .main && $1.element.stroke == .main }) where !(candled && s.stroke == .main) {
            for run in runs(s, g) {
                if fall, s.stroke == .main, let a = run.first, let b = run.last { inside.hatch([CGPoint(x: a.x, y: g.y(0))] + run + [CGPoint(x: b.x, y: g.y(0))], Pen.loss, gap: 5) }
                Self.stroke(inside, run, s.stroke, i)
            }
        }
        // Navnet står der, hvor det ikke dækker kurven eller et andet navn
        let lines = series.flatMap { runs($0, g) }
        var taken: [CGRect] = refs.filter { $0.kind != .zero }.map { let y = g.y($0.y); return CGRect(x: $0.from.map(g.x) ?? r.minX, y: y - 1, width: 1e4, height: 2) }
        for f in refs where !f.label.isEmpty && f.kind != .zero {
            let y = g.y(f.y), a = (f.from.map(g.x) ?? r.minX) + 6, b = (f.to.map(g.x) ?? r.maxX) - 6, w = pen.width(f.label), last = b - w, first = min(a, last)
            var best: (box: CGRect, cost: Int)?
            for part: CGFloat in [1, 0, 0.5, 0.25, 0.75] {
                for off: CGFloat in [-10, 11, -24, 25] {
                    let box = CGRect(x: first + (last - first) * part - 4, y: y + off - label * 0.62, width: w + 8, height: label * 1.24)
                    guard box.minY > r.minY - 8, box.maxY < r.maxY else { continue }
                    let cost = lines.reduce(0) { $0 + Self.crossings($1, box) } + taken.count { $0.intersects(box) } * 3
                    if cost < best?.cost ?? .max { best = (box, cost) }
                }
            }
            let box = best?.box ?? CGRect(x: last - 4, y: y - 10 - label * 0.62, width: w + 8, height: label * 1.24)
            taken.append(box)
            pen.text(f.label, box.minX + 4, box.midY, QS.text, on: QS.bg)
        }
        if g.names {
            let all = series.enumerated().compactMap { i, s in s.points.last { $0.y != nil }.flatMap { p in p.y.map { (i, s, CGPoint(x: g.x(p.x), y: g.y($0))) } } }.sorted { $0.2.y < $1.2.y }
            // En kurve, der stopper før kanten, har navnet ved sit eget punkt. En streg derfra til kanten ville ligne flere tal.
            for (_, s, p) in all where p.x < r.maxX - 12 {
                let room = p.x + pen.width(s.name) + 12 < r.maxX
                pen.text(s.name, p.x + (room ? 8 : -8), p.y - (room ? 0 : 12), s.stroke == .main ? QS.bone : QS.text, room ? .left : .right, on: QS.bg)
            }
            let ends = all.filter { $0.2.x >= r.maxX - 12 }
            let gap = Double(label) + 3, put = TradeChart.spread(ends.map { Double($0.2.y) }, gap: gap, in: Double(r.minY)...max(Double(r.minY), Double(r.maxY)))
            for ((_, s, p), y) in zip(ends, put) {
                if !scaleRight { pen.line(p, CGPoint(x: g.nameX - 3, y: CGFloat(y)), QS.edge) }
                pen.text(s.name, g.nameX, CGFloat(y), s.stroke == .main ? QS.bone : QS.text)
            }
        }
        if let m = measure, g.dimX > r.maxX + 10 {
            for v in [m.from, m.to] { pen.h(g.y(v), r.maxX, g.dimX + 6, QS.edge) }
            pen.dimV(g.dimX, g.y(m.from), g.y(m.to), m.lines, below: min(g.y(m.from), g.y(m.to)) < 60)
        }
        if let at {
            let x = g.x(at)
            pen.v(x, r.minY, base, QS.dim)
            for s in series { if let v = Self.value(s, at) { pen.dot(CGPoint(x: x, y: g.y(v)), 3.4, s.stroke == .main ? QS.bone : QS.text, hollow: s.stroke != .main) } }
        }
    }

    /// Hvor mange stykker af linjen, der går gennem feltet
    private static func crossings(_ run: [CGPoint], _ box: CGRect) -> Int {
        zip(run, run.dropFirst()).count { p, q in
            CGRect(x: min(p.x, q.x) - 2, y: min(p.y, q.y) - 2, width: abs(p.x - q.x) + 4, height: abs(p.y - q.y) + 4).intersects(box)
        }
    }

    /// Et hul i tallene bliver et hul i linjen
    private func runs(_ s: Series, _ g: Plot) -> [[CGPoint]] {
        var out: [[CGPoint]] = [], run: [CGPoint] = []
        for p in s.points {
            guard let v = p.y else { if run.count > 1 { out.append(run) }; run = []; continue }
            let q = CGPoint(x: g.x(p.x), y: g.y(v))
            if s.step, let last = run.last { run.append(CGPoint(x: q.x, y: last.y)) }
            run.append(q)
        }
        return run.count > 1 ? out + [run] : out
    }

    private func xTicks(_ g: Plot) -> [(Double, String)] {
        if ticks == .numbers {
            let step = Plot.nice(g.x1 - g.x0, max(2, Double(g.r.width) / 70))
            return Plot.ticks(g.x0, g.x1, step).map { ($0, short($0)) }
        }
        let all = (series.max { $0.points.count < $1.points.count }?.points ?? []).map(\.x)
        var marks: [(Double, String)] = []
        for x in all { let s = short(x); if s != marks.last?.1 { marks.append((x, s)) } }
        // Den første periode er sjældent hel, så den får kun et mærke, når der ellers er for få
        if marks.count > 4 { marks.removeFirst() }
        let need = (marks.map { QSFont.width($0.1, sheet.label) }.max() ?? 0) + 20
        let every = max(1, Int((CGFloat(marks.count) * need / max(1, g.r.width)).rounded(.up)))
        return marks.enumerated().filter { $0.offset % every == 0 }.map(\.element)
    }

    // MARK: Akser med dage

    /// Teksten på en akse, hvor x er et dagnummer: dag, måned eller år efter hvor langt den går
    static func days(_ from: Double, _ to: Double) -> (Double) -> String {
        let span = to - from
        return { x in
            let t = DayNo.monthText(Int(x)), year = t.suffix(4)
            return span > 1500 ? String(year) : span > 80 ? "\(t.prefix(3)) \(year.suffix(2))" : Draw.day(Int(x))
        }
    }
    static func day(_ x: Double) -> String { DayNo.text(Int(x)) }
}

// MARK: Spænd under hinanden

/// Flere tal med hver sit spænd på én akse, så man kan se, om de dækker hinanden
struct SpanRows: View {
    struct Row { let name: String; let value: Double; let span: ClosedRange<Double>?; var main = false }
    let label: String
    let rows: [Row]
    var zero = 0.0
    let zeroText: String
    let show: (Double) -> String
    @Environment(\.sheet) private var sheet

    private let tall: CGFloat = 30
    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c, sheet: sheet), size = sheet.data
            let all = rows.flatMap { [$0.value] + ($0.span.map { [$0.lowerBound, $0.upperBound] } ?? []) } + [zero]
            let lo = all.min() ?? -1, hi = all.max() ?? 1, air = max(hi - lo, 1e-6) * 0.06
            let a = min(s.width * 0.36, (rows.map { pen.width($0.name, size) }.max() ?? 0) + 14), b = s.width - (rows.map { pen.width(show($0.value), size) }.max() ?? 0) - 12
            func x(_ v: Double) -> CGFloat { Draw.mix(a, b, (v - lo + air) / (hi - lo + air * 2)) }
            let foot = tall * CGFloat(rows.count) + 4
            pen.v(x(zero), 2, foot, QS.dim, dash: QS.centre)
            for (i, r) in rows.enumerated() {
                let y = 4 + tall * (CGFloat(i) + 0.5), h: CGFloat = r.main ? 14 : 10
                pen.text(r.name, 0, y, r.main ? QS.bone : QS.text, size: size)
                if let q = r.span {
                    pen.box(CGRect(x: x(q.lowerBound), y: y - h / 2, width: max(1, x(q.upperBound) - x(q.lowerBound)), height: h), nil, fill: QS.edge.opacity(0.75))
                    for e in [q.lowerBound, q.upperBound] { pen.v(x(e), y - h / 2 - 4, y + h / 2 + 4, QS.text) }
                }
                pen.v(x(r.value), y - h / 2 - 4, y + h / 2 + 4, QS.bone, 4)
                pen.text(show(r.value), s.width, y, QS.bone, size: size, .right)
            }
            pen.h(foot, a, b)
            let step = Profile.Plot.nice(hi - lo + air * 2, max(3, Double(b - a) / 90)), digits = Draw.digits(step, max: 3)
            for v in Profile.Plot.ticks(lo - air, hi + air, step) { pen.v(x(v), foot, foot + 4); pen.text(v == 0 ? "0" : Fmt.number(v, digits: digits), x(v), foot + 14, QS.dim, .middle) }
            pen.text(zeroText, pen.width(zeroText) < s.width - a ? a : 0, foot + 32, QS.dim)
        }
        .frame(height: tall * CGFloat(rows.count) + 46)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(([label] + rows.map { r in "\(r.name) \(show(r.value))" + (r.span.map { ", between \(show($0.lowerBound)) and \(show($0.upperBound))" } ?? ", the span is not known") }).joined(separator: ". "))
    }
}

/// Et tal ud fra nul i midten. Gevinst går mod højre og er fyldt; tab går mod venstre og er skraveret. `lost: false`: et fald, der ikke er dine penge, er kun et omrids.
struct SignBar: View {
    let value: Double?
    /// Den værdi, der fylder halvdelen
    let far: Double
    var lost = true
    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c), m = (s.width / 2).rounded(), y = (s.height - 10) / 2
            if let v = value, v != 0 {
                let w = max(1, (m - 2) * CGFloat(min(1, abs(v) / max(far, 1e-9)))), r = CGRect(x: v > 0 ? m : m - w, y: y, width: w, height: 10)
                if v > 0 { pen.box(r, nil, fill: QS.dim) } else {
                    if lost { pen.hatch(r, Pen.loss, gap: 4) }
                    pen.box(r.insetBy(dx: 0.5, dy: 0.5), QS.dim)
                }
            }
            pen.v(m, 0, s.height, QS.dim, dash: QS.centre)
        }
        .accessibilityHidden(true)
    }
}

/// Andele af en helhed som én bjælke. Tallene står altid under den. Tonen siger, hvilken del der er hvilken, og den sidste er et omrids.
struct ShareBar: View {
    struct Part: Identifiable {
        enum Fill { case solid, hatched, empty }
        let name: String
        let count: Int
        var fill = Fill.solid
        var id: String { name }
    }
    let parts: [Part]
    private var total: Int { max(1, parts.reduce(0) { $0 + $1.count }) }
    private func share(_ p: Part) -> String { Fmt.share(Double(p.count) / Double(total)) }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Canvas { c, s in
                var x: CGFloat = 0
                for p in parts where p.count > 0 {
                    let w = s.width * CGFloat(p.count) / CGFloat(total)
                    Self.fill(Pen(c: c), CGRect(x: x, y: 0.5, width: max(2, w), height: s.height - 1), p.fill)
                    x += w
                }
            }
            .frame(height: 12)
            let line = HStack(spacing: 14) { names }, stack = VStack(alignment: .leading, spacing: 2) { names }
            ViewThatFits(in: .horizontal) { line; stack }.qsLabel().lineLimit(1)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(parts.map { "\($0.name) \(share($0))" }.joined(separator: ", "))
    }

    private var names: some View {
        ForEach(parts) { p in
            HStack(spacing: 6) {
                Canvas { c, s in Self.fill(Pen(c: c), CGRect(origin: .zero, size: s).insetBy(dx: 0.5, dy: 0.5), p.fill) }.frame(width: 12, height: 10)
                Text("\(Text(p.name).foregroundStyle(QS.text)) \(Text(share(p)).foregroundStyle(QS.bone))")
            }
            .fixedSize()
        }
    }
    private static func fill(_ pen: Pen, _ r: CGRect, _ f: Part.Fill) {
        if f == .solid { pen.box(r, nil, fill: QS.text) }
        if f == .hatched { pen.hatch(r, Pen.loss, gap: 4) }
        pen.box(r, QS.dim)
    }

    static func outcomes(_ t: TimeMachine.Tally) -> ShareBar {
        ShareBar(parts: [.init(name: "Passed", count: t.pass), .init(name: "Failed", count: t.dead, fill: .hatched), .init(name: "Still running", count: t.open, fill: .empty)])
    }
}

// MARK: Kontoens kurve

/// Kontoens saldo efter hver lukket handel mod målet og gulvet, og under den faldet fra toppen
struct AccountChart: View {
    let run: TimeMachine.Run
    let setup: TimeMachine.Setup
    var height: CGFloat = 230
    @Environment(\.sheet) private var sheet
    @State private var at: Double?

    var body: some View {
        let size = setup.rules.size, marks = TimeMachine.curve(run, from: setup.fresh ? size : setup.balance, size: size)
        let axis = Profile.days(Double(run.start), Double(run.endDay)), gutter = QSFont.width("100,000", sheet.label) + 10
        VStack(alignment: .leading, spacing: 12) {
            Profile(label: "Balance from \(DayNo.text(run.start)) to \(DayNo.text(run.endDay)). The account \(run.end.word).", series: [.init(name: "Balance", points: points(marks, \.balance), stroke: .main, step: true)],
                    refs: goals(marks) + [.init(y: setup.rules.floor, label: "Loss floor", kind: .limit)], height: height, gutter: gutter, short: axis, long: Profile.day, show: { Fmt.money($0) }, axis: { v, _ in Fmt.number(v, digits: 0) }, shared: $at)
            Profile(label: "Drawdown from the highest balance", series: [.init(name: "Drawdown from the highest balance", points: points(marks, \.fall), stroke: .main, step: true)],
                    refs: [.init(y: 0, label: "", kind: .zero)], fall: true, height: 96, gutter: gutter, short: axis, long: Profile.day, show: { Fmt.pct($0, digits: 1) }, axis: { v, d in Fmt.pct(v, digits: d) }, shared: $at)
        }
    }

    /// To mærker samme dag bliver til det sidste, og en ny fase begynder efter et hul
    private func points(_ marks: [TimeMachine.Mark], _ get: (TimeMachine.Mark) -> Double) -> [Profile.Point] {
        var out: [Profile.Point] = [], phase = marks.first?.phase
        for m in marks {
            if m.phase != phase { out.append(.init(x: Double(m.day), y: nil)); phase = m.phase }
            out.append(.init(x: Double(m.day), y: get(m)))
        }
        return out
    }

    /// En ny challenge har ét mål i hver fase
    private func goals(_ marks: [TimeMachine.Mark]) -> [Profile.Ref] {
        let size = setup.rules.size
        // Stiplet er endnu ikke nået. Er målet nået, er det en hel streg.
        func goal(_ y: Double, _ label: String, _ phase: Int, from: Double? = nil, to: Double? = nil) -> Profile.Ref {
            let done = marks.contains { $0.phase == phase && $0.balance >= y }
            return .init(y: y, label: done ? "\(label), reached" : label, kind: done ? .mark : .target, from: from, to: to)
        }
        guard setup.fresh else { return setup.rules.goal.map { [goal($0, "Target", 1)] } ?? [] }
        let turn = marks.first { $0.phase == 2 }.map { Double($0.day) }
        return [goal(size * (1 + TimeMachine.goals.first / 100), "Target, phase 1", 1, to: turn)] + (turn.map { [goal(size * (1 + TimeMachine.goals.second / 100), "Target, phase 2", 2, from: $0)] } ?? [])
    }
}
