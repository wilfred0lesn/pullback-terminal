// Ark og steder, det valgte par, dagens skridt og de dele, iPad'ens sidebjælke bruger.
import SwiftUI

extension Todo {
    /// Det, der skal handles på nu, på hver skærm. 0 viser intet mærke.
    static func count(_ items: [TodoItem], _ s: Screen) -> Int {
        items.filter {
            switch $0.kind {
            case .signal: s == .signals
            case .close, .bare, .limit: s == .overview
            default: false
            }
        }.count
    }
}

extension AppModel {
    /// Skærmens egne tal, ud over dashboardet. Brugeren har selv bedt om dem.
    func reload(_ s: Screen?) async {
        guard let s else { return }
        if s == .news { await refreshNews() } else { await desk.load(s, force: true) }
    }
}

// MARK: Steder

/// Arkene i tegningshovedet
enum SheetTab: String, CaseIterable, Identifiable, Sendable {
    case terminal = "Terminal", market = "Market", edge = "My Edge", stocks = "Stocks", crypto = "Crypto", more = "More"
    var id: String { rawValue }
    var places: [Place] {
        switch self {
        case .terminal: [.screen(.overview), .screen(.accounts), .screen(.calculator)]
        case .market: [.market, .screen(.news)]
        case .edge: [.screen(.edge), .screen(.lab), .screen(.simulators)]
        case .stocks: [.screen(.stocks)]
        case .crypto: [.screen(.crypto)]
        case .more: [.list, .screen(.tokens), .screen(.settings)]
        }
    }
    static func visible(owner: Bool) -> [SheetTab] { allCases.filter { t in t.places.contains { $0.allowed(owner) } } }
}

/// Et sted i Mac-appen: en af appens skærme, markedet eller listen over alle ark
enum Place: Hashable, Identifiable, Sendable {
    case screen(Screen), market, list
    var id: String { saved }

    var title: String {
        switch self {
        case .screen(let s): s.title
        case .market: "Market"
        case .list: "Sheets"
        }
    }
    /// Signalerne og markedet er ét ark. En skærm eller et gemt valg, der hedder signaler, fører hertil.
    var merged: Place { self == .screen(.signals) ? .market : self }
    var tab: SheetTab { SheetTab.allCases.first { $0.places.contains(merged) } ?? .more }
    var screen: Screen? { if case .screen(let s) = self { s } else { nil } }
    func allowed(_ owner: Bool) -> Bool { owner || screen?.ownerOnly != true }
    /// Genvejen, som den står ved siden af navnet
    var keys: String? {
        switch self {
        case .screen(.settings): "⌘,"
        case .screen(let s): s.shortcut.map { "⌘\($0)" }
        case .market: "⌘2"
        case .list: "⌘L"
        }
    }
    /// Én linje om, hvad arket viser
    var line: String {
        switch self {
        case .screen(let s):
            switch s {
            case .overview: "What to do now, the trade in the chart, and the room to the loss limits"
            case .signals: "Today's signals with lots and stop for each account"
            case .accounts: "Balance, risk and loss limits, number by number"
            case .calculator: "Lots for a trade, and what is left after the stop"
            case .stocks: "Breadth, watchlist, movers, sectors and a screener"
            case .crypto: "SOL, the robots' rules and one public address"
            case .news: "Headlines with the currencies they are about"
            case .edge: "Your own trades, and how sure the numbers are"
            case .lab: "What is being tested, and how close it is to an answer"
            case .simulators: "Blind Test, Time Machine and Luck Machine"
            case .tokens: "Tokens per day and week, by kind"
            case .settings: "Server, notifications and startup"
            }
        case .market: "All 20 pairs by trend, nearest to a signal first, and today's signals"
        case .list: "Every sheet in one list"
        }
    }

    /// Det gemte valg fra sidst. Ældre udgaver gemte kun skærme.
    init?(saved key: String) {
        switch key {
        case "ark.market": self = .market
        case "ark.list": self = .list
        default: guard let s = Screen(saved: key) else { return nil }; self = .screen(s)
        }
    }
    var saved: String {
        switch self {
        case .screen(let s): s.saved
        case .market: "ark.market"
        case .list: "ark.list"
        }
    }
}

// MARK: Det valgte par og dagens skridt

/// Parret er det samme overalt: vælges det ét sted, er det valgt på alle ark
@MainActor @Observable final class Chosen {
    /// nil = brugeren har ikke valgt, og så vises det, dagen handler om
    var picked: String?
    func sym(_ d: Dashboard?, account: DashboardAccount?) -> String { picked ?? Self.first(d, account: account) }

    /// En handel uden stop, en handel, der skal lukkes, ellers signalet, ellers en åben handel
    static func first(_ d: Dashboard?, account: DashboardAccount?) -> String {
        let held = (d?.accounts.value ?? []).flatMap { $0.positions.value ?? [] }
        return held.first(where: \.bare)?.sym ?? held.first { $0.step != "hold" }?.sym ?? (d?.signals.value ?? []).ranked(for: account).first?.sym ?? held.first?.sym ?? "EURUSD"
    }
}

/// Et af dagens skridt i den rækkefølge, de skal gøres
struct DayStep: Identifiable, Equatable {
    let number: Int
    let item: TodoItem
    /// Parret, skridtet handler om
    let sym: String?
    var id: String { item.id }
    var alarm: Bool { item.alarm }
    /// "Close AUDUSD"
    var title: String { item.kind == .close ? item.title.components(separatedBy: ", ")[0] : item.title }
    /// "0.12 lots bought on TEST 10K", ellers forklaringen
    var detail: String { item.kind == .close ? item.title.components(separatedBy: ", ").dropFirst().joined(separator: ", ") : item.detail }

    static func all(_ items: [TodoItem]) -> [DayStep] {
        items.filter { if case .signal = $0.kind { true } else { $0.needsYou } }.enumerated().map { i, t in DayStep(number: i + 1, item: t, sym: Pairs.all.first { t.title.contains($0.sym) }?.sym) }
    }
}

// MARK: Sidebjælken på iPad

/// Appens navn og forbindelsen til serveren
struct BrandHeader: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        TimelineView(.periodic(from: .now, by: 10)) { t in
            let link = LinkState(model, now: t.date)
            VStack(alignment: .leading, spacing: 1) {
                Text("Pullback").qsText(16).foregroundStyle(QS.bone)
                HStack(spacing: 2) {
                    Pip(tone: link.tone, busy: model.loading).padding(.leading, -3)
                    Text(link.text).qsLabel().foregroundStyle(link.tone == .up ? QS.dim : QS.bone).lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Pullback Terminal. Server: \(link.text)")
        }
    }
}

struct SidebarRow: View {
    let screen: Screen
    let count: Int
    let on: Bool
    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: screen.symbol).qsText(13).foregroundStyle(on ? QS.bone : QS.dim).frame(width: 18).accessibilityHidden(true)
            Text(screen.title).qsText(13).foregroundStyle(on ? QS.bone : QS.text).lineLimit(1)
            Spacer(minLength: 0)
            if count > 0 { Act("\(count)").accessibilityLabel("\(count) to act on") }
        }
        .padding(.vertical, 2)
    }
}
