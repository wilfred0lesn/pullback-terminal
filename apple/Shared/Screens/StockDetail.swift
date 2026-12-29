// Én aktie: kursen med gennemsnit og omsætning, nøgletal og serverens analyser. Alt er beskrivende, og usikkerheden står ved tallene.
import SwiftUI

struct StockDetail: View {
    let sym: String
    @Environment(AppModel.self) private var model
    @State private var span = 126

    var body: some View {
        let file = model.desk.stock(sym), row = model.desk.snapshot.value??.row(sym)
        LongSheet(sym, sentence: row.map { [$0.name, $0.sector].filter { !$0.isEmpty }.joined(separator: ", ") } ?? (sym == Desk.benchmark ? "S&P 500 fund, the benchmark" : "Not in the latest snapshot")) {
            if sym != Desk.benchmark { Choice(name: "Range", options: [(63, "3M"), (126, "6M"), (252, "1Y"), (100_000, "All")], chosen: span) { span = $0 } }
        } content: {
            Page { size in
                Deck {
                    if let row {
                        let items = [KPI("Price, \(row.ccy)", Fmt.number(row.px))] + EqPeriod.allCases.map { p in KPI(p.title, QS.minus(ChangeBadge.text(row.chg[p]))) }
                        if size.width < 620 { KPIStrip(items) } else { Moves(items: items) }
                    }
                    if size.width >= 960 {
                        HStack(alignment: .top, spacing: 0) {
                            price(file, 380)
                            if let row { Hairline(vertical: true); VStack(spacing: 0) { fundamentals(row); Hairline(); technicals(row) }.frame(width: 330) }
                        }
                        .containerValue(\.flush, true)
                    } else {
                        price(file, size.width < 620 ? 280 : 340)
                        if let row { Columns { fundamentals(row); technicals(row) } }
                    }
                    Feed(name: "The analyses", remote: file.analysis, retry: reload) { a in
                        AnalysisGrid(panels: a.panels)
                        Note("Based on \(a.n) trading days up to \(Fmt.day(a.asof)). These describe the past. They are not signals or forecasts.")
                    }
                }
            }
        }
        .refreshable { await model.desk.load(stock: sym, force: true) }
        .task(id: sym) { await model.desk.load(stock: sym) }
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)
        #endif
    }

    private func reload() { Task { await model.desk.load(stock: sym, force: true) } }

    @ViewBuilder private func price(_ file: StockFile, _ height: CGFloat) -> some View {
        if sym == Desk.benchmark {
            Note("The server has analyses for \(sym), but no daily prices, so there is no price chart.")
        } else {
            Feed(name: "The price history", remote: file.bars, retry: reload) { bars in
                if bars.count > 1 { PricePanel(sym: sym, bars: bars, span: span, height: height) } else { Blank(title: "No price history", text: "The server has no daily prices for \(sym).") }
            }
        }
    }

    private func fundamentals(_ r: EqRow) -> some View {
        Panel("Fundamentals") {
            Telemetry([TelemetryRow("Market cap", Self.big(r.mcapUsd)), TelemetryRow("P/E", Fmt.number(r.pe, digits: 1), tone: r.pe == nil ? .quiet : .plain), TelemetryRow("Dividend yield", Fmt.pct(r.divYieldPct, digits: 2), tone: r.divYieldPct == nil ? .quiet : .plain),
                       TelemetryRow("Industry", r.industry.isEmpty ? Fmt.missing : r.industry), TelemetryRow("Exchange", r.exchange.isEmpty ? Fmt.missing : r.exchange)])
            if r.pe == nil || r.divYieldPct == nil { Note("The server's price source does not include every fundamental yet.").padding(.top, 8) }
        }
    }
    private func technicals(_ r: EqRow) -> some View {
        Panel("Technicals") {
            Telemetry([TelemetryRow("RSI 14", Fmt.number(r.rsi14, digits: 0)), TelemetryRow("Against 50-day average", QS.minus(ChangeBadge.text(r.vsSma50, 1))), TelemetryRow("Against 200-day average", QS.minus(ChangeBadge.text(r.vsSma200, 1))),
                       TelemetryRow("Volume against 20 days", r.relVol.map { Fmt.number($0, digits: 1) + "×" } ?? Fmt.missing), TelemetryRow("52-week low to high", "\(Fmt.number(r.lo52)) – \(Fmt.number(r.hi52))")])
            RangeBar(at: r.pos52).padding(.top, 6)
        }
    }

    /// 3512000000000 → "$3.51T"
    static func big(_ x: Double?) -> String {
        guard let x else { return Fmt.missing }
        return x >= 1e12 ? "$\(Fmt.fixed(x / 1e12, 2))T" : x >= 1e9 ? "$\(Fmt.fixed(x / 1e9, 1))B" : "$\(Fmt.fixed(x / 1e6, 0))M"
    }
}

/// Kursen og dens bevægelser på én linje
private struct Moves: View {
    let items: [KPI]
    @Environment(\.sheet) private var sheet
    var body: some View {
        HStack(spacing: 0) {
            ForEach(items) { k in
                if k.id != items.first?.id { Hairline(vertical: true) }
                VStack(alignment: .leading, spacing: 1) { Text(k.name).qsLabel().foregroundStyle(QS.dim); Text(k.value).qsText(16).foregroundStyle(QS.bone) }
                    .lineLimit(1).padding(.horizontal, sheet.pad).padding(.vertical, 7).frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .combine)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .surface()
    }
}

// MARK: Kursen

private struct PricePanel: View {
    let sym: String
    let bars: [EqBar]
    let span: Int
    let height: CGFloat

    var body: some View {
        // Løbende summer, så et snit ikke tælles forfra for hver dag
        let sums = bars.reduce(into: [0.0]) { $0.append(($0.last ?? 0) + $1.c) }, from = max(0, bars.count - span), shown = Array(from..<bars.count)
        let mean = { (n: Int) in shown.map { i in Profile.Point(x: Double(i), y: i + 1 >= n ? (sums[i + 1] - sums[i + 1 - n]) / Double(n) : nil) } }
        let first = DayNo.parse(bars[from].d) ?? 0, last = DayNo.parse(bars[bars.count - 1].d) ?? 0, axis = Profile.days(Double(first), Double(last))
        let day = { (x: Double) in bars.indices.contains(Int(x)) ? DayNo.parse(bars[Int(x)].d) : nil }
        Panel("Price", meta: "daily") {
            Profile(label: "Price of \(sym), \(shown.count) trading days", series: [.init(name: "Close", points: shown.map { .init(x: Double($0), y: bars[$0].c) }, stroke: .main), .init(name: "50-day average", points: mean(50), stroke: .average), .init(name: "200-day average", points: mean(200), stroke: .average)],
                    candles: shown.count <= 260 ? shown.map { .init(x: Double($0), open: bars[$0].o, high: bars[$0].h, low: bars[$0].l, close: bars[$0].c) } : [],
                    foot: ("Volume", shown.map { .init(x: Double($0), y: bars[$0].v) }, { StockDetail.big($0).replacingOccurrences(of: "$", with: "") }),
                    height: height, scaleRight: true, short: { day($0).map { axis(Double($0)) } ?? "" },
                    long: { x in day(x).map { d in let b = bars[Int(x)]; return "\(DayNo.text(d)) open \(Fmt.number(b.o)) high \(Fmt.number(b.h)) low \(Fmt.number(b.l))" } ?? "" }, idle: "Last day, \(DayNo.text(last))", show: { Fmt.number($0) })
        }
    }
}

// MARK: Analyser

/// To eller tre spalter, når der er plads, med en streg imellem
private struct AnalysisGrid: View {
    let panels: [AnalysisPanel]
    @Environment(\.qsRoom) private var room
    var body: some View {
        let n = room == .wide ? 3 : room == .mid ? 2 : 1
        HStack(alignment: .top, spacing: 0) {
            ForEach(0..<n, id: \.self) { k in
                if k > 0 { Hairline(vertical: true) }
                VStack(spacing: 0) { ForEach(panels.enumerated().filter { $0.offset % n == k }.map(\.element)) { AnalysisCard(panel: $0); Hairline() } }.frame(maxWidth: .infinity)
            }
        }
        .containerValue(\.flush, true)
    }
}

struct AnalysisCard: View {
    let panel: AnalysisPanel
    var body: some View {
        Panel(ServerText.english(panel.title)) {
            VStack(alignment: .leading, spacing: 12) {
                if panel.ok { ForEach(Array(panel.views.enumerated()), id: \.offset) { AnalysisBody(view: $0.element) } }
                if let n = panel.note { Note(ServerText.english(n), panel.ok ? .quiet : .warn) }
            }
        }
    }
}

private struct AnalysisBody: View {
    let view: AnalysisView
    @Environment(\.sheet) private var sheet

    var body: some View {
        switch view {
        case .stats(let rows): stats(rows)
        case .line(let d, let series, let unit, let refs):
            // Højst to kurver ud over hovedkurven kan kendes fra hinanden
            lines(d, series.prefix(3).enumerated().map { i, s in .init(name: ServerText.english(s.name), points: points(d, s.v), stroke: i == 0 ? .main : .other) }, unit, refs)
        case .bands(let d, let mid, let lo, let hi, let unit): lines(d, [.init(name: "Middle", points: points(d, mid), stroke: .main)], unit, [], band: ("Likely range", points(d, lo), points(d, hi)))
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
                        Text(ServerText.english(r.label)).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 8)
                        if r.warn { Pip(tone: .warn) }
                        num(r.text.map(ServerText.english) ?? r.shown).qsText(13).foregroundStyle(QS.bone).multilineTextAlignment(.trailing)
                    }
                    // Intervallet er en del af tallet, ikke en fodnote
                    if let c = r.range { num("95% range \(c)").qsLabel().foregroundStyle(QS.text).frame(maxWidth: .infinity, alignment: .trailing) }
                    if let h = r.hint { num(ServerText.english(h)).qsLabel().foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .trailing).multilineTextAlignment(.trailing) }
                }
                .padding(.vertical, 4)
                .accessibilityElement(children: .combine)
            }
        }
    }

    /// Aksen er dage frem, ellers handelsdage i rækkefølge
    private func points(_ d: [String], _ v: [Double?]) -> [Profile.Point] {
        let x = AnalysisView.steps(d) ?? d.indices.map(Double.init), n = min(x.count, v.count), step = max(1, n / 500)
        return stride(from: 0, to: n, by: step).map { .init(x: x[$0], y: v[$0]) }
    }

    private func lines(_ d: [String], _ series: [Profile.Series], _ unit: String, _ refs: [AnalysisView.Ref], band: (String, [Profile.Point], [Profile.Point])? = nil) -> some View {
        let steps = AnalysisView.steps(d) != nil, ends = [d.first, d.last].compactMap { $0.flatMap { DayNo.parse($0) } }, axis = Profile.days(Double(ends.first ?? 0), Double(ends.last ?? 0))
        let day = { (x: Double) in d.indices.contains(Int(x)) ? DayNo.parse(d[Int(x)]) : nil }, tail = unit == "%" ? "%" : ""
        return VStack(alignment: .leading, spacing: 4) {
            Profile(label: series.map(\.name).joined(separator: ", "), series: series, refs: refs.map { .init(y: $0.y, label: ServerText.english($0.label), kind: .mark) }, band: band.map { (name: $0.0, low: $0.1, high: $0.2) }, height: 160, ticks: steps ? .numbers : .changes,
                    short: { steps ? Fmt.number($0, digits: 0) : day($0).map { axis(Double($0)) } ?? "" }, long: { x in steps ? "Day \(Fmt.number(x, digits: 0))" : day(x).map(DayNo.text) ?? "" },
                    show: { Fmt.number($0, digits: abs($0) < 10 ? 2 : 1) + tail }, axis: { v, n in Fmt.number(v, digits: n) + tail }, named: false)
            if steps { Text("Trading days").qsLabel().foregroundStyle(QS.dim) }
        }
    }

    // MARK: Fordeling og punkter

    /// Akserne til de to tegninger uden tid
    private struct Axes {
        let r: CGRect
        let x, y: ClosedRange<Double>
        init(_ s: CGSize, _ sheet: SheetSize, x: ClosedRange<Double>, y: ClosedRange<Double>) {
            self.x = x; self.y = y
            r = CGRect(x: 40, y: 8, width: max(20, s.width - 48), height: max(20, s.height - sheet.label - 20))
        }
        func px(_ v: Double) -> CGFloat { r.minX + (v - x.lowerBound) / max(1e-9, x.upperBound - x.lowerBound) * r.width }
        func py(_ v: Double) -> CGFloat { r.maxY - (v - y.lowerBound) / max(1e-9, y.upperBound - y.lowerBound) * r.height }
        func draw(_ pen: Pen) {
            for (k, span, n) in [(true, x, r.width / 60), (false, y, r.height / 36)] {
                let step = Profile.Plot.nice(span.upperBound - span.lowerBound, max(2, n)), digits = Draw.digits(step, max: 3)
                for v in Profile.Plot.ticks(span.lowerBound, span.upperBound, step) {
                    let s = v == 0 ? "0" : Fmt.number(v, digits: digits)
                    if k { pen.v(px(v), r.maxY, r.maxY + 4); pen.text(s, px(v), r.maxY + 14, QS.dim, .middle) } else { pen.h(py(v), r.minX, r.maxX, Pen.grid); pen.text(s, r.minX - 6, py(v), QS.dim, .right) }
                }
            }
            pen.h(r.maxY, r.minX, r.maxX)
        }
    }

    private func hist(_ bins: [AnalysisView.Bin], _ unit: String) -> some View {
        let normal = bins.contains { $0.ref != nil }
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 14) {
                Text("Days, by daily move in \(unit.isEmpty ? "%" : unit)").foregroundStyle(QS.text)
                if normal { HStack(spacing: 6) { Rectangle().fill(QS.bone).frame(width: 24, height: 2); Text("Normal distribution").foregroundStyle(QS.text) }.fixedSize() }
            }
            .qsLabel()
            Canvas { c, s in
                let pen = Pen(c: c, sheet: sheet), a = Axes(s, sheet, x: (bins.first?.x0 ?? 0)...max(bins.first?.x0 ?? 0, bins.last?.x1 ?? 1), y: 0...max(1, bins.map { max($0.n, $0.ref ?? 0) }.max() ?? 1))
                a.draw(pen)
                for b in bins where b.n > 0 { pen.box(CGRect(x: a.px(b.x0) + 0.5, y: a.py(b.n), width: max(1, a.px(b.x1) - a.px(b.x0) - 1), height: a.r.maxY - a.py(b.n)), nil, fill: QS.edge) }
                pen.poly(bins.compactMap { b in b.ref.map { CGPoint(x: a.px((b.x0 + b.x1) / 2), y: a.py($0)) } }, QS.bone, 2)
            }
            .frame(height: 170)
            .accessibilityElement()
            .accessibilityLabel(bins.max { $0.n < $1.n }.map { "Distribution of daily moves. Most days, \(Fmt.number($0.n, digits: 0)), were between \(Fmt.number($0.x0)) and \(Fmt.number($0.x1))." } ?? "Distribution of daily moves")
        }
    }

    private func scatter(_ x: [Double], _ y: [Double], _ xl: String, _ yl: String, _ fit: AnalysisView.Fit?) -> some View {
        let n = min(x.count, y.count), step = max(1, n / 500), lo = x.min() ?? 0, hi = max(lo + 1e-6, x.max() ?? 1), low = y.min() ?? 0, high = max(low + 1e-6, y.max() ?? 1)
        return VStack(alignment: .leading, spacing: 4) {
            Text("Up: \(ServerText.english(yl)). Across: \(ServerText.english(xl)).").qsLabel().foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
            Canvas { c, s in
                let pen = Pen(c: c, sheet: sheet), a = Axes(s, sheet, x: lo...hi, y: low...high)
                a.draw(pen)
                if x.contains(where: { $0 < 0 }) { pen.v(a.px(0), a.r.minY, a.r.maxY, QS.edge, dash: QS.centre) }
                for i in stride(from: 0, to: n, by: step) { pen.dot(CGPoint(x: a.px(x[i]), y: a.py(y[i])), 1.4, QS.dim) }
                if let fit { var inside = pen; inside.c.clip(to: Path(a.r)); inside.line(CGPoint(x: a.px(lo), y: a.py(fit.intercept + fit.slope * lo)), CGPoint(x: a.px(hi), y: a.py(fit.intercept + fit.slope * hi)), QS.bone, 2) }
            }
            .frame(height: 190)
            .accessibilityElement()
            .accessibilityLabel("\(n) days as points" + (fit.map { ". The line rises \(Fmt.number($0.slope)) for each 1 across" } ?? ""))
        }
    }
}

/// Samvariation: tallet står i feltet, og tonen følger styrken. Går to aktier modsat, er feltet et omrids.
private struct Matrix: View {
    let labels: [String]
    let m: [[Double]]
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                GridRow {
                    Color.clear.frame(width: 1, height: 1)
                    ForEach(labels, id: \.self) { Text($0).qsLabel().foregroundStyle(QS.dim).frame(minHeight: 22) }
                }
                ForEach(Array(labels.enumerated()), id: \.offset) { i, name in
                    GridRow {
                        Text(name).qsLabel().foregroundStyle(QS.dim).gridColumnAlignment(.trailing).padding(.trailing, 6)
                        ForEach(labels.indices, id: \.self) { j in
                            let v = i < m.count && j < m[i].count ? m[i][j] : .nan
                            num(v.isFinite ? Fmt.fixed(v, 2) : Fmt.missing).qsText(12).foregroundStyle(QS.bone).frame(width: 52, height: 24)
                                .background(QS.bone.opacity(v.isFinite && v > 0 ? min(1, v) * 0.3 : 0))
                                .overlay { Rectangle().strokeBorder(v < 0 ? QS.dim : QS.rule, lineWidth: v < 0 ? 1 : 0.5) }
                        }
                    }
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}
