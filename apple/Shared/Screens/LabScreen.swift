// Lab: de ændringer af strategien, der prøves på nye data, og forskningen bag. Status og begrundelse er serverens; appen afgør intet.
import Charts
import SwiftUI

struct LabScreen: View {
    @Environment(AppModel.self) private var model
    @State private var chosen: String?
    /// Strømmen, der er fremhævet på både overfladen og i tabellen
    @State private var stream: String?

    var body: some View {
        Page { size in
            let wide = size.width >= 960, beside = wide && model.desk.lab.value?.candidates.isEmpty == false
            Deck {
                Feed(name: "The lab", remote: model.desk.lab, retry: reload) { lab in
                    KPIStrip(numbers(lab))
                    if lab.candidates.isEmpty {
                        Blank(title: "No candidates yet", text: "A candidate is a change to the strategy that is locked first and then tested only on new prices. None are registered now.")
                    } else { candidates(lab, wide: wide) }
                    if lab.unread > 0 { Note("\(lab.unread) \(lab.unread == 1 ? "candidate" : "candidates") could not be read and \(lab.unread == 1 ? "is" : "are") missing here.", .warn) }
                }
                Feed(name: "The strategy surface", remote: model.desk.surface, retry: reload) { s in
                    if !s.isEmpty { SurfacePanel(surface: s, chosen: $stream) }
                }
                Columns(from: .wide) {
                    Round4Panel(chosen: $stream, narrow: size.width < 620)
                    VStack(spacing: 12) { if !beside { DecisionPanel() }; ProtocolPanel() }
                }
                Feed(name: "The model's trades", remote: model.desk.market, retry: reload) { s in
                    if let f = s.flatMap({ TimeMachine.Feed($0) }) { TestAccountPanel(feed: f) } else { Blank(title: "No model trades yet", text: "The server has not calculated the model yet, so the test account cannot be replayed.") }
                }
            }
        }
        .task { await model.desk.load(.lab) }
        .qsScreen(Screen.lab.title)
    }

    private func reload() { Task { await model.desk.load(.lab, force: true) } }

    private func numbers(_ lab: LabStatus) -> [KPI] {
        let live = lab.candidates.filter { $0.status == .testing }, seen = live.filter(\.est.known), best = seen.max { $0.est.t < $1.est.t }, near = live.max { $0.share < $1.share }
        let total = live.reduce(0) { $0 + Int($1.progress.n) }
        let sharpe = model.desk.surface.value.flatMap { s in s.c1.map { s.summary($0) } }
        return [
            KPI("In test", "\(live.count)", [(LabCandidate.Status.approved, "approved"), (.rejected, "rejected")].map { "\(lab.count($0.0)) \($0.1)" }.joined(separator: ", ")),
            KPI("New observations", "\(total)", total == 0 ? "None since the rules were locked" : "Since the rules were locked", tone: total == 0 ? .quiet : .plain),
            KPI("Highest t", best.map { Fmt.number($0.est.t) } ?? Fmt.missing, best.map { "\($0.id), needs \(Fmt.number($0.rule.threshold))" } ?? "Needs new trades", tone: best == nil ? .quiet : .plain),
            KPI("Closest to a decision", near.map { Fmt.share($0.share) } ?? Fmt.missing, near.map { n in [n.id, n.wait].compactMap { $0 }.joined(separator: ", ") }, tone: near == nil ? .quiet : .plain),
            KPI("C1 Sharpe, 12 months", Fmt.number(sharpe?.last), sharpe?.mean.map { "Average \(Fmt.number($0))" }, tone: sharpe?.last == nil ? .quiet : .plain),
        ]
    }

    @ViewBuilder private func candidates(_ lab: LabStatus, wide: Bool) -> some View {
        let on = lab.candidates.first { $0.id == chosen } ?? lab.candidates[0]
        Columns(from: .wide) {
            VStack(spacing: 12) {
                CandidateTable(list: lab.candidates, chosen: on.id, asOf: lab.asOf) { c in chosen = c.id; if let s = c.stream { stream = s } }
                // Ved siden af den høje detalje er der plads. På en telefon skal detaljen følge lige efter listen.
                if wide { DecisionPanel() }
            }
            CandidateDetail(c: on).id(on.id)
        }
    }
}

extension LabCandidate.Status {
    var tone: Tone { switch self { case .testing: .warn; case .approved: .up; case .rejected: .down } }
}

// MARK: Kandidaterne

private struct CandidateTable: View {
    let list: [LabCandidate]
    let chosen: String
    let asOf: String?
    let pick: (LabCandidate) -> Void
    @Environment(\.qsRoom) private var room

    var body: some View {
        Panel("Candidates", meta: asOf.map { "Data to \(Fmt.day($0))" }, padded: false) {
            HStack(spacing: 12) {
                Text("Change").frame(maxWidth: .infinity, alignment: .leading)
                if room != .narrow { Text("Seen").frame(width: 46, alignment: .trailing) }
                Text("Mean").frame(width: 92, alignment: .trailing)
                Text("t").textCase(nil).frame(width: 46, alignment: .trailing)
            }
            .qsLabel(9.5).foregroundStyle(QS.dim).padding(.horizontal, 14).padding(.vertical, 8).accessibilityHidden(true)
            ForEach(list) { c in
                Hairline()
                Button { pick(c) } label: { row(c, on: c.id == chosen) }.buttonStyle(RowStyle()).accessibilityAddTraits(c.id == chosen ? .isSelected : [])
            }
        }
    }

    private func row(_ c: LabCandidate, on: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                HStack(spacing: 8) { Text(c.id).fontWeight(.bold).lineLimit(1).minimumScaleFactor(0.7); Tag(c.status.title, c.status.tone) }.frame(maxWidth: .infinity, alignment: .leading)
                if room != .narrow { Text("\(Int(c.progress.n))").foregroundStyle(QS.dim).frame(width: 46, alignment: .trailing) }
                Text(c.est.known ? short(c) : Fmt.missing).foregroundStyle(c.est.known ? QS.bone : QS.dim).frame(width: 92, alignment: .trailing)
                Text(c.est.known ? Fmt.number(c.est.t) : Fmt.missing).foregroundStyle(c.est.known ? QS.bone : QS.dim).frame(width: 46, alignment: .trailing)
            }
            .qsMono(12).lineLimit(1)
            HStack(spacing: 10) {
                Meter(share: c.share, color: c.status == .testing ? QS.series[1] : QS.dim)
                Text(c.status == .testing ? "\(Int(c.progress.n)) of \(Fmt.number(c.needed, digits: 0)) \(c.word(c.needed))" : "Decided").qsMono(10.5).foregroundStyle(QS.dim).fixedSize()
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(on ? QS.raised : .clear)
        .overlay(alignment: .leading) { if on { QS.orange.frame(width: 2) } }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
    /// "a month" står i detaljen
    private func short(_ c: LabCandidate) -> String { c.value(c.est.mean).replacingOccurrences(of: " a month", with: "/mo") }
}

private struct CandidateDetail: View {
    let c: LabCandidate
    var body: some View {
        Panel(c.id, meta: c.status.title) {
            VStack(alignment: .leading, spacing: 14) {
                Text(ServerText.english(c.change)).qsText(15, .semibold).fixedSize(horizontal: false, vertical: true)
                Text(ServerText.english(c.reason)).qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                CandidateChart(c: c)
                Telemetry(rows)
                Note(c.waitText)
                if !c.origin.isEmpty { Note("Why it is tested: \(ServerText.english(c.origin))") }
            }
        }
    }
    private var rows: [TelemetryRow] {
        var r = [TelemetryRow("Measured as", c.metric == .paired ? "Difference to C1, same trades" : c.unit == .month ? "Its own monthly return" : "Its own result")]
        if c.est.known {
            r.append(TelemetryRow("Mean", "\(c.value(c.est.mean)) ± \(Fmt.number(c.est.se, digits: c.unit == .r ? 3 : 2))"))
            if let i = c.est.ci, i.count == 2 { r.append(TelemetryRow("95% range", "\(c.value(i[0])) to \(c.value(i[1]))")) }
        }
        if let s = c.rule.sprt {
            r.append(TelemetryRow("Decision rule", "Sequential test, \(Fmt.share(s.alpha)) and \(Fmt.share(s.beta)) error"))
            r.append(TelemetryRow("Tests between", "\(c.value(s.mu0)) and \(c.value(s.mu1))"))
        } else { r.append(TelemetryRow("Decision rule", "t ≥ \(Fmt.number(c.rule.threshold, digits: 3)) in \(Int(c.rule.maxLooks)) looks")) }
        if !c.sealedUtc.isEmpty { r.append(TelemetryRow("Locked", Fmt.longDay(c.sealedUtc))) }
        if !c.sealHash.isEmpty { r.append(TelemetryRow("Seal", String(c.sealHash.prefix(12)), tone: .quiet)) }
        return r
    }
}

/// Beviset indtil nu mod grænsen: log-likelihood mod testens to grænser, ellers t mod kravet
private struct CandidateChart: View {
    let c: LabCandidate
    @Environment(\.qsRoom) private var room
    @State private var at: Date?
    private struct P: Identifiable { let id: Int; let date: Date; let v: Double }

    var body: some View {
        let path = c.llrPath, points = c.history.enumerated().map { P(id: $0.offset, date: Fmt.axisDate($0.element.date), v: path?[$0.offset] ?? $0.element.t) }
        if points.count > 1, let last = points.last, let first = points.first {
            let b = path == nil ? nil : c.rule.sprt?.bounds, limits = b.map { [$0.lower, $0.upper] } ?? [c.rule.threshold], on = points.nearest(at) { $0.date } ?? last, name = path == nil ? "t" : "Evidence"
            let all = points.map(\.v) + limits + [0], lo = all.min() ?? 0, hi = all.max() ?? 1, pad = (hi - lo) * 0.08
            VStack(alignment: .leading, spacing: 10) {
                Readout(time: Fmt.longDay(Fmt.isoDay(on.date.addingTimeInterval(43_200))), values: [(name, Fmt.number(on.v)), (b == nil ? "Needs" : "Limits", limits.map { Fmt.number($0) }.joined(separator: " and "))])
                Chart {
                    RuleMark(y: .value("Zero", 0)).foregroundStyle(QS.edge).lineStyle(StrokeStyle(lineWidth: 1))
                    ForEach(limits, id: \.self) { RuleMark(y: .value("Limit", $0)).foregroundStyle(QS.orange).lineStyle(StrokeStyle(lineWidth: 1, dash: [6, 4])) }
                    ForEach(points) { LineMark(x: .value("Day", $0.date), y: .value(name, $0.v)).foregroundStyle(QS.series[1]).lineStyle(StrokeStyle(lineWidth: 1.8, lineCap: .round, lineJoin: .round)) }
                    PointMark(x: .value("Day", on.date), y: .value(name, on.v)).foregroundStyle(QS.series[1]).symbolSize(44)
                }
                .chartYScale(domain: (lo - pad)...(hi + pad))
                .chartXScale(domain: first.date...last.date)
                .chartXSelection(value: $at)
                .qsAxes(ticks: room == .narrow ? 3 : 4) { Fmt.number($0, digits: 1) }
                .frame(height: 170)
                .accessibilityLabel("\(name) after each new observation, now \(Fmt.number(last.v))")
                Note(b == nil ? "t after each observation. It only counts at the agreed looks, not in between." : "Evidence after each observation (log-likelihood ratio). The test ends when it crosses a dashed limit: the upper one approves, the lower one rejects.")
            }
        } else {
            HStack(spacing: 8) {
                Pip(tone: .quiet)
                Text(c.status == .rejected ? "Rejected before any new data, so there is no curve." : "No curve yet. It starts with the second new \(c.word(1)).").qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
            }
            .padding(12).frame(maxWidth: .infinity, alignment: .leading).background(QS.base, in: .rect(cornerRadius: QS.corner))
        }
    }
}
