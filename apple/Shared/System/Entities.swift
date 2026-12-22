// Konti, dagens signaler og valutapar, som Spotlight, Siri og Genveje kan pege på.
// Beløb lægges aldrig i Spotlight: de ville blive stående og være forkerte.
import AppIntents
import CoreSpotlight

struct AccountEntity: AppEntity, IndexedEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Account"
    static let defaultQuery = AccountQuery()

    let id: String
    let name: String
    let phase: String

    init(_ a: Glance.Account) { id = a.id; name = a.name; phase = a.phase }

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)", subtitle: phase.isEmpty ? nil : "\(phase)") }
    var attributeSet: CSSearchableItemAttributeSet {
        let s = defaultAttributeSet
        s.displayName = name
        s.contentDescription = phase
        s.keywords = ["account", "room today", name]
        return s
    }
}

struct AccountQuery: EntityStringQuery {
    @MainActor private var all: [AccountEntity] { (Door.last()?.accounts ?? []).map(AccountEntity.init) }
    @MainActor func entities(for ids: [String]) async throws -> [AccountEntity] { all.filter { ids.contains($0.id) } }
    @MainActor func entities(matching text: String) async throws -> [AccountEntity] { all.filter { $0.name.localizedCaseInsensitiveContains(text) } }
    @MainActor func suggestedEntities() async throws -> [AccountEntity] { all }
}

struct SignalEntity: AppEntity, IndexedEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Signal"
    static let defaultQuery = SignalQuery()

    let id: String
    let sym: String
    let side: Int
    let day: String

    init(_ s: Glance.Signal) { id = s.id; sym = s.sym; side = s.side; day = s.day }

    private var title: String { "\(Fmt.side(side)) \(sym)" }
    private var from: String { "Signal from the close of \(Fmt.day(day))" }
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)", subtitle: "\(from)") }
    var attributeSet: CSSearchableItemAttributeSet {
        let s = defaultAttributeSet
        s.displayName = title
        s.contentDescription = from
        s.keywords = ["signal", sym, String(sym.prefix(3)), String(sym.suffix(3))]
        return s
    }
}

struct SignalQuery: EntityStringQuery {
    @MainActor private var all: [SignalEntity] { (Door.last()?.signals ?? []).map(SignalEntity.init) }
    @MainActor func entities(for ids: [String]) async throws -> [SignalEntity] { all.filter { ids.contains($0.id) } }
    @MainActor func entities(matching text: String) async throws -> [SignalEntity] { all.filter { $0.sym.localizedCaseInsensitiveContains(text) } }
    @MainActor func suggestedEntities() async throws -> [SignalEntity] { all }
}

/// Et af terminalens faste par. Findes altid, også uden login.
struct PairEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Pair"
    static let defaultQuery = PairQuery()
    let id: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(id)") }
}

struct PairQuery: EntityStringQuery, EnumerableEntityQuery {
    private static let all = Pairs.all.map { PairEntity(id: $0.sym) }
    func allEntities() async throws -> [PairEntity] { Self.all }
    func suggestedEntities() async throws -> [PairEntity] { Self.all }
    func entities(for ids: [String]) async throws -> [PairEntity] { Self.all.filter { ids.contains($0.id) } }
    /// "eur/usd" og "eur usd" er også EURUSD
    func entities(matching text: String) async throws -> [PairEntity] {
        let wanted = text.uppercased().filter(\.isLetter)
        return Self.all.filter { $0.id.contains(wanted) }
    }
}
