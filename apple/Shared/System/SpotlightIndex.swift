// Konti og dagens signaler i Spotlight. Lægges på ny, når de ændrer sig, og fjernes ved log ud.
import AppIntents
import CoreSpotlight

@MainActor final class SpotlightIndex {
    static let shared = SpotlightIndex()
    private struct Shown: Equatable { var accounts: [String: String] = [:]; var signals: Set<String> = [] }
    private var shown: Shown?
    /// Kaldene lægges i kø, så en log ud aldrig overhales af en ældre indeksering
    private var queue: Task<Void, Never>?

    func changed(_ g: Glance?) {
        let new = Shown(accounts: Dictionary((g?.accounts ?? []).map { ($0.id, "\($0.name) \($0.phase)") }) { a, _ in a }, signals: Set((g?.signals ?? []).map(\.id)))
        guard new != shown else { return }
        shown = new
        let accounts = (g?.accounts ?? []).map(AccountEntity.init), signals = (g?.signals ?? []).map(SignalEntity.init), before = queue
        queue = Task { await before?.value; await Self.replace(accounts, signals) }
    }

    /// Slettes først, så gårsdagens signal ikke kan findes i dag. Kan kun læses, når enheden er låst op.
    @concurrent private static func replace(_ accounts: [AccountEntity], _ signals: [SignalEntity]) async {
        guard CSSearchableIndex.isIndexingAvailable() else { return }
        #if os(iOS)
        let index = CSSearchableIndex(name: "terminal", protectionClass: .complete)
        #else
        let index = CSSearchableIndex(name: "terminal")
        #endif
        try? await index.deleteAppEntities(ofType: AccountEntity.self)
        try? await index.deleteAppEntities(ofType: SignalEntity.self)
        if !accounts.isEmpty { try? await index.indexAppEntities(accounts) }
        if !signals.isEmpty { try? await index.indexAppEntities(signals) }
    }
}
