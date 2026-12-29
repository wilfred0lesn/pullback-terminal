// Ældre udgaver af appen viste sider fra terminalen og gemte sessionens cookie her. Appen viser ingen websider mere,
// men lageret kan stadig ligge på enheden, og cookien skal væk, når der logges ud.
import Foundation
import WebKit

@MainActor final class TerminalWebStore {
    static let shared = TerminalWebStore()
    let store = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "6B1F2C0E-52B5-4C0A-9C5E-5D1D7A0E3F41")!)
    private weak var followed: AppModel?
    private var last: Task<Void, Never>?

    /// Ryd op, så snart appen er logget ud
    func follow(_ model: AppModel) {
        guard followed !== model else { return }
        followed = model
        if model.phase != .loggedIn { clearSession() }
        model.listen { [weak self, weak model] change in
            guard let self, let model, followed === model, case .phase(let p) = change else { return }
            if p != .loggedIn { clearSession() }
        }
    }

    /// Alt undtagen sidens egne gemte data (localStorage/IndexedDB): cookies, cache og service workers
    func clearSession() {
        run { store in
            let keep: Set<String> = [WKWebsiteDataTypeLocalStorage, WKWebsiteDataTypeIndexedDBDatabases]
            await store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes().subtracting(keep), modifiedSince: .distantPast)
        }
    }

    /// Én ad gangen, så en oprydning aldrig sletter en cookie, der er lagt ind bagefter
    private func run(_ job: @escaping @MainActor (WKWebsiteDataStore) async -> Void) {
        let before = last, store = store
        last = Task { await before?.value; await job(store) }
    }
}
