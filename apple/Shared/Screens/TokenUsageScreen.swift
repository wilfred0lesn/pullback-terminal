// Tokenforbrug: samme optælling som på nettet. Den har dage og slags, men hverken model, funktion eller pris, og det siges.
import SwiftUI

struct TokenUsageScreen: View {
    @Environment(AppModel.self) private var model
    @State private var cache = true
    @State private var span = 30
    @State private var weekly = false
    @State private var at: String?
    @Environment(\.sheet) private var sheet

    var body: some View {
        LongSheet(Screen.tokens.title) {
            if model.isOwner { Choice(name: "Cache reads", options: [(true, "With cache reads"), (false, "Without")], chosen: cache) { cache = $0 } }
        } content: {
            Page { size in
                Deck {
                    if !model.isOwner { Blank(title: "Owner only", text: "Token usage needs the owner's login.") } else {
                        Feed(name: "Token usage", remote: model.desk.tokens, retry: reload) { u in
                            if let u, !u.days.isEmpty { content(u, size) } else { Blank(title: "No count yet", text: "The server has no token count. It is uploaded from the Mac that runs the work.") }
                        }
                    }
                }
            }
        }
        .foregroundStyle(QS.bone)
        .tint(QS.bone)
        .task { if model.isOwner { await model.desk.load(.tokens) } }
    }

    private func reload() { Task { await model.desk.load(.tokens, force: true) } }

    @ViewBuilder private func content(_ u: TokenUsage, _ size: CGSize) -> some View {
        let days = TokenPeriods.days(u, cache: cache), weeks = TokenPeriods.weeks(days), total = days.reduce(0) { $0 + $1.tokens }, top = days.max { $0.tokens < $1.tokens }, replies = u.days.reduce(0) { $0 + $1.replies }
        KPIStrip([
            KPI("Total tokens", TokenPeriods.compact(total), days.first.map { "Since \(Fmt.day($0.from))" }),
            KPI("Last day", days.last.map { TokenPeriods.compact($0.tokens) } ?? Fmt.missing, days.last.map { "\($0.change) on the day before" }),
            KPI("This week", weeks.last.map { TokenPeriods.compact($0.tokens) } ?? Fmt.missing, weeks.last.map { "\($0.change) on last week" }),
            KPI("Busiest day", top.map { TokenPeriods.compact($0.tokens) } ?? Fmt.missing, top.map { Fmt.day($0.from) }),
            KPI("Replies", Fmt.number(Double(replies), digits: 0), replies > 0 ? "\(TokenPeriods.compact(total / replies)) tokens each" : nil),
            KPI("Spend", "Not counted", "No prices in the data", tone: .quiet),
        ])
        chart(weekly ? weeks : Array(days.suffix(span)), size)
        Columns(from: .mid) {
            kinds(u)
            table(weeks: weeks)
        }
        ledger(u, narrow: size.width < 620)
        Note("Counted \(Fmt.stamp(Date(timeIntervalSince1970: u.asOf / 1000))). Days are in Danish time. The count has no model, feature or price, so those are not shown.")
    }

    private func chart(_ p: [TokenPeriods.Period], _ size: CGSize) -> some View {
        let pick = p.first { $0.id == at } ?? p.last
        return Area(weekly ? "Per week" : "Per day") {
            Choice(name: "Range", options: [(14, "14D"), (30, "30D"), (90, "90D"), (0, "Weeks")], chosen: weekly ? 0 : span) { at = nil; if $0 == 0 { weekly = true } else { weekly = false; span = $0 } }
        } content: {
            VStack(alignment: .leading, spacing: 8) {
                if let pick { Readout(time: (weekly ? "Week \(TokenPeriods.week(pick.from)), " : "") + Fmt.day(pick.from), values: [("Tokens", TokenPeriods.compact(pick.tokens)), ("Change", QS.minus(pick.change))]) }
                TokenBars(periods: p, name: "Tokens per \(weekly ? "week" : "day")", at: $at).frame(height: max(200, min(320, size.height * 0.34)))
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func kinds(_ u: TokenUsage) -> some View {
        let k = [("Cache reads", u.days.reduce(0) { $0 + $1.cacheRead }), ("Cache writes", u.days.reduce(0) { $0 + $1.cacheWrite }), ("Output", u.days.reduce(0) { $0 + $1.output }), ("Input", u.days.reduce(0) { $0 + $1.input })].filter { cache || $0.0 != "Cache reads" }
        let sum = max(1, k.reduce(0) { $0 + $1.1 })
        return Area("By kind") {
            VStack(spacing: 12) {
                ForEach(k, id: \.0) { name, n in
                    VStack(spacing: 6) {
                        HStack { Text(name).qsText(13).foregroundStyle(QS.text); Spacer(); Text(TokenPeriods.compact(n)).qsText(13); Text(Self.share(n, sum)).qsText(13).foregroundStyle(QS.dim).frame(width: 54, alignment: .trailing) }
                        Meter(share: Double(n) / Double(sum), color: QS.text)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
    private static func share(_ n: Int, _ sum: Int) -> String { let p = Double(n) / Double(sum); return n > 0 && p < 0.001 ? "<0.1%" : Fmt.share(p, digits: 1) }

    private func table(weeks: [TokenPeriods.Period]) -> some View {
        Area("Weeks", padded: false) {
            PartsTable(columns: [PartsColumn("Week", 44, right: false), PartsColumn("From", right: false), PartsColumn("Tokens", 80), PartsColumn("Change", 80)], rows: Array(weeks.suffix(6).reversed()), height: 28) { w, i in
                switch i {
                case 0: Text("W\(TokenPeriods.week(w.from))").foregroundStyle(QS.bone)
                case 1: Text(Fmt.day(w.from)).foregroundStyle(QS.text)
                case 2: Text(TokenPeriods.compact(w.tokens)).foregroundStyle(QS.bone)
                default: num(w.change).foregroundStyle(QS.text)
                }
            }
        }
    }

    private func ledger(_ u: TokenUsage, narrow: Bool) -> some View {
        let rows = Array(u.days.suffix(30).reversed()), names = narrow ? ["In", "Out", "Cache", "Total"] : ["Input", "Output", "Cache write", "Cache read", "Replies", "Total"]
        return Area("Ledger", note: "last \(rows.count) days with use", padded: false) {
            PartsTable(columns: [PartsColumn("Day", narrow ? 82 : 110, right: false)] + names.map { PartsColumn($0) }, rows: rows, height: sheet.row + 2) { d, i in
                let c = TokenPeriods.compact, all = c(d.total(cache: cache))
                let cells = narrow ? [c(d.input), c(d.output), c(d.cacheWrite + (cache ? d.cacheRead : 0)), all] : [c(d.input), c(d.output), c(d.cacheWrite), c(d.cacheRead), Fmt.number(Double(d.replies), digits: 0), all]
                if i == 0 { Text(Fmt.day(d.day)).foregroundStyle(QS.text) } else { Text(cells[i - 1]).foregroundStyle(i == cells.count ? QS.bone : QS.text) }
            }
        }
    }
}

/// En søjle pr. dag eller uge. Den valgte er hvid, og uden et valg er det den nyeste.
private struct TokenBars: View {
    let periods: [TokenPeriods.Period]
    let name: String
    @Binding var at: String?
    @Environment(\.sheet) private var sheet
    @FocusState private var focused: Bool

    private var index: Int { periods.firstIndex { $0.id == at } ?? periods.count - 1 }
    private var gutter: CGFloat { QSFont.width("100.0M", sheet.label) + 10 }
    private func move(_ by: Int) { if !periods.isEmpty { at = periods[max(0, min(periods.count - 1, index + by))].id } }

    var body: some View {
        GeometryReader { g in
            let slot = max(0.1, (g.size.width - gutter) / CGFloat(max(1, periods.count)))
            Canvas { c, s in draw(Pen(c: c, sheet: sheet), s, slot) }
                .contentShape(.rect)
                .onContinuousHover { if case .active(let p) = $0, periods.indices.contains(Int(p.x / slot)) { at = periods[Int(p.x / slot)].id } else { at = nil } }
                #if os(iOS)
                .simultaneousGesture(DragGesture(minimumDistance: 10).onChanged { let i = Int($0.location.x / slot); if periods.indices.contains(i) { at = periods[i].id } }.onEnded { _ in at = nil })
                #endif
        }
        .overlay { if focused { Rectangle().strokeBorder(QS.bone) } }
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .onKeyPress(.leftArrow) { move(-1); return .handled }
        .onKeyPress(.rightArrow) { move(1); return .handled }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name)
        .accessibilityValue(periods.indices.contains(index) ? "\(Fmt.day(periods[index].from)), \(TokenPeriods.compact(periods[index].tokens))" : "")
        .accessibilityAdjustableAction { move($0 == .increment ? 1 : -1) }
    }

    private func draw(_ pen: Pen, _ s: CGSize, _ slot: CGFloat) {
        let far = Double(max(1, periods.map(\.tokens).max() ?? 1)), y0: CGFloat = 8, y1 = s.height - 24, x1 = s.width - gutter, step = Profile.Plot.nice(far, max(2, Double(y1 - y0) / 52))
        func y(_ v: Double) -> CGFloat { Draw.mix(y1, y0, v / far) }
        for v in Profile.Plot.ticks(0, far, step) {
            if v > 0 { pen.h(y(v), 0, x1, Pen.grid) }
            pen.h(y(v), x1, x1 + 4, QS.dim)
            pen.text(v == 0 ? "0" : TokenPeriods.compact(Int(v)), x1 + 8, y(v), QS.dim)
        }
        var free: CGFloat = 0
        for (i, p) in periods.enumerated() {
            let x = CGFloat(i) * slot, w = max(1, min(26, slot * 0.62)), m = x + slot / 2
            pen.box(CGRect(x: m - w / 2, y: y(Double(p.tokens)), width: w, height: y1 - y(Double(p.tokens))), nil, fill: i == index ? QS.bone : QS.series[2])
            let t = Draw.day(DayNo.parse(p.from) ?? 0), half = pen.width(t) / 2
            if m - half >= free, m + half <= x1 { pen.v(m, y1, y1 + 5, QS.dim); pen.text(t, m, y1 + 14, QS.dim, .middle); free = m + half + 26 }
        }
        pen.h(y1, 0, x1)
        pen.v(x1, y0, y1)
    }
}
