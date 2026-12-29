// Heldmaskinen: tilfældige strategier på rigtige kurser. Den bedste vælges på første halvdel, og den anden halvdel er skjult, til man beder om den.
import SwiftUI

struct LuckView: View {
    let market: Luck.Market
    let size: CGSize
    @State private var tries = 1000
    @State private var seed = 1
    @State private var result: Luck.Result?
    @State private var revealed = false
    /// Hvor mange der er prøvet i den søgning, der er i gang
    @State private var done: Int?
    @State private var job: Task<Void, Never>?
    @Environment(\.sheet) private var sheet

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Area("The machine") {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .bottom, spacing: 24) {
                        Named(name: "Random strategies") { WideChoice(name: "Random strategies", options: [10, 100, 1000, 5000].map { ($0, Fmt.number(Double($0), digits: 0)) }, chosen: tries) { tries = $0; run() } }
                        Button(done == nil ? "Try new ones" : "Trying \(Fmt.number(Double(done ?? 0), digits: 0)) of \(Fmt.number(Double(tries), digits: 0))") { seed = Int.random(in: 1...999_999); run() }.buttonStyle(EdgeStyle()).disabled(done != nil)
                    }
                    Note("Each strategy gets a random rule, pair, direction and set of weekdays. They know nothing. The best one is picked only on prices before \(DayNo.text(split)), then it meets \(market.days.count - Luck.warm - market.cut) days it has not seen.")
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            if let r = result { show(r) } else { Loading(name: "Random strategies") }
            LuckCheck(size: size)
        }
        .containerValue(\.flush, true)
        .task(id: market.days.last) { run() }
        .onDisappear { job?.cancel(); done = nil }
    }

    private var split: Int { market.days[Luck.warm + market.cut] }

    /// I bidder, så skærmen kan vise fremgang, og en ny søgning kan stoppe den gamle
    private func run() {
        job?.cancel()
        let n = tries, s = seed, m = market
        revealed = false
        done = 0
        job = Task {
            var all: [Luck.Found] = []
            all.reserveCapacity(n)
            for from in stride(from: 0, to: n, by: 250) {
                all += await Luck.searched(m, seed: s, from..<min(n, from + 250))
                if Task.isCancelled { return }
                done = all.count
            }
            result = Luck.Result(all, m)
            done = nil
        }
    }

    @ViewBuilder private func show(_ r: Luck.Result) -> some View {
        if size.width >= 860 {
            HStack(alignment: .top, spacing: 0) {
                best(r)
                Hairline(vertical: true)
                top(r).frame(width: min(sheet.column, size.width * 0.36))
            }
            .fixedSize(horizontal: false, vertical: true)
        } else { best(r); top(r) }
        if revealed, r.tried > 10 { LuckDots(result: r) }
    }

    private func best(_ r: Luck.Result) -> some View {
        Area("The luckiest of \(Fmt.number(Double(r.tried), digits: 0))", note: "No. \(r.best.id + 1), highest t") {
            VStack(alignment: .leading, spacing: 12) {
                Text(r.best.strategy.text(market.prices[r.best.strategy.pair].sym)).qsText(16).fixedSize(horizontal: false, vertical: true)
                LuckCurve(result: r, days: Array(market.days[(Luck.warm - 1)...]), revealed: revealed).frame(height: size.width < 620 ? 230 : max(250, min(430, size.height - 420)))
                if revealed {
                    Text(r.collapsed ? "\(r.best.after > 0 ? "Most of the result" : "The result") did not last. It was chosen because it was lucky, and luck does not carry over." : "This one held up. It still knows nothing: with many tries, some also get lucky twice. Try new ones and see how rarely it happens.")
                        .qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                } else {
                    let layout = size.width < 620 ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10)) : AnyLayout(HStackLayout(spacing: 20))
                    layout {
                        Button("Show the unseen prices") { revealed = true }.buttonStyle(GoStyle()).frame(width: 240)
                        Text("t = \(Fmt.number(r.best.t, digits: 1)) before the line. On its own that looks like \(r.best.t > 2 ? "a real edge" : "very little"). Would you trade it?").qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
    }

    private struct Top: Identifiable { let id: Int; let place, pair, before, after: String }

    /// De ti bedste før stregen, og hvad de gav bagefter
    private func top(_ r: Luck.Result) -> some View {
        let hidden = "hidden"
        let rows = r.top.enumerated().map { i, f in Top(id: f.id, place: "\(i + 1)", pair: market.prices[f.strategy.pair].sym, before: Fmt.r(f.before), after: revealed ? Fmt.r(f.after) : hidden) }
            + [Top(id: -1, place: "", pair: "Average", before: Fmt.r(r.topBefore), after: revealed ? Fmt.r(r.topAfter) : hidden)]
        return Area("The \(r.top.count) best before the line", padded: false) {
            PartsTable(columns: [PartsColumn("No.", 28, right: false), PartsColumn("Pair", right: false), PartsColumn("Before", 80), PartsColumn("After", 80)], rows: rows, chosen: r.best.id, height: 28) { t, i in
                switch i {
                case 0: Text(t.place).foregroundStyle(QS.dim)
                case 1: Text(t.pair).foregroundStyle(QS.bone)
                case 2: num(t.before).foregroundStyle(QS.bone)
                default: num(t.after).foregroundStyle(revealed ? QS.bone : QS.dim)
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                Telemetry([
                    TelemetryRow("Made money after the line", revealed ? "\(r.topHeld) of \(r.top.count)" : "Hidden", tone: revealed ? .plain : .quiet),
                    TelemetryRow("Link before and after, all", revealed ? r.link.map { QS.minus(Fmt.number($0)) } ?? Fmt.missing : "Hidden", tone: revealed && r.link != nil ? .plain : .quiet),
                ])
                Note(revealed && r.link == nil ? "The link needs at least 30 strategies." : "The link is a correlation: 0 is none, 1 is the same.")
            }
            .padding(.horizontal, sheet.pad).padding(.vertical, 8)
        }
    }
}

/// Den bedstes samlede resultat. Det til venstre for stregen er det, den blev valgt på; resten er skjult, til man beder om det.
private struct LuckCurve: View {
    let result: Luck.Result
    let days: [Int]
    let revealed: Bool
    @Environment(\.sheet) private var sheet
    @State private var at: Int?

    private struct Plot {
        let r: CGRect, count: Int, lo: Double, hi: Double
        func x(_ i: Int) -> CGFloat { r.minX + CGFloat(i) / CGFloat(max(1, count - 1)) * r.width }
        func y(_ v: Double) -> CGFloat { Draw.mix(r.maxY, r.minY, (v - lo) / (hi - lo)) }
        func index(_ x: CGFloat) -> Int { Int((Double((x - r.minX) / r.width) * Double(count - 1)).rounded()) }
    }
    private var shown: [Double] { revealed ? result.curve : Array(result.curve.prefix(result.cut + 1)) }
    private func plot(_ s: CGSize) -> Plot {
        // Skalaen kendes kun fra det, der må ses. Ellers ville den røbe resten.
        let lo = min(0, shown.min() ?? 0), hi = max(0, shown.max() ?? 1), air = max(0.5, (hi - lo) * 0.08), left = QSFont.width("+100 R", sheet.label) + 10
        return Plot(r: CGRect(x: left, y: 34, width: max(80, s.width - left - 76), height: max(60, s.height - 60)), count: result.curve.count, lo: lo - air, hi: hi + air)
    }

    var body: some View {
        GeometryReader { g in
            let p = plot(g.size)
            Canvas { c, s in draw(Pen(c: c, sheet: sheet), p, s) }
                .contentShape(.rect)
                .onContinuousHover { if case .active(let q) = $0, q.x >= p.r.minX - 4 { at = max(0, min(shown.count - 1, p.index(q.x))) } else { at = nil } }
                #if os(iOS)
                .simultaneousGesture(DragGesture(minimumDistance: 10).onChanged { at = max(0, min(shown.count - 1, p.index($0.location.x))) }.onEnded { _ in at = nil })
                #endif
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Total of the luckiest strategy: \(Fmt.r(result.best.before)) before the line" + (revealed ? ", \(Fmt.r(result.best.after)) after it" : ". What came after is hidden"))
        .accessibilityValue(at.map { "\(DayNo.text(days[$0])), \(Fmt.r(shown[$0]))" } ?? "")
        .accessibilityAdjustableAction { at = max(0, min(shown.count - 1, (at ?? shown.count - 1) + ($0 == .increment ? 5 : -5))) }
    }

    private func draw(_ pen: Pen, _ p: Plot, _ s: CGSize) {
        let r = p.r, step = Profile.Plot.nice(p.hi - p.lo, max(2, Double(r.height) / 48)), digits = Draw.digits(step, max: 1), cut = p.x(result.cut)
        for v in Profile.Plot.ticks(p.lo, p.hi, step) {
            if v == 0 { pen.h(p.y(0), r.minX, r.maxX, QS.dim, dash: QS.centre) } else { pen.h(p.y(v), r.minX, r.maxX, Pen.grid) }
            pen.text(v == 0 ? "0" : (v > 0 ? "+" : "") + Fmt.number(v, digits: digits) + " R", r.minX - 8, p.y(v), QS.dim, .right)
        }
        pen.h(r.maxY, r.minX, r.maxX)
        // Måneder langs bunden
        var last = "", from: CGFloat = -100
        for (i, d) in days.enumerated().dropFirst() {
            let t = String(DayNo.monthText(d).prefix(3))
            if t != last, !last.isEmpty, p.x(i) - from > 46, p.x(i) < r.maxX - 24 { pen.v(p.x(i), r.maxY, r.maxY + 5, QS.dim); pen.text(t, p.x(i) + 4, r.maxY + 14, QS.dim); from = p.x(i) }
            last = t
        }
        // De to perioder
        let a = "Chosen on these, to \(DayNo.text(days[result.cut]))", b = "Unseen, to \(DayNo.text(days[days.count - 1]))"
        pen.dimH(12, r.minX, cut, cut - r.minX > pen.width(a) + 34 ? a : "Chosen here")
        pen.dimH(12, cut, r.maxX, r.maxX - cut > pen.width(b) + 34 ? b : "Unseen")
        pen.v(cut, 4, r.maxY, QS.dim)
        if !revealed { pen.text("Hidden", (cut + r.maxX) / 2, r.midY, QS.dim, size: sheet.data, .middle) }
        pen.poly(shown.enumerated().map { CGPoint(x: p.x($0.offset), y: p.y($0.element)) }, QS.bone, 2)
        // Hvad det gav før og efter
        let end = p.y(result.curve[min(result.cut, result.curve.count - 1)])
        pen.dimV(cut - 30, p.y(0), end, [Fmt.r(result.best.before)], below: result.best.before < 0)
        if revealed, let final = shown.last {
            let x = r.maxX + 34
            pen.h(end, cut, x + 8); pen.h(p.y(final), r.maxX, x + 8)
            pen.dimV(x, end, p.y(final), [Fmt.r(result.best.after)], below: final < result.curve[result.cut])
        }
        if let at, shown.indices.contains(at) {
            let q = CGPoint(x: p.x(at), y: p.y(shown[at])), text = "\(DayNo.text(days[at]))  \(Fmt.r(shown[at]))", left = q.x + pen.width(text) + 16 > s.width
            pen.v(q.x, r.minY, r.maxY, QS.dim)
            pen.dot(q, 3.4)
            pen.text(text, left ? q.x - 10 : q.x + 10, r.minY + 10, QS.bone, left ? .right : .left, on: QS.bg)
        }
    }
}

/// Hver prik er en strategi: resultatet før stregen mod resultatet efter. Hang de sammen, ville prikkerne ligge på en skrå linje.
private struct LuckDots: View {
    let result: Luck.Result
    @Environment(\.sheet) private var sheet
    var body: some View {
        let top = Set(result.top.map(\.id)), rest = result.dots.filter { !top.contains($0.id) }
        Area("Before against after", note: result.dots.count < result.tried ? "\(result.dots.count) of \(Fmt.number(Double(result.tried), digits: 0)) shown" : "\(result.tried)") {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 16) { name("the 10 best before", false); name("the others", true) }.accessibilityHidden(true)
                Canvas { c, s in
                    let pen = Pen(c: c, sheet: sheet), r = CGRect(x: 48, y: 8, width: s.width - 60, height: s.height - 44)
                    let xs = result.dots.map(\.before), ys = result.dots.map(\.after), a = min(0, xs.min() ?? -1), b = max(0, xs.max() ?? 1), lo = min(0, ys.min() ?? -1), hi = max(0, ys.max() ?? 1), ax = (b - a) * 0.04 + 0.1, ay = (hi - lo) * 0.06 + 0.1
                    func x(_ v: Double) -> CGFloat { Draw.mix(r.minX, r.maxX, (v - a + ax) / (b - a + ax * 2)) }
                    func y(_ v: Double) -> CGFloat { Draw.mix(r.maxY, r.minY, (v - lo + ay) / (hi - lo + ay * 2)) }
                    func text(_ v: Double, _ step: Double) -> String { v == 0 ? "0" : (v > 0 ? "+" : "") + Fmt.number(v, digits: Draw.digits(step, max: 1)) + " R" }
                    let sx = Profile.Plot.nice(b - a, max(2, Double(r.width) / 90)), sy = Profile.Plot.nice(hi - lo, max(2, Double(r.height) / 48))
                    for v in Profile.Plot.ticks(a - ax, b + ax, sx) { pen.v(x(v), r.minY, r.maxY, v == 0 ? QS.dim : Pen.grid, dash: v == 0 ? QS.centre : []); pen.text(text(v, sx), x(v), r.maxY + 13, QS.dim, .middle) }
                    for v in Profile.Plot.ticks(lo - ay, hi + ay, sy) { pen.h(y(v), r.minX, r.maxX, v == 0 ? QS.dim : Pen.grid, dash: v == 0 ? QS.centre : []); pen.text(text(v, sy), r.minX - 8, y(v), QS.dim, .right) }
                    for d in rest { pen.dot(CGPoint(x: x(d.before), y: y(d.after)), 1.6, QS.edge) }
                    for d in result.top { pen.dot(CGPoint(x: x(d.before), y: y(d.after)), 3.6) }
                    pen.text("before the line", r.maxX, r.maxY + 29, QS.text, .right)
                }
                .frame(height: 280)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Result before the line against after it, correlation \(Fmt.number(result.link))")
                Note("Left to right is the result in R before the line, up and down is the result after it. If the past said anything, the dots would lie along a rising line.")
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
    private func name(_ s: String, _ small: Bool) -> some View {
        HStack(spacing: 6) { Circle().fill(small ? QS.edge : QS.bone).frame(width: small ? 4 : 7, height: small ? 4 : 7).frame(width: 8); Text(s).qsLabel().foregroundStyle(QS.text) }
    }
}

// MARK: Er det held?

/// Et resultat og antallet af forsøg bag det: hvor tit ville held alene se lige så godt ud?
private struct LuckCheck: View {
    @State private var win = 60.0
    @State private var gain = 1.0
    @State private var loss = 1.0
    @State private var trades = 100.0
    @State private var tested = 20.0
    let size: CGSize

    var body: some View {
        let c = Luck.check(win: win / 100, gain: gain, loss: loss, trades: trades, tries: tested)
        Area("Is it luck?") {
            VStack(alignment: .leading, spacing: 12) {
                Text("Enter any strategy's result, and how many versions were tried before it was picked.").qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                if size.width >= 760 {
                    HStack(alignment: .top, spacing: 36) { dials.frame(maxWidth: .infinity); answer(c).frame(maxWidth: .infinity, alignment: .leading) }
                } else { dials; answer(c) }
            }
        }
    }

    private var dials: some View {
        VStack(spacing: 0) {
            dial("Win rate", $win, 5...95, 1) { Fmt.pct($0) }
            dial("Average win", $gain, 0.1...5, 0.1) { "\(Fmt.number($0, digits: 1)) R" }
            dial("Average loss", $loss, 0.1...3, 0.1) { "\(Fmt.number($0, digits: 1)) R" }
            steps("Trades", $trades, [20, 50, 100, 200, 300, 500, 1000, 2000, 5000])
            steps("Versions tried", $tested, [1, 5, 20, 100, 500, 1000, 5000, 10_000])
        }
    }

    private func answer(_ c: Luck.Check) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(c.verdict.title).qsText(18)
                Text(c.verdict.text).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
            }
            LuckScale(mean: c.mean, luck: max(0, c.luck), tried: tested).frame(height: 94)
            Telemetry([
                TelemetryRow("Average per trade", QS.minus("\(Fmt.r(c.mean)), t \(Fmt.number(c.t, digits: 1))")),
                TelemetryRow("Luck alone, one try", chance(c.one)),
                TelemetryRow("Luck alone, best of \(Fmt.number(tested, digits: 0))", chance(c.best)),
                TelemetryRow("Best worthless one averages", Fmt.r(max(0, c.luck))),
                TelemetryRow("Trades needed", c.need.map { Fmt.number($0, digits: 0) } ?? "Cannot be shown", tone: c.need == nil ? .quiet : .plain),
            ])
        }
    }

    private func chance(_ p: Double) -> String { p < 0.001 ? "Under 0.1%" : p > 0.999 ? "Over 99.9%" : Fmt.share(p, digits: p < 0.1 ? 1 : 0) }

    private func dial(_ name: String, _ v: Binding<Double>, _ range: ClosedRange<Double>, _ step: Double, _ text: @escaping (Double) -> String) -> some View {
        HStack(spacing: 14) {
            Text(name).qsText(13).foregroundStyle(QS.text).frame(width: 104, alignment: .leading)
            Dial(name: name, value: v, range: range, step: step, text: text)
            Text(text(v.wrappedValue)).qsText(16).frame(width: 62, alignment: .trailing).accessibilityHidden(true)
        }
    }
    /// Antal har runde trin, for afstanden fra 5 til 20 betyder mere end fra 5000 til 5015
    private func steps(_ name: String, _ v: Binding<Double>, _ all: [Double]) -> some View {
        let i = all.firstIndex(of: v.wrappedValue) ?? 0
        return dial(name, Binding(get: { Double(i) }, set: { v.wrappedValue = all[max(0, min(all.count - 1, Int($0.rounded())))] }), 0...Double(all.count - 1), 1) { Fmt.number(all[Int($0.rounded())], digits: 0) }
    }
}

/// Dit gennemsnit og det, den bedste af lige så mange værdiløse strategier typisk får, på samme akse ud fra nul
private struct LuckScale: View {
    let mean, luck, tried: Double
    @Environment(\.sheet) private var sheet
    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c, sheet: sheet), lo = min(0, mean), hi = max(mean, luck, 0.05), air = (hi - lo) * 0.12, y: CGFloat = 48
            func x(_ v: Double) -> CGFloat { Draw.mix(0, s.width, (v - lo + air) / (hi - lo + air * 2)) }
            pen.h(y, 0, s.width, QS.dim)
            pen.v(x(0), 14, y + 8, QS.dim, dash: QS.centre)
            pen.text("0", x(0), y + 18, QS.dim, .middle)
            pen.v(x(luck), 24, y + 6, QS.bone, dash: QS.ahead)
            pen.v(x(mean), 24, y + 6, QS.bone, 4)
            // Afstanden mellem de to
            let gap = Fmt.r(mean - luck), left = min(x(mean), x(luck)), wide = abs(x(mean) - x(luck))
            if wide > pen.width(gap) + 34 { pen.dimH(34, x(luck), x(mean), gap) } else if left > pen.width(gap) + 10 { pen.text(gap, left - 8, 34, QS.bone, .right, italic: true, on: QS.bg) }
            func put(_ t: String, _ v: Double, _ at: CGFloat, _ ink: Color) { let w = pen.width(t) / 2; pen.text(t, max(w, min(s.width - w, x(v))), at, ink, .middle) }
            put("yours", mean, 12, QS.bone)
            put("luck, best of \(Fmt.number(tried, digits: 0))", luck, y + 34, QS.text)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Your average \(Fmt.r(mean)). By luck alone the best of \(Fmt.number(tried, digits: 0)) worthless strategies averages \(Fmt.r(luck)).")
    }
}

/// En skala med et mærke, der kan trækkes. Pilene flytter ét trin ad gangen.
private struct Dial: View {
    let name: String
    @Binding var value: Double
    let range: ClosedRange<Double>
    let step: Double
    let text: (Double) -> String
    @FocusState private var focused: Bool
    #if os(iOS)
    private let tall: CGFloat = 44
    #else
    private let tall: CGFloat = 32
    #endif

    private func set(_ v: Double) { value = max(range.lowerBound, min(range.upperBound, (v / step).rounded() * step)) }
    var body: some View {
        GeometryReader { g in
            Canvas { c, s in
                let pen = Pen(c: c), m = s.height / 2, w = s.width - 8, x = 4 + w * CGFloat((value - range.lowerBound) / (range.upperBound - range.lowerBound)), count = min(30, Int(((range.upperBound - range.lowerBound) / step).rounded()))
                for i in 0...max(1, count) { pen.v(4 + w * CGFloat(i) / CGFloat(max(1, count)), m, m + 5, QS.edge) }
                pen.h(m, 4, s.width - 4, QS.dim)
                pen.h(m, 4, x, QS.bone, 2)
                pen.v(x, m - 8, m + 8, QS.bone, 4)
                if focused { pen.box(CGRect(x: 0.5, y: 2.5, width: s.width - 1, height: s.height - 5), QS.bone) }
            }
            .contentShape(.rect)
            .gesture(DragGesture(minimumDistance: 0).onChanged { set(range.lowerBound + Double(($0.location.x - 4) / max(1, g.size.width - 8)) * (range.upperBound - range.lowerBound)) })
        }
        .frame(height: tall)
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .onKeyPress(.leftArrow) { set(value - step); return .handled }
        .onKeyPress(.rightArrow) { set(value + step); return .handled }
        .accessibilityElement()
        .accessibilityLabel(name)
        .accessibilityValue(text(value))
        .accessibilityAdjustableAction { set(value + ($0 == .increment ? step : -step)) }
    }
}
