// Tokenforbrug: samme optælling som på nettet. Den har dage og slags, men hverken model, funktion eller pris, og det siges.
import Charts
import SwiftUI

struct TokenUsageScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var size
    @State private var cache = true
    @State private var span = 30
    @State private var weekly = false
    @State private var at: Date?

    var body: some View {
        Page { size in
            Deck {
                if !model.isOwner { Blank(title: "Owner only", text: "Token usage needs the owner's login.") } else {
                    Feed(name: "Token usage", remote: model.desk.tokens, retry: reload) { u in
                        if let u, !u.days.isEmpty { content(u, narrow: size.width < 620) } else { Blank(title: "No count yet", text: "The server has no token count. It is uploaded from the Mac that runs the work.") }
                    }
                }
            }
        }
        .task { if model.isOwner { await model.desk.load(.tokens) } }
        .qsScreen(Screen.tokens.title)
    }

    private func reload() { Task { await model.desk.load(.tokens, force: true) } }

    @ViewBuilder private func content(_ u: TokenUsage, narrow: Bool) -> some View {
        let days = TokenPeriods.days(u, cache: cache), weeks = TokenPeriods.weeks(days), total = days.reduce(0) { $0 + $1.tokens }, top = days.max { $0.tokens < $1.tokens }, replies = u.days.reduce(0) { $0 + $1.replies }
        KPIStrip([
            KPI("Total tokens", TokenPeriods.compact(total), days.first.map { "Since \(Fmt.day($0.from))" }),
            KPI("Last day", days.last.map { TokenPeriods.compact($0.tokens) } ?? Fmt.missing, days.last.map { "\($0.change) on the day before" }),
            KPI("This week", weeks.last.map { TokenPeriods.compact($0.tokens) } ?? Fmt.missing, weeks.last.map { "\($0.change) on last week" }),
            KPI("Busiest day", top.map { TokenPeriods.compact($0.tokens) } ?? Fmt.missing, top.map { Fmt.day($0.from) }),
            KPI("Replies", Fmt.number(Double(replies), digits: 0), replies > 0 ? "\(TokenPeriods.compact(total / replies)) tokens each" : nil),
            KPI("Spend", "Not counted", "No prices in the data", tone: .quiet),
        ])
        Choice(name: "Cache reads", options: [(true, "With cache reads"), (false, "Without")], chosen: cache) { cache = $0 }
        chart(weekly ? weeks : Array(days.suffix(span)))
        Columns(from: .wide) {
            kinds(u)
            table(weeks: weeks)
        }
        ledger(u, narrow: narrow)
        Note("Counted \(Fmt.stamp(Date(timeIntervalSince1970: u.asOf / 1000))). Days are in Danish time. The count has no model, feature or price, so those are not shown.")
    }

    private func chart(_ p: [TokenPeriods.Period]) -> some View {
        let pick = p.nearest(at) { $0.date } ?? p.last
        return Panel(weekly ? "Per week" : "Per day") {
            Choice(name: "Range", options: [(14, "14D"), (30, "30D"), (90, "90D"), (0, "Weeks")], chosen: weekly ? 0 : span) { if $0 == 0 { weekly = true } else { weekly = false; span = $0 } }
        } content: {
            VStack(alignment: .leading, spacing: 10) {
                if let pick { Readout(time: (weekly ? "Week \(TokenPeriods.week(pick.from)), " : "") + Fmt.day(pick.from), values: [("Tokens", TokenPeriods.compact(pick.tokens)), ("Change", pick.change)]) }
                Chart(p) { x in
                    BarMark(x: .value("Day", x.date, unit: weekly ? .weekOfYear : .day, calendar: Self.utc), y: .value("Tokens", x.tokens), width: .ratio(!weekly && span == 14 ? 0.35 : 0.6))
                        .foregroundStyle(at != nil && x.id != pick?.id ? QS.series[0].opacity(0.4) : QS.series[0])
                        .cornerRadius(2)
                }
                .chartXSelection(value: $at)
                .qsAxes(ticks: size == .compact ? 3 : 5, dates: Fmt.axisDay) { TokenPeriods.compact(Int($0)).replacingOccurrences(of: ".0M", with: "M").replacingOccurrences(of: ".00B", with: "B") }
                .frame(height: 220)
                .accessibilityLabel("Tokens per \(weekly ? "week" : "day")")
            }
        }
    }
    private static let utc: Calendar = { var c = Calendar(identifier: .iso8601); c.timeZone = .gmt; return c }()

    private func kinds(_ u: TokenUsage) -> some View {
        let k = [("Cache reads", u.days.reduce(0) { $0 + $1.cacheRead }), ("Cache writes", u.days.reduce(0) { $0 + $1.cacheWrite }), ("Output", u.days.reduce(0) { $0 + $1.output }), ("Input", u.days.reduce(0) { $0 + $1.input })].filter { cache || $0.0 != "Cache reads" }
        let sum = max(1, k.reduce(0) { $0 + $1.1 })
        return Panel("By kind") {
            VStack(spacing: 12) {
                ForEach(k, id: \.0) { name, n in
                    VStack(spacing: 6) {
                        HStack { Text(name).qsText(13).foregroundStyle(QS.dim); Spacer(); Text(TokenPeriods.compact(n)).qsMono(12, .semibold); Text(Self.share(n, sum)).qsMono(12).foregroundStyle(QS.dim).frame(width: 54, alignment: .trailing) }
                        Meter(share: Double(n) / Double(sum), color: QS.series[1])
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
    private static func share(_ n: Int, _ sum: Int) -> String { let p = Double(n) / Double(sum); return n > 0 && p < 0.001 ? "<0.1%" : Fmt.share(p, digits: 1) }

    private func table(weeks: [TokenPeriods.Period]) -> some View {
        Panel("Weeks", padded: false) {
            ForEach(Array(weeks.suffix(6).reversed())) { w in
                if w.id != weeks.last?.id { Hairline() }
                HStack(spacing: 12) {
                    Text("W\(TokenPeriods.week(w.from))").fontWeight(.bold).frame(width: 38, alignment: .leading)
                    Text("from \(Fmt.day(w.from))").foregroundStyle(QS.dim)
                    Spacer(minLength: 0)
                    Text(TokenPeriods.compact(w.tokens)).fontWeight(.semibold)
                    Text(w.change).foregroundStyle(QS.dim).frame(width: 66, alignment: .trailing)
                }
                .qsMono(12).lineLimit(1).padding(.horizontal, 14).padding(.vertical, 9)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func ledger(_ u: TokenUsage, narrow: Bool) -> some View {
        let rows = Array(u.days.suffix(30).reversed())
        func cells(_ a: String, _ b: [String]) -> some View {
            HStack(spacing: narrow ? 6 : 14) {
                Text(a).frame(width: narrow ? 78 : 110, alignment: .leading)
                ForEach(Array(b.enumerated()), id: \.offset) { i, s in Text(s).frame(maxWidth: .infinity, alignment: .trailing).foregroundStyle(i == b.count - 1 ? QS.bone : QS.dim) }
            }
            .lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 14)
        }
        return Panel("Ledger", meta: "last \(rows.count) days with use", padded: false) {
            cells("Day", narrow ? ["In", "Out", "Cache", "Total"] : ["Input", "Output", "Cache write", "Cache read", "Replies", "Total"]).qsLabel(9.5).foregroundStyle(QS.dim).padding(.vertical, 8).accessibilityHidden(true)
            LazyVStack(spacing: 0) {
                ForEach(rows) { d in
                    Hairline()
                    let c = TokenPeriods.compact
                    cells(Fmt.day(d.day), narrow ? [c(d.input), c(d.output), c(d.cacheWrite + (cache ? d.cacheRead : 0)), c(d.total(cache: cache))]
                          : [c(d.input), c(d.output), c(d.cacheWrite), c(d.cacheRead), Fmt.number(Double(d.replies), digits: 0), c(d.total(cache: cache))])
                        .qsMono(12).padding(.vertical, 8).accessibilityElement(children: .combine)
                }
            }
        }
    }
}
