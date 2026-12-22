// Terminalens tunge sider (Lab, Min kant, Aktier osv.) i en indbygget webvisning med appens eget login.
// Kun terminalens egen vært vises her. Ingen JS-broer: siden kan ikke kalde ind i appen.
// Regler og lager deles af begge platforme. Selve browseren her er til macOS; iPhone har sin i iOS/PhoneWebView.swift.
#if os(macOS)
import AppKit
#endif
import Combine
import SwiftUI
import WebKit

// MARK: - Regler for adresser (rene funktioner)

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

    static func isLogin(_ url: URL) -> Bool { url.path == "/login" || url.path == "/register" }

    private static func origin(_ u: URL) -> String? {
        guard let s = u.scheme?.lowercased(), s == "https" || s == "http", let h = u.host?.lowercased(), !h.isEmpty else { return nil }
        return "\(s)://\(h):\(u.port ?? (s == "https" ? 443 : 80))"
    }
}

// MARK: - Lager

/// Et fast, navngivet lager i stedet for et ikke-gemt: /crypto og /kant har deres data i localStorage, og de skal
/// overleve en genstart. Sessionen må derimod kun ligge i Keychain. Derfor lægges cookien ind UDEN udløbsdato
/// (en sessionscookie, som WebKit kun har i hukommelsen), og alle cookies slettes før hver indlæsning og ved log ud.
@MainActor final class TerminalWebStore {
    static let shared = TerminalWebStore()
    let store = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "6B1F2C0E-52B5-4C0A-9C5E-5D1D7A0E3F41")!)
    private weak var followed: AppModel?
    private var last: Task<Void, Never>?

    /// Ryd op, så snart appen er logget ud, også når webvisningen ikke er fremme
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

    func install(_ cookie: HTTPCookie, host: String) async {
        run { store in
            await store.removeData(ofTypes: [WKWebsiteDataTypeCookies], modifiedSince: .distantPast)
            if let c = Self.sessionOnly(cookie, host: host) { await store.httpCookieStore.setCookie(c) }
        }
        await last?.value
    }

    func hasCookie(_ name: String) async -> Bool {
        await store.httpCookieStore.allCookies().contains { $0.name == name && !$0.value.isEmpty }
    }

    /// Én ad gangen, så en oprydning aldrig sletter en cookie, der er lagt ind bagefter
    private func run(_ job: @escaping @MainActor (WKWebsiteDataStore) async -> Void) {
        let before = last, store = store
        last = Task { await before?.value; await job(store) }
    }

    /// Samme cookie, men kun til den ene vært (intet foranstillet punktum) og uden udløb. HttpOnly og Secure bevares.
    static func sessionOnly(_ c: HTTPCookie, host: String) -> HTTPCookie? {
        var p: [HTTPCookiePropertyKey: Any] = [.name: c.name, .value: c.value, .domain: host, .path: "/", .discard: "TRUE"]
        if c.isSecure { p[.secure] = "TRUE" }
        if c.isHTTPOnly { p[HTTPCookiePropertyKey("HttpOnly")] = "TRUE" }
        p[.sameSitePolicy] = c.sameSitePolicy ?? .sameSiteLax
        return HTTPCookie(properties: p)
    }
}

#if os(macOS)
// MARK: - Browser

@MainActor final class TerminalBrowser: NSObject, ObservableObject {
    @Published private(set) var loading = false
    @Published private(set) var progress = 0.0
    @Published private(set) var canGoBack = false
    @Published private(set) var canGoForward = false
    @Published private(set) var failure: String?

    let webView: WKWebView
    /// Kan skiftes ud i test, så en test aldrig åbner brugerens browser eller et gem-vindue
    var openURL: (URL) -> Void = { NSWorkspace.shared.open($0) }
    lazy var chooseTarget: @MainActor (String) async -> URL? = { [weak self] name in
        guard let window = self?.webView.window else { return nil }
        let p = NSSavePanel()
        p.nameFieldStringValue = name
        p.canCreateDirectories = true
        return await p.beginSheetModal(for: window) == .OK ? p.url : nil
    }
    private weak var model: AppModel?
    private var base: URL?
    private var path = "/"
    private var observers: [NSKeyValueObservation] = []
    private var opening: Task<Void, Never>?
    private var checkingSession = false
    /// Igangværende hentninger: midlertidig fil og brugerens valgte placering
    private var downloads: [ObjectIdentifier: (temp: URL, target: URL)] = [:]

    override init() {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = TerminalWebStore.shared.store
        c.preferences.isElementFullscreenEnabled = true
        c.preferences.javaScriptCanOpenWindowsAutomatically = false
        webView = WKWebView(frame: .zero, configuration: c)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.underPageBackgroundColor = .black
        observers = [
            webView.observe(\.isLoading) { [weak self] w, _ in MainActor.assumeIsolated { self?.loading = w.isLoading } },
            webView.observe(\.estimatedProgress) { [weak self] w, _ in MainActor.assumeIsolated { self?.progress = w.estimatedProgress } },
            webView.observe(\.canGoBack) { [weak self] w, _ in MainActor.assumeIsolated { self?.canGoBack = w.canGoBack } },
            webView.observe(\.canGoForward) { [weak self] w, _ in MainActor.assumeIsolated { self?.canGoForward = w.canGoForward } },
            // Next skifter side uden en rigtig navigation (router.replace("/login") ved log ud), så adressen følges også
            webView.observe(\.url) { [weak self] w, _ in
                MainActor.assumeIsolated {
                    guard let self, let base = self.base, let u = w.url else { return }
                    if WebRules.decide(u, base: base, mainFrame: true) == .login { self.sessionGone() }
                }
            },
        ]
    }

    func open(_ path: String, model: AppModel) {
        self.model = model
        self.path = path
        TerminalWebStore.shared.follow(model)
        opening?.cancel()
        failure = nil
        guard let base = model.serverURL, let host = base.host, let cookie = model.sessionCookie(),
              let url = URL(string: path, relativeTo: base)?.absoluteURL, WebRules.sameOrigin(url, base) else {
            fail("This page needs you to be logged in to your terminal.")
            return
        }
        self.base = base
        loading = true
        opening = Task { [weak self] in
            // Cookien skal ligge der FØR første kald, ellers sender serveren os til /login
            await TerminalWebStore.shared.install(cookie, host: host)
            guard !Task.isCancelled, let self else { return }
            self.webView.load(URLRequest(url: url, timeoutInterval: 30))
        }
    }

    func reload() {
        guard let model else { return }
        // Efter en fejl hentes siden forfra med en frisk cookie
        if failure == nil, webView.url != nil { webView.reload() } else { open(path, model: model) }
    }

    func stop() { opening?.cancel(); webView.stopLoading(); loading = false }

    private func fail(_ text: String) { failure = text; loading = false }

    /// Siden endte på /login. Er cookien væk, loggede brugeren selv ud på siden. Ellers spørges serveren (401 → login i appen).
    private func sessionGone() {
        guard !checkingSession, let model else { return }
        checkingSession = true
        webView.stopLoading()
        failure = "Checking your login…"
        Task {
            if await TerminalWebStore.shared.hasCookie("qs_session") { await model.refresh() } else { await model.logout() }
            checkingSession = false
            if model.phase == .loggedIn { fail("The page could not use your login. Try again, or log out and in.") }
        }
    }

    private func openOutside(_ url: URL?) {
        guard let url, let s = url.scheme?.lowercased(), s == "https" || s == "http" else { return }
        openURL(url)
    }

    private func present(_ alert: NSAlert) async -> NSApplication.ModalResponse {
        guard let window = webView.window else { return .cancel }
        return await alert.beginSheetModal(for: window)
    }

    static func text(_ e: NSError) -> String {
        guard e.domain == NSURLErrorDomain else { return "The page could not be shown." }
        return switch e.code {
        case NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost: "No internet connection."
        case NSURLErrorTimedOut: "The server took too long to answer."
        case NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed, NSURLErrorCannotConnectToHost: "The server cannot be reached."
        case NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasBadDate,
             NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid: "The connection to the server is not secure."
        default: "The page could not be loaded."
        }
    }
}

// MARK: - Navigation

extension TerminalBrowser: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let base else { return .cancel }
        let url = action.request.url
        if action.shouldPerformDownload { return WebRules.mayDownload(url, base: base) ? .download : .cancel }
        guard let frame = action.targetFrame else { return .allow } // nyt vindue: afgøres i createWebViewWith
        switch WebRules.decide(url, base: base, mainFrame: frame.isMainFrame) {
        case .allow: return .allow
        case .login: sessionGone(); return .cancel
        case .external: openOutside(url); return .cancel
        case .block: return .cancel
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard let base else { return .cancel }
        let http = response.response as? HTTPURLResponse
        let own = WebRules.sameOrigin(response.response.url, base)
        if response.isForMainFrame {
            guard own else { return .cancel }
            if let code = http?.statusCode {
                if code == 401 { sessionGone(); return .cancel }
                if code == 429 { fail("Too many requests. Wait a moment and try again."); return .cancel }
                if code >= 500 { fail("The server has a problem (\(code)). Try again shortly."); return .cancel }
            }
        }
        let attachment = http?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") ?? false
        if attachment || !response.canShowMIMEType { return own ? .download : .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if !checkingSession { failure = nil }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { fail("The page stopped working.") }

    private func failed(_ error: Error) {
        let e = error as NSError
        // Afbrudt af os selv (ny side, hentning af fil, link til browseren) er ikke en fejl
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        if e.domain == "WebKitErrorDomain" && e.code == 102 { return }
        fail(Self.text(e))
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }
}

// MARK: - Vinduer og dialoger

extension TerminalBrowser: WKUIDelegate {
    /// target=_blank og window.open: egne sider åbnes i samme visning, resten i systemets browser
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let base else { return nil }
        switch WebRules.decide(action.request.url, base: base, mainFrame: true) {
        case .allow: webView.load(action.request)
        case .login: sessionGone()
        case .external: openOutside(action.request.url)
        case .block: break
        }
        return nil
    }

    private func trusted(_ frame: WKFrameInfo) -> Bool { frame.isMainFrame && WebRules.sameOrigin(webView.url, base ?? URL(fileURLWithPath: "/")) }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {
        guard trusted(frame) else { return }
        let a = NSAlert()
        a.messageText = message
        a.addButton(withTitle: "OK")
        _ = await present(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool {
        guard trusted(frame) else { return false }
        let a = NSAlert()
        a.messageText = message
        a.addButton(withTitle: "OK")
        a.addButton(withTitle: "Cancel")
        return await present(a) == .alertFirstButtonReturn
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        guard trusted(frame), let window = webView.window else { return nil }
        let p = NSOpenPanel()
        p.allowsMultipleSelection = parameters.allowsMultipleSelection
        p.canChooseDirectories = parameters.allowsDirectories
        return await p.beginSheetModal(for: window) == .OK ? p.urls : nil
    }

    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision { .deny }
}

// MARK: - Filer (CSV)

extension TerminalBrowser: WKDownloadDelegate {
    /// Filen hentes til en midlertidig mappe og flyttes først til det valgte sted, når den er hel
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        guard let target = await chooseTarget(suggestedFilename) else { return nil }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        guard (try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)) != nil else { return nil }
        let temp = dir.appendingPathComponent("fil")
        downloads[ObjectIdentifier(download)] = (temp, target)
        return temp
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let d = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        defer { try? FileManager.default.removeItem(at: d.temp.deletingLastPathComponent()) }
        do { try Data(contentsOf: d.temp, options: .mappedIfSafe).write(to: d.target, options: .atomic) } catch { saveFailed() }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        // Ingen post = brugeren trykkede Cancel i gem-vinduet
        guard let d = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        try? FileManager.default.removeItem(at: d.temp.deletingLastPathComponent())
        saveFailed()
    }

    private func saveFailed() {
        let a = NSAlert()
        a.alertStyle = .warning
        a.messageText = "The file could not be saved."
        Task { _ = await present(a) }
    }
}

// MARK: - Visning

private struct WebHost: NSViewRepresentable {
    let webView: WKWebView
    func makeNSView(context: Context) -> WKWebView { webView }
    func updateNSView(_ view: WKWebView, context: Context) {}
}

extension Notification.Name {
    /// Cmd+R fra menuen, når en webside er valgt
    static let qsReloadWeb = Notification.Name("qs.genindlæs.web")
}

struct TerminalWebView: View {
    let path: String
    @Environment(AppModel.self) private var model
    @StateObject private var browser = TerminalBrowser()

    var body: some View {
        ZStack(alignment: .top) {
            WebHost(webView: browser.webView).opacity(browser.failure == nil ? 1 : 0)
            if let text = browser.failure {
                ContentUnavailableView {
                    Label("The page can't be shown", systemImage: "wifi.exclamationmark")
                } description: {
                    Text(text)
                } actions: {
                    Button("Try again") { browser.reload() }.controlSize(.large)
                }
            }
            if browser.loading {
                ProgressView(value: min(1, max(0.05, browser.progress))).progressViewStyle(.linear).controlSize(.mini)
                    .accessibilityLabel("Loading page")
            }
        }
        .background(QS.bg)
        // Kun navigation her. Opdatér ligger i skallens værktøjslinje og sender qsReloadWeb.
        .toolbar {
            ToolbarItemGroup(placement: .navigation) {
                Button { browser.webView.goBack() } label: { Label("Back", systemImage: "chevron.left") }
                    .disabled(!browser.canGoBack).help("Back")
                Button { browser.webView.goForward() } label: { Label("Forward", systemImage: "chevron.right") }
                    .disabled(!browser.canGoForward).help("Forward")
            }
        }
        .onAppear { browser.open(path, model: model) }
        .onChange(of: path) { _, new in browser.open(new, model: model) }
        .onDisappear { browser.stop() }
        .onReceive(NotificationCenter.default.publisher(for: .qsReloadWeb)) { _ in browser.reload() }
    }
}
#endif
