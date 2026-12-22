// Øjebliksbilledet til widgets, Live Activity og App Intents: det sidste, serveren sagde, skåret ned til det, der vises uden for appen.
// AppModel skriver det i App Group'en. Her er ingen session, adresse eller adgangskode; de bliver i appens egen Keychain.
import Foundation

struct Glance: Codable, Equatable, Sendable {
    /// Ændres formen, læses en gammel fil ikke
    static let version = 1
    /// Samme grænse som i appen (CalcPrefill.staleSeconds), så de aldrig siger hver sit
    static let staleSeconds: TimeInterval = 5 * 60

    struct Account: Codable, Equatable, Sendable, Identifiable {
        let id, name, phase: String
        /// Serverens beløb. Mangler et af dem, er det nil og bliver ikke tegnet.
        var now, floor, dayLimit, dayStart, target, size: Double?
        /// Den mindste plads tilbage: til dagens grænse eller til gulvet
        var room: Double?
        var roomIsDaily = true
        /// Dagens tabsgrænse som beløb. Kun til at sammenligne konti og til båndets skala.
        var limit: Double?
        /// Serverens besked på engelsk, når pladsen ikke findes
        var missing: String?
    }

    struct Signal: Codable, Equatable, Sendable, Identifiable {
        let id, sym: String
        let side: Int
        let day: String
    }

    var v = Glance.version
    /// Hvornår appen sidst fik tallene
    var taken: Date
    var word: String
    var sentence: String
    var urgent: Bool
    /// Kontoen tættest på sin grænse står først, dem uden tal sidst
    var accounts: [Account]
    var signals: [Signal]
    var openTrades: Int
    /// Symboler med en åben handel, og kontoen den ligger på
    var held: [String: String]
    /// Handelsdagens lukketid. nil, når markedet er lukket, eller serveren ikke har svaret.
    var close: Date?

    var closest: Account? { accounts.first { $0.room != nil } }
    /// Konti, serveren ikke har målt. De må ikke forsvinde stille.
    var unmeasured: [Account] { accounts.filter { $0.room == nil } }

    func old(at now: Date) -> Bool { now.timeIntervalSince(taken) > Self.staleSeconds }
    /// Gamle tal kan ikke bruges til et råd
    func word(at now: Date) -> String { old(at: now) ? "Check" : word }
    func urgent(at now: Date) -> Bool { old(at: now) || urgent }
    func sentence(at now: Date) -> String { old(at: now) ? "These numbers are old. Open the app before you trade." : sentence }
}

extension Glance.Account {
    /// "room today", eller hvad det ellers er
    var roomName: String {
        guard let room else { return "" }
        return room < 0 ? (roomIsDaily ? "past the day limit" : "below the floor") : roomIsDaily ? "room today" : "room to the floor"
    }
    var roomText: String { room.map { Fmt.money(abs($0)) } ?? Fmt.missing }
    /// Uden cent, hvor der er meget lidt plads. Rundes mod mindre plads, så den aldrig loves for stor.
    var roomShort: String { room.map { $0 >= 0 ? Fmt.usd($0.rounded(.down), digits: 0) : "-" + Fmt.usd(abs($0).rounded(.up), digits: 0) } ?? Fmt.missing }
}

/// Filen i App Group'en. Kan gruppen ikke bruges, sker der ingenting, og widget'en siger, at den mangler tal.
struct GlanceStore: Sendable {
    let url: URL?

    init(url: URL?) { self.url = url }

    /// Gruppens navn står i Info.plist. På Mac skal det begynde med et team-id: uden et afviser macOS gruppen, så den røres slet ikke.
    init(group: String?) {
        guard let group, !group.isEmpty, !group.hasPrefix(".") else { url = nil; return }
        url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appending(path: "glance.json")
    }

    static let shared = GlanceStore(group: Bundle.main.object(forInfoDictionaryKey: "QSAppGroup") as? String)

    func read() -> Glance? {
        guard let url, let data = try? Data(contentsOf: url), let g = try? JSONDecoder().decode(Glance.self, from: data), g.v == Glance.version else { return nil }
        return g
    }

    func write(_ g: Glance) {
        guard let url, let data = try? JSONEncoder().encode(g) else { return }
        // Låseskærmens widgets skal kunne læse den, når telefonen er låst
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// Ved log ud og 401. Intet må blive stående på låseskærmen.
    func clear() { if let url { try? FileManager.default.removeItem(at: url) } }
}
