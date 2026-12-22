// Tidsmaskinen: vælg konto, regler og startmåned, og se modellens rigtige handler på kontoen.
import Charts
import SwiftUI

struct TimeMachineView: View {
    let feed: TimeMachine.Feed
    let accounts: [SimAccount]
    @State private var account = ""
    @State private var fresh = false
    @State private var months = 24
    @State private var risk: RiskSet?
    @State private var careful = true
    @State private var start: Int?
    @State private var board: TimeMachine.Board?
    @Environment(\.qsRoom) private var room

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
        VStack(alignment: .leading, spacing: 12) {
            rules(s)
            if let b = board {
                KPIStrip(numbers(b))
                let run = b.runs.first { $0.start == start } ?? b.runs.last { DayNo.month($0.start, adding: b.setup.months) <= feed.last } ?? b.runs.last
                if let run {
                    Columns(from: .wide) {
                        StartGrid(board: b, chosen: run.start) { start = $0 }
                        result(run, b)
                    }
                } else { Blank(title: "No full month yet", text: "The model's trades do not cover a whole month, so there is no month to start in.") }
            } else { Loading(name: "Every starting month") }
        }
        .task(id: Key(setup: s, last: feed.last, trades: feed.trades.count)) {
            let b = await TimeMachine.board(feed, s)
            if !Task.isCancelled { board = b }
        }
    }

    // MARK: Reglerne

    private func rules(_ s: TimeMachine.Setup) -> some View {
        let set = risk ?? RiskSet.advised(on.rules, balance: fresh ? on.rules.size : on.balance), funded = on.rules.goal == nil
        return Panel("Account and rules") {
            VStack(alignment: .leading, spacing: 14) {
                if accounts.count > 1 { Named(name: "Account") { WideChoice(name: "Account", options: accounts.map { ($0.id, $0.name) }, chosen: on.id) { account = $0; risk = nil } } }
                let layout = room == .wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 24)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
                layout {
                    Named(name: "Start with") { WideChoice(name: "Start with", options: [(false, "Balance \(Fmt.money(on.balance.rounded()))"), (true, "New challenge")], chosen: fresh) { fresh = $0 } }
                    Named(name: "Time allowed") { WideChoice(name: "Time allowed", options: TestAccountPanel.horizons, chosen: months) { months = $0 } }
                }
                layout {
                    Named(name: "Risk") { WideChoice(name: "Risk", options: RiskSet.allCases.map { ($0, $0.rawValue) }, chosen: set) { risk = $0 } }
                    Named(name: "Edge") { WideChoice(name: "Edge", options: [(true, "Careful"), (false, "As in backtest")], chosen: careful) { careful = $0 } }
                }
                Note([
                    "\(set.line).",
                    fresh ? "First +\(Fmt.number(TimeMachine.goals.first, digits: 0))%, then a new account with +\(Fmt.number(TimeMachine.goals.second, digits: 0))%." : funded ? "This account has no target, so it can only fail or keep running." : "Target \(Fmt.usd(on.rules.goal, digits: 0)).",
                    "Loss floor \(Fmt.usd(on.rules.floor, digits: 0)).",
                    careful ? "Careful moves every trade so the average is \(Fmt.r(ModelEdge.mean)), as on prices the model was not built on." : "The backtest average is \(Fmt.r(feed.mean)) per trade. Real trading has usually been worse than a backtest.",
                ].joined(separator: " "))
            }
        }
    }

    private func numbers(_ b: TimeMachine.Board) -> [KPI] {
        let t = b.tally, funded = !b.setup.fresh && b.setup.rules.goal == nil
        func days(_ d: Int?) -> String { d.map { $0 < 60 ? "Typically \($0) days" : "Typically \(Fmt.number(Double($0) / 30.4, digits: 0)) months" } ?? "None" }
        return [
            funded ? KPI("Still running", Fmt.share(t.share(t.open)), "\(t.open) of \(t.n) starts", tone: t.n == 0 ? .quiet : .plain) : KPI("Passed", Fmt.share(t.share(t.pass)), "\(t.pass) of \(t.n), \(days(t.passDays).lowercased())", tone: t.n == 0 ? .quiet : .up),
            KPI("Failed", Fmt.share(t.share(t.dead)), "\(t.dead) of \(t.n), \(days(t.deadDays).lowercased())", tone: t.n == 0 ? .quiet : .down),
            funded ? KPI("Loss floor", Fmt.usd(b.setup.rules.floor, digits: 0), "Fails here") : KPI("Not decided", Fmt.share(t.share(t.open)), "Time ran out", tone: t.n == 0 ? .quiet : .plain),
            KPI("Separate periods", "\(t.separate)", "Nearby months share trades", tone: t.separate < 10 ? .warn : .plain),
        ]
    }

    // MARK: Ét forløb

    private func result(_ run: TimeMachine.Run, _ b: TimeMachine.Board) -> some View {
        let i = b.runs.firstIndex { $0.start == run.start } ?? 0, end = run.steps.last?.balance ?? (b.setup.fresh ? b.setup.rules.size : b.setup.balance)
        let marks = TimeMachine.curve(run, from: b.setup.fresh ? b.setup.rules.size : b.setup.balance, size: b.setup.rules.size)
        return Panel("Started \(DayNo.monthText(run.start))") {
            HStack(spacing: 4) {
                step("chevron.left", "Month before", i > 0) { start = b.runs[i - 1].start }
                step("chevron.right", "Month after", i + 1 < b.runs.count) { start = b.runs[i + 1].start }
            }
        } content: {
            VStack(alignment: .leading, spacing: 14) {
                Text("The account \(Text(run.end.word).foregroundStyle(run.end == .pass ? QS.up : run.end == .dead ? QS.down : QS.bone)).").qsText(20, .semibold).fixedSize(horizontal: false, vertical: true)
                AccountChart(run: run, setup: b.setup).id("\(run.start).\(b.setup.months)")
                Telemetry([
                    TelemetryRow("Ended", DayNo.text(run.endDay)),
                    TelemetryRow("Trades", "\(run.steps.count), \(run.steps.filter { $0.usd > 0 }.count) won"),
                    TelemetryRow("Final balance", Fmt.usd(end, digits: 0)),
                    TelemetryRow("Largest drawdown", Fmt.pct(marks.map(\.fall).min(), digits: 1)),
                ] + (run.phase2At.map { [TelemetryRow("First phase", "Passed after \($0) trades")] } ?? []))
            }
        }
    }
    private func step(_ symbol: String, _ name: String, _ can: Bool, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { Image(systemName: symbol).font(.system(size: 11, weight: .semibold)).frame(width: 30, height: 26).background(QS.base, in: .rect(cornerRadius: QS.corner)).overlay { RoundedRectangle(cornerRadius: QS.corner).strokeBorder(QS.rule) }.touchTarget() }
            .buttonStyle(PressStyle()).disabled(!can).accessibilityLabel(name)
    }
}

/// År gange måned: hvert felt er en konto, der begyndte den måned. Tegnet siger udfaldet, og farven gentager det.
private struct StartGrid: View {
    let board: TimeMachine.Board
    let chosen: Int
    let pick: (Int) -> Void

    var body: some View {
        let years = Dictionary(grouping: board.runs) { DayNo.parts($0.start).y }.sorted { $0.key < $1.key }, funded = !board.setup.fresh && board.setup.rules.goal == nil
        Panel("Every starting month", meta: "\(board.runs.count)") {
            VStack(alignment: .leading, spacing: 12) {
                Grid(horizontalSpacing: 2, verticalSpacing: 2) {
                    GridRow {
                        Text("")
                        ForEach(Array("JFMAMJJASOND".enumerated()), id: \.offset) { Text(String($0.element)).qsMono(10).foregroundStyle(QS.dim).frame(maxWidth: .infinity) }
                    }
                    .accessibilityHidden(true)
                    ForEach(years, id: \.key) { y, runs in
                        GridRow {
                            Text(String(y)).qsMono(11).foregroundStyle(QS.dim).fixedSize().padding(.trailing, 6)
                            ForEach(1...12, id: \.self) { m in
                                if let r = runs.first(where: { DayNo.parts($0.start).m == m }) { cell(r) } else { Color.clear.frame(maxWidth: .infinity).frame(height: 24) }
                            }
                        }
                    }
                }
                ShareBar.outcomes(board.tally)
                Note((funded ? "" : "✓ passed, × failed, – time ran out, ") + (funded ? "× failed, – still running, " : "") + "· the data ends first. Those last months are not counted in the shares.")
                if !funded, board.other.n > 0 { Note("\(board.setup.fresh ? "From your balance" : "In a new challenge") with the same rules, \(Fmt.share(board.other.share(board.other.pass))) passed and \(Fmt.share(board.other.share(board.other.dead))) failed.") }
            }
        }
    }

    private func cell(_ r: TimeMachine.Run) -> some View {
        let on = r.start == chosen, full = DayNo.month(r.start, adding: board.setup.months) <= board.last
        let ink: Color = switch r.end { case .pass: QS.gain; case .dead: QS.loss; case .open, .cut: QS.dim }
        return Button { pick(r.start) } label: {
            Text(r.end.mark).qsMono(12, .bold).foregroundStyle(r.end == .open || r.end == .cut ? QS.dim : QS.bone)
                .frame(maxWidth: .infinity, minHeight: 24)
                .background(ink.opacity(r.end == .cut ? 0.06 : !full ? 0.22 : r.end == .open ? 0.18 : 0.5))
                .overlay { if on { Rectangle().strokeBorder(QS.orange, lineWidth: 2) } }
                .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel("\(DayNo.monthText(r.start)): \(r.end.word)")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
