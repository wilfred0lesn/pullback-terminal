// Appens fælles tilstand uden for skærmene: valgt side, opdateringstakt, beskeder og hentning i baggrunden.
import BackgroundTasks
import SwiftUI
import UIKit

enum Place: Hashable {
    case screen(Screen), web(String), settings
    /// Listen under "More". Findes ikke på en bred iPad, hvor sidebjælken gør det samme.
    case more
}

@MainActor @Observable final class PhoneShell {
    /// Laves først, når den bruges. iOS kan forvarme appen før første oplåsning, hvor Keychain ikke kan læses endnu.
    static let shared = PhoneShell()

    /// Står også i Info.plist under BGTaskSchedulerPermittedIdentifiers (project.yml)
    nonisolated static let refreshTask = "dk.pullback.terminal.refresh"
    /// Hver dashboard-hentning er tung for databasen, så baggrunden beder højst om én hver halve time
    private static let refreshEvery: TimeInterval = 30 * 60
    private static let alertsKey = "notifikationer"

    let model: AppModel
    let demo: Bool
    var place: Place = .screen(.overview)
    /// Tæller op, når en notifikation eller knap vil et bestemt sted hen, også hvis `place` allerede står der
    private(set) var jumps = 0
    struct Feedback: Equatable { var count = 0; var ok = true }
    private(set) var feedback = Feedback()
    private(set) var alertsOn: Bool
    /// Brugeren har slået beskeder til her, men de er slået fra i iOS
    private(set) var alertsBlocked = false

    /// Laves først, når skærmen skal vises. I baggrunden før første oplåsning kan indstillingen for låsen ikke læses.
    @ObservationIgnored lazy var lock = AppLock(demo: demo)

    private init() {
        demo = CommandLine.arguments.contains("--demo")
        model = demo ? AppModel.demo() : AppModel()
        alertsOn = !demo && UserDefaults.standard.bool(forKey: Self.alertsKey)
        if demo { place = Self.demoPlace() }
        connectAlerts()
        // Demotal må aldrig stå i en rigtig widget. I simulatoren må de gerne, så widgets kan prøves uden server.
        #if targetEnvironment(simulator)
        shareGlance()
        #else
        if !demo { shareGlance() }
        #endif
        guard !demo else { return }
        Notifier.shared.onOpen = { [weak self] id in self?.open(alert: id) }
        // Uden login er der intet at hente i baggrunden
        model.listen { change in
            if case .phase(let p) = change, p != .loggedIn { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.refreshTask) }
        }
    }

    private func shareGlance() {
        model.share(to: .shared) { g in
            WidgetSync.shared.changed(g)
            SessionTracker.shared.changed(g)
            SpotlightIndex.shared.changed(g)
        }
    }

    /// Kun til skærmbilleder: `--demo --screen signals`
    private static func demoPlace() -> Place {
        let a = CommandLine.arguments
        guard let i = a.firstIndex(of: "--screen"), a.indices.contains(i + 1) else { return .screen(.overview) }
        if a[i + 1] == "settings" { return .settings }
        if a[i + 1] == "more" { return .more }
        return Screen(rawValue: a[i + 1]).map { .screen($0) } ?? .screen(.overview)
    }

    // MARK: Takt

    func scene(_ phase: ScenePhase) {
        // Kun mens appen er helt fremme. Hver hentning koster på serveren.
        model.setActive(phase == .active)
        if phase == .active { Task { await checkPermission() } }
        if phase == .background { schedule() }
    }

    /// Brugeren har selv bedt om nye tal. Kun her mærkes resultatet; den faste opdatering er lydløs.
    func refresh() async {
        guard model.phase == .loggedIn else { return }
        if case .web = place { return NotificationCenter.default.post(name: .qsReloadWeb, object: nil) }
        let before = model.lastUpdated
        await model.refresh()
        if place == .screen(.news) { await model.refreshNews() }
        let ok = model.notice == nil && model.lastUpdated != nil && model.lastUpdated != before
        feedback = Feedback(count: feedback.count + 1, ok: ok)
    }

    // MARK: Beskeder

    /// Uden modtager husker modellen intet, så en besked går ikke tabt, mens beskeder er slået fra
    private func connectAlerts() {
        model.onAlerts = alertsOn ? { Notifier.shared.send($0) } : nil
    }

    func setAlerts(_ on: Bool) async {
        guard !demo else { return }
        let ok = on ? await Notifier.shared.requestPermission() : false
        alertsBlocked = on && !ok
        alertsOn = ok
        UserDefaults.standard.set(ok, forKey: Self.alertsKey)
        connectAlerts()
        if !wantsBackground { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.refreshTask) }
    }

    func checkPermission() async {
        guard !demo, alertsOn || alertsBlocked else { return }
        let ok = await Notifier.shared.allowed()
        alertsBlocked = !ok
    }

    private func open(alert id: String) {
        go(.screen(id.hasPrefix("signal-") ? .signals : id.hasPrefix("exit-") ? .accounts : .overview))
    }

    /// Gå til en side fra en notifikation, en genvej eller en knap på Overblik
    func go(_ p: Place) { place = p; jumps += 1 }

    // MARK: Baggrund

    /// Til beskeder, og så en kørende Live Activity kan følge med og slutte ved close
    private var wantsBackground: Bool { !demo && model.phase == .loggedIn && (alertsOn || SessionTracker.shared.running) }

    /// Et ønske, ikke en aftale: iOS vælger selv tidspunktet og kan lade helt være
    private func schedule() {
        guard wantsBackground else { return }
        let r = BGAppRefreshTaskRequest(identifier: Self.refreshTask)
        r.earliestBeginDate = Date(timeIntervalSinceNow: Self.refreshEvery)
        try? BGTaskScheduler.shared.submit(r)
    }

    /// Én hentning af dashboard og MT5. Nye hændelser går gennem AlertRules i modellen og videre til Notifier.
    func backgroundRefresh() async {
        guard wantsBackground else { return }
        // Bed om næste gang først, så kæden ikke knækker, hvis denne bliver afbrudt
        schedule()
        var done = false
        let work = Task { await model.refresh(); done = true }
        // iOS giver cirka 30 sekunder. model.refresh() kan ikke afbrydes udefra, så her ventes kun så længe, der er tid.
        let deadline = Date().addingTimeInterval(24)
        while !done, !Task.isCancelled, Date() < deadline { try? await Task.sleep(for: .milliseconds(200)) }
        if !done { work.cancel() }
        // Kun et 401 logger ud. En fejl på nettet eller serveren giver bare et nyt forsøg næste gang.
        if model.phase == .loggedOut, alertsOn {
            Notifier.shared.send([AppAlert(id: "logout-\(Fmt.isoDay(Date()))", title: "You are logged out", body: "Log in again to get alerts.")])
        }
        await Notifier.shared.flush()
        await SessionTracker.shared.settle()
    }
}
