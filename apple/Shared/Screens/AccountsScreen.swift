// Konti: pladsen til tabsgrænserne og alle tallene bag, delt i kapital, risiko og tabsgrænser.
import SwiftUI

struct AccountsScreen: View {
    @Environment(\.framed) private var framed
    var body: some View { if framed { AccountsSheet() } else { PhoneAccounts() } }

    /// Alle beløb er serverens
    static func sheets(_ a: DashboardAccount) -> [(title: String, rows: [TelemetryRow])] {
        var out: [(title: String, rows: [TelemetryRow])] = []
        if let b = a.buffer.value {
            out.append(("Capital", [
                TelemetryRow("Balance", QS.money(b.balanceUsd)), TelemetryRow("In open trades now", QS.money(b.floatingUsd, plus: true), tone: .sign(b.floatingUsd)), TelemetryRow("Account size", QS.money(b.acctSize)), TelemetryRow("Phase", a.accType.isEmpty ? a.phase : "\(a.phase), \(a.accType)"),
            ] + (b.needToTargetUsd.map { [TelemetryRow("To target", $0 <= 0 ? "target reached" : QS.money($0))] } ?? [])))
            out.append(("Risk", [
                TelemetryRow("Risk per new trade", QS.money(b.riskPerNewTradeUsd)), TelemetryRow("Risk in open trades", (a.positions.value ?? []).contains(where: \.bare) ? "not known" : QS.money(b.openRiskUsd)), TelemetryRow("Trades open", "\(b.slotsUsed) of \(b.maxOpen)"),
                TelemetryRow("The terminal's own floor", QS.money(b.softFloorUsd)), TelemetryRow("Buffer above that floor", QS.money(b.cushionUsd)), TelemetryRow("Room for a large gap", b.stressRoomUsd.map { QS.money($0) } ?? "Off"),
            ]))
        }
        if let l = a.limits.value {
            // Uden et stop ved ingen, hvad der er tilbage, når alle stop er ramt
            let bare = (a.positions.value ?? []).contains(where: \.bare)
            func room(_ x: Double) -> Tone { x <= 0 ? .alarm : .plain }
            // Det er ikke sket endnu, så det er en advarsel og ikke rødt
            func stops(_ name: String, _ x: Double) -> TelemetryRow { bare ? TelemetryRow(name, "not known") : TelemetryRow(name, QS.money(x), tone: x <= 0 ? .warn : .plain, pip: x <= 0 ? .warn : nil) }
            out.append(("Loss limits", [
                TelemetryRow("Room today", QS.money(l.dailyLossRoomUsd), tone: room(l.dailyLossRoomUsd)), stops("Today, if every stop is hit", l.dailyLossRoomAtStopsUsd),
                TelemetryRow("Daily loss limit", QS.money(l.dailyLossLimitUsd)), TelemetryRow("Floor today", QS.money(l.dailyLossFloorUsd)), TelemetryRow("Room to the floor", QS.money(l.maxLossRoomUsd), tone: room(l.maxLossRoomUsd)),
                stops("To the floor, if every stop is hit", l.maxLossRoomAtStopsUsd),
                TelemetryRow("Floor", QS.money(l.maxLossFloorUsd)), TelemetryRow("Day start, \(ServerText.english(l.dayStartDk))", QS.money(l.dayStartBalanceUsd)),
            ] + (l.includesFloating ? [] : [TelemetryRow("Closed balance now", QS.money(l.currentValueUsd))])))
        }
        return out
    }
}

/// Mac: alle konti på samme skala øverst, og den valgte kontos tal under
private struct AccountsSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.sheet) private var sheet

    var body: some View {
        LongSheet(Screen.accounts.title) {
            Page { size in
                if let d = model.dashboard {
                    let all = d.accounts.value ?? []
                    if all.isEmpty { Missing("Accounts", d.accounts).padding(sheet.pad) } else {
                        // Klik på en konto vælger den, som i tegningshovedet
                        LimitsTable(accounts: all.map(LimitsFacts.init), chosen: model.selectedAccountId ?? model.selectedAccount?.id) { model.selectedAccountId = $0 }
                            .frame(height: 28 + CGFloat(all.count) * max(56, min(84, (size.height * 0.36) / CGFloat(all.count))))
                            .padding(.horizontal, sheet.pad)
                    }
                    Edge()
                    if let a = model.selectedAccount {
                        Text("\(a.name) in numbers").qsText(16).foregroundStyle(QS.bone).accessibilityAddTraits(.isHeader).padding(.horizontal, sheet.pad).frame(height: 40)
                        Hairline()
                        gaps(a)
                        Columns { ForEach(AccountsScreen.sheets(a), id: \.title) { s in Area(s.title) { Telemetry(s.rows) } } }
                        Edge()
                    }
                    TimelineView(.periodic(from: .now, by: 15)) { t in
                        Columns {
                            DataLinkPanel(now: t.date)
                            // MT5-status er kun for ejeren
                            if model.isOwner { Mt5Panel(now: t.date) }
                        }
                    }
                    Edge()
                    if let a = model.selectedAccount { AccountNotes(account: a) }
                } else {
                    NoData(loading: model.loading, notice: model.notice, width: size.width) { Task { await model.refresh() } }
                }
            }
        }
    }

    /// Det, serveren ikke kunne svare på om kontoen
    @ViewBuilder private func gaps(_ a: DashboardAccount) -> some View {
        if a.limits.value == nil || a.buffer.value == nil || a.pass.value == nil {
            VStack(alignment: .leading, spacing: 5) {
                if a.buffer.value == nil { Missing("Capital and risk", a.buffer) }
                if a.limits.value == nil { Missing("Loss limits", a.limits) }
                if a.pass.value == nil { Missing("Chance", a.pass) }
            }
            .padding(sheet.pad)
            Hairline()
        }
    }
}

private struct PhoneAccounts: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Page { size in
            if let d = model.dashboard {
                Deck {
                    if let a = model.selectedAccount { KPIStrip(AccountNumbers.strip(a)) }
                    TimelineView(.periodic(from: .now, by: 15)) { t in
                        let old = model.lastUpdated.map { t.date.timeIntervalSince($0) > Todo.staleSeconds } ?? true
                        TradeChartPanel(dashboard: d, old: old, height: size.width < 620 ? 330 : max(340, min(480, size.height * 0.5)))
                    }
                    if let a = model.selectedAccount {
                        Columns {
                            ForEach(AccountsScreen.sheets(a), id: \.title) { s in Panel(s.title) { Telemetry(s.rows) } }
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
        // Uden svar fra serveren er der ingen forbehold at skrive
        if !held.isEmpty || account.limits.value != nil || account.pass.value != nil { Panel("Notes") { layout {
            if !held.isEmpty { Captions(title: "About the risk", lines: held) }
            if let l = account.limits.value {
                // Efter en god dag er der mere plads end selve grænsen. Det skal kunne forstås.
                let up = l.dailyLossRoomUsd > l.dailyLossLimitUsd && l.currentValueUsd > l.dayStartBalanceUsd
                Captions(title: "About loss room", lines: (up ? ["You are up today, so the room is more than the \(QS.money(l.dailyLossLimitUsd)) limit."] : []) + l.allCaptions)
            }
            if let p = account.pass.value { Captions(title: "About the chance", lines: p.captions) }
        } } }
    }
}

extension LossLimits {
    /// Samme forbehold som på nettet, når åbne handler ikke er talt med
    private static let floatCaveat = "Calculated on closed balance, without floating P/L. FTMO measures equity – check equity in MT5 before you trade."
    /// På engelsk og uden gentagelser
    var allCaptions: [String] {
        let lines = captions.map(ServerText.english), caveat = Self.floatCaveat
        return includesFloating || lines.contains(caveat) ? lines : [caveat] + lines
    }
}
