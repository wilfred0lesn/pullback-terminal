// Overblik: dommen, kontoens nøgletal, figuren, handlerne og forbindelserne.
import SwiftUI

struct OverviewScreen: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Page { size in
            if let d = model.dashboard {
                // Uret afgør, om tallene er for gamle til at bruge
                TimelineView(.periodic(from: .now, by: 15)) { t in
                    let old = model.lastUpdated.map { t.date.timeIntervalSince($0) > Todo.staleSeconds } ?? true
                    VStack(alignment: .leading, spacing: 0) {
                        if let v = Verdict.now(model, now: t.date) { VerdictView(verdict: v, width: size.width) }
                        Deck {
                            if let a = model.selectedAccount { KPIStrip(AccountNumbers.strip(a)) }
                            // Handlerne før forbindelserne på en telefon. På en bred skærm står forbindelserne ved siden af.
                            if size.width >= 960 {
                                HStack(alignment: .top, spacing: 12) {
                                    VStack(spacing: 12) { figure(d, old, max(320, min(440, size.height - 330))); trades(d) }
                                    VStack(spacing: 12) { session(d); links(t.date) }.frame(width: 320)
                                }
                            } else {
                                figure(d, old, size.width < 620 ? 310 : 360)
                                trades(d)
                                session(d)
                                Columns { links(t.date) }
                            }
                        }
                    }
                }
            } else {
                NoData(loading: model.loading, notice: model.notice, width: size.width) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.overview.title)
    }

    private func figure(_ d: Dashboard, _ old: Bool, _ height: CGFloat) -> some View {
        Panel("Altitude", meta: old ? "Old numbers" : model.selectedAccount?.name, padded: false) {
            AccountFigure(accounts: d.accounts, account: model.selectedAccount, old: old, height: height)
        }
    }
    private func trades(_ d: Dashboard) -> some View {
        Panel("Trades and signals", padded: false) { Trades(d: d, account: model.selectedAccount) }
    }
    private func session(_ d: Dashboard) -> some View {
        Panel("Session") {
            if let s = d.session.value { RunwayLights(session: s) } else { Missing("Next close", d.session) }
        }
    }
    @ViewBuilder private func links(_ now: Date) -> some View {
        // MT5-status er kun for ejeren
        if model.isOwner { Mt5Panel(now: now) }
        DataLinkPanel(now: now)
    }
}

/// Kontoens vigtigste tal. Alle er serverens; det, den ikke kunne levere, vises som en streg.
enum AccountNumbers {
    static func strip(_ a: DashboardAccount) -> [KPI] {
        let b = a.buffer.value, l = a.limits.value
        func room(_ x: Double?, of limit: Double?) -> Tone { x.map { $0 <= 0 ? .down : limit.map { l in x! < l * 0.25 } == true ? .warn : .plain } ?? .quiet }
        return [
            KPI("Balance", QS.money(b?.balanceUsd), b.map { "Size \(QS.money($0.acctSize))" }, tone: b == nil ? .quiet : .plain),
            KPI("Open P/L", QS.money(b?.floatingUsd, plus: true), b.map { "\($0.slotsUsed) of \($0.maxOpen) trades" }, tone: .sign(b?.floatingUsd)),
            KPI("Room today", QS.money(l?.dailyLossRoomUsd), l.map { "Limit \(QS.money($0.dailyLossLimitUsd))" }, tone: room(l?.dailyLossRoomUsd, of: l?.dailyLossLimitUsd)),
            KPI("Room to floor", QS.money(l?.maxLossRoomUsd), l.map { "Floor \(QS.money($0.maxLossFloorUsd))" }, tone: room(l?.maxLossRoomUsd, of: nil)),
            KPI("Open risk", QS.money(b?.openRiskUsd), b.map { "Next \(QS.money($0.riskPerNewTradeUsd))" }, tone: b == nil ? .quiet : .plain),
        ] + (b?.needToTargetUsd.map { [KPI("To target", QS.money($0), a.phase)] } ?? [KPI("Phase", a.phase, a.accType)])
    }
}

/// Figuren for en konto. Det serveren ikke kunne levere, står som besked under den.
struct AccountFigure: View {
    let accounts: Section<[DashboardAccount]>
    let account: DashboardAccount?
    let old: Bool
    let height: CGFloat

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let a = account {
                if Altitude(a) != nil { AltitudeFigure(account: a, old: old).frame(height: height).id(a.id) }
                VStack(alignment: .leading, spacing: 5) {
                    if a.limits.value == nil { Missing("Loss room", a.limits) }
                    if a.buffer.value == nil { Missing("Buffer", a.buffer) }
                    if a.pass.value == nil { Missing("Chance", a.pass) }
                }
                .padding(a.limits.value == nil || a.buffer.value == nil || a.pass.value == nil ? 14 : 0)
            } else if accounts.value == nil {
                Missing("Account", accounts).padding(14)
            } else {
                Text("There are no accounts yet.").qsText(15, .medium).padding(14)
            }
        }
    }
}

private struct Trades: View {
    let d: Dashboard
    let account: DashboardAccount?
    @Environment(\.openScreen) private var open

    private enum Item: Identifiable {
        case signal(SignalToday, DashboardAccount?, other: Bool), position(PositionItem, account: String?)
        var id: String {
            switch self {
            case .signal(let s, _, _): "signal-\(s.id)"
            case .position(let p, let a): "position-\(a ?? "")-\(p.id)"
            }
        }
    }

    /// Signaler der kan tages på en konto, og alle åbne handler. Det, der kræver noget, står først, ellers den valgte kontos.
    private var items: [Item] {
        let others = (d.accounts.value ?? []).filter { $0.id != account?.id }
        let signals = (d.signals.value ?? []).ranked(for: account).compactMap { s -> Item? in
            if account?.canTake(s) == true { return .signal(s, account, other: false) }
            return others.first { $0.canTake(s) }.map { .signal(s, $0, other: true) }
        }
        let mine = (account?.positions.value ?? []).map { ($0, String?.none) }, rest = others.flatMap { a in (a.positions.value ?? []).map { ($0, Optional(a.name)) } }
        let trades = mine + rest
        return trades.filter { $0.0.status != "hold" }.map { .position($0.0, account: $0.1) } + signals + trades.filter { $0.0.status == "hold" }.map { .position($0.0, account: $0.1) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { k, i in
                if k > 0 { Hairline() }
                Group { switch i {
                case .signal(let s, let a, let other):
                    let row = SignalRow(signal: s, account: a, named: other)
                    if let open {
                        Button { open(.signals) } label: { row }.buttonStyle(PressStyle()).accessibilityHint("Opens Signals")
                    } else { row }
                case .position(let p, let name): PositionRow(position: p, account: name)
                } }
                .padding(14)
            }
            if let a = account, a.positions.isError { Missing("Open trades", a.positions).padding(14) }
            else if items.isEmpty { Text("No open trades and no signals to take.").qsText(14).foregroundStyle(QS.dim).padding(14) }
        }
    }
}
