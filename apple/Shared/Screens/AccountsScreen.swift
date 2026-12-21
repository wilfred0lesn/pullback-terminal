// Konti: saldo, tabsplads og chance øverst, så positioner og tallene bag.
import SwiftUI

struct AccountsScreen: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Page {
            if let d = model.dashboard {
                if d.accounts.value == nil {
                    MessageTile(title: "Account", text: d.accounts.text ?? "", isError: d.accounts.isError)
                } else if let a = model.selectedAccount {
                    AccountTiles(a: a)
                } else {
                    MessageTile(title: "Account", text: "There are no accounts yet.")
                }
            } else {
                NoData(loading: model.loading, notice: model.notice) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.accounts.title)
    }
}

private struct AccountTiles: View {
    @Environment(\.qsSpace) private var space
    let a: DashboardAccount

    private struct Row: Identifiable { let id: String; let value: String; var note: String? }

    var body: some View {
        AccountName(account: a)
        switch space {
        case .wide:
            TileRow {
                balance.tileWeight(1.1)
                VStack(spacing: TileShape.gap) { LossRooms(account: a) }
                PassTile(section: a.pass).tileWeight(0.72)
            }
        case .mid:
            TileRow { balance; PassTile(section: a.pass) }
            TileRow { LossRooms(account: a) }
        case .narrow:
            balance
            LossRooms(account: a)
            PassTile(section: a.pass)
        }
        PositionsBoard(account: a)
        let rows = details
        if !rows.isEmpty {
            Text("Behind the numbers").qsText(17, .semibold).foregroundStyle(QS.ink).padding(.horizontal, 4).padding(.top, 14).accessibilityAddTraits(.isHeader)
            TileRows(items: rows, perRow: space == .wide ? 4 : 2, weights: space == .wide ? [1.2, 1, 1, 1.2] : [1.15, 1]) {
                ValueTile(label: $0.id, value: $0.value, note: $0.note, size: 20)
            }
        }
        AccountNotes(account: a)
    }

    @ViewBuilder private var balance: some View {
        if let b = a.buffer.value {
            Tile(padding: space == .narrow ? 18 : 24, alignment: .topLeading) {
                VStack(alignment: .leading, spacing: 18) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Balance").qsText(14, .medium).foregroundStyle(QS.ink)
                        Text(QS.money(b.balanceUsd)).qsHero().lineLimit(1).foregroundStyle(QS.ink).qsRoll(b.balanceUsd)
                        Text("on a \(QS.money(b.acctSize)) account").qsNum(14).foregroundStyle(QS.text)
                    }
                    VStack(spacing: 10) {
                        ValueRow(label: "In open trades now", value: QS.money(b.floatingUsd, plus: true))
                        if let n = b.needToTargetUsd { ValueRow(label: "Left to the target", value: QS.money(n)) }
                        ValueRow(label: "Risk per new trade", value: QS.money(b.riskPerNewTradeUsd))
                        ValueRow(label: "Trades open", value: "\(b.slotsUsed) of \(b.maxOpen)")
                    }
                }
            }
        } else {
            MessageTile(title: "Balance", text: a.buffer.text ?? "", isError: a.buffer.isError)
        }
    }

    private var details: [Row] {
        var r: [Row] = []
        if let b = a.buffer.value {
            r += [Row(id: "buffer", value: QS.money(b.cushionUsd), note: "above the terminal's floor, \(QS.money(b.softFloorUsd))"),
                  Row(id: "risk in open trades", value: QS.money(b.openRiskUsd), note: b.capped ? "cap per trade is active" : nil),
                  Row(id: "room for a large gap", value: b.stressRoomUsd.map { QS.money($0) } ?? "Off", note: b.stressCapped ? "holds the risk down now" : nil)]
        }
        if let l = a.limits.value {
            r += [Row(id: "balance at day start", value: QS.money(l.dayStartBalanceUsd), note: "measured at \(ServerText.english(l.dayStartDk))"),
                  Row(id: l.includesFloating ? "value now, open trades included" : "closed balance now", value: QS.money(l.currentValueUsd)),
                  Row(id: "today's floor", value: QS.money(l.dailyLossFloorUsd)),
                  Row(id: "account floor", value: QS.money(l.maxLossFloorUsd))]
        }
        return r
    }
}
