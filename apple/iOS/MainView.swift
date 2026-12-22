// Navigation: fem faneblade på iPhone og i smalle iPad-vinduer, grupperet sidebjælke på iPad.
// Linjerne er systemets egne uden baggrund, så de får glas af sig selv.
import SwiftUI
import UIKit

struct MainView: View {
    @Environment(PhoneShell.self) private var shell
    @Environment(\.horizontalSizeClass) private var width

    var body: some View {
        Group {
            // Store iPhones er også "regular" på tværs, men skal beholde fanebladene
            if UIDevice.current.userInterfaceIdiom == .pad, width == .regular { SidebarView() } else { TabsView() }
        }
        .environment(\.openScreen) { [shell] s in shell.go(s) }
    }
}

// MARK: Faneblade

struct TabsView: View {
    @Environment(PhoneShell.self) private var shell
    @Environment(AppModel.self) private var model
    @State private var tab = Hub.overview
    /// Den valgte skærm i hvert faneblad huskes, når man skifter frem og tilbage
    @State private var chosen: [Hub: Screen] = [:]
    @State private var settings = false

    var body: some View {
        let todo = Todo.items(model, now: model.now)
        TabView(selection: $tab) {
            ForEach(Hub.allCases) { h in
                SwiftUI.Tab(h.title, systemImage: h.symbol, value: h) {
                    HubView(hub: h, screen: Binding { screen(h) } set: { chosen[h] = $0 }, settings: Binding { settings && tab == h } set: { settings = $0 })
                }
                .badge(Self.count(todo, h))
            }
        }
        .tabViewBottomAccessory { StatusStrip() }
        .tabBarMinimizeBehavior(.onScrollDown)
        // Linjen laver sine punkter efter denne runde
        .task(id: Hub.allCases.map { Self.count(todo, $0) }) {
            TabBadges.paint()
            try? await Task.sleep(for: .milliseconds(50))
            TabBadges.paint()
        }
        .onAppear { show(shell.place) }
        .onChange(of: shell.jumps) { _, _ in show(shell.place) }
        .onChange(of: tab) { _, _ in settings = false; remember() }
        .onChange(of: chosen) { _, _ in remember() }
        .onChange(of: settings) { _, _ in remember() }
    }

    private static func count(_ todo: [TodoItem], _ h: Hub) -> Int { h.screens.reduce(0) { $0 + Todo.count(todo, $1) } }

    /// Den valgte skærm, eller fanebladets første, som brugeren må se
    private func screen(_ h: Hub) -> Screen {
        let all = Screen.visible(h.screens, owner: model.isOwner)
        return chosen[h].flatMap { all.contains($0) ? $0 : nil } ?? all.first ?? .overview
    }

    private func show(_ s: Screen) {
        guard let h = Hub.containing(s) else { settings = true; return }
        settings = false
        chosen[h] = s
        tab = h
    }

    /// Skallen skal vide, hvad der er fremme, så siden følger med, når et iPad-vindue skifter bredde
    private func remember() { shell.place = settings ? .settings : screen(tab) }
}

/// Ét faneblad. Har det flere skærme, vælges de med knapperne midt i systemets linje, så der aldrig er to menuer oven på hinanden.
private struct HubView: View {
    let hub: Hub
    @Binding var screen: Screen
    @Binding var settings: Bool
    @Environment(AppModel.self) private var model

    var body: some View {
        let all = Screen.visible(hub.screens, owner: model.isOwner), many = hub.screens.count > 1
        NavigationStack {
            // Ny stak ville miste fanebladets plads; kun skærmen skiftes
            PlaceView(screen: screen, strip: true, bar: many, settings: $settings)
                .id(screen)
                .toolbar(many ? .visible : .hidden, for: .navigationBar)
                .toolbar {
                    if many {
                        ToolbarItem(placement: .principal) {
                            Picker("Screen", selection: $screen) { ForEach(all) { Text($0.short).tag($0) } }.pickerStyle(.segmented).fixedSize()
                        }
                        ToolbarItem(placement: .topBarTrailing) { Button("Settings", systemImage: Screen.settings.symbol) { settings = true }.tint(QS.bone) }
                    }
                }
                .navigationDestination(isPresented: $settings) { SettingsScreen().toolbar(.visible, for: .navigationBar) }
        }
    }
}

// MARK: iPad

struct SidebarView: View {
    @Environment(PhoneShell.self) private var shell
    @Environment(AppModel.self) private var model

    private var shown: Screen { shell.place.ownerOnly && !model.isOwner ? .overview : shell.place }
    private var selection: Binding<Screen?> { Binding { shown } set: { if let p = $0 { shell.place = p } } }

    var body: some View {
        let todo = Todo.items(model, now: model.now)
        NavigationSplitView {
            List(selection: selection) {
                ForEach(ScreenGroup.allCases) { g in
                    SwiftUI.Section {
                        ForEach(Screen.visible(g.screens, owner: model.isOwner)) { s in SidebarRow(screen: s, count: Todo.count(todo, s), on: s == shown).tag(s) }
                    } header: { Text(g.rawValue).qsLabel(10).foregroundStyle(QS.dim) }
                }
            }
            // Markeringen er tonen
            .tint(QS.raised)
            .safeAreaInset(edge: .top, spacing: 0) { BrandHeader().padding(.horizontal, 20).padding(.vertical, 8) }
            .toolbar(removing: .title)
            .navigationSplitViewColumnWidth(min: 220, ideal: 260, max: 320)
        } detail: {
            NavigationStack { PlaceView(screen: shown, bar: true) }.id(shown)
        }
    }
}

// MARK: Indhold

/// En skærm med kontolinjen eller alarmen over sig
struct PlaceView: View {
    let screen: Screen
    /// StatusStrip står under siden
    var strip = false
    /// Systemets linje er fremme
    var bar = false
    var settings: Binding<Bool>?
    @Environment(PhoneShell.self) private var shell
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.scenePhase) private var phase
    @State private var now = Date()
    @State private var showStatus = false

    var body: some View {
        if screen == .settings { SettingsScreen() } else { page }
    }

    private var page: some View {
        let status = PhoneStatus.read(model, now: max(now, model.lastUpdated ?? now))
        return ScreenView(screen: screen)
            .refreshable { await shell.refresh() }
            .safeAreaBar(edge: .top, spacing: 0) {
                // Skærme uden konto har deres egne tal og siger selv, når noget mangler
                if screen.usesAccount {
                    HeaderLine(status: status, judged: [.overview, .signals].contains(screen) || (status.empty && screen == .accounts), showsTime: !strip, showStatus: $showStatus, settings: bar ? nil : settings)
                        // Linjen er 44 punkter høj for fingeren, men skriften må gerne stå tæt på Dynamic Island
                        .padding(.top, !bar && width == .compact && height == .regular ? -8 : 0)
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if width == .regular, !strip {
                    // Med mus eller tastatur er der ingen, der trækker ned
                    ToolbarItem(placement: .topBarTrailing) { Button("Refresh", systemImage: "arrow.clockwise") { Task { await shell.refresh() } }.disabled(model.loading) }
                }
            }
            .task(id: phase) {
                // Uret går kun, mens appen er fremme
                now = Date()
                while phase == .active, !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(10))
                    now = Date()
                }
            }
            // Et åbent ark ligger over dækket i appskifteren
            .onChange(of: phase) { _, new in if new == .background { showStatus = false } }
    }
}

/// Tallet på et faneblad er systemets røde. SwiftUI overser UITabBarItem.appearance(), så farven sættes på selve linjens punkter.
@MainActor enum TabBadges {
    static func paint() {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for w in scene.windows { bar(in: w)?.items?.forEach(style) }
        }
    }
    /// Lys flade med sort tal. Systemets hvide tal ville forsvinde.
    static func style(_ i: UITabBarItem) {
        i.badgeColor = UIColor(QS.bone)
        for s in [UIControl.State.normal, .selected] { i.setBadgeTextAttributes([.foregroundColor: UIColor(QS.bg), .font: UIFont.monospacedDigitSystemFont(ofSize: 12, weight: .bold)], for: s) }
    }
    private static func bar(in v: UIView) -> UITabBar? {
        if let b = v as? UITabBar { return b }
        for s in v.subviews { if let b = bar(in: s) { return b } }
        return nil
    }
}
