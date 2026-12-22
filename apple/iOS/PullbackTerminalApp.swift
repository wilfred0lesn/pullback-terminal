// iPhone- og iPad-appen. Skærmene er de fælles fra Shared/Screens; her er kun rammen om dem.
import SwiftUI
import UIKit

@main struct PullbackTerminalApp: App {
    @UIApplicationDelegateAdaptor(PhoneDelegate.self) private var delegate
    // StateObject laver først modellen, når scenen skal bruges (se PhoneShell.shared)
    @StateObject private var shell = PhoneShell.shared

    var body: some Scene {
        WindowGroup {
            RootView(shell: shell)
                .environmentObject(shell)
                .environmentObject(shell.model)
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
        // Systemets røde er ikke en af appens farver
        let bar = UITabBarAppearance()
        bar.configureWithDefaultBackground()
        for item in [bar.stackedLayoutAppearance, bar.inlineLayoutAppearance, bar.compactInlineLayoutAppearance] {
            for state in [item.normal, item.selected] { state.badgeBackgroundColor = UIColor(QS.orange) }
        }
        UITabBar.appearance().standardAppearance = bar
        return true
    }
}

struct RootView: View {
    @ObservedObject var shell: PhoneShell
    @EnvironmentObject private var model: AppModel
    @State private var copies = 0
    @StateObject private var lock: AppLock
    @Environment(\.scenePhase) private var phase

    init(shell: PhoneShell) {
        self.shell = shell
        _lock = StateObject(wrappedValue: AppLock(demo: shell.demo))
    }

    private var covered: Bool { lock.locked || phase != .active }

    var body: some View {
        ZStack {
            QS.bg.ignoresSafeArea()
            Group {
                if model.phase == .loggedIn { MainView() } else { RootLoginView() }
            }
            .environmentObject(lock)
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
        .onAppear { TerminalWebStore.shared.follow(model) }
    }
}

/// Menu og genveje. Holder man Cmd nede på iPad, viser iPadOS listen.
struct PhoneCommands: Commands {
    @ObservedObject var shell: PhoneShell
    @ObservedObject var model: AppModel

    var body: some Commands {
        CommandGroup(replacing: .newItem) {}
        CommandGroup(replacing: .appSettings) {
            Button("Settings") { shell.go(.settings) }.keyboardShortcut(",").disabled(off)
        }
        CommandMenu("Go to") {
            ForEach(Array(Screen.allCases.enumerated()), id: \.element) { i, s in
                Button(s.title) { shell.go(.screen(s)) }.keyboardShortcut(KeyEquivalent(Character(String(i + 1)))).disabled(off)
            }
            Divider()
            ForEach(WebPage.visible(owner: model.isOwner)) { p in Button(p.title) { shell.go(.web(p.id)) }.disabled(off) }
            Divider()
            Button("Refresh") { Task { await shell.refresh() } }.keyboardShortcut("r").disabled(off)
        }
    }

    private var off: Bool { model.phase != .loggedIn }
}
