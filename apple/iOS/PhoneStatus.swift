// Tallenes alder og MT5 samlet til én status i navigationslinjen. Er noget galt, kommer der også et banner over indholdet.
import SwiftUI

struct PhoneStatus: Equatable {
    enum Level: Equatable { case good, unsure, bad }
    let level: Level
    /// Kort tekst til navigationslinjen
    let short: String
    /// Overskrift i banneret. nil = intet banner.
    var alarm: String?
    var advice: String?

    var color: Color { switch level { case .good: QS.up; case .unsure: QS.ochre; case .bad: QS.down } }
    /// Form og farve skifter sammen, så status også kan ses uden farver
    var symbol: String { switch level { case .good: "checkmark.circle.fill"; case .unsure: "questionmark.circle.fill"; case .bad: "exclamationmark.triangle.fill" } }

    /// Samme betydning som ren tekst til navigationslinjen
    var mark: String { switch level { case .good: "●"; case .unsure: "?"; case .bad: "▲" } }

    /// Det værste vinder: ingen tal, gamle tal, en fejlet hentning, og så MT5
    @MainActor static func read(_ model: AppModel, now: Date) -> PhoneStatus {
        guard let at = model.lastUpdated else {
            if let n = model.notice { return .init(level: .bad, short: "No data", alarm: "No data from the server", advice: n) }
            return .init(level: .unsure, short: model.loading ? "Loading" : "No data")
        }
        if now.timeIntervalSince(at) > Todo.staleSeconds {
            return .init(level: .bad, short: "Old data", alarm: "The numbers are old", advice: model.notice ?? "Last updated \(Fmt.stamp(at)).")
        }
        if let n = model.notice { return .init(level: .bad, short: "Error", alarm: "Some data could not be loaded", advice: n) }
        if model.isOwner, model.mt5CheckedAt != nil {
            if let p = mt5Problem(model.mt5, now: now) {
                // I weekenden er det normalt, at Mac'en sover. Så er der intet banner, kun mærket i linjen.
                return isTradingDay(now) ? .init(level: .bad, short: "MT5", alarm: p.short, advice: p.fix) : .init(level: .unsure, short: "MT5")
            }
            if model.mt5?.algo == nil || model.mt5?.ea == nil { return .init(level: .unsure, short: "MT5 unknown") }
        }
        if let f = model.dashboard?.freshness.value {
            if f.stale || !f.dataFinal { return .init(level: .unsure, short: "Not final") }
        } else {
            return .init(level: .unsure, short: "Age unknown")
        }
        let age = now.timeIntervalSince(at)
        return .init(level: .good, short: age < 60 ? "Just now" : "\(Int(age / 60)) min")
    }
}

// MARK: Navigationslinje

struct StatusButton: View {
    let status: PhoneStatus
    @Binding var open: Bool

    var body: some View {
        // Ren tekst med vilje: får linjen også et billede, viser den kun billedet, og så forsvinder ordet
        Button { open = true } label: { Text("\(status.mark) \(status.short)").fontWeight(.semibold).foregroundStyle(status.color) }
            .tint(status.color)
        .accessibilityLabel("Status: \(status.alarm ?? status.short)")
        .accessibilityHint("Shows how fresh the numbers are and whether MT5 can trade")
        .popover(isPresented: $open) { StatusDetail().presentationDetents([.medium, .large]).presentationDragIndicator(.visible) }
    }
}

/// Fuldt farvet flade med sort tekst: må ikke kunne overses
struct AlarmBanner: View {
    let status: PhoneStatus
    let action: () -> Void

    var body: some View {
        if let alarm = status.alarm {
            Button(action: action) {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Image(systemName: status.symbol).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(alarm).font(.subheadline.weight(.semibold))
                        if let a = status.advice { Text(a).font(.footnote).multilineTextAlignment(.leading) }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                }
                .foregroundStyle(.black)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(status.color, in: TileShape.shape)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .hoverEffect(.highlight)
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .accessibilityHint("Shows status")
        }
    }
}

struct StatusDetail: View {
    @EnvironmentObject private var shell: PhoneShell
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 10)) { t in
                List {
                    if let n = model.notice {
                        SwiftUI.Section { Label(n, systemImage: "exclamationmark.triangle.fill").foregroundStyle(QS.ochre) }
                    }
                    SwiftUI.Section("Server data") {
                        LabeledContent("Updated", value: model.lastUpdated.map { Fmt.age($0, now: t.date) } ?? "Not yet")
                        if let f = model.dashboard?.freshness.value {
                            LabeledContent("Signals from", value: Fmt.day(f.lastClosed))
                            if !f.dataFinal { Text("Today's numbers are not final yet.").foregroundStyle(QS.ochre) }
                            if let e = f.lastError { Text("The last server update failed: \(ServerText.english(e))").foregroundStyle(QS.ochre) }
                        } else if let m = model.dashboard?.freshness.text {
                            Text(m).foregroundStyle(QS.ochre)
                        }
                    }
                    if model.isOwner { mt5(t.date) }
                    SwiftUI.Section {
                        Button { Task { await shell.refresh() } } label: {
                            HStack {
                                Label("Refresh now", systemImage: "arrow.clockwise")
                                if model.loading { Spacer(); ProgressView() }
                            }
                        }
                        .disabled(model.loading)
                    }
                }
            }
            .navigationTitle("Status")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() }.fontWeight(.semibold).tint(QS.ink) } }
        }
        .frame(minWidth: 340, minHeight: 420)
        .tint(QS.slate)
        .preferredColorScheme(.dark)
    }

    private func mt5(_ now: Date) -> some View {
        SwiftUI.Section {
            if model.mt5CheckedAt == nil {
                LabeledContent("State", value: "Unknown")
            } else if let p = mt5Problem(model.mt5, now: now) {
                Label(p.short, systemImage: "exclamationmark.triangle.fill").foregroundStyle(QS.down)
                Text(p.fix)
            } else {
                LabeledContent("MT5", value: "Running")
                LabeledContent("Algo Trading", value: Self.word(model.mt5?.algo))
                LabeledContent("EA on chart", value: Self.word(model.mt5?.ea))
            }
        } header: { Text("MT5 on the Mac") } footer: { Text("This app only shows the status. It cannot control MT5.") }
    }

    private static func word(_ b: Bool?) -> String { b.map { $0 ? "On" : "Off" } ?? "Cannot be read" }
}

/// Kontovælgeren i navigationslinjen. Lange navne forkortes på midten.
struct AccountMenu: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        let all = model.dashboard?.accounts.value ?? []
        if let a = model.selectedAccount {
            Menu {
                Picker("Account", selection: Binding { a.id } set: { model.selectedAccountId = $0 }) {
                    ForEach(all) { x in Text([x.name, x.phase, x.accType].filter { !$0.isEmpty }.joined(separator: ", ")).tag(x.id) }
                }
            } label: {
                Text("\(Self.short(a.name)) ▾").fontWeight(.semibold)
            }
            .tint(QS.ink)
            .accessibilityLabel("Account: \(a.name)")
            .accessibilityHint("Choose another account")
        }
    }
    /// Plads til titlen i midten, også på en lille iPhone. Starten og slutningen skiller konti ad.
    static func short(_ name: String) -> String { name.count <= 14 ? name : "\(name.prefix(7))…\(name.suffix(6))" }
}
