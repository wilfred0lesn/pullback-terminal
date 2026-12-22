// Overblik: ét ord, én figur, en række lys og handlerne.
import SwiftUI

struct OverviewScreen: View {
    @EnvironmentObject private var model: AppModel
    @State private var verdictHeight: CGFloat = 122
    @State private var lightsHeight: CGFloat = 44

    var body: some View {
        Page { size in
            if let d = model.dashboard {
                // Uret afgør, om tallene er for gamle til at bruge
                TimelineView(.periodic(from: .now, by: 15)) { t in
                    let old = model.lastUpdated.map { t.date.timeIntervalSince($0) > Todo.staleSeconds } ?? true
                    VStack(alignment: .leading, spacing: 0) {
                        if let v = Verdict.now(model, now: t.date) { VerdictView(verdict: v, width: size.width).qsHeight { verdictHeight = $0 } }
                        AccountFigure(accounts: d.accounts, account: model.selectedAccount, old: old, height: figure(size)).padding(.top, size.width < 620 ? 14 : 20)
                    }
                }
                // Samme to spalter som dommen, når der er plads
                let wide = size.width >= 960, layout = wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 56)) : AnyLayout(VStackLayout(alignment: .leading, spacing: size.width < 620 ? 22 : 30))
                layout {
                    VStack(alignment: .leading, spacing: 18) {
                        if let s = d.session.value { RunwayLights(session: s).qsHeight { lightsHeight = $0 } } else { Missing("Next close", d.session) }
                        if wide { CheckedLine() }
                    }
                    .frame(width: wide ? size.width * VerdictView.split - 88 : nil, alignment: .leading)
                    VStack(alignment: .leading, spacing: 18) {
                        Trades(d: d, account: model.selectedAccount)
                        if !wide { CheckedLine() }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.top, 2)
                .qsInset()
            } else {
                NoData(loading: model.loading, notice: model.notice, width: size.width) { Task { await model.refresh() } }
            }
        }
        .qsScreen(Screen.overview.title)
    }

    /// Figuren får det, der er tilbage efter dommen, lysene og den første handel, så alle fire kan ses uden at rulle
    private func figure(_ s: CGSize) -> CGFloat {
        s.width < 620 ? max(270, min(400, s.height - verdictHeight - lightsHeight - 142)) : max(340, min(520, s.height - verdictHeight - max(lightsHeight, 112) - 60))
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
                .padding(.bottom, a.limits.value == nil || a.buffer.value == nil || a.pass.value == nil ? 18 : 0)
                .qsInset()
            } else if accounts.value == nil {
                Missing("Account", accounts).padding(.vertical, 18).qsInset()
            } else {
                Text("There are no accounts yet.").qsText(15, .medium).padding(.vertical, 18).qsInset()
            }
        }
    }
}

private struct Trades: View {
    let d: Dashboard
    let account: DashboardAccount?
    @Environment(\.openScreen) private var open

    private enum Item: Identifiable {
        case signal(SignalToday), position(PositionItem, account: String?)
        var id: String {
            switch self {
            case .signal(let s): "signal-\(s.id)"
            case .position(let p, let a): "position-\(a ?? "")-\(p.id)"
            }
        }
    }

    /// Signaler der kan tages, kontoens handler, og det andre konti skal have lukket
    private var items: [Item] {
        let take = account?.limitReached == true ? [] : (d.signals.value ?? []).ranked(for: account).filter { s in account?.signals.value?.contains { $0.sym == s.sym && $0.side == s.side && $0.canTake } ?? false }
        let mine = account?.positions.value ?? []
        let others = (d.accounts.value ?? []).filter { $0.id != account?.id }.flatMap { a in (a.positions.value ?? []).filter { $0.status != "hold" }.map { Item.position($0, account: a.name) } }
        return take.map(Item.signal) + mine.filter { $0.status != "hold" }.map { .position($0, account: nil) } + others + mine.filter { $0.status == "hold" }.map { .position($0, account: nil) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 26) {
            ForEach(items) { i in
                switch i {
                case .signal(let s):
                    if let open {
                        Button { open(.signals) } label: { SignalRow(signal: s, account: account) }.buttonStyle(PressStyle()).accessibilityHint("Opens Signals")
                    } else { SignalRow(signal: s, account: account) }
                case .position(let p, let name): PositionRow(position: p, account: name)
                }
            }
            if let a = account, a.positions.isError { Missing("Open trades", a.positions) }
        }
    }
}
