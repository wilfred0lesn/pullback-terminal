// iPhone- og iPad-appen. Skærmene er de fælles fra Shared/Screens; her er kun rammen om dem.
import SwiftUI
import UIKit

@main struct PullbackTerminalApp: App {
    @UIApplicationDelegateAdaptor(PhoneDelegate.self) private var delegate
    // Læses i body og ikke som @State, så modellen først laves, når scenen skal bruges (se PhoneShell.shared)
    private var shell: PhoneShell { .shared }

    var body: some Scene {
        WindowGroup {
            RootView(shell: shell)
                .environment(shell)
                .environment(shell.model)
                .preferredColorScheme(.dark)
                .tint(QS.bone)
        }
        .commands { PhoneCommands(shell: shell, model: shell.model) }
        .backgroundTask(.appRefresh(PhoneShell.refreshTask)) {
            await PhoneShell.shared.backgroundRefresh()
        }
    }
}

final class PhoneDelegate: NSObject, UIApplicationDelegate {
    func application(_: UIApplication, didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        Notifier.shared.start()
        // Genveje kan starte appen i baggrunden. Skallen laves først, når en af dem spørger.
        Door.model = { PhoneShell.shared.model }
        Door.show = { PhoneShell.shared.go($0) }
        PullbackShortcuts.updateAppShortcutParameters()
        // Systemets røde er ikke en af appens farver. Kun mærket sættes: en UITabBarAppearance ville tage glasset fra linjen.
        TabBadges.style(UITabBarItem.appearance())
        return true
    }
}

struct RootView: View {
    let shell: PhoneShell
    @Environment(AppModel.self) private var model
    @State private var copies = 0
    @Environment(\.scenePhase) private var phase

    private var lock: AppLock { shell.lock }
    private var covered: Bool { lock.locked || phase != .active }

    var body: some View {
        ZStack {
            QS.bg.ignoresSafeArea()
            Group {
                if model.phase == .loggedIn { MainView() } else { RootLoginView() }
            }
            .environment(lock)
            // Ellers tager loginfeltet fokus bag låsen, og tastaturet lægger sig over den
            .disabled(lock.locked)
            .accessibilityHidden(covered)
            ZStack {
                if covered {
                    CoverView(lock: lock) {
                        await model.logout()
                        lock.turnOff()
                    }
                    // Frem med det samme, ellers når iOS at tage billedet. Væk igen med en kort udtoning.
                    .transition(.asymmetric(insertion: .identity, removal: .opacity))
                }
            }
            .animation(covered ? nil : .easeOut(duration: 0.2), value: covered)
        }
        .sensoryFeedback(trigger: shell.feedback) { _, new in new.ok ? .success : .error }
        // Kopieret værdi, uanset hvilken skærm der gjorde det
        .onReceive(NotificationCenter.default.publisher(for: UIPasteboard.changedNotification)) { _ in copies += 1 }
        .sensoryFeedback(.selection, trigger: copies)
        .onChange(of: phase, initial: true) { _, new in
            lock.scene(new)
            shell.scene(new)
        }
        // Svaret fra Phantom. Den eneste adresse, appen tager imod.
        .onOpenURL { url in
            guard model.phase == .loggedIn, PhantomLink.isReply(url) else { return }
            shell.go(.crypto)
            Task { await model.desk.phantomReplied(url) }
        }
        // Ældre udgaver viste websider i appen. Deres cookie slettes stadig ved log ud og 401.
        .onAppear { TerminalWebStore.shared.follow(model) }
    }
}

/// Menu og genveje. Holder man Cmd nede på iPad, viser iPadOS listen.
struct PhoneCommands: Commands {
    let shell: PhoneShell
    let model: AppModel

    var body: some Commands {
        CommandGroup(replacing: .newItem) {}
        CommandGroup(replacing: .appSettings) {
            Button("Settings") { shell.go(.settings) }.keyboardShortcut(",").disabled(off)
        }
        CommandMenu("Go to") {
            ForEach(Screen.visible(Screen.allCases, owner: model.isOwner).filter { $0 != .settings }) { s in
                if let k = s.shortcut { Button(s.title) { shell.go(s) }.keyboardShortcut(KeyEquivalent(k)).disabled(off) } else { Button(s.title) { shell.go(s) }.disabled(off) }
            }
            Divider()
            Button("Refresh") { Task { await shell.refresh() } }.keyboardShortcut("r").disabled(off)
        }
    }

    private var off: Bool { model.phase != .loggedIn }
}
