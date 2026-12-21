// Hovedvinduet: systemets sidebjælke og værktøjslinje (Liquid Glass på macOS 26+, almindelige materialer på 14-15).
// Ingen egne baggrunde på bjælkerne. Det sorte indhold løber ind under dem.
import SwiftUI

struct MainWindow: View {
    @EnvironmentObject private var shell: Shell
    @EnvironmentObject private var model: AppModel

    var body: some View {
        if model.phase == .loggedIn {
            NavigationSplitView {
                Sidebar()
            } detail: {
                detail
                    .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity)
                    .modifier(DataWarning())
                    .background { QS.bg.ignoresSafeArea() }
                    .modifier(SoftTopEdge())
                    // Knapperne på Overview, der åbner et signal eller en position
                    .environment(\.openScreen) { shell.place = .screen($0) }
                    .navigationTitle(title)
                    .modifier(FreshnessSubtitle())
                    .toolbar { MainToolbar(shell: shell, model: model) }
            }
        } else {
            RootLoginView()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background { QS.bg.ignoresSafeArea() }
                .toolbarBackground(.hidden, for: .windowToolbar)
        }
    }

    /// Den valgte webside, hvis brugeren må se den
    private var page: WebPage? {
        guard case .web(let id) = shell.place else { return nil }
        return WebPage.visible(owner: model.isOwner).first { $0.id == id }
    }
    private var screen: Screen { if case .screen(let s) = shell.place { s } else { .overview } }
    private var title: String { page?.title ?? screen.title }

    @ViewBuilder private var detail: some View {
        if let page {
            if shell.demo {
                ContentUnavailableView(page.title, systemImage: page.symbol, description: Text("This page needs a login on a real server."))
            } else {
                TerminalWebView(path: page.path)
            }
        } else {
            ScreenView(screen: screen)
        }
    }
}

// MARK: - Sidebjælke

private struct Sidebar: View {
    @EnvironmentObject private var shell: Shell
    @EnvironmentObject private var model: AppModel

    var body: some View {
        let todo = Todo.items(model, now: Date())
        List(selection: $shell.place) {
            SwiftUI.Section {
                ForEach(Screen.allCases) { s in
                    Label(s.title, systemImage: s.symbol).badge(count(s, todo)).tag(Place.screen(s))
                }
            }
            // De samme sider som på nettet, i indbygget webvisning
            SwiftUI.Section("Terminal") {
                ForEach(WebPage.visible(owner: model.isOwner)) { p in Label(p.title, systemImage: p.symbol).tag(Place.web(p.id)) }
            }
        }
        .listStyle(.sidebar)
        .navigationSplitViewColumnWidth(min: 190, ideal: 215, max: 280)
    }

    /// Antal ting at gøre på skærmen. 0 viser intet mærke.
    private func count(_ s: Screen, _ todo: [TodoItem]) -> Int {
        todo.filter { item in
            switch item.kind {
            case .signal: s == .signals
            case .close: s == .accounts
            default: false
            }
        }.count
    }
}

// MARK: - Værktøjslinje

private struct MainToolbar: ToolbarContent {
    @ObservedObject var shell: Shell
    @ObservedObject var model: AppModel

    var body: some ToolbarContent {
        // MT5-status er kun for ejeren
        if model.isOwner {
            ToolbarItem(placement: .primaryAction) { Mt5Button(model: model) }
            if #available(macOS 26, *) { ToolbarSpacer(.fixed, placement: .primaryAction) }
        }
        // Kontovælgeren står kun her på Mac. Nyheder og websider handler ikke om én konto.
        if case .screen(let s) = shell.place ?? .screen(.overview), s != .news, let accounts = model.dashboard?.accounts.value, accounts.count > 1 {
            ToolbarItem(placement: .primaryAction) {
                Picker("Account", selection: Binding(get: { model.selectedAccount?.id ?? "" }, set: { model.selectedAccountId = $0 })) {
                    ForEach(accounts) { Text($0.name).tag($0.id) }
                }
                .pickerStyle(.menu)
                .help("Choose account")
            }
            if #available(macOS 26, *) { ToolbarSpacer(.fixed, placement: .primaryAction) }
        }
        ToolbarItem(placement: .primaryAction) {
            Button { shell.refresh() } label: { Label("Refresh", systemImage: "arrow.clockwise") }
                .help("Refresh (⌘R)")
                .disabled(model.loading)
        }
    }
}

/// Fælles ord og farver for MT5 i værktøjslinjen og menulinjen
struct Mt5State {
    let text: String
    let detail: String
    let symbol: String
    let color: Color

    @MainActor init(_ model: AppModel, now: Date) {
        if model.mt5CheckedAt == nil {
            (text, detail, symbol, color) = ("MT5 unknown", "Status has not been loaded yet.", "questionmark.circle", QS.mute)
        } else if let p = mt5Problem(model.mt5, now: now) {
            (text, detail, symbol, color) = (p.short, p.fix, "bolt.slash.fill", QS.down)
        } else if model.mt5?.algo == nil || model.mt5?.ea == nil {
            (text, detail, symbol, color) = ("MT5 is running, Algo unknown", "Check in MT5 that Algo Trading is green.", "bolt.badge.clock", QS.ochre)
        } else {
            (text, detail, symbol, color) = ("MT5 ready", "MT5 is running and Algo Trading is on.", "bolt.fill", QS.up)
        }
    }
}

private struct Mt5Button: View {
    @ObservedObject var model: AppModel
    @State private var open = false

    var body: some View {
        // Meldingens alder ændrer svaret, også når der ikke kommer nyt
        TimelineView(.periodic(from: .now, by: 15)) { t in
            let s = Mt5State(model, now: t.date)
            Button { open.toggle() } label: {
                HStack(spacing: 6) {
                    Image(systemName: s.symbol).foregroundStyle(s.color)
                    Text(s.text)
                }
                .padding(.horizontal, 4)
            }
            .help(s.detail)
            .popover(isPresented: $open, arrowEdge: .bottom) {
                VStack(alignment: .leading, spacing: 6) {
                    Label { Text(s.text) } icon: { Image(systemName: s.symbol).foregroundStyle(s.color) }.font(.headline)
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
    @EnvironmentObject private var model: AppModel

    func body(content: Content) -> some View {
        TimelineView(.periodic(from: .now, by: 10)) { t in content.navigationSubtitle(text(t.date)) }
    }

    private func text(_ now: Date) -> String {
        guard let at = model.lastUpdated else { return model.loading ? "Loading data" : "No data yet" }
        let signals = model.dashboard?.freshness.value.map { ", signals from \(Fmt.day($0.lastClosed))" } ?? ""
        return "Updated \(Fmt.age(at, now: now))\(signals)"
    }
}

/// Gamle eller fejlede tal må ikke kunne overses: et bånd øverst på alle sider, indtil det er løst
private struct DataWarning: ViewModifier {
    @EnvironmentObject private var shell: Shell
    @EnvironmentObject private var model: AppModel

    func body(content: Content) -> some View {
        VStack(spacing: 0) {
            TimelineView(.periodic(from: .now, by: 10)) { t in
                if let text = warning(t.date) {
                    HStack(spacing: 10) {
                        Image(systemName: "exclamationmark.triangle.fill").accessibilityHidden(true)
                        // Ikke fixedSize: så blev vinduets mindste højde regnet af teksten i en meget smal spalte, og alt skred op
                        Text(text).fontWeight(.semibold).lineLimit(3)
                        Spacer(minLength: 12)
                        Button("Try again") { shell.refresh() }
                            .buttonStyle(.plain).fontWeight(.semibold).underline().disabled(model.loading)
                    }
                    .foregroundStyle(.black)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(QS.ochre, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .padding(.horizontal, 20)
                    .padding(.vertical, 8)
                }
            }
            content
        }
    }

    private func warning(_ now: Date) -> String? {
        if let notice = model.notice { return notice }
        guard let at = model.lastUpdated, now.timeIntervalSince(at) > Todo.staleSeconds else { return nil }
        return "Old data. Last updated \(Fmt.stamp(at))."
    }
}

private struct SoftTopEdge: ViewModifier {
    func body(content: Content) -> some View {
        if #available(macOS 26, *) { content.scrollEdgeEffectStyle(.soft, for: .top) } else { content }
    }
}
