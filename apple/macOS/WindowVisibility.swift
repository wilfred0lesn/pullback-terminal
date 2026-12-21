// Fortæller om vinduet faktisk kan ses, så ure og animationer kan stå stille bag andre vinduer og i et lukket panel.
// onAppear/onDisappear er ikke nok: menulinjens vindue beholder sit indhold, når det lukkes.
import AppKit
import SwiftUI

struct WindowVisibility: NSViewRepresentable {
    let changed: @MainActor (Bool) -> Void

    func makeNSView(context: Context) -> Probe { Probe(changed) }
    func updateNSView(_ view: Probe, context: Context) { view.changed = changed }

    final class Probe: NSView {
        var changed: @MainActor (Bool) -> Void
        private var last: Bool?

        init(_ changed: @escaping @MainActor (Bool) -> Void) {
            self.changed = changed
            super.init(frame: .zero)
        }
        @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            NotificationCenter.default.removeObserver(self)
            if let window {
                NotificationCenter.default.addObserver(self, selector: #selector(update), name: NSWindow.didChangeOcclusionStateNotification, object: window)
            }
            update()
        }

        @objc private func update() {
            let now = window?.occlusionState.contains(.visible) ?? false
            guard now != last else { return }
            last = now
            // Ikke midt i en opdatering af visningen
            Task { @MainActor [weak self] in self?.changed(now) }
        }
    }
}
