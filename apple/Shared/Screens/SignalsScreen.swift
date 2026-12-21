// Signaler fra sidste close på én tavle, med serverens lots og risiko for den valgte konto.
import SwiftUI

struct SignalsScreen: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Page {
            if let d = model.dashboard {
                SignalsHead(signals: d.signals, buffer: model.selectedAccount?.buffer.value, mine: model.selectedAccount?.signals.value)
                if let all = d.signals.value, !all.isEmpty {
                    SignalsBoard(signals: all, account: model.selectedAccount)
                    Text("Prices are from the last close. Check them in MT5 before you trade.").qsText(13).foregroundStyle(QS.mute).padding(.horizontal, 4).padding(.top, 6)
                }
            } else {
                NoData(loading: model.loading, notice: model.notice) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.signals.title)
    }
}

private struct SignalsHead: View {
    @Environment(\.qsSpace) private var space
    let signals: Section<[SignalToday]>
    let buffer: AccountBuffer?
    let mine: [AccountSignal]?

    var body: some View {
        if space == .narrow {
            status
            if let b = buffer { TileRow { RiskTile(buffer: b).tileWeight(1.35); SlotsTile(buffer: b) } }
        } else {
            TileRow {
                status.tileWeight(3)
                if let b = buffer { VStack(spacing: TileShape.gap) { RiskTile(buffer: b); SlotsTile(buffer: b) } }
            }
        }
    }

    private var status: some View {
        Tile(tint: signals.isError ? QS.ochre : nil, padding: space == .narrow ? 18 : 26) {
            VStack(alignment: .leading, spacing: 16) {
                Text(title).qsHero().foregroundStyle(QS.ink).accessibilityAddTraits(.isHeader)
                if signals.isError, let m = signals.text { SectionMessage(text: m, isError: true) }
                if let rest { Text(rest).qsNum(17, .medium).foregroundStyle(QS.ink) }
                CheckLines()
            }
        }
    }

    /// Konklusionen først: hvor mange af signalerne den valgte konto kan tage
    private var title: String {
        if signals.isError { return "Signals unavailable" }
        let n = signals.value?.count ?? 0
        if n == 0 { return "No new signals" }
        guard let c = counts else { return n == 1 ? "1 signal" : "\(n) signals" }
        return c.take == 0 ? "No signal to take" : c.take == 1 ? "1 signal to take" : "\(c.take) signals to take"
    }

    /// nil = serveren har ikke vurderet alle signaler for kontoen, og så drages ingen konklusion
    private var counts: (take: Int, taken: Int, skip: Int)? {
        guard let all = signals.value, !all.isEmpty, let mine else { return nil }
        let m = all.compactMap { s in mine.first { $0.sym == s.sym && $0.side == s.side } }
        guard m.count == all.count else { return nil }
        let taken = m.filter(\.taken).count, take = m.filter { !$0.taken && $0.sizingOk && $0.clash == nil }.count
        return (take, taken, m.count - taken - take)
    }

    private var rest: String? {
        guard let c = counts else { return nil }
        let lead = c.take == 0 ? " signal" : " more"
        let parts = [c.skip == 0 ? nil : c.skip == 1 ? "1\(lead), skip it" : "\(c.skip)\(c.take == 0 ? " signals" : " more"), skip them",
                     c.taken == 0 ? nil : "\(c.taken) already taken"].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: ". ") + "."
    }
}
