// My Edge, Compare: den importerede journal ved siden af en konto, der handles på nu. Virker også uden journal, og så vises kun kontoen.
import SwiftUI

struct EdgeCompareView: View {
    let personal: Personal
    /// Kontoen er valgt i arkets øverste række. nil = serverens første med handler.
    var picked: String?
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
        if c.unread > 0 { Note("\(EdgeCompare.count(c.unread, "account")) could not be read and \(c.unread == 1 ? "is" : "are") missing here.", .warn) }
        if a.summary.n == 0 {
            Blank(title: "No closed trades on \(a.name)", text: "There is nothing to compare yet." + (a.openCount > 0 ? " \(EdgeCompare.count(a.openCount, "trade")) \(a.openCount == 1 ? "is" : "are") still open. The numbers appear when the first one closes." : " The numbers appear when the first trade closes.")) { again }
        } else {
            verdict(a, old)
            Columns(from: .wide) {
                CompareChart(imported: old, current: side, account: a.name)
                ComparePairs(pairs: EdgeCompare.pairs(imported: old?.trades ?? [], current: a.trades), account: a.name, both: old != nil)
            }
            CompareTable(rows: EdgeCompare.rows(imported: old, current: side, diff: a.diff), account: a.name)
            Panel("About these numbers") {
                VStack(alignment: .leading, spacing: 8) { ForEach(EdgeCompare.caveats(personal.report, a), id: \.self) { Note(QS.minus($0)) } }
            }
        }
    }

    private func verdict(_ a: CurrentAccount, _ old: EdgeCompare.Side?) -> some View {
        let f = old == nil ? EdgeCompare.Finding(title: "No journal to compare with", text: personal.count == 0 ? "These are the numbers from \(a.name) alone. Import the journal from FTMO on the web terminal to compare." : "\(EdgeCompare.count(personal.count, "trade")) imported, but the server has no report for them yet. These are the numbers from \(a.name) alone.", few: false) : EdgeCompare.finding(a.diff, account: a.name, journalR: old?.summary.expR?.value, currentR: a.summary.expR?.value)
        return Panel(old == nil ? a.name : "\(a.name) against the journal") {
            let words = VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    if f.few { Pip(tone: .warn) }
                    Text(f.title).qsText(18).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
                }
                num(f.text).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                Telemetry((old.map { [TelemetryRow("Journal", period($0.summary))] } ?? []) + [TelemetryRow([a.name, a.phase].filter { !$0.isEmpty }.joined(separator: ", "), period(a.summary))]).padding(.top, 6)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if let rows = spans(a, old) {
                let drawing = SpanRows(label: "Average result per trade in R", rows: rows, zeroText: "0 = breaks even or no difference. Bar = 95% range", show: { QS.minus(Fmt.r($0)) })
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 28) { words.frame(minWidth: 380); drawing.frame(minWidth: 400) }
                    VStack(alignment: .leading, spacing: 16) { words; drawing }
                }
            } else { words }
            if let old, EdgeCompare.overlap(old.summary, a.summary) { Note(EdgeCompare.overlapText, .warn).padding(.top, 12) }
            if old == nil, personal.count == 0 { ServerLink(title: "Import in the browser", path: "kant").padding(.top, 12) }
        }
    }

    /// Gennemsnittet på begge sider og serverens forskel, hver med sit spænd
    private func spans(_ a: CurrentAccount, _ old: EdgeCompare.Side?) -> [SpanRows.Row]? {
        guard let old else { return nil }
        func row(_ name: String, _ e: Estimate?, main: Bool = false) -> SpanRows.Row? { e.map { .init(name: name, value: $0.value, span: $0.ci.flatMap { $0[0] <= $0[1] ? $0[0]...$0[1] : nil }, main: main) } }
        let rows = [row("Journal", old.summary.expR), row(a.name, a.summary.expR), row("Difference", a.diff?.expR, main: true)].compactMap { $0 }
        return rows.count > 1 ? rows : nil
    }
    private func period(_ s: PersonalSummary) -> String { [s.from, s.to].compactMap { $0.map(Fmt.longDay) }.joined(separator: " – ") }
}

/// Nøgletal side om side. På en telefon står navnet over tallene, og med meget stor skrift står alt under hinanden.
private struct CompareTable: View {
    let rows: [EdgeCompare.Row]
    let account: String
    @Environment(\.qsRoom) private var room
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.sheet) private var sheet

    var body: some View {
        let big = type.isAccessibilitySize, both = rows.first?.imported != nil
        Panel(both ? "Side by side" : "Key numbers", padded: false) {
            if !big {
                line("") { if both { Text("Journal").cell(room) }; Text(both ? account : "Now").cell(room); if both { Text("Difference").cell(room) } }
                    .qsLabel().foregroundStyle(QS.dim).lineLimit(1).padding(.horizontal, sheet.pad).frame(minHeight: 26).accessibilityHidden(true)
                Hairline()
            }
            ForEach(rows) { r in
                if r.id != rows.first?.id { Hairline() }
                Group {
                    if big { stacked(r) } else {
                        line(r.name) {
                            if let x = r.imported { cell(x) }
                            cell(r.current)
                            if let x = r.change { cell(x) }
                        }
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, sheet.pad).padding(.vertical, room == .narrow ? 8 : 4)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(r.spoken(account))
            }
            Hairline(); Note((both ? "Difference is \(account) minus the journal, calculated before rounding. " : "") + "The ranges are 95% ranges. Win rate, profit factor and average R only use trades with a known risk.").padding(sheet.pad)
        }
    }

    @ViewBuilder private func line<C: View>(_ name: String, @ViewBuilder _ cells: () -> C) -> some View {
        if room == .narrow {
            VStack(alignment: .leading, spacing: 4) {
                if !name.isEmpty { Text(name).qsLabel().foregroundStyle(QS.dim) }
                HStack(alignment: .firstTextBaseline, spacing: 8) { cells() }
            }
        } else {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(name).qsText(13).foregroundStyle(QS.text).frame(width: 170, alignment: .leading)
                cells()
            }
        }
    }

    /// Spændet står på samme linje som tallet, når der er plads
    private func cell(_ c: EdgeCompare.Cell) -> some View {
        let value = num(c.value).qsText(13).foregroundStyle(c.value == Fmt.missing ? QS.dim : QS.bone), detail = num(c.detail ?? "").qsLabel().foregroundStyle(QS.text)
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: 10) { if c.detail != nil { detail }; value.frame(minWidth: room == .narrow ? nil : 68, alignment: .trailing) }.fixedSize()
            VStack(alignment: room == .narrow ? .leading : .trailing, spacing: 0) { value; if c.detail != nil { detail } }
        }
        .lineLimit(1).cell(room)
    }

    private func stacked(_ r: EdgeCompare.Row) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(r.name).qsText(16).fixedSize(horizontal: false, vertical: true)
            if let x = r.imported { part("Journal", x) }
            part(account, r.current)
            if let x = r.change { part("Difference", x) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    private func part(_ name: String, _ c: EdgeCompare.Cell) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(name).qsLabel().foregroundStyle(QS.dim)
            num(c.value).qsText(13)
            if let d = c.detail { num(d).qsLabel().foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true) }
        }
    }
}

private extension View {
    /// En talspalte. Alle tre er lige brede.
    func cell(_ room: Room) -> some View { frame(maxWidth: .infinity, alignment: room == .narrow ? .leading : .trailing) }
}

/// Begge løbende summer efter handelens nummer. Kontoen er den hvide.
private struct CompareChart: View {
    let imported: EdgeCompare.Side?
    let current: EdgeCompare.Side
    let account: String
    @State private var inR = true

    var body: some View {
        let new = EdgeCompare.steps(inR ? current.r : current.usd), old = EdgeCompare.steps(imported.map { inR ? $0.r : $0.usd } ?? [])
        Panel("Cumulative result by trade number") {
            Choice(name: "Unit", options: [(true, "R"), (false, "$")], chosen: inR) { inR = $0 }
        } content: {
            // Kurverne begynder i nul, så én handel er nok til en streg
            if max(new.count, old.count) < 2 { Text(inR ? "Not enough trades with a known risk for a curve in R." : "Not enough trades for a curve.").qsText(13).foregroundStyle(QS.dim) } else {
                Profile(label: spoken(new, old), series: [.init(name: account, points: points(new), stroke: .main)] + (imported == nil ? [] : [.init(name: "Journal", points: points(old))]),
                        refs: [.init(y: 0, label: "", kind: .zero)], height: 240, ticks: .numbers, long: { "Trade \(Int($0))" }, show: { inR ? Fmt.r($0) : Fmt.money($0, plus: true) })
                Note("By trade number, not by date\(inR ? ". Only trades with a known risk" : "")." + (inR || imported == nil ? "" : " Dollars follow the size of each account, so R is the fairer comparison.")).padding(.top, 8)
            }
        }
    }
    private func points(_ s: [EdgeCompare.Step]) -> [Profile.Point] { s.map { .init(x: Double($0.n), y: $0.value) } }
    private func show(_ x: Double?) -> String { x.map { inR ? Fmt.r($0) : Fmt.money($0, plus: true) } ?? Fmt.missing }
    private func spoken(_ new: [EdgeCompare.Step], _ old: [EdgeCompare.Step]) -> String {
        func end(_ name: String, _ s: [EdgeCompare.Step]) -> String { s.isEmpty ? "\(name): no trades with a known risk." : "\(name): \(show(s.last?.value)) after \(EdgeCompare.count(s.count - 1, "trade"))." }
        return "Cumulative result by trade number. " + (imported == nil ? "" : end("Journal", old) + " ") + end(account, new)
    }
}

/// Hvert par på begge sider
private struct ComparePairs: View {
    let pairs: [EdgeCompare.Pair]
    let account: String
    let both: Bool
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.sheet) private var sheet
    /// Kolonnerne har fast bredde, så ved meget stor skrift står hver side som en sætning
    private var big: Bool { type >= .xxxLarge }

    var body: some View {
        Panel("By pair", padded: false) {
            if !big {
                row("", "Trades", "Won", "Avg R", "Net").qsLabel().foregroundStyle(QS.dim).lineLimit(1).padding(.horizontal, sheet.pad).frame(minHeight: 26).accessibilityHidden(true)
                Hairline()
            }
            ForEach(pairs) { p in
                if p.id != pairs.first?.id { Hairline() }
                VStack(alignment: .leading, spacing: 2) {
                    Text(p.name).qsText(13).foregroundStyle(QS.bone)
                    if both { line("Journal", p.imported) }
                    line(account, p.current)
                    if let x = p.change { change(x) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, sheet.pad).padding(.vertical, 6)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(p.name). " + (both ? "Journal: \(spoken(p.imported)). " : "") + "\(account): \(spoken(p.current))." + (p.change.map { " Difference: \(spoken($0))." } ?? ""))
            }
            Hairline()
            Note("Won counts every trade that closed above $0. Small groups are mostly chance.").padding(sheet.pad)
        }
    }

    @ViewBuilder private func line(_ name: String, _ g: EdgeStats.Group?) -> some View {
        if big {
            Text(whole("\(name): \(spoken(g))")).qsText(13).foregroundStyle(g == nil ? QS.dim : QS.bone).fixedSize(horizontal: false, vertical: true)
        } else if let g {
            row(name, "\(g.n)", Fmt.share(g.winRate), Fmt.r(g.avgR), Fmt.money(g.netUsd, plus: true)).foregroundStyle(QS.bone).lineLimit(1)
        } else {
            HStack { Text(name); Spacer(); Text("No trades") }.qsText(13).foregroundStyle(QS.dim)
        }
    }

    /// Uden farve: en forskel er ikke i sig selv god eller dårlig
    @ViewBuilder private func change(_ x: (r: Double?, usd: Double)) -> some View {
        if big { Text(whole("Difference: \(spoken(x))")).qsText(13).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true) } else {
            row("Difference", "", "", Fmt.r(x.r), Fmt.money(x.usd, plus: true)).foregroundStyle(QS.text).lineLimit(1)
        }
    }

    /// Linjen må ikke brydes mellem fortegn og beløb, for så ligner et tab en gevinst
    private func whole(_ s: String) -> String { s.replacingOccurrences(of: "-$", with: "−\u{2060}$").replacingOccurrences(of: "+$", with: "+\u{2060}$") }

    private func row(_ name: String, _ n: String, _ won: String, _ r: String, _ net: String) -> some View {
        HStack(spacing: 8) {
            Text(name).foregroundStyle(QS.dim).frame(maxWidth: .infinity, alignment: .leading)
            Text(n).frame(width: 46, alignment: .trailing)
            Text(won).frame(width: 42, alignment: .trailing)
            num(r).frame(width: 60, alignment: .trailing)
            num(net).frame(width: 82, alignment: .trailing)
        }
        .qsText(13)
    }

    private func spoken(_ g: EdgeStats.Group?) -> String {
        g.map { "\(EdgeCompare.count($0.n, "trade")), \(Fmt.share($0.winRate)) won, " + ($0.avgR == nil ? "no known R" : "average \(Fmt.r($0.avgR))") + ", \(Fmt.money($0.netUsd, plus: true))" } ?? "no trades"
    }
    private func spoken(_ x: (r: Double?, usd: Double)) -> String { (x.r == nil ? "no known R" : "average \(Fmt.r(x.r))") + ", \(Fmt.money(x.usd, plus: true))" }
}
