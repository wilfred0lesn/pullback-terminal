// Appens fælles tilstand uden for vinduet: valgt side, opdateringstakt, søvn/vågn og notifikationer.
import AppKit
import Combine
import Security
import SwiftUI

/// Login-nøgleringen har ingen nyere vej til at slå spørgsmålet fra. Kaldet er forældet, men virker, og går gennem en protokol,
/// så netop den ene advarsel ikke skjuler andre.
private protocol KeychainPrompts { static func turnOff() }
private enum LoginKeychain: KeychainPrompts {
    @available(macOS, deprecated: 10.10) static func turnOff() { SecKeychainSetUserInteractionAllowed(false) }
}

@MainActor @Observable final class Shell {
    static let mainWindowID = "main"
    static let alertsKey = "notifikationer"
    private static let placeKey = "valgtSide"

    let model: AppModel
    let demo: Bool
    /// Den valgte skærm. Demoen husker den ikke: den deler indstillinger med den rigtige app.
    var place: Screen? {
        didSet { if let place, !demo { UserDefaults.standard.set(place.saved, forKey: Self.placeKey) } }
    }
    /// Sættes af SwiftUI, så Dock-ikon, menulinje og notifikationer kan åbne vinduet igen
    @ObservationIgnored var openMain: (() -> Void)?

    @ObservationIgnored private var bag: Set<AnyCancellable> = []
    @ObservationIgnored private var activity: NSObjectProtocol?
    @ObservationIgnored private var asleep = false
    @ObservationIgnored private var windowOpen: Bool?
    @ObservationIgnored private var lastDashboard: Dashboard?
    @ObservationIgnored private var lastMt5: Mt5Watch?

    init() {
        demo = CommandLine.arguments.contains("--demo")
        // Uden udviklercertifikat er hver ny udgave en "ny" app for nøgleringen. Så ville macOS spørge om Mac'ens kode ved start.
        // I stedet læses den gamle session bare ikke, og brugeren logger ind igen, hvorefter den gemmes på ny.
        (LoginKeychain.self as any KeychainPrompts.Type).turnOff()
        model = demo ? AppModel.demo() : AppModel()
        place = (demo ? DemoData.screen : UserDefaults.standard.string(forKey: Self.placeKey).flatMap(Screen.init(saved:))) ?? .overview
        watchAlerts()
        // Demotal må aldrig stå i en rigtig widget
        if !demo {
            model.share(to: .shared) { g in
                WidgetSync.shared.changed(g)
                SpotlightIndex.shared.changed(g)
            }
        }
        // Genveje, Siri og Spotlight
        Door.model = { [weak self] in self?.model }
        Door.show = { [weak self] s in
            self?.place = s
            self?.showMain()
        }
        PullbackShortcuts.updateAppShortcutParameters()
    }

    func start() {
        let ws = NSWorkspace.shared.notificationCenter
        ws.publisher(for: NSWorkspace.willSleepNotification).sink { [weak self] _ in self?.setAsleep(true) }.store(in: &bag)
        ws.publisher(for: NSWorkspace.didWakeNotification).sink { [weak self] _ in self?.setAsleep(false) }.store(in: &bag)
        let nc = NotificationCenter.default
        for name in [NSWindow.didBecomeMainNotification, NSWindow.didMiniaturizeNotification, NSWindow.didDeminiaturizeNotification, NSWindow.willCloseNotification,
                     NSApplication.didHideNotification, NSApplication.didUnhideNotification] {
            // Ved willClose er vinduet stadig synligt, så der ses først efter i næste runde
            nc.publisher(for: name).receive(on: DispatchQueue.main).sink { [weak self] _ in self?.updatePace() }.store(in: &bag)
        }
        Notifier.shared.onOpen = { [weak self] in self?.showMain() }
        // Ældre udgaver viste websider i appen. Deres cookie slettes stadig ved log ud og 401.
        if !demo { TerminalWebStore.shared.follow(model) }
        updatePace()
        // Blev appen sidst afsluttet med lukket vindue, åbner SwiftUI det ikke selv igen
        Task {
            for _ in 0..<20 {
                try? await Task.sleep(for: .milliseconds(250))
                if let w = mainWindow {
                    if demo, let s = DemoData.size {
                        // Demoen deler indstillinger med den rigtige app og må ikke gemme sin størrelse dér
                        w.setFrameAutosaveName("")
                        w.setContentSize(NSSize(width: s.width, height: s.height))
                    }
                    return
                }
                if openMain != nil { return showMain() }
            }
        }
    }

    func showMain() {
        NSApp.unhide(nil)
        NSApp.activate()
        if let w = mainWindow { w.deminiaturize(nil); w.makeKeyAndOrderFront(nil) } else { openMain?() }
    }

    func refresh() {
        Task {
            async let own: Void = model.reload(place)
            await model.refresh()
            await own
        }
    }

    private var mainWindow: NSWindow? {
        NSApp.windows.first { $0.identifier?.rawValue.hasPrefix(Self.mainWindowID) == true && ($0.isVisible || $0.isMiniaturized) }
    }

    // MARK: Opdateringstakt

    private func setAsleep(_ on: Bool) { asleep = on; windowOpen = nil; updatePace() }

    /// Vindue fremme: normal takt. Lukket eller skjult: modellens rolige takt til menulinjen. Søvn: ingenting.
    private func updatePace() {
        if asleep {
            release()
            return model.setActive(false)
        }
        let open = mainWindow != nil && !NSApp.isHidden
        guard open != windowOpen else { return }
        windowOpen = open
        model.setReducedPolling(!open)
        model.setActive(true)
        release()
        // Uden denne ville App Nap udskyde uret, så "luk position" kunne komme for sent. Mac'en må stadig gå i dvale.
        if !open, !demo { activity = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Watching signals and MT5") }
    }

    private func release() {
        if let activity { ProcessInfo.processInfo.endActivity(activity) }
        activity = nil
    }

    /// Når menulinjens vindue åbnes, må tallene ikke være et minut gamle
    func refreshIfStale() {
        guard !demo, model.phase == .loggedIn, Date().timeIntervalSince(model.lastUpdated ?? .distantPast) > 20 else { return }
        Task { await model.refresh() }
    }

    // MARK: Notifikationer

    /// Skallen sammenligner selv i stedet for at bruge model.onAlerts: den sender også alt aktuelt ved første hentning,
    /// og her skal første hentning kun være udgangspunktet.
    private func watchAlerts() {
        guard !demo else { return }
        model.listen { [weak self] change in
            guard let self else { return }
            switch change {
            case .dashboard(let d):
                let old = lastDashboard
                lastDashboard = d
                notify(AlertRules.events(old: old, new: d, oldMt5: nil, newMt5: nil), first: old == nil)
            case .mt5(let m):
                let old = lastMt5
                lastMt5 = m
                notify(AlertRules.events(old: nil, new: nil, oldMt5: old, newMt5: m), first: old == nil)
            case .phase(let p):
                // Ny bruger = nyt udgangspunkt
                if p != .loggedIn { lastDashboard = nil; lastMt5 = nil }
            }
        }
    }

    private func notify(_ events: [AppAlert], first: Bool) {
        guard !events.isEmpty else { return }
        if first {
            // Gammel tilstand huskes som set, så den heller ikke kommer ved næste hentning
            Notifier.shared.remember(events.map(\.id))
        } else if UserDefaults.standard.bool(forKey: Self.alertsKey) {
            Notifier.shared.send(events)
        }
    }
}
