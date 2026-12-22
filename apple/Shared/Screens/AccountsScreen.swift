// Konti: figuren i fuld højde og alle tallene bag som et datablad.
import SwiftUI

struct AccountsScreen: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Page { size in
            if let d = model.dashboard {
                TimelineView(.periodic(from: .now, by: 15)) { t in
                    AccountFigure(accounts: d.accounts, account: model.selectedAccount, old: model.lastUpdated.map { t.date.timeIntervalSince($0) > Todo.staleSeconds } ?? true,
                                  height: size.width < 620 ? max(400, min(520, size.height * 0.72)) : max(420, min(620, size.height * 0.66)))
                }
                .padding(.top, 8)
                if let a = model.selectedAccount {
                    VStack(alignment: .leading, spacing: 26) {
                        SpecSheet(items: Self.sheet(a))
                        AccountNotes(account: a)
                    }
                    .padding(.top, 10)
                    .qsInset()
                }
            } else {
                NoData(loading: model.loading, notice: model.notice, width: size.width) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.accounts.title)
    }

    /// Alle beløb er serverens
    static func sheet(_ a: DashboardAccount) -> [Spec] {
        var s: [Spec] = []
        let b = a.buffer.value, l = a.limits.value
        if let b {
            s += [Spec("Balance", QS.money(b.balanceUsd)), Spec("In open trades now", QS.money(b.floatingUsd, plus: true)), Spec("Account size", QS.money(b.acctSize))]
            if let n = b.needToTargetUsd { s.append(Spec("Left to the target", QS.money(n))) }
            s += [Spec("Risk per new trade", QS.money(b.riskPerNewTradeUsd)), Spec("Trades open", "\(b.slotsUsed) of \(b.maxOpen)"), Spec("Risk in open trades", QS.money(b.openRiskUsd))]
        }
        if let l {
            s += [Spec("Room today", QS.money(l.dailyLossRoomUsd)), Spec("Room today if every stop is hit", QS.money(l.dailyLossRoomAtStopsUsd)), Spec("Daily loss limit", QS.money(l.dailyLossLimitUsd)),
                  Spec("Room to the floor", QS.money(l.maxLossRoomUsd)), Spec("Room to the floor if every stop is hit", QS.money(l.maxLossRoomAtStopsUsd)),
                  Spec("Day start, \(ServerText.english(l.dayStartDk))", QS.money(l.dayStartBalanceUsd))]
            if !l.includesFloating { s.append(Spec("Closed balance now", QS.money(l.currentValueUsd))) }
        }
        if let b {
            s += [Spec("Buffer above \(QS.money(b.softFloorUsd)), the terminal's own floor", QS.money(b.cushionUsd)), Spec("Room for a large gap", b.stressRoomUsd.map { QS.money($0) } ?? "Off")]
        }
        return s
    }
}

/// Forklaringer og serverens forbehold, uforkortet
private struct AccountNotes: View {
    @Environment(\.qsRoom) private var room
    let account: DashboardAccount

    private var held: [String] {
        guard let b = account.buffer.value else { return [] }
        return [b.capped ? "The cap per trade holds the risk down now." : nil, b.stressCapped ? "The room for a large gap holds the risk down now." : nil].compactMap { $0 }
    }

    var body: some View {
        let layout = room == .narrow ? AnyLayout(VStackLayout(alignment: .leading, spacing: 18)) : AnyLayout(HStackLayout(alignment: .top, spacing: 40))
        layout {
            if !held.isEmpty { Captions(title: "About the risk", lines: held) }
            if let l = account.limits.value {
                // Efter en god dag er der mere plads end selve grænsen. Det skal kunne forstås.
                let up = l.dailyLossRoomUsd > l.dailyLossLimitUsd && l.currentValueUsd > l.dayStartBalanceUsd
                Captions(title: "About loss room", lines: (up ? ["You are up today, so the room is more than the \(QS.money(l.dailyLossLimitUsd)) limit."] : []) + l.allCaptions)
            }
            if let p = account.pass.value { Captions(title: "About the chance", lines: p.captions + ["The lines in the figure show this probability. They are not forecasts."]) }
        }
    }
}

extension LossLimits {
    /// Samme forbehold som på nettet, når åbne handler ikke er talt med
    private static let floatCaveat = "Beregnet på lukket balance uden flydende P/L. FTMO måler på equity – tjek equity i MT5, før du handler."
    /// På engelsk og uden gentagelser
    var allCaptions: [String] {
        let lines = captions.map(ServerText.english), caveat = ServerText.english(Self.floatCaveat)
        return includesFloating || lines.contains(caveat) ? lines : [caveat] + lines
    }
}
