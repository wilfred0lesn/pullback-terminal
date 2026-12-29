// Menulinjen: dommen, et lille diagram, lysene og handlerne. Kun visning. Se apple/DESIGN.md.
import AppKit
import SwiftUI

/// Flyet fra app-ikonet som skabelon, så systemet farver det efter menulinjen.
/// Skal du gøre noget, står det over en streg: jorden er tæt på.
struct MenuLabel: View {
    let shell: Shell
    let model: AppModel
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        let (mark, text) = state
        Image(nsImage: mark)
            .accessibilityLabel(text)
            // Menulinjen findes altid, også når vinduet er lukket. Derfor hentes åbneren her.
            .onAppear { shell.openMain = { openWindow(id: Shell.mainWindowID) } }
    }

    private var state: (NSImage, String) {
        let quiet = (MenuMark.quiet, "Pullback Terminal")
        guard model.phase == .loggedIn else { return quiet }
        guard let v = Verdict.now(model, now: model.now) else { return quiet }
        if v.urgent { return (MenuMark.action, "Pullback Terminal, action needed: \(v.word)") }
        return v.word == "Buy" || v.word == "Sell" ? (MenuMark.action, "Pullback Terminal, new signal: \(v.word)") : quiet
    }
}

@MainActor private enum MenuMark {
    static let quiet = draw(action: false), action = draw(action: true)

    private static func draw(action: Bool) -> NSImage {
        let image = NSImage(size: NSSize(width: 22, height: 16), flipped: true) { r in
            guard let c = NSGraphicsContext.current?.cgContext else { return false }
            c.setFillColor(.black)
            // Målt på omridset selv, så flyet fylder det samme, hvis formen ændres
            let size = (action ? 17 : 20) / (AircraftMark.nose + AircraftMark.tail)
            let middle = (AircraftMark.nose - AircraftMark.tail) / 2 * size
            c.addPath(AircraftMark.path(at: CGPoint(x: r.midX - middle, y: action ? 5.5 : 8), size: size, angle: .degrees(-23)).cgPath)
            c.fillPath()
            if action { c.fill(CGRect(x: 1, y: 14, width: 20, height: 1.5)) }
            return true
        }
        image.isTemplate = true
        return image
    }
}

struct MenuPanel: View {
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model
    @State private var visible = true

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Uret afgør alder og dom. Det står stille, når panelet er lukket.
            TimelineView(.animation(minimumInterval: 5, paused: !visible)) { t in content(t.date) }
            PanelMenu()
        }
        .task(id: visible) { if visible { await model.desk.loadChart(day: model.dashboard?.freshness.value?.lastClosed) } }
        .fixedSize(horizontal: false, vertical: true)
        .frame(width: 340)
        .foregroundStyle(QS.bone)
        .background(QS.bg)
        .background(WindowVisibility { on in
            visible = on
            if on { shell.refreshIfStale() }
        })
    }

    @ViewBuilder private func content(_ now: Date) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if model.phase != .loggedIn {
                verdict(Verdict(word: "Check", sentence: "You are not logged in. Open the terminal to log in."), now)
            } else if let d = model.dashboard, let v = Verdict.now(model, now: now) {
                let old = model.lastUpdated.map { now.timeIntervalSince($0) > Todo.staleSeconds } ?? true
                verdict(v, now)
                if let a = model.selectedAccount {
                    let subject = ChartSubject.all(d, account: a).first ?? .pair("EURUSD")
                    if let snap = model.desk.market.value ?? nil, let chart = TradeChart(subject, in: snap) {
                        Text(subject.sym).qsMono(11, .semibold).foregroundStyle(QS.dim).padding(.top, 12)
                        TradeChartView(chart: chart, compact: true, old: old, at: .constant(nil)).frame(height: 140).id(subject.id).padding(.top, 6)
                    }
                    if a.limits.value == nil { Missing("Loss room", a.limits).padding(.top, 14) }
                } else if d.accounts.value == nil { Missing("Account", d.accounts).padding(.top, 14) }
                Group {
                    if let s = d.session.value {
                        RunwayLights(session: s, compact: true)
                    } else { Missing("Next close", d.session) }
                }
                .padding(.top, 10)
                trades(d).padding(.top, 14)
            } else {
                verdict(Verdict(word: model.loading ? "Wait" : "Check", sentence: model.loading ? "Loading numbers from the server." : model.notice ?? "No numbers have been loaded yet.", urgent: !model.loading), now)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 18)
        .padding(.bottom, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func verdict(_ v: Verdict, _ now: Date) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            VerdictWord(verdict: v, size: 58)
            Text(v.sentence).qsText(13, .medium).fixedSize(horizontal: false, vertical: true)
            ForEach(v.more.filter(\.needsYou).prefix(3)) { i in
                Text("\(i.title).").qsText(13, .medium).foregroundStyle(QS.amber).fixedSize(horizontal: false, vertical: true).help(i.detail)
            }
            // En fejlet hentning skal kunne ses, også før tallene bliver for gamle
            if let n = model.notice, model.dashboard != nil, n != v.sentence {
                Text(n).qsText(13, .medium).foregroundStyle(QS.amber).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    // MARK: Handler

    private struct Held: Identifiable { let account: DashboardAccount; let position: PositionItem; var id: String { account.id + position.id } }

    @ViewBuilder private func trades(_ d: Dashboard) -> some View {
        if let accounts = d.accounts.value {
            let held = accounts.flatMap { a in (a.positions.value ?? []).map { Held(account: a, position: $0) } }
            VStack(alignment: .leading, spacing: 7) {
                ForEach(accounts.filter { $0.positions.isError }) { Missing(accounts.count > 1 ? $0.name : "Open trades", $0.positions) }
                ForEach(held.prefix(6)) { trade($0, many: accounts.count > 1) }
                if held.count > 6 { Text("And \(held.count - 6) more in the terminal").qsText(11, .medium).foregroundStyle(QS.dim) }
            }
        }
    }

    private func trade(_ h: Held, many: Bool) -> some View {
        let p = h.position
        return Button {
            model.selectedAccountId = h.account.id
            shell.place = .overview
            shell.showMain()
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Text(p.sym).qsVoice(14).fixedSize()
                Text("\(p.side >= 0 ? "Bought" : "Sold") \(Fmt.lots(p.lots))").qsText(12, .medium).foregroundStyle(QS.side(p.side)).fixedSize()
                if many { Text(h.account.name).qsText(12, .medium).foregroundStyle(QS.dim).lineLimit(1) }
                Spacer(minLength: 4)
                Text(p.pnlUsd.map { QS.money($0, plus: true) } ?? "No price now").qsText(14, .semibold).foregroundStyle(p.pnlUsd == nil ? QS.dim : QS.bone).fixedSize()
            }
        }
        .buttonStyle(PressStyle())
        .help(ServerText.english(p.why))
    }
}

/// Almindelige menupunkter med genveje, som i enhver anden menu
private struct PanelMenu: View {
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model

    var body: some View {
        let loggedIn = model.phase == .loggedIn
        VStack(spacing: 0) {
            Hairline().padding(.horizontal, 12).padding(.bottom, 5)
            Button { shell.showMain() } label: { MenuRow(loggedIn ? "Open terminal" : "Log in", "↩") }.keyboardShortcut(.defaultAction)
            if loggedIn {
                Button { Task { await model.refresh() } } label: { MenuRow("Refresh", "⌘R") }.keyboardShortcut("r").disabled(model.loading)
            }
            SettingsLink { MenuRow("Settings…", "⌘,") }.keyboardShortcut(",")
            Button { NSApp.terminate(nil) } label: { MenuRow("Quit Pullback Terminal", "⌘Q") }.keyboardShortcut("q")
        }
        .buttonStyle(MenuRowStyle())
        .padding(.horizontal, 6)
        .padding(.bottom, 6)
    }
}

private struct MenuRow: View {
    let title, keys: String
    init(_ title: String, _ keys: String) { self.title = title; self.keys = keys }
    var body: some View {
        HStack {
            Text(title)
            Spacer()
            Text(keys).foregroundStyle(QS.dim).accessibilityHidden(true)
        }
        .font(.system(size: 13))
    }
}

private struct MenuRowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { Row(label: configuration.label, pressed: configuration.isPressed) }

    private struct Row<Label: View>: View {
        let label: Label
        let pressed: Bool
        @State private var over = false
        @Environment(\.isFocused) private var focused
        @Environment(\.isEnabled) private var enabled
        var body: some View {
            label
                .padding(.horizontal, 12)
                .frame(maxWidth: .infinity, minHeight: 24)
                .background(QS.bone.opacity(!enabled ? 0 : pressed ? 0.24 : over || focused ? 0.15 : 0), in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                .opacity(enabled ? 1 : 0.45)
                .contentShape(Rectangle())
                .onHover { over = $0 }
        }
    }
}
