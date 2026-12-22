// Hovedvinduet: grupperet sidebjælke, og én skærm ved siden af. Skærmene har aldrig deres egen menu.
import SwiftUI

struct MainWindow: View {
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model

    var body: some View {
        if model.phase == .loggedIn {
            NavigationSplitView {
                Sidebar()
            } detail: {
                // Ny stak for hver skærm, så en åben aktie ikke følger med over på Signals
                NavigationStack {
                    ScreenView(screen: screen)
                        .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity)
                        .modifier(DataWarning(shown: screen.usesAccount || model.notice != nil))
                        .background { QS.bg.ignoresSafeArea() }
                        .modifier(FreshnessSubtitle(screen: screen))
                        .toolbar { MainToolbar(shell: shell, model: model, screen: screen) }
                }
                .id(screen)
                // Knapperne på Overview, der åbner et signal eller en position
                .environment(\.openScreen) { shell.place = $0 }
            }
        } else {
            RootLoginView()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background { QS.bg.ignoresSafeArea() }
                .toolbarBackground(.hidden, for: .windowToolbar)
        }
    }

    /// En gemt skærm, brugeren ikke må se, bliver til Overview
    private var screen: Screen {
        let s = shell.place ?? .overview
        return s.ownerOnly && !model.isOwner ? .overview : s
    }
}

// MARK: - Sidebjælke

private struct Sidebar: View {
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var shell = shell
        let todo = Todo.items(model, now: model.now)
        List(selection: $shell.place) {
            ForEach(ScreenGroup.allCases) { g in
                SwiftUI.Section {
                    ForEach(Screen.visible(g.screens, owner: model.isOwner)) { s in
                        SidebarRow(screen: s, count: Todo.count(todo, s), on: shell.place == s).tag(s)
                    }
                } header: { Text(g.rawValue).qsLabel(10).foregroundStyle(QS.dim) }
            }
        }
        .listStyle(.sidebar)
        // Markeringen er tonen, som på iPad. En lys flade ville skjule den lyse tekst.
        .tint(QS.raised)
        .safeAreaInset(edge: .top, spacing: 0) { BrandHeader().padding(.horizontal, 16).padding(.top, 6).padding(.bottom, 10) }
        .navigationSplitViewColumnWidth(min: 200, ideal: 220, max: 280)
    }
}

// MARK: - Værktøjslinje

private struct MainToolbar: ToolbarContent {
    let shell: Shell
    let model: AppModel
    let screen: Screen

    var body: some ToolbarContent {
        // MT5-status er kun for ejeren
        if model.isOwner {
            // Ren tekst, ikke en pille
            ToolbarItem(placement: .primaryAction) { Mt5Button(model: model) }.sharedBackgroundVisibility(.hidden)
        }
        // Kontovælgeren står kun her på Mac, og kun hvor skærmen handler om én konto
        if screen.usesAccount, let accounts = model.dashboard?.accounts.value, accounts.count > 1 {
            ToolbarItem(placement: .primaryAction) {
                Picker("Account", selection: Binding(get: { model.selectedAccount?.id ?? "" }, set: { model.selectedAccountId = $0 })) {
                    ForEach(accounts) { Text($0.name).tag($0.id) }
                }
                .pickerStyle(.menu)
                .help("Choose account")
            }
            ToolbarSpacer(.fixed, placement: .primaryAction)
        }
        ToolbarItem(placement: .primaryAction) {
            Button { shell.refresh() } label: { Label("Refresh", systemImage: "arrow.clockwise") }
                .help("Refresh (⌘R)")
                .disabled(model.loading)
        }
    }
}

/// MT5 med ord. `wrong` = noget kræver handling eller kan ikke bekræftes, og så skrives det med gult.
struct Mt5State {
    let text: String
    let detail: String
    var wrong = false

    @MainActor init(_ model: AppModel, now: Date) {
        if !model.mt5Known(now) {
            (text, detail) = ("MT5 unknown", model.mt5CheckedAt == nil ? "Status has not been loaded yet." : "The last status is too old to trust.")
        } else if let p = mt5Problem(model.mt5, now: now) {
            (text, detail, wrong) = (p.short, p.fix, true)
        } else if model.mt5?.algo == nil || model.mt5?.ea == nil {
            (text, detail, wrong) = ("Algo Trading unknown", "MT5 is running. Check there that Algo Trading is green.", true)
        } else {
            (text, detail) = ("MT5 ready", "MT5 is running and Algo Trading is on.")
        }
    }
}

private struct Mt5Button: View {
    let model: AppModel
    @State private var open = false

    var body: some View {
        // Meldingens alder ændrer svaret, også når der ikke kommer nyt
        TimelineView(.periodic(from: .now, by: 15)) { t in
            let s = Mt5State(model, now: t.date)
            Button { open.toggle() } label: {
                Text(s.text).fontWeight(.medium).foregroundStyle(s.wrong ? QS.amber : QS.dim).padding(.horizontal, 8).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help(s.detail)
            .popover(isPresented: $open, arrowEdge: .bottom) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(s.text).font(.headline).foregroundStyle(s.wrong ? QS.amber : QS.bone)
                    Text(s.detail).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    if let w = model.mt5 { Text("The Mac last reported at \(Fmt.clock(Date(timeIntervalSince1970: w.at / 1000))).").font(.callout).foregroundStyle(.secondary) }
                }
                .padding(16)
                .frame(width: 280, alignment: .leading)
            }
        }
    }
}

// MARK: - Friskhed

private struct FreshnessSubtitle: ViewModifier {
    let screen: Screen
    @Environment(AppModel.self) private var model

    func body(content: Content) -> some View {
        TimelineView(.periodic(from: .now, by: 10)) { t in content.navigationSubtitle(screen.usesAccount ? text(t.date) : other(t.date)) }
    }

    /// De andre skærme har deres egne tal og deres egen alder
    private func other(_ now: Date) -> String {
        let at = switch screen {
        case .stocks: model.desk.snapshot.fetchedAt
        case .crypto: model.desk.sol.fetchedAt
        case .edge: model.desk.personal.fetchedAt
        case .tokens: model.desk.tokens.fetchedAt
        case .lab: model.desk.lab.fetchedAt
        case .simulators: model.desk.market.fetchedAt
        case .news: model.news.map { Date(timeIntervalSince1970: $0.asof / 1000) }
        default: Date?.none
        }
        return at.map { "Loaded \(Fmt.age($0, now: now))" } ?? ""
    }

    private func text(_ now: Date) -> String {
        guard let at = model.lastUpdated else { return model.loading ? "Loading data" : "No data yet" }
        let signals = model.dashboard?.freshness.value.map { ", signals from \(Fmt.day($0.lastClosed))" } ?? ""
        return "Updated \(Fmt.age(at, now: now))\(signals)"
    }
}

/// Gamle eller fejlede tal må ikke kunne overses: en gul linje øverst på alle skærme om kontoen, indtil det er løst
private struct DataWarning: ViewModifier {
    let shown: Bool
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model

    func body(content: Content) -> some View {
        // En linje i systemets kant og ikke en række over siden: så når siden helt op og kan tones ud under værktøjslinjen
        content.safeAreaBar(edge: .top, spacing: 0) {
            TimelineView(.periodic(from: .now, by: 10)) { t in
                if shown, let text = warning(t.date) {
                    VStack(spacing: 0) {
                        HStack(alignment: .firstTextBaseline, spacing: 16) {
                            // Ikke fixedSize: så blev vinduets mindste højde regnet af teksten i en meget smal spalte, og alt skred op
                            Text(text).lineLimit(3)
                            Spacer(minLength: 0)
                            Button("Try again") { shell.refresh() }.buttonStyle(.plain).underline().disabled(model.loading)
                        }
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(QS.amber)
                        .padding(.horizontal, 24)
                        .padding(.vertical, 9)
                        Rectangle().fill(QS.amber).frame(height: 1)
                    }
                }
            }
        }
    }

    private func warning(_ now: Date) -> String? {
        if let notice = model.notice { return notice }
        guard let at = model.lastUpdated, now.timeIntervalSince(at) > Todo.staleSeconds else { return nil }
        return "Old data. Last updated \(Fmt.stamp(at))."
    }
}
