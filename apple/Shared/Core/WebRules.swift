// Hvilke adresser webvisningen må vise. Rene funktioner, så de kan testes uden WebKit.
import Foundation

enum WebRules {
    enum Decision: Equatable { case allow, login, external, block }

    /// Præcis samme scheme + vært + port. Standardporte regnes ens (https = 443).
    static func sameOrigin(_ url: URL?, _ base: URL) -> Bool {
        guard let url, let a = origin(url), let b = origin(base) else { return false }
        return a == b
    }

    static func decide(_ url: URL?, base: URL, mainFrame: Bool) -> Decision {
        guard let url, let scheme = url.scheme?.lowercased() else { return .block }
        if sameOrigin(url, base) {
            // En adresse med brugernavn/kode i er aldrig vores
            guard url.user == nil, url.password == nil else { return .block }
            return mainFrame && isLogin(url) ? .login : .allow
        }
        if mainFrame { return scheme == "https" || scheme == "http" ? .external : .block }
        if url.absoluteString == "about:blank" || url.absoluteString == "about:srcdoc" { return .allow }
        // Nyheds-TV (tvEmbedUrl i src/lib/data/news.ts). Samme undtagelse som sidens CSP.
        return scheme == "https" && url.host?.lowercased() == "www.youtube-nocookie.com" && (url.port ?? 443) == 443 ? .allow : .block
    }

    /// Filer siden selv laver (blob:) eller henter fra egen vært
    static func mayDownload(_ url: URL?, base: URL) -> Bool {
        guard let url else { return false }
        if sameOrigin(url, base) { return true }
        guard url.scheme?.lowercased() == "blob" else { return false }
        return sameOrigin(URL(string: String(url.absoluteString.dropFirst(5))), base)
    }

    /// Samme dokument: alt undtagen det efter #
    static func samePage(_ a: URL?, _ b: URL?) -> Bool {
        func bare(_ u: URL?) -> String? { u?.absoluteString.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) }
        return a != nil && bare(a) == bare(b)
    }

    /// Kun selve navnet, aldrig en sti eller en skjult fil
    static func fileName(_ s: String?) -> String {
        let name = ((s ?? "") as NSString).lastPathComponent.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty || name.hasPrefix(".") || name == "/" ? "file" : name
    }

    /// Appen har sin egen menu, så terminalens bjælke øverst (skærme, konto og log ud) skjules, hvis en side alligevel vises.
    /// Sidens egne afsnit (.fnbar) bliver. Arket lægges ved siden af dokumentet og ikke i det: så ser React ingen fremmede elementer,
    /// og intet kan nå at blinke frem. Vagten finder bjælken, hvis en side senere skifter arkene ud.
    static let hideHeader = """
    (() => {
      const css = "header.topbar, nav.screen-tabs { display: none !important; }";
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      const add = () => { if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; };
      add();
      document.addEventListener("DOMContentLoaded", add);
    })();
    """

    static func isLogin(_ url: URL) -> Bool { url.path == "/login" || url.path == "/register" }

    private static func origin(_ u: URL) -> String? {
        guard let s = u.scheme?.lowercased(), s == "https" || s == "http", let h = u.host?.lowercased(), !h.isEmpty else { return nil }
        return "\(s)://\(h):\(u.port ?? (s == "https" ? 443 : 80))"
    }
}
