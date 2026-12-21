// Notifikationer på macOS. Samme lille API som i SPEC (shared, requestPermission, send).
// Id'er huskes på tværs af starter, så samme hændelse aldrig vises to gange.
import AppKit
import UserNotifications

@MainActor final class Notifier: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Notifier()
    /// Kaldes, når brugeren klikker på en notifikation
    var onOpen: (() -> Void)?

    private static let sentKey = "sendteAlarmer"
    private static let keep = 300
    private let defaults: UserDefaults
    private var pending: Set<String> = []

    /// UNUserNotificationCenter.current() går ned uden for en rigtig app-bundle (fx i en test), så den hentes kun derinde
    private let center: UNUserNotificationCenter?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        let bundled = Bundle.main.bundleIdentifier != nil && Bundle.main.bundleURL.pathExtension == "app"
        center = bundled ? .current() : nil
        super.init()
        center?.delegate = self
    }

    func requestPermission() async -> Bool {
        guard let center else { return false }
        return (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
    }

    func send(_ alerts: [AppAlert]) {
        guard let center else { return }
        for alert in fresh(alerts) {
            pending.insert(alert.id)
            let content = UNMutableNotificationContent()
            content.title = alert.title
            content.body = alert.body
            content.sound = .default
            let request = UNNotificationRequest(identifier: alert.id, content: content, trigger: nil)
            Task {
                // Huskes først, når systemet har taget imod den
                if (try? await center.add(request)) != nil { remember([alert.id]) }
                pending.remove(alert.id)
            }
        }
    }

    /// Dem der ikke er sendt før
    func fresh(_ alerts: [AppAlert]) -> [AppAlert] {
        var seen = Set(defaults.stringArray(forKey: Self.sentKey) ?? []).union(pending)
        return alerts.filter { seen.insert($0.id).inserted }
    }

    func remember(_ ids: [String]) {
        let old = defaults.stringArray(forKey: Self.sentKey) ?? []
        // Set igen = flyttes bagerst, så aktuelle id'er ikke falder ud af listen
        defaults.set(Array((old.filter { !ids.contains($0) } + ids).suffix(Self.keep)), forKey: Self.sentKey)
    }

    // Vis også, når appen er forrest
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .sound] }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        await MainActor.run { onOpen?() }
    }
}
