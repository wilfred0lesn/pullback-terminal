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
            // Appens mærke i små mål: entry, det skraverede felt og målepilen. Fyldt felt = der er noget at gøre.
            c.fill([CGRect(x: 4, y: 1, width: 14, height: 2), CGRect(x: 4, y: 3, width: 1, height: 12), CGRect(x: 12, y: 3, width: 1, height: 12), CGRect(x: 4, y: 14, width: 9, height: 1),
                    CGRect(x: 16, y: 5, width: 1, height: 9)])
            for (tip, back) in [(4.0, 7.0), (15.0, 12.0)] {
                c.addLines(between: [CGPoint(x: 16.5, y: tip), CGPoint(x: 18.5, y: back), CGPoint(x: 14.5, y: back)])
                c.closePath()
            }
            c.fillPath()
            c.clip(to: CGRect(x: 5, y: 3, width: 7, height: 11))
            if action { c.fill(CGRect(x: 5, y: 3, width: 7, height: 11)) } else {
                for x in stride(from: -5.0, through: 12, by: 3.5) { c.move(to: CGPoint(x: x, y: 14)); c.addLine(to: CGPoint(x: x + 11, y: 3)) }
                c.setLineWidth(0.9)
                c.strokePath()
            }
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
                    let subject = ChartSubject.of(Chosen.first(d, account: a), d, account: a)
                    if let snap = model.desk.market.value ?? nil, let chart = TradeChart(subject, in: snap) {
                        Text(subject.sym).qsLabel().foregroundStyle(QS.dim).padding(.top, 12)
                        TradeChartView(chart: chart, compact: true, old: old, at: .constant(nil)).frame(height: 140).id(subject.id).padding(.top, 6)
                        // I så lille et diagram ville ordene ligge oven på kurserne
                        if subject.bare { Text("No stop on this trade").qsText(13, .semibold).foregroundStyle(QS.alarm).padding(.top, 4) }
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
            VerdictWord(verdict: v, size: 28)
            Text(v.sentence).qsText(13, .medium).fixedSize(horizontal: false, vertical: true)
            ForEach(v.more.filter(\.needsYou).prefix(3)) { i in
                Text("\(i.title).").qsText(13, .medium).foregroundStyle(i.alarm ? QS.alarm : QS.bone).fixedSize(horizontal: false, vertical: true).help(i.detail)
            }
            // En fejlet hentning skal kunne ses, også før tallene bliver for gamle
            if let n = model.notice, model.dashboard != nil, n != v.sentence {
                Text(n).qsText(13, .medium).foregroundStyle(QS.bone).fixedSize(horizontal: false, vertical: true)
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
                if held.count > 6 { Text("And \(held.count - 6) more in the terminal").qsText(12).foregroundStyle(QS.dim) }
            }
        }
    }

    private func trade(_ h: Held, many: Bool) -> some View {
        let p = h.position
        return Button {
            model.selectedAccountId = h.account.id
            shell.chosen.picked = p.sym
            shell.go(.screen(.overview))
            shell.showMain()
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Text(p.sym).qsText(13, .semibold).fixedSize()
                Text("\(p.side >= 0 ? "Bought" : "Sold") \(Fmt.lots(p.lots))").qsText(12, .medium).foregroundStyle(QS.side(p.side)).fixedSize()
                if many { Text(h.account.name).qsText(12, .medium).foregroundStyle(QS.dim).lineLimit(1) }
                Spacer(minLength: 4)
                Text(p.pnlUsd.map { QS.money($0, plus: true) } ?? "No price now").qsText(13).foregroundStyle(p.pnlUsd == nil ? QS.dim : QS.bone).fixedSize()
            }
        }
        .buttonStyle(PressStyle())
        .help(p.bare ? "No stop on \(p.sym)" : p.reason)
    }
}

/// Almindelige menupunkter med genveje, som i enhver anden menu
private struct PanelMenu: View {
    @Environment(Shell.self) private var shell
    @Environment(AppModel.self) private var model

    var body: some View {
        let loggedIn = model.phase == .loggedIn
        VStack(spacing: 0) {
            Edge().padding(.bottom, 4)
            Button { shell.showMain() } label: { MenuRow(loggedIn ? "Open the terminal" : "Log in", "↩") }.keyboardShortcut(.defaultAction)
            if loggedIn {
                Button { Task { await model.refresh() } } label: { MenuRow("Refresh", "⌘R") }.keyboardShortcut("r").disabled(model.loading)
            }
            SettingsLink { MenuRow("Settings…", "⌘,") }.keyboardShortcut(",")
            Button { NSApp.terminate(nil) } label: { MenuRow("Quit Pullback Terminal", "⌘Q") }.keyboardShortcut("q")
        }
        .buttonStyle(MenuRowStyle())
        .padding(.bottom, 4)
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
        .qsText(13)
    }
}

private struct MenuRowStyle: ButtonStyle {
    @Environment(\.isFocused) private var focused
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View { Hovering { over in
        configuration.label
            .foregroundStyle(enabled ? QS.bone : QS.dim)
            .padding(.horizontal, 18)
            .frame(maxWidth: .infinity, minHeight: 28)
            .background(!enabled ? .clear : configuration.isPressed ? QS.raised : over || focused ? QS.base : .clear)
            .contentShape(.rect)
    } }
}
