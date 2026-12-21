// Menulinjen: det første du skal gøre, næste lukning, MT5 og åbne positioner. Kun visning.
import SwiftUI

/// Ikonet er et SF-symbol, så systemet tegner det som skabelon i menulinjens farve
struct MenuLabel: View {
    @ObservedObject var shell: Shell
    @ObservedObject var model: AppModel
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        let (symbol, text) = state
        Image(systemName: symbol)
            .accessibilityLabel(text)
            // Menulinjen findes altid, også når vinduet er lukket. Derfor hentes åbneren her.
            .onAppear { shell.openMain = { openWindow(id: Shell.mainWindowID) } }
    }

    private var state: (String, String) {
        let quiet = ("chart.xyaxis.line", "Pullback Terminal")
        guard model.phase == .loggedIn else { return quiet }
        switch Todo.items(model, now: Date()).first?.kind {
        case .close, .mt5: return ("exclamationmark.triangle.fill", "Pullback Terminal, action needed")
        case .signal: return ("bell.badge.fill", "Pullback Terminal, new signal")
        case .unknown: return ("questionmark.circle", "Pullback Terminal, data missing")
        case .soon, .skip, nil: return quiet
        }
    }
}

/// Små fliser på sort: én ting pr. flise, det vigtigste øverst og størst
struct MenuPanel: View {
    @EnvironmentObject private var shell: Shell
    @EnvironmentObject private var model: AppModel
    @State private var visible = true

    var body: some View {
        // Uret driver nedtælling, alder og hvad der er vigtigst. Det står stille, når panelet er lukket.
        TimelineView(.animation(minimumInterval: 5, paused: !visible)) { t in
            VStack(spacing: 8) {
                if model.phase == .loggedIn { content(t.date) } else {
                    hero(.init(id: "login", kind: .skip, title: "You are not logged in", detail: "Log in to see signals and positions."), symbol: "person.crop.circle", color: QS.slate)
                }
                footer(t.date)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .padding(10)
        .frame(width: 340)
        .background(QS.bg)
        .background(WindowVisibility { on in
            visible = on
            if on { shell.refreshIfStale() }
        })
    }

    // MARK: Fliser

    @ViewBuilder private func content(_ now: Date) -> some View {
        let todo = Todo.items(model, now: now)
        // Gamle tal skal ses før det, de siger
        if let notice = model.notice, model.dashboard != nil {
            PanelTile {
                Label(notice, systemImage: "exclamationmark.triangle.fill").font(.callout).foregroundStyle(QS.ochre).fixedSize(horizontal: false, vertical: true)
            }
        }
        if let first = todo.first {
            hero(first)
            ForEach(todo.dropFirst().prefix(2)) { small($0) }
            if todo.count > 3 { Text("And \(todo.count - 3) more in the terminal").font(.caption).foregroundStyle(QS.mute) }
        } else if model.dashboard != nil {
            hero(.init(id: "ok", kind: .skip, title: "Nothing to do now", detail: "No new signals and no positions to close."), symbol: "checkmark", color: QS.up)
        } else {
            hero(.init(id: "none", kind: .unknown, title: model.loading ? "Loading data" : "No data yet", detail: model.notice ?? ""))
        }
        HStack(spacing: 8) {
            countdown(now)
            if model.isOwner { mt5(now) }
        }
        .fixedSize(horizontal: false, vertical: true)
        room
        positions
    }

    /// Den ene ting. Hele flisen kan trykkes på og åbner den rigtige skærm.
    private func hero(_ item: TodoItem, symbol: String? = nil, color: Color? = nil) -> some View {
        let tint = color ?? item.color
        return Button { open(item.screen) } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: symbol ?? item.symbol).font(.system(size: 19, weight: .semibold)).foregroundStyle(tint)
                    .frame(width: 38, height: 38)
                    .background(tint.opacity(0.16), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.title).font(.system(size: 19, weight: .bold)).foregroundStyle(QS.ink).fixedSize(horizontal: false, vertical: true)
                    if !item.detail.isEmpty { Text(item.detail).font(.callout).foregroundStyle(QS.text).lineLimit(5).fixedSize(horizontal: false, vertical: true) }
                }
                Spacer(minLength: 0)
            }
        }
        .buttonStyle(PanelTileButton(vertical: 14))
    }

    private func small(_ item: TodoItem) -> some View {
        Button { open(item.screen) } label: {
            HStack(spacing: 10) {
                Image(systemName: item.symbol).font(.body.weight(.semibold)).foregroundStyle(item.color).frame(width: 18).accessibilityHidden(true)
                Text(item.title).fontWeight(.medium).foregroundStyle(QS.ink).lineLimit(1)
                Spacer(minLength: 0)
            }
        }
        .buttonStyle(PanelTileButton(vertical: 9))
        .help(item.detail)
    }

    @ViewBuilder private func countdown(_ now: Date) -> some View {
        if let s = model.dashboard?.session {
            // Samme regel som på Overview: kun fyld, når markedet er åbent og close er inden for et døgn
            let left = s.value.flatMap { $0.marketOpen ? $0.nextClose.date.timeIntervalSince(now) : nil }
            PanelTile(texture: .grain, share: left.flatMap { $0 > 0 && $0 <= 86_400 ? 1 - $0 / 86_400 : nil }, color: s.value?.phase == "open" ? QS.text : QS.ochre) {
                if let v = s.value {
                    fact(Fmt.countdown(to: v.nextClose.date, now: now), "To close at \(Fmt.clock(v.nextClose.date))")
                } else { Text(s.text ?? "Close is unknown").font(.callout).foregroundStyle(QS.ochre) }
            }
        }
    }

    private func mt5(_ now: Date) -> some View {
        let m = Mt5State(model, now: now)
        return PanelTile {
            HStack(spacing: 9) {
                Image(systemName: m.symbol).font(.title3).foregroundStyle(m.color).frame(width: 20).accessibilityHidden(true)
                Text(m.text).font(.callout.weight(.semibold)).foregroundStyle(QS.ink).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            }
        }
        .help(m.detail)
    }

    /// Tabsplads for den valgte konto. Tallene er serverens. Det dæmpede stykke er det, de åbne stop kan tage.
    @ViewBuilder private var room: some View {
        if let a = model.selectedAccount {
            if let l = a.limits.value {
                HStack(spacing: 8) {
                    fact(QS.money(l.dailyLossRoomUsd), "Loss room today")
                        .padding(.horizontal, 14)
                        .padding(.vertical, 11)
                        .frame(maxWidth: .infinity, minHeight: 84, maxHeight: .infinity, alignment: .topLeading)
                        .modifier(PanelTexture(texture: .liquid, share: l.dailyLossLimitUsd > 0 ? l.dailyLossRoomUsd / l.dailyLossLimitUsd : nil,
                                               color: l.dailyLossRoomUsd <= 0 || l.dailyLossRoomAtStopsUsd <= 0 ? QS.down : QS.calm))
                        .modifier(PanelSurface(lit: 0))
                        .help("\(a.name): \(Fmt.usd(l.dailyLossRoomAtStopsUsd, digits: 0)) left today if every stop is hit")
                    let full = a.buffer.value.map { $0.acctSize - l.maxLossFloorUsd } ?? 0
                    PanelTile(texture: .bands, share: full > 0 ? l.maxLossRoomUsd / full : nil, color: l.maxLossRoomAtStopsUsd <= 0 ? QS.down : QS.haze, alignment: .topLeading) { fact(QS.money(l.maxLossRoomUsd), "To max loss") }
                        .frame(width: 124)
                        .help("\(a.name): \(Fmt.usd(l.maxLossRoomAtStopsUsd, digits: 0)) to max loss if every stop is hit")
                }
                .fixedSize(horizontal: false, vertical: true)
            } else if let m = a.limits.text { PanelTile { note(m) } }
        }
    }

    private struct Held: Identifiable { let account: DashboardAccount; let position: PositionItem; var id: String { account.id + position.id } }

    @ViewBuilder private var positions: some View {
        if let accounts = model.dashboard?.accounts.value {
            let held = accounts.flatMap { a in (a.positions.value ?? []).map { Held(account: a, position: $0) } }
            let failed = accounts.filter { $0.positions.isError }
            PanelTile(padding: held.isEmpty ? 14 : 6, vertical: held.isEmpty ? 11 : 6) {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(failed) { note("\($0.name): \($0.positions.text ?? "Positions cannot be shown")") }
                    if held.isEmpty, failed.isEmpty { note("No open positions") }
                    ForEach(held.prefix(6)) { position($0, many: accounts.count > 1) }
                    if held.count > 6 { note("And \(held.count - 6) more").padding(8) }
                }
            }
        }
    }

    private func position(_ h: Held, many: Bool) -> some View {
        Button { open(.accounts, account: h.account.id) } label: {
            HStack(spacing: 8) {
                Image(systemName: h.position.side >= 0 ? "arrow.up" : "arrow.down").font(.caption.bold()).foregroundStyle(QS.side(h.position.side)).frame(width: 14)
                    .accessibilityLabel(h.position.side >= 0 ? "Bought" : "Sold")
                Text(h.position.sym).fontWeight(.semibold).foregroundStyle(QS.ink)
                Text(many ? h.account.name : "\(Fmt.lots(h.position.lots)) lot").font(.callout).foregroundStyle(QS.mute).lineLimit(1)
                Spacer(minLength: 8)
                Text(h.position.pnlUsd.map { Fmt.signedUsd($0) } ?? "No price").fontWeight(.semibold).monospacedDigit()
                    .foregroundStyle(h.position.pnlUsd.map(QS.pnl) ?? QS.mute)
            }
        }
        .buttonStyle(PanelRowButton())
    }

    private func fact(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(value).font(.system(size: 18, weight: .bold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8).textureProtected(QS.ink)
            Text(label).font(.system(size: 11)).textureProtected(QS.text)
        }
        .accessibilityElement(children: .combine)
    }

    private func note(_ s: String) -> some View { Text(s).font(.callout).foregroundStyle(QS.mute).fixedSize(horizontal: false, vertical: true) }

    // MARK: Bund

    private func footer(_ now: Date) -> some View {
        HStack(spacing: 8) {
            Button(model.phase == .loggedIn ? "Open terminal" : "Log in") { shell.showMain() }
                .buttonStyle(PanelCapsule(prominent: true))
                .keyboardShortcut(.defaultAction)
            if let at = model.lastUpdated {
                let old = now.timeIntervalSince(at) > Todo.staleSeconds
                Text(old ? "Old data" : Fmt.age(at, now: now)).font(.caption).foregroundStyle(old ? QS.ochre : QS.mute).lineLimit(1)
                    .help("Updated \(Fmt.stamp(at))")
            }
            Spacer(minLength: 0)
            if model.phase == .loggedIn {
                Button { Task { await model.refresh() } } label: { Label("Refresh", systemImage: "arrow.clockwise") }
                    .keyboardShortcut("r").disabled(model.loading).help("Refresh (⌘R)")
            }
            SettingsLink { Label("Settings", systemImage: "gearshape.fill") }.help("Settings (⌘,)")
            Button { NSApp.terminate(nil) } label: { Label("Quit", systemImage: "power") }.keyboardShortcut("q").help("Quit (⌘Q)")
        }
        .buttonStyle(PanelCapsule())
        .labelStyle(.iconOnly)
        .padding(.top, 2)
    }

    private func open(_ screen: Screen?, account: String? = nil) {
        if let account { model.selectedAccountId = account }
        if let screen { shell.place = .screen(screen) }
        shell.showMain()
    }
}

// MARK: - Byggeklodser

/// Samme flade som Tile på skærmene, men lavere og med mindre hjørner, så den passer i et lille panel
private struct PanelTile<Content: View>: View {
    var texture = FillTexture.grain
    /// nil = intet fyld
    var share: Double?
    var color = QS.text
    var padding: CGFloat = 14
    var vertical: CGFloat = 11
    var alignment = Alignment.leading
    @ViewBuilder var content: Content

    var body: some View {
        content
            .padding(.horizontal, padding)
            .padding(.vertical, vertical)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: alignment)
            .modifier(PanelTexture(texture: texture, share: share, color: color))
            .modifier(PanelSurface(lit: 0))
    }
}

/// Teksturen bag teksten. Den står stille i panelet og holder sig mørk under tekst med .textureProtected.
private struct PanelTexture: ViewModifier {
    let texture: FillTexture
    let share: Double?
    let color: Color
    func body(content: Content) -> some View {
        content.backgroundPreferenceValue(ProtectedTextKey.self) { items in
            if let share, share.isFinite {
                GeometryReader { g in
                    TextureFill(texture: texture, fill: min(1, max(0, share)), tint: color, settles: false, protected: items.map { (g[$0.bounds], $0.color) })
                }
            }
        }
    }
}

private struct PanelSurface: ViewModifier {
    let lit: Double
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        content
            .background(Color.white.opacity(lit))
            .background(QS.tile)
            .clipShape(shape)
            .overlay(shape.strokeBorder(QS.edge))
            .contentShape(shape)
    }
}

/// En hel flise som knap: lysere under musen og ved tryk, ring ved tastaturfokus
private struct PanelTileButton: ButtonStyle {
    var vertical: CGFloat = 11
    func makeBody(configuration: Configuration) -> some View {
        Hover { over, focused in
            configuration.label
                .padding(.horizontal, 14).padding(.vertical, vertical)
                .frame(maxWidth: .infinity, alignment: .leading)
                .modifier(PanelSurface(lit: configuration.isPressed ? 0.10 : over ? 0.05 : 0))
                .overlay { if focused { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(QS.slate, lineWidth: 2) } }
        }
    }
}

/// Række inde i en flise
private struct PanelRowButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        Hover { over, focused in
            configuration.label
                .padding(.horizontal, 8).padding(.vertical, 6)
                .background(.white.opacity(configuration.isPressed ? 0.14 : over || focused ? 0.08 : 0), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                .contentShape(Rectangle())
        }
    }
}

/// Rund ikonknap eller pille i bunden
private struct PanelCapsule: ButtonStyle {
    var prominent = false
    func makeBody(configuration: Configuration) -> some View {
        Hover { over, focused in
            configuration.label
                .font(.callout.weight(.semibold))
                .foregroundStyle(prominent ? Color.black : QS.ink)
                .padding(.horizontal, prominent ? 14 : 0)
                .frame(minWidth: 30, minHeight: 30)
                .background(prominent ? QS.ink.opacity(configuration.isPressed ? 0.7 : over ? 1 : 0.92) : Color.white.opacity(configuration.isPressed ? 0.24 : over ? 0.17 : 0.10), in: Capsule())
                .overlay { if focused { Capsule().strokeBorder(QS.slate, lineWidth: 2) } }
                .contentShape(Capsule())
        }
    }
}

private struct Hover<Content: View>: View {
    @ViewBuilder let content: (_ over: Bool, _ focused: Bool) -> Content
    @State private var over = false
    @Environment(\.isFocused) private var focused
    @Environment(\.isEnabled) private var enabled
    var body: some View { content(over && enabled, focused).opacity(enabled ? 1 : 0.45).onHover { over = $0 } }
}
