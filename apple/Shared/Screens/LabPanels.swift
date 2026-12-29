// Labs øvrige paneler: overfladen over alle strategier, runde 4, tid til en afgørelse, protokollen og testkontoen.
import SwiftUI

// MARK: Overfladen

/// Rullende 12-måneders Sharpe for hver strategi, måned for måned. Mørk er lav, hvid er høj, og en måned uden tal er tom.
struct SurfacePanel: View {
    let surface: LabSurface
    @Binding var chosen: String?
    @Environment(\.qsRoom) private var room
    @Environment(\.sheet) private var sheet
    @State private var month: Double?
    @FocusState private var focused: Bool
    private let tall: CGFloat = 19
    static let far = 2.5

    private var row: Int { surface.row(chosen) ?? surface.c1 ?? 0 }
    private var last: Int { surface.months.count - 1 }

    var body: some View {
        let i = min(row, surface.streams.count - 1), j = min(month.map { Int($0) } ?? last, last), sum = surface.summary(i), c1 = surface.c1.flatMap { $0 == i ? nil : $0 }, narrow = room == .narrow
        let left: CGFloat = narrow ? 48 : 190, name = ServerText.english(surface.streams[i].label)
        Panel("Strategy surface", meta: narrow ? nil : "return against its own swings (Sharpe) over 12 months") {
            VStack(alignment: .leading, spacing: 10) {
                num("\(surface.streams[i].id)  \(name)  \(month(j))  Sharpe \(Fmt.number(surface.rows[i][j])), average \(Fmt.number(sum.mean)), above zero \(Fmt.share(sum.positive)) of the months").qsText(13).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
                heat(i, j, left)
                legend.padding(.leading, left)
                Profile(label: "Rolling Sharpe of \(name) against C1", series: [.init(name: name, points: line(i), stroke: .main)] + (c1.map { [.init(name: "C1 as traded today", points: line($0))] } ?? []), refs: [.init(y: 0, label: "", kind: .zero)], height: 170, gutter: left,
                        short: { surface.months[max(0, min(last, Int($0)))].prefix(4).description }, long: { month(Int($0)) }, idle: month(last), show: { Fmt.number($0) }, shared: $month, named: false)
                if surface.unread > 0 { Note("\(surface.unread) rows could not be read and are missing here.", .warn) }
                Note("Each row is a strategy, each column a month. The mark on the scale is zero. Neighbouring months share 11 months of data, so a long stripe is not many separate results.")
            }
        }
    }

    private func month(_ i: Int) -> String { surface.months.indices.contains(i) ? DayNo.parse(surface.months[i] + "-01").map(DayNo.monthText) ?? "" : "" }
    private func line(_ i: Int) -> [Profile.Point] { surface.rows[i].enumerated().map { .init(x: Double($0.offset), y: $0.element) } }

    private func heat(_ i: Int, _ j: Int, _ left: CGFloat) -> some View {
        let n = surface.months.count, count = surface.streams.count
        return Canvas { c, size in
            let pen = Pen(c: c, sheet: sheet), w = (size.width - left - 2) / CGFloat(n)
            for (r, values) in surface.rows.enumerated() {
                let y = CGFloat(r) * tall, s = surface.streams[r]
                var label = pen
                label.c.clip(to: Path(CGRect(x: 0, y: y, width: left - 8, height: tall)))
                label.text(room == .narrow ? s.id : ServerText.english(s.label), 0, y + tall / 2, r == i ? QS.bone : QS.text)
                for (m, v) in values.enumerated() {
                    guard let v else { continue }
                    // Kanterne afrundes ens, så der ikke er sprækker mellem månederne
                    let x0 = (left + CGFloat(m) * w).rounded(.down), x1 = (left + CGFloat(m + 1) * w).rounded(.down)
                    pen.box(CGRect(x: x0, y: y, width: max(1, x1 - x0), height: tall - 1), nil, fill: Self.color(v))
                }
            }
            pen.box(CGRect(x: left - 1, y: CGFloat(i) * tall - 1, width: size.width - left, height: tall + 1), QS.bone, 2)
            pen.v(left + (CGFloat(j) + 0.5) * w, 0, size.height, QS.bone)
        }
        .frame(height: tall * CGFloat(count))
        .overlay {
            GeometryReader { g in
                Color.clear.contentShape(Rectangle())
                    .gesture(SpatialTapGesture().onEnded { p in chosen = surface.streams[max(0, min(count - 1, Int(p.location.y / tall)))].id })
                    .onContinuousHover { if case .active(let p) = $0, p.x > left { let m = Double(max(0, min(n - 1, Int((p.x - left) / max(1, g.size.width - left - 2) * CGFloat(n))))); if m != month { month = m } } else { month = nil } }
            }
        }
        .overlay { if focused { Rectangle().strokeBorder(QS.bone).padding(-3) } }
        .focusable(interactions: .activate).focusEffectDisabled().focused($focused)
        .onKeyPress(.upArrow) { move(-1); return .handled }
        .onKeyPress(.downArrow) { move(1); return .handled }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Rolling Sharpe for \(count) strategies over \(n) months. Chosen: \(ServerText.english(surface.streams[i].label)).")
        .accessibilityAdjustableAction { move($0 == .increment ? 1 : -1) }
    }
    private func move(_ by: Int) { chosen = surface.streams[max(0, min(surface.streams.count - 1, row + by))].id }

    /// Tonerne med nul markeret
    private var legend: some View {
        HStack(spacing: 8) {
            Text("−\(Fmt.number(Self.far, digits: 1)) or less").fixedSize()
            HStack(spacing: 0) { ForEach(-10...10, id: \.self) { k in Self.color(Double(k) / 10 * Self.far).frame(width: 8, height: 10).overlay(alignment: .top) { if k == 0 { QS.bone.frame(width: 1, height: 15).offset(y: -2) } } } }
            Text("+\(Fmt.number(Self.far, digits: 1)) or more")
        }
        .qsLabel().foregroundStyle(QS.dim).accessibilityHidden(true)
    }
    static func color(_ v: Double) -> Color { QS.bone.opacity(0.05 + 0.9 * (max(-1, min(1, v / far)) + 1) / 2) }
}

// MARK: Runde 4

/// De 23 strategier mod grænserne, der var låst, før de blev prøvet
struct Round4Panel: View {
    @Binding var chosen: String?
    let narrow: Bool
    @State private var all = false
    @Environment(\.sheet) private var sheet
    private static let rows = Round4.rows.sorted { $0.sharpe > $1.sharpe }

    var body: some View {
        let rows = all ? Self.rows : Array(Self.rows.prefix(10)), passed = Self.rows.filter(\.eligible).count
        Panel("Strategies tried", meta: "\(passed) of \(Self.rows.count) passed", padded: false) {
            PartsTable(columns: [PartsColumn("No.", 30, right: false), PartsColumn("Strategy", right: false), PartsColumn("Sharpe", 48), PartsColumn("Luck p", 46)] + (narrow ? [] : [PartsColumn("DSR", 40)]) + [PartsColumn("Limits", 56)], rows: rows, chosen: chosen, spoken: spoken, pick: { chosen = $0.id }) { r, i in
                switch narrow && i > 3 ? 5 : i {
                case 0: Text(r.id).foregroundStyle(QS.dim)
                case 1: Text(r.label).foregroundStyle(r.eligible ? QS.bone : QS.text)
                case 2: num(Fmt.number(r.sharpe)).foregroundStyle(QS.bone)
                case 3: Text(Fmt.number(r.rwP)).foregroundStyle(QS.text)
                case 4: Text(Fmt.number(r.dsr)).foregroundStyle(QS.text)
                default: HStack(spacing: 8) { ForEach(0..<3, id: \.self) { k in mark(Self.marks(r)[k]) } }
                }
            }
            VStack(alignment: .leading, spacing: 10) {
                Button(all ? "Show the best 10" : "Show all \(Self.rows.count)") { all.toggle() }.buttonStyle(EdgeStyle())
                Note(QS.minus("Prices from \(Fmt.longDay(Round4.from)) to \(Fmt.longDay(Round4.to)). C1 as traded today had a Sharpe of \(Fmt.number(Round4.control.sharpe)). A tick is a limit passed, a line one missed, in this order: luck p below \(Fmt.number(Round4.gate.rwP)), Deflated Sharpe (DSR) at least \(Fmt.number(Round4.gate.dsr)), and a better chance to pass than C1. Both statistics allow for \(Self.rows.count) strategies being tried."))
            }
            .padding(sheet.pad)
        }
    }

    private static func marks(_ r: Round4.Row) -> [Bool] { let p = r.passes; return [p.rw, p.dsr, p.m4] }
    @ViewBuilder private func mark(_ ok: Bool) -> some View {
        if ok { Check().stroke(QS.bone, lineWidth: 1.6).frame(width: 10, height: 8) } else { Rectangle().fill(QS.dim).frame(width: 8, height: 1).frame(width: 10) }
    }
    private func spoken(_ r: Round4.Row) -> String { "\(r.id) \(r.label): Sharpe \(Fmt.number(r.sharpe)), luck p \(Fmt.number(r.rwP)), DSR \(Fmt.number(r.dsr)), \(Self.marks(r).count { $0 }) of 3 limits passed" }
}

// MARK: Tid til en afgørelse

/// Hvor længe en sekventiel test skal køre, før den kan skelne kanten fra nul
struct DecisionPanel: View {
    private static let edges = [0.02, Lab.Monitor.edge, 0.06, 0.08, 0.1], rates = [Lab.Monitor.perYear, 50, 75, 100]
    var body: some View {
        Panel("Time to a decision", meta: "years") {
            VStack(alignment: .leading, spacing: 12) {
                Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                    GridRow {
                        Text("Edge").qsLabel().foregroundStyle(QS.dim).gridColumnAlignment(.leading)
                        ForEach(Self.rates, id: \.self) { Text("\(Int($0)) a year").qsLabel().foregroundStyle(QS.dim).lineLimit(1).frame(maxWidth: .infinity, minHeight: 24) }
                    }
                    ForEach(Self.edges, id: \.self) { e in
                        GridRow {
                            Text("\(Fmt.number(e, digits: 3)) R").qsText(13).foregroundStyle(QS.text).fixedSize().padding(.trailing, 8)
                            ForEach(Self.rates, id: \.self) { n in
                                let y = Lab.years(edge: e, perYear: n)
                                Text(Lab.yearsText(y)).qsText(13).foregroundStyle(QS.bone).lineLimit(1).frame(maxWidth: .infinity, minHeight: 28)
                                    .background(QS.bone.opacity(max(0.02, 0.32 - 0.1 * log(max(1, y)))))
                                    .overlay { let now = e == Lab.Monitor.edge && n == Lab.Monitor.perYear; Rectangle().strokeBorder(now ? QS.bone : QS.rule, lineWidth: now ? 2 : 0.5) }
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                Note("Typical years of new trades before the test can tell the edge from zero, by average result per trade and trades a year. The frame is C1 today: \(Fmt.number(Lab.Monitor.edge, digits: 3)) R and about \(Int(Lab.Monitor.perYear)) trades a year. A small edge takes a very long time to prove.")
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
                    TelemetryRow("C1 tested against", "\(Fmt.number(Lab.Monitor.edge, digits: 3)) R or its negative"),
                    TelemetryRow("Accepted error", "\(Fmt.share(Lab.Monitor.alpha)) each way"),
                    TelemetryRow("Spread per trade", "\(Fmt.number(Lab.Monitor.sigma)) R"),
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
    @Environment(\.qsRoom) private var room
    @State private var boards: [Int: TimeMachine.Board] = [:]
    static let horizons: [(value: Int, title: String)] = [(12, "1 year"), (24, "2 years"), (60, "5 years")]

    var body: some View {
        Panel("Test account") {
            Choice(name: "Time", options: Self.horizons, chosen: months) { months = $0 }
        } content: {
            if let b = boards[months], let run = b.runs.last(where: { DayNo.month($0.start, adding: months) <= feed.last }) ?? b.runs.last {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Started \(DayNo.text(run.start)), the newest month with the whole period in the data. The account \(run.end.word) after \(run.steps.count) trades.").qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                    let row = room == .wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 28)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 18))
                    row {
                        AccountChart(run: run, setup: b.setup).id(run.start)
                        VStack(alignment: .leading, spacing: 16) {
                            Text("Outcome by time allowed").qsText(13).foregroundStyle(QS.bone)
                            ForEach(Self.horizons, id: \.value) { h in
                                if let t = boards[h.value]?.tally, t.n > 0 {
                                    VStack(alignment: .leading, spacing: 6) {
                                        HStack { Text(h.title).qsText(13).foregroundStyle(QS.text); Spacer(minLength: 8); Text("\(t.n) starts, \(t.separate) separate").qsLabel().foregroundStyle(QS.dim) }
                                        ShareBar.outcomes(t)
                                    }
                                }
                            }
                            Note("A replay of the model's past trades on a \(Fmt.usd(b.setup.rules.size, digits: 0)) account with a \(Fmt.number(b.setup.rules.targetPct, digits: 0))% target and \(RiskSet.steady.line). Every trade is moved so the average matches the careful edge. It is not new data and not a forecast, and starts close to each other share most trades.")
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            } else { Loading(name: "the test account").frame(minHeight: 200, alignment: .top) }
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
