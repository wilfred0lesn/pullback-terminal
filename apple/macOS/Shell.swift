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
    /// Det valgte sted. Demoen husker det ikke: den deler indstillinger med den rigtige app.
    var place: Place {
        didSet { if !demo { UserDefaults.standard.set(place.saved, forKey: Self.placeKey) } }
    }
    /// Det valgte par, fælles for alle ark
    let chosen = Chosen()
    /// Markedet i plader ligger over arket
    var welcome: Bool
    /// Nøglen til stregerne og genvejene er åben
    var help = false
    /// Tæller op, hver gang kommandolinjen skal have markøren
    private(set) var asked = 0
    /// Slags ark, der er fremme. Afgør, om pil op og ned skifter par.
    @ObservationIgnored var kind = SheetKind.long
    @ObservationIgnored private var keys: Any?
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
        place = (demo ? DemoData.screen.map(Place.screen) : UserDefaults.standard.string(forKey: Self.placeKey).flatMap(Place.init(saved:))) ?? .screen(.overview)
        // Én gang pr. start. En demo, der er bedt om en bestemt skærm, går direkte derhen.
        welcome = !demo || DemoData.screen == nil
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
            self?.go(.screen(s))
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
        keys = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] e in
            nonisolated(unsafe) let event = e
            return MainActor.assumeIsolated { self?.key(event) ?? false } ? nil : e
        }
        Notifier.shared.onOpen = { [weak self] in self?.welcome = false; self?.showMain() }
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

    /// Gå til et sted. Velkomsten viger, for brugeren har bedt om noget bestemt.
    func go(_ p: Place) { welcome = false; help = false; place = p.merged }
    func ask() { welcome = false; help = false; asked += 1 }

    /// Det sted, der faktisk vises. Signalerne står på Market, og et gemt sted, brugeren ikke må se, bliver til Overview.
    var shown: Place { place == .screen(.signals) ? .market : place.allowed(model.isOwner) ? place : .screen(.overview) }
    var sym: String { chosen.sym(model.dashboard, account: model.selectedAccount) }
    /// Vælg et par. Viser arket ikke et par, går det til tegningen.
    func show(pair: String) {
        chosen.picked = pair
        if shown != .screen(.overview), shown != .market { go(.screen(.overview)) }
    }
    func step(_ by: Int) {
        let all = Pairs.all.map(\.sym), i = all.firstIndex(of: sym) ?? 0
        chosen.picked = all[(i + by + all.count) % all.count]
    }

    // MARK: Taster uden ⌘

    /// Velkomstens "en hvilken som helst tast", og / ? og pil op og ned. Skrives der i et felt, røres ingenting. Sand = tasten er brugt.
    func key(_ e: NSEvent) -> Bool {
        guard let w = e.window, w === mainWindow, w.attachedSheet == nil, model.phase == .loggedIn, e.modifierFlags.isDisjoint(with: [.command, .control, .option]) else { return false }
        if welcome {
            // Tab går stadig mellem knapperne
            guard e.keyCode != 48 else { return false }
            if !e.isARepeat { welcome = false }
            return true
        }
        if help {
            // Nøglen ligger over arket. Kun Esc og ? virker, Tab og Return hører til dens knap, og resten må ikke ramme arket bagved.
            if e.keyCode == 53 || e.charactersIgnoringModifiers == "?" { help = false; return true }
            return ![48, 36, 76, 49].contains(e.keyCode)
        }
        guard !(w.firstResponder is NSText) else { return false }
        switch (e.charactersIgnoringModifiers ?? "", e.keyCode) {
        case ("/", _): ask()
        case ("?", _): help.toggle()
        case (_, 125) where kind == .drawing: step(1)
        case (_, 126) where kind == .drawing: step(-1)
        default: return false
        }
        return true
    }

    func showMain() {
        NSApp.unhide(nil)
        NSApp.activate()
        if let w = mainWindow { w.deminiaturize(nil); w.makeKeyAndOrderFront(nil) } else { openMain?() }
    }

    func refresh() {
        Task {
            async let own: Void = model.reload(place.screen)
            async let market: Void = shown == .market ? model.desk.loadChart(day: model.dashboard?.freshness.value?.lastClosed) : ()
            await model.refresh()
            _ = await (own, market)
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
