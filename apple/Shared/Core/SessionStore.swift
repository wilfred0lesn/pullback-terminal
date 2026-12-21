// Serveradresse og session. Sessionen ligger kun i Keychain, bundet til serverens adresse, og logges aldrig.
import Foundation
import Security

enum ServerAddress {
    static let key = "QSServerURL"

    /// Egen adresse fra indstillingerne, ellers den fra Info.plist
    static func load(defaults: UserDefaults = .standard, plist: String? = Bundle.main.object(forInfoDictionaryKey: key) as? String) -> URL? {
        defaults.string(forKey: key).flatMap(parse) ?? plist.flatMap(parse)
    }

    static func save(_ url: URL, to defaults: UserDefaults) { defaults.set(url.absoluteString, forKey: key) }

    /// Kun https; http kun til localhost og 127.0.0.1. Sti og resten skæres fra, så kun serveren er tilbage.
    static func parse(_ text: String) -> URL? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, !t.contains(where: { $0.isWhitespace || $0 == "\\" }) else { return nil }
        var full = t
        if !t.contains("://") {
            let h = t.split(whereSeparator: { ":/".contains($0) }).first.map { $0.lowercased() } ?? ""
            full = (isLocal(h) ? "http://" : "https://") + t
        }
        guard let c = URLComponents(string: full), let scheme = c.scheme?.lowercased(), let host = c.host?.lowercased(),
              c.user == nil, c.password == nil, isLocal(host) || (host.contains(".") && !host.hasPrefix(".") && !host.hasSuffix(".")),
              scheme == "https" || (scheme == "http" && isLocal(host)) else { return nil }
        var out = URLComponents()
        out.scheme = scheme
        out.host = host
        if let p = c.port, p != (scheme == "https" ? 443 : 80) {
            guard (1...65535).contains(p) else { return nil }
            out.port = p
        }
        return out.url
    }

    static func isLocal(_ host: String) -> Bool { host == "localhost" || host == "127.0.0.1" }
}

/// Lager til hemmeligheder. Tests bruger MemoryStore og rører aldrig den rigtige Keychain.
protocol SecretStore: Sendable {
    func read(_ account: String) -> Data?
    func write(_ data: Data, _ account: String)
    func delete(_ account: String)
}

final class MemoryStore: SecretStore, @unchecked Sendable {
    private let lock = NSLock()
    private var items: [String: Data] = [:]
    func read(_ account: String) -> Data? { lock.withLock { items[account] } }
    func write(_ data: Data, _ account: String) { lock.withLock { items[account] = data } }
    func delete(_ account: String) { lock.withLock { items[account] = nil } }
}

struct KeychainStore: SecretStore {
    var service = "qs-terminal.session"

    /// På Mac kræver den beskyttede nøglering en signeret app med rettigheder. Uden dem bruges login-nøgleringen.
    private var modes: [Bool] {
        #if os(macOS)
        [true, false]
        #else
        [true]
        #endif
    }

    private func query(_ account: String, protected: Bool) -> [CFString: Any] {
        var q: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: account,
            kSecAttrSynchronizable: false,
        ]
        if protected { q[kSecUseDataProtectionKeychain] = true }
        return q
    }

    func read(_ account: String) -> Data? {
        for m in modes {
            var q = query(account, protected: m)
            q[kSecReturnData] = true
            q[kSecMatchLimit] = kSecMatchLimitOne
            var out: CFTypeRef?
            if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data { return d }
        }
        return nil
    }

    func write(_ data: Data, _ account: String) {
        delete(account)
        for m in modes {
            var q = query(account, protected: m)
            q[kSecValueData] = data
            q[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            var status = SecItemAdd(q as CFDictionary, nil)
            if status == errSecDuplicateItem {
                status = SecItemUpdate(query(account, protected: m) as CFDictionary, [kSecValueData: data] as CFDictionary)
            }
            if status == errSecSuccess { return }
        }
    }

    func delete(_ account: String) {
        for m in modes { SecItemDelete(query(account, protected: m) as CFDictionary) }
    }
}
