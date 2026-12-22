// Konti: nøgletal, figuren og alle tallene bag, delt i kapital, risiko og tabsgrænser.
import SwiftUI

struct AccountsScreen: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Page { size in
            if let d = model.dashboard {
                Deck {
                    if let a = model.selectedAccount { KPIStrip(AccountNumbers.strip(a)) }
                    TimelineView(.periodic(from: .now, by: 15)) { t in
                        let old = model.lastUpdated.map { t.date.timeIntervalSince($0) > Todo.staleSeconds } ?? true
                        Panel("Altitude", meta: old ? "Old numbers" : model.selectedAccount.map { [$0.phase, $0.accType].filter { !$0.isEmpty }.joined(separator: ", ") }, padded: false) {
                            AccountFigure(accounts: d.accounts, account: model.selectedAccount, old: old, height: size.width < 620 ? 380 : max(400, min(540, size.height * 0.6)))
                        }
                    }
                    if let a = model.selectedAccount {
                        Columns {
                            ForEach(Self.sheets(a), id: \.title) { s in Panel(s.title) { Telemetry(s.rows) } }
                        }
                        AccountNotes(account: a)
                    }
                }
            } else {
                NoData(loading: model.loading, notice: model.notice, width: size.width) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.accounts.title)
    }

    /// Alle beløb er serverens
    static func sheets(_ a: DashboardAccount) -> [(title: String, rows: [TelemetryRow])] {
        var out: [(title: String, rows: [TelemetryRow])] = []
        if let b = a.buffer.value {
            out.append(("Capital", [
                TelemetryRow("Balance", QS.money(b.balanceUsd)), TelemetryRow("In open trades now", QS.money(b.floatingUsd, plus: true), tone: .sign(b.floatingUsd)), TelemetryRow("Account size", QS.money(b.acctSize)),
            ] + (b.needToTargetUsd.map { [TelemetryRow("Left to the target", QS.money($0))] } ?? [])))
            out.append(("Risk", [
                TelemetryRow("Risk per new trade", QS.money(b.riskPerNewTradeUsd)), TelemetryRow("Risk in open trades", QS.money(b.openRiskUsd)), TelemetryRow("Trades open", "\(b.slotsUsed) of \(b.maxOpen)"),
                TelemetryRow("The terminal's own floor", QS.money(b.softFloorUsd)), TelemetryRow("Buffer above that floor", QS.money(b.cushionUsd)), TelemetryRow("Room for a large gap", b.stressRoomUsd.map { QS.money($0) } ?? "Off"),
            ]))
        }
        if let l = a.limits.value {
            func room(_ x: Double) -> Tone { x <= 0 ? .down : .plain }
            out.append(("Loss limits", [
                TelemetryRow("Room today", QS.money(l.dailyLossRoomUsd), tone: room(l.dailyLossRoomUsd)), TelemetryRow("Room today if every stop is hit", QS.money(l.dailyLossRoomAtStopsUsd), tone: room(l.dailyLossRoomAtStopsUsd)),
                TelemetryRow("Daily loss limit", QS.money(l.dailyLossLimitUsd)), TelemetryRow("Room to the floor", QS.money(l.maxLossRoomUsd), tone: room(l.maxLossRoomUsd)),
                TelemetryRow("Room to the floor if every stop is hit", QS.money(l.maxLossRoomAtStopsUsd), tone: room(l.maxLossRoomAtStopsUsd)),
                TelemetryRow("Day start, \(ServerText.english(l.dayStartDk))", QS.money(l.dayStartBalanceUsd)),
            ] + (l.includesFloating ? [] : [TelemetryRow("Closed balance now", QS.money(l.currentValueUsd))])))
        }
        return out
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
        Panel("Notes") { layout {
            if !held.isEmpty { Captions(title: "About the risk", lines: held) }
            if let l = account.limits.value {
                // Efter en god dag er der mere plads end selve grænsen. Det skal kunne forstås.
                let up = l.dailyLossRoomUsd > l.dailyLossLimitUsd && l.currentValueUsd > l.dayStartBalanceUsd
                Captions(title: "About loss room", lines: (up ? ["You are up today, so the room is more than the \(QS.money(l.dailyLossLimitUsd)) limit."] : []) + l.allCaptions)
            }
            if let p = account.pass.value { Captions(title: "About the chance", lines: p.captions + ["The lines in the figure show this probability. They are not forecasts."]) }
        } }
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
