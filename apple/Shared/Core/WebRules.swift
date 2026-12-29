// Om en omdirigering går til terminalens egen login-side. Rene funktioner, så de kan testes.
import Foundation

enum WebRules {
    /// Præcis samme scheme + vært + port. Standardporte regnes ens (https = 443).
    static func sameOrigin(_ url: URL?, _ base: URL) -> Bool {
        guard let url, let a = origin(url), let b = origin(base) else { return false }
        return a == b
    }

    static func isLogin(_ url: URL) -> Bool { url.path == "/login" || url.path == "/register" }

    private static func origin(_ u: URL) -> String? {
        guard let s = u.scheme?.lowercased(), s == "https" || s == "http", let h = u.host?.lowercased(), !h.isEmpty else { return nil }
        return "\(s)://\(h):\(u.port ?? (s == "https" ? 443 : 80))"
    }
}
