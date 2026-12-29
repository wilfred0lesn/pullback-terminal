// Candles med handlens niveauer. Kun lys og mørke: lyse dage lukkede op, grå lukkede ned. Se apple/DESIGN.md.
import SwiftUI

struct TradeChartView: View {
    let chart: TradeChart
    /// Uden z-felt og med færre dage, fx i menulinjens panel
    var compact = false
    var old = false
    var zIn: Double?
    /// Dagen under markøren
    @Binding var at: Int?

    @Environment(\.accessibilityReduceMotion) private var still
    @ScaledMetric(relativeTo: .footnote) private var unit: CGFloat = 1
    @State private var shown = false
    @State private var pointer: CGPoint?

    var body: some View {
        GeometryReader { g in
            let plan = CandlePlan(chart, g.size, compact: compact, unit: min(1.3, unit))
            CandleCanvas(plan: plan, old: old, zIn: zIn, pointer: pointer, reveal: shown || still ? 1 : 0, now: chart.price(.now) ?? 0)
                .contentShape(.rect)
                .onContinuousHover { p in
                    guard !compact else { return }
                    if case .active(let q) = p, q.x <= plan.right { pointer = q; at = plan.index(q.x) } else { pointer = nil; at = nil }
                }
        }
        .animation(still ? nil : .smooth(duration: 0.5), value: chart.price(.now))
        .onAppear { withAnimation(.easeOut(duration: 0.8)) { shown = true } }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(chart.spoken(old: old))
    }
}

/// Hvor alt står. Regnes kun om, når størrelsen eller tallene ændrer sig.
struct CandlePlan {
    let chart: TradeChart
    let size: CGSize
    let compact: Bool
    let unit: CGFloat
    /// Højre kant af candles, bunden af kursfeltet og z-feltets højde
    let right, bottom: CGFloat
    let zTop, zBottom: CGFloat
    let first: Int
    let step: CGFloat
    let lo, hi: Double

    init(_ chart: TradeChart, _ size: CGSize, compact: Bool, unit: CGFloat) {
        self.chart = chart; self.size = size; self.compact = compact; self.unit = unit
        right = max(60, size.width - (compact ? 104 : 116) * unit)
        let axis: CGFloat = compact ? 0 : 20 * unit, z: CGFloat = compact ? 0 : max(44, size.height * 0.17)
        zBottom = size.height - axis
        zTop = zBottom - z
        bottom = compact ? size.height : zTop - 8
        let air = compact ? 2 : 4, n = max(24, min(chart.bars.count, Int(right / (compact ? 6 : 8.5))))
        // Handlens første dag skal være med
        let count = max(n, chart.start.map { min(chart.bars.count, chart.bars.count - $0 + 6) } ?? 0)
        first = max(0, chart.bars.count - count)
        step = right / CGFloat(min(count, chart.bars.count) + air)
        let seen = chart.bars[first...]
        let all = seen.flatMap { [$0.l, $0.h] } + chart.levels.map(\.price)
        let a = all.min() ?? 0, b = all.max() ?? 1, pad = max((b - a) * 0.07, abs(b) * 1e-5)
        lo = a - pad; hi = b + pad
    }

    func x(_ i: Int) -> CGFloat { (CGFloat(i - first) + 0.5) * step }
    func y(_ p: Double) -> CGFloat { bottom * CGFloat((hi - p) / (hi - lo)) }
    func price(_ y: CGFloat) -> Double { hi - Double(y / bottom) * (hi - lo) }
    func index(_ x: CGFloat) -> Int { max(first, min(chart.bars.count - 1, first + Int(x / step))) }
}

private struct CandleCanvas: View, Animatable {
    let plan: CandlePlan
    let old: Bool
    let zIn: Double?
    let pointer: CGPoint?
    /// 0–1: candles kommer frem fra venstre, når diagrammet vises
    var reveal: Double
    /// Kursen nu glider til sin nye plads
    var now: Double
    var animatableData: AnimatablePair<Double, Double> {
        get { .init(reveal, now) }
        set { reveal = newValue.first; now = newValue.second }
    }

    var body: some View {
        Canvas { c, _ in
            grid(c)
            zone(c)
            var ink = c
            ink.clip(to: Path(CGRect(x: 0, y: 0, width: plan.right * reveal, height: plan.size.height)))
            line(ink, \.mean, QS.dim.opacity(0.8), dash: QS.thirdDash)
            line(ink, \.exit, QS.bone.opacity(0.5), dash: [])
            candles(ink)
            if !plan.compact { depth(ink) }
            levels(c)
            if let pointer { crosshair(c, pointer) }
        }
    }

    private var chart: TradeChart { plan.chart }
    private var range: Range<Int> { plan.first..<chart.bars.count }
    private var small: CGFloat { (plan.compact ? 9.5 : 10.5) * plan.unit }
    private func text(_ s: String, _ color: Color, _ weight: Font.Weight = .medium) -> Text { Text(s).font(.system(size: small, weight: weight, design: .monospaced)).foregroundStyle(color) }
    private func across(_ c: GraphicsContext, _ y: CGFloat, from: CGFloat = 0, _ color: Color, _ width: CGFloat = 1, dash: [CGFloat] = []) {
        c.stroke(Path { $0.move(to: CGPoint(x: from, y: y)); $0.addLine(to: CGPoint(x: plan.right, y: y)) }, with: .color(color), style: StrokeStyle(lineWidth: width, dash: dash))
    }

    private func levelY(_ l: TradeChart.Level) -> CGFloat { plan.y(l.kind == .now ? now : l.price) }
    /// Mærkernes højde og deres plads
    private var tag: CGFloat { (plan.compact ? 15 : 18) * plan.unit }
    private var tags: [(level: TradeChart.Level, line: CGFloat, label: CGFloat)] {
        let ys = chart.levels.map(levelY), put = TradeChart.spread(ys.map(Double.init), gap: Double(tag + 2), in: Double(tag / 2)...Double(plan.bottom - tag / 2))
        return chart.levels.indices.map { (chart.levels[$0], ys[$0], CGFloat(put[$0])) }
    }

    private func grid(_ c: GraphicsContext) {
        let busy = tags.map(\.label)
        if !plan.compact {
            for p in TradeChart.ticks(plan.lo, plan.hi, count: max(2, Int(plan.bottom / 52))) {
                let y = plan.y(p)
                across(c, y, QS.rule, 0.5)
                if y > small, y < plan.bottom - small / 2, !busy.contains(where: { abs($0 - y) < tag * 0.85 }) { c.draw(text(Fmt.price(p, digits: chart.digits), QS.dim), at: CGPoint(x: plan.size.width - 6, y: y), anchor: .trailing) }
            }
            // En streg, hver gang måneden skifter
            var last = -CGFloat.infinity
            for i in range where i > plan.first && DayNo.parts(chart.bars[i].day).m != DayNo.parts(chart.bars[i - 1].day).m {
                let x = plan.x(i) - plan.step / 2
                c.stroke(Path { $0.move(to: CGPoint(x: x, y: 0)); $0.addLine(to: CGPoint(x: x, y: plan.zBottom)) }, with: .color(QS.rule), lineWidth: 0.5)
                if x - last > 54 * plan.unit, x < plan.right - 24 { c.draw(text(String(DayNo.monthText(chart.bars[i].day).prefix(3)), QS.dim), at: CGPoint(x: x + 4, y: plan.zBottom + 11 * plan.unit), anchor: .leading); last = x }
            }
        }
        c.stroke(Path { $0.move(to: CGPoint(x: plan.right, y: 0)); $0.addLine(to: CGPoint(x: plan.right, y: plan.zBottom)) }, with: .color(QS.rule), lineWidth: 1)
    }

    /// Fladen fra entry til stop er det, handlen kan koste
    private func zone(_ c: GraphicsContext) {
        guard let stop = chart.price(.stop), let from = chart.price(.entry) ?? chart.price(.now) else { return }
        let x = chart.start.map { max(0, plan.x($0) - plan.step / 2) } ?? 0, a = plan.y(from), b = plan.y(stop)
        c.fill(Path(CGRect(x: x, y: min(a, b), width: plan.right - x, height: abs(a - b))), with: .color(QS.bone.opacity(0.045)))
    }

    private func line(_ c: GraphicsContext, _ value: KeyPath<TradeChart.Bar, Double?>, _ color: Color, dash: [CGFloat]) {
        var p = Path(), on = false
        for i in range {
            guard let v = chart.bars[i][keyPath: value] else { on = false; continue }
            let q = CGPoint(x: plan.x(i), y: min(plan.bottom, max(0, plan.y(v))))
            if on { p.addLine(to: q) } else { p.move(to: q); on = true }
        }
        c.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: 1, lineJoin: .round, dash: dash))
    }

    private func candles(_ c: GraphicsContext) {
        let w = max(2, (plan.step * 0.66).rounded())
        for i in range {
            let b = chart.bars[i], close = b.live ? now : b.c, up = close >= b.o, ink = up ? QS.bone : Color(hex: 0x667080), x = plan.x(i)
            c.fill(Path(CGRect(x: x - 0.5, y: plan.y(max(b.h, close)), width: 1, height: max(1, plan.y(min(b.l, close)) - plan.y(max(b.h, close))))), with: .color(ink))
            let top = plan.y(max(b.o, close)), body = CGRect(x: x - w / 2, y: top, width: w, height: max(1, plan.y(min(b.o, close)) - top))
            // Dagen i gang er hul: den er ikke lukket endnu
            if b.live { c.fill(Path(body), with: .color(QS.panel)); c.stroke(Path(body.insetBy(dx: 0.5, dy: min(0.5, body.height / 3))), with: .color(ink), lineWidth: 1) } else { c.fill(Path(body), with: .color(ink)) }
        }
        guard chart.side != 0, let s = chart.start, s >= plan.first else { return }
        // Pilen peger den vej, handlen går
        let long = chart.side > 0, b = chart.bars[s], y = long ? min(plan.bottom - 9, plan.y(b.l) + 7) : max(9, plan.y(b.h) - 7), d: CGFloat = long ? 1 : -1, x = plan.x(s)
        c.fill(Path { $0.move(to: CGPoint(x: x, y: y)); $0.addLine(to: CGPoint(x: x - 5, y: y + 8 * d)); $0.addLine(to: CGPoint(x: x + 5, y: y + 8 * d)); $0.closeSubpath() }, with: .color(QS.bone))
        if !plan.compact {
            c.draw(text(chart.isSignal ? "Signal" : long ? "Bought" : "Sold", QS.bone, .semibold), at: CGPoint(x: min(x, plan.right - 26), y: y + 17 * d))
        }
    }

    /// Afstanden til gennemsnittet i ATR. Lys, når den er stor nok til et signal.
    private func depth(_ c: GraphicsContext) {
        let limit = zIn ?? 1.5, top = max(2.5, range.compactMap { chart.bars[$0].z.map(abs) }.max() ?? 0), mid = (plan.zTop + plan.zBottom) / 2, half = (plan.zBottom - plan.zTop) / 2 - 2, w = max(1, plan.step * 0.66)
        across(c, plan.zTop - 4, QS.rule)
        across(c, mid, QS.edge, 0.5)
        for s in [-1.0, 1] { across(c, mid - CGFloat(s * limit / top) * half, QS.dim.opacity(0.5), 0.5, dash: [2, 3]) }
        for i in range {
            guard let z = chart.bars[i].z else { continue }
            let h = CGFloat(abs(z) / top) * half
            c.fill(Path(CGRect(x: plan.x(i) - w / 2, y: z > 0 ? mid - h : mid, width: w, height: max(0.5, h))), with: .color(abs(z) >= limit ? QS.bone : Color(hex: 0x3A424E)))
        }
        c.draw(text("Depth", QS.dim), at: CGPoint(x: plan.right + 10, y: mid), anchor: .leading)
    }

    private func levels(_ c: GraphicsContext) {
        for t in tags {
            let strong = t.level.kind == .stop || t.level.kind == .entry, isNow = t.level.kind == .now
            across(c, t.line, strong ? QS.bone.opacity(t.level.kind == .stop ? 0.95 : 0.6) : QS.dim, strong ? 1 : 0.8, dash: isNow ? [1, 3] : strong ? [] : [5, 4])
            let left = plan.right + 9, box = CGRect(x: left, y: t.label - tag / 2, width: plan.size.width - left - 2, height: tag)
            c.stroke(Path { $0.move(to: CGPoint(x: plan.right, y: t.line)); $0.addLine(to: CGPoint(x: left, y: t.label)) }, with: .color(strong ? QS.bone.opacity(0.6) : QS.dim), lineWidth: 0.8)
            c.fill(Path(roundedRect: box, cornerRadius: 3), with: .color(strong ? QS.bone : QS.raised))
            if !strong { c.stroke(Path(roundedRect: box.insetBy(dx: 0.5, dy: 0.5), cornerRadius: 3), with: .color(QS.edge), lineWidth: 1) }
            let ink = strong ? QS.bg : isNow && old ? QS.amber : QS.bone
            c.draw(text(isNow && old ? "Old" : t.level.kind.rawValue, ink.opacity(strong ? 0.75 : 0.7)), at: CGPoint(x: box.minX + 5, y: box.midY), anchor: .leading)
            c.draw(text(Fmt.price(isNow ? now : t.level.price, digits: chart.digits), ink, .bold), at: CGPoint(x: box.maxX - 5, y: box.midY), anchor: .trailing)
        }
    }

    private func crosshair(_ c: GraphicsContext, _ p: CGPoint) {
        let i = plan.index(p.x), x = plan.x(i), dots = StrokeStyle(lineWidth: 1, dash: [1, 3])
        c.stroke(Path { $0.move(to: CGPoint(x: x, y: 0)); $0.addLine(to: CGPoint(x: x, y: plan.zBottom)) }, with: .color(QS.bone.opacity(0.6)), style: dots)
        let day = c.resolve(text(DayNo.text(chart.bars[i].day), QS.bone, .semibold)), w = day.measure(in: plan.size).width + 12, at = max(w / 2, min(plan.right - w / 2, x))
        let label = CGRect(x: at - w / 2, y: plan.zBottom + 2, width: w, height: 17 * plan.unit)
        c.fill(Path(roundedRect: label, cornerRadius: 3), with: .color(QS.raised))
        c.draw(day, at: CGPoint(x: label.midX, y: label.midY))
        guard p.y <= plan.bottom else { return }
        across(c, p.y, QS.bone.opacity(0.6), 1, dash: [1, 3])
        let box = CGRect(x: plan.right + 9, y: p.y - tag / 2, width: plan.size.width - plan.right - 11, height: tag)
        c.fill(Path(roundedRect: box, cornerRadius: 3), with: .color(Color(hex: 0x2A313C)))
        c.draw(text(Fmt.price(plan.price(p.y), digits: chart.digits), QS.bone, .bold), at: CGPoint(x: box.maxX - 5, y: box.midY), anchor: .trailing)
    }
}
