// Kommandolinjen nederst til venstre: par ved navn eller nummer, ark, konti og funktioner. Svaret står i samme linje.
import SwiftUI

/// Hvad der kan skrives. Ren funktion, så den kan prøves af.
struct Command: Identifiable {
    enum Kind: Equatable { case pair(String), place(Place), account(String), refresh, welcome, help }
    let kind: Kind
    let title, detail: String
    var id: String { "\(kind)" }

    static func find(_ raw: String, accounts: [(id: String, name: String)], owner: Bool, first: String) -> [Command] {
        let q = raw.trimmingCharacters(in: CharacterSet(charactersIn: "/ ")).lowercased()
        let pairs = Pairs.all.enumerated().map { i, p in Command(kind: .pair(p.sym), title: p.sym, detail: "pair \(i + 1)") }
        let places = SheetTab.allCases.flatMap(\.places).filter { $0.allowed(owner) }.map { Command(kind: .place($0), title: $0.title, detail: $0.keys ?? "sheet") }
        // Signalerne har stået på deres eget ark, så det gamle navn finder stadig vej
        let market = places.filter { $0.kind == .place(.market) && q.count > 1 && "signals".hasPrefix(q) }
        let konti = accounts.map { Command(kind: .account($0.id), title: $0.name, detail: "account") }
        let functions = [Command(kind: .refresh, title: "Refresh", detail: "⌘R"), Command(kind: .welcome, title: "Welcome", detail: "the market as plates"), Command(kind: .help, title: "Key", detail: "strokes and shortcuts")]
        // Tomt felt: parret, dagen handler om, og arkene
        if q.isEmpty { return Array((pairs.filter { $0.title == first } + places).prefix(9)) }
        // Et tal er altid et par
        if let n = Int(q), pairs.indices.contains(n - 1) { return [pairs[n - 1]] + konti.filter { $0.title.lowercased().contains(q) } }
        func starts(_ c: Command) -> Bool { c.title.lowercased().split(separator: " ").contains { $0.hasPrefix(q) } || c.title.lowercased().hasPrefix(q) }
        let sym = q.filter { $0.isLetter }, named = pairs.filter { !sym.isEmpty && $0.title.lowercased().hasPrefix(sym) && sym.count == q.filter { !" /".contains($0) }.count }, quoted = pairs.filter { q.count == 3 && $0.title.lowercased().hasSuffix(q) }
        return Array((places.filter(starts) + market + functions.filter(starts) + named + quoted + konti.filter { $0.title.lowercased().contains(q) }).prefix(9))
    }
}

struct CommandBar: View {
    let kind: SheetKind
    @Environment(Shell.self) private var shell
    @Environment(\.sheet) private var sheet
    @State private var text = ""
    @State private var answer = ""
    @State private var active = 0
    @FocusState private var focused: Bool

    private var hits: [Command] {
        let m = shell.model
        return Command.find(text, accounts: (m.dashboard?.accounts.value ?? []).map { ($0.id, $0.name) }, owner: m.isOwner, first: shell.sym)
    }

    var body: some View {
        let hits = focused ? hits : []
        GeometryReader { g in
            HStack(spacing: 8) {
                Text("/").qsText(16).foregroundStyle(focused ? QS.bone : QS.dim).accessibilityHidden(true)
                TextField("Command", text: $text, prompt: Text(g.size.width < 330 ? "pair, number or sheet" : "pair, number, account, sheet or function").foregroundStyle(QS.dim))
                    .textFieldStyle(.plain).qsText(13).foregroundStyle(QS.bone).focused($focused).autocorrectionDisabled()
                    .onSubmit(run)
                    .onKeyPress(.downArrow) { move(1, hits) }
                    .onKeyPress(.upArrow) { move(-1, hits) }
                    .onKeyPress(.tab) { guard hits.indices.contains(active), !text.isEmpty else { return .ignored }; text = hits[active].title; active = 0; return .handled }
                    .onKeyPress(.escape) { leave(); return .handled }
                    .accessibilityLabel("Command line")
                    .accessibilityHint("Type a pair, its number from 1 to 20, an account or a sheet, then press Return")
                if !answer.isEmpty { Text(answer).qsText(12).foregroundStyle(QS.text).lineLimit(1).layoutPriority(1) } else if !focused, g.size.width > 470 { keys(full: g.size.width > 700) }
            }
            .padding(.horizontal, sheet.pad)
            .frame(width: g.size.width, height: g.size.height)
            .contentShape(.rect)
            .onTapGesture { focused = true }
            .overlay(alignment: .bottomLeading) { if focused { list(hits).padding(.bottom, g.size.height) } }
        }
        .background(QS.bg)
        .onChange(of: shell.asked) { text = ""; answer = ""; active = 0; focused = true }
        .onChange(of: text) { active = 0; if !text.isEmpty { answer = "" } }
        .onChange(of: shell.shown) { answer = "" }
    }

    private func keys(full: Bool) -> some View {
        HStack(spacing: 5) {
            if full, kind == .drawing {
                KeyCap("↑"); KeyCap("↓"); label("pair")
                // Kun tegningen på Terminal kan måles med et træk
                if shell.shown == .screen(.overview) { KeyCap("drag"); label("measure") }
            }
            KeyCap("⌘K"); label("command")
            Button { shell.help = true } label: { HStack(spacing: 5) { KeyCap("?"); label("key") } }.buttonStyle(PressStyle()).accessibilityLabel("Key and shortcuts")
        }
        .fixedSize().accessibilityElement(children: .contain)
    }
    private func label(_ s: String) -> some View { Text(s).qsLabel().foregroundStyle(QS.dim).padding(.trailing, 6) }

    private func list(_ hits: [Command]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(hits.enumerated()), id: \.element.id) { i, c in
                Button { go(c) } label: {
                    HStack { Text(c.title).qsText(13).foregroundStyle(QS.bone); Spacer(); Text(c.detail).qsLabel().foregroundStyle(QS.dim) }.padding(.horizontal, sheet.pad).frame(height: 28)
                }
                .buttonStyle(PartsRowStyle(chosen: i == active))
                .accessibilityAddTraits(i == active ? .isSelected : [])
            }
        }
        .frame(width: 340).background(QS.bg)
        .overlay { if !hits.isEmpty { Rectangle().strokeBorder(QS.edge) } }
        .fixedSize()
    }

    private func move(_ by: Int, _ hits: [Command]) -> KeyPress.Result {
        guard !hits.isEmpty else { return .ignored }
        active = (active + by + hits.count) % hits.count
        return .handled
    }
    private func run() {
        guard hits.indices.contains(active) else { answer = "Nothing matches. Try EURUSD, 14, market or signals."; return }
        go(hits[active])
    }
    private func leave() { text = ""; answer = ""; focused = false }
    private func go(_ c: Command) {
        leave()
        switch c.kind {
        case .pair(let s): shell.show(pair: s)
        case .place(let p): shell.go(p)
        case .account(let id): shell.model.selectedAccountId = id
        case .refresh: shell.refresh()
        case .welcome: shell.welcome = true
        case .help: shell.help = true
        }
        // Efter skiftet, som ellers ville tømme svaret
        Task { answer = c.kind == .refresh ? "Loading new numbers" : { if case .account = c.kind { "Account \(c.title)" } else if case .pair = c.kind { "Showing \(c.title)" } else { "" } }() }
    }
}
