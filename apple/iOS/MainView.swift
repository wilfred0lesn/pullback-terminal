// Navigation: faneblade på iPhone og i smalle iPad-vinduer, sidebjælke på iPad.
// Linjerne er systemets egne uden baggrund, så iOS 26 og nyere giver dem glas af sig selv.
import SwiftUI
import UIKit

struct MainView: View {
    @EnvironmentObject private var shell: PhoneShell
    @Environment(\.horizontalSizeClass) private var width

    var body: some View {
        Group {
            // Store iPhones er også "regular" på tværs, men skal beholde fanebladene
            if UIDevice.current.userInterfaceIdiom == .pad, width == .regular { SidebarView() } else { TabsView() }
        }
        .environment(\.openScreen) { [shell] s in shell.go(.screen(s)) }
    }
}

// MARK: Faneblade

struct TabsView: View {
    private enum Tab: Hashable { case screen(Screen), more }
    private static let screens: [Screen] = [.overview, .signals, .accounts, .calculator]

    @EnvironmentObject private var shell: PhoneShell
    @EnvironmentObject private var model: AppModel
    @State private var tab: Tab = .screen(.overview)
    /// Siden i "Mere" huskes, når man skifter fane og tilbage
    @State private var more: [Place] = []

    var body: some View {
        let todo = Todo.items(model, now: Date())
        TabView(selection: $tab) {
            ForEach(Self.screens) { s in
                NavigationStack { PlaceView(place: .screen(s)) }
                    .tabItem { Label(s == .calculator ? "Calculator" : s.title, systemImage: s.symbol) }
                    .badge(Self.count(todo, s))
                    .tag(Tab.screen(s))
            }
            NavigationStack(path: $more) {
                MoreView().navigationDestination(for: Place.self) { PlaceView(place: $0) }
            }
            .tabItem { Label("More", systemImage: "ellipsis") }
            .tag(Tab.more)
        }
        .modifier(MinimizingTabBar())
        .onAppear { show(shell.place) }
        .onChange(of: shell.jumps) { _, _ in show(shell.place) }
        .onChange(of: tab) { _, _ in remember() }
        .onChange(of: more) { _, _ in remember() }
    }

    /// Kun det, der skal handles på nu
    private static func count(_ todo: [TodoItem], _ s: Screen) -> Int {
        todo.filter {
            switch $0.kind {
            case .signal: s == .signals
            case .close, .limit: s == .overview
            default: false
            }
        }.count
    }

    private func show(_ p: Place) {
        if case .screen(let s) = p, Self.screens.contains(s) {
            tab = .screen(s)
        } else {
            more = p == .more ? [] : [p]
            tab = .more
        }
    }

    /// Skallen skal vide, hvad der er fremme, så siden følger med, når et iPad-vindue skifter bredde
    private func remember() {
        switch tab {
        case .screen(let s): shell.place = .screen(s)
        case .more: shell.place = more.last ?? .more
        }
    }
}

/// iOS 26 og nyere: fanebladene trækker sig sammen, når man ruller ned. Ældre: den almindelige faste linje.
private struct MinimizingTabBar: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) { content.tabBarMinimizeBehavior(.onScrollDown) } else { content }
    }
}

// MARK: iPad

struct SidebarView: View {
    @EnvironmentObject private var shell: PhoneShell
    @EnvironmentObject private var model: AppModel

    private var shown: Place { shell.place == .more ? .screen(.overview) : shell.place }
    private var selection: Binding<Place?> {
        Binding { shown } set: { if let p = $0 { shell.place = p } }
    }

    var body: some View {
        NavigationSplitView {
            List(selection: selection) {
                ForEach(Screen.allCases) { s in Text(s.title).tag(Place.screen(s)) }
                SwiftUI.Section("Web pages") {
                    ForEach(WebPage.visible(owner: model.isOwner)) { p in Text(p.title).tag(Place.web(p.id)) }
                }
                SwiftUI.Section {
                    Text("Settings").tag(Place.settings)
                }
            }
            // Markeringen er tonen. Med ren bone bliver den hvide skrift ulæselig.
            .tint(QS.bone.opacity(0.18))
            .foregroundStyle(QS.bone)
            .scrollContentBackground(.hidden)
            .background(QS.bg)
            .navigationTitle("Pullback")
            .navigationSplitViewColumnWidth(min: 220, ideal: 260, max: 320)
        } detail: {
            NavigationStack { PlaceView(place: shown) }
        }
    }
}

// MARK: Indhold

struct PlaceView: View {
    let place: Place
    @EnvironmentObject private var shell: PhoneShell
    @EnvironmentObject private var model: AppModel

    /// Den valgte webside, hvis brugeren må se den
    private var page: WebPage? {
        guard case .web(let id) = place else { return nil }
        return WebPage.visible(owner: model.isOwner).first { $0.id == id }
    }

    var body: some View {
        switch place {
        case .screen(let s): NativePlace(screen: s)
        case .web:
            Group {
                if let page {
                    if shell.demo {
                        PageNote(title: "Not in the demo", text: "Web pages need a login on a real server.") { EmptyView() }
                    } else {
                        TerminalWebView(path: page.path)
                    }
                } else {
                    PageNote(title: "Owner only", text: "This page needs the owner's login.") { EmptyView() }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(QS.bg)
            .navigationTitle(page?.title ?? "Web page")
            .navigationBarTitleDisplayMode(.inline)
        case .settings: SettingsScreen()
        case .more: MoreView()
        }
    }
}

/// En fælles skærm med linjen over sig. Skærmen begynder selv med dommen, så den har ingen titel.
private struct NativePlace: View {
    let screen: Screen
    @EnvironmentObject private var shell: PhoneShell
    @EnvironmentObject private var model: AppModel
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.scenePhase) private var phase
    @State private var now = Date()
    @State private var showStatus = false

    /// Nyheder ligger under "More" og har systemets tilbageknap og titel
    private var pushed: Bool { screen == .news && width != .regular }

    var body: some View {
        let status = PhoneStatus.read(model, now: max(now, model.lastUpdated ?? now))
        ScreenView(screen: screen)
            .refreshable { await shell.refresh() }
            .safeAreaInset(edge: .top, spacing: 0) {
                Group {
                    if pushed {
                        AlarmLine(status: status, showStatus: $showStatus).padding(.horizontal, 20)
                            .popover(isPresented: $showStatus) { StatusDetail() }
                    } else {
                        HeaderLine(status: status, judged: [.overview, .signals].contains(screen) || (status.empty && screen == .accounts), showStatus: $showStatus)
                            // Linjen er 44 punkter høj for fingeren, men skriften må gerne stå tæt på Dynamic Island
                            .padding(.top, width == .compact && height == .regular ? -8 : 0)
                    }
                }
                .background(QS.bg)
            }
            .navigationTitle(screen.title)
            .navigationBarTitleDisplayMode(.inline)
            .modifier(Bar(pushed: pushed, wide: width == .regular, loading: model.loading) { Task { await shell.refresh() } })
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

/// iPhone: ingen navigationslinje. iPad: systemets, men uden titel, for den har knappen til sidebjælken.
private struct Bar: ViewModifier {
    let pushed: Bool
    let wide: Bool
    let loading: Bool
    let refresh: () -> Void

    func body(content: Content) -> some View {
        if wide {
            content.toolbar {
                ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1).accessibilityHidden(true) }
                // Med mus eller tastatur er der ingen, der trækker ned
                ToolbarItem(placement: .topBarTrailing) { Button("Refresh", action: refresh).disabled(loading) }
            }
        } else {
            content.toolbar(pushed ? .visible : .hidden, for: .navigationBar)
        }
    }
}
