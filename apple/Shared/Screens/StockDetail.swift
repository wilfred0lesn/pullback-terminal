// Én aktie: kursen med sigtekorn, nøgletal og serverens analyser. Alt er beskrivende, og usikkerheden står ved tallene.
import Charts
import SwiftUI

struct StockDetail: View {
    let sym: String
    @Environment(AppModel.self) private var model

    var body: some View {
        let file = model.desk.stock(sym), row = model.desk.snapshot.value??.row(sym)
        Page { size in
            VStack(alignment: .leading, spacing: 0) {
                head(row)
                Deck {
                    if let row {
                        KPIStrip(EqPeriod.allCases.map { p in KPI(p.title, ChangeBadge.text(row.chg[p]), tone: .sign(row.chg[p])) })
                    }
                    if sym == Desk.benchmark {
                        Note("The server has analyses for \(sym), but no daily prices, so there is no price chart.")
                    } else {
                        Feed(name: "The price history", remote: file.bars, retry: reload) { bars in
                            if bars.count > 1 { PricePanel(sym: sym, bars: bars, height: size.width < 620 ? 220 : 300) } else { Blank(title: "No price history", text: "The server has no daily prices for \(sym).") }
                        }
                    }
                    if let row { facts(row) }
                    Feed(name: "The analyses", remote: file.analysis, retry: reload) { a in
                        Text("Analysis").qsLabel(11).foregroundStyle(QS.dim).padding(.top, 8).accessibilityAddTraits(.isHeader)
                        AnalysisGrid(panels: a.panels)
                        Note("Based on \(a.n) trading days up to \(Fmt.day(a.asof)). These describe the past. They are not signals or forecasts.")
                    }
                }
            }
        }
        .refreshable { await model.desk.load(stock: sym, force: true) }
        .task(id: sym) { await model.desk.load(stock: sym) }
        .qsScreen(sym)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)
        #endif
    }

    private func reload() { Task { await model.desk.load(stock: sym, force: true) } }

    private func head(_ r: EqRow?) -> some View {
        HStack(alignment: .lastTextBaseline, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text(sym).qsVoice(34)
                Text(r.map { [$0.name, $0.sector].filter { !$0.isEmpty }.joined(separator: ", ") } ?? (sym == Desk.benchmark ? "S&P 500 fund, the benchmark" : "Not in the latest snapshot")).qsText(13).foregroundStyle(QS.dim).lineLimit(2)
            }
            Spacer(minLength: 0)
            if let r {
                VStack(alignment: .trailing, spacing: 5) {
                    Text(Fmt.number(r.px)).qsMono(26, .semibold).lineLimit(1).fixedSize()
                    HStack(spacing: 6) { Text(r.ccy).qsMono(11).foregroundStyle(QS.dim); ChangeBadge(value: r.chg.d1) }
                }
            }
        }
        .padding(.top, 16)
        .qsInset()
    }

    private func facts(_ r: EqRow) -> some View {
        Columns {
            Panel("Fundamentals") {
                Telemetry([TelemetryRow("Market cap", Self.big(r.mcapUsd)), TelemetryRow("P/E", Fmt.number(r.pe, digits: 1), tone: r.pe == nil ? .quiet : .plain), TelemetryRow("Dividend yield", Fmt.pct(r.divYieldPct, digits: 2), tone: r.divYieldPct == nil ? .quiet : .plain),
                           TelemetryRow("Industry", r.industry.isEmpty ? Fmt.missing : r.industry), TelemetryRow("Exchange", r.exchange.isEmpty ? Fmt.missing : r.exchange)])
                if r.pe == nil || r.divYieldPct == nil { Note("The server's price source does not include every fundamental yet.").padding(.top, 12) }
            }
            Panel("Technicals") {
                Telemetry([TelemetryRow("RSI 14", Fmt.number(r.rsi14, digits: 0)), TelemetryRow("Against 50-day average", ChangeBadge.text(r.vsSma50, 1)), TelemetryRow("Against 200-day average", ChangeBadge.text(r.vsSma200, 1)),
                           TelemetryRow("52-week low to high", "\(Fmt.number(r.lo52)) – \(Fmt.number(r.hi52))"), TelemetryRow("Volume against 20 days", r.relVol.map { Fmt.number($0, digits: 1) + "×" } ?? Fmt.missing)])
            }
        }
    }

    /// 3512000000000 → "$3.51T"
    static func big(_ x: Double?) -> String {
        guard let x else { return Fmt.missing }
        return x >= 1e12 ? "$\(Fmt.fixed(x / 1e12, 2))T" : x >= 1e9 ? "$\(Fmt.fixed(x / 1e9, 1))B" : "$\(Fmt.fixed(x / 1e6, 0))M"
    }
}

// MARK: Kursen

private struct PricePanel: View {
    let sym: String
    @State private var span = 126
    @State private var at: Date?
    let height: CGFloat
    private let all: [Bar]

    struct Bar: Identifiable { let bar: EqBar; let date: Date; let s50, s200: Double?; var id: String { bar.d } }

    init(sym: String, bars: [EqBar], height: CGFloat) {
        self.sym = sym
        self.height = height
        // Løbende summer, så et snit ikke tælles forfra for hver dag
        var sums = [0.0]
        for b in bars { sums.append(sums[sums.count - 1] + b.c) }
        func mean(_ n: Int, _ i: Int) -> Double? { i + 1 >= n ? (sums[i + 1] - sums[i + 1 - n]) / Double(n) : nil }
        all = bars.enumerated().map { i, b in Bar(bar: b, date: Fmt.axisDate(b.d), s50: mean(50, i), s200: mean(200, i)) }
    }

    var body: some View {
        let shown = Array(all.suffix(span)), pick = shown.nearest(at) { $0.date }, on = pick ?? shown[shown.count - 1]
        let values = shown.flatMap { [$0.bar.l, $0.bar.h, $0.s50, $0.s200].compactMap { $0 } }, lo = values.min() ?? 0, hi = values.max() ?? 1, pad = (hi - lo) * 0.04
        Panel("Price", meta: "daily") {
            Choice(name: "Range", options: [(63, "3M"), (126, "6M"), (252, "1Y"), (100_000, "All")], chosen: span) { span = $0 }
        } content: {
            VStack(alignment: .leading, spacing: 10) {
                Readout(time: Fmt.day(on.bar.d), values: [("O", Fmt.number(on.bar.o)), ("H", Fmt.number(on.bar.h)), ("L", Fmt.number(on.bar.l)), ("C", Fmt.number(on.bar.c))])
                Legend(items: [("Close", QS.series[0]), ("50-day average", QS.series[1]), ("200-day average", QS.series[2])])
                Chart {
                    // Dagens spænd bag lukkekursen, når der er plads til det
                    if shown.count <= 130 {
                        ForEach(shown) { b in
                            RectangleMark(x: .value("Day", b.date), yStart: .value("Low", b.bar.l), yEnd: .value("High", b.bar.h), width: 2).foregroundStyle(QS.bone.opacity(0.16))
                        }
                    }
                    ForEach(shown) { b in
                        if let y = b.s200 { LineMark(x: .value("Day", b.date), y: .value("Price", y), series: .value("Line", "200")).foregroundStyle(QS.series[2]).lineStyle(StrokeStyle(lineWidth: 1.3, dash: QS.thirdDash)) }
                        if let y = b.s50 { LineMark(x: .value("Day", b.date), y: .value("Price", y), series: .value("Line", "50")).foregroundStyle(QS.series[1]).lineStyle(StrokeStyle(lineWidth: 1.3)) }
                        LineMark(x: .value("Day", b.date), y: .value("Price", b.bar.c), series: .value("Line", "Close")).foregroundStyle(QS.series[0]).lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                    }
                    if let pick {
                        RuleMark(x: .value("Day", pick.date)).foregroundStyle(QS.dim.opacity(0.7)).lineStyle(StrokeStyle(lineWidth: 1))
                        RuleMark(y: .value("Price", pick.bar.c)).foregroundStyle(QS.dim.opacity(0.4)).lineStyle(StrokeStyle(lineWidth: 1))
                        PointMark(x: .value("Day", pick.date), y: .value("Price", pick.bar.c)).foregroundStyle(QS.panel).symbolSize(110)
                        PointMark(x: .value("Day", pick.date), y: .value("Price", pick.bar.c)).foregroundStyle(QS.series[0]).symbolSize(50)
                    }
                }
                .chartYScale(domain: (lo - pad)...(hi + pad))
                .chartXScale(domain: shown[0].date...shown[shown.count - 1].date)
                .chartXSelection(value: $at)
                .qsAxes(ticks: height < 250 ? 4 : 6) { Fmt.number($0, digits: hi < 10 ? 2 : 0) }
                .frame(height: height)
                .accessibilityLabel("Price of \(sym)")
                volume(shown, on)
            }
        }
    }

    private func volume(_ shown: [Bar], _ on: Bar) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Readout(time: "Volume", values: [("", on.bar.v.map { StockDetail.big($0).replacingOccurrences(of: "$", with: "") } ?? Fmt.missing)])
            Chart(shown) { b in
                BarMark(x: .value("Day", b.date), y: .value("Volume", b.bar.v ?? 0), width: .fixed(shown.count > 130 ? 1 : 2)).foregroundStyle(b.id == on.id && at != nil ? QS.bone : QS.dim.opacity(0.55))
            }
            .chartXScale(domain: shown[0].date...shown[shown.count - 1].date)
            .chartXSelection(value: $at)
            .chartXAxis(.hidden)
            .chartYAxis(.hidden)
            .frame(height: 44)
            .accessibilityLabel("Volume")
        }
    }
}

// MARK: Analyser

/// To spalter, når der er plads. Hver anden i hver, så rækkefølgen kan følges på tværs.
private struct AnalysisGrid: View {
    let panels: [AnalysisPanel]
    @Environment(\.qsRoom) private var room
    var body: some View {
        if room == .narrow { ForEach(panels) { AnalysisCard(panel: $0) } } else {
            HStack(alignment: .top, spacing: 12) {
                ForEach(0..<2, id: \.self) { k in
                    VStack(spacing: 12) { ForEach(panels.enumerated().filter { $0.offset % 2 == k }.map(\.element)) { AnalysisCard(panel: $0) } }.frame(maxWidth: .infinity)
                }
            }
        }
    }
}

struct AnalysisCard: View {
    let panel: AnalysisPanel
    var body: some View {
        Panel(ServerText.english(panel.title)) {
            VStack(alignment: .leading, spacing: 14) {
                if panel.ok { ForEach(Array(panel.views.enumerated()), id: \.offset) { AnalysisBody(view: $0.element) } }
                if let n = panel.note { Note(ServerText.english(n), panel.ok ? .quiet : .warn) }
            }
        }
    }
}

private struct AnalysisBody: View {
    let view: AnalysisView

    var body: some View {
        switch view {
        case .stats(let rows): stats(rows)
        case .line(let d, let series, let unit, let refs): line(d, series, unit, refs)
        case .bands(let d, let mid, let lo, let hi, let unit): bands(d, mid, lo, hi, unit)
        case .hist(let bins, let unit): hist(bins, unit)
        case .scatter(let x, let y, let xl, let yl, let fit): scatter(x, y, xl, yl, fit)
        case .matrix(let labels, let m): Matrix(labels: labels, m: m)
        }
    }

    private func stats(_ rows: [StatRow]) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.offset) { i, r in
                if i > 0 { Hairline() }
                VStack(alignment: .leading, spacing: 0) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(ServerText.english(r.label)).qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 8)
                        Text(ServerText.english(r.shown)).qsMono(13, .semibold).foregroundStyle(r.warn ? QS.amber : QS.bone).multilineTextAlignment(.trailing)
                    }
                    // Intervallet er en del af tallet, ikke en fodnote
                    if let c = r.range { Text("95% range \(c)").qsMono(11).foregroundStyle(QS.dim).frame(maxWidth: .infinity, alignment: .trailing) }
                    if let h = r.hint { Text(ServerText.english(h)).qsText(11).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .trailing).multilineTextAlignment(.trailing) }
                }
                .padding(.vertical, 6)
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.vertical, -6)
    }

    private struct Dot<X>: Identifiable { let id: Int; let x: X; let v: Double; let color: Int; let run: Int }
    /// Et hul i tallene bliver et hul i linjen
    private static func dots<X>(_ x: [X], _ v: [Double?], _ k: Int) -> [Dot<X>] {
        let step = max(1, x.count / 400)
        var run = 0, out: [Dot<X>] = []
        for i in stride(from: 0, to: min(x.count, v.count), by: step) {
            guard let y = v[i] else { run += 1; continue }
            out.append(Dot(id: k * 1_000_000 + i, x: x[i], v: y, color: k, run: run))
        }
        return out
    }

    @ViewBuilder private func line(_ d: [String], _ series: [AnalysisView.Series], _ unit: String, _ refs: [AnalysisView.Ref]) -> some View {
        let shown = Array(series.prefix(QS.series.count))
        VStack(alignment: .leading, spacing: 10) {
            Legend(items: shown.enumerated().map { (ServerText.english($1.name), QS.series[$0]) })
            if let s = AnalysisView.steps(d) { lines(s, shown, unit, refs); days } else { lines(d.map(Fmt.axisDate), shown, unit, refs) }
        }
    }
    private var days: some View { Text("Trading days").qsText(11).foregroundStyle(QS.dim) }

    private func lines<X: Plottable>(_ x: [X], _ series: [AnalysisView.Series], _ unit: String, _ refs: [AnalysisView.Ref]) -> some View {
        Chart {
            ForEach(Array(refs.enumerated()), id: \.offset) { _, r in
                RuleMark(y: .value("Reference", r.y)).foregroundStyle(QS.dim).lineStyle(StrokeStyle(lineWidth: 1.2, dash: [6, 4]))
                    .annotation(position: .top, alignment: .leading, spacing: 2) { Text(ServerText.english(r.label)).qsText(10).foregroundStyle(QS.dim) }
            }
            ForEach(series.enumerated().flatMap { Self.dots(x, $1.v, $0) }) { p in
                LineMark(x: .value("Day", p.x), y: .value("Value", p.v), series: .value("Series", "\(p.color).\(p.run)")).foregroundStyle(QS.series[p.color]).lineStyle(StrokeStyle(lineWidth: 1.6, lineJoin: .round, dash: p.color == 2 ? QS.thirdDash : []))
            }
        }
        .chartYScale(domain: .automatic(includesZero: false))
        .qsAxes(ticks: 4, numbers: X.self == Double.self) { Self.axis($0, unit) }
        .frame(height: 150)
    }

    private func bands(_ d: [String], _ mid: [Double?], _ lo: [Double?], _ hi: [Double?], _ unit: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Legend(items: [("Middle", QS.series[0]), ("Likely range", QS.series[1])])
            if let s = AnalysisView.steps(d) { band(s, mid, lo, hi, unit); days } else { band(d.map(Fmt.axisDate), mid, lo, hi, unit) }
        }
    }

    private func band<X: Plottable>(_ x: [X], _ mid: [Double?], _ lo: [Double?], _ hi: [Double?], _ unit: String) -> some View {
        Chart {
            ForEach(x.indices.filter { $0 < lo.count && $0 < hi.count }, id: \.self) { i in
                if let a = lo[i], let b = hi[i] { AreaMark(x: .value("Day", x[i]), yStart: .value("Low", a), yEnd: .value("High", b)).foregroundStyle(QS.series[1].opacity(0.25)) }
            }
            ForEach(Self.dots(x, mid, 0)) { p in LineMark(x: .value("Day", p.x), y: .value("Value", p.v)).foregroundStyle(QS.series[0]).lineStyle(StrokeStyle(lineWidth: 1.8)) }
        }
        .chartXScale(domain: .automatic(includesZero: false))
        .chartYScale(domain: .automatic(includesZero: false))
        .qsAxes(ticks: 4, numbers: X.self == Double.self) { Self.axis($0, unit) }
        .frame(height: 150)
    }

    private func hist(_ bins: [AnalysisView.Bin], _ unit: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if bins.contains(where: { $0.ref != nil }) { Legend(items: [("Days", QS.series[1]), ("Normal distribution", QS.series[0])]) }
            Chart {
                ForEach(Array(bins.enumerated()), id: \.offset) { _, b in
                    RectangleMark(xStart: .value("From", b.x0), xEnd: .value("To", b.x1), yStart: .value("Zero", 0), yEnd: .value("Days", b.n)).foregroundStyle(QS.series[1].opacity(0.75))
                    if let r = b.ref { LineMark(x: .value("Middle", (b.x0 + b.x1) / 2), y: .value("Normal", r)).foregroundStyle(QS.series[0]).lineStyle(StrokeStyle(lineWidth: 1.8)) }
                }
            }
            .qsAxes(numbers: true) { Fmt.number($0, digits: 0) }
            .frame(height: 150)
            Text("Daily move in \(unit.isEmpty ? "%" : unit)").qsText(11).foregroundStyle(QS.dim)
        }
    }

    private func scatter(_ x: [Double], _ y: [Double], _ xl: String, _ yl: String, _ fit: AnalysisView.Fit?) -> some View {
        let n = min(x.count, y.count), step = max(1, n / 500), lo = x.min() ?? 0, hi = x.max() ?? 1
        return VStack(alignment: .leading, spacing: 8) {
            Text(ServerText.english(yl)).qsText(11).foregroundStyle(QS.dim)
            Chart {
                ForEach(Array(stride(from: 0, to: n, by: step)), id: \.self) { i in PointMark(x: .value("X", x[i]), y: .value("Y", y[i])).foregroundStyle(QS.series[1].opacity(0.45)).symbolSize(12) }
                if let fit { ForEach([lo, hi], id: \.self) { v in LineMark(x: .value("X", v), y: .value("Y", fit.intercept + fit.slope * v)).foregroundStyle(QS.series[0]).lineStyle(StrokeStyle(lineWidth: 1.8)) } }
            }
            .qsAxes(numbers: true) { Fmt.number($0, digits: 0) }
            .frame(height: 170)
            Text(ServerText.english(xl)).qsText(11).foregroundStyle(QS.dim).frame(maxWidth: .infinity, alignment: .trailing)
        }
    }

    private static func axis(_ x: Double, _ unit: String) -> String { Fmt.number(x, digits: abs(x) < 10 && x != x.rounded() ? 1 : 0) + (unit == "%" ? "%" : "") }
}

/// Samvariation: tallet står i feltet, og tonen følger det. 0 er neutral, også hvor to aktier går modsat.
private struct Matrix: View {
    let labels: [String]
    let m: [[Double]]
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            Grid(horizontalSpacing: 2, verticalSpacing: 2) {
                GridRow {
                    Color.clear.frame(width: 1, height: 1)
                    ForEach(labels, id: \.self) { Text($0).qsMono(10, .semibold).foregroundStyle(QS.dim) }
                }
                ForEach(Array(labels.enumerated()), id: \.offset) { i, name in
                    GridRow {
                        Text(name).qsMono(10, .semibold).foregroundStyle(QS.dim).gridColumnAlignment(.trailing).padding(.trailing, 4)
                        ForEach(labels.indices, id: \.self) { j in
                            let v = i < m.count && j < m[i].count ? m[i][j] : .nan
                            Text(v.isFinite ? Fmt.fixed(v, 2) : Fmt.missing).qsMono(11).foregroundStyle(QS.bone).frame(width: 46, height: 26)
                                .background((v < 0 ? QS.loss : QS.series[1]).opacity(v.isFinite ? min(1, abs(v)) * 0.55 : 0))
                        }
                    }
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}
