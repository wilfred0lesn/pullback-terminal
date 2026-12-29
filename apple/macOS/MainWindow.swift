// Hovedvinduet er ét ark: skærmen, tegningshovedet nederst til højre og kommandolinjen til venstre for det. Der er ingen sidebjælke og ingen værktøjslinje.
import SwiftUI

struct MainWindow: View {
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model

    var body: some View {
        GeometryReader { g in
            // Arket går helt op bag vinduets knapper
            let full = CGSize(width: g.size.width, height: g.size.height + g.safeAreaInsets.top), sheet = SheetSize.fitting(full)
            Group {
                if model.phase == .loggedIn { Frame(size: full, base: sheet) } else {
                    RootLoginView().onAppear { shell.welcome = false; shell.help = false }
                }
            }
            .environment(\.sheet, sheet)
            .environment(\.framed, true)
            .frame(width: full.width, height: full.height)
            .overlay { SheetEdge() }
            .ignoresSafeArea()
        }
        .background(QS.bg.ignoresSafeArea())
        .foregroundStyle(QS.bone)
    }
}

/// Arkets kant følger vinduets egne hjørner. Den yderste halvdel af stregen falder uden for vinduet.
private struct SheetEdge: View {
    var body: some View { ConcentricRectangle(corners: .concentric, isUniform: true).stroke(QS.edge, lineWidth: 3).allowsHitTesting(false).accessibilityHidden(true) }
}

private struct Frame: View {
    let size: CGSize
    let base: SheetSize
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var kind = SheetKind.long
    /// Hvor tegningen står, og om velkomsten stadig ligger over den
    @State private var target: CGRect?
    @State private var covered = true

    var body: some View {
        let place = shell.shown
        TimelineView(.periodic(from: .now, by: 10)) { t in
            let notice = warning(t.date, place), sheet = sized(notice == nil), parts = parts(place, t.date)
            ZStack(alignment: .bottomTrailing) {
                VStack(spacing: 0) {
                    if let notice { Notice(text: notice) }
                    // Ny stak for hvert sted, så en åben aktie ikke følger med over på Signals
                    NavigationStack {
                        content(place).environment(\.sheetRoot, true)
                            .onPreferenceChange(SheetKindKey.self) { k in MainActor.assumeIsolated { if let k { kind = k; shell.kind = k } } }
                            .onPreferenceChange(DrawingFrame.self) { r in MainActor.assumeIsolated { target = r } }
                            .ignoresSafeArea()
                            .toolbarVisibility(.hidden, for: .windowToolbar)
                    }
                    .id(place)
                    .transition(.opacity)
                }
                .animation(still ? nil : .qs(0.2), value: place)
                // Under velkomsten må Tab og skærmlæseren ikke komme ned til arket
                .disabled(shell.welcome).accessibilityHidden(shell.welcome)
                HStack(spacing: 0) {
                    CommandBar(kind: kind)
                    if kind == .long { TitleBlock(kind: .long) }
                }
                .frame(height: kind == .drawing ? sheet.command : sheet.strip).padding(.trailing, kind == .drawing ? sheet.column + 1 : 0)
                    .opacity(shell.welcome ? 0 : 1).disabled(shell.welcome).accessibilityHidden(shell.welcome)
                if covered { WelcomeView(size: size, target: target) { covered = false } }
                if kind == .drawing || shell.welcome { TitleBlock(kind: .drawing).overlay(alignment: .topLeading) { Edge() }.overlay(alignment: .leading) { Edge(vertical: true) } }
                if shell.help { HelpSheet() }
            }
            .environment(\.sheet, sheet)
            .environment(\.sheetAge, age(place, t.date))
            .environment(\.sheetParts, parts)
            .environment(\.drawingWaits, covered)
            .environment(shell.chosen)
            // Knapperne, der åbner et signal eller en position
            .environment(\.openScreen) { shell.go(.screen($0)) }
        }
        .onChange(of: shell.welcome, initial: true) { was, on in
            // Første gang er de ens: velkomsten har aldrig været fremme. Ellers fjerner den sig selv, når pladen er landet.
            if on { covered = true } else if was == on { covered = false }
        }
        .task(id: model.dashboard?.freshness.value?.lastClosed) { await model.desk.loadChart(day: model.dashboard?.freshness.value?.lastClosed) }
    }

    @ViewBuilder private func content(_ p: Place) -> some View {
        switch p {
        case .screen(let s): ScreenView(screen: s)
        case .market: SignalsScreen()
        case .list: SheetList()
        }
    }

    private func sized(_ clear: Bool) -> SheetSize {
        var s = base
        // Vinduets tre knapper ligger øverst til venstre i arket
        s.lights = clear ? 84 : 0
        return s
    }

    private func parts(_ p: Place, _ now: Date) -> SheetParts {
        let todo = Todo.items(model, now: now)
        return SheetParts(all: p.tab.places.filter { $0.allowed(model.isOwner) }.map { .init(id: $0.id, title: $0 == .screen(.calculator) ? "Calculator" : $0.title, count: ($0 == .market ? .signals : $0.screen).map { Todo.count(todo, $0) } ?? 0) }, chosen: p.id) { id in
            Place(saved: id).map { shell.go($0) }
        }
    }

    // MARK: Friskhed

    private func age(_ p: Place, _ now: Date) -> String {
        guard let s = p.screen else { return p == .market ? "Loaded \(Fmt.age(model.desk.market.fetchedAt, now: now))" : "" }
        if s.usesAccount {
            guard let at = model.lastUpdated else { return model.loading ? "Loading data" : "No data yet" }
            return "Updated \(Fmt.age(at, now: now))" + (model.dashboard?.freshness.value.map { ", signals from \(Fmt.day($0.lastClosed))" } ?? "")
        }
        // De andre skærme har deres egne tal og deres egen alder
        let at = switch s {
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

    /// Gamle eller fejlede tal må ikke kunne overses på de ark, der handler om kontoen
    private func warning(_ now: Date, _ p: Place) -> String? {
        if let notice = model.notice { return notice }
        guard p == .market || p.screen?.usesAccount == true, let at = model.lastUpdated, now.timeIntervalSince(at) > Todo.staleSeconds else { return nil }
        return "Old data. Last updated \(Fmt.stamp(at))."
    }
}

/// Omvendt linje over hele arket, til det er løst
private struct Notice: View {
    let text: String
    @Environment(Shell.self) private var shell
    var body: some View {
        HStack(spacing: 16) {
            Text(text).qsText(13, .semibold).lineLimit(2)
            Spacer(minLength: 0)
            Button { shell.refresh() } label: { Text(shell.model.loading ? "Trying" : "Try again").qsText(13, .semibold).underline().frame(minHeight: 28) }.buttonStyle(PressStyle()).disabled(shell.model.loading)
        }
        .foregroundStyle(QS.bg)
        .padding(.leading, 84).padding(.trailing, 14)
        .frame(maxWidth: .infinity, minHeight: 36)
        .background { WindowDrag().background(QS.bone) }
        .accessibilityElement(children: .contain)
    }
}

// MARK: Listen over alle ark

private struct SheetList: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        LongSheet("Sheets", sentence: "Every sheet in the terminal") {
            Page { size in
                ForEach(SheetTab.visible(owner: shell.model.isOwner)) { t in
                    Area(t.rawValue, padded: false) {
                        ForEach(t.places.filter { $0 != .list && $0.allowed(shell.model.isOwner) }) { p in row(p.title, p.line, p.keys, wide: size.width > 640) { shell.go(p) } }
                        if t == .more {
                            row("Welcome", "The market as plates, and what to do today", nil, wide: size.width > 640) { shell.welcome = true }
                            row("Key", "What the strokes mean, and the shortcuts", "?", wide: size.width > 640) { shell.help = true }
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func row(_ title: String, _ line: String, _ keys: String?, wide: Bool, _ go: @escaping () -> Void) -> some View {
        VStack(spacing: 0) {
            PartsRow(pick: go) {
                HStack(spacing: 14) {
                    Text(title).qsText(13).foregroundStyle(QS.bone).frame(width: 130, alignment: .leading)
                    Text(line).qsText(13).foregroundStyle(QS.text).lineLimit(1)
                    Spacer(minLength: 0)
                    if let keys { KeyCap(keys) }
                }
                .padding(.horizontal, 14).frame(height: 30)
            }
            Hairline()
        }
    }
}

// MARK: Nøglen

private struct HelpSheet: View {
    @Environment(Shell.self) private var shell
    @AccessibilityFocusState private var here: Bool

    var body: some View {
        ZStack {
            QS.bg.opacity(0.8).contentShape(.rect).onTapGesture { shell.help = false }.accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 18) {
                HStack { Text("Key and shortcuts").qsText(22).accessibilityAddTraits(.isHeader).accessibilityFocused($here); Spacer(minLength: 30); Button("Close") { shell.help = false }.buttonStyle(EdgeStyle()).keyboardShortcut(.cancelAction) }
                HStack(alignment: .top, spacing: 36) {
                    StrokeKey()
                    VStack(alignment: .leading, spacing: 9) {
                        Text("Shortcuts").qsText(16).accessibilityAddTraits(.isHeader)
                        key("⌘K", "command line, also /"); key("↑ ↓", "next or previous pair"); key("⌘1–9", "open sheets"); key("⌘L", "all sheets")
                        key("⌘+ ⌘−", "fewer or more days"); key("⌘R", "load new numbers"); key("⌘,", "settings"); key("?", "this key")
                    }
                }
            }
            .padding(24).fixedSize()
            .background(QS.bg)
            .overlay { Rectangle().strokeBorder(QS.bone, lineWidth: 1.5) }
        }
        .accessibilityAddTraits(.isModal)
        .onAppear { here = true }
    }
    private func key(_ k: String, _ what: String) -> some View {
        HStack(spacing: 12) { KeyCap(k).frame(width: 66, alignment: .leading); Text(what).qsText(13).foregroundStyle(QS.text) }.accessibilityElement(children: .combine)
    }
}
