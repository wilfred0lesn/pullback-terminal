// Diagrammet på Overview og Accounts: den handel, der er åben nu. Uden en handel vises signalet eller et valgt par.
import SwiftUI

struct TradeChartPanel: View {
    let dashboard: Dashboard
    let old: Bool
    let height: CGFloat
    @Environment(AppModel.self) private var model
    @Environment(\.qsRoom) private var room
    @State private var picked: String?
    @State private var at: Int?

    var body: some View {
        let subjects = ChartSubject.all(dashboard, account: model.selectedAccount), snap = model.desk.market.value ?? nil
        // Er den valgte handel lukket, vises den næste
        let chosen = subjects.first { $0.id == picked } ?? picked.flatMap { id in Pairs.all.map { ChartSubject.pair($0.sym) }.first { $0.id == id } } ?? subjects.first ?? .pair("EURUSD")
        Panel("Chart", meta: old ? "Old numbers" : "daily", padded: false) { menu(subjects, chosen) } content: {
            if let snap, let chart = TradeChart(chosen, in: snap) {
                VStack(alignment: .leading, spacing: 10) {
                    head(chosen, chart)
                    TradeChartView(chart: chart, old: old, zIn: snap.zIn, at: $at).frame(height: height).id(chosen.id)
                    foot(chart)
                }
                .padding(14)
            } else if let p = model.desk.market.problem {
                HStack(spacing: 12) {
                    Text("The candles could not be loaded. \(p)").qsText(13, .medium).foregroundStyle(QS.amber).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Button("Try again") { Task { await model.loadCandles() } }.buttonStyle(EdgeStyle())
                }
                .padding(14)
            } else if model.desk.market.fetchedAt == nil {
                HStack(spacing: 10) { ProgressView().controlSize(.small); Text("Loading candles").qsText(13, .medium).foregroundStyle(QS.dim) }.frame(maxWidth: .infinity, minHeight: height)
            } else {
                Text("The server has no candles for \(chosen.sym) yet.").qsText(14).foregroundStyle(QS.dim).padding(14)
            }
            missing
        }
        .keepsCandles(model)
        .onChange(of: model.selectedAccountId) { picked = nil }
    }

    private func menu(_ subjects: [ChartSubject], _ chosen: ChartSubject) -> some View {
        Menu {
            ForEach(subjects) { s in
                Button { picked = s.id } label: {
                    switch s {
                    case .position(_, let a): Text("\(s.sym), open trade" + (a.map { " on \($0)" } ?? ""))
                    case .signal(let x, _): Text("\(s.sym), \(Fmt.side(x.side).lowercased()) signal")
                    case .pair: Text(s.sym)
                    }
                }
            }
            Divider()
            ForEach(Pairs.all) { p in Button(p.sym) { picked = ChartSubject.pair(p.sym).id } }
        } label: { Text(chosen.sym).qsMono(12, .semibold) }
        .fixedSize()
        .accessibilityLabel("Pair in the chart, \(chosen.sym)")
    }

    private func head(_ s: ChartSubject, _ chart: TradeChart) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(s.sym).qsVoice(22)
                switch s {
                case .position(let p, let a):
                    Text("\(p.side >= 0 ? "Bought" : "Sold") \(Fmt.lots(p.lots))" + (a.map { " on \($0)" } ?? "")).qsText(14, .medium).foregroundStyle(QS.dim)
                    Spacer(minLength: 0)
                    if let r = p.r { Text(Fmt.r(r)).qsMono(13).foregroundStyle(QS.dim) }
                    if let x = p.pnlUsd { Text(QS.money(x, plus: true)).qsMono(20, .bold).foregroundStyle(QS.sign(x)).contentTransition(.numericText(value: x)) }
                case .signal(let x, let lots):
                    Text("\(Fmt.side(x.side)) signal" + (lots.map { ", \(Fmt.lots($0)) lots" } ?? "")).qsText(14, .medium).foregroundStyle(QS.dim)
                    Spacer(minLength: 0)
                case .pair:
                    Text("No open trade").qsText(14, .medium).foregroundStyle(QS.dim)
                    Spacer(minLength: 0)
                }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            let b = chart.bars[at.flatMap { chart.bars.indices.contains($0) ? $0 : nil } ?? chart.bars.count - 1]
            let shown = room == .narrow ? [("Close", b.c)] : [("O", b.o), ("H", b.h), ("L", b.l), ("C", b.c)]
            Readout(time: DayNo.text(b.day) + (b.live ? ", not closed" : ""), values: shown.map { ($0.0, Fmt.price($0.1, digits: chart.digits)) } + (b.z.map { [("Depth", Fmt.number($0))] } ?? []))
        }
    }

    private func foot(_ chart: TradeChart) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if model.desk.market.problem != nil { Text("New candles could not be loaded. These are from \(Fmt.stamp(model.desk.market.fetchedAt)).").qsText(11, .medium).foregroundStyle(QS.amber) }
            Text("Bright days closed up, grey days closed down. Solid line: the average the model exits on. Dashed: the 10-day average." + (chart.price(.exit) != nil ? " Exit: the model leaves if a day closes \(chart.side > 0 ? "above" : "below") that price." : "")).qsText(11).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
            if let c = model.selectedAccount.flatMap(Altitude.init)?.chance { Text("\(model.selectedAccount?.name ?? "The account"): \(c).").qsText(11, .medium).foregroundStyle(QS.bone.opacity(0.8)) }
        }
    }

    /// Det serveren ikke kunne levere om kontoen
    @ViewBuilder private var missing: some View {
        if let a = model.selectedAccount {
            if a.limits.value == nil || a.buffer.value == nil || a.pass.value == nil {
                VStack(alignment: .leading, spacing: 5) {
                    if a.limits.value == nil { Missing("Loss room", a.limits) }
                    if a.buffer.value == nil { Missing("Buffer", a.buffer) }
                    if a.pass.value == nil { Missing("Chance", a.pass) }
                }
                .padding([.horizontal, .bottom], 14)
            }
        } else if dashboard.accounts.value == nil {
            Missing("Account", dashboard.accounts).padding([.horizontal, .bottom], 14)
        }
    }
}

extension AppModel {
    func loadCandles() async { await desk.loadChart(day: dashboard?.freshness.value?.lastClosed) }
}

extension View {
    /// Nye tal på serveren eller et kvarter gammelt: kurserne hentes igen, så længe skærmen er fremme
    func keepsCandles(_ model: AppModel) -> some View {
        task(id: model.dashboard?.freshness.value?.lastRefreshOkAt) {
            while !Task.isCancelled {
                await model.loadCandles()
                try? await Task.sleep(for: .seconds(300))
            }
        }
    }
}
