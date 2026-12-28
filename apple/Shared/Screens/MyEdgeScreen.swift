// Min kant: brugerens egne lukkede handler, og dem ved siden af kontoen nu (EdgeCompareView.swift). Serveren regner nøgletal og usikkerhed; appen lægger kun sammen.
import SwiftUI

struct MyEdgeScreen: View {
    @Environment(AppModel.self) private var model
    @State private var inR = true
    @State private var split = EdgeStats.Split.pair
    @State private var all = false
    @State private var compare = DemoData.edge != nil
    @State private var account = DemoData.edge

    var body: some View {
        Page { size in
            Deck {
                Feed(name: "Your trades", remote: model.desk.personal, retry: reload) { p in
                    WideChoice(name: "View", options: [(false, "Journal"), (true, "Compare")], chosen: compare) { compare = $0 }
                    if compare { EdgeCompareView(personal: p, picked: $account, retry: reload) }
                    else if let r = p.report, r.summary.n > 0 { report(p, r, narrow: size.width < 620) } else { empty(p) }
                }
            }
        }
        .task { await model.desk.load(.edge) }
        .qsScreen(Screen.edge.title)
    }

    private func reload() { Task { await model.desk.load(.edge, force: true) } }

    private func empty(_ p: Personal) -> some View {
        Blank(title: p.count == 0 ? "No trades yet" : "The report is not ready", text: p.count == 0
              ? "This screen measures your own closed trades: win rate, average R and how certain the numbers are. Import the journal from FTMO on the web terminal, and it will show here."
              : "\(p.count) trades are imported, but the server has no report for them yet. Try again in a moment.") {
            HStack(spacing: 8) {
                if p.count == 0 { ServerLink(title: "Import in the browser", path: "kant") }
                Button("Check again", action: reload).buttonStyle(EdgeStyle())
            }
        }
    }

    @ViewBuilder private func report(_ p: Personal, _ r: PersonalReport, narrow: Bool) -> some View {
        let s = r.summary, rs = EdgeStats.curve(r.trades, inR: true), usd = EdgeStats.curve(r.trades, inR: false)
        if s.fewTrades {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Pip(tone: .warn)
                Text("Only \(s.nWithR) trades with a known risk. That is too few to know if there is an edge. Read the ranges, not the numbers.").qsText(13, .medium).foregroundStyle(QS.amber).fixedSize(horizontal: false, vertical: true)
            }
            .padding(12).surface()
        }
        KPIStrip([
            KPI("Win rate", Fmt.share(s.win?.value), range(s.win) { Fmt.share($0) }, tone: s.win == nil ? .quiet : .plain),
            KPI("Profit factor", Fmt.number(s.pf?.value), range(s.pf) { Fmt.number($0) }, tone: s.pf == nil ? .quiet : .plain),
            KPI("Expectancy", Fmt.r(s.expR?.value), range(s.expR) { Fmt.r($0) }, tone: edgeTone(s.expR)),
            KPI("Trades", "\(s.n)", "\(s.nWithR) with R" + (s.tradesPerMonth.map { ", \(Fmt.number($0, digits: 0)) a month" } ?? "")),
            KPI("Max drawdown", rs.isEmpty ? QS.money(-EdgeStats.drawdown(usd)) : Fmt.r(-EdgeStats.drawdown(rs)), QS.money(-EdgeStats.drawdown(usd)), tone: .down),
            KPI("Net result", QS.money(s.netUsd, plus: true), s.top3Share.map { "Top 3: \(Fmt.share($0))" }, tone: .sign(s.netUsd)),
        ])
        Panel("Cumulative result", meta: narrow ? nil : [s.from, s.to].compactMap { $0.map { Fmt.day(String($0.prefix(10))) } }.joined(separator: " – ")) {
            Choice(name: "Unit", options: [(true, "R"), (false, "$")], chosen: inR) { inR = $0 }
        } content: {
            let c = inR ? rs : usd
            if c.count > 1 {
                TimeChart(name: "Total", points: c.map { .init(date: $0.date, value: $0.value) }, height: narrow ? 200 : 260, fromZero: true, dates: Fmt.axisDay, time: { Fmt.stamp($0) }, show: { inR ? Fmt.r($0) : QS.money($0, plus: true) }, axis: { inR ? "\(Fmt.number($0, digits: $0 == $0.rounded() ? 0 : 1))R" : QS.money($0) })
                if inR, rs.count < s.n { Note("\(s.n - rs.count) trades have no usable stop, so they are not in the R curve.").padding(.top, 10) }
            } else { Text("Not enough trades with a known risk for a curve in R.").qsText(14).foregroundStyle(QS.dim) }
        }
        Columns(from: .wide) {
            breakdown(r.trades)
            VStack(spacing: 12) {
                if let g = r.pass { PassPanel(grid: g) }
                if let w = r.warnings { warnings(w) }
            }
        }
        log(r, narrow: narrow)
        if !s.notes.isEmpty { Panel("Notes") { VStack(alignment: .leading, spacing: 6) { ForEach(s.notes, id: \.self) { Note(ServerText.english($0)) } } } }
        if let i = p.importedAt { Note("Imported \(Fmt.day(String(i.prefix(10))))." + (r.unread > 0 ? " \(r.unread) trades could not be read and are missing here." : ""), r.unread > 0 ? .warn : .quiet) }
    }

    private func range(_ e: Estimate?, _ f: (Double) -> String) -> String? { e?.ci.map { "95%: \(f($0[0])) to \(f($0[1]))" } }
    /// Kun farve, når hele intervallet ligger på den ene side af nul
    private func edgeTone(_ e: Estimate?) -> Tone { guard let e else { return .quiet }; return e.ci.map { $0[0] > 0 ? .up : $0[1] < 0 ? .down : .plain } ?? .plain }

    private func breakdown(_ trades: [PersonalTrade]) -> some View {
        let g = EdgeStats.groups(trades, by: split), far = max(0.01, g.map { abs($0.netUsd) }.max() ?? 1)
        return Panel("Breakdown", padded: false) {
            Choice(name: "Split by", options: EdgeStats.Split.allCases.map { ($0, $0.rawValue) }, chosen: split) { split = $0 }
        } content: {
            ForEach(g) { x in
                if x.id != g.first?.id { Hairline() }
                VStack(spacing: 7) {
                    HStack(spacing: 10) {
                        Text(x.name).qsMono(13, .bold).frame(maxWidth: .infinity, alignment: .leading)
                        Text("\(x.n)×").foregroundStyle(QS.dim).frame(width: 38, alignment: .trailing)
                        Text(Fmt.share(x.winRate)).foregroundStyle(QS.dim).frame(width: 40, alignment: .trailing)
                        Text(Fmt.r(x.avgR)).frame(width: 62, alignment: .trailing)
                        Text(QS.money(x.netUsd, plus: true)).foregroundStyle(QS.sign(x.netUsd)).frame(width: 78, alignment: .trailing)
                    }
                    .qsMono(12).lineLimit(1).minimumScaleFactor(0.75)
                    Meter(share: abs(x.netUsd) / far, color: x.netUsd >= 0 ? QS.gain : QS.loss)
                }
                .padding(.horizontal, 14).padding(.vertical, 9)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(x.name): \(x.n) trades, \(Fmt.share(x.winRate)) won, average \(Fmt.r(x.avgR)), \(QS.money(x.netUsd, plus: true))")
            }
            Hairline()
            Note((split == .session ? "By opening time in UTC: Asia 0–7, London 7–13, New York 13–21. " : "") + "Trades, win rate, average R and net result. Small groups are mostly chance.").padding(14)
        }
    }

    @ViewBuilder private func warnings(_ w: PersonalWarnings) -> some View {
        if !w.highRisk.isEmpty || !w.dailyLoss.isEmpty || !w.noSl.isEmpty {
            Panel("Rule checks") {
                Telemetry([
                    TelemetryRow("Trades with over 2% risk", "\(w.highRisk.count)", tone: w.highRisk.isEmpty ? .plain : .warn),
                    TelemetryRow("Trades without a stop", "\(w.noSl.count)", tone: w.noSl.isEmpty ? .plain : .warn),
                ] + w.dailyLoss.prefix(5).map { TelemetryRow("Day loss, \(Fmt.day($0.date))", "\(QS.money(-abs($0.lossUsd))) of \(QS.money($0.limitUsd))", tone: abs($0.lossUsd) >= $0.limitUsd ? .down : .warn) })
            }
        }
    }

    private func log(_ r: PersonalReport, narrow: Bool) -> some View {
        let rows = Array(r.trades.reversed()), shown = all ? rows : Array(rows.prefix(12))
        return Panel("Trade log", meta: "\(rows.count)", padded: false) {
            if !narrow {
                HStack(spacing: 14) {
                    Text("Closed").frame(width: 110, alignment: .leading); Text("Pair").frame(width: 80, alignment: .leading); Text("Side").frame(width: 40, alignment: .leading)
                    Text("Lots").frame(width: 48, alignment: .trailing); Text("Risk").frame(width: 56, alignment: .trailing); Spacer(minLength: 0)
                    Text("R").frame(width: 66, alignment: .trailing); Text("Result").frame(width: 92, alignment: .trailing)
                }
                .qsLabel(9.5).foregroundStyle(QS.dim).padding(.horizontal, 14).padding(.vertical, 8).accessibilityHidden(true)
                Hairline()
            }
            // Den dovne stak gætter højden på rækker, den ikke har tegnet, og de 12 første skal passe præcist over knappen
            if all { LazyVStack(spacing: 0) { trades(shown, narrow) } } else { VStack(spacing: 0) { trades(shown, narrow) } }
            if rows.count > 12 { Hairline(); Button(all ? "Show fewer" : "Show all \(rows.count)") { all.toggle() }.buttonStyle(EdgeStyle()).padding(12) }
        }
    }

    private func trades(_ shown: [PersonalTrade], _ narrow: Bool) -> some View {
        ForEach(shown) { t in
            if t.id != shown.first?.id { Hairline() }
            trade(t, narrow).padding(.horizontal, 14).padding(.vertical, 8).accessibilityElement(children: .combine)
        }
    }

    @ViewBuilder private func trade(_ t: PersonalTrade, _ narrow: Bool) -> some View {
        let r = t.inR ? t.r : nil, side = Text(t.side > 0 ? "Buy" : "Sell").foregroundStyle(QS.side(t.side))
        Group {
            if narrow {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 7) { Text(t.symbol).fontWeight(.bold); side }
                        Text(Fmt.stamp(t.close)).foregroundStyle(QS.dim)
                    }
                    Spacer(minLength: 0)
                    ForEach(t.flags.prefix(1), id: \.self) { Tag(PersonalTrade.flag($0), .warn) }
                    VStack(alignment: .trailing, spacing: 3) { Text(QS.money(t.profitUsd, plus: true)).fontWeight(.semibold).foregroundStyle(QS.sign(t.profitUsd)); Text(Fmt.r(r)).foregroundStyle(QS.dim) }
                }
            } else {
                HStack(spacing: 14) {
                    Text(Fmt.stamp(t.close)).foregroundStyle(QS.dim).frame(width: 110, alignment: .leading)
                    Text(t.symbol).fontWeight(.bold).frame(width: 80, alignment: .leading)
                    side.frame(width: 40, alignment: .leading)
                    Text(Fmt.lots(t.volume)).frame(width: 48, alignment: .trailing)
                    Text(Fmt.pct(t.riskPct, digits: 2)).foregroundStyle(QS.dim).frame(width: 56, alignment: .trailing)
                    HStack(spacing: 5) { ForEach(t.flags, id: \.self) { Tag(PersonalTrade.flag($0), .warn) } }
                    Spacer(minLength: 0)
                    Text(Fmt.r(r)).frame(width: 66, alignment: .trailing)
                    Text(QS.money(t.profitUsd, plus: true)).fontWeight(.semibold).foregroundStyle(QS.sign(t.profitUsd)).frame(width: 92, alignment: .trailing)
                }
            }
        }
        .qsMono(12).lineLimit(1)
    }
}

/// Serverens chance for at bestå, hvis kanten er hel, halv eller væk
private struct PassPanel: View {
    let grid: PassGrid
    var body: some View {
        Panel("Chance to pass", meta: grid.horizonMonths.map { "\(Fmt.number($0, digits: 0)) months" }) {
            Grid(horizontalSpacing: 2, verticalSpacing: 2) {
                GridRow {
                    Text("Risk").qsLabel(9.5).foregroundStyle(QS.dim).gridColumnAlignment(.leading)
                    ForEach(grid.edgeFracs, id: \.self) { Text($0 == 0 ? "No edge" : "\(Fmt.share($0)) edge").qsText(11, .medium).foregroundStyle(QS.dim).frame(maxWidth: .infinity) }
                }
                ForEach(grid.riskPcts, id: \.self) { risk in
                    GridRow {
                        Text(Fmt.pct(risk, digits: 2)).qsMono(12).foregroundStyle(QS.dim).padding(.trailing, 8)
                        ForEach(grid.edgeFracs, id: \.self) { e in
                            let c = grid.cell(e, risk), chosen = grid.chosen.map { $0.edgeFrac == e && $0.riskPct == risk } ?? false
                            Text(Fmt.share(c?.pPass)).qsMono(12, .semibold).frame(maxWidth: .infinity, minHeight: 26)
                                .background(QS.series[1].opacity((c?.pPass ?? 0) * 0.6))
                                .overlay { if chosen { Rectangle().strokeBorder(QS.bone) } }
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            if let n = grid.note { Note(ServerText.english(n)).padding(.top, 12) }
        }
    }
}
