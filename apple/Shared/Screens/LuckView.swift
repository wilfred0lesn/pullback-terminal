// Heldmaskinen: tilfældige strategier på rigtige kurser. Den bedste vælges på første halvdel, og den anden halvdel er skjult, til man beder om den.
import Charts
import SwiftUI

struct LuckView: View {
    let market: Luck.Market
    @State private var tries = 1000
    @State private var seed = 1
    @State private var result: Luck.Result?
    @State private var revealed = false
    /// Hvor mange der er prøvet i den søgning, der er i gang
    @State private var done: Int?
    @State private var job: Task<Void, Never>?
    @Environment(\.qsRoom) private var room

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Panel("The machine") {
                VStack(alignment: .leading, spacing: 14) {
                    let layout = room == .narrow ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14)) : AnyLayout(HStackLayout(alignment: .bottom, spacing: 16))
                    layout {
                        Named(name: "Random strategies") { WideChoice(name: "Random strategies", options: [10, 100, 1000, 5000].map { ($0, Fmt.number(Double($0), digits: 0)) }, chosen: tries) { tries = $0; run() } }
                        Button(done == nil ? "Try new ones" : "Trying \(Fmt.number(Double(done ?? 0), digits: 0)) of \(Fmt.number(Double(tries), digits: 0))") { seed = Int.random(in: 1...999_999); run() }.buttonStyle(GoStyle()).frame(maxWidth: 300).disabled(done != nil)
                    }
                    Note("Each strategy gets a random rule, pair, direction and set of weekdays. They know nothing. The best one is picked only on prices before \(DayNo.text(split)), then it meets \(market.days.count - Luck.warm - market.cut) days it has not seen.")
                }
            }
            if let r = result { show(r) } else { Loading(name: "Random strategies") }
            LuckCheck()
        }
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
        let sym = market.prices[r.best.strategy.pair].sym
        KPIStrip([
            KPI("Best before the line", Fmt.r(r.best.before), "Highest t of \(Fmt.number(Double(r.tried), digits: 0))", tone: .sign(r.best.before)),
            KPI("Same one after", revealed ? Fmt.r(r.best.after) : "Hidden", revealed ? "On prices it had not seen" : "Show it below", tone: revealed ? .sign(r.best.after) : .quiet),
            KPI("Top 10, average", Fmt.r(r.topBefore), revealed ? "After: \(Fmt.r(r.topAfter)), \(r.topHeld) of \(r.top.count) made money" : "Before the line", tone: .plain),
            KPI("Link before and after", revealed ? r.link.map { Fmt.number($0) } ?? Fmt.missing : "Hidden", revealed ? r.link == nil ? "Needs at least 30 strategies" : "0 = none, 1 = the same" : "Correlation", tone: revealed && r.link != nil ? .plain : .quiet),
        ])
        Panel("The luckiest strategy", meta: "No. \(r.best.id + 1)") {
            VStack(alignment: .leading, spacing: 14) {
                Text(r.best.strategy.text(sym)).qsText(15, .semibold).fixedSize(horizontal: false, vertical: true)
                LuckCurve(result: r, days: Array(market.days[(Luck.warm - 1)...]), revealed: revealed)
                if revealed {
                    Text(r.collapsed ? "\(r.best.after > 0 ? "Most of the result" : "The result") did not last. It was chosen because it was lucky, and luck does not carry over." : "This one held up. It still knows nothing: with many tries, some also get lucky twice. Try new ones and see how rarely it happens.")
                        .qsText(14).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                } else {
                    Text("t = \(Fmt.number(r.best.t, digits: 1)) before the line. On its own that looks like \(r.best.t > 2 ? "a real edge" : "very little"). Would you trade it?").qsText(14).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                    Button("Show the unseen prices") { revealed = true }.buttonStyle(EdgeStyle())
                }
            }
        }
        if revealed, r.tried > 10 { LuckDots(result: r) }
    }
}

private struct LuckCurve: View {
    let result: Luck.Result
    let days: [Int]
    let revealed: Bool
    @Environment(\.qsRoom) private var room
    @State private var at: Date?
    private struct P: Identifiable { let id: Int; let date: Date; let v: Double }

    var body: some View {
        let all = zip(result.curve, days).enumerated().map { P(id: $0.offset, date: DayNo.date($0.element.1), v: $0.element.0) }, shown = revealed ? all : Array(all.prefix(result.cut + 1))
        let line = all[min(result.cut, all.count - 1)].date, on = shown.nearest(at) { $0.date } ?? shown[shown.count - 1]
        let low = min(0, shown.map(\.v).min() ?? 0), high = max(0, shown.map(\.v).max() ?? 1), pad = max(0.5, (high - low) * 0.08), end = all[all.count - 1].date
        VStack(alignment: .leading, spacing: 10) {
            Readout(time: DayNo.text(days[on.id]), values: [("Total", Fmt.r(on.v))])
            Chart {
                RectangleMark(xStart: .value("Line", line), xEnd: .value("End", end), yStart: .value("Low", low - pad), yEnd: .value("High", high + pad)).foregroundStyle(QS.base)
                RuleMark(y: .value("Zero", 0)).foregroundStyle(QS.edge).lineStyle(StrokeStyle(lineWidth: 1))
                ForEach(shown.prefix(result.cut + 1)) { LineMark(x: .value("Day", $0.date), y: .value("R", $0.v), series: .value("Part", "before")).foregroundStyle(QS.series[1]).lineStyle(StrokeStyle(lineWidth: 1.8, lineJoin: .round)) }
                // Begynder i det sidste kendte punkt, så linjen er hel
                ForEach(shown.dropFirst(result.cut)) { LineMark(x: .value("Day", $0.date), y: .value("R", $0.v), series: .value("Part", "after")).foregroundStyle(QS.series[0]).lineStyle(StrokeStyle(lineWidth: 1.8, lineJoin: .round)) }
                RuleMark(x: .value("Line", line)).foregroundStyle(QS.dim).lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
                    .annotation(position: .trailing, alignment: .top, spacing: 6) { Text(revealed ? "Unseen prices" : "Hidden").qsMono(10).foregroundStyle(QS.dim) }
                PointMark(x: .value("Day", on.date), y: .value("R", on.v)).foregroundStyle(on.id <= result.cut ? QS.series[1] : QS.series[0]).symbolSize(44)
            }
            .chartXScale(domain: all[0].date...end)
            .chartYScale(domain: (low - pad)...(high + pad))
            .chartXSelection(value: $at)
            .qsAxes(ticks: room == .narrow ? 3 : 5) { "\(Fmt.number($0, digits: 0))R" }
            .frame(height: room == .narrow ? 210 : 260)
            .accessibilityLabel("Total of the luckiest strategy: \(Fmt.r(result.best.before)) before the line" + (revealed ? ", \(Fmt.r(result.best.after)) after it" : ""))
        }
    }
}

/// Hver prik er en strategi: resultatet før stregen mod resultatet efter. Hang de sammen, ville prikkerne ligge på en skrå linje.
private struct LuckDots: View {
    let result: Luck.Result
    @Environment(\.qsRoom) private var room
    var body: some View {
        let top = Set(result.top.map(\.id)), rest = result.dots.filter { !top.contains($0.id) }
        Panel("Before against after", meta: result.dots.count < result.tried ? "\(result.dots.count) of \(Fmt.number(Double(result.tried), digits: 0)) shown" : "\(result.tried)") {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 16) { dot("The 10 best before", QS.series[0]); dot("The others", QS.series[1]) }
                Chart {
                    RuleMark(x: .value("Zero", 0)).foregroundStyle(QS.edge).lineStyle(StrokeStyle(lineWidth: 1))
                    RuleMark(y: .value("Zero", 0)).foregroundStyle(QS.edge).lineStyle(StrokeStyle(lineWidth: 1))
                    PointPlot(rest, x: .value("Before", \.before), y: .value("After", \.after)).foregroundStyle(QS.series[1].opacity(0.45)).symbolSize(14)
                    ForEach(result.top) { PointMark(x: .value("Before", $0.before), y: .value("After", $0.after)).foregroundStyle(QS.series[0]).symbolSize(44) }
                }
                .qsAxes(numbers: true) { "\(Fmt.number($0, digits: 0))R" }
                .frame(height: room == .narrow ? 240 : 280)
                .accessibilityLabel("Result before the line against after it, correlation \(Fmt.number(result.link))")
                Note("Left to right is the result in R before the line, up and down is the result after it. If the past said anything, the dots would lie along a rising line.")
            }
        }
    }
    private func dot(_ name: String, _ color: Color) -> some View { HStack(spacing: 6) { Circle().fill(color).frame(width: 6, height: 6); Text(name).qsText(11, .medium).foregroundStyle(QS.dim) }.accessibilityHidden(true) }
}

// MARK: Er det held?

/// Et resultat og antallet af forsøg bag det: hvor tit ville held alene se lige så godt ud?
private struct LuckCheck: View {
    @State private var win = 60.0
    @State private var gain = 1.0
    @State private var loss = 1.0
    @State private var trades = 100.0
    @State private var tested = 20.0
    @Environment(\.qsRoom) private var room

    var body: some View {
        let c = Luck.check(win: win / 100, gain: gain, loss: loss, trades: trades, tries: tested), tone: Tone = switch c.verdict { case .loss: .down; case .luck, .weak: .warn; case .strong: .up }
        Panel("Is it luck?") {
            VStack(alignment: .leading, spacing: 16) {
                Text("Enter any strategy's result, and how many versions were tried before it was picked.").qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                Columns(from: .mid) {
                    VStack(spacing: 0) {
                        dial("Win rate", $win, 5...95, 1) { Fmt.pct($0) }
                        dial("Average win", $gain, 0.1...5, 0.1) { "\(Fmt.number($0, digits: 1))R" }
                        dial("Average loss", $loss, 0.1...3, 0.1) { "\(Fmt.number($0, digits: 1))R" }
                        steps("Trades", $trades, [20, 50, 100, 200, 300, 500, 1000, 2000, 5000])
                        steps("Versions tried", $tested, [1, 5, 20, 100, 500, 1000, 5000, 10_000])
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.trailing, room == .narrow ? 0 : 20)
                    VStack(alignment: .leading, spacing: 14) {
                        VStack(alignment: .leading, spacing: 5) {
                            Text(c.verdict.title).qsText(20, .semibold).foregroundStyle(tone.color)
                            Text(c.verdict.text).qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                        }
                        Telemetry([
                            TelemetryRow("Average per trade", "\(Fmt.r(c.mean)), t \(Fmt.number(c.t, digits: 1))"),
                            TelemetryRow("Luck alone, one try", chance(c.one)),
                            TelemetryRow("Luck alone, best of \(Fmt.number(tested, digits: 0))", chance(c.best)),
                            TelemetryRow("Best worthless one averages", Fmt.r(max(0, c.luck))),
                            TelemetryRow("Trades needed", c.need.map { Fmt.number($0, digits: 0) } ?? "Cannot be shown", tone: c.need == nil ? .quiet : .plain),
                        ])
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
    }

    private func chance(_ p: Double) -> String { p < 0.001 ? "Under 0.1%" : p > 0.999 ? "Over 99.9%" : Fmt.share(p, digits: p < 0.1 ? 1 : 0) }

    private func dial(_ name: String, _ v: Binding<Double>, _ range: ClosedRange<Double>, _ step: Double, _ text: @escaping (Double) -> String) -> some View {
        HStack(spacing: 12) {
            Text(name).qsText(13).foregroundStyle(QS.dim).frame(width: 104, alignment: .leading)
            Slider(value: v, in: range) { Text(name) } onEditingChanged: { if !$0 { v.wrappedValue = (v.wrappedValue / step).rounded() * step } }.labelsHidden().tint(QS.dim).accessibilityValue(text(v.wrappedValue))
            Text(text(v.wrappedValue)).qsMono(13, .semibold).frame(width: 58, alignment: .trailing)
        }
        .frame(minHeight: 40)
    }
    /// Antal har runde trin, for afstanden fra 5 til 20 betyder mere end fra 5000 til 5015
    private func steps(_ name: String, _ v: Binding<Double>, _ all: [Double]) -> some View {
        let i = all.firstIndex(of: v.wrappedValue) ?? 0
        return dial(name, Binding(get: { Double(i) }, set: { v.wrappedValue = all[max(0, min(all.count - 1, Int($0.rounded())))] }), 0...Double(all.count - 1), 1) { Fmt.number(all[Int($0.rounded())], digits: 0) }
    }
}
