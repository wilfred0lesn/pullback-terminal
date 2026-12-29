// Tidsmaskinen: vælg konto, regler og startmåned, og se modellens rigtige handler på kontoen.
import SwiftUI

struct TimeMachineView: View {
    let feed: TimeMachine.Feed
    let accounts: [SimAccount]
    let size: CGSize
    @State private var account = ""
    @State private var fresh = false
    @State private var months = 24
    @State private var risk: RiskSet?
    @State private var careful = true
    @State private var start: Int?
    @State private var board: TimeMachine.Board?
    @Environment(\.sheet) private var sheet

    private var on: SimAccount { accounts.first { $0.id == account } ?? accounts[0] }
    private var setup: TimeMachine.Setup {
        let a = on, set = risk ?? RiskSet.advised(a.rules, balance: fresh ? a.rules.size : a.balance)
        var r = a.rules
        r.share = set.share; r.cap = set.cap
        return TimeMachine.Setup(rules: r, balance: a.balance, fresh: fresh, months: months, careful: careful)
    }
    private struct Key: Equatable { let setup: TimeMachine.Setup; let last, trades: Int }

    var body: some View {
        let s = setup
        VStack(alignment: .leading, spacing: 0) {
            rules(s)
            if let b = board {
                outcomes(b)
                let run = b.runs.first { $0.start == start } ?? b.runs.last { DayNo.month($0.start, adding: b.setup.months) <= feed.last } ?? b.runs.last
                if let run {
                    if size.width >= 860 {
                        HStack(alignment: .top, spacing: 0) {
                            StartGrid(board: b, chosen: run.start) { start = $0 }.frame(width: size.width * 0.42)
                            Hairline(vertical: true)
                            result(run, b)
                        }
                        .fixedSize(horizontal: false, vertical: true)
                    } else {
                        StartGrid(board: b, chosen: run.start) { start = $0 }
                        result(run, b)
                    }
                } else { Blank(title: "No full month yet", text: "The model's trades do not cover a whole month, so there is no month to start in.") }
            } else { Loading(name: "Every starting month") }
        }
        .containerValue(\.flush, true)
        .task(id: Key(setup: s, last: feed.last, trades: feed.trades.count)) {
            let b = await TimeMachine.board(feed, s)
            if !Task.isCancelled { board = b }
        }
    }

    // MARK: Reglerne

    private func rules(_ s: TimeMachine.Setup) -> some View {
        let set = risk ?? RiskSet.advised(on.rules, balance: fresh ? on.rules.size : on.balance), funded = on.rules.goal == nil
        let who = Named(name: "Account") { WideChoice(name: "Account", options: accounts.map { ($0.id, $0.name) }, chosen: on.id) { account = $0; risk = nil } }
        let from = Named(name: "Start with") { Choice(name: "Start with", options: [(false, "Balance \(Fmt.money(on.balance.rounded()))"), (true, "New challenge")], chosen: fresh) { fresh = $0 } }
        let time = Named(name: "Time allowed") { Choice(name: "Time allowed", options: TestAccountPanel.horizons, chosen: months) { months = $0 } }
        let size = Named(name: "Risk") { Choice(name: "Risk", options: RiskSet.allCases.map { ($0, $0.rawValue) }, chosen: set) { risk = $0 } }
        let edge = Named(name: "Edge") { Choice(name: "Edge", options: [(true, "Careful"), (false, "As in backtest")], chosen: careful) { careful = $0 } }
        return Area("Account and rules") {
            VStack(alignment: .leading, spacing: 10) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 24) { if accounts.count > 1 { who }; from; time; size; edge }
                    VStack(alignment: .leading, spacing: 10) { HStack(alignment: .top, spacing: 24) { if accounts.count > 1 { who }; from }; HStack(alignment: .top, spacing: 24) { time; size; edge } }
                    VStack(alignment: .leading, spacing: 10) { if accounts.count > 1 { who }; from; time; size; edge }
                }
                Note(QS.minus([
                    "\(set.line).",
                    fresh ? "First +\(Fmt.number(TimeMachine.goals.first, digits: 0))%, then a new account with +\(Fmt.number(TimeMachine.goals.second, digits: 0))%." : funded ? "This account has no target, so it can only fail or keep running." : "Target \(Fmt.usd(on.rules.goal, digits: 0)).",
                    "Loss floor \(Fmt.usd(on.rules.floor, digits: 0)).",
                    careful ? "Careful moves every trade so the average is \(Fmt.r(ModelEdge.mean)), as on prices the model was not built on." : "The backtest average is \(Fmt.r(feed.mean)) per trade. Real trading has usually been worse than a backtest.",
                ].joined(separator: " ")))
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: Udfaldene

    private struct Outcome: Identifiable { let id: String; let detail: String; let tally: TimeMachine.Tally; let goal: Bool }

    /// Det valgte forløb først, og det andet til sammenligning
    private func outcomes(_ b: TimeMachine.Board) -> some View {
        let now = Outcome(id: "Your balance", detail: Fmt.usd(b.setup.balance, digits: 0) + (b.setup.rules.goal == nil ? ", no target" : ""), tally: b.setup.fresh ? b.other : b.tally, goal: b.setup.rules.goal != nil)
        let new = Outcome(id: "New challenge", detail: "+\(Fmt.number(TimeMachine.goals.first, digits: 0))%, then +\(Fmt.number(TimeMachine.goals.second, digits: 0))%", tally: b.setup.fresh ? b.tally : b.other, goal: true), chosen = b.setup.fresh ? new.id : now.id
        func days(_ d: Int?) -> String { d.map { $0 < 60 ? ", typically \($0) days" : ", typically \(Fmt.number(Double($0) / 30.4, digits: 0)) months" } ?? "" }
        func share(_ k: Int, _ t: TimeMachine.Tally, _ more: String = "") -> some View {
            VStack(alignment: .trailing, spacing: 1) { Text(Fmt.share(t.share(k))).qsText(16).foregroundStyle(t.n == 0 ? QS.dim : QS.bone); Text("\(k) of \(t.n)\(more)").qsLabel().foregroundStyle(QS.dim) }
        }
        return Area("How the accounts ended", note: "Loss floor \(Fmt.usd(b.setup.rules.floor, digits: 0))", padded: false) {
            if size.width >= 760 {
                PartsTable(columns: [PartsColumn("Start with", 150, right: false), PartsColumn("All starting months", right: false), PartsColumn("Passed", 192), PartsColumn("Failed", 192), PartsColumn("Time ran out", 90)], rows: [now, new], chosen: chosen, height: 48, spoken: { o in
                    let t = o.tally
                    return "\(o.id), \(o.detail). " + (o.goal ? "Passed \(Fmt.share(t.share(t.pass))), \(t.pass) of \(t.n)\(days(t.passDays)). " : "No target. ") + "Failed \(Fmt.share(t.share(t.dead))), \(t.dead) of \(t.n)\(days(t.deadDays)). Still running \(Fmt.share(t.share(t.open))), \(t.open) of \(t.n)."
                }, pick: { fresh = $0.id == new.id }) { o, i in
                    let t = o.tally
                    switch i {
                    case 0: VStack(alignment: .leading, spacing: 1) { Text(o.id).qsText(13).foregroundStyle(QS.bone); Text(o.detail).qsLabel().foregroundStyle(QS.dim) }
                    case 1: OutcomeBar(tally: t).frame(height: 18)
                    case 2: if o.goal { share(t.pass, t, days(t.passDays)) } else { Text("No target").foregroundStyle(QS.dim) }
                    case 3: share(t.dead, t, days(t.deadDays))
                    default: share(t.open, t)
                    }
                }
            } else {
                ForEach([now, new]) { o in
                    let t = o.tally
                    VStack(alignment: .leading, spacing: 6) {
                        Text("\(Text(o.id).foregroundStyle(o.id == chosen ? QS.bone : QS.text)) \(Text(o.detail).foregroundStyle(QS.dim))").qsText(13)
                        ShareBar.outcomes(t)
                        Note((o.goal ? "Passed \(t.pass) of \(t.n)\(days(t.passDays)). " : "No target. ") + "Failed \(t.dead) of \(t.n)\(days(t.deadDays)). Time ran out for \(t.open).")
                    }
                    .padding(.horizontal, sheet.pad).padding(.vertical, 10)
                    Hairline()
                }
            }
            Note("Do not read the shares as your chance. Nearby months share almost all trades, so \(b.tally.n) starting months are only about \(b.tally.separate) separate period\(b.tally.separate == 1 ? "" : "s").", b.tally.separate < 10 ? .warn : .quiet)
                .padding(.horizontal, sheet.pad).padding(.vertical, 9)
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: Ét forløb

    private func result(_ run: TimeMachine.Run, _ b: TimeMachine.Board) -> some View {
        let i = b.runs.firstIndex { $0.start == run.start } ?? 0, end = run.steps.last?.balance ?? (b.setup.fresh ? b.setup.rules.size : b.setup.balance)
        let marks = TimeMachine.curve(run, from: b.setup.fresh ? b.setup.rules.size : b.setup.balance, size: b.setup.rules.size)
        return Area("Started \(DayNo.monthText(run.start))") {
            HStack(spacing: 0) {
                step(-90, "Month before", i > 0) { start = b.runs[i - 1].start }
                step(90, "Month after", i + 1 < b.runs.count) { start = b.runs[i + 1].start }
            }
        } content: {
            VStack(alignment: .leading, spacing: 12) {
                Text("The account \(run.end.word).").qsText(18).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
                AccountChart(run: run, setup: b.setup).id("\(run.start).\(b.setup.months)")
                Telemetry([
                    TelemetryRow("Ended", DayNo.text(run.endDay)),
                    TelemetryRow("Trades", "\(run.steps.count), \(run.steps.filter { $0.usd > 0 }.count) won"),
                    TelemetryRow("Final balance", Fmt.usd(end, digits: 0)),
                    TelemetryRow("Largest drawdown", QS.minus(Fmt.pct(marks.map(\.fall).min(), digits: 1))),
                ] + (run.phase2At.map { [TelemetryRow("First phase", "Passed after \($0) trades")] } ?? []))
            }
        }
    }
    private func step(_ turn: Double, _ name: String, _ can: Bool, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { Triangle(up: true).rotation(.degrees(turn)).fill(.foreground).frame(width: 9, height: 7).touchTarget() }.buttonStyle(QuietStyle()).disabled(!can).help(name).accessibilityLabel(name)
    }
}

/// Udfaldet, tegnet ens i bjælken, i felterne og i nøglen: bestået er fyldt, tabt er skraveret, og i gang er et omrids
@MainActor private func drawEnd(_ pen: Pen, _ r: CGRect, _ e: TimeMachine.End, sign: Bool = false) {
    let m = CGPoint(x: r.midX, y: r.midY)
    switch e {
    case .pass:
        pen.box(r, nil, fill: Color(hex: 0xD6D6D6))
        if sign { pen.poly([CGPoint(x: m.x - 4, y: m.y), CGPoint(x: m.x - 1, y: m.y + 3.5), CGPoint(x: m.x + 4.5, y: m.y - 4)], QS.bg, 1.6) }
    case .dead:
        pen.hatch(r, Pen.loss, gap: 4)
        pen.box(r, QS.dim)
    case .open:
        pen.box(r, QS.dim)
        if sign { pen.h(m.y, m.x - 4, m.x + 4, QS.text) }
    case .cut: pen.dot(m, 1.5, QS.dim)
    }
}

/// Alle fulde forløb som én bjælke
private struct OutcomeBar: View {
    let tally: TimeMachine.Tally
    var body: some View {
        Canvas { c, s in
            let pen = Pen(c: c), n = CGFloat(max(1, tally.n)), w = s.width - 1, a = w * CGFloat(tally.pass) / n, b = w * CGFloat(tally.dead) / n
            pen.box(CGRect(x: 0.5, y: 0.5, width: w, height: s.height - 1), QS.dim)
            if tally.pass > 0 { drawEnd(pen, CGRect(x: 0.5, y: 0.5, width: a, height: s.height - 1), .pass) }
            if tally.dead > 0 { drawEnd(pen, CGRect(x: 0.5 + a, y: 0.5, width: b, height: s.height - 1), .dead) }
        }
        .accessibilityHidden(true)
    }
}

/// År gange måned: hvert felt er en konto, der begyndte den måned
private struct StartGrid: View {
    let board: TimeMachine.Board
    let chosen: Int
    let pick: (Int) -> Void

    var body: some View {
        let years = Dictionary(grouping: board.runs) { DayNo.parts($0.start).y }.sorted { $0.key < $1.key }
        Area("Every starting month", note: "\(board.runs.count)") {
            VStack(alignment: .leading, spacing: 12) {
                Grid(horizontalSpacing: 3, verticalSpacing: 3) {
                    GridRow {
                        Text("")
                        ForEach(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], id: \.self) { Text($0).qsLabel().foregroundStyle(QS.dim).fixedSize().frame(maxWidth: .infinity) }
                    }
                    .accessibilityHidden(true)
                    ForEach(years, id: \.key) { y, runs in
                        GridRow {
                            Text(String(y)).qsLabel().foregroundStyle(QS.dim).fixedSize().padding(.trailing, 6)
                            ForEach(1...12, id: \.self) { m in
                                if let r = runs.first(where: { DayNo.parts($0.start).m == m }) { cell(r) } else { Color.clear.frame(maxWidth: .infinity).frame(height: 22) }
                            }
                        }
                    }
                }
                let line = HStack(spacing: 16) { keys }, stack = VStack(alignment: .leading, spacing: 4) { keys }
                ViewThatFits(in: .horizontal) { line; stack }.accessibilityHidden(true)
                Note("Each field is an account opened on the first of that month. It takes the model's trades one at a time, in the order they came. The last months are not counted in the shares, because the data ends before the time is up.")
            }
        }
    }

    @ViewBuilder private var keys: some View {
        key("passed", .pass); key("failed", .dead); key("still running", .open); key("the data ends first", .cut)
    }
    private func key(_ name: String, _ e: TimeMachine.End) -> some View {
        HStack(spacing: 6) {
            Canvas { c, s in drawEnd(Pen(c: c), CGRect(origin: .zero, size: s).insetBy(dx: 0.5, dy: 0.5), e, sign: true) }.frame(width: 18, height: 14)
            Text(name).qsLabel().foregroundStyle(QS.text)
        }
        .fixedSize()
    }

    private func cell(_ r: TimeMachine.Run) -> some View {
        let on = r.start == chosen, full = DayNo.month(r.start, adding: board.setup.months) <= board.last
        return Button { pick(r.start) } label: {
            // De nyeste måneder har ikke haft hele tiden og tælles ikke med, så de er svagere
            Canvas { c, s in drawEnd(Pen(c: c), CGRect(origin: .zero, size: s).insetBy(dx: 3.5, dy: 3.5), r.end, sign: true) }.opacity(full ? 1 : 0.5)
                .frame(maxWidth: .infinity).frame(height: 22)
                .overlay { if on { Rectangle().strokeBorder(QS.bone, lineWidth: 2) } }
                .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .help("\(DayNo.monthText(r.start)): \(r.end.word)")
        .accessibilityLabel("\(DayNo.monthText(r.start)): \(r.end.word)")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
