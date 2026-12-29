// Lab: de ændringer af strategien, der prøves på nye data, og forskningen bag. Status og begrundelse er serverens; appen afgør intet.
import SwiftUI

struct LabScreen: View {
    @Environment(AppModel.self) private var model
    @State private var chosen: String?
    /// Strømmen, der er fremhævet på både overfladen og i tabellen
    @State private var stream: String?

    var body: some View {
        LongSheet(Screen.lab.title) { Page { size in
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
                    VStack(spacing: 0) { if !beside { DecisionPanel(); Hairline() }; ProtocolPanel() }
                }
                Feed(name: "The model's trades", remote: model.desk.market, retry: reload) { s in
                    if let f = s.flatMap({ TimeMachine.Feed($0) }) { TestAccountPanel(feed: f) } else { Blank(title: "No model trades yet", text: "The server has not calculated the model yet, so the test account cannot be replayed.") }
                }
            }
        } }
        .task { await model.desk.load(.lab) }
    }

    private func reload() { Task { await model.desk.load(.lab, force: true) } }

    private func numbers(_ lab: LabStatus) -> [KPI] {
        let live = lab.candidates.filter { $0.status == .testing }, seen = live.filter(\.est.known), best = seen.max { $0.est.t < $1.est.t }, near = live.max { $0.share < $1.share }
        let total = live.reduce(0) { $0 + Int($1.progress.n) }
        let sharpe = model.desk.surface.value.flatMap { s in s.c1.map { s.summary($0) } }
        return [
            KPI("In test", "\(live.count)", [(LabCandidate.Status.approved, "approved"), (.rejected, "rejected")].map { "\(lab.count($0.0)) \($0.1)" }.joined(separator: ", ")),
            KPI("New observations", "\(total)", total == 0 ? "None since the rules were locked" : "Since the rules were locked", tone: total == 0 ? .quiet : .plain),
            KPI("Highest t", best.map { QS.minus(Fmt.number($0.est.t)) } ?? Fmt.missing, best.map { "\($0.id), needs \(Fmt.number($0.rule.threshold))" } ?? "Needs new trades", tone: best == nil ? .quiet : .plain),
            KPI("Closest to a decision", near.map { Fmt.share($0.share) } ?? Fmt.missing, near.map { n in [n.id, n.wait].compactMap { $0 }.joined(separator: ", ") }, tone: near == nil ? .quiet : .plain),
            KPI("C1 Sharpe, 12 months", QS.minus(Fmt.number(sharpe?.last)), sharpe?.mean.map { QS.minus("Average \(Fmt.number($0))") }, tone: sharpe?.last == nil ? .quiet : .plain),
        ]
    }

    @ViewBuilder private func candidates(_ lab: LabStatus, wide: Bool) -> some View {
        let on = lab.candidates.first { $0.id == chosen } ?? lab.candidates[0]
        Columns(from: .wide) {
            VStack(spacing: 0) {
                CandidateTable(list: lab.candidates, chosen: on.id, asOf: lab.asOf) { c in chosen = c.id; if let s = c.stream { stream = s } }.fixedSize(horizontal: false, vertical: true)
                // Ved siden af den høje detalje er der plads. På en telefon skal detaljen følge lige efter listen.
                if wide { Hairline(); DecisionPanel() }
            }
            CandidateDetail(c: on).id(on.id)
        }
    }
}

// MARK: Kandidaterne

private struct CandidateTable: View {
    let list: [LabCandidate]
    let chosen: String
    let asOf: String?
    let pick: (LabCandidate) -> Void
    @Environment(\.qsRoom) private var room

    var body: some View {
        let narrow = room == .narrow
        Panel("Candidates", meta: asOf.map { "data to \(Fmt.day($0))" }, padded: false) {
            PartsTable(columns: [PartsColumn("Change", right: false), PartsColumn("Status", 62, right: false)] + (narrow ? [] : [PartsColumn("Seen of needed", 120), PartsColumn("", 70, right: false)]) + [PartsColumn("Mean", narrow ? 84 : 96), PartsColumn("t", 40)], rows: list, chosen: chosen,
                       spoken: { "\($0.id), \($0.status.title), \(seen($0)), mean \($0.est.known ? $0.value($0.est.mean) : "not known"), t \($0.est.known ? Fmt.number($0.est.t) : "not known")" }, pick: pick) { c, i in
                switch narrow && i > 1 ? i + 2 : i {
                case 0: Text(c.id).foregroundStyle(QS.bone)
                case 1: Text(c.status.title).foregroundStyle(c.status == .rejected ? QS.dim : QS.text)
                case 2: Text(c.status == .testing ? "\(Int(c.progress.n)) of \(Fmt.number(c.needed, digits: 0)) \(c.word(c.needed))" : "decided").foregroundStyle(c.status == .testing ? QS.text : QS.dim)
                case 3: Meter(share: c.share, color: c.status == .testing ? QS.bone : QS.dim)
                case 4: num(c.est.known ? short(c) : Fmt.missing).foregroundStyle(c.est.known ? QS.bone : QS.dim)
                default: num(c.est.known ? Fmt.number(c.est.t) : Fmt.missing).foregroundStyle(c.est.known ? QS.bone : QS.dim)
                }
            }
        }
    }
    private func seen(_ c: LabCandidate) -> String { "\(Int(c.progress.n)) of \(Fmt.number(c.needed, digits: 0)) \(c.word(c.needed))" }
    /// "a month" står i detaljen
    private func short(_ c: LabCandidate) -> String { c.value(c.est.mean).replacingOccurrences(of: " a month", with: "/mo") }
}

private struct CandidateDetail: View {
    let c: LabCandidate
    var body: some View {
        Panel(c.id, meta: c.status.title) {
            VStack(alignment: .leading, spacing: 14) {
                Text(ServerText.english(c.change)).qsText(16).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
                num(ServerText.english(c.reason)).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                CandidateChart(c: c)
                Telemetry(rows)
                Note(c.waitText)
                if !c.origin.isEmpty { Note("Why it is tested: \(ServerText.english(c.origin))") }
            }
        }
    }
    private var rows: [TelemetryRow] {
        var r = [TelemetryRow("Measured as", c.metric == .paired ? "Difference to C1, same trades" : c.unit == .month ? "Its own monthly return" : "Its own result"),
                 TelemetryRow("Seen", "\(Int(c.progress.n))" + (c.status == .testing ? " of \(Fmt.number(c.needed, digits: 0)) \(c.word(c.needed))" : ", decided"))]
        if c.est.known {
            r.append(TelemetryRow("Mean", QS.minus("\(c.value(c.est.mean)) ± \(Fmt.number(c.est.se, digits: c.unit == .r ? 3 : 2))")))
            if let i = c.est.ci, i.count == 2 { r.append(TelemetryRow("95% range", QS.minus("\(c.value(i[0])) to \(c.value(i[1]))"))) }
        }
        if let s = c.rule.sprt {
            r.append(TelemetryRow("Decision rule", "Sequential test, \(Fmt.share(s.alpha)) and \(Fmt.share(s.beta)) error"))
            r.append(TelemetryRow("Tests between", QS.minus("\(c.value(s.mu0)) and \(c.value(s.mu1))")))
        } else { r.append(TelemetryRow("Decision rule", "t of at least \(Fmt.number(c.rule.threshold, digits: 3)) in \(Int(c.rule.maxLooks)) looks")) }
        if !c.sealedUtc.isEmpty { r.append(TelemetryRow("Locked", Fmt.longDay(c.sealedUtc))) }
        if !c.sealHash.isEmpty { r.append(TelemetryRow("Seal", String(c.sealHash.prefix(12)), tone: .quiet)) }
        return r
    }
}

/// Beviset indtil nu mod grænsen: log-likelihood mod testens to grænser, ellers t mod kravet
private struct CandidateChart: View {
    let c: LabCandidate
    @Environment(\.sheet) private var sheet

    var body: some View {
        let path = c.llrPath, points = c.history.enumerated().compactMap { i, h in Fmt.dayX(h.date).map { Profile.Point(x: $0, y: path?[i] ?? h.t) } }
        if points.count > 1, let last = points.last, let v = last.y {
            let b = path == nil ? nil : c.rule.sprt?.bounds, name = path == nil ? "t" : "Evidence"
            let limits: [(Double, String)] = b.map { [($0.upper, "approves"), ($0.lower, "rejects")] } ?? [(c.rule.threshold, "needed")]
            VStack(alignment: .leading, spacing: 8) {
                Profile(label: "\(name) after each new observation, now \(Fmt.number(v)). Limits: \(limits.map { "\(Fmt.number($0.0)) \($0.1)" }.joined(separator: ", "))", series: [.init(name: name, points: points, stroke: .main)],
                        // Stiplet er endnu ikke nået. En grænse, der er krydset, er en hel streg.
                        refs: [.init(y: 0, label: "", kind: .zero)] + limits.map { l in .init(y: l.0, label: QS.minus("\(Fmt.number(l.0)) \(l.1)"), kind: (l.0 > 0 ? v >= l.0 : v <= l.0) ? .limit : .target) },
                        height: 190, short: Profile.days(points[0].x, last.x), long: Profile.day, idle: "Now", show: { Fmt.number($0) })
                Note(b == nil ? "t after each observation. It only counts at the agreed looks, not in between." : "Evidence after each observation (log-likelihood ratio). The test ends when it crosses a limit: the upper one approves, the lower one rejects.")
            }
        } else {
            Text(c.status == .rejected ? "Rejected before any new data, so there is no curve." : "No curve yet. It starts with the second new \(c.word(1)).").qsText(13).foregroundStyle(QS.dim).fixedSize(horizontal: false, vertical: true)
                .padding(sheet.pad).frame(maxWidth: .infinity, alignment: .leading).overlay { Rectangle().strokeBorder(QS.rule) }
        }
    }
}
