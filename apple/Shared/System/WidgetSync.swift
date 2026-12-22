// Beder systemet tegne widgets om, når appen har skrevet nye tal
import Foundation
import WidgetKit

@MainActor final class WidgetSync {
    static let shared = WidgetSync()
    private var last: Glance?
    private var at = Date.distantPast

    /// Systemet giver kun et vist antal opdateringer om dagen, når appen ikke er fremme.
    /// Er det kun alderen, der er ny, ventes der derfor til lige før, de viste tal bliver gamle.
    func changed(_ g: Glance?) {
        var same = g
        if let last { same?.taken = last.taken }
        guard same != last || g == nil || Date().timeIntervalSince(at) > Glance.staleSeconds - 90 else { return }
        last = g
        at = Date()
        WidgetCenter.shared.reloadAllTimelines()
    }
}
