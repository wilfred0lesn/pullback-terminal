// Simulators: tre prøver på modellens egne handler og kurser. Alt regnes på enheden, så de virker også uden net, når tallene er hentet én gang.
import SwiftUI

struct SimulatorsScreen: View {
    @Environment(AppModel.self) private var model
    @AppStorage("simulator") private var saved = Mode.blind.rawValue
    @State private var shown: Mode?

    enum Mode: String, CaseIterable {
        case blind = "Blind Test", time = "Time Machine", luck = "Luck Machine"
        var line: String {
            switch self {
            case .blind: "The strategy's own signals with pair, date and price hidden. Would you take the trade?"
            case .time: "What if the account had started in another month? The model's real trades, one at a time, under the account's own rules."
            case .luck: "Random strategies on real prices. See how good the best of them looks by luck alone."
            }
        }
    }
    private var mode: Mode { shown ?? DemoData.simulator.flatMap(Mode.init(rawValue:)) ?? Mode(rawValue: saved) ?? .blind }

    var body: some View {
        LongSheet(Screen.simulators.title) {
            WideChoice(name: "Simulator", options: Mode.allCases.map { ($0, $0.rawValue) }, chosen: mode) { shown = $0; saved = $0.rawValue }
        } content: {
            Page { size in
                Deck {
                    Text(mode.line).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                    Feed(name: "The model's trades", remote: model.desk.market, retry: reload) { s in
                        if let s { content(s, size) } else { Blank(title: "No model trades yet", text: "The server has not calculated the model yet. The simulators need its prices and trades.") { Button("Check again", action: reload).buttonStyle(EdgeStyle()) } }
                    }
                }
            }
        }
        .foregroundStyle(QS.bone)
        .tint(QS.bone)
        .task { await model.desk.load(.simulators) }
    }

    private func reload() { Task { await model.desk.load(.simulators, force: true) } }

    @ViewBuilder private func content(_ s: ModelSnapshot, _ size: CGSize) -> some View {
        switch mode {
        case .blind: BlindView(snapshot: s, book: model.desk.blind, size: size)
        case .time:
            if let f = TimeMachine.Feed(s) { TimeMachineView(feed: f, accounts: (model.dashboard?.accounts.value ?? []).compactMap(SimAccount.init) + [.standard], size: size) } else { short }
        case .luck:
            if let m = Luck.Market(s) { LuckView(market: m, size: size) } else { short }
        }
        Note("Prices and trades to \(DayNo.text(s.lastClosed)). Source: \(s.source)." + (s.unread > 0 ? " \(s.unread) rows could not be read and are missing." : ""), s.unread > 0 ? .warn : .quiet)
    }
    private var short: some View { Blank(title: "Too little data", text: "The server's snapshot has too few days or trades for this simulator.") }
}
