// Overblik: ét ord, én figur, en række lys og handlerne.
import SwiftUI

struct OverviewScreen: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dynamicTypeSize) private var type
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
        if s.width < 620 {
            // Med stor tekst skal der alligevel rulles, og beløbene i figuren skal have plads
            if type >= .xxLarge { return 340 }
            // På en lav telefon er der kun plads til navnet og resultatet af den første handel
            let left = s.height - verdictHeight - lightsHeight
            return left - 142 >= 270 ? min(400, left - 142) : max(200, min(270, left - 74))
        }
        return max(340, min(520, s.height - verdictHeight - max(lightsHeight, 112) - 60))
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
        VStack(alignment: .leading, spacing: 26) {
            ForEach(items) { i in
                switch i {
                case .signal(let s, let a, let other):
                    let row = SignalRow(signal: s, account: a, named: other)
                    if let open {
                        Button { open(.signals) } label: { row }.buttonStyle(PressStyle()).accessibilityHint("Opens Signals")
                    } else { row }
                case .position(let p, let name): PositionRow(position: p, account: name)
                }
            }
            if let a = account, a.positions.isError { Missing("Open trades", a.positions) }
        }
    }
}
