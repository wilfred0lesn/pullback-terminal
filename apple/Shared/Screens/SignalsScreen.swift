// Signaler fra sidste close, med serverens lots og risiko for den valgte konto.
import SwiftUI

struct SignalsScreen: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Page { size in
            if let d = model.dashboard {
                TimelineView(.periodic(from: .now, by: 15)) { t in
                    // Det, der gør signalerne usikre: gamle tal, manglende close eller en fejlet opdatering
                    let todo = Todo.items(model, now: t.date)
                    let doubts = todo.filter { $0.kind == .unknown && $0.screen == nil && $0.id != "accounts" && $0.id != "signals" }
                    let stop = todo.first { $0.reached && $0.id == Todo.limitID(model.selectedAccount) }
                    VerdictView(verdict: Self.verdict(d.signals, account: model.selectedAccount, stop: stop, doubts: doubts), width: size.width)
                }
                Deck {
                    KPIStrip(Self.strip(d, model.selectedAccount))
                    if let all = d.signals.value, !all.isEmpty {
                        ForEach(all.ranked(for: model.selectedAccount)) { s in
                            Panel("Signal", meta: s.timeStopDay.map { "Out by \(Fmt.day($0))" }) { SignalRow(signal: s, account: model.selectedAccount, large: true) }
                        }
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        CheckedLine()
                        if d.signals.value?.isEmpty == false { Note("Prices are from the last close. Check them in MT5 before you trade.") }
                    }
                    .padding(.top, 4)
                }
            } else {
                NoData(loading: model.loading, notice: model.notice, width: size.width) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.signals.title)
    }

    private static func strip(_ d: Dashboard, _ a: DashboardAccount?) -> [KPI] {
        let all = d.signals.value, b = a?.buffer.value, take = all.map { $0.filter { a?.canTake($0) ?? false }.count }
        return [
            KPI("New signals", all.map { "\($0.count)" } ?? (d.signals.isError ? Fmt.missing : "0"), d.freshness.value.map { "Close \(Fmt.day($0.lastClosed))" }),
            KPI("To take", take.map(String.init) ?? (d.signals.isError ? Fmt.missing : "0"), a?.name, tone: (take ?? 0) > 0 ? .act : .plain),
            KPI("Risk per trade", QS.money(b?.riskPerNewTradeUsd), b.map { Fmt.pct($0.riskPerNewTradeUsd / max(1, $0.acctSize) * 100, digits: 2) }, tone: b == nil ? .quiet : .plain),
            KPI("Trades open", b.map { "\($0.slotsUsed) of \($0.maxOpen)" } ?? Fmt.missing, b.map { "Risk \(QS.money($0.openRiskUsd))" }, tone: b == nil ? .quiet : .plain),
        ]
    }

    /// Take, Skip eller None. Stop når en tabsgrænse er nået. Check når serveren ikke har et svar, eller tallene er gamle.
    static func verdict(_ section: Section<[SignalToday]>, account: DashboardAccount?, stop: TodoItem?, doubts: [TodoItem]) -> Verdict {
        if let i = doubts.first(where: { $0.id == Todo.oldID }) ?? (section.value?.isEmpty == false || section.isError ? nil : doubts.first) {
            return Verdict(word: "Check", sentence: "\(i.title). \(i.detail)", urgent: true)
        }
        // Er grænsen nået, må intet signal stå som noget, der kan tages
        if let stop { return Verdict(word: "Stop", sentence: "\(stop.title). \(stop.detail)", urgent: true, more: doubts) }
        var v = verdict(section, account: account)
        v.more = doubts
        return v
    }

    private static func verdict(_ section: Section<[SignalToday]>, account: DashboardAccount?) -> Verdict {
        if section.isError { return Verdict(word: "Check", sentence: "Signals are unavailable. \(section.text ?? "")", urgent: true) }
        let all = section.value ?? []
        // Serveren siger selv, hvorfor der ingen er. En tom liste uden besked er bare "ingen".
        if all.isEmpty { return Verdict(word: "None", sentence: section.text.map { $0.hasSuffix(".") ? $0 : "\($0)." } ?? "There are no new signals.") }
        let mine = all.compactMap { s in account?.signals.value?.first { $0.sym == s.sym && $0.side == s.side } }
        let name = account?.name ?? "this account", many = all.count > 1
        guard mine.count == all.count else {
            return Verdict(word: "Check", sentence: "The server has not sized \(many ? "all the signals" : "the signal") for \(name).", urgent: true)
        }
        let take = all.filter { account?.canTake($0) ?? false }.count, taken = mine.filter(\.taken).count, skip = mine.count - take - taken
        let done = taken == 0 ? "" : taken == 1 ? " One is already taken." : " \(taken) are already taken."
        if take > 0 {
            let more = skip == 0 ? "" : skip == 1 ? " Skip the other one." : " Skip the other \(skip)."
            return Verdict(word: "Take", sentence: (take == 1 ? "One signal to take for \(name)." : "\(take) signals to take for \(name).") + (taken == 0 ? more : skip == 0 ? "" : " Skip \(skip).") + done)
        }
        if skip > 0 { return Verdict(word: "Skip", sentence: (skip == 1 ? "The new signal does not fit \(name)." : "None of the \(skip) new signals fit \(name).") + done) }
        return Verdict(word: "None", sentence: many ? "You have already taken all the signals." : "You have already taken the signal.")
    }
}
