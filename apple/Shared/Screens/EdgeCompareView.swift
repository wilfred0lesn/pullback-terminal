// My Edge, Compare: den importerede journal ved siden af en konto, der handles på nu. Virker også uden journal, og så vises kun kontoen.
import Charts
import SwiftUI

struct EdgeCompareView: View {
    let personal: Personal
    @Binding var picked: String?
    let retry: () -> Void

    var body: some View {
        if let c = personal.current {
            if let a = EdgeCompare.account(c.accounts, picked: picked) { content(c, a) } else if c.unread > 0 { unreadable } else {
                Blank(title: "No accounts yet", text: "Add the account you trade now on the web terminal. Its closed trades will be compared with your journal here.") {
                    HStack(spacing: 8) { ServerLink(title: "Open in the browser", path: "kant"); again }
                }
            }
        } else if personal.sendsCurrent { unreadable } else {
            Blank(title: "Not available yet", text: "This server does not send the trades from your current accounts. The comparison appears when the server is updated.") { again }
        }
    }

    private var again: some View { Button("Check again", action: retry).buttonStyle(EdgeStyle()) }
    private var unreadable: some View { Blank(title: "Your accounts could not be read", text: "The server could not send the trades from your current accounts. Your imported journal is not affected.") { again } }

    @ViewBuilder private func content(_ c: CurrentTrading, _ a: CurrentAccount) -> some View {
        let side = EdgeCompare.Side(a), old = EdgeCompare.Side(personal.report)
        if c.accounts.count > 1 {
            Named(name: "Account") { WideChoice(name: "Account", options: c.accounts.map { ($0.id, $0.name) }, chosen: a.id) { picked = $0 } }
        }
        if c.unread > 0 { Note("\(EdgeCompare.count(c.unread, "account")) could not be read and \(c.unread == 1 ? "is" : "are") missing here.", .warn) }
        if a.summary.n == 0 {
            Blank(title: "No closed trades on \(a.name)", text: "There is nothing to compare yet." + (a.openCount > 0 ? " \(EdgeCompare.count(a.openCount, "trade")) \(a.openCount == 1 ? "is" : "are") still open. The numbers appear when the first one closes." : " The numbers appear when the first trade closes.")) { again }
        } else {
            verdict(a, old)
            Columns(from: .wide) {
                CompareTable(rows: EdgeCompare.rows(imported: old, current: side, diff: a.diff), account: a.name)
                VStack(spacing: 12) {
                    CompareChart(imported: old, current: side, account: a.name)
                    ComparePairs(pairs: EdgeCompare.pairs(imported: old?.trades ?? [], current: a.trades), account: a.name, both: old != nil)
                }
            }
            Panel("About these numbers") {
                VStack(alignment: .leading, spacing: 8) { ForEach(EdgeCompare.caveats(personal.report, a), id: \.self) { Note($0) } }
            }
        }
    }

    private func verdict(_ a: CurrentAccount, _ old: EdgeCompare.Side?) -> some View {
        let f = old == nil ? EdgeCompare.Finding(title: "No journal to compare with", text: personal.count == 0 ? "These are the numbers from \(a.name) alone. Import the journal from FTMO on the web terminal to compare." : "\(EdgeCompare.count(personal.count, "trade")) imported, but the server has no report for them yet. These are the numbers from \(a.name) alone.", few: false) : EdgeCompare.finding(a.diff, account: a.name, journalR: old?.summary.expR?.value, currentR: a.summary.expR?.value)
        return Panel("Now vs journal") {
            VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    if f.few { Pip(tone: .warn) }
                    Text(f.title).qsText(17, .semibold).foregroundStyle(f.few ? QS.amber : QS.bone).fixedSize(horizontal: false, vertical: true)
                }
                Text(f.text).qsText(14).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
            }
            .accessibilityElement(children: .combine)
            Hairline().padding(.vertical, 12)
            Telemetry((old.map { [TelemetryRow("Imported journal", period($0.summary))] } ?? []) + [TelemetryRow([a.name, a.phase].filter { !$0.isEmpty }.joined(separator: ", "), period(a.summary))])
            if let old, EdgeCompare.overlap(old.summary, a.summary) { Note(EdgeCompare.overlapText, .warn).padding(.top, 12) }
            if old == nil, personal.count == 0 { ServerLink(title: "Import in the browser", path: "kant").padding(.top, 12) }
        }
    }
    private func period(_ s: PersonalSummary) -> String { [s.from, s.to].compactMap { $0.map(Fmt.longDay) }.joined(separator: " – ") }
}

/// Nøgletal side om side. På en telefon står navnet over tallene, og med meget stor skrift står alt under hinanden.
private struct CompareTable: View {
    let rows: [EdgeCompare.Row]
    let account: String
    @Environment(\.qsRoom) private var room
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        let big = type.isAccessibilitySize, both = rows.first?.imported != nil
        Panel(both ? "Side by side" : "Key numbers", padded: false) {
            if !big, both {
                line(room == .narrow ? nil : "") { Text("Imported").cell(room); Text("Current").cell(room); Text("Difference").cell(room) }
                    .qsLabel(9.5).foregroundStyle(QS.dim).lineLimit(1).minimumScaleFactor(0.7).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 14).padding(.vertical, 8).accessibilityHidden(true)
                Hairline()
            }
            ForEach(rows) { r in
                if r.id != rows.first?.id { Hairline() }
                Group {
                    if big { stacked(r) } else {
                        line(r.name) {
                            if let x = r.imported { cell(x) }
                            cell(r.current, strong: true)
                            if let x = r.change { cell(x) }
                        }
                    }
                }
                // Ellers gør en lavere ramme tallene mindre, for de må skrumpe i bredden
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 14).padding(.vertical, 8)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(r.spoken(account))
            }
            Hairline(); Note((both ? "Difference is current minus imported, calculated before rounding. " : "") + "Small ranges are 95% ranges. Win rate, profit factor and average R only use trades with a known risk.").padding(14)
        }
    }

    @ViewBuilder private func line<C: View>(_ name: String?, @ViewBuilder _ cells: () -> C) -> some View {
        if room == .narrow {
            VStack(alignment: .leading, spacing: 4) {
                if let name { Text(name).qsText(12).foregroundStyle(QS.dim) }
                HStack(alignment: .firstTextBaseline, spacing: 8) { cells() }
            }
        } else {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(name ?? "").qsText(13).foregroundStyle(QS.dim).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                cells()
            }
        }
    }

    private func cell(_ c: EdgeCompare.Cell, strong: Bool = false) -> some View {
        VStack(alignment: room == .narrow ? .leading : .trailing, spacing: 2) {
            Text(c.value).qsMono(13, strong ? .bold : .medium).foregroundStyle(c.value == Fmt.missing ? QS.dim : QS.bone)
            if let d = c.detail { Text(d).qsMono(10).foregroundStyle(QS.dim) }
        }
        .lineLimit(1).minimumScaleFactor(0.65).cell(room)
    }

    private func stacked(_ r: EdgeCompare.Row) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(r.name).qsText(14, .semibold).fixedSize(horizontal: false, vertical: true)
            if let x = r.imported { part("Imported", x) }
            part("Current", r.current)
            if let x = r.change { part("Difference", x) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    private func part(_ name: String, _ c: EdgeCompare.Cell) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(name).qsText(12).foregroundStyle(QS.dim)
            Text(c.value).qsMono(13, .semibold)
            if let d = c.detail { Text(d).qsMono(11).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true) }
        }
    }
}

private extension View {
    /// En talspalte. Alle tre er lige brede.
    func cell(_ room: Room) -> some View { frame(maxWidth: .infinity, alignment: room == .narrow ? .leading : .trailing) }
}

/// Begge løbende summer efter handelens nummer. Journalen er stiplet, så farven ikke er alene.
private struct CompareChart: View {
    let imported: EdgeCompare.Side?
    let current: EdgeCompare.Side
    let account: String
    @State private var inR = true
    @State private var at: Double?
    @Environment(\.qsRoom) private var room
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        let new = EdgeCompare.steps(inR ? current.r : current.usd), old = EdgeCompare.steps(imported.map { inR ? $0.r : $0.usd } ?? [])
        let last = max(new.last?.n ?? 0, old.last?.n ?? 0), pick = at.map { min(last, max(0, Int($0.rounded()))) }
        let all = (new + old).map(\.value) + [0], low = all.min() ?? 0, high = all.max() ?? 1, pad = max((high - low) * 0.08, 0.01)
        Panel("Cumulative result") {
            Choice(name: "Unit", options: [(true, "R"), (false, "$")], chosen: inR) { inR = $0; at = nil }
        } content: {
            // Kurverne begynder i nul, så én handel er nok til en streg
            if last < 1 { Text(inR ? "Not enough trades with a known risk for a curve in R." : "Not enough trades for a curve.").qsText(14).foregroundStyle(QS.dim) } else {
                VStack(alignment: .leading, spacing: 10) {
                    // Ellers skrumper teksten, når kolonnen ved siden af er højere
                    readout(pick, new, old).fixedSize(horizontal: false, vertical: true)
                    Chart {
                        RuleMark(y: .value("Zero", 0)).foregroundStyle(QS.edge).lineStyle(StrokeStyle(lineWidth: 1))
                        ForEach(old) { p in
                            LineMark(x: .value("Trade", Double(p.n)), y: .value("Total", p.value), series: .value("Side", "Imported")).foregroundStyle(QS.series[2]).lineStyle(StrokeStyle(lineWidth: 1.6, lineJoin: .round, dash: QS.thirdDash))
                        }
                        ForEach(new) { p in
                            LineMark(x: .value("Trade", Double(p.n)), y: .value("Total", p.value), series: .value("Side", "Current")).foregroundStyle(QS.series[0]).lineStyle(StrokeStyle(lineWidth: 1.8, lineCap: .round, lineJoin: .round))
                        }
                        if let pick {
                            RuleMark(x: .value("Trade", Double(pick))).foregroundStyle(QS.dim.opacity(0.7)).lineStyle(StrokeStyle(lineWidth: 1))
                            if pick < old.count { PointMark(x: .value("Trade", Double(pick)), y: .value("Total", old[pick].value)).foregroundStyle(QS.series[2]).symbolSize(44) }
                            if pick < new.count { PointMark(x: .value("Trade", Double(pick)), y: .value("Total", new[pick].value)).foregroundStyle(QS.series[0]).symbolSize(44) }
                        }
                    }
                    .chartYScale(domain: (low - pad)...(high + pad))
                    .chartXScale(domain: 0...Double(last))
                    .chartXSelection(value: $at)
                    .qsAxes(ticks: min(last, room == .narrow ? 4 : 6), numbers: true) { inR ? "\(Fmt.number($0, digits: $0 == $0.rounded() ? 0 : 1))R" : QS.money($0) }
                    .frame(height: room == .narrow ? 200 : 240)
                    .accessibilityLabel(spoken(new, old))
                    Legend(items: (imported == nil ? [] : [("Imported", QS.series[2])]) + [("Current", QS.series[0])])
                    Note("By trade number, not by date\(inR ? ". Only trades with a known risk" : "")." + (inR || imported == nil ? "" : " Dollars follow the size of each account, so R is the fairer comparison."))
                }
            }
        }
    }

    private func show(_ x: Double?) -> String { x.map { inR ? Fmt.r($0) : QS.money($0, plus: true) } ?? Fmt.missing }

    @ViewBuilder private func readout(_ pick: Int?, _ new: [EdgeCompare.Step], _ old: [EdgeCompare.Step]) -> some View {
        let time = pick.map { "Trade \($0)" } ?? "At the end"
        let values = (imported == nil ? [] : [(name: "Imported", value: show(pick.map { $0 < old.count ? old[$0].value : nil } ?? old.last?.value))]) + [(name: "Current", value: show(pick.map { $0 < new.count ? new[$0].value : nil } ?? new.last?.value))]
        let stacked = VStack(alignment: .leading, spacing: 2) {
            Text(time).foregroundStyle(QS.dim)
            ForEach(values, id: \.name) { Text("\($0.name) \($0.value)") }
        }
        .qsMono(11)
        // Et beløb må aldrig klippes, så er linjen for smal, står tallene under hinanden
        if type.isAccessibilitySize { stacked } else { ViewThatFits(in: .horizontal) { Readout(time: time, values: values); stacked } }
    }

    private func spoken(_ new: [EdgeCompare.Step], _ old: [EdgeCompare.Step]) -> String {
        func end(_ name: String, _ s: [EdgeCompare.Step]) -> String { s.isEmpty ? "\(name): no trades with a known risk." : "\(name): \(show(s.last?.value)) after \(EdgeCompare.count(s.count - 1, "trade"))." }
        return "Cumulative result by trade number. " + (imported == nil ? "" : end("Imported", old) + " ") + end(account, new)
    }
}

/// Hvert par på begge sider
private struct ComparePairs: View {
    let pairs: [EdgeCompare.Pair]
    let account: String
    let both: Bool
    @Environment(\.dynamicTypeSize) private var type
    /// Kolonnerne har fast bredde, så ved meget stor skrift står hver side som en sætning
    private var big: Bool { type >= .xxxLarge }

    var body: some View {
        Panel("By pair", padded: false) {
            if !big {
                row("", "Trades", "Won", "Avg R", "Net").qsLabel(9).foregroundStyle(QS.dim).lineLimit(1).minimumScaleFactor(0.6).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 14).padding(.vertical, 8).accessibilityHidden(true)
                Hairline()
            }
            ForEach(pairs) { p in
                if p.id != pairs.first?.id { Hairline() }
                VStack(alignment: .leading, spacing: 5) {
                    Text(p.name).qsMono(13, .bold)
                    if both { line("Imported", p.imported) }
                    line("Current", p.current)
                    if let x = p.change { change(x) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 14).padding(.vertical, 9)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(p.name). " + (both ? "Imported: \(spoken(p.imported)). " : "") + "\(account): \(spoken(p.current))." + (p.change.map { " Difference: \(spoken($0))." } ?? ""))
            }
            Hairline()
            Note("Won counts every trade that closed above $0. Small groups are mostly chance.").padding(14)
        }
    }

    @ViewBuilder private func line(_ name: String, _ g: EdgeStats.Group?) -> some View {
        if big {
            Text(whole("\(name): \(spoken(g))")).qsText(13).foregroundStyle(g == nil ? QS.dim : QS.bone).fixedSize(horizontal: false, vertical: true)
        } else if let g {
            row(name, "\(g.n)", Fmt.share(g.winRate), Fmt.r(g.avgR), QS.money(g.netUsd, plus: true), tone: QS.sign(g.netUsd)).qsMono(12).lineLimit(1).minimumScaleFactor(0.7)
        } else {
            HStack { Text(name); Spacer(); Text("No trades") }.qsText(12).foregroundStyle(QS.dim)
        }
    }

    /// Uden farve: en forskel er ikke i sig selv god eller dårlig
    @ViewBuilder private func change(_ x: (r: Double?, usd: Double)) -> some View {
        if big { Text(whole("Difference: \(spoken(x))")).qsText(13).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true) } else {
            row("Difference", "", "", Fmt.r(x.r), QS.money(x.usd, plus: true)).qsMono(12).lineLimit(1).minimumScaleFactor(0.7)
        }
    }

    /// Linjen må ikke brydes mellem fortegn og beløb, for så ligner et tab en gevinst
    private func whole(_ s: String) -> String { s.replacingOccurrences(of: "-$", with: "-\u{2060}$").replacingOccurrences(of: "+$", with: "+\u{2060}$") }

    private func row(_ name: String, _ n: String, _ won: String, _ r: String, _ net: String, tone: Color? = nil) -> some View {
        HStack(spacing: 8) {
            Text(name).qsText(12).foregroundStyle(QS.dim).frame(maxWidth: .infinity, alignment: .leading)
            Text(n).frame(width: 46, alignment: .trailing)
            Text(won).frame(width: 42, alignment: .trailing)
            Text(r).frame(width: 60, alignment: .trailing)
            if let tone { Text(net).foregroundStyle(tone).frame(width: 82, alignment: .trailing) } else { Text(net).frame(width: 82, alignment: .trailing) }
        }
    }

    private func spoken(_ g: EdgeStats.Group?) -> String {
        g.map { "\(EdgeCompare.count($0.n, "trade")), \(Fmt.share($0.winRate)) won, " + ($0.avgR == nil ? "no known R" : "average \(Fmt.r($0.avgR))") + ", \(QS.money($0.netUsd, plus: true))" } ?? "no trades"
    }
    private func spoken(_ x: (r: Double?, usd: Double)) -> String { (x.r == nil ? "no known R" : "average \(Fmt.r(x.r))") + ", \(QS.money(x.usd, plus: true))" }
}
