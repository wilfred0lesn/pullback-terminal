// Labs øvrige paneler: overfladen over alle strategier, runde 4, tid til en afgørelse, protokollen og testkontoen.
import Charts
import SwiftUI

// MARK: Overfladen

/// Rullende 12-måneders Sharpe for hver strategi, måned for måned. Blå er over nul og rød under, så farveblinde også kan se forskel.
struct SurfacePanel: View {
    let surface: LabSurface
    @Binding var chosen: String?
    @Environment(\.qsRoom) private var room
    @State private var month: Int?
    @ScaledMetric(relativeTo: .caption2) private var rowHeight: CGFloat = 16
    static let far = 2.5

    private var row: Int { surface.row(chosen) ?? surface.c1 ?? 0 }

    var body: some View {
        let i = min(row, surface.streams.count - 1), j = min(month ?? surface.months.count - 1, surface.months.count - 1), s = surface.streams[i], sum = surface.summary(i)
        Panel("Strategy surface", meta: room == .narrow ? nil : "Sharpe over 12 months") {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("\(s.id)  \(ServerText.english(s.label))").qsText(14, .semibold).lineLimit(1).minimumScaleFactor(0.8)
                    Readout(time: DayNo.parse(surface.months[j] + "-01").map(DayNo.monthText) ?? "", values: [("Sharpe", Fmt.number(surface.rows[i][j]))] + (room == .narrow ? [] : [("Above zero", Fmt.share(sum.positive))]) + [("Average", Fmt.number(sum.mean))])
                }
                heat(i, j)
                legend
                SurfaceLine(surface: surface, row: i, month: $month)
                if surface.unread > 0 { Note("\(surface.unread) rows could not be read and are missing here.", .warn) }
                Note("Each row is a strategy, each column a month. The number is the return against its own swings over the last 12 months. Neighbouring months share 11 months of data, so a long stripe is not many separate results.")
            }
        }
    }

    private func heat(_ i: Int, _ j: Int) -> some View {
        let n = surface.months.count, count = surface.streams.count
        return HStack(alignment: .top, spacing: 8) {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(surface.streams.enumerated()), id: \.offset) { k, s in
                    Text(room == .narrow ? s.id : ServerText.english(s.label)).qsMono(10, k == i ? .bold : .medium).foregroundStyle(k == i ? QS.bone : QS.dim)
                        .lineLimit(1).minimumScaleFactor(0.7).frame(height: rowHeight).contentShape(Rectangle()).onTapGesture { chosen = s.id }
                }
            }
            .frame(width: room == .narrow ? 36 : 168, alignment: .leading)
            VStack(spacing: 4) {
                Canvas { c, size in
                    let w = size.width / CGFloat(n), h = size.height / CGFloat(count)
                    for (r, values) in surface.rows.enumerated() {
                        for (m, v) in values.enumerated() {
                            guard let v else { continue }
                            // Kanterne afrundes ens, så der ikke er sprækker mellem månederne
                            let x0 = (CGFloat(m) * w).rounded(.down), x1 = (CGFloat(m + 1) * w).rounded(.down), y0 = (CGFloat(r) * h).rounded(.down), y1 = (CGFloat(r + 1) * h).rounded(.down)
                            c.fill(Path(CGRect(x: x0, y: y0, width: max(1, x1 - x0), height: y1 - y0 - 1)), with: .color(Self.color(v)))
                        }
                    }
                    c.stroke(Path(CGRect(x: 0.5, y: (CGFloat(i) * h).rounded(.down) - 0.5, width: size.width - 1, height: h)), with: .color(QS.orange), lineWidth: 1)
                    c.fill(Path(CGRect(x: ((CGFloat(j) + 0.5) * w).rounded(), y: 0, width: 1, height: size.height)), with: .color(QS.bone.opacity(0.6)))
                }
                .frame(height: rowHeight * CGFloat(count))
                .background(QS.base)
                .overlay {
                    GeometryReader { g in
                        Color.clear.contentShape(Rectangle())
                            .gesture(SpatialTapGesture().onEnded { pick($0.location, g.size, row: true) })
                            .onContinuousHover { if case .active(let p) = $0 { pick(p, g.size, row: false) } else { month = nil } }
                    }
                }
                years
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Rolling Sharpe for \(count) strategies over \(n) months. Chosen: \(ServerText.english(surface.streams[i].label)).")
        .accessibilityAdjustableAction { d in chosen = surface.streams[max(0, min(count - 1, i + (d == .increment ? 1 : -1)))].id }
    }

    private var years: some View {
        let at = surface.months.enumerated().filter { $0.element.hasSuffix("-01") }, step = room == .narrow ? 4 : 2, n = CGFloat(surface.months.count)
        return GeometryReader { g in
            ForEach(Array(at.enumerated()).filter { $0.offset % step == 0 }, id: \.offset) { _, m in
                Text(m.element.prefix(4)).qsMono(9.5).foregroundStyle(QS.dim).fixedSize().offset(x: min(g.size.width - 26, CGFloat(m.offset) / n * g.size.width))
            }
        }
        .frame(height: 13)
    }

    private var legend: some View {
        HStack(spacing: 8) {
            Text("-\(Fmt.number(Self.far, digits: 1))")
            HStack(spacing: 0) { ForEach(-10...10, id: \.self) { Self.color(Double($0) / 10 * Self.far).frame(width: 7, height: 8) } }
            Text("+\(Fmt.number(Self.far, digits: 1)) or more")
        }
        .qsMono(10).foregroundStyle(QS.dim).accessibilityHidden(true)
    }

    private func pick(_ p: CGPoint, _ size: CGSize, row: Bool) {
        guard size.width > 0, size.height > 0 else { return }
        month = max(0, min(surface.months.count - 1, Int(p.x / size.width * CGFloat(surface.months.count))))
        if row { chosen = surface.streams[max(0, min(surface.streams.count - 1, Int(p.y / size.height * CGFloat(surface.streams.count))))].id }
    }
    /// Styrken er afstanden fra nul
    static func color(_ v: Double) -> Color { (v >= 0 ? QS.series[1] : QS.loss).opacity(0.08 + 0.92 * min(1, abs(v) / far)) }
}

/// Den valgte strategi mod C1, som den handles i dag
private struct SurfaceLine: View {
    let surface: LabSurface
    let row: Int
    @Binding var month: Int?
    @Environment(\.qsRoom) private var room
    @State private var at: Date?
    private struct P: Identifiable { let id: String; let date: Date; let v: Double; let part: String; let c1: Bool }

    var body: some View {
        let c1 = surface.c1.flatMap { $0 == row ? nil : $0 }, points = (c1.map { line($0, true) } ?? []) + line(row, false)
        VStack(alignment: .leading, spacing: 8) {
            Legend(items: [(ServerText.english(surface.streams[row].label), QS.series[0])] + (c1 == nil ? [] : [("C1 as traded today", QS.series[1])]))
            Chart {
                RuleMark(y: .value("Zero", 0)).foregroundStyle(QS.edge).lineStyle(StrokeStyle(lineWidth: 1))
                ForEach(points) { p in
                    LineMark(x: .value("Month", p.date), y: .value("Sharpe", p.v), series: .value("Strategy", p.part)).foregroundStyle(p.c1 ? QS.series[1] : QS.series[0]).lineStyle(StrokeStyle(lineWidth: p.c1 ? 1.3 : 1.8, lineJoin: .round))
                }
                if let month { RuleMark(x: .value("Month", LabSurface.day(surface.months[month]))).foregroundStyle(QS.dim.opacity(0.7)).lineStyle(StrokeStyle(lineWidth: 1)) }
            }
            .chartXSelection(value: $at)
            .onChange(of: at) { _, d in month = d.flatMap { d in surface.months.indices.min { abs(LabSurface.day(surface.months[$0]).timeIntervalSince(d)) < abs(LabSurface.day(surface.months[$1]).timeIntervalSince(d)) } } }
            .qsAxes(ticks: room == .narrow ? 3 : 6) { Fmt.number($0, digits: 0) }
            .frame(height: 150)
            .accessibilityLabel("Rolling Sharpe of \(ServerText.english(surface.streams[row].label)) against C1")
        }
    }
    /// Et hul i data bryder linjen
    private func line(_ i: Int, _ c1: Bool) -> [P] {
        var part = 0, out: [P] = []
        for (m, v) in surface.rows[i].enumerated() {
            if let v { out.append(P(id: "\(i).\(m)", date: LabSurface.day(surface.months[m]), v: v, part: "\(i).\(part)", c1: c1)) } else { part += 1 }
        }
        return out
    }
}

// MARK: Runde 4

/// De 23 strategier mod grænserne, der var låst, før de blev prøvet
struct Round4Panel: View {
    @Binding var chosen: String?
    let narrow: Bool
    @State private var all = false
    private static let rows = Round4.rows.sorted { $0.sharpe > $1.sharpe }

    var body: some View {
        let rows = all ? Self.rows : Array(Self.rows.prefix(10)), passed = Self.rows.filter(\.eligible).count
        Panel("Strategies tried", meta: "\(passed) of \(Self.rows.count) passed", padded: false) {
            HStack(spacing: 10) {
                Text("Strategy").frame(maxWidth: .infinity, alignment: .leading)
                Text("Sharpe").frame(width: 58, alignment: .trailing)
                Text("Luck p").frame(width: 56, alignment: .trailing)
                if !narrow { Text("DSR").frame(width: 48, alignment: .trailing) }
                Text("Limits").frame(width: 58, alignment: .trailing)
            }
            .qsLabel(9.5).foregroundStyle(QS.dim).padding(.horizontal, 14).padding(.vertical, 8).accessibilityHidden(true)
            ForEach(rows) { r in
                Hairline()
                Button { chosen = r.id } label: { row(r) }.buttonStyle(RowStyle()).accessibilityAddTraits(r.id == chosen ? .isSelected : [])
            }
            Hairline()
            VStack(alignment: .leading, spacing: 10) {
                Button(all ? "Show the best 10" : "Show all \(Self.rows.count)") { all.toggle() }.buttonStyle(EdgeStyle())
                Note("Prices from \(Fmt.longDay(Round4.from)) to \(Fmt.longDay(Round4.to)). C1 as traded today had a Sharpe of \(Fmt.number(Round4.control.sharpe)). The marks are the three limits in order: luck p below \(Fmt.number(Round4.gate.rwP)), Deflated Sharpe (DSR) at least \(Fmt.number(Round4.gate.dsr)), and a better chance to pass than C1. Both statistics allow for \(Self.rows.count) strategies being tried.")
            }
            .padding(14)
        }
    }

    private func row(_ r: Round4.Row) -> some View {
        let on = r.id == chosen, p = r.passes, marks = [p.rw, p.dsr, p.m4]
        return HStack(spacing: 10) {
            HStack(spacing: 8) { Text(r.id).fontWeight(.bold); Text(r.label).foregroundStyle(QS.dim).lineLimit(narrow ? 2 : 1) }.frame(maxWidth: .infinity, alignment: .leading)
            Text(Fmt.number(r.sharpe)).fontWeight(.semibold).foregroundStyle(r.sharpe < 0 ? QS.down : QS.bone).frame(width: 58, alignment: .trailing)
            Text(Fmt.number(r.rwP)).foregroundStyle(QS.dim).frame(width: 56, alignment: .trailing)
            if !narrow { Text(Fmt.number(r.dsr)).foregroundStyle(QS.dim).frame(width: 48, alignment: .trailing) }
            HStack(spacing: 5) { ForEach(0..<3, id: \.self) { Text(marks[$0] ? "✓" : "×").foregroundStyle(marks[$0] ? QS.up : QS.dim) } }.frame(width: 58, alignment: .trailing)
        }
        .qsMono(12).lineLimit(1)
        .padding(.horizontal, 14).padding(.vertical, 8)
        .background(on ? QS.raised : .clear)
        .overlay(alignment: .leading) { if on { QS.orange.frame(width: 2) } }
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(r.id) \(r.label): Sharpe \(Fmt.number(r.sharpe)), luck p \(Fmt.number(r.rwP)), \(marks.filter { $0 }.count) of 3 limits passed")
    }
}

// MARK: Tid til en afgørelse

/// Hvor længe en sekventiel test skal køre, før den kan skelne kanten fra nul
struct DecisionPanel: View {
    private static let edges = [0.02, Lab.Monitor.edge, 0.06, 0.08, 0.1], rates = [Lab.Monitor.perYear, 50, 75, 100]
    var body: some View {
        Panel("Time to a decision", meta: "Years") {
            VStack(alignment: .leading, spacing: 12) {
                Grid(horizontalSpacing: 2, verticalSpacing: 2) {
                    GridRow {
                        Text("Edge").qsLabel(9.5).foregroundStyle(QS.dim).gridColumnAlignment(.leading)
                        ForEach(Self.rates, id: \.self) { Text("\(Int($0))/year").qsMono(11).foregroundStyle(QS.dim).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity) }
                    }
                    ForEach(Self.edges, id: \.self) { e in
                        GridRow {
                            Text("\(Fmt.number(e, digits: 3))R").qsMono(11).foregroundStyle(QS.dim).fixedSize().padding(.trailing, 8)
                            ForEach(Self.rates, id: \.self) { n in
                                let y = Lab.years(edge: e, perYear: n)
                                Text(Lab.yearsText(y)).qsMono(12, .semibold).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: 27)
                                    .background(QS.series[1].opacity(max(0.04, 0.62 - 0.2 * log(max(1, y)))))
                                    .overlay { if e == Lab.Monitor.edge, n == Lab.Monitor.perYear { Rectangle().strokeBorder(QS.orange) } }
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                Note("Typical years of new trades before the test can tell the edge from zero, by average result per trade and trades a year. The frame is C1 today: \(Fmt.number(Lab.Monitor.edge, digits: 3))R and about \(Int(Lab.Monitor.perYear)) trades a year. A small edge takes a very long time to prove.")
            }
        }
    }
}

// MARK: Protokollen

struct ProtocolPanel: View {
    var body: some View {
        Panel("Test protocol") {
            VStack(alignment: .leading, spacing: 14) {
                Telemetry([
                    TelemetryRow("C1 tested against", "\(Fmt.number(Lab.Monitor.edge, digits: 3))R or its negative"),
                    TelemetryRow("Accepted error", "\(Fmt.share(Lab.Monitor.alpha)) each way"),
                    TelemetryRow("Spread per trade", "\(Fmt.number(Lab.Monitor.sigma))R"),
                    TelemetryRow("Risk of overfitting, limit", "\(Fmt.share(Round4.pbo)) of \(Fmt.share(Round4.gate.pbo))", tone: Round4.pbo <= Round4.gate.pbo ? .plain : .warn),
                    TelemetryRow("Seal, C1 monitor", String(Lab.Monitor.seal.prefix(12)), tone: .quiet),
                    TelemetryRow("Seal, protocol", String(Round4.seal.prefix(12)), tone: .quiet),
                    TelemetryRow("Seal, strategies", String(Round4.frozen.prefix(12)), tone: .quiet),
                ])
                Note("The rules are written and locked before any data is looked at. A seal is a fingerprint of the locked file: change one letter, and it no longer matches. Nothing here changes the live strategy by itself.")
            }
        }
    }
}

// MARK: Testkontoen

/// Modellens egne handler afspillet på en standardkonto: kurven og hvor ofte den når målet
struct TestAccountPanel: View {
    let feed: TimeMachine.Feed
    @State private var months = 24
    @State private var boards: [Int: TimeMachine.Board] = [:]
    static let horizons: [(value: Int, title: String)] = [(12, "1 year"), (24, "2 years"), (60, "5 years")]

    var body: some View {
        Panel("Test account") {
            Choice(name: "Time", options: Self.horizons, chosen: months) { months = $0 }
        } content: {
            if let b = boards[months], let run = b.runs.last(where: { DayNo.month($0.start, adding: months) <= feed.last }) ?? b.runs.last {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Started \(DayNo.text(run.start)), the newest month with the whole period in the data. The account \(run.end.word) after \(run.steps.count) trades.").qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                    Columns(from: .wide) {
                        AccountChart(run: run, setup: b.setup).id(run.start)
                        VStack(alignment: .leading, spacing: 16) {
                            Text("Outcome by time allowed").qsLabel(9.5).foregroundStyle(QS.dim)
                            ForEach(Self.horizons, id: \.value) { h in
                                if let t = boards[h.value]?.tally, t.n > 0 {
                                    VStack(alignment: .leading, spacing: 6) {
                                        HStack { Text(h.title).qsText(13, .semibold); Spacer(minLength: 8); Text("\(t.n) starts, \(t.separate) separate").qsMono(11).foregroundStyle(QS.dim) }
                                        ShareBar.outcomes(t)
                                    }
                                }
                            }
                            Note("A replay of the model's past trades on a \(Fmt.usd(b.setup.rules.size, digits: 0)) account with a \(Fmt.number(b.setup.rules.targetPct, digits: 0))% target and \(RiskSet.steady.line). Every trade is moved so the average matches the careful edge. It is not new data and not a forecast, and starts close to each other share most trades.")
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            } else { ProgressView().controlSize(.small).frame(maxWidth: .infinity, minHeight: 200) }
        }
        .task(id: "\(feed.last).\(feed.trades.count)") {
            for h in Self.horizons {
                var s = TimeMachine.Setup()
                s.months = h.value
                let b = await TimeMachine.board(feed, s)
                if Task.isCancelled { return }
                boards[h.value] = b
            }
        }
    }
}
