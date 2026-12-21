// iOS-udgaven af TerminalWebView. Reglerne for adresser (WebRules) og login-cookien (TerminalWebStore) er fælles
// og ligger i Shared/Screens/TerminalWebView.swift. Ingen JS-broer: siden kan ikke kalde ind i appen.
import SwiftUI
import UIKit
import WebKit

// MARK: - Browser

@MainActor final class TerminalBrowser: NSObject, ObservableObject {
    @Published private(set) var loading = false
    @Published private(set) var canGoBack = false
    @Published private(set) var canGoForward = false
    @Published private(set) var failure: String?

    let webView: WKWebView
    private weak var model: AppModel?
    private var base: URL?
    private var path = "/"
    /// Det der sidst blev åbnet. Skift af fane må ikke hente siden forfra.
    private var opened: (path: String, session: String)?
    private var observers: [NSKeyValueObservation] = []
    private var opening: Task<Void, Never>?
    private var checkingSession = false
    /// Igangværende hentninger: den midlertidige fil, som deles bagefter
    private var downloads: [ObjectIdentifier: URL] = [:]

    override init() {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = TerminalWebStore.shared.store
        c.allowsInlineMediaPlayback = true
        c.preferences.isElementFullscreenEnabled = true
        c.preferences.javaScriptCanOpenWindowsAutomatically = false
        webView = WKWebView(frame: .zero, configuration: c)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.backgroundColor = .black
        webView.underPageBackgroundColor = .black
        // Stryg fra kanten går tilbage i appen. Siden har sine egne knapper.
        webView.allowsBackForwardNavigationGestures = false
        observers = [
            webView.observe(\.isLoading) { [weak self] w, _ in MainActor.assumeIsolated { self?.loading = w.isLoading } },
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

    /// Siden kommer frem. Er den allerede hentet med samme login, bliver den stående.
    func show(_ path: String, model: AppModel) {
        if failure == nil, webView.url != nil, let opened, opened.path == path, opened.session == model.sessionCookie()?.value { return }
        open(path, model: model)
    }

    func open(_ path: String, model: AppModel) {
        self.model = model
        self.path = path
        TerminalWebStore.shared.follow(model)
        opening?.cancel()
        failure = nil
        opened = nil
        guard let base = model.serverURL, let host = base.host, let cookie = model.sessionCookie(),
              let url = URL(string: path, relativeTo: base)?.absoluteURL, WebRules.sameOrigin(url, base) else {
            fail("Log in to your terminal to open this page.")
            return
        }
        self.base = base
        loading = true
        opening = Task { [weak self] in
            // Cookien skal ligge der FØR første kald, ellers sender serveren os til /login
            await TerminalWebStore.shared.install(cookie, host: host)
            guard !Task.isCancelled, let self else { return }
            self.opened = (path, cookie.value)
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
            if model.phase == .loggedIn { fail("This page could not use your login. Try again, or log out and back in.") }
        }
    }

    private func openOutside(_ url: URL?) {
        guard let url, let s = url.scheme?.lowercased(), s == "https" || s == "http" else { return }
        UIApplication.shared.open(url)
    }

    /// Den øverste skærm i appens vindue. nil = siden er ikke fremme, og så vises intet.
    private var presenter: UIViewController? {
        var top = webView.window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }

    /// false = Annullér, eller at der ikke kunne spørges
    private func ask(_ text: String, cancel: Bool) async -> Bool {
        guard let presenter, !presenter.isBeingDismissed else { return false }
        return await withCheckedContinuation { done in
            let a = UIAlertController(title: nil, message: text, preferredStyle: .alert)
            if cancel { a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in done.resume(returning: false) }) }
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in done.resume(returning: true) })
            presenter.present(a, animated: true)
        }
    }

    static func danish(_ e: NSError) -> String {
        guard e.domain == NSURLErrorDomain else { return "The page could not be shown." }
        return switch e.code {
        case NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost: "No internet connection."
        case NSURLErrorTimedOut: "The server took too long to respond."
        case NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed, NSURLErrorCannotConnectToHost: "Cannot reach the server."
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
                if code >= 500 { fail("The server has a problem (\(code)). Try again soon."); return .cancel }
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
        fail(Self.danish(e))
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
        _ = await ask(message, cancel: false)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool {
        guard trusted(frame) else { return false }
        return await ask(message, cancel: true)
    }

    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision { .deny }
}

// MARK: - Filer (CSV)

extension TerminalBrowser: WKDownloadDelegate {
    /// Filen hentes til en midlertidig mappe og gives videre med iOS' delingsark, når den er hel
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        guard (try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)) != nil else { return nil }
        // Kun selve navnet, aldrig en sti
        let name = (suggestedFilename as NSString).lastPathComponent
        let file = dir.appendingPathComponent(name.isEmpty || name.hasPrefix(".") || name == "/" ? "file" : name)
        downloads[ObjectIdentifier(download)] = file
        return file
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        guard let presenter else { return Self.discard(file) }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, _, _, _ in Self.discard(file) }
        // iPad kræver et sted at pege hen
        sheet.popoverPresentationController?.sourceView = webView
        sheet.popoverPresentationController?.sourceRect = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
        sheet.popoverPresentationController?.permittedArrowDirections = []
        presenter.present(sheet, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard let file = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        Self.discard(file)
        Task { _ = await ask("The file could not be downloaded.", cancel: false) }
    }

    private nonisolated static func discard(_ file: URL) { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
}

// MARK: - Visning

private struct WebHost: UIViewRepresentable {
    let webView: WKWebView
    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

struct TerminalWebView: View {
    let path: String
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var shell: PhoneShell
    @State private var visible = false
    @StateObject private var browser = TerminalBrowser()

    var body: some View {
        ZStack {
            QS.bg
            // Siden ruller ind under fanebladene; WebKit lægger selv luft til
            WebHost(webView: browser.webView).ignoresSafeArea(.container, edges: .bottom).opacity(browser.failure == nil ? 1 : 0)
            if let text = browser.failure {
                VStack(spacing: 12) {
                    Image(systemName: "wifi.exclamationmark").font(.largeTitle).foregroundStyle(QS.mute).accessibilityHidden(true)
                    Text(text).foregroundStyle(QS.ink).multilineTextAlignment(.center)
                    Button("Try again") { browser.reload() }.buttonStyle(.bordered)
                }
                .padding(24)
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if browser.canGoBack {
                    Button { browser.webView.goBack() } label: { Image(systemName: "chevron.left") }.accessibilityLabel("Previous page")
                }
                if browser.canGoForward {
                    Button { browser.webView.goForward() } label: { Image(systemName: "chevron.right") }.accessibilityLabel("Next page")
                }
                Button { browser.loading ? browser.stop() : browser.reload() } label: { Image(systemName: browser.loading ? "xmark" : "arrow.clockwise") }
                    .accessibilityLabel(browser.loading ? "Stop" : "Reload")
            }
        }
        .onAppear { visible = true; browser.show(path, model: model) }
        .onChange(of: path) { _, new in browser.open(new, model: model) }
        .onChange(of: shell.webReloads) { _, _ in if visible { browser.reload() } }
        .onDisappear { visible = false }
    }
}
