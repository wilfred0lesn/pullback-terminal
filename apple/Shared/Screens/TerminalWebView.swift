// Terminalens tunge sider (Lab, Min kant, Aktier osv.) i en indbygget webvisning med appens eget login. Fælles for Mac, iPhone og iPad.
// Kun terminalens egen vært vises her (se Core/WebRules.swift). Ingen JS-broer: siden kan ikke kalde ind i appen.
import SwiftUI
import UniformTypeIdentifiers
import WebKit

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

// MARK: - Browser

@MainActor @Observable final class TerminalBrowser {
    /// Laves først, når en side skal vises. SwiftUI må gerne lave flere TerminalBrowser, end den bruger.
    private(set) var page: WebPage?
    private(set) var failure: String?
    /// Cookien lægges ind, og siden er ikke begyndt at hente endnu
    private var preparing = false
    var loading: Bool { failure == nil && (preparing || page?.isLoading == true) }
    var canGoBack: Bool { page?.backForwardList.backList.isEmpty == false }
    var canGoForward: Bool { page?.backForwardList.forwardList.isEmpty == false }

    struct Question: Equatable { let text: String; let canCancel: Bool }
    private(set) var question: Question?
    struct FileRequest: Equatable { let many, folders: Bool }
    private(set) var fileRequest: FileRequest?
    /// En hentet fil, der venter på, at brugeren vælger, hvor den skal ligge
    private(set) var file: SavedFile?

    /// Kan skiftes ud i test, så en test aldrig åbner brugerens browser
    @ObservationIgnored var openURL: (URL) -> Void = { url in
        #if os(macOS)
        NSWorkspace.shared.open(url)
        #else
        UIApplication.shared.open(url)
        #endif
    }
    /// Er siden ikke fremme, må den ikke spørge om noget
    @ObservationIgnored var visible = false { didSet { if !visible { reply(false); pick([]); file = nil } } }

    @ObservationIgnored private weak var model: AppModel?
    @ObservationIgnored private var base: URL?
    @ObservationIgnored private var path = "/"
    /// Det der sidst blev åbnet. Skift af fane må ikke hente siden forfra.
    @ObservationIgnored private var opened: (path: String, session: String)?
    /// Sidst godkendte adresse i hovedrammen. WebKit siger ikke selv, om et svar hører til den eller til en indlejret ramme.
    @ObservationIgnored private var mainURL: URL?
    @ObservationIgnored private var opening: Task<Void, Never>?
    @ObservationIgnored private var watching: [Task<Void, Never>] = []
    @ObservationIgnored private var checkingSession = false
    @ObservationIgnored private var answer: CheckedContinuation<Bool, Never>?
    @ObservationIgnored private var picked: CheckedContinuation<[URL], Never>?

    isolated deinit {
        watching.forEach { $0.cancel() }
        opening?.cancel()
        answer?.resume(returning: false)
        picked?.resume(returning: [])
    }

    private func makePage() -> WebPage {
        if let page { return page }
        var c = WebPage.Configuration()
        c.websiteDataStore = TerminalWebStore.shared.store
        c.deviceSensorAuthorization = .init(decision: .deny)
        #if os(iOS)
        c.mediaPlaybackBehavior = .allowsInlinePlayback
        #endif
        c.userContentController.addUserScript(Self.shim)
        c.userContentController.addUserScript(WKUserScript(source: WebRules.hideHeader, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let page = WebPage(configuration: c, navigationDecider: Decider(browser: self), dialogPresenter: Dialogs(browser: self))
        watching = [
            Task { [weak self] in
                // Strømmen slutter ved hver fejl og skal derfor startes igen
                while !Task.isCancelled {
                    do {
                        for try await _ in page.navigations {}
                        return
                    } catch WebPage.NavigationError.pageClosed { return } catch { self?.failed(error) }
                }
            },
            // Next skifter side uden en rigtig navigation (router.replace("/login") ved log ud), så adressen følges også
            Task { [weak self] in
                for await url in Observations({ page.url }) {
                    guard let self else { return }
                    if let url, let base, WebRules.decide(url, base: base, mainFrame: true) == .login { sessionGone() }
                }
            },
        ]
        self.page = page
        return page
    }

    /// WebPage har ingen plads til to ting, som siderne bruger, så de oversættes her til almindelige links, der går gennem reglerne:
    /// window.open (ellers sker der intet) og navnet på en fil, siden selv laver (WebKit oplyser det ikke).
    /// Scriptet sender intet til appen. Det er appen, der læser navnet, når en hentning er godkendt.
    private static let shim = WKUserScript(source: """
    (() => {
      window.open = (url) => {
        if (!url || !navigator.userActivation?.isActive) return null;
        const a = document.createElement("a");
        a.href = url; a.target = "_blank"; a.rel = "noopener"; a.click();
        return null;
      };
      const names = {}, click = HTMLAnchorElement.prototype.click;
      Object.defineProperty(window, "__fileNames", { value: names });
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) names[this.href] = this.download;
        return click.call(this);
      };
    })();
    """, injectionTime: .atDocumentStart, forMainFrameOnly: false)

    // MARK: Åbn og luk

    /// Siden kommer frem. Er den allerede hentet med samme login, bliver den stående.
    func show(_ path: String, model: AppModel) {
        if failure == nil, page?.url != nil, let opened, opened.path == path, opened.session == model.sessionCookie()?.value { return }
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
        preparing = true
        let page = makePage()
        opening = Task { [weak self] in
            // Cookien skal ligge der FØR første kald, ellers sender serveren os til /login
            await TerminalWebStore.shared.install(cookie, host: host)
            guard !Task.isCancelled, let self else { return }
            opened = (path, cookie.value)
            preparing = false
            page.load(URLRequest(url: url, timeoutInterval: 30))
        }
    }

    func reload() {
        guard let model else { return }
        // Efter en fejl hentes siden forfra med en frisk cookie
        if failure == nil, let page, page.url != nil { page.reload() } else { open(path, model: model) }
    }

    func stop() { opening?.cancel(); preparing = false; page?.stopLoading() }

    func goBack() { go(page?.backForwardList.backList.last) }
    func goForward() { go(page?.backForwardList.forwardList.first) }
    private func go(_ item: WebPage.BackForwardList.Item?) {
        guard let item else { return }
        failure = nil
        page?.load(item)
    }

    // MARK: Fejl

    private func fail(_ text: String) { failure = text; preparing = false }

    /// Siden endte på /login. Er cookien væk, loggede brugeren selv ud på siden. Ellers spørges serveren (401 → login i appen).
    private func sessionGone() {
        guard !checkingSession, let model else { return }
        checkingSession = true
        page?.stopLoading()
        failure = "Checking your login…"
        Task {
            if await TerminalWebStore.shared.hasCookie(LiveAPI.cookieName) { await model.refresh() } else { await model.logout() }
            checkingSession = false
            if model.phase == .loggedIn { fail("This page could not use your login. Try again, or log out and back in.") }
        }
    }

    private func failed(_ error: any Error) {
        switch error {
        case WebPage.NavigationError.failedProvisionalNavigation(let e): failed(e as NSError)
        case WebPage.NavigationError.webContentProcessTerminated: fail("The page stopped working.")
        case is WebPage.NavigationError: fail("The page could not be loaded.")
        default: failed(error as NSError)
        }
    }

    private func failed(_ e: NSError) {
        // Afbrudt af os selv (ny side, hentning af fil, link til browseren) er ikke en fejl
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        if e.domain == "WebKitErrorDomain" && e.code == 102 { return }
        fail(Self.text(e))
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

    // MARK: Navigation

    fileprivate func decide(_ action: WebPage.NavigationAction) -> WKNavigationActionPolicy {
        guard let base else { return .cancel }
        let url = action.request.url
        if action.shouldPerformDownload {
            if let url, WebRules.mayDownload(url, base: base) { save(url) }
            return .cancel
        }
        // Uden ramme er det et nyt vindue (target=_blank): egne sider åbnes i samme visning, resten i systemets browser
        let window = action.target == nil
        switch WebRules.decide(url, base: base, mainFrame: action.target?.isMainFrame ?? true) {
        case .allow:
            if window { page?.load(action.request); return .cancel }
            if action.target?.isMainFrame == true { mainURL = url }
            return .allow
        case .login: sessionGone()
        case .external: if let url { openURL(url) }
        case .block: break
        }
        return .cancel
    }

    fileprivate func decide(_ response: WebPage.NavigationResponse) -> WKNavigationResponsePolicy {
        guard let base else { return .cancel }
        let url = response.response.url, http = response.response as? HTTPURLResponse
        let own = WebRules.sameOrigin(url, base)
        if WebRules.samePage(url, mainURL) {
            guard own else { return .cancel }
            if let code = http?.statusCode {
                if code == 401 { sessionGone(); return .cancel }
                if code == 429 { fail("Too many requests. Wait a moment and try again."); return .cancel }
                if code >= 500 { fail("The server has a problem (\(code)). Try again shortly."); return .cancel }
            }
        }
        let attachment = http?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") ?? false
        if attachment || !response.canShowMimeType {
            if own, let url { save(url, name: response.response.suggestedFilename) }
            return .cancel
        }
        return .allow
    }

    // MARK: Filer (CSV og billeder)

    /// WebPage henter ikke selv filer. Appen læser derfor indholdet i sin egen, adskilte verden, som sidens scripts ikke kan nå.
    private func save(_ url: URL, name: String? = nil) {
        guard let page, visible else { return }
        Task {
            do {
                // Først indholdet: siden glemmer sin blob igen efter et sekund
                let read = """
                const r = await fetch(url);
                if (!r.ok) throw new Error("status");
                const bytes = new Uint8Array(await r.arrayBuffer());
                let s = "";
                for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
                return btoa(s);
                """
                let coded = try await page.callJavaScript(read, arguments: ["url": url.absoluteString], contentWorld: .defaultClient) as? String
                guard let data = coded.flatMap({ Data(base64Encoded: $0) }) else { throw CocoaError(.fileReadUnknown) }
                let given = try? await page.callJavaScript("return window.__fileNames?.[url]", arguments: ["url": url.absoluteString], contentWorld: .page) as? String
                if visible { file = SavedFile(name: WebRules.fileName(given ?? name ?? (url.scheme == "blob" ? nil : url.lastPathComponent)), data: data) }
            } catch { saveFailed() }
        }
    }

    func saved(_ result: Result<URL, any Error>) {
        file = nil
        if case .failure = result { saveFailed() }
    }

    func dropFile() { file = nil }

    private func saveFailed() { Task { _ = await ask("The file could not be saved.", canCancel: false) } }

    // MARK: Spørgsmål fra siden

    private func trusted(_ frame: WebPage.FrameInfo) -> Bool { base.map { frame.isMainFrame && WebRules.sameOrigin(page?.url, $0) } ?? false }

    fileprivate func ask(_ text: String, from frame: WebPage.FrameInfo, canCancel: Bool) async -> Bool {
        trusted(frame) ? await ask(text, canCancel: canCancel) : false
    }

    /// false = Cancel, eller at der ikke kunne spørges
    private func ask(_ text: String, canCancel: Bool) async -> Bool {
        guard visible, answer == nil else { return false }
        return await withCheckedContinuation {
            answer = $0
            question = Question(text: text, canCancel: canCancel)
        }
    }

    func reply(_ ok: Bool) {
        question = nil
        answer?.resume(returning: ok)
        answer = nil
    }

    fileprivate func files(_ p: WKOpenPanelParameters, from frame: WebPage.FrameInfo) async -> [URL] {
        guard trusted(frame), visible, picked == nil else { return [] }
        return await withCheckedContinuation {
            picked = $0
            fileRequest = FileRequest(many: p.allowsMultipleSelection, folders: p.allowsDirectories)
        }
    }

    /// Tom liste = intet valgt
    func pick(_ urls: [URL]) {
        fileRequest = nil
        picked?.resume(returning: urls)
        picked = nil
    }
}

/// Holder browseren svagt, for siden ejer sin beslutter, og browseren ejer siden
private struct Decider: WebPage.NavigationDeciding {
    weak var browser: TerminalBrowser?
    func decidePolicy(for action: WebPage.NavigationAction, preferences _: inout WebPage.NavigationPreferences) async -> WKNavigationActionPolicy { browser?.decide(action) ?? .cancel }
    func decidePolicy(for response: WebPage.NavigationResponse) async -> WKNavigationResponsePolicy { browser?.decide(response) ?? .cancel }
}

private struct Dialogs: WebPage.DialogPresenting {
    weak var browser: TerminalBrowser?
    func handleJavaScriptAlert(message: String, initiatedBy frame: WebPage.FrameInfo) async { _ = await browser?.ask(message, from: frame, canCancel: false) }
    func handleJavaScriptConfirm(message: String, initiatedBy frame: WebPage.FrameInfo) async -> WebPage.JavaScriptConfirmResult {
        await browser?.ask(message, from: frame, canCancel: true) == true ? .ok : .cancel
    }
    func handleFileInputPrompt(parameters: WKOpenPanelParameters, initiatedBy frame: WebPage.FrameInfo) async -> WebPage.FileInputPromptResult {
        let urls = await browser?.files(parameters, from: frame) ?? []
        return urls.isEmpty ? .cancel : .selected(urls)
    }
}

struct SavedFile: FileDocument {
    static let readableContentTypes: [UTType] = [.commaSeparatedText, .json, .png, .plainText, .data]
    var name: String
    var data: Data
    /// Kun typer fra listen, ellers vil systemet ikke gemme filen
    var type: UTType { UTType(filenameExtension: (name as NSString).pathExtension).flatMap { Self.readableContentTypes.contains($0) ? $0 : nil } ?? .data }

    init(name: String, data: Data) { self.name = name; self.data = data }
    init(configuration: ReadConfiguration) throws { self.init(name: "", data: configuration.file.regularFileContents ?? Data()) }
    func fileWrapper(configuration _: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}

// MARK: - Visning

extension Notification.Name {
    /// Opdatér (Cmd+R), når en webside er valgt
    static let qsReloadWeb = Notification.Name("qs.genindlæs.web")
}

struct TerminalWebView: View {
    let path: String
    @Environment(AppModel.self) private var model
    @State private var browser = TerminalBrowser()

    var body: some View {
        ZStack(alignment: .top) {
            QS.bg
            if let page = browser.page {
                WebView(page)
                    .webViewContentBackground(.hidden)
                    .webViewElementFullscreenBehavior(.enabled)
                    #if os(macOS)
                    .webViewBackForwardNavigationGestures(.enabled)
                    #else
                    // Stryg fra kanten går tilbage i appen. Siden har sine egne knapper.
                    .webViewBackForwardNavigationGestures(.disabled)
                    // Siden ruller ind under fanebladene; WebKit lægger selv luft til
                    .ignoresSafeArea(.container, edges: .bottom)
                    #endif
                    .opacity(browser.failure == nil ? 1 : 0)
                    .accessibilityHidden(browser.failure != nil)
            }
            if let text = browser.failure {
                PageNote(title: "Page not shown", text: text) {
                    Button("Try again") { browser.reload() }.buttonStyle(PressStyle()).qsText(16, .semibold).foregroundStyle(QS.bone).frame(minHeight: 44)
                }
            }
            #if os(macOS)
            if browser.loading {
                ProgressView(value: min(1, max(0.05, browser.page?.estimatedProgress ?? 0))).progressViewStyle(.linear).controlSize(.mini)
                    .accessibilityLabel("Loading page")
            }
            #endif
        }
        .toolbar { WebToolbar(browser: browser) }
        .modifier(WebDialogs(browser: browser))
        .onAppear { browser.visible = true; browser.show(path, model: model) }
        .onChange(of: path) { _, new in browser.open(new, model: model) }
        .onDisappear {
            browser.visible = false
            #if os(macOS)
            browser.stop()
            #endif
        }
        .onReceive(NotificationCenter.default.publisher(for: .qsReloadWeb)) { _ in if browser.visible { browser.reload() } }
    }
}

private struct WebToolbar: ToolbarContent {
    let browser: TerminalBrowser

    var body: some ToolbarContent {
        #if os(macOS)
        // Kun navigation her. Opdatér ligger i skallens værktøjslinje og sender qsReloadWeb.
        ToolbarItemGroup(placement: .navigation) {
            Button { browser.goBack() } label: { Label("Back", systemImage: "chevron.left") }.disabled(!browser.canGoBack).help("Back")
            Button { browser.goForward() } label: { Label("Forward", systemImage: "chevron.right") }.disabled(!browser.canGoForward).help("Forward")
        }
        #else
        ToolbarItemGroup(placement: .topBarTrailing) {
            if browser.canGoBack {
                Button { browser.goBack() } label: { Image(systemName: "chevron.left") }.accessibilityLabel("Previous page")
            }
            if browser.canGoForward {
                Button { browser.goForward() } label: { Image(systemName: "chevron.right") }.accessibilityLabel("Next page")
            }
            Button { browser.loading ? browser.stop() : browser.reload() } label: { Image(systemName: browser.loading ? "xmark" : "arrow.clockwise") }
                .accessibilityLabel(browser.loading ? "Stop" : "Reload")
        }
        #endif
    }
}

/// Sidens spørgsmål og filer i systemets egne vinduer
private struct WebDialogs: ViewModifier {
    let browser: TerminalBrowser

    func body(content: Content) -> some View {
        content
            // Knapperne svarer selv. Bindingen må ikke, for så kunne et OK nå frem som Cancel.
            .alert(browser.question?.text ?? "", isPresented: Binding { browser.question != nil } set: { _ in }) {
                if browser.question?.canCancel == true { Button("Cancel", role: .cancel) { browser.reply(false) } }
                Button("OK") { browser.reply(true) }.keyboardShortcut(.defaultAction)
            }
            .fileImporter(isPresented: Binding { browser.fileRequest != nil } set: { _ in }, allowedContentTypes: browser.fileRequest?.folders == true ? [.item, .folder] : [.item],
                          allowsMultipleSelection: browser.fileRequest?.many == true) { result in
                browser.pick(((try? result.get()) ?? []).compactMap(Self.copy))
            } onCancellation: { browser.pick([]) }
            .background {
                // To filvinduer på samme visning ophæver hinanden, så det andet får sin egen
                Color.clear.fileExporter(isPresented: Binding { browser.file != nil } set: { _ in }, document: browser.file, contentTypes: [browser.file?.type ?? .data], defaultFilename: browser.file?.name) {
                    browser.saved($0)
                } onCancellation: { browser.dropFile() }
            }
    }

    /// Adgangen til en valgt fil gælder kun her. WebKit læser den senere og får derfor en kopi, som systemet selv rydder op.
    private static func copy(_ url: URL) -> URL? {
        let open = url.startAccessingSecurityScopedResource()
        defer { if open { url.stopAccessingSecurityScopedResource() } }
        let dir = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory), to = dir.appending(path: url.lastPathComponent)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try FileManager.default.copyItem(at: url, to: to)
            return to
        } catch { return nil }
    }
}
