// Vejen ind i appen for genveje, Siri og Spotlight. Kun læsning og navigation: intet her kan handle, ændre en konto eller sætte serveren i gang.
import Foundation

@MainActor enum Door {
    /// Sættes af appens skal ved start. En funktion, så modellen først laves, når den skal bruges.
    static var model: (() -> AppModel?)?
    static var show: ((Screen) -> Void)?

    /// Tal, der er højst et minut gamle, når det kan lade sig gøre. Ellers de sidste, med deres egen alder.
    /// Hentningen er den samme GET som i appen, ikke serverens egen opdatering.
    static func glance() async -> Glance? {
        guard let model = model?() else { return nil }
        guard model.phase == .loggedIn else { return nil }
        if Date().timeIntervalSince(model.lastUpdated ?? .distantPast) > 60 {
            var done = false
            Task { await model.refresh(); done = true }
            // Siri venter ikke længe. Hentningen kører videre og bliver til de næste tal.
            let deadline = Date().addingTimeInterval(12)
            while !done, Date() < deadline { try? await Task.sleep(for: .milliseconds(100)) }
        }
        return last()
    }

    /// Det, der allerede er hentet, uden at spørge serveren
    static func last() -> Glance? {
        guard let model = model?(), model.phase == .loggedIn else { return nil }
        return Glance(model, now: Date()) ?? GlanceStore.shared.read()
    }

    static func open(account id: String) {
        model?()?.selectedAccountId = id
        show?(.accounts)
    }

    /// Et signal i dag vises på Signals, en åben handel på Overview og alt andet i lotberegneren
    static func open(pair: String) {
        guard let model = model?() else { return }
        let g = last()
        switch GlanceAnswers.place(pair, g) {
        case .signals: show?(.signals)
        case .overview:
            if let account = g?.held[pair] { model.selectedAccountId = account }
            show?(.overview)
        default:
            model.wantedPair = pair
            show?(.calculator)
        }
    }
}
