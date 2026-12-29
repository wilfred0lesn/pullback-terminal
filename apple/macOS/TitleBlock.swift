// Tegningshovedet nederst til højre: arkene, delene af arket, tiden til close, MT5, målestokken, kursernes alder og kontoen.
import AppKit
import SwiftUI

struct TitleBlock: View {
    let kind: SheetKind
    @Environment(Shell.self) private var shell
    @Environment(\.sheet) private var sheet

    var body: some View {
        if kind == .drawing {
            VStack(spacing: 0) {
                SheetTabs().frame(height: 33)
                Hairline()
                Parts().frame(height: 28)
                Hairline()
                HStack(spacing: 0) {
                    CloseCell(large: true).frame(maxWidth: .infinity)
                    Hairline(vertical: true)
                    CopenhagenCell().frame(width: max(82, sheet.column * 0.21))
                    Hairline(vertical: true)
                    Mt5Cell().frame(width: sheet.column * 0.3)
                }
                Hairline()
                HStack(spacing: 0) {
                    ScaleCell().frame(width: sheet.column * 0.34)
                    Hairline(vertical: true)
                    PriceCell().frame(width: sheet.column * 0.34)
                    Hairline(vertical: true)
                    AccountCell().frame(maxWidth: .infinity)
                }
                .frame(height: sheet.title > 150 ? 42 : 38)
            }
            .frame(width: sheet.column, height: sheet.title)
            .background(QS.bg)
        } else {
            HStack(spacing: 0) {
                Hairline(vertical: true)
                Mt5Cell(flat: true).fixedSize()
                Hairline(vertical: true)
                CloseCell(large: false).fixedSize()
                Hairline(vertical: true)
                AccountCell(flat: true).fixedSize()
                Edge(vertical: true)
                SheetTabs().frame(width: sheet.column)
            }
            .frame(height: sheet.strip)
            .background(QS.bg)
        }
    }
}

// MARK: Ark og dele

private struct SheetTabs: View {
    @Environment(Shell.self) private var shell
    @Environment(\.accessibilityReduceMotion) private var still
    @Namespace private var slide
    /// Det sted, man sidst var på hvert ark
    @State private var last: [SheetTab: Place] = [:]

    var body: some View {
        let now = shell.shown.tab
        HStack(spacing: 0) {
            ForEach(SheetTab.visible(owner: shell.model.isOwner)) { t in
                Button { shell.go(t == .more || t == now ? t.places[0] : last[t].flatMap { $0.allowed(shell.model.isOwner) ? $0 : nil } ?? t.places[0]) } label: {
                    Text(t.rawValue).qsText(12, t == now ? .semibold : .regular).fixedSize().frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                .buttonStyle(TabStyle(on: t == now, slide: slide))
                .accessibilityAddTraits(t == now ? .isSelected : [])
                .help(t.places[0].keys.map { "\(t.rawValue) (\($0))" } ?? t.rawValue)
            }
        }
        .animation(still ? nil : .qs(0.3), value: now)
        .onChange(of: shell.shown, initial: true) { _, p in last[p.tab] = p }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Sheets")
    }

    private struct TabStyle: ButtonStyle {
        let on: Bool
        let slide: Namespace.ID
        func makeBody(configuration: Configuration) -> some View { Hovering { over in
            configuration.label
                .foregroundStyle(on ? QS.bg : over ? QS.bone : QS.text)
                .background { if on { QS.bone.matchedGeometryEffect(id: "on", in: slide) } else if over { QS.base } }
                .contentShape(.rect)
        } }
    }
}

/// Delene af arket. Har arket ingen, siger linjen, hvor gamle tallene er.
private struct Parts: View {
    @Environment(Shell.self) private var shell
    @Environment(\.sheetParts) private var parts
    @Environment(\.sheetAge) private var age

    var body: some View {
        HStack(spacing: 0) {
            if parts.all.count > 1 {
                ForEach(parts.all) { p in
                    Button { parts.pick(p.id) } label: {
                        HStack(spacing: 5) { Text(p.title); if p.count > 0 { Text("\(p.count)").foregroundStyle(QS.bone).accessibilityLabel("\(p.count) to act on") } }
                            .qsText(12).fixedSize().frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                    .buttonStyle(ChoiceStyle(on: p.id == parts.chosen))
                    .accessibilityAddTraits(p.id == parts.chosen ? .isSelected : [])
                }
            } else { Text(age).qsLabel().foregroundStyle(QS.dim).padding(.horizontal, 10); Spacer(minLength: 0) }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Parts of this sheet")
    }
}

// MARK: Felter

/// Et felt: navnet øverst, aflæsningen under
private struct Cell<Value: View>: View {
    let name: String
    @ViewBuilder let value: Value
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(name).qsLabel().foregroundStyle(QS.dim)
            value
        }
        .lineLimit(1)
        .padding(.horizontal, 10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

private struct CellStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { Hovering { over in
        configuration.label.background(configuration.isPressed ? QS.raised : over ? QS.base : .clear).contentShape(.rect)
    } }
}

/// Uret går kun, når vinduet kan ses
private struct Ticking<Content: View>: View {
    var every: TimeInterval = 1
    @ViewBuilder let content: (Date) -> Content
    @State private var visible = true
    var body: some View {
        TimelineView(.animation(minimumInterval: every, paused: !visible)) { t in content(t.date) }.background(WindowVisibility { visible = $0 })
    }
}

private struct CloseCell: View {
    let large: Bool
    @Environment(Shell.self) private var shell
    @Environment(\.sheet) private var sheet

    var body: some View {
        Ticking { now in
            if let s = shell.model.dashboard?.session.value {
                let end = s.activeRollover?.end.date ?? s.nextClose.date, left = max(0, end.timeIntervalSince(now)), advice = s.activeRollover != nil || left <= 3600
                let time = left > 86_400 ? Fmt.countdown(left) : clock(left), at = left > 86_400 ? Fmt.stamp(end) : Fmt.clock(end)
                let name = left <= 0 ? "Waiting for new numbers" : s.activeRollover != nil ? "Rollover ends \(at)" : s.marketOpen ? "To daily close, \(at)" : "Market closed, to \(at)"
                let text = s.adviceDk.map(ServerText.english) ?? "Do not trade from \(Fmt.clock(s.rolloverWindow.start.date)) to \(Fmt.clock(s.rolloverWindow.end.date)). Spreads are wide."
                Group {
                    if large {
                        // I den sidste time er feltet omvendt: der er noget at passe på
                        Cell(name: advice && left > 0 && s.activeRollover == nil ? "Closes soon, \(at)" : name) { Text(time).qsText(sheet.title > 160 ? 28 : 22).foregroundStyle(QS.bone) }
                            .overlay(alignment: .leading) { if advice, left > 0 { QS.bone.frame(width: 2) } }
                    } else {
                        HStack(spacing: 7) { Text(s.activeRollover != nil ? "Rollover" : "Daily close").foregroundStyle(advice ? QS.bone : QS.dim); Text(time).foregroundStyle(QS.bone) }.qsText(12).padding(.horizontal, 10)
                    }
                }
                .help(advice ? text : "The trading day closes at \(Fmt.stamp(end))")
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(name). \(Fmt.countdown(left)) left." + (advice ? " \(text)" : ""))
            } else {
                if large { Cell(name: "Next close") { Text("Not known").qsText(16).foregroundStyle(QS.text) }.help(shell.model.dashboard?.session.text ?? "No numbers yet") } else { Text("Close not known").qsText(12).foregroundStyle(QS.dim).padding(.horizontal, 10) }
            }
        }
    }
    private func clock(_ s: TimeInterval) -> String {
        let n = Int(s), two = { (x: Int) in x < 10 ? "0\(x)" : "\(x)" }
        return "\(two(n / 3600)):\(two(n / 60 % 60)):\(two(n % 60))"
    }
}

private struct CopenhagenCell: View {
    var body: some View { Ticking { now in Cell(name: "Copenhagen") { Text(Fmt.clock(now)).qsText(16).foregroundStyle(QS.bone) }.accessibilityElement(children: .combine) } }
}

/// MT5 med ord. `wrong` = noget kræver handling eller kan ikke bekræftes.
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

private struct Mt5Cell: View {
    var flat = false
    @Environment(Shell.self) private var shell
    @Environment(\.sheet) private var sheet
    @State private var open = false

    var body: some View {
        // MT5-status er kun for ejeren
        if shell.model.isOwner {
            // Meldingens alder ændrer svaret, også når der ikke kommer nyt
            TimelineView(.periodic(from: .now, by: 15)) { t in
                let s = Mt5State(shell.model, now: t.date)
                Button { open.toggle() } label: {
                    if flat {
                        HStack(spacing: 4) { Pip(tone: s.wrong ? .warn : s.text == "MT5 ready" ? .up : .quiet); Text(s.wrong && sheet.column < 380 ? "Check MT5" : s.text).qsText(12, s.wrong ? .semibold : .regular).foregroundStyle(s.wrong ? QS.bone : QS.text) }
                            .padding(.horizontal, 8).frame(maxHeight: .infinity)
                    } else {
                        Cell(name: "MT5") {
                            Text(s.text == "MT5 ready" ? "Ready" : s.text == "MT5 unknown" ? "Unknown" : s.text).qsText(13, s.wrong ? .semibold : .regular).foregroundStyle(s.wrong ? QS.bone : QS.text).lineLimit(2)
                        }
                        .overlay(alignment: .leading) { if s.wrong { QS.bone.frame(width: 2) } }
                    }
                }
                .buttonStyle(CellStyle())
                .help(s.detail)
                .accessibilityLabel(s.text.hasPrefix("MT5") ? s.text : "MT5. \(s.text)")
                .popover(isPresented: $open, arrowEdge: .top) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(s.text).qsText(16).foregroundStyle(QS.bone)
                        Text(s.detail).qsText(13).foregroundStyle(QS.text).fixedSize(horizontal: false, vertical: true)
                        if let w = shell.model.mt5 { Text("The Mac last reported at \(Fmt.clock(Date(timeIntervalSince1970: w.at / 1000))).").qsLabel().foregroundStyle(QS.dim) }
                    }
                    .padding(16).frame(width: 300, alignment: .leading).background(QS.bg)
                }
            }
        } else if !flat { Cell(name: "Signed in as") { Text("Invited user").qsText(13).foregroundStyle(QS.text) } }
    }
}

private struct ScaleCell: View {
    @Environment(Shell.self) private var shell
    var body: some View {
        let m = shell.model, sym = shell.sym, scale = TradeFacts.scale(.of(sym, m.dashboard, account: m.selectedAccount), in: m.desk.market.value ?? nil)
        Cell(name: "Scale \(sym)") { Text(scale.map { "1 R = \($0.pips) pips" } ?? "1 R not known").qsText(13).foregroundStyle(scale == nil ? QS.dim : QS.bone) }
            .help(scale == nil ? "There is no stop to measure to" : scale?.next == true ? "The distance to the stop a new trade would get" : "The distance from entry to the stop")
            .accessibilityElement(children: .combine)
    }
}

/// Kursernes dag og alder. Et klik henter igen.
private struct PriceCell: View {
    @Environment(Shell.self) private var shell
    var body: some View {
        TimelineView(.periodic(from: .now, by: 10)) { t in
            let m = shell.model, at = m.lastUpdated, old = at.map { t.date.timeIntervalSince($0) > Todo.staleSeconds } ?? true, closed = m.dashboard?.freshness.value?.lastClosed
            Button { shell.refresh() } label: {
                Cell(name: m.loading ? "Loading prices" : at == nil ? "Prices" : old ? "Old prices" : "Prices, \(Fmt.age(at, now: t.date).replacingOccurrences(of: " ago", with: ""))") {
                    Text(at == nil ? "No data yet" : old ? "from \(Fmt.clock(at))" : closed.flatMap(DayNo.parse).map { "close \(Draw.day($0))" } ?? "day not known").qsText(13, old ? .semibold : .regular).foregroundStyle(QS.bone)
                }
                .overlay(alignment: .leading) { if old { QS.bone.frame(width: 2) } }
            }
            .buttonStyle(CellStyle()).disabled(m.loading)
            .help("Refresh (⌘R)").accessibilityHint("Loads the numbers again")
        }
    }
}

private struct AccountCell: View {
    var flat = false
    @Environment(Shell.self) private var shell
    @Environment(\.openSettings) private var openSettings

    var body: some View {
        let m = shell.model, accounts = m.dashboard?.accounts.value ?? []
        Menu {
            Picker("Account", selection: Binding(get: { m.selectedAccount?.id ?? "" }, set: { m.selectedAccountId = $0 })) {
                ForEach(accounts) { Text("\($0.name), \($0.phase)").tag($0.id) }
            }
            .pickerStyle(.inline)
            Divider()
            Button("Settings") { openSettings() }
            Button("Log out") { Task { await m.logout() } }.disabled(shell.demo)
        } label: {
            if flat { HStack(spacing: 7) { Text("Account").foregroundStyle(QS.dim); Text(m.selectedAccount?.name ?? "None").foregroundStyle(QS.bone) }.qsText(12).padding(.horizontal, 10).frame(maxHeight: .infinity).contentShape(.rect) } else {
                Cell(name: "Account") { Text(m.selectedAccount?.name ?? "None").qsText(13).foregroundStyle(QS.bone) }.contentShape(.rect)
            }
        }
        .menuStyle(.button).buttonStyle(CellStyle()).menuIndicator(.hidden)
        .help("Choose account").accessibilityLabel("Account, \(m.selectedAccount?.name ?? "none")")
    }
}
