// Notifikationer på iPhone og iPad. Samme API som i SPEC (shared, requestPermission, send).
// Id'er huskes på tværs af starter, så samme hændelse aldrig vises to gange.
import Foundation
import UserNotifications

@MainActor final class Notifier: NSObject {
    static let shared = Notifier()
    /// Kaldes med beskedens id, når brugeren trykker på en notifikation
    var onOpen: ((String) -> Void)? {
        didSet {
            guard let id = openedEarly, let onOpen else { return }
            openedEarly = nil
            onOpen(id)
        }
    }

    private static let sentKey = "sendteAlarmer"
    private static let keep = 300
    private let defaults = UserDefaults.standard
    private var pending: Set<String> = []
    private var jobs: [Task<Void, Never>] = []
    /// Et tryk der startede appen, kan komme før skærmene er klar
    private var openedEarly: String?

    /// Skal kaldes, før appen er færdig med at starte, ellers går et tryk på en notifikation tabt
    func start() { UNUserNotificationCenter.current().delegate = self }

    func requestPermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    /// false, når brugeren har slået notifikationer fra i Indstillinger
    func allowed() async -> Bool {
        let s = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        return s == .authorized || s == .provisional || s == .ephemeral
    }

    func send(_ alerts: [AppAlert]) {
        var seen = Set(defaults.stringArray(forKey: Self.sentKey) ?? []).union(pending)
        for alert in alerts where seen.insert(alert.id).inserted {
            pending.insert(alert.id)
            jobs.append(Task { await deliver(alert) })
        }
    }

    /// Venter, til alt er afleveret til systemet. Bruges i baggrunden, hvor appen fryses bagefter.
    func flush() async {
        let now = jobs
        jobs = []
        for j in now { await j.value }
    }

    private func deliver(_ alert: AppAlert) async {
        let content = UNMutableNotificationContent()
        content.title = alert.title
        content.body = alert.body
        content.sound = .default
        let request = UNNotificationRequest(identifier: alert.id, content: content, trigger: nil)
        // Huskes først, når systemet har taget imod den
        if (try? await UNUserNotificationCenter.current().add(request)) != nil {
            let old = defaults.stringArray(forKey: Self.sentKey) ?? []
            defaults.set(Array((old + [alert.id]).suffix(Self.keep)), forKey: Self.sentKey)
        }
        pending.remove(alert.id)
    }

    private func opened(_ id: String) {
        if let onOpen { onOpen(id) } else { openedEarly = id }
    }
}

// Udgaverne med completionHandler med vilje: async-udgaven kan svare systemet uden for hovedtråden, og det går UIKit ned på.
extension Notifier: UNUserNotificationCenterDelegate {
    /// Vis også, når appen er fremme
    nonisolated func userNotificationCenter(_: UNUserNotificationCenter, willPresent _: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }

    nonisolated func userNotificationCenter(_: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        let id = response.notification.request.identifier
        Task { @MainActor in self.opened(id) }
        completionHandler()
    }
}
