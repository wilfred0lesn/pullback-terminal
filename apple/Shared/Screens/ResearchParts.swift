// Fælles dele til Lab og Simulators: valg der må rulle, kontoens kurve mod mål og gulv, og andele som én bjælke.
import Charts
import SwiftUI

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

extension Fmt {
    /// Med år: forskningen går mange år tilbage. "2026-11-13" → "13 Nov 2026"
    static func longDay(_ iso: String) -> String { DayNo.parse(String(iso.prefix(10))).map(DayNo.text) ?? iso }
}

/// Navnet over et valg eller et felt
struct Named<Content: View>: View {
    let name: String
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(name).qsLabel(9.5).foregroundStyle(QS.dim).accessibilityHidden(true)
            content
        }
    }
}

/// Andele af en helhed som én bjælke. Tallene står altid under den, så farven ikke er alene.
struct ShareBar: View {
    struct Part: Identifiable { let name: String; let count: Int; let color: Color; var id: String { name } }
    let parts: [Part]
    private var total: Int { max(1, parts.reduce(0) { $0 + $1.count }) }

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            GeometryReader { g in
                HStack(spacing: 1) {
                    ForEach(parts.filter { $0.count > 0 }) { p in Rectangle().fill(p.color).frame(width: max(2, (g.size.width - CGFloat(parts.count)) * CGFloat(p.count) / CGFloat(total))) }
                }
            }
            .frame(height: 8)
            HStack(spacing: 14) {
                ForEach(parts) { p in
                    HStack(spacing: 5) {
                        Rectangle().fill(p.color).frame(width: 6, height: 6)
                        Text("\(Text(p.name).foregroundStyle(QS.dim)) \(Text(Fmt.share(Double(p.count) / Double(total))).fontWeight(.semibold))")
                    }
                }
            }
            .qsMono(11).lineLimit(1).minimumScaleFactor(0.7)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(parts.map { "\($0.name) \(Fmt.share(Double($0.count) / Double(total)))" }.joined(separator: ", "))
    }

    static func outcomes(_ t: TimeMachine.Tally) -> ShareBar {
        ShareBar(parts: [.init(name: "Passed", count: t.pass, color: QS.gain), .init(name: "Failed", count: t.dead, color: QS.loss), .init(name: "Still running", count: t.open, color: QS.dim)])
    }
}

/// Kontoens saldo efter hver lukket handel mod målet og gulvet, og under den faldet fra toppen
struct AccountChart: View {
    let run: TimeMachine.Run
    let setup: TimeMachine.Setup
    var height: CGFloat = 230
    @Environment(\.qsRoom) private var room
    @State private var at: Date?

    private struct Limit: Identifiable { let id: Int; let from, to: Date; let y: Double }

    var body: some View {
        let size = setup.rules.size, marks = TimeMachine.curve(run, from: setup.fresh ? size : setup.balance, size: size)
        let on = marks.nearest(at) { DayNo.date($0.day) } ?? marks[marks.count - 1], floor = setup.rules.floor, goals = goals(marks)
        let low = min(floor, marks.map(\.balance).min() ?? floor), high = max(goals.map(\.y).max() ?? 0, marks.map(\.balance).max() ?? size), pad = (high - low) * 0.06
        let first = DayNo.date(run.start), last = max(DayNo.date(run.endDay), first.addingTimeInterval(86_400)), ticks = room == .narrow ? 3 : 5
        VStack(alignment: .leading, spacing: 10) {
            Readout(time: DayNo.text(on.day), values: [("Balance", Fmt.money(on.balance)), ("Drawdown", Fmt.pct(on.fall, digits: 1))])
            Chart {
                ForEach(goals) { g in
                    RuleMark(xStart: .value("From", g.from), xEnd: .value("To", g.to), y: .value("Target", g.y)).foregroundStyle(QS.up).lineStyle(StrokeStyle(lineWidth: 1, dash: [6, 4]))
                }
                RuleMark(y: .value("Loss floor", floor)).foregroundStyle(QS.orange).lineStyle(StrokeStyle(lineWidth: 1, dash: [6, 4]))
                ForEach(marks) { m in
                    LineMark(x: .value("Day", DayNo.date(m.day)), y: .value("Balance", m.balance), series: .value("Phase", m.phase))
                        .interpolationMethod(.stepEnd).foregroundStyle(QS.bone).lineStyle(StrokeStyle(lineWidth: 1.6, lineJoin: .round))
                }
                PointMark(x: .value("Day", DayNo.date(on.day)), y: .value("Balance", on.balance)).foregroundStyle(QS.panel).symbolSize(100)
                PointMark(x: .value("Day", DayNo.date(on.day)), y: .value("Balance", on.balance)).foregroundStyle(QS.bone).symbolSize(44)
            }
            .chartYScale(domain: (low - pad)...(high + pad))
            .chartXScale(domain: first...last)
            .chartXSelection(value: $at)
            .qsAxes(ticks: ticks, labels: 42) { Fmt.number($0, digits: 0) }
            .frame(height: height)
            .accessibilityLabel("Balance from \(DayNo.text(run.start)) to \(DayNo.text(run.endDay)). The account \(run.end.word).")
            HStack(spacing: 16) {
                line("Balance", QS.bone)
                if !goals.isEmpty { line("Target", QS.up) }
                line("Loss floor", QS.orange)
            }
            Text("Drawdown from the highest balance, % of the account").qsText(11, .medium).foregroundStyle(QS.dim).padding(.top, 6)
            Chart(marks) { m in
                AreaMark(x: .value("Day", DayNo.date(m.day)), yStart: .value("Top", 0), yEnd: .value("Drawdown", m.fall), series: .value("Phase", m.phase)).interpolationMethod(.stepEnd).foregroundStyle(QS.loss.opacity(0.55))
            }
            .chartYScale(domain: min(-1, (marks.map(\.fall).min() ?? 0) * 1.08)...0)
            .chartXScale(domain: first...last)
            .chartXSelection(value: $at)
            .qsAxes(ticks: ticks, labels: 42) { Fmt.pct($0, digits: 0) }
            .frame(height: 74)
            .accessibilityLabel("Largest drawdown \(Fmt.pct(marks.map(\.fall).min(), digits: 1))")
        }
    }

    private func line(_ name: String, _ color: Color) -> some View {
        HStack(spacing: 6) { Rectangle().fill(color).frame(width: 12, height: 2); Text(name).qsText(11, .medium).foregroundStyle(QS.dim) }.accessibilityHidden(true)
    }

    /// En ny challenge har ét mål i hver fase
    private func goals(_ marks: [TimeMachine.Mark]) -> [Limit] {
        let end = DayNo.date(run.endDay), start = DayNo.date(run.start), size = setup.rules.size
        guard setup.fresh else { return setup.rules.goal.map { [Limit(id: 1, from: start, to: end, y: $0)] } ?? [] }
        let turn = marks.first { $0.phase == 2 }.map { DayNo.date($0.day) }
        let one = Limit(id: 1, from: start, to: turn ?? end, y: size * (1 + TimeMachine.goals.first / 100))
        return [one] + (turn.map { [Limit(id: 2, from: $0, to: end, y: size * (1 + TimeMachine.goals.second / 100))] } ?? [])
    }
}
